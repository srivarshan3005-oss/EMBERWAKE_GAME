import { describe, expect, it } from 'vitest';
import { BROW_STYLES, DEFAULT_APPEARANCE, FACE_SHAPES, HAIR_STYLES, HEADWEAR, sanitizeAppearance } from '@/character/appearance';
import type { CharacterAppearance } from '@/character/appearance';
import { CHARACTER_PRESETS, PRESET_IDS, matchPreset } from '@/character/presets';
import { bootCharacter } from './bootCharacter';
import type { FakeElement } from './fakeDom';

type Boot = ReturnType<typeof bootCharacter>;
const KEY = 'emberwake.appearance.v1';
const rowButtons = (g: Boot, label: string): Map<string, FakeElement> => {
  const card = g.dom.root.find((e) => e.className === 'ew-char-card')!;
  const i = card.children.findIndex((c) => c.textContent === label);
  expect(i).toBeGreaterThan(-1);
  const row = card.children[i + 1]!;
  return new Map(row.children.map((b) => [b.textContent, b]));
};
const openAppearance = (g: Boot): void => { g.mod.openPanel('appearance'); };
const LOOK_KEYS = ['skinTone', 'hairStyle', 'hairColor', 'eyeColor', 'facialHair', 'height', 'build', 'outfit', 'outfitColor', 'headwear', 'backpack', 'face', 'brows'] as const;

describe('named presets through the real appearance panel', () => {
  it('offers one button per named character and applies each look to the player and the saved appearance', () => {
    const g = bootCharacter();
    g.mod.setAppearance({ name: 'Ash' });
    for (const id of PRESET_IDS) {
      openAppearance(g);
      const buttons = rowButtons(g, 'Look preset');
      expect([...buttons.keys()]).toEqual([...PRESET_IDS]);
      buttons.get(id)!.click();
      const preset = CHARACTER_PRESETS[id];
      for (const k of LOOK_KEYS) { expect(g.mod.appearance[k]).toBe(preset[k]); expect(g.avatar.currentAppearance[k]).toBe(preset[k]); }
      expect(g.mod.appearance.name).toBe('Ash');
      const saved = JSON.parse(g.dom.storage.get(KEY)!) as CharacterAppearance;
      for (const k of LOOK_KEYS) expect(saved[k]).toBe(preset[k]);
      expect(saved.name).toBe('Ash');
      expect(matchPreset(g.mod.appearance)).toBe(id);
      // The panel re-renders with the matching preset highlighted and no other.
      const after = rowButtons(g, 'Look preset');
      for (const [name, b] of after) expect(b.className.includes(' on')).toBe(name === id);
    }
    g.mod.dispose(); g.avatar.dispose();
  });
  it('changes the visible character: scale, hair, hood and face differ for every preset', () => {
    const g = bootCharacter(); const seen = new Set<string>();
    for (const id of PRESET_IDS) {
      openAppearance(g); rowButtons(g, 'Look preset').get(id)!.click();
      const inner = g.avatar as unknown as { hairExtras: Record<string, { visible: boolean }>; headwear: Record<string, { visible: boolean }>; head: { scale: { x: number; y: number } } };
      const hair = Object.entries(inner.hairExtras).filter(([, v]) => v.visible).map(([k]) => k).join('+');
      const wear = Object.entries(inner.headwear).filter(([, v]) => v.visible).map(([k]) => k).join('+');
      seen.add([g.avatar.group.scale.x.toFixed(2), g.avatar.group.scale.y.toFixed(2), hair, wear, inner.head.scale.x.toFixed(3)].join('|'));
    }
    expect(seen.size).toBe(5);
    g.mod.dispose(); g.avatar.dispose();
  });
  it('hand-editing after a preset removes the highlight but keeps everything else', () => {
    const g = bootCharacter(); openAppearance(g);
    rowButtons(g, 'Look preset').get('doran')!.click();
    rowButtons(g, 'Hair style').get('curly')!.click();
    expect(g.mod.appearance.hairStyle).toBe('curly'); expect(g.mod.appearance.facialHair).toBe('beard'); expect(matchPreset(g.mod.appearance)).toBeNull();
    for (const b of rowButtons(g, 'Look preset').values()) expect(b.className.includes(' on')).toBe(false);
    g.mod.dispose(); g.avatar.dispose();
  });
  it('exposes every hair style, headwear, face shape and brow style as working buttons', () => {
    const g = bootCharacter(); openAppearance(g);
    const check = (label: string, list: readonly string[], key: keyof CharacterAppearance): void => {
      const buttons = rowButtons(g, label); expect([...buttons.keys()]).toEqual([...list]);
      for (const v of list) { rowButtons(g, label).get(v)!.click(); expect(g.mod.appearance[key]).toBe(v); expect(g.avatar.currentAppearance[key]).toBe(v); }
    };
    check('Hair style', HAIR_STYLES, 'hairStyle'); check('Headwear', HEADWEAR, 'headwear'); check('Face shape', FACE_SHAPES, 'face'); check('Brows', BROW_STYLES, 'brows');
    g.mod.dispose(); g.avatar.dispose();
  });
});

