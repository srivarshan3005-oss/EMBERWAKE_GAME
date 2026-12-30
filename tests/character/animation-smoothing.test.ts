import { describe, expect, it } from 'vitest';
import { AnimationController, IDLE_INPUT, MAX_STRIDE_OMEGA, POSE_KEYS, STRIDE_LENGTH, strideOmega } from '@/character/animation';
import type { AnimInput } from '@/character/animation';

const SCENARIO: ReadonlyArray<readonly [number, Partial<AnimInput>]> = [
  [0.5, {}], [1.5, { speed: 4.6 }], [1.5, { speed: 7.8 }], [0.8, { speed: 4.6 }],
  [0.4, { grounded: false, vy: 6, speed: 4 }], [0.5, { grounded: false, vy: -14, speed: 4 }], [1.0, { speed: 2 }],
  [1.0, { crouched: true }], [1.0, { crouched: true, speed: 1.5 }], [0.8, {}],
];

describe('animation transitions do not snap', () => {
  it('keeps every pose channel continuous across a full locomotion scenario at 60 fps', () => {
    const a = new AnimationController();
    let prev: Record<string, number> | null = null; let worst = 0; let worstRootY = 0;
    for (const [seconds, input] of SCENARIO) {
      for (let t = 0; t < seconds; t += 1 / 60) {
        const p = a.update(1 / 60, { ...IDLE_INPUT, ...input });
        for (const k of POSE_KEYS) expect(Number.isFinite(p[k])).toBe(true);
        if (prev) for (const k of POSE_KEYS) { const d = Math.abs(p[k] - (prev[k] as number)); worst = Math.max(worst, d); if (k === 'rootY') worstRootY = Math.max(worstRootY, d); }
        prev = { ...p };
      }
    }
    // The original controller reached 0.73 rad and 0.147 units on this exact scenario.
    expect(worst).toBeLessThan(0.45);
    expect(worstRootY).toBeLessThan(0.08);
  });
  it('eases the landing squash in over several frames but still reports the impact immediately', () => {
    const a = new AnimationController();
    for (let t = 0; t < 0.3; t += 1 / 60) a.update(1 / 60, { ...IDLE_INPUT, grounded: false, vy: -14 });
    const before = a.pose.rootY;
    a.update(1 / 60, { ...IDLE_INPUT, grounded: true, vy: -14 });
    expect(a.landSquash).toBeGreaterThan(0.3);
    expect(Math.abs(a.pose.rootY - before)).toBeLessThan(0.08);
    let low = 0;
    for (let i = 0; i < 12; i++) { a.update(1 / 60, IDLE_INPUT); low = Math.min(low, a.pose.rootY); }
    expect(low).toBeLessThan(-0.05);
  });
  it('is frame-rate tolerant: 30 fps and 144 fps end in the same locomotion state', () => {
    const end = (fps: number): string => { const a = new AnimationController(); for (let t = 0; t < 2; t += 1 / fps) a.update(1 / fps, { ...IDLE_INPUT, speed: 7.8 }); return a.locomotion; };
    expect(end(30)).toBe('sprint'); expect(end(144)).toBe('sprint'); expect(end(60)).toBe('sprint');
  });
});

describe('stride matching', () => {
  const w = (walk: number, run: number, sprint: number): { walk: number; run: number; sprint: number } => ({ walk, run, sprint });
  it('never falls below the original cadence and is capped', () => {
    for (let v = 0; v <= 12; v += 0.25) {
      const legacy = 3 + v * 1.15;
      for (const weights of [w(1, 0, 0), w(0.45, 0.55, 0), w(0, 1, 0), w(0, 0, 1)]) {
        const o = strideOmega(v, weights);
        expect(o).toBeGreaterThanOrEqual(legacy - 1e-9);
        expect(o).toBeLessThanOrEqual(Math.max(legacy, MAX_STRIDE_OMEGA) + 1e-9);
        expect(Number.isFinite(o)).toBe(true);
      }
    }
  });
  it('moves the feet closer to ground speed at walking pace (less sliding than the original)', () => {
    const v = 4.6; const weights = w(0.45, 0.55, 0);
    const len = weights.walk * STRIDE_LENGTH.walk + weights.run * STRIDE_LENGTH.run;
    const footSpeed = (omega: number): number => (omega * len) / (2 * Math.PI);
    const legacy = footSpeed(3 + v * 1.15); const now = footSpeed(strideOmega(v, weights));
    expect(now).toBeGreaterThan(legacy);
    expect(now).toBeLessThanOrEqual(v * 1.0001); // never overshoots (no moonwalking forwards)
  });
  it('increases monotonically with speed and tolerates bad input', () => {
    let prev = 0;
    for (let v = 0; v <= 9; v += 0.5) { const o = strideOmega(v, w(0, 1, 0)); expect(o).toBeGreaterThanOrEqual(prev - 1e-9); prev = o; }
    expect(Number.isFinite(strideOmega(NaN, w(1, 0, 0)))).toBe(true);
    expect(strideOmega(-3, w(0, 0, 0))).toBe(3);
  });
});

describe('turning and standing starts', () => {
  const run = (a: AnimationController, input: Partial<AnimInput>, s: number): void => { for (let t = 0; t < s; t += 1 / 60) a.update(1 / 60, { ...IDLE_INPUT, ...input }); };
  it('banks into a turn while moving, opposite ways for opposite turns, and stays calm when standing', () => {
    const right = new AnimationController(); run(right, { speed: 6, turnRate: 2.5 }, 1);
    const left = new AnimationController(); run(left, { speed: 6, turnRate: -2.5 }, 1);
    const straight = new AnimationController(); run(straight, { speed: 6, turnRate: 0 }, 1);
    expect(Math.sign(right.pose.spineRoll - straight.pose.spineRoll)).toBe(-Math.sign(left.pose.spineRoll - straight.pose.spineRoll));
    expect(Math.abs(right.pose.spineRoll - straight.pose.spineRoll)).toBeGreaterThan(0.01);
    const still = new AnimationController(); run(still, { speed: 0, turnRate: 3 }, 1);
    const idle = new AnimationController(); run(idle, { speed: 0, turnRate: 0 }, 1);
    expect(Math.abs(still.pose.spineRoll - idle.pose.spineRoll)).toBeLessThan(0.002);
  });
  it('turnRate is optional and out-of-range values are clamped', () => {
    const a = new AnimationController(); run(a, { speed: 6, turnRate: 1e9 }, 1);
    const b = new AnimationController(); run(b, { speed: 6, turnRate: 3 }, 1);
    expect(Math.abs(a.pose.rootRoll - b.pose.rootRoll)).toBeLessThan(1e-6);
  });
  it('settles the gait phase when standing so each start looks the same', () => {
    const starts: number[] = [];
    for (const walkSeconds of [0.7, 1.1, 1.9]) {
      const a = new AnimationController(); run(a, { speed: 4 }, walkSeconds); run(a, {}, 2.5); run(a, { speed: 4 }, 0.05);
      starts.push(a.pose.hipL);
    }
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(0.12);
  });
});
