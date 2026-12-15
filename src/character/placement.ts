import type { Rng } from '@/core/Rng';

/** Minimal terrain queries needed to place content. */
export interface PlaceWorld {
  readonly seed: number;
  readonly halfSize: number;
  readonly waterLevel: number;
  readonly spawn: { x: number; z: number };
  getHeightAt(x: number, z: number): number;
  getSlopeAt(x: number, z: number): number;
  getRegionAt(x: number, z: number): string;
}

export interface Spot { x: number; z: number }

/** Finds a dry, gentle spot in an annulus around `centre`, away from `taken`. Deterministic for a given Rng state. */
export function findSpot(
  rng: Rng, world: PlaceWorld, minR: number, maxR: number, taken: readonly Spot[], opts: { spacing?: number; maxSlope?: number; centre?: Spot } = {},
): Spot | null {
  const spacing = opts.spacing ?? 28;
  const maxSlope = opts.maxSlope ?? 0.5;
  const c = opts.centre ?? world.spawn;
  const lim = world.halfSize - 40;
  for (let i = 0; i < 90; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(minR, maxR);
    const x = c.x + Math.cos(a) * r;
    const z = c.z + Math.sin(a) * r;
    if (Math.abs(x) > lim || Math.abs(z) > lim) continue;
    if (world.getHeightAt(x, z) < world.waterLevel + 0.8) continue;
    if (world.getSlopeAt(x, z) > maxSlope) continue;
    if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < spacing)) continue;
    return { x, z };
  }
  return null;
}

export const stableHash = (value: string): number => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
};
