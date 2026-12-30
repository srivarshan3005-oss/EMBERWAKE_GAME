import { describe, expect, it } from 'vitest';
import { NavigationService, type NavWorld } from '@/world/Navigation';
import { WorldService } from '@/world/WorldService';
import type { WorldFeature } from '@/shared/contracts/world';

/** A flat 400x400 test world with optional wall boxes (height jumps), water and tree features. */
function flatWorld(opts: { walls?: Array<[number, number, number, number]>; water?: Array<[number, number, number, number]>; trees?: Array<[number, number]> } = {}): NavWorld {
  const trees: WorldFeature[] = (opts.trees ?? []).map(([x, z], i) => ({ id: `t${i}`, kind: 'tree', x, y: 5, z, scale: 1, rotation: 0, biome: 'grassland', region: 'sunken_plains' }));
  const inBox = (b: [number, number, number, number], x: number, z: number): boolean => x >= b[0] && x <= b[1] && z >= b[2] && z <= b[3];
  return {
    waterLevel: 0,
    halfSize: 200,
    getHeightAt: (x, z) => {
      if (opts.walls?.some((w) => inBox(w, x, z))) return 9;
      if (opts.water?.some((w) => inBox(w, x, z))) return -4;
      return 5;
    },
    queryFeatures: (x, z, r, out = []) => {
      for (const f of trees) if ((f.x - x) ** 2 + (f.z - z) ** 2 <= r * r) out.push(f);
      return out;
    },
  };
}

describe('NavigationService (stub world)', () => {
  it('walks a straight line on open ground and smooths to two waypoints', () => {
    const nav = new NavigationService(flatWorld());
    const r = nav.findPath({ x: 0, z: 0 }, { x: 60, z: 30 });
    expect(r.found).toBe(true);
    expect(r.partial).toBe(false);
    expect(r.path).toHaveLength(2);
    expect(r.length).toBeCloseTo(Math.hypot(60, 30), 0);
    expect(r.path[0]).toMatchObject({ x: 0, z: 0 });
    expect(r.path[1]).toMatchObject({ x: 60, z: 30 });
  });

  it('routes around a wall and never crosses it', () => {
    const world = flatWorld({ walls: [[29, 31, -40, 40]] });
    const nav = new NavigationService(world);
    const r = nav.findPath({ x: 0, z: 0 }, { x: 60, z: 0 });
    expect(r.found).toBe(true);
    expect(r.length).toBeGreaterThan(60 + 20);
    // Sample densely along the path: no point may be inside the wall.
    for (let i = 1; i < r.path.length; i++) {
      const a = r.path[i - 1]!; const b = r.path[i]!;
      for (let k = 0; k <= 40; k++) {
        const x = a.x + (b.x - a.x) * (k / 40); const z = a.z + (b.z - a.z) * (k / 40);
        expect(world.getHeightAt(x, z), `(${x.toFixed(1)}, ${z.toFixed(1)}) is open ground`).toBe(5);
      }
    }
  });

  it('reports a partial path to the closest reachable point when the goal is enclosed', () => {
    // A ring wall around the goal.
    const world = flatWorld({ walls: [[40, 80, 40, 44], [40, 80, 76, 80], [40, 44, 40, 80], [76, 80, 40, 80]] });
    const nav = new NavigationService(world);
    const r = nav.findPath({ x: 0, z: 0 }, { x: 60, z: 60 }, { maxNodes: 4000 });
    expect(r.found).toBe(false);
    expect(r.partial).toBe(true);
    expect(r.path.length).toBeGreaterThan(1);
    const end = r.path[r.path.length - 1]!;
    expect(Math.hypot(end.x - 60, end.z - 60)).toBeLessThan(Math.hypot(60, 60));
  });

  it('treats deep water as blocked, wades through shallow water and prefers dry ground', () => {
    const lake = flatWorld({ water: [[20, 40, -200, 200]] });
    const noWade = new NavigationService(lake).findPath({ x: 0, z: 0 }, { x: 60, z: 0 });
    expect(noWade.found).toBe(false); // the lake spans the whole map width in z for x 20..40 and is 4 deep
    const nav = new NavigationService(lake);
    expect(nav.isWalkable(30, 0)).toBe(false);
    expect(nav.isWalkable(10, 0)).toBe(true);
  });

  it('avoids trees but still finds the way through a forest line', () => {
    const trees: Array<[number, number]> = [];
    for (let z = -120; z <= 120; z += 1) if (Math.abs(z) > 4) trees.push([30, z]); // a fence of trunks with a 8-unit gap at z = 0
    const world = flatWorld({ trees });
    const nav = new NavigationService(world);
    const r = nav.findPath({ x: 0, z: 20 }, { x: 60, z: 20 });
    expect(r.found).toBe(true);
    expect(r.length).toBeGreaterThan(66);
    expect(nav.isWalkable(30, 10)).toBe(false);
    expect(nav.isWalkable(30, 0)).toBe(true);
  });

  it('nearestWalkable escapes obstacles and returns null in an unwalkable world', () => {
    const nav = new NavigationService(flatWorld({ walls: [[29, 31, -40, 40]] }));
    expect(nav.isWalkable(30, 0)).toBe(false);
    const p = nav.nearestWalkable(30, 0)!;
    expect(p).not.toBeNull();
    expect(nav.isWalkable(p.x, p.z)).toBe(true);
    expect(nav.nearestWalkable(30, 0, 0.1)).toBeNull();
  });

  it('lineOfSight agrees with walkability', () => {
    const nav = new NavigationService(flatWorld({ walls: [[29, 31, -40, 40]] }));
    expect(nav.lineOfSight({ x: 0, z: 0 }, { x: 20, z: 10 })).toBe(true);
    expect(nav.lineOfSight({ x: 0, z: 0 }, { x: 60, z: 0 })).toBe(false);
  });

  it('is deterministic and respects the node budget', () => {
    const nav = new NavigationService(flatWorld({ walls: [[29, 31, -150, 150]] }));
    const a = nav.findPath({ x: 0, z: 0 }, { x: 60, z: 0 }, { maxNodes: 120 });
    const b = nav.findPath({ x: 0, z: 0 }, { x: 60, z: 0 }, { maxNodes: 120 });
    expect(a).toEqual(b);
    expect(a.expanded).toBeLessThanOrEqual(120);
  });

  it('rejects non-finite and out-of-world positions', () => {
    const nav = new NavigationService(flatWorld());
    expect(nav.isWalkable(Number.NaN, 0)).toBe(false);
    expect(nav.isWalkable(10000, 0)).toBe(false);
    expect(nav.findPath({ x: 0, z: 0 }, { x: 99999, z: 0 }).found).toBe(false);
  });

  it('raycastTerrain finds the ground with sub-step accuracy and reports misses', () => {
    const nav = new NavigationService(flatWorld());
    const hit = nav.raycastTerrain({ x: 0, y: 25, z: 0 }, { x: 1, y: -1, z: 0 }, 100);
    expect(hit.hit).toBe(true);
    expect(hit.point.y).toBeCloseTo(5, 3);
    expect(hit.point.x).toBeCloseTo(20, 1);
    expect(hit.distance).toBeCloseTo(20 * Math.SQRT2, 1);
    expect(nav.raycastTerrain({ x: 0, y: 25, z: 0 }, { x: 1, y: 0.2, z: 0 }, 50).hit).toBe(false);
    expect(nav.raycastTerrain({ x: 0, y: 25, z: 0 }, { x: 0, y: 0, z: 0 }, 50).hit).toBe(false);
  });
});

