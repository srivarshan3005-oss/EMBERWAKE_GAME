import { describe, expect, it } from 'vitest';
import { PLAYER_ID } from '../../src/civilization/relationships';
import { ROSTER } from '../../src/revival/roster';
import { MISSIONS } from '../../src/revival/missions';
import { computeCivReport } from '../../src/revival/civ';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { validateTechTree } from '../../src/gameplay/science/science';
import { CROP_DEFS } from '../../src/gameplay/data/crops';

import { setup, wake } from './helpers';

describe('data integrity', () => {
  it('keeps the tech tree valid with the revival branch', () => { expect(validateTechTree(TECH_DEFS, RECIPE_DEFS, BLUEPRINT_DEFS, CROP_DEFS)).toEqual([]); });
  it('every roster/mission reference exists', () => {
    const items = new Set(ITEM_DEFS.map((i) => i.id)); const bps = new Set(BLUEPRINT_DEFS.map((b) => b.id));
    for (const c of ROSTER) for (const g of c.equipment) expect(items.has(g.itemId) || ['flatbread', 'dried_meat'].includes(g.itemId), g.itemId).toBe(true);
    for (const m of MISSIONS) for (const o of m.objectives) if (o.kind === 'build') expect(bps.has(o.blueprintId), o.blueprintId).toBe(true);
    for (const m of MISSIONS) for (const r of m.requires) expect(MISSIONS.some((x) => x.id === r), r).toBe(true);
  });
  it('has 24 unique original characters with varied skills', () => {
    expect(new Set(ROSTER.map((c) => c.id)).size).toBe(24);
    expect(new Set(ROSTER.map((c) => Object.keys(c.skills).sort().join())).size).toBeGreaterThan(15);
  });
});

describe('petrified humans', () => {
  it('places every sleeper deterministically, three near the start', () => {
    const a = setup(), b = setup();
    expect(a.sys.allStatues()).toHaveLength(24);
    expect(a.sys.allStatues().map((s) => s.position)).toEqual(b.sys.allStatues().map((s) => s.position));
    const near = a.sys.allStatues().filter((s) => Math.hypot(s.position.x, s.position.z) < 140);
    expect(near.length).toBeGreaterThanOrEqual(3);
  });
  it('discovers sleepers by proximity only', () => {
    const t = setup(); const s = t.sys.allStatues()[0]!;
    expect(s.discovered).toBe(false);
    t.state.pos = { x: s.position.x + 5, y: 0, z: s.position.z };
    t.sys.update(1.1);
    expect(t.sys.getStatue(s.id)!.discovered).toBe(true);
  });
});

describe('revival', () => {
  it('blocks revival until science, building, fluid and proximity are in place', () => {
    const t = setup(); const s = t.sys.allStatues()[0]!; s.discovered = true;
    const first = t.sys.beginRevival(s.id);
    expect(first.ok).toBe(false);
    t.ready(); t.state.pos = { ...s.position };
    expect(t.sys.checkRevival(s.id).eligible).toBe(true);
  });
  it('creates a living, persistent NPC with skills and relationships', () => {
    const t = setup(); t.ready(); const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    expect(t.sys.beginRevival(s.id).ok).toBe(true);
    expect(t.inv.count('revival_fluid')).toBe(4);
    for (let i = 0; i < 12; i++) t.sys.update(1);
    expect(s.revived).toBe(true);
    const v = t.sys.villagerOf('ashlin_voss')!;
    expect(v.name).toBe('Ashlin Voss'); expect(v.job).toBe('farmer'); expect(v.storyId).toBe('ashlin_voss');
    expect(v.skills.farming).toBeGreaterThan(0);
    expect(t.vm.relationships.get(PLAYER_ID, v.id).trust).toBeGreaterThan(0);
    // round trip
    const saved = JSON.parse(JSON.stringify(t.sys.serialize()));
    t.sys.reset(); expect(t.sys.revivedCount()).toBe(0);
    t.sys.deserialize(saved);
    expect(t.sys.revivedCount()).toBe(1); expect(t.sys.runtimeOf(v.id)?.characterId).toBe('ashlin_voss');
    expect(t.sys.allStatues().find((x) => x.id === s.id)!.revived).toBe(true);
  });
  it('requires refined fluid, a skilled medic and mending for the worst conditions', () => {
    const t = setup(); t.ready(); const s = t.sys.statueFor('idris_valmont')!; s.discovered = true; t.state.pos = { ...s.position };
    const ids = t.sys.checkRevival(s.id).requirements.filter((r) => !r.met).map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(['refined', 'medic', 'mended']));
    expect(t.sys.canMend(s.id)).toBe(false);
  });
  it('reconciles records when a villager is missing after load', () => {
    const t = setup(); t.ready(); const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    t.sys.beginRevival(s.id); for (let i = 0; i < 12; i++) t.sys.update(1);
    t.vm.removeVillager(t.sys.villagerOf('ashlin_voss')!.id); t.sys.reconcile();
    expect(t.sys.revivedCount()).toBe(0); expect(s.revived).toBe(false);
  });
});

