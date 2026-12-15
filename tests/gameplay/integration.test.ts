import { describe, expect, it } from 'vitest';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { SaveDataError } from '../../src/gameplay/util/errors';
import { buildNow, makeGame } from '../helpers/gameHelpers';
import type { GameplayApi } from '../../src/gameplay';

type Game = ReturnType<typeof makeGame>;

/** Walks to a node and strikes it until depleted, like a player would. */
function harvestNode(t: Game, nodeId: string): boolean {
  const n = t.g.resources.getNode(nodeId);
  if (!n) return false;
  t.player.moveTo(n.position.x + 1, n.position.z);
  for (let i = 0; i < 12; i++) {
    t.g.update(1); // regenerate stamina, advance time
    const r = t.g.perform(nodeId, { type: 'gather' });
    if (!r.ok) return false;
    if (r.detail === 'depleted') return true;
  }
  return false;
}

function gatherUntil(t: Game, defId: string, itemId: string, amount: number): void {
  const nodes = t.g.resources.getNodesNear({ x: 48, y: 0, z: 48 }, 200).filter((n) => n.defId === defId);
  for (const n of nodes) {
    if (t.g.inventory.count(itemId) >= amount) return;
    harvestNode(t, n.id);
  }
  if (t.g.inventory.count(itemId) < amount) throw new Error(`could not gather ${amount} ${itemId} from ${defId}`);
}

function craft(t: Game, recipeId: string): void {
  const r = t.g.crafting.enqueue(recipeId);
  if (!r.ok) throw new Error(`craft ${recipeId}: ${r.reason}`);
  for (let i = 0; i < 20 && t.g.crafting.getQueue().length > 0; i++) t.g.update(1);
}

describe('integration: early game from empty hands', () => {
  it('exposes nearby active resource nodes as actionable gather targets', () => {
    const t = makeGame(2026, 40);
    t.g.resources.populateArea({ minX: 0, minZ: 0, maxX: 128, maxZ: 128 });
    const node = t.g.resources.getNodesNear({ x: 48, y: 0, z: 48 }, 200).find((n) => n.defId === 'fallen_branches');
    expect(node).toBeDefined();
    if (!node) return;
    t.player.moveTo(node.position.x + 1, node.position.z);
    const target = t.g.getInteractables(t.player.getPosition(), 4.5).find((entry) => entry.id === node.id);
    expect(target?.kind).toBe('resource');
    expect(target?.actions).toContain('gather');
    const before = t.g.inventory.count('wood');
    expect(t.g.perform(node.id, { type: 'gather' }).ok).toBe(true);
    expect(t.g.inventory.count('wood')).toBeGreaterThan(before);
  });

  function playEarlyGame() {
    const t = makeGame(2026, 40);
    t.g.resources.populateArea({ minX: 0, minZ: 0, maxX: 128, maxZ: 128 });
    t.player.moveTo(48, 48);
    gatherUntil(t, 'fallen_branches', 'wood', 14);
    gatherUntil(t, 'fiber_bush', 'plant_fiber', 12);
    gatherUntil(t, 'loose_stones', 'stone', 12);
    gatherUntil(t, 'loose_stones', 'flint', 2);
    craft(t, 'stone_axe');
    craft(t, 'stone_pickaxe');
    craft(t, 'rope');
    craft(t, 'wooden_spear');
    // build a campfire away from the resource field and light it
    const site = t.g.construction.place('campfire', 300, 300, 0, t.g.inventory);
    if (!site.ok) throw new Error(`campfire: ${site.reason}`);
    t.player.moveTo(301, 300);
    for (let i = 0; i < 3; i++) t.g.perform(site.structure.id, { type: 'build' });
    return { t, campfire: site.structure.id };
  }

  it('gathers, crafts tools, builds a campfire, and earns knowledge', () => {
    const { t, campfire } = playEarlyGame();
    expect(t.g.inventory.count('stone_axe')).toBe(1);
    expect(t.g.inventory.count('stone_pickaxe')).toBe(1);
    expect(t.g.construction.getStructure(campfire)?.complete).toBe(true);
    expect(t.g.settlement.getLevel()).toBe(1);
    expect(t.g.science.getKnowledge()).toBeGreaterThan(5); // item/recipe/structure first-time discoveries
    expect(t.g.stats.itemsGathered).toBeGreaterThan(20);
    expect(t.g.stats.structuresBuilt).toBe(1);
  });

  it('the axe unlocks trees, and wood feeds the fire so charcoal research pays off', () => {
    const { t, campfire } = playEarlyGame();
    gatherUntil(t, 'broadleaf_tree', 'wood', 10);
    t.player.moveTo(301, 300);
    t.g.perform(campfire, { type: 'refuel' });
    // knowledge from experiments (inputs are real, consumed items)
    expect(t.g.science.runExperiment('friction_fire')).toMatchObject({ ok: true });
    expect(t.g.science.runExperiment('stone_knapping')).toMatchObject({ ok: true });
    expect(t.g.science.getKnowledge()).toBeGreaterThanOrEqual(3); // earned purely by playing; no grants
    expect(t.g.science.startResearch('fire_control')).toEqual({ ok: true });
    for (let i = 0; i < 8; i++) t.g.update(5);
    expect(t.g.science.isResearched('fire_control')).toBe(true);
    expect(t.g.crafting.canCraft('charcoal')).toEqual({ ok: true });
    const wood = t.g.inventory.count('wood');
    craft(t, 'charcoal');
    expect(t.g.inventory.count('charcoal')).toBe(1);
    expect(t.g.inventory.count('wood')).toBe(wood - 3);
  });

  it('saving and loading mid-game reproduces identical state in a fresh instance', () => {
    const { t } = playEarlyGame();
    const snap = t.saves.snapshot();
    const fresh = makeGame(2026, 40);
    fresh.g.resources.populateArea({ minX: 0, minZ: 0, maxX: 128, maxZ: 128 });
    fresh.saves.load(snap);
    expect(JSON.parse(JSON.stringify(fresh.g.inventory.serialize()))).toEqual(JSON.parse(JSON.stringify(t.g.inventory.serialize())));
    expect(fresh.saves.snapshot()).toEqual(snap);
    expect(fresh.g.settlement.getLevel()).toBe(1);
    expect(fresh.g.stats).toEqual(t.g.stats);
  });

  it('a corrupt save is rejected atomically: nothing changes', () => {
    const { t } = playEarlyGame();
    const before = t.saves.snapshot();
    const bad = JSON.parse(before.gameplay!.data);
    bad.construction.structures[0].position = 'nowhere';
    bad.inventory.slots = [];
    expect(() => t.saves.contributors.get('gameplay')?.deserialize(bad, 1)).toThrow(SaveDataError);
    expect(t.saves.snapshot()).toEqual(before);
    expect(() => t.saves.contributors.get('gameplay')?.deserialize(JSON.parse(before.gameplay!.data), 99)).toThrow(/version/);
    expect(t.saves.snapshot()).toEqual(before);
  });
});

