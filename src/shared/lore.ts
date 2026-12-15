import type { CharacterId, CommunityId, EraId } from './types';

/** Canonical ordered technology eras. Index = era rank. */
export const ERAS: readonly EraId[] = [
  'survival',
  'community',
  'craftsmanship',
  'metallurgy',
  'engineering',
  'scientific',
  'electrical',
  'industrial',
];

export const ERA_NAMES: Readonly<Record<EraId, string>> = {
  survival: 'Survival',
  community: 'Community',
  craftsmanship: 'Craftsmanship',
  metallurgy: 'Metallurgy',
  engineering: 'Engineering',
  scientific: 'Scientific',
  electrical: 'Electrical',
  industrial: 'Industrial',
};

export const COMMUNITIES: readonly CommunityId[] = ['sylvan', 'rivermark', 'stoneveil', 'greenhollow', 'ashenfolk', 'windward'];

export const COMMUNITY_NAMES: Readonly<Record<CommunityId, string>> = {
  sylvan: 'Sylvan',
  rivermark: 'Rivermark',
  stoneveil: 'Stoneveil',
  greenhollow: 'Greenhollow',
  ashenfolk: 'Ashenfolk',
  windward: 'Windward',
};

export const CHARACTERS: Readonly<Record<CharacterId, { name: string; role: string }>> = {
  kairo: { name: 'Kairo', role: 'Protagonist' },
  mira: { name: 'Mira', role: 'Herbalist and medical pioneer' },
  doran: { name: 'Doran', role: 'Craftsman and engineer' },
  sena: { name: 'Sena', role: 'Explorer and navigator' },
  taven: { name: 'Taven', role: 'Mountain scout' },
};

export function eraRank(era: EraId): number {
  return ERAS.indexOf(era);
}
