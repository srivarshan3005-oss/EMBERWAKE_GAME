import type { StackSpec, StationId } from '../contracts/types';
import { CLOTHING_RECIPE_DEFS } from './ext/clothingExt';
import { EXT_RECIPE_DEFS } from './ext/recipesExt';

export interface RecipeProcess {
  /** Player-facing description of the physical transformation. */
  method: string;
  /** Observable stages that explain why intermediate materials exist. */
  stages: readonly string[];
  /** Approximate process range for educational context; not a simulation control. */
  temperatureC?: { min: number; max: number };
  note?: string;
}

export interface RecipeDef {
  id: string;
  name: string;
  station: StationId;
  inputs: readonly StackSpec[];
  outputs: readonly StackSpec[];
  craftSeconds: number;
  /** Tech that unlocks this recipe; omit for recipes available from the start. */
  requiredTech?: string;
  /** Discovery id (e.g. a successful compound trial) that must also be made before the recipe is usable. */
  requiredDiscovery?: string;
  process?: RecipeProcess;
}

const r = (
  id: string, name: string, station: StationId, inputs: [string, number][], outputs: [string, number][],
  craftSeconds: number, requiredTech?: string, process?: RecipeProcess,
): RecipeDef => ({
  id, name, station, craftSeconds, requiredTech, process,
  inputs: inputs.map(([itemId, count]) => ({ itemId, count })),
  outputs: outputs.map(([itemId, count]) => ({ itemId, count })),
});

