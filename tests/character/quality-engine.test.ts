/**
 * Character quality against the engine's REAL graphics controller (not a stub): the tiers the engine can publish
 * ('low' | 'medium' | 'high'), preset changes, the adaptive render-scale floor and recovery.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUALITY_PROFILES, MIN_RESOLUTION_SCALE } from '@/config/qualityProfiles';
import { EventBus } from '@/core/EventBus';
import { PerformanceMonitor } from '@/core/PerformanceMonitor';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { GraphicsController } from '@/engine/GraphicsController';
import { effectiveCharacterQuality, getCharacterQuality, setCharacterQuality } from '@/character/lod';
import type { CharacterQuality } from '@/character/lod';
import { bindCharacterQuality } from '@/character/qualityBridge';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { Tokens } from '@/shared/tokens';
import type { QualityTier } from '@/shared/contracts/engine';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';

afterEach(() => { setCharacterQuality('high'); });

function rig(quality: QualityTier, withGraphics = true) {
  const events = new EventBus<GameEvents>();
  const services = new ServiceRegistry();
  const renderer = { setPixelRatio: vi.fn(), shadowMap: { enabled: QUALITY_PROFILES[quality].shadows } };
  const perf = new PerformanceMonitor({ targetFps: 60, heapMb: () => null });
  const gfx = new GraphicsController({
    render: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), renderer },
    config: { quality, shadows: QUALITY_PROFILES[quality].shadows }, events, perf, devicePixelRatio: () => 2,
  });
  if (withGraphics) services.register(Tokens.Graphics, gfx);
  const slow = (s: number): void => { for (let t = 0; t < s; t += 0.05) perf.record(0.05); };
  const fast = (s: number): void => { for (let t = 0; t < s; t += 1 / 144) perf.record(1 / 144); };
  return { events, services, gfx, slow, fast };
}
const HINTS = { deviceMemory: 8, hardwareConcurrency: 12 } as const;

describe('character quality follows the real engine tiers', () => {
  it('maps every engine tier one-to-one at start-up', () => {
    for (const tier of ['low', 'medium', 'high'] as const) {
      setCharacterQuality(tier === 'low' ? 'high' : 'low');
      const r = rig(tier);
      const off = bindCharacterQuality({ services: r.services, events: r.events }, HINTS);
      expect(getCharacterQuality()).toBe(tier);
      off();
    }
  });

  it('follows settings changes (low, medium, high, auto) published by the controller', () => {
    const r = rig('high');
    const off = bindCharacterQuality({ services: r.services, events: r.events }, HINTS);
    r.gfx.setTier('low'); expect(getCharacterQuality()).toBe('low');
    r.gfx.setTier('medium'); expect(getCharacterQuality()).toBe('medium');
    r.gfx.setTier('high'); expect(getCharacterQuality()).toBe('high');
    r.gfx.setTier('auto'); expect(getCharacterQuality()).toBe('high'); // auto resolves to the boot tier
    off();
    r.gfx.setTier('low'); expect(getCharacterQuality()).toBe('high'); // unsubscribed: no longer follows
  });

  it('steps down with adaptive resolution, reaches two tiers at the engine floor, and recovers', () => {
    const r = rig('high');
    r.gfx.setTier('auto');
    const off = bindCharacterQuality({ services: r.services, events: r.events }, HINTS);
    const seen: Array<{ tier: string; scale: number; q: CharacterQuality }> = [];
    r.events.on('engine:qualityChanged', (e) => seen.push({ tier: e.tier, scale: e.resolutionScale, q: getCharacterQuality() }));
    for (let i = 0; i < 40 && r.gfx.resolutionScale > MIN_RESOLUTION_SCALE + 1e-6; i++) { r.slow(4); r.gfx.tick(1.1, true); }
    expect(r.gfx.resolutionScale).toBeCloseTo(MIN_RESOLUTION_SCALE, 5);
    // At the floor the engine tier is still 'high', so characters must be two tiers lower: the floor is reachable.
    expect(r.gfx.tier).toBe('high');
    expect(getCharacterQuality()).toBe('low');
    expect(effectiveCharacterQuality('high', MIN_RESOLUTION_SCALE)).toBe('low');
    // Recovery: faster frames raise the scale, so character quality rises again, never above the engine tier's own level.
    for (let i = 0; i < 60; i++) { r.fast(25); r.gfx.tick(1.1, true); }
    expect(r.gfx.resolutionScale).toBe(1);
    expect(getCharacterQuality()).toBe('high');
    // Quality only ever took values the engine tier plus scale justify.
    for (const s of seen) expect(s.q).toBe(effectiveCharacterQuality(s.tier, s.scale));
    off();
  });

  it('applies the tier to avatars that already exist (material detail) and never leaks textures', () => {
    const r = rig('high');
    const off = bindCharacterQuality({ services: r.services, events: r.events }, HINTS);
    const a = new PlayerAvatar();
    expect(a.materialDetail).toBe('full');
    r.gfx.setTier('medium'); expect(a.materialDetail).toBe('standard');
    r.gfx.setTier('low'); expect(a.materialDetail).toBe('lite'); expect(a.hasBumpTextures).toBe(false);
    r.gfx.setTier('high'); expect(a.materialDetail).toBe('full'); expect(a.hasBumpTextures).toBe(true);
    a.dispose(); off();
    expect(PlayerAvatar.liveCount).toBe(0);
  });

  it('uses the device fallback when no graphics service exists, and a throwing service cannot break the game', () => {
    const none = rig('high', false);
    const off1 = bindCharacterQuality({ services: none.services, events: none.events }, { coarsePointer: true });
    expect(getCharacterQuality()).toBe('low'); off1();
    const bad = new ServiceRegistry();
    (bad as unknown as { tryGet: () => never }).tryGet = () => { throw new Error('boom'); };
    const events = new EventBus<GameEvents>();
    expect(() => bindCharacterQuality({ services: bad, events }, { deviceMemory: 4, hardwareConcurrency: 8 })).not.toThrow();
    expect(getCharacterQuality()).toBe('medium');
  });
});
