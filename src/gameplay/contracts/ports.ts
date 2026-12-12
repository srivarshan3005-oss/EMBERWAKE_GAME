/**
 * PORTS: the interfaces the gameplay module REQUIRES from the foundation (Claude 1).
 *
 * Claude 1's INTERFACE_CONTRACT.md was not available when this module was written, so these are
 * PROPOSED ports. Each is deliberately minimal. Claude 1 can satisfy them with thin adapters over
 * the real world / player / event / save systems without changing this module.
 * See docs/GAMEPLAY_INTEGRATION.md.
 */
import type { BiomeId, Vec3, WaterKind } from './types';
import type { GameplayEventMap } from './events';

/** Read-only terrain/biome queries. Must be cheap (called per placement / population cell). */
export interface WorldQueryPort {
  getBiomeAt(x: number, z: number): BiomeId;
  getHeightAt(x: number, z: number): number;
  /** True when a structure may stand here (not water, not cliff, not otherwise reserved). */
  isBuildable(x: number, z: number): boolean;
  getWaterKindAt(x: number, z: number): WaterKind;
}

/** Read-only environment queries (weather, time, temperature). */
export interface EnvironmentPort {
  getAmbientTemperatureC(pos: Vec3): number;
  isRainingAt(pos: Vec3): boolean;
  /** Environmental evapotranspiration multiplier; optional for lightweight test/fallback ports. */
  getSoilMoistureDrainMultiplier?(pos: Vec3): number;
  getHourOfDay(): number;
  getDayIndex(): number;
}

/** The player's position; the player controller itself is owned by Claude 1. */
export interface PlayerPort {
  getPosition(): Vec3;
}

export type Unsubscribe = () => void;

/** Typed event bus. Claude 1's bus may carry a superset of GameplayEventMap. */
export interface EventBusPort {
  emit<K extends keyof GameplayEventMap>(type: K, payload: GameplayEventMap[K]): void;
  on<K extends keyof GameplayEventMap>(type: K, handler: (payload: GameplayEventMap[K]) => void): Unsubscribe;
}

export type EventSink = Pick<EventBusPort, 'emit'>;

/** Implemented by each module that owns persisted state; registered with the shared save system. */
export interface SaveContributor {
  readonly id: string;
  /** Bump when the serialized shape changes; deserialize receives the version that was saved. */
  readonly version: number;
  serialize(): unknown;
  deserialize(data: unknown, savedVersion: number): void;
  /** Restore the module to its fresh-world baseline when a new journey starts. */
  reset?(): void;
}

export interface SaveRegistryPort {
  register(contributor: SaveContributor): void;
}

export interface GameplayPorts {
  events: EventBusPort;
  world: WorldQueryPort;
  environment: EnvironmentPort;
  player: PlayerPort;
  saves: SaveRegistryPort;
}
