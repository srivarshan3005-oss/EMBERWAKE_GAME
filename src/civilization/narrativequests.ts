import type { Cond } from './conditions';
import type { Effect, Objective, QuestDef } from './quests';
import type { TribeId } from './tribes';

const st = (id: string, text: string, cond: Cond): Objective => ({ id, text, cond });
const ev = (id: string, text: string, type: string, count = 1, match?: Record<string, string | number | boolean>): Objective => ({ id, text, event: { type, ...(match ? { match } : {}) }, count });
const flag = (f: string, value = true): Effect => ({ t: 'flag', flag: f, value });
const stand = (tribe: TribeId, affinity: number, trust = 0): Effect => ({ t: 'standing', tribe, affinity, trust });
const bond = (story: string, affinity: number, trust: number): Effect => ({ t: 'bond', story, affinity, trust });
const hist = (text: string): Effect => ({ t: 'history', text });
const site = (id: string): Cond => ({ t: 'site', id });

/** The seven places where the Quenching left people mid-task. See LORE `seven_silences`. */
export const SILENCE_SITES = ['travellers_cairn', 'wardens_watchtower', 'drowned_archive', 'lanternfall_pier', 'sleepers_ring', 'herbwife_hut', 'last_wardens_camp'] as const;

/**
 * Character arcs, regional mystery and meaningful side missions (Claude Team 5).
 * Every choice here changes a flag, a bond or a tribe standing that dialogue (src/narrative) reads back.
 */
