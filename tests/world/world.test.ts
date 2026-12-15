import { describe, expect, it } from 'vitest';
import { CHUNK_SEGMENTS, CHUNK_SIZE, WORLD_HALF } from '@/config/constants';
import { EventBus } from '@/core/EventBus';
import { generateChunkFeatures } from '@/world/FeatureGenerator';
import { TerrainSampler } from '@/world/TerrainSampler';
import { buildChunkGeometry } from '@/world/TerrainMesher';
import { WorldClock } from '@/world/WorldClock';
import { WorldService } from '@/world/WorldService';
import { REGIONS } from '@/shared/regions';
import type { GameEvents } from '@/shared/events';
import type { RegionId } from '@/shared/types';

describe('TerrainSampler', () => {
  const t = new TerrainSampler(1337);
  it('is deterministic per seed and differs between seeds', () => {
    expect(t.heightAt(123.4, -56.7)).toBe(new TerrainSampler(1337).heightAt(123.4, -56.7));
    expect(t.heightAt(123.4, -56.7)).not.toBe(new TerrainSampler(99).heightAt(123.4, -56.7));
  });
  it('region weights are a probability distribution', () => {
    const w = new Float64Array(REGIONS.length);
    for (let i = 0; i < 200; i++) {
      t.regionWeights(Math.sin(i) * 900, Math.cos(i * 1.7) * 900, w);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    }
  });
  it('every one of the seven regions exists in the world and sits near its anchor', () => {
    for (const r of REGIONS) {
      let hits = 0;
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        if (t.regionAt(r.anchor.x + Math.cos(a) * 60, r.anchor.z + Math.sin(a) * 60) === r.id) hits++;
      }
      expect(hits, r.id).toBeGreaterThan(10);
    }
  });
  it('character of regions: mountains high, mistveil/sunken low, ocean beyond the edge', () => {
    const avg = (id: RegionId): number => {
      const r = REGIONS.find((x) => x.id === id)!;
      let s = 0;
      for (let k = 0; k < 30; k++) s += t.heightAt(r.anchor.x + Math.cos(k) * 80, r.anchor.z + Math.sin(k * 2.3) * 80);
      return s / 30;
    };
    expect(avg('ironback_highlands')).toBeGreaterThan(40);
    expect(avg('mistveil_wetlands')).toBeLessThan(6);
    expect(avg('sunken_plains')).toBeLessThan(10);
    expect(avg('forgotten_reach')).toBeGreaterThan(12);
    expect(t.heightAt(WORLD_HALF - 2, 0)).toBeLessThan(-15);
    expect(t.heightAt(0, -WORLD_HALF + 2)).toBeLessThan(-15);
  });
  it('produces all biome kinds somewhere in the world', () => {
    const seen = new Set<string>();
    for (let x = -1000; x <= 1000; x += 25) for (let z = -1000; z <= 1000; z += 25) seen.add(t.biomeAt(x, z));
    for (const b of ['rainforest', 'highland', 'alpine', 'fertile_valley', 'riverbank', 'beach', 'shallows', 'deep_water', 'grassland', 'wetland', 'ruins']) {
      expect(seen.has(b), b).toBe(true);
    }
  });
  it('slope is non-negative and small on flat ground', () => {
    expect(t.slopeAt(0, 0)).toBeGreaterThanOrEqual(0);
  });
});

describe('FeatureGenerator', () => {
  const t = new TerrainSampler(1337);
  it('is deterministic with stable unique ids and never places features underwater', () => {
    const a = generateChunkFeatures(t, 0, 0);
    const b = generateChunkFeatures(new TerrainSampler(1337), 0, 0);
    expect(a).toEqual(b);
    expect(new Set(a.map((f) => f.id)).size).toBe(a.length);
    for (const f of a) {
      expect(f.x).toBeGreaterThanOrEqual(0); expect(f.x).toBeLessThan(CHUNK_SIZE);
      if (f.kind !== 'reed') expect(f.y).toBeGreaterThan(0);
    }
  });
  it('jungle is denser than ocean (which is empty)', () => {
    expect(generateChunkFeatures(t, 0, 0).length).toBeGreaterThan(15);
    expect(generateChunkFeatures(t, 15, 15).length).toBe(0);
  });
  it('highlands spawn mineral outcrops somewhere', () => {
    let ore = 0;
    for (let cx = -11; cx <= -8; cx++) for (let cz = -9; cz <= -7; cz++) ore += generateChunkFeatures(t, cx, cz).filter((f) => f.kind === 'ore_outcrop').length;
    expect(ore).toBeGreaterThan(0);
  });
});

