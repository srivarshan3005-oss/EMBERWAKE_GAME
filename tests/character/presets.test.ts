import { describe, expect, it } from 'vitest';
import {
  BROW_STYLES, DEFAULT_APPEARANCE, FACE_SHAPES, HAIR_STYLES, HEADWEAR, LEGACY_HAIR_STYLES, LEGACY_HEADWEAR, appearanceFromSeed, sanitizeAppearance,
} from '@/character/appearance';
import { CHARACTER_FACE_PROFILES, CHARACTER_PRESETS, PRESET_IDS, faceProfileFor, presetAppearance, presetForName } from '@/character/presets';

/** Outputs of the ORIGINAL appearanceFromSeed (before this work), captured from the unmodified source. */
const GOLDEN: Record<string, Record<string, unknown>> = {
  '1:Ash': { name: 'Ash', skinTone: 0, hairStyle: 'long', hairColor: 0, eyeColor: 0, facialHair: 'none', height: 0.9909722884185612, build: 1.0464106951653958, outfit: 'ranger', outfitColor: 4608845, headwear: 'headband', backpack: true },
  '3:T': { name: 'T', skinTone: 0, hairStyle: 'cropped', hairColor: 6, eyeColor: 4, facialHair: 'stubble', height: 0.9616457438096404, build: 0.976825323132798, outfit: 'field', outfitColor: 6117946, headwear: 'hat', backpack: true },
  '7:Wren': { name: 'Wren', skinTone: 0, hairStyle: 'long', hairColor: 5, eyeColor: 1, facialHair: 'none', height: 0.9809383696876467, build: 1.0734324149508028, outfit: 'scholar', outfitColor: 4149094, headwear: 'hat', backpack: false },
  '42:Mara': { name: 'Mara', skinTone: 3, hairStyle: 'tied', hairColor: 6, eyeColor: 1, facialHair: 'none', height: 0.9556450854986906, build: 0.9828552599903195, outfit: 'field', outfitColor: 3095354, headwear: 'hat', backpack: false },
  '1234:Oak': { name: 'Oak', skinTone: 0, hairStyle: 'cropped', hairColor: 5, eyeColor: 1, facialHair: 'none', height: 1.0223484612070024, build: 0.9199856144515798, outfit: 'field', outfitColor: 4149094, headwear: 'goggles', backpack: true },
};

describe('version-1 compatibility', () => {
  it('seeded survivors keep exactly the look they had before the new styles existed', () => {
    for (const [key, expected] of Object.entries(GOLDEN)) {
      const [seed, name] = key.split(':') as [string, string];
      const got = appearanceFromSeed(Number(seed), name) as unknown as Record<string, unknown>;
      for (const [field, value] of Object.entries(expected)) expect(got[field]).toEqual(value);
    }
  });
  it('seeded survivors never use the styles added later', () => {
    for (let s = 0; s < 400; s++) {
      const a = appearanceFromSeed(s, 'x');
      expect((LEGACY_HAIR_STYLES as readonly string[]).includes(a.hairStyle)).toBe(true);
      expect((LEGACY_HEADWEAR as readonly string[]).includes(a.headwear)).toBe(true);
    }
  });
  it('old saves without face or brows load with defaults and are otherwise unchanged', () => {
    const v1 = { name: 'Ash', skinTone: 4, hairStyle: 'tied', hairColor: 2, eyeColor: 1, facialHair: 'beard', height: 1.05, build: 0.95, outfit: 'smith', outfitColor: 0x123456, headwear: 'goggles', backpack: false };
    const a = sanitizeAppearance(v1);
    expect(a.face).toBe('classic'); expect(a.brows).toBe('straight');
    for (const [k, v] of Object.entries(v1)) expect((a as unknown as Record<string, unknown>)[k]).toEqual(v);
  });
  it('rejects unknown face and brow values and null input', () => {
    const a = sanitizeAppearance({ face: 'melon', brows: 7, hairStyle: 'dreadlocks' });
    expect(a.face).toBe(DEFAULT_APPEARANCE.face); expect(a.brows).toBe(DEFAULT_APPEARANCE.brows); expect(a.hairStyle).toBe(DEFAULT_APPEARANCE.hairStyle);
    expect(sanitizeAppearance(null)).toEqual({ ...DEFAULT_APPEARANCE });
  });
  it('accepts every new option', () => {
    for (const hairStyle of HAIR_STYLES) expect(sanitizeAppearance({ hairStyle }).hairStyle).toBe(hairStyle);
    for (const headwear of HEADWEAR) expect(sanitizeAppearance({ headwear }).headwear).toBe(headwear);
    for (const face of FACE_SHAPES) expect(sanitizeAppearance({ face }).face).toBe(face);
    for (const brows of BROW_STYLES) expect(sanitizeAppearance({ brows }).brows).toBe(brows);
  });
  it('round-trips through JSON (save/load) unchanged', () => {
    for (const id of PRESET_IDS) { const a = presetAppearance(id); expect(sanitizeAppearance(JSON.parse(JSON.stringify(a)))).toEqual(a); }
  });
});

