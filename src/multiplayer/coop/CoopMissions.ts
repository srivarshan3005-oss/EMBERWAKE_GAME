/**
 * Cooperative missions: host-authoritative shared objectives that every player can progress.
 * Pure logic (no DOM / three / network) so it is unit-tested directly. The host feeds it real gameplay
 * events (resource:gathered, craft:completed, ...) with the acting player's id; contributions are tracked
 * per player and the result is broadcast to every participant as a compact wire snapshot.
 */

export type MissionMetric =
  | 'gather' | 'craft' | 'build' | 'research' | 'discover' | 'revive' | 'harvest' | 'explore';

export interface MissionTemplate {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly metric: MissionMetric;
  /** Optional narrowing: itemId for gather/craft, region for explore, etc. Empty = any. */
  readonly match?: string;
  readonly target: number;
  readonly minEra?: number;
  /** Reward items placed in the shared inventory on completion. */
  readonly reward: readonly { itemId: string; count: number }[];
  /** Short line shown to everyone when the mission completes. */
  readonly completion: string;
}

export interface CoopMission {
  id: string;
  templateId: string;
  title: string;
  description: string;
  metric: MissionMetric;
  match: string;
  target: number;
  progress: number;
  /** playerId -> contributed amount */
  contributions: Record<string, number>;
  status: 'active' | 'completed';
  reward: { itemId: string; count: number }[];
  completion: string;
}

export interface MissionWire {
  id: string; title: string; description: string; metric: MissionMetric; target: number; progress: number;
  status: 'active' | 'completed'; contributions: Record<string, number>;
  reward: { itemId: string; count: number }[]; completion: string;
}

export const MISSION_METRICS: readonly MissionMetric[] = ['gather', 'craft', 'build', 'research', 'discover', 'revive', 'harvest', 'explore'];
export const MAX_ACTIVE_MISSIONS = 3;
export const MAX_MISSION_WIRE = 6;

/** Cooperative objectives. Rewards use real gameplay item ids already present in the item registry. */
export const MISSION_TEMPLATES: readonly MissionTemplate[] = [
  { id: 'timber-line', title: 'Timber Line', description: 'Gather wood together to keep the settlement fires and frames supplied.', metric: 'gather', match: 'wood', target: 24, reward: [{ itemId: 'plant_fiber', count: 6 }], completion: 'The timber stacks are full. Everyone helped carry the load.' },
  { id: 'stone-cache', title: 'Stone Cache', description: 'Quarry stone as a team for foundations and tools.', metric: 'gather', match: 'stone', target: 18, reward: [{ itemId: 'wood', count: 8 }], completion: 'The stone cache is ready for the builders.' },
  { id: 'many-hands', title: 'Many Hands', description: 'Gather any natural resources together.', metric: 'gather', target: 40, reward: [{ itemId: 'plant_fiber', count: 8 }], completion: 'Many hands made the pantry lighter work.' },
  { id: 'workshop-run', title: 'Workshop Run', description: 'Craft items at the settlement workshops.', metric: 'craft', target: 6, reward: [{ itemId: 'stone', count: 8 }], completion: 'The workshop bench is warm and busy.' },
  { id: 'raise-the-frame', title: 'Raise the Frame', description: 'Finish construction of new structures together.', metric: 'build', target: 2, reward: [{ itemId: 'wood', count: 10 }], completion: 'Another structure stands because several people lifted together.' },
  { id: 'shared-harvest', title: 'Shared Harvest', description: 'Harvest crops from the settlement fields.', metric: 'harvest', target: 4, reward: [{ itemId: 'plant_fiber', count: 6 }], completion: 'The harvest baskets are full.' },
  { id: 'new-knowledge', title: 'New Knowledge', description: 'Complete a research discovery. Science belongs to everyone.', metric: 'research', target: 1, reward: [{ itemId: 'stone', count: 6 }], completion: 'A new idea is written down for everyone to build on.' },
  { id: 'find-the-unknown', title: 'Find the Unknown', description: 'Make scientific or world discoveries.', metric: 'discover', target: 2, reward: [{ itemId: 'wood', count: 6 }], completion: 'The map of the world fills in a little more.' },
  { id: 'far-horizons', title: 'Far Horizons', description: 'Enter new regions of the frontier together.', metric: 'explore', target: 2, reward: [{ itemId: 'plant_fiber', count: 8 }], completion: 'The party has widened the known world.' },
  { id: 'welcome-the-awakened', title: 'Welcome the Awakened', description: 'Help new people join the settlement.', metric: 'revive', target: 1, reward: [{ itemId: 'plant_fiber', count: 10 }], completion: 'One more person walks beside you. Humanity grows by one.' },
];

export class CoopMissionBoard {
  private missions: CoopMission[] = [];
  private nextId = 1;
  private revision = 0;
  private completedTemplates = new Set<string>();
  /** Called whenever the board changes in a way that should be broadcast. */
  onChange: (() => void) | null = null;
  onComplete: ((mission: CoopMission) => void) | null = null;

  constructor(private readonly templates: readonly MissionTemplate[] = MISSION_TEMPLATES, private readonly rng: () => number = Math.random) {}

  get rev(): number { return this.revision; }
  list(): readonly CoopMission[] { return this.missions; }
  active(): CoopMission[] { return this.missions.filter((m) => m.status === 'active'); }

