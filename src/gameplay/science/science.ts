import { completedWithoutPrereqs } from './prereqAudit';
import type { EventSink } from '../contracts/ports';
import { ALL_STATIONS, ERA_ORDER, type EraId, type StackSpec, type StationId } from '../contracts/types';
import type { BlueprintDef } from '../data/blueprints';
import type { CropDef } from '../data/crops';
import { REPEAT_FACTOR, type ExperimentDef } from '../data/experiments';
import type { RecipeDef } from '../data/recipes';
import type { TechDef } from '../data/tech';
import type { UnlockQuery } from '../crafting/crafting';
import type { Inventory } from '../inventory/inventory';
import { asArray, asNumber, asRecord, asString } from '../util/errors';

export type ResearchBlock =
  | 'unknown_tech' | 'already_researched' | 'already_researching' | 'era_locked' | 'missing_prereqs'
  | 'missing_station' | 'insufficient_knowledge' | 'missing_items';
export type ResearchCheck = { ok: true } | { ok: false; reason: ResearchBlock };
export type ExperimentResult =
  | { ok: true; knowledge: number; firstTime: boolean }
  | { ok: false; reason: 'unknown_experiment' | 'locked' | 'era_locked' | 'missing_station' | 'missing_items' | 'inventory_full' };

interface ActiveResearch {
  techId: string;
  remaining: number;
}

/** Validates a tech tree: ids unique, prereqs exist, no cycles, unlock targets exist. Returns error strings. */
export function validateTechTree(
  techs: readonly TechDef[], recipes: readonly RecipeDef[], blueprints: readonly BlueprintDef[], crops: readonly CropDef[],
): string[] {
  const errors: string[] = [];
  const byId = new Map(techs.map((t) => [t.id, t]));
  if (byId.size !== techs.length) errors.push('duplicate tech ids');
  const rIds = new Set(recipes.map((r) => r.id));
  const bIds = new Set(blueprints.map((b) => b.id));
  const cIds = new Set(crops.map((c) => c.id));
  for (const t of techs) {
    for (const p of t.prereqs) if (!byId.has(p)) errors.push(`${t.id}: unknown prereq ${p}`);
    for (const r of t.unlocks.recipes ?? []) if (!rIds.has(r)) errors.push(`${t.id}: unknown recipe ${r}`);
    for (const b of t.unlocks.blueprints ?? []) if (!bIds.has(b)) errors.push(`${t.id}: unknown blueprint ${b}`);
    for (const c of t.unlocks.crops ?? []) if (!cIds.has(c)) errors.push(`${t.id}: unknown crop ${c}`);
  }
  const state = new Map<string, 0 | 1 | 2>();
  const visit = (id: string): void => {
    if (state.get(id) === 2) return;
    if (state.get(id) === 1) {
      errors.push(`cycle through ${id}`);
      return;
    }
    state.set(id, 1);
    for (const p of byId.get(id)?.prereqs ?? []) if (byId.has(p)) visit(p);
    state.set(id, 2);
  };
  for (const t of techs) visit(t.id);
  return errors;
}

/** Validates the authored science loop before content is shipped. */
export function validateScienceContent(
  techs: readonly TechDef[], experiments: readonly ExperimentDef[], recipes: readonly RecipeDef[], itemExists: (itemId: string) => boolean,
): string[] {
  const errors: string[] = [];
  const unique = (kind: string, ids: readonly string[]): void => {
    if (new Set(ids).size !== ids.length) errors.push(`duplicate ${kind} ids`);
  };
  unique('recipe', recipes.map((r) => r.id));
  unique('experiment', experiments.map((e) => e.id));
  const techIds = new Set(techs.map((t) => t.id));
  const stations = new Set<StationId>(ALL_STATIONS);
  const checkStacks = (owner: string, stacks: readonly { itemId: string; count: number }[]): void => {
    for (const stack of stacks) {
      if (!itemExists(stack.itemId)) errors.push(`${owner}: unknown item ${stack.itemId}`);
      if (!Number.isFinite(stack.count) || stack.count <= 0) errors.push(`${owner}: invalid quantity for ${stack.itemId}`);
    }
  };
  for (const recipe of recipes) {
    if (!Number.isFinite(recipe.craftSeconds) || recipe.craftSeconds <= 0) errors.push(`${recipe.id}: craftSeconds must be positive`);
    if (!stations.has(recipe.station)) errors.push(`${recipe.id}: unknown station ${recipe.station}`);
    if (!recipe.inputs.length || !recipe.outputs.length) errors.push(`${recipe.id}: recipe needs inputs and outputs`);
    checkStacks(recipe.id, [...recipe.inputs, ...recipe.outputs]);
    if (recipe.requiredTech && !techIds.has(recipe.requiredTech)) errors.push(`${recipe.id}: unknown required tech ${recipe.requiredTech}`);
    const range = recipe.process?.temperatureC;
    if (range && (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.min < 0 || range.max < range.min)) errors.push(`${recipe.id}: invalid temperature range`);
  }
  for (const experiment of experiments) {
    if (!Number.isFinite(experiment.knowledge) || experiment.knowledge <= 0) errors.push(`${experiment.id}: knowledge must be positive`);
    if (!stations.has(experiment.station)) errors.push(`${experiment.id}: unknown station ${experiment.station}`);
    if (!experiment.inputs.length) errors.push(`${experiment.id}: experiment needs input materials`);
    checkStacks(experiment.id, [...experiment.inputs, ...(experiment.rewards ?? [])]);
    if (experiment.requiredTech && !techIds.has(experiment.requiredTech)) errors.push(`${experiment.id}: unknown required tech ${experiment.requiredTech}`);
    if (!experiment.procedure.trim() || !experiment.expectedObservation.trim() || !experiment.conclusion.trim()) errors.push(`${experiment.id}: incomplete scientific feedback`);
  }
  return errors;
}

