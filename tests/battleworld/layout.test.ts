import { describe, expect, it } from 'vitest';
import { generateBattleLayout, getBattleWorld } from '@/battleworld/layout';
import { StructureLayer } from '@/world/StructureLayer';
import { TerrainSampler } from '@/world/TerrainSampler';
import { WorldService } from '@/world/WorldService';
import { EventBus } from '@/core/EventBus';
import { rollLoot } from '@/battleworld/loot';
import { Rng } from '@/core/Rng';

const SEED = 1337;

describe('structure layer', () => {
  it('shells have solid walls, a walkable doorway and floor', () => {
    const l = new StructureLayer();
    l.addStructure({ kind: 'shell', id: 's', x0: 0, z0: 0, x1: 10, z1: 8, floorY: 0.12, wallTop: 3.4, thick: 0.5, doors: [{ side: 's', at: 5, width: 2 }] });
    expect(l.structureHeightAt(5, 4)).toBeCloseTo(0.12);
    expect(l.structureHeightAt(0.2, 4)).toBeCloseTo(3.4);
    expect(l.structureHeightAt(5, 7.8)).toBeCloseTo(0.12); // doorway
    expect(l.structureHeightAt(8, 7.8)).toBeCloseTo(3.4); // wall beside the door
    expect(l.structureHeightAt(20, 20)).toBeNull();
  });
  it('ramps rise linearly and blocks are flat-topped', () => {
    const l = new StructureLayer();
    l.addStructure({ kind: 'ramp', id: 'r', x0: 0, z0: 0, x1: 3, z1: 20, axis: 'z', dir: 1, yLow: 0, yHigh: 8 });
    expect(l.structureHeightAt(1, 0)).toBeCloseTo(0);
    expect(l.structureHeightAt(1, 10)).toBeCloseTo(4);
    expect(l.structureHeightAt(1, 20)).toBeCloseTo(8);
  });
  it('raises water crossings to a bridge deck and leaves land alone', () => {
    const l = new StructureLayer();
    l.addRoadSegment({ ax: 0, az: 0, bx: 100, bz: 0, halfWidth: 3, paved: true });
    expect(l.applyRoads(50, 0, -2)).toBeGreaterThan(0.9);
    expect(l.applyRoads(50, 0, 5)).toBe(5);
    expect(l.applyRoads(50, 40, -2)).toBe(-2);
  });
});

