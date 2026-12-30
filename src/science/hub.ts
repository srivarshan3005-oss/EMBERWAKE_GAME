import { ClueBook, dossierEffects, type ClueDef } from './clues';
import type { StackSpec, Vec3 } from '@/gameplay/contracts/types';
import type { BlueprintDef } from '@/gameplay/data/blueprints';
import type { RecipeDef } from '@/gameplay/data/recipes';
import type { TechDef } from '@/gameplay/data/tech';
import type { Structure } from '@/gameplay/construction/construction';
import type { ItemDef } from '@/gameplay/inventory/items';
import { AGE_DEFS, ageOfTech, ageProgress, focusAge, type AgeDef } from './ages';
import { AGE_EFFECTS, REFINEMENT_DEFS, computeEffects, describeEffects, type EffectTotals, type RefinementDef } from './effects';
import { buildInventions, type InventionDef, type InventionStatus } from './inventions';
import { COMPOUND_DEFS, OBJECTIVE_DEFS, ObjectiveBoard, findCompound, materialNote, studyKnowledge, type CompoundDef, type ObjectiveDef } from './lab';
import { ResearchLog } from './log';
import { PowerGrid, type PowerEnv } from './power';
import { ProductionSystem, type StockpileLike } from './production';
import { REVIVAL_METHODS, RevivalSystem, generateSleeperSites, type BayInfo, type SiteGenPorts, type SleeperSite } from './revival';

export const SCIENCE_SAVE_ID = 'science-progress';
export const SCIENCE_SAVE_VERSION = 1;

/** The slice of the gameplay API the hub needs; the real GameplayApi satisfies it structurally. */
export interface HubGameplay {
  items: { get(id: string): ItemDef; has(id: string): boolean };
  inventory: { count(id: string): number; has(id: string, n?: number): boolean; hasAll(s: readonly StackSpec[]): boolean; removeAll(s: readonly StackSpec[]): boolean; remove(id: string, n: number): boolean; add(id: string, n: number): number; canAddAll(s: readonly StackSpec[]): boolean };
  science: {
    isResearched(id: string): boolean; getCompletedTechs(): string[]; getKnowledge(): number; grantKnowledge(n: number): void; awardDiscovery(id: string, kind: string, k: number): boolean;
    hasDiscovery(id: string): boolean; getActiveResearch(): { techId: string; remaining: number } | null; canResearch(id: string): { ok: true } | { ok: false; reason: string };
    listTechs(): TechDef[]; getTech(id: string): TechDef | undefined; knowledgeMultiplier: number; researchSpeedMultiplier: number;
    spendKnowledge?(n: number): boolean;
  };
  crafting: { speedMultiplier: number };
  settlement: { hasStation(station: string): boolean };
  construction: {
    getAll(): readonly Structure[]; getStructure(id: string): Structure | undefined; getBlueprint(id: string): BlueprintDef | undefined; isLit(id: string): boolean;
    setOperationalGate(g: ((s: Structure, bp: BlueprintDef) => boolean) | null): void; fuelBurnMultiplier: number;
  };
  vitals: { healingMultiplier: number };
}

export interface HubPorts {
  gameplay: HubGameplay;
  recipes: readonly RecipeDef[];
  blueprints: readonly BlueprintDef[];
  techs: readonly TechDef[];
  items: readonly ItemDef[];
  stockpile: StockpileLike;
  env: PowerEnv;
  site: SiteGenPorts;
  /** Fresh water near a point (rivers/lakes). */
  nearFreshWater(pos: Vec3): boolean;
  player: { position(): Vec3; setSpeedModifier(source: string, m: number): void };
  day(): number;
  freeHousing(): number;
  workforce: { healerSkill(): number; operatorBonus(): number; awardTeamXp(skill: 'crafting' | 'medicine' | 'building', xp: number): void };
  spawnPerson(site: SleeperSite, at: Vec3): string | null;
  /** Whether a revived person still lives in the settlement. */
  personPresent(site: SleeperSite): boolean;
  population(): number;
  emit(type: string, payload: unknown): void;
  notify(message: string, kind: 'info' | 'success' | 'warning'): void;
  /** Called when a milestone should be reported to the quest/story system. */
  signal?(type: string, payload: unknown): void;
  /** Persistent story flag (drives missions regardless of when they were accepted). */
  setFlag?(name: string): void;
  /**
   * When the game already has a revival system (the petrified-humanity system), the hub does not generate its own
   * sleeper sites. It follows the people that system wakes instead, so there is exactly one revival of people.
   */
  externalRevival?: { revivedCount(): number; scholarCount(): number };
}

export type ActionFail = { ok: false; reason: string };
export type Ok<T = object> = ({ ok: true } & T) | ActionFail;

const ITEM_USE = new Set(['printed_manual', 'survey_chart']);
/** One-time knowledge for finding, saving and waking each sleeper (18 sleepers per world). */
export const SLEEPER_KNOWLEDGE = { located: 3, recovered: 4, revived: 10 } as const;

