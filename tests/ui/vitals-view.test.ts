import { describe, expect, it } from 'vitest';
import { CRITICAL_LEVEL, LOW_LEVEL, RECOVERY_TEXT, WARNING_TEXT, levelOf, temperatureStatus, vitalsView } from '@/ui/vitalsView';

const base = { health: 100, hunger: 100, thirst: 100, stamina: 100, bodyTemp: 37, sicknessSeconds: 0, dead: false };

describe('vitals view model', () => {
  it('maps real vitals to rows in a fixed order with rounded values', () => {
    const v = vitalsView({ ...base, health: 72.6, hunger: 41.2, thirst: 18, stamina: 5 });
    expect(v.rows.map((r) => [r.id, r.value, r.level])).toEqual([['health', 73, 'ok'], ['hunger', 41, 'ok'], ['thirst', 18, 'critical'], ['stamina', 5, 'critical']]);
  });
  it('uses the same critical threshold as the vitals system', () => {
    expect(CRITICAL_LEVEL).toBe(20);
    expect(levelOf(20)).toBe('critical'); expect(levelOf(21)).toBe('low'); expect(levelOf(LOW_LEVEL)).toBe('low'); expect(levelOf(41)).toBe('ok');
  });
  it('clamps and survives non-finite values', () => {
    const v = vitalsView({ ...base, health: -50, hunger: 400, thirst: Number.NaN, stamina: Infinity });
    expect(v.rows.map((r) => r.value)).toEqual([0, 100, 0, 0]);
  });
  it('classifies body temperature with the same bounds as the damage rules', () => {
    expect(temperatureStatus(34.9)).toEqual({ label: 'Hypothermia', level: 'critical' });
    expect(temperatureStatus(35.5).level).toBe('low'); expect(temperatureStatus(37).label).toBe('Normal');
    expect(temperatureStatus(39).level).toBe('low'); expect(temperatureStatus(40).label).toBe('Overheating');
    expect(temperatureStatus(Number.NaN).label).toBe('Unknown');
  });
  it('reports sickness and death', () => {
    expect(vitalsView({ ...base, sicknessSeconds: 5 }).sick).toBe(true); expect(vitalsView({ ...base, dead: true }).dead).toBe(true);
  });
  it('has warning and recovery text for every stat the vitals system can flag', () => {
    for (const k of ['health', 'hunger', 'thirst', 'temperature']) { expect(WARNING_TEXT[k]).toBeTruthy(); expect(RECOVERY_TEXT[k]).toBeTruthy(); }
  });
});
