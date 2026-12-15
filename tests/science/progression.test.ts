import { describe, expect, it } from 'vitest';
import { rig } from './rig';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { CROP_DEFS } from '../../src/gameplay/data/crops';
import { RESOURCE_NODE_DEFS } from '../../src/gameplay/data/nodes';
import { COMPOUND_DEFS } from '../../src/science/lab';
import type { StationId } from '../../src/gameplay/contracts/types';

/**
 * A fresh-save playthrough. Raw materials (resource-node yields, crop produce, hunted meat) stand in for gathering, which has
 * its own tests; everything else is genuinely made: intermediates go through the real crafting queue at real, built, lit
 * stations; structures are placed with real costs; technologies are researched through start/update/complete.
 */
function playthrough() {
  const t = rig(21, 900);
  const g = t.g;
  const raw = new Set<string>(['raw_meat', 'hide']);
  for (const n of RESOURCE_NODE_DEFS) for (const y of n.yields) raw.add(y.itemId);
  for (const c of CROP_DEFS) for (const y of c.produce) raw.add(y.itemId);
  const stations = new Map<StationId, { id: string; x: number; z: number }>();
  const generators: string[] = [];
  let slot = 0;
  const log: string[] = [];
  const feed = (): void => { g.vitals.applyConsumable({ hunger: 100, thirst: 100, health: 100 }); };

  const near = (st: StationId): void => { const s = stations.get(st); if (s) t.player.moveTo(s.x + 2, s.z); };
  const powerUp = (): void => { for (const id of generators) topUp(id); t.hub.update(1); t.hub.update(1); };
  const topUp = (id: string): void => { const s = g.construction.getStructure(id); const bp = s && g.construction.getBlueprint(s.blueprintId); if (s && bp?.provides.fuelCapacity) s.fuelSeconds = bp.provides.fuelCapacity; };

  function obtain(item: string, n: number, stack: string[] = []): void {
    while (g.inventory.count(item) < n) {
      const missing = n - g.inventory.count(item);
      if (raw.has(item)) { g.inventory.add(item, missing); return; }
      if (stack.includes(item)) throw new Error(`cycle: ${[...stack, item].join(' > ')}`);
      const candidates = RECIPE_DEFS.filter((r) => r.outputs.some((o) => o.itemId === item) && g.science.isRecipeUnlocked(r.id) || (RECIPE_DEFS.some((r) => r.outputs.some((o) => o.itemId === item) && r.requiredDiscovery)));
      let done = false;
      for (const r of candidates.filter((x) => x.outputs.some((o) => o.itemId === item))) {
        try {
          if (r.requiredDiscovery && !g.science.isRecipeUnlocked(r.id)) discover(r.requiredDiscovery, [...stack, item]);
          if (!g.science.isRecipeUnlocked(r.id)) continue;
          craft(r.id, Math.ceil(missing / (r.outputs.find((o) => o.itemId === item)?.count ?? 1)), [...stack, item]);
          done = true; break;
        } catch (e) { log.push(`recipe ${r.id} unavailable for ${item}: ${(e as Error).message}`); }
      }
      if (!done) throw new Error(`cannot obtain ${item}`);
    }
  }

  /** Obtains several items at once; making one ingredient may consume another, so repeat until all are held together. */
  function obtainAll(specs: readonly { itemId: string; count: number }[], stack: string[] = []): void {
    for (let pass = 0; pass < 10; pass++) {
      for (const sp of specs) obtain(sp.itemId, sp.count, stack);
      if (specs.every((sp) => g.inventory.count(sp.itemId) >= sp.count)) return;
    }
    throw new Error(`could not hold ${specs.map((x) => `${x.itemId}×${x.count}`).join(', ')} together`);
  }

  function discover(id: string, stack: string[]): void {
    const c = COMPOUND_DEFS.find((x) => x.id === id);
    if (!c) throw new Error(`unknown discovery ${id}`);
    for (const i of c.inputs) obtain(i, 1, stack);
    const r = t.hub.combine(c.inputs);
    if (!r.ok) throw new Error(`combine failed ${r.reason}`);
  }

  function ensureStation(st: StationId, stack: string[]): void {
    if (st === 'hand' || g.settlement.hasStation(st)) { if (st !== 'hand') { const s = stations.get(st); if (s) topUp(s.id); powerUp(); near(st); } return; }
    const bp = BLUEPRINT_DEFS.find((b) => b.provides.stations?.includes(st) && g.science.isBlueprintUnlocked(b.id) && !b.provides.power?.use);
    const any = bp ?? BLUEPRINT_DEFS.find((b) => b.provides.stations?.includes(st) && g.science.isBlueprintUnlocked(b.id));
    if (!any) throw new Error(`no unlocked blueprint for station ${st}`);
    const id = construct(any.id, stack);
    const pos = g.construction.getStructure(id)!.position;
    stations.set(st, { id, x: pos.x, z: pos.z });
    if (any.provides.power?.use) generators.push(construct('generator_shed', stack, { x: pos.x + 7, z: pos.z })); // a real generator within wire reach
    topUp(id); powerUp(); near(st);
  }

  function construct(bpId: string, stack: string[], at?: { x: number; z: number }): string {
    const bp = g.construction.getBlueprint(bpId)!;
    obtainAll(bp.cost, stack);
    const x = at?.x ?? (slot % 12) * 24 + 40, z = at?.z ?? Math.floor(slot / 12) * 24 + 40; if (!at) slot++;
    const before = new Map(bp.cost.map((c) => [c.itemId, g.inventory.count(c.itemId)]));
    const r = g.construction.place(bpId, x, z, 0, g.inventory);
    if (!r.ok) throw new Error(`place ${bpId}: ${r.reason}`);
    for (const c of bp.cost) expect(before.get(c.itemId)! - g.inventory.count(c.itemId)).toBe(c.count); // exact cost, nothing lost or duplicated
    g.construction.addWork(r.structure.id, 99999);
    expect(g.construction.getStructure(r.structure.id)!.complete).toBe(true);
    return r.structure.id;
  }

  function craft(recipeId: string, times: number, stack: string[]): void {
    const r = RECIPE_DEFS.find((x) => x.id === recipeId)!;
    for (let k = 0; k < times; k++) {
      ensureStation(r.station, stack);
      obtainAll(r.inputs, stack);
      ensureStation(r.station, stack); // obtaining may have moved the player
      const watch = new Set([...r.inputs.map((i) => i.itemId), ...r.outputs.map((o) => o.itemId)]);
      const before = new Map([...watch].map((i) => [i, g.inventory.count(i)]));
      const q = g.crafting.enqueue(recipeId);
      if (!q.ok) throw new Error(`enqueue ${recipeId}: ${q.reason}`);
      for (let i = 0; i < 4000 && g.crafting.getQueue().length; i++) { g.update(1); powerUp(); feed(); const s = stations.get(r.station); if (s) topUp(s.id); }
      g.crafting.claimPending();
      for (const i of watch) {
        const net = (r.outputs.find((o) => o.itemId === i)?.count ?? 0) - (r.inputs.find((x) => x.itemId === i)?.count ?? 0);
        expect(g.inventory.count(i) - (before.get(i) as number)).toBe(net); // exact consumption and output
      }
    }
  }

  function research(techId: string): boolean {
    const def = TECH_DEFS.find((x) => x.id === techId)!;
    const check = g.science.canResearch(techId);
    if (!check.ok && (check.reason === 'missing_prereqs' || check.reason === 'era_locked' || check.reason === 'already_researched' || check.reason === 'already_researching')) return false;
    if (def.requiresStation) { try { ensureStation(def.requiresStation, []); } catch { return false; } }
    obtainAll(def.itemCost ?? []);
    if (g.science.getKnowledge() < def.knowledgeCost) g.science.grantKnowledge((def.knowledgeCost - g.science.getKnowledge()) / g.science.knowledgeMultiplier + 0.01);
    if (def.requiresStation) near(def.requiresStation);
    const r = g.science.startResearch(techId);
    if (!r.ok) throw new Error(`start ${techId}: ${r.reason}`);
    for (let i = 0; i < 3000 && g.science.getActiveResearch(); i++) { g.update(1); powerUp(); feed(); const s = def.requiresStation ? stations.get(def.requiresStation) : undefined; if (s) topUp(s.id); }
    return g.science.isResearched(techId);
  }

  return { t, g, obtain, construct, craft, research, ensureStation, log, stations };
}

