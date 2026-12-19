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
import { completedWithoutPrereqs } from '../../src/gameplay/science/prereqAudit';
import type { StationId } from '../../src/gameplay/contracts/types';
import { AGE_DEFS, ageOfTech, validateAges } from '../../src/science/ages';
import { auditTechTree } from '../../src/science/audit';
import { TestBus } from '../helpers/testPorts';

function make() {
  const items = new ItemRegistry(ITEM_DEFS);
  const inv = new Inventory('p', 400, items);
  const bus = new TestBus();
  const everyStation = new Set<StationId>(['research_table', 'campfire', 'workbench', 'forge', 'kiln', 'laboratory', 'furnace'] as StationId[]);
  const sci = new ScienceSystem(TECH_DEFS, EXPERIMENT_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS, inv, () => true, bus);
  return { inv, bus, sci, everyStation };
}

describe('technology tree audit (all 102 technologies)', () => {
  it('has the expected number of technologies', () => { expect(TECH_DEFS).toHaveLength(102); });
  it('has no missing prerequisites, self-references, duplicates, cycles or age-less techs', () => { expect(auditTechTree(TECH_DEFS)).toEqual([]); });
  it('assigns every technology to exactly one age', () => {
    expect(validateAges(TECH_DEFS)).toEqual([]);
    const seen = new Map<string, string>();
    for (const a of AGE_DEFS) for (const t of a.techs) { expect(seen.has(t), `${t} in two ages`).toBe(false); seen.set(t, a.id); }
    expect(seen.size).toBe(TECH_DEFS.length);
  });
  /** Documented legacy exceptions: optional (non-core) techs that sit in an earlier age bucket but need a later-age tech. Not changed, because moving them would reshuffle the tree for existing players. */
  const KNOWN_CROSS_AGE = [
    'cartography<-optics', 'horticulture<-scientific_method', 'irrigation<-metal_age', 'precision_measurement<-optics', 'rail_network<-industrial_age', 'rail_network<-steam_power',
    'restoration_mastery<-electronics', 'scientific_method<-mechanical_principles', 'scientific_revolution<-medicine', 'solar_energy<-optics',
  ];
  it('allows no new dependency from an earlier age onto a later one beyond the documented legacy exceptions', () => {
    const found: string[] = [];
    for (const t of TECH_DEFS) for (const p of t.prereqs) if (ageOfTech(p)!.index > ageOfTech(t.id)!.index) found.push(`${t.id}<-${p}`);
    expect(found.sort()).toEqual([...KNOWN_CROSS_AGE].sort());
  });
  it('never lets a core technology (the ones that complete an age) depend on a later age', () => {
    const core = new Set(AGE_DEFS.flatMap((a) => a.core));
    for (const t of TECH_DEFS) if (core.has(t.id)) for (const p of t.prereqs) expect(ageOfTech(p)!.index, `${t.id} <- ${p}`).toBeLessThanOrEqual(ageOfTech(t.id)!.index);
  });
  it('detects broken trees (the audit is not vacuous)', () => {
    const base = TECH_DEFS[0]!;
    expect(auditTechTree([{ ...base, id: 'x', prereqs: ['y'] }, { ...base, id: 'y', prereqs: ['x'] }]).join()).toContain('cycle');
    expect(auditTechTree([{ ...base, id: 'z', prereqs: ['ghost'] }]).join()).toContain('missing prerequisite');
  });
  it('only costs items and stations that exist', () => {
    const items = new Set(ITEM_DEFS.map((i) => i.id));
    for (const t of TECH_DEFS) { for (const c of t.itemCost ?? []) expect(items.has(c.itemId), `${t.id} needs unknown item ${c.itemId}`).toBe(true); expect(t.researchSeconds).toBeGreaterThan(0); expect(t.knowledgeCost).toBeGreaterThanOrEqual(0); }
  });
  it('can be researched end to end: a full simulated playthrough completes all 102 with no deadlock', () => {
    const t = make();
    let guard = 0, progress = true;
    while (progress && guard++ < 500) {
      progress = false;
      for (const tech of TECH_DEFS) {
        if (t.sci.isResearched(tech.id)) continue;
        t.sci.grantKnowledge(tech.knowledgeCost + 1);
        for (const c of tech.itemCost ?? []) t.inv.add(c.itemId, c.count);
        const r = t.sci.startResearch(tech.id);
        if (r.ok) { t.sci.update(tech.researchSeconds + 1); progress = true; }
      }
    }
    const left = TECH_DEFS.filter((x) => !t.sci.isResearched(x.id)).map((x) => x.id);
    expect(left).toEqual([]);
    expect(t.sci.getCompletedTechs()).toHaveLength(102);
  });
  it('emits exactly one completion event per technology in that playthrough', () => {
    const t = make(); let done = 0, guard = 0, progress = true;
    while (progress && guard++ < 500) { progress = false; for (const tech of TECH_DEFS) { if (t.sci.isResearched(tech.id)) continue; t.sci.grantKnowledge(tech.knowledgeCost + 1); for (const c of tech.itemCost ?? []) t.inv.add(c.itemId, c.count); if (t.sci.startResearch(tech.id).ok) { t.sci.update(tech.researchSeconds + 1); done++; progress = true; } } }
    expect(t.bus.count('research:completed')).toBe(done);
    expect(done).toBe(102);
  });
});