describe('skills influence gameplay', () => {
  it('medics heal the player and nearby people', () => {
    const t = setup(); t.ready(); wake(t, 'neve_kestrel');
    const v = t.sys.villagerOf('neve_kestrel')!; t.state.pos = { ...v.position }; v.needs.health = 30;
    for (let i = 0; i < 40; i++) t.sys.update(1);
    expect(t.state.healed).toBeGreaterThan(0);
  });
  it('cooks turn raw food into cooked meals', () => {
    const t = setup(); t.ready(); wake(t, 'ysolde_marrow'); t.stock.add('raw_meat', 6);
    for (let i = 0; i < 80; i++) t.sys.update(1);
    expect(t.stock.count('cooked_meat')).toBeGreaterThan(0);
  });
  it('farmers add bonus harvest yield', () => {
    const t = setup(); t.ready(); wake(t, 'emeka_obi');
    t.sys.onCropHarvested([{ itemId: 'millet', count: 40 }]);
    expect(t.stock.count('millet')).toBeGreaterThan(0);
  });
  it('teachers train pupils and count lessons', () => {
    const t = setup(); t.ready(); wake(t, 'odessa_quill');
    const pupil = t.vm.spawnVillager({ position: { ...t.sys.villagerOf('odessa_quill')!.position }, job: 'gatherer' });
    const before = pupil.skills.gathering;
    for (let i = 0; i < 40; i++) t.sys.update(1);
    expect(pupil.skills.gathering).toBeGreaterThan(before); expect(t.sys.eventCount('revival:lesson')).toBeGreaterThan(0);
  });
  it('manufactories produce tools with skilled crews', () => {
    const t = setup(); t.ready(); wake(t, 'marek_dunmore'); t.build('manufactory', t.sys.villagerOf('marek_dunmore')!.position.x, t.sys.villagerOf('marek_dunmore')!.position.z);
    t.stock.add('stone', 100); t.stock.add('wood', 100);
    for (let i = 0; i < 400; i++) t.sys.update(1);
    expect(t.stock.count('tools')).toBeGreaterThan(0);
  });
  it('engineers repair damaged structures', () => {
    const t = setup(); t.ready(); wake(t, 'ilvane_rook'); const v = t.sys.villagerOf('ilvane_rook')!; t.build('thatch_hut', v.position.x, v.position.z);
    const hut = t.structures[t.structures.length - 1]!; const before = hut.hp;
    for (let i = 0; i < 20; i++) t.sys.update(1);
    expect(hut.hp).toBeGreaterThan(before);
  });
  it('workers gain expert skill levels over time', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss');
    const rt = t.sys.runtimeByCharacter('ashlin_voss')!; const v = t.sys.villagerOf('ashlin_voss')!;
    const start = rt.expertXp.agriculture;
    v.activity = { type: 'work', target: null, duration: 1e9, elapsed: 0 };
    for (let i = 0; i < 60; i++) { v.activity = { type: 'work', target: null, duration: 1e9, elapsed: 0 }; t.sys.update(1); }
    expect(rt.expertXp.agriculture).toBeGreaterThan(start);
  });
});

