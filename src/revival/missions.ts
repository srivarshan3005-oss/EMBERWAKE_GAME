import type { CivMetricId, Facts, MissionDef, MissionObjective, MissionReward } from './types';
import { ROSTER } from './roster';

const o = (x: MissionObjective): MissionObjective => x;

/** Original narrative: the player wakes in a world of stone sleepers and rebuilds a civilization from the first revival. */
const MAIN: MissionDef[] = [
  { id: 'main_sleepers', title: 'The Sleepers in the Grass', category: 'main', giver: 'Journal', requires: [],
    text: 'The world is wrong. People stand in the fields, in the groves and along the shore — and every one of them is stone. Find the sleeper near the camp and look closely.',
    outro: 'She is warm to the touch, somehow. Not dead. Waiting.',
    objectives: [o({ kind: 'discover', count: 1, label: 'Find a petrified human' })],
    reward: { knowledge: 3, lore: 'the_stilling', text: 'You begin a record of the sleepers.' },
    cutsceneStart: ['Grey light. A horizon with no smoke on it.', 'Across the grass, a figure stands too still to be alive.'],
    cutsceneEnd: ['Beneath your palm the stone is faintly warm.', 'Whatever this is, it is not death.'] },
  { id: 'main_stone_skin', title: 'A Question of Stone', category: 'main', giver: 'Journal', requires: ['main_sleepers'],
    text: 'You cannot wake someone you do not understand. Take a tissue sample, build a research table and learn what the stone is made of.',
    outro: 'Stone outside, life within. The shell can be softened — with the right chemistry.',
    objectives: [o({ kind: 'sample', count: 1, label: 'Take a tissue sample from a sleeper' }), o({ kind: 'tech', techId: 'petrification_studies', label: 'Research Petrification Studies' }), o({ kind: 'experiment', experimentId: 'stone_skin_survey', label: 'Run the Stone Skin Survey' })],
    reward: { knowledge: 6, lore: 'stone_skin', items: [{ itemId: 'healing_herb', qty: 6 }] } },
  { id: 'main_first_waking', title: 'The First Waking', category: 'main', giver: 'Journal', requires: ['main_stone_skin'],
    text: 'Build a Revival Basin, brew a restoration fluid from medicinal herbs and wake the first sleeper. Prepare food, water and a place to rest first: the woken will be starving.',
    outro: 'She breathes. She coughs. She asks about the barley. You are no longer alone.',
    objectives: [o({ kind: 'build', blueprintId: 'revival_basin', count: 1, label: 'Build a Revival Basin' }), o({ kind: 'tech', techId: 'revival_fluid', label: 'Research Restoration Fluid' }), o({ kind: 'revive', count: 1, label: 'Wake the first sleeper' })],
    reward: { knowledge: 8, lore: 'the_first_woken', reputation: 8, text: 'Your first neighbour.' },
    cutsceneEnd: ['The stone crazes, then sheds like dried clay.', 'A cough. A gasp. A voice, rough from disuse.', '"Is it… morning?"'] },
  { id: 'main_hands', title: 'Hands for the Hearth', category: 'main', giver: 'Journal', requires: ['main_first_waking'],
    text: 'One survivor is a miracle; four are a settlement. Wake more sleepers, make sure there is housing for them and keep them fed.',
    outro: 'People bring skills, opinions and appetites. The camp begins to sound like one.',
    objectives: [o({ kind: 'revive', count: 4, label: 'Wake 4 people' }), o({ kind: 'metric', metric: 'housing', value: 50, label: 'Raise housing to 50' }), o({ kind: 'metric', metric: 'food', value: 35, label: 'Raise food to 35' })],
    reward: { knowledge: 8, reputation: 8, stockpile: [{ itemId: 'wood', qty: 20 }, { itemId: 'stone', qty: 12 }] } },
  { id: 'main_table', title: 'A Table for Many', category: 'main', giver: 'Journal', requires: ['main_hands'],
    text: 'A growing settlement must eat. Build farms, store food and get people working: gatherers, farmers, builders and a healer.',
    outro: 'The first harvest feast is small and loud and perfect.',
    objectives: [o({ kind: 'population', count: 6, label: 'Reach a population of 6' }), o({ kind: 'build', blueprintId: 'farm_plot', count: 2, label: 'Build 2 farm plots' }), o({ kind: 'job', job: 'farmer', count: 1, label: 'Have a farmer working' })],
    reward: { knowledge: 10, reputation: 8, items: [{ itemId: 'flatbread', qty: 6 }] } },
  { id: 'main_learning', title: 'Teachers and Healers', category: 'main', giver: 'Journal', requires: ['main_table'],
    text: 'Skills die with people unless they are taught. Build a schoolhouse and a clinic; let teachers train the young and healers tend the weak.',
    outro: 'Lessons in the morning, medicine at noon: the first sign of a civilisation.',
    objectives: [o({ kind: 'build', blueprintId: 'schoolhouse', count: 1, label: 'Build a Schoolhouse' }), o({ kind: 'build', blueprintId: 'clinic', count: 1, label: 'Build a Healing Clinic' }), o({ kind: 'metric', metric: 'education', value: 25, label: 'Raise education to 25' })],
    reward: { knowledge: 14, reputation: 10, items: [{ itemId: 'paper', qty: 6 }] } },
  { id: 'main_pattern', title: 'The Pattern in the Stone', category: 'main', giver: 'Wystan Pike', requires: ['main_hands'],
    text: 'The sleepers are not scattered. Search the seven regions and plot where they stand; the lines may point to the answer.',
    outro: 'The sleepers lie along long, straight lines between the regions: somebody placed them.',
    objectives: [o({ kind: 'discover', count: 10, label: 'Find 10 sleepers' }), o({ kind: 'regions', count: 5, label: 'Visit 5 regions' })],
    reward: { knowledge: 17, lore: 'meridian_pattern', reputation: 8 } },
  { id: 'main_reach', title: 'Voices of the Reach', category: 'main', giver: 'Journal', requires: ['main_pattern'],
    text: 'The lines converge on the Forgotten Reach. Reach the sealed vault and find those who guarded it.',
    outro: 'The vault holds the oldest sleepers — and the answer to why.',
    objectives: [o({ kind: 'discover', count: 1, label: 'Find a sleeper in the Forgotten Reach', region: 'forgotten_reach' }), o({ kind: 'discover', count: 16, label: 'Find 16 sleepers' })],
    reward: { knowledge: 21, lore: 'stilling_mechanism', reputation: 10 },
    cutsceneStart: ['Cold stone. Old stone. A door that has not opened in a very long time.'] },
  { id: 'main_refined', title: 'The Refined Art', category: 'main', giver: 'Journal', requires: ['main_learning'],
    text: 'The worst-damaged sleepers will not wake to simple herbal fluid. Learn restorative chemistry, refine the fluid and bring back someone from the brink.',
    outro: 'A shattered statue wakes whole. Science has earned its keep.',
    objectives: [o({ kind: 'tech', techId: 'restorative_chemistry', label: 'Research Restorative Chemistry' }), o({ kind: 'revive', count: 1, condition: 'cracked', label: 'Wake a cracked sleeper' })],
    reward: { knowledge: 25, reputation: 12, items: [{ itemId: 'refined_revival_fluid', qty: 1 }] } },
  { id: 'main_town', title: 'A Town Remembers', category: 'main', giver: 'Journal', requires: ['main_learning', 'main_reach'],
    text: 'Raise a real town. Roads, a hall, water for everyone and a settlement that can stand through a bad winter.',
    outro: 'At dusk the town lights come on, one house after another.',
    objectives: [o({ kind: 'tier', tier: 4, label: 'Reach settlement tier 4 (Town)' }), o({ kind: 'population', count: 14, label: 'Reach a population of 14' }), o({ kind: 'metric', metric: 'infrastructure', value: 30, label: 'Raise infrastructure to 30' })],
    reward: { knowledge: 29, reputation: 15, stockpile: [{ itemId: 'planks', qty: 20 }] } },
  { id: 'main_cradle', title: 'The Cradle Protocol', category: 'main', giver: 'Idris Valmont', requires: ['main_town', 'main_refined'],
    text: 'The ancient scholars left instructions. Wake the elder who guards the lattice door and learn what the Stilling was for.',
    outro: 'The sleepers were a promise: wake us when the ground is warm and the fields are green. You kept it.',
    objectives: [o({ kind: 'talk', characterId: 'idris_valmont', label: 'Speak with Idris Valmont' }), o({ kind: 'revive', count: 12, label: 'Wake 12 people' })],
    reward: { knowledge: 35, lore: 'cradle_protocol', reputation: 15 },
    cutsceneEnd: ['The elder reads a page aloud, slowly.', '"Wake us when the ground is warm and the fields are green."'] },
  { id: 'main_long_waking', title: 'The Long Waking', category: 'main', giver: 'Journal', requires: ['main_cradle'],
    text: 'Wake everyone you can reach and build a civilisation worthy of them. When the last sleeper wakes and the town stands, the Stilling ends.',
    outro: 'The ground is warm. The fields are green. Humanity is awake.',
    objectives: [o({ kind: 'revive', count: ROSTER.length, label: `Wake all ${ROSTER.length} sleepers` }), o({ kind: 'tier', tier: 6, label: 'Reach settlement tier 6' })],
    reward: { knowledge: 50, lore: 'the_long_waking', reputation: 30, text: 'The Stilling is over.' },
    cutsceneEnd: ['Smoke rises from a dozen chimneys.', 'Somewhere, a child is laughing. Somewhere, someone is arguing about bread.', 'Humanity is awake.'] },
];
const SIDE: MissionDef[] = [
  { id: 'side_fed_rested', title: 'Fed and Rested', category: 'side', giver: 'Community', requires: ['main_first_waking'],
    text: 'Make sure nobody starves: keep a comfortable food reserve and enough beds.', outro: 'Full bellies and warm beds make friendly people.',
    objectives: [o({ kind: 'stock', item: 'food', count: 20, label: 'Hold 20 food' }), o({ kind: 'metric', metric: 'housing', value: 60, label: 'Raise housing to 60' })], reward: { reputation: 5, knowledge: 4 } },
  { id: 'side_clean_water', title: 'Clean Water', category: 'settlement', giver: 'Community', requires: ['main_hands'],
    text: 'Build a cistern or well so everyone has water.', outro: 'Cool, clean water. Things look better already.',
    objectives: [o({ kind: 'metric', metric: 'water', value: 55, label: 'Raise water to 55' })], reward: { reputation: 5, stockpile: [{ itemId: 'stone', qty: 10 }] } },
  { id: 'side_safe_nights', title: 'Safe Nights', category: 'settlement', giver: 'Community', requires: ['main_hands'],
    text: 'Raise the settlement\'s safety so people sleep without fear.', outro: 'The night is only dark now.',
    objectives: [o({ kind: 'metric', metric: 'safety', value: 45, label: 'Raise safety to 45' })], reward: { reputation: 6, knowledge: 5 } },
  { id: 'side_road_crews', title: 'Road Crews', category: 'settlement', giver: 'Community', requires: ['main_table'],
    text: 'Lay paved roads between the buildings so carts and feet move faster.', outro: 'The paving stones ring under every footstep.',
    objectives: [o({ kind: 'build', blueprintId: 'paved_road', count: 4, label: 'Lay 4 road segments' })], reward: { reputation: 5, stockpile: [{ itemId: 'stone', qty: 20 }] } },
  { id: 'side_trade_a_skill', title: 'Teach a Trade', category: 'side', giver: 'Community', requires: ['main_learning'],
    text: 'Get a teacher working so apprentices can learn quickly.', outro: 'The first apprentice finishes a clean joint.',
    objectives: [o({ kind: 'event', name: 'revival:lesson', count: 3, label: 'Hold 3 lessons' })], reward: { knowledge: 8, reputation: 5 } },
  { id: 'side_peace_talks', title: 'Peace Talks', category: 'side', giver: 'Community', requires: ['main_table'],
    text: 'Disagreements will happen. Resolve a conflict between two neighbours.', outro: 'A handshake, grudgingly, then not so grudgingly.',
    objectives: [o({ kind: 'event', name: 'revival:conflictResolved', count: 1, label: 'Resolve a conflict' })], reward: { reputation: 8, knowledge: 4 } },
  { id: 'side_harvest_feast', title: 'The Harvest Feast', category: 'side', giver: 'Community', requires: ['main_table'],
    text: 'Hold a feast so everyone can celebrate being alive.', outro: 'Songs, stories and too much bread.',
    objectives: [o({ kind: 'event', name: 'social:event', count: 1, label: 'Hold a feast' })], reward: { reputation: 8, knowledge: 3 } },
  { id: 'side_friends', title: 'Friends in Stone Country', category: 'side', giver: 'Community', requires: ['main_hands'],
    text: 'Make friends: build trust with three of the people you have woken.', outro: 'You are no longer the only one who knows everyone\'s name.',
    objectives: [o({ kind: 'friends', count: 3, label: 'Befriend 3 people' })], reward: { reputation: 6, knowledge: 5 } },
];

