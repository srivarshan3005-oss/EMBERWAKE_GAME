import { describe, expect, it } from 'vitest';
import { WorldService } from '@/world/WorldService';
import { CLAY_REGIONS, clayLabel, findClayHint, hasDryRoute } from '@/ui/mapView';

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

describe('clay hint without a dry route', () => {
  const flat = (deep: (x: number, z: number) => boolean) => ({ getHeightAt: (x: number, z: number) => (deep(x, z) ? -5 : 1), waterLevel: 0, halfSize: 1000 });
  const from = { x: 0, z: 0 };
  const to = { x: 200, z: 0 };
  it('says nothing extra when you can walk there, even round a lake', () => {
    expect(clayLabel(from, to, flat(() => false))).toBe('Clay banks');
    expect(hasDryRoute(from, to, flat((x, z) => x > 80 && x < 120 && Math.abs(z) < 100))).toBe(true);
  });
  it('says to swim when deep water surrounds the bank', () => {
    const moat = flat((x, z) => { const d = Math.hypot(x - 200, z); return d > 30 && d < 60; });
    expect(clayLabel(from, to, moat)).toBe('Clay banks (swim)');
  });
});