const BASE_RECIPE_DEFS: readonly RecipeDef[] = [
  // Available from the start
  r('stone_axe', 'Stone Axe', 'hand', [['stone', 2], ['wood', 1], ['plant_fiber', 2]], [['stone_axe', 1]], 3),
  r('stone_pickaxe', 'Stone Pickaxe', 'hand', [['stone', 2], ['wood', 1], ['plant_fiber', 2]], [['stone_pickaxe', 1]], 3),
  r('rope', 'Rope', 'hand', [['plant_fiber', 3]], [['rope', 1]], 2),
  r('wooden_spear', 'Wooden Spear', 'hand', [['wood', 2], ['flint', 1]], [['wooden_spear', 1]], 3),
  r('bandage', 'Bandage', 'hand', [['plant_fiber', 2], ['healing_herb', 1]], [['bandage', 1]], 2),
  r('water_skin', 'Water Skin', 'hand', [['reed', 4], ['clay', 2], ['rope', 1]], [['water_skin', 1]], 4),
  r('cook_fish', 'Cook Fish', 'campfire', [['raw_fish', 1]], [['cooked_fish', 1]], 4),
  r('cook_meat', 'Cook Meat', 'campfire', [['raw_meat', 1]], [['cooked_meat', 1]], 5),
  r('cook_tuber', 'Roast Tuber', 'campfire', [['tuber', 1]], [['cooked_tuber', 1]], 4),
  // Unlocked by technology
  r('charcoal', 'Charcoal', 'campfire', [['wood', 3]], [['charcoal', 1]], 8, 'fire_control', { method: 'Slow heating of wood in a low-oxygen covered burn.', stages: ['Dry the wood', 'Heat while limiting oxygen', 'Cool before exposing the charcoal to air'], temperatureC: { min: 350, max: 600 }, note: 'The campfire station represents a covered charcoal clamp in this simplified model; an open flame alone does not make good charcoal.' }),
  r('poultice', 'Herbal Poultice', 'hand', [['healing_herb', 2], ['plant_fiber', 1]], [['poultice', 1]], 3, 'foraging_lore'),
  r('thaw_tonic', 'Thaw Tonic', 'campfire', [['healing_herb', 3], ['charcoal', 1], ['plant_fiber', 1]], [['thaw_tonic', 1]], 10, 'revival_science', {
    method: 'Steep crushed healing herb in charcoal-filtered water over a low fire until the liquor turns amber.',
    stages: ['Crush the herbs', 'Filter through charcoal', 'Simmer without boiling', 'Cool and seal'],
    temperatureC: { min: 60, max: 90 },
    note: 'A mild tonic loosens a shallow mineral crust on petrified skin.',
  }),
  r('thaw_serum', 'Thaw Serum', 'campfire', [['thaw_tonic', 1], ['healing_herb', 3], ['charcoal', 2]], [['thaw_serum', 1]], 16, 'thaw_refinement', {
    method: 'Re-steep a finished tonic with fresh herbs to concentrate the active compounds.',
    stages: ['Warm the tonic', 'Add fresh herb mash', 'Reduce by half', 'Filter twice'],
    temperatureC: { min: 70, max: 95 },
    note: 'Concentration, not heat, is what reaches deeper mineral layers.',
  }),
  r('thaw_elixir', 'Thaw Elixir', 'laboratory', [['thaw_serum', 1], ['herbal_tincture', 1], ['glass', 1]], [['thaw_elixir', 1]], 24, 'deep_revival', {
    method: 'Combine concentrated serum with a medical tincture in clean glassware under controlled conditions.',
    stages: ['Sterilise glassware', 'Blend serum and tincture', 'Stabilise at constant temperature', 'Seal in glass'],
    temperatureC: { min: 35, max: 45 },
    note: 'Deep petrification needs a clean, repeatable preparation.',
  }),
  r('flatbread', 'Flatbread', 'campfire', [['millet', 3]], [['flatbread', 1]], 5, 'agriculture'),
  r('compost', 'Compost', 'hand', [['plant_fiber', 6]], [['compost', 1]], 3, 'agriculture'),
  r('dried_meat', 'Dried Meat', 'drying_rack', [['raw_meat', 2]], [['dried_meat', 2]], 20, 'food_preservation'),
  r('planks', 'Planks', 'workbench', [['wood', 2]], [['planks', 2]], 4, 'woodworking'),
  r('shape_clay_brick', 'Shape Wet Clay Bricks', 'hand', [['clay', 2]], [['wet_clay_brick', 2]], 5, 'pottery', { method: 'Form plastic clay into uniform bricks.', stages: ['Prepare and knead clay', 'Shape in a mould', 'Set aside for drying'] }),
  r('dry_clay_brick', 'Dry Clay Bricks', 'drying_rack', [['wet_clay_brick', 2]], [['dried_clay_brick', 2]], 45, 'pottery', { method: 'Remove free water slowly before firing.', stages: ['Air-dry evenly', 'Turn the bricks', 'Wait until the pieces are dry throughout'], note: 'Drying reduces cracking and steam damage during firing.' }),
  r('fired_brick', 'Fire Dried Clay Bricks', 'kiln', [['dried_clay_brick', 2], ['charcoal', 1]], [['fired_brick', 2]], 20, 'pottery', { method: 'Fire dry clay bodies to drive off remaining water and transform the clay minerals.', stages: ['Load dry pieces with space between them', 'Raise heat gradually', 'Hold at firing temperature', 'Cool slowly before unloading'], temperatureC: { min: 800, max: 1050 }, note: 'Actual firing temperature depends on the clay body and kiln atmosphere.' }),
  r('linen_cloth', 'Linen Cloth', 'workbench', [['flax_fiber', 3]], [['linen_cloth', 1]], 6, 'weaving'),
  r('crush_copper_ore', 'Crush and Sort Copper Ore', 'workbench', [['copper_ore', 2]], [['crushed_copper_ore', 2]], 8, 'smelting', { method: 'Mechanically reduce ore and separate visibly barren rock.', stages: ['Break ore into smaller pieces', 'Sort the mineral-rich fragments', 'Keep the concentrate for the furnace'], note: 'This is a simplified beneficiation step; real ore treatment depends on the mineral deposit.' }),
  r('copper_ingot', 'Smelt Copper Concentrate', 'furnace', [['crushed_copper_ore', 2], ['charcoal', 1]], [['copper_ingot', 1]], 18, 'smelting', { method: 'Heat prepared copper-bearing material in a suitable reducing furnace.', stages: ['Prepare and charge the furnace', 'Maintain a hot reducing environment', 'Separate molten copper from slag', 'Cast and cool the ingot'], temperatureC: { min: 1085, max: 1250 }, note: 'Copper melts at about 1085 °C; real smelting requires ore-specific preparation and furnace control.' }),
  r('copper_axe', 'Copper Axe', 'workbench', [['copper_ingot', 3], ['wood', 2], ['rope', 1]], [['copper_axe', 1]], 6, 'copper_working'),
  r('copper_pickaxe', 'Copper Pickaxe', 'workbench', [['copper_ingot', 3], ['wood', 2], ['rope', 1]], [['copper_pickaxe', 1]], 6, 'copper_working'),
  r('iron_ingot', 'Iron Ingot', 'furnace', [['iron_ore', 3], ['charcoal', 2]], [['iron_ingot', 1]], 14, 'iron_working'),
  r('iron_axe', 'Iron Axe', 'forge', [['iron_ingot', 3], ['planks', 2], ['rope', 1]], [['iron_axe', 1]], 8, 'iron_working'),
  r('iron_pickaxe', 'Iron Pickaxe', 'forge', [['iron_ingot', 3], ['planks', 2], ['rope', 1]], [['iron_pickaxe', 1]], 8, 'iron_working'),
  r('nails', 'Iron Nails', 'forge', [['iron_ingot', 1]], [['nails', 8]], 4, 'metal_age'),
  r('gear', 'Gear', 'forge', [['iron_ingot', 2]], [['gear', 1]], 8, 'mechanical_principles'),
  r('plant_ash', 'Prepare Plant Ash Flux', 'campfire', [['plant_fiber', 4]], [['plant_ash', 1]], 10, 'mechanical_principles', { method: 'Burn dry plant matter completely and collect the mineral-rich ash.', stages: ['Dry plant matter', 'Burn to ash', 'Allow to cool before collection'], note: 'Plant ash composition varies; it can supply alkali fluxes but is not a standardized glass ingredient.' }),
  r('glass', 'Melt a Glass Batch', 'furnace', [['sand', 3], ['plant_ash', 1], ['charcoal', 2]], [['glass', 1]], 30, 'mechanical_principles', { method: 'Melt silica-rich sand with an alkali-bearing flux to lower the working temperature.', stages: ['Mix and dry the batch', 'Heat until the batch melts', 'Allow bubbles and inclusions to clear', 'Cool in a controlled manner'], temperatureC: { min: 1100, max: 1400 }, note: 'This is an introductory simplified batch; consistent glass requires controlled raw-material chemistry and annealing.' }),
  r('herbal_tincture', 'Herbal Tincture', 'laboratory', [['healing_herb', 3], ['glass', 1]], [['herbal_tincture', 1]], 8, 'medicine'),

  // Frontier expansion: 20 new, craftable progression recipes.
  r('copper_wire', 'Draw Copper Wire', 'workbench', [['copper_ingot', 1], ['nails', 2]], [['copper_wire', 4]], 12, 'electrical_grid'),
  r('battery_cell', 'Assemble Battery Cell', 'laboratory', [['copper_wire', 2], ['glass', 1], ['charcoal', 2]], [['battery_cell', 1]], 24, 'power_storage'),
  r('steel_ingot', 'Refine Steel', 'furnace', [['iron_ingot', 2], ['charcoal', 3]], [['steel_ingot', 1]], 30, 'advanced_metallurgy'),
  r('cement', 'Mix Lime Cement', 'kiln', [['fired_brick', 2], ['sand', 3], ['stone', 2]], [['cement', 3]], 18, 'fortification'),
  r('paper', 'Press Handmade Paper', 'workbench', [['plant_fiber', 4], ['water_skin', 1]], [['paper', 3]], 14, 'papermaking'),
  r('ink', 'Prepare Survey Ink', 'laboratory', [['charcoal', 1], ['healing_herb', 1], ['water_skin', 1]], [['ink', 2]], 12, 'papermaking'),
  r('glass_lens', 'Grind Optical Lens', 'laboratory', [['glass', 2], ['sand', 2]], [['glass_lens', 1]], 26, 'optics'),
  r('ceramic_tile', 'Fire Ceramic Tiles', 'kiln', [['clay', 3], ['sand', 1]], [['ceramic_tile', 4]], 20, 'advanced_metallurgy'),
  r('machine_parts', 'Machine Parts', 'forge', [['steel_ingot', 2], ['gear', 2], ['nails', 6]], [['machine_parts', 2]], 34, 'industrial_age'),
  r('insulated_cable', 'Insulate Cable', 'workbench', [['copper_wire', 2], ['linen_cloth', 2]], [['insulated_cable', 2]], 18, 'electric_distribution'),
  r('gearbox', 'Assemble Gearbox', 'forge', [['gear', 3], ['steel_ingot', 1]], [['gearbox', 1]], 32, 'mechanical_drive'),
  r('solar_cell', 'Make Solar Cell', 'laboratory', [['glass_lens', 1], ['copper_wire', 2], ['battery_cell', 1]], [['solar_cell', 1]], 40, 'solar_energy'),
  r('survey_chart', 'Draw Survey Chart', 'research_table', [['paper', 2], ['ink', 1], ['glass_lens', 1]], [['survey_chart', 1]], 22, 'cartography'),
  r('water_filter', 'Build Water Filter', 'workbench', [['sand', 4], ['charcoal', 2], ['linen_cloth', 1]], [['water_filter', 1]], 16, 'water_sanitation'),
  r('steam_valve', 'Machine Steam Valve', 'forge', [['steel_ingot', 1], ['gear', 1]], [['steam_valve', 1]], 22, 'mechanical_drive'),
  r('rail_component', 'Forge Rail Components', 'forge', [['steel_ingot', 1], ['nails', 8]], [['rail_component', 4]], 28, 'industrial_age'),
  r('medicine_kit', 'Pack Field Medicine Kit', 'laboratory', [['herbal_tincture', 1], ['bandage', 2], ['linen_cloth', 1]], [['medicine_kit', 1]], 18, 'public_health'),
  r('preserved_ration', 'Prepare Trail Rations', 'campfire', [['cooked_meat', 1], ['flatbread', 1], ['berries', 1]], [['preserved_ration', 2]], 18, 'food_science'),
  r('biofertilizer', 'Culture Biofertilizer', 'laboratory', [['compost', 2], ['healing_herb', 1], ['millet', 2]], [['biofertilizer', 2]], 24, 'horticulture'),
  r('signal_flare', 'Assemble Signal Flare', 'workbench', [['linen_cloth', 1], ['charcoal', 1], ['copper_wire', 1]], [['signal_flare', 2]], 12, 'electric_lighting'),
  // Revival chain (Claude 5)
  r('revival_fluid', 'Brew Restoration Fluid', 'revival_basin', [['healing_herb', 3], ['charcoal', 1], ['clay', 1]], [['revival_fluid', 1]], 20, 'revival_fluid', {
    method: 'Steep medicinal herbs in a clay-lined basin with charcoal as a filter, then let the infusion settle until the sediment drops out.',
    stages: ['Crush herbs', 'Steep in basin', 'Filter through charcoal', 'Decant clear fluid'],
    note: 'The fluid softens mineral crusts and carries nutrients into dormant tissue; it is slow, careful chemistry rather than magic.',
  }),
  r('refined_revival_fluid', 'Refine Restoration Fluid', 'laboratory', [['revival_fluid', 2], ['glass', 1], ['herbal_tincture', 1]], [['refined_revival_fluid', 1]], 30, 'restorative_chemistry', {
    method: 'Concentrate the infusion and stabilise it with a tincture so it can reach deeper, more damaged tissue.',
    stages: ['Combine batches', 'Concentrate gently', 'Stabilise with tincture', 'Seal in glass'],
  }),
];

export const RECIPE_DEFS: readonly RecipeDef[] = [...BASE_RECIPE_DEFS, ...EXT_RECIPE_DEFS, ...CLOTHING_RECIPE_DEFS];
