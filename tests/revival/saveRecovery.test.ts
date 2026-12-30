import { describe, expect, it } from 'vitest';
import fixture from '../fixtures/baseline-saves.json';
import { ROSTER } from '../../src/revival/roster';
import type { VillagerSave } from '../../src/civilization/villagers';
import { setup, wake } from './helpers';
import { rig } from '../science/rig';
import { make as makeScience } from '../gameplay/scienceMake';

/** The fixture was produced by the UNMODIFIED baseline commit 88418d2 (see docs/TEAM4_FINAL_TEST_REPORT.md). */
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
type T = ReturnType<typeof setup>;
const load = (t: T, revival: unknown = fixture.revival, vm: unknown = fixture.vm) => { t.vm.deserialize(clone(vm) as VillagerSave); t.sys.deserialize(clone(revival)); t.sys.reconcile(); };
const people = (t: T, id: string) => t.vm.list().filter((v) => v.storyId === id);

describe('original baseline saves load into the current code', () => {
  it('the fixture really is baseline-format: 24 sleepers, no evidence section, one awake, one mid-ceremony', () => {
    expect(fixture.commit.startsWith('88418d2')).toBe(true);
    expect(fixture.revival.statues).toHaveLength(24); expect('clues' in fixture.hub).toBe(false);
    expect(fixture.revival.statues.find((s) => s.characterId === 'brennick_hale')!.reviving).toBeCloseTo(0.501, 3);
  });
  it('keeps all 24 identities, the awake person (exactly one villager) and every discovery', () => {
    const t = setup(); load(t);
    expect(t.sys.allStatues()).toHaveLength(24); expect(new Set(t.sys.allStatues().map((s) => s.characterId))).toEqual(new Set(ROSTER.map((r) => r.id)));
    expect(t.sys.getStatue('sleeper_ashlin_voss')!.revived).toBe(true); expect(people(t, 'ashlin_voss')).toHaveLength(1); expect(t.sys.revivedCount()).toBe(1);
    expect(t.sys.allStatues().filter((s) => s.discovered).length).toBe(fixture.revival.statues.filter((s) => s.discovered).length);
  });
  it('resumes the interrupted ceremony without charging again and completes it exactly once', () => {
    const t = setup(); t.ready(); const fluid0 = t.inv.count('revival_fluid'); load(t);
    const s = t.sys.getStatue('sleeper_brennick_hale')!; expect(s.reviving).toBeGreaterThan(0.4); expect(s.revived).toBe(false);
    t.state.pos = { ...s.position }; for (let i = 0; i < 14; i++) t.sys.update(1);
    expect(t.sys.getStatue(s.id)!.revived).toBe(true); expect(people(t, 'brennick_hale')).toHaveLength(1);
    expect(t.inv.count('revival_fluid') + t.stock.count('revival_fluid')).toBe(fluid0);
    expect(t.sys.revivedCount()).toBe(2);
  });
  it('loading the same baseline save twice never duplicates anyone', () => {
    const t = setup(); load(t); load(t); load(t);
    expect(people(t, 'ashlin_voss')).toHaveLength(1); expect(t.sys.revivedCount()).toBe(1);
  });
  it('round-trips in the current format unchanged (idempotent)', () => {
    const t = setup(); load(t); const once = clone(t.sys.serialize());
    const u = setup(); load(u, once); expect(clone(u.sys.serialize())).toEqual(once);
  });
  it('loads the baseline science hub save (no evidence section yet) with notes intact and no phantom sleepers', () => {
    const t = rig(5, 60, { externalRevival: true }); expect(() => t.hub.restore(clone(fixture.hub))).not.toThrow();
    expect(t.hub.log.list('note').some((e) => e.text === 'Baseline note.')).toBe(true);
    expect(t.hub.clues.collectedCount()).toBe(0); expect(t.hub.revival.getSites()).toHaveLength(0);
  });
  it('loads the baseline gameplay-science save with progress intact and nothing to warn about', () => {
    const t = makeScience(); const warnings: string[] = [];
    t.sci.restore(clone(fixture.science), warnings);
    expect(t.sci.getCompletedTechs().sort()).toEqual(['fire_control', 'foraging_lore']); expect(warnings).toEqual([]);
  });
});

