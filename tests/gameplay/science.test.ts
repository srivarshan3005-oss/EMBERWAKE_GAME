import { describe, expect, it } from 'vitest';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { EXPERIMENT_DEFS } from '../../src/gameplay/data/experiments';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { Inventory } from '../../src/gameplay/inventory/inventory';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { ScienceSystem, validateTechTree } from '../../src/gameplay/science/science';
import type { StationId } from '../../src/gameplay/contracts/types';
import { SaveDataError } from '../../src/gameplay/util/errors';
import { TestBus } from '../helpers/testPorts';

function make() {
  const items = new ItemRegistry(ITEM_DEFS);
  const inv = new Inventory('p', 40, items);
  const bus = new TestBus();
  const stations = new Set<StationId>();
  const sci = new ScienceSystem(TECH_DEFS, EXPERIMENT_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS, inv, (s) => stations.has(s), bus);
  return { inv, bus, stations, sci };
}
/** Pays for and finishes a tech the normal way. */
function research(t: ReturnType<typeof make>, id: string): void {
  const def = TECH_DEFS.find((x) => x.id === id);
  if (!def) throw new Error(id);
  t.sci.grantKnowledge(def.knowledgeCost);
  for (const c of def.itemCost ?? []) t.inv.add(c.itemId, c.count);
  const r = t.sci.startResearch(id);
  if (!r.ok) throw new Error(`${id}: ${r.reason}`);
  t.sci.update(def.researchSeconds);
}

