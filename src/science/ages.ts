import type { TechDef } from '@/gameplay/data/tech';

export interface AgeDef {
  id: string;
  index: number;
  name: string;
  summary: string;
  /** Techs that must all be researched to complete the age. */
  core: readonly string[];
  /** Every tech belonging to the age (core included). */
  techs: readonly string[];
  /** Reward on completion. */
  reward: { knowledge: number; perk: string };
}

const age = (index: number, id: string, name: string, summary: string, core: string[], techs: string[], knowledge: number, perk: string): AgeDef => ({
  id, index, name, summary, core, techs: [...new Set([...core, ...techs])], reward: { knowledge: Math.round(knowledge * 1.5), perk },
});

/** The 15 technology ages. They are thematic chapters: each unlocks real recipes, structures and effects. */
export const AGE_DEFS: readonly AgeDef[] = [
  age(1, 'stone_age', 'Stone Age', 'Read the stones and the seasons.', ['stone_lore', 'natural_observation'], [], 4, 'Curious Mind: +5% knowledge from every discovery'),
  age(2, 'primitive_tools', 'Primitive Tools', 'Twine, hafting and traps.', ['cordage_craft', 'hafting'], ['fishing_craft', 'hunting_craft'], 6, 'Practised Hands: +5% crafting speed'),
  age(3, 'fire_cooking', 'Fire and Cooking', 'Fire becomes light, warmth and meals.', ['fire_control', 'communal_hearth', 'cooking_methods'], ['foraging_lore', 'food_preservation', 'revival_science'], 8, 'Hearth Keepers: fuel burns 5% slower'),
  age(4, 'agriculture', 'Agriculture', 'Fields, mills and a settled village.', ['agriculture', 'village_charter'], ['shelter_building', 'record_keeping', 'grain_milling', 'crop_selection', 'irrigation', 'food_logistics', 'horticulture', 'thaw_refinement', 'petrification_studies', 'revival_fluid'], 10, 'Settled Life: +5% research speed'),
  age(5, 'pottery', 'Pottery', 'Clay, kilns, looms and the craft guild.', ['pottery', 'craft_guild'], ['woodworking', 'weaving', 'ceramic_glazing', 'kiln_mastery', 'textile_craft', 'commerce', 'communal_education', 'field_medicine', 'civic_works'], 12, 'Guild Skills: +5% crafting speed'),
  age(6, 'basic_chemistry', 'Basic Chemistry', 'Lime, salt, spirit and the scientific method.', ['natural_chemistry', 'chemistry'], ['lime_burning', 'salt_works', 'scientific_method', 'food_science'], 16, 'Lab Discipline: +5% knowledge from experiments'),
  age(7, 'metallurgy', 'Metallurgy', 'Copper, bronze, iron and steel.', ['metal_age', 'advanced_metallurgy'], ['smelting', 'copper_working', 'iron_working', 'bronze_casting', 'coal_coking', 'bellows_and_blast'], 20, 'Furnace Craft: fuel burns 5% slower'),
  age(8, 'mechanical_engineering', 'Mechanical Engineering', 'Gears, wheels of water and managed workshops.', ['mechanical_principles', 'production_management'], ['structural_engineering', 'fortification', 'bridge_engineering', 'waterwheel_mechanics', 'lathe_tooling', 'cooperative_manufacturing'], 24, 'Foremen: +5% production speed'),
  age(9, 'electricity', 'Electricity', 'Current, motors and a settlement grid.', ['electrical_grid', 'power_storage'], ['scientific_revolution', 'electric_distribution', 'electric_lighting', 'hydropower', 'electric_motor', 'dynamo_generators'], 30, 'Linemen: +5% power output'),
  age(10, 'communication', 'Communication', 'Paper, print, beacons and wires.', ['papermaking', 'printing_press', 'signal_fires'], ['cartography', 'telegraph_network'], 28, 'News Travels: +5% knowledge from discoveries'),
  age(11, 'transportation', 'Transportation', 'Carts, roads and ships.', ['wheel_and_axle', 'road_building'], ['shipwright', 'rail_network'], 24, 'Good Roads: +4% travel speed'),
  age(12, 'medicine', 'Medicine', 'Remedies, hygiene and the Ember Rite.', ['medicine', 'public_health', 'restoration_studies'], ['water_sanitation', 'apothecary_practice', 'anatomy_study', 'antiseptics', 'pharmacology', 'surgical_practice', 'restoration_stabilization', 'restoration_mastery', 'deep_revival', 'restorative_chemistry'], 36, 'Healers: +10% healing from medicine'),
  age(13, 'advanced_manufacturing', 'Advanced Manufacturing', 'Steam, precision tooling and assembly lines.', ['mechanical_drive', 'assembly_lines'], ['steam_power', 'machine_tooling', 'precision_measurement'], 40, 'Industry: +10% production speed'),
  age(14, 'modern_technology', 'Modern Technology', 'Solar, electronics, radio and automation.', ['industrial_age', 'electronics'], ['solar_energy', 'radio_communication', 'automation_control'], 50, 'Automation: +10% production speed'),
  age(15, 'advanced_research', 'Advanced Scientific Research', 'Computing, new materials and the Dawn Beacon.', ['research_computing', 'advanced_materials'], ['optics', 'high_energy_research', 'restoration_of_civilization'], 80, 'Frontier Science: +10% research speed'),
];

export const AGE_BY_ID: ReadonlyMap<string, AgeDef> = new Map(AGE_DEFS.map((a) => [a.id, a]));
const TECH_AGE = new Map<string, AgeDef>();
for (const a of AGE_DEFS) for (const t of a.techs) TECH_AGE.set(t, a);

export function ageOfTech(techId: string): AgeDef | undefined { return TECH_AGE.get(techId); }

export interface AgeProgress { age: AgeDef; coreDone: number; coreTotal: number; techsDone: number; techsTotal: number; complete: boolean }

export function ageProgress(done: ReadonlySet<string>): AgeProgress[] {
  return AGE_DEFS.map((a) => {
    const coreDone = a.core.filter((t) => done.has(t)).length;
    return { age: a, coreDone, coreTotal: a.core.length, techsDone: a.techs.filter((t) => done.has(t)).length, techsTotal: a.techs.length, complete: coreDone === a.core.length };
  });
}

/** The earliest age whose core is not finished: where the settlement's learning is currently focused. */
export function focusAge(done: ReadonlySet<string>): AgeDef | null {
  return ageProgress(done).find((p) => !p.complete)?.age ?? null;
}

/** Ages missing assignments, for content validation. */
export function validateAges(techs: readonly TechDef[]): string[] {
  const errors: string[] = [];
  const ids = new Set(techs.map((t) => t.id));
  for (const t of techs) if (!TECH_AGE.has(t.id)) errors.push(`tech ${t.id} has no age`);
  const seen = new Map<string, string>();
  for (const a of AGE_DEFS) {
    for (const t of a.techs) {
      if (!ids.has(t)) errors.push(`${a.id}: unknown tech ${t}`);
      if (seen.has(t)) errors.push(`${t} in both ${seen.get(t)} and ${a.id}`);
      seen.set(t, a.id);
    }
    if (!a.core.length) errors.push(`${a.id}: no core techs`);
  }
  return errors;
}
