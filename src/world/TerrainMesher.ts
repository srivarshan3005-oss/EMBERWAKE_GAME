import * as THREE from 'three';
import { CHUNK_SEGMENTS, CHUNK_SIZE, WATER_LEVEL } from '@/config/constants';
import { smoothstep } from '@/core/math';
import { BIOME_COLORS } from './TerrainSampler';
import type { TerrainSample, TerrainSampler } from './TerrainSampler';
import type { PaintSample } from './StructureLayer';

/** Highest terrain LOD level. Level L meshes the chunk with CHUNK_SEGMENTS >> L quads per edge. */
export const MAX_TERRAIN_LOD = 2;

/** Quads per chunk edge at a given LOD level. */
export function segmentsForLod(lod: number): number {
  return Math.max(4, CHUNK_SEGMENTS >> clampLod(lod));
}

/** Vertex and index counts of a chunk mesh at `lod` (LOD 0 has no skirt; coarser levels add one). */
export function chunkMeshCounts(lod: number): { vertices: number; indices: number; triangles: number } {
  const n = segmentsForLod(lod);
  if (clampLod(lod) === 0) return { vertices: (n + 1) ** 2, indices: n * n * 6, triangles: n * n * 2 };
  return { vertices: (n + 1) ** 2 + 4 * (n + 1), indices: n * n * 6 + 4 * n * 6, triangles: n * n * 2 + 4 * n * 2 };
}

function clampLod(lod: number): number {
  return Math.max(0, Math.min(MAX_TERRAIN_LOD, Math.floor(lod)));
}

/**
 * Builds the terrain geometry for one chunk in chunk-local coordinates
 * (place the mesh at x = cx*CHUNK_SIZE, z = cz*CHUNK_SIZE). Normals use the margin samples,
 * so neighbouring chunks of the same LOD shade seamlessly.
 *
 * `lod` 0 is the full-resolution mesh (identical to the original). Levels 1..2 sample the terrain on a
 * 2x / 4x coarser grid (4x / 16x fewer sampler calls) and add a downward skirt on the four edges so the
 * height difference to a neighbouring chunk of another LOD never opens a visible crack.
 */
