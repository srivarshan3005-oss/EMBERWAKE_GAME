import type { CharacterId, Vec3 } from '../types';
import type { QualityTier } from './engine';
import type { FlowState, SessionMode } from './flow';
import type { MatchPhase, MatchResult, ParticipantKind } from './match';

/** Foundation events, merged into the canonical GameEvents map (see shared/events.ts). */
declare module '@/shared/events' {
  interface GameEvents {
    'flow:stateChanged': { from: FlowState; to: FlowState; reason?: string };
    'flow:loadProgress': { stage: string; label: string; progress: number };
    'flow:loadFailed': { error: string; stepId: string | null };
    'flow:sessionEnded': { mode: SessionMode };
    /** Revive request after death. Survival (vitals) and combat (health) systems listen and restore the player. */
    'player:respawnRequested': { reason: string };
    'player:respawned': { position: Vec3 };
    'player:characterChanged': { characterId: CharacterId };
    'match:opened': { matchId: string; seed: number; teamSize: number };
    'match:phaseChanged': { from: MatchPhase; to: MatchPhase };
    'match:participantRegistered': { id: string; kind: ParticipantKind; team: string };
    'match:participantEliminated': { id: string; by: string | null; cause: string | null; placement: number | null; aliveRemaining: number };
    'match:finished': { result: MatchResult };
    'match:closed': { matchId: string };
    'engine:error': { source: string; message: string; fatal: boolean };
    'engine:moduleFailed': { id: string; stage: 'init' | 'dependency'; optional: boolean; message: string };
    'engine:moduleQuarantined': { id: string };
    'engine:contextLost': Record<string, never>;
    'engine:contextRestored': Record<string, never>;
    'engine:qualityChanged': { tier: QualityTier; resolutionScale: number; reason: 'settings' | 'adaptive' };
    'settings:changed': { keys: string[] };
    'audio:unlocked': Record<string, never>;
  }
}

export {};
