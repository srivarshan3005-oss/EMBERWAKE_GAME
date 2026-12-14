import 'fake-indexeddb/auto';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AssetLoadError, AssetManager } from '@/core/AssetManager';
import { disposeObject3D, ResourceScope } from '@/core/Disposal';
import { GameLoop } from '@/core/GameLoop';
import { silentLogger } from '@/core/Logger';
import { ModuleInitError, ModuleManager } from '@/core/ModuleManager';
import { PerformanceMonitor } from '@/core/PerformanceMonitor';
import { SceneManager } from '@/core/SceneManager';
import { MemorySaveStorage } from '@/save/MemorySaveStorage';
import { SaveManager } from '@/save/SaveManager';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';

const ctx = {} as GameContext;
const mod = (id: string, extra: Partial<GameModule> = {}): GameModule => ({ id, init: () => undefined, ...extra });

describe('ModuleManager failure isolation', () => {
  it('skips a failing optional module and its optional dependents but starts the rest', async () => {
    const order: string[] = [];
    const m = new ModuleManager(silentLogger);
    const disposed: string[] = [];
    m.add(mod('core', { init: () => void order.push('core') }));
    m.add(mod('fancy', { optional: true, dependsOn: ['core'], init: () => { throw new Error('shader failed'); }, dispose: () => void disposed.push('fancy') }));
    m.add(mod('fancy-extra', { optional: true, dependsOn: ['fancy'], init: () => void order.push('extra') }));
    m.add(mod('other', { init: () => void order.push('other') }));
    const report = await m.initAll(ctx);
    expect(order).toEqual(['core', 'other']);
    expect(report.failed.map((f) => [f.id, f.reason])).toEqual([['fancy', 'init'], ['fancy-extra', 'dependency']]);
    expect(disposed).toEqual(['fancy']); // partial init is cleaned up
    expect(m.order).toEqual(['core', 'other']);
    expect(m.status().get('fancy')).toBe('failed');
  });

  it('aborts on a required failure, disposing what was initialized in reverse order', async () => {
    const disposed: string[] = [];
    const m = new ModuleManager(silentLogger);
    m.add(mod('a', { dispose: () => void disposed.push('a') }));
    m.add(mod('b', { dependsOn: ['a'], dispose: () => void disposed.push('b') }));
    m.add(mod('c', { dependsOn: ['b'], init: () => { throw new Error('boom'); } }));
    await expect(m.initAll(ctx)).rejects.toMatchObject({ name: 'ModuleInitError', moduleId: 'c' });
    expect(disposed).toEqual(['b', 'a']);
  });

  it('refuses a required module that depends on an unavailable one', async () => {
    const m = new ModuleManager(silentLogger);
    m.add(mod('x', { optional: true, init: () => { throw new Error('no'); } }));
    m.add(mod('needs-x', { dependsOn: ['x'] }));
    await expect(m.initAll(ctx)).rejects.toBeInstanceOf(ModuleInitError);
  });

  it('quarantines a module that keeps throwing, once, and forgives sporadic errors over time', async () => {
    let now = 0;
    const onQuarantined = vi.fn();
    const m = new ModuleManager(silentLogger, { onQuarantined, now: () => now });
    let calls = 0;
    m.add(mod('flaky', { update: () => { calls++; throw new Error('x'); } }));
    await m.initAll(ctx);
    for (let i = 0; i < 40; i++) m.update({ dt: 0, realDt: 0, time: 0, alpha: 0 });
    expect(calls).toBe(20);
    expect(onQuarantined).toHaveBeenCalledOnce();
    expect(m.status().get('flaky')).toBe('quarantined');

    const sporadic = new ModuleManager(silentLogger, { now: () => now });
    let n = 0;
    sporadic.add(mod('rare', { update: () => { n++; throw new Error('x'); } }));
    await sporadic.initAll(ctx);
    for (let i = 0; i < 100; i++) { now += 6000; sporadic.update({ dt: 0, realDt: 0, time: 0, alpha: 0 }); }
    expect(n).toBe(100); // one error every 6 s is forgiven and never quarantines
  });
});

describe('GameLoop', () => {
  it('still simulates in fixed steps', () => {
    const fixed = vi.fn();
    const loop = new GameLoop({ isPlaying: () => true, fixed, frame: () => undefined });
    loop.advance(loop.fixedStep * 3.5);
    expect(fixed).toHaveBeenCalledTimes(3);
  });

  it('caps render rate and suspends without advancing time', () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => callbacks.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.stubGlobal('performance', { now: () => 0 });
    const frames: number[] = [];
    let cap = 30;
    const loop = new GameLoop({ isPlaying: () => true, fixed: () => undefined, frame: (f) => frames.push(f.realDt), frameCap: () => cap });
    loop.start();
    const tick = (t: number): void => callbacks.shift()!(t);
    tick(16.7); tick(33.4); tick(50.1); tick(66.8); // 60 Hz display, 30 fps cap
    expect(frames).toHaveLength(2);
    expect(frames[0]).toBeCloseTo(0.0334, 3);
    cap = 0;
    tick(83.5);
    expect(frames).toHaveLength(3);
    loop.setSuspended(true);
    tick(100); tick(117);
    expect(frames).toHaveLength(3);
    loop.stop();
    vi.unstubAllGlobals();
  });
});