/** Repeatable knowledge sources are capped per day so they supplement, never replace, exploration and building. */
export const ARCHIVE_ITEM_DAILY_CAP = 5;
export const ARCHIVE_TOTAL_DAILY_CAP = 25;
export const INSIGHT_DAILY_CAP = 12;
const ARCHIVE_VALUE: Readonly<Record<string, number>> = { resource: 0.4, fuel: 0.3, material: 0.8, food: 0.2, medicine: 0.8, seed: 0.2, tool: 0.6 };
export const MANUAL_KNOWLEDGE = 8;

export class ProgressionHub {
  readonly log: ResearchLog;
  readonly power: PowerGrid;
  readonly production: ProductionSystem;
  readonly revival: RevivalSystem;
  /** Petrification evidence (the Stilling Dossier). Host-authoritative in co-op; persisted additively in the science section. */
  readonly clues = new ClueBook();
  private blockedSeen = new Set<string>();
  readonly objectives: ObjectiveBoard;
  readonly inventions: readonly InventionDef[];
  private readonly inventionById: Map<string, InventionDef>;
  private studied = new Set<string>();
  private compounds = new Set<string>();
  private refinementLevels = new Map<string, number>();
  private built = new Set<string>();
  private proven = new Set<string>();
  private completedAges = new Set<string>();
  private effects: EffectTotals = computeEffects({ researched: new Set(), completeAges: new Set(), refinementLevels: new Map() });
  private effectsDirty = true;
  private acc = 0;
  private scanTimer = 0;
  private objTimer = 0;
  private seed = 0;
  private operatorBonus = 1;
  private insightDay = -1;
  private archive = { day: -1, perItem: new Map<string, number>(), total: 0 };
  readonly stats = { manualsRead: 0, cyclesRun: 0, revivalsAttempted: 0 };

  constructor(private readonly p: HubPorts) {
    const g = p.gameplay;
    this.log = new ResearchLog(p.day, p.notify);
    this.inventions = buildInventions({ techs: p.techs, recipes: p.recipes, blueprints: p.blueprints, items: p.items });
    this.inventionById = new Map(this.inventions.map((i) => [i.id, i]));
    this.power = new PowerGrid({ all: () => g.construction.getAll(), blueprint: (id) => g.construction.getBlueprint(id), isLit: (id) => g.construction.isLit(id) }, p.env);
    this.power.consumerActive = (id) => !this.production.isMachine(id) || this.production.getJob(id) !== undefined;
    g.construction.setOperationalGate((s, bp) => this.power.isOperational(s, bp));
    this.production = new ProductionSystem(p.recipes, {
      structures: () => g.construction.getAll(), structure: (id) => g.construction.getStructure(id), blueprint: (id) => g.construction.getBlueprint(id),
      isOperating: (id) => g.construction.isLit(id),
      isFuelled: (id) => { const s = g.construction.getStructure(id); const bp = s && g.construction.getBlueprint(s.blueprintId); return !bp?.provides.fuelCapacity || (s?.fuelSeconds ?? 0) > 0; },
      powerSatisfaction: (id) => this.power.satisfactionFor(id),
      recipeUnlocked: (id) => this.recipeUnlocked(id),
      automationUnlocked: () => g.science.isResearched('production_management'),
      speedMultiplier: () => (1 + this.effects.productionSpeed) * this.operatorBonus,
      nearFreshWater: (pos) => p.nearFreshWater(pos),
      emit: (type, payload) => {
        if (type === 'production:completed') this.onProduced(payload.recipeId ?? '', payload.outputs);
        p.emit(type, payload);
      },
    }, p.stockpile);
    this.revival = new RevivalSystem({
      isMethodUnlocked: (id) => { const m = REVIVAL_METHODS.find((x) => x.id === id); return !!m && g.science.isResearched(m.tech); },
      bays: () => this.bays(),
      itemCount: (id) => g.inventory.count(id) + p.stockpile.count(id),
      consumeItem: (id, n) => this.takeItem(id, n),
      freeHousing: () => p.freeHousing(),
      bonus: () => this.effects.revivalSuccess,
      healerSkill: () => p.workforce.healerSkill(),
      commStations: () => this.commStations(),
      spawn: (site, at) => p.spawnPerson(site, at),
      isPresent: (site) => p.personPresent(site),
      emit: (type, payload) => this.onRevivalEvent(type, payload),
    });
    this.objectives = new ObjectiveBoard(OBJECTIVE_DEFS, (id) => g.science.isResearched(id), p.day, (def) => this.onObjective(def), (def) => this.log.add('objective', `Challenge lapsed: ${def.text}`, 'The deadline passed. The challenge has been reset and can be attempted again.', `Challenge lapsed: ${def.text}`));
  }

  // ------------------------------------------------------------------ queries
  recipeUnlocked(id: string): boolean {
    const r = this.p.recipes.find((x) => x.id === id);
    if (!r) return false;
    const s = this.p.gameplay.science;
    return (!r.requiredTech || s.isResearched(r.requiredTech)) && (!r.requiredDiscovery || s.hasDiscovery(r.requiredDiscovery));
  }
  getEffects(): Readonly<EffectTotals> { return this.effects; }
  getAges(): ReturnType<typeof ageProgress> { return ageProgress(new Set(this.p.gameplay.science.getCompletedTechs())); }
  getFocusAge(): AgeDef | null { return focusAge(new Set(this.p.gameplay.science.getCompletedTechs())); }
  completedAgeIds(): ReadonlySet<string> { return this.completedAges; }
  studiedItems(): ReadonlySet<string> { return this.studied; }
  discoveredCompounds(): ReadonlySet<string> { return this.compounds; }
  refinementLevel(id: string): number { return this.refinementLevels.get(id) ?? 0; }
  seedValue(): number { return this.seed; }

