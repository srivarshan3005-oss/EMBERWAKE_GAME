import { describe, expect, it } from 'vitest';
import { rig } from './rig';

/**
 * Team 4: the named-sleeper registry (src/revival) is the single authority for waking people. A save written while the hub still ran its own
 * procedural sleepers must not bring that second population back.
 */
describe('science save from before the registry became the revival authority', () => {
  it('does not restore hub-owned procedural sleepers when the registry is the authority', () => {
    const legacy = rig(5);
    expect(legacy.hub.revival.getSites().length).toBeGreaterThan(0); // the old save really does contain sleepers
    const old = JSON.parse(JSON.stringify(legacy.hub.serialize())) as unknown;

    const current = rig(5, 60, { externalRevival: true });
    expect(current.hub.revival.getSites()).toHaveLength(0);
    current.hub.restore(old);
    expect(current.hub.revival.getSites()).toHaveLength(0);
    // The whitelisted multiplayer entry points cannot wake anybody either: no second population, no duplicate villagers.
    expect(current.hub.recoverSleeper('anything').ok).toBe(false);
    expect(current.hub.startRevival('ember_rite', 'bay', ['anything']).ok).toBe(false);
    expect(current.spawned).toHaveLength(0);
  });

  it('still restores hub sleepers when no registry is present (standalone hub unchanged)', () => {
    const a = rig(5); const n = a.hub.revival.getSites().length;
    const b = rig(5); b.hub.restore(JSON.parse(JSON.stringify(a.hub.serialize())) as unknown);
    expect(b.hub.revival.getSites()).toHaveLength(n);
  });

  it('keeps everything else in the old save when it drops the old sleepers', () => {
    const legacy = rig(5);
    const old = JSON.parse(JSON.stringify(legacy.hub.serialize())) as Record<string, unknown>;
    old.stats = { manualsRead: 7, cyclesRun: 3, revivalsAttempted: 2 };
    const current = rig(5, 60, { externalRevival: true });
    current.hub.restore(old);
    const again = current.hub.serialize() as { stats: { manualsRead: number; cyclesRun: number; revivalsAttempted: number } };
    expect(again.stats).toEqual({ manualsRead: 7, cyclesRun: 3, revivalsAttempted: 2 });
  });
});
