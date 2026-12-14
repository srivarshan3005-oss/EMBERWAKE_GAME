import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { PerformanceMonitor } from '@/core/PerformanceMonitor';
import { createGameConfig } from '@/config/gameConfig';
import { QUALITY_PROFILES, farPlaneFor } from '@/config/qualityProfiles';
import { AudioService, BUILT_IN_SYNTHS } from '@/engine/AudioService';
import { GraphicsController } from '@/engine/GraphicsController';
import { DEFAULT_ENGINE_SETTINGS, EngineSettingsStore, sanitizeEngineSettings } from '@/game/EngineSettingsStore';
import { SettingsService } from '@/game/SettingsService';
import { SettingsStore, type KeyValueStorage } from '@/game/SettingsStore';
import { InputRouter } from '@/input/InputRouter';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';

function graphicsRig(quality: 'low' | 'medium' | 'high') {
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const material = new THREE.MeshBasicMaterial();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const camera = new THREE.PerspectiveCamera();
  const renderer = { setPixelRatio: vi.fn(), shadowMap: { enabled: QUALITY_PROFILES[quality].shadows } };
  const perf = new PerformanceMonitor({ targetFps: 60, heapMb: () => null });
  const gfx = new GraphicsController({ render: { scene, camera, renderer }, config: { quality, shadows: QUALITY_PROFILES[quality].shadows }, events, perf, devicePixelRatio: () => 2 });
  const changes: string[] = [];
  events.on('engine:qualityChanged', (e) => changes.push(`${e.tier}@${e.resolutionScale}:${e.reason}`));
  const slow = (seconds: number): void => { for (let t = 0; t < seconds; t += 0.05) perf.record(0.05); };
  const fast = (seconds: number): void => { for (let t = 0; t < seconds; t += 1 / 144) perf.record(1 / 144); };
  return { gfx, camera, renderer, material, perf, changes, slow, fast };
}

describe('quality profiles and config', () => {
  it('derives boot config from the single profile table', () => {
    for (const quality of ['low', 'medium', 'high'] as const) {
      const config = createGameConfig(new URLSearchParams(`quality=${quality}`), { isTouch: false });
      const { viewDistanceChunks, maxPixelRatio, shadows } = QUALITY_PROFILES[quality];
      expect(config).toMatchObject({ quality, viewDistanceChunks, maxPixelRatio, shadows });
    }
    expect(createGameConfig(new URLSearchParams('fps=45&adaptive=0'), { isTouch: true })).toMatchObject({ fpsCap: 45, adaptiveQuality: false, quality: 'low' });
    expect(createGameConfig(new URLSearchParams('fps=7'), { isTouch: false }).fpsCap).toBe(0);
  });
});

describe('GraphicsController', () => {
  it('applies a tier: pixel ratio, view distance (far plane) and shadow toggling with material recompiles', () => {
    const { gfx, camera, renderer, material, changes } = graphicsRig('high');
    gfx.setTier('medium');
    expect(renderer.setPixelRatio).toHaveBeenLastCalledWith(QUALITY_PROFILES.medium.maxPixelRatio);
    expect(camera.far).toBe(farPlaneFor(QUALITY_PROFILES.medium.viewDistanceChunks));
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(material.version).toBeGreaterThan(0); // needsUpdate bumps version
    gfx.setTier('high');
    expect(renderer.shadowMap.enabled).toBe(true); // boot was shadow capable
    gfx.setTier('auto');
    expect(gfx.tier).toBe('high');
    expect(changes).toEqual(['medium@1:settings', 'high@1:settings', 'high@1:settings']);
  });

  it('cannot enable shadows the renderer was not built for', () => {
    const { gfx, renderer } = graphicsRig('low');
    gfx.setTier('high');
    expect(renderer.shadowMap.enabled).toBe(false);
    expect(gfx.profile.viewDistanceChunks).toBe(QUALITY_PROFILES.high.viewDistanceChunks);
  });

  it('lowers resolution first, then tier, never below the floor; and recovers up to the base tier only', () => {
    const { gfx, slow, fast } = graphicsRig('medium');
    gfx.setTier('auto');
    const scales: number[] = [];
    for (let i = 0; i < 10; i++) { slow(4); gfx.tick(1.1, true); scales.push(gfx.resolutionScale); }
    expect(scales.slice(0, 4)).toEqual([0.9, 0.8, 0.7, 0.6]);
    expect(gfx.tier).toBe('low');
    expect(gfx.resolutionScale).toBeGreaterThanOrEqual(0.6);
    for (let i = 0; i < 30; i++) { fast(25); gfx.tick(1.1, true); }
    expect(gfx.tier).toBe('medium'); // never above the player's base tier
    expect(gfx.resolutionScale).toBe(1);
  });

  it('does nothing while not simulating or when adaptive quality is off', () => {
    const { gfx, slow, changes } = graphicsRig('high');
    slow(10);
    expect(gfx.tick(5, false)).toBe(false);
    gfx.setAdaptive(false);
    expect(gfx.tick(5, true)).toBe(false);
    expect(changes).toEqual([]);
  });
});

