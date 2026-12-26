import { describe, expect, it } from 'vitest';
import { WorldService } from '@/world/WorldService';
import { CLAY_REGIONS, findClayHint } from '@/ui/mapView';

describe('clay map hint', () => {
  it.each([1337, 1, 42, 2024, 123456])('seed %i: points at dry clay ground within 450 m of the start camp', (seed) => {
    const w = new WorldService(undefined, seed);
    const hint = findClayHint(w.spawnPoint, w)!;
    expect(hint).not.toBeNull();
    expect(CLAY_REGIONS).toContain(w.getRegionAt(hint.x, hint.z));
    expect(w.isWater(hint.x, hint.z)).toBe(false);
    expect(Math.hypot(hint.x - w.spawnPoint.x, hint.z - w.spawnPoint.z)).toBeLessThan(450);
  });
  it('returns null when no region holds clay', () => {
    expect(findClayHint({ x: 0, z: 0 }, { getRegionAt: () => 'verdant_expanse', isWater: () => false, halfSize: 128 })).toBeNull();
  });
});
