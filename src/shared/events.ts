import type { BiomeId, EraId, GamePhase, RegionId, Vec3 } from './types';
import type { WorldFeature } from './contracts/world';

/**
 * Canonical event map. Convention: "<domain>:<pastTenseOrNoun>" in camelCase.
 *
 * Other teams add their own events WITHOUT editing this file, by declaration merging
 * from inside their own module:
 *
 *   declare module '@/shared/events' {
 *     interface GameEvents { 'inventory:changed': { itemId: string; delta: number } }
 *   }
 */
export interface GameEvents {
  'game:phaseChanged': { from: GamePhase; to: GamePhase };
  'game:started': { seed: number; isNew: boolean; /** Absent for legacy emitters (treated as 'exploration'). */ mode?: 'exploration' | 'battleRoyale' };
  /** A fresh journey has reset its save state and is about to load terrain for this seed. */
  'world:seedChanged': { seed: number };
  'game:eraChanged': { from: EraId; to: EraId };
  'save:completed': { slot: string; reason: 'manual' | 'auto' };
  'save:failed': { slot: string; error: string };
  'save:loaded': { slot: string };
  'player:spawned': { position: Vec3 };
  /** Local profile appearance selection; this is not an authenticated account identity. */
  'player:appearanceChanged': { skin: number; hair: number };
  'player:outfitChanged': { color: number };
  'player:styleChanged': { hairStyle: 'short' | 'swept' | 'tied' | 'curly' | 'long'; accessory: 'none' | 'goggles' | 'headband' | 'scarf' | 'respirator' | 'helmet' | 'pauldron' | 'radio' };
  'player:facePresetChanged': { facePreset: 'classic' | 'round' | 'angular' };
  'player:regionChanged': { from: RegionId | null; to: RegionId; isNewDiscovery: boolean };
  'player:biomeChanged': { from: BiomeId | null; to: BiomeId };
  'world:ready': { seed: number };
  'world:chunkLoaded': { cx: number; cz: number; features: readonly WorldFeature[] };
  'world:chunkUnloaded': { cx: number; cz: number };
  'world:featureRemoved': { id: string };
  /** A chunk mesh could not be built after every retry. The world stays walkable (collision is data-driven). */
  'world:chunkFailed': { cx: number; cz: number; error: string };
  /** The player walked into / out of a cave chamber. */
  'world:caveEntered': { id: string; name: string; region: RegionId };
  'world:caveExited': { id: string };
  /** Cave sites changed (e.g. island terrain overrode one); renderers rebuild from `ICaveService.sites`. */
  'world:cavesChanged': { count: number };
  /** Player pressed interact on a world feature. Claude 2 listens for this to implement gathering. */
  'world:featureInteracted': { feature: WorldFeature };
  'world:hourChanged': { hour: number; day: number };
  'world:dayChanged': { day: number };
  'interaction:focusChanged': { id: string | null; prompt: string | null };
  /** Hint for the hitch key (handcart). `text` is null when the key has nothing to do. */
  'transport:hint': { text: string | null; key?: string };
  'interaction:performed': { id: string };
  'ui:toast': { message: string; kind?: 'info' | 'success' | 'warning' };
  /** Opens the manual-signaling two-player co-op panel. */
  'multiplayer:open': Record<string, never>;
}
