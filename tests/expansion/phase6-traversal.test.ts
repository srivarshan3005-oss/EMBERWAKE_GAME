import { describe, expect, it } from 'vitest';
import { sampleGrappleArc, stepBoatMotion } from '@/expansion/Phase6Traversal';

describe('Phase 6 traversal helpers', () => {
  it('steers and accelerates a skiff while preserving its water boundary', () => {
    const start = { x: 0, z: 0, yaw: 0, speed: 0 };
    const moving = stepBoatMotion(start, 0, 1, 1 / 30, 8, () => true);
    expect(moving.z).toBeLessThan(0);
    expect(moving.speed).toBeGreaterThan(0);
    const turning = stepBoatMotion(moving, 1, 1, 1 / 30, 8, () => true);
    expect(turning.yaw).toBeLessThan(moving.yaw);
    const blocked = stepBoatMotion(moving, 0, 1, 1 / 30, 8, () => false);
    expect(blocked.x).toBe(moving.x);
    expect(blocked.z).toBe(moving.z);
    expect(blocked.speed).toBe(0);
  });

  it('creates a bounded elevated grapple arc with exact start and landing endpoints', () => {
    const start = { x: 0, y: 2, z: 0 };
    const target = { x: 20, y: 12, z: -10 };
    const first = sampleGrappleArc(start, target, 4, 0);
    const middle = sampleGrappleArc(start, target, 4, 0.5);
    const last = sampleGrappleArc(start, target, 4, 1);
    expect(first).toEqual(start);
    expect(middle.y).toBeGreaterThan(Math.max(start.y, 4.12));
    expect(last).toEqual({ x: 20, y: 4.12, z: -10 });
    expect(sampleGrappleArc(start, target, 4, -1)).toEqual(first);
    expect(sampleGrappleArc(start, target, 4, 2)).toEqual(last);
  });
});
