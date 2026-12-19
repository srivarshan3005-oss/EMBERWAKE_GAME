/**
 * Tiny deterministic, tileable bump-map pixel generators for character skin and fabric.
 * Pure TypeScript (no Three.js, no DOM). These add micro-surface detail only; they are not
 * photographic skin or cloth textures.
 */
export type BumpKind = 'skin' | 'weave';

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Wrap-around value noise so the texture tiles seamlessly. `period` is the lattice size. */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period; const y = v * period;
  const x0 = Math.floor(x); const y0 = Math.floor(y);
  const fx = x - x0; const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx); const sy = fy * fy * (3 - 2 * fy);
  const w = (i: number): number => ((i % period) + period) % period;
  const a = hash(w(x0), w(y0), seed); const b = hash(w(x0 + 1), w(y0), seed);
  const c = hash(w(x0), w(y0 + 1), seed); const d = hash(w(x0 + 1), w(y0 + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** RGBA bytes (size x size). The height value is stored in R, G and B (bump maps read the red channel). */
export function bumpPixels(kind: BumpKind, size = 64): Uint8Array {
  const n = Math.max(8, Math.min(256, Math.floor(size)));
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n; const v = y / n;
      let h: number;
      if (kind === 'skin') {
        // Fine pores plus a slower undulation.
        h = 0.55 * tileNoise(u, v, 16, 11) + 0.3 * tileNoise(u, v, 32, 23) + 0.15 * tileNoise(u, v, 4, 5);
      } else {
        // Plain weave: alternating over/under threads, lightly perturbed.
        const warp = Math.sin(u * Math.PI * 2 * 8) * 0.5 + 0.5;
        const weft = Math.sin(v * Math.PI * 2 * 8) * 0.5 + 0.5;
        const over = (Math.floor(u * 8) + Math.floor(v * 8)) % 2 === 0;
        h = 0.2 + 0.65 * (over ? warp : weft) * (over ? 0.6 + 0.4 * weft : 0.6 + 0.4 * warp) + 0.15 * tileNoise(u, v, 16, 3);
      }
      const byte = Math.max(0, Math.min(255, Math.round(h * 255)));
      const i = (y * n + x) * 4;
      out[i] = out[i + 1] = out[i + 2] = byte;
      out[i + 3] = 255;
    }
  }
  return out;
}
