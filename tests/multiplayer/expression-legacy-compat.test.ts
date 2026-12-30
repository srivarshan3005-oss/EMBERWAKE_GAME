import { describe, expect, it } from 'vitest';
import { EXPRESSIONS, expressionFromSnapshotWire, expressionToLegacyWire, expressionToWire } from '@/character/face';
import { LEGACY_MAX_EXPRESSION_CODE, MAX_EXPRESSION_CODE, parseDuoPacket } from '@/multiplayer/DuoProtocol';

const wire = (p: unknown): string => JSON.stringify(p);
const base = { v: 1, seq: 1, x: 0, y: 0, z: 0, yaw: 0, speed: 0, grounded: true, sprinting: false, crouched: false };

describe('expression wire compatibility with peers that predate the four added expressions', () => {
  it('never puts a code above the original range in the legacy field', () => {
    for (const n of EXPRESSIONS) expect(expressionToLegacyWire(n)).toBeLessThanOrEqual(LEGACY_MAX_EXPRESSION_CODE);
  });
  it('keeps the original nine expressions identical on both fields', () => {
    for (const n of EXPRESSIONS.slice(0, 9)) expect(expressionToLegacyWire(n)).toBe(expressionToWire(n));
  });
  it('maps each added expression to a sensible legacy equivalent', () => {
    expect(EXPRESSIONS[expressionToLegacyWire('fearful')]).toBe('surprised');
    expect(EXPRESSIONS[expressionToLegacyWire('curious')]).toBe('neutral');
    expect(EXPRESSIONS[expressionToLegacyWire('determined')]).toBe('focused');
    expect(EXPRESSIONS[expressionToLegacyWire('relief')]).toBe('happy');
  });
  it('a legacy validator limit (8) still accepts what new senders put in ex, and the exact code travels in ex2', () => {
    for (const n of EXPRESSIONS) {
      const ex = expressionToLegacyWire(n); const exact = expressionToWire(n);
      const packet = { ...base, t: 'psnap', pid: 'p1', ...(ex ? { ex } : {}), ...(exact > LEGACY_MAX_EXPRESSION_CODE ? { ex2: exact } : {}) };
      expect(parseDuoPacket(wire(packet))).not.toBeNull();
      expect(((packet as { ex?: number }).ex ?? 0) <= 8).toBe(true);
    }
  });
  it('rejects out-of-range or malformed codes in either field', () => {
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex: 9 }))).toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex2: 13 }))).toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex2: 1.5 }))).toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'snapshot', ex2: 'x' }))).toBeNull();
    expect(parseDuoPacket(wire({ ...base, t: 'psnap', pid: 'p1', ex2: MAX_EXPRESSION_CODE }))).not.toBeNull();
  });
  it('receivers prefer the exact code, fall back to the legacy field, and ignore garbage', () => {
    expect(expressionFromSnapshotWire(4, 9)).toBe('fearful');
    expect(expressionFromSnapshotWire(1, undefined)).toBe('happy');
    expect(expressionFromSnapshotWire(undefined, 12)).toBe('relief');
    expect(expressionFromSnapshotWire(undefined, undefined)).toBeNull();
    expect(expressionFromSnapshotWire(2, 99)).toBe('sad');
    expect(expressionFromSnapshotWire('x', 'y')).toBeNull();
  });
});
