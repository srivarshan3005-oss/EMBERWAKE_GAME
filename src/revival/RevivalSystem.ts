import type { JobId, Villager, Vec3 } from '@/civilization/types';
import type { VillagerManager } from '@/civilization/villagers';
import { PLAYER_ID } from '@/civilization/relationships';
import { Rng } from '@/civilization/rng';
import { addXp } from '@/civilization/skills';
import { REGIONS } from '@/shared/regions';
import { TECH_DEFS } from '@/gameplay/data/tech';
import { computeCivReport, CIV_TIERS } from './civ';
import { levelFromExpertXp, newExpertSkills, roleTitle, simXpFromExpert, SIM_SKILL_MAP, skillSum, xpForLevel } from './expertise';
import { REVIVAL_LORE_BY_ID } from './lore';
import { evaluateObjective, MISSION_BY_ID, MISSIONS, type ObjectiveProgress } from './missions';
import { NEARBY_COUNT, ROSTER, ROSTER_BY_ID } from './roster';
import type {
  CharacterDef, CharacterRuntime, CivReport, ExpertSkillId, ExpertSkills, Facts, MissionDef, MissionStatus, PetrifiedHuman,
  RegionKey, RevivedRecord, StatueCondition,
} from './types';
import { EXPERT_SKILLS } from './types';

export const REVIVAL_SAVE_ID = 'revival';
export const REVIVAL_SAVE_VERSION = 1;
export const REVIVE_SECONDS = 8;
export const DISCOVER_RADIUS = 14;
export const REVIVE_RANGE = 14;
const WANDERER_NAMES = ['Halden', 'Pria', 'Osric', 'Tamsin', 'Fenn', 'Ayla', 'Corwin', 'Maren', 'Eskil', 'Nadia', 'Bryn', 'Teodor', 'Ilse', 'Garrick', 'Yara', 'Lowen'];
const JOB_SKILL: Record<JobId, ExpertSkillId | null> = {
  unemployed: null, gatherer: 'gathering', farmer: 'agriculture', builder: 'construction', healer: 'medicine',
  merchant: 'leadership', hunter: 'hunting', herder: 'agriculture', craftsman: 'crafting',
};

export interface ItemPort { count(item: string): number; add(item: string, qty: number): unknown; remove(item: string, qty: number): boolean }
export interface StructureView { id: string; blueprintId: string; complete: boolean; position: Vec3; hp: number; maxHp: number }
export interface RevivalPorts {
  seed(): number;
  spawn(): Vec3;
  isLand(x: number, z: number): boolean;
  heightAt(x: number, z: number): number;
  regionAt(x: number, z: number): string;
  day(): number;
  hour(): number;
  playerPosition(): Vec3;
  /**
   * Every player who is genuinely in this world right now (the host plus connected guests). Optional: solo play uses playerPosition().
   * A ceremony advances while any of them stands near the sleeper; a disconnected player simply stops counting.
   */
  attendees?(): ReadonlyArray<Vec3>;
  villagers: VillagerManager;
  inventory: ItemPort;
  stockpile: ItemPort;
  research: {
    isResearched(id: string): boolean; completed(): string[]; totalTechs(): number; grantKnowledge(n: number): void;
    active(): boolean; accelerate(dt: number): void; hasStation(kind: 'research_table' | 'laboratory'): boolean;
    /** One-time knowledge for a discovery id (optional: older hosts simply skip it). */
    award?(id: string, kind: string, knowledge: number): void;
  };
  structures: {
    list(): StructureView[]; addWork(id: string, amount: number): void; repair(id: string, amount: number): void;
    housing(): number; gatheringPlace(): Vec3; storage(): Vec3;
  };
  healPlayer(amount: number): void;
  emit(type: string, payload: unknown): void;
  toast(message: string, kind?: 'info' | 'success' | 'warning'): void;
}

export interface Requirement { id: string; label: string; met: boolean; detail?: string }
export interface RevivalCheck { eligible: boolean; requirements: Requirement[]; fluidCost: number; refinedCost: number; advisories: string[] }
export interface Guide { title: string; line: string }
export interface Conflict { id: string; a: string; b: string; cause: string; day: number; open: boolean }
export interface Outpost { id: string; name: string; position: Vec3; region: string; day: number; leader: string | null }
export interface TalkResult { ok: boolean; lines: string[]; note?: string }
export type TalkTopic = 'chat' | 'past' | 'knowledge' | 'work' | 'gift' | 'mission';
export interface Cutscene { id: string; title: string; lines: string[] }
export interface MissionView { def: MissionDef; status: MissionStatus; progress: ObjectiveProgress[]; offered: boolean }

export interface RevivalSave {
  version: number; generatedSeed: number | null; statues: PetrifiedHuman[]; revived: RevivedRecord[]; people: CharacterRuntime[];
  reputation: number; missions: Record<string, { status: MissionStatus; day: number }>; flags: string[]; lore: string[]; talked: string[];
  samples: number; experiments: string[]; events: Record<string, number>; visited: string[]; conflicts: Conflict[]; outposts: Outpost[];
  lastFestivalDay: number; nextConflictId: number; rngState: number; seenCutscenes: string[]; recruited: number; lastDay: number;
  /** Scenes queued but not yet watched to the end. Absent in older saves. */
  pendingScenes?: Cutscene[];
}

const clamp = (v: number, lo = 0, hi = 100): number => Math.max(lo, Math.min(hi, v));
const dist2d = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.z - b.z);

export class RevivalSystem {
  private statues = new Map<string, PetrifiedHuman>();
  private revived = new Map<string, RevivedRecord>();
  private people = new Map<string, CharacterRuntime>();
  private missions = new Map<string, { status: MissionStatus; day: number }>();
  private flags = new Set<string>();
  private lore = new Set<string>();
  private talked = new Set<string>();
  private experiments = new Set<string>();
  private events = new Map<string, number>();
  private visited = new Set<string>();
  private conflicts: Conflict[] = [];
  private outposts: Outpost[] = [];
  private seenCutscenes = new Set<string>();
  private cutscenes: Cutscene[] = [];
  private reputation = 0;
  private samples = 0;
  private lastFestivalDay = -99;
  private nextConflictId = 1;
  private recruited = 0;
  private lastDay = -1;
  private generatedSeed: number | null = null;
  private rng: Rng;
  private report: CivReport;
  private dangerUntil = 0;
  private dangerKind = '';
  private clock = 0;
  private acc = { second: 0, mission: 0, civ: 0, social: 0, sync: 0, cook: 0, teach: 0, scout: 0, schedule: 0, know: 0, tools: 0, crop: 0 };
  private frac = { knowledge: 0, tools: 0, crop: 0 };
  private chats = new Map<string, { day: number; count: number }>();
  /** Sleepers whose saved position was unusable; they are re-placed from the seed by repairStatues(). */
  private needsPlacement = new Set<string>();
  /** Where the fluid for each ceremony in progress came from, so a failed ceremony refunds exactly what was spent. */
  private paid = new Map<string, Array<{ item: string; fromInv: number; fromStock: number }>>();

  constructor(private readonly p: RevivalPorts) {
    this.rng = new Rng(p.seed() ^ 0x5eed);
    this.report = this.computeReport();
  }

  // ===================== queries =====================
  allStatues(): PetrifiedHuman[] { return [...this.statues.values()]; }
  getStatue(id: string): PetrifiedHuman | undefined { return this.statues.get(id); }
  statueFor(characterId: string): PetrifiedHuman | undefined { return this.statues.get(`sleeper_${characterId}`); }
  revivedRecords(): RevivedRecord[] { return [...this.revived.values()]; }
  runtimeOf(villagerId: string): CharacterRuntime | undefined { return this.people.get(villagerId); }
  runtimeByCharacter(characterId: string): CharacterRuntime | undefined { const r = this.revived.get(characterId); return r ? this.people.get(r.villagerId) : undefined; }
  villagerOf(characterId: string): Villager | undefined { const r = this.revived.get(characterId); return r ? this.p.villagers.get(r.villagerId) : undefined; }
  discoveredCount(): number { let n = 0; for (const s of this.statues.values()) if (s.discovered) n++; return n; }
  revivedCount(): number { return this.revived.size; }
  totalSleepers(): number { return this.statues.size; }
  getReputation(): number { return this.reputation; }
  getReport(): CivReport { return this.report; }
  openConflicts(): Conflict[] { return this.conflicts.filter((c) => c.open); }
  getOutposts(): readonly Outpost[] { return this.outposts; }
  loreUnlocked(): string[] { return [...this.lore]; }
  hasFlag(f: string): boolean { return this.flags.has(f); }
  inDanger(): boolean { return this.clock < this.dangerUntil; }
  danger(): string { return this.inDanger() ? this.dangerKind : ''; }
  takeCutscene(): Cutscene | undefined { return this.cutscenes.shift(); }
  pendingCutscenes(): number { return this.cutscenes.length; }
  /** The next queued scene, left in the queue (and therefore in the save) until `finishCutscene`. */
  peekCutscene(): Cutscene | undefined { return this.cutscenes[0]; }
  finishCutscene(id: string): void { const i = this.cutscenes.findIndex((c) => c.id === id); if (i >= 0) this.cutscenes.splice(i, 1); }
  /** Seconds of simulated play since load/new game (used to hold back story cutscenes until the intro has passed). */
  clockSeconds(): number { return this.clock; }
  visitedRegionList(): string[] { return [...this.visited]; }
  eventCount(name: string): number { return this.events.get(name) ?? 0; }
  people_(): CharacterRuntime[] { return [...this.people.values()]; }

