import { DEFAULT_MATCH_RULES } from '@/config/matchConfig';
import type {
  IMatchService,
  MatchOutcome,
  MatchParticipant,
  MatchPhase,
  MatchResult,
  MatchRules,
  RegisterParticipant,
} from '@/shared/contracts/match';

export interface MatchHooks {
  phaseChanged?(from: MatchPhase, to: MatchPhase): void;
  participantRegistered?(p: Readonly<MatchParticipant>): void;
  participantEliminated?(p: Readonly<MatchParticipant>, aliveRemaining: number): void;
  finished?(result: MatchResult): void;
  closed?(matchId: string): void;
}

const LOCAL_ID = 'local';

/**
 * Authoritative match bookkeeping: who is alive, who killed whom, team placements and the end condition.
 * Deliberately free of rendering and combat: those systems report into it through `IMatchService`.
 */
export class MatchService implements IMatchService {
  readonly localId = LOCAL_ID;
  private phaseValue: MatchPhase = 'idle';
  private id: string | null = null;
  private rulesValue: MatchRules = DEFAULT_MATCH_RULES;
  private seedValue = 0;
  private elapsed = 0;
  private prepRemaining = 0;
  private readonly participants = new Map<string, MatchParticipant>();
  private readonly teamPlacements = new Map<string, number>();
  private readonly holds = new Set<string>();
  private resultValue: MatchResult | null = null;
  private counter = 0;

  constructor(private readonly hooks: MatchHooks = {}) {}

  get phase(): MatchPhase { return this.phaseValue; }
  get matchId(): string | null { return this.id; }
  get rules(): Readonly<MatchRules> { return this.rulesValue; }
  get seed(): number { return this.seedValue; }
  get elapsedSeconds(): number { return this.elapsed; }
  get preparationRemaining(): number { return this.prepRemaining; }
  get result(): MatchResult | null { return this.resultValue; }
  get totalCount(): number { return this.participants.size; }
  get aliveCount(): number {
    let n = 0;
    for (const p of this.participants.values()) if (p.alive) n++;
    return n;
  }
  get totalTeams(): number { return new Set([...this.participants.values()].map((p) => p.team)).size; }
  get aliveTeams(): number { return new Set([...this.participants.values()].filter((p) => p.alive).map((p) => p.team)).size; }

  // ───────────── lifecycle (driven by the flow controller) ─────────────

  open(rules: MatchRules, seed: number): string {
    if (this.phaseValue !== 'idle') this.close();
    this.rulesValue = rules;
    this.seedValue = seed >>> 0;
    this.id = `match-${(++this.counter).toString(36)}-${(seed >>> 0).toString(36)}`;
    this.elapsed = 0;
    this.prepRemaining = rules.preparationSeconds;
    this.participants.clear();
    this.teamPlacements.clear();
    this.holds.clear();
    this.resultValue = null;
    this.setPhase('preparation');
    return this.id;
  }

  /** Advances the countdown (preparation) or the survival clock (active). Call from the fixed update. */
  update(dt: number): void {
    if (!(dt > 0)) return;
    if (this.phaseValue === 'preparation') {
      if (this.holds.size > 0) return;
      this.prepRemaining = Math.max(0, this.prepRemaining - dt);
      if (this.prepRemaining === 0) this.skipPreparation();
    } else if (this.phaseValue === 'active') {
      this.elapsed += dt;
    }
  }

  close(): void {
    if (this.phaseValue === 'idle') return;
    const id = this.id;
    this.setPhase('idle');
    this.participants.clear();
    this.teamPlacements.clear();
    this.holds.clear();
    this.id = null;
    this.resultValue = null;
    this.elapsed = 0;
    this.prepRemaining = 0;
    if (id) this.hooks.closed?.(id);
  }

  /** Ends the match for the local player without a natural winner (abandon). */
  forfeit(): MatchResult | null {
    if (this.phaseValue !== 'preparation' && this.phaseValue !== 'active') return this.resultValue;
    const local = this.participants.get(LOCAL_ID);
    if (local?.alive) this.markEliminated(local, null, 'abandoned');
    return this.finish('defeat');
  }

  // ───────────── IMatchService ─────────────

