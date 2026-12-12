import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { ModuleManager } from '@/core/ModuleManager';
import { silentLogger } from '@/core/Logger';
import { GameState } from '@/game/GameStateModule';
import { parseSeed } from '@/game/FlowModule';
import { PlayerController } from '@/player/PlayerModule';
import { MemorySaveStorage } from '@/save/MemorySaveStorage';
import { SaveManager } from '@/save/SaveManager';
import { WorldService } from '@/world/WorldService';
import { civilizationModules } from '@/civilization';
import { gameplayModules } from '@/gameplay';
import type { GameEvents } from '@/shared/events';

function boot(storage = new MemorySaveStorage(), seed = 1337) {
  const events = new EventBus<GameEvents>();
  const save = new SaveManager(storage, events);
  const game = new GameState(events);
  const world = new WorldService(events, seed);
  const player = new PlayerController(world, new THREE.PerspectiveCamera());
  save.register(game); save.register(world); save.register(player); // same order as the module graph
  return { events, save, game, world, player };
}
const DT = 1 / 60;

describe('foundation integration (headless)', () => {
  it('player walks across streamed terrain, stays on the ground and never falls through', () => {
    const { world, player } = boot();
    player.respawn();
    world.loadAround(player.position.x, player.position.z, 3);
    for (let i = 0; i < 60 * 20; i++) {
      player.step(DT, i % 240 < 120 ? 1 : 0.3, i % 240 < 120 ? 0 : 1, true, i % 97 === 0);
      world.loadAround(player.position.x, player.position.z, 3, 2);
      const g = world.getHeightAt(player.position.x, player.position.z);
      const floor = Math.max(g, world.waterLevel - 1.4);
      expect(player.position.y).toBeGreaterThanOrEqual(floor - 0.05);
      expect(Number.isFinite(player.position.x + player.position.y + player.position.z)).toBe(true);
    }
    expect(Math.hypot(player.position.x - world.spawnPoint.x, player.position.z - world.spawnPoint.z)).toBeGreaterThan(20);
  });

  it('locks, speed modifiers and sprint blocking behave through the public service surface', () => {
    const { player } = boot();
    player.respawn();
    for (let i = 0; i < 90; i++) player.step(DT, 0, 0, false, false);
    const x0 = player.position.x; const z0 = player.position.z;
    player.lockControls('inventory');
    for (let i = 0; i < 60; i++) player.step(DT, 1, 1, false, false);
    expect(Math.hypot(player.position.x - x0, player.position.z - z0)).toBeLessThan(0.05);
    expect(player.controlsLocked).toBe(true);
    player.unlockControls('inventory');
    expect(player.controlsLocked).toBe(false);
    player.setSpeedModifier('weight', 0.5); player.setSpeedModifier('cold', 0.5);
    expect(player.speedMultiplier).toBeCloseTo(0.25);
    player.setSpeedModifier('weight', 1);
    expect(player.speedMultiplier).toBeCloseTo(0.5);
    player.setSprintBlocked('exhausted', true);
    expect(player.sprintAllowed).toBe(false);
    player.setSprintBlocked('exhausted', false);
    expect(player.sprintAllowed).toBe(true);
  });

  it('save -> fresh boot -> load restores era, world seed/time/removals and player position', async () => {
    const storage = new MemorySaveStorage();
    const a = boot(storage, 777);
    a.player.respawn();
    a.world.loadAround(a.player.position.x, a.player.position.z, 2);
    for (let i = 0; i < 120; i++) a.player.step(DT, 0, 1, false, false);
    a.game.setEra('community'); a.game.playtimeSeconds = 321;
    a.world.clock.setHour(21.5);
    const tree = a.world.queryFeatures(a.player.position.x, a.player.position.z, 60).find((f) => f.kind === 'tree')!;
    a.world.removeFeature(tree.id);
    a.player.rig.yaw = 1.25;
    expect(await a.save.save('slot', 'manual')).toBe(true);

    const b = boot(storage, 1); // different default seed on purpose
    expect(await b.save.load('slot')).toBe(true);
    expect(b.save.lastLoadErrors).toEqual([]);
    expect(b.world.seed).toBe(777);
    expect(b.game.era).toBe('community');
    expect(b.game.playtimeSeconds).toBe(321);
    expect(b.world.clock.hour).toBeCloseTo(21.5);
    expect(b.player.position.x).toBeCloseTo(a.player.position.x, 3);
    expect(b.player.position.z).toBeCloseTo(a.player.position.z, 3);
    expect(b.player.position.y).toBeCloseTo(a.world.getHeightAt(a.player.position.x, a.player.position.z), 2);
    expect(b.player.rig.yaw).toBeCloseTo(1.25);
    b.world.loadAround(b.player.position.x, b.player.position.z, 2);
    expect(b.world.getFeature(tree.id)).toBeUndefined();
  });

  it('new game resets everything; era never regresses', async () => {
    const { save, game, world, player } = boot();
    game.setEra('metallurgy'); game.setEra('survival');
    expect(game.era).toBe('metallurgy');
    world.discoverRegion('endless_coast');
    player.teleportTo(500, 500);
    save.resetAll();
    expect(game.era).toBe('survival');
    expect(world.discoveredRegions).toEqual([]);
    expect(Math.hypot(player.position.x - world.spawnPoint.x, player.position.z - world.spawnPoint.z)).toBeLessThan(1);
  });

  it('parseSeed handles numbers, words and empty input', () => {
    expect(parseSeed('42')).toBe(42);
    expect(parseSeed('ember')).toBe(parseSeed(' ember '));
    expect(parseSeed('ember')).not.toBe(parseSeed('wake'));
    expect(Number.isInteger(parseSeed(''))).toBe(true);
  });

  it('extension points for Claude 2 and Claude 3 resolve in the module graph', async () => {
    const m = new ModuleManager(silentLogger);
    // The extension modules depend on the canonical Foundation providers.
    for (const id of ['save', 'game', 'world', 'player', 'climate']) m.add({ id, init() {} });
    for (const x of [...gameplayModules, ...civilizationModules]) m.add(x);
    expect(() => m.resolveOrder()).not.toThrow();
    expect(m.resolveOrder().map((x) => x.id)).toContain('civilization');
  });
});
