import type { StationId } from '@/gameplay/contracts/types';
import type { BlueprintDef } from '@/gameplay/data/blueprints';
import type { CropDef } from '@/gameplay/data/crops';
import type { ExperimentDef } from '@/gameplay/data/experiments';
import type { ResourceNodeDef } from '@/gameplay/data/nodes';
import type { RecipeDef } from '@/gameplay/data/recipes';
import type { TechDef } from '@/gameplay/data/tech';
import type { ItemDef } from '@/gameplay/inventory/items';

export interface ProgressionContent {
  techs: readonly TechDef[];
  recipes: readonly RecipeDef[];
  blueprints: readonly BlueprintDef[];
  crops: readonly CropDef[];
  experiments: readonly ExperimentDef[];
  nodes: readonly ResourceNodeDef[];
  items: readonly ItemDef[];
  /** Discovery ids that players can make through compound trials. */
  discoveries?: readonly string[];
}

export interface ReachabilityReport {
  techs: string[];
  recipes: string[];
  blueprints: string[];
  crops: string[];
  unreachableTechs: string[];
  unreachableRecipes: string[];
  unreachableBlueprints: string[];
  rounds: number;
}

/**
 * Fixed-point solvability check: starting with bare hands, repeatedly research what can be paid for,
 * build what can be afforded and craft everything craftable. Anything never reached is a content bug
 * (a tech that needs an item no recipe or node can produce, a station nobody can build, ...).
 */
export function analyseReachability(c: ProgressionContent): ReachabilityReport {
  const owned = new Set<string>();
  const toolTier = new Map<string, number>(); // kind -> best tier
  const researched = new Set<string>();
  const stations = new Set<StationId>(['hand', 'campfire']);
  const builtBlueprints = new Set<string>(['campfire', 'lean_to']);
  const recipesDone = new Set<string>();
  const unlockedCrops = new Set<string>();
  const discoveries = new Set(c.discoveries ?? []);
  const itemById = new Map(c.items.map((i) => [i.id, i]));
  const gain = (id: string): boolean => {
    if (owned.has(id)) return false;
    owned.add(id);
    const tool = itemById.get(id)?.tool;
    if (tool) toolTier.set(tool.kind, Math.max(toolTier.get(tool.kind) ?? 0, tool.tier));
    return true;
  };
  // Hand-gatherable and wildlife goods that the game provides outside resource nodes.
  for (const id of ['raw_meat', 'hide']) gain(id);
  const has = (specs: readonly { itemId: string }[]): boolean => specs.every((s) => owned.has(s.itemId));
  let rounds = 0;
  for (let changed = true; changed && rounds < 200; rounds++) {
    changed = false;
    for (const n of c.nodes) {
      if (n.tool && (toolTier.get(n.tool.kind) ?? 0) < n.tool.minTier) continue;
      if (n.placement === 'water' && !(toolTier.get('spear') ?? 0)) continue;
      for (const y of n.yields) changed = gain(y.itemId) || changed;
    }
    for (const t of c.techs) {
      if (researched.has(t.id)) continue;
      if (!t.prereqs.every((p) => researched.has(p))) continue;
      if (t.requiresStation && !stations.has(t.requiresStation)) continue;
      if (t.itemCost && !has(t.itemCost)) continue;
      researched.add(t.id);
      changed = true;
    }
    for (const r of c.recipes) {
      if (recipesDone.has(r.id)) continue;
      if (r.requiredTech && !researched.has(r.requiredTech)) continue;
      if (r.requiredDiscovery && !discoveries.has(r.requiredDiscovery)) continue;
      if (!stations.has(r.station) || !has(r.inputs)) continue;
      recipesDone.add(r.id);
      for (const o of r.outputs) gain(o.itemId);
      changed = true;
    }
    for (const b of c.blueprints) {
      if (builtBlueprints.has(b.id)) continue;
      if (b.requiredTech && !researched.has(b.requiredTech)) continue;
      if (!has(b.cost)) continue;
      builtBlueprints.add(b.id);
      for (const s of b.provides.stations ?? []) stations.add(s);
      changed = true;
    }
    for (const crop of c.crops) {
      if (unlockedCrops.has(crop.id)) continue;
      if (crop.requiredTech && !researched.has(crop.requiredTech)) continue;
      if (!owned.has(crop.seedItem)) continue;
      unlockedCrops.add(crop.id);
      for (const y of crop.produce) gain(y.itemId);
      changed = true;
    }
    for (const e of c.experiments) for (const r of e.rewards ?? []) if (researched.has(e.requiredTech ?? '') || !e.requiredTech) changed = gain(r.itemId) || changed;
  }
  const notIn = <T extends { id: string }>(all: readonly T[], done: Set<string>): string[] => all.filter((x) => !done.has(x.id)).map((x) => x.id);
  return {
    techs: [...researched], recipes: [...recipesDone], blueprints: [...builtBlueprints], crops: [...unlockedCrops],
    unreachableTechs: notIn(c.techs, researched), unreachableRecipes: notIn(c.recipes, recipesDone),
    unreachableBlueprints: notIn(c.blueprints, builtBlueprints), rounds,
  };
}