  /** Expert level (>=1 once the person exists) used by every gameplay effect. Weakened while recovering. */
  expertLevel(rt: CharacterRuntime, skill: ExpertSkillId): number {
    const base = rt.expert[skill];
    if (base <= 0) return 0;
    return this.stage(rt) === 'recovering' ? Math.max(1, Math.floor(base * 0.5)) : base;
  }
  stage(rt: CharacterRuntime): 'recovering' | 'settled' | 'established' | 'veteran' {
    const rec = [...this.revived.values()].find((r) => r.villagerId === rt.villagerId);
    const days = rec ? Math.max(0, this.p.day() - rec.day) : 99;
    if (days < 1) return 'recovering';
    if (days < 5) return 'settled';
    if (days < 15) return 'established';
    return 'veteran';
  }
  private expertList(): ExpertSkills[] { return [...this.people.values()].map((r) => r.expert); }
  private effective(skill: ExpertSkillId): number {
    let n = 0;
    for (const rt of this.people.values()) n += this.expertLevel(rt, skill);
    return n;
  }
  /** Sum of effective skill levels for people within `radius` of a point. */
  private effectiveNear(skill: ExpertSkillId, at: Vec3, radius: number): number {
    let n = 0;
    for (const rt of this.people.values()) {
      const v = this.p.villagers.get(rt.villagerId);
      if (v && dist2d(v.position, at) <= radius) n += this.expertLevel(rt, skill);
    }
    return n;
  }

  // ===================== statue generation =====================
  /** Deterministic, seed-based placement. Three sleepers are always near the starting camp. */
  generate(): void {
    this.statues = this.buildGenerated();
  }

  /** Pure deterministic placement for the current seed; does not touch live state. */
  private buildGenerated(): Map<string, PetrifiedHuman> {
    const out = new Map<string, PetrifiedHuman>();
    const seed = this.p.seed();
    this.generatedSeed = seed;
    const rng = new Rng((seed ^ 0xa5a5f00d) >>> 0);
    const spawn = this.p.spawn();
    ROSTER.forEach((c, i) => {
      let cx: number, cz: number;
      if (i < NEARBY_COUNT) {
        const ang = rng.range(0, Math.PI * 2) + i * 2.1;
        const d = 42 + i * 30;
        cx = spawn.x + Math.cos(ang) * d; cz = spawn.z + Math.sin(ang) * d;
      } else {
        const anchor = REGIONS.find((r) => r.id === c.region) ?? REGIONS[0]!;
        cx = anchor.anchor.x + rng.range(-150, 150); cz = anchor.anchor.z + rng.range(-150, 150);
      }
      const pos = this.findLand(cx, cz, rng);
      out.set(`sleeper_${c.id}`, {
        id: `sleeper_${c.id}`, characterId: c.id, position: { x: pos.x, y: this.p.heightAt(pos.x, pos.z), z: pos.z },
        region: c.region, discovery: c.discovery, condition: c.condition, sampled: false, discovered: false, mended: c.condition !== 'fragmentary',
        reviving: 0, revived: false, discoveredDay: null,
      });
    });
    return out;
  }

  private findLand(x: number, z: number, rng: Rng): { x: number; z: number } {
    const clampW = (v: number): number => Math.max(-980, Math.min(980, v));
    for (let ring = 0; ring < 40; ring++) {
      const r = ring * 6;
      const tries = ring === 0 ? 1 : 8;
      for (let k = 0; k < tries; k++) {
        const a = rng.range(0, Math.PI * 2);
        const px = clampW(x + Math.cos(a) * r), pz = clampW(z + Math.sin(a) * r);
        if (this.p.isLand(px, pz)) return { x: px, z: pz };
      }
    }
    return { x: clampW(x), z: clampW(z) };
  }

  ensureGenerated(): void {
    if (this.statues.size === 0 || (this.generatedSeed !== null && this.generatedSeed !== this.p.seed() && this.revived.size === 0 && this.discoveredCount() === 0)) { this.generate(); this.needsPlacement.clear(); return; }
    if (this.statues.size < ROSTER.length || this.needsPlacement.size > 0) this.repairStatues();
  }

  /**
   * Heals a partly damaged sleeper list without touching progress: sleepers that are missing are placed from the seed, and sleepers whose saved
   * position was unusable keep their discovery/sample/revival state but receive the deterministic position. Humanity always has all of its people.
   */
  private repairStatues(): void {
    const fresh = this.buildGenerated();
    for (const [id, base] of fresh) {
      const have = this.statues.get(id);
      if (!have) { this.statues.set(id, base); continue; }
      if (this.needsPlacement.has(id)) { have.position = { ...base.position }; have.region = base.region; }
    }
    this.needsPlacement.clear();
  }

  reseed(): void { this.reset(); }

  reset(): void {
    this.statues.clear(); this.needsPlacement.clear(); this.paid.clear(); this.revived.clear(); this.people.clear(); this.missions.clear(); this.flags.clear(); this.lore.clear(); this.talked.clear();
    this.experiments.clear(); this.events.clear(); this.visited.clear(); this.conflicts = []; this.outposts = []; this.seenCutscenes.clear(); this.cutscenes = [];
    this.reputation = 0; this.samples = 0; this.lastFestivalDay = -99; this.nextConflictId = 1; this.recruited = 0; this.lastDay = -1; this.generatedSeed = null;
    this.frac = { knowledge: 0, tools: 0, crop: 0 }; this.chats.clear(); this.dangerUntil = 0; this.clock = 0;
    for (const k of Object.keys(this.acc) as Array<keyof typeof this.acc>) this.acc[k] = 0;
    this.rng = new Rng(this.p.seed() ^ 0x5eed);
    this.report = this.computeReport();
  }

  // ===================== discovery =====================
  /** Radius within which sleepers are noticed; explorers widen it, outposts watch their surroundings. */
  detectionRadius(): number {
    let best = 0;
    for (const rt of this.people.values()) best = Math.max(best, this.expertLevel(rt, 'exploration'));
    return DISCOVER_RADIUS + best * 3;
  }

  /** Examining a sleeper finds it at once, without waiting for the next proximity scan. */
  examine(id: string): void { const s = this.statues.get(id); if (s) this.discover(s, 'found'); }

  private discover(s: PetrifiedHuman, how: 'found' | 'scouted'): void {
    if (s.discovered) return;
    s.discovered = true; s.discoveredDay = this.p.day();
    this.p.research.award?.(`sleeper:${s.id}`, 'sleeper', 1.5);
    const c = ROSTER_BY_ID.get(s.characterId);
    this.p.emit('revival:discovered', { id: s.id, characterId: s.characterId, region: s.region });
    if (how === 'found') this.p.toast(`You find a petrified human — ${this.nameFor(s)}. ${c ? this.conditionText(s.condition) : ''}`, 'info');
    else this.p.toast('Your scouts report a sleeper. It is marked on the sleeper registry.', 'info');
  }

  discoverNear(pos: Vec3): PetrifiedHuman[] {
    const found: PetrifiedHuman[] = [];
    const r = this.detectionRadius();
    for (const s of this.statues.values()) {
      if (s.discovered || s.revived) continue;
      if (dist2d(pos, s.position) <= r || this.outposts.some((o) => dist2d(o.position, s.position) <= 60)) { this.discover(s, 'found'); found.push(s); }
    }
    return found;
  }

  private nameFor(s: PetrifiedHuman): string {
    return s.revived || s.sampled ? (ROSTER_BY_ID.get(s.characterId)?.name ?? 'a stranger') : 'a stranger in stone';
  }
  displayName(s: PetrifiedHuman): string { return this.nameFor(s); }

  conditionText(c: StatueCondition): string {
    return ({
      sound: 'The stone is smooth and whole; a simple restoration fluid should do.',
      weathered: 'The shell is weathered but intact; it will need a stronger dose of fluid.',
      cracked: 'The shell is cracked through; only refined fluid and a medic will reach the tissue beneath.',
      fragmentary: 'The statue is shattered. It must be mended before any treatment, and supervised by a skilled medic.',
    } as const)[c];
  }

  // ===================== revival =====================
  private holdings(item: string): number { return this.p.inventory.count(item) + this.p.stockpile.count(item); }
  private take(item: string, qty: number): boolean {
    let need = qty;
    const fromInv = Math.min(need, this.p.inventory.count(item));
    if (fromInv > 0 && this.p.inventory.remove(item, fromInv)) need -= fromInv;
    if (need > 0) { if (!this.p.stockpile.remove(item, need)) { if (fromInv > 0) this.p.inventory.add(item, fromInv); return false; } }
    return true;
  }
  /** Takes every item or none: on any shortfall everything already taken is put back where it came from. */
  private spend(items: ReadonlyArray<[string, number]>): Array<{ item: string; fromInv: number; fromStock: number }> | null {
    const receipt: Array<{ item: string; fromInv: number; fromStock: number }> = [];
    const undo = (): void => { for (const r of receipt) { if (r.fromInv > 0) this.p.inventory.add(r.item, r.fromInv); if (r.fromStock > 0) this.p.stockpile.add(r.item, r.fromStock); } };
    for (const [item, qty] of items) {
      if (qty <= 0) continue;
      const fromInv = Math.min(qty, this.p.inventory.count(item));
      const fromStock = qty - fromInv;
      if (fromStock > this.p.stockpile.count(item)) { undo(); return null; }
      if (fromInv > 0 && !this.p.inventory.remove(item, fromInv)) { undo(); return null; }
      if (fromStock > 0 && !this.p.stockpile.remove(item, fromStock)) { if (fromInv > 0) this.p.inventory.add(item, fromInv); undo(); return null; }
      receipt.push({ item, fromInv, fromStock });
    }
    return receipt;
  }
  private refund(receipt: ReadonlyArray<{ item: string; fromInv: number; fromStock: number }> | undefined, fallback: ReadonlyArray<[string, number]>): void {
    if (receipt) { for (const r of receipt) { if (r.fromInv > 0) this.p.inventory.add(r.item, r.fromInv); if (r.fromStock > 0) this.p.stockpile.add(r.item, r.fromStock); } return; }
    for (const [item, qty] of fallback) if (qty > 0) this.p.inventory.add(item, qty); // a ceremony resumed from a save no longer knows the source
  }
  private completeStructures(...ids: string[]): number { return this.p.structures.list().filter((s) => s.complete && ids.includes(s.blueprintId)).length; }
  private bestMedicine(): number { let b = 0; for (const rt of this.people.values()) b = Math.max(b, this.expertLevel(rt, 'medicine')); return b; }

