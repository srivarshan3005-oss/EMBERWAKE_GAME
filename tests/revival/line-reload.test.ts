import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../../src/revival/missions';
import type { Facts, MissionObjective } from '../../src/revival/types';
import { setup, wake } from './helpers';

/** The 12 main revival missions, with a save and reload into a fresh world at every stage.
 *  Real state: discovery flags, beginRevival, techs, structures, stock. INJECTED: every other objective kind
 *  (metrics, tier, job, regions, sample, experiment, talk, condition revives). Reachability of those is not tested here. */
type World = ReturnType<typeof setup>;
type Patch = (f: Facts) => void;

function inject(t: World, patches: Patch[]): void {
  const sys = t.sys as unknown as { facts: () => Facts };
  const real = sys.facts.bind(t.sys);
  sys.facts = () => { const f = real(); for (const p of patches) p(f); return f; };
}

function reload(t: World, patches: Patch[]): World {
  const next = setup();
  next.inv.m = new Map(t.inv.m); next.stock.m = new Map(t.stock.m);
  for (const id of t.techs) next.techs.add(id);
  next.structures.push(...structuredClone(t.structures));
  next.state.day = t.state.day;
  next.vm.deserialize(JSON.parse(JSON.stringify(t.vm.serialize())));
  next.sys.deserialize(JSON.parse(JSON.stringify(t.sys.serialize())));
  inject(next, patches);
  for (const m of MISSIONS) expect(next.sys.missionStatus(m.id), m.id).toBe(t.sys.missionStatus(m.id));
  expect(next.sys.revivedCount()).toBe(t.sys.revivedCount());
  expect(next.vm.population).toBe(t.vm.population);
  return next;
}

function satisfy(t: World, o: MissionObjective, patches: Patch[]): void {
  if (o.kind === 'tech') t.techs.add(o.techId);
  else if (o.kind === 'build') for (let i = 0; i < o.count; i++) t.build(o.blueprintId, i * 8, 40);
  else if (o.kind === 'discover' && !o.region && !o.characterId) for (const s of t.sys.allStatues().slice(0, o.count)) s.discovered = true;
  else if (o.kind === 'revive' && !o.condition) {
    t.ready();
    for (const s of t.sys.allStatues()) { if (t.sys.revivedCount() >= o.count) break; if (!s.revived) wake(t, s.characterId); }
  } else patches.push((f) => {
    if (o.kind === 'metric') f.metrics[o.metric as keyof Facts['metrics']] = o.value;
    else if (o.kind === 'tier') f.tier = Math.max(f.tier, o.tier);
    else if (o.kind === 'job') f.jobs.set(o.job, o.count);
    else if (o.kind === 'regions') f.regionsVisited = o.count;
    else if (o.kind === 'discover' && o.region) f.discoveredByRegion.set(o.region, o.count);
    else if (o.kind === 'revive' && o.condition) f.revivedConditions.set(o.condition, o.count);
    else if (o.kind === 'population') f.population = Math.max(f.population, o.count);
    else if (o.kind === 'sample') f.samples = o.count;
    else if (o.kind === 'experiment') f.experiments = new Set([...f.experiments, o.experimentId]);
    else if (o.kind === 'talk') f.talked = new Set([...f.talked, o.characterId]);
    else throw new Error(`unhandled objective ${o.kind}`);
  });
}

describe('revival line with a save and reload at every stage', () => {
  it('completes all 12 main missions in order', () => {
    const main = MISSIONS.filter((m) => m.category === 'main');
    expect(main).toHaveLength(12);
    const patches: Patch[] = [];
    let t = setup(); inject(t, patches);
    t.sys.update(2.1);
    for (const m of main) {
      t = reload(t, patches);
      expect(['active', 'completed'], `${m.id} offered`).toContain(t.sys.missionStatus(m.id));
      for (const o of m.objectives) satisfy(t, o, patches);
      t.sys.update(2.1);
      expect(t.sys.missionStatus(m.id), m.id).toBe('completed');
      t = reload(t, patches);
      const knowledge = t.state.knowledge;
      t.sys.refreshMissions();
      expect(t.sys.missionStatus(m.id)).toBe('completed');
      if (m.id === 'main_long_waking') expect(t.state.knowledge, 'no reward twice').toBe(knowledge);
    }
  });
});
