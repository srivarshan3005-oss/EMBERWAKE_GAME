import { describe, expect, it } from 'vitest';
import {
  BLINK_DURATION, EXPRESSIONS, FACE_KEYS, FaceController, blinkCurve, expressionForAction, expressionTarget, lipSyncFromText, mulberry32, sampleVisemes,
} from '@/character/face';
import type { FaceContext } from '@/character/face';

const run = (f: FaceController, seconds: number, ctx: FaceContext = {}): void => { for (let t = 0; t < seconds; t += 1 / 60) f.update(1 / 60, ctx); };

describe('expression targets', () => {
  it('defines a finite, bounded target for every expression', () => {
    for (const name of EXPRESSIONS) {
      const p = expressionTarget(name, 1);
      for (const k of FACE_KEYS) { expect(Number.isFinite(p[k])).toBe(true); expect(Math.abs(p[k])).toBeLessThanOrEqual(1.0001); }
    }
  });
  it('scales with intensity and neutral is all zero', () => {
    const full = expressionTarget('happy', 1); const half = expressionTarget('happy', 0.5);
    expect(half.smile).toBeCloseTo(full.smile / 2, 5);
    const n = expressionTarget('neutral', 1);
    for (const k of FACE_KEYS) expect(n[k]).toBe(0);
  });
  it('has the expected character: smiles smile, anger frowns the brows, sleep closes eyes', () => {
    expect(expressionTarget('happy').smile).toBeGreaterThan(0.3);
    expect(expressionTarget('sad').smile).toBeLessThan(0);
    expect(expressionTarget('angry').browAngleL).toBeGreaterThan(0.3);
    expect(expressionTarget('sad').browAngleL).toBeLessThan(-0.3);
    expect(expressionTarget('surprised').browRaiseL).toBeGreaterThan(0.8);
    expect(expressionTarget('asleep').lidL).toBe(1);
  });
  it('covers the full required emotion set with distinct, plausible faces', () => {
    for (const n of ['neutral', 'happy', 'sad', 'angry', 'surprised', 'fearful', 'curious', 'focused', 'tired', 'determined', 'pain', 'relief']) expect(EXPRESSIONS).toContain(n);
    expect(expressionTarget('fearful').browRaiseL).toBeGreaterThan(0.6);
    expect(expressionTarget('fearful').browAngleL).toBeLessThan(0);
    expect(expressionTarget('fearful').lidL).toBe(0);
    expect(expressionTarget('curious').smile).toBeGreaterThan(0);
    expect(expressionTarget('determined').browAngleL).toBeGreaterThan(0.3);
    expect(expressionTarget('relief').smile).toBeGreaterThan(0.2);
    expect(expressionTarget('relief').lidL).toBeGreaterThan(0.2);
    const keyOf = (n: (typeof EXPRESSIONS)[number]) => FACE_KEYS.map((k) => expressionTarget(n)[k].toFixed(3)).join(',');
    expect(new Set(EXPRESSIONS.map(keyOf)).size).toBe(EXPRESSIONS.length);
  });
  it('keeps the original nine expression codes stable', () => {
    expect(EXPRESSIONS.slice(0, 9)).toEqual(['neutral', 'happy', 'sad', 'angry', 'surprised', 'focused', 'tired', 'pain', 'asleep']);
  });
  it('maps body actions to automatic expressions', () => {
    expect(expressionForAction('death')?.name).toBe('asleep');
    expect(expressionForAction('reaction')?.name).toBe('pain');
    expect(expressionForAction('celebrate')?.name).toBe('happy');
    expect(expressionForAction('gather')?.name).toBe('focused');
    expect(expressionForAction(null)).toBeNull();
    expect(expressionForAction('interact')).toBeNull();
  });
});

describe('blinking', () => {
  it('blink curve closes and reopens smoothly within its duration', () => {
    expect(blinkCurve(0)).toBe(0);
    expect(blinkCurve(BLINK_DURATION)).toBe(0);
    let peak = 0; let prev = 0; let maxStep = 0;
    for (let t = 0; t <= BLINK_DURATION; t += 0.002) { const v = blinkCurve(t); peak = Math.max(peak, v); maxStep = Math.max(maxStep, Math.abs(v - prev)); prev = v; }
    expect(peak).toBe(1);
    expect(maxStep).toBeLessThan(0.15);
  });
  it('blinks naturally: every few seconds, deterministic per seed, and fully closes', () => {
    const count = (seed: number): number => {
      const f = new FaceController(seed); let blinks = 0; let was = false; let peak = 0;
      for (let t = 0; t < 60; t += 1 / 60) { f.update(1 / 60); const closed = f.blink > 0.5; if (closed && !was) blinks++; was = closed; peak = Math.max(peak, f.pose.lidL); }
      expect(peak).toBeGreaterThan(0.95);
      return blinks;
    };
    const n = count(5);
    expect(n).toBeGreaterThan(8); expect(n).toBeLessThan(30);
    expect(count(5)).toBe(n);
  });
  it('blinks faster for a higher blink rate and not at all while asleep or submerged', () => {
    const rate = (r: number): number => { const f = new FaceController(9, { resting: 'neutral', restingStrength: 0, blinkRate: r, gaze: 1 }); let b = 0; let was = false; for (let t = 0; t < 60; t += 1 / 60) { f.update(1 / 60); const c = f.blink > 0.5; if (c && !was) b++; was = c; } return b; };
    expect(rate(2)).toBeGreaterThan(rate(0.5));
    const sleeper = new FaceController(3); sleeper.setExpression('asleep'); let maxBlink = 0;
    for (let t = 0; t < 30; t += 1 / 60) { sleeper.update(1 / 60); maxBlink = Math.max(maxBlink, sleeper.blink); }
    expect(maxBlink).toBe(0);
    const diver = new FaceController(3); let dive = 0;
    for (let t = 0; t < 30; t += 1 / 60) { diver.update(1 / 60, { submerged: true }); dive = Math.max(dive, diver.blink); }
    expect(dive).toBe(0);
  });
  it('triggerBlink forces one immediately', () => {
    const f = new FaceController(1); f.triggerBlink(); let peak = 0;
    for (let t = 0; t < 0.3; t += 1 / 60) { f.update(1 / 60); peak = Math.max(peak, f.pose.lidL); }
    expect(peak).toBeGreaterThan(0.9);
  });
});

