import { PlayerAvatar, type PlayerAvatarOptions } from '@/player/PlayerAvatar';
import { GlbCharacterBody } from '@/character/glb/GlbCharacterBody';

/**
 * Single place that decides which body a character gets. The procedural avatar is the default (adult proportions, face, hair).
 * The rigged GLB body (CC0 KayKit mannequin, stylised/chibi) is opt-in with `?body=glb` until the owner chooses a direction.
 * A GLB body shows the procedural body until its model has loaded and keeps it forever if loading fails.
 */
export function useGlbBodies(): boolean {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
  if ((import.meta as { env?: { MODE?: string } }).env?.MODE === 'test') return false;
  return /[?&]body=glb\b/.test(window.location.search);
}

export function createAvatar(options?: PlayerAvatarOptions): PlayerAvatar {
  return useGlbBodies() ? new GlbCharacterBody(options) : new PlayerAvatar(options);
}
