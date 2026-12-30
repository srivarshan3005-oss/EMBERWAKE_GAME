import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { Tokens } from '@/shared/tokens';
import { CivilizationWorldToken } from '@/civilization/FoundationCivilizationModule';
import { CreatureVisualModule, MAX_AVATAR_VILLAGERS } from '@/expansion/CreatureVisualModule';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { sharedGeometries, sharedMaterials, sharedTextures } from '@/character/materials';
import { BUILD_RANGE, EYE_COLORS, HAIR_COLORS, HEIGHT_RANGE, SKIN_TONES, sanitizeAppearance } from '@/character/appearance';
import { CHARACTER_PRESETS } from '@/character/presets';
import { nearestPaletteIndex, villagerAppearance, villagerExpression, villagerHash } from '@/character/villagerLook';
import { ROSTER_BY_ID } from '@/revival/roster';
import { setCharacterQuality } from '@/character/lod';

afterEach(() => { setCharacterQuality('high'); });

describe('villager appearance (pure)', () => {
  it('is stable per villager id, varied across ids, and always a valid appearance', () => {
    const a = villagerAppearance({ id: 'villager_7', name: 'Odo' }); const b = villagerAppearance({ id: 'villager_7', name: 'Odo' });
    expect(a).toEqual(b); expect(sanitizeAppearance(a)).toEqual(a);
    const looks = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(villagerAppearance({ id: `villager_${i}`, name: 'x' }))));
    expect(looks.size).toBeGreaterThan(30);
  });
  it('gives the five named survivors their authored preset, keeping the villager name', () => {
    for (const id of ['kairo', 'mira', 'doran', 'sena', 'taven'] as const) {
      const a = villagerAppearance({ id: 'villager_1', name: 'Display', storyId: id });
      expect(a.name).toBe('Display');
      for (const k of ['skinTone', 'hairStyle', 'hairColor', 'eyeColor', 'facialHair', 'outfit', 'outfitColor', 'headwear', 'face', 'brows'] as const) expect(a[k]).toBe(CHARACTER_PRESETS[id][k]);
    }
  });
  it('maps an authored revival look onto the palettes and clamps proportions', () => {
    const entry = [...ROSTER_BY_ID.values()].find((r) => r.appearance) ?? null;
    expect(entry).not.toBeNull();
    const look = entry!.appearance;
    const a = villagerAppearance({ id: 'villager_2', name: entry!.name ?? 'X', storyId: entry!.id, look });
    expect(a.skinTone).toBe(nearestPaletteIndex(SKIN_TONES, look.skin));
    expect(a.hairColor).toBe(nearestPaletteIndex(HAIR_COLORS, look.hair));
    expect(a.outfitColor).toBe(look.outfit); expect(a.hairStyle).toBe(look.hairStyle);
    expect(a.eyeColor).toBeLessThan(EYE_COLORS.length);
    const wild = villagerAppearance({ id: 'v', name: 'n', look: { ...look, height: 9, build: -3 } });
    expect(wild.height).toBe(HEIGHT_RANGE.max); expect(wild.build).toBe(BUILD_RANGE.min);
  });
  it('finds the nearest palette colour and hashes deterministically', () => {
    expect(nearestPaletteIndex([0x000000, 0xff0000, 0x00ff00], 0xf01010)).toBe(1);
    expect(nearestPaletteIndex([], 0xffffff)).toBe(0);
    expect(villagerHash('a')).toBe(villagerHash('a')); expect(villagerHash('a')).not.toBe(villagerHash('b'));
  });
  it('derives faces from needs and activity without inventing moods for healthy idle villagers', () => {
    const ok = { hunger: 80, rest: 80, social: 80, health: 100 };
    expect(villagerExpression(ok, 'idle')).toBeNull();
    expect(villagerExpression({ ...ok, health: 10 }, 'work')?.name).toBe('pain');
    expect(villagerExpression(ok, 'sleep')?.name).toBe('asleep');
    expect(villagerExpression({ ...ok, hunger: 5 }, 'work')?.name).toBe('tired');
    expect(villagerExpression({ ...ok, social: 5 }, 'idle')?.name).toBe('sad');
    expect(villagerExpression(ok, 'work')?.name).toBe('focused');
    expect(villagerExpression(ok, 'socialize')?.name).toBe('happy');
    expect(villagerExpression(undefined, undefined)).toBeNull();
    expect(villagerExpression({ hunger: NaN } as never, 'idle')).toBeNull();
  });
});

