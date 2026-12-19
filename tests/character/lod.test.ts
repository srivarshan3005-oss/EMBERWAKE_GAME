import { describe, expect, it } from 'vitest';
import { LOD_ANIM_INTERVAL, LOD_DISTANCES, LOD_HYSTERESIS, selectCharacterLod } from '@/character/lod';
import type { CharacterQuality } from '@/character/lod';
import { geoKey, specForLod, triangleCount } from '@/character/geometrySpec';
import type { GeoSpec } from '@/character/geometrySpec';

const QUALITIES: CharacterQuality[] = ['low', 'medium', 'high'];

describe('character LOD selection', () => {
  it('uses three levels ordered by distance for every quality tier', () => {
    for (const q of QUALITIES) {
      const t = LOD_DISTANCES[q];
      expect(selectCharacterLod(1, q).lod).toBe(0);
      expect(selectCharacterLod(t.lod1 + 0.5, q).lod).toBe(1);
      expect(selectCharacterLod(t.lod2 + 0.5, q).lod).toBe(2);
      expect(selectCharacterLod(t.cull + 1, q).culled).toBe(true);
      expect(selectCharacterLod(t.lod2 + 0.5, q).culled).toBe(false);
      expect(t.lod1).toBeLessThan(t.lod2);
      expect(t.lod2).toBeLessThan(t.cull);
    }
  });
  it('lower quality switches to cheaper levels sooner', () => {
    expect(LOD_DISTANCES.low.lod1).toBeLessThan(LOD_DISTANCES.medium.lod1);
    expect(LOD_DISTANCES.medium.lod1).toBeLessThan(LOD_DISTANCES.high.lod1);
    expect(selectCharacterLod(15, 'low').lod).toBe(1);
    expect(selectCharacterLod(15, 'high').lod).toBe(0);
  });
  it('applies hysteresis so a character on a boundary does not flicker', () => {
    const t = LOD_DISTANCES.medium;
    const justInside = t.lod1 * (1 - LOD_HYSTERESIS / 2);
    // Coming from LOD 1, a point just inside the boundary stays at LOD 1; from LOD 0 it stays at LOD 0.
    expect(selectCharacterLod(justInside, 'medium', 1).lod).toBe(1);
    expect(selectCharacterLod(justInside, 'medium', 0).lod).toBe(0);
    expect(selectCharacterLod(t.lod1 * (1 - LOD_HYSTERESIS) - 0.1, 'medium', 1).lod).toBe(0);
    const outer = t.lod2 * (1 - LOD_HYSTERESIS / 2);
    expect(selectCharacterLod(outer, 'medium', 2).lod).toBe(2);
    expect(selectCharacterLod(outer, 'medium', 1).lod).toBe(1);
  });
  it('treats invalid distances as far away and never throws', () => {
    expect(selectCharacterLod(NaN, 'high').lod).toBe(2);
    expect(selectCharacterLod(-5, 'high').lod).toBe(0);
    expect(selectCharacterLod(Infinity, 'high').culled).toBe(true);
  });
  it('samples far animation at a reduced rate', () => {
    expect(LOD_ANIM_INTERVAL[0]).toBe(0);
    expect(LOD_ANIM_INTERVAL[1]).toBeGreaterThan(0);
    expect(LOD_ANIM_INTERVAL[2]).toBeGreaterThan(LOD_ANIM_INTERVAL[1]);
  });
});

describe('geometry specs', () => {
  const specs: GeoSpec[] = [
    { t: 'sphere', w: 20, h: 14 }, { t: 'capsule', r: 0.1, l: 0.3, cap: 4, seg: 10 },
    { t: 'cyl', rt: 0.3, rb: 0.3, h: 0.02, seg: 20 }, { t: 'cone', r: 0.05, h: 0.2, seg: 6 }, { t: 'box', w: 1, h: 1, d: 1 },
  ];
  it('produces stable, unique keys', () => {
    expect(geoKey(specs[0] as GeoSpec)).toBe(geoKey({ t: 'sphere', w: 20, h: 14 }));
    expect(new Set(specs.map(geoKey)).size).toBe(specs.length);
  });
  it('reduces triangles at every level and never to zero', () => {
    for (const s of specs) {
      const t0 = triangleCount(specForLod(s, 0)); const t1 = triangleCount(specForLod(s, 1)); const t2 = triangleCount(specForLod(s, 2));
      expect(t0).toBeGreaterThanOrEqual(t1);
      expect(t1).toBeGreaterThanOrEqual(t2);
      expect(t2).toBeGreaterThan(0);
    }
    const sphere = specs[0] as GeoSpec;
    expect(triangleCount(specForLod(sphere, 2))).toBeLessThan(triangleCount(sphere) / 2);
  });
  it('leaves LOD 0 untouched', () => {
    for (const s of specs) expect(specForLod(s, 0)).toBe(s);
  });
});
