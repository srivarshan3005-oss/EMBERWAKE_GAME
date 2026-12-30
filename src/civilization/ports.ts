/**
 * PORTS: the minimum surface the civilization module needs from other teams.
 * These are PROPOSED interfaces. Claude 1 (world/player/events/save) and
 * Claude 2 (stockpile, construction, farming) should provide adapters that
 * satisfy them, or tell us how their real interfaces differ. See
 * docs/CIVILIZATION_PORTS.md.
 */
import type { Vec3 } from './types';

export type ResourceKind = 'wood' | 'stone' | 'fiber' | 'forage';

export interface ResourceNodeRef { id: string; kind: ResourceKind; position: Vec3 }

/** Owned by Claude 1 (world engine). */
export interface WorldPort {
  isWalkable(p: Vec3): boolean;
  groundHeightAt(x: number, z: number): number;
  findNearestResource(kind: ResourceKind, from: Vec3, maxDistance: number): ResourceNodeRef | null;
  /** Removes up to `amount` from the node; returns the amount actually harvested. */
  harvestNode(nodeId: string, amount: number): number;
}

/** Owned by Claude 2 (inventory / settlement storage). */
export interface StockpilePort {
  count(item: string): number;
  add(item: string, qty: number): void;
  /** Returns false (and changes nothing) if not enough stock. */
  remove(item: string, qty: number): boolean;
}

export interface FarmPlotRef { id: string; position: Vec3; needsWork: boolean }
export interface ConstructionSiteRef { id: string; position: Vec3; remainingWork: number }

/** Owned by Claude 2 (construction, farming, settlement). */
export interface SettlementPort {
  storageLocation(): Vec3;
  bedLocation(villagerId: string): Vec3 | null;
  gatheringPlace(): Vec3;
  farmPlots(): FarmPlotRef[];
  /** Returns produced goods, if any. `effort` is skill-scaled work units. */
  tendPlot(plotId: string, effort: number): { item: string; qty: number } | null;
  constructionSites(): ConstructionSiteRef[];
  /** Returns remaining work after contribution. */
  contributeLabor(siteId: string, effort: number): number;
}

/** Owned by Claude 1 (day/night cycle). Hours in [0, 24). */
export interface ClockPort { hourOfDay(): number }

export interface CivilizationEvents {
  'villager:spawned': { id: string };
  'villager:jobChanged': { id: string; from: string; to: string };
  'villager:skillLevelUp': { id: string; skill: string; level: number };
  'villager:needCritical': { id: string; need: string };
  'villager:delivered': { id: string; item: string; qty: number };
  'relationship:changed': { a: string; b: string; affinity: number; trust: number };
  // ---- Phase 8 ----
  'diplomacy:contact': { tribeId: string };
  'diplomacy:statusChanged': { tribeId: string; from: string; to: string };
  'diplomacy:pactSigned': { tribeId: string };
  'diplomacy:pactCancelled': { tribeId: string };
  'diplomacy:allianceFormed': { a: string; b: string };
  'diplomacy:allianceBroken': { a: string; b: string };
  'diplomacy:rivalryFormed': { a: string; b: string };
  'diplomacy:rivalryEnded': { a: string; b: string };
  'diplomacy:aidRequested': { id: string; tribeId: string; good: string; qty: number };
  'diplomacy:aidFulfilled': { id: string; tribeId: string };
  'trade:orderPlaced': { id: string; tribeId: string };
  'trade:orderCancelled': { id: string; tribeId: string };
  'trade:caravanDeparted': { id: string; tribeId: string };
  'trade:caravanArrived': { id: string; tribeId: string };
  'trade:completed': { id: string; tribeId: string; lost: boolean; value: number };
  'trade:offerAccepted': { id: string; tribeId: string };
  'economy:shortage': { tribeId: string; good: string };
  'economy:famine': { tribeId: string };
  'tribe:eraAdvanced': { tribeId: string; era: number };
  'settlement:populationGrew': { id: string; source: string };
  'settlement:tierChanged': { from: string; to: string };
  // ---- Phase 9 ----
  'villager:gifted': { id: string; item: string; qty: number };
  'wildlife:born': { id: string; species: string; source: string };
  'wildlife:died': { id: string; species: string; cause: string };
  'wildlife:killed': { id: string; species: string; by: string; diet: string; rare: boolean };
  'wildlife:predation': { predator: string; prey: string; species: string };
  'wildlife:domesticated': { id: string; species: string };
  'wildlife:migrationStarted': { species: string; to: string };
  'wildlife:statusChanged': { species: string; from: string; to: string };
  'wildlife:playerAttack': { id: string; species: string; damage: number };
  'wildlife:sacredKilled': { id: string; species: string; tribeId: string };
  'wildlife:productReady': { id: string; item: string };
  'world:seasonStarted': { season: string; year: number };
  'world:eventStarted': { id: string; kind: string; region: string; tribeId: string; severity: number };
  'world:eventEnded': { id: string; kind: string };
  'world:disaster': { id: string; kind: string; region: string };
  'world:discovery': { id: string; region: string };
  'world:milestone': { id: string; text: string };
  'world:regionEntered': { region: string };
  'story:siteDiscovered': { id: string; region: string };
  'story:loreUnlocked': { id: string };
  'story:flag': { flag: string; value: boolean };
  'story:ending': { id: string; title: string };
  'quest:available': { id: string; title: string };
  'quest:started': { id: string; title: string };
  'quest:stageAdvanced': { id: string; stage: string };
  'quest:completed': { id: string; title: string; outcome: string };
  'quest:failed': { id: string; title: string; reason: string };
  'quest:reward': { id: string; item: string; qty: number };
  // ---- Narrative layer (Claude Team 5) ----
  'narrative:talked': { id: string; story: string };
  'narrative:encounter': { id: string };
  'narrative:milestone': { story: string; level: string };
  'narrative:companionChanged': { story: string; on: boolean };
  /** Inbound signals other teams may emit through `world.signal()`. */
  'science:discovered': { id: string };
  'construction:completed': { kind: string };
}

/** Owned by Claude 1 (event bus). */
export interface EventPort {
  emit<K extends keyof CivilizationEvents>(type: K, payload: CivilizationEvents[K]): void;
}

/** Owned by Claude 1 (save system): register one contributor per module. */
export interface SaveContributor<T = unknown> {
  readonly key: string;
  readonly version: number;
  serialize(): T;
  deserialize(data: T): void;
}

// ---- Phase 8 optional ports (all PROPOSED; features degrade gracefully when absent) ----

/** Owned by Claude 1 (player controller). Enables automatic first contact with tribes. */
export interface PlayerPort { position(): Vec3 }

/** Owned by Claude 2 (construction). Number of villagers the settlement can house. */
export interface HousingPort { capacity(): number }

/** Owned by Claude 2 (technology). Player's current era, 1..8 (Survival..Industrial). */
export interface TechPort { currentEra(): number }