export const NARRATIVE_QUESTS: readonly QuestDef[] = [
  // ---- Kairo: the protagonist's own thread ---------------------------------------------------
  { id: 'arc_kairo_cairn', title: 'What Kairo Remembers', category: 'npc', giver: 'Kairo', autoStart: true, requires: [{ t: 'flag', flag: 'found_hearthstone' }], start: 'cairn',
    summary: 'Since the Humming Stone, fragments of memory keep surfacing. They point to a place you have never been, and have.',
    stages: [
      { id: 'cairn', title: 'A Mark in the Stone', text: 'A scout’s knot, scratched in a memory you cannot place. Search the Verdant Expanse for a cairn that bears it.', next: 'ring',
        objectives: [st('cairn', 'Find the Traveller’s Cairn', site('travellers_cairn'))] },
      { id: 'ring', title: 'The Ring of Sleepers', text: 'The cairn pointed across the plains. Something there has been waiting for you to recognise it.', next: 'choice',
        objectives: [st('ring', 'Find the Sleepers’ Ring', site('sleepers_ring'))], onComplete: [{ t: 'lore', id: 'kairo_memory_ring' }, hist('Kairo remembers standing in the Sleepers’ Ring before the Quenching ended.')] },
      { id: 'choice', title: 'What You Do With a Memory', text: 'You remember enough to be afraid of the rest. Whatever you decide, the people who follow you will notice.', objectives: [],
        choices: [
          { id: 'share', text: 'Tell the settlement everything you remember.', next: null, outcome: 'shared', effects: [flag('kairo_shared_memory'), { t: 'lore', id: 'meridian_bridge' }, { t: 'trust', amount: 6 }, hist('Kairo shared the memory of the Ring with the whole settlement.')] },
          { id: 'keep', text: 'Keep it close until you understand it.', next: null, outcome: 'kept', effects: [flag('kairo_kept_memory'), bond('mira', 6, 8), hist('Kairo confided only in Mira.')] },
        ] },
    ] },

  // ---- Taven: the scout who left his post -----------------------------------------------------
  { id: 'arc_taven_watch', title: 'The Long Watch', category: 'npc', giver: 'Taven', requires: [{ t: 'bond', story: 'taven', min: 12 }], start: 'tower',
    summary: 'Taven keeps glancing up the mountain road, as if a watch he abandoned is still his to keep.',
    stages: [
      { id: 'tower', title: 'The Empty Post', text: 'Taven left a watchtower above Stoneveil unlit when the signals failed. He cannot say why he never went back. Find it for him.', next: 'beacon',
        objectives: [st('tower', 'Find the Warden’s Watchtower', site('wardens_watchtower'))] },
      { id: 'beacon', title: 'Fuel for the Beacon', text: 'The beacon basin is whole but cold. Bring ten wood and two tools to make it burn again.', next: 'choice',
        objectives: [st('wood', 'Have 10 wood', { t: 'stock', item: 'wood', min: 10 }), st('tools', 'Have 2 tools', { t: 'stock', item: 'tools', min: 2 })],
        onComplete: [{ t: 'consume', item: 'wood', qty: 10 }, { t: 'consume', item: 'tools', qty: 2 }, hist('A beacon fire burns again above the Ironback pass.')] },
      { id: 'choice', title: 'Whose Watch?', text: 'The fire is lit. Taven stares at it for a long time before he asks what you think he should do.', objectives: [],
        choices: [
          { id: 'return', text: 'Encourage Taven to take the watch back to Stoneveil.', next: null, outcome: 'returned', effects: [flag('taven_returned_watch'), stand('stoneveil', 12, 8), bond('taven', 6, 6), hist('Taven carried the watch back to Stoneveil.')] },
          { id: 'stay', text: 'Offer him a place on our own hill, and keep the watch together.', next: null, outcome: 'settled', effects: [flag('taven_settled'), { t: 'skillxp', storyId: 'taven', skill: 'hunting', xp: 300 }, bond('taven', 10, 8), { t: 'item', item: 'signal_flare', qty: 2 }, hist('Taven chose the settlement’s hill as his watch.')] },
        ] },
    ] },

  // ---- Sena: the navigator and the coast charts ------------------------------------------------
  { id: 'arc_sena_star_road', title: 'The Star Road', category: 'npc', giver: 'Sena', requires: [{ t: 'bond', story: 'sena', min: 12 }], start: 'pier',
    summary: 'Sena speaks of a lamp on the coast that someone must keep lit, and a road of stars only Windward can read.',
    stages: [
      { id: 'pier', title: 'A Light on the Water', text: 'Windward leaves a lantern at a broken pier for sailors lost past the reef. Sena has never seen it. Find Lanternfall Pier.', next: 'trade',
        objectives: [st('pier', 'Find Lanternfall Pier', site('lanternfall_pier'))] },
      { id: 'trade', title: 'Fair Dealing, Fair Charts', text: 'Sena will not chart for people who cannot trade honestly. Complete a caravan trade with Windward.', next: 'choice',
        objectives: [ev('trade', 'Complete a trade with Windward', 'trade:completed', 1, { tribeId: 'windward' })] },
      { id: 'choice', title: 'Who Owns a Road?', text: 'Sena has drawn the star road from memory and from what she saw at the pier. She asks who it should belong to.', objectives: [],
        choices: [
          { id: 'share', text: 'Give a copy to Windward, so every sailor can use it.', next: null, outcome: 'shared', effects: [flag('sena_shared_charts'), stand('windward', 12, 8), { t: 'routeSafety', tribe: 'windward', delta: 0.1 }, bond('sena', 8, 6), hist('The star road is shared with Windward.')] },
          { id: 'keep', text: 'Keep it for our own caravans, for now.', next: null, outcome: 'kept', effects: [flag('sena_kept_charts'), { t: 'item', item: 'survey_chart', qty: 1 }, stand('windward', -4, -3), bond('sena', 4, 4), hist('The star road stays with the settlement’s caravans.')] },
        ] },
    ] },

  // ---- The regional mystery ---------------------------------------------------------------------
  { id: 'mystery_seven_silences', title: 'The Seven Silences', category: 'exploration', requires: [{ t: 'flag', flag: 'found_hearthstone' }], start: 'near',
    summary: 'Across Auren, people stopped mid-task and never resumed. Seven places carry the mark of how it happened.',
    stages: [
      { id: 'near', title: 'The Nearer Silences', text: 'Three silences lie on well-travelled ground: the Traveller’s Cairn, the Warden’s Watchtower and Lanternfall Pier.', next: 'far',
        objectives: [st('cairn', 'Traveller’s Cairn', site('travellers_cairn')), st('tower', 'Warden’s Watchtower', site('wardens_watchtower')), st('pier', 'Lanternfall Pier', site('lanternfall_pier'))] },
      { id: 'far', title: 'The Farther Silences', text: 'The rest lie in drowned, marshy and forgotten ground: the Drowned Archive, the Sleepers’ Ring, the Herbwife’s Hut and the Last Wardens’ Camp.', next: 'choice',
        objectives: [st('archive', 'Drowned Archive', site('drowned_archive')), st('ring', 'Sleepers’ Ring', site('sleepers_ring')), st('hut', 'Herbwife’s Hut', site('herbwife_hut')), st('camp', 'Last Wardens’ Camp', site('last_wardens_camp'))],
        onComplete: [{ t: 'lore', id: 'seven_silences' }] },
      { id: 'choice', title: 'What to Do With the Pattern', text: 'Every silence was left in order, with care. The pattern is a story about the people who chose it.', objectives: [],
        choices: [
          { id: 'chronicle', text: 'Record all seven in the settlement chronicle.', next: null, outcome: 'chronicled', effects: [flag('knows_silences'), { t: 'trust', amount: 4 }, { t: 'item', item: 'relic', qty: 1 }, hist('The Seven Silences are written into the settlement chronicle.')] },
          { id: 'hold', text: 'Keep the pattern between you and the sleepers until you know who chose it.', next: null, outcome: 'held', effects: [flag('knows_silences'), flag('held_silences'), hist('The Seven Silences are kept private for now.')] },
        ] },
    ] },

  // ---- Side missions with a reason --------------------------------------------------------------
  { id: 'side_fireside_stories', title: 'Fireside Stories', category: 'npc', giver: 'The settlement', requires: [{ t: 'pop', min: 4 }], start: 's',
    summary: 'People who share a fire share a future. Sit with your neighbours and listen.',
    stages: [{ id: 's', title: 'Fireside Stories', text: 'Talk with three of your neighbours. Ask what they lost, what they kept, and what they hope for.', next: null,
      objectives: [ev('talk', 'Talk with 3 neighbours', 'narrative:talked', 3)], onComplete: [{ t: 'trust', amount: 4 }, { t: 'item', item: 'food', qty: 3 }, hist('An evening of stories turns a camp into a community.')] }] },
  { id: 'side_empty_chair', title: 'The Empty Chair', category: 'npc', giver: 'The first woken', requires: [{ t: 'flag', flag: 'revived_1' }], start: 's1',
    summary: 'The first person you woke keeps setting a place at the table for someone who is not there.',
    stages: [
      { id: 's1', title: 'Where They Stood', text: 'They believe they stood in a ring of people when the light came. Find the Sleepers’ Ring so they can see it for themselves.', next: 's2',
        objectives: [st('ring', 'Find the Sleepers’ Ring', site('sleepers_ring'))] },
      { id: 's2', title: 'A Meal Together', text: 'Bring them food and sit with them. Grief eats more slowly with company.', next: null,
        objectives: [ev('gift', 'Share food with a neighbour', 'villager:gifted', 1)], onComplete: [{ t: 'trust', amount: 5 }, hist('The first woken stopped setting the empty chair.')] },
    ] },
  { id: 'side_herbwife_journal', title: 'The Herbwife’s Last Entry', category: 'npc', giver: 'Mira', requires: [{ t: 'flag', flag: 'mira_joined' }, { t: 'bond', story: 'mira', min: 8 }], start: 's',
    summary: 'Mira found an old herbwife’s planting notes referenced in a marsh song. She wants to know whether the hut still stands.',
    stages: [{ id: 's', title: 'The Herbwife’s Hut', text: 'Find the abandoned hut in the Mistveil Wetlands and bring its journal home.', next: null,
      objectives: [st('hut', 'Find the Herbwife’s Hut', site('herbwife_hut'))], onComplete: [{ t: 'item', item: 'herbal_tincture', qty: 2 }, bond('mira', 6, 6), hist('Mira reads the herbwife’s journal aloud by the fire.')] }] },
];