describe('PerformanceMonitor', () => {
  const feed = (p: PerformanceMonitor, fps: number, seconds: number, observe = true): void => {
    for (let t = 0; t < seconds; t += 1 / fps) p.record(1 / fps, undefined, observe);
  };

  it('advises lowering after sustained slowness, raising after long headroom, and holds otherwise', () => {
    const p = new PerformanceMonitor({ targetFps: 60, heapMb: () => null });
    feed(p, 60, 5);
    expect(p.advice()).toBe('hold');
    feed(p, 30, 4);
    expect(p.advice()).toBe('lower');
    p.acknowledge();
    expect(p.advice()).toBe('hold');
    feed(p, 60, 30);
    expect(p.advice()).toBe('raise');
  });

  it('ignores throttled (non-simulating) frames and bad samples; reports percentiles', () => {
    const p = new PerformanceMonitor({ targetFps: 60, heapMb: () => 12 });
    feed(p, 20, 10, false);
    expect(p.advice()).toBe('hold');
    p.record(0); p.record(-1); p.record(Number.NaN);
    for (let i = 0; i < 100; i++) p.record(i === 99 ? 0.2 : 0.016, { drawCalls: 5, triangles: 9, geometries: 2, textures: 1 });
    const s = p.snapshot;
    expect(s.drawCalls).toBe(5);
    expect(s.longFrames).toBeGreaterThanOrEqual(1);
    expect(s.heapMb).toBe(12);
    expect(s.frameMsP95).toBeGreaterThan(0);
  });
});

