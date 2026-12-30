import type { FeatureKind } from '@/shared/types';

/** Collision radius of a solid feature (0 = walk-through). Pure so navigation and tests need no rendering code. */
export function featureCollisionRadius(kind: FeatureKind, scale: number): number {
  switch (kind) {
    case 'tree': return 0.32 * scale;
    case 'rock': return 0.55 * scale;
    case 'ore_outcrop': return 0.7 * scale;
    case 'ruin_pillar': return 0.5 * scale;
    case 'cactus': return 0.32 * scale;
    default: return 0;
  }
}