  checkRevival(statueId: string): RevivalCheck {
    const s = this.statues.get(statueId);
    const reqs: Requirement[] = [];
    if (!s) return { eligible: false, requirements: [{ id: 'exists', label: 'Sleeper exists', met: false }], fluidCost: 0, refinedCost: 0, advisories: [] };
    const cond = s.condition;
    const fluidCost = cond === 'sound' ? 1 : cond === 'weathered' ? 2 : 1;
    const refinedCost = cond === 'cracked' || cond === 'fragmentary' ? 1 : 0;
    reqs.push({ id: 'discovered', label: 'Sleeper located', met: s.discovered });
    reqs.push({ id: 'tech', label: 'Research: Restoration Fluid', met: this.p.research.isResearched('revival_fluid') });
    reqs.push({ id: 'basin', label: 'A Revival Basin (or Restoration Lab) built', met: this.completeStructures('revival_basin', 'restoration_lab', 'revival_bay', 'revival_hall') > 0 });
    reqs.push({ id: 'fluid', label: `Restoration fluid ×${fluidCost}`, met: this.holdings('revival_fluid') >= fluidCost, detail: `${this.holdings('revival_fluid')} held` });
    if (refinedCost > 0) {
      reqs.push({ id: 'refined', label: 'Refined restoration fluid ×1', met: this.holdings('refined_revival_fluid') >= 1, detail: `${this.holdings('refined_revival_fluid')} held` });
      const need = cond === 'fragmentary' ? 4 : 3;
      reqs.push({ id: 'medic', label: `A medic of skill ${need}+ must supervise`, met: this.bestMedicine() >= need, detail: `best medic ${this.bestMedicine()}` });
    }
    if (cond === 'fragmentary') reqs.push({ id: 'mended', label: 'Statue mended (cement ×2, clay ×3)', met: s.mended });
    reqs.push({ id: 'near', label: 'You are beside the sleeper', met: dist2d(this.p.playerPosition(), s.position) <= REVIVE_RANGE });
    const advisories: string[] = [];
    const pop = this.p.villagers.population;
    if (this.p.stockpile.count('food') < 3) advisories.push('The woken wake starving: stock at least 3 food in the settlement stockpile first.');
    if (this.p.structures.housing() <= pop) advisories.push('There is no spare bed. The woken will sleep rough until you build more housing.');
    return { eligible: reqs.every((r) => r.met) && !s.revived, requirements: reqs, fluidCost, refinedCost, advisories };
  }

  canMend(statueId: string): boolean {
    const s = this.statues.get(statueId);
    return !!s && s.discovered && !s.mended && !s.revived && this.p.research.isResearched('restorative_chemistry') && this.holdings('cement') >= 2 && this.holdings('clay') >= 3
      && dist2d(this.p.playerPosition(), s.position) <= REVIVE_RANGE;
  }
  mend(statueId: string): boolean {
    const s = this.statues.get(statueId);
    if (!s || !this.canMend(statueId)) return false;
    if (!this.take('cement', 2)) return false;
    if (!this.take('clay', 3)) { this.p.stockpile.add('cement', 2); return false; }
    s.mended = true;
    this.p.toast('You carefully mend the shattered stone with cement and clay.', 'success');
    this.p.emit('revival:mended', { id: s.id });
    return true;
  }

  /** Collect a tissue sample (once per sleeper). Feeds the Stone Skin Survey experiment. */
  takeSample(statueId: string): boolean {
    const s = this.statues.get(statueId);
    if (!s || !s.discovered || s.sampled || s.revived || dist2d(this.p.playerPosition(), s.position) > REVIVE_RANGE) return false;
    s.sampled = true; this.samples++;
    this.p.research.award?.(`sample:${s.id}`, 'sample', 1);
    this.p.inventory.add('stone_sample', 1);
    this.p.toast('You take a careful flake of stone skin. Faint layers of tissue show at the break.', 'success');
    this.p.emit('revival:sampled', { id: s.id });
    return true;
  }

  beginRevival(statueId: string): { ok: boolean; reason?: string } {
    const s = this.statues.get(statueId);
    if (!s) return { ok: false, reason: 'No such sleeper.' };
    if (s.revived) return { ok: false, reason: 'Already awake.' };
    if (this.revived.has(s.characterId)) { s.revived = true; s.reviving = 1; s.discovered = true; return { ok: false, reason: 'Already awake.' }; }
    if (s.reviving > 0) return { ok: false, reason: 'The revival is already under way.' };
    const check = this.checkRevival(statueId);
    const miss = check.requirements.find((r) => !r.met);
    if (miss) return { ok: false, reason: `Not ready: ${miss.label}.` };
    const receipt = this.spend([['revival_fluid', check.fluidCost], ['refined_revival_fluid', check.refinedCost]]);
    if (!receipt) return { ok: false, reason: check.refinedCost > 0 ? 'Not enough restoration fluid or refined fluid.' : 'Not enough restoration fluid.' };
    this.paid.set(s.id, receipt);
    s.reviving = 0.001;
    this.p.emit('revival:started', { id: s.id, characterId: s.characterId });
    this.p.toast('You pour the restoration fluid over the stone. Stay beside the sleeper.', 'info');
    return { ok: true };
  }

  /** Ends a ceremony that could not finish: nothing is created, the ingredients come back and the sleeper can be treated again. */
  private abortRevival(s: PetrifiedHuman, why: string, message = 'The restoration did not take. Your fluid is returned; the sleeper is unharmed. Try again.'): null {
    const cost: Array<[string, number]> = [['revival_fluid', s.condition === 'sound' ? 1 : s.condition === 'weathered' ? 2 : 1], ['refined_revival_fluid', s.condition === 'cracked' || s.condition === 'fragmentary' ? 1 : 0]];
    this.refund(this.paid.get(s.id), cost);
    this.paid.delete(s.id);
    s.reviving = 0;
    this.p.emit('revival:aborted', { id: s.id, characterId: s.characterId, reason: why });
    this.p.toast(message, 'warning');
    return null;
  }

  /** Stops a ceremony in progress and returns every ingredient. Allowed to any present player standing near the sleeper. */
  cancelRevival(statueId: string): { ok: boolean; reason?: string } {
    const s = this.statues.get(statueId);
    if (!s) return { ok: false, reason: 'No such sleeper.' };
    if (s.revived) return { ok: false, reason: 'Already awake.' };
    if (s.reviving <= 0) return { ok: false, reason: 'No ceremony is under way.' };
    if (dist2d(this.p.playerPosition(), s.position) > REVIVE_RANGE + 6) return { ok: false, reason: 'You are too far from the sleeper.' };
    this.abortRevival(s, 'cancelled', 'Ceremony stopped. Your fluid is returned and the sleeper rests as before.');
    return { ok: true };
  }

  private completeRevival(s: PetrifiedHuman): Villager | null {
    const c = ROSTER_BY_ID.get(s.characterId);
    if (s.revived) return null;
    if (!c) return this.abortRevival(s, 'unknown character');
    if (this.revived.has(c.id)) { s.revived = true; s.reviving = 1; this.paid.delete(s.id); return null; } // already awake: never a second villager
    const player = this.nearestAttendee(s.position);
    const ang = Math.atan2(player.z - s.position.z, player.x - s.position.x);
    const pos = { x: s.position.x + Math.cos(ang) * 1.8, y: 0, z: s.position.z + Math.sin(ang) * 1.8 };
    if (!this.p.isLand(pos.x, pos.z)) { pos.x = s.position.x; pos.z = s.position.z; }
    pos.y = this.p.heightAt(pos.x, pos.z);
    let v: Villager;
    try {
      v = this.p.villagers.spawnVillager({ name: c.name, position: pos, traits: [...c.traits], storyId: c.id, community: 'woken' });
    } catch (err) {
      return this.abortRevival(s, err instanceof Error ? err.message : 'spawn failed');
    }
    try {
      // A freshly woken person: weak, hungry, grateful.
      v.needs.hunger = 38; v.needs.rest = 55; v.needs.social = 55; v.needs.health = 62;
      const expert = newExpertSkills();
      for (const sk of EXPERT_SKILLS) expert[sk] = c.skills[sk] ?? 0;
      const expertXp = newExpertSkills();
      for (const sk of EXPERT_SKILLS) expertXp[sk] = xpForLevel(Math.max(1, expert[sk]));
      for (const sk of EXPERT_SKILLS) {
        const sim = SIM_SKILL_MAP[sk];
        if (sim && expert[sk] > 0) v.skills[sim] = Math.max(v.skills[sim], simXpFromExpert(expert[sk]));
      }
      if (c.preferredJob !== 'unemployed') { this.p.villagers.assignJob(v.id, c.preferredJob); this.p.villagers.releaseJob(v.id); }
      this.people.set(v.id, {
        characterId: c.id, villagerId: v.id, expert, expertXp, activityLabel: 'Waking', mood: 60, equipment: c.equipment.map((e) => ({ ...e })),
        knowledgeShared: false, personalState: c.personal ? 'locked' : 'done', talkedDay: -1, lastTaughtDay: -1, role: roleTitle(expert),
      });
      this.revived.set(c.id, { characterId: c.id, villagerId: v.id, day: this.p.day(), statueId: s.id });
    } catch (err) {
      // All-or-nothing: undo the half-made person so there is neither a stray villager nor a lost ingredient.
      this.people.delete(v.id); this.revived.delete(c.id);
      try { this.p.villagers.removeVillager(v.id); } catch { /* the villager list is already consistent without it */ }
      return this.abortRevival(s, err instanceof Error ? err.message : 'setup failed');
    }
    s.revived = true; s.reviving = 1; s.discovered = true;
    this.paid.delete(s.id);
    // Everything below happens after the person exists; a failing listener or toast can no longer undo a successful revival.
    try {
      for (const g of c.equipment) this.p.stockpile.add(g.itemId, g.qty);
      // Relationships: gratitude toward the player; opinions of other sleepers already woken.
      this.p.villagers.relationships.adjust(PLAYER_ID, v.id, 8, 5);
      for (const other of this.revived.values()) {
        if (other.characterId === c.id) continue;
        const oc = ROSTER_BY_ID.get(other.characterId);
        if (!oc) continue;
        if (c.likes.includes(oc.id) || oc.likes.includes(c.id)) this.p.villagers.relationships.adjust(v.id, other.villagerId, 14, 8);
        if (c.dislikes.includes(oc.id) || oc.dislikes.includes(c.id)) this.p.villagers.relationships.adjust(v.id, other.villagerId, -18, -4);
      }
      this.reputation = clamp(this.reputation + 3);
      this.p.research.award?.(`waking:${s.id}`, 'revival', 2);
      this.p.emit('revival:completed', { id: s.id, characterId: c.id, villagerId: v.id, name: c.name });
      this.p.toast(`${c.name} wakes: "${c.lines.waking}"`, 'success');
      this.cutscenes.push({ id: `wake_${c.id}`, title: `${c.name} wakes`, lines: ['The stone crazes, then sheds like dried clay.', c.lines.waking, `${c.name}, ${c.epithet.toLowerCase()}, looks at you for a long moment.`] });
      this.refreshReport();
    } catch { /* the revival itself is committed */ }
    return v;
  }

