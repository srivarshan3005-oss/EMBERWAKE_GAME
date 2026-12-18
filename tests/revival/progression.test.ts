import { describe, expect, it } from 'vitest';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { RESOURCE_NODE_DEFS } from '../../src/gameplay/data/nodes';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { EXPERIMENT_DEFS } from '../../src/gameplay/data/experiments';
import { computeCivReport, CIV_TIERS, type CivInputs } from '../../src/revival/civ';
import { MISSIONS, MISSION_BY_ID } from '../../src/revival/missions';
import { ROSTER } from '../../src/revival/roster';
import { newExpertSkills } from '../../src/revival/expertise';
import { EXPERT_SKILLS } from '../../src/revival/types';

/** Fixed-point simulation of what a fresh player can reach using only raw nodes, hand/crafting and research. */
function reachable(): { techs: Set<string>; items: Set<string>; stations: Set<string>; blueprints: Set<string> } {
  const techs = new Set<string>(), items = new Set<string>(), stations = new Set<string>(['hand']), blueprints = new Set<string>();
  for (const n of RESOURCE_NODE_DEFS) for (const y of n.yields) items.add(y.itemId);
  for (let i = 0; i < 60; i++) {
    for (const b of BLUEPRINT_DEFS) {
      if ((!b.requiredTech || techs.has(b.requiredTech)) && b.cost.every((c) => items.has(c.itemId))) {
        blueprints.add(b.id); for (const s of b.provides.stations ?? []) stations.add(s);
      }
    }
    for (const c of CROP_DEFS) if (techs.has('agriculture') && items.has(c.seedItem)) for (const pr of c.produce) items.add(pr.itemId);
    for (const r of RECIPE_DEFS) if ((!r.requiredTech || techs.has(r.requiredTech)) && stations.has(r.station) && r.inputs.every((x) => items.has(x.itemId))) for (const o of r.outputs) items.add(o.itemId);
    for (const t of TECH_DEFS) {
      if (techs.has(t.id) || !t.prereqs.every((p) => techs.has(p))) continue;
      if (t.requiresStation && !stations.has(t.requiresStation)) continue;
      if (!(t.itemCost ?? []).every((c) => items.has(c.itemId))) continue;
      techs.add(t.id);
    }
  }
  return { techs, items, stations, blueprints };
}

describe('early-game progression', () => {
  it('the first revival is reachable from a fresh start with no dead ends', () => {
    const r = reachable();
    for (const t of ['record_keeping', 'petrification_studies', 'revival_fluid']) expect(r.techs.has(t), t).toBe(true);
    expect(r.blueprints.has('research_table')).toBe(true);
    expect(r.blueprints.has('revival_basin')).toBe(true);
    expect(r.stations.has('revival_basin')).toBe(true);
    expect(r.items.has('revival_fluid')).toBe(true);
    // Samples are player-collected from discovered sleepers, not world nodes; this fixed-point check covers raw-node reachability only.
  });
  it('the first revival needs only early-game techs (no pottery, charter or metallurgy)', () => {
    const need = new Set<string>(); const walk = (id: string): void => { if (need.has(id)) return; need.add(id); TECH_DEFS.find((t) => t.id === id)!.prereqs.forEach(walk); };
    walk('revival_fluid');
    expect([...need].sort()).toEqual(['communal_hearth', 'fire_control', 'foraging_lore', 'petrification_studies', 'record_keeping', 'revival_fluid']);
    const knowledge = [...need].reduce((n, id) => n + TECH_DEFS.find((t) => t.id === id)!.knowledgeCost, 0);
    const earlyKnowledge = EXPERIMENT_DEFS.filter((e) => e.era === 'survival' || e.era === 'community').reduce((n, e) => n + e.knowledge, 0);
    expect(earlyKnowledge).toBeGreaterThanOrEqual(knowledge * 0.6); // experiments alone cover most of it; discoveries and sleepers cover the rest
  });
  it('the whole revival ingredient chain has a world source', () => {
    const r = reachable();
    for (const item of ['healing_herb', 'charcoal', 'clay']) expect(r.items.has(item), item).toBe(true);
    expect(r.techs.has('restorative_chemistry')).toBe(true);
    expect(r.items.has('refined_revival_fluid')).toBe(true);
    expect(r.items.has('cement')).toBe(true);
  });
  it('every new building can be built through research', () => {
    const r = reachable();
    for (const id of ['revival_basin', 'schoolhouse', 'clinic', 'paved_road', 'community_hall', 'water_cistern', 'manufactory', 'restoration_lab']) expect(r.blueprints.has(id), id).toBe(true);
  });
});