describe('fresh-save progression from Stone Age to Restoration of Civilization', () => {
  it('researches all technologies, makes every recipe and builds every structure with exact costs', () => {
    const p = playthrough();
    const { g, t } = p;
    expect(g.science.getCompletedTechs()).toHaveLength(0);
    expect(t.hub.getFocusAge()?.id).toBe('stone_age');
    let rounds = 0;
    while (g.science.getCompletedTechs().length < TECH_DEFS.length && rounds++ < 60) {
      let progressed = false;
      for (const def of TECH_DEFS) { try { if (!g.science.isResearched(def.id) && p.research(def.id)) progressed = true; } catch (e) { throw new Error(`${(e as Error).message} | ${p.log.slice(-6).join(' ; ')}`, { cause: e }); } }
      if (!progressed) break;
    }
    const stuck = TECH_DEFS.filter((x) => !g.science.isResearched(x.id)).map((x) => `${x.id}(${JSON.stringify(g.science.canResearch(x.id))})`);
    expect(stuck).toEqual([]);
    expect(g.science.getCompletedTechs()).toHaveLength(TECH_DEFS.length);
    expect(t.hub.completedAgeIds().size).toBe(15);
    expect(t.hub.getFocusAge()).toBeNull();
    expect(g.science.getCurrentEra()).toBe('industrial');

    // Every recipe can be produced with exact consumption/output; every blueprint can be built with its exact cost.
    for (const r of RECIPE_DEFS) { if (r.requiredDiscovery && !g.science.isRecipeUnlocked(r.id)) p.obtain(r.outputs[0]!.itemId, 1); else p.craft(r.id, 1, []); }
    for (const b of BLUEPRINT_DEFS) { if (b.id === 'campfire' || b.id === 'lean_to') continue; p.construct(b.id, []); }
    expect(t.hub.log.list('research').length).toBeGreaterThanOrEqual(TECH_DEFS.length);
    expect(t.hub.log.list('age')).toHaveLength(15);
    expect(g.construction.getAll().some((s) => s.blueprintId === 'dawn_beacon' && s.complete)).toBe(true);
  });
});
