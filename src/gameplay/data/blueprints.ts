import type { EraId, StackSpec, StationId } from '../contracts/types';
import { EXT_BLUEPRINT_DEFS } from './ext/blueprintsExt';

export interface BlueprintProvides {
  stations?: readonly StationId[];
  storageSlots?: number;
  housing?: number;
  comfort?: number;
  defense?: number;
  /** Seconds of fuel the structure can hold; fuelled structures only work while lit. */
  fuelCapacity?: number;
  warmth?: { radius: number; bonusC: number };
  shelterRadius?: number;
  /** Plots within this radius lose moisture more slowly. */
  irrigationRadius?: number;
  /** Players within this radius can refill water skins. */
  waterSourceRadius?: number;
  /** Electrical / mechanical power participation (see src/science/power.ts). */
  power?: PowerSpec;
  /** Automated production host: runs recipes of the stations it provides from the settlement stockpile. `speed` scales cycle time. */
  machine?: { speed: number };
  /** Passive producer: yields goods into the settlement stockpile without a recipe. */
  passive?: PassiveSpec;
  /** Long-range communication: reveals dormant sleepers and survey sites within this radius. */
  commRadius?: number;
  /** Clinical quality of a medical structure (revival odds and healing). */
  clinic?: { quality: number };
}

export interface PowerSpec {
  /** Consumption in kW while operating (0/undefined = none). */
  use?: number;
  /** Generation capability. */
  output?: { source: 'fuel' | 'water' | 'wind' | 'solar'; kw: number };
  /** Battery capacity in kW·s of stored charge. */
  storage?: number;
  /** Wire reach in metres to the next grid element (pylons reach farther). */
  link?: number;
}

export interface PassiveSpec {
  itemId: string;
  amount: number;
  /** Seconds per production cycle. */
  every: number;
  /** Needs fresh water nearby, or fertile (non-water) ground. */
  needs?: 'water' | 'land';
}

export interface BlueprintDef {
  id: string;
  name: string;
  era: EraId;
  footprint: { w: number; d: number };
  cost: readonly StackSpec[];
  /** Work units required (1 per player action; villagers add their own skill-scaled amount). */
  buildWork: number;
  maxHp: number;
  provides: BlueprintProvides;
  requiredTech?: string;
  /** Blueprint this structure can be upgraded to in place (see ConstructionSystem.upgrade). */
  upgradesTo?: string;
}

const c = (...pairs: [string, number][]): StackSpec[] => pairs.map(([itemId, count]) => ({ itemId, count }));