const EXPLORE: MissionDef[] = [
  { id: 'exp_silverflow', title: 'Along the Silverflow', category: 'exploration', giver: 'Journal', requires: ['main_hands'],
    text: 'Follow the river basin. People worked these banks once, and some of them are standing there still.', outro: 'Channels, reeds and patient stone faces, all marked on the map.',
    objectives: [o({ kind: 'discover', count: 2, label: 'Find 2 sleepers in Silverflow Basin', region: 'silverflow_basin' })], reward: { knowledge: 6, reputation: 4 } },
  { id: 'exp_survey_plains', title: 'Survey the Plains', category: 'exploration', giver: 'Journal', requires: ['main_sleepers'],
    text: 'Walk the wide plains and note any figures standing in the grass.', outro: 'You return with a notebook full of coordinates.',
    objectives: [o({ kind: 'discover', count: 1, label: 'Find a sleeper on the Sunken Plains', region: 'sunken_plains' })], reward: { knowledge: 4, reputation: 3 } },
  { id: 'exp_coastline', title: 'The Wrecked Coast', category: 'exploration', giver: 'Journal', requires: ['main_hands'],
    text: 'Follow the coast and search the wrecks for survivors.', outro: 'Salt-stained stone figures, still reaching for the sea.',
    objectives: [o({ kind: 'discover', count: 2, label: 'Find 2 sleepers on the Endless Coast', region: 'endless_coast' })], reward: { knowledge: 6, reputation: 4 } },
  { id: 'exp_mountain_mines', title: 'Mines of the Highlands', category: 'exploration', giver: 'Journal', requires: ['main_hands'],
    text: 'The old mines of the Ironback Highlands may hold craftspeople still at their benches.', outro: 'The mountains keep their people well.',
    objectives: [o({ kind: 'discover', count: 3, label: 'Find 3 sleepers in the Ironback Highlands', region: 'ironback_highlands' })], reward: { knowledge: 8, reputation: 4 } },
  { id: 'exp_wetlands', title: 'Mist and Reeds', category: 'exploration', giver: 'Journal', requires: ['main_hands'],
    text: 'Search the mist-wrapped wetlands for healers and trappers.', outro: 'Moss on stone shoulders; mist on stone lashes.',
    objectives: [o({ kind: 'discover', count: 3, label: 'Find 3 sleepers in the Mistveil Wetlands', region: 'mistveil_wetlands' })], reward: { knowledge: 8, reputation: 4 } },
];

