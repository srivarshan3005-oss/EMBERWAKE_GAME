import { describe, expect, it } from 'vitest';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { EXPERIMENT_DEFS } from '../../src/gameplay/data/experiments';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { RESOURCE_NODE_DEFS } from '../../src/gameplay/data/nodes';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { validateScienceContent, validateTechTree } from '../../src/gameplay/science/science';

const items = new ItemRegistry(ITEM_DEFS);
const techIds = new Set(TECH_DEFS.map((t) => t.id));

describe('static data integrity', () => {

  it('validates recipe and experiment process data, material references and scientific feedback', () => {
    expect(validateScienceContent(TECH_DEFS, EXPERIMENT_DEFS, RECIPE_DEFS, (itemId) => items.has(itemId))).toEqual([]);
  });

  it('keeps the early pottery chain physically staged rather than skipping drying', () => {
    const shape = RECIPE_DEFS.find((recipe) => recipe.id === 'shape_clay_brick');
    const dry = RECIPE_DEFS.find((recipe) => recipe.id === 'dry_clay_brick');
    const fire = RECIPE_DEFS.find((recipe) => recipe.id === 'fired_brick');
    expect(shape?.outputs).toEqual([{ itemId: 'wet_clay_brick', count: 2 }]);
    expect(dry?.inputs).toEqual([{ itemId: 'wet_clay_brick', count: 2 }]);
    expect(dry?.outputs).toEqual([{ itemId: 'dried_clay_brick', count: 2 }]);
    expect(fire?.inputs).toEqual([{ itemId: 'dried_clay_brick', count: 2 }, { itemId: 'charcoal', count: 1 }]);
    expect(fire?.process?.temperatureC).toMatchObject({ min: 800, max: 1050 });
  });

  it('keeps copper preparation and glass flux as explicit intermediate processes', () => {
    expect(RECIPE_DEFS.find((recipe) => recipe.id === 'copper_ingot')?.inputs).toEqual([
      { itemId: 'crushed_copper_ore', count: 2 }, { itemId: 'charcoal', count: 1 },
    ]);
    expect(RECIPE_DEFS.find((recipe) => recipe.id === 'glass')?.inputs).toEqual([
      { itemId: 'sand', count: 3 }, { itemId: 'plant_ash', count: 1 }, { itemId: 'charcoal', count: 2 },
    ]);
  });

  it('has unique ids in every table', () => {
    for (const table of [RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS, EXPERIMENT_DEFS, RESOURCE_NODE_DEFS, TECH_DEFS]) {
      expect(new Set(table.map((d) => d.id)).size).toBe(table.length);
    }
  });

  it('every referenced item exists', () => {
    const missing: string[] = [];
    const check = (where: string, id: string) => { if (!items.has(id)) missing.push(`${where}: ${id}`); };
    RECIPE_DEFS.forEach((r) => [...r.inputs, ...r.outputs].forEach((s) => check(r.id, s.itemId)));
    BLUEPRINT_DEFS.forEach((b) => b.cost.forEach((s) => check(b.id, s.itemId)));
    CROP_DEFS.forEach((c) => { check(c.id, c.seedItem); c.produce.forEach((y) => check(c.id, y.itemId)); });
    EXPERIMENT_DEFS.forEach((e) => [...e.inputs, ...(e.rewards ?? [])].forEach((s) => check(e.id, s.itemId)));
    RESOURCE_NODE_DEFS.forEach((n) => n.yields.forEach((y) => check(n.id, y.itemId)));
    TECH_DEFS.forEach((t) => (t.itemCost ?? []).forEach((s) => check(t.id, s.itemId)));
    expect(missing).toEqual([]);
  });

  it('the tech tree is acyclic and every unlock target exists', () => {
    expect(validateTechTree(TECH_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS)).toEqual([]);
  });

  it('requiredTech fields and tech.unlocks agree in both directions', () => {
    const problems: string[] = [];
    const gated = [
      ...RECIPE_DEFS.map((d) => ({ kind: 'recipes' as const, id: d.id, tech: d.requiredTech })),
      ...BLUEPRINT_DEFS.map((d) => ({ kind: 'blueprints' as const, id: d.id, tech: d.requiredTech })),
      ...CROP_DEFS.map((d) => ({ kind: 'crops' as const, id: d.id, tech: d.requiredTech })),
    ];
    for (const g of gated) {
      if (g.tech === undefined) continue;
      if (!techIds.has(g.tech)) problems.push(`${g.kind}/${g.id} requires unknown tech ${g.tech}`);
      else if (!TECH_DEFS.find((t) => t.id === g.tech)?.unlocks[g.kind]?.includes(g.id)) problems.push(`${g.kind}/${g.id} not listed in ${g.tech}.unlocks`);
    }
    for (const t of TECH_DEFS) {
      for (const kind of ['recipes', 'blueprints', 'crops'] as const) {
        for (const id of t.unlocks[kind] ?? []) {
          const owner = gated.find((g) => g.kind === kind && g.id === id);
          if (owner?.tech !== t.id) problems.push(`${t.id} lists ${kind}/${id} but that item requires ${owner?.tech}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('experiments only require techs that exist', () => {
    for (const e of EXPERIMENT_DEFS) if (e.requiredTech) expect(techIds.has(e.requiredTech)).toBe(true);
  });

  it('every item is obtainable by some in-module source (wildlife drops are the documented exception)', () => {
    const sources = new Set<string>();
    RESOURCE_NODE_DEFS.forEach((n) => n.yields.forEach((y) => sources.add(y.itemId)));
    RECIPE_DEFS.forEach((r) => r.outputs.forEach((o) => sources.add(o.itemId)));
    CROP_DEFS.forEach((c) => { c.produce.forEach((y) => sources.add(y.itemId)); sources.add(c.seedItem); });
    EXPERIMENT_DEFS.forEach((e) => (e.rewards ?? []).forEach((o) => sources.add(o.itemId)));
    const external = new Set(['raw_meat', 'hide', 'stone_sample']); // wildlife (Phase 9); tissue samples come from petrified humans (revival system)
    const unobtainable = ITEM_DEFS.map((i) => i.id).filter((id) => !sources.has(id) && !external.has(id));
    expect(unobtainable).toEqual([]);
  });

  it('every resource node can spawn in at least one biome', () => {
    for (const n of RESOURCE_NODE_DEFS) expect(Object.values(n.density).some((d) => (d ?? 0) > 0)).toBe(true);
  });

  it('station-providing blueprints cover every station used by recipes/techs/experiments', () => {
    const provided = new Set(BLUEPRINT_DEFS.flatMap((b) => b.provides.stations ?? []));
    const needed = new Set<string>(['hand']);
    RECIPE_DEFS.forEach((r) => needed.add(r.station));
    EXPERIMENT_DEFS.forEach((e) => needed.add(e.station));
    TECH_DEFS.forEach((t) => t.requiresStation && needed.add(t.requiresStation));
    for (const st of needed) if (st !== 'hand') expect(provided.has(st as never)).toBe(true);
  });

  it('exactly one milestone per implemented era transition', () => {
    const milestones = TECH_DEFS.filter((t) => t.milestone).map((t) => t.era);
    expect(milestones).toEqual(['survival', 'community', 'craftsmanship', 'metallurgy', 'engineering', 'scientific', 'electrical']);
  });
});