describe('ScienceSystem', () => {
  it('keeps the starter real-process chain connected from fire to early metallurgy', () => {
    const recipe = (id: string) => RECIPE_DEFS.find((entry) => entry.id === id);
    expect(recipe('charcoal')).toMatchObject({ station: 'campfire', inputs: [{ itemId: 'wood', count: 3 }], outputs: [{ itemId: 'charcoal', count: 1 }], requiredTech: 'fire_control' });
    expect(recipe('shape_clay_brick')).toMatchObject({ station: 'hand', inputs: [{ itemId: 'clay', count: 2 }], outputs: [{ itemId: 'wet_clay_brick', count: 2 }], requiredTech: 'pottery' });
    expect(recipe('dry_clay_brick')).toMatchObject({ station: 'drying_rack', inputs: [{ itemId: 'wet_clay_brick', count: 2 }], outputs: [{ itemId: 'dried_clay_brick', count: 2 }], requiredTech: 'pottery' });
    expect(recipe('fired_brick')).toMatchObject({ station: 'kiln', inputs: [{ itemId: 'dried_clay_brick', count: 2 }, { itemId: 'charcoal', count: 1 }], outputs: [{ itemId: 'fired_brick', count: 2 }], requiredTech: 'pottery' });
    expect(recipe('crush_copper_ore')).toMatchObject({ station: 'workbench', inputs: [{ itemId: 'copper_ore', count: 2 }], outputs: [{ itemId: 'crushed_copper_ore', count: 2 }], requiredTech: 'smelting' });
    expect(recipe('copper_ingot')).toMatchObject({ station: 'furnace', inputs: [{ itemId: 'crushed_copper_ore', count: 2 }, { itemId: 'charcoal', count: 1 }], outputs: [{ itemId: 'copper_ingot', count: 1 }], requiredTech: 'smelting' });
    expect(recipe('plant_ash')).toMatchObject({ station: 'campfire', inputs: [{ itemId: 'plant_fiber', count: 4 }], outputs: [{ itemId: 'plant_ash', count: 1 }] });
    expect(recipe('glass')).toMatchObject({ station: 'furnace', inputs: [{ itemId: 'sand', count: 3 }, { itemId: 'plant_ash', count: 1 }, { itemId: 'charcoal', count: 2 }], outputs: [{ itemId: 'glass', count: 1 }] });
  });
  it('starts in the survival era with only basic content unlocked', () => {
    const { sci } = make();
    expect(sci.getCurrentEra()).toBe('survival');
    expect(sci.isRecipeUnlocked('stone_axe')).toBe(true);
    expect(sci.isRecipeUnlocked('charcoal')).toBe(false);
    expect(sci.isBlueprintUnlocked('campfire')).toBe(true);
    expect(sci.isBlueprintUnlocked('farm_plot')).toBe(false);
    expect(sci.isCropUnlocked('millet')).toBe(false);
    expect(sci.isRecipeUnlocked('does_not_exist')).toBe(false);
  });

  it('research costs knowledge up front, takes time, then unlocks content', () => {
    const t = make();
    expect(t.sci.startResearch('fire_control')).toEqual({ ok: false, reason: 'insufficient_knowledge' });
    t.sci.grantKnowledge(5);
    expect(t.sci.startResearch('fire_control')).toEqual({ ok: true });
    expect(t.sci.getKnowledge()).toBe(2);
    expect(t.sci.canResearch('foraging_lore')).toEqual({ ok: false, reason: 'already_researching' });
    t.sci.update(29);
    expect(t.sci.isResearched('fire_control')).toBe(false);
    t.sci.update(2);
    expect(t.sci.isResearched('fire_control')).toBe(true);
    expect(t.sci.isRecipeUnlocked('charcoal')).toBe(true);
    expect(t.bus.events('research:completed')).toEqual([{ techId: 'fire_control', era: 'survival' }]);
    expect(t.sci.canResearch('fire_control')).toEqual({ ok: false, reason: 'already_researched' });
  });

  it('enforces prerequisites and era gating', () => {
    const t = make();
    t.sci.grantKnowledge(1000);
    expect(t.sci.canResearch('communal_hearth')).toEqual({ ok: false, reason: 'missing_prereqs' });
    expect(t.sci.canResearch('agriculture')).toEqual({ ok: false, reason: 'era_locked' });
    expect(t.sci.canResearch('nope')).toEqual({ ok: false, reason: 'unknown_tech' });
    research(t, 'fire_control');
    research(t, 'foraging_lore');
    expect(t.sci.canResearch('communal_hearth')).toEqual({ ok: true });
    // New Stone Age / Primitive Tools techs are also researchable from the start; the gate still holds.
    expect(t.sci.listResearchable().map((x) => x.id)).toContain('communal_hearth');
    expect(t.sci.listResearchable().map((x) => x.id)).not.toContain('agriculture');
  });

  it('milestones advance the era exactly once each', () => {
    const t = make();
    research(t, 'fire_control');
    research(t, 'foraging_lore');
    research(t, 'communal_hearth');
    expect(t.sci.getCurrentEra()).toBe('community');
    expect(t.bus.events('era:advanced')).toEqual([{ era: 'community' }]);
    expect(t.sci.canResearch('agriculture')).toEqual({ ok: false, reason: 'insufficient_knowledge' });
    t.sci.grantKnowledge(6);
    expect(t.sci.canResearch('agriculture')).toEqual({ ok: true });
  });

  it('station-bound research is blocked without the station and pauses if it disappears', () => {
    const t = make();
    for (const id of ['fire_control', 'foraging_lore', 'communal_hearth', 'agriculture', 'shelter_building', 'record_keeping']) research(t, id);
    t.sci.grantKnowledge(100);
    expect(t.sci.startResearch('village_charter')).toEqual({ ok: false, reason: 'missing_station' });
    t.stations.add('research_table');
    expect(t.sci.startResearch('village_charter')).toEqual({ ok: true });
    t.sci.update(60);
    t.stations.delete('research_table');
    t.sci.update(500);
    expect(t.sci.isResearched('village_charter')).toBe(false);
    t.stations.add('research_table');
    t.sci.update(60);
    expect(t.sci.isResearched('village_charter')).toBe(true);
  });

  it('item costs are consumed on start and refunded (with knowledge) on cancel', () => {
    const t = make();
    for (const id of ['fire_control', 'foraging_lore', 'communal_hearth', 'agriculture', 'shelter_building', 'record_keeping', 'village_charter', 'woodworking', 'pottery', 'weaving', 'craft_guild']) {
      t.stations.add('research_table');
      research(t, id);
    }
    t.sci.grantKnowledge(12);
    expect(t.sci.startResearch('smelting')).toEqual({ ok: false, reason: 'missing_items' });
    t.inv.add('copper_ore', 2);
    expect(t.sci.startResearch('smelting')).toEqual({ ok: true });
    expect(t.inv.count('copper_ore')).toBe(0);
    expect(t.sci.cancelResearch()).toBe(true);
    expect(t.inv.count('copper_ore')).toBe(2);
    expect(t.sci.getKnowledge()).toBe(12);
    expect(t.sci.cancelResearch()).toBe(false);
  });

  it('experiments: first run pays full knowledge, repeats pay 30%, inputs are always consumed', () => {
    const t = make();
    t.inv.add('wood', 6);
    t.inv.add('plant_fiber', 3);
    expect(t.sci.runExperiment('friction_fire')).toEqual({ ok: true, knowledge: 3, firstTime: true });
    expect(t.sci.runExperiment('friction_fire')).toEqual({ ok: true, knowledge: 0.9, firstTime: false });
    expect(t.sci.getKnowledge()).toBeCloseTo(3.9, 5);
    expect(t.inv.count('wood')).toBe(2);
    expect(t.sci.runExperiment('friction_fire')).toMatchObject({ ok: true });
    expect(t.sci.runExperiment('friction_fire')).toEqual({ ok: false, reason: 'missing_items' });
    expect(t.bus.count('discovery:made')).toBe(1);
  });

  it('experiment definitions expose a repeatable protocol and expected observation', () => {
    const t = make();
    for (const experiment of t.sci.listExperiments()) {
      expect(experiment.procedure.length).toBeGreaterThan(10);
      expect(experiment.expectedObservation.length).toBeGreaterThan(10);
      expect(experiment.conclusion.length).toBeGreaterThan(10);
    }
  });

  it('experiments respect tech, era and station requirements', () => {
    const t = make();
    t.inv.add('millet_seed', 2);
    expect(t.sci.runExperiment('germination_study')).toEqual({ ok: false, reason: 'locked' });
    expect(t.sci.runExperiment('nope')).toEqual({ ok: false, reason: 'unknown_experiment' });
    for (const id of ['fire_control', 'foraging_lore', 'communal_hearth', 'record_keeping']) research(t, id);
    expect(t.sci.runExperiment('germination_study')).toEqual({ ok: false, reason: 'missing_station' });
    t.stations.add('research_table');
    expect(t.sci.runExperiment('germination_study')).toMatchObject({ ok: true, knowledge: 5 });
  });

  it('discoveries pay out once per id', () => {
    const { sci, bus } = make();
    expect(sci.awardDiscovery('item:wood', 'item', 0.5)).toBe(true);
    expect(sci.awardDiscovery('item:wood', 'item', 0.5)).toBe(false);
    expect(sci.getKnowledge()).toBe(0.5);
    expect(bus.count('discovery:made')).toBe(1);
  });

  it('serialize/restore round-trips; unknown techs are dropped; corrupt data is rejected', () => {
    const t = make();
    research(t, 'fire_control');
    t.sci.grantKnowledge(5);
    t.sci.startResearch('foraging_lore');
    const saved = JSON.parse(JSON.stringify(t.sci.serialize()));
    const u = make();
    u.sci.restore(saved);
    expect(u.sci.serialize()).toEqual(t.sci.serialize());
    const warnings: string[] = [];
    u.sci.restore({ ...saved, completed: ['fire_control', 'removed_tech'] }, warnings);
    expect(u.sci.getCompletedTechs()).toEqual(['fire_control']);
    expect(warnings).toHaveLength(1);
    // A stale in-progress entry is dropped with a warning; it must not reset the whole research history.
    const ghostWarnings: string[] = [];
    u.sci.restore({ ...saved, active: { techId: 'ghost', remaining: 1 } }, ghostWarnings);
    expect(ghostWarnings.join()).toContain('unknown tech'); expect(u.sci.getActiveResearch()).toBeNull(); expect(u.sci.getCompletedTechs()).toEqual(['fire_control']);
    u.sci.restore(saved);
    expect(() => u.sci.restore({ ...saved, knowledge: -1 })).toThrow(SaveDataError);
    expect(u.sci.getCompletedTechs()).toEqual(['fire_control']);
  });

  it('rejects an invalid tech tree at construction', () => {
    const items = new ItemRegistry(ITEM_DEFS);
    const bad = [...TECH_DEFS, { ...TECH_DEFS[0]!, id: 'loop_a', prereqs: ['loop_b'] }, { ...TECH_DEFS[0]!, id: 'loop_b', prereqs: ['loop_a'] }];
    expect(validateTechTree(bad, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS).some((e) => e.includes('cycle'))).toBe(true);
    expect(() => new ScienceSystem(bad, EXPERIMENT_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS, new Inventory('p', 4, items), () => true, new TestBus())).toThrow(/Invalid tech tree/);
  });
});
