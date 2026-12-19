import { evalCond, type Cond, type WorldQuery } from './conditions';
import type { EventPort } from './ports';
import type { Rng } from './rng';
import type { TribeId } from './tribes';
import type { JobId, Trait } from './types';
import type { WorldEventKind } from './worldevents';

export type QuestCategory = 'main' | 'side' | 'exploration' | 'survival' | 'civilization' | 'science' | 'diplomacy' | 'npc' | 'wildlife' | 'event';

export type Effect =
  | { t: 'item'; item: string; qty: number } | { t: 'consume'; item: string; qty: number }
  | { t: 'standing'; tribe: TribeId; affinity: number; trust: number } | { t: 'trust'; amount: number }
  | { t: 'flag'; flag: string; value?: boolean } | { t: 'unlock'; quest: string } | { t: 'lore'; id: string } | { t: 'site'; id: string }
  | { t: 'spawn'; name: string; storyId: string; traits?: Trait[]; job?: JobId } | { t: 'event'; kind: WorldEventKind; region?: string; tribe?: TribeId; severity?: number }
  | { t: 'routeSafety'; tribe: TribeId; delta: number } | { t: 'fulfillAid'; request: string } | { t: 'history'; text: string }
  | { t: 'ending' } | { t: 'feedVillager'; villager: string; qty: number } | { t: 'reconcile'; a: string; b: string }
  | { t: 'skillxp'; storyId: string; skill: 'medicine' | 'building' | 'hunting' | 'trading' | 'gathering' | 'farming' | 'husbandry'; xp: number }
  | { t: 'reintroduce'; species: string; region: string; count: number } | { t: 'treatOutbreak'; doses: number }
  /** Adjusts the bond between the player and the named story character (no-op if they are not in the settlement). */
  | { t: 'bond'; story: string; affinity: number; trust: number };

export interface Objective {
  id: string; text: string; optional?: boolean;
  /** State objective: satisfied whenever the condition holds. */
  cond?: Cond;
  /** Event objective: counts matching events (payload keys must equal `match`). */
  event?: { type: string; match?: Record<string, string | number | boolean> }; count?: number;
}
export interface Choice { id: string; text: string; requires?: Cond; effects: Effect[]; next: string | null; outcome?: string }
export interface Stage {
  id: string; title: string; text: string; objectives: Objective[]; onStart?: Effect[]; onComplete?: Effect[];
  choices?: Choice[]; next?: string | null; timeLimitDays?: number; onTimeout?: string | null; failIf?: Cond; failText?: string;
}
export interface QuestDef {
  id: string; title: string; category: QuestCategory; summary: string; giver?: string; tribe?: TribeId;
  requires?: Cond[]; autoStart?: boolean; repeatable?: boolean; start: string; stages: Stage[];
  /** For generated quests: only one quest per key may be open at a time. */
  dedupe?: string; expiresDay?: number;
}

export type QuestStatus = 'available' | 'active' | 'completed' | 'failed' | 'abandoned';
export interface QuestInstance {
  id: string; defId: string; def?: QuestDef; status: QuestStatus; stageId: string | null; progress: Record<string, number>;
  startedDay: number | null; stageStartDay: number | null; awaitingChoice: boolean; choices: string[]; outcome: string | null; endedDay: number | null; availableDay: number;
}
export interface QuestSave { version: number; instances: QuestInstance[]; nextGen: number; rngState: number }

export interface QuestEnv {
  query: WorldQuery;
  apply: (effect: Effect, inst: QuestInstance) => void;
  events: EventPort;
  history: (kind: string, text: string) => void;
}
export interface JournalEntry {
  id: string; title: string; category: QuestCategory; status: QuestStatus; stage: string | null; stageText: string; awaitingChoice: boolean;
  choices: Array<{ id: string; text: string; available: boolean }>; objectives: Array<{ id: string; text: string; done: boolean; progress: number; target: number; optional: boolean }>;
  daysLeft: number | null;
}

const MAX_OPEN_GENERATED = 4;

