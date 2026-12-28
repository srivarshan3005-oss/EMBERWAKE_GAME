import { REGIONS } from '@/shared/regions';
import type { RegionPort } from './regions';
import { TRIBE_DEFS, type RegionId, type TribeId } from './tribes';
import type { Vec3 } from './types';

/** The parts of the walkable world this needs. */
export interface RegionTerrain {
  readonly seed: number;
  getRegionAt(x: number, z: number): string;
  isWater(x: number, z: number): boolean;
  getHeightAt(x: number, z: number): number;
}

/** No animal attacks the player this close to the start camp: covers basic resources (4-19 m) and the three nearest sleepers (36-92 m) on seeds 1337, 42, 2024. */
export const CAMP_SANCTUARY_M = 110;

/**
 * New settlers are left alone everywhere for this many civilization days (20 minutes each): the player cannot fight
 * animals, and the first revival (an estimated 25-45 minutes) needs a 227-345 m trip for clay.
 */
export const CAMP_GRACE_DAYS = 3;

/** Where animals leave the player alone: everywhere during the grace days, then only around the start camp. */
export function campShelter(spawn: { x: number; z: number }, day: number): { x: number; z: number; radius: number } {
  return { x: spawn.x, z: spawn.z, radius: day < CAMP_GRACE_DAYS ? Infinity : CAMP_SANCTUARY_M };
}

/** Marks saves whose animals already live in the walkable world's regions. */
export const WORLD_REGION_LAYOUT = 2;

/** Region lookup that agrees with the terrain the player walks on (used by wildlife). */
export function worldRegionPort(world: RegionTerrain): RegionPort & { readonly layout: number } {
  const anchor = (id: RegionId): { x: number; z: number } => REGIONS.find((r) => r.id === id)!.anchor;
  let seed: number | null = null;
  const water = new Map<RegionId, Vec3[]>();
  /** Up to three water points inside the region, nearest its anchor first. */
  const findWater = (id: RegionId): Vec3[] => {
    const c = anchor(id);
    const found: Vec3[] = [];
    for (let r = 0; r <= 320 && found.length < 3; r += 16) {
      const steps = Math.max(1, Math.ceil((Math.PI * 2 * r) / 24));
      for (let i = 0; i < steps && found.length < 3; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        if (world.isWater(x, z) && world.getRegionAt(x, z) === id && found.every((p) => Math.hypot(p.x - x, p.z - z) > 30)) found.push({ x, y: 0, z });
      }
    }
    return found;
  };
  const settled = new Map<string, { x: number; z: number }>();
  const settle = (id: RegionId, p: { x: number; z: number }): { x: number; z: number } => {
    const key = `${world.seed}|${id}|${p.x}|${p.z}`;
    let out = settled.get(key);
    if (out) return { ...out };
    const fits = (x: number, z: number): boolean => !world.isWater(x, z) && world.getRegionAt(x, z) === id;
    // Out from the wanted point first, then from the region's anchor (the coast's anchor is open sea).
    for (const from of [p, anchor(id)]) {
      for (let r = 0; r <= 400 && !out; r += 8) {
        const steps = Math.max(1, Math.ceil((Math.PI * 2 * r) / 12));
        for (let i = 0; i < steps && !out; i++) {
          const a = (i / steps) * Math.PI * 2;
          const x = from.x + Math.cos(a) * r, z = from.z + Math.sin(a) * r;
          if (fits(x, z)) out = { x, z };
        }
      }
      if (out) break;
    }
    out ??= { x: p.x, z: p.z };
    settled.set(key, out);
    return { ...out };
  };
  return {
    settle,
    layout: WORLD_REGION_LAYOUT,
    center: (id) => { const c = anchor(id); return { x: c.x, y: world.getHeightAt(c.x, c.z), z: c.z }; },
    regionAt: (x, z) => world.getRegionAt(x, z) as RegionId,
    waterPoints: (id) => {
      if (seed !== world.seed) { seed = world.seed; water.clear(); }
      let points = water.get(id);
      if (!points) { points = findWater(id); water.set(id, points); }
      return points.map((p) => ({ ...p }));
    },
  };
}

/** Tribe homes, each on dry ground inside its own region. */
export function worldTribeSites(port: RegionPort, world: RegionTerrain): Record<TribeId, Vec3> {
  return Object.fromEntries(TRIBE_DEFS.map((d) => {
    const c = port.center(d.region);
    const at = port.settle!(d.region, { x: c.x + 45, z: c.z - 35 });
    return [d.id, { x: at.x, y: world.getHeightAt(at.x, at.z), z: at.z }];
  })) as Record<TribeId, Vec3>;
}
