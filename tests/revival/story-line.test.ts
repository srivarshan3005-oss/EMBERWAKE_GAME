import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../../src/revival/missions';

type MissionObjective = (typeof MISSIONS)[number]['objectives'][number];
import { setup } from './helpers';

/**
 * The 12-mission revival line with a save and reload at every stage. Objective FACTS are set from code (nothing is played);
 * unlocking, completion, rewards and save/load are the real RevivalSystem.
 */
const MAIN = MISSIONS.filter((m) => m.category === 'main');

/** A facts object that satisfies exactly the given objectives. */
function factsFor(objectives: readonly MissionObjective[]): unknown {
  const f = {
    discovered: new Set<string>(), discoveredByRegion: new Map<string, number>(), regionsVisited: 0, revived: new Set<string>(),
    revivedConditions: new Map<string, number>(), population: 0, techs: new Set<string>(), builds: new Map<string, number>(),
    metrics: {} as Record<string, number>, stock: () => 0, talked: new Set<string>(), samples: 0, experiments: new Set<string>(),
    events: new Map<string, number>(), tier: 0, jobs: new Map<string, number>(), friends: 0,
  };
  const fill = (set: Set<string>, n: number) => { for (let i = set.size; i < n; i++) set.add(`any_${i}`); };
  for (const o of objectives) {
    if (o.kind === 'discover') { if (o.characterId) f.discovered.add(o.characterId); else if (o.region) f.discoveredByRegion.set(o.region, o.count); else fill(f.discovered, o.count); }
    else if (o.kind === 'regions') f.regionsVisited = o.count;
    else if (o.kind === 'revive') { if (o.characterId) f.revived.add(o.characterId); else if (o.condition) f.revivedConditions.set(o.condition, o.count); else fill(f.revived, o.count); }
    else if (o.kind === 'population') f.population = o.count;
    else if (o.kind === 'tech') f.techs.add(o.techId);
    else if (o.kind === 'build') f.builds.set(o.blueprintId, o.count);
    else if (o.kind === 'metric') f.metrics[o.metric] = o.value;
    else if (o.kind === 'talk') f.talked.add(o.characterId);
    else if (o.kind === 'sample') f.samples = o.count;
    else if (o.kind === 'experiment') f.experiments.add(o.experimentId);
    else if (o.kind === 'tier') f.tier = o.tier;
    else if (o.kind === 'job') f.jobs.set(o.job, o.count);
    else throw new Error(`unhandled objective ${(o as { kind: string }).kind}`);
  }
  return f;
}

describe('revival story line with save and reload at every stage', () => {
  it('completes all 12 missions in order to the ending, one at a time, never losing progress or repeating a scene', () => {
    expect(MAIN).toHaveLength(12);
    let t = setup();
    const completed: string[] = [];
    const scenes: string[] = [];
    let endings = 0;
    const set = (facts: unknown) => { (t.sys as unknown as { facts: () => unknown }).facts = () => facts; };
    const reload = () => {
      const saved = JSON.parse(JSON.stringify(t.sys.serialize()));
      const next = setup();
      next.sys.deserialize(saved);
      t = next;
      for (const m of MAIN) expect(t.sys.missionStatus(m.id) === 'completed', `${m.id} after reload`).toBe(completed.includes(m.id));
    };
    const drain = () => { for (let c = t.sys.peekCutscene(); c; c = t.sys.peekCutscene()) { scenes.push(c.id); t.sys.finishCutscene(c.id); } };
    for (let stage = 0; stage < 20 && completed.length < MAIN.length; stage++) {
      set(factsFor([])); t.sys.refreshMissions(); // offer whatever is unlocked
      const next = MAIN.find((m) => t.sys.missionStatus(m.id) === 'active');
      expect(next, `an active mission after ${completed.join(',')}`).toBeDefined();
      reload(); // while active, with its opening scene still queued
      set(factsFor(next!.objectives)); t.sys.refreshMissions();
      endings += t.state.emitted.filter((e) => e === 'story:ending').length;
      t.state.emitted.length = 0;
      for (const m of MAIN) if (t.sys.missionStatus(m.id) === 'completed' && !completed.includes(m.id)) completed.push(m.id);
      reload(); // just completed
      drain();
    }
    expect(completed).toHaveLength(12);
    expect(completed.at(-1)).toBe('main_long_waking');
    expect(endings).toBe(1);
    expect(new Set(scenes).size).toBe(scenes.length);
    set(factsFor([])); t.sys.refreshMissions(); drain();
    expect(new Set(scenes).size).toBe(scenes.length);
  });
});