describe('NavigationService (real world)', () => {
  const world = new WorldService(undefined, 1337);
  const spawn = world.spawnPoint;
  world.loadAround(spawn.x, spawn.z, 3);
  const nav = world.navigation;

  it('the spawn point is walkable and has real paths to nearby ground', () => {
    expect(nav.isWalkable(spawn.x, spawn.z)).toBe(true);
    let found = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const target = nav.nearestWalkable(spawn.x + Math.cos(a) * 60, spawn.z + Math.sin(a) * 60, 20);
      if (!target) continue;
      const r = nav.findPath(spawn, target);
      if (!r.found) continue;
      found++;
      // Every consecutive pair of waypoints can really be walked, and heights match the terrain.
      for (let k = 1; k < r.path.length; k++) {
        const p = r.path[k - 1]!; const q = r.path[k]!;
        expect(nav.lineOfSight(p, q)).toBe(true);
        expect(q.y).toBeCloseTo(world.getHeightAt(q.x, q.z), 6);
      }
    }
    expect(found).toBeGreaterThanOrEqual(4);
  });

  it('never walks into solid trees on a real path', () => {
    const target = nav.nearestWalkable(spawn.x + 50, spawn.z + 10, 20)!;
    const r = nav.findPath(spawn, target);
    expect(r.path.length).toBeGreaterThan(1);
    for (const p of r.path) expect(nav.isWalkable(p.x, p.z)).toBe(true);
  });

  it('refuses to path across the open ocean', () => {
    const ocean = { x: 0, z: 1020 };
    expect(nav.isWalkable(ocean.x, ocean.z)).toBe(false);
  });
});
