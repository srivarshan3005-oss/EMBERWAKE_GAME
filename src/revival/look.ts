import type { Appearance } from './types';
import { ROSTER_BY_ID } from './roster';

/** Appearance lookup so the shared villager renderer can draw revived characters as themselves. */
export function lookFor(storyId: string | undefined): Appearance | undefined {
  return storyId ? ROSTER_BY_ID.get(storyId)?.appearance : undefined;
}
