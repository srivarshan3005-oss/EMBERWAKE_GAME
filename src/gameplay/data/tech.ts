import type { EraId, StackSpec, StationId } from '../contracts/types';
import { EXT_TECH_DEFS, TECH_UNLOCK_PATCHES } from './ext/techExt';

export interface TechDef {
  id: string;
  name: string;
  era: EraId;
  description: string;
  prereqs: readonly string[];
  /** Knowledge points spent when research starts. */
  knowledgeCost: number;
  /** Materials consumed when research starts. */
  itemCost?: readonly StackSpec[];
  researchSeconds: number;
  /** A completed settlement station of this kind must exist for research to progress. */
  requiresStation?: StationId;
  /** Completing a milestone advances the player's era. */
  milestone?: boolean;
  unlocks: { recipes?: readonly string[]; blueprints?: readonly string[]; crops?: readonly string[] };
}

const items = (...p: [string, number][]): StackSpec[] => p.map(([itemId, count]) => ({ itemId, count }));

const BASE_TECH_DEFS: readonly TechDef[] = [
  // --- Survival ---
  { id: 'fire_control', name: 'Fire Control', era: 'survival', description: 'Reliable fire-making and charcoal burning.', prereqs: [], knowledgeCost: 3, researchSeconds: 30, unlocks: { recipes: ['charcoal'] } },
  { id: 'foraging_lore', name: 'Foraging Lore', era: 'survival', description: 'Which plants heal and which harm.', prereqs: [], knowledgeCost: 3, researchSeconds: 30, unlocks: { recipes: ['poultice'] } },
  { id: 'communal_hearth', name: 'Communal Hearth', era: 'survival', description: 'A shared fire turns survivors into a community.', prereqs: ['fire_control', 'foraging_lore'], knowledgeCost: 8, researchSeconds: 60, milestone: true, unlocks: { blueprints: ['storage_chest'] } },
  // --- Community ---
  { id: 'agriculture', name: 'Agriculture', era: 'community', description: 'Sowing, watering and harvesting crops.', prereqs: ['communal_hearth'], knowledgeCost: 6, researchSeconds: 90, unlocks: { blueprints: ['farm_plot'], crops: ['millet', 'tuber', 'flax', 'healing_herb'], recipes: ['flatbread', 'compost'] } },
  { id: 'shelter_building', name: 'Shelter Building', era: 'community', description: 'Durable thatched dwellings.', prereqs: ['communal_hearth'], knowledgeCost: 6, researchSeconds: 90, unlocks: { blueprints: ['thatch_hut'] } },
  { id: 'food_preservation', name: 'Food Preservation', era: 'community', description: 'Drying keeps meat through lean seasons.', prereqs: ['communal_hearth'], knowledgeCost: 4, researchSeconds: 60, unlocks: { blueprints: ['drying_rack'], recipes: ['dried_meat'] } },
  { id: 'record_keeping', name: 'Record Keeping', era: 'community', description: 'Marks and tallies so knowledge outlives memory.', prereqs: ['communal_hearth'], knowledgeCost: 4, researchSeconds: 60, unlocks: { blueprints: ['research_table'] } },
  { id: 'village_charter', name: 'Village Charter', era: 'community', description: 'Shared rules and shared tools.', prereqs: ['agriculture', 'shelter_building', 'record_keeping'], knowledgeCost: 12, researchSeconds: 120, requiresStation: 'research_table', milestone: true, unlocks: { blueprints: ['workbench'] } },
  // --- Craftsmanship ---
  { id: 'woodworking', name: 'Woodworking', era: 'craftsmanship', description: 'Planks, joinery and proper houses.', prereqs: ['village_charter'], knowledgeCost: 8, researchSeconds: 120, requiresStation: 'research_table', unlocks: { recipes: ['planks'], blueprints: ['wooden_house'] } },
  { id: 'pottery', name: 'Pottery', era: 'craftsmanship', description: 'Fired clay and kilns.', prereqs: ['village_charter'], knowledgeCost: 8, researchSeconds: 120, requiresStation: 'research_table', unlocks: { recipes: ['shape_clay_brick', 'dry_clay_brick', 'fired_brick'], blueprints: ['kiln'] } },
  { id: 'weaving', name: 'Weaving', era: 'craftsmanship', description: 'Spinning flax into cloth.', prereqs: ['village_charter'], knowledgeCost: 8, researchSeconds: 120, requiresStation: 'research_table', unlocks: { recipes: ['linen_cloth', 'linen_tunic'] } },
  { id: 'craft_guild', name: 'Craft Guild', era: 'craftsmanship', description: 'Specialised trades share a workshop culture.', prereqs: ['woodworking', 'pottery', 'weaving'], knowledgeCost: 16, researchSeconds: 180, requiresStation: 'research_table', milestone: true, unlocks: { blueprints: ['storehouse'] } },
  // --- Metallurgy ---
  { id: 'smelting', name: 'Smelting', era: 'metallurgy', description: 'Coaxing metal from ore.', prereqs: ['craft_guild'], knowledgeCost: 12, itemCost: items(['copper_ore', 2]), researchSeconds: 180, requiresStation: 'research_table', unlocks: { recipes: ['crush_copper_ore', 'copper_ingot'], blueprints: ['furnace'] } },
  { id: 'copper_working', name: 'Copper Working', era: 'metallurgy', description: 'Copper tools outlast stone.', prereqs: ['smelting'], knowledgeCost: 12, itemCost: items(['copper_ingot', 3]), researchSeconds: 180, requiresStation: 'research_table', unlocks: { recipes: ['copper_axe', 'copper_pickaxe'] } },
  { id: 'iron_working', name: 'Iron Working', era: 'metallurgy', description: 'Hotter fires, harder metal.', prereqs: ['copper_working'], knowledgeCost: 18, itemCost: items(['iron_ore', 3]), researchSeconds: 240, requiresStation: 'research_table', unlocks: { recipes: ['iron_ingot', 'iron_axe', 'iron_pickaxe'], blueprints: ['forge'] } },
  { id: 'metal_age', name: 'Metal Age', era: 'metallurgy', description: 'Metal becomes the backbone of the settlement.', prereqs: ['iron_working'], knowledgeCost: 24, itemCost: items(['iron_ingot', 4]), researchSeconds: 240, requiresStation: 'research_table', milestone: true, unlocks: { recipes: ['nails'] } },
  // --- Engineering ---
  { id: 'structural_engineering', name: 'Structural Engineering', era: 'engineering', description: 'Towers, wells and load-bearing design.', prereqs: ['metal_age'], knowledgeCost: 18, itemCost: items(['planks', 6], ['nails', 10]), researchSeconds: 240, requiresStation: 'research_table', unlocks: { blueprints: ['watchtower', 'well'] } },
  { id: 'irrigation', name: 'Irrigation', era: 'engineering', description: 'Channels that keep fields wet.', prereqs: ['metal_age'], knowledgeCost: 18, itemCost: items(['planks', 4], ['stone', 10]), researchSeconds: 240, requiresStation: 'research_table', unlocks: { blueprints: ['irrigation_channel'] } },
  { id: 'mechanical_principles', name: 'Mechanical Principles', era: 'engineering', description: 'Gears, levers and glassmaking.', prereqs: ['structural_engineering', 'irrigation'], knowledgeCost: 30, itemCost: items(['planks', 4], ['iron_ingot', 4]), researchSeconds: 300, requiresStation: 'research_table', milestone: true, unlocks: { recipes: ['gear', 'plant_ash', 'glass'] } },
  // --- Scientific ---
  { id: 'scientific_method', name: 'Scientific Method', era: 'scientific', description: 'Hypothesis, experiment, repeat.', prereqs: ['mechanical_principles'], knowledgeCost: 30, itemCost: items(['glass', 2]), researchSeconds: 300, requiresStation: 'research_table', unlocks: { blueprints: ['laboratory'] } },
  { id: 'chemistry', name: 'Chemistry', era: 'scientific', description: 'Substances and their reactions.', prereqs: ['scientific_method'], knowledgeCost: 36, itemCost: items(['glass', 3], ['charcoal', 4]), researchSeconds: 360, requiresStation: 'laboratory', unlocks: {} },
  { id: 'medicine', name: 'Medicine', era: 'scientific', description: 'Reliable remedies from medicinal plants.', prereqs: ['scientific_method'], knowledgeCost: 36, itemCost: items(['healing_herb', 6], ['glass', 2]), researchSeconds: 360, requiresStation: 'laboratory', unlocks: { recipes: ['herbal_tincture'] } },
  { id: 'scientific_revolution', name: 'Scientific Revolution', era: 'scientific', description: 'Systematic inquiry reshapes civilization.', prereqs: ['chemistry', 'medicine'], knowledgeCost: 50, itemCost: items(['glass', 6], ['gear', 4], ['copper_ingot', 6]), researchSeconds: 420, requiresStation: 'laboratory', milestone: true, unlocks: {} },

  // Stillfall revival chain: the scientific route back to a living humanity.
  { id: 'revival_science', name: 'Revival Science', era: 'community', description: 'Study how plant compounds loosen the mineral crust left by the Stillfall.', prereqs: ['communal_hearth'], knowledgeCost: 6, researchSeconds: 60, unlocks: { recipes: ['thaw_tonic'] } },
  { id: 'thaw_refinement', name: 'Thaw Refinement', era: 'community', description: 'Concentrate thaw compounds to reach deeper layers of stone.', prereqs: ['revival_science', 'record_keeping'], knowledgeCost: 10, researchSeconds: 90, unlocks: { recipes: ['thaw_serum'] } },
  { id: 'deep_revival', name: 'Deep Revival', era: 'scientific', description: 'Laboratory-grade preparations that can revive the most deeply petrified.', prereqs: ['thaw_refinement', 'medicine'], knowledgeCost: 40, researchSeconds: 300, requiresStation: 'laboratory', unlocks: { recipes: ['thaw_elixir'] } },

  // Frontier expansion: 20 additional technologies from civic engineering to industry.
  { id: 'fortification', name: 'Fortification', era: 'engineering', description: 'Design walls and gated approaches that protect a growing settlement.', prereqs: ['structural_engineering'], knowledgeCost: 22, itemCost: items(['stone', 12], ['nails', 6]), researchSeconds: 260, requiresStation: 'research_table', unlocks: { recipes: ['cement'], blueprints: ['stone_wall', 'fortified_gate', 'spike_trap'] } },
  { id: 'bridge_engineering', name: 'Bridge Engineering', era: 'engineering', description: 'Span streams and ravines with load-bearing timber and stone.', prereqs: ['structural_engineering'], knowledgeCost: 24, itemCost: items(['planks', 8], ['rope', 4]), researchSeconds: 280, requiresStation: 'research_table', unlocks: { blueprints: ['bridge_crossing'] } },
  { id: 'food_logistics', name: 'Food Logistics', era: 'engineering', description: 'Organize harvests, storage and distribution before scarcity begins.', prereqs: ['agriculture', 'food_preservation'], knowledgeCost: 22, researchSeconds: 240, requiresStation: 'research_table', unlocks: { blueprints: ['granary'] } },
  { id: 'commerce', name: 'Civic Commerce', era: 'engineering', description: 'Standard measures and fair markets connect distant settlements.', prereqs: ['village_charter', 'craft_guild'], knowledgeCost: 26, researchSeconds: 280, requiresStation: 'research_table', unlocks: { blueprints: ['market_hall'] } },
  { id: 'horticulture', name: 'Protected Horticulture', era: 'scientific', description: 'Extend the growing season with controlled soil and glass shelters.', prereqs: ['agriculture', 'scientific_method'], knowledgeCost: 32, researchSeconds: 320, requiresStation: 'laboratory', unlocks: { recipes: ['biofertilizer'], blueprints: ['greenhouse'] } },
  { id: 'food_science', name: 'Food Science', era: 'scientific', description: 'Use heat, airflow and sealed storage to make safer trail food.', prereqs: ['chemistry', 'food_preservation'], knowledgeCost: 30, researchSeconds: 300, requiresStation: 'laboratory', unlocks: { recipes: ['preserved_ration'], blueprints: ['smokehouse'] } },
  { id: 'papermaking', name: 'Papermaking and Records', era: 'craftsmanship', description: 'Turn plant fibre into durable records for maps, laws and research.', prereqs: ['weaving', 'record_keeping'], knowledgeCost: 16, researchSeconds: 190, requiresStation: 'research_table', unlocks: { recipes: ['paper', 'ink'], blueprints: ['archive_library'] } },
  { id: 'optics', name: 'Optical Craft', era: 'scientific', description: 'Grind clear lenses to observe tiny details and distant landmarks.', prereqs: ['scientific_method', 'mechanical_principles'], knowledgeCost: 34, researchSeconds: 340, requiresStation: 'laboratory', unlocks: { recipes: ['glass_lens'] } },
  { id: 'cartography', name: 'Surveying and Cartography', era: 'scientific', description: 'Record terrain, water and routes as reliable shared knowledge.', prereqs: ['optics', 'papermaking'], knowledgeCost: 38, researchSeconds: 360, requiresStation: 'research_table', unlocks: { recipes: ['survey_chart'], blueprints: ['observatory'] } },
  { id: 'water_sanitation', name: 'Water Sanitation', era: 'scientific', description: 'Filter water and reduce risks from unsafe sources.', prereqs: ['chemistry', 'medicine'], knowledgeCost: 36, researchSeconds: 340, requiresStation: 'laboratory', unlocks: { recipes: ['water_filter'] } },
  { id: 'public_health', name: 'Public Health', era: 'scientific', description: 'Coordinate prevention, field treatment and community care.', prereqs: ['medicine', 'water_sanitation'], knowledgeCost: 42, researchSeconds: 380, requiresStation: 'laboratory', unlocks: { recipes: ['medicine_kit'], blueprints: ['field_hospital'] } },
  { id: 'advanced_metallurgy', name: 'Advanced Metallurgy', era: 'scientific', description: 'Control carbon and heat to produce stronger steel and ceramics.', prereqs: ['iron_working', 'chemistry'], knowledgeCost: 48, itemCost: items(['iron_ingot', 3]), researchSeconds: 420, requiresStation: 'laboratory', unlocks: { recipes: ['steel_ingot', 'ceramic_tile'] } },
  { id: 'electrical_grid', name: 'Electrical Principles', era: 'electrical', description: 'Generate, conduct and measure useful electrical power; the first working grid marks the industrial transition.', prereqs: ['scientific_revolution', 'advanced_metallurgy'], knowledgeCost: 70, itemCost: items(['copper_ingot', 6], ['glass', 4]), researchSeconds: 520, requiresStation: 'laboratory', milestone: true, unlocks: { recipes: ['copper_wire'], blueprints: ['generator_shed'] } },
  { id: 'power_storage', name: 'Electrical Storage', era: 'electrical', description: 'Store energy in repeatable battery cells for later use.', prereqs: ['electrical_grid'], knowledgeCost: 62, itemCost: items(['copper_wire', 4]), researchSeconds: 460, requiresStation: 'laboratory', unlocks: { recipes: ['battery_cell'] } },
  { id: 'electric_distribution', name: 'Power Distribution', era: 'electrical', description: 'Insulate conductors and distribute power safely across a settlement.', prereqs: ['electrical_grid', 'power_storage'], knowledgeCost: 64, itemCost: items(['copper_wire', 4], ['linen_cloth', 4]), researchSeconds: 480, requiresStation: 'laboratory', unlocks: { recipes: ['insulated_cable'], blueprints: ['power_pylon'] } },
  { id: 'electric_lighting', name: 'Electric Lighting', era: 'electrical', description: 'Make safe light sources and emergency signals for night travel.', prereqs: ['electric_distribution'], knowledgeCost: 56, researchSeconds: 420, requiresStation: 'laboratory', unlocks: { recipes: ['signal_flare'], blueprints: ['street_lamp'] } },
  { id: 'hydropower', name: 'Hydropower', era: 'electrical', description: 'Use moving water to drive useful mechanical work.', prereqs: ['mechanical_principles', 'electrical_grid'], knowledgeCost: 66, itemCost: items(['gear', 3], ['planks', 6]), researchSeconds: 500, requiresStation: 'laboratory', unlocks: { blueprints: ['watermill'] } },
  { id: 'mechanical_drive', name: 'Precision Mechanical Drive', era: 'electrical', description: 'Combine tuned gears and valves into reliable mechanisms.', prereqs: ['advanced_metallurgy', 'electrical_grid'], knowledgeCost: 68, itemCost: items(['steel_ingot', 2]), researchSeconds: 500, requiresStation: 'laboratory', unlocks: { recipes: ['gearbox', 'steam_valve'], blueprints: ['windmill', 'clocktower'] } },
  { id: 'solar_energy', name: 'Solar Energy', era: 'electrical', description: 'Convert sunlight into stored energy with a maintainable solar array.', prereqs: ['optics', 'power_storage'], knowledgeCost: 72, itemCost: items(['glass_lens', 1], ['battery_cell', 1]), researchSeconds: 540, requiresStation: 'laboratory', unlocks: { recipes: ['solar_cell'], blueprints: ['solar_array'] } },
  { id: 'industrial_age', name: 'Industrial Age', era: 'industrial', description: 'Coordinate steel, precision machines and electrification into advanced civic infrastructure.', prereqs: ['electric_lighting', 'hydropower', 'mechanical_drive', 'solar_energy'], knowledgeCost: 110, itemCost: items(['steel_ingot', 6], ['gearbox', 1]), researchSeconds: 720, requiresStation: 'laboratory', unlocks: { recipes: ['machine_parts', 'rail_component'], blueprints: ['rail_depot', 'machine_workshop', 'civic_monument'] } },
  // --- Revival & restoration branch (Claude 5) ---
  { id: 'petrification_studies', name: 'Petrification Studies', era: 'community', description: 'Study the stone skin of the sleepers: what it is made of and how it holds a person in stasis.', prereqs: ['record_keeping'], knowledgeCost: 6, researchSeconds: 80, requiresStation: 'research_table', unlocks: { blueprints: ['revival_basin'] } },
  { id: 'revival_fluid', name: 'Restoration Fluid', era: 'community', description: 'A herbal infusion that softens the stone crust and wakes dormant tissue. Needs only what a careful forager can gather: herbs, charcoal and clay.', prereqs: ['petrification_studies', 'foraging_lore'], knowledgeCost: 10, researchSeconds: 120, requiresStation: 'research_table', unlocks: { recipes: ['revival_fluid'] } },
  { id: 'communal_education', name: 'Communal Education', era: 'craftsmanship', description: 'Teachers, slates and shared lessons: knowledge that spreads faster than any one mind.', prereqs: ['village_charter'], knowledgeCost: 12, researchSeconds: 120, requiresStation: 'research_table', unlocks: { blueprints: ['schoolhouse'] } },
  { id: 'field_medicine', name: 'Field Medicine', era: 'craftsmanship', description: 'Clean cloth, rest and attentive care for the newly woken and the injured.', prereqs: ['village_charter', 'petrification_studies'], knowledgeCost: 14, researchSeconds: 140, requiresStation: 'research_table', unlocks: { blueprints: ['clinic'] } },
  { id: 'civic_works', name: 'Civic Works', era: 'craftsmanship', description: 'Laid roads, shared halls and common supplies make a camp into a town.', prereqs: ['craft_guild'], knowledgeCost: 18, researchSeconds: 160, requiresStation: 'research_table', unlocks: { blueprints: ['paved_road', 'community_hall', 'water_cistern'] } },
  { id: 'cooperative_manufacturing', name: 'Cooperative Manufacturing', era: 'engineering', description: 'Divide the work, standardise the parts, and let a crew build in a day what one person builds in a week.', prereqs: ['iron_working', 'civic_works'], knowledgeCost: 26, researchSeconds: 240, requiresStation: 'research_table', unlocks: { blueprints: ['manufactory'] } },
  { id: 'restorative_chemistry', name: 'Restorative Chemistry', era: 'scientific', description: 'Refine the restoration fluid and mend cracked stone so that even badly damaged sleepers can be woken.', prereqs: ['revival_fluid', 'chemistry', 'medicine'], knowledgeCost: 40, researchSeconds: 340, requiresStation: 'laboratory', unlocks: { recipes: ['refined_revival_fluid'], blueprints: ['restoration_lab'] } },
];

