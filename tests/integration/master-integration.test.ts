// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGameConfig } from '@/config/gameConfig';
import { EventBus } from '@/core/EventBus';
import { silentLogger } from '@/core/Logger';
import { ModuleManager, type InitReport } from '@/core/ModuleManager';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { createModules } from '@/modules';
import type { GameContext } from '@/shared/contracts/module';
import type { GameEvents } from '@/shared/events';
import type { InputState } from '@/input/InputState';
import { Tokens } from '@/shared/tokens';
import '@/shared/contracts/engineEvents';

/** Minimal 2D context: jsdom has no canvas backend, and texture generation only needs the calls to succeed. */
function stubCanvas2d(): void {
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key in target) return target[key];
      if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
      if (key === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
      if (key === 'measureText') return () => ({ width: 10 });
      if (key === 'canvas') return document.createElement('canvas');
      return () => undefined;
    },
    set: (target, key: string, value) => { target[key] = value; return true; },
  });
  HTMLCanvasElement.prototype.getContext = (() => context) as never;
}

const frame = (dt = 1 / 60): { dt: number; realDt: number; time: number; alpha: number } => ({ dt, realDt: dt, time: 0, alpha: 0 });

describe('master integration (Claude 1 + 2 + 3 + 5 + 6 in one game)', () => {
  const events = new EventBus<GameEvents>();
  const services = new ServiceRegistry();
  const manager = new ModuleManager(silentLogger);
  const scene = new THREE.Scene();
  let report: InitReport;
  const renderer = {
    info: { render: { calls: 1, triangles: 1 }, memory: { geometries: 1, textures: 1 } },
    setPixelRatio: vi.fn(), setSize: vi.fn(), render: vi.fn(), dispose: vi.fn(), shadowMap: { enabled: false },
  };
  const tick = (frames = 3): void => {
    for (let i = 0; i < frames; i++) { manager.fixedUpdate(1 / 60); manager.update(frame()); manager.lateUpdate(frame()); }
  };

  beforeAll(async () => {
    stubCanvas2d();
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const ctx: GameContext = {
      services, events, log: silentLogger,
      render: { scene, camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500), renderer: renderer as never, canvas },
      config: createGameConfig(new URLSearchParams('quality=medium'), { isTouch: false }),
    };
    for (const m of createModules()) manager.add(m);
    report = await manager.initAll(ctx);
  });
  afterAll(() => manager.disposeAll());

  it('initializes every module, required or optional, with no failures', () => {
    expect(report.failed.map((f) => `${f.id}: ${f.message}`)).toEqual([]);
  });

  it('has every team\'s module running', () => {
    for (const id of ['engine', 'settings', 'graphics', 'audio', 'flow', 'world', 'player', 'character', 'revival']) expect(report.initialized, id).toContain(id);
    expect(report.initialized.some((id) => /battle|map/i.test(id))).toBe(true);
  });

  it('runs a new journey through all systems without throwing', async () => {
    const flow = services.get(Tokens.Flow);
    const start = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('NEW JOURNEY')) as HTMLButtonElement;
    start.click();
    await vi.waitFor(() => expect(flow.state).toBe('exploration'), { timeout: 8000 });
    expect(() => tick(120)).not.toThrow();
    expect(services.get(Tokens.Game).phase).toBe('playing');
  });

  it('gives each panel shortcut to exactly one action (in gameplay)', () => {
    const input = services.get(Tokens.Input) as unknown as InputState;
    input.setGameplayEnabled(true); // the cinematic intro owns input until it ends
    const press = (code: string, action: string): boolean => { input.keyDown(code); const hit = input.wasPressed(action); input.endFrame(); input.keyUp(code); return hit; };
    expect(press('KeyU', 'revival')).toBe(true);
    expect(press('KeyU', 'character')).toBe(false);
    expect(press('KeyU', 'worldMap')).toBe(false);
    expect(press('KeyZ', 'character')).toBe(true);
    // Team 6 key audit: Y is the arena match panel only; the backquote key opens the full map of the active mode.
    expect(press('KeyY', 'matchPanel')).toBe(true);
    expect(press('KeyY', 'worldMap')).toBe(false);
    expect(press('KeyY', 'map')).toBe(false);
    expect(press('Backquote', 'worldMap')).toBe(true);
    expect(press('Backquote', 'fullMap')).toBe(true);
    expect(press('Backquote', 'map')).toBe(false);
    expect(press('KeyV', 'toggleView')).toBe(true);
    expect(press('KeyV', 'fullMap')).toBe(false);
    expect(press('KeyM', 'map')).toBe(true);
  });

});