export function buildChunkGeometry(sampler: TerrainSampler, cx: number, cz: number, lod = 0): THREE.BufferGeometry {
  const level = clampLod(lod);
  const N = segmentsForLod(level);
  const STEP = CHUNK_SIZE / N;
  const M = N + 3; // heightfield with a 1-sample margin so normals match across chunk borders
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const heights = new Float32Array(M * M);
  const biomes: Array<TerrainSample['biome']> = new Array((N + 1) * (N + 1));
  const s: TerrainSample = { height: 0, region: 'verdant_expanse', biome: 'rainforest', river: 0 };
  for (let gi = 0; gi < M; gi++) {
    for (let gj = 0; gj < M; gj++) {
      sampler.sample(x0 + (gi - 1) * STEP, z0 + (gj - 1) * STEP, s);
      heights[gi * M + gj] = s.height;
      if (gi >= 1 && gi <= N + 1 && gj >= 1 && gj <= N + 1) biomes[(gi - 1) * (N + 1) + (gj - 1)] = s.biome;
    }
  }
  const paint: PaintSample = { r: 0, g: 0, b: 0, a: 0 };
  const V = (N + 1) * (N + 1);
  const skirtVerts = level > 0 ? 4 * (N + 1) : 0;
  const total = V + skirtVerts;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  for (let i = 0; i <= N; i++) {
    for (let j = 0; j <= N; j++) {
      const v = i * (N + 1) + j;
      const gi = i + 1;
      const gj = j + 1;
      const h = heights[gi * M + gj] as number;
      const dhx = ((heights[(gi + 1) * M + gj] as number) - (heights[(gi - 1) * M + gj] as number)) / (2 * STEP);
      const dhz = ((heights[gi * M + gj + 1] as number) - (heights[gi * M + gj - 1] as number)) / (2 * STEP);
      const inv = 1 / Math.hypot(dhx, 1, dhz);
      pos[v * 3] = i * STEP;
      pos[v * 3 + 1] = h;
      pos[v * 3 + 2] = j * STEP;
      nor[v * 3] = -dhx * inv;
      nor[v * 3 + 1] = inv;
      nor[v * 3 + 2] = -dhz * inv;

      const biome = biomes[v] as TerrainSample['biome'];
      const base = BIOME_COLORS[biome];
      const wx = x0 + i * STEP;
      const wz = z0 + j * STEP;
      const jitter = 0.92 + 0.16 * (0.5 + 0.5 * Math.sin(wx * 0.37 + Math.cos(wz * 0.29) * 2.1) * Math.cos(wz * 0.41));
      const steep = biome === 'beach' ? 0 : smoothstep(0.75, 1.5, Math.hypot(dhx, dhz));
      const rock = 0.44;
      const shade = h < 0 ? 0.75 : 1;
      let r = ((base[0] * (1 - steep) + rock * steep) * jitter) * shade;
      let g = ((base[1] * (1 - steep) + rock * 0.97 * steep) * jitter) * shade;
      let b = ((base[2] * (1 - steep) + rock * 0.9 * steep) * jitter) * shade;
      // Shoreline: wet, darker sand just above the waterline and a pale foam band right at it.
      if (biome === 'beach' || biome === 'shallows' || biome === 'riverbank') {
        const wet = (1 - smoothstep(0.2, 1.1, h - WATER_LEVEL)) * smoothstep(-0.6, 0.15, h - WATER_LEVEL);
        r *= 1 - 0.22 * wet;
        g *= 1 - 0.2 * wet;
        b *= 1 - 0.14 * wet;
        const foam = Math.max(0, 1 - Math.abs(h - (WATER_LEVEL - 0.05)) / 0.34);
        const f = foam * 0.5;
        r += (0.93 - r) * f;
        g += (0.96 - g) * f;
        b += (0.95 - b) * f;
      }
      // Settlement ground and roads (flat colour so asphalt stays readable on every biome).
      sampler.paintAt(wx, wz, paint);
      if (paint.a > 0 && h >= -0.2) {
        const k = paint.a * (1 - 0.6 * steep);
        const j2 = 0.96 + 0.08 * (jitter - 0.92) / 0.16;
        r = r * (1 - k) + paint.r * j2 * k;
        g = g * (1 - k) + paint.g * j2 * k;
        b = b * (1 - k) + paint.b * j2 * k;
      }
      col[v * 3] = r;
      col[v * 3 + 1] = g;
      col[v * 3 + 2] = b;
    }
  }

  const idx = new Uint32Array(N * N * 6 + (level > 0 ? 4 * N * 6 : 0));
  let k = 0;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const a = i * (N + 1) + j;
      const b = (i + 1) * (N + 1) + j;
      const c = a + 1;
      const d = b + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; // counter-clockwise seen from above (+Y normal)
      idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
  }

  if (level > 0) {
    // Skirt: a duplicate of each border vertex dropped straight down. Crack height scales with the LOD gap.
    const drop = 3 * (1 << level);
    const edgeVertex = (edge: number, t: number): number => {
      switch (edge) {
        case 0: return t * (N + 1); // z = 0 edge (j = 0)
        case 1: return N * (N + 1) + t; // x = max edge (i = N)
        case 2: return t; // x = 0 edge (i = 0)
        default: return t * (N + 1) + N; // z = max edge (j = N)
      }
    };
    for (let edge = 0; edge < 4; edge++) {
      const first = V + edge * (N + 1);
      for (let t = 0; t <= N; t++) {
        const src = edgeVertex(edge, t);
        const dst = first + t;
        pos[dst * 3] = pos[src * 3] as number;
        pos[dst * 3 + 1] = (pos[src * 3 + 1] as number) - drop;
        pos[dst * 3 + 2] = pos[src * 3 + 2] as number;
        nor[dst * 3] = nor[src * 3] as number;
        nor[dst * 3 + 1] = nor[src * 3 + 1] as number;
        nor[dst * 3 + 2] = nor[src * 3 + 2] as number;
        col[dst * 3] = col[src * 3] as number;
        col[dst * 3 + 1] = col[src * 3 + 1] as number;
        col[dst * 3 + 2] = col[src * 3 + 2] as number;
      }
      // Edges 2 (x = 0) and 3 (z = max) wind opposite to edges 0 (z = 0) and 1 (x = max) so every skirt faces
      // outward (back faces are culled, so an inward skirt would be invisible exactly where it is needed).
      const flip = edge === 2 || edge === 3;
      for (let t = 0; t < N; t++) {
        const top0 = edgeVertex(edge, t);
        const top1 = edgeVertex(edge, t + 1);
        const bot0 = first + t;
        const bot1 = first + t + 1;
        if (flip) {
          idx[k++] = top0; idx[k++] = bot0; idx[k++] = top1;
          idx[k++] = top1; idx[k++] = bot0; idx[k++] = bot1;
        } else {
          idx[k++] = top0; idx[k++] = top1; idx[k++] = bot0;
          idx[k++] = top1; idx[k++] = bot1; idx[k++] = bot0;
        }
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
