import { evalCond, type WorldQuery } from '@/civilization/conditions';
import { LOCAL_ACTOR, type DialogueChoice, type DialogueNode, type DialogueTree, type DialogueView, type NarrativeCond, type NarrativeEffect, type NarrativeSave } from './types';

export interface QuestState { status: string; stageId: string | null; awaitingChoice: boolean }
export interface EngineEnv {
  query: WorldQuery;
  hour(): number;
  isCompanion(story: string): boolean;
  quest(id: string): QuestState | null;
  /** Applies an effect on behalf of `actor`. Throws are contained by the caller; effects must be idempotent per `source`. */
  apply(effect: NarrativeEffect, source: string, actor: string): void;
}

export function evalNarrative(c: NarrativeCond, env: Pick<EngineEnv, 'query' | 'hour' | 'isCompanion' | 'quest'>): boolean {
  switch (c.t) {
    case 'hour': { const h = env.hour(); return c.from <= c.to ? h >= c.from && h < c.to : h >= c.from || h < c.to; }
    case 'companion': return env.isCompanion(c.story) === (c.on !== false);
    case 'questStage': {
      const q = env.quest(c.quest);
      if (!q) return false;
      return (c.status === undefined || q.status === c.status) && (c.stage === undefined || q.stageId === c.stage) && (c.awaiting === undefined || q.awaitingChoice === c.awaiting);
    }
    case 'nall': return c.of.every((x) => evalNarrative(x, env));
    case 'nany': return c.of.some((x) => evalNarrative(x, env));
    default: return evalCond(c, env.query);
  }
}

/** Throws on dangling node references so a content typo fails tests instead of trapping a player in a dead end. */
export function validateTree(t: DialogueTree): void {
  const ids = new Set(t.nodes.map((n) => n.id));
  if (ids.size !== t.nodes.length) throw new Error(`Dialogue ${t.id}: duplicate node ids`);
  if (!t.entries.length || !t.entries.some((e) => !e.when)) throw new Error(`Dialogue ${t.id}: needs an unconditional fallback entry`);
  for (const e of t.entries) if (!ids.has(e.node)) throw new Error(`Dialogue ${t.id}: entry points at unknown node ${e.node}`);
  for (const n of t.nodes) {
    const cs = n.choices ?? [];
    if (new Set(cs.map((c) => c.id)).size !== cs.length) throw new Error(`Dialogue ${t.id}/${n.id}: duplicate choice ids`);
    for (const c of cs) {
      if (c.next !== null && !ids.has(c.next)) throw new Error(`Dialogue ${t.id}/${n.id}/${c.id}: unknown next ${c.next}`);
      if (c.id.includes(':') || c.id.length > 40) throw new Error(`Dialogue ${t.id}/${n.id}/${c.id}: choice ids may not contain ':' or exceed 40 characters`);
    }
    // A node with choices where all can be gated away would trap the player; require an always-available way out.
    if (cs.length && !cs.some((c) => !c.requires && !c.once)) throw new Error(`Dialogue ${t.id}/${n.id}: needs at least one ungated, repeatable choice`);
  }
}

interface Session { tree: DialogueTree; node: DialogueNode; rev: number }
const MAX_SESSIONS = 8;

/**
 * Pure branching-dialogue state machine with one independent session per actor (the local player and each co-op guest).
 * Effects go through `env.apply` (the WorldSystem), so consequences are real. `once` choices and first-visit node
 * effects are shared by the whole world and persisted, so no reward can be claimed twice by any actor.
 */
export class DialogueEngine {
  private readonly trees = new Map<string, DialogueTree>();
  private seen = new Set<string>();
  private picked = new Set<string>();
  private sessions = new Map<string, Session>();

  constructor(private readonly env: EngineEnv, trees: readonly DialogueTree[]) {
    for (const t of trees) { validateTree(t); this.trees.set(t.character, t); }
  }

  hasTree(character: string): boolean { return this.trees.has(character); }
  isActive(actor = LOCAL_ACTOR): boolean { return this.sessions.has(actor); }
  sessionCharacter(actor = LOCAL_ACTOR): string | null { return this.sessions.get(actor)?.tree.character ?? null; }
  sessionRev(actor = LOCAL_ACTOR): number { return this.sessions.get(actor)?.rev ?? -1; }

