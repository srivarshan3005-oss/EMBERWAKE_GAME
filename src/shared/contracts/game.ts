import type { EraId, GamePhase } from '../types';

export interface IGameState {
  readonly phase: GamePhase;
  readonly era: EraId;
  readonly playtimeSeconds: number;
  setPhase(phase: GamePhase): void;
  /** Claude 2's technology system calls this when an era is reached. Eras only advance. */
  setEra(era: EraId): void;
}

export interface IUiService {
  /** Root overlay element. Append your panels here; it ignores pointer events by default. */
  readonly root: HTMLElement;
  toast(message: string, kind?: 'info' | 'success' | 'warning'): void;
}