  /** Make sure up to MAX_ACTIVE_MISSIONS missions are active, never repeating an active template. */
  fill(era = 1): void {
    this.missions = this.missions.filter((m) => m.status === 'active' || this.missions.indexOf(m) >= this.missions.length - 3);
    let changed = false;
    while (this.active().length < MAX_ACTIVE_MISSIONS) {
      const inUse = new Set(this.active().map((m) => m.templateId));
      let pool = this.templates.filter((t) => !inUse.has(t.id) && !this.completedTemplates.has(t.id) && (t.minEra ?? 1) <= era);
      if (pool.length === 0) {
        this.completedTemplates.clear();
        pool = this.templates.filter((t) => !inUse.has(t.id) && (t.minEra ?? 1) <= era);
      }
      if (pool.length === 0) break;
      const t = pool[Math.min(pool.length - 1, Math.floor(this.rng() * pool.length))] as MissionTemplate;
      this.missions.push({
        id: `m${this.nextId++}`, templateId: t.id, title: t.title, description: t.description, metric: t.metric, match: t.match ?? '',
        target: t.target, progress: 0, contributions: {}, status: 'active', reward: t.reward.map((r) => ({ ...r })), completion: t.completion,
      });
      changed = true;
    }
    if (changed) this.touch();
  }

  /** Record a contribution. Returns the missions completed by it. */
  record(metric: MissionMetric, actorId: string, amount = 1, matchKey = ''): CoopMission[] {
    if (!(amount > 0) || !Number.isFinite(amount)) return [];
    const done: CoopMission[] = [];
    for (const m of this.missions) {
      if (m.status !== 'active' || m.metric !== metric) continue;
      if (m.match && m.match !== matchKey) continue;
      const add = Math.min(amount, m.target - m.progress);
      if (add <= 0) continue;
      m.progress += add;
      m.contributions[actorId] = (m.contributions[actorId] ?? 0) + add;
      if (m.progress >= m.target) {
        m.status = 'completed';
        this.completedTemplates.add(m.templateId);
        done.push(m);
      }
    }
    if (amount > 0) this.touch();
    for (const m of done) this.onComplete?.(m);
    return done;
  }

  topContributor(mission: CoopMission): string | null {
    let best: string | null = null;
    let bestValue = 0;
    for (const [id, value] of Object.entries(mission.contributions)) if (value > bestValue) { best = id; bestValue = value; }
    return best;
  }

  toWire(): MissionWire[] {
    return this.missions.slice(-MAX_MISSION_WIRE).map((m) => ({
      id: m.id, title: m.title, description: m.description, metric: m.metric, target: m.target, progress: m.progress,
      status: m.status, contributions: { ...m.contributions }, reward: m.reward.map((r) => ({ ...r })), completion: m.completion,
    }));
  }

  /** Persistable form (host saves nothing automatically; used for session snapshots and tests). */
  serialize(): { nextId: number; completed: string[]; missions: CoopMission[] } {
    return { nextId: this.nextId, completed: [...this.completedTemplates], missions: this.missions.map((m) => ({ ...m, contributions: { ...m.contributions }, reward: m.reward.map((r) => ({ ...r })) })) };
  }
  restore(data: unknown): void {
    const d = (data ?? {}) as { nextId?: unknown; completed?: unknown; missions?: unknown };
    this.nextId = typeof d.nextId === 'number' && Number.isInteger(d.nextId) && d.nextId > 0 ? d.nextId : 1;
    this.completedTemplates = new Set(Array.isArray(d.completed) ? d.completed.filter((x): x is string => typeof x === 'string') : []);
    this.missions = [];
    if (Array.isArray(d.missions)) {
      for (const raw of d.missions.slice(0, 12)) {
        const w = parseMissionWire(raw);
        const tpl = this.templates.find((t) => t.id === (raw as { templateId?: unknown }).templateId);
        if (!w) continue;
        this.missions.push({ ...w, templateId: tpl?.id ?? w.id, match: tpl?.match ?? '' });
      }
    }
    this.touch();
  }

  reset(): void {
    this.missions = []; this.nextId = 1; this.completedTemplates.clear(); this.touch();
  }

  private touch(): void {
    this.revision++;
    this.onChange?.();
  }
}

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

export function parseMissionWire(value: unknown): MissionWire | null {
  if (!isRec(value)) return null;
  if (!str(value.id, 24) || !str(value.title, 60) || !str(value.description, 160) || !str(value.completion, 160)) return null;
  if (!MISSION_METRICS.includes(value.metric as MissionMetric)) return null;
  if (typeof value.target !== 'number' || !Number.isFinite(value.target) || value.target < 1 || value.target > 10_000) return null;
  if (typeof value.progress !== 'number' || !Number.isFinite(value.progress) || value.progress < 0 || value.progress > value.target) return null;
  if (value.status !== 'active' && value.status !== 'completed') return null;
  if (!isRec(value.contributions)) return null;
  const contributions: Record<string, number> = {};
  const entries = Object.entries(value.contributions);
  if (entries.length > 8) return null;
  for (const [k, v] of entries) {
    if (k.length === 0 || k.length > 80 || typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 10_000) return null;
    contributions[k] = v;
  }
  if (!Array.isArray(value.reward) || value.reward.length > 4) return null;
  const reward: { itemId: string; count: number }[] = [];
  for (const r of value.reward) {
    if (!isRec(r) || !str(r.itemId, 48) || typeof r.count !== 'number' || !Number.isInteger(r.count) || r.count < 1 || r.count > 999) return null;
    reward.push({ itemId: r.itemId, count: r.count });
  }
  return {
    id: value.id, title: value.title, description: value.description, metric: value.metric as MissionMetric, target: value.target,
    progress: value.progress, status: value.status, contributions, reward, completion: value.completion,
  };
}

export function parseMissionList(value: unknown): MissionWire[] | null {
  if (!Array.isArray(value) || value.length > MAX_MISSION_WIRE) return null;
  const out: MissionWire[] = [];
  for (const raw of value) {
    const m = parseMissionWire(raw);
    if (!m) return null;
    out.push(m);
  }
  return out;
}