describe('FaceController', () => {
  it('moves smoothly towards an expression with no single-frame jump larger than 25%', () => {
    const f = new FaceController(2); run(f, 0.5);
    f.setExpression('happy', 1);
    let prev = f.pose.smile; let maxJump = 0;
    for (let t = 0; t < 1; t += 1 / 60) { f.update(1 / 60); maxJump = Math.max(maxJump, Math.abs(f.pose.smile - prev)); prev = f.pose.smile; }
    expect(maxJump).toBeLessThan(0.25 * 0.75);
    expect(f.pose.smile).toBeGreaterThan(0.6);
  });
  it('returns to the resting look after a timed expression', () => {
    const f = new FaceController(2); f.setExpression('angry', 1, 0.5); run(f, 0.3);
    expect(f.currentExpression).toBe('angry'); run(f, 2);
    expect(f.currentExpression).toBe('neutral');
    expect(Math.abs(f.pose.browAngleL)).toBeLessThan(0.05);
  });
  it('shows the action-driven expression unless a manual one is set', () => {
    const f = new FaceController(2); run(f, 1.2, { action: 'reaction' });
    expect(f.pose.mouthOpen).toBeGreaterThan(0.2); expect(f.pose.browAngleL).toBeLessThan(-0.2);
    f.setExpression('happy', 1); run(f, 1.2, { action: 'reaction' });
    expect(f.pose.smile).toBeGreaterThan(0.5);
  });
  it('honours a character personality at rest', () => {
    const grim = new FaceController(4, { resting: 'angry', restingStrength: 0.4, blinkRate: 1, gaze: 1 }); run(grim, 2);
    const warm = new FaceController(4, { resting: 'happy', restingStrength: 0.4, blinkRate: 1, gaze: 1 }); run(warm, 2);
    expect(grim.pose.browAngleL).toBeGreaterThan(0.2); expect(warm.pose.smile).toBeGreaterThan(0.2);
  });
  it('keeps gaze inside -1..1 and obeys lookAt then resumes idle gaze', () => {
    const f = new FaceController(8); f.lookAt(5, -5, 0.5); run(f, 0.4);
    expect(f.pose.lookX).toBeGreaterThan(0.8); expect(f.pose.lookY).toBeLessThan(-0.8);
    run(f, 6); for (const k of ['lookX', 'lookY'] as const) expect(Math.abs(f.pose[k])).toBeLessThanOrEqual(1);
  });
  it('produces finite output for hostile inputs', () => {
    const f = new FaceController(1);
    for (const dt of [NaN, -1, 0, 1e9, Infinity]) f.update(dt);
    f.setExpression('nope' as never, NaN, -3); f.lookAt(NaN, NaN, NaN); f.speak(''); f.speak('x'.repeat(100000));
    run(f, 1);
    for (const k of FACE_KEYS) expect(Number.isFinite(f.pose[k])).toBe(true);
  });
});

describe('lip-sync foundation', () => {
  it('opens the mouth on vowels and closes between words and at the end', () => {
    const frames = lipSyncFromText('Hello, old friend. Ah!');
    expect(frames.length).toBeGreaterThan(10);
    const opens = frames.map((fr) => fr.open);
    expect(Math.max(...opens)).toBe(1);
    expect(opens.some((o) => o === 0)).toBe(true);
    expect(frames[frames.length - 1]?.open).toBe(0);
    for (let i = 1; i < frames.length; i++) expect((frames[i] as { t: number }).t).toBeGreaterThanOrEqual((frames[i - 1] as { t: number }).t);
  });
  it('samples by linear interpolation and is zero outside the track', () => {
    const frames = [{ t: 0, open: 0 }, { t: 1, open: 1 }, { t: 2, open: 0 }];
    expect(sampleVisemes(frames, 0.5)).toBeCloseTo(0.5, 5);
    expect(sampleVisemes(frames, 1)).toBeCloseTo(1, 5);
    expect(sampleVisemes(frames, 5)).toBe(0); expect(sampleVisemes(frames, -1)).toBe(0); expect(sampleVisemes([], 0.1)).toBe(0);
  });
  it('drives the face mouth while speaking and stops afterwards', () => {
    const f = new FaceController(6); f.speak('Aaaah, I am awake!'); let peak = 0;
    for (let t = 0; t < 1.2; t += 1 / 60) { f.update(1 / 60); peak = Math.max(peak, f.pose.mouthOpen); }
    expect(peak).toBeGreaterThan(0.5); expect(f.isSpeaking).toBe(true);
    run(f, 6);
    expect(f.isSpeaking).toBe(false); expect(f.pose.mouthOpen).toBeLessThan(0.05);
  });
});

describe('mulberry32', () => {
  it('is deterministic and in [0,1)', () => {
    const a = mulberry32(7); const b = mulberry32(7);
    for (let i = 0; i < 100; i++) { const v = a(); expect(v).toBe(b()); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
});
