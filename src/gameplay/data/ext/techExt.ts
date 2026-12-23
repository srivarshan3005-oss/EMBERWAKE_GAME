import type { EraId, StackSpec } from '../../contracts/types';
import type { TechDef } from '../tech';

const items = (...p: [string, number][]): StackSpec[] => p.map(([itemId, count]) => ({ itemId, count }));
type Unlocks = TechDef['unlocks'];
const t = (
  id: string, name: string, era: EraId, description: string, prereqs: string[], knowledgeCost: number, researchSeconds: number,
  unlocks: Unlocks, extra: Partial<Pick<TechDef, 'itemCost' | 'requiresStation' | 'milestone'>> = {},
): TechDef => ({ id, name, era, description, prereqs, knowledgeCost, researchSeconds, unlocks, ...extra });

/** Science & industry expansion technologies (Claude 4). Thematic ages are assigned in src/science/ages.ts. */
/** Balance pass: expansion costs are scaled so the full tree stays within reach of the knowledge sources. */
const COST_SCALE = 0.6;
const scaled = (list: TechDef[]): TechDef[] => list.map((x) => ({ ...x, knowledgeCost: Math.max(2, Math.round(x.knowledgeCost * COST_SCALE)) }));

export const EXT_TECH_DEFS: readonly TechDef[] = scaled([
  // ---- Age 1: Stone Age ----
  t('stone_lore', 'Stone Lore', 'survival', 'Which stones flake cleanly, which crumble: the first knowledge of materials.', [], 2, 20, { recipes: ['flint_knife'] }),
  t('natural_observation', 'Natural Observation', 'survival', 'Watching seasons, animals and weather teaches patterns worth remembering.', [], 2, 20, {}),

  // ---- Age 2: Primitive Tools ----
  t('cordage_craft', 'Cordage Craft', 'survival', 'Twisting fibres into twine opens the way to nets, snares and bindings.', ['stone_lore'], 3, 30, { recipes: ['twine'] }),
  t('hafting', 'Hafting', 'survival', 'Binding stone points to shafts makes weapons that last.', ['stone_lore', 'cordage_craft'], 4, 40, { recipes: ['flint_spear'] }),
  t('fishing_craft', 'Fishing Craft', 'survival', 'Nets and woven traps bring fish to the camp without a spear.', ['cordage_craft'], 4, 40, { recipes: ['fishing_net'], blueprints: ['fish_trap'] }),
  t('hunting_craft', 'Hunting Craft', 'survival', 'Snare lines catch small game while the hunters rest.', ['hafting', 'cordage_craft'], 5, 50, { blueprints: ['snare_line'] }),

  // ---- Age 3: Fire and Cooking ----
  t('cooking_methods', 'Cooking Methods', 'community', 'Roasting, stewing and stone hearths turn scarce food into real meals.', ['communal_hearth'], 5, 60, { recipes: ['hearty_skewer', 'berry_compote'], blueprints: ['cooking_hearth'] }),

  // ---- Age 4: Agriculture ----
  t('grain_milling', 'Grain Milling', 'community', 'Grinding grain into flour makes harvests go further and opens baking.', ['agriculture'], 6, 70, { recipes: ['grind_millet', 'hearth_loaf'], blueprints: ['quern'] }),
  t('crop_selection', 'Crop Selection', 'community', 'Saving seed from the best plants brings barley and beans into the fields.', ['agriculture', 'record_keeping'], 8, 80, { recipes: ['grind_barley', 'bean_stew'], crops: ['barley', 'legume'] }),

  // ---- Age 5: Pottery ----
  t('ceramic_glazing', 'Jars and Glazes', 'craftsmanship', 'Fired jars keep grain dry and liquids sealed.', ['pottery'], 8, 100, { recipes: ['clay_jar'], blueprints: ['pottery_cellar'] }, { requiresStation: 'research_table' }),
  t('kiln_mastery', 'Kiln Mastery', 'craftsmanship', 'Controlled firing wastes less fuel and breaks fewer pots.', ['pottery'], 10, 110, { recipes: ['strong_brick'] }, { requiresStation: 'research_table' }),
  t('textile_craft', 'Textile Craft', 'craftsmanship', 'A frame loom weaves cloth faster than any hand.', ['weaving', 'woodworking'], 10, 110, { recipes: ['weave_linen_bulk'], blueprints: ['loom'] }, { requiresStation: 'research_table' }),

  // ---- Age 6: Basic Chemistry ----
  t('lime_burning', 'Lime Burning', 'craftsmanship', 'Burnt limestone makes mortar, and mortar makes masonry houses.', ['pottery'], 12, 130, { recipes: ['quicklime', 'lime_mortar'], blueprints: ['masonry_house'] }, { requiresStation: 'research_table' }),
  t('salt_works', 'Salt Works', 'craftsmanship', 'Salt preserves meat and sharpens trade.', ['pottery', 'food_preservation'], 10, 110, { recipes: ['salted_meat'] }, { requiresStation: 'research_table' }),
  t('natural_chemistry', 'Natural Chemistry', 'craftsmanship', 'Fermentation and careful records turn kitchen tricks into method.', ['lime_burning', 'salt_works', 'ceramic_glazing'], 16, 160, { recipes: ['ferment_spirit'], blueprints: ['chemistry_bench'] }, { requiresStation: 'research_table' }),

  // ---- Age 7: Metallurgy ----
  t('bronze_casting', 'Bronze Casting', 'metallurgy', 'Copper and tin make an alloy harder than either.', ['copper_working'], 14, 170, { recipes: ['bronze_ingot', 'bronze_axe', 'bronze_pickaxe'] }, { itemCost: items(['tin_ore', 2]), requiresStation: 'research_table' }),
  t('coal_coking', 'Coal and Coke', 'metallurgy', 'Coal bakes into hot, clean-burning coke that frees more iron from ore.', ['iron_working'], 18, 190, { recipes: ['coke', 'iron_ingot_coke'] }, { itemCost: items(['coal', 4]), requiresStation: 'research_table' }),
  t('bellows_and_blast', 'Bellows and Blast', 'metallurgy', 'Forced air makes furnaces hotter and more productive.', ['smelting', 'weaving'], 16, 170, { recipes: ['bellows'], blueprints: ['blast_furnace'] }, { requiresStation: 'research_table' }),

  // ---- Age 8: Mechanical Engineering ----
  t('production_management', 'Production Management', 'engineering', 'Ledgers, shifts and standard work let a settlement run workshops without hands-on supervision.', ['craft_guild', 'structural_engineering'], 18, 200, { blueprints: ['workshop_yard'] }, { requiresStation: 'research_table' }),
  t('waterwheel_mechanics', 'Waterwheel Mechanics', 'engineering', 'Moving water turns a wheel and a wheel turns machines.', ['irrigation', 'structural_engineering'], 22, 230, { blueprints: ['waterwheel'] }, { itemCost: items(['gear', 2]), requiresStation: 'research_table' }),
  t('lathe_tooling', 'Lathe Tooling', 'engineering', 'A turning machine makes gears, bolts and axles true.', ['iron_working', 'structural_engineering'], 20, 220, { recipes: ['turn_gear', 'turn_bolts', 'turn_axle'], blueprints: ['treadle_lathe'] }, { itemCost: items(['iron_ingot', 3]), requiresStation: 'research_table' }),

  // ---- Age 9: Electricity ----
  t('electric_motor', 'Electric Motor', 'electrical', 'Magnetism in a coil of wire turns a shaft without fire or water.', ['electrical_grid', 'lathe_tooling'], 58, 420, { recipes: ['electric_motor'], blueprints: ['power_lathe'] }, { itemCost: items(['copper_wire', 8], ['steel_ingot', 1]), requiresStation: 'laboratory' }),
  t('dynamo_generators', 'Dynamo Generators', 'electrical', 'Banked batteries and wind turbines stabilise a growing grid.', ['power_storage', 'electric_motor'], 60, 440, { blueprints: ['battery_bank', 'wind_turbine'] }, { requiresStation: 'laboratory' }),

  // ---- Age 10: Communication ----
  t('signal_fires', 'Signal Fires', 'engineering', 'A tended beacon speaks across valleys when the people are far apart.', ['record_keeping', 'structural_engineering'], 16, 170, { blueprints: ['signal_beacon'] }, { requiresStation: 'research_table' }),
  t('printing_press', 'Printing Press', 'engineering', 'Movable type multiplies manuals faster than any scribe.', ['papermaking', 'mechanical_principles'], 26, 260, { recipes: ['type_set', 'print_manual'], blueprints: ['printing_house'] }, { requiresStation: 'research_table' }),
  t('telegraph_network', 'Telegraph Network', 'electrical', 'Wires carry coded messages across great distances.', ['electric_distribution', 'printing_press'], 62, 450, { blueprints: ['telegraph_office'] }, { requiresStation: 'laboratory' }),

  // ---- Age 11: Transportation ----
  t('wheel_and_axle', 'Wheel and Axle', 'engineering', 'Carts carry what backs cannot.', ['woodworking', 'structural_engineering'], 16, 170, { recipes: ['cart_wheel', 'handcart'], blueprints: ['cartwright_shed'] }, { requiresStation: 'research_table' }),
  t('road_building', 'Road Building', 'engineering', 'Graded, mortared roads with waystations shorten every journey.', ['wheel_and_axle', 'lime_burning'], 20, 210, { blueprints: ['waystation'] }, { requiresStation: 'research_table' }),
  t('shipwright', 'Shipwright Craft', 'engineering', 'Sail canvas and rigging prepare the settlement for seagoing voyages.', ['textile_craft', 'structural_engineering'], 22, 230, { recipes: ['sail_canvas'] }, { requiresStation: 'research_table' }),
  t('rail_network', 'Rail Network', 'industrial', 'Steel rails and powered cars bind distant towns together.', ['industrial_age', 'steam_power'], 120, 700, { recipes: ['rail_car'], blueprints: ['railway_station'] }, { requiresStation: 'laboratory' }),

  // ---- Age 12: Medicine ----
  t('apothecary_practice', 'Apothecary Practice', 'scientific', 'A dedicated apothecary shop steeps remedies from bark and herb.', ['medicine'], 38, 340, { recipes: ['willow_extract'], blueprints: ['apothecary_shop'] }, { itemCost: items(['willow_bark', 4], ['clay_jar', 2]), requiresStation: 'laboratory' }),
  t('anatomy_study', 'Anatomy Study', 'scientific', 'Careful observation of how the body is built guides every later cure.', ['medicine'], 40, 350, { recipes: ['splint'] }, { requiresStation: 'laboratory' }),
  t('antiseptics', 'Antiseptics', 'scientific', 'Clean hands, clean cloth and a strong spirit keep wounds from turning bad.', ['anatomy_study', 'natural_chemistry'], 44, 380, { recipes: ['antiseptic_wash'] }, { itemCost: items(['grain_spirit', 2]), requiresStation: 'laboratory' }),
  t('pharmacology', 'Pharmacology', 'scientific', 'Concentrating the active part of a remedy makes it reliable.', ['antiseptics', 'apothecary_practice'], 50, 420, { recipes: ['concentrated_extract'] }, { requiresStation: 'laboratory' }),
  t('surgical_practice', 'Surgical Practice', 'scientific', 'Steel instruments and stitches turn grave injuries into treatable ones.', ['pharmacology', 'advanced_metallurgy'], 56, 460, { recipes: ['surgical_set', 'suture_kit'], blueprints: ['medical_ward'] }, { itemCost: items(['steel_ingot', 2]), requiresStation: 'laboratory' }),
  t('restoration_studies', 'Restoration Studies', 'scientific', 'The Emberwake sleepers can be woken, but only by those who understand how life holds on. Unlocks the Ember Rite.', ['pharmacology', 'public_health'], 70, 540, { recipes: ['restoration_litter', 'ember_draught'], blueprints: ['revival_bay'] }, { itemCost: items(['emberbloom', 4], ['herbal_tincture', 2]), requiresStation: 'laboratory' }),
  t('restoration_stabilization', 'Restoration Stabilisation', 'electrical', 'Instruments that watch a waking body steady the Ember Rite. Unlocks the Stabilised Rite.', ['restoration_studies', 'power_storage'], 76, 560, { recipes: ['restoration_monitor', 'stabilized_draught'] }, { itemCost: items(['battery_cell', 1], ['concentrated_extract', 2]), requiresStation: 'laboratory' }),
  t('restoration_mastery', 'Restoration Mastery', 'electrical', 'Tuned instruments and circuitry allow the Concord Rite, waking several sleepers at once.', ['restoration_stabilization', 'electronics'], 96, 640, { recipes: ['concord_draught'], blueprints: ['revival_hall'] }, { itemCost: items(['circuit_board', 2], ['stabilized_draught', 1]), requiresStation: 'laboratory' }),

  // ---- Age 13: Advanced Manufacturing ----
  t('steam_power', 'Steam Power', 'electrical', 'Boilers and valves turn fuel into steady mechanical and electrical power.', ['mechanical_drive', 'advanced_metallurgy'], 74, 520, { blueprints: ['steam_engine_house'] }, { itemCost: items(['steam_valve', 1]), requiresStation: 'laboratory' }),
  t('machine_tooling', 'Machine Tooling', 'electrical', 'Powered precision tooling cuts bearings and parts to a standard.', ['lathe_tooling', 'mechanical_drive'], 72, 500, { recipes: ['bearing'], blueprints: ['tool_works'] }, { itemCost: items(['steel_ingot', 2]), requiresStation: 'laboratory' }),
  t('precision_measurement', 'Precision Measurement', 'electrical', 'Gauges and calibrated lenses let makers repeat a part exactly.', ['machine_tooling', 'optics'], 70, 480, { recipes: ['calibration_set'] }, { itemCost: items(['glass_lens', 1]), requiresStation: 'laboratory' }),
  t('assembly_lines', 'Assembly Lines', 'industrial', 'Staged, powered work lines produce parts in volume.', ['machine_tooling', 'electric_distribution'], 100, 620, { recipes: ['bulk_nails', 'bulk_machine_parts', 'bulk_cable'], blueprints: ['assembly_hall'] }, { itemCost: items(['machine_parts', 2], ['electric_motor', 1]), requiresStation: 'laboratory' }),

  // ---- Age 14: Modern Technology ----
  t('electronics', 'Electronics', 'industrial', 'Silicon wafers and printed circuits make small, precise controllers possible.', ['electric_lighting', 'precision_measurement'], 105, 680, { recipes: ['silicon_wafer', 'circuit_board'], blueprints: ['electronics_bench'] }, { itemCost: items(['copper_wire', 8], ['glass', 2]), requiresStation: 'laboratory' }),
  t('radio_communication', 'Radio Communication', 'industrial', 'Radio reaches the whole continent without a single wire.', ['telegraph_network', 'electronics'], 110, 700, { blueprints: ['radio_tower'] }, { itemCost: items(['circuit_board', 2]), requiresStation: 'laboratory' }),
  t('automation_control', 'Automation and Control', 'industrial', 'Controllers let machines run themselves and report faults.', ['assembly_lines', 'electronics'], 120, 720, { recipes: ['controller_unit'], blueprints: ['control_center'] }, { itemCost: items(['circuit_board', 2]), requiresStation: 'laboratory' }),

  // ---- Age 15: Advanced Scientific Research ----
  t('research_computing', 'Research Computing', 'industrial', 'Programmable logic multiplies what one researcher can compute.', ['electronics', 'scientific_revolution'], 130, 760, { recipes: ['logic_unit'], blueprints: ['computation_hall'] }, { itemCost: items(['circuit_board', 4]), requiresStation: 'laboratory' }),
  t('advanced_materials', 'Advanced Materials', 'industrial', 'Alloys and laminates reach strengths no single material can.', ['electronics', 'coal_coking', 'advanced_metallurgy'], 125, 740, { recipes: ['alloy_steel', 'composite_panel'] }, { itemCost: items(['steel_ingot', 4], ['ceramic_tile', 4]), requiresStation: 'laboratory' }),
  t('high_energy_research', 'High-Energy Research', 'industrial', 'Instrument-grade research cores open the frontier of physics.', ['research_computing', 'advanced_materials', 'solar_energy'], 160, 820, { recipes: ['research_core'], blueprints: ['grand_laboratory'] }, { itemCost: items(['logic_unit', 1], ['composite_panel', 2]), requiresStation: 'laboratory' }),
  t('restoration_of_civilization', 'Restoration of Civilization', 'industrial', 'Every craft and cure, gathered at last in one place: light the Dawn Beacon and call the world home.', ['high_energy_research', 'restoration_mastery', 'radio_communication', 'automation_control', 'rail_network'], 220, 900, { blueprints: ['dawn_beacon'] }, { itemCost: items(['research_core', 1], ['composite_panel', 4], ['concord_draught', 1]), requiresStation: 'laboratory', milestone: false }),
]);

/**
 * Extra unlocks attached to existing technologies so every older era also gains new gameplay.
 * Merged into TECH_DEFS at load time; the original definitions stay untouched in tech.ts.
 */
export const TECH_UNLOCK_PATCHES: Readonly<Record<string, Partial<Unlocks>>> = {
  chemistry: { recipes: ['glass_flask', 'reagent_salts'] },
  smelting: { recipes: ['mill_crush_copper'] },
  pottery: { recipes: ['temper_clay'] },
  advanced_metallurgy: { recipes: ['steel_axe', 'steel_pickaxe'] },
};
