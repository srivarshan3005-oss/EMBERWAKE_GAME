import type { JobId, Trait, Vec3 } from '@/civilization/types';

/** Thirteen human skills. They are richer than the villager sim's eight job skills and drive real gameplay effects (see expertise.ts). */
export type ExpertSkillId =
  | 'science' | 'medicine' | 'agriculture' | 'construction' | 'engineering' | 'cooking' | 'crafting'
  | 'gathering' | 'hunting' | 'exploration' | 'manufacturing' | 'teaching' | 'leadership';

export const EXPERT_SKILLS: readonly ExpertSkillId[] = [
  'science', 'medicine', 'agriculture', 'construction', 'engineering', 'cooking', 'crafting',
  'gathering', 'hunting', 'exploration', 'manufacturing', 'teaching', 'leadership',
];

export type ExpertSkills = Record<ExpertSkillId, number>;

/** How badly the stone shell has weathered. Worse condition needs more advanced science. */
export type StatueCondition = 'sound' | 'weathered' | 'cracked' | 'fragmentary';
export const CONDITION_ORDER: readonly StatueCondition[] = ['sound', 'weathered', 'cracked', 'fragmentary'];

export type DiscoveryKind = 'open_field' | 'ruin' | 'cave' | 'shoreline' | 'wreck' | 'grove' | 'summit' | 'vault';

export type RegionKey =
  | 'verdant_expanse' | 'ironback_highlands' | 'silverflow_basin' | 'endless_coast'
  | 'sunken_plains' | 'mistveil_wetlands' | 'forgotten_reach';

export type HairStyle = 'short' | 'long' | 'tied' | 'cropped' | 'curly' | 'bald';

export interface Appearance {
  skin: number; hair: number; outfit: number; accent: number;
  /** 0.9 .. 1.1 */ height: number;
  /** 0.9 .. 1.15 */ build: number;
  hairStyle: HairStyle;
}

export interface CharacterLines {
  /** First words after waking. */
  waking: string;
  /** Casual chatter, picked by mood. */
  chat: readonly string[];
  /** When asked about their past. */
  past: string;
  /** What they say when asked to share what they know. */
  teach: string;
  /** Reaction to danger. */
  danger: string;
  /** When asked about work. */
  work: string;
}

export interface PersonalMissionDef {
  id: string;
  title: string;
  text: string;
  /** Needs at least this much trust with the player. */
  minTrust: number;
  objectives: readonly MissionObjective[];
  reward: MissionReward;
}

/** An original character. All names, backgrounds and dialogue are authored for EMBERWAKE. */
export interface CharacterDef {
  id: string;
  name: string;
  epithet: string;
  age: number;
  appearance: Appearance;
  traits: readonly Trait[];
  temperament: string;
  quirk: string;
  background: string;
  formerOccupation: string;
  skills: Partial<ExpertSkills>;
  knowledge: readonly string[];
  preferredJob: JobId;
  likes: readonly string[];
  dislikes: readonly string[];
  equipment: readonly { itemId: string; qty: number }[];
  region: RegionKey;
  discovery: DiscoveryKind;
  condition: StatueCondition;
  discoveryHint: string;
  lines: CharacterLines;
  personal?: PersonalMissionDef;
}

export interface PetrifiedHuman {
  id: string;
  characterId: string;
  position: Vec3;
  region: RegionKey;
  discovery: DiscoveryKind;
  condition: StatueCondition;
  /** Tissue sample collected (feeds the Stone Skin Survey). */
  sampled: boolean;
  discovered: boolean;
  /** Fragmentary statues must be mended before they can be treated. */
  mended: boolean;
  /** 0..1 progress of an in-progress revival ceremony. */
  reviving: number;
  revived: boolean;
  /** Real-time age of discovery in game days. */
  discoveredDay: number | null;
}

export interface RevivedRecord {
  characterId: string;
  villagerId: string;
  day: number;
  statueId: string;
}

export interface CharacterRuntime {
  characterId: string;
  villagerId: string;
  expert: ExpertSkills;
  expertXp: ExpertSkills;
  /** Coarse activity label for UI (derived from the sim each tick). */
  activityLabel: string;
  mood: number; // 0..100
  equipment: Array<{ itemId: string; qty: number }>;
  knowledgeShared: boolean;
  personalState: 'locked' | 'offered' | 'active' | 'done';
  talkedDay: number;
  lastTaughtDay: number;
  role: string;
}

export type MissionCategory = 'main' | 'side' | 'character' | 'exploration' | 'science' | 'settlement';

export type MissionObjective =
  | { kind: 'discover'; count: number; label: string; characterId?: string; region?: RegionKey }
  | { kind: 'regions'; count: number; label: string }
  | { kind: 'revive'; count: number; label: string; characterId?: string; condition?: StatueCondition }
  | { kind: 'population'; count: number; label: string }
  | { kind: 'tech'; techId: string; label: string }
  | { kind: 'build'; blueprintId: string; count: number; label: string }
  | { kind: 'metric'; metric: CivMetricId; value: number; label: string }
  | { kind: 'stock'; item: string; count: number; label: string }
  | { kind: 'talk'; characterId: string; label: string }
  | { kind: 'sample'; count: number; label: string }
  | { kind: 'experiment'; experimentId: string; label: string }
  | { kind: 'event'; name: string; count: number; label: string }
  | { kind: 'tier'; tier: number; label: string }
  | { kind: 'job'; job: JobId; count: number; label: string }
  | { kind: 'friends'; count: number; label: string };

export interface MissionReward {
  items?: readonly { itemId: string; qty: number }[];
  stockpile?: readonly { itemId: string; qty: number }[];
  knowledge?: number;
  reputation?: number;
  trust?: number;
  lore?: string;
  flag?: string;
  text?: string;
}

export interface MissionDef {
  id: string;
  title: string;
  category: MissionCategory;
  giver: string;
  text: string;
  /** Completion text shown in the journal. */
  outro: string;
  requires: readonly string[];
  objectives: readonly MissionObjective[];
  reward: MissionReward;
  /** Optional: a character who must be alive in the settlement for this mission to appear. */
  needsCharacter?: string;
  /** Hand-written cutscene beats shown when the mission starts/completes. */
  cutsceneStart?: readonly string[];
  cutsceneEnd?: readonly string[];
}

export type MissionStatus = 'locked' | 'active' | 'completed';

export type CivMetricId =
  | 'population' | 'housing' | 'food' | 'water' | 'safety' | 'health' | 'education'
  | 'technology' | 'production' | 'infrastructure' | 'cohesion';

export const CIV_METRICS: readonly CivMetricId[] = [
  'population', 'housing', 'food', 'water', 'safety', 'health', 'education', 'technology', 'production', 'infrastructure', 'cohesion',
];

export interface CivReport {
  metrics: Record<CivMetricId, number>;
  /** 0..100 weighted composite. */
  index: number;
  tier: number;
  tierName: string;
  nextTierName: string | null;
  nextTierNeeds: string[];
  populationCap: number;
  revived: number;
  totalSleepers: number;
}

export interface Facts {
  discovered: Set<string>;
  discoveredByRegion: Map<string, number>;
  regionsVisited: number;
  revived: Set<string>;
  revivedConditions: Map<string, number>;
  population: number;
  techs: Set<string>;
  builds: Map<string, number>;
  metrics: Record<CivMetricId, number>;
  tier: number;
  stock: (item: string) => number;
  talked: Set<string>;
  samples: number;
  experiments: Set<string>;
  events: Map<string, number>;
  jobs: Map<string, number>;
  friends: number;
}
