import type { Cond } from './conditions';
import type { Effect, Objective, QuestDef, Stage } from './quests';
import type { TribeId } from './tribes';
import { NARRATIVE_QUESTS } from './narrativequests';

const st = (id: string, text: string, cond: Cond): Objective => ({ id, text, cond });
const ev = (id: string, text: string, type: string, count = 1, match?: Record<string, string | number | boolean>): Objective => ({ id, text, event: { type, ...(match ? { match } : {}) }, count });
const flag = (f: string, value = true): Effect => ({ t: 'flag', flag: f, value });
const stand = (tribe: TribeId, affinity: number, trust = 0): Effect => ({ t: 'standing', tribe, affinity, trust });
const hist = (text: string): Effect => ({ t: 'history', text });
const known = (tribe: TribeId): Cond[] => [{ t: 'flag', flag: 'found_hearthstone' }, { t: 'status', tribe, atLeast: 'neutral' }];

/** Main storyline: The Ember Road. Five stages, four endings (see story.ts ENDINGS). */
const MAIN: QuestDef = {
  id: 'main_ember_road', title: 'The Ember Road', category: 'main', autoStart: true, giver: 'Kairo', start: 'camp',
  summary: 'The world is cold, and the old stones are stirring. Find out why.',
  stages: [
    { id: 'camp', title: 'Ashes and Embers', text: 'Gather a few hands and enough food to last. Nothing begins on an empty stomach.', next: 'wake_stone',
      objectives: [st('crew', 'Have at least 3 villagers', { t: 'pop', min: 3 }), st('food', 'Store 10 food', { t: 'stock', item: 'food', min: 10 })],
      onComplete: [{ t: 'spawn', name: 'Mira', storyId: 'mira', traits: ['curious'], job: 'healer' }, flag('mira_joined'), hist('Mira, a herbalist from the marsh road, joins the camp.')] },
    { id: 'wake_stone', title: 'The Humming Stone', text: 'Mira has heard of a stone in the Verdant Expanse that hums when touched. Find it.', next: 'fragments',
      objectives: [st('stone', 'Discover the Humming Stone', { t: 'site', id: 'hearthstone_verdant' })],
      onComplete: [flag('found_hearthstone'), { t: 'lore', id: 'the_quenching' }, { t: 'lore', id: 'emberwake_prophecy' }] },
    { id: 'fragments', title: 'Six Fragments', text: 'Each hearth-people keeps a fragment of the Vael’s knowledge. Earn the trust of at least three. Their missions are listed in your journal.', next: 'reach',
      objectives: [st('frags', 'Obtain 3 tribal fragments', { t: 'fragments', min: 3 })] },
    { id: 'reach', title: 'The Sealed Vault', text: 'The Forgotten Reach holds a vault that opens to shared warmth. Find it, then understand it: through excavation or through your people’s own learning.', next: 'choice',
      objectives: [st('vault', 'Discover the Sealed Vault', { t: 'site', id: 'lattice_vault_reach' }), st('study', 'Study the vault (excavate it, or reach the Engineering era)', { t: 'any', of: [{ t: 'flag', flag: 'excavated_lattice_vault_reach' }, { t: 'era', min: 3 }] })],
      onComplete: [{ t: 'lore', id: 'lattice_heart' }, { t: 'lore', id: 'lattice_principle' }] },
    { id: 'choice', title: 'The Heart of the Lattice', text: 'The Heart is warm under your hand. Whatever you decide, Auren will remember it.', objectives: [],
      choices: [
        { id: 'rekindle', text: 'Rekindle the lattice and let the forges run on deep warmth.', requires: { t: 'any', of: [{ t: 'era', min: 4 }, { t: 'tier', min: 'town' }] }, next: 'epilogue',
          effects: [flag('path_rekindle'), stand('stoneveil', 12, 8), stand('greenhollow', -10, -5), hist('You chose to rekindle the lattice.')] },
        { id: 'concord', text: 'Open the vault with all six fragments shared at one table.', requires: { t: 'all', of: [{ t: 'fragments', min: 4 }, { t: 'pacts', min: 3 }] }, next: 'epilogue',
          effects: [flag('path_concord'), stand('sylvan', 8, 5), stand('rivermark', 8, 5), stand('windward', 8, 5), stand('greenhollow', 8, 5), hist('You chose a shared hearth for the six peoples.')] },
        { id: 'seal', text: 'Let the lattice sleep, and protect what has grown in the cold.', next: 'epilogue',
          effects: [flag('path_seal'), stand('greenhollow', 12, 8), stand('sylvan', 10, 6), stand('stoneveil', -8, -4), hist('You chose to let the lattice sleep.')] },
        { id: 'claim', text: 'Take the Heart for yourself.', next: 'epilogue',
          effects: [flag('path_claim'), stand('sylvan', -12, -8), stand('rivermark', -12, -8), stand('stoneveil', -12, -8), stand('greenhollow', -12, -8), stand('ashenfolk', -12, -8), stand('windward', -12, -8), hist('You took the Heart for yourself.')] },
      ] },
    { id: 'epilogue', title: 'What Comes After', text: 'The stone settles. The world will show what you chose.', objectives: [], next: null, onComplete: [{ t: 'ending' }] },
  ],
};

