import { describe, expect, it } from 'vitest';
import { WorldService } from '@/world/WorldService';
import { WildlifeSystem, type WildlifeSave } from '@/civilization/wildlife';
import { RegionLayout } from '@/civilization/regions';
import { CAMP_GRACE_DAYS, CAMP_SANCTUARY_M, campShelter, worldRegionPort } from '@/civilization/worldRegions';
import { REGIONS } from '@/shared/regions';

const make = (world: WorldService, port: ConstructorParameters<typeof WildlifeSystem>[0]['regions']) => new WildlifeSystem({
  world: { isWalkable: (p) => !world.isWater(p.x, p.z), groundHeightAt: (x, z) => world.getHeightAt(x, z) },
  regions: port, stockpile: { count: () => 0, remove: () => false, add: () => {} } as never, events: { emit: () => {} } as never,
  penCenter: () => ({ x: 0, y: 0, z: 0 }), playerPosition: () => null,
}, { seed: world.seed });

describe.each([1337, 42, 2024])('wildlife regions, seed %i', (seed) => {
  const world = new WorldService(undefined, seed);
  const near = (w: WildlifeSystem, id: string) => w.list().filter((a) => { const c = REGIONS.find((r) => r.id === id)!.anchor; return Math.hypot(a.position.x - c.x, a.position.z - c.z) < 160; }).length;
  const inNamedRegion = (w: WildlifeSystem) => { const land = w.list().filter((a) => w.sp(a.species).diet !== 'aquatic'); return land.filter((a) => world.getRegionAt(a.position.x, a.position.z) === a.region).length / land.length; };

  it('places animals in the region the player walks in', () => {
    const w = make(world, worldRegionPort(world));
    for (const r of REGIONS) expect(near(w, r.id), r.id).toBeGreaterThan(0);
    expect(inNamedRegion(w)).toBeGreaterThan(0.9);
  });
  it('moves animals from an old save once, keeping the save version, herds and penned stock', () => {
    const old = make(world, new RegionLayout());
    const save = JSON.parse(JSON.stringify(old.serialize())) as WildlifeSave;
    expect(save.layout).toBeUndefined();
    const penned = save.animals[0]!;
    penned.domesticated = true;
    const loaded = make(world, worldRegionPort(world));
    expect(loaded.deserialize(save)).toEqual({ loaded: save.animals.length, dropped: 0 });
    expect(loaded.list().find((a) => a.id === penned.id)!.position).toEqual(penned.position);
    for (const r of REGIONS) expect(near(loaded, r.id), r.id).toBeGreaterThan(0);
    expect(inNamedRegion(loaded)).toBeGreaterThan(0.9);
    const herd = loaded.list().filter((a) => a.herdId && a.herdId === loaded.list().find((x) => x.herdId && !x.domesticated)!.herdId && !a.domesticated);
    for (const a of herd) expect(Math.hypot(a.position.x - herd[0]!.position.x, a.position.z - herd[0]!.position.z)).toBeLessThan(24);
    const again = JSON.parse(JSON.stringify(loaded.serialize())) as WildlifeSave;
    expect([again.version, again.layout]).toEqual([1, 2]);
    const twice = make(world, worldRegionPort(world));
    twice.deserialize(again);
    expect(twice.list().map((a) => a.position)).toEqual(loaded.list().map((a) => a.position));
  });
});

describe('start camp sanctuary', () => {
  const attacks = (playerX: number): number => {
    let n = 0;
    const w = new WildlifeSystem({
      world: { isWalkable: () => true, groundHeightAt: () => 0 },
      regions: new RegionLayout(), stockpile: { count: () => 0, remove: () => false, add: () => {} } as never,
      events: { emit: (name: string) => { if (name === 'wildlife:playerAttack') n++; } } as never,
      penCenter: () => ({ x: 0, y: 0, z: 0 }), playerPosition: () => ({ x: playerX, y: 0, z: 0 }),
      sanctuary: () => ({ x: 0, z: 0, radius: CAMP_SANCTUARY_M }),
    }, { seed: 1, populate: false });
    const [cat] = w.spawn('stripe_cat', 'verdant_expanse', 1, { adult: true, at: { x: playerX + 1, y: 0, z: 0 } });
    expect(cat).toBeDefined();
    for (let i = 0; i < 100; i++) w.update(0.2);
    return n;
  };
  it('animals do not attack inside it, and still do outside', () => {
    expect(CAMP_SANCTUARY_M).toBeGreaterThanOrEqual(92);
    expect(attacks(10)).toBe(0);
    expect(attacks(CAMP_SANCTUARY_M - 5)).toBe(0);
    expect(attacks(400)).toBeGreaterThan(0);
  });
});

describe('grace for new settlers', () => {
  it('covers everywhere for the first days, then only the camp', () => {
    const spawn = { x: 5, z: 7 };
    for (let day = 0; day < CAMP_GRACE_DAYS; day++) expect(campShelter(spawn, day).radius).toBe(Infinity);
    expect(campShelter(spawn, CAMP_GRACE_DAYS)).toEqual({ ...spawn, radius: CAMP_SANCTUARY_M });
  });
});
