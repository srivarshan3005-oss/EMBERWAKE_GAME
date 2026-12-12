export interface Vec3 { x: number; y: number; z: number }

export type NeedId = 'hunger' | 'rest' | 'social' | 'health';
/** 0 = critical, 100 = fully satisfied. */
export type Needs = Record<NeedId, number>;

export type SkillId = 'gathering' | 'farming' | 'building' | 'medicine' | 'trading' | 'hunting' | 'husbandry' | 'crafting';
/** Accumulated XP per skill. Level is derived (see skills.ts). */
export type Skills = Record<SkillId, number>;

export type JobId = 'unemployed' | 'gatherer' | 'farmer' | 'builder' | 'healer' | 'merchant' | 'hunter' | 'herder' | 'craftsman';
export type Trait = 'diligent' | 'sociable' | 'hardy' | 'curious' | 'gruff';

export type ActivityType = 'work' | 'eat' | 'sleep' | 'socialize' | 'deliver' | 'idle';

export interface Activity {
  type: ActivityType;
  /** Where the villager must stand to perform the activity. */
  target: Vec3 | null;
  /** Id of a world node / plot / site / villager, depending on job. */
  targetId?: string;
  /** Seconds of work required once arrived (scaled by efficiency at plan time). */
  duration: number;
  elapsed: number;
  /** Free-form data owned by the job handler (must stay JSON-serialisable). */
  data?: Record<string, string | number>;
}

export interface Carry { item: string; qty: number }

export interface Villager {
  id: string;
  name: string;
  position: Vec3;
  needs: Needs;
  skills: Skills;
  traits: Trait[];
  job: JobId;
  /** True when the player chose the job; auto-assignment will not change it. */
  jobLocked: boolean;
  activity: Activity | null;
  carry: Carry | null;
  socialCooldown: number;
  blockedTime: number;
  /** Optional community tag (Phase 8 sets it). */
  community?: string;
  /** Named story character (e.g. 'mira'); set by quests. */
  storyId?: string;
}

export interface SpawnOptions {
  name?: string;
  position: Vec3;
  traits?: Trait[];
  job?: JobId;
  community?: string;
  storyId?: string;
}
