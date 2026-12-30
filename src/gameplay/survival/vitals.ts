import type { EventSink } from '../contracts/ports';
import { clamp, type Vec3, type WaterKind } from '../contracts/types';
import type { ConsumableEffect } from '../inventory/items';
import { asBool, asNumber, asRecord } from '../util/errors';

export interface ShelterQuery {
  /** Extra effective degrees C from nearby fires/shelters at this position. */
  getWarmthBonusC(pos: Vec3): number;
  isSheltered(pos: Vec3): boolean;
}

export interface VitalsContext {
  position: Vec3;
  ambientC: number;
  raining: boolean;
  /** Standing still (set by the module from real player movement). Resting speeds recovery. */
  resting?: boolean;
}

export interface StatusEffect {
  id: 'starving' | 'hungry' | 'dehydrated' | 'thirsty' | 'hypothermia' | 'cold' | 'overheating' | 'sick' | 'exhausted' | 'resting' | 'injured' | 'well_fed';
  severity: 'info' | 'warning' | 'danger';
  /** Player-facing explanation plus what to do about it. */
  text: string;
}

export interface VitalsState {
  health: number;
  hunger: number; // 100 = full
  thirst: number; // 100 = hydrated
  stamina: number;
  bodyTemp: number; // deg C
  sicknessSeconds: number;
  dead: boolean;
  /** Remaining 'well fed' bonus seconds; only present while active. */
  wellFedSeconds?: number;
}

export const VITALS_TUNING = {
  maxHealth: 100,
  hungerSecondsToEmpty: 2400,
  thirstSecondsToEmpty: 1500,
  staminaRegenPerSec: 10,
  comfortableAmbientC: 18,
  bodyTempBaseline: 37,
  bodyTempTimeConstantSec: 100,
  rainChillC: 4,
  criticalLevel: 20,
  starvationDps: 0.4,
  dehydrationDps: 0.6,
  temperatureDps: 0.25,
  sicknessDps: 0.1,
  regenPerSec: 0.15,
  restingRegenMultiplier: 2,
  restingStaminaMultiplier: 1.5,
  restingSicknessMultiplier: 2,
  heartyMealHunger: 30,
  wellFedSecondsPerMeal: 120,
  wellFedMaxSeconds: 300,
  wellFedRegenMultiplier: 1.5,
  wellFedHungerDrainMultiplier: 0.8,
  sleepHealth: 25,
  sleepSicknessRelief: 60,
  sleepHungerCost: 8,
  sleepThirstCost: 8,
  sleepMinNeed: 20,
  sleepCooldownSec: 120,
  freshWaterThirstGain: 30,
  saltWaterThirstLoss: 10,
} as const;

export class VitalsSystem {
  private s: VitalsState = VitalsSystem.fresh();
  /** Seconds of the 'well fed' bonus left (hearty, non-spoiled meals). Optional in saves. */
  private wellFed = 0;
  private sleepReadyIn = 0;
  private readonly critical = new Set<'health' | 'hunger' | 'thirst' | 'temperature'>();

  constructor(
    private readonly shelter: ShelterQuery,
    private readonly events: EventSink,
  ) {}

  static fresh(): VitalsState {
    return { health: 100, hunger: 100, thirst: 100, stamina: 100, bodyTemp: 37, sicknessSeconds: 0, dead: false };
  }

  get state(): Readonly<VitalsState> {
    return this.s;
  }