  registerParticipant(p: RegisterParticipant): Readonly<MatchParticipant> | null {
    if (this.phaseValue === 'idle' || this.phaseValue === 'finished') return null;
    if (this.participants.has(p.id) || this.participants.size >= this.rulesValue.maxParticipants) return null;
    if (this.phaseValue === 'active') return null; // the roster is locked once the match is live
    const participant: MatchParticipant = {
      id: p.id,
      name: p.name,
      kind: p.kind,
      team: p.team ?? p.id,
      alive: true,
      kills: 0,
      damageDealt: 0,
      placement: null,
      eliminatedAt: null,
      eliminatedBy: null,
      cause: null,
    };
    this.participants.set(p.id, participant);
    this.hooks.participantRegistered?.(participant);
    return participant;
  }

  getParticipant(id: string): Readonly<MatchParticipant> | undefined {
    return this.participants.get(id);
  }

  listParticipants(): readonly Readonly<MatchParticipant>[] {
    return [...this.participants.values()];
  }

  eliminate(victimId: string, byId: string | null = null, cause = 'eliminated'): boolean {
    if (this.phaseValue !== 'preparation' && this.phaseValue !== 'active') return false;
    const victim = this.participants.get(victimId);
    if (!victim || !victim.alive) return false;
    this.markEliminated(victim, byId, cause);
    this.evaluateEnd();
    return true;
  }

  recordDamage(attackerId: string, amount: number): void {
    const attacker = this.participants.get(attackerId);
    if (attacker && this.phaseValue === 'active' && Number.isFinite(amount) && amount > 0) attacker.damageDealt += amount;
  }

  holdPreparation(owner: string): void {
    this.holds.add(owner);
  }

  releasePreparation(owner: string): void {
    this.holds.delete(owner);
  }

  skipPreparation(): boolean {
    if (this.phaseValue !== 'preparation') return false;
    this.prepRemaining = 0;
    this.setPhase('active');
    this.evaluateEnd();
    return true;
  }

  // ───────────── internals ─────────────

  private markEliminated(victim: MatchParticipant, byId: string | null, cause: string): void {
    const teamAliveBefore = this.aliveTeams;
    victim.alive = false;
    victim.eliminatedAt = this.elapsed;
    victim.eliminatedBy = byId;
    victim.cause = cause;
    const killer = byId ? this.participants.get(byId) : undefined;
    // Friendly fire and self-elimination are not kills.
    if (killer && killer.id !== victim.id && killer.team !== victim.team) killer.kills++;
    const teamStillAlive = [...this.participants.values()].some((p) => p.alive && p.team === victim.team);
    if (!teamStillAlive && !this.teamPlacements.has(victim.team)) {
      const placement = teamAliveBefore;
      this.teamPlacements.set(victim.team, placement);
      for (const p of this.participants.values()) if (p.team === victim.team) p.placement = placement;
    }
    this.hooks.participantEliminated?.(victim, this.aliveCount);
  }

  private evaluateEnd(): void {
    if (this.phaseValue !== 'active') return; // nobody can win during preparation
    if (this.totalTeams < this.rulesValue.minTeamsForVictory) return; // practice / solo sandbox: no natural winner
    if (this.aliveTeams > 1) return;
    const winners = [...this.participants.values()].filter((p) => p.alive);
    for (const p of winners) { p.placement = 1; this.teamPlacements.set(p.team, 1); }
    const local = this.participants.get(LOCAL_ID);
    this.finish(local?.alive ? 'victory' : 'defeat');
  }

  private finish(outcome: MatchOutcome): MatchResult {
    if (this.resultValue) return this.resultValue;
    const local = this.participants.get(LOCAL_ID);
    const result: MatchResult = {
      matchId: this.id ?? 'match',
      outcome,
      placement: outcome === 'victory' ? 1 : local?.placement ?? Math.max(1, this.aliveTeams || this.totalTeams),
      totalTeams: this.totalTeams,
      kills: local?.kills ?? 0,
      damageDealt: Math.round(local?.damageDealt ?? 0),
      survivalSeconds: local?.eliminatedAt ?? this.elapsed,
      seed: this.seedValue,
      participants: [...this.participants.values()].map((p) => ({ ...p })),
    };
    this.resultValue = result;
    this.setPhase('finished');
    this.hooks.finished?.(result);
    return result;
  }

  private setPhase(to: MatchPhase): void {
    const from = this.phaseValue;
    if (from === to) return;
    this.phaseValue = to;
    this.hooks.phaseChanged?.(from, to);
  }
}
