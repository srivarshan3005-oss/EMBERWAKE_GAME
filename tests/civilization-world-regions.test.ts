import { describe, expect, it } from 'vitest';
import { WorldService } from '@/world/WorldService';
import { StorySystem } from '@/civilization/story';
import { WorldEventSystem } from '@/civilization/worldevents';
import { REGION_DEFS } from '@/civilization/regions';
import { TRIBE_DEFS } from '@/civilization/tribes';
import { worldRegionPort, worldTribeSites } from '@/civilization/worldRegions';
import { REGIONS } from '@/shared/regions';

describe.each([1337, 42, 2024])('story and tribes on the walkable regions, seed %i', (seed) => {
  const world = new WorldService(undefined, seed);
  const port = worldRegionPort(world);
  const onGround = (region: string, p: { x: number; z: number }) => { expect(world.getRegionAt(p.x, p.z)).toBe(region); expect(world.isWater(p.x, p.z)).toBe(false); };
  const story = () => new StorySystem({ regions: port, events: { emit: () => {} } as never, day: () => 0 });

  it('puts every tribe home and story site on dry ground in its own region', () => {
    const homes = worldTribeSites(port, world);
    for (const t of TRIBE_DEFS) onGround(t.region, homes[t.id]);
    const s = story();
    for (const site of s.allSites()) onGround(site.region, s.sitePosition(site.id)!);
  });
  it('credits each region when the player is in it', () => {
    const s = story();
    for (const r of REGIONS) { const p = port.settle!(r.id, r.anchor); s.visitRegion(port.regionAt(p.x, p.z)); }
    expect(s.regionsVisited()).toBe(REGIONS.length);
  });
  it('keeps visit credit already earned in an old save and adds new visits', () => {
    const before = story();
    before.visitRegion('ironback_highlands');
    const after = story();
    after.deserialize(JSON.parse(JSON.stringify(before.serialize())));
    expect(after.serialize().visited).toEqual(['ironback_highlands']);
    after.visitRegion('verdant_expanse');
    expect(after.regionsVisited()).toBe(2);
  });
  it('moves discoveries from an old save once, without a version change', () => {
    // Any other system the event code touches on load is a no-op here.
    const noop = (): unknown => new Proxy(() => {}, { get: () => noop() });
    const env = new Proxy({ regions: port } as Record<string, unknown>, { get: (t, k: string) => t[k] ?? noop() });
    const make = () => new WorldEventSystem(env as never, seed);
    const fresh = make().serialize();
    const old = REGION_DEFS.find((r) => r.id === 'ironback_highlands')!.center;
    const saved = { ...fresh, discoveries: [{ id: 'disc_1', kind: 'ore_vein', region: 'ironback_highlands' as const, position: { x: old.x + 20, z: old.z - 10 }, goods: { ore: 5 }, expiresDay: 9 }] };
    delete saved.layout;
    const loaded = make();
    loaded.deserialize(JSON.parse(JSON.stringify(saved)), 1, 'spring' as never);
    const moved = loaded.discoveryList()[0]!;
    onGround('ironback_highlands', moved.position);
    const again = loaded.serialize();
    expect(again.layout).toBe(2);
    const twice = make();
    twice.deserialize(again, 1, 'spring' as never);
    expect(twice.discoveryList()[0]!.position).toEqual(moved.position);
  });
});
