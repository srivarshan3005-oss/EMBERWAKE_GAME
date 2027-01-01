import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IndexedDbSaveStorage } from '@/save/IndexedDbSaveStorage';
import { MemorySaveStorage } from '@/save/MemorySaveStorage';
import { SaveManager, isSaveEnvelope } from '@/save/SaveManager';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/shared/events';
import type { SaveEnvelope, Saveable } from '@/shared/contracts/save';

class Counter implements Saveable {
  saveVersion = 1;
  value = 0;
  resets = 0;
  constructor(public saveId: string, private fail = false) {}
  serialize(): unknown { return { value: this.value }; }
  deserialize(d: unknown): void { if (this.fail) throw new Error('bad'); this.value = (d as { value: number }).value; }
  reset(): void { this.value = 0; this.resets++; }
}

describe('SaveManager', () => {
  it('round-trips sections and emits events', async () => {
    const events = new EventBus<GameEvents>();
    const seen: string[] = [];
    events.on('save:completed', (e) => seen.push(`saved:${e.slot}:${e.reason}`));
    events.on('save:loaded', (e) => seen.push(`loaded:${e.slot}`));
    const m = new SaveManager(new MemorySaveStorage(), events);
    const a = new Counter('a'); a.value = 7;
    m.register(a);
    expect(await m.save('s1', 'auto')).toBe(true);
    a.value = 0;
    expect(await m.load('s1')).toBe(true);
    expect(a.value).toBe(7);
    expect(seen).toEqual(['saved:s1:auto', 'loaded:s1']);
  });
  it('supports independent active local save slots and lists them', async () => {
    const storage = new MemorySaveStorage();
    const m = new SaveManager(storage);
    const counter = new Counter('progress');
    m.register(counter);

    m.setActiveSlot('journey-1');
    counter.value = 11;
    expect(await m.save()).toBe(true);

    m.setActiveSlot('journey-2');
    counter.value = 22;
    expect(await m.save()).toBe(true);
    counter.value = 0;
    expect(await m.load()).toBe(true);
    expect(counter.value).toBe(22);

    const slots = await m.listSlots();
    expect(slots.map((slot) => slot.slot).sort()).toEqual(['journey-1', 'journey-2']);
    expect(() => m.setActiveSlot('')).toThrow(/between 1 and 128/);
    expect(() => m.setActiveSlot('x'.repeat(129))).toThrow(/between 1 and 128/);
  });
  it('applies sections in registration order', async () => {
    const order: string[] = [];
    const mk = (id: string): Saveable => ({ saveId: id, saveVersion: 1, serialize: () => 1, deserialize: () => { order.push(id); } });
    const m = new SaveManager(new MemorySaveStorage());
    m.register(mk('world')); m.register(mk('player'));
    await m.save('x'); await m.load('x');
    expect(order).toEqual(['world', 'player']);
  });
  it('applies a section to a module that registers after load (merge-friendly)', async () => {
    const storage = new MemorySaveStorage();
    const m1 = new SaveManager(storage);
    const inv = new Counter('inventory'); inv.value = 3;
    m1.register(inv); await m1.save('x');
    const m2 = new SaveManager(storage);
    await m2.load('x');
    const late = new Counter('inventory');
    m2.register(late);
    expect(late.value).toBe(3);
  });
  it('survives a corrupt section: resets it, keeps the rest, reports it', async () => {
    const storage = new MemorySaveStorage();
    const m1 = new SaveManager(storage);
    const a = new Counter('a'); a.value = 1; const b = new Counter('b'); b.value = 2;
    m1.register(a); m1.register(b); await m1.save('x');
    const m2 = new SaveManager(storage);
    const a2 = new Counter('a', true); const b2 = new Counter('b');
    m2.register(a2); m2.register(b2);
    expect(await m2.load('x')).toBe(true);
    expect(m2.lastLoadErrors).toEqual(['a']);
    expect(a2.resets).toBe(1);
    expect(b2.value).toBe(2);
  });
  it('rejects duplicates, missing and invalid saves; resetAll resets', async () => {
    const m = new SaveManager(new MemorySaveStorage());
    const a = new Counter('a'); m.register(a);
    expect(() => m.register(new Counter('a'))).toThrow(/Duplicate/);
    expect(await m.load('none')).toBe(false);
    expect(await m.hasSave('none')).toBe(false);
    expect(isSaveEnvelope({ format: 'nope' })).toBe(false);
    a.value = 9; m.resetAll();
    expect(a.value).toBe(0);
  });
  it('exports a saved world and imports it into a selected slot after validation', async () => {
    const storage = new MemorySaveStorage();
    const source = new SaveManager(storage);
    const counter = new Counter('progress');
    counter.value = 42;
    source.register(counter);
    expect(await source.save('source-slot')).toBe(true);
    const json = await source.exportSave('source-slot');
    expect(json).not.toBeNull();

    const destination = new SaveManager(new MemorySaveStorage());
    expect(await destination.importSave(json ?? '', 'imported-slot')).toBe(true);
    expect(await destination.hasSave('imported-slot')).toBe(true);
    const restored = new Counter('progress');
    destination.register(restored);
    expect(await destination.load('imported-slot')).toBe(true);
    expect(restored.value).toBe(42);
    expect(await destination.importSave('{broken json')).toBe(false);
    expect(await destination.importSave(JSON.stringify({ format: 'emberwake-save', formatVersion: 1, slot: 'x', savedAt: 1, sections: { bad: { version: 0 } } }))).toBe(false);
  });

  it('reports failure instead of throwing when storage fails', async () => {
    const events = new EventBus<GameEvents>();
    let failed = '';
    events.on('save:failed', (e) => { failed = e.error; });
    const broken = { put: async () => { throw new Error('quota'); }, get: async () => null, remove: async () => undefined, list: async () => [] };
    const m = new SaveManager(broken, events);
    m.register(new Counter('a'));
    expect(await m.save()).toBe(false);
    expect(failed).toBe('quota');
  });
});