export class ScienceSystem implements UnlockQuery {
  private readonly techs = new Map<string, TechDef>();
  private readonly experiments = new Map<string, ExperimentDef>();
  private readonly recipeTech = new Map<string, string | undefined>();
  private readonly recipeDiscovery = new Map<string, string>();
  private readonly blueprintTech = new Map<string, string | undefined>();
  private readonly cropTech = new Map<string, string | undefined>();
  private knowledge = 0;
  private completed = new Set<string>();
  private active: ActiveResearch | null = null;
  private discoveries = new Set<string>();
  private experimentRuns = new Map<string, number>();
  /** Scales earned knowledge (research culture, specialists). 1 = baseline. */
  knowledgeMultiplier = 1;
  /** Scales how fast timed research progresses. 1 = baseline. */
  researchSpeedMultiplier = 1;

  constructor(
    techs: readonly TechDef[],
    experiments: readonly ExperimentDef[],
    recipes: readonly RecipeDef[],
    blueprints: readonly BlueprintDef[],
    crops: readonly CropDef[],
    private readonly inventory: Inventory,
    private readonly hasStation: (station: StationId) => boolean,
    private readonly events: EventSink,
    /** Returns refunded materials; the game passes a sink that holds whatever the backpack cannot take. */
    private readonly refundItems: (specs: readonly StackSpec[]) => void = (specs) => {
      for (const c of specs) inventory.add(c.itemId, c.count);
    },
  ) {
    const treeErrors = validateTechTree(techs, recipes, blueprints, crops);
    if (treeErrors.length) throw new Error(`Invalid tech tree: ${treeErrors.join('; ')}`);
    const contentErrors = validateScienceContent(techs, experiments, recipes, (itemId) => inventory.hasDefinition(itemId));
    if (contentErrors.length) throw new Error(`Invalid science content: ${contentErrors.join('; ')}`);
    for (const t of techs) this.techs.set(t.id, t);
    for (const e of experiments) this.experiments.set(e.id, e);
    for (const r of recipes) {
      this.recipeTech.set(r.id, r.requiredTech);
      if (r.requiredDiscovery) this.recipeDiscovery.set(r.id, r.requiredDiscovery);
    }
    for (const b of blueprints) this.blueprintTech.set(b.id, b.requiredTech);
    for (const c of crops) this.cropTech.set(c.id, c.requiredTech);
  }

  // ---- Unlock queries (UnlockQuery) ----
  isRecipeUnlocked(id: string): boolean {
    if (!this.isGateOpen(this.recipeTech, id)) return false;
    const discovery = this.recipeDiscovery.get(id);
    return discovery === undefined || this.discoveries.has(discovery);
  }
  isBlueprintUnlocked(id: string): boolean { return this.isGateOpen(this.blueprintTech, id); }
  isCropUnlocked(id: string): boolean { return this.isGateOpen(this.cropTech, id); }