describe('mission graph', () => {
  it('is acyclic and every mission is reachable from the start', () => {
    const done = new Set<string>(); let progressed = true;
    while (progressed) { progressed = false; for (const m of MISSIONS) if (!done.has(m.id) && m.requires.every((r) => done.has(r))) { done.add(m.id); progressed = true; } }
    expect(MISSIONS.filter((m) => !done.has(m.id)).map((m) => m.id)).toEqual([]);
  });
  it('all objectives are satisfiable', () => {
    const techs = new Set(TECH_DEFS.map((t) => t.id)); const exps = new Set(EXPERIMENT_DEFS.map((e) => e.id));
    for (const m of MISSIONS) for (const o of m.objectives) {
      if (o.kind === 'tech') expect(techs.has(o.techId), o.techId).toBe(true);
      if (o.kind === 'experiment') expect(exps.has(o.experimentId), o.experimentId).toBe(true);
      if (o.kind === 'discover' || o.kind === 'revive') expect(o.count).toBeLessThanOrEqual(ROSTER.length);
      if (o.kind === 'discover' && o.region) expect(ROSTER.filter((c) => c.region === o.region).length, m.id).toBeGreaterThanOrEqual(o.count);
      if (o.kind === 'talk') expect(ROSTER.some((c) => c.id === o.characterId)).toBe(true);
      if (o.kind === 'metric') expect(o.value).toBeLessThanOrEqual(100);
    }
    for (const m of MISSIONS) if (m.needsCharacter) expect(ROSTER.some((c) => c.id === m.needsCharacter)).toBe(true);
    expect(MISSION_BY_ID.size).toBe(MISSIONS.length);
  });
  it('the final mission needs everything the story promises', () => {
    const last = MISSION_BY_ID.get('main_long_waking')!;
    expect(last.objectives.some((o) => o.kind === 'revive' && o.count === ROSTER.length)).toBe(true);
    expect(MISSION_BY_ID.get('main_cradle')!.requires).toContain('main_refined');
  });
});

function inputs(over: Partial<CivInputs> = {}): CivInputs {
  return { population: 0, housingCapacity: 0, foodStock: 0, avgHealth: 80, avgSocial: 70, avgAffinity: 20, openConflicts: 0, built: new Map(), people: [], techCount: 0, techTotal: 80, outposts: 0, revived: 0, totalSleepers: 24, ...over };
}
const skills = (patch: Record<string, number>) => { const s = newExpertSkills(); Object.assign(s, patch); return s; };

