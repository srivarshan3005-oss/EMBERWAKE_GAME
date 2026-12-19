import type { Cond } from '@/civilization/conditions';
import type { Effect } from '@/civilization/quests';

/** Hour-of-day condition (dialogue and schedules). Hours are in [0, 24); `from > to` wraps midnight. */
export type HourCond = { t: 'hour'; from: number; to: number };
export type QuestStageCond = { t: 'questStage'; quest: string; status?: 'available' | 'active' | 'completed' | 'failed'; stage?: string; awaiting?: boolean };
export type NarrativeCond = Cond | HourCond | QuestStageCond | { t: 'companion'; story: string; on?: boolean } | { t: 'nall'; of: NarrativeCond[] } | { t: 'nany'; of: NarrativeCond[] };

/** Everything a quest can do, plus companion control and quest acceptance. */
export type NarrativeEffect =
  | Effect
  | { t: 'companion'; story: string; on: boolean }
  | { t: 'accept'; quest: string }
  /** Resolves a pending quest choice (only if that quest is actually waiting for it). */
  | { t: 'questChoice'; quest: string; choice: string };

export interface DialogueChoice {
  id: string; text: string;
  requires?: NarrativeCond;
  effects?: NarrativeEffect[];
  /** Node to move to; null ends the conversation. */
  next: string | null;
  /** Can only be picked once per save (shown only until used). */
  once?: boolean;
  /** Short, honest note about what this choice changes ("Mira will remember this"). */
  hint?: string;
}
export interface DialogueNode {
  id: string; text: string;
  /** First variant whose condition holds replaces `text`: lines respond to world and story state. */
  variants?: Array<{ when: NarrativeCond; text: string }>;
  effects?: NarrativeEffect[];
  choices?: DialogueChoice[];
}
export interface DialogueTree {
  id: string; character: string; name: string;
  /** First matching entry decides where a conversation starts. */
  entries: Array<{ when?: NarrativeCond; node: string }>;
  nodes: DialogueNode[];
}

export interface DialogueView {
  tree: string; node: string; speaker: string; text: string;
  /** Increments with every step of a conversation; remote requests must quote it so stale or replayed steps are rejected. */
  rev: number;
  choices: Array<{ id: string; text: string; hint?: string; available: boolean }>;
  ended: boolean;
}

export interface NarrativeSave {
  version: 1 | 2;
  seen: string[]; picked: string[]; talked: Record<string, number>; encounters: string[]; milestones: string[]; lastTalkDay: Record<string, number>;
  /** v2: who recruited each companion, and the ledger of one-time site-discovery rewards already paid. */
  companionOwner?: Record<string, string>; siteRewards?: string[];
}

export type RemoteOp = 'begin' | 'choose' | 'end' | 'quest-accept' | 'quest-choose' | 'companion-off';
export const REMOTE_OPS: readonly RemoteOp[] = ['begin', 'choose', 'end', 'quest-accept', 'quest-choose', 'companion-off'];
export const LOCAL_ACTOR = 'local';

export type BondLevel = 'acquaintance' | 'confidant' | 'devoted';
export const BOND_LEVELS: ReadonlyArray<{ level: BondLevel; trust: number }> = [
  { level: 'acquaintance', trust: 12 }, { level: 'confidant', trust: 30 }, { level: 'devoted', trust: 60 },
];
