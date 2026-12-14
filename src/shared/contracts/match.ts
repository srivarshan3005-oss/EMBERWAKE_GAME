/**
 * Match contract (battle royale foundation). Owned by the foundation team.
 *
 * Integration points for other teams:
 *  - AI / NPCs:       `registerParticipant({ kind: 'bot' })`, then `eliminate()` / `recordDamage()`.
 *  - Combat:          `recordDamage()` and `eliminate(victimId, killerId, cause)`. The local player's death
 *                     from the survival vitals is routed here by the flow controller automatically.
 *  - World / map:     `holdPreparation(owner)` delays the start of the active phase until the map, drop or
 *                     zone systems are ready; `releasePreparation(owner)` lets the countdown proceed.
 *  - Multiplayer:     `registerParticipant({ kind: 'remote' })`.
 *  - UI:              subscribe to the `match:*` events (see engineEvents.ts) or read the service.
 */

export type MatchPhase = 'idle' | 'preparation' | 'active' | 'finished';
export type ParticipantKind = 'local' | 'bot' | 'remote';
export type MatchOutcome = 'victory' | 'defeat';

export interface MatchRules {
  /** Hard cap on registered participants. */
  readonly maxParticipants: number;
  /** Players per team: 1 = solo, 2 = duo, 4 = squad. Participants without an explicit team are alone. */
  readonly teamSize: number;
  /** The match can only be won once at least this many teams were registered. */
  readonly minTeamsForVictory: number;
  /** Seconds of pre-match countdown before the active phase starts. */
  readonly preparationSeconds: number;
  /** Offline single-player matches may be paused. Online matches must set this to false. */
  readonly pausable: boolean;
  /** Freeze the local player's movement during preparation. */
  readonly lockControlsDuringPreparation: boolean;
  /** World seed for the match map. `null` picks a random seed. */
  readonly seed: number | null;
}

export interface MatchParticipant {
  readonly id: string;
  readonly name: string;
  readonly kind: ParticipantKind;
  readonly team: string;
  alive: boolean;
  kills: number;
  damageDealt: number;
  /** Final team placement, assigned once the whole team is eliminated (or the match is won). */
  placement: number | null;
  eliminatedAt: number | null;
  eliminatedBy: string | null;
  cause: string | null;
}

export interface MatchResult {
  readonly matchId: string;
  readonly outcome: MatchOutcome;
  readonly placement: number;
  readonly totalTeams: number;
  readonly kills: number;
  readonly damageDealt: number;
  readonly survivalSeconds: number;
  readonly seed: number;
  readonly participants: readonly Readonly<MatchParticipant>[];
}

export interface RegisterParticipant {
  id: string;
  name: string;
  kind: ParticipantKind;
  /** Teammates share a team id. Defaults to the participant id (solo). */
  team?: string;
}

export interface IMatchService {
  readonly phase: MatchPhase;
  readonly matchId: string | null;
  readonly rules: Readonly<MatchRules>;
  readonly seed: number;
  /** Id of the local player's participant (always 'local'). */
  readonly localId: string;
  /** Seconds survived since the active phase began. */
  readonly elapsedSeconds: number;
  readonly preparationRemaining: number;
  readonly aliveCount: number;
  readonly aliveTeams: number;
  readonly totalCount: number;
  readonly totalTeams: number;
  readonly result: MatchResult | null;

  registerParticipant(p: RegisterParticipant): Readonly<MatchParticipant> | null;
  getParticipant(id: string): Readonly<MatchParticipant> | undefined;
  listParticipants(): readonly Readonly<MatchParticipant>[];

  /** Returns false when the participant is unknown, already eliminated, or the match is not running. */
  eliminate(victimId: string, byId?: string | null, cause?: string): boolean;
  recordDamage(attackerId: string, amount: number): void;

  /** Keep the pre-match countdown from finishing while `owner` still has work to do (map build, drop, ...). */
  holdPreparation(owner: string): void;
  releasePreparation(owner: string): void;
  /** Start the active phase immediately. */
  skipPreparation(): boolean;
}
