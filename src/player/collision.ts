import { FeatureRenderer } from '@/world/FeatureRenderer';
import type { WorldFeature } from '@/shared/contracts/world';

export const PLAYER_RADIUS = 0.35;

/**
 * Pushes the position out of solid features (trees, rocks, ore, pillars) using circle-vs-circle.
 * Mutates and returns the same {x,z} object. Pure and allocation-free.
 */
export function resolveFeatureCollisions(pos: { x: number; z: number }, features: readonly WorldFeature[]): { x: number; z: number } {
  for (const f of features) {
    const r = FeatureRenderer.collisionRadius(f.kind, f.scale);
    if (r === 0) continue;
    const dx = pos.x - f.x;
    const dz = pos.z - f.z;
    const min = r + PLAYER_RADIUS;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2);
    if (d < 1e-5) {
      pos.x += min;
    } else {
      pos.x = f.x + (dx / d) * min;
      pos.z = f.z + (dz / d) * min;
    }
  }
  return pos;
}
