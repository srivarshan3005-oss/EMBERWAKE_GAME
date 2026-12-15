import type { GamePhase } from '@/shared/types';
import type { FlowState, SessionMode } from '@/shared/contracts/flow';
import type { InputContextId } from '@/shared/contracts/input';

const TRANSITIONS: Readonly<Record<FlowState, readonly FlowState[]>> = {
  boot: ['mainMenu'],
  mainMenu: ['lobby', 'worldLoading'],
  lobby: ['characterSelect', 'worldLoading', 'mainMenu'],
  characterSelect: ['lobby', 'mainMenu'],
  worldLoading: ['exploration', 'matchPreparation', 'lobby', 'mainMenu'],
  exploration: ['paused', 'playerDead', 'lobby', 'mainMenu'],
  matchPreparation: ['matchActive', 'paused', 'playerDead', 'victory', 'defeat'],
  matchActive: ['paused', 'playerDead', 'victory', 'defeat'],
  paused: ['exploration', 'matchPreparation', 'matchActive', 'lobby', 'mainMenu', 'defeat'],
  playerDead: ['exploration', 'victory', 'defeat', 'lobby', 'mainMenu'],
  victory: ['results'],
  defeat: ['results'],
  results: ['returningToLobby'],
  returningToLobby: ['lobby', 'mainMenu'],
};

const GAMEPLAY_STATES: ReadonlySet<FlowState> = new Set(['exploration', 'matchPreparation', 'matchActive']);
const MATCH_STATES: ReadonlySet<FlowState> = new Set(['matchPreparation', 'matchActive']);

/** The coarse phase every legacy system keys off. `playerDead` keeps simulating: the world goes on without you. */
export function phaseFor(state: FlowState): GamePhase {
  switch (state) {
    case 'boot':
      return 'boot';
    case 'exploration':
    case 'matchPreparation':
    case 'matchActive':
    case 'playerDead':
      return 'playing';
    case 'paused':
    case 'victory':
    case 'defeat':
    case 'results':
      return 'paused';
    default:
      return 'menu';
  }
}

export function inputContextFor(state: FlowState): InputContextId {
  if (GAMEPLAY_STATES.has(state)) return 'gameplay';
  return state === 'playerDead' ? 'dead' : 'menu';
}

export function isGameplayState(state: FlowState): boolean {
  return GAMEPLAY_STATES.has(state);
}

export function isMatchState(state: FlowState): boolean {
  return MATCH_STATES.has(state);
}

export interface FlowChange {
  from: FlowState;
  to: FlowState;
  reason?: string;
}

/**
 * Pure transition table + guards. It knows nothing about the DOM, the world or the save system, so every
 * rule below is unit-tested and the controller on top of it only has to do work, never to decide legality.
 */
export class FlowMachine {
  private current: FlowState = 'boot';
  private before: FlowState = 'boot';
  private pausedOrigin: FlowState | null = null;
  private sessionMode: SessionMode | null = null;
  private allowPause = true;
  private readonly listeners = new Set<(change: FlowChange) => void>();

  get state(): FlowState {
    return this.current;
  }

  get previousState(): FlowState {
    return this.before;
  }

  get pausedFrom(): FlowState | null {
    return this.pausedOrigin;
  }

  get mode(): SessionMode | null {
    return this.sessionMode;
  }

  setMode(mode: SessionMode | null, options: { pausable?: boolean } = {}): void {
    this.sessionMode = mode;
    this.allowPause = options.pausable ?? true;
  }

  onChange(listener: (change: FlowChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  can(to: FlowState): boolean {
    const from = this.current;
    if (!TRANSITIONS[from].includes(to)) return false;
    switch (from) {
      case 'paused': {
        const origin = this.pausedOrigin;
        if (to === 'exploration' || to === 'matchPreparation' || to === 'matchActive') return to === origin;
        if (to === 'defeat') return origin !== null && MATCH_STATES.has(origin);
        // Leaving to a menu from a match is an abandon: it must go through defeat/results so stats are recorded.
        return origin === 'exploration';
      }
      case 'playerDead':
        if (to === 'exploration' || to === 'lobby' || to === 'mainMenu') return this.sessionMode === 'exploration';
        return this.sessionMode === 'battleRoyale';
      case 'exploration':
        return to === 'paused' ? this.allowPause : true;
      case 'matchPreparation':
      case 'matchActive':
        return to === 'paused' ? this.allowPause : true;
      case 'worldLoading':
        if (to === 'exploration') return this.sessionMode === 'exploration';
        if (to === 'matchPreparation') return this.sessionMode === 'battleRoyale';
        return true;
      default:
        return true;
    }
  }

  request(to: FlowState, reason?: string): boolean {
    if (!this.can(to)) return false;
    this.commit(to, reason);
    return true;
  }

  /** Reconciliation only (another system changed the coarse phase directly). Skips legality checks. */
  force(to: FlowState, reason?: string): void {
    if (to === this.current) return;
    this.commit(to, reason);
  }

  private commit(to: FlowState, reason?: string): void {
    const from = this.current;
    this.before = from;
    this.pausedOrigin = to === 'paused' ? (isGameplayState(from) ? from : this.pausedOrigin ?? 'exploration') : null;
    this.current = to;
    const change: FlowChange = reason === undefined ? { from, to } : { from, to, reason };
    for (const listener of [...this.listeners]) listener(change);
  }
}