const SCIENCE: MissionDef[] = [
  { id: 'sci_samples', title: 'Gather Evidence', category: 'science', giver: 'Journal', requires: ['main_stone_skin'],
    text: 'Collect tissue samples from three different sleepers to compare how the stone shell varies.', outro: 'The shell varies with age and place; the tissue beneath does not.',
    objectives: [o({ kind: 'sample', count: 3, label: 'Take 3 tissue samples' })], reward: { knowledge: 10 } },
  { id: 'sci_fluid_batch', title: 'A Steady Supply', category: 'science', giver: 'Journal', requires: ['main_first_waking'],
    text: 'Keep a reserve of restoration fluid so waking a new sleeper never waits on a brewing day.', outro: 'A shelf of clay jars, each labelled in a careful hand.',
    objectives: [o({ kind: 'stock', item: 'revival_fluid', count: 3, label: 'Hold 3 doses of restoration fluid' })], reward: { knowledge: 8, items: [{ itemId: 'healing_herb', qty: 8 }] } },
  { id: 'sci_lab', title: 'A Proper Laboratory', category: 'science', giver: 'Journal', requires: ['main_learning'],
    text: 'Build a real laboratory with glass and gear for deeper work.', outro: 'Glass catches the lamp-light on every shelf.',
    objectives: [o({ kind: 'tech', techId: 'scientific_method', label: 'Research the Scientific Method' }), o({ kind: 'build', blueprintId: 'laboratory', count: 1, label: 'Build a Laboratory' })], reward: { knowledge: 15, reputation: 6 } },
];

