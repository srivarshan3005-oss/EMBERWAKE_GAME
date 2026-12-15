import type { StackSpec } from '@/gameplay/contracts/types';

export type EffectKind = 'researchSpeed' | 'craftSpeed' | 'fuelEfficiency' | 'productionSpeed' | 'powerOutput' | 'healing' | 'revivalSuccess' | 'knowledgeGain' | 'travelSpeed';
export interface TechEffect { kind: EffectKind; value: number }

export const EFFECT_LABELS: Readonly<Record<EffectKind, string>> = {
  researchSpeed: 'research speed', craftSpeed: 'crafting speed', fuelEfficiency: 'fuel efficiency', productionSpeed: 'machine output speed',
  powerOutput: 'power generation', healing: 'healing from medicine', revivalSuccess: 'revival success chance', knowledgeGain: 'knowledge earned', travelSpeed: 'travel speed',
};

const e = (kind: EffectKind, value: number): TechEffect => ({ kind, value });

/** Passive bonuses granted by researching a technology. */
export const TECH_EFFECTS: Readonly<Record<string, readonly TechEffect[]>> = {
  natural_observation: [e('knowledgeGain', 0.05)],
  cordage_craft: [e('craftSpeed', 0.03)],
  cooking_methods: [e('fuelEfficiency', 0.1)],
  record_keeping: [e('knowledgeGain', 0.05)],
  crop_selection: [e('knowledgeGain', 0.03)],
  kiln_mastery: [e('fuelEfficiency', 0.1)],
  textile_craft: [e('craftSpeed', 0.03)],
  scientific_method: [e('researchSpeed', 0.1)],
  bellows_and_blast: [e('fuelEfficiency', 0.1)],
  production_management: [e('productionSpeed', 0.1)],
  papermaking: [e('knowledgeGain', 0.05)],
  printing_press: [e('researchSpeed', 0.05)],
  wheel_and_axle: [e('travelSpeed', 0.04)],
  road_building: [e('travelSpeed', 0.05)],
  rail_network: [e('travelSpeed', 0.06)],
  anatomy_study: [e('healing', 0.1)],
  antiseptics: [e('healing', 0.1)],
  pharmacology: [e('healing', 0.15)],
  surgical_practice: [e('healing', 0.15), e('revivalSuccess', 0.04)],
  restoration_stabilization: [e('revivalSuccess', 0.06)],
  restoration_mastery: [e('revivalSuccess', 0.06)],
  scientific_revolution: [e('researchSpeed', 0.15)],
  dynamo_generators: [e('powerOutput', 0.1)],
  electric_distribution: [e('powerOutput', 0.05)],
  machine_tooling: [e('productionSpeed', 0.1)],
  precision_measurement: [e('productionSpeed', 0.05), e('knowledgeGain', 0.05)],
  assembly_lines: [e('productionSpeed', 0.15)],
  automation_control: [e('productionSpeed', 0.2), e('powerOutput', 0.05)],
  solar_energy: [e('powerOutput', 0.1)],
  research_computing: [e('researchSpeed', 0.25), e('knowledgeGain', 0.1)],
  high_energy_research: [e('researchSpeed', 0.3)],
  advanced_materials: [e('productionSpeed', 0.1)],
};

/** Passive bonuses granted when every core technology of an age is complete. */
export const AGE_EFFECTS: Readonly<Record<string, readonly TechEffect[]>> = {
  stone_age: [e('knowledgeGain', 0.05)],
  primitive_tools: [e('craftSpeed', 0.05)],
  fire_cooking: [e('fuelEfficiency', 0.05)],
  agriculture: [e('researchSpeed', 0.05)],
  pottery: [e('craftSpeed', 0.05)],
  basic_chemistry: [e('knowledgeGain', 0.05)],
  metallurgy: [e('fuelEfficiency', 0.05)],
  mechanical_engineering: [e('productionSpeed', 0.05)],
  electricity: [e('powerOutput', 0.05)],
  communication: [e('knowledgeGain', 0.05)],
  transportation: [e('travelSpeed', 0.04)],
  medicine: [e('healing', 0.1)],
  advanced_manufacturing: [e('productionSpeed', 0.1)],
  modern_technology: [e('productionSpeed', 0.1)],
  advanced_research: [e('researchSpeed', 0.1)],
};

export interface RefinementLevel { knowledge: number; items: readonly StackSpec[]; effect: TechEffect }
export interface RefinementDef {
  id: string;
  name: string;
  description: string;
  /** Technology that must be researched before the refinement can be started. */
  tech: string;
  levels: readonly RefinementLevel[];
}

const it = (...p: [string, number][]): StackSpec[] => p.map(([itemId, count]) => ({ itemId, count }));
const lv = (knowledge: number, items: StackSpec[], kind: EffectKind, value: number): RefinementLevel => ({ knowledge, items, effect: e(kind, value) });