describe('integration: new-journey reset', () => {
  it('restores gameplay inventory, vitals, research, structures and statistics to a fresh baseline', () => {
    const t = makeGame(77, 40);
    const contributor = t.saves.contributors.get('gameplay');
    expect(contributor?.reset).toBeTypeOf('function');

    t.g.inventory.add('wood', 12);
    t.g.vitals.damage(25, 'regression-test');
    t.g.science.grantKnowledge(50);
    t.g.inventory.add('stone', 6);
    const placed = t.g.construction.place('campfire', 300, 300, 0, t.g.inventory);
    expect(placed.ok).toBe(true);
    expect(t.g.inventory.count('wood')).toBeGreaterThan(0);

    contributor?.reset?.();

    expect(t.g.inventory.count('wood')).toBe(0);
    expect(t.g.vitals.state.health).toBe(100);
    expect(t.g.science.getKnowledge()).toBe(0);
    expect(t.g.construction.getAll()).toHaveLength(0);
    expect(t.g.stats).toMatchObject({ itemsGathered: 0, itemsCrafted: 0, structuresBuilt: 0, cropsHarvested: 0, techsResearched: 0, experimentsRun: 0, deaths: 0 });
  });
});

describe('integration: new-world seed propagation', () => {
  it('regenerates resource placement deterministically and reseeds harvest rewards', () => {
    const a = makeGame(11, 40);
    const area = { minX: 0, minZ: 0, maxX: 256, maxZ: 256 };
    a.g.resources.populateArea(area);
    const before = a.g.resources.getNodesNear({ x: 128, y: 0, z: 128 }, 400)
      .map((n) => [n.id, n.position.x, n.position.z]);
    const oldHarvestState = a.g.resources.serialize().rng;
    const oldFarmState = a.g.farming.serialize().rng;

    a.g.reseedWorld(22);
    a.g.resources.populateArea(area);
    const after = a.g.resources.getNodesNear({ x: 128, y: 0, z: 128 }, 400)
      .map((n) => [n.id, n.position.x, n.position.z]);

    expect(after).not.toEqual(before);
    expect(a.g.resources.serialize().rng).not.toBe(oldHarvestState);
    expect(a.g.farming.serialize().rng).not.toBe(oldFarmState);

    const sameSeed = makeGame(22, 40);
    sameSeed.g.resources.populateArea(area);
    expect(after).toEqual(sameSeed.g.resources.getNodesNear({ x: 128, y: 0, z: 128 }, 400)
      .map((n) => [n.id, n.position.x, n.position.z]));
    expect(a.g.farming.serialize().rng).toBe(sameSeed.g.farming.serialize().rng);
  });

  it('uses the newly selected seed as the next fresh-save reset baseline', () => {
    const t = makeGame(11, 40);
    t.g.reseedWorld(22);
    const baseline = t.saves.snapshot();
    t.g.inventory.add('wood', 8);
    t.g.resources.populateArea({ minX: 0, minZ: 0, maxX: 32, maxZ: 32 });
    t.saves.contributors.get('gameplay')?.reset?.();
    expect(t.saves.snapshot()).toEqual(baseline);
  });
});

