import { createToken } from '@/core/ServiceRegistry';
import type { NarrativeSystem } from './NarrativeSystem';
import type { DialogueView } from './types';

/** Installed by the multiplayer module on co-op guests so story actions are validated and executed by the host. */
export interface NarrativeRouter { active(): boolean; send(op: string, id: string, arg: string): boolean }

export interface NarrativeService {
  readonly system: NarrativeSystem;
  /** Opens the dialogue panel for an NPC with authored dialogue. Returns false when the NPC has none. */
  openConversation(villagerId: string): boolean;
  currentView(): DialogueView | null;
  /** Opens Kairo's reflection conversation. */
  openReflection(): boolean;
  /** Mission actions from the journal. On co-op guests they are sent to the host; they never mutate local state. */
  acceptQuest(id: string): boolean;
  chooseQuest(id: string, choice: string): boolean;
  /** Co-op: render a conversation state sent by the host. Ignored unless it answers a request this guest made. */
  showRemoteView(view: DialogueView | null): void;
  router: NarrativeRouter | null;
  /** Tracker data for HUD / map: the mission to highlight and who is travelling with the player. */
  tracker(): TrackerInfo;
}
export interface TrackerInfo { title: string | null; goal: string | null; progress: string | null; awaitingChoice: boolean; companions: string[] }
export const NarrativeToken = createToken<NarrativeService>('NarrativeService');