describe('AssetManager', () => {
  const okResponse = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });

  it('de-duplicates concurrent loads and ref-counts releases', async () => {
    const fetchImpl = vi.fn(async () => okResponse({ a: 1 }));
    const assets = new AssetManager({ fetchImpl: fetchImpl as never, sleep: async () => undefined });
    const dispose = vi.fn();
    assets.registerLoader('thing', { load: async () => ({ id: 1 }), dispose });
    const [x, y] = await Promise.all([assets.load('thing', 'u'), assets.load('thing', 'u')]);
    expect(x).toBe(y);
    expect(assets.stats.cached).toBe(1);
    assets.release('thing', 'u');
    expect(dispose).not.toHaveBeenCalled();
    assets.release('thing', 'u');
    expect(dispose).toHaveBeenCalledOnce();
    expect(assets.has('thing', 'u')).toBe(false);
    await assets.load('json', 'data.json');
    await assets.load('json', 'data.json');
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('retries failures with backoff, then reports a typed error and allows a later retry', async () => {
    let calls = 0;
    const sleeps: number[] = [];
    const fetchImpl = vi.fn(async () => { calls++; return calls < 3 ? new Response('no', { status: 503 }) : okResponse({ ok: true }); });
    const assets = new AssetManager({ fetchImpl: fetchImpl as never, sleep: async (ms) => void sleeps.push(ms) });
    await expect(assets.load('json', 'flaky.json')).resolves.toEqual({ ok: true });
    expect(sleeps).toEqual([250, 500]);
    expect(assets.stats.retried).toBe(2);

    const dead = new AssetManager({ fetchImpl: (async () => new Response('', { status: 404 })) as never, sleep: async () => undefined });
    const error = await dead.load('json', 'missing.json', { retries: 1 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AssetLoadError);
    expect((error as AssetLoadError).message).toContain('HTTP 404');
    expect(dead.stats).toMatchObject({ failed: 1, cached: 0, inFlight: 0 });
  });

  it('times out hung loads and does not retry a caller abort', async () => {
    const assets = new AssetManager({ sleep: async () => undefined });
    assets.registerLoader('hang', { load: (_u, signal) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')))) });
    await expect(assets.load('hang', 'a', { timeoutMs: 10, retries: 0 })).rejects.toThrow(/timed out/);
    const controller = new AbortController();
    const pending = assets.load('hang', 'b', { signal: controller.signal, retries: 3, timeoutMs: 10_000 });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(assets.stats.retried).toBe(0); // the aborted call (retries: 3) was never retried
  });

  it('preloads with progress and collects failures instead of throwing; unknown kinds fail clearly', async () => {
    const assets = new AssetManager({ fetchImpl: (async (url: string) => (url.includes('bad') ? new Response('', { status: 500 }) : okResponse(1))) as never, sleep: async () => undefined });
    const progress: number[] = [];
    const { failed } = await assets.preload([{ kind: 'json', url: 'a' }, { kind: 'json', url: 'bad' }, { kind: 'json', url: 'c' }], (done) => progress.push(done), { retries: 0 });
    expect(progress).toEqual([1, 2, 3]);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.request.url).toBe('bad');
    await expect(assets.load('nothing', 'x')).rejects.toThrow(/no loader/);
  });
});

describe('disposal and scene ownership', () => {
  const makeMesh = (): { mesh: THREE.Mesh; geometry: THREE.BoxGeometry; material: THREE.MeshStandardMaterial; texture: THREE.Texture } => {
    const texture = new THREE.Texture();
    const material = new THREE.MeshStandardMaterial({ map: texture });
    const geometry = new THREE.BoxGeometry();
    return { mesh: new THREE.Mesh(geometry, material), geometry, material, texture };
  };

  it('disposeObject3D frees geometry, material and textures once and detaches the object', () => {
    const scene = new THREE.Scene();
    const a = makeMesh();
    const group = new THREE.Group();
    group.add(a.mesh);
    group.add(new THREE.Mesh(a.geometry, a.material)); // shared resources must only be counted once
    scene.add(group);
    const spies = [vi.spyOn(a.geometry, 'dispose'), vi.spyOn(a.material, 'dispose'), vi.spyOn(a.texture, 'dispose')];
    const counts = disposeObject3D(group);
    expect(counts).toEqual({ geometries: 1, materials: 1, textures: 1 });
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
    expect(group.parent).toBeNull();
  });

  it('ResourceScope disposes everything, tolerates failures, and frees late arrivals immediately', () => {
    const scope = new ResourceScope();
    const ok = { dispose: vi.fn() };
    scope.track({ dispose: () => { throw new Error('bad'); } });
    scope.track(ok);
    const errors: unknown[] = [];
    scope.dispose((e) => errors.push(e));
    expect(ok.dispose).toHaveBeenCalledOnce();
    expect(errors).toHaveLength(1);
    const late = { dispose: vi.fn() };
    scope.track(late);
    expect(late.dispose).toHaveBeenCalledOnce();
  });

  it('SceneManager owns roots per scope, toggles visibility by flow state and frees on disposal', () => {
    const scene = new THREE.Scene();
    const scenes = new SceneManager(scene);
    const match = scenes.createRoot('bots', { scope: 'match', visibleIn: ['matchActive'] });
    const lobby = scenes.createRoot('lobby-props', { scope: 'persistent', visibleIn: ['lobby'] });
    const m = makeMesh();
    match.add(m.mesh);
    const extra = { dispose: vi.fn() };
    scenes.track('bots', extra);
    expect(scenes.createRoot('bots')).toBe(match);
    scenes.setFlowState('lobby');
    expect([match.visible, lobby.visible]).toEqual([false, true]);
    scenes.setFlowState('matchActive');
    expect([match.visible, lobby.visible]).toEqual([true, false]);
    const spy = vi.spyOn(m.geometry, 'dispose');
    expect(scenes.disposeScope('match')).toBe(1);
    expect(spy).toHaveBeenCalled();
    expect(extra.dispose).toHaveBeenCalled();
    expect(scene.children).toEqual([lobby]);
    expect(scenes.getRoot('bots')).toBeUndefined();
    expect(() => scenes.track('bots', { dispose: () => undefined })).toThrow(/unknown scene root/);
  });
});

class Counter implements Saveable {
  saveVersion = 1;
  value = 0;
  constructor(public saveId: string, public broken = false) {}
  serialize(): unknown { if (this.broken) throw new Error('cannot serialize'); return { value: this.value }; }
  deserialize(d: unknown): void { this.value = (d as { value: number }).value; }
  reset(): void { this.value = 0; }
}

describe('SaveManager hardening', () => {
  it('blocks every write while suspended and resumes cleanly (per-owner)', async () => {
    const m = new SaveManager(new MemorySaveStorage());
    m.register(new Counter('a'));
    m.suspend('match'); m.suspend('death');
    expect(m.suspended).toBe(true);
    expect(await m.save('s', 'manual')).toBe(false);
    m.resume('match');
    expect(await m.save('s', 'manual')).toBe(false);
    m.resume('death');
    expect(await m.save('s', 'manual')).toBe(true);
  });

  it('keeps the last stored copy of a section whose serializer breaks instead of losing the save', async () => {
    const m = new SaveManager(new MemorySaveStorage());
    const good = new Counter('good'); const flaky = new Counter('flaky');
    m.register(good); m.register(flaky);
    flaky.value = 5; good.value = 1;
    await m.save('s');
    good.value = 2; flaky.broken = true; flaky.value = 99;
    expect(await m.save('s')).toBe(true);
    expect(m.lastSaveWarnings).toEqual(['flaky']);
    good.value = 0; flaky.broken = false; flaky.value = 0;
    await m.load('s');
    expect([good.value, flaky.value]).toEqual([2, 5]);
  });

  it('serializes concurrent saves so the last request wins and none interleave', async () => {
    const order: number[] = [];
    const storage = new MemorySaveStorage();
    const put = storage.put.bind(storage);
    storage.put = async (env) => { await new Promise((r) => setTimeout(r, order.length === 0 ? 20 : 0)); order.push((env.sections.n!.data as { value: number }).value); return put(env); };
    const m = new SaveManager(storage);
    const c = new Counter('n');
    m.register(c);
    c.value = 1; const first = m.save('s');
    c.value = 2; const second = m.save('s');
    await Promise.all([first, second]);
    expect(order).toEqual([2, 2]); // serialized at execution time, never overlapping, newest state last
    c.value = 0;
    await m.load('s');
    expect(c.value).toBe(2);
  });
});
