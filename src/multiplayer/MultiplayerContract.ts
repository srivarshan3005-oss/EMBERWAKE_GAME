import { createToken } from '@/core/ServiceRegistry';
import type { SharedAction, DuoConnectionState, DuoRole } from './DuoProtocol';
import type { Vec3 } from '@/shared/types';

export interface MultiplayerService {
  readonly role: DuoRole | null;
  readonly connected: boolean;
  readonly state: DuoConnectionState;
  requestAction(targetId: string, action: SharedAction, actorPosition: Vec3): boolean;
  /** Latest replicated position of a connected teammate (for team markers on the map), or null. */
  remotePeer?(): { name: string; x: number; z: number } | null;
  /** All recently replicated teammates (co-op supports up to four players). */
  remotePeers?(): ReadonlyArray<{ id: string; name: string; x: number; z: number }>;
  /** Id of the local player inside the current session (stable server profile id in room mode). */
  readonly localId: string;
  /** True while this player is in any session (host or guest), connected or reconnecting. */
  readonly inSession: boolean;
  /** Everyone currently in the session, including the local player. Empty when offline. */
  players(): ReadonlyArray<{ id: string; name: string; self: boolean; role: DuoRole }>;
  /** Send a chat line to the session (no-op offline). */
  sendChat(text: string): boolean;
}

export const MultiplayerToken = createToken<MultiplayerService>('MultiplayerService');
