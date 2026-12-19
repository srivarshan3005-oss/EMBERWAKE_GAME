import type { Vec3 } from '../types';

/**
 * Walkability / pathfinding contract (owned by Claude 1). NPC, companion, wildlife and AI code should use this
 * instead of writing their own terrain probing. All queries are deterministic and allocation-light.
 */
export interface NavOptions {
  /** Grid cell size in world units (default 2). Smaller = finer paths, more expensive. */
  cell?: number;
  /** Largest ground slope (rise/run) an agent can climb (default 1.0; the player motor allows 1.2). */
  maxSlope?: number;
  /** Largest instant height change between neighbouring cells (default 0.45 = player step height). */
  stepHeight?: number;
  /** Extra clearance from solid features, in world units (default 0.35 = player radius). */
  agentRadius?: number;
  /** Allow wading through water up to this depth (default 0.8). 0 forbids water entirely. */
  wadeDepth?: number;
  /** Search budget: maximum expanded cells (default 6000). */
  maxNodes?: number;
  /** Remove redundant waypoints with line-of-sight smoothing (default true). */
  smooth?: boolean;
}

export interface NavPathResult {
  /** True when the path reaches the (nearest walkable cell to the) destination. */
  readonly found: boolean;
  /** True when the budget ran out: `path` leads to the closest reachable cell instead. */
  readonly partial: boolean;
  /** Waypoints from start to end, ground-snapped (y = terrain height). Empty when nothing is reachable. */
  readonly path: readonly Vec3[];
  /** Total path length in world units. */
  readonly length: number;
  /** Cells expanded by the search (cost indicator). */
  readonly expanded: number;
}

export interface TerrainRayHit {
  readonly hit: boolean;
  readonly point: Vec3;
  readonly distance: number;
}

export interface INavigationService {
  /** Can an agent stand at (x, z)? Considers water depth, slope and solid features of loaded chunks. */
  isWalkable(x: number, z: number, options?: NavOptions): boolean;
  /** Closest walkable ground to (x, z) within `radius`, or null. */
  nearestWalkable(x: number, z: number, radius?: number, options?: NavOptions): Vec3 | null;
  /** A* over the terrain grid with step/slope/water/feature rules and optional smoothing. */
  findPath(from: { x: number; z: number }, to: { x: number; z: number }, options?: NavOptions): NavPathResult;
  /** True when a straight walk from A to B never leaves walkable ground. */
  lineOfSight(from: { x: number; z: number }, to: { x: number; z: number }, options?: NavOptions): boolean;
  /** Marches a ray against the terrain height surface (ground + walkable structures). */
  raycastTerrain(origin: Vec3, direction: Vec3, maxDistance: number, step?: number): TerrainRayHit;
}
