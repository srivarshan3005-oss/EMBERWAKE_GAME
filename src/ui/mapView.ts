/** Pure map-window maths: which world rectangle the map canvas shows. */
export const MAP_ZOOM_MIN = 1;
export const MAP_ZOOM_MAX = 6;
export const MINIMAP_SPAN = 160;

export const clampZoom = (z: number): number => (Number.isFinite(z) ? Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, z)) : MAP_ZOOM_MIN);

export interface MapWindow { cx: number; cz: number; span: number }

/**
 * Minimap: a fixed window around the player. Full map: the whole world at zoom 1; zoomed in, the window follows the
 * player and is clamped so it never scrolls past the world edge.
 */
export function mapWindow(full: boolean, zoom: number, player: { x: number; z: number }, worldSize: number): MapWindow {
  if (!full) return { cx: player.x, cz: player.z, span: MINIMAP_SPAN };
  const z = clampZoom(zoom);
  const span = worldSize / z;
  if (z === 1) return { cx: 0, cz: 0, span };
  const limit = Math.max(0, (worldSize - span) / 2);
  return { cx: Math.min(limit, Math.max(-limit, player.x)), cz: Math.min(limit, Math.max(-limit, player.z)), span };
}

/** World -> canvas pixel for a window. */
export function toCanvas(w: MapWindow, size: number, x: number, z: number): [number, number] {
  return [((x - w.cx) / w.span + 0.5) * size, ((z - w.cz) / w.span + 0.5) * size];
}

/** Regions whose ground holds Clay Banks. */
export const CLAY_REGIONS: readonly string[] = ['silverflow_basin', 'mistveil_wetlands', 'endless_coast'];

/**
 * Nearest dry point inside a clay-bearing region, searched outward from `from` in rings.
 * Banks are placed per 8 m cell, so the search only accepts a point with the same region 24 m further out.
 */
export function findClayHint(
  from: { x: number; z: number },
  world: { getRegionAt(x: number, z: number): string; isWater(x: number, z: number): boolean; halfSize: number },
): { x: number; z: number } | null {
  const fits = (x: number, z: number): boolean =>
    Math.abs(x) < world.halfSize && Math.abs(z) < world.halfSize && CLAY_REGIONS.includes(world.getRegionAt(x, z)) && !world.isWater(x, z);
  for (let r = 16; r < world.halfSize * 2; r += 16) {
    const steps = Math.ceil((Math.PI * 2 * r) / 16);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      if (fits(from.x + c * r, from.z + s * r) && fits(from.x + c * (r + 24), from.z + s * (r + 24))) {
        return { x: from.x + c * (r + 24), z: from.z + s * (r + 24) };
      }
    }
  }
  return null;
}
