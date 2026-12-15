import { describe, expect, it } from 'vitest';
import { ExpeditionSystem } from '@/exploration/ExpeditionSystem';
import { buildIslandPatches } from '@/expansion/Phase6Archipelago';
import { TerrainSampler } from '@/world/TerrainSampler';

describe('Phase 6 archipelago layout', () => {
  it('creates deterministic island patches that do not overlap', () => {
    const islands = new ExpeditionSystem(1337).listIslands();
    const a = buildIslandPatches(islands, 1337);
    const b = buildIslandPatches(islands, 1337);
    expect(a).toEqual(b);
    expect(a).toHaveLength(18);
    for (let i = 0; i < a.length; i++) {
      for (let j = i + 1; j < a.length; j++) {
        const first = a[i]!;
        const second = a[j]!;
        expect(Math.hypot(first.x - second.x, first.z - second.z)).toBeGreaterThanOrEqual(first.radius + second.radius);
      }
    }
  });

  it('connects every generated island through navigable minimum-spanning sea lanes', () => {
    const patches = buildIslandPatches(new ExpeditionSystem(1337).listIslands(), 1337);
    const terrain = new TerrainSampler(1337);
    terrain.setIslandPatches(patches);
    for (const patch of patches) expect(terrain.heightAt(patch.x, patch.z)).toBeGreaterThan(0);
    const connected = new Set<number>([0]);
    let edges = 0;
    while (connected.size < patches.length) {
      let best = Infinity;
      let from = -1;
      let to = -1;
      for (const i of connected) {
        for (let j = 0; j < patches.length; j++) {
          if (connected.has(j)) continue;
          const a = patches[i]!;
          const b = patches[j]!;
          const distance = (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
          if (distance < best) { best = distance; from = i; to = j; }
        }
      }
      expect(to).toBeGreaterThanOrEqual(0);
      const a = patches[from]!;
      const b = patches[to]!;
      expect(terrain.heightAt((a.x + b.x) / 2, (a.z + b.z) / 2)).toBeLessThan(0);
      connected.add(to);
      edges++;
    }
    expect(edges).toBe(17);
  });

  it('uses a different terrain variation seed when the world seed changes', () => {
    const islands = new ExpeditionSystem(1337).listIslands();
    expect(buildIslandPatches(islands, 1337)).not.toEqual(buildIslandPatches(islands, 99));
  });
});
