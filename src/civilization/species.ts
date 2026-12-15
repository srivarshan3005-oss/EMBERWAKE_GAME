import type { Season } from './seasons';
import type { RegionId, TribeId } from './tribes';

export type Diet = 'herbivore' | 'carnivore' | 'omnivore' | 'aquatic';
export interface DropDef { item: string; min: number; max: number }

export interface SpeciesDef {
  id: string; name: string; diet: Diet; rarity: 'common' | 'uncommon' | 'rare';
  /** Baseline (carrying) population per region. */
  habitat: Partial<Record<RegionId, number>>;
  health: number; damage: number; speed: number; sense: number; stamina: number;
  /** Need loss per game-day (0..100 scale). */
  hungerPerDay: number; thirstPerDay: number;
  lifespanDays: number; maturityDays: number; gestationDays: number; birthCooldownDays: number;
  litter: [number, number]; breedSeasons: Season[];
  /** Herd size (1 = solitary). */
  herd: number;
  prey: string[];
  /** Flee distance from the player (0 = never flees). */
  skittish: number;
  /** Attacks the player inside this radius (0 = never). */
  aggression: number;
  /** Stays within this radius of its birthplace (0 = free roaming). */
  territory: number;
  migration?: Partial<Record<Season, RegionId>>;
  drops: DropDef[];
  /** Hunger restored to a predator that eats one. */
  meat: number;
  /** Grazing pressure (vegetation load per day, 1 = deer-sized). */
  graze: number;
  huntable: boolean;
  sacredTo?: TribeId;
  domesticable?: { feed: string; tameRate: number; product?: { item: string; qty: number; everyDays: number } };
}

const WARM: Season[] = ['spring', 'summer'];
const ALL: Season[] = ['spring', 'summer', 'autumn'];