function tribeChain(tribe: TribeId, id: string, title: string, giver: string, extra: Partial<QuestDef>, stages: Stage[]): QuestDef {
  return { id, title, category: 'diplomacy', tribe, giver, requires: known(tribe), summary: `${giver} guards a fragment of the Vael’s knowledge.`, start: stages[0]?.id ?? '', stages, ...extra };
}

const TRIBES: QuestDef[] = [
  tribeChain('sylvan', 'tribe_sylvan_rootsong', 'The Rootsong', 'Elder Oruna', {}, [
    { id: 'herbs', title: 'An Offering of Herbs', text: 'Elder Oruna asks for eight herbs for the grove’s keepers before she will sing.', next: 'grove',
      objectives: [st('herbs', 'Have 8 herbs', { t: 'stock', item: 'herbs', min: 8 })], onComplete: [{ t: 'consume', item: 'herbs', qty: 8 }, stand('sylvan', 3, 2)] },
    { id: 'grove', title: 'Rootsong Grove', text: 'Walk to the grove where the song is sung.', next: 'song',
      objectives: [st('grove', 'Discover Rootsong Grove', { t: 'site', id: 'rootsong_grove' })] },
    { id: 'song', title: 'The Song', text: 'The song can be taught to everyone, or held close by those who earned it.', objectives: [],
      choices: [
        { id: 'share', text: 'Teach the song to all villagers.', next: null, outcome: 'shared', effects: [flag('frag_sylvan'), { t: 'lore', id: 'rootsong' }, { t: 'trust', amount: 6 }, stand('sylvan', 6, 4)] },
        { id: 'keep', text: 'Keep it with Sylvan’s keepers, as is tradition.', next: null, outcome: 'kept', effects: [flag('frag_sylvan'), { t: 'lore', id: 'rootsong' }, stand('sylvan', 14, 10)] },
      ] },
  ]),
  tribeChain('rivermark', 'tribe_rivermark_tally', 'The Tally Ledgers', 'Reeve Callum Vash', {}, [
    { id: 'trade', title: 'Prove Good Dealing', text: 'Rivermark deals only with those who deal fairly. Complete two caravan trades with them.', next: 'ledgers',
      objectives: [ev('trades', 'Complete 2 trades with Rivermark', 'trade:completed', 2, { tribeId: 'rivermark' })] },
    { id: 'ledgers', title: 'The Ledgers', text: 'The Reeve will sell you the ledgers, or let you copy them in a rush.', objectives: [],
      choices: [
        { id: 'buy', text: 'Buy the ledgers (2 tools).', requires: { t: 'stock', item: 'tools', min: 2 }, next: null, outcome: 'bought', effects: [{ t: 'consume', item: 'tools', qty: 2 }, flag('frag_rivermark'), { t: 'lore', id: 'tally_ledgers' }, stand('rivermark', 8, 6)] },
        { id: 'copy', text: 'Copy them quickly while the Reeve is away.', next: null, outcome: 'copied', effects: [flag('frag_rivermark'), { t: 'lore', id: 'tally_ledgers' }, stand('rivermark', -8, -6), flag('copied_ledgers')] },
      ] },
  ]),
  tribeChain('stoneveil', 'tribe_stoneveil_keystone', 'The Keystone Creed', 'Warden Isha Brannoch', {}, [
    { id: 'stone', title: 'Carry Your Weight', text: 'Warden Isha wants proof you can carry stone: 25 pieces for the wall.', next: 'quarry',
      objectives: [st('stone', 'Have 25 stone', { t: 'stock', item: 'stone', min: 25 })], onComplete: [{ t: 'consume', item: 'stone', qty: 25 }, { t: 'spawn', name: 'Taven', storyId: 'taven', traits: ['hardy'], job: 'hunter' }, hist('Taven, a mountain scout, comes down from Stoneveil to see your camp.')] },
    { id: 'quarry', title: 'The Quarry', text: 'Find the old quarry where the Creed was first carved.', next: 'trial',
      objectives: [st('quarry', 'Discover the Keystone Quarry', { t: 'site', id: 'keystone_quarry' })] },
    { id: 'trial', title: 'The Trial', text: 'Stoneveil offers its Trial of Stone, or a bargain for the Creed.', objectives: [],
      choices: [
        { id: 'trial', text: 'Face the Trial of Stone.', next: null, outcome: 'trial', effects: [flag('frag_stoneveil'), { t: 'lore', id: 'keystone_creed' }, stand('stoneveil', 14, 10), flag('keystone_trial')] },
        { id: 'bargain', text: 'Offer a tool for the Creed instead.', requires: { t: 'stock', item: 'tools', min: 1 }, next: null, outcome: 'bargain', effects: [{ t: 'consume', item: 'tools', qty: 1 }, flag('frag_stoneveil'), { t: 'lore', id: 'keystone_creed' }, stand('stoneveil', 4, 2)] },
      ] },
  ]),
  tribeChain('greenhollow', 'tribe_greenhollow_remedy', 'The Remedy Book', 'Herbwife Tessaly', {}, [
    { id: 'herbs', title: 'Gather for the Marsh', text: 'The marsh people need ten herbs before they will open the Remedy Book.', next: 'garden',
      objectives: [st('herbs', 'Have 10 herbs', { t: 'stock', item: 'herbs', min: 10 })] },
    { id: 'garden', title: 'The Remedy Garden', text: 'Find the garden where the book was written.', next: 'decide',
      objectives: [st('garden', 'Discover the Remedy Garden', { t: 'site', id: 'remedy_garden' })] },
    { id: 'decide', title: 'Cure or Harvest', text: 'The garden can heal the marsh, or be harvested for medicine you can use.', objectives: [],
      choices: [
        { id: 'cure', text: 'Give the herbs to heal the marsh.', requires: { t: 'stock', item: 'herbs', min: 6 }, next: null, outcome: 'cured', effects: [{ t: 'consume', item: 'herbs', qty: 6 }, { t: 'treatOutbreak', doses: 2 }, flag('frag_greenhollow'), { t: 'lore', id: 'remedy_book' }, stand('greenhollow', 14, 10)] },
        { id: 'harvest', text: 'Harvest the garden for medicine.', next: null, outcome: 'harvested', effects: [{ t: 'item', item: 'medicine', qty: 2 }, flag('frag_greenhollow'), { t: 'lore', id: 'remedy_book' }, stand('greenhollow', -8, -6)] },
      ] },
  ]),
  tribeChain('ashenfolk', 'tribe_ashenfolk_cinder', 'The Cinder Key', 'Cinder-Captain Vorn', { requires: [{ t: 'flag', flag: 'found_hearthstone' }, { t: 'status', tribe: 'ashenfolk', atLeast: 'wary' }] }, [
    { id: 'gate', title: 'The Ashen Gate', text: 'The Ashenfolk will speak only to those who have stood at their gate.', next: 'oath',
      objectives: [st('gate', 'Discover the Ashen Gate', { t: 'site', id: 'ashen_gate' })] },
    { id: 'oath', title: 'The Wardens’ Oath', text: 'The Ashenfolk and Stoneveil have long been rivals. Vorn asks which you will stand with.', objectives: [],
      choices: [
        { id: 'aid', text: 'Stand with the Ashenfolk.', next: null, outcome: 'aided', effects: [flag('frag_ashenfolk'), { t: 'lore', id: 'cinder_key' }, stand('ashenfolk', 20, 15), stand('stoneveil', -15, -5), flag('aided_ashenfolk')] },
        { id: 'peace', text: 'Broker peace between the two peoples.', requires: { t: 'trust', min: 30 }, next: null, outcome: 'peace', effects: [flag('frag_ashenfolk'), { t: 'lore', id: 'cinder_key' }, stand('ashenfolk', 6, 6), stand('stoneveil', 6, 6), flag('broker_peace')] },
        { id: 'refuse', text: 'Refuse to take sides.', next: null, outcome: 'refused', effects: [stand('ashenfolk', -10, -6)] },
      ] },
  ]),
  tribeChain('windward', 'tribe_windward_starwake', 'The Starwake Charts', 'Navigator Pell Auric', {}, [
    { id: 'stars', title: 'Read the Stars', text: 'Pell asks you to prove you can follow a chart: visit the observatory and complete one trade with Windward.', next: 'charts',
      objectives: [st('obs', 'Discover the Starwake Observatory', { t: 'site', id: 'starwake_obs' }), ev('trade', 'Complete a trade with Windward', 'trade:completed', 1, { tribeId: 'windward' })] },
    { id: 'charts', title: 'The Charts', text: 'Pell will copy the charts for you, or send his best navigator to sail with your caravans.', objectives: [],
      choices: [
        { id: 'chart', text: 'Take the copied charts.', next: null, outcome: 'charted', effects: [flag('frag_windward'), { t: 'lore', id: 'starwake_charts' }, stand('windward', 6, 4)] },
        { id: 'navigator', text: 'Accept Sena the navigator.', next: null, outcome: 'navigator', effects: [flag('frag_windward'), { t: 'lore', id: 'starwake_charts' }, { t: 'spawn', name: 'Sena', storyId: 'sena', traits: ['curious'], job: 'merchant' }, stand('windward', 12, 8)] },
      ] },
  ]),
];

