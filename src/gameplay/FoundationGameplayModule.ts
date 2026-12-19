import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import type { GameplayEventMap } from './contracts/events';
import type { GameplayPorts, SaveContributor } from './contracts/ports';
import type { BiomeId, Vec3, WaterKind } from './contracts/types';
import { createGameplay } from './GameplayModule';
import { Tokens } from '@/shared/tokens';
import { createToken } from '@/core/ServiceRegistry';
import type { GameplayApi } from './GameplayModule';
import { ClimateServiceToken } from '@/world/ClimateModule';

/**
 * Co-op hook: lets the session host run a gameplay operation "as" another player. Position-dependent rules
 * (crafting stations, build reach) then evaluate against that player's replicated position instead of the host's.
 */
export interface GameplayActorService {
  run<T>(position: Vec3, fn: () => T): T;
  /** Position of the remote player on whose behalf the host is currently acting, or null for the local player. Additive (Team 4). */
  current(): Vec3 | null;
}
export const GameplayActorToken = createToken<GameplayActorService>('GameplayActor');

export const GameplayApiToken = createToken<GameplayApi>('GameplayApi');

declare module '@/shared/events' {
  // Declaration merging is required to add this module's events to the shared event bus.
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface GameEvents extends GameplayEventMap {}
}

export class FoundationGameplayModule implements GameModule {
  readonly id = 'gameplay';
  readonly dependsOn = ['world', 'player', 'save', 'game', 'climate'] as const;
  private api: ReturnType<typeof createGameplay> | null = null;
  private offs: Array<() => void> = [];

  init(ctx: GameContext): void {
    const world = ctx.services.get(Tokens.World);
    const player = ctx.services.get(Tokens.Player);
    const saves = ctx.services.get(Tokens.Save);
    const climate = ctx.services.get(ClimateServiceToken);
    const biomeOf = (x: number, z: number): BiomeId => world.getRegionAt(x, z) as BiomeId;
    const waterOf = (x: number, z: number): WaterKind => {
      if (!world.isWater(x, z)) return 'none';
      return world.getBiomeAt(x, z) === 'beach' || world.getBiomeAt(x, z) === 'shallows' ? 'salt' : 'fresh';
    };
    const eventPort = {
      emit: <K extends keyof GameplayEventMap>(type: K, payload: GameplayEventMap[K]) => (ctx.events as unknown as { emit: (event: K, data: GameplayEventMap[K]) => void }).emit(type, payload),
      on: <K extends keyof GameplayEventMap>(type: K, handler: (payload: GameplayEventMap[K]) => void) =>
        ctx.events.on(type, handler),
    };
    const savePort = {
      register: (c: SaveContributor) => {
        const saveable: Saveable = {
          saveId: c.id, saveVersion: c.version,
          serialize: () => c.serialize(),
          deserialize: (data, version) => c.deserialize(data, version),
          ...(c.reset ? { reset: () => c.reset?.() } : {}),
        };
        saves.register(saveable);
      },
    };
    const worldPort = {
      getBiomeAt: biomeOf,
      getHeightAt: (x: number, z: number) => world.getHeightAt(x, z),
      isBuildable: (x: number, z: number) => !world.isWater(x, z) && world.getSlopeAt(x, z) <= 1.2,
      getWaterKindAt: waterOf,
    };
    const environment = {
      getAmbientTemperatureC: (pos: Vec3) => climate.getAt(pos).temperatureC,
      isRainingAt: (pos: Vec3) => climate.getAt(pos).isRaining,
      getSoilMoistureDrainMultiplier: (pos: Vec3) => climate.soilMoistureDrainMultiplier(pos),
      getHourOfDay: () => world.clock.hour,
      getDayIndex: () => world.clock.day,
    };
    let actorOverride: Vec3 | null = null;
    ctx.services.register(GameplayActorToken, {
      run: <T>(position: Vec3, fn: () => T): T => {
        const previous = actorOverride;
        actorOverride = { x: position.x, y: position.y, z: position.z };
        try { return fn(); } finally { actorOverride = previous; }
      },
      current: () => (actorOverride ? { ...actorOverride } : null),
    });
    const ports: GameplayPorts = {
      events: eventPort,
      world: worldPort,
      environment,
      player: { getPosition: () => (actorOverride ? { ...actorOverride } : { ...player.position }) },
      saves: savePort,
    };
    const api = createGameplay(ports, { seed: world.seed });
    this.api = api;
    // Resource-node lifecycle follows the Foundation's streamed terrain chunks.
    this.offs.push(ctx.events.on('world:chunkLoaded', ({ cx, cz }) => {
      const size = 64;
      this.api?.resources.populateArea({ minX: cx * size, minZ: cz * size, maxX: (cx + 1) * size, maxZ: (cz + 1) * size });
    }));
    this.offs.push(ctx.events.on('world:chunkUnloaded', ({ cx, cz }) => {
      const size = 64;
      this.api?.resources.unloadArea({ minX: cx * size, minZ: cz * size, maxX: (cx + 1) * size, maxZ: (cz + 1) * size });
    }));
    this.offs.push(ctx.events.on('world:seedChanged', ({ seed }) => this.api?.reseedWorld(seed)));
    // Death used to be terminal (nothing revived the vitals). The game flow now asks for a respawn explicitly.
    this.offs.push(ctx.events.on('player:respawnRequested', () => this.api?.vitals.respawn()));
    // Expose a stable runtime reference for later UI modules without creating a second system.
    ctx.services.register(GameplayApiToken, api);
  }

  fixedUpdate(dt: number): void {
    this.api?.update(dt);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.api?.dispose();
    this.api = null;
  }
}