  // ===================== conversation =====================
  talk(characterId: string, topic: TalkTopic): TalkResult {
    const c = ROSTER_BY_ID.get(characterId);
    const rec = this.revived.get(characterId);
    const v = rec ? this.p.villagers.get(rec.villagerId) : undefined;
    const rt = rec ? this.people.get(rec.villagerId) : undefined;
    if (!c || !rec || !v || !rt) return { ok: false, lines: ['They are not here to talk to.'] };
    const rel = this.p.villagers.relationships;
    const bond = rel.get(PLAYER_ID, v.id);
    const today = this.p.day();
    this.talked.add(characterId);
    rt.talkedDay = today;
    switch (topic) {
      case 'chat': {
        const log = this.chats.get(v.id);
        const count = log && log.day === today ? log.count : 0;
        this.chats.set(v.id, { day: today, count: count + 1 });
        const line = c.lines.chat[Math.floor(this.rng.next() * c.lines.chat.length)] ?? '...';
        if (count < 3) {
          const b = rel.interact(PLAYER_ID, v.id, 'talk', this.rng, [], v.traits);
          v.needs.social = clamp(v.needs.social + 12);
          this.p.emit('relationship:changed', { a: PLAYER_ID, b: v.id, affinity: b.affinity, trust: b.trust });
          this.p.villagers.communityEvent({});
        }
        this.noteEvent('revival:chat');
        return { ok: true, lines: [`${c.name}: "${line}"`], note: count >= 3 ? 'They have said all they wish to for today.' : undefined };
      }
      case 'past': {
        if (bond.trust < 3) return { ok: true, lines: [`${c.name} looks away. "Ask me again when we know each other better."`] };
        rel.adjust(PLAYER_ID, v.id, 2, 3);
        if (c.id === 'idris_valmont') this.unlockLore('cradle_protocol');
        return { ok: true, lines: [`${c.name}: "${c.lines.past}"`, `(${c.background})`] };
      }
      case 'knowledge': {
        if (rt.knowledgeShared) return { ok: true, lines: [`${c.name}: "I have told you what I can. Show me something new and I will think of more."`] };
        if (bond.trust < 10) return { ok: true, lines: [`${c.name}: "I would gladly share what I know — once I trust you with it."`], note: 'Needs trust 10.' };
        rt.knowledgeShared = true;
        const best = Math.max(...EXPERT_SKILLS.map((s) => rt.expert[s]));
        const amount = 3 + best * 2;
        this.p.research.grantKnowledge(amount);
        rel.adjust(PLAYER_ID, v.id, 3, 2);
        return { ok: true, lines: [`${c.name}: "${c.lines.teach}"`], note: `+${amount} knowledge from ${c.knowledge[0] ?? 'their craft'}.` };
      }
      case 'work': {
        const suggestion = c.preferredJob === 'unemployed' ? 'They would rather help wherever they are needed.' : `They suggest the ${c.preferredJob} role (you can assign it in the People panel).`;
        return { ok: true, lines: [`${c.name}: "${c.lines.work}"`], note: suggestion };
      }
      case 'gift': {
        const ok = this.p.villagers.giftVillager(v.id, 'food', 1);
        return ok ? { ok: true, lines: [`${c.name} accepts the meal gratefully.`] } : { ok: false, lines: ['There is no food in the stockpile to give.'] };
      }
      case 'mission': {
        const pm = c.personal;
        if (!pm) return { ok: true, lines: [`${c.name} has nothing in particular to ask of you.`] };
        if (bond.trust < pm.minTrust) return { ok: true, lines: [`${c.name}: "There is something I would like your help with — when I know you better."`], note: `Needs trust ${pm.minTrust}.` };
        this.refreshMissions();
        return { ok: true, lines: [`${c.name}: "${pm.text}"`] };
      }
    }
  }

  // ===================== social =====================
  friendCount(): number {
    let n = 0;
    for (const r of this.revived.values()) if (this.p.villagers.relationships.get(PLAYER_ID, r.villagerId).affinity >= 25) n++;
    return n;
  }

  resolveConflict(id: string, how: 'mediate' | 'side_a' | 'side_b' | 'separate'): { ok: boolean; text: string } {
    const c = this.conflicts.find((x) => x.id === id && x.open);
    if (!c) return { ok: false, text: 'That dispute is already settled.' };
    const rel = this.p.villagers.relationships;
    const va = this.p.villagers.get(c.a), vb = this.p.villagers.get(c.b);
    if (!va || !vb) { c.open = false; return { ok: true, text: 'The dispute lapses.' }; }
    let text: string;
    if (how === 'mediate') {
      const lead = Math.max(0, ...[...this.people.values()].map((rt) => this.expertLevel(rt, 'leadership')));
      const trust = rel.get(PLAYER_ID, va.id).trust + rel.get(PLAYER_ID, vb.id).trust;
      const chance = clamp(0.5 + lead * 0.05 + trust * 0.002, 0, 0.95);
      if (this.rng.next() < chance) { rel.adjust(va.id, vb.id, 22, 12); this.reputation = clamp(this.reputation + 3); text = `${va.name} and ${vb.name} talk it through and part on better terms.`; }
      else { rel.adjust(va.id, vb.id, -2, -2); return { ok: false, text: `${va.name} and ${vb.name} are not ready to listen. Try again, or choose another approach.` }; }
    } else if (how === 'separate') {
      rel.adjust(va.id, vb.id, 8, 2); text = `You rearrange work so ${va.name} and ${vb.name} give each other room.`;
    } else {
      const winner = how === 'side_a' ? va : vb, loser = how === 'side_a' ? vb : va;
      rel.adjust(PLAYER_ID, winner.id, 4, 3); rel.adjust(PLAYER_ID, loser.id, -6, -4); rel.adjust(va.id, vb.id, 4, 0);
      text = `You side with ${winner.name}. ${loser.name} accepts it, stiffly.`;
    }
    c.open = false;
    this.noteEvent('revival:conflictResolved');
    this.p.emit('revival:conflictResolved', { id: c.id });
    return { ok: true, text };
  }

  canHoldFestival(): { ok: boolean; reason?: string } {
    const pop = this.p.villagers.population;
    if (pop < 3) return { ok: false, reason: 'Needs at least 3 people.' };
    if (this.p.day() - this.lastFestivalDay < 2) return { ok: false, reason: 'Hold a feast at most every two days.' };
    const cost = Math.ceil(pop * 1.5);
    if (this.p.stockpile.count('food') < cost) return { ok: false, reason: `Needs ${cost} food in the stockpile.` };
    return { ok: true };
  }
  holdFestival(): { ok: boolean; text: string } {
    const chk = this.canHoldFestival();
    if (!chk.ok) return { ok: false, text: chk.reason ?? 'Not now.' };
    const pop = this.p.villagers.population;
    this.p.stockpile.remove('food', Math.ceil(pop * 1.5));
    const hall = this.completeStructures('community_hall') > 0;
    this.p.villagers.communityEvent({ social: hall ? 40 : 28, health: 5, rest: 5, bonds: { kind: 'talk', pairs: Math.max(3, pop) } });
    this.lastFestivalDay = this.p.day();
    this.reputation = clamp(this.reputation + 4);
    for (const c of this.conflicts) if (c.open && this.rng.next() < 0.5) { c.open = false; this.p.villagers.relationships.adjust(c.a, c.b, 10, 4); }
    this.noteEvent('social:event');
    this.p.emit('revival:festival', { population: pop });
    return { ok: true, text: hall ? 'The hall rings with music and shared food. Old grudges soften.' : 'A fire, a pot and a story — everyone leaves lighter.' };
  }

  // ===================== settlements =====================
  canFoundOutpost(): { ok: boolean; reason?: string } {
    if (this.report.tier < 2) return { ok: false, reason: 'Reach the Hamlet of the Woken first.' };
    if (this.outposts.length >= 4) return { ok: false, reason: 'You already maintain four outposts.' };
    if (this.p.villagers.population < 4) return { ok: false, reason: 'Needs at least 4 people.' };
    const pos = this.p.playerPosition();
    if (this.outposts.some((o) => dist2d(o.position, pos) < 80) || dist2d(this.p.structures.gatheringPlace(), pos) < 80) return { ok: false, reason: 'Too close to an existing settlement.' };
    if (this.p.stockpile.count('wood') < 20 || this.p.stockpile.count('stone') < 10) return { ok: false, reason: 'Needs 20 wood and 10 stone in the stockpile.' };
    return { ok: true };
  }
  foundOutpost(name?: string): { ok: boolean; text: string } {
    const chk = this.canFoundOutpost();
    if (!chk.ok) return { ok: false, text: chk.reason ?? 'Not possible.' };
    this.p.stockpile.remove('wood', 20); this.p.stockpile.remove('stone', 10);
    const pos = this.p.playerPosition();
    let leader: string | null = null, bestL = 0;
    for (const rt of this.people.values()) { const l = this.expertLevel(rt, 'leadership'); if (l > bestL) { bestL = l; leader = rt.villagerId; } }
    const o: Outpost = { id: `outpost_${this.outposts.length + 1}`, name: name?.trim() || `Outpost ${this.outposts.length + 1}`, position: { ...pos }, region: this.p.regionAt(pos.x, pos.z), day: this.p.day(), leader };
    this.outposts.push(o);
    this.reputation = clamp(this.reputation + 5);
    this.p.emit('revival:outpostFounded', { id: o.id, name: o.name });
    this.refreshReport();
    return { ok: true, text: `${o.name} is founded. Scouts there will watch for sleepers within 60 units.` };
  }

