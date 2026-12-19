import { describe, expect, it } from 'vitest';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { EXPERIMENT_DEFS } from '../../src/gameplay/data/experiments';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { Inventory } from '../../src/gameplay/inventory/inventory';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { ScienceSystem } from '../../src/gameplay/science/science';
import type { StationId } from '../../src/gameplay/contracts/types';
import { TestBus } from '../helpers/testPorts';

function make() {
  const items = new ItemRegistry(ITEM_DEFS);
  const inv = new Inventory('p', 40, items);
  const bus = new TestBus();
  const stations = new Set<StationId>();
  const sci = new ScienceSystem(TECH_DEFS, EXPERIMENT_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS, inv, (s) => stations.has(s), bus);
  return { inv, bus, stations, sci };
}

/** Team 4: research rewards and unlock events must be exactly-once, whatever a save contains. */
describe('science save integrity', () => {
  it('never completes a tech twice when a save lists it as both completed and in progress', () => {
    const t = make();
    const saved = { knowledge: 0, completed: ['fire_control'], active: { techId: 'fire_control', remaining: 1 }, discoveries: [], experimentRuns: [] };
    t.sci.restore(saved);
    const before = t.bus.count('research:completed');
    t.sci.update(60);
    expect(t.bus.count('research:completed')).toBe(before);
    expect(t.sci.getCompletedTechs().filter((id) => id === 'fire_control')).toHaveLength(1);
    expect(t.sci.getActiveResearch?.() ?? null).toBeNull();
  });

  it('keeps a legitimately active, different tech running after restore', () => {
    const t = make();
    t.sci.restore({ knowledge: 0, completed: ['fire_control'], active: { techId: 'foraging_lore', remaining: 5 }, discoveries: [], experimentRuns: [] });
    t.sci.update(1);
    expect(t.bus.count('research:completed')).toBe(0);
    t.sci.update(10);
    expect(t.bus.count('research:completed')).toBe(1);
    expect(t.sci.getCompletedTechs()).toContain('foraging_lore');
  });

  it('does not pay a discovery reward again after a save/load round trip', () => {
    const a = make();
    expect(a.sci.awardDiscovery('sleeper:sleeper_x', 'sleeper', 1.5)).toBe(true);
    const k = a.sci.getKnowledge();
    const b = make(); b.sci.restore(JSON.parse(JSON.stringify(a.sci.serialize())));
    expect(b.sci.awardDiscovery('sleeper:sleeper_x', 'sleeper', 1.5)).toBe(false);
    expect(b.sci.getKnowledge()).toBe(k);
  });

  it('does not let a first-time experiment reward repeat after a save/load round trip', () => {
    const a = make();
    for (const id of ['fire_control', 'foraging_lore', 'communal_hearth', 'record_keeping']) {
      const def = TECH_DEFS.find((x) => x.id === id)!;
      a.sci.grantKnowledge(def.knowledgeCost); for (const c of def.itemCost ?? []) a.inv.add(c.itemId, c.count);
      expect(a.sci.startResearch(id).ok).toBe(true); a.sci.update(def.researchSeconds);
    }
    a.stations.add('research_table'); a.inv.add('millet_seed', 4);
    const first = a.sci.runExperiment('germination_study');
    expect(first).toMatchObject({ ok: true, firstTime: true });
    const b = make(); b.stations.add('research_table'); b.inv.add('millet_seed', 4);
    b.sci.restore(JSON.parse(JSON.stringify(a.sci.serialize())));
    expect(b.sci.runExperiment('germination_study')).toMatchObject({ ok: true, firstTime: false });
  });
});
