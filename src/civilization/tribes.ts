import type { Bundle } from './goods';
import type { Vec3 } from './types';

export const TRIBE_IDS = ['sylvan', 'rivermark', 'stoneveil', 'greenhollow', 'ashenfolk', 'windward'] as const;
export type TribeId = (typeof TRIBE_IDS)[number];
export type RegionId = 'verdant_expanse' | 'ironback_highlands' | 'silverflow_basin' | 'endless_coast' | 'sunken_plains' | 'mistveil_wetlands' | 'forgotten_reach';
export type Temperament = 'welcoming' | 'mercantile' | 'proud' | 'wary' | 'martial';

export interface TribeDef {
  id: TribeId;
  name: string;
  region: RegionId;
  temperament: Temperament;
  leader: string;
  /** Default site, relative to a settlement at the origin. Override via config.tribeSites. */
  home: Vec3;
  population: number;
  era: number;
  /** Units per day at the tribe's starting population. Food use is derived from population. */
  production: Bundle;
  consumption: Bundle;
  /** Extra production unlocked when the tribe reaches `era`. */
  eraProduction: Array<{ era: number; good: string; rate: number }>;
  stock: Bundle;
}

export const FOOD_PER_PERSON_PER_DAY = 0.45;

export const TRIBE_DEFS: readonly TribeDef[] = [
  { id: 'sylvan', name: 'Sylvan', region: 'verdant_expanse', temperament: 'welcoming', leader: 'Elder Oruna', home: { x: 260, y: 0, z: -180 }, population: 22, era: 1,
    production: { food: 18, fiber: 6, herbs: 4, hide: 2 }, consumption: { wood: 3, stone: 2, salt: 0.5 }, eraProduction: [{ era: 3, good: 'cloth', rate: 1 }],
    stock: { food: 60, fiber: 25, herbs: 15, hide: 8, wood: 20, stone: 12, salt: 6 } },
  { id: 'rivermark', name: 'Rivermark', region: 'silverflow_basin', temperament: 'mercantile', leader: 'Reeve Callum Vash', home: { x: -300, y: 0, z: 120 }, population: 28, era: 2,
    production: { food: 26, clay: 8, pottery: 2, fiber: 3 }, consumption: { wood: 5, stone: 2, hide: 1, salt: 1 }, eraProduction: [{ era: 3, good: 'tools', rate: 1.5 }],
    stock: { food: 80, clay: 25, pottery: 8, fiber: 10, wood: 25, stone: 12, hide: 5, salt: 8 } },
  { id: 'stoneveil', name: 'Stoneveil', region: 'ironback_highlands', temperament: 'proud', leader: 'Warden Isha Brannoch', home: { x: 40, y: 0, z: 380 }, population: 18, era: 2,
    production: { stone: 12, ore: 5, tools: 1 }, consumption: { wood: 3, fiber: 2, hide: 1 }, eraProduction: [{ era: 4, good: 'iron_ingot', rate: 2 }],
    stock: { food: 45, stone: 40, ore: 18, tools: 4, wood: 15, fiber: 8, hide: 4 } },
  { id: 'greenhollow', name: 'Greenhollow', region: 'mistveil_wetlands', temperament: 'wary', leader: 'Herbwife Tessaly', home: { x: -180, y: 0, z: -320 }, population: 16, era: 2,
    production: { herbs: 8, medicine: 1.5, fiber: 5, food: 9 }, consumption: { stone: 2, salt: 1, clay: 1, wood: 2 }, eraProduction: [],
    stock: { food: 40, herbs: 25, medicine: 4, fiber: 15, stone: 10, salt: 5, clay: 6, wood: 12 } },
  { id: 'ashenfolk', name: 'Ashenfolk', region: 'forgotten_reach', temperament: 'martial', leader: 'Cinder-Captain Vorn', home: { x: 420, y: 0, z: 260 }, population: 14, era: 3,
    production: { ore: 4, hide: 4, wood: 6, food: 3 }, consumption: { fiber: 2, herbs: 1, salt: 0.5 }, eraProduction: [{ era: 4, good: 'iron_ingot', rate: 1 }],
    stock: { food: 40, ore: 14, hide: 12, wood: 25, fiber: 6, herbs: 4, salt: 3 } },
  { id: 'windward', name: 'Windward', region: 'endless_coast', temperament: 'mercantile', leader: 'Navigator Pell Auric', home: { x: -420, y: 0, z: -40 }, population: 20, era: 2,
    production: { salt: 6, food: 16, cloth: 1.5 }, consumption: { stone: 3, wood: 3, clay: 1, fiber: 2 }, eraProduction: [{ era: 3, good: 'pottery', rate: 1 }],
    stock: { food: 55, salt: 22, cloth: 5, stone: 10, wood: 14, clay: 5, fiber: 6 } },
];

/** Starting tribe↔tribe affinities (original lore). */
export const LORE_BONDS: ReadonlyArray<[TribeId, TribeId, number]> = [
  ['sylvan', 'greenhollow', 35], ['rivermark', 'windward', 40], ['rivermark', 'sylvan', 15],
  ['stoneveil', 'ashenfolk', -40], ['sylvan', 'ashenfolk', -15], ['stoneveil', 'rivermark', 10],
];

export const tribeNode = (id: TribeId | string): string => `tribe:${id}`;

export interface TribeState {
  id: TribeId;
  population: number;
  era: number;
  development: number;
  stock: Bundle;
  /** Goods promised to in-flight player orders. */
  reserved: Bundle;
  productionMod: number;
  famineDays: number;
  tradeValueToday: number;
}