  // ===================== missions =====================
  private facts(): Facts {
    const structs = this.p.structures.list().filter((s) => s.complete);
    const builds = new Map<string, number>();
    for (const s of structs) builds.set(s.blueprintId, (builds.get(s.blueprintId) ?? 0) + 1);
    const discovered = new Set<string>(), byRegion = new Map<string, number>(), conds = new Map<string, number>();
    for (const s of this.statues.values()) {
      if (s.discovered) { discovered.add(s.characterId); byRegion.set(s.region, (byRegion.get(s.region) ?? 0) + 1); }
      if (s.revived) conds.set(s.condition, (conds.get(s.condition) ?? 0) + 1);
    }
    const jobs = new Map<string, number>();
    for (const v of this.p.villagers.list()) jobs.set(v.job, (jobs.get(v.job) ?? 0) + 1);
    return {
      discovered, discoveredByRegion: byRegion, regionsVisited: this.visited.size, revived: new Set(this.revived.keys()), revivedConditions: conds,
      population: this.p.villagers.population, techs: new Set(this.p.research.completed()), builds, metrics: this.report.metrics, tier: this.report.tier,
      stock: (item) => this.holdings(item), talked: this.talked, samples: this.samples, experiments: this.experiments, events: this.events, jobs, friends: this.friendCount(),
    };
  }

  missionStatus(id: string): MissionStatus { return this.missions.get(id)?.status ?? 'locked'; }

  missionViews(): MissionView[] {
    const f = this.facts();
    return MISSIONS.map((def) => {
      const status = this.missionStatus(def.id);
      return { def, status, progress: def.objectives.map((o) => evaluateObjective(o, f)), offered: status === 'locked' && this.canOffer(def) };
    });
  }

  private canOffer(def: MissionDef): boolean {
    if (!def.requires.every((r) => this.missionStatus(r) === 'completed')) return false;
    if (def.needsCharacter) {
      const rec = this.revived.get(def.needsCharacter);
      if (!rec) return false;
      const pm = ROSTER_BY_ID.get(def.needsCharacter)?.personal;
      if (pm && this.p.villagers.relationships.get(PLAYER_ID, rec.villagerId).trust < pm.minTrust) return false;
    }
    return true;
  }

  refreshMissions(): void {
    const f = this.facts();
    for (const def of MISSIONS) {
      let st = this.missions.get(def.id);
      if (!st && this.canOffer(def)) {
        st = { status: 'active', day: this.p.day() };
        this.missions.set(def.id, st);
        this.p.emit('revival:missionStarted', { id: def.id, title: def.title });
        this.p.toast(`New mission: ${def.title}`, 'info');
        if (def.cutsceneStart && !this.seenCutscenes.has(`ms_${def.id}`)) { this.seenCutscenes.add(`ms_${def.id}`); this.cutscenes.push({ id: `ms_${def.id}`, title: def.title, lines: [...def.cutsceneStart] }); }
        if (def.needsCharacter) { const rt = this.runtimeByCharacter(def.needsCharacter); if (rt) rt.personalState = 'active'; }
      }
      if (st?.status === 'active' && def.objectives.every((o) => evaluateObjective(o, f).done)) this.completeMission(def, st);
    }
  }

  private completeMission(def: MissionDef, st: { status: MissionStatus; day: number }): void {
    st.status = 'completed'; st.day = this.p.day();
    const r = def.reward;
    for (const it of r.items ?? []) this.p.inventory.add(it.itemId, it.qty);
    for (const it of r.stockpile ?? []) this.p.stockpile.add(it.itemId, it.qty);
    if (r.knowledge) this.p.research.grantKnowledge(r.knowledge);
    if (r.reputation) this.reputation = clamp(this.reputation + r.reputation);
    if (r.lore) this.unlockLore(r.lore);
    if (r.flag) this.flags.add(r.flag);
    if (r.trust && def.needsCharacter) { const rec = this.revived.get(def.needsCharacter); if (rec) this.p.villagers.relationships.adjust(PLAYER_ID, rec.villagerId, r.trust, r.trust); }
    if (def.needsCharacter) { const rt = this.runtimeByCharacter(def.needsCharacter); if (rt) rt.personalState = 'done'; }
    this.p.emit('revival:missionCompleted', { id: def.id, title: def.title });
    this.p.toast(`Mission complete: ${def.title}`, 'success');
    if (def.cutsceneEnd && !this.seenCutscenes.has(`me_${def.id}`)) { this.seenCutscenes.add(`me_${def.id}`); this.cutscenes.push({ id: `me_${def.id}`, title: def.title, lines: [...def.cutsceneEnd] }); }
    if (def.id === 'main_long_waking') this.p.emit('story:ending', { id: 'long_waking', title: 'The Long Waking' });
  }

  unlockLore(id: string): void {
    if (this.lore.has(id) || !REVIVAL_LORE_BY_ID.has(id)) return;
    this.lore.add(id);
    this.p.emit('revival:lore', { id });
    this.p.toast(`Lore discovered: ${REVIVAL_LORE_BY_ID.get(id)?.title ?? id}`, 'info');
  }

  /** True when `pos` stands on a completed paved road segment. */
  isOnRoad(pos: Vec3): boolean {
    return this.p.structures.list().some((s) => s.complete && s.blueprintId === 'paved_road' && Math.abs(s.position.x - pos.x) <= 3 && Math.abs(s.position.z - pos.z) <= 3);
  }

  /** First unresearched tech on the way to `target` whose own prerequisites are all done. */
  private nextTechTowards(target: string): string | null {
    const seen = new Set<string>();
    const visit = (id: string): string | null => {
      if (seen.has(id) || this.p.research.isResearched(id)) return null;
      seen.add(id);
      const def = TECH_DEFS.find((t) => t.id === id);
      if (!def) return null;
      for (const pre of def.prereqs) { const r = visit(pre); if (r) return r; }
      return id;
    };
    return visit(target);
  }

  /** Plain-language "what next" guidance, driven by actual state. Used by the tracker and the registry. */
  guide(): Guide {
    const structures = this.p.structures.list();
    const built = (id: string): boolean => structures.some((s) => s.complete && s.blueprintId === id);
    if (this.revived.size === 0) {
      if (this.discoveredCount() === 0) return { title: 'Find a sleeper', line: 'Walk around the starting camp: three petrified people stand within about 110 units. Approach any standing stone figure.' };
      const step = this.nextTechTowards('revival_fluid');
      if (step) {
        const def = TECH_DEFS.find((t) => t.id === step);
        const needsTable = def?.requiresStation === 'research_table' && !built('research_table');
        if (needsTable) return { title: 'Build a Research Table', line: 'Research Record Keeping first, then build a Research Table (open Structures with B). Gather wood, stone and rope.' };
        return { title: `Research ${def?.name ?? step}`, line: `Open Research (T). It costs ${def?.knowledgeCost ?? '?'} knowledge — earn it by running experiments, crafting, building and finding sleepers.` };
      }
      if (!built('revival_basin')) return { title: 'Build a Revival Basin', line: 'Open Structures (B) and build a Revival Basin: stone ×10, clay ×6, wood ×4.' };
      const have = (i: string): number => this.holdings(i);
      if (have('revival_fluid') < 1) {
        const missing = [['healing_herb', 3, 'healing herbs (herb patches in the grass and groves)'], ['charcoal', 1, 'charcoal (burn wood at a campfire)'], ['clay', 1, 'clay (Clay Banks, marked on the full map)']] as const;
        const short = missing.filter(([i, n]) => have(i) < n).map(([, n, label]) => `${n}× ${label}`);
        return { title: 'Brew Restoration Fluid', line: short.length ? `Gather ${short.join(', ')}, then craft Restoration Fluid beside the basin (C).` : 'Craft Restoration Fluid beside your Revival Basin (C).' };
      }
      const target = [...this.statues.values()].filter((s) => s.discovered && !s.revived && s.condition === 'sound')[0] ?? [...this.statues.values()].find((s) => s.discovered && !s.revived);
      return { title: 'Wake your first sleeper', line: target ? `Walk to the ${target.condition} sleeper you found and press E. ${this.samples === 0 ? 'Take a tissue sample first (it feeds the Stone Skin Survey), then Revive. ' : 'Then choose Revive. '}Keep food ready for them.` : 'Find a sleeper to wake.' };
    }
    const active = this.missionViews().filter((v) => v.status === 'active').sort((a, b) => (a.def.category === 'main' ? 0 : 1) - (b.def.category === 'main' ? 0 : 1))[0];
    if (!active) return { title: 'Rebuild', line: 'Wake more sleepers, build housing, food and workshops, and keep everyone fed.' };
    const open = active.progress.find((p) => !p.done);
    return { title: active.def.title, line: open ? `${open.label} (${Math.floor(open.current)}/${open.target})` : 'Objectives complete.' };
  }

