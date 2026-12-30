import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { CaveService, caveShell, generateCaveSites, installCaves } from '@/world/CaveSites';
import { TerrainSampler } from '@/world/TerrainSampler';
import { WorldService } from '@/world/WorldService';
import { REGIONS } from '@/shared/regions';
import { getBattleWorld } from '@/battleworld/layout';
import { StructureLayer } from '@/world/StructureLayer';
import type { GameEvents } from '@/shared/events';

describe('caves', () => {
  const world = new WorldService(undefined, 1337);
  const sites = world.caves.sites;

  it('generates a deterministic set with every region represented and Ironback richest', () => {
    expect(sites.length).toBeGreaterThanOrEqual(7);
    const again = new WorldService(undefined, 1337).caves.sites;
    expect(again).toEqual(sites);
    for (const r of REGIONS) expect(sites.some((s) => s.region === r.id), r.id).toBe(true);
    expect(sites.filter((s) => s.region === 'ironback_highlands').length).toBeGreaterThanOrEqual(2);
    expect(new Set(sites.map((s) => s.id)).size).toBe(sites.length);
    expect(new WorldService(undefined, 99).caves.sites.map((s) => s.x)).not.toEqual(sites.map((s) => s.x));
  });

  it('sites lie in their region, on dry land, apart from each other and clear of settlements', () => {
    const t = world.terrain;
    for (const s of sites) {
      expect(t.regionAt(s.x, s.z), s.name).toBe(s.region);
      expect(world.getHeightAt(s.x, s.z)).toBeGreaterThan(world.waterLevel + 1);
      for (const o of sites) if (o !== s) expect(Math.hypot(o.x - s.x, o.z - s.z)).toBeGreaterThanOrEqual(80);
      for (const st of world.layout.sites) expect(Math.hypot(st.x - s.x, st.z - s.z), `${s.name} vs ${st.id}`).toBeGreaterThan(40);
    }
  });

  it('every cave has a walkable doorway, a solid wall around it and a walkable interior', () => {
    for (const s of sites) {
      const { x0, z0, x1, z1 } = s.bounds;
      const floor = s.floorY;
      // Doorway floor and the passage just inside it.
      expect(world.getHeightAt(s.entrance.x, s.entrance.z)).toBeCloseTo(floor, 1);
      const inward = s.doorSide === 'n' ? [0, 3] : s.doorSide === 's' ? [0, -3] : s.doorSide === 'w' ? [3, 0] : [-3, 0];
      const inside = { x: s.entrance.x + inward[0]!, z: s.entrance.z + inward[1]! };
      expect(world.getHeightAt(inside.x, inside.z)).toBeCloseTo(floor, 1);
      // Walls are well above step height everywhere that is not the doorway.
      const wallProbe = s.doorSide === 'n' ? { x: s.x + 6, z: z1 - 0.5 } : s.doorSide === 's' ? { x: s.x + 6, z: z0 + 0.5 } : s.doorSide === 'w' ? { x: x1 - 0.5, z: s.z + 4 } : { x: x0 + 0.5, z: s.z + 4 };
      expect(world.getHeightAt(wallProbe.x, wallProbe.z)).toBeGreaterThan(floor + 3);
      expect(world.terrain.structureLayer!.shellAt(s.x, s.z)?.id).toBe(s.id);
    }
  });

  it('navigation can walk from outside through the doorway into the cave', () => {
    const s = sites[0]!;
    const out = s.doorSide === 'n' ? [0, -9] : s.doorSide === 's' ? [0, 9] : s.doorSide === 'w' ? [-9, 0] : [9, 0];
    const start = { x: s.entrance.x + out[0]!, z: s.entrance.z + out[1]! };
    const goal = { x: s.x, z: s.z };
    const nav = world.navigation;
    const from = nav.nearestWalkable(start.x, start.z, 6);
    expect(from).not.toBeNull();
    const r = nav.findPath(from!, goal, { maxNodes: 3000 });
    expect(r.path.length).toBeGreaterThan(1);
    const end = r.path[r.path.length - 1]!;
    expect(Math.hypot(end.x - goal.x, end.z - goal.z)).toBeLessThan(5);
  });

  it('darkness is 0 outdoors, ramps behind the door and is deepest at the back', () => {
    const svc = world.caves;
    const s = sites[0]!;
    expect(svc.darknessAt(s.x + 500, s.z + 500)).toBe(0);
    expect(svc.siteAt(s.x + 500, s.z + 500)).toBeNull();
    expect(svc.siteAt(s.x, s.z)?.id).toBe(s.id);
    const back = s.doorSide === 'n' ? { x: s.x, z: s.bounds.z1 - 0.2 } : s.doorSide === 's' ? { x: s.x, z: s.bounds.z0 + 0.2 } : s.doorSide === 'w' ? { x: s.bounds.x1 - 0.2, z: s.z } : { x: s.bounds.x0 + 0.2, z: s.z };
    expect(svc.darknessAt(s.entrance.x, s.entrance.z)).toBeLessThan(0.1);
    expect(svc.darknessAt(back.x, back.z)).toBeGreaterThan(0.9);
    expect(svc.nearest(s.x + 30, s.z, 100)?.id).toBe(s.id);
    expect(svc.nearest(s.x + 5000, s.z, 100)).toBeNull();
    expect(svc.getSite(s.id)).toBe(s);
  });

  it('installing into a cached layer twice does not duplicate structures', () => {
    const t = new TerrainSampler(1337);
    const layer = new StructureLayer();
    t.setLayer(layer);
    const generated = generateCaveSites(t);
    installCaves(layer, generated);
    const count = layer.structureCount; const pads = layer.padCount;
    installCaves(layer, generated);
    expect(layer.structureCount).toBe(count);
    expect(layer.padCount).toBe(pads);
    expect(count).toBe(generated.length);
    expect(caveShell(generated[0]!).doors).toHaveLength(1);
    void getBattleWorld;
  });

  it('island terrain that overrides a cave removes it from the active set and announces the change', () => {
    const events = new EventBus<GameEvents>();
    const w = new WorldService(events, 1337);
    const changes: number[] = [];
    events.on('world:cavesChanged', ({ count }) => changes.push(count));
    const before = w.caves.sites.length;
    const target = w.caves.sites[0]!;
    w.setIslandPatches([{ id: 'test-island', x: target.x, z: target.z, radius: 60, seed: 5 }]);
    expect(w.caves.sites.length).toBe(before - 1);
    expect(w.caves.sites.some((s) => s.id === target.id)).toBe(false);
    expect(changes.at(-1)).toBe(before - 1);
    w.setIslandPatches([]);
    expect(w.caves.sites.length).toBe(before);
  });

  it('CaveService can be replaced in place', () => {
    const svc = new CaveService();
    expect(svc.sites).toHaveLength(0);
    svc.setSites(sites);
    expect(svc.sites).toBe(sites);
  });
});
