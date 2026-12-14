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

/** Axis-aligned solid volume (building footprint) the player cannot walk through below `top`. */
export interface SolidBox { minX: number; maxX: number; minZ: number; maxZ: number; top: number }

/** Pushes a position out of solid boxes along the axis of least penetration. Allocation-free. */
export function resolveSolidBoxes(pos: { x: number; z: number }, y: number, boxes: readonly SolidBox[], radius = PLAYER_RADIUS): { x: number; z: number } {
  for (const b of boxes) {
    if (y >= b.top - 0.2) continue; // standing on or above the roof line
    const minX = b.minX - radius; const maxX = b.maxX + radius; const minZ = b.minZ - radius; const maxZ = b.maxZ + radius;
    if (pos.x <= minX || pos.x >= maxX || pos.z <= minZ || pos.z >= maxZ) continue;
    const left = pos.x - minX; const right = maxX - pos.x; const back = pos.z - minZ; const front = maxZ - pos.z;
    const m = Math.min(left, right, back, front);
    if (m === left) pos.x = minX; else if (m === right) pos.x = maxX; else if (m === back) pos.z = minZ; else pos.z = maxZ;
  }
  return pos;
}

/** True when a point is inside a solid box volume (used by the camera). */
export function insideSolidBox(x: number, y: number, z: number, boxes: readonly SolidBox[]): boolean {
  for (const b of boxes) if (y < b.top && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
  return false;
}