describe('integration: full progression is reachable', () => {
  /** Satisfies every requirement of a tech through real game mechanics (materials/knowledge/stations are granted). */
  function completeTech(g: GameplayApi, techId: string, nextX: () => number): void {
    const tech = TECH_DEFS.find((x) => x.id === techId);
    if (!tech) throw new Error(techId);
    if (tech.requiresStation && !g.settlement.hasStation(tech.requiresStation)) {
      const bp = BLUEPRINT_DEFS.find((b) => b.provides.stations?.includes(tech.requiresStation!));
      if (!bp) throw new Error(`no blueprint provides ${tech.requiresStation}`);
      buildNow(g, bp.id, nextX(), 400);
    }
    g.science.grantKnowledge(tech.knowledgeCost);
    for (const c of tech.itemCost ?? []) g.inventory.add(c.itemId, c.count);
    const start = g.science.startResearch(techId);
    if (!start.ok) throw new Error(`${techId}: ${start.reason}`);
    g.science.update(tech.researchSeconds);
    if (!g.science.isResearched(techId)) throw new Error(`${techId} did not complete`);
  }

  it('every technology can be researched in dependency order and unlocks everything it promises', () => {
    const t = makeGame(1, 200);
    let x = 500;
    const nextX = () => (x += 10);
    const remaining = new Set(TECH_DEFS.map((d) => d.id));
    while (remaining.size > 0) {
      const ready = [...remaining].find((id) => t.g.science.canResearch(id).ok || ['insufficient_knowledge', 'missing_items', 'missing_station'].includes((t.g.science.canResearch(id) as { reason?: string }).reason ?? ''));
      if (!ready) throw new Error(`stuck with ${[...remaining].join(', ')}`);
      if (ready === 'industrial_age') expect(t.g.science.getCurrentEra()).toBe('industrial');
      completeTech(t.g, ready, nextX);
      remaining.delete(ready);
    }
    expect(t.g.science.getCurrentEra()).toBe('industrial'); // all eight eras are now reachable in order
    expect(t.g.stats.techsResearched).toBe(TECH_DEFS.length);
    // Discovery-gated recipes open only after the matching compound trial succeeds.
    expect(RECIPE_DEFS.filter((r) => !r.requiredDiscovery).every((r) => t.g.science.isRecipeUnlocked(r.id))).toBe(true);
    for (const r of RECIPE_DEFS.filter((x) => x.requiredDiscovery)) {
      expect(t.g.science.isRecipeUnlocked(r.id)).toBe(false);
      t.g.science.awardDiscovery(r.requiredDiscovery as string, 'compound', 0);
      expect(t.g.science.isRecipeUnlocked(r.id)).toBe(true);
    }
    expect(BLUEPRINT_DEFS.every((b) => t.g.science.isBlueprintUnlocked(b.id))).toBe(true);
    expect(CROP_DEFS.every((c) => t.g.science.isCropUnlocked(c.id))).toBe(true);
    expect(t.bus.events('era:advanced').map((e) => e.era)).toEqual(['community', 'craftsmanship', 'metallurgy', 'engineering', 'scientific', 'electrical', 'industrial']);
  });

  it('a settlement can reach level 5 using only content that technology unlocked', () => {
    const t = makeGame(1, 300);
    let x = 500;
    const nextX = () => (x += 10);
    for (const id of TECH_DEFS.map((d) => d.id)) {
      // re-run in dependency order (TECH_DEFS is authored in dependency order; the previous test proves reachability)
      completeTech(t.g, id, nextX);
    }
    const at = (id: string) => buildNow(t.g, id, nextX(), 700);
    at('campfire');
    at('workbench');
    for (let i = 0; i < 5; i++) at('wooden_house');
    for (let i = 0; i < 3; i++) at('farm_plot');
    at('storage_chest'); at('storehouse'); at('kiln'); at('furnace'); at('forge');
    at('well'); at('watchtower');
    expect(t.g.settlement.getLevel()).toBe(5);
    expect(t.g.settlement.getLevelName()).toBe('Town');
    expect(t.g.settlement.getNextLevelProgress()).toMatchObject({ level: 6, name: 'Borough' });
    expect(t.bus.events('settlement:leveled').map((e) => e.level)).toEqual([1, 2, 3, 4, 5]);
  });
});
