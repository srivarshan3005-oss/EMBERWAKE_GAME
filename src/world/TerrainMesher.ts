import * as THREE from 'three';
import { CHUNK_SEGMENTS, CHUNK_SIZE } from '@/config/constants';
import { smoothstep } from '@/core/math';
import { BIOME_COLORS } from './TerrainSampler';
import type { TerrainSample, TerrainSampler } from './TerrainSampler';
import type { PaintSample } from './StructureLayer';

const N = CHUNK_SEGMENTS;
const STEP = CHUNK_SIZE / N;
const M = N + 3; // heightfield with a 1-sample margin so normals match across chunk borders

/**
 * Builds the terrain geometry for one chunk in chunk-local coordinates
 * (place the mesh at x = cx*CHUNK_SIZE, z = cz*CHUNK_SIZE). Normals use the margin samples,
 * so neighbouring chunks shade seamlessly.
 */
export function buildChunkGeometry(sampler: TerrainSampler, cx: number, cz: number): THREE.BufferGeometry {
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
  const pos = new Float32Array(V * 3);
  const nor = new Float32Array(V * 3);
  const col = new Float32Array(V * 3);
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
      col[v * 3] = ((base[0] * (1 - steep) + rock * steep) * jitter) * shade;
      col[v * 3 + 1] = ((base[1] * (1 - steep) + rock * 0.97 * steep) * jitter) * shade;
      col[v * 3 + 2] = ((base[2] * (1 - steep) + rock * 0.9 * steep) * jitter) * shade;
      // Settlement ground and roads (flat colour so asphalt stays readable on every biome).
      sampler.paintAt(wx, wz, paint);
      if (paint.a > 0 && h >= -0.2) {
        const k = paint.a * (1 - 0.6 * steep);
        const j2 = 0.96 + 0.08 * (jitter - 0.92) / 0.16;
        col[v * 3] = (col[v * 3] as number) * (1 - k) + paint.r * j2 * k;
        col[v * 3 + 1] = (col[v * 3 + 1] as number) * (1 - k) + paint.g * j2 * k;
        col[v * 3 + 2] = (col[v * 3 + 2] as number) * (1 - k) + paint.b * j2 * k;
      }
    }
  }
  const idx = new Uint32Array(N * N * 6);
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
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}
