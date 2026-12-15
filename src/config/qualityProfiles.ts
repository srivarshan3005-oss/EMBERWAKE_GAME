import type { QualityProfile, QualityTier } from '@/shared/contracts/engine';

/**
 * Single source of truth for graphics tiers. Boot configuration (`createGameConfig`), the renderer setup in
 * `Game` and the runtime `GraphicsController` all read this table, so a tier means the same thing everywhere.
 */
export const QUALITY_PROFILES: Readonly<Record<QualityTier, QualityProfile>> = {
  low: { viewDistanceChunks: 3, maxPixelRatio: 1.0, shadows: false, antialias: false },
  medium: { viewDistanceChunks: 5, maxPixelRatio: 1.35, shadows: false, antialias: true },
  high: { viewDistanceChunks: 6, maxPixelRatio: 1.75, shadows: true, antialias: true },
};

export const QUALITY_ORDER: readonly QualityTier[] = ['low', 'medium', 'high'];

/** Camera far plane for a view distance (in chunks). */
export function farPlaneFor(viewDistanceChunks: number): number {
  return viewDistanceChunks * 64 + 256;
}

export const MIN_RESOLUTION_SCALE = 0.6;
/** Rendering rate while nothing is simulating (menus, pause, results): saves battery on phones. */
export const IDLE_FPS = 30;