describe('old saves and customised characters keep their look', () => {
  const v1 = { name: 'Ash', skinTone: 4, hairStyle: 'tied', hairColor: 2, eyeColor: 1, facialHair: 'beard', height: 1.05, build: 0.95, outfit: 'smith', outfitColor: 0x123456, headwear: 'goggles', backpack: false };
  it('loads a version-1 appearance (no face or brows) from storage exactly, with the new fields defaulted', () => {
    const g = bootCharacter({ storage: { [KEY]: JSON.stringify(v1) } });
    for (const [k, v] of Object.entries(v1)) { expect((g.mod.appearance as unknown as Record<string, unknown>)[k]).toEqual(v); expect((g.avatar.currentAppearance as unknown as Record<string, unknown>)[k]).toEqual(v); }
    expect(g.mod.appearance.face).toBe('classic'); expect(g.mod.appearance.brows).toBe('straight');
    expect(g.avatar.group.scale.y).toBeCloseTo(1.05, 5);
    g.mod.dispose(); g.avatar.dispose();
  });
  it('round-trips a customised character (including new fields) through save data and a second boot', () => {
    const g = bootCharacter();
    g.mod.setAppearance({ ...v1, hairStyle: 'bun', headwear: 'hood', face: 'broad', brows: 'heavy' } as Partial<CharacterAppearance>);
    const saved = JSON.parse(JSON.stringify(g.mod.serialize()));
    const stored = g.dom.storage.get(KEY)!;
    g.mod.reset(); g.mod.deserialize(saved);
    expect(g.mod.appearance).toEqual(sanitizeAppearance({ ...v1, hairStyle: 'bun', headwear: 'hood', face: 'broad', brows: 'heavy' }));
    const g2 = bootCharacter({ storage: { [KEY]: stored } });
    expect(g2.mod.appearance.face).toBe('broad'); expect(g2.avatar.currentAppearance.hairStyle).toBe('bun'); expect(g2.avatar.currentAppearance.headwear).toBe('hood');
    for (const x of [g, g2]) { x.mod.dispose(); x.avatar.dispose(); }
  });
  it('loads old save data that has no new fields, with unknown or hostile values replaced by defaults', () => {
    const g = bootCharacter();
    g.mod.deserialize({ appearance: v1 });
    expect(g.mod.appearance.skinTone).toBe(4); expect(g.mod.appearance.face).toBe('classic');
    for (const hostile of [{ face: 'melon', brows: 5, hairStyle: 'mohawk', headwear: {} }, { face: null }, { appearance: { face: '<script>' } }]) {
      g.mod.reset(); expect(() => g.mod.deserialize({ appearance: hostile })).not.toThrow();
      expect(FACE_SHAPES).toContain(g.mod.appearance.face); expect(BROW_STYLES).toContain(g.mod.appearance.brows); expect(HAIR_STYLES).toContain(g.mod.appearance.hairStyle);
    }
    g.mod.dispose(); g.avatar.dispose();
  });
  it('recovers from corrupt storage without losing the ability to customise', () => {
    const g = bootCharacter({ storage: { [KEY]: '{not json' } });
    expect(g.mod.appearance.hairStyle).toBeDefined(); expect(g.mod.appearance.face).toBe(DEFAULT_APPEARANCE.face);
    g.mod.setAppearance({ face: 'round' }); expect(JSON.parse(g.dom.storage.get(KEY)!).face).toBe('round');
    g.mod.dispose(); g.avatar.dispose();
  });
});
