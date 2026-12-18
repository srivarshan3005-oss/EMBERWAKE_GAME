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
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { GameContext } from '@/shared/contracts/module';
import type { GameEvents } from '@/shared/events';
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

describe('engine wiring (all modules, real services, DOM)', () => {
  const events = new EventBus<GameEvents>();
  const services = new ServiceRegistry();
  const manager = new ModuleManager(silentLogger);
  const scene = new THREE.Scene();
  let report: InitReport;
  const toasts: string[] = [];
  const renderer = {
    info: { render: { calls: 12, triangles: 3400 }, memory: { geometries: 8, textures: 4 } },
    setPixelRatio: vi.fn(), setSize: vi.fn(), render: vi.fn(), dispose: vi.fn(), shadowMap: { enabled: false },
  };

  const tick = (frames = 3): void => {
    for (let i = 0; i < frames; i++) {
      manager.fixedUpdate(1 / 60);
      manager.update(frame());
      manager.lateUpdate(frame());
    }
  };
  const buttons = (label: string): HTMLButtonElement[] => [...document.querySelectorAll('button')].filter((b) => b.textContent?.includes(label)) as HTMLButtonElement[];
  const visibleText = (): string => [...document.querySelectorAll<HTMLElement>('.ew-screen')].filter((el) => el.style.display !== 'none').map((el) => el.textContent ?? '').join('|');

  beforeAll(async () => {
    stubCanvas2d();
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    events.on('ui:toast', (t) => toasts.push(t.message));
    const ctx: GameContext = {
      services, events, log: silentLogger,
      render: { scene, camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500), renderer: renderer as never, canvas },
      config: createGameConfig(new URLSearchParams('quality=medium'), { isTouch: false }),
    };
    for (const m of createModules()) manager.add(m);
    report = await manager.initAll(ctx);
  });

  afterAll(() => manager.disposeAll());

  it('initializes every required module; any failure is limited to optional modules', () => {
    const failed = report.failed.map((f) => `${f.id}: ${f.message}`);
    expect(report.failed.every((f) => f.optional), failed.join('\n')).toBe(true);
    for (const id of ['engine', 'save', 'game', 'settings', 'graphics', 'input', 'world', 'player', 'flow', 'hud', 'gameplay']) expect(report.initialized).toContain(id);
    // Every foundation service is registered and typed.
    const tokens = [Tokens.Flow, Tokens.Match, Tokens.Profile, Tokens.Settings, Tokens.Assets, Tokens.Scenes, Tokens.Perf, Tokens.Graphics, Tokens.InputRouter, Tokens.Audio];
    for (const token of tokens) expect(services.tryGet(token as never), `service ${String(token)}`).toBeDefined();
  });

  it('boots to the Arena lobby, with Survival one tap away', () => {
    const flow = services.get(Tokens.Flow);
    expect(flow.state).toBe('lobby');
    expect(visibleText()).toContain('BATTLE LOBBY');
    buttons('SURVIVAL MODE')[0]!.click();
    expect(flow.state).toBe('mainMenu');
    expect(services.get(Tokens.Game).phase).toBe('menu');
    expect(visibleText()).toContain('EMBERWAKE');
    expect(services.get(Tokens.InputRouter).active).toBe('menu');
    tick(2);
  });

  it('plays a journey through the real UI: deploy, die, respawn, pause, resume', async () => {
    const flow = services.get(Tokens.Flow);
    buttons('NEW JOURNEY')[0]!.click();
    await vi.waitFor(() => expect(flow.state).toBe('exploration'), { timeout: 5000 });
    expect(services.get(Tokens.Game).phase).toBe('playing');
    expect(services.get(Tokens.InputRouter).active).toBe('gameplay');
    tick(30);

    // A real death from the survival vitals (this used to softlock: nothing ever revived the player).
    const vitals = services.get(GameplayApiToken).vitals;
    vitals.damage(1000, 'starvation');
    expect(vitals.state.dead).toBe(true);
    expect(flow.state).toBe('playerDead');
    expect(services.get(Tokens.InputRouter).active).toBe('dead');
    expect(visibleText()).toContain('YOU DIED');
    expect(visibleText()).toContain('Starvation');
    tick(10);
    buttons('Respawn')[0]!.click();
    expect(flow.state).toBe('exploration');
    expect(vitals.state.dead).toBe(false);
    expect(vitals.state.health).toBeGreaterThan(0);
    expect(services.get(Tokens.InputRouter).active).toBe('gameplay');
    expect(services.get(Tokens.Save).suspended).toBe(false);

    expect(flow.pause()).toBe(true);
    expect(visibleText()).toContain('PAUSED');
    expect(buttons('Save Game')).toHaveLength(1);
    buttons('Resume')[0]!.click();
    expect(flow.state).toBe('exploration');
  });

  it('runs a complete battle royale match through the lobby UI and back', async () => {
    const flow = services.get(Tokens.Flow);
    const match = services.get(Tokens.Match);
    await flow.returnToMainMenu();
    expect(flow.state).toBe('mainMenu');
    buttons('BATTLE LOBBY')[0]!.click();
    expect(flow.state).toBe('lobby');
    expect(visibleText()).toContain('BATTLE LOBBY');
    buttons('CHARACTER')[0]!.click();
    expect(flow.state).toBe('characterSelect');
    buttons('Kairo')[0]?.click();
    buttons('CONFIRM')[0]!.click();

    buttons('START MATCH')[0]!.click();
    await vi.waitFor(() => expect(flow.state).toBe('matchPreparation'), { timeout: 5000 });
    expect(services.get(Tokens.Save).suspended).toBe(true);
    match.registerParticipant({ id: 'bot-1', name: 'Bot', kind: 'bot' });
    tick(5);
    match.skipPreparation();
    expect(flow.state).toBe('matchActive');
    tick(20);
    // The Arena bridges the Battle World rivals into the match, so the roster is the player, the test bot and the rivals.
    const bots = match.listParticipants().filter((p) => p.kind === 'bot');
    expect(bots.length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector('.ew-flow-status')?.textContent).toContain(`ALIVE ${bots.length + 1}/${bots.length + 1}`);

    for (const bot of bots) match.eliminate(bot.id, 'local', 'test');
    expect(flow.state).toBe('victory');
    expect(visibleText()).toContain('VICTORY');
    buttons('Continue')[0]!.click();
    expect(flow.state).toBe('results');
    expect(visibleText()).toContain('RESULTS');
    buttons('Return to Lobby')[0]!.click();
    await vi.waitFor(() => expect(flow.state).toBe('lobby'));
    expect(services.get(Tokens.Save).suspended).toBe(false);
    expect(services.get(Tokens.Profile).stats).toMatchObject({ matchesPlayed: 1, victories: 1 });
  });

  it('applies settings live: graphics tier, frame cap and audio mix, and persists them', () => {
    const settings = services.get(Tokens.Settings);
    const gfx = services.get(Tokens.Graphics);
    settings.update({ quality: 'low', fpsCap: 30, audio: { master: 0.3, muted: true } });
    expect(gfx.tier).toBe('low');
    expect(gfx.profile.viewDistanceChunks).toBe(3);
    expect(renderer.setPixelRatio).toHaveBeenCalled();
    expect(services.get(Tokens.Audio).muted).toBe(true);
    expect(services.get(Tokens.Audio).getBusVolume('master')).toBeCloseTo(0.3);
    expect(settings.persist()).toBe(true);
    expect(window.localStorage.getItem('emberwake.engine.v1')).toContain('"fpsCap":30');
  });

  it('feeds the performance monitor each frame', () => {
    tick(5);
    expect(services.get(Tokens.Perf).snapshot).toMatchObject({ drawCalls: 12, triangles: 3400, geometries: 8 });
  });

  it('adopts a legacy direct phase change (duo join) and shuts down without errors', () => {
    const flow = services.get(Tokens.Flow);
    flow.openMainMenu();
    services.get(Tokens.Game).setPhase('playing');
    expect(flow.state).toBe('exploration');
    expect(() => manager.disposeAll()).not.toThrow();
    expect(document.querySelector('style[data-emberwake-flow]')).toBeNull();
  });
});