  // ===================== external notifications =====================
  noteEvent(name: string, n = 1): void { this.events.set(name, (this.events.get(name) ?? 0) + n); }
  noteExperiment(id: string): void { this.experiments.add(id); }
  setDanger(kind: string, seconds: number): void {
    this.dangerKind = kind;
    this.dangerUntil = Math.max(this.dangerUntil, this.clock + seconds);
    const speakers = [...this.people.values()];
    const rt = speakers.length ? speakers[Math.floor(this.rng.next() * speakers.length)] : undefined;
    const c = rt ? ROSTER_BY_ID.get(rt.characterId) : undefined;
    if (c) this.p.toast(`${c.name}: "${c.lines.danger}"`, 'warning');
  }
  /** Skilled farmers coax extra yield out of every harvest. */
  onCropHarvested(yields: ReadonlyArray<{ itemId: string; count: number }>): void {
    const lvl = this.effective('agriculture');
    if (lvl <= 0) return;
    for (const y of yields) {
      this.frac.crop += y.count * lvl * 0.03;
      const whole = Math.floor(this.frac.crop);
      if (whole > 0) { this.frac.crop -= whole; this.p.stockpile.add(y.itemId, whole); this.p.emit('revival:bonusYield', { itemId: y.itemId, qty: whole }); }
    }
  }

  // ===================== simulation =====================
  update(dt: number): void {
    if (dt <= 0) return;
    this.clock += dt;
    this.ensureGenerated();
    for (const s of this.statues.values()) if (s.reviving > 0 && !s.revived) this.advanceRevival(s, dt);
    const a = this.acc;
    a.second += dt; a.mission += dt; a.civ += dt; a.sync += dt; a.cook += dt; a.teach += dt; a.scout += dt; a.schedule += dt; a.tools += dt;
    if (a.second >= 1) { const step = a.second; a.second = 0; this.secondTick(step); }
    if (a.schedule >= 2.5) { a.schedule = 0; this.applySchedules(); }
    if (a.civ >= 4) { a.civ = 0; this.refreshReport(); }
    if (a.mission >= 2) { a.mission = 0; this.refreshMissions(); }
    if (a.sync >= 20) { a.sync = 0; this.syncSkills(); }
    if (a.cook >= 25) { a.cook = 0; this.cookTick(); }
    if (a.teach >= 12) { a.teach = 0; this.teachTick(); }
    if (a.scout >= 20) { a.scout = 0; this.scoutTick(); }
    if (a.tools >= 5) { const step = a.tools; a.tools = 0; this.manufactureTick(step); }
    const day = this.p.day();
    if (day !== this.lastDay) { const first = this.lastDay < 0; this.lastDay = day; if (!first) this.dailyTick(); }
  }

  /** Positions of everyone present; never empty and never contains non-finite values. */
  private attendeePositions(): Vec3[] {
    const list = (this.p.attendees?.() ?? []).filter((v) => Number.isFinite(v.x) && Number.isFinite(v.z));
    return list.length > 0 ? [...list] : [this.p.playerPosition()];
  }
  private nearestAttendee(at: Vec3): Vec3 {
    let best = this.attendeePositions()[0]!;
    for (const a of this.attendeePositions()) if (dist2d(a, at) < dist2d(best, at)) best = a;
    return best;
  }
  /** True while at least one present player can support the ceremony. */
  ceremonySupported(statueId: string): boolean {
    const s = this.statues.get(statueId);
    return !!s && this.attendeePositions().some((a) => dist2d(a, s.position) <= REVIVE_RANGE + 6);
  }

  private advanceRevival(s: PetrifiedHuman, dt: number): void {
    if (!this.ceremonySupported(s.id)) return; // paused, not failed: nothing is lost while everyone is away or disconnected
    s.reviving = Math.min(1, s.reviving + dt / REVIVE_SECONDS);
    if (s.reviving >= 1) this.completeRevival(s);
  }

  private secondTick(dt: number): void {
    const pos = this.p.playerPosition();
    for (const a of this.attendeePositions()) this.discoverNear(a);
    const region = this.p.regionAt(pos.x, pos.z);
    if (region && !this.visited.has(region)) { this.visited.add(region); this.p.emit('revival:regionVisited', { region }); }
    this.researchTick(dt); this.medicineTick(dt); this.buildTick(dt); this.moraleTick(dt); this.trainTick(dt);
  }

  private stationPosition(): Vec3 | null {
    const s = this.p.structures.list().find((x) => x.complete && (x.blueprintId === 'restoration_lab' || x.blueprintId === 'laboratory'))
      ?? this.p.structures.list().find((x) => x.complete && x.blueprintId === 'research_table');
    return s ? s.position : null;
  }

  /** Scientists speed up active research and slowly produce knowledge. */
  private researchTick(dt: number): void {
    const sci = this.effective('science');
    if (sci <= 0) return;
    const station = this.stationPosition();
    if (!station) return;
    const assist = this.effectiveNear('science', station, 9);
    const lab = this.completeStructures('restoration_lab', 'laboratory') > 0 ? 1.3 : 1;
    if (this.p.research.active()) this.p.research.accelerate(dt * Math.min(1.5, (sci * 0.03 + assist * 0.05) * lab));
    this.frac.knowledge += dt * (sci * 0.003 + assist * 0.004) * lab;
    if (this.frac.knowledge >= 1) { const whole = Math.floor(this.frac.knowledge); this.frac.knowledge -= whole; this.p.research.grantKnowledge(whole); this.p.emit('revival:researchProgress', { knowledge: whole }); }
  }

  /** Medics and clinics heal people and the player. */
  private medicineTick(dt: number): void {
    const clinics = this.p.structures.list().filter((s) => s.complete && (s.blueprintId === 'clinic' || s.blueprintId === 'field_hospital'));
    const pp = this.p.playerPosition();
    let healPlayer = 0;
    const list = this.p.villagers.list();
    for (const rt of this.people.values()) {
      const lvl = this.expertLevel(rt, 'medicine');
      const m = this.p.villagers.get(rt.villagerId);
      if (!m || lvl <= 0) continue;
      for (const v of list) if (v.id !== m.id && dist2d(v.position, m.position) <= 14) v.needs.health = clamp(v.needs.health + 0.15 * lvl * dt);
      if (dist2d(pp, m.position) <= 12) healPlayer += 0.08 * lvl * dt;
    }
    for (const c of clinics) {
      for (const v of list) if (dist2d(v.position, c.position) <= 14) { v.needs.health = clamp(v.needs.health + 0.4 * dt); v.needs.rest = clamp(v.needs.rest + 0.2 * dt); }
      if (dist2d(pp, c.position) <= 9) healPlayer += 0.12 * dt;
    }
    if (healPlayer > 0) this.p.healPlayer(healPlayer);
  }

  /** Builders add labour to unfinished sites; engineers keep structures in repair. */
  private buildTick(dt: number): void {
    const hour = this.p.hour();
    if (hour < 6 || hour >= 20) return;
    const structures = this.p.structures.list();
    const sites = structures.filter((s) => !s.complete);
    const damaged = structures.filter((s) => s.complete && s.hp < s.maxHp);
    if (!sites.length && !damaged.length) return;
    for (const rt of this.people.values()) {
      const v = this.p.villagers.get(rt.villagerId);
      if (!v || v.activity?.type === 'sleep') continue;
      const con = this.expertLevel(rt, 'construction'), eng = this.expertLevel(rt, 'engineering');
      if (con + eng <= 0) continue;
      const site = sites.find((s) => dist2d(s.position, v.position) <= 25);
      if (site) this.p.structures.addWork(site.id, dt * 0.06 * (con + eng * 0.5));
      const dmg = damaged.find((s) => dist2d(s.position, v.position) <= 25);
      if (dmg && eng > 0) this.p.structures.repair(dmg.id, dt * 0.4 * eng);
    }
  }

  /** Leaders lift spirits; community halls and festivals matter. */
  private moraleTick(dt: number): void {
    const lead = this.effective('leadership');
    const halls = this.p.structures.list().filter((s) => s.complete && s.blueprintId === 'community_hall');
    for (const v of this.p.villagers.list()) {
      if (lead > 0) v.needs.social = clamp(v.needs.social + lead * 0.004 * dt);
      for (const h of halls) if (dist2d(h.position, v.position) <= 20) { v.needs.social = clamp(v.needs.social + 0.3 * dt); break; }
      const rt = this.people.get(v.id);
      if (rt) rt.mood = clamp(rt.mood + ((v.needs.hunger + v.needs.rest + v.needs.social + v.needs.health) / 4 - rt.mood) * 0.05);
    }
  }

  /** Work trains the matching expert skill; levels persist and feed back into the job system. */
  private trainTick(dt: number): void {
    for (const rt of this.people.values()) {
      const v = this.p.villagers.get(rt.villagerId);
      if (!v) continue;
      rt.activityLabel = this.labelFor(v);
      if (v.activity?.type !== 'work') continue;
      const sk = JOB_SKILL[v.job];
      if (!sk) continue;
      this.gainXp(rt, v, sk, dt * 0.6 * (v.traits.includes('diligent') ? 1.2 : 1));
    }
  }

  private gainXp(rt: CharacterRuntime, v: Villager, skill: ExpertSkillId, xp: number): void {
    const before = levelFromExpertXp(rt.expertXp[skill]);
    rt.expertXp[skill] += xp;
    const after = levelFromExpertXp(rt.expertXp[skill]);
    if (after > before && after > rt.expert[skill]) {
      rt.expert[skill] = after; rt.role = roleTitle(rt.expert);
      this.p.emit('revival:levelUp', { villagerId: v.id, skill, level: after });
      this.p.toast(`${v.name}'s ${skill} improves to level ${after}.`, 'success');
    }
  }

  private syncSkills(): void {
    for (const rt of this.people.values()) {
      const v = this.p.villagers.get(rt.villagerId);
      if (!v) continue;
      for (const sk of EXPERT_SKILLS) {
        const sim = SIM_SKILL_MAP[sk];
        if (sim && rt.expert[sk] > 0) v.skills[sim] = Math.max(v.skills[sim], simXpFromExpert(rt.expert[sk]));
      }
    }
  }

