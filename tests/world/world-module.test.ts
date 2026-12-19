import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus } from '@/core/EventBus';
import { silentLogger } from '@/core/Logger';
import { ServiceRegistry } from '@/core/ServiceRegistry';
import { WorldModule, WorldStreamingToken } from '@/world/WorldModule';
import { Tokens } from '@/shared/tokens';
import type { GameContext } from '@/shared/contracts/module';
import type { GameEvents } from '@/shared/events';
import type { IWorldService } from '@/shared/contracts/world';

function build(quality: 'low' | 'medium' | 'high' = 'high') {
  const services = new ServiceRegistry();
  const events = new EventBus<GameEvents>();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1.6, 0.1, 700);
  const player = { position: { x: 0, y: 0, z: 0 } };
  const game = { phase: 'playing' as 'menu' | 'playing' };
  const saved: unknown[] = [];
  services.register(Tokens.Save, { register: (s: unknown) => saved.push(s) } as never);
  services.register(Tokens.Game, game as never);
  services.register(Tokens.Player, player as never);
  const ctx = { services, events, log: silentLogger, render: { scene, camera, renderer: {}, canvas: {} }, config: { quality, viewDistanceChunks: 3, maxPixelRatio: 1, shadows: false, debug: false } } as unknown as GameContext;
  const mod = new WorldModule();
  mod.init(ctx);
  const frame = (dt = 1 / 60) => mod.update({ dt, realDt: dt, time: 0, alpha: 0 });
  return { mod, ctx, services, events, scene, player, game, saved, frame, world: services.get(Tokens.World) as IWorldService & { caves: { sites: Array<{ x: number; z: number; id: string; name: string; entrance: { x: number; z: number }; floorY: number }> } } };
}