const BASE_BLUEPRINT_DEFS: readonly BlueprintDef[] = [
  { id: 'campfire', name: 'Campfire', era: 'survival', footprint: { w: 1.2, d: 1.2 }, cost: c(['wood', 3], ['stone', 3]), buildWork: 3, maxHp: 20,
    provides: { stations: ['campfire'], fuelCapacity: 1800, warmth: { radius: 6, bonusC: 10 }, comfort: 1 } },
  { id: 'lean_to', upgradesTo: 'thatch_hut', name: 'Lean-to Shelter', era: 'survival', footprint: { w: 3, d: 2.5 }, cost: c(['wood', 6], ['plant_fiber', 6]), buildWork: 8, maxHp: 60,
    provides: { housing: 1, shelterRadius: 2.5, warmth: { radius: 2.5, bonusC: 3 }, comfort: 1 } },
  { id: 'storage_chest', upgradesTo: 'storehouse', name: 'Storage Chest', era: 'survival', footprint: { w: 1, d: 1 }, cost: c(['wood', 6], ['rope', 1]), buildWork: 4, maxHp: 50,
    provides: { storageSlots: 20 }, requiredTech: 'communal_hearth' },
  { id: 'farm_plot', name: 'Farm Plot', era: 'community', footprint: { w: 2, d: 2 }, cost: c(['wood', 2], ['plant_fiber', 2]), buildWork: 4, maxHp: 30,
    provides: {}, requiredTech: 'agriculture' },
  { id: 'thatch_hut', upgradesTo: 'wooden_house', name: 'Thatch Hut', era: 'community', footprint: { w: 3.5, d: 3.5 }, cost: c(['wood', 8], ['plant_fiber', 10], ['rope', 2]), buildWork: 20, maxHp: 120,
    provides: { housing: 2, shelterRadius: 3, warmth: { radius: 3, bonusC: 6 }, comfort: 2 }, requiredTech: 'shelter_building' },
  { id: 'drying_rack', name: 'Drying Rack', era: 'community', footprint: { w: 1.5, d: 1 }, cost: c(['wood', 4], ['rope', 2]), buildWork: 5, maxHp: 30,
    provides: { stations: ['drying_rack'] }, requiredTech: 'food_preservation' },
  { id: 'research_table', name: 'Research Table', era: 'community', footprint: { w: 1.5, d: 1 }, cost: c(['wood', 6], ['stone', 2], ['rope', 2]), buildWork: 8, maxHp: 40,
    provides: { stations: ['research_table'] }, requiredTech: 'record_keeping' },
  { id: 'workbench', name: 'Workbench', era: 'craftsmanship', footprint: { w: 2, d: 1 }, cost: c(['wood', 8], ['stone', 3], ['rope', 2]), buildWork: 10, maxHp: 60,
    provides: { stations: ['workbench'] }, requiredTech: 'village_charter' },
  { id: 'wooden_house', name: 'Wooden House', era: 'craftsmanship', footprint: { w: 4, d: 4 }, cost: c(['planks', 12], ['rope', 4], ['stone', 4]), buildWork: 40, maxHp: 250,
    provides: { housing: 4, shelterRadius: 3.5, warmth: { radius: 3.5, bonusC: 8 }, comfort: 4 }, requiredTech: 'woodworking' },
  { id: 'kiln', name: 'Kiln', era: 'craftsmanship', footprint: { w: 2, d: 2 }, cost: c(['stone', 12], ['clay', 8]), buildWork: 16, maxHp: 100,
    provides: { machine: { speed: 1 }, stations: ['kiln'], fuelCapacity: 2400, warmth: { radius: 4, bonusC: 6 } }, requiredTech: 'pottery' },
  { id: 'storehouse', name: 'Storehouse', era: 'craftsmanship', footprint: { w: 3, d: 3 }, cost: c(['planks', 10], ['rope', 3]), buildWork: 24, maxHp: 150,
    provides: { storageSlots: 48 }, requiredTech: 'craft_guild' },
  { id: 'furnace', name: 'Furnace', era: 'metallurgy', footprint: { w: 2, d: 2 }, cost: c(['stone', 14], ['fired_brick', 8], ['clay', 4]), buildWork: 24, maxHp: 150,
    provides: { machine: { speed: 1 }, stations: ['furnace'], fuelCapacity: 3000, warmth: { radius: 4, bonusC: 8 } }, requiredTech: 'smelting' },
  { id: 'forge', name: 'Forge', era: 'metallurgy', footprint: { w: 2, d: 2 }, cost: c(['stone', 10], ['fired_brick', 6], ['planks', 4]), buildWork: 24, maxHp: 150,
    provides: { machine: { speed: 1 }, stations: ['forge'], fuelCapacity: 3000, warmth: { radius: 4, bonusC: 8 } }, requiredTech: 'iron_working' },
  { id: 'watchtower', name: 'Watchtower', era: 'engineering', footprint: { w: 2.5, d: 2.5 }, cost: c(['planks', 14], ['nails', 20], ['stone', 6]), buildWork: 40, maxHp: 300,
    provides: { defense: 10 }, requiredTech: 'structural_engineering' },
  { id: 'well', name: 'Well', era: 'engineering', footprint: { w: 2, d: 2 }, cost: c(['stone', 20], ['rope', 2], ['planks', 4]), buildWork: 20, maxHp: 200,
    provides: { waterSourceRadius: 4, comfort: 1 }, requiredTech: 'structural_engineering' },
  { id: 'irrigation_channel', name: 'Irrigation Channel', era: 'engineering', footprint: { w: 4, d: 1 }, cost: c(['stone', 10], ['planks', 4]), buildWork: 20, maxHp: 100,
    provides: { irrigationRadius: 8 }, requiredTech: 'irrigation' },
  { id: 'laboratory', name: 'Laboratory', era: 'scientific', footprint: { w: 3, d: 3 }, cost: c(['planks', 8], ['glass', 4], ['gear', 2], ['stone', 6]), buildWork: 40, maxHp: 200,
    provides: { stations: ['laboratory'], comfort: 2 }, requiredTech: 'scientific_method' },

  // Frontier expansion: 20 buildable settlement structures.
  { id: 'stone_wall', name: 'Stone Rampart', era: 'engineering', footprint: { w: 5, d: 1 }, cost: c(['stone', 18], ['cement', 4]), buildWork: 22, maxHp: 340,
    provides: { defense: 12 }, requiredTech: 'fortification' },
  { id: 'fortified_gate', name: 'Fortified Gatehouse', era: 'engineering', footprint: { w: 3, d: 2 }, cost: c(['planks', 8], ['stone', 10], ['nails', 12]), buildWork: 30, maxHp: 280,
    provides: { defense: 16 }, requiredTech: 'fortification' },
  { id: 'spike_trap', name: 'Retractable Spike Trap', era: 'engineering', footprint: { w: 2.2, d: 2.2 }, cost: c(['planks', 4], ['iron_ingot', 2], ['nails', 8]), buildWork: 14, maxHp: 90,
    provides: { defense: 8 }, requiredTech: 'fortification' },
  { id: 'bridge_crossing', name: 'Timber-and-Stone Bridge', era: 'engineering', footprint: { w: 6, d: 2 }, cost: c(['planks', 12], ['rope', 4], ['stone', 10]), buildWork: 36, maxHp: 240,
    provides: { comfort: 2 }, requiredTech: 'bridge_engineering' },
  { id: 'granary', name: 'Community Granary', era: 'engineering', footprint: { w: 4, d: 4 }, cost: c(['planks', 14], ['fired_brick', 8], ['rope', 4]), buildWork: 36, maxHp: 240,
    provides: { storageSlots: 72, comfort: 2 }, requiredTech: 'food_logistics' },
  { id: 'market_hall', name: 'Six-Road Market Hall', era: 'engineering', footprint: { w: 5, d: 4 }, cost: c(['planks', 18], ['fired_brick', 10], ['linen_cloth', 4]), buildWork: 44, maxHp: 300,
    provides: { comfort: 8, storageSlots: 16 }, requiredTech: 'commerce' },
  { id: 'greenhouse', name: 'Glasshouse Conservatory', era: 'scientific', footprint: { w: 5, d: 4 }, cost: c(['planks', 10], ['glass', 12], ['iron_ingot', 4]), buildWork: 48, maxHp: 220,
    provides: { housing: 1, irrigationRadius: 12, comfort: 4 }, requiredTech: 'horticulture' },
  { id: 'smokehouse', name: 'Smokehouse', era: 'scientific', footprint: { w: 3, d: 3 }, cost: c(['stone', 12], ['planks', 8], ['iron_ingot', 2]), buildWork: 28, maxHp: 180,
    provides: { comfort: 2, storageSlots: 12 }, requiredTech: 'food_science' },
  { id: 'field_hospital', name: 'Field Hospital', era: 'scientific', footprint: { w: 5, d: 4 }, cost: c(['planks', 14], ['linen_cloth', 10], ['glass', 6]), buildWork: 48, maxHp: 220,
    provides: { housing: 2, comfort: 8, storageSlots: 20 }, requiredTech: 'public_health' },
  { id: 'watermill', name: 'River Watermill', era: 'electrical', footprint: { w: 4, d: 4 }, cost: c(['planks', 16], ['gearbox', 1], ['stone', 12]), buildWork: 50, maxHp: 280,
    provides: { power: { output: { source: 'water', kw: 14 }, link: 16 }, storageSlots: 24, comfort: 3 }, requiredTech: 'hydropower' },
  { id: 'windmill', name: 'Windmill', era: 'electrical', footprint: { w: 4, d: 4 }, cost: c(['planks', 18], ['linen_cloth', 6], ['gearbox', 1]), buildWork: 52, maxHp: 250,
    provides: { power: { output: { source: 'wind', kw: 8 }, link: 16 }, storageSlots: 20, comfort: 3 }, requiredTech: 'mechanical_drive' },
  { id: 'generator_shed', name: 'Generator Shed', era: 'electrical', footprint: { w: 4, d: 4 }, cost: c(['stone', 12], ['planks', 12], ['copper_wire', 8], ['gear', 4]), buildWork: 56, maxHp: 300,
    provides: { power: { output: { source: 'fuel', kw: 20 }, link: 16 }, fuelCapacity: 4200, defense: 4, comfort: 3 }, requiredTech: 'electrical_grid' },
  { id: 'power_pylon', name: 'Power Distribution Pylon', era: 'electrical', footprint: { w: 1.5, d: 1.5 }, cost: c(['steel_ingot', 2], ['insulated_cable', 2], ['cement', 2]), buildWork: 26, maxHp: 320,
    provides: { power: { link: 32 }, defense: 3 }, requiredTech: 'electric_distribution' },
  { id: 'street_lamp', name: 'Electric Street Lamp', era: 'electrical', footprint: { w: 1, d: 1 }, cost: c(['steel_ingot', 1], ['insulated_cable', 1], ['glass', 1]), buildWork: 16, maxHp: 140,
    provides: { power: { use: 1, link: 14 }, comfort: 2 }, requiredTech: 'electric_lighting' },
  { id: 'observatory', name: 'Star and Weather Observatory', era: 'electrical', footprint: { w: 4, d: 4 }, cost: c(['planks', 12], ['glass_lens', 3], ['copper_ingot', 4]), buildWork: 52, maxHp: 220,
    provides: { comfort: 6, storageSlots: 16 }, requiredTech: 'cartography' },
  { id: 'clocktower', name: 'Civic Clocktower', era: 'electrical', footprint: { w: 3, d: 3 }, cost: c(['stone', 18], ['gearbox', 1], ['copper_wire', 3]), buildWork: 48, maxHp: 360,
    provides: { comfort: 6, defense: 4 }, requiredTech: 'mechanical_drive' },
  { id: 'rail_depot', name: 'Railway Depot', era: 'industrial', footprint: { w: 5, d: 4 }, cost: c(['planks', 16], ['steel_ingot', 8], ['rail_component', 8]), buildWork: 64, maxHp: 340,
    provides: { storageSlots: 36, comfort: 5 }, requiredTech: 'industrial_age' },
  { id: 'machine_workshop', name: 'Precision Machine Workshop', era: 'industrial', footprint: { w: 5, d: 4 }, cost: c(['planks', 14], ['steel_ingot', 8], ['machine_parts', 4]), buildWork: 64, maxHp: 360,
    provides: { power: { use: 10, link: 18 }, stations: ['machine_shop'], machine: { speed: 1.3 }, storageSlots: 28, comfort: 4 }, requiredTech: 'industrial_age' },
  { id: 'solar_array', name: 'Solar Research Array', era: 'electrical', footprint: { w: 5, d: 5 }, cost: c(['steel_ingot', 4], ['solar_cell', 4], ['insulated_cable', 4]), buildWork: 58, maxHp: 260,
    provides: { power: { output: { source: 'solar', kw: 22 }, link: 18 }, comfort: 4, storageSlots: 12 }, requiredTech: 'solar_energy' },
  { id: 'civic_monument', name: 'Civic Monument', era: 'industrial', footprint: { w: 3, d: 3 }, cost: c(['fired_brick', 18], ['steel_ingot', 4], ['ceramic_tile', 10]), buildWork: 58, maxHp: 500,
    provides: { comfort: 12, defense: 8 }, requiredTech: 'industrial_age' },
  { id: 'archive_library', name: 'Archive Library', era: 'craftsmanship', footprint: { w: 4, d: 4 }, cost: c(['planks', 12], ['paper', 12], ['ink', 4], ['glass', 3]), buildWork: 42, maxHp: 220,
    provides: { storageSlots: 36, comfort: 8 }, requiredTech: 'papermaking' },
  // Settlement restoration buildings (Claude 5). Their civic functions live in src/revival/buildings.ts.
  { id: 'revival_basin', name: 'Revival Basin', era: 'community', footprint: { w: 2.5, d: 2.5 }, cost: c(['stone', 10], ['clay', 6], ['wood', 4]), buildWork: 16, maxHp: 140,
    provides: { stations: ['revival_basin'], comfort: 1, waterSourceRadius: 5 }, requiredTech: 'petrification_studies' },
  { id: 'schoolhouse', name: 'Schoolhouse', era: 'craftsmanship', footprint: { w: 4, d: 3.5 }, cost: c(['planks', 10], ['rope', 3], ['stone', 4]), buildWork: 34, maxHp: 180,
    provides: { comfort: 3, storageSlots: 8 }, requiredTech: 'communal_education' },
  { id: 'clinic', name: 'Healing Clinic', era: 'craftsmanship', footprint: { w: 4, d: 3.5 }, cost: c(['planks', 10], ['linen_cloth', 4], ['rope', 2]), buildWork: 32, maxHp: 170,
    provides: { housing: 2, comfort: 5, storageSlots: 10, shelterRadius: 3 }, requiredTech: 'field_medicine' },
  { id: 'paved_road', name: 'Paved Road Segment', era: 'craftsmanship', footprint: { w: 4, d: 1.4 }, cost: c(['stone', 8], ['sand', 3]), buildWork: 8, maxHp: 120,
    provides: { comfort: 0 }, requiredTech: 'civic_works' },
  { id: 'community_hall', name: 'Community Hall', era: 'craftsmanship', footprint: { w: 5, d: 4 }, cost: c(['planks', 14], ['rope', 4], ['stone', 6]), buildWork: 42, maxHp: 240,
    provides: { housing: 2, comfort: 6, storageSlots: 16, shelterRadius: 4, warmth: { radius: 4, bonusC: 6 } }, requiredTech: 'civic_works' },
  { id: 'water_cistern', name: 'Water Cistern', era: 'craftsmanship', footprint: { w: 2.5, d: 2.5 }, cost: c(['stone', 14], ['clay', 6]), buildWork: 18, maxHp: 200,
    provides: { waterSourceRadius: 6, irrigationRadius: 8 }, requiredTech: 'civic_works' },
  { id: 'manufactory', name: 'Cooperative Manufactory', era: 'engineering', footprint: { w: 5, d: 4 }, cost: c(['planks', 14], ['iron_ingot', 4], ['gear', 3], ['stone', 8]), buildWork: 54, maxHp: 300,
    provides: { stations: ['workbench'], comfort: 1, storageSlots: 12 }, requiredTech: 'cooperative_manufacturing' },
  { id: 'restoration_lab', name: 'Restoration Laboratory', era: 'scientific', footprint: { w: 4, d: 4 }, cost: c(['planks', 10], ['glass', 6], ['gear', 2], ['stone', 8]), buildWork: 50, maxHp: 240,
    provides: { stations: ['laboratory', 'revival_basin'], comfort: 3, storageSlots: 12 }, requiredTech: 'restorative_chemistry' },
];

export const BLUEPRINT_DEFS: readonly BlueprintDef[] = [...BASE_BLUEPRINT_DEFS, ...EXT_BLUEPRINT_DEFS];
