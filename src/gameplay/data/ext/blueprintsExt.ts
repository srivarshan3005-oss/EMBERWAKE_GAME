import type { EraId, StackSpec } from '../../contracts/types';
import type { BlueprintDef, BlueprintProvides } from '../blueprints';

const c = (...pairs: [string, number][]): StackSpec[] => pairs.map(([itemId, count]) => ({ itemId, count }));
const bp = (
  id: string, name: string, era: EraId, w: number, d: number, cost: StackSpec[], buildWork: number, maxHp: number,
  provides: BlueprintProvides, requiredTech: string,
): BlueprintDef => ({ id, name, era, footprint: { w, d }, cost, buildWork, maxHp, provides, requiredTech });

/** Science & industry expansion structures (Claude 4). */
export const EXT_BLUEPRINT_DEFS: readonly BlueprintDef[] = [
  // ---- Primitive tools and cooking ----
  bp('fish_trap', 'Woven Fish Trap', 'survival', 2, 1.5, c(['reed', 6], ['twine', 4], ['wood', 4], ['fishing_net', 1]), 8, 40,
    { passive: { itemId: 'raw_fish', amount: 2, every: 240, needs: 'water' } }, 'fishing_craft'),
  bp('snare_line', 'Snare Line', 'survival', 2.5, 1, c(['twine', 6], ['wood', 6], ['flint', 2]), 6, 30,
    { passive: { itemId: 'raw_meat', amount: 1, every: 420, needs: 'land' } }, 'hunting_craft'),
  bp('cooking_hearth', 'Stone Cooking Hearth', 'community', 2, 2, c(['stone', 10], ['clay', 4], ['wood', 4]), 12, 90,
    { stations: ['campfire'], fuelCapacity: 3000, warmth: { radius: 7, bonusC: 12 }, comfort: 2 }, 'cooking_methods'),
  bp('quern', 'Grinding Quern', 'community', 1.5, 1.5, c(['stone', 10], ['wood', 2], ['rope', 1]), 8, 70,
    { stations: ['mill'] }, 'grain_milling'),

  // ---- Craft and chemistry ----
  bp('pottery_cellar', 'Pottery Cellar', 'craftsmanship', 3, 3, c(['fired_brick', 8], ['clay_jar', 6], ['planks', 4]), 24, 140,
    { storageSlots: 40, comfort: 1 }, 'ceramic_glazing'),
  bp('loom', 'Frame Loom', 'craftsmanship', 2, 1.5, c(['planks', 6], ['rope', 3], ['wood', 4]), 10, 60,
    { stations: ['loom'] }, 'textile_craft'),
  bp('masonry_house', 'Masonry House', 'craftsmanship', 4.5, 4.5, c(['fired_brick', 12], ['lime_mortar', 6], ['planks', 8]), 60, 380,
    { housing: 6, shelterRadius: 4, warmth: { radius: 4, bonusC: 9 }, comfort: 5 }, 'lime_burning'),
  bp('chemistry_bench', 'Chemistry Bench', 'craftsmanship', 2, 1.2, c(['planks', 6], ['clay_jar', 3], ['stone', 4]), 14, 70,
    { stations: ['chem_bench'], comfort: 1 }, 'natural_chemistry'),

  // ---- Metallurgy and mechanics ----
  bp('blast_furnace', 'Bellows Blast Furnace', 'metallurgy', 3, 3, c(['stone', 20], ['fired_brick', 16], ['bellows', 2], ['iron_ingot', 4]), 40, 240,
    { stations: ['furnace'], fuelCapacity: 5400, warmth: { radius: 5, bonusC: 10 }, machine: { speed: 1.5 } }, 'bellows_and_blast'),
  bp('workshop_yard', 'Workshop Yard', 'engineering', 4, 4, c(['planks', 14], ['rope', 4], ['stone', 6]), 28, 180,
    { storageSlots: 36, comfort: 2 }, 'production_management'),
  bp('waterwheel', 'Overshot Waterwheel', 'engineering', 3.5, 3, c(['planks', 14], ['gear', 4], ['rope', 4]), 36, 200,
    { power: { output: { source: 'water', kw: 10 }, link: 16 }, comfort: 1 }, 'waterwheel_mechanics'),
  bp('treadle_lathe', 'Treadle Lathe', 'engineering', 2.5, 1.5, c(['planks', 10], ['iron_ingot', 6], ['gear', 3], ['rope', 2]), 26, 140,
    { stations: ['machine_shop'], machine: { speed: 0.7 } }, 'lathe_tooling'),

  // ---- Electricity ----
  bp('battery_bank', 'Battery Bank', 'electrical', 2.5, 2, c(['battery_cell', 6], ['planks', 6], ['copper_wire', 6]), 24, 140,
    { power: { storage: 6000, link: 16 } }, 'dynamo_generators'),
  bp('wind_turbine', 'Wind Turbine', 'electrical', 2, 2, c(['steel_ingot', 4], ['electric_motor', 1], ['insulated_cable', 4]), 40, 200,
    { power: { output: { source: 'wind', kw: 18 }, link: 18 } }, 'dynamo_generators'),
  bp('power_lathe', 'Powered Lathe', 'electrical', 3, 2, c(['steel_ingot', 4], ['electric_motor', 1], ['gearbox', 1], ['planks', 6]), 34, 200,
    { stations: ['machine_shop'], power: { use: 12 }, machine: { speed: 1.8 } }, 'electric_motor'),

  // ---- Communication ----
  bp('signal_beacon', 'Signal Beacon', 'engineering', 1.5, 1.5, c(['wood', 12], ['charcoal', 6], ['rope', 2], ['stone', 4]), 14, 90,
    { fuelCapacity: 3600, commRadius: 160, warmth: { radius: 5, bonusC: 6 } }, 'signal_fires'),
  bp('printing_house', 'Printing House', 'engineering', 4, 3, c(['planks', 12], ['type_set', 2], ['gear', 4], ['rope', 4]), 36, 180,
    { stations: ['printing_press'], comfort: 4 }, 'printing_press'),
  bp('telegraph_office', 'Telegraph Office', 'electrical', 3, 3, c(['insulated_cable', 8], ['steel_ingot', 2], ['planks', 8], ['battery_cell', 2]), 36, 200,
    { commRadius: 420, power: { use: 2, link: 20 }, comfort: 2 }, 'telegraph_network'),
  bp('radio_tower', 'Radio Tower', 'industrial', 2.5, 2.5, c(['steel_ingot', 12], ['insulated_cable', 10], ['circuit_board', 4], ['battery_cell', 4]), 60, 300,
    { commRadius: 1400, power: { use: 6, link: 20 }, defense: 2 }, 'radio_communication'),

  // ---- Transportation ----
  bp('cartwright_shed', 'Cartwright Shed', 'engineering', 4, 3, c(['planks', 12], ['cart_wheel', 4], ['rope', 4]), 28, 160,
    { storageSlots: 24, comfort: 2 }, 'wheel_and_axle'),
  bp('waystation', 'Road Waystation', 'engineering', 4, 3, c(['planks', 10], ['stone', 12], ['lime_mortar', 4]), 30, 220,
    { storageSlots: 12, comfort: 4, shelterRadius: 3, warmth: { radius: 3, bonusC: 5 } }, 'road_building'),
  bp('railway_station', 'Railway Station', 'industrial', 6, 4, c(['planks', 16], ['steel_ingot', 10], ['rail_car', 1], ['lime_mortar', 8]), 70, 360,
    { storageSlots: 48, comfort: 6 }, 'rail_network'),

  // ---- Medicine and restoration ----
  bp('apothecary_shop', 'Apothecary Shop', 'scientific', 3, 3, c(['planks', 8], ['glass', 4], ['clay_jar', 4]), 24, 160,
    { stations: ['apothecary'], comfort: 3, clinic: { quality: 1 } }, 'apothecary_practice'),
  bp('medical_ward', 'Medical Ward', 'scientific', 5, 4, c(['planks', 14], ['glass', 8], ['linen_cloth', 12], ['surgical_set', 1]), 56, 260,
    { stations: ['medical_bay'], housing: 2, comfort: 6, storageSlots: 16, clinic: { quality: 2 } }, 'surgical_practice'),
  bp('revival_bay', 'Revival Bay', 'scientific', 4, 3.5, c(['planks', 16], ['linen_cloth', 12], ['glass', 10], ['fired_brick', 10]), 70, 280,
    { stations: ['revival_bay'], comfort: 4, shelterRadius: 3.5, warmth: { radius: 4, bonusC: 8 }, clinic: { quality: 1 } }, 'restoration_studies'),
  bp('revival_hall', 'Concord Revival Hall', 'electrical', 6, 5, c(['steel_ingot', 8], ['glass', 12], ['insulated_cable', 6], ['ceramic_tile', 12], ['circuit_board', 4]), 90, 420,
    { stations: ['revival_bay'], comfort: 8, power: { use: 6, link: 18 }, clinic: { quality: 3 }, shelterRadius: 4, warmth: { radius: 5, bonusC: 8 } }, 'restoration_mastery'),

  // ---- Advanced manufacturing ----
  bp('steam_engine_house', 'Steam Engine House', 'electrical', 4, 4, c(['steel_ingot', 8], ['steam_valve', 2], ['gearbox', 2], ['fired_brick', 12]), 60, 320,
    { fuelCapacity: 3000, power: { output: { source: 'fuel', kw: 40 }, link: 18 }, warmth: { radius: 5, bonusC: 9 } }, 'steam_power'),
  bp('tool_works', 'Precision Tool Works', 'electrical', 4, 3, c(['steel_ingot', 6], ['gearbox', 2], ['planks', 8], ['bearing', 4]), 48, 260,
    { stations: ['machine_shop'], power: { use: 8, link: 18 }, machine: { speed: 1.4 }, storageSlots: 12 }, 'machine_tooling'),
  bp('assembly_hall', 'Assembly Hall', 'industrial', 6, 4, c(['steel_ingot', 12], ['machine_parts', 4], ['insulated_cable', 8], ['electric_motor', 2]), 80, 380,
    { stations: ['assembly_line'], power: { use: 20, link: 20 }, machine: { speed: 2 }, storageSlots: 24 }, 'assembly_lines'),

  // ---- Modern technology and advanced research ----
  bp('electronics_bench', 'Electronics Bench', 'industrial', 2.5, 1.5, c(['planks', 6], ['copper_wire', 10], ['glass', 4], ['battery_cell', 2]), 20, 100,
    { stations: ['electronics_bench'], power: { use: 4, link: 16 }, machine: { speed: 1 } }, 'electronics'),
  bp('control_center', 'Automation Control Center', 'industrial', 4, 3, c(['steel_ingot', 6], ['controller_unit', 2], ['glass', 8], ['insulated_cable', 6]), 56, 260,
    { power: { use: 5, link: 22 }, comfort: 6 }, 'automation_control'),
  bp('computation_hall', 'Computation Hall', 'industrial', 5, 4, c(['steel_ingot', 8], ['logic_unit', 2], ['glass', 12], ['insulated_cable', 8]), 70, 300,
    { stations: ['laboratory'], power: { use: 14, link: 20 }, comfort: 6 }, 'research_computing'),
  bp('grand_laboratory', 'Grand Laboratory', 'industrial', 6, 5, c(['steel_ingot', 12], ['research_core', 1], ['composite_panel', 6], ['insulated_cable', 10]), 100, 420,
    { stations: ['laboratory'], power: { use: 30, link: 22 }, comfort: 8 }, 'high_energy_research'),
  bp('dawn_beacon', 'Dawn Beacon', 'industrial', 5, 5, c(['composite_panel', 10], ['research_core', 2], ['steel_ingot', 20], ['insulated_cable', 12]), 140, 600,
    { power: { use: 20, link: 24 }, comfort: 20, defense: 8, commRadius: 5000 }, 'restoration_of_civilization'),
];
