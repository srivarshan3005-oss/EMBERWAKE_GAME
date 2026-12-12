import { createToken } from '@/core/ServiceRegistry';
import type { SharedAction, DuoConnectionState, DuoRole } from './DuoProtocol';
import type { Vec3 } from '@/shared/types';

export interface MultiplayerService {
  readonly role: DuoRole | null;
  readonly connected: boolean;
  readonly state: DuoConnectionState;
  requestAction(targetId: string, action: SharedAction, actorPosition: Vec3): boolean;
}

export const MultiplayerToken = createToken<MultiplayerService>('MultiplayerService');
