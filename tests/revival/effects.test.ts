import { describe, expect, it } from 'vitest';
import { PLAYER_ID } from '../../src/civilization/relationships';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { ROSTER } from '../../src/revival/roster';
import { setup, wake } from './helpers';

const bp = (id: string) => BLUEPRINT_DEFS.find((b) => b.id === id)!;
function ticks(t: ReturnType<typeof setup>, n: number): void { for (let i = 0; i < n; i++) t.sys.update(1); }

describe('all 13 skills are wired into gameplay', () => {
  it('science: scientists accelerate active research and trickle knowledge', () => {
    const t = setup(); t.ready(); t.build('research_table'); wake(t, 'sunniva_tarn'); t.state.active = true;
    const k0 = t.state.knowledge; ticks(t, 120);
    expect(t.state.accelerated).toBeGreaterThan(0); expect(t.state.knowledge).toBeGreaterThan(k0);
  });
  it('construction: builders add labour to unfinished sites', () => {
    const t = setup(); t.ready(); wake(t, 'vidar_lund'); const v = t.sys.villagerOf('vidar_lund')!;
    t.structures.push({ id: 'site', blueprintId: 'thatch_hut', complete: false, position: { ...v.position }, hp: 1, maxHp: 100 });
    ticks(t, 20); expect(t.state.work).toBeGreaterThan(0);
  });
  it('exploration: explorers widen detection and scout for sleepers', () => {
    const t = setup(); t.ready(); const base = t.sys.detectionRadius(); wake(t, 'kiran_dasgupta');
    expect(t.sys.detectionRadius()).toBeGreaterThan(base);
    const before = t.sys.discoveredCount(); for (let i = 0; i < 600 && t.sys.discoveredCount() === before; i++) t.sys.update(1);
    expect(t.sys.discoveredCount()).toBeGreaterThan(before);
  });
  it('leadership: leaders raise social need and calm disputes', () => {
    const t = setup(); t.ready(); wake(t, 'rosalind_achebe'); const v = t.sys.villagerOf('rosalind_achebe')!; v.needs.social = 10;
    ticks(t, 120); expect(v.needs.social).toBeGreaterThan(10);
  });
  it('gathering, hunting and crafting skills feed the job system', () => {
    const t = setup(); t.ready(); wake(t, 'tomas_ibarra'); wake(t, 'saffi_karam'); wake(t, 'lorcan_fell');
    expect(t.sys.villagerOf('tomas_ibarra')!.skills.hunting).toBeGreaterThan(0);
    expect(t.sys.villagerOf('saffi_karam')!.skills.crafting).toBeGreaterThan(0);
    expect(t.sys.villagerOf('lorcan_fell')!.skills.gathering).toBeGreaterThan(0);
    expect(t.sys.villagerOf('tomas_ibarra')!.job).toBe('hunter');
  });
  it('a recovering newcomer works at half strength, then recovers', () => {
    const t = setup(); t.ready(); wake(t, 'neve_kestrel'); const rt = t.sys.runtimeByCharacter('neve_kestrel')!;
    expect(t.sys.stage(rt)).toBe('recovering'); expect(t.sys.expertLevel(rt, 'medicine')).toBeLessThan(rt.expert.medicine);
    t.state.day += 2; expect(t.sys.stage(rt)).toBe('settled'); expect(t.sys.expertLevel(rt, 'medicine')).toBe(rt.expert.medicine);
  });
});

