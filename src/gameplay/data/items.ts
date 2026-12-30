import type { ItemDef } from '../inventory/items';
import { CLOTHING_ITEM_DEFS } from './ext/clothingExt';
import { EXT_ITEM_DEFS } from './ext/itemsExt';

const res = (id: string, name: string, stackSize = 50, extra: Partial<ItemDef> = {}): ItemDef => ({
  id, name, category: 'resource', stackSize, ...extra,
});
const mat = (id: string, name: string, stackSize = 50): ItemDef => ({ id, name, category: 'material', stackSize });
const food = (id: string, name: string, stackSize: number, consumable: NonNullable<ItemDef['consumable']>): ItemDef => ({
  id, name, category: 'food', stackSize, consumable,
});
const seed = (id: string, name: string): ItemDef => ({ id, name, category: 'seed', stackSize: 50 });
const tool = (id: string, name: string, kind: 'axe' | 'pickaxe' | 'spear' | 'container', tier: number, durability: number): ItemDef => ({
  id, name, category: 'tool', stackSize: 1, tool: { kind, tier, durability },
});

/** Tool tiers: 1 = stone/wood, 2 = copper, 3 = iron. */
const BASE_ITEM_DEFS: readonly ItemDef[] = [
  // Gathered resources
  res('wood', 'Wood', 50, { fuelSeconds: 120 }),
  res('stone', 'Stone'),
  res('plant_fiber', 'Plant Fiber'),
  res('flint', 'Flint'),
  res('clay', 'Clay'),
  res('sand', 'Sand'),
  res('reed', 'Reed'),
  res('hide', 'Hide', 20),
  res('copper_ore', 'Copper Ore', 30),
  res('iron_ore', 'Iron Ore', 30),
  res('flax_fiber', 'Flax Fiber'),
  res('millet', 'Millet', 50, {}),
  { id: 'healing_herb', name: 'Healing Herb', category: 'resource', stackSize: 30 },
  { id: 'charcoal', name: 'Charcoal', category: 'fuel', stackSize: 50, fuelSeconds: 360 },

  // Seeds / cuttings
  seed('millet_seed', 'Millet Seed'),
  seed('tuber_cutting', 'Tuber Cutting'),
  seed('flax_seed', 'Flax Seed'),
  seed('herb_seed', 'Healing Herb Seed'),

  // Food
  food('berries', 'Wild Berries', 30, { hunger: 8, thirst: 4 }),
  food('tuber', 'Wild Tuber', 20, { hunger: 10 }),
  food('raw_fish', 'Raw Fish', 10, { hunger: 10, sicknessSeconds: 60 }),
  food('raw_meat', 'Raw Meat', 10, { hunger: 15, sicknessSeconds: 90 }),
  food('cooked_fish', 'Cooked Fish', 10, { hunger: 30 }),
  food('cooked_meat', 'Cooked Meat', 10, { hunger: 40 }),
  food('cooked_tuber', 'Roasted Tuber', 20, { hunger: 25 }),
  food('flatbread', 'Flatbread', 20, { hunger: 30 }),
  food('dried_meat', 'Dried Meat', 20, { hunger: 35 }),

  // Revival chemistry (Stillfall thaw agents; consumed by the revival ritual, never eaten)
  { id: 'thaw_tonic', name: 'Thaw Tonic', category: 'medicine', stackSize: 10 },
  { id: 'thaw_serum', name: 'Thaw Serum', category: 'medicine', stackSize: 8 },
  { id: 'thaw_elixir', name: 'Thaw Elixir', category: 'medicine', stackSize: 5 },

  // Medicine
  { id: 'bandage', name: 'Bandage', category: 'medicine', stackSize: 10, consumable: { health: 15 } },
  { id: 'poultice', name: 'Herbal Poultice', category: 'medicine', stackSize: 10, consumable: { health: 25, cureSickness: true } },
  { id: 'herbal_tincture', name: 'Herbal Tincture', category: 'medicine', stackSize: 10, consumable: { health: 60, cureSickness: true } },

  // Crafted materials
  mat('rope', 'Rope', 30),
  mat('planks', 'Planks'),
  mat('wet_clay_brick', 'Wet Clay Brick'),
  mat('dried_clay_brick', 'Dried Clay Brick'),
  mat('fired_brick', 'Fired Brick'),
  mat('linen_cloth', 'Linen Cloth', 30),
  mat('glass', 'Glass', 30),
  mat('crushed_copper_ore', 'Crushed Copper Ore', 40),
  mat('plant_ash', 'Plant Ash', 30),
  mat('copper_ingot', 'Copper Ingot', 30),
  mat('iron_ingot', 'Iron Ingot', 30),
  mat('nails', 'Iron Nails', 100),
  mat('gear', 'Gear', 20),
  mat('compost', 'Compost', 30),

  // Tools
  tool('stone_axe', 'Stone Axe', 'axe', 1, 40),
  tool('stone_pickaxe', 'Stone Pickaxe', 'pickaxe', 1, 40),
  tool('wooden_spear', 'Wooden Spear', 'spear', 1, 30),
  tool('copper_axe', 'Copper Axe', 'axe', 2, 80),
  tool('copper_pickaxe', 'Copper Pickaxe', 'pickaxe', 2, 80),
  tool('iron_axe', 'Iron Axe', 'axe', 3, 150),
  tool('iron_pickaxe', 'Iron Pickaxe', 'pickaxe', 3, 150),
  tool('water_skin', 'Water Skin', 'container', 1, 5),

  // Frontier expansion materials and supplies (Phase 10: Science-to-Civilization).
  mat('copper_wire', 'Copper Wire', 60),
  mat('battery_cell', 'Battery Cell', 20),
  mat('steel_ingot', 'Steel Ingot', 30),
  mat('cement', 'Lime Cement', 40),
  mat('paper', 'Handmade Paper', 50),
  mat('ink', 'Survey Ink', 30),
  mat('glass_lens', 'Optical Glass Lens', 20),
  mat('ceramic_tile', 'Fired Ceramic Tile', 50),
  mat('machine_parts', 'Precision Machine Parts', 30),
  mat('insulated_cable', 'Insulated Cable', 40),
  mat('gearbox', 'Gearbox Assembly', 10),
  mat('solar_cell', 'Solar Cell', 20),
  mat('survey_chart', 'Survey Chart', 10),
  mat('water_filter', 'Charcoal Water Filter', 10),
  mat('steam_valve', 'Steam Valve', 20),
  mat('rail_component', 'Rail Component', 40),
  { id: 'medicine_kit', name: 'Field Medicine Kit', category: 'medicine', stackSize: 5, consumable: { health: 45, cureSickness: true } },
  food('preserved_ration', 'Trail Ration', 20, { hunger: 42, thirst: 2 }),
  mat('biofertilizer', 'Biofertilizer', 30),
  { id: 'signal_flare', name: 'Signal Flare', category: 'fuel', stackSize: 10, fuelSeconds: 30 },
  // Revival chain (Claude 5): the science of waking petrified people.
  res('stone_sample', 'Petrified Tissue Sample', 20),
  { id: 'revival_fluid', name: 'Restoration Fluid', category: 'medicine', stackSize: 10 },
  { id: 'refined_revival_fluid', name: 'Refined Restoration Fluid', category: 'medicine', stackSize: 10 },
];

export const ITEM_DEFS: readonly ItemDef[] = [...BASE_ITEM_DEFS, ...EXT_ITEM_DEFS, ...CLOTHING_ITEM_DEFS];