  inventionStatus(inv: InventionDef): InventionStatus {
    if (this.proven.has(inv.id)) return 'proven';
    if (this.built.has(inv.id)) return 'built';
    return !inv.tech || this.p.gameplay.science.isResearched(inv.tech) ? 'available' : 'locked';
  }

  bays(): BayInfo[] {
    const g = this.p.gameplay.construction;
    return g.getAll().filter((s) => s.complete && g.getBlueprint(s.blueprintId)?.provides.stations?.includes('revival_bay')).map((s) => {
      const bp = g.getBlueprint(s.blueprintId) as BlueprintDef;
      return { id: s.id, position: { ...s.position }, quality: bp.provides.clinic?.quality ?? 1, operating: g.isLit(s.id) };
    });
  }

  commStations(): { x: number; z: number; radius: number }[] {
    const g = this.p.gameplay.construction;
    const out: { x: number; z: number; radius: number }[] = [];
    for (const s of g.getAll()) {
      const bp = g.getBlueprint(s.blueprintId);
      if (s.complete && bp?.provides.commRadius && g.isLit(s.id)) out.push({ x: s.position.x, z: s.position.z, radius: bp.provides.commRadius });
    }
    return out;
  }

  // ------------------------------------------------------------------ world setup
  /** (Re)generates the sleepers for a world seed. */
  setWorldSeed(seed: number): void {
    this.seed = seed >>> 0;
    this.revival.setSites(this.p.externalRevival ? [] : generateSleeperSites(seed, this.p.site), seed);
    this.clues.place(seed, (x, z) => this.p.site.isLand(x, z));
  }

  // ------------------------------------------------------------------ actions
  studyMaterial(itemId: string): Ok<{ knowledge: number; note: string; first: boolean }> {
    const g = this.p.gameplay;
    if (!g.items.has(itemId)) return { ok: false, reason: 'unknown_item' };
    if (!g.inventory.has(itemId)) return { ok: false, reason: 'missing_item' };
    const def = g.items.get(itemId);
    const first = !this.studied.has(itemId);
    const k = first ? studyKnowledge(def) : 0;
    const note = materialNote(def);
    if (first) {
      this.studied.add(itemId);
      g.science.awardDiscovery(`study:${itemId}`, 'study', k);
      this.log.add('study', `Studied ${def.name}`, note, `Studied ${def.name}: +${(k * g.science.knowledgeMultiplier).toFixed(1)} knowledge`);
      this.objectives.record('study', null);
    }
    return { ok: true, knowledge: k, note, first };
  }

  combine(itemIds: readonly string[]): Ok<{ compound?: CompoundDef; first: boolean; message: string }> {
    const g = this.p.gameplay;
    const ids = [...new Set(itemIds)];
    if (ids.length < 2 || ids.length > 3) return { ok: false, reason: 'need_two_or_three' };
    if (ids.some((id) => !g.items.has(id))) return { ok: false, reason: 'unknown_item' };
    if (!ids.every((id) => g.inventory.has(id))) return { ok: false, reason: 'missing_item' };
    const c = findCompound(ids);
    if (!c) {
      const msg = `No observable change from ${ids.map((i) => g.items.get(i).name).join(' + ')}. Nothing was used up.`;
      this.log.add('compound', 'Inconclusive trial', msg);
      return { ok: true, first: false, message: msg };
    }
    const first = !this.compounds.has(c.id);
    const gives = (c.rewards ?? []);
    if (!g.inventory.canAddAll(gives.filter((r) => !ids.includes(r.itemId)))) return { ok: false, reason: 'inventory_full' };
    for (const id of ids) g.inventory.remove(id, 1);
    for (const r of gives) g.inventory.add(r.itemId, r.count);
    if (first) {
      this.compounds.add(c.id);
      g.science.awardDiscovery(c.id, 'compound', c.knowledge);
      this.log.add('compound', c.title, c.note, `Discovery: ${c.title}`);
      this.objectives.record('compound', null);
    }
    return { ok: true, compound: c, first, message: first ? `${c.title}: ${c.note}` : `Repeated ${c.title}; the result holds.` };
  }