describe('civilization tiers and metrics', () => {
  it('all eight tiers are reachable with plausible, increasing investment', () => {
    const crew = (n: number) => Array.from({ length: n }, () => skills({ science: 4, medicine: 3, teaching: 3, leadership: 3, manufacturing: 3, engineering: 3, hunting: 2, crafting: 3 }));
    const stages: Array<[number, CivInputs]> = [
      [1, inputs({ population: 2, housingCapacity: 3, foodStock: 40, revived: 2, built: new Map([['campfire', 1], ['revival_basin', 1]]) })],
      [2, inputs({ population: 5, housingCapacity: 7, foodStock: 60, revived: 5, techCount: 8, built: new Map([['thatch_hut', 3], ['farm_plot', 2], ['revival_basin', 1]]), people: crew(2) })],
      [3, inputs({ population: 9, housingCapacity: 12, foodStock: 120, revived: 8, techCount: 14, built: new Map([['thatch_hut', 4], ['farm_plot', 3], ['water_cistern', 1], ['well', 1], ['workbench', 1], ['kiln', 1], ['clinic', 1]]), people: crew(4) })],
      [4, inputs({ population: 14, housingCapacity: 18, foodStock: 200, revived: 12, techCount: 22, built: new Map([['wooden_house', 4], ['farm_plot', 4], ['water_cistern', 2], ['well', 1], ['workbench', 1], ['kiln', 1], ['forge', 1], ['clinic', 1], ['schoolhouse', 1], ['community_hall', 1], ['paved_road', 3], ['watchtower', 1]]), people: crew(6) })],
      [5, inputs({ population: 20, housingCapacity: 26, foodStock: 300, revived: 16, techCount: 32, built: new Map([['wooden_house', 5], ['farm_plot', 5], ['water_cistern', 2], ['well', 2], ['workbench', 1], ['kiln', 1], ['forge', 1], ['laboratory', 1], ['clinic', 1], ['schoolhouse', 1], ['community_hall', 1], ['paved_road', 5], ['watchtower', 2], ['storehouse', 1]]), people: crew(8) })],
      [6, inputs({ population: 27, housingCapacity: 34, foodStock: 420, revived: 20, techCount: 45, built: new Map([['wooden_house', 7], ['farm_plot', 6], ['water_cistern', 3], ['well', 2], ['workbench', 1], ['kiln', 1], ['forge', 1], ['manufactory', 1], ['laboratory', 1], ['clinic', 1], ['schoolhouse', 1], ['community_hall', 1], ['paved_road', 6], ['watchtower', 3], ['storehouse', 1], ['granary', 1], ['market_hall', 1]]), people: crew(10) })],
      [7, inputs({ population: 34, housingCapacity: 40, foodStock: 600, revived: 24, techCount: 60, avgHealth: 95, avgSocial: 85, avgAffinity: 45, outposts: 2, built: new Map([['wooden_house', 8], ['farm_plot', 8], ['water_cistern', 3], ['well', 3], ['workbench', 1], ['kiln', 1], ['forge', 1], ['manufactory', 1], ['laboratory', 1], ['restoration_lab', 1], ['clinic', 1], ['field_hospital', 1], ['schoolhouse', 1], ['archive_library', 1], ['community_hall', 2], ['paved_road', 8], ['watchtower', 4], ['stone_wall', 3], ['storehouse', 2], ['granary', 1], ['market_hall', 1], ['watermill', 1]]), people: crew(24) })],
    ];
    for (const [tier, inp] of stages) { const r = computeCivReport(inp); expect(r.tier, `stage ${tier}: ${JSON.stringify(r.metrics)} idx ${r.index} needs ${r.nextTierNeeds.join(',')}`).toBeGreaterThanOrEqual(tier); }
    expect(CIV_TIERS).toHaveLength(8);
  });
  it('each building raises the metric it is meant for', () => {
    const base = computeCivReport(inputs({ population: 8, housingCapacity: 8, foodStock: 30 }));
    const withB = (id: string, count = 1) => computeCivReport(inputs({ population: 8, housingCapacity: 8, foodStock: 30, built: new Map([[id, count]]) })).metrics;
    expect(withB('schoolhouse').education).toBeGreaterThan(base.metrics.education);
    expect(withB('clinic').health).toBeGreaterThan(base.metrics.health);
    expect(withB('water_cistern').water).toBeGreaterThan(base.metrics.water);
    expect(withB('paved_road').infrastructure).toBeGreaterThan(base.metrics.infrastructure);
    expect(withB('community_hall').cohesion).toBeGreaterThan(base.metrics.cohesion);
    expect(withB('manufactory').production).toBeGreaterThan(base.metrics.production);
    expect(withB('restoration_lab').production).toBeGreaterThan(base.metrics.production);
    expect(withB('farm_plot', 3).food).toBeGreaterThan(base.metrics.food);
    expect(withB('watchtower').safety).toBeGreaterThan(base.metrics.safety);
  });
  it('shortages and crowding hurt: no food, overcrowding and conflicts lower the score', () => {
    const ok = computeCivReport(inputs({ population: 10, housingCapacity: 12, foodStock: 100 }));
    const bad = computeCivReport(inputs({ population: 10, housingCapacity: 4, foodStock: 0, openConflicts: 3 }));
    expect(bad.metrics.food).toBeLessThan(ok.metrics.food); expect(bad.metrics.housing).toBeLessThan(ok.metrics.housing);
    expect(bad.metrics.cohesion).toBeLessThan(ok.metrics.cohesion); expect(bad.index).toBeLessThan(ok.index);
  });
  it('covers every skill in the roster with a distinct use', () => {
    for (const s of EXPERT_SKILLS) expect(ROSTER.some((c) => (c.skills[s] ?? 0) >= 3), s).toBe(true);
  });
});