class FakeParam { value = 0; setValueAtTime = vi.fn(); linearRampToValueAtTime = vi.fn(); exponentialRampToValueAtTime = vi.fn(); setTargetAtTime = vi.fn((v: number) => { this.value = v; }); cancelScheduledValues = vi.fn(); }
class FakeNode { connect = vi.fn(); gain = new FakeParam(); frequency = new FakeParam(); playbackRate = new FakeParam(); type = ''; loop = false; buffer: unknown = null; start = vi.fn(); stop = vi.fn(); positionX = new FakeParam(); positionY = new FakeParam(); positionZ = new FakeParam(); }
function fakeContext(state: 'running' | 'suspended' = 'suspended') {
  const nodes: FakeNode[] = [];
  const ctx = {
    state, currentTime: 1, sampleRate: 100, destination: {},
    listener: { positionX: new FakeParam(), positionY: new FakeParam(), positionZ: new FakeParam(), forwardX: new FakeParam(), forwardY: new FakeParam(), forwardZ: new FakeParam(), upX: new FakeParam(), upY: new FakeParam(), upZ: new FakeParam() },
    resume: vi.fn(async () => { ctx.state = 'running'; }),
    suspend: vi.fn(async () => { ctx.state = 'suspended'; }),
    close: vi.fn(async () => undefined),
    createGain: () => { const n = new FakeNode(); nodes.push(n); return n; },
    createOscillator: () => { const n = new FakeNode(); nodes.push(n); return n; },
    createBufferSource: () => { const n = new FakeNode(); nodes.push(n); return n; },
    createPanner: () => { const n = new FakeNode(); nodes.push(n); return n; },
    createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    decodeAudioData: vi.fn(async () => ({ decoded: true })),
  };
  return { ctx, nodes };
}

describe('AudioService', () => {
  it('is a safe no-op when unsupported or still locked', async () => {
    const off = new AudioService({ supported: () => false });
    off.registerSynth('beep', BUILT_IN_SYNTHS['ui.click']!);
    expect(off.available).toBe(false);
    expect(off.play('beep')).toBeNull();
    expect(await off.unlock()).toBe(false);
    const { ctx } = fakeContext();
    const locked = new AudioService({ factory: () => ctx as never, supported: () => true });
    locked.registerSynth('beep', BUILT_IN_SYNTHS['ui.click']!);
    expect(locked.play('beep')).toBeNull(); // autoplay policy: nothing before a gesture
  });

  it('unlocks on a gesture, plays synth sounds through the right bus and applies the mix', async () => {
    const { ctx, nodes } = fakeContext();
    const onUnlocked = vi.fn();
    const audio = new AudioService({ factory: () => ctx as never, supported: () => true, onUnlocked });
    for (const [id, spec] of Object.entries(BUILT_IN_SYNTHS)) audio.registerSynth(id, spec);
    audio.setBusVolume('music', 0.25);
    expect(await audio.unlock()).toBe(true);
    expect(audio.unlocked).toBe(true);
    expect(onUnlocked).toHaveBeenCalledOnce();
    const handle = audio.play('ui.confirm');
    expect(handle).not.toBeNull();
    expect(nodes.filter((n) => n.start.mock.calls.length > 0)).toHaveLength(2); // two voices
    handle!.stop(0.1);
    expect(audio.getBusVolume('music')).toBe(0.25);
    audio.setBusVolume('sfx', 7);
    expect(audio.getBusVolume('sfx')).toBe(1);
    audio.setMuted(true);
    expect(audio.muted).toBe(true);
    expect(audio.play('does-not-exist')).toBeNull();
    audio.dispose();
    expect(ctx.close).toHaveBeenCalled();
  });

  it('defers music requested before unlock, positions spatial sounds, and decodes registered files', async () => {
    const { ctx, nodes } = fakeContext();
    const assets = { load: vi.fn(async () => new ArrayBuffer(8)), release: vi.fn() };
    const audio = new AudioService({ factory: () => ctx as never, supported: () => true, assets: assets as never });
    audio.registerSynth('theme', { wave: 'sine', frequency: 220, duration: 1 });
    expect(await audio.registerBuffer('boom', 'sounds/boom.ogg')).toBe(true);
    expect(assets.release).toHaveBeenCalledWith('arrayBuffer', 'sounds/boom.ogg');
    expect(audio.playMusic('theme', 0.5)).toBeNull();
    await audio.unlock();
    expect(nodes.some((n) => n.start.mock.calls.length > 0)).toBe(true); // pending music started on unlock
    expect(ctx.decodeAudioData).toHaveBeenCalled();
    const spatial = audio.play('boom', { position: { x: 5, y: 0, z: -3 }, rate: 1.2 });
    expect(spatial).not.toBeNull();
    const panner = nodes.find((n) => n.positionX.value === 5);
    expect(panner?.positionZ.value).toBe(-3);
    audio.setListener({ x: 1, y: 2, z: 3 }, Math.PI / 2);
    expect(ctx.listener.positionY.value).toBe(2);
    expect(ctx.listener.forwardX.value).toBeCloseTo(-1);
    expect(await audio.registerBuffer('x', 'a.ogg')).toBe(true);
    assets.load.mockRejectedValueOnce(new Error('offline'));
    expect(await audio.registerBuffer('y', 'b.ogg')).toBe(false); // a missing file never throws into gameplay
  });
});