  refine(refId: string): Ok<{ level: number }> {
    const def = REFINEMENT_DEFS.find((r) => r.id === refId);
    const g = this.p.gameplay;
    if (!def) return { ok: false, reason: 'unknown_refinement' };
    if (!g.science.isResearched(def.tech)) return { ok: false, reason: 'tech_locked' };
    const level = this.refinementLevel(refId);
    const next = def.levels[level];
    if (!next) return { ok: false, reason: 'max_level' };
    if (g.science.getKnowledge() < next.knowledge) return { ok: false, reason: 'insufficient_knowledge' };
    if (!g.inventory.hasAll(next.items)) return { ok: false, reason: 'missing_items' };
    if (!g.science.spendKnowledge?.(next.knowledge)) return { ok: false, reason: 'insufficient_knowledge' };
    g.inventory.removeAll(next.items);
    this.refinementLevels.set(refId, level + 1);
    this.effectsDirty = true;
    this.log.add('refinement', `${def.name} ${roman(level + 1)}`, `${def.description} Effect: ${describeEffects([next.effect])}.`, `${def.name} improved to level ${level + 1}`);
    this.applyEffects();
    return { ok: true, level: level + 1 };
  }

  testInvention(id: string): Ok<{ knowledge: number }> {
    const inv = this.inventionById.get(id);
    const g = this.p.gameplay;
    if (!inv) return { ok: false, reason: 'unknown_invention' };
    if (this.proven.has(id)) return { ok: false, reason: 'already_proven' };
    if (inv.tech && !g.science.isResearched(inv.tech)) return { ok: false, reason: 'locked' };
    if (inv.kind === 'structure') {
      const working = g.construction.getAll().some((s) => s.blueprintId === inv.sourceId && s.complete && g.construction.isLit(s.id));
      if (!working) return { ok: false, reason: 'not_operating' };
    } else {
      const r = this.p.recipes.find((x) => x.id === inv.sourceId);
      const out = r?.outputs[0]?.itemId;
      if (!out || g.inventory.count(out) + this.p.stockpile.count(out) < 1) return { ok: false, reason: 'no_sample' };
    }
    this.proven.add(id);
    this.built.add(id);
    g.science.awardDiscovery(`proven:${id}`, 'invention', inv.testKnowledge);
    this.log.add('invention', `Proven: ${inv.name}`, inv.gameplayFunction, `Invention proven: ${inv.name}`);
    return { ok: true, knowledge: inv.testKnowledge };
  }

  useItem(itemId: string): Ok<{ message: string }> {
    const g = this.p.gameplay;
    if (!ITEM_USE.has(itemId)) return { ok: false, reason: 'not_usable' };
    if (!g.inventory.has(itemId)) return { ok: false, reason: 'missing_item' };
    if (itemId === 'printed_manual') {
      g.inventory.remove(itemId, 1);
      g.science.grantKnowledge(MANUAL_KNOWLEDGE);
      this.stats.manualsRead++;
      this.log.add('study', 'Read a field manual', `Gained ${MANUAL_KNOWLEDGE} knowledge.`, 'Field manual read: +8 knowledge');
      return { ok: true, message: 'You study the manual and fill in gaps in your notes.' };
    }
    const found = this.revival.locateNearest(this.p.player.position());
    if (!found) return { ok: true, message: 'The chart shows nothing new within reach.' };
    g.inventory.remove(itemId, 1);
    return { ok: true, message: `The chart marks a sleeper: ${found.name} (${found.region.replace(/_/g, ' ')}).` };
  }

  recoverSleeper(siteId: string): Ok {
    const r = this.revival.recover(siteId, this.p.player.position());
    return r.ok ? { ok: true } : r;
  }

  startRevival(methodId: string, bayId: string, siteIds: string[]): Ok<{ chance: number }> {
    const r = this.revival.start(methodId, bayId, siteIds);
    if (r.ok) { this.stats.revivalsAttempted++; this.log.add('revival', `Rite begun: ${REVIVAL_METHODS.find((m) => m.id === methodId)?.name ?? methodId}`, `Chance of success ${(r.chance * 100).toFixed(0)}%.`); }
    return r;
  }

  /** Knowledge value of submitting one sample of an item to the field archive. */
  archiveValue(itemId: string): number {
    const g = this.p.gameplay;
    if (!g.items.has(itemId)) return 0;
    const def = g.items.get(itemId);
    const producer = this.p.recipes.find((r) => r.outputs.some((o) => o.itemId === itemId));
    const tech = producer?.requiredTech;
    const age = tech ? (ageOfTech(tech)?.index ?? 1) : 1;
    return Math.round((ARCHIVE_VALUE[def.category] ?? 0.3) * (1 + 0.15 * age) * 100) / 100;
  }

  /** Remaining samples that can still be filed today: [item, overall]. */
  archiveRemaining(itemId: string): [number, number] {
    this.rollArchiveDay();
    return [Math.max(0, ARCHIVE_ITEM_DAILY_CAP - (this.archive.perItem.get(itemId) ?? 0)), Math.max(0, ARCHIVE_TOTAL_DAILY_CAP - this.archive.total)];
  }

  private rollArchiveDay(): void {
    const day = Math.floor(this.p.day());
    if (this.archive.day !== day) this.archive = { day, perItem: new Map(), total: 0 };
  }

