import { createToken } from '@/core/ServiceRegistry';
import type { Vec3 } from '@/civilization/types';

/**
 * Who else is in the world right now. The multiplayer module registers this on the host so shared systems (revival ceremonies)
 * can tell whether any connected guest is near without knowing anything about networking. Absent in solo play.
 */
export interface PlayerPresence {
  /** Positions of connected remote players only (the local player is not included). Disconnected peers are not listed. */
  remotePositions(): ReadonlyArray<Vec3>;
}
export const PlayerPresenceToken = createToken<PlayerPresence>('PlayerPresence');
