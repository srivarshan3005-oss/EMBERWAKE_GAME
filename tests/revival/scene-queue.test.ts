import { describe, expect, it } from 'vitest';
import { setup } from './helpers';

const queued = () => { const t = setup(); t.sys.update(1.1); t.sys.refreshMissions(); expect(t.sys.pendingCutscenes()).toBeGreaterThan(0); return t; };

describe('queued story scenes are never lost', () => {
  it('stays queued while on screen and leaves only when finished', () => {
    const { sys } = queued();
    const n = sys.pendingCutscenes();
    const first = sys.peekCutscene()!;
    expect(sys.pendingCutscenes()).toBe(n);
    sys.finishCutscene(first.id);
    expect(sys.pendingCutscenes()).toBe(n - 1);
    sys.finishCutscene(first.id);
    expect(sys.pendingCutscenes()).toBe(n - 1);
  });
  it('survives save and load, without being queued twice', () => {
    const a = queued();
    const saved = JSON.parse(JSON.stringify(a.sys.serialize()));
    const b = setup();
    b.sys.deserialize(saved);
    b.sys.refreshMissions();
    expect(b.sys.serialize().pendingScenes).toEqual(saved.pendingScenes);
  });
  it('loads older saves and ignores damaged entries', () => {
    const a = queued();
    const saved = JSON.parse(JSON.stringify(a.sys.serialize()));
    const b = setup();
    delete saved.pendingScenes;
    b.sys.deserialize(saved);
    expect(b.sys.pendingCutscenes()).toBe(0);
    b.sys.deserialize({ ...saved, pendingScenes: [null, { id: 'x' }, { id: 'y', title: 't', lines: [] }] });
    expect(b.sys.pendingCutscenes()).toBe(0);
  });
});

describe('examining a sleeper', () => {
  it('finds it at once, only once', () => {
    const { sys } = setup();
    const s = sys.allStatues().find((x) => !x.discovered)!;
    sys.examine(s.id);
    expect(sys.getStatue(s.id)!.discovered).toBe(true);
    const n = sys.discoveredCount();
    sys.examine(s.id);
    expect(sys.discoveredCount()).toBe(n);
  });
});
