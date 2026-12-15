import type { EraId, StackSpec, StationId } from '../contracts/types';
import { EXT_EXPERIMENT_DEFS } from './ext/experimentsExt';

export interface ExperimentDef {
  id: string;
  name: string;
  description: string;
  /** Player-facing protocol shown before the experiment is run. */
  procedure: string;
  /** Expected observable result; presented as a hypothesis, not guaranteed truth. */
  expectedObservation: string;
  /** Scientific interpretation unlocked by a successful run. */
  conclusion: string;
  era: EraId;
  station: StationId;
  requiredTech?: string;
  inputs: readonly StackSpec[];
  /** Knowledge for the first successful run. Repeats give `knowledge * REPEAT_FACTOR`. */
  knowledge: number;
  /** Items handed back on every run (cuttings, charcoal, etc). */
  rewards?: readonly StackSpec[];
}

export const REPEAT_FACTOR = 0.3;

const s = (...p: [string, number][]): StackSpec[] => p.map(([itemId, count]) => ({ itemId, count }));

const BASE_EXPERIMENT_DEFS: readonly ExperimentDef[] = [
  { id: 'friction_fire', name: 'Friction Fire Trials', description: 'Compare woods and fibres for starting a flame.', procedure: 'Use the same dry fibre bundle and compare two wood samples under similar conditions.', expectedObservation: 'Finer, drier tinder should catch more readily than damp or coarse material.', conclusion: 'Moisture and surface area strongly affect ignition.', era: 'survival', station: 'hand', inputs: s(['wood', 2], ['plant_fiber', 1]), knowledge: 3 },
  { id: 'stone_knapping', name: 'Stone Knapping', description: 'Study how flint fractures.', procedure: 'Compare fresh fracture surfaces and the shape of flakes from different strike angles.', expectedObservation: 'Brittle stone tends to form sharp edges and curved fracture surfaces.', conclusion: 'Controlled fracture can produce useful cutting edges.', era: 'survival', station: 'hand', inputs: s(['stone', 2], ['flint', 1]), knowledge: 3 },
  { id: 'berry_tasting', name: 'Foraging Survey', description: 'Catalogue which berries and herbs are safe.', procedure: 'Record appearance, habitat and observed wildlife interactions; do not taste unidentified plants.', expectedObservation: 'Plant traits and habitat provide clues but do not prove edibility.', conclusion: 'Reliable foraging requires identification and cautious records.', era: 'survival', station: 'hand', inputs: s(['berries', 3], ['healing_herb', 1]), knowledge: 2 },
  { id: 'germination_study', name: 'Germination Study', description: 'Track how seeds sprout.', procedure: 'Keep seed type, moisture and light consistent; compare germination over several days.', expectedObservation: 'Viable seeds swell and produce a root before the shoot.', conclusion: 'Germination depends on viable seed and suitable moisture, temperature and oxygen.', era: 'community', station: 'research_table', requiredTech: 'record_keeping', inputs: s(['millet_seed', 2]), knowledge: 5 },
  { id: 'clay_firing', name: 'Clay Firing Test', description: 'Learn how heat changes clay.', procedure: 'Compare an air-dried sample with a kiln-fired sample after both have cooled.', expectedObservation: 'Fired clay becomes harder and does not return to plastic clay when wetted.', conclusion: 'Firing creates an irreversible ceramic transformation.', era: 'community', station: 'campfire', requiredTech: 'record_keeping', inputs: s(['clay', 2]), knowledge: 5 },
  { id: 'ore_assay', name: 'Ore Assay', description: 'Test ore purity.', procedure: 'Compare ore fragments by visible mineral content and record the mass of sorted material.', expectedObservation: 'A sorted sample contains less visibly barren rock than the starting material.', conclusion: 'Mechanical beneficiation can improve feed quality before smelting.', era: 'metallurgy', station: 'workbench', requiredTech: 'smelting', inputs: s(['copper_ore', 1]), knowledge: 8, rewards: s(['stone', 1]) },
  { id: 'lever_balance', name: 'Lever and Balance', description: 'Measure how leverage multiplies force.', procedure: 'Change the distance between pivot and load while keeping the effort point recorded.', expectedObservation: 'A longer effort arm reduces the force needed for the same load, over a greater distance.', conclusion: 'Levers trade movement distance for force advantage.', era: 'engineering', station: 'research_table', requiredTech: 'structural_engineering', inputs: s(['planks', 2], ['rope', 1]), knowledge: 12, rewards: s(['planks', 1]) },
  { id: 'lens_grinding', name: 'Lens Grinding', description: 'Shape glass to bend light.', procedure: 'Compare a curved transparent sample with a flat sample while viewing a distant edge.', expectedObservation: 'A curved surface changes the apparent size and position of the viewed object.', conclusion: 'Surface curvature controls refraction and optical power.', era: 'scientific', station: 'laboratory', requiredTech: 'scientific_method', inputs: s(['glass', 2]), knowledge: 20 },
  { id: 'reaction_survey', name: 'Reaction Survey', description: 'Observe how substances react.', procedure: 'Record starting materials and visible changes separately; change only one variable between trials.', expectedObservation: 'Some combinations produce measurable changes in colour, texture or temperature.', conclusion: 'Controlled comparisons help distinguish reaction evidence from coincidence.', era: 'scientific', station: 'laboratory', requiredTech: 'scientific_method', inputs: s(['charcoal', 2], ['copper_ore', 1]), knowledge: 25 },
  { id: 'stone_skin_survey', name: 'Stone Skin Survey', description: 'Examine a sample taken from a petrified sleeper.', procedure: 'Compare the sample against ordinary rock: scratch hardness, water absorption and how it breaks under a light tap.', expectedObservation: 'The sample is softer and more porous than rock, with faint organic layering visible at the fracture.', conclusion: 'The sleepers are encased, not replaced: living structure persists beneath a mineral shell.', era: 'community', station: 'research_table', inputs: s(['stone_sample', 1]), knowledge: 6 },
];

export const EXPERIMENT_DEFS: readonly ExperimentDef[] = [...BASE_EXPERIMENT_DEFS, ...EXT_EXPERIMENT_DEFS];