const single = (id: string, title: string, category: QuestDef['category'], summary: string, objectives: Objective[], onComplete: Effect[], extra: Partial<QuestDef> = {}): QuestDef =>
  ({ id, title, category, summary, start: 's', stages: [{ id: 's', title, text: summary, objectives, onComplete, next: null }], ...extra });

const SIDE: QuestDef[] = [
  single('first_hunt', 'First Hunt', 'wildlife', 'Bring down two animals to feed the camp.', [ev('kills', 'Hunt 2 animals', 'wildlife:killed', 2)], [{ t: 'item', item: 'food', qty: 4 }, { t: 'lore', id: 'ember_bear_lore' }], { autoStart: true }),
  single('tame_beast', 'A Beast of Burden', 'wildlife', 'Win the trust of a wild animal until it lives in your pen.', [ev('tame', 'Domesticate an animal', 'wildlife:domesticated')], [{ t: 'item', item: 'food', qty: 6 }, hist('The first animal is penned at the settlement.')], { requires: [{ t: 'pop', min: 3 }] }),
  single('full_pen', 'A Full Pen', 'wildlife', 'Keep four domesticated animals.', [st('pen', 'Have 4 domesticated animals', { t: 'domesticated', min: 4 })], [{ t: 'item', item: 'wool', qty: 4 }], { requires: [{ t: 'quest', id: 'tame_beast' }] }),
  single('chart_lands', 'Chart the Lands', 'exploration', 'Set foot in four different regions of Auren.', [st('regions', 'Visit 4 regions', { t: 'regions', min: 4 })], [{ t: 'lore', id: 'scattering' }, { t: 'item', item: 'food', qty: 5 }], { autoStart: true }),
  single('deep_explorer', 'To the Edge of the Map', 'exploration', 'Visit every region and find six sites.', [st('regions', 'Visit all 7 regions', { t: 'regions', min: 7 }), st('sites', 'Discover 6 sites', { t: 'sites', min: 6 })], [{ t: 'item', item: 'relic', qty: 2 }, { t: 'lore', id: 'concord_vision' }], { requires: [{ t: 'quest', id: 'chart_lands' }] }),
  { id: 'winter_survival', title: 'The Long Winter', category: 'survival', summary: 'Autumn is ending. Keep your people fed until spring.', requires: [{ t: 'season', is: 'autumn' }, { t: 'pop', min: 3 }], repeatable: true, start: 'prep',
    stages: [
      { id: 'prep', title: 'Lay in Stores', text: 'Store four meals per villager before winter arrives.', next: 'winter', timeLimitDays: 12, onTimeout: 'winter',
        objectives: [{ id: 'food', text: 'Store enough food (4 per villager)', cond: { t: 'stock', item: 'food', min: 12 } }] },
      { id: 'winter', title: 'Endure', text: 'Keep the stores above zero until the thaw.', next: null, failIf: { t: 'all', of: [{ t: 'season', is: 'winter' }, { t: 'not', c: { t: 'stock', item: 'food', min: 1 } }] }, failText: 'starved',
        objectives: [ev('spring', 'Reach spring', 'world:seasonStarted', 1, { season: 'spring' })], onComplete: [{ t: 'item', item: 'food', qty: 8 }, { t: 'trust', amount: 4 }] },
    ] },
  single('become_hamlet', 'A Hamlet Takes Root', 'civilization', 'Grow the settlement to a hamlet of six.', [st('tier', 'Reach hamlet size', { t: 'tier', min: 'hamlet' })], [{ t: 'spawn', name: 'Doran', storyId: 'doran', traits: ['diligent'], job: 'builder' }, flag('doran_joined'), hist('Doran, a craftsman, settles in the new hamlet.')], { autoStart: true }),
  single('become_village', 'A Village of Friends', 'civilization', 'Reach village size with a trade pact.', [st('tier', 'Reach village size', { t: 'tier', min: 'village' })], [{ t: 'item', item: 'tools', qty: 2 }], { requires: [{ t: 'quest', id: 'become_hamlet' }] }),
  single('become_town', 'A Town on the Ember Road', 'civilization', 'Reach town size, with two trade partners and a new era of craft.', [st('tier', 'Reach town size', { t: 'tier', min: 'town' })], [{ t: 'item', item: 'relic', qty: 2 }, { t: 'lore', id: 'vael_metals' }], { requires: [{ t: 'quest', id: 'become_village' }] }),
  single('first_pact', 'Hands Across the Hills', 'diplomacy', 'Sign a trade pact with any tribe.', [ev('pact', 'Sign a trade pact', 'diplomacy:pactSigned')], [{ t: 'trust', amount: 3 }, { t: 'item', item: 'clay', qty: 4 }], { autoStart: true }),
  single('first_alliance', 'A Shared Fire', 'diplomacy', 'Form an alliance with a tribe.', [ev('ally', 'Form an alliance', 'diplomacy:allianceFormed', 1, { a: 'player' })], [{ t: 'trust', amount: 6 }, { t: 'lore', id: 'concord_vision' }], { requires: [{ t: 'quest', id: 'first_pact' }] }),
  single('caravan_master', 'Caravan Master', 'civilization', 'Bring three caravans home.', [ev('trades', 'Complete 3 trades', 'trade:completed', 3)], [{ t: 'item', item: 'cloth', qty: 3 }], { requires: [{ t: 'pacts', min: 1 }] }),
  single('science_spark', 'A Spark of Understanding', 'science', 'Make your first scientific discovery.', [ev('sci', 'Discover something', 'science:discovered')], [{ t: 'lore', id: 'vael_metals' }, { t: 'item', item: 'tools', qty: 1 }], { requires: [{ t: 'pop', min: 3 }] }),
  single('science_study', 'The Vael Method', 'science', 'Make three discoveries and study the Vael vault.', [ev('sci', 'Make 3 discoveries', 'science:discovered', 3), st('vault', 'Excavate the Sealed Vault', { t: 'flag', flag: 'excavated_lattice_vault_reach' })], [{ t: 'item', item: 'lattice_shard', qty: 2 }, { t: 'lore', id: 'lattice_principle' }], { requires: [{ t: 'quest', id: 'science_spark' }] }),
  // Companion arcs: need the companion to trust the player (gift them food, treat them well).
  { id: 'companion_mira', title: 'Mira’s Herbarium', category: 'npc', giver: 'Mira', summary: 'Mira wants to build a proper herbarium.', requires: [{ t: 'flag', flag: 'mira_joined' }, { t: 'bond', story: 'mira', min: 12 }], start: 's1',
    stages: [
      { id: 's1', title: 'Twelve Herbs', text: 'Mira needs twelve herbs to start her herbarium.', next: 's2', objectives: [st('herbs', 'Have 12 herbs', { t: 'stock', item: 'herbs', min: 12 })], onComplete: [{ t: 'consume', item: 'herbs', qty: 12 }] },
      { id: 's2', title: 'The Garden', text: 'She wants to study the old garden in the marsh.', next: null, objectives: [st('garden', 'Take Mira to the Remedy Garden', { t: 'site', id: 'remedy_garden' })],
        onComplete: [{ t: 'skillxp', storyId: 'mira', skill: 'medicine', xp: 250 }, flag('mira_trained'), { t: 'trust', amount: 4 }, hist('Mira’s herbarium is begun.')] },
    ] },
  single('companion_doran', 'Doran’s Forge', 'npc', 'Doran wants to try the Vael’s warm-metal trick.', [st('bond', 'Earn Doran’s trust', { t: 'bond', story: 'doran', min: 12 }), st('stone', 'Gather 20 stone', { t: 'stock', item: 'stone', min: 20 }), st('ore', 'Gather 6 ore', { t: 'stock', item: 'ore', min: 6 })],
    [{ t: 'consume', item: 'stone', qty: 20 }, { t: 'consume', item: 'ore', qty: 6 }, { t: 'skillxp', storyId: 'doran', skill: 'building', xp: 250 }, { t: 'item', item: 'tools', qty: 2 }, flag('doran_forge'), { t: 'lore', id: 'vael_metals' }], { requires: [{ t: 'flag', flag: 'doran_joined' }] }),
];

