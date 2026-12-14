import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/EventBus';
import { MemorySaveStorage } from '../../src/save/MemorySaveStorage';
import { SaveManager } from '../../src/save/SaveManager';
import { REVIVAL_SAVE_ID, REVIVAL_SAVE_VERSION } from '../../src/revival/RevivalSystem';
import type { Saveable } from '../../src/shared/contracts/save';
import type { GameEvents } from '../../src/shared/events';
import { setup, wake } from './helpers';

function register(t: ReturnType<typeof setup>, m: SaveManager): void {
  const s: Saveable = { saveId: REVIVAL_SAVE_ID, saveVersion: REVIVAL_SAVE_VERSION, serialize: () => t.sys.serialize(), deserialize: (d) => t.sys.deserialize(d), reset: () => t.sys.reset() };
  m.register(s);
}
const tick = (t: ReturnType<typeof setup>, n: number): void => { for (let i = 0; i < n; i++) t.sys.update(1); };

describe('save compatibility (real SaveManager)', () => {
  it('round-trips discovery, revival, missions, relationships and civilization state after several steps', async () => {
    const t = setup(); const events = new EventBus<GameEvents>(); const m = new SaveManager(new MemorySaveStorage(), events); register(t, m);
    t.ready(); wake(t, 'ashlin_voss'); wake(t, 'neve_kestrel'); t.sys.statueFor('tomas_ibarra')!.discovered = true; t.sys.talk('ashlin_voss', 'chat');
    t.sys.takeSample(t.sys.statueFor('tomas_ibarra')!.id); t.sys.refreshMissions(); t.sys.unlockLore('stone_skin'); t.sys.noteExperiment('stone_skin_survey'); tick(t, 5);
    const before = JSON.stringify({ rev: t.sys.revivedRecords(), missions: t.sys.missionViews().map((v) => [v.def.id, v.status]), lore: t.sys.loreUnlocked(), disc: t.sys.discoveredCount(), people: t.sys.people_().map((p) => [p.characterId, p.expert, p.role]), rep: t.sys.getReputation() });
    expect(await m.save('slot', 'manual')).toBe(true);
    t.sys.reset(); expect(t.sys.revivedCount()).toBe(0);
    expect(await m.load('slot')).toBe(true);
    const after = JSON.stringify({ rev: t.sys.revivedRecords(), missions: t.sys.missionViews().map((v) => [v.def.id, v.status]), lore: t.sys.loreUnlocked(), disc: t.sys.discoveredCount(), people: t.sys.people_().map((p) => [p.characterId, p.expert, p.role]), rep: t.sys.getReputation() });
    expect(after).toBe(before);
    expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(1);
  });
  it('a mid-ceremony save resumes the revival without spending fluid again', async () => {
    const t = setup(); const m = new SaveManager(new MemorySaveStorage(), new EventBus<GameEvents>()); register(t, m);
    t.ready(); const s = t.sys.statueFor('ashlin_voss')!; s.discovered = true; t.state.pos = { ...s.position };
    t.sys.beginRevival(s.id); tick(t, 3); const fluid = t.inv.count('revival_fluid'); await m.save('mid', 'manual');
    t.sys.reset(); await m.load('mid');
    expect(t.sys.getStatue(s.id)!.reviving).toBeGreaterThan(0); tick(t, 10);
    expect(t.sys.getStatue(s.id)!.revived).toBe(true); expect(t.inv.count('revival_fluid')).toBe(fluid);
    expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(1);
  });
  it('an older save with no revival section loads, resets cleanly and generates sleepers on first play', async () => {
    const t = setup(); const storage = new MemorySaveStorage(); const m = new SaveManager(storage, new EventBus<GameEvents>());
    const legacy: Saveable = { saveId: 'legacy', saveVersion: 1, serialize: () => ({ n: 3 }), deserialize: () => undefined };
    m.register(legacy); await m.save('old', 'manual');           // saved before the revival section existed
    register(t, m); t.sys.deserialize({ junk: true });
    expect(await m.load('old')).toBe(true);
    expect(t.sys.revivedCount()).toBe(0); expect(t.sys.discoveredCount()).toBe(0);
    t.sys.update(0.5); expect(t.sys.allStatues()).toHaveLength(24);
  });
  it('a corrupt revival section is contained and never creates duplicates', async () => {
    const t = setup(); t.ready(); wake(t, 'ashlin_voss'); const storage = new MemorySaveStorage(); const m = new SaveManager(storage, new EventBus<GameEvents>());
    const bad: Saveable = { saveId: REVIVAL_SAVE_ID, saveVersion: 1, serialize: () => ({ statues: 'nope', people: 42 }), deserialize: (d) => t.sys.deserialize(d), reset: () => t.sys.reset() };
    m.register(bad); await m.save('bad', 'manual');
    expect(await m.load('bad')).toBe(true); t.sys.reconcile();
    expect(t.vm.list().filter((v) => v.storyId === 'ashlin_voss')).toHaveLength(1); expect(t.sys.revivedCount()).toBe(1);
  });
  it('unknown characters or missions in a future save are ignored', () => {
    const t = setup(); t.sys.deserialize({ version: 99, statues: [{ id: 'sleeper_zzz', characterId: 'zzz' }], revived: [{ characterId: 'zzz', villagerId: 'x' }], people: [{ characterId: 'zzz', villagerId: 'x' }], missions: { nope: { status: 'completed', day: 1 } } });
    expect(t.sys.revivedCount()).toBe(0); expect(t.sys.missionStatus('nope')).toBe('locked');
  });
  it('generation is stable for a seed and statue ids never repeat', () => {
    const a = setup(), b = setup(); expect(new Set(a.sys.allStatues().map((s) => s.id)).size).toBe(24);
    expect(JSON.stringify(a.sys.allStatues())).toBe(JSON.stringify(b.sys.allStatues()));
  });
});
