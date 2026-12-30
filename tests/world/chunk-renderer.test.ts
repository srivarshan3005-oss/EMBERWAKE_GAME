import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CHUNK_SIZE } from '@/config/constants';
import { ChunkRenderer, chunkDetailFor } from '@/world/ChunkRenderer';
import { chunkMeshCounts } from '@/world/TerrainMesher';
import { WorldService } from '@/world/WorldService';

function setup(radius = 4) {
  const world = new WorldService(undefined, 1337);
  const s = world.spawnPoint;
  world.loadAround(s.x, s.z, radius);
  const r = new ChunkRenderer(world, false);
  const cx0 = Math.floor(s.x / CHUNK_SIZE);
  const cz0 = Math.floor(s.z / CHUNK_SIZE);
  for (let cx = cx0 - radius; cx <= cx0 + radius; cx++) for (let cz = cz0 - radius; cz <= cz0 + radius; cz++) if (world.isChunkLoaded(cx, cz)) r.enqueue(cx, cz);
  return { world, r, s, cx0, cz0 };
}

describe('ChunkRenderer', () => {
  it('builds every loaded chunk and assigns LOD by distance (near = 0, far = 2)', () => {
    const { r, s, cx0, cz0 } = setup(5);
    r.setDetail(chunkDetailFor('high'));
    r.process(Infinity, s.x, s.z);
    expect(r.pendingCount).toBe(0);
    expect(r.builtCount).toBeGreaterThan(40);
    expect(r.lodOf(cx0, cz0)).toBe(0);
    const lods = new Set<number>();
    for (let cx = cx0 - 5; cx <= cx0 + 5; cx++) for (let cz = cz0 - 5; cz <= cz0 + 5; cz++) { const l = r.lodOf(cx, cz); if (l !== null) lods.add(l); }
    expect([...lods].sort()).toEqual([0, 1, 2]);
    const st = r.stats;
    expect(st.lodCounts[0] + st.lodCounts[1] + st.lodCounts[2]).toBe(st.builtChunks);
    expect(st.terrainTriangles).toBeLessThan(st.builtChunks * chunkMeshCounts(0).triangles * 0.6);
    expect(st.estimatedGpuBytes).toBeGreaterThan(0);
    r.dispose();
  });

  it('re-meshes chunks when the focus moves (LOD up near, down far) with hysteresis against flicker', () => {
    const { r, s, cx0, cz0 } = setup(5);
    r.setDetail(chunkDetailFor('high'));
    r.process(Infinity, s.x, s.z);
    const far = { cx: cx0 + 4, cz: cz0 };
    expect(r.lodOf(far.cx, far.cz)).toBeGreaterThan(0);
    // Walk toward it: it must become full detail, and be counted as a rebuild.
    r.process(4, (far.cx + 0.5) * CHUNK_SIZE, (far.cz + 0.5) * CHUNK_SIZE);
    expect(r.lodOf(far.cx, far.cz)).toBe(0);
    expect(r.stats.lodRebuilds).toBeGreaterThan(0);
    // Hysteresis: nudging the focus across the exact threshold does not flip the level back and forth.
    const d = r.detailConfig.lod1At;
    const before = r.stats.lodRebuilds;
    const lvl = r.desiredLod(cx0, cz0, (cx0 + 0.5 + d + 0.1) * CHUNK_SIZE, (cz0 + 0.5) * CHUNK_SIZE, 0);
    const lvl2 = r.desiredLod(cx0, cz0, (cx0 + 0.5 + d + 0.4) * CHUNK_SIZE, (cz0 + 0.5) * CHUNK_SIZE, 0);
    expect(lvl).toBe(0);
    expect(lvl2).toBe(1);
    expect(r.desiredLod(cx0, cz0, (cx0 + 0.5 + d + 0.1) * CHUNK_SIZE, (cz0 + 0.5) * CHUNK_SIZE, 1)).toBe(1);
    expect(r.stats.lodRebuilds).toBe(before);
    r.dispose();
  });

  it('only keeps decorations near the focus and hides distant features', () => {
    const { r, s, cx0, cz0 } = setup(5);
    r.setDetail(chunkDetailFor('high'));
    r.process(Infinity, s.x, s.z);
    r.process(4, s.x, s.z); // second pass applies detail to freshly built chunks
    const near = r.stats;
    expect(near.decorationInstances).toBeGreaterThan(0);
    r.process(4, s.x + 400, s.z);
    expect(r.stats.decorationInstances).toBeLessThan(near.decorationInstances);
    // Feature groups beyond featureRadius are hidden; those near the focus are shown.
    const groups = r.root.children.filter((c): c is THREE.Group => c instanceof THREE.Group && c.name !== 'decorations');
    const hidden = groups.filter((g) => !g.visible).length;
    expect(groups.length).toBeGreaterThan(10);
    expect(hidden).toBeGreaterThan(0);
    expect(groups.length - hidden).toBeGreaterThan(0);
    void cx0; void cz0;
    r.dispose();
  });

  it('low tier uses a smaller detail footprint than high', () => {
    const low = chunkDetailFor('low'); const high = chunkDetailFor('high');
    expect(low.lod1At).toBeLessThan(high.lod1At);
    expect(low.decorationRadius).toBeLessThan(high.decorationRadius);
    expect(low.decorationDensity).toBeLessThan(high.decorationDensity);
    expect(chunkDetailFor('some-future-tier').lod1At).toBeGreaterThan(0);
  });

  it('recovers from a failing chunk: retries, reports it once, and keeps building the rest', () => {
    const { world, r, s, cx0, cz0 } = setup(2);
    const bad = { cx: cx0 + 1, cz: cz0 };
    const original = world.getChunkFeatures.bind(world);
    let calls = 0;
    world.getChunkFeatures = ((cx: number, cz: number) => {
      if (cx === bad.cx && cz === bad.cz) { calls++; throw new Error('boom'); }
      return original(cx, cz);
    }) as typeof world.getChunkFeatures;
    const failures: Array<[number, number, unknown]> = [];
    r.onChunkFailed = (cx, cz, e) => failures.push([cx, cz, e]);
    r.process(Infinity, s.x, s.z);
    expect(calls).toBe(3);
    expect(failures).toHaveLength(1);
    expect(failures[0]![0]).toBe(bad.cx);
    expect((failures[0]![2] as Error).message).toBe('boom');
    expect(r.isBuilt(bad.cx, bad.cz)).toBe(false);
    expect(r.failedCount).toBe(1);
    expect(r.stats.retries).toBe(2);
    expect(r.builtCount).toBeGreaterThan(10);
    expect(r.pendingCount).toBe(0);
    // Once the problem is fixed, re-enqueueing builds it.
    world.getChunkFeatures = original;
    r.enqueue(bad.cx, bad.cz);
    r.process(Infinity, s.x, s.z);
    expect(r.isBuilt(bad.cx, bad.cz)).toBe(true);
    expect(r.failedCount).toBe(0);
    r.dispose();
  });

  it('frees terrain geometry on remove, clear and dispose', () => {
    const { r, s, cx0, cz0 } = setup(2);
    r.process(Infinity, s.x, s.z);
    let disposed = 0;
    const mesh = r.root.children.find((c) => c instanceof THREE.Mesh) as THREE.Mesh;
    mesh.geometry.addEventListener('dispose', () => disposed++);
    const total = r.builtCount;
    for (let cx = cx0 - 2; cx <= cx0 + 2; cx++) for (let cz = cz0 - 2; cz <= cz0 + 2; cz++) r.remove(cx, cz);
    expect(r.builtCount).toBe(0);
    expect(total).toBeGreaterThan(0);
    expect(disposed).toBe(1);
    expect(r.stats.estimatedGpuBytes).toBe(0);
    expect(r.root.children.length).toBe(0);
    r.dispose();
  });

  it('skips chunks that were unloaded before they were built', () => {
    const { world, r, s } = setup(2);
    world.loadAround(s.x + 5000 > 1000 ? -s.x : s.x + 5000, s.z, 1); // move far away: unloads the old chunks
    r.process(Infinity, s.x, s.z);
    expect(r.builtCount).toBeLessThan(25);
    r.dispose();
  });
});
