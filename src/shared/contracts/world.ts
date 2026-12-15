import type { BiomeId, FeatureKind, RegionId, Vec3 } from '../types';

/** A deterministic, procedurally placed object (tree, rock, ...). Id is stable for a given seed. */
export interface WorldFeature {
  readonly id: string;
  readonly kind: FeatureKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly rotation: number;
  readonly biome: BiomeId;
  readonly region: RegionId;
}

export interface IWorldClock {
  /** Hour of day in [0, 24). */
  readonly hour: number;
  /** Day counter, starts at 1. */
  readonly day: number;
  readonly dayLengthSeconds: number;
  /** 0 (full night) .. 1 (full day). */
  readonly daylight: number;
  readonly isNight: boolean;
  setHour(hour: number): void;
}

export interface IWorldService {
  readonly seed: number;
  /** Edge length of the square world in world units. */
  readonly size: number;
  readonly halfSize: number;
  /** Sea level (y). Terrain below this is under water. */
  readonly waterLevel: number;
  readonly spawnPoint: Readonly<Vec3>;
  readonly clock: IWorldClock;
  /** True once terrain around the focus point is generated. */
  readonly isReady: boolean;

  getHeightAt(x: number, z: number): number;
  getSlopeAt(x: number, z: number): number;
  getRegionAt(x: number, z: number): RegionId;
  getBiomeAt(x: number, z: number): BiomeId;
  isWater(x: number, z: number): boolean;

  /** Features of currently loaded chunks within `radius` of (x, z). Appends to and returns `out`. */
  queryFeatures(x: number, z: number, radius: number, out?: WorldFeature[]): WorldFeature[];
  getFeature(id: string): WorldFeature | undefined;
  /** Permanently removes a feature (e.g. a felled tree). Persisted by the world save section. */
  removeFeature(id: string): boolean;
  isFeatureRemoved(id: string): boolean;

  /** Marks a region as discovered. Returns true only the first time (persisted). */
  discoverRegion(region: RegionId): boolean;
  readonly discoveredRegions: readonly RegionId[];
}