interface FakeVillager { id: string; name: string; position: { x: number; y: number; z: number }; needs: Record<string, number>; activity: { type: string; target: { x: number; y: number; z: number } | null } | null; storyId?: string }
function bootVisuals(phase = 'playing') {
  const services = new ServiceRegistry();
  const events = new EventBus<never>() as unknown as EventBus<Record<string, unknown>>;
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera();
  const list: FakeVillager[] = [];
  services.register(Tokens.Game, { phase } as never);
  services.register(Tokens.Player, { position: new THREE.Vector3(0, 0, 0) } as never);
  services.register(CivilizationWorldToken, { civ: { villagers: { list: () => list } }, wildlife: { viewsNear: () => [], sp: () => ({ name: 'x', diet: 'herbivore' }) } } as never);
  const mod = new CreatureVisualModule();
  mod.init({ services, events, render: { scene, camera } } as never);
  const frame = (seconds: number, dt = 1 / 30): void => { for (let t = 0; t < seconds; t += dt) mod.update({ dt, realDt: dt, time: t, alpha: 0 }); };
  const villagers = (): Map<string, { avatar?: PlayerAvatar; group: THREE.Group }> => (mod as unknown as { villagers: Map<string, { avatar?: PlayerAvatar; group: THREE.Group }> }).villagers;
  const add = (id: string, x = 5, extra: Partial<FakeVillager> = {}): FakeVillager => { const v: FakeVillager = { id, name: id, position: { x, y: 0, z: 0 }, needs: { hunger: 80, rest: 80, social: 80, health: 100 }, activity: null, ...extra }; list.push(v); return v; };
  return { mod, list, camera, scene, services, events, frame, villagers, add };
}
const emit = (events: unknown, type: string, payload: unknown): void => (events as { emit: (t: string, p: unknown) => void }).emit(type, payload);