describe('buildChunkGeometry', () => {
  const t = new TerrainSampler(1337);
  it('has the expected vertex/index counts, up-facing winding and unit normals', () => {
    const g = buildChunkGeometry(t, 0, 0);
    const n = CHUNK_SEGMENTS;
    expect(g.getAttribute('position').count).toBe((n + 1) ** 2);
    expect(g.getIndex()!.count).toBe(n * n * 6);
    const pos = g.getAttribute('position'); const idx = g.getIndex()!; const nor = g.getAttribute('normal');
    for (let tri = 0; tri < 40; tri++) {
      const [a, b, c] = [idx.getX(tri * 3), idx.getX(tri * 3 + 1), idx.getX(tri * 3 + 2)];
      const ux = pos.getX(b) - pos.getX(a), uy = pos.getY(b) - pos.getY(a), uz = pos.getZ(b) - pos.getZ(a);
      const vx = pos.getX(c) - pos.getX(a), vy = pos.getY(c) - pos.getY(a), vz = pos.getZ(c) - pos.getZ(a);
      expect(uz * vx - ux * vz, `triangle ${tri} faces up`).toBeGreaterThan(0); // y component of u x v
      void vy; void uy;
    }
    for (let i = 0; i < nor.count; i += 17) {
      expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 4);
      expect(nor.getY(i)).toBeGreaterThan(0);
    }
  });
  it('matches the sampler exactly at vertices and is seamless across chunk borders', () => {
    const a = buildChunkGeometry(t, 3, 4);
    const b = buildChunkGeometry(t, 4, 4);
    const n = CHUNK_SEGMENTS;
    const pa = a.getAttribute('position'); const pb = b.getAttribute('position'); const na = a.getAttribute('normal'); const nb = b.getAttribute('normal');
    for (let j = 0; j <= n; j++) {
      const va = n * (n + 1) + j; const vb = j; // right edge of A == left edge of B
      expect(pa.getY(va)).toBeCloseTo(pb.getY(vb), 4);
      expect(na.getX(va)).toBeCloseTo(nb.getX(vb), 4);
      expect(na.getZ(va)).toBeCloseTo(nb.getZ(vb), 4);
    }
    expect(pa.getY(5 * (n + 1) + 7)).toBeCloseTo(t.heightAt(3 * CHUNK_SIZE + 10, 4 * CHUNK_SIZE + 14), 3);
  });
});

describe('WorldClock', () => {
  it('advances, wraps days, fires hour/day callbacks and has a day/night cycle', () => {
    const hours: number[] = []; const days: number[] = [];
    const c = new WorldClock(240, (h) => hours.push(h), (d) => days.push(d));
    c.setHour(23.9);
    c.update(2);
    expect(c.day).toBe(2);
    expect(days).toEqual([2]);
    expect(hours).toContain(0);
    c.setHour(12); expect(c.daylight).toBeGreaterThan(0.95); expect(c.isNight).toBe(false);
    c.setHour(0); expect(c.daylight).toBeLessThan(0.05); expect(c.isNight).toBe(true);
    c.setHour(-1); expect(c.hour).toBe(23);
  });
});

