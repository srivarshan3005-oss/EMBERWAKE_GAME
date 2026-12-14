import type { CharacterId } from '../types';
import type { MatchResult, MatchRules } from './match';

/**
 * Fine-grained game flow. The coarse `GamePhase` of IGameState ('boot' | 'menu' | 'playing' | 'paused')
 * is derived from this and stays the compatibility surface for every system that only needs to know
 * "is the simulation running?". New code that cares about *what kind* of moment it is reads the flow.
 */
export type FlowState =
  | 'boot'
  | 'mainMenu'
  | 'lobby'
  | 'characterSelect'
  | 'worldLoading'
  | 'exploration'
  | 'matchPreparation'
  | 'matchActive'
  | 'paused'
  | 'playerDead'
  | 'victory'
  | 'defeat'
  | 'results'
  | 'returningToLobby';

export type SessionMode = 'exploration' | 'battleRoyale';

export interface FlowSession {
  readonly mode: SessionMode;
  readonly seed: number;
  /** False when the session was restored from a save. */
  readonly isNew: boolean;
  readonly characterId: CharacterId;
  readonly matchId: string | null;
  readonly startedAt: number;
}

/** Ordered stages of the world loading pipeline. Steps run stage by stage, in registration order inside a stage. */
export type LoadStage = 'prepare' | 'world' | 'entities' | 'finalize';

export interface LoadContext {
  readonly session: FlowSession;
  readonly signal: AbortSignal;
  /** Optional sub-progress for long steps, 0..1. */
  report(label: string, fraction?: number): void;
}

/**
 * A unit of loading work. World/map, AI and multiplayer systems register steps instead of editing the
 * flow: e.g. a map module adds `{ stage: 'world', modes: ['battleRoyale'], run: buildBattleMap }`.
 */
export interface LoadStep {
  readonly id: string;
  readonly label: string;
  readonly stage?: LoadStage;
  /** Relative weight for the progress bar. Defaults to 1. */
  readonly weight?: number;
  /** Restrict to some session modes. Defaults to all. */
  readonly modes?: readonly SessionMode[];
  /** A failing optional step is reported and skipped; a failing required step aborts the load. */
  readonly optional?: boolean;
  run(ctx: LoadContext): void | Promise<void>;
}

export interface FlowScreenInfo {
  readonly state: FlowState;
  readonly session: FlowSession | null;
  readonly result: MatchResult | null;
  readonly flow: IGameFlow;
}

/** UI hook. Register a screen for a state to take over presenting it from the built-in screen. */
export interface FlowScreen {
  show(info: FlowScreenInfo): void;
  hide(): void;
}

export interface StartExplorationOptions {
  /** `true` starts a fresh journey (optionally with a seed); `false` restores the active save slot. */
  isNew: boolean;
  seed?: number;
}

export type FlowCleanup = (session: FlowSession) => void | Promise<void>;

export interface IGameFlow {
  readonly state: FlowState;
  readonly previousState: FlowState;
  readonly session: Readonly<FlowSession> | null;
  /** State the game returns to on resume while paused, otherwise null. */
  readonly pausedFrom: FlowState | null;
  readonly characterId: CharacterId;
  /** True while the simulation is allowed to tick (exploration, match preparation, match active, player dead). */
  readonly isSimulating: boolean;

  can(to: FlowState): boolean;
  /** Validated transition. Returns false (and changes nothing) when the transition is not allowed. */
  request(to: FlowState, reason?: string): boolean;

  openMainMenu(): boolean;
  openLobby(): boolean;
  openCharacterSelect(): boolean;
  selectCharacter(id: CharacterId): void;

  startExploration(options: StartExplorationOptions): Promise<boolean>;
  startMatch(rules?: Partial<MatchRules>): Promise<boolean>;

  pause(): boolean;
  resume(): boolean;
  /** Revive after death in exploration mode. */
  respawn(): boolean;
  /** Leave an unfinished or finished match: abandoning counts as a defeat. */
  abandonMatch(): boolean;
  /** Proceed from the victory/defeat banner to the results screen. */
  showResults(): boolean;
  /** Save (exploration), tear the session down and go to the lobby / main menu. */
  returnToLobby(): Promise<boolean>;
  returnToMainMenu(): Promise<boolean>;

  registerScreen(state: FlowState, screen: FlowScreen): () => void;
  registerLoadStep(step: LoadStep): () => void;
  /** Called when a session is torn down (return to lobby / menu). Use it to free session-owned resources. */
  registerCleanup(id: string, cleanup: FlowCleanup): () => void;
}

export interface CareerStats {
  matchesPlayed: number;
  victories: number;
  kills: number;
  deaths: number;
  bestPlacement: number | null;
  survivalSeconds: number;
}

/** Local, device-only profile (no account). Persists name, outfit, slot, character and career stats. */
export interface IProfileService {
  readonly name: string;
  readonly outfit: string;
  readonly slot: string;
  readonly characterId: CharacterId;
  readonly stats: Readonly<CareerStats>;
  setName(name: string): string;
  setOutfit(outfit: string): void;
  setSlot(slot: string): void;
  setCharacter(id: CharacterId): void;
  recordMatch(result: MatchResult): void;
  recordDeath(): void;
}
