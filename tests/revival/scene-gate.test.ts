import { describe, expect, it } from 'vitest';
import { ATTACK_HOLD_SECONDS, CALM_SECONDS, GATHER_HOLD_SECONDS, SceneGate, type SceneConditions } from '@/revival/sceneGate';

const idle: SceneConditions = { swimming: false, climbing: false, aboard: false, gatherHeld: false, uiOpen: false };
const run = (g: SceneGate, seconds: number, c = idle): boolean => { let ok = false; for (let t = 0; t < seconds * 10; t++) ok = g.update(0.1, c); return ok; };

describe('safe moment for story scenes', () => {
  it('needs a short calm stretch first', () => {
    const g = new SceneGate();
    expect(run(g, CALM_SECONDS - 0.5)).toBe(false);
    expect(run(g, 0.7)).toBe(true);
  });
  it.each(['swimming', 'climbing', 'aboard', 'gatherHeld', 'uiOpen'] as const)('waits while %s, then for a fresh calm stretch', (key) => {
    const g = new SceneGate();
    expect(run(g, 60, { ...idle, [key]: true })).toBe(false);
    expect(run(g, CALM_SECONDS - 0.5)).toBe(false);
    expect(run(g, 0.7)).toBe(true);
  });
  it('waits between gather swings and after an attack', () => {
    const g = new SceneGate();
    g.noteGather();
    expect(run(g, GATHER_HOLD_SECONDS + CALM_SECONDS - 0.5)).toBe(false);
    expect(run(g, 0.8)).toBe(true);
    g.noteAttack();
    expect(run(g, ATTACK_HOLD_SECONDS + CALM_SECONDS - 0.5)).toBe(false);
    expect(run(g, 0.8)).toBe(true);
  });
});