  /** Files an item sample with the field archive for knowledge. Needs a research station; capped per day. */
  submitSample(itemId: string, count = 1): Ok<{ knowledge: number; accepted: number }> {
    const g = this.p.gameplay;
    if (!g.items.has(itemId)) return { ok: false, reason: 'unknown_item' };
    if (!Number.isInteger(count) || count < 1) return { ok: false, reason: 'invalid_count' };
    if (!g.settlement.hasStation('research_table') && !g.settlement.hasStation('laboratory')) return { ok: false, reason: 'no_research_station' };
    const value = this.archiveValue(itemId);
    if (value <= 0) return { ok: false, reason: 'no_value' };
    const [itemLeft, totalLeft] = this.archiveRemaining(itemId);
    const take = Math.min(count, itemLeft, totalLeft, g.inventory.count(itemId));
    if (take <= 0) return { ok: false, reason: g.inventory.count(itemId) <= 0 ? 'missing_item' : 'daily_limit' };
    if (!g.inventory.remove(itemId, take)) return { ok: false, reason: 'missing_item' };
    this.archive.perItem.set(itemId, (this.archive.perItem.get(itemId) ?? 0) + take);
    this.archive.total += take;
    const knowledge = Math.round(value * take * 100) / 100;
    g.science.grantKnowledge(knowledge);
    return { ok: true, knowledge, accepted: take };
  }

  /** What the settlement itself contributes to research each day. */
  insightPerDay(): number {
    const g = this.p.gameplay;
    const stations = g.settlement.hasStation('laboratory') ? 3 : g.settlement.hasStation('research_table') ? 1.5 : 0;
    const scholars = this.p.externalRevival
      ? this.p.externalRevival.scholarCount()
      : this.revival.revivedSites().filter((s) => s.specialty === 'scholar' && this.p.personPresent(s)).length;
    const pop = Math.max(0, this.p.population());
    return Math.min(INSIGHT_DAILY_CAP, Math.round((1 + 0.4 * Math.sqrt(pop) + stations + 2 * scholars) * 10) / 10);
  }

  private tickInsight(): void {
    const day = Math.floor(this.p.day());
    if (this.insightDay < 0) { this.insightDay = day; return; }
    if (day <= this.insightDay) return;
    const days = Math.min(3, day - this.insightDay); // long idle gaps never pay out in bulk
    this.insightDay = day;
    const k = this.insightPerDay() * days;
    this.p.gameplay.science.grantKnowledge(k);
    if (day % 5 === 0) this.log.add('research', `Settlement insight (day ${day})`, `The settlement's daily study and discussion added ${k.toFixed(1)} knowledge.`);
  }

  /** Makes mission flags match the real state (idempotent): used after loading and after revivals. */
  syncFlags(): void {
    const set = this.p.setFlag;
    if (!set) return;
    for (const id of this.completedAges) set(`age_done_${id}`);
    const woke = this.p.externalRevival ? this.p.externalRevival.revivedCount() : this.revival.count('revived');
    for (const n of [1, 3, 5, 10]) if (woke >= n) set(`revived_${n}`);
    if (this.p.gameplay.science.isResearched('restoration_of_civilization')) set('tech_restoration_of_civilization');
    if (this.p.gameplay.construction.getAll().some((s) => s.blueprintId === 'dawn_beacon' && s.complete)) set('dawn_beacon_lit');
  }

  /** Called after a game starts or a save loads: reconciles the sleepers with the real world seed and credits old progress silently. */
  onGameStarted(seed: number, isNew: boolean): void {
    if (isNew) return;
    const sites = this.revival.getSites();
    const untouched = sites.every((s) => s.state === 'dormant');
    if (!sites.length || (untouched && this.seed !== (seed >>> 0))) this.setWorldSeed(seed);
    this.checkAges(false);
    this.applyEffects();
    this.syncFlags();
    this.insightDay = Math.floor(this.p.day());
  }

  // ------------------------------------------------------------------ events (called by the module wiring)
  onResearchCompleted(techId: string): void {
    const g = this.p.gameplay;
    const t = g.science.getTech(techId);
    if (!t) return;
    const fx = this.p.techs.find((x) => x.id === techId);
    const unlockNames: string[] = [];
    for (const r of t.unlocks.recipes ?? []) unlockNames.push(this.p.recipes.find((x) => x.id === r)?.name ?? r);
    for (const b of t.unlocks.blueprints ?? []) unlockNames.push(this.p.blueprints.find((x) => x.id === b)?.name ?? b);
    this.log.add('research', `Researched ${t.name}`, `${t.description}${unlockNames.length ? ` Unlocks: ${unlockNames.join(', ')}.` : ''}`, `Discovery: ${t.name}`);
    this.objectives.record('research', techId);
    if (techId === 'restoration_of_civilization') this.p.setFlag?.('tech_restoration_of_civilization');
    this.effectsDirty = true;
    this.checkAges();
    this.applyEffects();
    const xp = 6 + (fx ? Math.round(fx.knowledgeCost / 4) : 0);
    this.p.workforce.awardTeamXp(techId.includes('medic') || ['anatomy_study', 'antiseptics', 'pharmacology', 'surgical_practice', 'public_health'].includes(techId) ? 'medicine' : 'crafting', xp);
  }

  onCrafted(recipeId: string, outputs: readonly { itemId: string; count: number }[]): void {
    this.built.add(`recipe:${recipeId}`);
    for (const o of outputs) this.objectives.record('craft', o.itemId, o.count);
  }