describe('InputRouter', () => {
  it('lets the base context and overlay owners compose without clobbering each other', () => {
    const calls: Array<[string, boolean]> = [];
    const router = new InputRouter((active, gameplay) => calls.push([active, gameplay]));
    router.setBase('gameplay');
    router.push('inventory', 'panel');
    router.push('cinematic', 'cinematic');
    expect(router.gameplayActive).toBe(false);
    router.pop('inventory'); // the cinematic is still on top
    expect(router.active).toBe('cinematic');
    router.pop('cinematic');
    expect(router.active).toBe('gameplay');
    expect(router.gameplayActive).toBe(true);
    router.setBase('dead');
    expect(router.gameplayActive).toBe(false);
    router.setBase('spectate');
    expect(router.gameplayActive).toBe(true);
    router.pop('never-pushed');
    expect(calls.map((c) => c[0])).toEqual(['gameplay', 'panel', 'cinematic', 'gameplay', 'dead', 'spectate']);
  });

  it('re-pushing an owner moves it to the top instead of duplicating it', () => {
    const router = new InputRouter(() => undefined);
    router.setBase('gameplay');
    router.push('a', 'panel');
    router.push('b', 'menu');
    router.push('a', 'panel');
    expect(router.active).toBe('panel');
    router.pop('a');
    expect(router.active).toBe('menu');
  });
});

class Mem implements KeyValueStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}

describe('SettingsService', () => {
  it('validates patches, reports only changed keys, persists, and reloads', () => {
    const storage = new Mem();
    const events = new EventBus<GameEvents>();
    const changed: string[][] = [];
    events.on('settings:changed', (e) => changed.push(e.keys));
    const service = new SettingsService(new SettingsStore(storage), new EngineSettingsStore(storage), events);
    expect(service.values).toMatchObject({ quality: 'auto', fpsCap: 0, adaptiveQuality: true });
    service.update({ quality: 'high', audio: { music: 5, master: -1 } });
    service.update({ quality: 'high' }); // no-op
    service.update({ fpsCap: 99 as never, uiScale: 'huge' as never, quality: 'ultra' as never });
    expect(service.values).toMatchObject({ quality: 'high', fpsCap: 0, uiScale: 'normal' });
    expect(service.values.audio).toMatchObject({ music: 1, master: 0 });
    service.update({ fpsCap: 30, audio: { muted: true } });
    expect(changed).toEqual([['quality', 'audio'], ['fpsCap', 'audio']]);
    expect(service.persist()).toBe(true);
    const reloaded = new SettingsService(new SettingsStore(storage), new EngineSettingsStore(storage));
    expect(reloaded.values).toMatchObject({ quality: 'high', fpsCap: 30 });
    expect(reloaded.values.audio.muted).toBe(true);
  });

  it('survives unavailable or corrupt storage', () => {
    const corrupt = new Mem();
    corrupt.values.set('emberwake.engine.v1', '{nope');
    expect(new EngineSettingsStore(corrupt).load()).toEqual(DEFAULT_ENGINE_SETTINGS);
    expect(new EngineSettingsStore(undefined).save(DEFAULT_ENGINE_SETTINGS as never)).toBe(false);
    expect(sanitizeEngineSettings({ audio: { sfx: 'loud' }, fpsCap: 45 })).toMatchObject({ fpsCap: 45, audio: { sfx: 0.9 } });
  });
});