describe('IndexedDbSaveStorage', () => {
  it('stores, lists, reads and deletes envelopes', async () => {
    const s = new IndexedDbSaveStorage(indexedDB);
    const env: SaveEnvelope = { format: 'emberwake-save', formatVersion: 1, slot: 'slot1', savedAt: 123, sections: { a: { version: 1, data: { v: 1 } } } };
    await s.put(env);
    expect(await s.get('slot1')).toEqual(env);
    expect((await s.list()).map((x) => x.slot)).toContain('slot1');
    await s.remove('slot1');
    expect(await s.get('slot1')).toBeNull();
  });
});

describe('a section that failed to load', () => {
  type Stored = { techs: string[] };
  /** A module whose `bad` data cannot be restored, like a damaged section or a bug in one version. */
  const game = (storage: MemorySaveStorage) => {
    const state = { techs: [] as string[] };
    const m = new SaveManager(storage);
    m.register({ saveId: 'gameplay', saveVersion: 1, serialize: () => ({ techs: state.techs }),
      deserialize: (d: unknown) => { const t = (d as Stored).techs; if (t.includes('bad')) throw new Error('corrupt'); state.techs = t; },
      reset: () => { state.techs = []; } });
    return { m, state };
  };
  const stored = async (storage: MemorySaveStorage, slot: string) => ((await storage.get(slot))!.sections.gameplay!.data as Stored).techs;
  const corrupted = async () => {
    const storage = new MemorySaveStorage();
    const first = game(storage);
    first.state.techs = ['a', 'bad'];
    await first.m.save('s');
    const next = game(storage);
    await next.m.load('s');
    expect(next.m.lastLoadErrors).toEqual(['gameplay']);
    return { storage, ...next };
  };

  it('keeps its stored copy through autosaves', async () => {
    const { storage, m, state } = await corrupted();
    state.techs = ['new'];
    expect(await m.save('s', 'auto')).toBe(true);
    await m.save('s', 'auto');
    expect(m.lastSaveWarnings).toEqual(['gameplay']);
    expect(await stored(storage, 's')).toEqual(['a', 'bad']);
    expect(await storage.get('s.recovery')).toBeFalsy();
  });
  it('a deliberate save backs it up once, then the slot is healthy again', async () => {
    const { storage, m, state } = await corrupted();
    state.techs = ['new'];
    expect(await m.save('s', 'manual')).toBe(true);
    expect(await stored(storage, 's')).toEqual(['new']);
    expect(await stored(storage, 's.recovery')).toEqual(['a', 'bad']);
    state.techs = ['new', 'more'];
    await m.save('s', 'auto');
    const after = game(storage);
    await after.m.load('s');
    expect(after.m.lastLoadErrors).toEqual([]);
    expect(after.state.techs).toEqual(['new', 'more']);
  });
});

describe('a save written by an older section version', () => {
  it('still loads, and is rewritten at the current version', async () => {
    const storage = new MemorySaveStorage();
    const old = new SaveManager(storage);
    old.register({ saveId: 'gameplay', saveVersion: 1, serialize: () => ({ tech: 'fire' }), deserialize: () => {} });
    await old.save('s');
    let techs: string[] = [];
    const current = new SaveManager(storage);
    current.register({ saveId: 'gameplay', saveVersion: 2, serialize: () => ({ techs }),
      deserialize: (d: unknown, version: number) => { techs = version < 2 ? [(d as { tech: string }).tech] : (d as { techs: string[] }).techs; } });
    expect(await current.load('s')).toBe(true);
    expect([techs, current.lastLoadErrors]).toEqual([['fire'], []]);
    await current.save('s');
    expect((await storage.get('s'))!.sections.gameplay).toEqual({ version: 2, data: { techs: ['fire'] } });
  });
});
