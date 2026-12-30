import type { NarrativeEffect } from './types';

export interface SiteReward { text: string; effects: NarrativeEffect[] }

/** One-time rewards for finding story sites. Paid by the host exactly once per site (see NarrativeSave.siteRewards). */
export const SITE_REWARDS: Readonly<Record<string, SiteReward>> = {
  travellers_cairn: { text: 'A weathered survey chart is wedged between the stones.', effects: [{ t: 'item', item: 'survey_chart', qty: 1 }] },
  wardens_watchtower: { text: 'Two signal flares sit in a sealed clay jar beside the beacon basin.', effects: [{ t: 'item', item: 'signal_flare', qty: 2 }] },
  drowned_archive: { text: 'You carry one intact tablet out of the silt. It is warm.', effects: [{ t: 'item', item: 'relic', qty: 1 }] },
  lanternfall_pier: { text: 'Windward sailors left offerings of dried fish under the lamp-posts.', effects: [{ t: 'item', item: 'food', qty: 4 }] },
  sleepers_ring: { text: 'Standing in the ring steadies the people who know you are here.', effects: [{ t: 'trust', amount: 3 }] },
  herbwife_hut: { text: 'The herbwife’s planting beds still hold healthy herbs.', effects: [{ t: 'item', item: 'herbs', qty: 4 }] },
  last_wardens_camp: { text: 'The wardens’ tools are stacked neatly, ready for morning.', effects: [{ t: 'item', item: 'tools', qty: 2 }] },
};
/** Sites without an authored reward still reward the effort of exploring. */
export const GENERIC_SITE_REWARD: SiteReward = { text: 'Others in the settlement will want to hear about this place.', effects: [{ t: 'trust', amount: 1 }] };