describe('named character presets', () => {
  it('exist for Kairo, Mira, Doran, Sena and Taven and are valid appearances', () => {
    expect([...PRESET_IDS]).toEqual(['kairo', 'mira', 'doran', 'sena', 'taven']);
    for (const id of PRESET_IDS) {
      const p = CHARACTER_PRESETS[id];
      expect(sanitizeAppearance(p)).toEqual({ ...p });
      expect(p.name.toLowerCase()).toBe(id);
    }
  });
  it('are visibly distinct from one another', () => {
    const sig = (id: (typeof PRESET_IDS)[number]): string => { const p = CHARACTER_PRESETS[id]; return [p.skinTone, p.hairStyle, p.hairColor, p.eyeColor, p.facialHair, p.headwear, p.face, p.brows, p.outfitColor].join('|'); };
    expect(new Set(PRESET_IDS.map(sig)).size).toBe(5);
    const keys = ['skinTone', 'hairStyle', 'hairColor', 'eyeColor', 'facialHair', 'headwear', 'face', 'brows', 'outfitColor', 'height', 'build'] as const;
    for (const a of PRESET_IDS) for (const b of PRESET_IDS) {
      if (a >= b) continue;
      const diff = keys.filter((k) => CHARACTER_PRESETS[a][k] !== CHARACTER_PRESETS[b][k]).length;
      expect(diff).toBeGreaterThanOrEqual(6);
    }
  });
  it('match the established roles and keep distinct silhouettes', () => {
    expect(CHARACTER_PRESETS.doran.build).toBeGreaterThan(CHARACTER_PRESETS.mira.build);
    expect(CHARACTER_PRESETS.taven.height).toBeGreaterThan(CHARACTER_PRESETS.mira.height);
    expect(CHARACTER_PRESETS.doran.facialHair).toBe('beard');
    expect(CHARACTER_PRESETS.sena.hairStyle).toBe('bun');
    expect(CHARACTER_PRESETS.taven.headwear).toBe('hood');
    expect(CHARACTER_PRESETS.mira.hairStyle).toBe('long');
  });
  it('are immutable and copies are mutable and independent', () => {
    const a = presetAppearance('kairo'); a.name = 'Changed';
    expect(CHARACTER_PRESETS.kairo.name).toBe('Kairo');
    expect(Object.isFrozen(CHARACTER_PRESETS.kairo)).toBe(true);
  });
  it('look up by name case-insensitively and reject anything else', () => {
    expect(presetForName(' MIRA ')?.hairStyle).toBe('long');
    expect(presetForName('Vael')).toBeNull(); expect(presetForName('')).toBeNull(); expect(presetForName('__proto__')).toBeNull();
  });
  it('have distinct face personalities and a default for everyone else', () => {
    const profiles = PRESET_IDS.map((id) => JSON.stringify(CHARACTER_FACE_PROFILES[id]));
    expect(new Set(profiles).size).toBe(5);
    expect(faceProfileFor('nobody').resting).toBe('neutral');
    expect(faceProfileFor('taven').resting).toBe('angry');
  });
});
