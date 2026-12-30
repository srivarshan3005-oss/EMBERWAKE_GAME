import { describe, expect, it } from 'vitest';
import { ROSTER } from '../../src/revival/roster';
import { setup, wake } from './helpers';

/**
 * Team 4 hardening: revival must never lose ingredients, people or sleepers, whatever state a save or a failure leaves behind.
 */
describe('revival hardening: ceremony failure', () => {
  it('refunds every ingredient and unsticks the sleeper when the villager cannot be created', () => {
    const t = setup(); t.ready();
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; s.mended = true; s.condition = 'sound'; t.state.pos = { ...s.position };
    const before = t.inv.count('revival_fluid');
    expect(t.sys.beginRevival(s.id).ok).toBe(true);
    expect(t.inv.count('revival_fluid')).toBe(before - 1);
    const original = t.vm.spawnVillager.bind(t.vm);
    t.vm.spawnVillager = (() => { throw new Error('spawn failed'); }) as typeof t.vm.spawnVillager;
    expect(() => { for (let i = 0; i < 12; i++) t.sys.update(1); }).not.toThrow();
    expect(t.sys.getStatue(s.id)!.revived).toBe(false);
    expect(t.sys.getStatue(s.id)!.reviving).toBe(0);
    expect(t.inv.count('revival_fluid') + t.stock.count('revival_fluid')).toBe(before);
    expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(0);
    // Recovery path: once the fault clears the same sleeper can be woken, exactly once.
    t.vm.spawnVillager = original;
    expect(t.sys.beginRevival(s.id).ok).toBe(true);
    for (let i = 0; i < 12; i++) t.sys.update(1);
    expect(t.sys.getStatue(s.id)!.revived).toBe(true);
    expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(1);
  });

  it('refunds fluid to the exact place it came from (inventory and stockpile) when the ceremony fails', () => {
    const t = setup(); t.techs.add('revival_fluid'); t.build('revival_basin');
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; s.condition = 'weathered'; s.mended = true; t.state.pos = { ...s.position };
    t.inv.add('revival_fluid', 1); t.stock.add('revival_fluid', 3); // weathered needs 2: one from the pack, one from the stockpile
    t.vm.spawnVillager = (() => { throw new Error('spawn failed'); }) as typeof t.vm.spawnVillager;
    expect(t.sys.beginRevival(s.id).ok).toBe(true);
    expect(t.inv.count('revival_fluid')).toBe(0); expect(t.stock.count('revival_fluid')).toBe(2);
    for (let i = 0; i < 12; i++) t.sys.update(1);
    expect(t.inv.count('revival_fluid')).toBe(1); expect(t.stock.count('revival_fluid')).toBe(3);
    expect(t.state.toasts.some((m) => m.includes('did not take'))).toBe(true);
    expect(t.state.emitted).toContain('revival:aborted');
  });

  it('spends nothing at all when only part of the cost is available', () => {
    const t = setup(); t.techs.add('revival_fluid'); t.build('revival_basin');
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; s.condition = 'weathered'; s.mended = true; t.state.pos = { ...s.position };
    t.inv.add('revival_fluid', 1); // needs 2
    const r = t.sys.beginRevival(s.id);
    expect(r.ok).toBe(false);
    expect(t.inv.count('revival_fluid')).toBe(1); expect(t.sys.getStatue(s.id)!.reviving).toBe(0);
  });
});

describe('revival hardening: duplicate prevention', () => {
  it('never spawns a second villager when a revived record already exists but the statue flag was lost', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss');
    const s = t.sys.statueFor('ashlin_voss')!;
    s.revived = false; s.reviving = 0; // inconsistent state as a damaged save could produce
    t.inv.add('revival_fluid', 2);
    t.sys.beginRevival(s.id);
    for (let i = 0; i < 12; i++) t.sys.update(1);
    expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(1);
    expect(t.sys.revivedCount()).toBe(1);
    expect(t.sys.getStatue(s.id)!.revived).toBe(true);
  });

  it('does not charge fluid for a sleeper who is already awake in the records', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss');
    const s = t.sys.statueFor('ashlin_voss')!;
    s.revived = false; s.reviving = 0;
    const before = t.inv.count('revival_fluid');
    const r = t.sys.beginRevival(s.id);
    expect(r.ok).toBe(false);
    expect(t.inv.count('revival_fluid')).toBe(before);
  });
});

describe('revival hardening: damaged saves', () => {
  it('repairs a sleeper whose record was dropped so humanity always has all 24', () => {
    const t = setup(); t.sys.ensureGenerated();
    const good = JSON.parse(JSON.stringify(t.sys.allStatues())) as Array<Record<string, unknown>>;
    const damaged = good.map((s, i) => (i === 5 ? { ...s, position: { x: 'bad', y: 0, z: 0 } } : s));
    damaged.push({ id: 'junk' });
    t.sys.deserialize({ version: 1, generatedSeed: 42, statues: damaged });
    t.sys.ensureGenerated();
    const all = t.sys.allStatues();
    expect(all).toHaveLength(ROSTER.length);
    expect(new Set(all.map((s) => s.characterId)).size).toBe(ROSTER.length);
    for (const s of all) { expect(Number.isFinite(s.position.x) && Number.isFinite(s.position.y) && Number.isFinite(s.position.z)).toBe(true); }
  });

  it('keeps discovery progress of the surviving sleepers when it repairs the others', () => {
    const t = setup(); t.sys.ensureGenerated();
    const a = t.sys.statueFor('ashlin_voss')!; a.discovered = true; a.sampled = true;
    const saved = JSON.parse(JSON.stringify(t.sys.serialize())) as { statues: Array<Record<string, unknown>> };
    saved.statues.splice(10, 3);
    t.sys.deserialize(saved); t.sys.ensureGenerated();
    expect(t.sys.allStatues()).toHaveLength(ROSTER.length);
    const again = t.sys.statueFor('ashlin_voss')!;
    expect(again.discovered).toBe(true); expect(again.sampled).toBe(true);
  });

  it('sanitises out-of-range condition and progress values instead of trusting them', () => {
    const t = setup(); t.sys.ensureGenerated();
    const saved = JSON.parse(JSON.stringify(t.sys.serialize())) as { statues: Array<Record<string, unknown>> };
    saved.statues[0]!.condition = 'godlike'; saved.statues[0]!.reviving = 9999; saved.statues[1]!.reviving = -5; saved.statues[2]!.reviving = Number.NaN;
    t.sys.deserialize(saved); t.sys.ensureGenerated();
    for (const s of t.sys.allStatues()) {
      expect(['sound', 'weathered', 'cracked', 'fragmentary']).toContain(s.condition);
      expect(s.reviving).toBeGreaterThanOrEqual(0); expect(s.reviving).toBeLessThanOrEqual(1);
    }
  });

  it('releases a statue marked revived when neither a record nor a villager exists, so the person is not lost', () => {
    const t = setup(); t.sys.ensureGenerated();
    const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; s.revived = true; s.reviving = 1;
    t.sys.reconcile();
    expect(t.sys.getStatue(s.id)!.revived).toBe(false);
    expect(t.sys.revivedCount()).toBe(0);
  });

  it('does not duplicate people when a save is loaded twice', () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss');
    const data = JSON.parse(JSON.stringify(t.sys.serialize())) as unknown;
    t.sys.deserialize(data); t.sys.reconcile(); t.sys.deserialize(data); t.sys.reconcile();
    expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(1);
    expect(t.sys.revivedCount()).toBe(1);
  });
});
