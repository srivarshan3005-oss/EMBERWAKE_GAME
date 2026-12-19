import { describe, expect, it } from 'vitest';
import { CHUNK_SEGMENTS, CHUNK_SIZE } from '@/config/constants';
import { TerrainSampler } from '@/world/TerrainSampler';
import { buildChunkGeometry, chunkMeshCounts, MAX_TERRAIN_LOD, segmentsForLod } from '@/world/TerrainMesher';

const t = new TerrainSampler(1337);

describe('terrain LOD meshing', () => {
  it('level 0 is the unchanged full-resolution mesh (no skirt)', () => {
    const g = buildChunkGeometry(t, 2, -3);
    expect(g.getAttribute('position').count).toBe((CHUNK_SEGMENTS + 1) ** 2);
    expect(g.getIndex()!.count).toBe(CHUNK_SEGMENTS ** 2 * 6);
    expect(chunkMeshCounts(0).triangles).toBe(CHUNK_SEGMENTS ** 2 * 2);
  });

  it('each LOD level has the documented vertex/index counts and far fewer triangles', () => {
    let prev = Infinity;
    for (let lod = 0; lod <= MAX_TERRAIN_LOD; lod++) {
      const g = buildChunkGeometry(t, 1, 1, lod);
      const c = chunkMeshCounts(lod);
      expect(g.getAttribute('position').count).toBe(c.vertices);
      expect(g.getIndex()!.count).toBe(c.indices);
      expect(c.triangles).toBeLessThan(prev);
      prev = c.triangles;
    }
    expect(segmentsForLod(1)).toBe(CHUNK_SEGMENTS / 2);
    expect(segmentsForLod(2)).toBe(CHUNK_SEGMENTS / 4);
    expect(chunkMeshCounts(2).triangles).toBeLessThan(chunkMeshCounts(0).triangles / 8);
  });

  it('clamps out-of-range LOD levels instead of throwing', () => {
    expect(buildChunkGeometry(t, 0, 0, 99).getAttribute('position').count).toBe(chunkMeshCounts(MAX_TERRAIN_LOD).vertices);
    expect(buildChunkGeometry(t, 0, 0, -4).getAttribute('position').count).toBe(chunkMeshCounts(0).vertices);
  });

  it('coarse vertices lie exactly on the real terrain and match LOD 0 at the same positions', () => {
    const fine = buildChunkGeometry(t, 5, 4, 0);
    const coarse = buildChunkGeometry(t, 5, 4, 1);
    const n1 = segmentsForLod(1);
    const pf = fine.getAttribute('position');
    const pc = coarse.getAttribute('position');
    for (let i = 0; i <= n1; i += 3) {
      for (let j = 0; j <= n1; j += 3) {
        const vc = i * (n1 + 1) + j;
        const vf = i * 2 * (CHUNK_SEGMENTS + 1) + j * 2;
        expect(pc.getX(vc)).toBeCloseTo(pf.getX(vf), 4);
        expect(pc.getZ(vc)).toBeCloseTo(pf.getZ(vf), 4);
        expect(pc.getY(vc)).toBeCloseTo(pf.getY(vf), 3);
      }
    }
  });

  it('keeps the surface of equal-LOD neighbours seamless', () => {
    for (const lod of [1, 2]) {
      const n = segmentsForLod(lod);
      const a = buildChunkGeometry(t, 3, 4, lod).getAttribute('position');
      const b = buildChunkGeometry(t, 4, 4, lod).getAttribute('position');
      for (let j = 0; j <= n; j++) expect(a.getY(n * (n + 1) + j)).toBeCloseTo(b.getY(j), 4);
    }
  });

  it('skirts hang below the border and face away from the chunk (so back-face culling keeps them visible from outside)', () => {
    for (const lod of [1, 2]) {
      const n = segmentsForLod(lod);
      const g = buildChunkGeometry(t, 6, -2, lod);
      const pos = g.getAttribute('position');
      const idx = g.getIndex()!;
      const surfaceTris = n * n * 2;
      const centre = CHUNK_SIZE / 2;
      let skirtTris = 0;
      for (let tri = surfaceTris; tri < idx.count / 3; tri++) {
        const a = idx.getX(tri * 3); const b = idx.getX(tri * 3 + 1); const c = idx.getX(tri * 3 + 2);
        const ux = pos.getX(b) - pos.getX(a); const uy = pos.getY(b) - pos.getY(a); const uz = pos.getZ(b) - pos.getZ(a);
        const vx = pos.getX(c) - pos.getX(a); const vy = pos.getY(c) - pos.getY(a); const vz = pos.getZ(c) - pos.getZ(a);
        const nx = uy * vz - uz * vy; const ny = uz * vx - ux * vz; const nz = ux * vy - uy * vx;
        const mx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 - centre;
        const mz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 - centre;
        // Outward = same direction as the offset from the chunk centre; skirts are (nearly) vertical walls.
        expect(nx * mx + nz * mz, `skirt triangle ${tri} (lod ${lod}) faces outward`).toBeGreaterThan(0);
        expect(Math.abs(ny)).toBeLessThan(Math.hypot(nx, nz) + 1e-3);
        skirtTris++;
      }
      expect(skirtTris).toBe(4 * n * 2);
      // Every skirt vertex hangs exactly `drop` below a surface vertex with the same x/z.
      const V = (n + 1) ** 2;
      const drop = 3 * (1 << lod);
      const surface = new Map<string, number>();
      for (let v = 0; v < V; v++) surface.set(`${pos.getX(v).toFixed(3)},${pos.getZ(v).toFixed(3)}`, pos.getY(v));
      for (let v = V; v < pos.count; v++) {
        const top = surface.get(`${pos.getX(v).toFixed(3)},${pos.getZ(v).toFixed(3)}`);
        expect(top).toBeDefined();
        expect(pos.getY(v)).toBeCloseTo((top as number) - drop, 3);
      }
    }
  });

  it('is deterministic and every coordinate is finite', () => {
    for (const lod of [0, 1, 2]) {
      const a = buildChunkGeometry(t, -7, 9, lod).getAttribute('position').array as Float32Array;
      const b = buildChunkGeometry(new TerrainSampler(1337), -7, 9, lod).getAttribute('position').array as Float32Array;
      expect(Array.from(a)).toEqual(Array.from(b));
      for (const v of a) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('colours the shoreline: the waterline band is lighter than sand just above it', () => {
    let foam: number | null = null; let sand: number | null = null;
    for (let cx = -3; cx <= 3 && (foam === null || sand === null); cx++) {
      for (let cz = 11; cz <= 15 && (foam === null || sand === null); cz++) { // Endless Coast
        const g = buildChunkGeometry(t, cx, cz, 0);
        const pos = g.getAttribute('position'); const col = g.getAttribute('color');
        for (let v = 0; v < pos.count; v++) {
          const y = pos.getY(v);
          const lum = (col.getX(v) + col.getY(v) + col.getZ(v)) / 3;
          if (foam === null && Math.abs(y + 0.05) < 0.05) foam = lum;
          if (sand === null && y > 0.45 && y < 0.7) sand = lum;
        }
      }
    }
    expect(foam, 'found a waterline vertex').not.toBeNull();
    expect(sand, 'found a wet-sand vertex').not.toBeNull();
    expect(foam as number).toBeGreaterThan(sand as number);
  });
});
