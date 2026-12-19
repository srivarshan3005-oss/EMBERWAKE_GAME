import { describe, expect, it } from 'vitest';
import { MAP_ZOOM_MAX, MINIMAP_SPAN, clampZoom, mapWindow, toCanvas } from '@/ui/mapView';

describe('map window', () => {
  it('minimap follows the player with a fixed span', () => {
    expect(mapWindow(false, 5, { x: 30, z: -12 }, 1000)).toEqual({ cx: 30, cz: -12, span: MINIMAP_SPAN });
  });
  it('full map at zoom 1 shows the whole world centred on the origin', () => {
    expect(mapWindow(true, 1, { x: 200, z: 100 }, 1000)).toEqual({ cx: 0, cz: 0, span: 1000 });
  });
  it('zoomed full map follows the player but never scrolls past the world edge', () => {
    const w = mapWindow(true, 4, { x: 490, z: -490 }, 1000);
    expect(w.span).toBe(250); expect(w.cx).toBe(375); expect(w.cz).toBe(-375);
    expect(mapWindow(true, 4, { x: 10, z: 20 }, 1000)).toMatchObject({ cx: 10, cz: 20 });
  });
  it('clamps and sanitises zoom', () => {
    expect(clampZoom(0.1)).toBe(1); expect(clampZoom(99)).toBe(MAP_ZOOM_MAX); expect(clampZoom(Number.NaN)).toBe(1);
  });
  it('maps the window centre to the canvas centre', () => {
    const w = mapWindow(true, 2, { x: 100, z: 50 }, 1000);
    expect(toCanvas(w, 320, 100, 50)).toEqual([160, 160]);
  });
});
