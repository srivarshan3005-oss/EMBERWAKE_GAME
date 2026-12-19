import type { NarrativeCond, NarrativeEffect } from './types';

/** A one-time story moment that fires when the world reaches the right state. Announced through Communications. */
export interface Encounter { id: string; title: string; text: string; when: NarrativeCond; effects: NarrativeEffect[]; kind?: 'event' | 'discovery' | 'community' }

const hist = (text: string): NarrativeEffect => ({ t: 'history', text });

export const ENCOUNTERS: readonly Encounter[] = [
  { id: 'first_frost_vigil', title: 'The First Frost Vigil', kind: 'community',
    when: { t: 'all', of: [{ t: 'season', is: 'winter' }, { t: 'pop', min: 4 }] },
    text: 'On the first hard frost, people drift to the fire without being asked. Nobody speaks of the ones who are not here. Everyone sits a little closer.',
    effects: [{ t: 'trust', amount: 3 }, { t: 'flag', flag: 'vigil_held', value: true }, hist('The settlement held its first frost vigil.')] },
  { id: 'ember_lights_over_reach', title: 'Ember Lights', kind: 'discovery',
    when: { t: 'all', of: [{ t: 'flag', flag: 'found_hearthstone' }, { t: 'season', is: 'autumn' }, { t: 'day', min: 8 }] },
    text: 'Pale lights drift upward over the horizon in the evening, slow as breath. The old wardens called it the lattice exhaling. You find yourself holding your own.',
    effects: [{ t: 'lore', id: 'emberfall_lore' }, hist('Ember lights rose over the Forgotten Reach.')] },
  { id: 'traveller_with_map', title: 'A Map Left at the Fire', kind: 'discovery',
    when: { t: 'all', of: [{ t: 'sites', min: 4 }, { t: 'day', min: 12 }] },
    text: 'A stranger leaves a hand-drawn map beside the fire and is gone before dawn. It marks ground you have already walked, in a hand almost identical to your own.',
    effects: [{ t: 'item', item: 'survey_chart', qty: 1 }, { t: 'lore', id: 'plains_monolith_lore' }, hist('A traveller left a map no one could trace.')] },
  { id: 'first_morning_song', title: 'Someone Is Singing', kind: 'community',
    when: { t: 'flag', flag: 'revived_3' },
    text: 'Before dawn someone starts singing while they work: no words, only a tune. By the second verse, three more voices have joined in.',
    effects: [{ t: 'trust', amount: 4 }, hist('Singing returned to the settlement at dawn.')] },
  { id: 'kairo_cairn_remembered', title: 'A Fire at the Cairn', kind: 'event',
    when: { t: 'flag', flag: 'kairo_shared_memory' },
    text: 'Someone has built a small fire at the foot of the Traveller’s Cairn, and kept it burning all night. Nobody says who. Everyone knows.',
    effects: [{ t: 'trust', amount: 2 }, hist('A fire was kept at the Traveller’s Cairn.')] },
  { id: 'silences_witnessed', title: 'The Pattern Holds', kind: 'discovery',
    when: { t: 'flag', flag: 'knows_silences' },
    text: 'You lay the seven silences side by side and see it: every one was left facing the same direction, toward the warm stone at the heart of Auren.',
    effects: [{ t: 'lore', id: 'meridian_bridge' }, hist('The pattern of the Seven Silences became clear.')] },
];
