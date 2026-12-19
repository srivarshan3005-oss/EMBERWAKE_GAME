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