  private cookTick(): void {
    const pairs: Array<[string, string]> = [['raw_meat', 'cooked_meat'], ['raw_fish', 'cooked_fish'], ['tuber', 'cooked_tuber']];
    for (const rt of this.people.values()) {
      const lvl = this.expertLevel(rt, 'cooking');
      if (lvl <= 0) continue;
      let budget = 1 + Math.floor(lvl / 3);
      for (const [raw, cooked] of pairs) {
        while (budget > 0 && this.p.stockpile.count(raw) > 0 && this.p.stockpile.remove(raw, 1)) {
          this.p.stockpile.add(cooked, 1 + (lvl >= 4 && this.rng.next() < lvl * 0.05 ? 1 : 0));
          budget--; this.p.emit('revival:cooked', { raw, cooked });
        }
      }
    }
  }

  private teachTick(): void {
    const day = this.p.day();
    const school = this.p.structures.list().find((s) => s.complete && s.blueprintId === 'schoolhouse');
    const list = this.p.villagers.list();
    for (const rt of this.people.values()) {
      const lvl = this.expertLevel(rt, 'teaching');
      const t = this.p.villagers.get(rt.villagerId);
      if (!t || lvl <= 0 || t.activity?.type === 'sleep') continue;
      const hour = this.p.hour();
      if (hour < 7 || hour >= 20) continue;
      const pupils = list.filter((v) => v.id !== t.id && dist2d(v.position, t.position) <= 25 && v.activity?.type !== 'sleep').slice(0, 3);
      if (!pupils.length) continue;
      const mult = school && dist2d(school.position, t.position) <= 25 ? 2 : 1;
      for (const pupil of pupils) {
        const job = pupil.job === 'unemployed' ? 'gatherer' : pupil.job;
        const sk = JOB_SKILL[job];
        const sim = sk ? SIM_SKILL_MAP[sk] : null;
        if (sim) { const lv = addXp(pupil, sim, 4 * lvl * mult); if (lv !== null) this.p.emit('villager:skillLevelUp', { id: pupil.id, skill: sim, level: lv }); }
        const prt = this.people.get(pupil.id);
        if (prt && sk) this.gainXp(prt, pupil, sk, 3 * lvl * mult);
        pupil.needs.social = clamp(pupil.needs.social + 3);
      }
      rt.lastTaughtDay = day;
      this.gainXp(rt, t, 'teaching', 2);
      this.noteEvent('revival:lesson');
      this.p.emit('revival:lesson', { teacher: t.id, pupils: pupils.length });
    }
  }

  /** Explorers scout for sleepers over time. */
  private scoutTick(): void {
    const exp = this.effective('exploration');
    if (exp <= 0) return;
    if (this.rng.next() > Math.min(0.6, exp * 0.03)) return;
    const home = this.p.structures.gatheringPlace();
    const target = [...this.statues.values()].filter((s) => !s.discovered && !s.revived).sort((a, b) => dist2d(a.position, home) - dist2d(b.position, home))[0];
    if (target) this.discover(target, 'scouted');
  }

  /** Manufactories turn raw stone and wood into tools while skilled hands are at work. */
  private manufactureTick(dt: number): void {
    const factories = this.p.structures.list().filter((s) => s.complete && (s.blueprintId === 'manufactory' || s.blueprintId === 'machine_workshop'));
    for (const f of factories) {
      const crew = this.effectiveNear('manufacturing', f.position, 30) + this.effectiveNear('engineering', f.position, 30) * 0.5 + this.effectiveNear('crafting', f.position, 30) * 0.3;
      if (crew <= 0) continue;
      this.frac.tools += dt * crew * 0.01 * (f.blueprintId === 'manufactory' ? 1 : 0.6);
      while (this.frac.tools >= 1) {
        if (this.p.stockpile.count('stone') >= 2 && this.p.stockpile.count('wood') >= 1) {
          this.p.stockpile.remove('stone', 2); this.p.stockpile.remove('wood', 1); this.p.stockpile.add('tools', 1);
          this.p.emit('revival:manufactured', { item: 'tools', qty: 1 });
        }
        this.frac.tools -= 1;
      }
    }
  }

  // ----- daily life -----
  private dailyTick(): void {
    // Conflicts: people who dislike each other eventually clash.
    const rel = this.p.villagers.relationships;
    const recs = [...this.revived.values()];
    if (this.openConflicts().length < 3 && recs.length >= 2 && this.rng.next() < 0.45) {
      const a = recs[Math.floor(this.rng.next() * recs.length)], b = recs[Math.floor(this.rng.next() * recs.length)];
      if (a && b && a.villagerId !== b.villagerId && rel.get(a.villagerId, b.villagerId).affinity <= 5
        && !this.conflicts.some((c) => c.open && ((c.a === a.villagerId && c.b === b.villagerId) || (c.a === b.villagerId && c.b === a.villagerId)))) {
        const causes = ['a disagreement over how rations are shared', 'who gets the best bed in the shelter', 'noise from the workshop at night', 'a borrowed tool that never came back', 'whose turn it is to haul water'];
        this.conflicts.push({ id: `c${this.nextConflictId++}`, a: a.villagerId, b: b.villagerId, cause: causes[Math.floor(this.rng.next() * causes.length)] ?? causes[0]!, day: this.p.day(), open: true });
        this.p.emit('revival:conflict', { a: a.villagerId, b: b.villagerId });
      }
    }
    const lead = this.effective('leadership');
    for (const c of this.conflicts) {
      if (!c.open) continue;
      if (lead >= 6 && this.rng.next() < Math.min(0.6, lead * 0.04)) { c.open = false; rel.adjust(c.a, c.b, 12, 6); this.noteEvent('revival:conflictResolved'); continue; }
      if (this.p.day() - c.day >= 3) { c.open = false; rel.adjust(c.a, c.b, -10, -6); this.reputation = clamp(this.reputation - 2); }
    }
    // Recruitment: a respected, well-led settlement draws wanderers in.
    const pop = this.p.villagers.population;
    const food = this.p.stockpile.count('food');
    if (pop >= 2 && pop < this.report.populationCap && food >= pop * 3 && this.p.structures.housing() > pop) {
      const chance = Math.min(0.5, 0.06 + lead * 0.02 + this.reputation / 600);
      if (this.rng.next() < chance) {
        const name = WANDERER_NAMES[this.recruited % WANDERER_NAMES.length] ?? 'Wanderer';
        const spawn = this.p.structures.gatheringPlace();
        const v = this.p.villagers.spawnVillager({ name: `${name} the Wanderer`, position: { x: spawn.x + 6, y: this.p.heightAt(spawn.x + 6, spawn.z), z: spawn.z }, community: 'wanderers' });
        rel.adjust(PLAYER_ID, v.id, 4, 6);
        this.recruited++;
        this.p.emit('revival:recruited', { id: v.id, name: v.name });
        this.p.toast(`${v.name} has heard of your settlement and asks to join.`, 'success');
      }
    }
    this.reputation = clamp(this.reputation + (this.report.metrics.cohesion >= 60 ? 0.4 : 0) - (this.report.metrics.food < 15 && pop > 0 ? 1 : 0));
  }

  private labelFor(v: Villager): string {
    const a = v.activity;
    if (!a) return 'Deciding';
    const tag = a.data?.rv;
    if (typeof tag === 'string') return tag;
    switch (a.type) {
      case 'work': return `Working (${v.job})`;
      case 'eat': return 'Eating';
      case 'sleep': return 'Sleeping';
      case 'deliver': return 'Delivering goods';
      case 'socialize': { const other = this.p.villagers.get(String(a.data?.partner ?? '')); return other ? `Chatting with ${other.name}` : 'Chatting'; }
      default: return 'Resting';
    }
  }

  /** Overlay daily routine onto idle moments: lessons, research help, evening gatherings and reactions to danger. */
  private applySchedules(): void {
    const hour = this.p.hour();
    const hall = this.p.structures.list().find((s) => s.complete && s.blueprintId === 'community_hall');
    const school = this.p.structures.list().find((s) => s.complete && s.blueprintId === 'schoolhouse');
    const station = this.stationPosition();
    const home = this.p.structures.gatheringPlace();
    const storage = this.p.structures.storage();
    const place = (v: Villager, target: Vec3, tag: string, seconds = 8): void => {
      v.activity = { type: 'idle', target: { ...target }, duration: seconds, elapsed: 0, data: { rv: tag } };
    };
    const dangerous = this.inDanger();
    for (const v of this.p.villagers.list()) {
      const a = v.activity;
      if (a && (a.type === 'sleep' || a.type === 'eat')) continue;
      const rt = this.people.get(v.id);
      if (dangerous) {
        if (a && a.type === 'work' && v.needs.hunger > 20 && !rt) continue;
        const guard = rt && (this.expertLevel(rt, 'hunting') >= 4 || this.expertLevel(rt, 'leadership') >= 5);
        if (guard) place(v, home, `Guarding (${this.dangerKind || 'danger'})`, 10);
        else place(v, hall?.position ?? storage, `Sheltering (${this.dangerKind || 'danger'})`, 10);
        continue;
      }
      if (a && a.type === 'work') continue;
      if (!a || a.type === 'idle') {
        if (rt && hour >= 9 && hour < 12 && this.expertLevel(rt, 'teaching') > 0) { place(v, school?.position ?? hall?.position ?? home, 'Teaching a lesson'); continue; }
        if (rt && hour >= 8 && hour < 18 && station && this.expertLevel(rt, 'science') >= 2) { place(v, station, 'Assisting research'); continue; }
        if (hour >= 18 && hour < 21 && (v.traits.includes('sociable') || rt)) { place(v, hall?.position ?? home, 'Evening gathering'); v.needs.social = clamp(v.needs.social + 1.5); continue; }
        if (rt && hour >= 12 && hour < 13) { place(v, hall?.position ?? home, 'Midday meal'); continue; }
      }
    }
  }

