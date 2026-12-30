import type { RegionId } from '../types';

export type CaveSide = 'n' | 's' | 'e' | 'w';

/** A deterministic cave: a rock-walled chamber (collision via the structure layer) opening onto one side. */
export interface CaveSite {
  readonly id: string;
  readonly name: string;
  readonly region: RegionId;
  /** Centre of the chamber. */
  readonly x: number;
  readonly z: number;
  /** Walkable floor height (the terrain is flattened to this around the cave). */
  readonly floorY: number;
  /** Chamber bounds (outer wall faces). */
  readonly bounds: { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number };
  readonly doorSide: CaveSide;
  /** World position of the doorway centre on the floor. */
  readonly entrance: { readonly x: number; readonly z: number };
  /** Wall thickness. Interior floor starts this far inside the bounds. */
  readonly wallThickness: number;
}

/** Cave queries (owned by Claude 1). Caves are static per world seed and never saved. */
export interface ICaveService {
  readonly sites: readonly CaveSite[];
  getSite(id: string): CaveSite | undefined;
  /** The cave whose footprint contains (x, z), or null. */
  siteAt(x: number, z: number): CaveSite | null;
  /** Nearest cave to a point within `maxDistance` (default 400), or null. */
  nearest(x: number, z: number, maxDistance?: number): CaveSite | null;
  /** 0 = open air, 1 = deep inside a cave. Ramps up over the first few units behind the doorway. */
  darknessAt(x: number, z: number): number;
}