  begin(character: string, actor = LOCAL_ACTOR): DialogueView | null {
    const tree = this.trees.get(character);
    if (!tree) return null;
    if (!this.sessions.has(actor) && this.sessions.size >= MAX_SESSIONS) return null;
    const entry = tree.entries.find((e) => !e.when || evalNarrative(e.when, this.env)) as DialogueTree['entries'][number];
    return this.enter(tree, entry.node, actor, 0);
  }

  /** `expectedRev`, when given, must equal the session revision: it rejects stale, duplicated or replayed steps. */
  choose(choiceId: string, actor = LOCAL_ACTOR, expectedRev?: number): DialogueView | null {
    const s = this.sessions.get(actor);
    if (!s) return null;
    if (expectedRev !== undefined && expectedRev !== s.rev) return this.view(actor);
    const c = (s.node.choices ?? []).find((x) => x.id === choiceId);
    if (!c || !this.available(s.tree, s.node, c)) return this.view(actor);
    this.picked.add(`${s.tree.id}:${s.node.id}:${c.id}`);
    for (const e of c.effects ?? []) this.env.apply(e, `dialogue:${s.tree.id}`, actor);
    if (c.next === null) { this.sessions.delete(actor); return { tree: s.tree.id, node: s.node.id, speaker: s.tree.name, text: '', rev: s.rev + 1, choices: [], ended: true }; }
    return this.enter(s.tree, c.next, actor, s.rev + 1);
  }

  end(actor = LOCAL_ACTOR): void { this.sessions.delete(actor); }
  endAll(): void { this.sessions.clear(); }

  view(actor = LOCAL_ACTOR): DialogueView | null {
    const s = this.sessions.get(actor);
    if (!s) return null;
    const { tree, node } = s;
    const text = node.variants?.find((v) => evalNarrative(v.when, this.env))?.text ?? node.text;
    const choices = (node.choices ?? []).filter((c) => !(c.once && this.picked.has(`${tree.id}:${node.id}:${c.id}`)))
      .map((c) => ({ id: c.id, text: c.text, ...(c.hint ? { hint: c.hint } : {}), available: !c.requires || evalNarrative(c.requires, this.env) }));
    return { tree: tree.id, node: node.id, speaker: tree.name, text, rev: s.rev, choices, ended: choices.length === 0 };
  }

  private available(tree: DialogueTree, node: DialogueNode, c: DialogueChoice): boolean {
    if (c.once && this.picked.has(`${tree.id}:${node.id}:${c.id}`)) return false;
    return !c.requires || evalNarrative(c.requires, this.env);
  }

  private enter(tree: DialogueTree, nodeId: string, actor: string, rev: number): DialogueView {
    const node = tree.nodes.find((n) => n.id === nodeId) as DialogueNode;
    this.sessions.set(actor, { tree, node, rev });
    const key = `${tree.id}:${node.id}`;
    // Node effects apply the first time the node is reached, so re-asking a question never re-pays a reward.
    if (!this.seen.has(key)) { this.seen.add(key); for (const e of node.effects ?? []) this.env.apply(e, `dialogue:${tree.id}`, actor); }
    return this.view(actor) as DialogueView;
  }

  hasSeen(treeId: string, nodeId: string): boolean { return this.seen.has(`${treeId}:${nodeId}`); }

  serialize(): Pick<NarrativeSave, 'seen' | 'picked'> { return { seen: [...this.seen].sort(), picked: [...this.picked].sort() }; }
  /** Unknown ids are kept out so a save from a different content version cannot poison state. */
  deserialize(s: Pick<NarrativeSave, 'seen' | 'picked'>): void {
    const known = new Set<string>(), knownChoices = new Set<string>();
    for (const t of this.trees.values()) for (const n of t.nodes) { known.add(`${t.id}:${n.id}`); for (const c of n.choices ?? []) knownChoices.add(`${t.id}:${n.id}:${c.id}`); }
    this.seen = new Set((Array.isArray(s.seen) ? s.seen : []).filter((x): x is string => typeof x === 'string' && known.has(x)));
    this.picked = new Set((Array.isArray(s.picked) ? s.picked : []).filter((x): x is string => typeof x === 'string' && knownChoices.has(x)));
    this.sessions.clear();
  }
  reset(): void { this.seen.clear(); this.picked.clear(); this.sessions.clear(); }
}