  // ===================== civilization =====================
  private computeReport(): CivReport {
    const list = this.p.villagers.list();
    const built = new Map<string, number>();
    for (const s of this.p.structures.list()) if (s.complete) built.set(s.blueprintId, (built.get(s.blueprintId) ?? 0) + 1);
    const avg = (f: (v: Villager) => number): number => (list.length ? list.reduce((t, v) => t + f(v), 0) / list.length : 0);
    let aff = 0, pairs = 0;
    const recs = [...this.revived.values()];
    for (let i = 0; i < recs.length; i++) for (let j = i + 1; j < recs.length; j++) { aff += this.p.villagers.relationships.get(recs[i]!.villagerId, recs[j]!.villagerId).affinity; pairs++; }
    return computeCivReport({
      population: list.length, housingCapacity: this.p.structures.housing(), foodStock: this.p.stockpile.count('food'), avgHealth: avg((v) => v.needs.health),
      avgSocial: avg((v) => v.needs.social), avgAffinity: pairs ? aff / pairs : 0, openConflicts: this.openConflicts().length, built,
      people: this.people_().map((r) => ({ ...r.expert, ...Object.fromEntries(EXPERT_SKILLS.map((s) => [s, this.expertLevel(r, s)])) } as ExpertSkills)),
      techCount: this.p.research.completed().length, techTotal: Math.max(1, this.p.research.totalTechs()), outposts: this.outposts.length,
      revived: this.revived.size, totalSleepers: this.statues.size,
    });
  }

  refreshReport(): void {
    const before = this.report.tier;
    this.report = this.computeReport();
    if (this.report.tier > before) {
      const name = CIV_TIERS[this.report.tier]?.name ?? '';
      this.p.emit('revival:tierChanged', { from: before, to: this.report.tier, name });
      this.p.toast(`Your settlement has grown: ${name}.`, 'success');
    }
  }

  skillTotals(): Record<ExpertSkillId, number> {
    const out = {} as Record<ExpertSkillId, number>;
    const list = this.expertList();
    for (const s of EXPERT_SKILLS) out[s] = skillSum(list, s);
    return out;
  }

  // ===================== persistence =====================
  serialize(): RevivalSave {
    return {
      version: REVIVAL_SAVE_VERSION, generatedSeed: this.generatedSeed, statues: JSON.parse(JSON.stringify([...this.statues.values()])) as PetrifiedHuman[],
      revived: [...this.revived.values()], people: JSON.parse(JSON.stringify([...this.people.values()])) as CharacterRuntime[], reputation: this.reputation,
      missions: Object.fromEntries(this.missions), flags: [...this.flags], lore: [...this.lore], talked: [...this.talked], samples: this.samples,
      experiments: [...this.experiments], events: Object.fromEntries(this.events), visited: [...this.visited], conflicts: this.conflicts.map((c) => ({ ...c })),
      outposts: JSON.parse(JSON.stringify(this.outposts)) as Outpost[], lastFestivalDay: this.lastFestivalDay, nextConflictId: this.nextConflictId,
      rngState: this.rng.state, seenCutscenes: [...this.seenCutscenes], recruited: this.recruited, lastDay: this.lastDay,
      pendingScenes: this.cutscenes.map((c) => ({ id: c.id, title: c.title, lines: [...c.lines] })),
    };
  }

  deserialize(data: unknown): void {
    this.reset();
    if (!data || typeof data !== 'object') return;
    const d = data as Partial<RevivalSave>;
    const arr = <T>(x: T[] | undefined): T[] => (Array.isArray(x) ? x : []);
    this.generatedSeed = typeof d.generatedSeed === 'number' ? d.generatedSeed : null;
    const CONDITIONS: readonly string[] = ['sound', 'weathered', 'cracked', 'fragmentary'];
    const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
    for (const raw of arr(d.statues)) {
      const s = raw as Partial<PetrifiedHuman> | null;
      if (!s || typeof s !== 'object' || typeof s.characterId !== 'string') continue;
      const c = ROSTER_BY_ID.get(s.characterId);
      if (!c) continue;
      const id = `sleeper_${c.id}`; // canonical id: a damaged or forged id can never create a second statue for one person
      if (this.statues.has(id)) continue;
      const pos = s.position as Partial<Vec3> | undefined;
      const posOk = !!pos && fin(pos.x) && fin(pos.y) && fin(pos.z);
      const condition = (typeof s.condition === 'string' && CONDITIONS.includes(s.condition) ? s.condition : c.condition) as PetrifiedHuman['condition'];
      const revived = s.revived === true;
      const reviving = revived ? 1 : fin(s.reviving) ? Math.max(0, Math.min(1, s.reviving)) : 0;
      this.statues.set(id, {
        id, characterId: c.id, position: posOk ? { x: pos.x as number, y: pos.y as number, z: pos.z as number } : { x: 0, y: 0, z: 0 },
        region: (typeof s.region === 'string' ? s.region : c.region) as PetrifiedHuman['region'], discovery: s.discovery ?? c.discovery, condition,
        sampled: s.sampled === true, discovered: s.discovered === true || revived, mended: typeof s.mended === 'boolean' ? s.mended : condition !== 'fragmentary',
        reviving, revived, discoveredDay: fin(s.discoveredDay) ? s.discoveredDay : null,
      });
      if (!posOk) this.needsPlacement.add(id);
    }
    // New roster entries (from newer versions) appear on next ensureGenerated only if nothing was saved.
    for (const r of arr(d.revived)) if (r && ROSTER_BY_ID.has(r.characterId)) this.revived.set(r.characterId, r);
    for (const rt of arr(d.people)) {
      if (!rt || !ROSTER_BY_ID.has(rt.characterId)) continue;
      const expert = newExpertSkills(), xp = newExpertSkills();
      for (const s of EXPERT_SKILLS) { expert[s] = rt.expert?.[s] ?? 0; xp[s] = rt.expertXp?.[s] ?? xpForLevel(Math.max(1, expert[s])); }
      this.people.set(rt.villagerId, { ...rt, expert, expertXp: xp, role: roleTitle(expert), equipment: arr(rt.equipment) });
    }
    this.reputation = typeof d.reputation === 'number' ? d.reputation : 0;
    for (const [k, v] of Object.entries(d.missions ?? {})) if (MISSION_BY_ID.has(k) && v && (v.status === 'active' || v.status === 'completed')) this.missions.set(k, v);
    for (const f of arr(d.flags)) this.flags.add(f);
    for (const l of arr(d.lore)) this.lore.add(l);
    for (const t of arr(d.talked)) this.talked.add(t);
    this.samples = d.samples ?? 0;
    for (const e of arr(d.experiments)) this.experiments.add(e);
    for (const [k, v] of Object.entries(d.events ?? {})) if (typeof v === 'number') this.events.set(k, v);
    for (const r of arr(d.visited)) this.visited.add(r);
    this.conflicts = arr(d.conflicts).map((c) => ({ ...c }));
    this.outposts = arr(d.outposts);
    this.lastFestivalDay = d.lastFestivalDay ?? -99; this.nextConflictId = d.nextConflictId ?? 1; this.recruited = d.recruited ?? 0;
    this.lastDay = typeof d.lastDay === 'number' ? d.lastDay : -1;
    if (typeof d.rngState === 'number') this.rng.state = d.rngState;
    for (const c of arr(d.seenCutscenes)) this.seenCutscenes.add(c);
    for (const c of arr(d.pendingScenes)) {
      if (c && typeof c.id === 'string' && typeof c.title === 'string' && Array.isArray(c.lines) && c.lines.length > 0 && c.lines.every((l) => typeof l === 'string')) this.cutscenes.push({ id: c.id, title: c.title, lines: [...c.lines] });
    }
    this.report = this.computeReport();
  }

  /** Reconnects runtime records to villagers after load (villager save restores before ours; this keeps both consistent). */
  reconcile(): void {
    this.adoptOrphans();
    for (const [vid, rt] of [...this.people]) {
      if (!this.p.villagers.get(vid)) { this.people.delete(vid); this.revived.delete(rt.characterId); const s = this.statues.get(`sleeper_${rt.characterId}`); if (s) { s.revived = false; s.reviving = 0; } }
    }
    // Flag and record must agree. A statue that claims to be revived with nobody behind it would lose that person for good: release it.
    for (const st of this.statues.values()) {
      const rec = this.revived.get(st.characterId);
      if (st.revived && !rec) { st.revived = false; st.reviving = 0; }
      else if (!st.revived && rec && this.p.villagers.get(rec.villagerId)) { st.revived = true; st.reviving = 1; st.discovered = true; }
    }
  }

  /** Recovers woken characters whose villagers survived but whose revival record did not (e.g. a damaged section). Never creates villagers. */
  private adoptOrphans(): void {
    this.ensureGenerated();
    const seen = new Set<string>();
    for (const v of this.p.villagers.list()) {
      const c = v.storyId ? ROSTER_BY_ID.get(v.storyId) : undefined;
      if (!c) continue;
      if (seen.has(c.id)) { this.p.villagers.removeVillager(v.id); continue; } // duplicate of an already-adopted person
      seen.add(c.id);
      if (this.revived.has(c.id)) continue;
      const expert = newExpertSkills();
      for (const sk of EXPERT_SKILLS) expert[sk] = c.skills[sk] ?? 0;
      const xp = newExpertSkills();
      for (const sk of EXPERT_SKILLS) xp[sk] = xpForLevel(Math.max(1, expert[sk]));
      const statue = this.statues.get(`sleeper_${c.id}`);
      this.people.set(v.id, { characterId: c.id, villagerId: v.id, expert, expertXp: xp, activityLabel: 'Settling in', mood: 60, equipment: c.equipment.map((e) => ({ ...e })), knowledgeShared: false, personalState: c.personal ? 'locked' : 'done', talkedDay: -1, lastTaughtDay: -1, role: roleTitle(expert) });
      this.revived.set(c.id, { characterId: c.id, villagerId: v.id, day: this.p.day(), statueId: `sleeper_${c.id}` });
      if (statue) { statue.revived = true; statue.discovered = true; statue.reviving = 1; }
    }
  }

  characterOf(rt: CharacterRuntime): CharacterDef | undefined { return ROSTER_BY_ID.get(rt.characterId); }
  regionKeyOf(statue: PetrifiedHuman): RegionKey { return statue.region; }
}