describe('damaged revival saves', () => {
  it('rebuilds sleeper entries that are missing, keeping the others and the awake person', () => {
    const r = clone(fixture.revival); r.statues = r.statues.filter((_s, i) => i % 3 !== 0 || r.statues[i]!.characterId === 'ashlin_voss');
    const t = setup(); load(t, r); t.sys.ensureGenerated();
    expect(t.sys.allStatues()).toHaveLength(24); expect(t.sys.getStatue('sleeper_ashlin_voss')!.revived).toBe(true); expect(people(t, 'ashlin_voss')).toHaveLength(1);
  });
  it('repairs malformed sleeper records without losing their progress', () => {
    const r = clone(fixture.revival) as { statues: Array<Record<string, unknown>> };
    const target = r.statues.find((s) => s.discovered === true && s.revived !== true)!;
    target.position = null; target.condition = 'shattered'; target.reviving = 'lots';
    r.statues.push({ id: 'x' }, null as never, 7 as never, { characterId: 'nobody' });
    const t = setup(); load(t, r); t.sys.ensureGenerated();
    const fixed = t.sys.getStatue(`sleeper_${target.characterId as string}`)!;
    expect(fixed.discovered).toBe(true); expect(Number.isFinite(fixed.position.x)).toBe(true); expect(['sound', 'weathered', 'cracked', 'fragmentary']).toContain(fixed.condition);
    expect(t.sys.allStatues()).toHaveLength(24);
  });
  it('collapses duplicate sleeper entries and duplicate revival records to one person', () => {
    const r = clone(fixture.revival) as { statues: unknown[]; revived: unknown[] };
    r.statues.push(clone(r.statues.find((s) => (s as { characterId: string }).characterId === 'ashlin_voss')), clone(r.statues[3]));
    r.revived.push(clone(r.revived[0]), clone(r.revived[0]));
    const t = setup(); load(t, r);
    expect(t.sys.allStatues()).toHaveLength(24); expect(t.sys.revivedCount()).toBe(1); expect(people(t, 'ashlin_voss')).toHaveLength(1);
  });
  it('removes a duplicated villager for the same person (two villagers, one identity)', () => {
    const vm = clone(fixture.vm) as VillagerSave; const original = vm.villagers.find((v) => v.storyId === 'ashlin_voss')!;
    vm.villagers.push({ ...clone(original), id: 'v_dup_1' } as never, { ...clone(original), id: 'v_dup_2' } as never);
    const t = setup(); load(t, fixture.revival, vm);
    expect(people(t, 'ashlin_voss')).toHaveLength(1); expect(t.sys.revivedCount()).toBe(1);
  });
  it('releases a person whose villager is gone so they are not lost, and can be revived again', () => {
    const vm = clone(fixture.vm) as VillagerSave; vm.villagers = vm.villagers.filter((v) => v.storyId !== 'ashlin_voss');
    const t = setup(); load(t, fixture.revival, vm);
    expect(t.sys.getStatue('sleeper_ashlin_voss')!.revived).toBe(false); expect(t.sys.revivedCount()).toBe(0);
    t.ready(); wake(t, 'ashlin_voss');
    expect(people(t, 'ashlin_voss')).toHaveLength(1);
  });
  it('survives complete garbage by regenerating all 24 sleepers', () => {
    for (const junk of [null, undefined, 3, 'x', [], { statues: 'no' }, { statues: [], revived: 'no', people: 5 }]) {
      const t = setup(); expect(() => { t.sys.deserialize(junk as never); t.sys.reconcile(); t.sys.ensureGenerated(); }, JSON.stringify(junk)).not.toThrow();
      expect(t.sys.allStatues()).toHaveLength(24);
    }
  });
});

describe('damaged science saves', () => {
  it('collapses duplicate completed techs and keeps counts honest', () => {
    const t = makeScience();
    t.sci.restore({ ...clone(fixture.science), completed: ['fire_control', 'fire_control', 'foraging_lore', 'foraging_lore'] });
    expect(t.sci.getCompletedTechs().sort()).toEqual(['fire_control', 'foraging_lore']);
  });
  it('tolerates absent optional fields but not wrong types', () => {
    const t = makeScience();
    expect(() => t.sci.restore({ completed: ['fire_control'] })).not.toThrow(); expect(t.sci.getCompletedTechs()).toEqual(['fire_control']); expect(t.sci.getKnowledge()).toBe(0);
    expect(() => t.sci.restore({ ...clone(fixture.science), discoveries: 'no' })).toThrow();
    expect(() => t.sci.restore({ ...clone(fixture.science), experimentRuns: [['x', 'many']] })).toThrow();
  });
});

describe('host and guest save transitions', () => {
  it('joining a host replaces the guest world, and leaving restores it, with no duplicate people either way', () => {
    const host = setup(); host.ready(); wake(host, 'ashlin_voss');
    const hostRevival = clone(host.sys.serialize()), hostVm = clone(host.vm.serialize());
    const guest = setup(); guest.ready(); wake(guest, 'brennick_hale');
    const ownRevival = clone(guest.sys.serialize()), ownVm = clone(guest.vm.serialize());
    load(guest, hostRevival, hostVm);
    expect(people(guest, 'ashlin_voss')).toHaveLength(1); expect(people(guest, 'brennick_hale')).toHaveLength(0); expect(guest.sys.revivedCount()).toBe(1);
    load(guest, ownRevival, ownVm);
    expect(people(guest, 'brennick_hale')).toHaveLength(1); expect(people(guest, 'ashlin_voss')).toHaveLength(0); expect(guest.sys.revivedCount()).toBe(1);
  });
});