/** Character missions are generated from each roster entry's personal mission. */
const CHARACTER: MissionDef[] = ROSTER.filter((c) => c.personal).map((c) => {
  const p = c.personal!;
  return {
    id: `char_${p.id}`, title: p.title, category: 'character' as const, giver: c.name, text: p.text, outro: p.reward.text ?? `${c.name} is grateful.`,
    requires: [], needsCharacter: c.id, objectives: p.objectives, reward: p.reward,
  };
});

export const MISSIONS: readonly MissionDef[] = [...MAIN, ...SIDE, ...EXPLORE, ...SCIENCE, ...CHARACTER];
export const MISSION_BY_ID: ReadonlyMap<string, MissionDef> = new Map(MISSIONS.map((m) => [m.id, m]));

export interface ObjectiveProgress { current: number; target: number; done: boolean; label: string }

export function evaluateObjective(obj: MissionObjective, f: Facts): ObjectiveProgress {
  const clamp = (current: number, target: number): ObjectiveProgress => ({ current: Math.min(current, target), target, done: current >= target, label: obj.label });
  switch (obj.kind) {
    case 'discover': {
      if (obj.characterId) return clamp(f.discovered.has(obj.characterId) ? 1 : 0, 1);
      if (obj.region) return clamp(f.discoveredByRegion.get(obj.region) ?? 0, obj.count);
      return clamp(f.discovered.size, obj.count);
    }
    case 'regions': return clamp(f.regionsVisited, obj.count);
    case 'revive': {
      if (obj.characterId) return clamp(f.revived.has(obj.characterId) ? 1 : 0, 1);
      if (obj.condition) return clamp(f.revivedConditions.get(obj.condition) ?? 0, obj.count);
      return clamp(f.revived.size, obj.count);
    }
    case 'population': return clamp(f.population, obj.count);
    case 'tech': return clamp(f.techs.has(obj.techId) ? 1 : 0, 1);
    case 'build': return clamp(f.builds.get(obj.blueprintId) ?? 0, obj.count);
    case 'metric': return clamp(f.metrics[obj.metric as CivMetricId] ?? 0, obj.value);
    case 'stock': return clamp(f.stock(obj.item), obj.count);
    case 'talk': return clamp(f.talked.has(obj.characterId) ? 1 : 0, 1);
    case 'sample': return clamp(f.samples, obj.count);
    case 'experiment': return clamp(f.experiments.has(obj.experimentId) ? 1 : 0, 1);
    case 'event': return clamp(f.events.get(obj.name) ?? 0, obj.count);
    case 'tier': return clamp(f.tier, obj.tier);
    case 'job': return clamp(f.jobs.get(obj.job) ?? 0, obj.count);
    case 'friends': return clamp(f.friends, obj.count);
  }
}

export type { MissionReward };
