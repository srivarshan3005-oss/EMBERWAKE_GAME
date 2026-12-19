/**
 * Describes the primitive geometries used by procedural characters as plain data, so identical
 * shapes can be shared between every character and re-tessellated per level of detail.
 * Pure TypeScript: no Three.js.
 */
export type CharacterLod = 0 | 1 | 2;

export type GeoSpec =
  | { t: 'sphere'; w: number; h: number }
  | { t: 'box'; w: number; h: number; d: number }
  | { t: 'capsule'; r: number; l: number; cap: number; seg: number }
  | { t: 'cyl'; rt: number; rb: number; h: number; seg: number }
  | { t: 'cone'; r: number; h: number; seg: number };

const n = (v: number): string => (Math.round(v * 10000) / 10000).toString();

/** Stable cache key. Equal specs always produce equal keys. */
export function geoKey(s: GeoSpec): string {
  switch (s.t) {
    case 'sphere': return `sph:${s.w}x${s.h}`;
    case 'box': return `box:${n(s.w)}x${n(s.h)}x${n(s.d)}`;
    case 'capsule': return `cap:${n(s.r)}x${n(s.l)}:${s.cap}x${s.seg}`;
    case 'cyl': return `cyl:${n(s.rt)}x${n(s.rb)}x${n(s.h)}:${s.seg}`;
    case 'cone': return `cone:${n(s.r)}x${n(s.h)}:${s.seg}`;
  }
}

const scaled = (v: number, f: number, min: number): number => Math.max(min, Math.round(v * f));

/** Re-tessellates a spec for a level of detail. LOD 0 returns the spec unchanged. */
export function specForLod(s: GeoSpec, lod: CharacterLod): GeoSpec {
  if (lod === 0) return s;
  const f = lod === 1 ? 0.62 : 0.4;
  switch (s.t) {
    case 'sphere': return { t: 'sphere', w: scaled(s.w, f, lod === 1 ? 8 : 6), h: scaled(s.h, f, lod === 1 ? 6 : 4) };
    case 'capsule': return { t: 'capsule', r: s.r, l: s.l, cap: lod === 1 ? Math.max(2, s.cap - 1) : 1, seg: scaled(s.seg, lod === 1 ? 0.7 : 0.5, lod === 1 ? 6 : 4) };
    case 'cyl': return { ...s, seg: scaled(s.seg, f, lod === 1 ? 6 : 4) };
    case 'cone': return { ...s, seg: scaled(s.seg, f, lod === 1 ? 5 : 3) };
    case 'box': return s;
  }
}

/** Approximate triangle count of a spec (used for budgets and tests, not for rendering). */
export function triangleCount(s: GeoSpec): number {
  switch (s.t) {
    case 'sphere': return Math.max(0, 2 * s.w * (s.h - 1));
    case 'box': return 12;
    case 'capsule': return 2 * s.seg * (2 * s.cap + 1);
    case 'cyl': return 4 * s.seg;
    case 'cone': return 2 * s.seg;
  }
}
