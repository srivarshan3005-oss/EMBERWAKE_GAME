export type IslandBiome = 'tropical' | 'volcanic' | 'temperate' | 'mangrove' | 'arid' | 'alpine';
export type SeaWeather = 'calm' | 'breeze' | 'rain' | 'storm' | 'fog';
export type CrewRole = 'navigator' | 'sailor' | 'carpenter' | 'cook' | 'lookout';
export type ShipPart = 'hull' | 'mast' | 'sail' | 'rudder';

export interface BiomeDefinition {
  id: IslandBiome;
  label: string;
  resources: readonly string[];
  hazard: number;
  discoveryWeight: number;
}

export const ISLAND_BIOMES: readonly BiomeDefinition[] = [
  { id: 'tropical', label: 'Sunleaf Atoll', resources: ['hardwood', 'plant_fiber', 'fruit', 'resin'], hazard: 0.2, discoveryWeight: 24 },
  { id: 'volcanic', label: 'Cinder Crown', resources: ['obsidian', 'sulfur', 'copper_ore', 'basalt'], hazard: 0.72, discoveryWeight: 12 },
  { id: 'temperate', label: 'Mosswind Isle', resources: ['hardwood', 'berries', 'clay', 'wild_flax'], hazard: 0.24, discoveryWeight: 22 },
  { id: 'mangrove', label: 'Stillwater Reach', resources: ['reed', 'medicinal_herbs', 'resin', 'fish'], hazard: 0.48, discoveryWeight: 15 },
  { id: 'arid', label: 'Amber Dune', resources: ['silica_sand', 'salt', 'copper_ore', 'cactus_fiber'], hazard: 0.43, discoveryWeight: 15 },
  { id: 'alpine', label: 'Cloudbreak Isle', resources: ['stone', 'iron_ore', 'hardwood', 'medicinal_herbs'], hazard: 0.58, discoveryWeight: 12 },
];

export const WEATHER_DEFINITIONS: Readonly<Record<SeaWeather, { speed: number; damage: number; risk: number }>> = {
  calm: { speed: 1.15, damage: 0, risk: 0.02 },
  breeze: { speed: 1, damage: 0, risk: 0.04 },
  rain: { speed: 0.82, damage: 0, risk: 0.09 },
  storm: { speed: 0.55, damage: 2, risk: 0.24 },
  fog: { speed: 0.72, damage: 0, risk: 0.14 },
};

export const SHIP_PARTS: Readonly<Record<ShipPart, { label: string; maxDurability: number; materials: Readonly<Record<string, number>> }>> = {
  hull: { label: 'Hull', maxDurability: 100, materials: { hardwood: 30, resin: 8 } },
  mast: { label: 'Mast', maxDurability: 65, materials: { hardwood: 12, plant_fiber: 4 } },
  sail: { label: 'Sail', maxDurability: 55, materials: { plant_fiber: 20 } },
  rudder: { label: 'Rudder', maxDurability: 60, materials: { hardwood: 8, resin: 2 } },
};
