// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGameConfig } from '@/config/gameConfig';
import { EventBus } from '@/core/EventBus';
import { silentLogger } from '@/core/Logger';
import { ModuleManager } from '@/core/ModuleManager';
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

describe('arena: lobby to match, stone-to-human revival (all modules, real services, DOM)', () => {
  const events = new EventBus<GameEvents>();
  const services = new ServiceRegistry();
  const manager = new ModuleManager(silentLogger);
  const scene = new THREE.Scene();
  const renderer = {
    info: { render: { calls: 12, triangles: 3400 }, memory: { geometries: 8, textures: 4 } },
    setPixelRatio: vi.fn(), setSize: vi.fn(), render: vi.fn(), dispose: vi.fn(), shadowMap: { enabled: false },
  };
  const tick = (frames = 3, dt = 1 / 60): void => {
    for (let i = 0; i < frames; i++) {
      manager.fixedUpdate(dt);
      manager.update(frame(dt));
      manager.lateUpdate(frame(dt));
    }
  };
  const buttons = (label: string): HTMLButtonElement[] => [...document.querySelectorAll('button')].filter((b) => b.textContent?.includes(label)) as HTMLButtonElement[];
  const q = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

  beforeAll(async () => {
    stubCanvas2d();
    localStorage.clear();
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const ctx: GameContext = {
      services, events, log: silentLogger,
      render: { scene, camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500), renderer: renderer as never, canvas },
      config: createGameConfig(new URLSearchParams('quality=medium'), { isTouch: false }),
    };
    for (const m of createModules()) manager.add(m);
    await manager.initAll(ctx);
  });
  afterAll(() => manager.disposeAll());

  it('first launch shows Arena; profile text is rendered safely and Co-op is reachable from the lobby', () => {
    const flow = services.get(Tokens.Flow);
    const profile = services.get(Tokens.Profile);
    expect(flow.state).toBe('lobby');
    expect(q('.ar-lobby').style.display).toBe('block');
    expect(q('.ar-lobby').textContent).toContain('BATTLE LOBBY');
    expect(buttons('SURVIVAL MODE')).toHaveLength(1);

    profile.setName('<img src=x>');
    flow.openMainMenu();
    flow.openLobby();
    const identity = q<HTMLElement>('.ar-badge > div:nth-child(2)');
    expect(identity.querySelector('b')?.textContent).toBe('<img src=x>');
    expect(identity.querySelector('img')).toBeNull();

    profile.setName('Wayfarer');
    flow.openMainMenu();
    flow.openLobby();
    buttons('CO-OP SESSION')[0]!.click();
    expect(q('.ew-coop').classList.contains('open')).toBe(true);
    buttons('Close').find((b) => b.closest('.ew-coop'))?.click();
    expect(q('.ew-coop').classList.contains('open')).toBe(false);
  });

  it('revives a stone hero with gold, selects it, and customises HUD and bundle', async () => {
    buttons('HEROES')[0]!.click();
    const tiles = [...document.querySelectorAll<HTMLButtonElement>('.ar-tile')];
    expect(tiles).toHaveLength(9);
    expect(tiles.filter((t) => t.textContent?.includes('STONE'))).toHaveLength(8);
    tiles[1]!.click(); // Mira
    buttons('REVIVE')[0]!.click();
    expect(q('.ar-gold').textContent).toContain('3,500');
    await vi.waitFor(() => expect(document.querySelectorAll('.ar-tile .ar-lock')).toHaveLength(7), { timeout: 4000 });
    document.querySelectorAll<HTMLButtonElement>('.ar-tile')[1]!.click();
    buttons('SELECT HERO')[0]!.click();
    expect(q('.ar-badge').textContent).toContain('Mira');
    // HUD slider changes the live CSS variables used by the touch controls
    buttons('HUD')[0]!.click();
    const slider = document.querySelectorAll<HTMLInputElement>('.ar-sliders input')[1]!;
    slider.value = '70';
    slider.dispatchEvent(new Event('input'));
    expect(services.get(Tokens.Ui).root.style.getPropertyValue('--ar-fire-scale')).toBe('1.556');
    // bundle purchase
    buttons('BUNDLES')[0]!.click();
    buttons('BUY')[0]!.click();
    expect(q('.ar-bundle.sel').textContent).toContain('Rust Runner');
  });

  it('START launches a real match; a lethal hit turns the player to stone and a Thaw Tonic turns them human', async () => {
    const flow = services.get(Tokens.Flow);
    const match = services.get(Tokens.Match);
    const gp = services.get(GameplayApiToken);
    q<HTMLButtonElement>('.ar-start').click();
    await vi.waitFor(() => expect(flow.state).toBe('matchPreparation'), { timeout: 5000 });
    expect(gp.inventory.count('thaw_tonic')).toBeGreaterThanOrEqual(1);
    expect(gp.vitals.healingMultiplier).toBeGreaterThanOrEqual(1.3);
    match.registerParticipant({ id: 'bot-1', name: 'Bot', kind: 'bot' });
    tick(5);
    match.skipPreparation();
    tick(10);
    expect(flow.state).toBe('matchActive');
    expect(q('.ar-hud').style.display).toBe('block');

    gp.vitals.damage(9999, 'test');
    tick(30);
    expect(gp.vitals.state.dead).toBe(false);
    expect(flow.state).toBe('matchActive');
    expect(q('.ar-revive').style.display).toBe('flex');
    expect(q('.ar-revive .msg').textContent).toContain('TURNED TO STONE');
    const tonics = gp.inventory.count('thaw_tonic');

    q<HTMLButtonElement>('.ar-revive button').click();
    tick(1);
    const giveUp = [...q('.ar-revive').querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('GIVE UP'))!;
    expect(giveUp.disabled).toBe(true);
    // Dispatch directly as a regression guard: even an artificial click must not bypass the phase check.
    giveUp.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(q('.ar-revive').style.display).toBe('flex');
    expect(flow.state).toBe('matchActive');
    tick(60 * 5);
    expect(q('.ar-revive').style.display).toBe('none');
    expect(gp.vitals.state.dead).toBe(false);
    expect(gp.vitals.state.health).toBeGreaterThanOrEqual(35);
    expect(gp.inventory.count('thaw_tonic')).toBe(tonics - 1);
    expect(flow.state).toBe('matchActive');
  });

  it('if the stone timer runs out with no tonic, the player is eliminated', () => {
    const flow = services.get(Tokens.Flow);
    const gp = services.get(GameplayApiToken);
    while (gp.inventory.has('thaw_tonic')) gp.inventory.remove('thaw_tonic', 1);
    gp.vitals.damage(9999, 'test');
    tick(30);
    expect(q('.ar-revive').style.display).toBe('flex');
    expect((q('.ar-revive button') as HTMLButtonElement).disabled).toBe(true);
    tick(60 * 50, 1 / 30 * 0.5);
    tick(60 * 30);
    expect(q('.ar-revive').style.display).toBe('none');
    expect(flow.state).toBe('playerDead');
  });
});
