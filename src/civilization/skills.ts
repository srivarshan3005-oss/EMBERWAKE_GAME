import type { SkillId, Skills, Villager } from './types';

export const MAX_SKILL_LEVEL = 20;
export const SKILL_IDS: readonly SkillId[] = ['gathering', 'farming', 'building', 'medicine', 'trading', 'hunting', 'husbandry', 'crafting'];

export function newSkills(): Skills { return { gathering: 0, farming: 0, building: 0, medicine: 0, trading: 0, hunting: 0, husbandry: 0, crafting: 0 }; }

export function levelFromXp(xp: number): number {
  return Math.min(MAX_SKILL_LEVEL, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 25)));
}

/** Work-speed / yield multiplier for a skill level (level 1 = 1.0). */
export function efficiency(level: number): number { return 1 + 0.08 * (level - 1); }

export function skillLevel(v: Villager, skill: SkillId): number { return levelFromXp(v.skills[skill]); }

/** Adds XP; returns the new level if a level-up occurred, else null. */
export function addXp(v: Villager, skill: SkillId, amount: number): number | null {
  const before = levelFromXp(v.skills[skill]);
  v.skills[skill] += Math.max(0, amount);
  const after = levelFromXp(v.skills[skill]);
  return after > before ? after : null;
}
