import type { SkillId } from '@/civilization/types';
import type { ExpertSkillId, ExpertSkills } from './types';
import { EXPERT_SKILLS } from './types';

export const MAX_EXPERT_LEVEL = 10;

export function newExpertSkills(): ExpertSkills {
  return Object.fromEntries(EXPERT_SKILLS.map((s) => [s, 0])) as ExpertSkills;
}

/** XP needed to reach `level` (level 1 = 0 xp). Smooth quadratic curve. */
export function xpForLevel(level: number): number { return Math.max(0, (level - 1) ** 2 * 30); }
export function levelFromExpertXp(xp: number): number {
  let lvl = 1;
  while (lvl < MAX_EXPERT_LEVEL && xp >= xpForLevel(lvl + 1)) lvl++;
  return lvl;
}

export const SKILL_LABEL: Readonly<Record<ExpertSkillId, string>> = {
  science: 'Science', medicine: 'Medicine', agriculture: 'Agriculture', construction: 'Construction',
  engineering: 'Engineering', cooking: 'Cooking', crafting: 'Crafting', gathering: 'Gathering',
  hunting: 'Hunting', exploration: 'Exploration', manufacturing: 'Manufacturing', teaching: 'Teaching', leadership: 'Leadership',
};

/** What each skill actually does in the game. Shown in the people panel so the effect is never hidden. */
export const SKILL_EFFECT: Readonly<Record<ExpertSkillId, string>> = {
  science: 'Assists research (faster techs) and slowly produces knowledge at a research table or laboratory.',
  medicine: 'Heals nearby people and the player; required to supervise cracked sleepers; improves community health.',
  agriculture: 'Adds bonus yield to every crop harvest and improves the food index.',
  construction: 'Adds labour to unfinished buildings and repairs damaged ones.',
  engineering: 'Maintains structures, raises infrastructure, and speeds manufacturing.',
  cooking: 'Turns raw ingredients into cooked meals, stretching food stores.',
  crafting: 'Speeds workshop orders and improves the craftsman job.',
  gathering: 'Improves resource-gathering efficiency and cuts waste.',
  hunting: 'Improves hunting and raises settlement safety against wildlife.',
  exploration: 'Widens statue detection range and reveals sleeper locations over time.',
  manufacturing: 'Runs manufactory production lines turning raw goods into tools.',
  teaching: 'Trains nearby people in their skills and raises the education index.',
  leadership: 'Raises morale and cohesion, speeds conflict resolution and improves recruitment.',
};

/** Expert skill -> villager-sim skill that the existing job system already reads for efficiency. */
export const SIM_SKILL_MAP: Readonly<Record<ExpertSkillId, SkillId | null>> = {
  science: null, medicine: 'medicine', agriculture: 'farming', construction: 'building', engineering: 'building',
  cooking: 'crafting', crafting: 'crafting', gathering: 'gathering', hunting: 'hunting', exploration: 'gathering',
  manufacturing: 'crafting', teaching: null, leadership: 'trading',
};

/** Convert expert levels to villager-sim XP so the existing job handlers feel the person's real skill. */
export function simXpFromExpert(level: number): number { return Math.max(0, (level - 1) ** 2 * 25); }

export function bestSkill(skills: ExpertSkills): ExpertSkillId {
  let best: ExpertSkillId = 'gathering';
  let bv = -1;
  for (const s of EXPERT_SKILLS) if (skills[s] > bv) { bv = skills[s]; best = s; }
  return best;
}

/** Plain-language role title from a person's best skills. */
export function roleTitle(skills: ExpertSkills): string {
  const b = bestSkill(skills);
  const titles: Record<ExpertSkillId, string> = {
    science: 'Researcher', medicine: 'Physician', agriculture: 'Farmer', construction: 'Builder', engineering: 'Engineer',
    cooking: 'Cook', crafting: 'Artisan', gathering: 'Forager', hunting: 'Hunter', exploration: 'Scout',
    manufacturing: 'Fabricator', teaching: 'Teacher', leadership: 'Organiser',
  };
  const lvl = skills[b];
  return lvl >= 8 ? `Master ${titles[b]}` : lvl >= 5 ? `Senior ${titles[b]}` : lvl >= 3 ? titles[b] : `Apprentice ${titles[b]}`;
}

export function skillSum(people: readonly ExpertSkills[], skill: ExpertSkillId): number {
  let n = 0;
  for (const p of people) n += p[skill];
  return n;
}