  private onProduced(recipeId: string, outputs: readonly { itemId: string; count: number }[]): void {
    this.stats.cyclesRun++;
    this.built.add(`recipe:${recipeId}`);
    this.objectives.record('produce', null, 1);
    for (const o of outputs) this.objectives.record('craft', o.itemId, o.count);
    if (this.stats.cyclesRun % 5 === 0) this.p.workforce.awardTeamXp('crafting', 4);
  }

  onStructureCompleted(blueprintId: string): void {
    this.built.add(`blueprint:${blueprintId}`);
    if (blueprintId === 'dawn_beacon') this.p.setFlag?.('dawn_beacon_lit');
    this.objectives.record('build', blueprintId);
    this.power.markDirty();
    this.effectsDirty = true;
  }

  onStructureRemoved(structureId: string): void {
    this.production.onStructureRemoved(structureId);
    this.power.markDirty();
  }

  onGathered(itemId: string, amount: number): void { this.objectives.record('gather', itemId, amount); }
  onExperiment(): void { this.objectives.record('experiment', null); }

  private onObjective(def: ObjectiveDef): void {
    const g = this.p.gameplay;
    g.science.grantKnowledge(def.reward.knowledge);
    const items = def.reward.items ?? [];
    const granted: string[] = [];
    for (const i of items) { if (g.inventory.canAddAll([i])) g.inventory.add(i.itemId, i.count); else this.p.stockpile.add(i.itemId, i.count); granted.push(`${i.count}× ${g.items.get(i.itemId).name}`); }
    this.log.add('objective', `Objective complete: ${def.text}`, `Reward: ${def.reward.knowledge} knowledge${granted.length ? `, ${granted.join(', ')}` : ''}.`, `Objective complete: +${def.reward.knowledge} knowledge`);
  }

  /** A person woken by the game's revival system: logs it, advances the 'revive' challenges and refreshes revival flags. */
  onPersonRevived(name: string): void {
    this.log.add('revival', `${name} awakens`, 'A new specialist joins the settlement.', `${name} has awakened!`);
    this.objectives.record('revive', null);
    this.syncFlags();
    this.effectsDirty = true;
  }

  private onRevivalEvent(type: 'revival:located' | 'revival:recovered' | 'revival:succeeded' | 'revival:failed', payload: { siteId: string; name: string; methodId?: string; chance?: number }): void {
    switch (type) {
      case 'revival:located': this.p.gameplay.science.awardDiscovery(`sleeper:${payload.siteId}:located`, 'sleeper', SLEEPER_KNOWLEDGE.located); this.log.add('revival', `Sleeper located: ${payload.name}`, 'A dormant sleeper was found. Bring a restoration litter to recover them.', `Sleeper located: ${payload.name}`); break;
      case 'revival:recovered': this.p.gameplay.science.awardDiscovery(`sleeper:${payload.siteId}:recovered`, 'sleeper', SLEEPER_KNOWLEDGE.recovered); this.log.add('revival', `Sleeper recovered: ${payload.name}`, 'Carried to safety and waiting for a rite in a Revival Bay.', `${payload.name} recovered safely`); break;
      case 'revival:succeeded': {
        this.p.gameplay.science.awardDiscovery(`sleeper:${payload.siteId}:revived`, 'sleeper', SLEEPER_KNOWLEDGE.revived);
        this.log.add('revival', `${payload.name} awakens`, `Revived through the ${REVIVAL_METHODS.find((m) => m.id === payload.methodId)?.name ?? 'rite'}. A new specialist joins the settlement.`, `${payload.name} has awakened!`);
        this.objectives.record('revive', null);
        this.syncFlags();
        this.effectsDirty = true;
        this.p.signal?.('science:discovered', { id: `revival:${payload.siteId}` });
        break;
      }
      case 'revival:failed': this.log.add('revival', `The rite failed for ${payload.name}`, 'The sleeper is unharmed and can be tried again; each failure improves the next attempt.', `The rite failed for ${payload.name}. Try again.`); break;
    }
    this.p.emit(type, payload);
  }

  private checkAges(announce = true): void {
    const done = new Set(this.p.gameplay.science.getCompletedTechs());
    for (const prog of ageProgress(done)) {
      if (!prog.complete || this.completedAges.has(prog.age.id)) continue;
      this.completedAges.add(prog.age.id);
      this.effectsDirty = true;
      if (!announce) continue;
      this.p.gameplay.science.grantKnowledge(prog.age.reward.knowledge);
      this.log.add('age', `${prog.age.name} complete`, `${prog.age.summary} ${prog.age.reward.perk}.`, `Age complete: ${prog.age.name}`);
      this.p.emit('age:completed', { ageId: prog.age.id, index: prog.age.index });
      this.p.signal?.('science:discovered', { id: `age:${prog.age.id}` });
      this.p.setFlag?.(`age_done_${prog.age.id}`);
    }
  }

