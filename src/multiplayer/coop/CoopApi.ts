import type { GamePhase } from '@/shared/types';
import type { CoopNetwork } from '../net/CoopNetwork';
import type { SignalingClient } from '../net/SignalingClient';
import type { VoiceChat } from '../net/VoiceChat';
import type { CoopAudioService } from './CoopAudio';
import type { DuoConnectionState, DuoRole, MarkerKind, MarkerWire, VoiceMic } from '../DuoProtocol';
import type { MissionWire } from './CoopMissions';

export interface PlayerRow {
  id: string; name: string; color: number; role: DuoRole; self: boolean; rtt: number | null;
  link: 'webrtc' | 'relay' | 'local' | 'none'; mic: VoiceMic; speaking: boolean; state: string; voiceLink: string;
}
export interface ChatLine { id: number; from: string; name: string; text: string; ts: number; self: boolean }

/** What the cooperative UI may do. Implemented by MultiplayerModule; keeps the UI free of game internals. */
export interface CoopApi {
  readonly net: CoopNetwork;
  readonly voice: VoiceChat;
  readonly audio: CoopAudioService | undefined;
  readonly phase: GamePhase;
  readonly status: DuoConnectionState;
  readonly statusDetail: string;
  readonly role: DuoRole | null;
  readonly sessionActive: boolean;
  readonly chat: readonly ChatLine[];
  readonly markerKind: MarkerKind;
  readonly forceRelay: boolean;
  readonly serverUrl: string | null;
  readonly customIceJson: string;
  profileName: string;
  seedText: string;
  getSignaling(): SignalingClient | null;
  onChange(listener: () => void): () => void;
  toast(message: string, kind?: 'info' | 'success' | 'warning'): void;
  setServerUrl(text: string): string | null;
  setCustomIce(json: string): string | null;
  setForceRelay(value: boolean): void;
  connectServer(): void;
  disconnectServer(): void;
  hostRoom(opts: { maxPlayers: number; public: boolean }): boolean;
  joinRoom(code: string): boolean;
  hostManual(): Promise<string>;
  applyManualAnswer(text: string): Promise<void>;
  joinManual(text: string): Promise<string>;
  startSharedJourney(): void;
  leave(): void;
  kick(id: string): void;
  players(): PlayerRow[];
  sendChat(text: string): void;
  missions(): MissionWire[];
  nameOf(id: string): string;
  markers(): MarkerWire[];
  setMarkerKind(kind: MarkerKind): void;
  placePing(): void;
  removeMarker(id: string): void;
  inviteFriend(profileId: string): void;
  /** In-game UI focus: pauses gameplay input while a panel or text box is open. */
  lockUi(owner: string): void;
  unlockUi(owner: string): void;
}