describe('CreatureVisualModule draws villagers with the character system', () => {
  it('spawns a real character per villager, using the named preset for story characters', () => {
    const g = bootVisuals();
    g.add('villager_1', 5); g.add('villager_2', 6, { storyId: 'mira', name: 'Mira' });
    g.frame(0.5);
    const first = g.villagers().get('villager_1'); const mira = g.villagers().get('villager_2');
    expect(first?.avatar).toBeInstanceOf(PlayerAvatar); expect(mira?.avatar).toBeInstanceOf(PlayerAvatar);
    expect(mira?.avatar?.currentAppearance.hairStyle).toBe(CHARACTER_PRESETS.mira.hairStyle);
    expect(mira?.avatar?.face.profile.resting).toBe('happy');
    expect(first?.avatar?.group.rotation.y).toBeCloseTo(Math.PI, 5);
    g.mod.dispose();
  });
  it('shares geometry between villagers and leaves nothing behind when they despawn or the module is disposed', () => {
    const g = bootVisuals();
    for (let i = 0; i < 12; i++) g.add(`villager_${i}`, 4 + i * 0.3);
    g.frame(0.5);
    const geoms = new Set<THREE.BufferGeometry>();
    for (const v of g.villagers().values()) v.group.traverse((o) => { if (o instanceof THREE.Mesh) geoms.add(o.geometry); });
    expect(g.villagers().size).toBe(12); expect(geoms.size).toBeLessThan(80);
    expect(PlayerAvatar.liveCount).toBe(12);
    g.list.splice(0, 6); g.frame(0.5);
    expect(g.villagers().size).toBe(6); expect(PlayerAvatar.liveCount).toBe(6);
    g.mod.dispose();
    expect(PlayerAvatar.liveCount).toBe(0);
    expect(sharedGeometries.size).toBe(0); expect(sharedMaterials.size).toBe(0); expect(sharedTextures.size).toBe(0);
  });
  it('selects level of detail from camera distance and hides villagers beyond the cull distance', () => {
    const g = bootVisuals(); g.add('villager_1', 5); g.frame(0.5);
    const v = g.villagers().get('villager_1')!;
    g.camera.position.set(5, 0, 3); g.frame(0.2); expect(v.avatar?.lod).toBe(0); expect(v.avatar?.group.visible).toBe(true);
    g.camera.position.set(5 + 30, 0, 0); g.frame(0.2); expect(v.avatar?.lod).toBe(1);
    g.camera.position.set(5 + 80, 0, 0); g.frame(0.2); expect(v.avatar?.lod).toBe(2);
    g.camera.position.set(5 + 400, 0, 0); g.frame(0.2); expect(v.avatar?.group.visible).toBe(false);
    g.camera.position.set(5, 0, 2); g.frame(0.2); expect(v.avatar?.group.visible).toBe(true); expect(v.avatar?.lod).toBe(0);
    setCharacterQuality('low');
    g.camera.position.set(5 + 12, 0, 0); g.frame(0.2); expect(v.avatar?.lod).toBe(1);
    g.mod.dispose();
  });
  it('walks when the villager moves and stands still otherwise', () => {
    const g = bootVisuals(); const v = g.add('villager_1', 0); g.camera.position.set(2, 1.6, 4); g.frame(0.5);
    const avatar = g.villagers().get('villager_1')!.avatar!;
    expect(avatar.anim.locomotion).toBe('idle');
    for (let i = 0; i < 40; i++) { v.position.x += 0.6; g.frame(0.3, 1 / 30); }
    expect(avatar.anim.locomotion).not.toBe('idle');
    g.frame(3, 1 / 30);
    expect(avatar.anim.locomotion).toBe('idle');
    g.mod.dispose();
  });
  it('shows need-driven expressions, a gift smile that overrides them, and never throws on odd data', () => {
    const g = bootVisuals(); const v = g.add('villager_1', 5, { needs: { hunger: 5, rest: 80, social: 80, health: 100 } });
    g.frame(1.2);
    const avatar = g.villagers().get('villager_1')!.avatar!;
    expect(avatar.activeExpression).toBe('tired');
    emit(g.events, 'villager:gifted', { id: 'villager_1', item: 'bread', qty: 1 });
    g.frame(0.8); expect(avatar.activeExpression).toBe('happy');
    g.frame(4); expect(avatar.activeExpression).toBe('tired');
    emit(g.events, 'villager:gifted', { id: 'nobody' }); emit(g.events, 'villager:gifted', {});
    v.needs = {}; v.activity = null; expect(() => g.frame(1)).not.toThrow();
    g.mod.dispose();
  });
  it('falls back to the simple figure beyond the character-system cap, so draw calls stay bounded', () => {
    const g = bootVisuals();
    for (let i = 0; i < MAX_AVATAR_VILLAGERS + 5; i++) g.add(`villager_${i}`, 3 + (i % 10), {});
    g.frame(0.5);
    const all = [...g.villagers().values()];
    expect(all).toHaveLength(MAX_AVATAR_VILLAGERS + 5);
    expect(all.filter((v) => v.avatar).length).toBe(MAX_AVATAR_VILLAGERS);
    const simple = all.find((v) => !v.avatar)!; let meshes = 0; simple.group.traverse((o) => { if (o instanceof THREE.Mesh) meshes++; });
    expect(meshes).toBeGreaterThan(5); expect(meshes).toBeLessThan(20);
    g.mod.dispose();
  });
  it('hides everything outside the playing phase and keeps villager state untouched', () => {
    const g = bootVisuals('menu'); const v = g.add('villager_1');
    g.frame(0.5); expect(g.villagers().size).toBe(0);
    expect(v.position.x).toBe(5); expect(v.needs.hunger).toBe(80);
    g.mod.dispose();
  });
});
