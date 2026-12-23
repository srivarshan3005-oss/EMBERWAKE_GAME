import type { StationId } from '../../contracts/types';
import type { RecipeDef, RecipeProcess } from '../recipes';

const r = (
  id: string, name: string, station: StationId, inputs: [string, number][], outputs: [string, number][],
  craftSeconds: number, requiredTech: string, process?: RecipeProcess, requiredDiscovery?: string,
): RecipeDef => ({
  id, name, station, craftSeconds, requiredTech, ...(process ? { process } : {}), ...(requiredDiscovery ? { requiredDiscovery } : {}),
  inputs: inputs.map(([itemId, count]) => ({ itemId, count })),
  outputs: outputs.map(([itemId, count]) => ({ itemId, count })),
});

/** Science & industry expansion recipes (Claude 4). Grouped by the technology age that introduces them. */
export const EXT_RECIPE_DEFS: readonly RecipeDef[] = [
  // ---- Age 1-2: Stone Age and Primitive Tools ----
  r('flint_knife', 'Flint Knife', 'hand', [['stone', 1], ['flint', 2], ['wood', 1], ['plant_fiber', 1]], [['flint_knife', 1]], 3, 'stone_lore'),
  r('twine', 'Twist Twine', 'hand', [['plant_fiber', 2]], [['twine', 2]], 2, 'cordage_craft'),
  r('fishing_net', 'Knot Fishing Net', 'hand', [['twine', 4], ['stone', 2]], [['fishing_net', 1]], 4, 'fishing_craft'),
  r('flint_spear', 'Flint-tipped Spear', 'hand', [['wood', 2], ['flint', 2], ['twine', 1]], [['flint_spear', 1]], 3, 'hafting'),

  // ---- Age 3: Fire and Cooking ----
  r('hearty_skewer', 'Roast Hearty Skewer', 'campfire', [['raw_meat', 1], ['tuber', 1]], [['hearty_skewer', 1]], 5, 'cooking_methods'),
  r('berry_compote', 'Stew Berry Compote', 'campfire', [['berries', 3]], [['berry_compote', 2]], 4, 'cooking_methods'),

  // ---- Age 4: Agriculture ----
  r('grind_millet', 'Grind Millet Flour', 'mill', [['millet', 3]], [['flour', 2]], 6, 'grain_milling'),
  r('grind_barley', 'Grind Barley Flour', 'mill', [['barley', 3]], [['flour', 2]], 6, 'crop_selection'),
  r('hearth_loaf', 'Bake Hearth Loaf', 'campfire', [['flour', 2]], [['hearth_loaf', 2]], 5, 'grain_milling'),
  r('bean_stew', 'Simmer Bean Stew', 'campfire', [['beans', 3]], [['bean_stew', 2]], 6, 'crop_selection'),
  r('mill_crush_copper', 'Mill-Crush Copper Ore', 'mill', [['copper_ore', 2]], [['crushed_copper_ore', 3]], 7, 'smelting',
    { method: 'Grind ore between stones so more of the metal-bearing grains are freed from the rock.', stages: ['Feed ore to the grindstone', 'Sieve the meal', 'Keep the metal-rich fraction'], note: 'Milling frees more mineral than hammering by hand, so the same ore yields more concentrate.' }),

  // ---- Age 5: Pottery ----
  r('clay_jar', 'Fire Clay Jars', 'kiln', [['clay', 3], ['charcoal', 1]], [['clay_jar', 2]], 12, 'ceramic_glazing',
    { method: 'Form hollow vessels and fire them so they hold liquids and keep pests out.', stages: ['Coil and smooth the walls', 'Dry slowly', 'Fire to hardness'], temperatureC: { min: 800, max: 1000 } }),
  r('temper_clay', 'Temper Clay with Sand', 'hand', [['clay', 2], ['sand', 1]], [['tempered_clay', 3]], 4, 'pottery',
    { method: 'Mix coarse grains into wet clay so it shrinks less and cracks less in the fire.', stages: ['Knead sand evenly into clay', 'Rest the body', 'Shape as normal'], note: 'Discovered through the clay-and-sand compound trial.' }, 'combo:clay_sand'),
  r('strong_brick', 'Fire Tempered Bricks', 'kiln', [['tempered_clay', 3], ['charcoal', 1]], [['fired_brick', 4]], 18, 'kiln_mastery',
    { method: 'Tempered clay survives firing with far fewer cracked pieces, so a batch yields more good bricks.', stages: ['Shape and dry tempered clay', 'Stack with air gaps', 'Fire with a steady rise in heat', 'Cool slowly'], temperatureC: { min: 850, max: 1050 } }),
  r('weave_linen_bulk', 'Weave Linen on the Loom', 'loom', [['flax_fiber', 6]], [['linen_cloth', 4]], 8, 'textile_craft'),

  // ---- Age 6: Basic Chemistry ----
  r('quicklime', 'Burn Limestone to Quicklime', 'kiln', [['limestone', 4], ['charcoal', 1]], [['quicklime', 2]], 16, 'lime_burning',
    { method: 'Strong heat drives carbon dioxide out of limestone, leaving reactive quicklime.', stages: ['Stack limestone with fuel', 'Hold a strong, steady heat', 'Cool and remove carefully'], temperatureC: { min: 850, max: 1000 }, note: 'Quicklime reacts violently with water; the game abstracts the safe handling steps.' }),
  r('lime_mortar', 'Mix Lime Mortar', 'workbench', [['quicklime', 1], ['sand', 2]], [['lime_mortar', 3]], 6, 'lime_burning'),
  r('salted_meat', 'Salt-Cure Meat', 'drying_rack', [['raw_meat', 2], ['salt', 1]], [['salted_meat', 3]], 24, 'salt_works',
    { method: 'Salt draws water out of meat and slows spoilage.', stages: ['Rub salt into the meat', 'Rest so moisture drains', 'Air-dry on the rack'] }),
  r('ferment_spirit', 'Ferment Grain Spirit', 'chem_bench', [['millet', 4], ['clay_jar', 1]], [['grain_spirit', 2]], 20, 'natural_chemistry',
    { method: 'Yeast turns the sugars in soaked grain into alcohol; a sealed jar keeps the process clean.', stages: ['Soak and warm the grain', 'Ferment in a sealed jar', 'Strain the liquid'], note: 'A simplified game model of fermentation, used here as a cleaning agent and solvent.' }),
  r('glass_flask', 'Blow Glass Flasks', 'chem_bench', [['glass', 2]], [['glass_flask', 2]], 10, 'chemistry'),
  r('reagent_salts', 'Prepare Reagent Salts', 'chem_bench', [['salt', 2], ['plant_ash', 1]], [['reagent_salts', 2]], 12, 'chemistry'),

  // ---- Age 7: Metallurgy ----
  r('bronze_ingot', 'Alloy Bronze', 'furnace', [['copper_ingot', 3], ['tin_ore', 2], ['charcoal', 1]], [['bronze_ingot', 4]], 20, 'bronze_casting',
    { method: 'Melt copper with a little tin; the alloy is harder than either metal alone.', stages: ['Charge copper and tin', 'Melt under a reducing flame', 'Skim the dross', 'Cast into moulds'], temperatureC: { min: 950, max: 1150 } }),
  r('bronze_axe', 'Bronze Axe', 'workbench', [['bronze_ingot', 3], ['wood', 2], ['rope', 1]], [['bronze_axe', 1]], 6, 'bronze_casting'),
  r('bronze_pickaxe', 'Bronze Pickaxe', 'workbench', [['bronze_ingot', 3], ['wood', 2], ['rope', 1]], [['bronze_pickaxe', 1]], 6, 'bronze_casting'),
  r('coke', 'Bake Coal into Coke', 'kiln', [['coal', 3]], [['coke', 2]], 14, 'coal_coking',
    { method: 'Heat coal with little air to drive off volatiles; the remaining carbon burns hotter and cleaner.', stages: ['Pack coal tightly', 'Heat without letting air in', 'Quench and sort'], temperatureC: { min: 900, max: 1100 } }),
  r('iron_ingot_coke', 'Smelt Iron with Coke', 'furnace', [['iron_ore', 3], ['coke', 1]], [['iron_ingot', 2]], 16, 'coal_coking',
    { method: 'Coke gives a hotter, steadier smelt than charcoal, so the same ore yields more iron.', stages: ['Layer ore and coke', 'Raise the heat', 'Tap the iron and slag'], temperatureC: { min: 1200, max: 1500 } }),
  r('bellows', 'Assemble Bellows', 'workbench', [['planks', 3], ['rope', 2], ['linen_cloth', 1]], [['bellows', 1]], 8, 'bellows_and_blast'),

  // ---- Age 8: Mechanical Engineering ----
  r('turn_gear', 'Turn Gears on the Lathe', 'machine_shop', [['iron_ingot', 1]], [['gear', 2]], 10, 'lathe_tooling'),
  r('turn_bolts', 'Turn Bolts', 'machine_shop', [['iron_ingot', 1]], [['bolts', 12]], 6, 'lathe_tooling'),
  r('turn_axle', 'Turn Axle', 'machine_shop', [['iron_ingot', 2], ['planks', 1]], [['machined_axle', 1]], 12, 'lathe_tooling'),

  // ---- Age 9: Electricity ----
  r('electric_motor', 'Wind Electric Motor', 'machine_shop', [['copper_wire', 8], ['steel_ingot', 1], ['machined_axle', 1]], [['electric_motor', 1]], 30, 'electric_motor'),

  // ---- Age 10: Communication ----
  r('type_set', 'Cast Movable Type', 'workbench', [['iron_ingot', 2], ['nails', 4]], [['type_set', 1]], 12, 'printing_press'),
  r('print_manual', 'Print Field Manuals', 'printing_press', [['paper', 4], ['ink', 1]], [['printed_manual', 2]], 14, 'printing_press'),

  // ---- Age 11: Transportation ----
  r('handcart', 'Build Handcart', 'workbench', [['planks', 6], ['cart_wheel', 2], ['rope', 2]], [['handcart', 1]], 14, 'wheel_and_axle'),
  r('cart_wheel', 'Build Cart Wheels', 'workbench', [['planks', 4], ['iron_ingot', 1]], [['cart_wheel', 2]], 10, 'wheel_and_axle'),
  r('sail_canvas', 'Sew Sail Canvas', 'loom', [['linen_cloth', 6], ['rope', 2]], [['sail_canvas', 1]], 14, 'shipwright'),
  r('rail_car', 'Assemble Rail Car', 'assembly_line', [['rail_component', 8], ['machine_parts', 2], ['steel_ingot', 4]], [['rail_car', 1]], 40, 'rail_network'),

  // ---- Age 12: Medicine (fictional game items) ----
  r('willow_extract', 'Steep Willow Extract', 'apothecary', [['willow_bark', 3], ['clay_jar', 1]], [['willow_extract', 2]], 10, 'apothecary_practice'),
  r('splint', 'Fit Splint', 'workbench', [['planks', 1], ['linen_cloth', 1]], [['splint', 1]], 4, 'anatomy_study'),
  r('antiseptic_wash', 'Prepare Antiseptic Wash', 'apothecary', [['grain_spirit', 1], ['salt', 1], ['clay_jar', 1]], [['antiseptic_wash', 3]], 12, 'antiseptics'),
  r('concentrated_extract', 'Concentrate Extract', 'apothecary', [['willow_extract', 2], ['grain_spirit', 1]], [['concentrated_extract', 2]], 16, 'pharmacology'),
  r('surgical_set', 'Forge Surgical Instruments', 'forge', [['steel_ingot', 2], ['linen_cloth', 1]], [['surgical_set', 1]], 20, 'surgical_practice'),
  r('suture_kit', 'Assemble Suture Kit', 'apothecary', [['linen_cloth', 2], ['antiseptic_wash', 1], ['twine', 2]], [['suture_kit', 1]], 12, 'surgical_practice'),
  r('restoration_litter', 'Build Restoration Litter', 'workbench', [['planks', 4], ['rope', 3], ['linen_cloth', 3]], [['restoration_litter', 1]], 10, 'restoration_studies'),
  r('ember_draught', 'Brew Ember Draught', 'apothecary', [['emberbloom', 4], ['herbal_tincture', 1], ['salt', 1], ['clay_jar', 1]], [['ember_draught', 1]], 40, 'restoration_studies',
    { method: 'A fictional Emberwake restoration brew steeped from emberbloom, a rare flower of the Forgotten Reach.', stages: ['Steep the blooms', 'Stabilise with tincture and salt', 'Seal in a jar and let it settle'], note: 'Invented for the game setting. It is not a real medicine and is not medical guidance.' }),
  r('restoration_monitor', 'Assemble Restoration Monitor', 'laboratory', [['copper_wire', 4], ['battery_cell', 1], ['glass', 2], ['gear', 1]], [['restoration_monitor', 1]], 30, 'restoration_stabilization'),
  r('stabilized_draught', 'Refine Stabilized Draught', 'apothecary', [['ember_draught', 1], ['concentrated_extract', 1], ['antiseptic_wash', 1]], [['stabilized_draught', 1]], 50, 'restoration_stabilization',
    { method: 'A fictional refinement of the ember draught that keeps its effect steady for longer.', stages: ['Blend the extracts', 'Filter through cloth', 'Seal against air'], note: 'Invented for the game setting; not a real medicine.' }),
  r('concord_draught', 'Distil Concord Draught', 'laboratory', [['stabilized_draught', 2], ['circuit_board', 1], ['emberbloom', 2]], [['concord_draught', 1]], 70, 'restoration_mastery',
    { method: 'The Emberwake concord blend, tuned with an instrument-controlled process.', stages: ['Combine the draughts', 'Run the tuned process', 'Seal and label'], note: 'Invented for the game setting; not a real medicine.' }),

  // ---- Age 13: Advanced Manufacturing ----
  r('bearing', 'Machine Steel Bearings', 'machine_shop', [['steel_ingot', 1]], [['bearing', 4]], 14, 'machine_tooling'),
  r('calibration_set', 'Make Calibration Set', 'machine_shop', [['steel_ingot', 1], ['glass_lens', 1], ['gear', 1]], [['calibration_set', 1]], 20, 'precision_measurement'),
  r('bulk_nails', 'Press Nails in Bulk', 'assembly_line', [['iron_ingot', 2]], [['nails', 24]], 10, 'assembly_lines'),
  r('bulk_machine_parts', 'Assemble Machine Parts in Batches', 'assembly_line', [['steel_ingot', 2], ['gear', 2], ['nails', 6], ['bolts', 4]], [['machine_parts', 4]], 24, 'assembly_lines'),
  r('bulk_cable', 'Insulate Cable in Bulk', 'assembly_line', [['copper_wire', 6], ['linen_cloth', 4]], [['insulated_cable', 6]], 12, 'assembly_lines'),
  r('steel_axe', 'Steel Axe', 'forge', [['steel_ingot', 3], ['planks', 2], ['rope', 1]], [['steel_axe', 1]], 10, 'advanced_metallurgy'),
  r('steel_pickaxe', 'Steel Pickaxe', 'forge', [['steel_ingot', 3], ['planks', 2], ['rope', 1]], [['steel_pickaxe', 1]], 10, 'advanced_metallurgy'),

  // ---- Age 14: Modern Technology ----
  r('silicon_wafer', 'Grow Silicon Wafer', 'electronics_bench', [['sand', 8], ['coke', 2], ['charcoal', 2]], [['silicon_wafer', 1]], 40, 'electronics',
    { method: 'Refine silica sand into ultra-pure silicon and slice it into thin wafers.', stages: ['Reduce sand to silicon', 'Purify', 'Draw a crystal and slice it'], note: 'A heavily simplified, game-scale model of semiconductor manufacture.' }),
  r('circuit_board', 'Assemble Circuit Boards', 'electronics_bench', [['silicon_wafer', 1], ['copper_wire', 4], ['ceramic_tile', 1]], [['circuit_board', 2]], 30, 'electronics'),
  r('controller_unit', 'Build Controller Unit', 'electronics_bench', [['circuit_board', 2], ['steel_ingot', 1], ['battery_cell', 1]], [['controller_unit', 1]], 36, 'automation_control'),

  // ---- Age 15: Advanced Scientific Research ----
  r('logic_unit', 'Assemble Logic Unit', 'electronics_bench', [['circuit_board', 4], ['silicon_wafer', 2], ['copper_wire', 8]], [['logic_unit', 1]], 60, 'research_computing'),
  r('alloy_steel', 'Smelt Alloy Steel', 'furnace', [['steel_ingot', 2], ['coke', 2], ['copper_ingot', 1]], [['alloy_steel', 2]], 36, 'advanced_materials'),
  r('composite_panel', 'Laminate Composite Panels', 'assembly_line', [['ceramic_tile', 4], ['alloy_steel', 1], ['linen_cloth', 2]], [['composite_panel', 2]], 30, 'advanced_materials'),
  r('research_core', 'Build Research Core', 'assembly_line', [['logic_unit', 2], ['composite_panel', 4], ['battery_cell', 4]], [['research_core', 1]], 90, 'high_energy_research'),
];