export const SPECIES: readonly SpeciesDef[] = [
  { id: 'dusk_deer', name: 'Dusk Deer', diet: 'herbivore', rarity: 'common', habitat: { sunken_plains: 14, verdant_expanse: 8, silverflow_basin: 8 },
    health: 40, damage: 4, speed: 6, sense: 40, stamina: 100, hungerPerDay: 100, thirstPerDay: 110, lifespanDays: 160, maturityDays: 18, gestationDays: 5, birthCooldownDays: 8,
    litter: [1, 2], breedSeasons: WARM, herd: 5, prey: [], skittish: 28, aggression: 0, territory: 0, drops: [{ item: 'meat', min: 3, max: 4 }, { item: 'hide', min: 1, max: 2 }, { item: 'bone', min: 1, max: 2 }],
    meat: 60, graze: 1, huntable: true },
  { id: 'aurochs', name: 'Plains Aurochs', diet: 'herbivore', rarity: 'common', habitat: { sunken_plains: 10, silverflow_basin: 4 },
    health: 120, damage: 14, speed: 4.5, sense: 35, stamina: 120, hungerPerDay: 90, thirstPerDay: 110, lifespanDays: 200, maturityDays: 26, gestationDays: 7, birthCooldownDays: 12,
    litter: [1, 1], breedSeasons: WARM, herd: 6, prey: [], skittish: 18, aggression: 0, territory: 0, migration: { winter: 'silverflow_basin', summer: 'sunken_plains' },
    drops: [{ item: 'meat', min: 6, max: 9 }, { item: 'hide', min: 2, max: 3 }, { item: 'bone', min: 2, max: 4 }], meat: 80, graze: 2, huntable: true },
  { id: 'ridge_goat', name: 'Ridge Goat', diet: 'herbivore', rarity: 'common', habitat: { ironback_highlands: 14, forgotten_reach: 4 },
    health: 45, damage: 6, speed: 6.5, sense: 35, stamina: 110, hungerPerDay: 85, thirstPerDay: 90, lifespanDays: 150, maturityDays: 16, gestationDays: 5, birthCooldownDays: 8,
    litter: [1, 2], breedSeasons: WARM, herd: 4, prey: [], skittish: 22, aggression: 0, territory: 0, drops: [{ item: 'meat', min: 3, max: 4 }, { item: 'hide', min: 1, max: 2 }, { item: 'bone', min: 1, max: 2 }], meat: 55, graze: 0.8, huntable: true },
  { id: 'marsh_hare', name: 'Marsh Hare', diet: 'herbivore', rarity: 'common', habitat: { mistveil_wetlands: 14, verdant_expanse: 8, sunken_plains: 8, ironback_highlands: 6, forgotten_reach: 4 },
    health: 10, damage: 1, speed: 7, sense: 25, stamina: 80, hungerPerDay: 80, thirstPerDay: 90, lifespanDays: 60, maturityDays: 6, gestationDays: 3, birthCooldownDays: 4,
    litter: [2, 3], breedSeasons: ALL, herd: 1, prey: [], skittish: 15, aggression: 0, territory: 0, drops: [{ item: 'meat', min: 1, max: 1 }, { item: 'hide', min: 0, max: 1 }], meat: 30, graze: 0.2, huntable: true },
  { id: 'wild_sheep', name: 'Mist Sheep', diet: 'herbivore', rarity: 'uncommon', habitat: { sunken_plains: 8, silverflow_basin: 4 },
    health: 35, damage: 3, speed: 4, sense: 30, stamina: 90, hungerPerDay: 80, thirstPerDay: 90, lifespanDays: 140, maturityDays: 14, gestationDays: 5, birthCooldownDays: 8,
    litter: [1, 2], breedSeasons: WARM, herd: 6, prey: [], skittish: 16, aggression: 0, territory: 0,
    drops: [{ item: 'meat', min: 2, max: 3 }, { item: 'wool', min: 1, max: 2 }, { item: 'hide', min: 1, max: 1 }], meat: 50, graze: 0.8, huntable: true,
    domesticable: { feed: 'food', tameRate: 18, product: { item: 'wool', qty: 2, everyDays: 6 } } },
  { id: 'jungle_fowl', name: 'Jungle Fowl', diet: 'herbivore', rarity: 'common', habitat: { verdant_expanse: 12, mistveil_wetlands: 6 },
    health: 8, damage: 1, speed: 4, sense: 22, stamina: 70, hungerPerDay: 70, thirstPerDay: 80, lifespanDays: 70, maturityDays: 6, gestationDays: 2, birthCooldownDays: 3,
    litter: [2, 4], breedSeasons: ALL, herd: 4, prey: [], skittish: 12, aggression: 0, territory: 0,
    drops: [{ item: 'meat', min: 1, max: 1 }, { item: 'feathers', min: 1, max: 3 }], meat: 25, graze: 0.15, huntable: true,
    domesticable: { feed: 'food', tameRate: 25, product: { item: 'eggs', qty: 3, everyDays: 3 } } },
  { id: 'silver_stag', name: 'Silver Stag', diet: 'herbivore', rarity: 'rare', habitat: { sunken_plains: 3, verdant_expanse: 3 }, sacredTo: 'sylvan',
    health: 70, damage: 9, speed: 7.5, sense: 55, stamina: 140, hungerPerDay: 90, thirstPerDay: 100, lifespanDays: 220, maturityDays: 26, gestationDays: 7, birthCooldownDays: 16,
    litter: [1, 1], breedSeasons: WARM, herd: 2, prey: [], skittish: 40, aggression: 0, territory: 0,
    drops: [{ item: 'meat', min: 4, max: 5 }, { item: 'hide', min: 2, max: 2 }, { item: 'bone', min: 2, max: 3 }], meat: 70, graze: 1.2, huntable: false },
  { id: 'ash_wolf', name: 'Ash Wolf', diet: 'carnivore', rarity: 'common', habitat: { sunken_plains: 3, ironback_highlands: 3, forgotten_reach: 3 },
    health: 55, damage: 12, speed: 6.6, sense: 55, stamina: 90, hungerPerDay: 30, thirstPerDay: 80, lifespanDays: 140, maturityDays: 16, gestationDays: 6, birthCooldownDays: 14,
    litter: [1, 3], breedSeasons: WARM, herd: 3, prey: ['dusk_deer', 'ridge_goat', 'marsh_hare', 'wild_sheep'], skittish: 18, aggression: 18, territory: 0,
    drops: [{ item: 'hide', min: 1, max: 2 }, { item: 'bone', min: 1, max: 1 }], meat: 70, graze: 0, huntable: false },
  { id: 'stripe_cat', name: 'Stripe Cat', diet: 'carnivore', rarity: 'uncommon', habitat: { verdant_expanse: 3, mistveil_wetlands: 2 },
    health: 70, damage: 18, speed: 7.2, sense: 50, stamina: 70, hungerPerDay: 28, thirstPerDay: 80, lifespanDays: 130, maturityDays: 16, gestationDays: 6, birthCooldownDays: 16,
    litter: [1, 2], breedSeasons: WARM, herd: 1, prey: ['dusk_deer', 'marsh_hare', 'jungle_fowl'], skittish: 0, aggression: 16, territory: 90,
    drops: [{ item: 'hide', min: 1, max: 2 }, { item: 'bone', min: 1, max: 1 }], meat: 70, graze: 0, huntable: false },
  { id: 'tuskboar', name: 'Tuskboar', diet: 'omnivore', rarity: 'common', habitat: { verdant_expanse: 8, mistveil_wetlands: 6 },
    health: 80, damage: 15, speed: 4.8, sense: 28, stamina: 100, hungerPerDay: 80, thirstPerDay: 100, lifespanDays: 150, maturityDays: 14, gestationDays: 5, birthCooldownDays: 8,
    litter: [2, 4], breedSeasons: ALL, herd: 4, prey: ['marsh_hare'], skittish: 0, aggression: 12, territory: 0,
    drops: [{ item: 'meat', min: 4, max: 6 }, { item: 'hide', min: 1, max: 2 }, { item: 'bone', min: 1, max: 2 }], meat: 60, graze: 0.7, huntable: true,
    domesticable: { feed: 'food', tameRate: 12 } },
  { id: 'ember_bear', name: 'Ember Bear', diet: 'omnivore', rarity: 'rare', habitat: { ironback_highlands: 3, forgotten_reach: 3 }, sacredTo: 'ashenfolk',
    health: 220, damage: 24, speed: 5, sense: 45, stamina: 100, hungerPerDay: 40, thirstPerDay: 70, lifespanDays: 260, maturityDays: 30, gestationDays: 9, birthCooldownDays: 30,
    litter: [1, 2], breedSeasons: WARM, herd: 1, prey: ['ridge_goat', 'marsh_hare'], skittish: 0, aggression: 25, territory: 110,
    drops: [{ item: 'meat', min: 8, max: 10 }, { item: 'hide', min: 3, max: 4 }, { item: 'bone', min: 3, max: 4 }], meat: 90, graze: 0.8, huntable: false },
  { id: 'river_carp', name: 'River Carp', diet: 'aquatic', rarity: 'common', habitat: { silverflow_basin: 12, sunken_plains: 6, verdant_expanse: 4 },
    health: 6, damage: 0, speed: 2.5, sense: 10, stamina: 100, hungerPerDay: 50, thirstPerDay: 0, lifespanDays: 80, maturityDays: 8, gestationDays: 2, birthCooldownDays: 4,
    litter: [3, 5], breedSeasons: WARM, herd: 5, prey: [], skittish: 0, aggression: 0, territory: 0, drops: [{ item: 'fish', min: 1, max: 2 }], meat: 30, graze: 0, huntable: true },
  { id: 'sea_tunny', name: 'Sea Tunny', diet: 'aquatic', rarity: 'uncommon', habitat: { endless_coast: 14 },
    health: 30, damage: 0, speed: 4, sense: 10, stamina: 100, hungerPerDay: 50, thirstPerDay: 0, lifespanDays: 120, maturityDays: 12, gestationDays: 3, birthCooldownDays: 6,
    litter: [3, 5], breedSeasons: ALL, herd: 6, prey: [], skittish: 0, aggression: 0, territory: 0, drops: [{ item: 'fish', min: 3, max: 5 }, { item: 'bone', min: 0, max: 1 }], meat: 40, graze: 0, huntable: true },
  { id: 'glass_eel', name: 'Glass Eel', diet: 'aquatic', rarity: 'rare', habitat: { mistveil_wetlands: 3 }, sacredTo: 'greenhollow',
    health: 12, damage: 0, speed: 3, sense: 10, stamina: 100, hungerPerDay: 40, thirstPerDay: 0, lifespanDays: 180, maturityDays: 20, gestationDays: 4, birthCooldownDays: 20,
    litter: [1, 2], breedSeasons: WARM, herd: 1, prey: [], skittish: 0, aggression: 0, territory: 0, drops: [{ item: 'fish', min: 1, max: 1 }], meat: 30, graze: 0, huntable: false },
];

export const SPECIES_BY_ID: ReadonlyMap<string, SpeciesDef> = new Map(SPECIES.map((s) => [s.id, s]));
export const totalBaseline = (s: SpeciesDef): number => Object.values(s.habitat).reduce((a, b) => a + b, 0);
