import { afterEach, describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { Tokens } from '@/shared/tokens';
import {
  CHARACTER_QUALITIES, CHARACTER_QUALITY_PROFILES, LOD_DISTANCES, characterQualityForPreset, effectiveCharacterQuality, fallbackCharacterQuality,
  getCharacterQuality, onCharacterQualityChange, parseCharacterQuality, readDeviceHints, selectCharacterLod, setCharacterQuality, stepDownQuality,
} from '@/character/lod';
import { bindCharacterQuality } from '@/character/qualityBridge';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { sharedTextures } from '@/character/materials';
import { bootCharacter } from './bootCharacter';

afterEach(() => { setCharacterQuality('high'); });

describe('graphics preset to character quality', () => {
  it('knows all five presets, case-insensitively, with increasing LOD distances', () => {
    expect([...CHARACTER_QUALITIES]).toEqual(['low', 'medium', 'high', 'ultra', 'cinematic']);
    for (const name of ['Low', ' MEDIUM ', 'High', 'ULTRA', 'Cinematic']) expect(parseCharacterQuality(name)).toBe(name.trim().toLowerCase());
    for (let i = 1; i < CHARACTER_QUALITIES.length; i++) {
      const a = LOD_DISTANCES[CHARACTER_QUALITIES[i - 1] as 'low']; const b = LOD_DISTANCES[CHARACTER_QUALITIES[i] as 'low'];
      expect(b.lod1).toBeGreaterThan(a.lod1); expect(b.lod2).toBeGreaterThan(a.lod2); expect(b.cull).toBeGreaterThan(a.cull);
    }
  });
  it('falls back safely for auto, custom, unknown and non-string values', () => {
    for (const v of ['auto', 'custom', 'potato', '', null, undefined, 7, {}, []]) {
      expect(parseCharacterQuality(v)).toBeNull();
      expect(characterQualityForPreset(v)).toBe('medium');
      expect(characterQualityForPreset(v, 'low')).toBe('low');
    }
  });
  it('steps down one tier below 0.8 render scale and two below 0.6, never below low, ignoring bad scales', () => {
    expect(effectiveCharacterQuality('cinematic', 1)).toBe('cinematic');
    expect(effectiveCharacterQuality('cinematic', 0.79)).toBe('ultra');
    expect(effectiveCharacterQuality('ultra', 0.59)).toBe('medium');
    expect(effectiveCharacterQuality('low', 0.1)).toBe('low');
    for (const bad of [NaN, Infinity, 'x', null, undefined]) expect(effectiveCharacterQuality('high', bad)).toBe('high');
    expect(stepDownQuality('high', -3)).toBe('high'); expect(stepDownQuality('high', NaN)).toBe('high'); expect(stepDownQuality('high', 99)).toBe('low');
  });
  it('chooses a conservative device fallback and never throws reading hints', () => {
    expect(fallbackCharacterQuality({ coarsePointer: true, hardwareConcurrency: 16 })).toBe('low');
    expect(fallbackCharacterQuality({ deviceMemory: 2, hardwareConcurrency: 8 })).toBe('low');
    expect(fallbackCharacterQuality({ hardwareConcurrency: 4 })).toBe('low');
    expect(fallbackCharacterQuality({ deviceMemory: 4, hardwareConcurrency: 8 })).toBe('medium');
    expect(fallbackCharacterQuality({ deviceMemory: 8, hardwareConcurrency: 12 })).toBe('high');
    expect(fallbackCharacterQuality({})).toBe('medium');
    expect(() => readDeviceHints()).not.toThrow();
  });
  it('has a material profile per quality with the cheap one on low', () => {
    expect(CHARACTER_QUALITY_PROFILES.low.materialDetail).toBe('lite');
    expect(CHARACTER_QUALITY_PROFILES.medium.materialDetail).toBe('standard');
    for (const q of ['high', 'ultra', 'cinematic'] as const) expect(CHARACTER_QUALITY_PROFILES[q].materialDetail).toBe('full');
  });
  it('notifies listeners only on a real change, ignores invalid values and supports unsubscribe', () => {
    const seen: string[] = []; const off = onCharacterQualityChange((q) => seen.push(q));
    setCharacterQuality('high'); setCharacterQuality('low'); setCharacterQuality('low'); setCharacterQuality('nope' as never);
    expect(seen).toEqual(['low']); expect(getCharacterQuality()).toBe('low');
    off(); setCharacterQuality('ultra'); expect(seen).toEqual(['low']);
  });
  it('uses the selected tier for LOD distances', () => {
    setCharacterQuality('low'); expect(selectCharacterLod(15).lod).toBe(1);
    setCharacterQuality('cinematic'); expect(selectCharacterLod(15).lod).toBe(0);
  });
});

function fakeCtx(graphics?: { tier: string; resolutionScale: number } | 'throws') {
  const services = new ServiceRegistry();
  if (graphics === 'throws') services.tryGet = (() => { throw new Error('boom'); }) as never;
  else if (graphics) services.register(Tokens.Graphics, graphics as never);
  const events = new EventBus<never>() as unknown as EventBus<Record<string, unknown>>;
  return { services, events: events as never } as Parameters<typeof bindCharacterQuality>[0] & { events: { emit: (t: string, p: unknown) => void } };
}

describe('bindCharacterQuality', () => {
  it('applies the current graphics tier immediately and follows engine:qualityChanged', () => {
    const ctx = fakeCtx({ tier: 'medium', resolutionScale: 1 });
    const off = bindCharacterQuality(ctx, { deviceMemory: 8, hardwareConcurrency: 16 });
    expect(getCharacterQuality()).toBe('medium');
    (ctx.events as unknown as { emit: (t: string, p: unknown) => void }).emit('engine:qualityChanged', { tier: 'high', resolutionScale: 1, reason: 'settings' });
    expect(getCharacterQuality()).toBe('high');
    (ctx.events as unknown as { emit: (t: string, p: unknown) => void }).emit('engine:qualityChanged', { tier: 'high', resolutionScale: 0.7, reason: 'adaptive' });
    expect(getCharacterQuality()).toBe('medium');
    (ctx.events as unknown as { emit: (t: string, p: unknown) => void }).emit('engine:qualityChanged', { tier: 'ultra', resolutionScale: 1, reason: 'settings' });
    expect(getCharacterQuality()).toBe('ultra');
    off();
    (ctx.events as unknown as { emit: (t: string, p: unknown) => void }).emit('engine:qualityChanged', { tier: 'low', resolutionScale: 1, reason: 'settings' });
    expect(getCharacterQuality()).toBe('ultra');
  });
  it('uses the device fallback when no graphics service exists, or it throws, or the tier is unknown', () => {
    bindCharacterQuality(fakeCtx(), { coarsePointer: true })(); expect(getCharacterQuality()).toBe('low');
    setCharacterQuality('high');
    bindCharacterQuality(fakeCtx('throws'), { deviceMemory: 4, hardwareConcurrency: 8 })(); expect(getCharacterQuality()).toBe('medium');
    setCharacterQuality('high');
    bindCharacterQuality(fakeCtx({ tier: 'mystery', resolutionScale: 1 }), { coarsePointer: true })(); expect(getCharacterQuality()).toBe('low');
  });
  it('is wired into CharacterModule: boots with the tier, follows changes and unsubscribes on dispose', () => {
    const g = bootCharacter({ graphics: { tier: 'low', resolutionScale: 1 } });
    expect(getCharacterQuality()).toBe('low');
    const emit = (g.events as unknown as { emit: (t: string, p: unknown) => void }).emit.bind(g.events);
    emit('engine:qualityChanged', { tier: 'high', resolutionScale: 1, reason: 'settings' });
    expect(getCharacterQuality()).toBe('high');
    g.mod.dispose(); g.avatar.dispose();
    emit('engine:qualityChanged', { tier: 'low', resolutionScale: 1, reason: 'settings' });
    expect(getCharacterQuality()).toBe('high');
  });
});

describe('quality reaches characters that already exist', () => {
  it('switches material detail and texture ownership at runtime without leaks', () => {
    const a = new PlayerAvatar(); const b = new PlayerAvatar();
    expect(a.materialDetail).toBe('full'); expect(a.hasBumpTextures).toBe(true); expect(sharedTextures.size).toBe(2);
    setCharacterQuality('medium');
    expect(a.materialDetail).toBe('standard'); expect(a.hasBumpTextures).toBe(false); expect(sharedTextures.size).toBe(0);
    setCharacterQuality('low');
    expect(b.materialDetail).toBe('lite');
    setCharacterQuality('cinematic');
    expect(a.materialDetail).toBe('full'); expect(a.hasBumpTextures).toBe(true); expect(sharedTextures.size).toBe(2);
    const c = new PlayerAvatar(); expect(c.hasBumpTextures).toBe(true);
    a.dispose(); b.dispose(); c.dispose();
    expect(sharedTextures.size).toBe(0);
  });
  it('creates new avatars at the current quality and ignores disposed ones', () => {
    setCharacterQuality('low');
    const a = new PlayerAvatar(); expect(a.materialDetail).toBe('lite'); expect(a.hasBumpTextures).toBe(false);
    a.dispose();
    expect(() => setCharacterQuality('high')).not.toThrow();
    expect(a.materialDetail).toBe('lite');
    // Raising quality must not make a disposed avatar re-acquire shared textures.
    expect(a.hasBumpTextures).toBe(false);
    expect(sharedTextures.size).toBe(0);
  });
});