/** Orders techs so every tech comes after its prerequisites, keeping authored order otherwise. */
function dependencyOrdered(list: readonly TechDef[]): TechDef[] {
  const placed = new Set<string>();
  const out: TechDef[] = [];
  let pending = [...list];
  while (pending.length) {
    const next = pending.filter((t) => t.prereqs.every((p) => placed.has(p)));
    if (!next.length) { out.push(...pending); break; } // cycles are reported by validateTechTree
    // Keep the original relative order: place only the first ready tech per pass.
    const first = next[0] as TechDef;
    out.push(first);
    placed.add(first.id);
    pending = pending.filter((t) => t !== first);
  }
  return out;
}

/** Base technologies with expansion unlock patches, followed by the science & industry expansion (dependency ordered). */
export const TECH_DEFS: readonly TechDef[] = dependencyOrdered([
  ...BASE_TECH_DEFS.map((t) => {
    const patch = TECH_UNLOCK_PATCHES[t.id];
    if (!patch) return t;
    return { ...t, unlocks: { recipes: [...(t.unlocks.recipes ?? []), ...(patch.recipes ?? [])], blueprints: [...(t.unlocks.blueprints ?? []), ...(patch.blueprints ?? [])], crops: [...(t.unlocks.crops ?? []), ...(patch.crops ?? [])] } };
  }),
  ...EXT_TECH_DEFS,
]);