export class QuestSystem {
  private defs = new Map<string, QuestDef>();
  private inst = new Map<string, QuestInstance>();
  nextGen = 1;
  private busy = false;

  constructor(private readonly env: QuestEnv, defs: readonly QuestDef[], readonly rng: Rng) {
    for (const d of defs) this.register(d);
  }

  /** Reseeds generated quest content for a newly created world. */
  reseed(seed: number): void { this.rng.state = ((seed >>> 0) ^ 0xa5a5a5a5) >>> 0; }

  register(d: QuestDef): void {
    if (!d.stages.some((s) => s.id === d.start)) throw new Error(`Quest ${d.id}: start stage "${d.start}" missing`);
    const ids = new Set(d.stages.map((s) => s.id));
    for (const s of d.stages) {
      for (const n of [s.next, s.onTimeout, ...(s.choices ?? []).map((c) => c.next)]) if (n && !ids.has(n)) throw new Error(`Quest ${d.id}: stage ${s.id} points at unknown stage "${n}"`);
    }
    this.defs.set(d.id, d);
  }
  def(id: string): QuestDef | undefined { return this.inst.get(id)?.def ?? this.defs.get(id); }
  private defOf(i: QuestInstance): QuestDef { const d = i.def ?? this.defs.get(i.defId); if (!d) throw new Error(`Unknown quest ${i.defId}`); return d; }
  get(id: string): QuestInstance | undefined { const i = this.inst.get(id); return i ? JSON.parse(JSON.stringify(i)) as QuestInstance : undefined; }
  list(status?: QuestStatus): QuestInstance[] { return [...this.inst.values()].filter((i) => !status || i.status === status).map((i) => JSON.parse(JSON.stringify(i)) as QuestInstance); }
  isDone(id: string): boolean { return this.inst.get(id)?.status === 'completed'; }
  outcomeOf(id: string): string | null { return this.inst.get(id)?.outcome ?? null; }
  completedCount(): number { let n = 0; for (const i of this.inst.values()) if (i.status === 'completed') n++; return n; }
  private stage(i: QuestInstance): Stage | undefined { return i.stageId ? this.defOf(i).stages.find((s) => s.id === i.stageId) : undefined; }

  // ---- lifecycle ---------------------------------------------------------
  /** Makes quests available when their requirements hold. Safe to call often. */
  refresh(): void {
    const day = this.env.query.day();
    for (const d of this.defs.values()) {
      const existing = this.inst.get(d.id);
      if (existing && !(d.repeatable && existing.status === 'completed')) continue;
      if (d.requires && !d.requires.every((c) => evalCond(c, this.env.query))) continue;
      const i: QuestInstance = { id: d.id, defId: d.id, status: 'available', stageId: null, progress: {}, startedDay: null, stageStartDay: null, awaitingChoice: false, choices: [], outcome: null, endedDay: null, availableDay: day };
      this.inst.set(d.id, i);
      this.env.events.emit('quest:available', { id: d.id, title: d.title });
      if (d.autoStart) this.accept(d.id);
    }
  }

  /** Adds a generated quest (def embedded in the instance so saves never depend on the generator). */
  addGenerated(def: QuestDef): boolean {
    const open = [...this.inst.values()].filter((i) => i.def && (i.status === 'available' || i.status === 'active'));
    if (open.length >= MAX_OPEN_GENERATED) return false;
    if (def.dedupe && open.some((i) => i.def?.dedupe === def.dedupe)) return false;
    if (this.inst.has(def.id)) return false;
    this.register(def);
    this.defs.delete(def.id);
    const day = this.env.query.day();
    this.inst.set(def.id, { id: def.id, defId: def.id, def, status: 'available', stageId: null, progress: {}, startedDay: null, stageStartDay: null, awaitingChoice: false, choices: [], outcome: null, endedDay: null, availableDay: day });
    this.env.events.emit('quest:available', { id: def.id, title: def.title });
    return true;
  }
  generatedOpen(): number { return [...this.inst.values()].filter((i) => i.def && (i.status === 'available' || i.status === 'active')).length; }
  hasOpenDedupe(key: string): boolean { return [...this.inst.values()].some((i) => i.def?.dedupe === key && (i.status === 'available' || i.status === 'active')); }

