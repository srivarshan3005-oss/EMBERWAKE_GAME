import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, WATER_LEVEL } from '@/config/constants';
import { decorationKindsFor, decorationTable, generateChunkDecorations } from '@/world/Decorations';
import { TerrainSampler } from '@/world/TerrainSampler';
import { REGIONS } from '@/shared/regions';
import { getBattleWorld } from '@/battleworld/layout';

function sampler(seed = 1337): TerrainSampler {
  const t = new TerrainSampler(seed);
  t.setLayer(getBattleWorld(seed).layer);
  return t;
}
const chunkAt = (x: number, z: number): [number, number] => [Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)];

describe('decorations', () => {
  const t = sampler();

  it('are deterministic per seed and chunk, and differ between seeds', () => {
    const a = generateChunkDecorations(t, 0, 0);
    const b = generateChunkDecorations(sampler(), 0, 0);
    expect(a).toEqual(b);
    expect(generateChunkDecorations(sampler(99), 0, 0)).not.toEqual(a);
  });

  it('density thinning keeps a strict subset at identical positions', () => {
    const [cx, cz] = chunkAt(0, 0);
    const full = generateChunkDecorations(t, cx, cz, 1);
    const half = generateChunkDecorations(t, cx, cz, 0.4);
    expect(full.length).toBeGreaterThan(0);
    expect(half.length).toBeLessThan(full.length);
    const key = (d: { x: number; z: number; kind: string }): string => `${d.kind}@${d.x.toFixed(4)},${d.z.toFixed(4)}`;
    const fullKeys = new Set(full.map(key));
    for (const d of half) expect(fullKeys.has(key(d))).toBe(true);
    expect(generateChunkDecorations(t, cx, cz, 0)).toHaveLength(0);
  });

  it('place everything on valid ground: land items are dry, lilies float, nothing stands on structures or roads', () => {
    const layer = t.structureLayer!;
    let total = 0;
    for (let cx = -6; cx <= 6; cx += 2) {
      for (let cz = -6; cz <= 6; cz += 2) {
        for (const d of generateChunkDecorations(t, cx, cz)) {
          total++;
          if (d.kind === 'lily') expect(d.y).toBeCloseTo(WATER_LEVEL + 0.02, 5);
          else expect(d.y).toBeGreaterThanOrEqual(WATER_LEVEL + 0.12 - 1e-6);
          expect(layer.coversFootprint(d.x, d.z, 1.5)).toBe(false);
          expect(layer.roadAt(d.x, d.z).distance).toBeGreaterThanOrEqual(1.2);
          expect(Number.isFinite(d.x + d.y + d.z + d.scale)).toBe(true);
          expect(d.tint).toBeGreaterThanOrEqual(0);
          expect(d.tint).toBeLessThan(1);
        }
      }
    }
    expect(total).toBeGreaterThan(100);
  });

  it('every region has its own decoration palette', () => {
    const sets = REGIONS.map((r) => decorationKindsFor(r.id).sort().join(','));
    expect(new Set(sets).size).toBe(REGIONS.length);
    for (const r of REGIONS) expect(decorationKindsFor(r.id).length).toBeGreaterThanOrEqual(4);
  });

  it('the world actually produces region-specific decorations where the player would see them', () => {
    const expected: Record<string, string> = {
      mistveil_wetlands: 'mushroom', ironback_highlands: 'scree', forgotten_reach: 'rubble', endless_coast: 'shell',
    };
    for (const r of REGIONS) {
      const want = expected[r.id];
      if (!want) continue;
      const found = new Set<string>();
      const [ax, az] = chunkAt(r.anchor.x, r.anchor.z);
      for (let cx = ax - 3; cx <= ax + 3; cx++) for (let cz = az - 3; cz <= az + 3; cz++) {
        for (const d of generateChunkDecorations(t, cx, cz)) {
          if (t.regionAt(d.x, d.z) === r.id) found.add(d.kind);
        }
      }
      expect(found.has(want), `${r.id} should show ${want}; saw ${[...found].join(',')}`).toBe(true);
    }
  });

  it('tables never reference unknown biomes and probabilities leave room for "nothing"', () => {
    for (const r of REGIONS) {
      for (const biome of ['rainforest', 'highland', 'alpine', 'fertile_valley', 'riverbank', 'beach', 'grassland', 'wetland', 'ruins', 'desert', 'shallows'] as const) {
        const total = decorationTable(r.id, biome).reduce((n, [, p]) => n + p, 0);
        expect(total).toBeLessThanOrEqual(0.95);
      }
    }
  });
});
