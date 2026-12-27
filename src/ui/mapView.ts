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

/** Water deeper than this makes the player swim (matches the player motor). */
export const SWIM_DEPTH = 1.1;

/**
 * True when `to` can be reached from `from` without swimming: a flood fill over a 4 m terrain grid.
 * Terrain water only (trees and slopes are walked around or climbed); the search stops 400 m outside the two points.
 */
export function hasDryRoute(
  from: { x: number; z: number },
  to: { x: number; z: number },
  world: { getHeightAt(x: number, z: number): number; waterLevel: number; halfSize: number },
): boolean {
  const cell = 4;
  const margin = 400;
  const minX = Math.max(-world.halfSize, Math.min(from.x, to.x) - margin);
  const minZ = Math.max(-world.halfSize, Math.min(from.z, to.z) - margin);
  const width = Math.floor((Math.min(world.halfSize, Math.max(from.x, to.x) + margin) - minX) / cell) + 1;
  const depth = Math.floor((Math.min(world.halfSize, Math.max(from.z, to.z) + margin) - minZ) / cell) + 1;
  const seen = new Uint8Array(width * depth);
  const index = (p: { x: number; z: number }): number => Math.round((p.z - minZ) / cell) * width + Math.round((p.x - minX) / cell);
  const goal = index(to);
  const open = [index(from)];
  seen[open[0]!] = 1;
  while (open.length > 0) {
    const i = open.pop()!;
    if (i === goal) return true;
    const cx = i % width;
    const cz = (i - cx) / width;
    for (const [nx, nz] of [[cx + 1, cz], [cx - 1, cz], [cx, cz + 1], [cx, cz - 1]] as const) {
      const n = nz * width + nx;
      if (nx < 0 || nz < 0 || nx >= width || nz >= depth || seen[n]) continue;
      seen[n] = 1;
      if (world.waterLevel - world.getHeightAt(minX + nx * cell, minZ + nz * cell) <= SWIM_DEPTH) open.push(n);
    }
  }
  return false;
}

/** The map label for the clay marker. */
export function clayLabel(
  from: { x: number; z: number },
  hint: { x: number; z: number },
  world: Parameters<typeof hasDryRoute>[2],
): string {
  return hasDryRoute(from, hint, world) ? 'Clay banks' : 'Clay banks (swim)';
}