  accept(id: string): boolean {
    const i = this.inst.get(id);
    if (!i || i.status !== 'available') return false;
    const d = this.defOf(i), day = this.env.query.day();
    i.status = 'active'; i.startedDay = day; i.progress = {}; i.choices = []; i.outcome = null;
    this.env.events.emit('quest:started', { id, title: d.title });
    this.enter(i, d.start);
    return true;
  }

  abandon(id: string): boolean {
    const i = this.inst.get(id);
    if (!i || i.status !== 'active' || this.defOf(i).category === 'main') return false;
    i.status = 'abandoned'; i.endedDay = this.env.query.day(); i.stageId = null;
    if (!i.def) { i.status = 'available'; i.endedDay = null; i.progress = {}; i.startedDay = null; }
    return true;
  }

  choose(id: string, choiceId: string): { ok: boolean; reason?: string } {
    const i = this.inst.get(id);
    if (!i || i.status !== 'active' || !i.awaitingChoice) return { ok: false, reason: 'noChoicePending' };
    const st = this.stage(i), c = st?.choices?.find((x) => x.id === choiceId);
    if (!st || !c) return { ok: false, reason: 'unknownChoice' };
    if (c.requires && !evalCond(c.requires, this.env.query)) return { ok: false, reason: 'requirementNotMet' };
    i.awaitingChoice = false; i.choices.push(choiceId);
    for (const e of c.effects) this.env.apply(e, i);
    if (c.next) this.enter(i, c.next); else this.finish(i, 'completed', c.outcome ?? choiceId);
    return { ok: true };
  }

  private enter(i: QuestInstance, stageId: string): void {
    const d = this.defOf(i), st = d.stages.find((s) => s.id === stageId) as Stage;
    i.stageId = stageId; i.stageStartDay = this.env.query.day(); i.progress = {}; i.awaitingChoice = false;
    this.env.events.emit('quest:stageAdvanced', { id: i.id, stage: stageId });
    for (const e of st.onStart ?? []) this.env.apply(e, i);
    this.check(i);
  }

  private finish(i: QuestInstance, status: 'completed' | 'failed', outcome: string): void {
    const d = this.defOf(i);
    i.status = status; i.outcome = outcome; i.endedDay = this.env.query.day(); i.awaitingChoice = false;
    this.env.history('quest', `${status === 'completed' ? 'Completed' : 'Failed'}: ${d.title} (${outcome}).`);
    if (status === 'completed') this.env.events.emit('quest:completed', { id: i.id, title: d.title, outcome });
    else this.env.events.emit('quest:failed', { id: i.id, title: d.title, reason: outcome });
  }

  private objDone(i: QuestInstance, o: Objective): boolean {
    if (o.cond) return evalCond(o.cond, this.env.query);
    return (i.progress[o.id] ?? 0) >= (o.count ?? 1);
  }