  update(dt: number, ctx: VitalsContext): void {
    if (this.s.dead || dt <= 0) return;
    const T = VITALS_TUNING;
    const s = this.s;
    const sick = s.sicknessSeconds > 0;

    const fed = this.wellFed > 0;
    if (fed) this.wellFed = Math.max(0, this.wellFed - dt);
    if (this.sleepReadyIn > 0) this.sleepReadyIn = Math.max(0, this.sleepReadyIn - dt);
    s.hunger = clamp(s.hunger - (dt * 100 * (sick ? 1.5 : 1) * (fed ? T.wellFedHungerDrainMultiplier : 1)) / T.hungerSecondsToEmpty, 0, 100);
    s.thirst = clamp(s.thirst - (dt * 100) / T.thirstSecondsToEmpty, 0, 100);
    const resting = ctx.resting === true;
    if (s.hunger > 10 && s.thirst > 10) s.stamina = clamp(s.stamina + dt * T.staminaRegenPerSec * (resting ? T.restingStaminaMultiplier : 1), 0, 100);

    const sheltered = this.shelter.isSheltered(ctx.position);
    const effective =
      ctx.ambientC + this.shelter.getWarmthBonusC(ctx.position) - (ctx.raining && !sheltered ? T.rainChillC : 0);
    const target = T.bodyTempBaseline + clamp((effective - T.comfortableAmbientC) * 0.12, -7, 3);
    s.bodyTemp += (target - s.bodyTemp) * Math.min(1, dt / T.bodyTempTimeConstantSec);

    let dps = 0;
    if (s.hunger <= 0) dps += T.starvationDps;
    if (s.thirst <= 0) dps += T.dehydrationDps;
    if (s.bodyTemp < 35 || s.bodyTemp > 39.5) dps += T.temperatureDps;
    if (sick) dps += T.sicknessDps;
    if (dps > 0) s.health -= dps * dt;
    else if (s.hunger > 60 && s.thirst > 60 && s.bodyTemp >= 36 && s.bodyTemp <= 38.5 && !sick) {
      s.health = Math.min(T.maxHealth, s.health + T.regenPerSec * (resting ? T.restingRegenMultiplier : 1) * (fed ? T.wellFedRegenMultiplier : 1) * dt);
    }
    if (sick) s.sicknessSeconds = Math.max(0, s.sicknessSeconds - dt * (resting ? T.restingSicknessMultiplier : 1));

    this.checkCritical();
    if (s.health <= 0) this.die(this.deathCause());
  }

  /** Plain-language list of everything currently affecting the player, most urgent first. */
  getStatusEffects(resting = false): StatusEffect[] {
    const s = this.s;
    const out: StatusEffect[] = [];
    if (s.dead) return out;
    if (s.thirst <= 0) out.push({ id: 'dehydrated', severity: 'danger', text: 'Dehydrated: losing health. Drink fresh water now.' });
    else if (s.thirst <= VITALS_TUNING.criticalLevel) out.push({ id: 'thirsty', severity: 'warning', text: 'Thirsty: drink fresh water or refill your water skin.' });
    if (s.hunger <= 0) out.push({ id: 'starving', severity: 'danger', text: 'Starving: losing health. Eat cooked food.' });
    else if (s.hunger <= VITALS_TUNING.criticalLevel) out.push({ id: 'hungry', severity: 'warning', text: 'Hungry: eat to keep your stamina and health recovering.' });
    if (s.bodyTemp < 35) out.push({ id: 'hypothermia', severity: 'danger', text: 'Hypothermia: losing health. Get near a fire or shelter, or wear warmer clothing.' });
    else if (s.bodyTemp < 36) out.push({ id: 'cold', severity: 'warning', text: 'Getting cold: warm up by a fire, shelter from rain, or wear a hide wrap.' });
    else if (s.bodyTemp > 39.5) out.push({ id: 'overheating', severity: 'danger', text: 'Heatstroke: losing health. Find shade and drink water.' });
    if (s.sicknessSeconds > 0) out.push({ id: 'sick', severity: 'warning', text: `Sick (${Math.ceil(s.sicknessSeconds)}s): hunger drains faster and health will not regenerate. Rest, or use medicine.` });
    if (s.stamina <= 10) out.push({ id: 'exhausted', severity: 'warning', text: s.hunger <= 10 || s.thirst <= 10 ? 'Exhausted: stamina cannot recover while very hungry or thirsty.' : 'Exhausted: stop and rest to recover stamina.' });
    if (s.health < 50 && s.health > 0 && out.every((e) => e.severity !== 'danger')) out.push({ id: 'injured', severity: 'info', text: 'Injured: keep fed and watered and rest to heal.' });
    if (this.wellFed > 0 && out.every((e) => e.severity === 'info')) out.push({ id: 'well_fed', severity: 'info', text: `Well fed (${Math.ceil(this.wellFed)}s): slower hunger and faster healing.` });
    if (resting && out.length === 0 && (s.health < VITALS_TUNING.maxHealth || s.stamina < 100)) out.push({ id: 'resting', severity: 'info', text: 'Resting: recovering faster while standing still.' });
    const rank = { danger: 0, warning: 1, info: 2 } as const;
    return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
  }