/** Improving existing technology: repeatable upgrades paid for with knowledge and materials. */
export const REFINEMENT_DEFS: readonly RefinementDef[] = [
  { id: 'ref_hearth', name: 'Hearth Insulation', description: 'Clay-lined fire pits waste less heat.', tech: 'cooking_methods',
    levels: [lv(6, it(['clay', 4]), 'fuelEfficiency', 0.05), lv(10, it(['fired_brick', 4]), 'fuelEfficiency', 0.05), lv(16, it(['ceramic_tile', 4]), 'fuelEfficiency', 0.05)] },
  { id: 'ref_tools', name: 'Workshop Layout', description: 'Tools at hand, benches at the right height: crafts finish sooner.', tech: 'village_charter',
    levels: [lv(8, it(['planks', 4]), 'craftSpeed', 0.05), lv(14, it(['rope', 4], ['nails', 10]), 'craftSpeed', 0.05), lv(22, it(['gear', 4]), 'craftSpeed', 0.05)] },
  { id: 'ref_notes', name: 'Lab Notebook Standards', description: 'Consistent notes make experiments pay off more.', tech: 'record_keeping',
    levels: [lv(6, it(['plant_fiber', 6]), 'knowledgeGain', 0.04), lv(12, it(['paper', 4]), 'knowledgeGain', 0.04), lv(20, it(['paper', 8], ['ink', 2]), 'knowledgeGain', 0.04)] },
  { id: 'ref_study_room', name: 'Study Room', description: 'A quiet, well-lit corner makes long research hours bearable.', tech: 'papermaking',
    levels: [lv(14, it(['paper', 4]), 'researchSpeed', 0.05), lv(24, it(['glass', 2], ['paper', 6]), 'researchSpeed', 0.05), lv(38, it(['glass_lens', 2]), 'researchSpeed', 0.05)] },
  { id: 'ref_furnace', name: 'Furnace Lining', description: 'Better refractory lining holds heat and saves fuel.', tech: 'smelting',
    levels: [lv(12, it(['fired_brick', 6]), 'fuelEfficiency', 0.05), lv(20, it(['fired_brick', 10], ['clay', 6]), 'fuelEfficiency', 0.05), lv(32, it(['ceramic_tile', 8]), 'fuelEfficiency', 0.05)] },
  { id: 'ref_line_flow', name: 'Line Balancing', description: 'Smooth out the slowest step so machines never wait.', tech: 'production_management',
    levels: [lv(18, it(['planks', 6], ['rope', 4]), 'productionSpeed', 0.05), lv(30, it(['gear', 6]), 'productionSpeed', 0.05), lv(46, it(['bearing', 6]), 'productionSpeed', 0.05)] },
  { id: 'ref_remedy', name: 'Dispensary Standards', description: 'Standard measures make every remedy dependable.', tech: 'apothecary_practice',
    levels: [lv(30, it(['clay_jar', 4]), 'healing', 0.05), lv(46, it(['glass_flask', 4]), 'healing', 0.05), lv(64, it(['surgical_set', 1]), 'healing', 0.05)] },
  { id: 'ref_wiring', name: 'Grid Maintenance', description: 'Tighter joints and cleaner contacts waste less current.', tech: 'electrical_grid',
    levels: [lv(40, it(['copper_wire', 6]), 'powerOutput', 0.05), lv(60, it(['insulated_cable', 6]), 'powerOutput', 0.05), lv(84, it(['circuit_board', 2]), 'powerOutput', 0.05)] },
  { id: 'ref_revival', name: 'Revival Protocol Review', description: 'Review every past attempt to tighten the Rite.', tech: 'restoration_studies',
    levels: [lv(60, it(['concentrated_extract', 2]), 'revivalSuccess', 0.03), lv(90, it(['antiseptic_wash', 4], ['linen_cloth', 4]), 'revivalSuccess', 0.03), lv(130, it(['circuit_board', 2]), 'revivalSuccess', 0.03)] },
  { id: 'ref_calibration', name: 'Instrument Calibration', description: 'Regular calibration keeps every measurement honest.', tech: 'precision_measurement',
    levels: [lv(70, it(['calibration_set', 1]), 'knowledgeGain', 0.04), lv(100, it(['calibration_set', 1], ['glass_lens', 2]), 'researchSpeed', 0.05), lv(140, it(['logic_unit', 1]), 'knowledgeGain', 0.05)] },
];

export type EffectTotals = Record<EffectKind, number>;

export function emptyTotals(): EffectTotals {
  return { researchSpeed: 0, craftSpeed: 0, fuelEfficiency: 0, productionSpeed: 0, powerOutput: 0, healing: 0, revivalSuccess: 0, knowledgeGain: 0, travelSpeed: 0 };
}

export interface EffectSources {
  researched: ReadonlySet<string>;
  completeAges: ReadonlySet<string>;
  refinementLevels: ReadonlyMap<string, number>;
  /** Extra bonuses (e.g. revived specialists). */
  extra?: readonly TechEffect[];
}

export function computeEffects(src: EffectSources): EffectTotals {
  const t = emptyTotals();
  const add = (list: readonly TechEffect[] | undefined): void => { for (const x of list ?? []) t[x.kind] += x.value; };
  for (const id of src.researched) add(TECH_EFFECTS[id]);
  for (const id of src.completeAges) add(AGE_EFFECTS[id]);
  for (const r of REFINEMENT_DEFS) {
    const level = Math.min(src.refinementLevels.get(r.id) ?? 0, r.levels.length);
    for (let i = 0; i < level; i++) add([(r.levels[i] as RefinementLevel).effect]);
  }
  add(src.extra);
  return t;
}

export function describeEffects(list: readonly TechEffect[]): string {
  return list.map((x) => `+${Math.round(x.value * 100)}% ${EFFECT_LABELS[x.kind]}`).join(', ');
}