  /** Evaluates one active quest: failure, objective completion, stage advance. */
  private check(i: QuestInstance): void {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let guard = 0; guard < 12 && i.status === 'active' && !i.awaitingChoice; guard++) {
        const st = this.stage(i);
        if (!st) return;
        if (st.failIf && evalCond(st.failIf, this.env.query)) { this.finish(i, 'failed', st.failText ?? 'failed'); return; }
        if (!st.objectives.every((o) => o.optional || this.objDone(i, o))) return;
        for (const e of st.onComplete ?? []) this.env.apply(e, i);
        if (st.choices?.length) { i.awaitingChoice = true; return; }
        if (st.next) this.enter(i, st.next); else { this.finish(i, 'completed', i.choices.at(-1) ?? 'done'); return; }
      }
    } finally { this.busy = false; }
  }

  // ---- inputs -------------------------------------------------------------
  onEvent(type: string, payload: Record<string, unknown>): void {
    for (const i of this.inst.values()) {
      if (i.status !== 'active' || i.awaitingChoice) continue;
      const st = this.stage(i);
      if (!st) continue;
      for (const o of st.objectives) {
        if (!o.event || o.event.type !== type) continue;
        if (o.event.match && !Object.entries(o.event.match).every(([k, v]) => payload[k] === v)) continue;
        i.progress[o.id] = Math.min(o.count ?? 1, (i.progress[o.id] ?? 0) + 1);
      }
      this.check(i);
    }
  }

  /** Re-evaluate every active quest (state objectives, reach conditions). */
  evaluate(): void { for (const i of [...this.inst.values()]) if (i.status === 'active') this.check(i); }

  dailyUpdate(): void {
    const day = this.env.query.day();
    for (const i of [...this.inst.values()]) {
      const d = this.defOf(i);
      if (i.status === 'available' && d.expiresDay !== undefined && d.expiresDay <= day) { i.status = 'failed'; i.outcome = 'expired'; i.endedDay = day; continue; }
      if (i.status !== 'active' || i.awaitingChoice) continue;
      const st = this.stage(i);
      if (st?.timeLimitDays !== undefined && i.stageStartDay !== null && day - i.stageStartDay >= st.timeLimitDays) {
        if (st.onTimeout) this.enter(i, st.onTimeout); else this.finish(i, 'failed', 'timeout');
      }
    }
    this.refresh();
    this.evaluate();
  }

  // ---- read model ---------------------------------------------------------
  journal(): JournalEntry[] {
    const out: JournalEntry[] = [];
    for (const i of this.inst.values()) {
      if (i.status !== 'active' && i.status !== 'available') continue;
      const d = this.defOf(i), st = this.stage(i);
      out.push({
        id: i.id, title: d.title, category: d.category, status: i.status, stage: i.stageId, stageText: st ? st.text : d.summary, awaitingChoice: i.awaitingChoice,
        choices: (st?.choices ?? []).map((c) => ({ id: c.id, text: c.text, available: !c.requires || evalCond(c.requires, this.env.query) })),
        objectives: (st?.objectives ?? []).map((o) => ({ id: o.id, text: o.text, done: this.objDone(i, o), progress: o.cond ? (this.objDone(i, o) ? 1 : 0) : (i.progress[o.id] ?? 0), target: o.cond ? 1 : (o.count ?? 1), optional: o.optional === true })),
        daysLeft: st?.timeLimitDays !== undefined && i.stageStartDay !== null ? Math.max(0, st.timeLimitDays - (this.env.query.day() - i.stageStartDay)) : null,
      });
    }
    return out.sort((a, b) => (a.status === b.status ? (a.id < b.id ? -1 : 1) : a.status === 'active' ? -1 : 1));
  }

  serialize(): QuestSave { return { version: 1, instances: this.list(), nextGen: this.nextGen, rngState: this.rng.state }; }

  /** Restores instances; instances whose static definition no longer exists are dropped and counted. */
  deserialize(s: QuestSave): { loaded: number; dropped: number } {
    if (s.version !== 1) throw new Error(`Unsupported quest save version ${s.version}`);
    if (!Array.isArray(s.instances)) throw new Error('Quest save is malformed: instances missing');
    this.inst.clear();
    let dropped = 0;
    for (const i of s.instances) {
      const def = i.def ?? this.defs.get(i.defId);
      const stageOk = !i.stageId || !!def?.stages.some((x) => x.id === i.stageId);
      if (!def || !stageOk) { dropped++; continue; }
      if (i.def) { try { this.register(i.def); this.defs.delete(i.def.id); } catch { dropped++; continue; } }
      this.inst.set(i.id, JSON.parse(JSON.stringify(i)) as QuestInstance);
    }
    this.nextGen = s.nextGen; this.rng.state = s.rngState;
    return { loaded: this.inst.size, dropped };
  }
}
