import { describe, expect, it } from 'vitest';
import { SafeZone, ZONE_PHASES } from '@/battleworld/zone';
import { ContenderSim } from '@/battleworld/contenders';

const host = { isLand: () => true, anchors: [{ x: 100, z: 100 }, { x: -300, z: 200 }] };

describe('safe zone', () => {
  it('nests every circle in the previous one and ends at the final radius', () => {
    const z = new SafeZone(5, host);
    let prev = { x: 0, z: 0, r: 880 };
    for (const t of z.targets) {
      expect(Math.hypot(t.x - prev.x, t.z - prev.z) + t.r).toBeLessThanOrEqual(prev.r + 0.001);
      prev = t;
    }
    for (let i = 0; i < 4000 && z.status !== 'final'; i++) z.update(1);
    expect(z.status).toBe('final');
    expect(z.current.r).toBeCloseTo(ZONE_PHASES[ZONE_PHASES.length - 1]!.radius);
  });
  it('shrinks monotonically and reports damage outside', () => {
    const z = new SafeZone(9, host);
    let last = z.current.r;
    for (let i = 0; i < 400; i++) {
      z.update(1);
      expect(z.current.r).toBeLessThanOrEqual(last + 1e-6);
      last = z.current.r;
    }
    expect(z.outsideBy(z.current.x + z.current.r + 50, z.current.z)).toBeCloseTo(50, 0);
    expect(z.outsideBy(z.current.x, z.current.z)).toBe(0);
    expect(z.dps).toBeGreaterThan(0);
  });
  it('is deterministic', () => {
    expect(new SafeZone(3, host).targets).toEqual(new SafeZone(3, host).targets);
  });
});

describe('contenders', () => {
  const world = { heightAt: () => 5 };
  it('land, move toward the zone, die in the storm and can be struck', () => {
    const zone = new SafeZone(2, host);
    const sim = new ContenderSim(2, 8, [{ x: 0, z: 0 }], world, zone);
    expect(sim.aliveCount).toBe(8);
    for (let t = 0; t < 120; t++) {
      zone.update(1);
      sim.update(1, null, () => undefined, () => undefined);
    }
    expect(sim.list.some((c) => c.state === 'alive')).toBe(true);
    const c = sim.list.find((q) => q.state === 'alive')!;
    const hit = sim.strike(c.x + 1, c.z, Math.PI / 2, 3, 40);
    expect(hit?.id).toBe(c.id);
    for (let t = 0; t < 3; t++) sim.strike(c.x + 1, c.z, Math.PI / 2, 3, 40);
    expect(c.state).toBe('dead');
  });
  it('rivals eventually thin out when the zone closes', () => {
    const zone = new SafeZone(4, { isLand: () => true, anchors: [] });
    const sim = new ContenderSim(4, 10, [{ x: 600, z: 600 }], world, zone);
    for (let t = 0; t < 1500; t++) {
      zone.update(1);
      sim.update(1, null, () => undefined, () => undefined);
    }
    expect(sim.aliveCount).toBeLessThan(10);
  });
});
