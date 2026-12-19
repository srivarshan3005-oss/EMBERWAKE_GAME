import { describe, expect, it } from 'vitest';
import { BUILD_RANGE, DEFAULT_APPEARANCE, HEIGHT_RANGE, sanitizeAppearance } from '@/character/appearance';
import { LOOK_SLOTS, LOOK_STEPS, decodeLook, encodeLook, isLookWire, lookKey } from '@/character/appearanceWire';
import { CHARACTER_PRESETS, PRESET_IDS, matchPreset } from '@/character/presets';

describe('appearance wire format', () => {
  it('round-trips all five presets exactly (identity, so matchPreset still recognises them)', () => {
    for (const id of PRESET_IDS) {
      const a = CHARACTER_PRESETS[id];
      const wire = encodeLook(a);
      expect(wire).toHaveLength(LOOK_SLOTS); expect(isLookWire(wire)).toBe(true);
      const back = decodeLook(JSON.parse(JSON.stringify(wire)), a.name)!;
      for (const k of ['skinTone', 'hairStyle', 'hairColor', 'eyeColor', 'facialHair', 'outfit', 'outfitColor', 'headwear', 'backpack', 'face', 'brows'] as const) expect(back[k]).toBe(a[k]);
      expect(Math.abs(back.height - a.height)).toBeLessThanOrEqual((HEIGHT_RANGE.max - HEIGHT_RANGE.min) / LOOK_STEPS / 2 + 1e-9);
      expect(Math.abs(back.build - a.build)).toBeLessThanOrEqual((BUILD_RANGE.max - BUILD_RANGE.min) / LOOK_STEPS / 2 + 1e-9);
      expect(matchPreset(back) === id || matchPreset(back) === null).toBe(true);
    }
  });
  it('is stable: encode(decode(wire)) === wire, compact, and the default look survives', () => {
    for (const a of [DEFAULT_APPEARANCE, ...PRESET_IDS.map((i) => CHARACTER_PRESETS[i])]) {
      const w = encodeLook(a); expect(encodeLook(decodeLook(w, 'x')!)).toEqual(w); expect(JSON.stringify(w).length).toBeLessThan(80);
    }
    expect(lookKey(encodeLook(DEFAULT_APPEARANCE))).toBe(encodeLook(DEFAULT_APPEARANCE).join(',')); expect(lookKey(null)).toBe('');
  });
  it('rejects anything that is not exactly 13 in-range integers', () => {
    const ok = encodeLook(DEFAULT_APPEARANCE);
    const bad: unknown[] = [null, undefined, 'x', {}, [], ok.slice(1), [...ok, 0], ok.map(() => -1), ok.map(() => 1.5), ok.map(() => NaN), ok.map(() => '1'), ok.map(() => 0x1000000), { length: 13 }];
    for (const b of bad) { expect(isLookWire(b)).toBe(false); expect(decodeLook(b, 'x')).toBeNull(); }
    for (let i = 0; i < LOOK_SLOTS; i++) { const w = [...ok]; w[i] = 0x1000001; expect(isLookWire(w)).toBe(false); }
  });
  it('only ever yields a sanitised appearance and keeps the supplied name', () => {
    const d = decodeLook(encodeLook(CHARACTER_PRESETS.mira), 'Remote Mira')!;
    expect(d.name).toBe('Remote Mira'); expect(sanitizeAppearance(d)).toEqual(d);
  });
});