  // ---- State ----
  getKnowledge(): number { return this.knowledge; }
  isResearched(techId: string): boolean { return this.completed.has(techId); }
  getCompletedTechs(): string[] { return [...this.completed]; }
  getActiveResearch(): Readonly<ActiveResearch> | null { return this.active; }
  getTech(id: string): TechDef | undefined { return this.techs.get(id); }
  listTechs(): TechDef[] { return [...this.techs.values()]; }
  listExperiments(): ExperimentDef[] { return [...this.experiments.values()]; }
  getDiscoveries(): string[] { return [...this.discoveries]; }
  getExperimentRuns(id: string): number { return this.experimentRuns.get(id) ?? 0; }

  /** Current era = one step past the number of completed era-milestone techs. */
  getCurrentEra(): EraId {
    let n = 0;
    for (const id of this.completed) if (this.techs.get(id)?.milestone) n++;
    return ERA_ORDER[Math.min(n, ERA_ORDER.length - 1)] as EraId;
  }

  /** Techs that could be started right now (ignoring knowledge/items/station). */
  listResearchable(): TechDef[] {
    return this.listTechs().filter((t) => {
      const r = this.canResearch(t.id);
      return r.ok || r.reason === 'insufficient_knowledge' || r.reason === 'missing_items' || r.reason === 'missing_station';
    });
  }

  grantKnowledge(amount: number): void {
    if (amount > 0) this.knowledge += amount * this.knowledgeMultiplier;
  }

  hasDiscovery(discoveryId: string): boolean { return this.discoveries.has(discoveryId); }

  /** Spends accumulated knowledge on something other than research (e.g. technology refinements). */
  spendKnowledge(amount: number): boolean {
    if (!Number.isFinite(amount) || amount < 0 || this.knowledge < amount) return false;
    this.knowledge -= amount;
    return true;
  }

  /** Awards knowledge once per discovery id. Returns true if this was a new discovery. */
  awardDiscovery(discoveryId: string, kind: string, knowledge: number): boolean {
    if (this.discoveries.has(discoveryId)) return false;
    this.discoveries.add(discoveryId);
    this.grantKnowledge(knowledge);
    this.events.emit('discovery:made', { discoveryId, kind, knowledge });
    return true;
  }

  canResearch(techId: string): ResearchCheck {
    const t = this.techs.get(techId);
    if (!t) return { ok: false, reason: 'unknown_tech' };
    if (this.completed.has(techId)) return { ok: false, reason: 'already_researched' };
    if (this.active) return { ok: false, reason: 'already_researching' };
    if (ERA_ORDER.indexOf(t.era) > ERA_ORDER.indexOf(this.getCurrentEra())) return { ok: false, reason: 'era_locked' };
    if (!t.prereqs.every((p) => this.completed.has(p))) return { ok: false, reason: 'missing_prereqs' };
    if (t.requiresStation && !this.hasStation(t.requiresStation)) return { ok: false, reason: 'missing_station' };
    if (this.knowledge < t.knowledgeCost) return { ok: false, reason: 'insufficient_knowledge' };
    if (t.itemCost && !this.inventory.hasAll(t.itemCost)) return { ok: false, reason: 'missing_items' };
    return { ok: true };
  }

  /** Spends knowledge + materials up front and begins timed research. */
  startResearch(techId: string): ResearchCheck {
    const check = this.canResearch(techId);
    if (!check.ok) return check;
    const t = this.techs.get(techId) as TechDef;
    this.knowledge -= t.knowledgeCost;
    if (t.itemCost) this.inventory.removeAll(t.itemCost);
    this.active = { techId, remaining: t.researchSeconds };
    this.events.emit('research:started', { techId });
    return { ok: true };
  }

  /** Cancels active research, refunding knowledge and materials. */
  cancelResearch(): boolean {
    if (!this.active) return false;
    const t = this.techs.get(this.active.techId) as TechDef;
    this.knowledge += t.knowledgeCost;
    this.refundItems(t.itemCost ?? []);
    this.active = null;
    return true;
  }

  update(dt: number): void {
    if (!this.active || dt <= 0) return;
    const t = this.techs.get(this.active.techId) as TechDef;
    if (t.requiresStation && !this.hasStation(t.requiresStation)) return; // paused: station destroyed or unlit
    this.active.remaining -= dt * this.researchSpeedMultiplier;
    if (this.active.remaining > 0) return;
    this.active = null;
    this.completed.add(t.id);
    this.events.emit('research:completed', { techId: t.id, era: t.era });
    if (t.milestone) this.events.emit('era:advanced', { era: this.getCurrentEra() });
  }

