import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createIslandGeometry } from '@/world/IslandTerrain';
import { islandPatchHeight, type IslandTerrainPatch } from '@/world/IslandTerrainMath';
import { WorldService } from '@/world/WorldService';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/shared/events';

const patch: IslandTerrainPatch = { id: 'isle-test', x: 12, z: -8, radius: 56, seed: 1337 };

describe('Phase 6 island terrain', () => {
  it('creates a raised island centre and falls toward the shoreline', () => {
    const centre = islandPatchHeight(patch.x, patch.z, patch);
    const nearShore = islandPatchHeight(patch.x + patch.radius * 0.9, patch.z, patch);
    expect(centre).not.toBeNull();
    expect(nearShore).not.toBeNull();
    expect(centre!).toBeGreaterThan(5);
    expect(nearShore!).toBeLessThan(centre!);
  });

  it('returns no island surface outside its radius', () => {
    expect(islandPatchHeight(patch.x + patch.radius, patch.z, patch)).toBeNull();
    expect(islandPatchHeight(patch.x + patch.radius * 2, patch.z, patch)).toBeNull();
  });

  it('overlays island height into world collision and water queries', () => {
    const world = new WorldService(undefined, 20261212);
    world.setIslandPatches([patch]);
    expect(world.getHeightAt(patch.x, patch.z)).toBeGreaterThan(5);
    expect(world.isWater(patch.x, patch.z)).toBe(false);
    expect(world.isWater(patch.x + patch.radius + 10, patch.z)).toBe(true);
    expect(world.terrain.sample(patch.x, patch.z).height).toBe(world.getHeightAt(patch.x, patch.z));
    const second = { ...patch, id: 'isle-second', x: 320, z: 0 };
    world.setIslandPatches([patch, second]);
    expect(world.isWater(160, 0)).toBe(true);
    expect(world.isWater(second.x, second.z)).toBe(false);
    world.reseed(77);
    expect(world.isWater(160, 0)).toBe(true);
    expect(world.isWater(second.x, second.z)).toBe(false);
    expect(Number.isFinite(world.getSlopeAt(patch.x + 12, patch.z))).toBe(true);
  });

  it('rebuilds loaded chunk feature records when island terrain changes', () => {
    const events = new EventBus<GameEvents>();
    let loaded = 0;
    let unloaded = 0;
    events.on('world:chunkLoaded', () => loaded++);
    events.on('world:chunkUnloaded', () => unloaded++);
    const world = new WorldService(events, 1337);
    world.loadAround(world.spawnPoint.x, world.spawnPoint.z, 1);
    const count = world.loadedChunkCount;
    const loadedBefore = loaded;
    world.setIslandPatches([patch]);
    expect(unloaded).toBe(count);
    expect(loaded - loadedBefore).toBe(count);
    expect(world.loadedChunkCount).toBe(count);
  });

  it('uses the same patch coordinates to build a finite radial mesh', () => {
    const geometry = createIslandGeometry(patch, (x, z) => islandPatchHeight(x, z, patch) ?? -2, new THREE.Color(0x4c9856));
    expect(geometry.getAttribute('position').count).toBe(33 * 65);
    expect(geometry.getAttribute('color').count).toBe(33 * 65);
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      expect(Number.isFinite(positions.getX(i))).toBe(true);
      expect(Number.isFinite(positions.getY(i))).toBe(true);
      expect(Number.isFinite(positions.getZ(i))).toBe(true);
    }
    geometry.dispose();
  });
});
