import type { ClockPort, EventPort, HousingPort, PlayerPort, SettlementPort, StockpilePort, TechPort, WorldPort } from './ports';
import type { RelationshipBook } from './relationships';
import type { Rng } from './rng';
import type { Activity, NeedId, Vec3, Villager } from './types';

export interface CivDeps {
  world: WorldPort;
  stockpile: StockpilePort;
  settlement: SettlementPort;
  clock: ClockPort;
  events: EventPort;
  /** Optional Phase 8 ports. */
  player?: PlayerPort;
  housing?: HousingPort;
  tech?: TechPort;
}

/** Implemented by the wildlife system; lets hunter and herder jobs act on the living ecosystem. */
export interface WildlifeHooks {
  findHuntTarget(from: Vec3, maxDistance: number): { id: string; position: Vec3 } | null;
  attemptHunt(id: string, hunter: Villager): { killed: boolean; drops: Record<string, number> };
  nextProduct(): { id: string; position: Vec3 } | null;
  collectProduct(id: string, herder: Villager): { item: string; qty: number } | null;
  huntDemand(): number;
  herdDemand(): number;
}

/** Implemented by the trade system; lets the merchant job drive caravan preparation. */
export interface TradeHooks {
  pendingCount(): number;
  nextPendingOrder(): { id: string } | null;
  prepare(orderId: string, merchant: Villager): void;
}

export interface CivContext extends CivDeps {
  rng: Rng;
  relationships: RelationshipBook;
  villagers: Map<string, Villager>;
  trade?: TradeHooks;
  wildlife?: WildlifeHooks;
  workshop?: WorkshopHooks;
  /** Work-time divisor set by world events (storms etc.). 1 = normal. */
  workSpeed: number;
  /** Need-decay multipliers set by world events. */
  needDecay: Partial<Record<NeedId, number>>;
}

/** Optional workshop bridge used by the craftsman job. */
export interface WorkshopHooks {
  nextOrder(villagerId: string): Activity | null;
  completeOrder(orderId: string, villagerId: string): void;
  releaseWorker(villagerId: string): void;
  pendingCount(): number;
}
