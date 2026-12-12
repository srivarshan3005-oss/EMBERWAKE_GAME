export type CreaturePhase = 'guarding' | 'exposed' | 'recovering' | 'defeated';
export interface GiantCreatureState {
  id: string;
  name: string;
  x: number;
  z: number;
  health: number;
  maxHealth: number;
  phase: CreaturePhase;
  phaseTime: number;
  defeated: boolean;
  rewardClaimed: boolean;
}
export interface SiegeState { day: number; threat: number; resolved: boolean; success: boolean | null; }
export interface Phase5Save { version: 1; creature: GiantCreatureState; siege: SiegeState | null; victories: number; }
export interface ActionResult { ok: boolean; reason?: string; damage?: number; }

/** Non-graphic boss encounter and settlement-siege rules; all outcomes are deterministic. */
export class Phase5AdventureSystem {
  readonly saveId = 'phase5-adventure';
  readonly saveVersion = 1;
  private creature: GiantCreatureState;
  private siege: SiegeState | null = null;
  private victories = 0;

  constructor(x = 42, z = 0) {
    this.creature = { id: 'tidewarden-01', name: 'The Tidewarden', x, z, health: 240, maxHealth: 240, phase: 'guarding', phaseTime: 0, defeated: false, rewardClaimed: false };
  }

  getCreature(): GiantCreatureState { return { ...this.creature }; }
  getSiege(): SiegeState | null { return this.siege ? { ...this.siege } : null; }
  getVictories(): number { return this.victories; }

  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0 || this.creature.defeated) return;
    this.creature.phaseTime += Math.min(dt, 5);
    if (this.creature.phase === 'guarding' && this.creature.phaseTime >= 5) this.setPhase('exposed');
    else if (this.creature.phase === 'exposed' && this.creature.phaseTime >= 3) this.setPhase('recovering');
    else if (this.creature.phase === 'recovering' && this.creature.phaseTime >= 2.5) this.setPhase('guarding');
  }

  strike(x: number, z: number): ActionResult {
    if (this.creature.defeated) return { ok: false, reason: 'The Tidewarden has already been defeated.' };
    if (Math.hypot(x - this.creature.x, z - this.creature.z) > 15) return { ok: false, reason: 'Move closer to reach the creature.' };
    if (this.creature.phase !== 'exposed') return { ok: false, reason: 'Its weak point is protected. Wait for the crest to glow.' };
    const damage = 40;
    this.creature.health = Math.max(0, this.creature.health - damage);
    if (this.creature.health === 0) { this.creature.defeated = true; this.creature.phase = 'defeated'; this.victories++; }
    else this.setPhase('recovering');
    return { ok: true, damage };
  }

  grappleApproach(x: number, z: number): { ok: boolean; x?: number; z?: number; reason?: string } {
    if (this.creature.defeated) return { ok: false, reason: 'No grapple anchor remains.' };
    const dx = this.creature.x - x; const dz = this.creature.z - z;
    const distance = Math.hypot(dx, dz);
    if (distance > 42) return { ok: false, reason: 'The creature is too far away for the tether.' };
    const scale = Math.max(0, (distance - 8) / Math.max(1, distance));
    return { ok: true, x: x + dx * scale, z: z + dz * scale };
  }

  beginSiege(day: number, threat = 100): ActionResult {
    if (this.siege && !this.siege.resolved) return { ok: false, reason: 'A settlement alert is already active.' };
    if (!Number.isFinite(day) || day < 1) return { ok: false, reason: 'Invalid world day.' };
    this.siege = { day: Math.floor(day), threat: Math.max(1, Math.min(500, Math.floor(threat))), resolved: false, success: null };
    return { ok: true };
  }

  resolveSiege(defenseScore: number): ActionResult {
    if (!this.siege || this.siege.resolved) return { ok: false, reason: 'There is no active settlement alert.' };
    const defense = Number.isFinite(defenseScore) ? Math.max(0, defenseScore) : 0;
    this.siege.success = defense >= this.siege.threat;
    this.siege.resolved = true;
    return { ok: true, damage: this.siege.success ? 0 : Math.ceil((this.siege.threat - defense) / 10) };
  }

  claimReward(): ActionResult {
    if (!this.creature.defeated) return { ok: false, reason: 'Defeat the creature before claiming its reward.' };
    if (this.creature.rewardClaimed) return { ok: false, reason: 'The reward has already been claimed.' };
    this.creature.rewardClaimed = true;
    return { ok: true, damage: 1 };
  }

  serialize(): Phase5Save { return { version: 1, creature: { ...this.creature }, siege: this.siege ? { ...this.siege } : null, victories: this.victories }; }
  deserialize(raw: unknown, storedVersion = 1): void {
    if (!raw || typeof raw !== 'object' || storedVersion !== 1) throw new Error('Unsupported Phase 5 save.');
    const data = raw as Partial<Phase5Save>;
    const c = data.creature;
    if (data.version !== 1 || !c || typeof c.id !== 'string' || typeof c.name !== 'string' || !Number.isFinite(c.x) || !Number.isFinite(c.z) || !Number.isFinite(c.health) || !Number.isFinite(c.maxHealth) || !['guarding', 'exposed', 'recovering', 'defeated'].includes(c.phase)) throw new Error('Malformed Phase 5 save.');
    this.creature = { ...c, health: Math.max(0, Math.min(c.maxHealth, c.health)), defeated: c.defeated === true || c.health <= 0, rewardClaimed: c.rewardClaimed === true };
    this.siege = data.siege && Number.isFinite(data.siege.day) && Number.isFinite(data.siege.threat) ? { ...data.siege } : null;
    this.victories = Number.isFinite(data.victories) ? Math.max(0, Math.floor(data.victories!)) : 0;
  }
  reset(): void { this.creature = { id: 'tidewarden-01', name: 'The Tidewarden', x: 42, z: 0, health: 240, maxHealth: 240, phase: 'guarding', phaseTime: 0, defeated: false, rewardClaimed: false }; this.siege = null; this.victories = 0; }
  private setPhase(phase: CreaturePhase): void { this.creature.phase = phase; this.creature.phaseTime = 0; }
}
