import { describe, expect, it } from 'vitest';
import { bumpPixels } from '@/character/proceduralTextures';

describe('procedural bump textures', () => {
  it('are deterministic RGBA byte arrays of the requested size', () => {
    for (const kind of ['skin', 'weave'] as const) {
      const a = bumpPixels(kind, 32); const b = bumpPixels(kind, 32);
      expect(a.length).toBe(32 * 32 * 4);
      expect(Array.from(a)).toEqual(Array.from(b));
      for (let i = 3; i < a.length; i += 4) expect(a[i]).toBe(255);
    }
  });
  it('contain real height variation but no extreme clipping', () => {
    for (const kind of ['skin', 'weave'] as const) {
      const a = bumpPixels(kind, 64); const vals: number[] = [];
      for (let i = 0; i < a.length; i += 4) vals.push(a[i] as number);
      const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length);
      expect(sd).toBeGreaterThan(12);
      expect(vals.filter((v) => v === 0 || v === 255).length / vals.length).toBeLessThan(0.05);
    }
  });
  it('differ between skin and weave and clamp absurd sizes', () => {
    expect(Array.from(bumpPixels('skin', 16))).not.toEqual(Array.from(bumpPixels('weave', 16)));
    expect(bumpPixels('skin', 100000).length).toBe(256 * 256 * 4);
    expect(bumpPixels('skin', 1).length).toBe(8 * 8 * 4);
  });
  it('tile seamlessly: wrapping neighbours differ no more than interior neighbours', () => {
    const n = 64; const a = bumpPixels('skin', n);
    const at = (x: number, y: number): number => a[((y % n) * n + (x % n)) * 4] as number;
    let edge = 0; let inner = 0;
    for (let y = 0; y < n; y++) { edge += Math.abs(at(n - 1, y) - at(n, y)); inner += Math.abs(at(30, y) - at(31, y)); }
    expect(edge / n).toBeLessThan((inner / n) * 1.8 + 4);
  });
});