  // ------------------------------------------------------------------ petrification evidence
  /** Understands the evidence the acting player stands beside. Idempotent: a clue pays once, whoever asks and however often. */
  examineClue(id: string): Ok<{ clue: ClueDef; knowledge: number }> {
    if (typeof id !== 'string') return { ok: false, reason: 'unknown_clue' };
    const science = this.p.gameplay.science;
    const r = this.clues.examine(id, this.p.player.position(), { isResearched: (t) => science.isResearched(t) }, this.p.day());
    if (!r.ok) return { ok: false, reason: r.reason === 'needs_clue' ? `needs_clue:${r.detail ?? ''}` : r.reason === 'needs_tech' ? `needs_tech:${r.detail ?? ''}` : r.reason };
    const d = r.clue;
    science.awardDiscovery(`clue:${d.id}`, 'clue', d.knowledge);
    this.log.add('discovery', d.title, d.text, `Evidence understood: ${d.title}`);
    this.p.emit('clue:found', { id: d.id, region: d.region });
    this.p.signal?.('science:discovered', { id: `clue:${d.id}` });
    this.p.setFlag?.(`clue_${d.id}`);
    const prog = this.clues.regionProgress(d.region);
    if (prog.done === prog.total) {
      this.p.setFlag?.(`clue_region_${d.region}`);
      this.log.add('discovery', 'A region understood', `You have pieced together everything the ${d.region.replace(/_/g, ' ')} can tell you about the Stilling. Your methods improve (+1% knowledge, +1% research speed).`, 'Region evidence complete: permanent research bonus');
      this.p.emit('clue:regionCompleted', { region: d.region });
    }
    if (this.clues.collectedCount() === this.clues.all().length) {
      this.p.setFlag?.('clue_dossier_complete');
      this.log.add('discovery', 'The Stilling Dossier is complete', 'Every piece of evidence agrees: the sleepers were put away to be woken, not lost. Your research culture gains a lasting bonus.', 'Stilling Dossier complete');
    }
    this.effectsDirty = true;
    return { ok: true, clue: d, knowledge: d.knowledge };
  }

  /** Records that an experiment could not be run (once per experiment, reason and day) so the journal shows why. */
  noteBlockedExperiment(experimentId: string, name: string, why: string): void {
    const key = `${Math.floor(this.p.day())}:${experimentId}:${why}`;
    if (this.blockedSeen.has(key)) return;
    if (this.blockedSeen.size > 200) this.blockedSeen.clear();
    this.blockedSeen.add(key);
    this.log.add('experiment', `${name}: not run`, `The trial could not be started. ${why}`);
  }

  /** Pushes aggregated bonuses into the gameplay systems. */
  applyEffects(): void {
    const g = this.p.gameplay;
    const src = { researched: new Set(g.science.getCompletedTechs()), completeAges: this.completedAges, refinementLevels: this.refinementLevels, extra: [...this.revival.specialistBonuses(), ...dossierEffects(this.clues.collectedIds())] };
    this.effects = computeEffects(src);
    const e = this.effects;
    g.science.researchSpeedMultiplier = 1 + e.researchSpeed;
    g.science.knowledgeMultiplier = 1 + e.knowledgeGain;
    g.crafting.speedMultiplier = 1 + e.craftSpeed;
    g.construction.fuelBurnMultiplier = 1 / (1 + e.fuelEfficiency);
    g.vitals.healingMultiplier = 1 + e.healing;
    this.power.outputMultiplier = 1 + e.powerOutput;
    this.p.player.setSpeedModifier('science-transport', 1 + e.travelSpeed);
    this.operatorBonus = this.p.workforce.operatorBonus();
    this.effectsDirty = false;
  }

  // ------------------------------------------------------------------ frame update
  update(dt: number): void {
    if (dt <= 0) return;
    if (this.effectsDirty) this.applyEffects();
    this.acc += dt;
    this.scanTimer += dt;
    this.objTimer += dt;
    if (this.acc >= 0.25) {
      const step = this.acc; this.acc = 0;
      this.power.update(step);
      this.production.update(step);
      this.revival.update(step);
      this.objectives.setLevel('power', this.generatingKw());
    }
    if (this.scanTimer >= 1) {
      this.scanTimer = 0;
      const here = this.p.player.position();
      this.revival.scan(here);
      for (const found of this.clues.scan(here)) this.p.notify(`Something here looks significant: ${found.glimpse}`, 'info');
    }
    if (this.objTimer >= 10) { this.objTimer = 0; this.tickInsight(); this.objectives.tick(); this.operatorBonus = this.p.workforce.operatorBonus(); this.checkAges(); }
  }

  private generatingKw(): number {
    return this.power.nodes().reduce((a, n) => a + (n.blueprint.provides.power?.output?.kw ?? 0), 0);
  }

  private takeItem(id: string, n: number): boolean {
    const inv = this.p.gameplay.inventory;
    const fromInv = Math.min(n, inv.count(id));
    if (fromInv + this.p.stockpile.count(id) < n) return false;
    if (fromInv > 0) inv.remove(id, fromInv);
    const rest = n - fromInv;
    if (rest > 0) this.p.stockpile.remove(id, rest);
    return true;
  }

