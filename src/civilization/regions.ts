import type { RegionId } from './tribes';
import type { Vec3 } from './types';

export type Biome = 'jungle' | 'mountain' | 'river' | 'coast' | 'grassland' | 'wetland' | 'ruins';
export const REGION_IDS: readonly RegionId[] = ['verdant_expanse', 'ironback_highlands', 'silverflow_basin', 'endless_coast', 'sunken_plains', 'mistveil_wetlands', 'forgotten_reach'];

export interface RegionDef { id: RegionId; name: string; biome: Biome; center: Vec3; radius: number; water: Vec3[] }

const v = (x: number, z: number): Vec3 => ({ x, y: 0, z });

/** Default layout (arbitrary world coordinates, settlement near the origin in the Sunken Plains). */
export const REGION_DEFS: readonly RegionDef[] = [
  { id: 'verdant_expanse', name: 'Verdant Expanse', biome: 'jungle', center: v(260, -180), radius: 180, water: [v(290, -150)] },
  { id: 'ironback_highlands', name: 'Ironback Highlands', biome: 'mountain', center: v(40, 380), radius: 180, water: [v(70, 350)] },
  { id: 'silverflow_basin', name: 'Silverflow Basin', biome: 'river', center: v(-300, 120), radius: 180, water: [v(-270, 150), v(-330, 90)] },
  { id: 'endless_coast', name: 'Endless Coast', biome: 'coast', center: v(-420, -40), radius: 180, water: [v(-490, -40)] },
  { id: 'sunken_plains', name: 'Sunken Plains', biome: 'grassland', center: v(0, 0), radius: 200, water: [v(40, 30)] },
  { id: 'mistveil_wetlands', name: 'Mistveil Wetlands', biome: 'wetland', center: v(-180, -320), radius: 180, water: [v(-150, -300), v(-210, -340)] },
  { id: 'forgotten_reach', name: 'Forgotten Reach', biome: 'ruins', center: v(420, 260), radius: 180, water: [v(450, 230)] },
];

/** Owned by Claude 1 in the real game; this default layout is a Voronoi split by region centre. */
export interface RegionPort {
  /** Set by a port that agrees with the walkable world; saves record it so positions are moved once. */
  readonly layout?: number;
  /** The nearest sensible (dry, in-region) spot to a wanted point. */
  settle?(region: RegionId, p: { x: number; z: number }): { x: number; z: number };
  regionAt(x: number, z: number): RegionId;
  waterPoints(region: RegionId): Vec3[];
  center(region: RegionId): Vec3;
}

export class RegionLayout implements RegionPort {
  private readonly defs = new Map<RegionId, RegionDef>();
  constructor(defs: readonly RegionDef[] = REGION_DEFS) { for (const d of defs) this.defs.set(d.id, d); }
  def(id: RegionId): RegionDef { const d = this.defs.get(id); if (!d) throw new Error(`Unknown region ${id}`); return d; }
  all(): RegionDef[] { return [...this.defs.values()]; }
  center(id: RegionId): Vec3 { return { ...this.def(id).center }; }
  waterPoints(id: RegionId): Vec3[] { return this.def(id).water.map((w) => ({ ...w })); }
  regionAt(x: number, z: number): RegionId {
    let best: RegionId = 'sunken_plains', bd = Infinity;
    for (const d of this.defs.values()) {
      const dd = (d.center.x - x) ** 2 + (d.center.z - z) ** 2;
      if (dd < bd) { bd = dd; best = d.id; }
    }
    return best;
  }
}