const FRONTIER: QuestDef[] = [
  single('frontier_archive', 'The Memory Keepers', 'science', 'Press durable paper and ink so discoveries can outlive their makers.', [st('paper', 'Carry 4 sheets of handmade paper', { t: 'stock', item: 'paper', min: 4 }), st('ink', 'Carry 2 measures of survey ink', { t: 'stock', item: 'ink', min: 2 })], [{ t: 'item', item: 'survey_chart', qty: 1 }, hist('The first field archive is ready for maps and observations.')], { requires: [{ t: 'era', min: 4 }] }),
  single('frontier_cement', 'Stone That Holds', 'civilization', 'Prepare enough cement to bind a lasting defensive wall.', [st('cement', 'Carry 6 units of lime cement', { t: 'stock', item: 'cement', min: 6 })], [{ t: 'item', item: 'stone', qty: 16 }, hist('The settlement learns to build beyond stacked stone.')], { requires: [{ t: 'era', min: 5 }] }),
  single('frontier_bridge', 'Across the Silverflow', 'exploration', 'Carry the materials needed to span the river road.', [st('planks', 'Carry 12 planks', { t: 'stock', item: 'planks', min: 12 }), st('rope', 'Carry 4 coils of rope', { t: 'stock', item: 'rope', min: 4 })], [{ t: 'item', item: 'preserved_ration', qty: 4 }, hist('The river crossing is now a practical engineering goal.')], { requires: [{ t: 'era', min: 5 }] }),
  single('frontier_food', 'A Safer Journey', 'survival', 'Prepare preserved rations for a long expedition beyond the familiar roads.', [st('rations', 'Carry 6 trail rations', { t: 'stock', item: 'preserved_ration', min: 6 })], [{ t: 'item', item: 'medicine_kit', qty: 1 }, hist('The expedition stores food that can survive the road.')], { requires: [{ t: 'era', min: 6 }] }),
  single('frontier_greenhouse', 'A Garden Under Glass', 'civilization', 'Make biofertilizer and prove that the settlement can improve its soil.', [st('fertilizer', 'Carry 4 biofertilizer', { t: 'stock', item: 'biofertilizer', min: 4 })], [{ t: 'item', item: 'millet_seed', qty: 8 }, hist('Soil care becomes a settlement skill, not a lucky harvest.')], { requires: [{ t: 'era', min: 6 }] }),
  single('frontier_water', 'Clean Water, Clear Minds', 'science', 'Bring a working charcoal filter to the field station.', [st('filter', 'Carry a charcoal water filter', { t: 'stock', item: 'water_filter', min: 1 })], [{ t: 'item', item: 'water_skin', qty: 2 }, hist('A safer water supply makes longer journeys possible.')], { requires: [{ t: 'era', min: 6 }] }),
  single('frontier_medicine', 'The Traveling Clinic', 'survival', 'Assemble a complete field medicine kit for a remote outpost.', [st('kit', 'Carry a field medicine kit', { t: 'stock', item: 'medicine_kit', min: 1 })], [{ t: 'item', item: 'herbal_tincture', qty: 2 }, hist('The settlement can now prepare for injuries beyond the campfire.')], { requires: [{ t: 'era', min: 6 }] }),
  single('frontier_optics', 'Far-Sighted', 'exploration', 'Grind a lens precise enough for distant observation.', [st('lens', 'Carry two optical glass lenses', { t: 'stock', item: 'glass_lens', min: 2 })], [{ t: 'item', item: 'survey_chart', qty: 1 }, hist('The horizon becomes something the settlement can measure.')], { requires: [{ t: 'era', min: 6 }] }),
  single('frontier_survey', 'Lines Across the Unknown', 'exploration', 'Prepare a survey chart for a route no villager has mapped.', [st('chart', 'Carry 2 survey charts', { t: 'stock', item: 'survey_chart', min: 2 })], [{ t: 'item', item: 'paper', qty: 8 }, hist('The map room begins to replace guesswork with evidence.')], { requires: [{ t: 'era', min: 6 }] }),
  single('frontier_ceramics', 'Kiln of Many Tiles', 'civilization', 'Produce ceramic tiles for weather-resistant civic buildings.', [st('tiles', 'Carry 12 ceramic tiles', { t: 'stock', item: 'ceramic_tile', min: 12 })], [{ t: 'item', item: 'fired_brick', qty: 12 }, hist('The settlement masters a more durable building finish.')], { requires: [{ t: 'era', min: 6 }] }),
  single('frontier_steel', 'A Stronger Age', 'science', 'Refine steel for tools and structural components.', [st('steel', 'Carry 4 steel ingots', { t: 'stock', item: 'steel_ingot', min: 4 })], [{ t: 'item', item: 'iron_ingot', qty: 4 }, hist('Steel changes what the builders dare to attempt.')], { requires: [{ t: 'era', min: 7 }] }),
  single('frontier_wire', 'The First Current', 'science', 'Draw copper wire and prepare the settlement for electrical work.', [st('wire', 'Carry 8 lengths of copper wire', { t: 'stock', item: 'copper_wire', min: 8 })], [{ t: 'item', item: 'copper_ingot', qty: 4 }, hist('The first practical electrical supply is within reach.')], { requires: [{ t: 'era', min: 7 }] }),
  single('frontier_battery', 'Stored Lightning', 'science', 'Assemble battery cells for experiments that cannot depend on daylight.', [st('battery', 'Carry 2 battery cells', { t: 'stock', item: 'battery_cell', min: 2 })], [{ t: 'item', item: 'glass', qty: 4 }, hist('Energy can now be collected and saved for later work.')], { requires: [{ t: 'era', min: 7 }] }),
  single('frontier_cable', 'Safe Conductors', 'civilization', 'Prepare insulated cable for the settlement distribution line.', [st('cable', 'Carry 6 insulated cables', { t: 'stock', item: 'insulated_cable', min: 6 })], [{ t: 'item', item: 'linen_cloth', qty: 6 }, hist('The power network gains a safer material standard.')], { requires: [{ t: 'era', min: 7 }] }),
  single('frontier_solar', 'Sunlight in a Cell', 'science', 'Make solar cells for a clean energy experiment.', [st('solar', 'Carry 3 solar cells', { t: 'stock', item: 'solar_cell', min: 3 })], [{ t: 'item', item: 'battery_cell', qty: 1 }, hist('The settlement has a way to turn daylight into stored energy.')], { requires: [{ t: 'era', min: 7 }] }),
  single('frontier_machine', 'Precision Matters', 'civilization', 'Prepare machine parts that meet a repeatable workshop standard.', [st('parts', 'Carry 4 precision machine parts', { t: 'stock', item: 'machine_parts', min: 4 })], [{ t: 'item', item: 'gear', qty: 6 }, hist('Precision manufacture becomes part of the civic economy.')], { requires: [{ t: 'era', min: 8 }] }),
  single('frontier_gearbox', 'The Turning Heart', 'science', 'Build a gearbox robust enough to drive a larger machine.', [st('gearbox', 'Carry one gearbox assembly', { t: 'stock', item: 'gearbox', min: 1 })], [{ t: 'item', item: 'steel_ingot', qty: 2 }, hist('The settlement can now transmit motion through a compact mechanism.')], { requires: [{ t: 'era', min: 7 }] }),
  single('frontier_rail', 'A Road of Iron', 'exploration', 'Forge rail components for the first planned long-distance transport route.', [st('rail', 'Carry 12 rail components', { t: 'stock', item: 'rail_component', min: 12 })], [{ t: 'item', item: 'steel_ingot', qty: 4 }, hist('A rail route becomes a realistic industrial project.')], { requires: [{ t: 'era', min: 8 }] }),
  single('frontier_signal', 'A Light in the Distance', 'exploration', 'Prepare signal flares for scouts who travel beyond the settlement at night.', [st('flares', 'Carry 4 signal flares', { t: 'stock', item: 'signal_flare', min: 4 })], [{ t: 'item', item: 'preserved_ration', qty: 4 }, hist('Scouts can signal their position over long distances.')], { requires: [{ t: 'era', min: 7 }] }),
  single('frontier_steam', 'Pressure and Patience', 'science', 'Machine a steam valve for the next generation of mechanical experiments.', [st('valve', 'Carry 2 steam valves', { t: 'stock', item: 'steam_valve', min: 2 })], [{ t: 'item', item: 'steel_ingot', qty: 2 }, hist('Steam pressure becomes a controlled engineering input.')], { requires: [{ t: 'era', min: 8 }] }),
];