  /** Atomically spends stamina; false (and no change) if there is not enough. */
  spendStamina(amount: number): boolean {
    if (this.s.dead || amount < 0 || this.s.stamina < amount) return false;
    this.s.stamina -= amount;
    return true;
  }

  /** Medical research raises how much a healing item restores (1 = baseline). Set by the science module. */
  healingMultiplier = 1;

  applyConsumable(effect: ConsumableEffect): void {
    if (this.s.dead) return;
    const s = this.s;
    if (effect.hunger) s.hunger = clamp(s.hunger + effect.hunger, 0, 100);
    if (effect.thirst) s.thirst = clamp(s.thirst + effect.thirst, 0, 100);
    if (effect.health) s.health = clamp(s.health + (effect.health > 0 ? effect.health * this.healingMultiplier : effect.health), 0, VITALS_TUNING.maxHealth);
    if (effect.sicknessSeconds) s.sicknessSeconds += effect.sicknessSeconds;
    if (effect.cureSickness) s.sicknessSeconds = 0;
    // Hearty, safe meals (cooked/prepared food) give a lasting "well fed" bonus; raw or spoiled food does not.
    if ((effect.hunger ?? 0) >= VITALS_TUNING.heartyMealHunger && !effect.sicknessSeconds) {
      this.wellFed = Math.min(VITALS_TUNING.wellFedMaxSeconds, this.wellFed + VITALS_TUNING.wellFedSecondsPerMeal);
    }
    this.checkCritical();
  }

  getWellFedSeconds(): number {
    return this.wellFed;
  }

  getSleepCooldown(): number {
    return this.sleepReadyIn;
  }

  /**
   * Sleep in a bed: restores stamina, heals, eases sickness, costs some food and water.
   * Refused (no change) when dead, on cooldown, or too hungry/thirsty to sleep.
   */
  sleep(): { ok: true } | { ok: false; reason: 'dead' | 'cooldown' | 'too_hungry' | 'too_thirsty' } {
    const s = this.s;
    const T = VITALS_TUNING;
    if (s.dead) return { ok: false, reason: 'dead' };
    if (this.sleepReadyIn > 0) return { ok: false, reason: 'cooldown' };
    if (s.hunger < T.sleepMinNeed) return { ok: false, reason: 'too_hungry' };
    if (s.thirst < T.sleepMinNeed) return { ok: false, reason: 'too_thirsty' };
    s.stamina = 100;
    s.health = Math.min(T.maxHealth, s.health + T.sleepHealth);
    s.sicknessSeconds = Math.max(0, s.sicknessSeconds - T.sleepSicknessRelief);
    s.hunger = Math.max(0, s.hunger - T.sleepHungerCost);
    s.thirst = Math.max(0, s.thirst - T.sleepThirstCost);
    this.sleepReadyIn = T.sleepCooldownSec;
    this.checkCritical();
    return { ok: true };
  }