describe('WorldService', () => {
  it('finds a dry, gentle spawn in the Verdant Expanse', () => {
    for (const seed of [1337, 1, 2, 42, 987654]) {
      const w = new WorldService(undefined, seed);
      const { x, y, z } = w.spawnPoint;
      expect(y, `seed ${seed}`).toBeGreaterThan(2);
      expect(w.getRegionAt(x, z)).toBe('verdant_expanse');
      expect(w.getHeightAt(x, z)).toBeCloseTo(y, 5);
      expect(w.isWater(x, z)).toBe(false);
    }
  });
  it('streams chunks: nearest first, budgeted, unloads far chunks, emits events', () => {
    const events = new EventBus<GameEvents>();
    const loaded: string[] = []; const unloaded: string[] = []; let ready = 0;
    events.on('world:chunkLoaded', (e) => loaded.push(`${e.cx},${e.cz}`));
    events.on('world:chunkUnloaded', (e) => unloaded.push(`${e.cx},${e.cz}`));
    events.on('world:ready', () => ready++);
    const w = new WorldService(events);
    expect(w.loadAround(0, 0, 2, 3)).toBe(3);
    expect(loaded[0]).toBe('0,0');
    expect(w.isReady).toBe(true);
    expect(ready).toBe(1);
    w.loadAround(0, 0, 2);
    expect(w.loadedChunkCount).toBe(13); // radius-2 disc
    w.loadAround(10 * CHUNK_SIZE, 0, 2);
    expect(unloaded).toContain('0,0');
    expect(w.isChunkLoaded(10, 0)).toBe(true);
  });
  it('never loads chunks outside the world', () => {
    const w = new WorldService();
    w.loadAround(-WORLD_HALF + 1, -WORLD_HALF + 1, 3);
    for (let cx = -20; cx < -16; cx++) expect(w.isChunkLoaded(cx, 0)).toBe(false);
    expect(w.isChunkLoaded(-16, -16)).toBe(true);
  });
  it('queryFeatures only returns loaded features inside the radius', () => {
    const w = new WorldService();
    expect(w.queryFeatures(0, 0, 50)).toEqual([]);
    w.loadAround(0, 0, 2);
    const near = w.queryFeatures(10, 10, 15);
    expect(near.length).toBeGreaterThan(0);
    for (const f of near) expect(Math.hypot(f.x - 10, f.z - 10)).toBeLessThanOrEqual(15);
  });
  it('removes features permanently (and persists the removal through save/load)', () => {
    const events = new EventBus<GameEvents>();
    const removed: string[] = [];
    events.on('world:featureRemoved', (e) => removed.push(e.id));
    const w = new WorldService(events);
    w.loadAround(0, 0, 1);
    const f = w.queryFeatures(0, 0, 60)[0]!;
    expect(w.removeFeature(f.id)).toBe(true);
    expect(removed).toEqual([f.id]);
    expect(w.getFeature(f.id)).toBeUndefined();
    expect(w.removeFeature(f.id)).toBe(false);
    expect(w.isFeatureRemoved(f.id)).toBe(true);

    const data = JSON.parse(JSON.stringify(w.serialize()));
    const w2 = new WorldService();
    w2.deserialize(data);
    w2.loadAround(0, 0, 1);
    expect(w2.getFeature(f.id)).toBeUndefined();
    expect(w2.queryFeatures(0, 0, 60).length).toBe(w.queryFeatures(0, 0, 60).length);
  });
  it('serialization restores seed, clock and discovered regions; reseed changes the world', () => {
    const w = new WorldService(undefined, 5);
    w.clock.setHour(19.25); w.clock.day = 4;
    expect(w.discoverRegion('sunken_plains')).toBe(true);
    expect(w.discoverRegion('sunken_plains')).toBe(false);
    const data = JSON.parse(JSON.stringify(w.serialize()));
    const w2 = new WorldService(undefined, 999);
    w2.deserialize(data);
    expect(w2.seed).toBe(5);
    expect(w2.clock.hour).toBeCloseTo(19.25);
    expect(w2.clock.day).toBe(4);
    expect(w2.discoveredRegions).toEqual(['sunken_plains']);
    expect(w2.getHeightAt(100, 100)).toBe(w.getHeightAt(100, 100));
    const before = w2.getHeightAt(100, 100);
    w2.reseed(6);
    expect(w2.getHeightAt(100, 100)).not.toBe(before);
    expect(w2.discoveredRegions).toEqual([]);
  });
  it('tolerates garbage save data', () => {
    const w = new WorldService();
    expect(() => w.deserialize(null)).not.toThrow();
    expect(() => w.deserialize({ seed: 'x', hour: 'y', removed: 5, discovered: 'z' })).not.toThrow();
    expect(w.clock.day).toBe(1);
  });
});