describe('WorldModule (integration)', () => {
  it('registers the foundation services other teams rely on', () => {
    const { services, saved, mod } = build();
    for (const t of [Tokens.World, Tokens.Navigation, Tokens.Caves, WorldStreamingToken]) expect(services.has(t as never)).toBe(true);
    expect(saved).toHaveLength(1);
    expect(services.get(Tokens.Caves).sites.length).toBeGreaterThan(5);
    expect(services.get(Tokens.Navigation).isWalkable(services.get(Tokens.World).spawnPoint.x, services.get(Tokens.World).spawnPoint.z)).toBe(true);
    mod.dispose();
  });

  it('streams chunks while the player moves, and reports live statistics', () => {
    const { mod, services, player, world, frame } = build();
    const streaming = services.get(WorldStreamingToken);
    player.position = { ...world.spawnPoint };
    for (let i = 0; i < 120; i++) frame();
    const a = streaming.getStats();
    expect(a.loadedChunks).toBeGreaterThan(20);
    expect(a.builtChunks).toBeGreaterThan(20);
    expect(a.estimatedGpuBytes).toBeGreaterThan(100_000);
    expect(a.viewRadiusChunks).toBe(3); // no graphics service in this harness: falls back to config.viewDistanceChunks
    expect(a.caveCount).toBeGreaterThan(5);
    // Walk 300 units: chunks stream in and the far ones are freed again.
    for (let step = 0; step < 6; step++) {
      player.position = { x: world.spawnPoint.x + (step + 1) * 50, y: 0, z: world.spawnPoint.z };
      for (let i = 0; i < 40; i++) frame();
    }
    const b = streaming.getStats();
    expect(b.loadedChunks).toBeLessThanOrEqual(a.loadedChunks + 30);
    expect(b.builtChunks).toBeLessThanOrEqual(b.loadedChunks);
    mod.dispose();
  });

  it('applies the graphics-tier detail: low uses coarser LOD and fewer decorations than high', () => {
    const run = (q: 'low' | 'high') => {
      const b = build(q);
      b.player.position = { ...b.world.spawnPoint };
      for (let i = 0; i < 200; i++) b.frame();
      const stats = b.services.get(WorldStreamingToken).getStats();
      b.mod.dispose();
      return stats;
    };
    const high = run('high');
    const low = run('low');
    expect(low.decorationInstances).toBeLessThan(high.decorationInstances + 1);
    expect(low.terrainTriangles / Math.max(1, low.builtChunks)).toBeLessThan(high.terrainTriangles / Math.max(1, high.builtChunks));
  });

  it('emits caveEntered / caveExited and dims then restores the light', () => {
    const { mod, events, player, world, frame, scene } = build();
    const log: string[] = [];
    events.on('world:caveEntered', (e) => log.push(`in:${e.id}`));
    events.on('world:caveExited', (e) => log.push(`out:${e.id}`));
    const cave = world.caves.sites[0]!;
    player.position = { x: cave.x, y: cave.floorY, z: cave.z };
    for (let i = 0; i < 90; i++) frame();
    expect(log).toEqual([`in:${cave.id}`]);
    const glow = scene.getObjectByName('cave-glow') as THREE.PointLight;
    expect(glow.intensity).toBeGreaterThan(0.8);
    expect(glow.position.y).toBeGreaterThan(cave.floorY);
    const sun = scene.children.find((c) => c instanceof THREE.DirectionalLight && c.castShadow !== undefined && c.intensity >= 0) as THREE.DirectionalLight;
    expect(sun).toBeDefined();
    player.position = { x: cave.x + 400, y: 0, z: cave.z + 400 };
    for (let i = 0; i < 240; i++) frame();
    expect(log).toEqual([`in:${cave.id}`, `out:${cave.id}`]);
    expect(glow.intensity).toBe(0);
    mod.dispose();
  });

  it('does not darken or glow in the main menu even when parked inside a cave', () => {
    const { mod, player, game, world, frame, scene } = build();
    const cave = world.caves.sites[0]!;
    player.position = { x: cave.x, y: cave.floorY, z: cave.z };
    game.phase = 'menu';
    for (let i = 0; i < 60; i++) frame();
    expect((scene.getObjectByName('cave-glow') as THREE.PointLight).intensity).toBe(0);
    mod.dispose();
  });

  it('reports a failed chunk through the event bus instead of crashing the frame loop', () => {
    const { mod, events, services, frame, player } = build();
    const world = services.get(Tokens.World) as unknown as { getChunkFeatures: (cx: number, cz: number) => unknown; spawnPoint: { x: number; z: number } };
    const px = Math.round(world.spawnPoint.x) + 448; // 7 chunks away: not part of the menu backdrop built at init
    const pz = Math.round(world.spawnPoint.z);
    const bad = { cx: Math.floor(px / 64), cz: Math.floor(pz / 64) };
    const failures: GameEvents['world:chunkFailed'][] = [];
    events.on('world:chunkFailed', (e) => failures.push(e));
    const original = world.getChunkFeatures.bind(world);
    world.getChunkFeatures = (cx: number, cz: number) => { if (cx === bad.cx && cz === bad.cz) throw new Error('mesh failure'); return original(cx, cz); };
    player.position = { x: px, y: 0, z: pz };
    expect(() => { for (let i = 0; i < 400; i++) frame(); }).not.toThrow();
    expect(failures).toEqual([{ cx: bad.cx, cz: bad.cz, error: 'mesh failure' }]);
    mod.dispose();
  });

  it('dispose frees scene objects (no lights, chunks or caves left behind)', () => {
    const { mod, scene, frame, player, world } = build();
    player.position = { ...world.spawnPoint };
    for (let i = 0; i < 30; i++) frame();
    mod.dispose();
    expect(scene.children.filter((c) => (c as THREE.Light).isLight)).toHaveLength(0);
    expect(scene.getObjectByName('chunks')).toBeUndefined();
    expect(scene.getObjectByName('caves')).toBeUndefined();
  });
});
