import type { ItemDef } from '../../inventory/items';

/**
 * Science & industry expansion items (Claude 4). Every item is original game content: medicines and
 * the "restoration" compounds are fictional game items, not real-world medical or chemical guidance.
 */
const res = (id: string, name: string, stackSize = 50, extra: Partial<ItemDef> = {}): ItemDef => ({ id, name, category: 'resource', stackSize, ...extra });
const mat = (id: string, name: string, stackSize = 50): ItemDef => ({ id, name, category: 'material', stackSize });
const food = (id: string, name: string, stackSize: number, consumable: NonNullable<ItemDef['consumable']>): ItemDef => ({ id, name, category: 'food', stackSize, consumable });
const seed = (id: string, name: string): ItemDef => ({ id, name, category: 'seed', stackSize: 50 });
const med = (id: string, name: string, stackSize: number, consumable: NonNullable<ItemDef['consumable']>): ItemDef => ({ id, name, category: 'medicine', stackSize, consumable });
const tool = (id: string, name: string, kind: 'axe' | 'pickaxe' | 'spear' | 'container' | 'knife', tier: number, durability: number): ItemDef => ({
  id, name, category: 'tool', stackSize: 1, tool: { kind, tier, durability },
});

export const EXT_ITEM_DEFS: readonly ItemDef[] = [
  // --- Raw resources ---
  res('coal', 'Coal', 50, { fuelSeconds: 540 }),
  res('limestone', 'Limestone'),
  res('salt', 'Salt'),
  res('tin_ore', 'Tin Ore', 30),
  res('emberbloom', 'Emberbloom', 20),
  res('willow_bark', 'Willow Bark', 30),
  res('barley', 'Barley'),
  res('beans', 'Beans'),
  seed('barley_seed', 'Barley Seed'),
  seed('bean_seed', 'Bean Seed'),

  // --- Tools ---
  tool('flint_knife', 'Flint Knife', 'knife', 1, 60),
  tool('flint_spear', 'Flint-tipped Spear', 'spear', 2, 70),
  tool('bronze_axe', 'Bronze Axe', 'axe', 2, 120),
  tool('bronze_pickaxe', 'Bronze Pickaxe', 'pickaxe', 2, 120),
  tool('steel_axe', 'Steel Axe', 'axe', 4, 260),
  tool('steel_pickaxe', 'Steel Pickaxe', 'pickaxe', 4, 260),

  // --- Food ---
  food('hearth_loaf', 'Hearth Loaf', 20, { hunger: 38 }),
  food('hearty_skewer', 'Hearty Skewer', 10, { hunger: 46 }),
  food('berry_compote', 'Berry Compote', 20, { hunger: 20, thirst: 10 }),
  food('bean_stew', 'Bean Stew', 20, { hunger: 36, thirst: 4 }),
  food('salted_meat', 'Salted Meat', 20, { hunger: 34 }),

  // --- Early materials ---
  mat('flour', 'Flour', 50),
  mat('twine', 'Twine', 60),
  mat('fishing_net', 'Fishing Net', 5),
  mat('tempered_clay', 'Tempered Clay', 40),
  mat('clay_jar', 'Clay Jar', 20),
  mat('quicklime', 'Quicklime', 40),
  mat('lime_mortar', 'Lime Mortar', 40),
  mat('grain_spirit', 'Grain Spirit', 20),
  mat('bronze_ingot', 'Bronze Ingot', 30),
  mat('coke', 'Coke', 40),
  mat('bellows', 'Bellows', 5),
  mat('bolts', 'Bolts', 100),
  mat('machined_axle', 'Machined Axle', 20),
  mat('cart_wheel', 'Cart Wheel', 20),
  mat('handcart', 'Handcart', 1),
  mat('sail_canvas', 'Sail Canvas', 10),
  mat('type_set', 'Type Set', 5),
  mat('glass_flask', 'Glass Flask', 20),
  mat('reagent_salts', 'Reagent Salts', 30),
  mat('bearing', 'Steel Bearing', 60),
  mat('calibration_set', 'Calibration Set', 5),
  mat('alloy_steel', 'Alloy Steel', 30),
  mat('composite_panel', 'Composite Panel', 30),
  mat('electric_motor', 'Electric Motor', 10),
  mat('silicon_wafer', 'Silicon Wafer', 20),
  mat('circuit_board', 'Circuit Board', 20),
  mat('controller_unit', 'Controller Unit', 10),
  mat('logic_unit', 'Logic Unit', 5),
  mat('research_core', 'Research Core', 3),
  mat('rail_car', 'Rail Car', 5),

  // --- Usable knowledge items ---
  { id: 'printed_manual', name: 'Printed Field Manual', category: 'material', stackSize: 10 },

  // --- Medicine (fictional game items; effects are gameplay only) ---
  med('willow_extract', 'Willow Extract', 10, { health: 20, cureSickness: true }),
  med('splint', 'Splint', 10, { health: 18 }),
  med('antiseptic_wash', 'Antiseptic Wash', 10, { health: 14, cureSickness: true }),
  med('concentrated_extract', 'Concentrated Extract', 10, { health: 55, cureSickness: true }),
  { id: 'suture_kit', name: 'Suture Kit', category: 'medicine', stackSize: 5, consumable: { health: 70, cureSickness: true } },
  { id: 'surgical_set', name: 'Surgical Instrument Set', category: 'material', stackSize: 2 },

  // --- Restoration (fictional): the Emberwake setting's restoration compounds and equipment ---
  mat('restoration_litter', 'Restoration Litter', 5),
  mat('ember_draught', 'Ember Draught', 10),
  mat('stabilized_draught', 'Stabilized Draught', 10),
  mat('concord_draught', 'Concord Draught', 5),
  { id: 'restoration_monitor', name: 'Restoration Monitor', category: 'material', stackSize: 1 },
];