  /** Drinking directly from the world. Returns the thirst change applied. */
  drink(kind: WaterKind): number {
    if (this.s.dead || kind === 'none') return 0;
    const before = this.s.thirst;
    const delta = kind === 'fresh' ? VITALS_TUNING.freshWaterThirstGain : -VITALS_TUNING.saltWaterThirstLoss;
    this.s.thirst = clamp(before + delta, 0, 100);
    this.checkCritical();
    return this.s.thirst - before;
  }

  damage(amount: number, cause: string): void {
    if (this.s.dead || amount <= 0) return;
    this.s.health -= amount;
    this.checkCritical();
    if (this.s.health <= 0) this.die(cause);
  }

  heal(amount: number): void {
    if (this.s.dead || amount <= 0) return;
    this.s.health = Math.min(VITALS_TUNING.maxHealth, this.s.health + amount);
  }

  /** Revives with partial vitals. Inventory handling is the caller's concern. */
  respawn(): void {
    this.s = { ...VitalsSystem.fresh(), health: 60, hunger: 50, thirst: 50, stamina: 60 };
    this.wellFed = 0;
    this.sleepReadyIn = 0;
    this.critical.clear();
  }

  serialize(): VitalsState {
    return { ...this.s, ...(this.wellFed > 0 ? { wellFedSeconds: Math.round(this.wellFed) } : {}) };
  }

  restore(data: unknown): void {
    const r = asRecord(data, 'vitals');
    const next: VitalsState = {
      health: asNumber(r.health, 'health', -1000, 100),
      hunger: asNumber(r.hunger, 'hunger', 0, 100),
      thirst: asNumber(r.thirst, 'thirst', 0, 100),
      stamina: asNumber(r.stamina, 'stamina', 0, 100),
      bodyTemp: asNumber(r.bodyTemp, 'bodyTemp', 10, 50),
      sicknessSeconds: asNumber(r.sicknessSeconds, 'sicknessSeconds', 0),
      dead: asBool(r.dead, 'dead'),
    };
    this.s = next;
    // Optional (absent in older saves); out-of-range values are clamped rather than rejected.
    this.wellFed = r.wellFedSeconds === undefined ? 0 : Math.min(VITALS_TUNING.wellFedMaxSeconds, asNumber(r.wellFedSeconds, 'wellFedSeconds', 0));
    this.sleepReadyIn = 0;
    this.critical.clear();
  }

  private checkCritical(): void {
    const L = VITALS_TUNING.criticalLevel;
    const s = this.s;
    const now: Record<'health' | 'hunger' | 'thirst' | 'temperature', boolean> = {
      health: s.health <= L,
      hunger: s.hunger <= L,
      thirst: s.thirst <= L,
      temperature: s.bodyTemp < 35 || s.bodyTemp > 39.5,
    };
    for (const stat of Object.keys(now) as (keyof typeof now)[]) {
      if (now[stat] && !this.critical.has(stat)) {
        this.critical.add(stat);
        this.events.emit('vitals:critical', { stat });
      } else if (!now[stat]) this.critical.delete(stat);
    }
  }

  private deathCause(): string {
    const s = this.s;
    if (s.thirst <= 0) return 'dehydration';
    if (s.hunger <= 0) return 'starvation';
    if (s.bodyTemp < 35) return 'hypothermia';
    if (s.bodyTemp > 39.5) return 'heatstroke';
    if (s.sicknessSeconds > 0) return 'sickness';
    return 'injury';
  }

  private deathGuard: ((cause: string) => boolean) | null = null;

  /** A guard may intercept lethal damage (return true) so the player is kept alive in a special state, e.g. petrified. */
  setDeathGuard(guard: ((cause: string) => boolean) | null): void {
    this.deathGuard = guard;
  }

  private die(cause: string): void {
    if (this.s.dead) return;
    if (this.deathGuard?.(cause)) {
      this.s.health = Math.max(this.s.health, 1);
      return;
    }
    this.s.health = 0;
    this.s.dead = true;
    this.events.emit('player:died', { cause });
  }
}