describe('civilization and story', () => {
  it('scores civilization and tiers from real inputs', () => {
    const small = computeCivReport({ population: 0, housingCapacity: 0, foodStock: 0, avgHealth: 0, avgSocial: 0, avgAffinity: 0, openConflicts: 0, built: new Map(), people: [], techCount: 0, techTotal: 70, outposts: 0, revived: 0, totalSleepers: 24 });
    const big = computeCivReport({ population: 15, housingCapacity: 20, foodStock: 200, avgHealth: 90, avgSocial: 80, avgAffinity: 40, openConflicts: 0, built: new Map([['clinic', 1], ['schoolhouse', 1], ['well', 2], ['community_hall', 1], ['forge', 1], ['kiln', 1], ['watchtower', 2], ['paved_road', 4], ['farm_plot', 4]]), people: [], techCount: 30, techTotal: 70, outposts: 0, revived: 12, totalSleepers: 24 });
    expect(big.index).toBeGreaterThan(small.index); expect(big.tier).toBeGreaterThanOrEqual(3);
  });
  it('advances missions from real state and pays rewards', () => {
    const t = setup(); t.ready();
    t.sys.refreshMissions(); expect(t.sys.missionStatus('main_sleepers')).toBe('active');
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.sys.refreshMissions();
    expect(t.sys.missionStatus('main_sleepers')).toBe('completed'); expect(t.sys.loreUnlocked()).toContain('the_stilling'); expect(t.state.knowledge).toBeGreaterThan(0);
    expect(t.sys.missionStatus('main_stone_skin')).toBe('active');
  });
  it('talking builds trust, shares knowledge once and gates personal missions', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss');
    expect(t.sys.talk('ashlin_voss', 'knowledge').note).toMatch(/trust/i);
    for (let i = 0; i < 3; i++) t.sys.talk('ashlin_voss', 'chat');
    t.vm.relationships.adjust(PLAYER_ID, t.sys.villagerOf('ashlin_voss')!.id, 20, 20);
    const k0 = t.state.knowledge; t.sys.talk('ashlin_voss', 'knowledge'); expect(t.state.knowledge).toBeGreaterThan(k0);
    const k1 = t.state.knowledge; t.sys.talk('ashlin_voss', 'knowledge'); expect(t.state.knowledge).toBe(k1);
  });
  it('resolves conflicts, holds feasts and founds outposts', () => {
    const t = setup(); t.ready(); wake(t, 'brennick_hale'); wake(t, 'cassian_orlov');
    const a = t.sys.villagerOf('brennick_hale')!, b = t.sys.villagerOf('cassian_orlov')!;
    t.vm.relationships.adjust(a.id, b.id, -40, 0);
    for (let d = 2; d < 40 && t.sys.openConflicts().length === 0; d++) { t.state.day = d; t.sys.update(1); }
    expect(t.sys.openConflicts().length).toBeGreaterThan(0);
    const id = t.sys.openConflicts()[0]!.id;
    expect(t.sys.resolveConflict(id, 'separate').ok).toBe(true); expect(t.sys.eventCount('revival:conflictResolved')).toBe(1);
    t.vm.spawnVillager({ position: { x: 1, y: 0, z: 1 } }); t.stock.add('food', 50); t.state.day += 5; expect(t.sys.holdFestival().ok).toBe(true); expect(t.sys.eventCount('social:event')).toBe(1);
    expect(t.sys.canFoundOutpost().ok).toBe(false);
  });
  it('sends people to shelter during danger', () => {
    const t = setup(); t.ready(); wake(t, 'neve_kestrel'); t.sys.setDanger('storm', 30);
    for (let i = 0; i < 6; i++) t.sys.update(1);
    expect(t.sys.runtimeByCharacter('neve_kestrel')!.activityLabel).toMatch(/Sheltering|Guarding/);
  });
});
