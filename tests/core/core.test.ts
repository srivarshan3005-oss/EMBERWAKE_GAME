import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { GameLoop } from '@/core/GameLoop';
import { ModuleManager } from '@/core/ModuleManager';
import { Noise2D } from '@/core/Noise';
import { Rng, hash2 } from '@/core/Rng';
import { ServiceRegistry, createToken } from '@/core/ServiceRegistry';
import { silentLogger } from '@/core/Logger';
import { angleDelta, clamp, smoothstep } from '@/core/math';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { createGameConfig } from '@/config/gameConfig';

interface E { a: { n: number }; b: string }

describe('EventBus', () => {
  it('delivers typed payloads and unsubscribes', () => {
    const bus = new EventBus<E>();
    const fn = vi.fn();
    const off = bus.on('a', fn);
    bus.emit('a', { n: 1 });
    off();
    bus.emit('a', { n: 2 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ n: 1 });
    expect(bus.listenerCount('a')).toBe(0);
  });
  it('once fires a single time', () => {
    const bus = new EventBus<E>();
    const fn = vi.fn();
    bus.once('b', fn);
    bus.emit('b', 'x');
    bus.emit('b', 'y');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('isolates throwing handlers', () => {
    const bus = new EventBus<E>(silentLogger);
    const ok = vi.fn();
    bus.on('b', () => { throw new Error('boom'); });
    bus.on('b', ok);
    expect(() => bus.emit('b', 'x')).not.toThrow();
    expect(ok).toHaveBeenCalled();
  });
});

describe('ServiceRegistry', () => {
  const tok = createToken<number>('n');
  it('registers, gets and rejects duplicates', () => {
    const r = new ServiceRegistry();
    r.register(tok, 5);
    expect(r.get(tok)).toBe(5);
    expect(() => r.register(tok, 6)).toThrow(/already registered/);
    expect(r.tryGet(createToken<number>('other'))).toBeUndefined();
    expect(() => r.get(createToken<number>('missing'))).toThrow(/not registered/);
  });
});

describe('Rng / hash', () => {
  it('is deterministic and in range', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    for (let i = 0; i < 100; i++) {
      const v = a.next();
      expect(v).toBe(b.next());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(new Rng(1).next()).not.toBe(new Rng(2).next());
  });
  it('hash2 is stable and mixes inputs', () => {
    expect(hash2(1, 2, 3)).toBe(hash2(1, 2, 3));
    expect(hash2(1, 2, 3)).not.toBe(hash2(1, 3, 2));
  });
});

describe('Noise2D', () => {
  it('is deterministic per seed, bounded and continuous', () => {
    const n = new Noise2D(7);
    expect(n.noise(3.3, 9.1)).toBe(new Noise2D(7).noise(3.3, 9.1));
    expect(n.noise(3.3, 9.1)).not.toBe(new Noise2D(8).noise(3.3, 9.1));
    let max = 0;
    for (let i = 0; i < 2000; i++) max = Math.max(max, Math.abs(n.fbm(i * 0.37, i * 0.11, 4)));
    expect(max).toBeLessThanOrEqual(1.05);
    expect(Math.abs(n.noise(10.001, 5) - n.noise(10, 5))).toBeLessThan(0.01);
    const r = n.ridged(1.2, 3.4, 4);
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThanOrEqual(1);
  });
});

describe('math', () => {
  it('clamp / smoothstep / angleDelta', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5);
    expect(angleDelta(0.1, Math.PI * 2 - 0.1)).toBeCloseTo(-0.2);
  });
});

describe('GameLoop', () => {
  it('runs fixed steps proportional to elapsed time and interpolates', () => {
    let fixed = 0;
    let last = 0;
    const loop = new GameLoop({ isPlaying: () => true, fixed: () => { fixed++; }, frame: (i) => { last = i.alpha; } });
    loop.advance(1 / 30);
    expect(fixed).toBe(2);
    loop.advance(0.025);
    expect(fixed).toBe(3);
    expect(last).toBeGreaterThanOrEqual(0);
    expect(last).toBeLessThan(1);
  });
  it('does not simulate when not playing and guards the spiral of death', () => {
    let fixed = 0;
    let playing = false;
    let dt = -1;
    const loop = new GameLoop({ isPlaying: () => playing, fixed: () => { fixed++; }, frame: (i) => { dt = i.dt; } });
    loop.advance(0.1);
    expect(fixed).toBe(0);
    expect(dt).toBe(0);
    playing = true;
    loop.advance(10);
    expect(fixed).toBeLessThanOrEqual(loop.maxSubSteps);
  });
});

describe('ModuleManager', () => {
  const mk = (id: string, dependsOn: string[] = [], log: string[] = []): GameModule => ({
    id, dependsOn, init: () => { log.push(`init:${id}`); }, dispose: () => { log.push(`dispose:${id}`); },
  });
  it('orders by dependencies and disposes in reverse', async () => {
    const log: string[] = [];
    const m = new ModuleManager(silentLogger);
    m.add(mk('c', ['b'], log)); m.add(mk('a', [], log)); m.add(mk('b', ['a'], log));
    await m.initAll({} as GameContext);
    expect(log).toEqual(['init:a', 'init:b', 'init:c']);
    m.disposeAll();
    expect(log.slice(3)).toEqual(['dispose:c', 'dispose:b', 'dispose:a']);
  });
  it('rejects missing dependencies, cycles and duplicates', () => {
    const m = new ModuleManager(silentLogger);
    m.add(mk('x', ['nope']));
    expect(() => m.resolveOrder()).toThrow(/missing module/);
    const c = new ModuleManager(silentLogger);
    c.add(mk('p', ['q'])); c.add(mk('q', ['p']));
    expect(() => c.resolveOrder()).toThrow(/Circular/);
    expect(() => c.add(mk('p'))).toThrow(/Duplicate/);
  });
  it('quarantines a module that keeps throwing without affecting others', async () => {
    const m = new ModuleManager(silentLogger);
    const good = vi.fn();
    const bad = vi.fn(() => { throw new Error('x'); });
    m.add({ id: 'bad', init: () => undefined, update: bad });
    m.add({ id: 'good', init: () => undefined, update: good });
    await m.initAll({} as GameContext);
    const frame = { dt: 0, realDt: 0, time: 0, alpha: 0 };
    for (let i = 0; i < 50; i++) m.update(frame);
    expect(good).toHaveBeenCalledTimes(50);
    expect(bad.mock.calls.length).toBe(20);
  });
});

describe('createGameConfig', () => {
  it('picks quality from device and url', () => {
    expect(createGameConfig(new URLSearchParams(''), { isTouch: true }).quality).toBe('low');
    expect(createGameConfig(new URLSearchParams(''), { isTouch: false, hardwareConcurrency: 12 }).quality).toBe('high');
    expect(createGameConfig(new URLSearchParams('quality=medium&debug=1'), { isTouch: true })).toMatchObject({ quality: 'medium', debug: true });
  });
});