describe('experiments', () => {
  it('have unique ids, rewards, and gating techs that exist', () => {
    const ids = new Set<string>(); const techs = new Set(TECH_DEFS.map((x) => x.id));
    for (const e of EXPERIMENT_DEFS) { expect(ids.has(e.id)).toBe(false); ids.add(e.id); expect(e.knowledge).toBeGreaterThan(0); if (e.requiredTech) expect(techs.has(e.requiredTech), `${e.id} -> ${e.requiredTech}`).toBe(true); }
  });
});

describe('legacy saves', () => {
  it('reports but never removes completed techs whose prerequisites were added later', () => {
    const withPrereq = TECH_DEFS.find((x) => x.prereqs.length > 0)!;
    const t = make(); const warnings: string[] = [];
    t.sci.restore({ knowledge: 12, completed: [withPrereq.id], active: null, discoveries: [], experimentRuns: [] }, warnings);
    expect(t.sci.getCompletedTechs()).toEqual([withPrereq.id]);
    expect(t.sci.getKnowledge()).toBe(12);
    expect(warnings.some((w) => w.includes(withPrereq.id) && w.includes('prerequisites'))).toBe(true);
    expect(completedWithoutPrereqs(new Set([withPrereq.id]), TECH_DEFS)[0]?.techId).toBe(withPrereq.id);
    expect(completedWithoutPrereqs(new Set(), TECH_DEFS)).toEqual([]);
  });
  it('keeps all research history when the in-progress technology no longer exists', () => {
    const t = make(); const warnings: string[] = [];
    t.sci.restore({ knowledge: 30, completed: ['fire_control'], active: { techId: 'removed_in_a_later_release', remaining: 9 }, discoveries: ['study:wood'], experimentRuns: [['germination_study', 2]] }, warnings);
    expect(t.sci.getCompletedTechs()).toEqual(['fire_control']); expect(t.sci.getKnowledge()).toBe(30); expect(t.sci.getExperimentRuns('germination_study')).toBe(2);
    expect(t.sci.getActiveResearch()).toBeNull(); expect(warnings.join()).toContain('unknown tech');
  });
  it('still rejects genuinely corrupt data rather than guessing', () => {
    const t = make();
    expect(() => t.sci.restore({ knowledge: -5, completed: [], active: null, discoveries: [], experimentRuns: [] })).toThrow();
    expect(() => t.sci.restore('garbage')).toThrow();
  });
});