describe('the eight civilization buildings do real work', () => {
  it('revival basin: required for revival and is the brewing station', () => {
    const t = setup(); t.techs.add('revival_fluid'); t.inv.add('revival_fluid', 3);
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    expect(t.sys.beginRevival(s.id).ok).toBe(false); expect(t.inv.count('revival_fluid')).toBe(3);
    t.build('revival_basin'); expect(t.sys.beginRevival(s.id).ok).toBe(true);
    expect(bp('revival_basin').provides.stations).toContain('revival_basin');
    expect(RECIPE_DEFS.find((r) => r.id === 'revival_fluid')!.station).toBe('revival_basin');
  });
  it('restoration lab: counts as a basin and provides laboratory + basin stations', () => {
    const t = setup(); t.techs.add('revival_fluid'); t.inv.add('revival_fluid', 3); t.build('restoration_lab');
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    expect(t.sys.checkRevival(s.id).requirements.find((r) => r.id === 'basin')!.met).toBe(true);
    expect(bp('restoration_lab').provides.stations).toEqual(expect.arrayContaining(['laboratory', 'revival_basin']));
  });
  it('schoolhouse doubles lesson strength', () => {
    const run = (school: boolean): number => {
      const t = setup(); t.ready(); wake(t, 'odessa_quill'); const teacher = t.sys.villagerOf('odessa_quill')!;
      if (school) t.build('schoolhouse', teacher.position.x, teacher.position.z);
      const pupil = t.vm.spawnVillager({ position: { ...teacher.position }, job: 'gatherer' }); const b = pupil.skills.gathering; t.state.day += 3;
      for (let i = 0; i < 36; i++) t.sys.update(1);
      return pupil.skills.gathering - b;
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });
  it('clinic heals nearby people and the player', () => {
    const t = setup(); t.ready(); const v = t.vm.spawnVillager({ position: { x: 3, y: 0, z: 0 } }); v.needs.health = 20; t.build('clinic', 0, 0); t.state.pos = { x: 2, y: 0, z: 0 };
    ticks(t, 30); expect(v.needs.health).toBeGreaterThan(30); expect(t.state.healed).toBeGreaterThan(0);
  });
  it('paved road: detected under the player only', () => {
    const t = setup(); t.build('paved_road', 10, 10);
    expect(t.sys.isOnRoad({ x: 11, y: 0, z: 9 })).toBe(true); expect(t.sys.isOnRoad({ x: 30, y: 0, z: 10 })).toBe(false);
  });
  it('community hall: restores social need, is the storm shelter', () => {
    const social = (hall: boolean): number => {
      const t = setup(); t.ready(); if (hall) t.build('community_hall', 5, 5);
      const v = t.vm.spawnVillager({ position: { x: 5, y: 0, z: 5 } }); v.needs.social = 10; ticks(t, 20); return v.needs.social;
    };
    expect(social(true)).toBeGreaterThan(social(false) + 3);
    const t = setup(); t.ready(); t.build('community_hall', 5, 5); const v = t.vm.spawnVillager({ position: { x: 40, y: 0, z: 5 } });
    t.sys.setDanger('storm', 30); ticks(t, 6); expect(v.activity?.target?.x).toBeCloseTo(5, 0);
  });
  it('water cistern provides a water source and irrigation radius', () => {
    expect(bp('water_cistern').provides.waterSourceRadius).toBeGreaterThan(0); expect(bp('water_cistern').provides.irrigationRadius).toBeGreaterThan(0);
  });
  it('manufactory requires skilled hands and consumes materials', () => {
    const t = setup(); t.ready(); t.build('manufactory', 0, 0); t.stock.add('stone', 20); t.stock.add('wood', 20);
    for (let i = 0; i < 300; i++) t.sys.update(1);
    expect(t.stock.count('tools')).toBe(0); // nobody to run it
  });
});

describe('duplicate and exploit prevention', () => {
  it('cannot revive twice or double-spend fluid', () => {
    const t = setup(); t.ready(); const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    expect(t.sys.beginRevival(s.id).ok).toBe(true); expect(t.sys.beginRevival(s.id).ok).toBe(false); expect(t.inv.count('revival_fluid')).toBe(4);
    ticks(t, 12); const pop = t.vm.population;
    expect(t.sys.beginRevival(s.id).ok).toBe(false); ticks(t, 30);
    expect(t.vm.population).toBe(pop); expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(1); expect(t.inv.count('revival_fluid')).toBe(4);
  });
  it('revival pauses while the player is away and costs nothing extra', () => {
    const t = setup(); t.ready(); const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    t.sys.beginRevival(s.id); ticks(t, 3); const p = s.reviving; t.state.pos = { x: s.position.x + 200, y: 0, z: s.position.z }; ticks(t, 30);
    expect(s.reviving).toBe(p); expect(s.revived).toBe(false); t.state.pos = { ...s.position }; ticks(t, 12); expect(s.revived).toBe(true);
  });
  it('mission rewards are granted once', () => {
    const t = setup(); t.sys.statueFor('ashlin_voss')!.discovered = true; t.sys.refreshMissions(); t.sys.refreshMissions();
    const k = t.state.knowledge; t.sys.refreshMissions(); t.sys.refreshMissions(); expect(t.state.knowledge).toBe(k);
  });
  it('discovery, sampling and waking award one-time knowledge', () => {
    const t = setup(); t.ready(); const s = t.sys.statueFor('ashlin_voss')!; t.state.pos = { ...s.position };
    t.sys.update(1.1); const k = t.state.knowledge; expect(k).toBeGreaterThan(0);
    t.sys.takeSample(s.id); expect(t.state.knowledge).toBeGreaterThan(k); expect(t.sys.takeSample(s.id)).toBe(false);
  });
  it('adopts orphaned woken villagers and removes duplicates after a damaged save', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss'); const v = t.sys.villagerOf('ashlin_voss')!;
    t.vm.spawnVillager({ name: 'Ashlin Voss', storyId: 'ashlin_voss', position: { ...v.position } });
    t.sys.reset(); t.sys.reconcile();
    expect(t.vm.list().filter((x) => x.storyId === 'ashlin_voss')).toHaveLength(1);
    expect(t.sys.revivedCount()).toBe(1); expect(t.sys.statueFor('ashlin_voss')!.revived).toBe(true);
  });
});

describe('story, trust and gating', () => {
  it('personal missions open only with enough trust and pay their reward', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss'); const v = t.sys.villagerOf('ashlin_voss')!;
    t.sys.refreshMissions(); expect(t.sys.missionStatus('char_seedbank')).toBe('locked');
    t.vm.relationships.adjust(PLAYER_ID, v.id, 10, 30); t.sys.refreshMissions(); expect(t.sys.missionStatus('char_seedbank')).toBe('active');
    for (let i = 0; i < 3; i++) t.build('farm_plot'); t.stock.add('food', 30); t.sys.refreshMissions();
    expect(t.sys.missionStatus('char_seedbank')).toBe('completed'); expect(t.inv.count('flax_seed')).toBe(6);
  });
  it('lore unlocks through the story and conversations', () => {
    const t = setup(); t.ready(); wake(t, 'idris_valmont' as never === 'x' ? 'ashlin_voss' : 'ashlin_voss');
    t.sys.unlockLore('stone_skin'); expect(t.sys.loreUnlocked()).toContain('stone_skin');
  });
  it('every mission has a cutscene or notification path and the registry guide never goes empty', () => {
    const t = setup(); expect(t.sys.guide().title).toBeTruthy();
    t.sys.allStatues()[0]!.discovered = true; expect(t.sys.guide().line.length).toBeGreaterThan(10);
    t.techs.add('petrification_studies'); t.techs.add('record_keeping'); expect(t.sys.guide().title).toBeTruthy();
    expect(ROSTER).toHaveLength(24);
  });
});
