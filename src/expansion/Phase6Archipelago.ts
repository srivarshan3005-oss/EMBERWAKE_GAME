import type { IslandTerrainPatch } from '@/world/IslandTerrainMath';

export interface ArchipelagoIsland { readonly id: string; readonly x: number; readonly z: number }

/** Creates deterministic non-overlapping land patches for the Phase 4 island coordinates. */
export function buildIslandPatches(islands: readonly ArchipelagoIsland[], seed: number): IslandTerrainPatch[] {
  return islands.map((island, index) => {
    let nearest = Infinity;
    for (let other = 0; other < islands.length; other++) {
      if (other === index) continue;
      const candidate = islands[other]!;
      nearest = Math.min(nearest, Math.hypot(island.x - candidate.x, island.z - candidate.z));
    }
    const preferredRadius = 56 + (index % 4) * 2.5;
    const radius = Number.isFinite(nearest) ? Math.min(preferredRadius, nearest * 0.42) : preferredRadius;
    return {
      id: island.id,
      x: island.x,
      z: island.z,
      radius,
      seed: (seed + Math.imul(index + 1, 0x9e3779b1)) >>> 0,
    };
  });
}