/** Science & restoration missions (Claude 4): tied to technology ages, revival and the Dawn Beacon. */
const SCIENCE_AGES: QuestDef[] = [
  single('sci_age_chemistry', 'Reagents and Records', 'science', 'Complete the Basic Chemistry age: master natural chemistry and the study of matter.', [st('age', 'Complete Basic Chemistry', { t: 'flag', flag: 'age_done_basic_chemistry' })], [{ t: 'item', item: 'clay', qty: 6 }, hist('The settlement keeps a chemistry bench and a notebook of results.')], { requires: [{ t: 'quest', id: 'science_spark' }] }),
  single('sci_age_metallurgy', 'Fire Into Metal', 'science', 'Complete the Metallurgy age, from the first copper to refined steel.', [st('age', 'Complete Metallurgy', { t: 'flag', flag: 'age_done_metallurgy' })], [{ t: 'item', item: 'iron_ingot', qty: 4 }, hist('Metalworking becomes the backbone of the settlement.')], { requires: [{ t: 'quest', id: 'science_spark' }] }),
  single('sci_age_electricity', 'The Settlement Lights Up', 'science', 'Complete the Electricity age: generate, store and distribute power.', [st('age', 'Complete Electricity', { t: 'flag', flag: 'age_done_electricity' })], [{ t: 'item', item: 'copper_wire', qty: 8 }, hist('A first electric grid hums across the settlement.')], { requires: [{ t: 'quest', id: 'sci_age_metallurgy' }] }),
  single('sci_age_medicine', 'Hands That Heal', 'science', 'Complete the Medicine age and learn how to wake the sleepers.', [st('age', 'Complete Medicine', { t: 'flag', flag: 'age_done_medicine' })], [{ t: 'item', item: 'herbal_tincture', qty: 3 }, hist('Healers and scholars trade notes on the Ember Rite.')], { requires: [{ t: 'quest', id: 'sci_age_chemistry' }] }),
  single('sci_first_awakening', 'The First Awakening', 'science', 'Wake a dormant sleeper through the Ember Rite and welcome them home.', [st('woke', 'Wake one sleeper', { t: 'flag', flag: 'revived_1' })], [{ t: 'trust', amount: 5 }, { t: 'item', item: 'tools', qty: 2 }, hist('A sleeper opens their eyes. The settlement has a new neighbour.')], { requires: [{ t: 'quest', id: 'sci_age_medicine' }] }),
  single('sci_three_awake', 'A Household Reborn', 'science', 'Wake three sleepers and give each a place in the settlement.', [st('woke', 'Wake three sleepers', { t: 'flag', flag: 'revived_3' })], [{ t: 'trust', amount: 8 }, { t: 'item', item: 'tools', qty: 3 }, hist('Three new voices join the evening meal.')], { requires: [{ t: 'quest', id: 'sci_first_awakening' }] }),
  single('sci_dawn', 'The Dawn Beacon', 'science', 'Complete the Restoration of Civilization research and light the Dawn Beacon.', [st('tech', 'Complete Restoration of Civilization', { t: 'flag', flag: 'tech_restoration_of_civilization' }), st('lit', 'Light the Dawn Beacon', { t: 'flag', flag: 'dawn_beacon_lit' })], [{ t: 'trust', amount: 10 }, hist('Civilization is no longer a memory. The Dawn Beacon is lit.')], { requires: [{ t: 'quest', id: 'sci_age_electricity' }] }),
];

export const QUEST_DEFS: readonly QuestDef[] = [MAIN, ...TRIBES, ...SIDE, ...FRONTIER, ...SCIENCE_AGES, ...NARRATIVE_QUESTS];
