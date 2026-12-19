import { afterEach, describe, expect, it } from 'vitest';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { acquireGeometry, sharedGeometries, sharedMaterials, sharedTextures } from '@/character/materials';
import { setCharacterQuality } from '@/character/lod';
import type { CharacterLod } from '@/character/lod';
import { BROW_STYLES, FACE_SHAPES, HAIR_STYLES, HEADWEAR, DEFAULT_APPEARANCE, appearanceFromSeed } from '@/character/appearance';
import { PRESET_IDS } from '@/character/presets';
import { geoKey, specForLod } from '@/character/geometrySpec';
import type { GeoSpec } from '@/character/geometrySpec';

afterEach(() => { setCharacterQuality('high'); });
const empty = (): void => { expect(sharedGeometries.size).toBe(0); expect(sharedMaterials.size).toBe(0); expect(sharedTextures.size).toBe(0); expect(PlayerAvatar.liveCount).toBe(0); };

/** Deterministic pseudo-random sequence for the stress test. */
const rng = (seed: number): (() => number) => { let a = seed; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; };

describe('reference counting across the whole avatar lifecycle', () => {
  it('spawn then despawn returns every cache to empty, with and without private materials', () => {
    const list = [new PlayerAvatar(), new PlayerAvatar({ privateMaterials: true }), new PlayerAvatar()];
    expect(PlayerAvatar.liveCount).toBe(3); expect(sharedGeometries.size).toBeGreaterThan(10);
    for (const a of list) a.dispose();
    empty();
  });
  it('appearance changes never leak or duplicate shared resources', () => {
    const a = new PlayerAvatar(); const geoms = sharedGeometries.size; const mats = sharedMaterials.size; const tex = sharedTextures.size;
    for (const hairStyle of HAIR_STYLES) for (const headwear of HEADWEAR) a.setAppearance({ ...DEFAULT_APPEARANCE, hairStyle, headwear });
    for (const face of FACE_SHAPES) for (const brows of BROW_STYLES) a.setAppearance({ ...DEFAULT_APPEARANCE, face, brows });
    for (const id of PRESET_IDS) a.applyPreset(id);
    for (let i = 0; i < 50; i++) a.setAppearance(appearanceFromSeed(i, 'x'));
    a.setAppearance(0xffccaa, 0x112233); a.setOutfitColor(0x445566);
    expect(sharedGeometries.size).toBe(geoms); expect(sharedMaterials.size).toBe(mats); expect(sharedTextures.size).toBe(tex);
    a.dispose(); empty();
  });
  it('LOD switching keeps one geometry reference per part and releases tessellations nobody uses', () => {
    const a = new PlayerAvatar(); const atLod0 = sharedGeometries.size;
    const seq: CharacterLod[] = [1, 2, 1, 0, 2, 2, 0, 1, 0];
    for (const l of seq) a.setLod(l);
    expect(sharedGeometries.size).toBe(atLod0);
    a.setLod(2); const atLod2 = sharedGeometries.size; expect(atLod2).toBeLessThan(atLod0);
    const probe: GeoSpec = { t: 'sphere', w: 10, h: 8 };
    expect(sharedGeometries.refsOf(geoKey(probe))).toBe(0); // high tessellation no longer held at LOD 2
    expect(sharedGeometries.refsOf(geoKey(specForLod(probe, 2)))).toBeGreaterThan(10);
    a.dispose(); empty();
  });
  it('two avatars at different levels share only what they both use and free the rest independently', () => {
    const a = new PlayerAvatar(); const b = new PlayerAvatar(); b.setLod(2);
    const probe: GeoSpec = { t: 'sphere', w: 10, h: 8 };
    const key0 = geoKey(probe); const key2 = geoKey(specForLod(probe, 2));
    const r0 = sharedGeometries.refsOf(key0); const r2 = sharedGeometries.refsOf(key2);
    expect(r0).toBeGreaterThan(5); expect(r2).toBeGreaterThan(5);
    a.dispose(); expect(sharedGeometries.refsOf(key0)).toBe(0);
    expect(sharedGeometries.refsOf(key2)).toBeGreaterThan(0); expect(sharedGeometries.refsOf(key2)).toBeLessThan(r2);
    b.dispose(); empty();
  });
  it('petrify releases shared materials at once and later disposal never double-releases', () => {
    const a = new PlayerAvatar(); const keeper = new PlayerAvatar();
    const shared = sharedMaterials.size;
    a.petrify(0x888888, 1); a.setLod(2); a.setLod(0); a.setMaterialDetail('lite'); a.setStoneOpacity(0.2);
    expect(sharedMaterials.size).toBe(shared); // the keeper still holds every shared material
    a.dispose(); a.dispose();
    expect(sharedMaterials.size).toBe(shared);
    keeper.dispose(); empty();
  });
  it('quality changes while avatars are being spawned and despawned stay consistent', () => {
    const live: PlayerAvatar[] = []; const r = rng(7); const tiers = ['low', 'medium', 'high', 'ultra', 'cinematic'] as const;
    for (let i = 0; i < 400; i++) {
      const p = r();
      if (p < 0.3 || live.length === 0) live.push(new PlayerAvatar({ privateMaterials: r() < 0.2 }));
      else if (p < 0.5) { const [x] = live.splice(Math.floor(r() * live.length), 1); x!.dispose(); }
      else if (p < 0.7) live[Math.floor(r() * live.length)]!.setLod(Math.floor(r() * 3) as CharacterLod);
      else if (p < 0.85) setCharacterQuality(tiers[Math.floor(r() * tiers.length)]!);
      else if (p < 0.93) live[Math.floor(r() * live.length)]!.applyPreset(PRESET_IDS[Math.floor(r() * 5)]!);
      else live[Math.floor(r() * live.length)]!.petrify(0x777777, r() < 0.5 ? 1 : 0);
      expect(PlayerAvatar.liveCount).toBe(live.length);
    }
    // Texture references follow the live, un-petrified avatars at 'full' detail only.
    const full = live.filter((a) => a.hasBumpTextures).length;
    expect(sharedTextures.refsOf('bump:skin')).toBe(full);
    for (const a of live) a.dispose();
    empty();
  });
  it('acquireGeometry and the cache refuse nothing silently: double release is harmless', () => {
    const { key } = acquireGeometry({ t: 'box', w: 1, h: 1, d: 1 });
    sharedGeometries.release(key); sharedGeometries.release(key); sharedGeometries.release('missing');
    empty();
  });
});
