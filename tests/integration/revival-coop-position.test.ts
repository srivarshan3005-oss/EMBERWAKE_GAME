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
import { GameplayActorToken } from '@/gameplay/FoundationGameplayModule';
import { RevivalToken } from '@/revival/RevivalModule';
import type { GameContext } from '@/shared/contracts/module';
import type { GameEvents } from '@/shared/events';
import { Tokens } from '@/shared/tokens';
import '@/shared/contracts/engineEvents';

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

/** Co-op: the host executes a guest's revival request, so "stand beside the sleeper" must be judged at the guest's position. */
describe('revival in co-op uses the requesting player position (real module graph)', () => {
  const events = new EventBus<GameEvents>();
  const services = new ServiceRegistry();
  const manager = new ModuleManager(silentLogger);
  const renderer = { info: { render: { calls: 1, triangles: 1 }, memory: { geometries: 1, textures: 1 } }, setPixelRatio: vi.fn(), setSize: vi.fn(), render: vi.fn(), dispose: vi.fn(), shadowMap: { enabled: false } };

  beforeAll(async () => {
    stubCanvas2d(); localStorage.clear();
    const canvas = document.createElement('canvas'); document.body.append(canvas);
    const ctx: GameContext = {
      services, events, log: silentLogger,
      render: { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1, 0.1, 500), renderer: renderer as never, canvas },
      config: createGameConfig(new URLSearchParams('quality=medium'), { isTouch: false }),
    };
    for (const m of createModules()) manager.add(m);
    await manager.initAll(ctx);
  });
  afterAll(() => manager.disposeAll());

  const near = (id: string): boolean => services.get(RevivalToken).checkRevival(id).requirements.find((r) => r.id === 'near')!.met;

  it('a guest beside a sleeper is "near" even though the host is far away, and the host is not credited with the guest\'s position afterwards', () => {
    const revival = services.get(RevivalToken); const actor = services.get(GameplayActorToken);
    revival.ensureGenerated();
    const s = revival.allStatues().reduce((far, x) => (Math.hypot(x.position.x, x.position.z) > Math.hypot(far.position.x, far.position.z) ? x : far));
    const host = services.get(Tokens.Player).position;
    expect(Math.hypot(host.x - s.position.x, host.z - s.position.z)).toBeGreaterThan(100);
    expect(near(s.id)).toBe(false);
    expect(actor.current()).toBeNull();
    actor.run({ ...s.position }, () => { expect(actor.current()).toEqual(s.position); expect(near(s.id)).toBe(true); });
    expect(actor.current()).toBeNull();
    expect(near(s.id)).toBe(false);
  });

  it('a guest far from the sleeper is not "near" even when the host stands right beside it', () => {
    const revival = services.get(RevivalToken); const actor = services.get(GameplayActorToken);
    const s = revival.allStatues()[0]!;
    const player = services.get(Tokens.Player);
    const original = { x: player.position.x, y: player.position.y, z: player.position.z };
    player.teleportTo(s.position.x + 2, s.position.z, s.position.y + 2);
    try {
      expect(Math.hypot(player.position.x - s.position.x, player.position.z - s.position.z)).toBeLessThanOrEqual(14);
      expect(near(s.id)).toBe(true);
      actor.run({ x: s.position.x + 900, y: 0, z: s.position.z + 900 }, () => expect(near(s.id)).toBe(false));
      expect(near(s.id)).toBe(true);
    } finally { player.teleportTo(original.x, original.z, original.y); }
  });
});