  // ------------------------------------------------------------------ persistence
  serialize(): unknown {
    return {
      studied: [...this.studied], compounds: [...this.compounds], refinements: [...this.refinementLevels.entries()], built: [...this.built], proven: [...this.proven],
      completedAges: [...this.completedAges], objectives: this.objectives.serialize(), log: this.log.serialize(), power: this.power.serialize(),
      production: this.production.serialize(), revival: this.revival.serialize(), stats: { ...this.stats },
      clues: this.clues.serialize(), insightDay: this.insightDay, archive: { day: this.archive.day, total: this.archive.total, perItem: [...this.archive.perItem.entries()] },
    };
  }

  restore(data: unknown): void {
    this.reset();
    if (!data || typeof data !== 'object') return;
    const d = data as Record<string, unknown>;
    const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    this.studied = new Set(strs(d.studied).filter((id) => this.p.gameplay.items.has(id)));
    const compoundIds = new Set(COMPOUND_DEFS.map((c) => c.id));
    this.compounds = new Set(strs(d.compounds).filter((id) => compoundIds.has(id)));
    for (const e of Array.isArray(d.refinements) ? d.refinements : []) {
      if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number') { const def = REFINEMENT_DEFS.find((r: RefinementDef) => r.id === e[0]); if (def) this.refinementLevels.set(def.id, Math.max(0, Math.min(def.levels.length, Math.floor(e[1])))); }
    }
    this.built = new Set(strs(d.built).filter((id) => this.inventionById.has(id)));
    this.proven = new Set(strs(d.proven).filter((id) => this.inventionById.has(id)));
    this.completedAges = new Set(strs(d.completedAges).filter((id) => AGE_DEFS.some((a) => a.id === id)));
    this.objectives.restore(d.objectives);
    this.log.restore(d.log);
    this.power.restore(d.power);
    this.production.restore(d.production);
    // When the named-sleeper registry is the revival authority, sleepers saved by an older hub are not restored: they would be a second, competing population.
    const hadRevival = !this.p.externalRevival && d.revival && typeof d.revival === 'object' && Array.isArray((d.revival as { sites?: unknown }).sites) && ((d.revival as { sites: unknown[] }).sites.length > 0);
    if (hadRevival) { this.revival.restore(d.revival); this.seed = this.revival.getSites().length ? (((d.revival as { seed?: number }).seed ?? 0) >>> 0) : this.seed; }
    else this.setWorldSeed(this.seed);
    this.clues.restore(d.clues); // after placement: restore keeps positions, replaces progress; old saves simply have no clues yet
    this.clues.place(this.seed, (x, z) => this.p.site.isLand(x, z));
    this.insightDay = typeof d.insightDay === 'number' && Number.isFinite(d.insightDay) ? d.insightDay : Math.floor(this.p.day());
    const ar = (d.archive ?? {}) as { day?: unknown; total?: unknown; perItem?: unknown };
    this.archive = { day: typeof ar.day === 'number' ? ar.day : -1, total: num(ar.total), perItem: new Map() };
    for (const e of Array.isArray(ar.perItem) ? ar.perItem : []) if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number' && Number.isFinite(e[1])) this.archive.perItem.set(e[0], Math.max(0, e[1]));
    const st = (d.stats ?? {}) as Partial<typeof this.stats>;
    this.stats.manualsRead = num(st.manualsRead); this.stats.cyclesRun = num(st.cyclesRun); this.stats.revivalsAttempted = num(st.revivalsAttempted);
    // Ages already earned before this module existed are credited silently (no repeat rewards).
    this.checkAges(false);
    this.effectsDirty = true;
    this.applyEffects();
  }

  /** Clears everything for a new journey (sleepers are regenerated by setWorldSeed). */
  reset(): void {
    this.studied.clear(); this.compounds.clear(); this.refinementLevels.clear(); this.built.clear(); this.proven.clear(); this.completedAges.clear();
    this.objectives.restore([]); this.log.restore(null); this.power.restore(null); this.production.restore(null);
    this.revival.setSites([], this.seed);
    this.clues.reset(); this.blockedSeen.clear();
    this.insightDay = -1; this.archive = { day: -1, perItem: new Map(), total: 0 };
    this.stats.manualsRead = 0; this.stats.cyclesRun = 0; this.stats.revivalsAttempted = 0;
    this.effectsDirty = true;
  }

  /** After a new world seed: fresh sleepers for it. */
  resetForSeed(seed: number): void { this.reset(); this.setWorldSeed(seed); this.applyEffects(); }

  dispose(): void { this.p.gameplay.construction.setOperationalGate(null); }

  ageEffectsText(ageId: string): string { return describeEffects(AGE_EFFECTS[ageId] ?? []); }
}

function num(v: unknown): number { return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0; }
function roman(n: number): string { return ['', 'I', 'II', 'III', 'IV', 'V'][n] ?? String(n); }

/**
 * Normalises science save data of any age. Version 1 is current. Missing, malformed or non-object data becomes an
 * empty save; data from a newer version is read on a best-effort basis (unknown fields are ignored by restore()).
 */
export function migrateScienceSave(data: unknown, version: number): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  if (!Number.isFinite(version) || version < 1) return { ...(data as Record<string, unknown>) };
  return data as Record<string, unknown>;
}
