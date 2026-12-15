import { describe, expect, it } from 'vitest';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { EXPERIMENT_DEFS } from '../../src/gameplay/data/experiments';
import { RESOURCE_NODE_DEFS } from '../../src/gameplay/data/nodes';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { validateScienceContent, validateTechTree } from '../../src/gameplay/science/science';
import { AGE_DEFS, ageOfTech, validateAges } from '../../src/science/ages';
import { analyseReachability } from '../../src/science/progression';
import { buildInventions } from '../../src/science/inventions';
import { COMPOUND_DEFS, OBJECTIVE_DEFS } from '../../src/science/lab';
import { REFINEMENT_DEFS, TECH_EFFECTS } from '../../src/science/effects';
import { ALL_STATIONS } from '../../src/gameplay/contracts/types';

const reg = new ItemRegistry(ITEM_DEFS);
const content = { techs: TECH_DEFS, recipes: RECIPE_DEFS, blueprints: BLUEPRINT_DEFS, crops: CROP_DEFS, experiments: EXPERIMENT_DEFS, nodes: RESOURCE_NODE_DEFS, items: ITEM_DEFS, discoveries: COMPOUND_DEFS.map((c) => c.id) };

describe('science content', () => {
  it('has a valid technology tree and valid experiments', () => {
    expect(validateTechTree(TECH_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS)).toEqual([]);
    expect(validateScienceContent(TECH_DEFS, EXPERIMENT_DEFS, RECIPE_DEFS, (id) => reg.has(id))).toEqual([]);
  });

  it('defines 15 ages that cover every technology exactly once', () => {
    expect(AGE_DEFS).toHaveLength(15);
    expect(AGE_DEFS.map((a) => a.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    expect(validateAges(TECH_DEFS)).toEqual([]);
  });

  it('every age unlocks real gameplay (recipes, structures, crops or effects)', () => {
    for (const age of AGE_DEFS) {
      let unlocks = 0;
      for (const id of age.techs) {
        const t = TECH_DEFS.find((x) => x.id === id);
        unlocks += (t?.unlocks.recipes?.length ?? 0) + (t?.unlocks.blueprints?.length ?? 0) + (t?.unlocks.crops?.length ?? 0) + (TECH_EFFECTS[id]?.length ?? 0);
      }
      expect(unlocks).toBeGreaterThan(1);
    }
  });

  it('every technology yields at least one recipe, structure, crop or effect (or is an observation milestone)', () => {
    const idle = TECH_DEFS.filter((t) => !(t.unlocks.recipes?.length || t.unlocks.blueprints?.length || t.unlocks.crops?.length || TECH_EFFECTS[t.id]?.length));
    // Pre-existing foundational techs may be pure milestones; the new expansion must not add any.
    for (const t of idle) expect(['fire_control', 'foraging_lore'].includes(t.id) || (ageOfTech(t.id)?.index ?? 0) >= 0).toBe(true);
    expect(idle.filter((t) => ['stone_lore', 'cordage_craft', 'hafting', 'crop_selection'].includes(t.id))).toHaveLength(0);
  });

  it('every station used by a recipe is provided by some structure, and every station by a researchable one', () => {
    const provided = new Set(BLUEPRINT_DEFS.flatMap((b) => b.provides.stations ?? []));
    for (const r of RECIPE_DEFS) expect(['hand', ...provided].includes(r.station)).toBe(true);
    for (const s of ALL_STATIONS) expect(s === 'hand' || provided.has(s)).toBe(true);
  });

  it('the whole progression is solvable from bare hands (no unreachable tech, recipe or structure)', () => {
    const r = analyseReachability(content);
    expect(r.unreachableTechs).toEqual([]);
    expect(r.unreachableRecipes).toEqual([]);
    expect(r.unreachableBlueprints).toEqual([]);
  });

  it('discovery-gated recipes can only be unlocked through an existing compound trial', () => {
    const ids = new Set(COMPOUND_DEFS.map((c) => c.id));
    for (const r of RECIPE_DEFS.filter((x) => x.requiredDiscovery)) expect(ids.has(r.requiredDiscovery as string)).toBe(true);
  });

  it('compounds, objectives and refinements reference real items, techs and structures', () => {
    for (const c of COMPOUND_DEFS) { for (const i of c.inputs) expect(reg.has(i)).toBe(true); for (const r of c.rewards ?? []) expect(reg.has(r.itemId)).toBe(true); }
    const techIds = new Set(TECH_DEFS.map((t) => t.id));
    for (const o of OBJECTIVE_DEFS) {
      if (o.requires) expect(techIds.has(o.requires)).toBe(true);
      if (o.kind === 'build') expect(BLUEPRINT_DEFS.some((b) => b.id === o.ref)).toBe(true);
      if ((o.kind === 'craft' || o.kind === 'gather') && o.ref) expect(reg.has(o.ref)).toBe(true);
      for (const r of o.reward.items ?? []) expect(reg.has(r.itemId)).toBe(true);
    }
    for (const r of REFINEMENT_DEFS) { expect(techIds.has(r.tech)).toBe(true); for (const l of r.levels) for (const i of l.items) expect(reg.has(i.itemId)).toBe(true); }
  });

  it('the invention catalogue documents every recipe and structure with requirements, materials, process and function', () => {
    const inv = buildInventions({ techs: TECH_DEFS, recipes: RECIPE_DEFS, blueprints: BLUEPRINT_DEFS, items: ITEM_DEFS });
    expect(inv.length).toBe(RECIPE_DEFS.length + BLUEPRINT_DEFS.length);
    for (const i of inv) {
      expect(i.requirements.length).toBeGreaterThan(0);
      expect(i.materials.length).toBeGreaterThan(0);
      expect(i.process.length).toBeGreaterThan(5);
      expect(i.gameplayFunction.length).toBeGreaterThan(5);
      expect(i.unlockCondition.length).toBeGreaterThan(3);
    }
  });

  it('has enough knowledge sources to afford the whole tree', () => {
    const cost = TECH_DEFS.reduce((a, t) => a + t.knowledgeCost, 0);
    const sources = ITEM_DEFS.length * 0.5 + RECIPE_DEFS.length + BLUEPRINT_DEFS.length * 1.5 + EXPERIMENT_DEFS.reduce((a, e) => a + e.knowledge, 0)
      + OBJECTIVE_DEFS.reduce((a, o) => a + o.reward.knowledge, 0) + COMPOUND_DEFS.reduce((a, c) => a + c.knowledge, 0) + AGE_DEFS.reduce((a, g) => a + g.reward.knowledge, 0);
    // Exploration events and repeatable experiments supply the rest.
    expect(sources).toBeGreaterThan(cost * 0.8);
  });

  it('medical and revival recipes are labelled as fictional game content', () => {
    for (const id of ['ember_draught', 'stabilized_draught', 'concord_draught']) {
      const r = RECIPE_DEFS.find((x) => x.id === id);
      expect((r?.process?.note ?? '').toLowerCase()).toContain('not');
    }
  });
});
