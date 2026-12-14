import type { MatchRules } from '@/shared/contracts/match';

/** Default battle royale rules. Offline solo matches are pausable; online modes must override `pausable`. */
export const DEFAULT_MATCH_RULES: Readonly<MatchRules> = Object.freeze({
  maxParticipants: 50,
  teamSize: 1,
  minTeamsForVictory: 2,
  preparationSeconds: 15,
  pausable: true,
  lockControlsDuringPreparation: false,
  seed: null,
});

export function resolveMatchRules(overrides: Partial<MatchRules> = {}): MatchRules {
  const clampInt = (value: number | undefined, fallback: number, min: number, max: number): number =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value as number))) : fallback;
  const d = DEFAULT_MATCH_RULES;
  return {
    maxParticipants: clampInt(overrides.maxParticipants, d.maxParticipants, 2, 100),
    teamSize: clampInt(overrides.teamSize, d.teamSize, 1, 6),
    minTeamsForVictory: clampInt(overrides.minTeamsForVictory, d.minTeamsForVictory, 2, 100),
    preparationSeconds: clampInt(overrides.preparationSeconds, d.preparationSeconds, 0, 300),
    pausable: overrides.pausable ?? d.pausable,
    lockControlsDuringPreparation: overrides.lockControlsDuringPreparation ?? d.lockControlsDuringPreparation,
    seed: overrides.seed === undefined || overrides.seed === null || !Number.isFinite(overrides.seed) ? null : overrides.seed >>> 0,
  };
}
