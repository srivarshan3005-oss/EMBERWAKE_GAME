/** Shared primitive types. Owned by Claude 1 (Foundation). Additive changes only. */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type RegionId =
  | 'verdant_expanse'
  | 'ironback_highlands'
  | 'silverflow_basin'
  | 'endless_coast'
  | 'sunken_plains'
  | 'mistveil_wetlands'
  | 'forgotten_reach';

export type BiomeId =
  | 'rainforest'
  | 'highland'
  | 'alpine'
  | 'fertile_valley'
  | 'riverbank'
  | 'beach'
  | 'shallows'
  | 'deep_water'
  | 'grassland'
  | 'wetland'
  | 'ruins'
  /** Additive (v0.8): arid sand and rock country inside the Sunken Plains / Endless Coast. */
  | 'desert';

export type EraId =
  | 'survival'
  | 'community'
  | 'craftsmanship'
  | 'metallurgy'
  | 'engineering'
  | 'scientific'
  | 'electrical'
  | 'industrial';

export type CommunityId = 'sylvan' | 'rivermark' | 'stoneveil' | 'greenhollow' | 'ashenfolk' | 'windward';

export type CharacterId = 'kairo' | 'mira' | 'doran' | 'sena' | 'taven';

/**
 * Kinds of procedurally placed world features. Claude 2 maps these to gatherable
 * resources, Claude 3 may add wildlife/ruin content separately. New kinds are additive.
 */
export type FeatureKind = 'tree' | 'rock' | 'bush' | 'reed' | 'ore_outcrop' | 'ruin_pillar' | 'cactus';

export type GamePhase = 'boot' | 'menu' | 'playing' | 'paused';