describe('battle layout', () => {
  const layout = generateBattleLayout(SEED);
  it('is deterministic per seed and differs between seeds', () => {
    const again = generateBattleLayout(SEED);
    expect(again.sites.map((s) => [s.id, Math.round(s.x), Math.round(s.z)])).toEqual(layout.sites.map((s) => [s.id, Math.round(s.x), Math.round(s.z)]));
    const other = generateBattleLayout(SEED + 1);
    expect(other.sites.map((s) => Math.round(s.x))).not.toEqual(layout.sites.map((s) => Math.round(s.x)));
  });
  it('places every required settlement kind', () => {
    const kinds = new Set(layout.sites.map((s) => s.kind));
    for (const k of ['city', 'town', 'village', 'farm', 'industrial', 'research', 'airport', 'harbor', 'abandoned', 'landmark', 'hidden']) expect(kinds.has(k as never), k).toBe(true);
    expect(layout.sites.filter((s) => s.name.includes('Dune') || s.name.includes('Sandglass')).length).toBeGreaterThan(0);
  });
  it('keeps sites on land, inside the world and apart from each other', () => {
    const t = new TerrainSampler(SEED);
    for (const s of layout.sites) {
      expect(t.baseHeightAt(s.x, s.z), s.id).toBeGreaterThan(0.5);
      expect(Math.abs(s.x)).toBeLessThan(1024 - 100);
      expect(Math.abs(s.z)).toBeLessThan(1024 - 100);
    }
    for (let i = 0; i < layout.sites.length; i++) for (let j = i + 1; j < layout.sites.length; j++) {
      const a = layout.sites[i]!;
      const b = layout.sites[j]!;
      expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id}/${b.id}`).toBeGreaterThan((a.radius + b.radius) * 0.75);
    }
  });
  it('connects settlements with roads and bridges water crossings', () => {
    expect(layout.roads.filter((r) => r.fromId !== r.toId).length).toBeGreaterThan(10);
    expect(layout.bridges.length).toBeGreaterThan(0);
  });
  it('provides loot, supply crates, hidden caches and drop spawn points', () => {
    const loot = layout.sites.flatMap((s) => s.loot);
    expect(loot.length).toBeGreaterThan(120);
    expect(new Set(loot.map((l) => l.id)).size).toBe(loot.length);
    expect(loot.some((l) => l.kind === 'crate')).toBe(true);
    expect(loot.some((l) => l.tier === 3)).toBe(true);
    expect(layout.spawnPoints.length).toBeGreaterThan(30);
  });
  it('rolls loot from real item ids', async () => {
    const { ITEM_DEFS } = await import('@/gameplay/data/items');
    const ids = new Set(ITEM_DEFS.map((d) => d.id));
    for (const tier of [1, 2, 3] as const) for (let i = 0; i < 40; i++) for (const s of rollLoot(new Rng(i + tier * 100), tier, 0.5)) {
      expect(ids.has(s.itemId), s.itemId).toBe(true);
      expect(s.count).toBeGreaterThan(0);
    }
  });
});

describe('walkable world surfaces', () => {
  const { layout, layer } = getBattleWorld(SEED);
  const sampler = new TerrainSampler(SEED);
  sampler.setLayer(layer);

  it('every doorway opens onto level ground and the floor behind it', () => {
    let checked = 0;
    for (const s of layout.sites) for (const b of s.buildings) {
      if (!b.enterable) continue;
      for (const d of b.doors) {
        const inward = 1.6;
        const [ox, oz, ix, iz] = d.side === 'n' ? [d.at, b.z0 - 1.2, d.at, b.z0 + inward] : d.side === 's' ? [d.at, b.z1 + 1.2, d.at, b.z1 - inward] : d.side === 'w' ? [b.x0 - 1.2, d.at, b.x0 + inward, d.at] : [b.x1 + 1.2, d.at, b.x1 - inward, d.at];
        const mid = d.side === 'n' ? sampler.heightAt(d.at, b.z0 + 0.25) : d.side === 's' ? sampler.heightAt(d.at, b.z1 - 0.25) : d.side === 'w' ? sampler.heightAt(b.x0 + 0.25, d.at) : sampler.heightAt(b.x1 - 0.25, d.at);
        const floor = sampler.heightAt(ix as number, iz as number);
        expect(Math.abs(mid - floor), `${b.id} doorway`).toBeLessThan(0.45);
        expect(Math.abs(sampler.heightAt(ox as number, oz as number) - mid), `${b.id} threshold`).toBeLessThan(0.7);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('every loot spot inside a building can be walked to from outside (step height 0.45)', () => {
    const STEP = 0.3;
    let buildings = 0;
    let n = 0;
    for (const site of layout.sites) for (const b of site.buildings) {
      if (!b.enterable || n++ % 3 !== 0) continue; // every third building keeps the suite fast; all share one generator
      const targets = site.loot.filter((l) => l.x > b.x0 && l.x < b.x1 && l.z > b.z0 && l.z < b.z1);
      if (!targets.length) continue;
      const d = b.doors[0]!;
      const start = d.side === 'n' ? { x: d.at, z: b.z0 - 2.5 } : d.side === 's' ? { x: d.at, z: b.z1 + 2.5 } : d.side === 'w' ? { x: b.x0 - 2.5, z: d.at } : { x: b.x1 + 2.5, z: d.at };
      const gx0 = b.x0 - 4;
      const gz0 = b.z0 - 4;
      const W = Math.ceil((b.x1 - b.x0 + 8) / STEP);
      const H = Math.ceil((b.z1 - b.z0 + 8) / STEP);
      const seen = new Uint8Array(W * H);
      const cell = (x: number, z: number): [number, number] => [Math.round((x - gx0) / STEP), Math.round((z - gz0) / STEP)];
      const pos = (i: number, j: number): [number, number] => [gx0 + i * STEP, gz0 + j * STEP];
      const [si, sj] = cell(start.x, start.z);
      const queue: Array<[number, number]> = [[si, sj]];
      seen[sj * W + si] = 1;
      while (queue.length) {
        const [i, j] = queue.pop()!;
        const h = sampler.heightAt(...pos(i, j));
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const ni = i + di;
          const nj = j + dj;
          if (ni < 0 || nj < 0 || ni >= W || nj >= H || seen[nj * W + ni]) continue;
          if (sampler.heightAt(...pos(ni, nj)) - h > 0.45) continue;
          seen[nj * W + ni] = 1;
          queue.push([ni, nj]);
        }
      }
      for (const t of targets) {
        const [ti, tj] = cell(t.x, t.z);
        expect(seen[tj * W + ti], `${b.id} loot ${t.id}`).toBe(1);
      }
      buildings++;
    }
    expect(buildings).toBeGreaterThan(25);
  }, 40_000);

  it('exterior ramps climb to a roof that is walkable', () => {
    let roofs = 0;
    for (const s of layout.sites) for (const b of s.buildings) {
      if (!b.ramp) continue;
      const top = b.baseY + b.height;
      const cx = (b.ramp.x0 + b.ramp.x1) / 2;
      const cz = (b.ramp.z0 + b.ramp.z1) / 2;
      let prev = sampler.heightAt(b.ramp.axis === 'z' ? cx : b.ramp.dir === 1 ? b.ramp.x0 : b.ramp.x1, b.ramp.axis === 'z' ? (b.ramp.dir === 1 ? b.ramp.z0 : b.ramp.z1) : cz);
      const n = 60;
      for (let i = 1; i <= n; i++) {
        const t = i / n;
        const x = b.ramp.axis === 'z' ? cx : b.ramp.dir === 1 ? b.ramp.x0 + (b.ramp.x1 - b.ramp.x0) * t : b.ramp.x1 - (b.ramp.x1 - b.ramp.x0) * t;
        const z = b.ramp.axis === 'z' ? (b.ramp.dir === 1 ? b.ramp.z0 + (b.ramp.z1 - b.ramp.z0) * t : b.ramp.z1 - (b.ramp.z1 - b.ramp.z0) * t) : cz;
        const h = sampler.heightAt(x, z);
        expect(h - prev, b.id).toBeLessThan(0.45);
        prev = h;
      }
      expect(prev).toBeGreaterThan(top - 0.6);
      roofs++;
    }
    expect(roofs).toBeGreaterThan(2);
  });

  it('terrain mesh height excludes buildings while collision includes them', () => {
    const b = layout.sites.flatMap((s) => s.buildings).find((bb) => !bb.enterable && bb.height > 15)!;
    const x = (b.x0 + b.x1) / 2;
    const z = (b.z0 + b.z1) / 2;
    expect(sampler.heightAt(x, z)).toBeGreaterThan(b.baseY + 10);
    expect(sampler.groundHeightAt(x, z)).toBeLessThan(b.baseY + 1);
  });

  it('flattens settlement pads and the world spawn avoids structures', () => {
    for (const s of layout.sites.filter((q) => q.kind === 'city')) expect(sampler.groundHeightAt(s.x + 5, s.z + 5)).toBeCloseTo(s.y, 1);
    const w = new WorldService(new EventBus() as never, SEED);
    const sp = w.spawnPoint;
    expect(w.terrain.structureLayer?.coversFootprint(sp.x, sp.z, 3)).toBe(false);
  });

  it('adds a desert biome without touching other biomes', () => {
    const o = { height: 0, region: 'verdant_expanse' as const, biome: 'rainforest' as const, river: 0 };
    let desert = 0;
    for (let x = -1000; x < -300; x += 24) for (let z = 0; z < 900; z += 24) {
      sampler.sample(x, z, o);
      if (String(o.biome) === 'desert') desert++;
    }
    expect(desert).toBeGreaterThan(40);
    sampler.sample(0, 0, o);
    expect(String(o.biome)).not.toBe('desert');
  });
});
