import { describe, expect, it } from 'vitest';
import { ropeReleaseVelocity, stepRopeSwing } from '@/expansion/Phase7Traversal';

describe('Phase 7 physical rope traversal', () => {
  it('keeps the player at or inside the rope length while responding to gravity and input', () => {
    let state = { anchor: { x: 0, y: 16, z: 0 }, position: { x: 4, y: 13, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, ropeLength: 5 };
    for (let i = 0; i < 90; i++) state = stepRopeSwing(state, 0.4, 0.2, 1 / 60, () => 0).state;
    const d = Math.hypot(state.position.x, state.position.y - 16, state.position.z);
    expect(d).toBeLessThanOrEqual(5.001);
    expect(d).toBeGreaterThan(4.7);
    expect(Number.isFinite(state.velocity.y)).toBe(true);
  });
  it('returns bounded release momentum', () => {
    const impulse = ropeReleaseVelocity({ anchor: { x: 0, y: 10, z: 0 }, position: { x: 3, y: 8, z: 0 }, velocity: { x: 30, y: -25, z: -5 }, ropeLength: 4 });
    expect(impulse.x).toBe(18); expect(impulse.z).toBe(-5); expect(impulse.y).toBe(-14);
  });
  it('preserves upward release momentum as well as downward momentum', () => {
    const impulse = ropeReleaseVelocity({ anchor: { x: 0, y: 10, z: 0 }, position: { x: 0, y: 8, z: 0 }, velocity: { x: 0, y: 5, z: 0 }, ropeLength: 4 });
    expect(impulse.y).toBeGreaterThan(5);
  });
  it('lands safely on terrain and reports a grounded release', () => {
    const result = stepRopeSwing({ anchor: { x: 0, y: 5, z: 0 }, position: { x: 0, y: 1.2, z: 0 }, velocity: { x: 0, y: -5, z: 0 }, ropeLength: 5 }, 0, 0, 0.05, () => 0);
    expect(result.grounded).toBe(true);
    expect(result.state.position.y).toBeGreaterThanOrEqual(1.1);
  });
});
