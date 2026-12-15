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
}

export interface VitalsState {
  health: number;
  hunger: number; // 100 = full
  thirst: number; // 100 = hydrated
  stamina: number;
  bodyTemp: number; // deg C
  sicknessSeconds: number;
  dead: boolean;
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
  freshWaterThirstGain: 30,
  saltWaterThirstLoss: 10,
} as const;

export class VitalsSystem {
  private s: VitalsState = VitalsSystem.fresh();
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

    s.hunger = clamp(s.hunger - (dt * 100 * (sick ? 1.5 : 1)) / T.hungerSecondsToEmpty, 0, 100);
    s.thirst = clamp(s.thirst - (dt * 100) / T.thirstSecondsToEmpty, 0, 100);
    if (s.hunger > 10 && s.thirst > 10) s.stamina = clamp(s.stamina + dt * T.staminaRegenPerSec, 0, 100);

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
      s.health = Math.min(T.maxHealth, s.health + T.regenPerSec * dt);
    }
    if (sick) s.sicknessSeconds = Math.max(0, s.sicknessSeconds - dt);

    this.checkCritical();
    if (s.health <= 0) this.die(this.deathCause());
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
    this.checkCritical();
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
    this.critical.clear();
  }

  serialize(): VitalsState {
    return { ...this.s };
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