  runExperiment(experimentId: string): ExperimentResult {
    const e = this.experiments.get(experimentId);
    if (!e) return { ok: false, reason: 'unknown_experiment' };
    if (e.requiredTech && !this.completed.has(e.requiredTech)) return { ok: false, reason: 'locked' };
    if (ERA_ORDER.indexOf(e.era) > ERA_ORDER.indexOf(this.getCurrentEra())) return { ok: false, reason: 'era_locked' };
    if (e.station !== 'hand' && !this.hasStation(e.station)) return { ok: false, reason: 'missing_station' };
    if (!this.inventory.hasAll(e.inputs)) return { ok: false, reason: 'missing_items' };
    this.inventory.removeAll(e.inputs);
    if (e.rewards && !this.inventory.canAddAll(e.rewards)) {
      for (const c of e.inputs) this.inventory.add(c.itemId, c.count); // always fits: we just removed them
      return { ok: false, reason: 'inventory_full' };
    }
    for (const r of e.rewards ?? []) this.inventory.add(r.itemId, r.count);
    const runs = this.experimentRuns.get(e.id) ?? 0;
    this.experimentRuns.set(e.id, runs + 1);
    const knowledge = runs === 0 ? e.knowledge : Math.round(e.knowledge * REPEAT_FACTOR * 10) / 10;
    this.grantKnowledge(knowledge);
    this.events.emit('experiment:completed', { experimentId: e.id, knowledge });
    if (runs === 0) {
      this.discoveries.add(`experiment:${e.id}`);
      this.events.emit('discovery:made', { discoveryId: `experiment:${e.id}`, kind: 'experiment', knowledge });
    }
    return { ok: true, knowledge, firstTime: runs === 0 };
  }

  serialize(): unknown {
    return {
      knowledge: this.knowledge,
      completed: [...this.completed],
      active: this.active ? { ...this.active } : null,
      discoveries: [...this.discoveries],
      experimentRuns: [...this.experimentRuns.entries()],
    };
  }

  restore(data: unknown, warnings?: string[]): void {
    const r = asRecord(data, 'science');
    // Fields that an older or partial save may simply not have default to empty; a field of the wrong type is still corruption and still throws.
    const knowledge = r.knowledge === undefined ? 0 : asNumber(r.knowledge, 'knowledge', 0);
    const completed = new Set<string>();
    for (const [i, id] of asArray(r.completed ?? [], 'completed').entries()) {
      const s = asString(id, `completed[${i}]`);
      if (this.techs.has(s)) completed.add(s);
      else warnings?.push(`dropped unknown tech "${s}"`);
    }
    let active: ActiveResearch | null = null;
    if (r.active !== null && r.active !== undefined) {
      const a = asRecord(r.active, 'active');
      const techId = asString(a.techId, 'techId');
      const remaining = asNumber(a.remaining, 'remaining', 0);
      // A stale entry must never cost the player their whole research history: drop just the in-progress item, like an unknown completed tech.
      if (!this.techs.has(techId)) warnings?.push(`dropped active research "${techId}": unknown tech`);
      // A tech cannot be both finished and in progress (the game never writes that); finishing it again would repeat its unlock event and rewards.
      else if (completed.has(techId)) warnings?.push(`dropped active research "${techId}": already completed`);
      else active = { techId, remaining };
    }
    // Saves from older releases can hold techs whose prerequisites were added later. Keep them (never erase earned progress) but say so.
    for (const gap of completedWithoutPrereqs(completed, [...this.techs.values()])) warnings?.push(`kept "${gap.techId}" although prerequisites are not completed: ${gap.missing.join(', ')}`);
    const discoveries = new Set(asArray(r.discoveries ?? [], 'discoveries').map((d, i) => asString(d, `discoveries[${i}]`)));
    const runs = new Map<string, number>();
    for (const [i, e] of asArray(r.experimentRuns ?? [], 'experimentRuns').entries()) {
      const t = asArray(e, `experimentRuns[${i}]`);
      runs.set(asString(t[0], 'id'), asNumber(t[1], 'runs', 0));
    }
    this.knowledge = knowledge;
    this.completed = completed;
    this.active = active;
    this.discoveries = discoveries;
    this.experimentRuns = runs;
  }

  private isGateOpen(map: Map<string, string | undefined>, id: string): boolean {
    if (!map.has(id)) return false;
    const tech = map.get(id);
    return tech === undefined || this.completed.has(tech);
  }
}

/** Convenience: sums of knowledge needed, used by docs/tests to sanity-check balance. */
export function totalKnowledgeCost(techs: readonly TechDef[]): number {
  return techs.reduce((n, t) => n + t.knowledgeCost, 0);
}
