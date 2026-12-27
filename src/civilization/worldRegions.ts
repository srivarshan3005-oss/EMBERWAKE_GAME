import { REGIONS } from '@/shared/regions';
import type { RegionPort } from './regions';
import type { RegionId } from './tribes';
import type { Vec3 } from './types';

/** The parts of the walkable world this needs. */
export interface RegionTerrain {
  readonly seed: number;
  getRegionAt(x: number, z: number): string;
  isWater(x: number, z: number): boolean;
  getHeightAt(x: number, z: number): number;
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
  return {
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
