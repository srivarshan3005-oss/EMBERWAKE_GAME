/**
 * RESERVED service interfaces for systems owned by other teams.
 *
 * These are the MINIMUM surfaces the Foundation guarantees exist so teams can integrate
 * without the Foundation importing their code. The owning team implements and registers
 * the service under the matching token (see shared/tokens.ts) and may EXTEND the interface
 * additively. They must not remove or rename members.
 */

/** Owned by Claude 2 (Phase 4). Single shared inventory. */
export interface IInventoryService {
  count(itemId: string): number;
  has(itemId: string, amount?: number): boolean;
  /** Returns amount actually added (may be less if full). */
  add(itemId: string, amount: number): number;
  /** Returns true if the full amount was removed. */
  remove(itemId: string, amount: number): boolean;
}

/** Owned by Claude 2 (Phase 6). Technology / research unlock queries. */
export interface IResearchService {
  isUnlocked(techId: string): boolean;
}

/** Owned by Claude 3 (Phase 7). Lookup of villagers for other systems. */
export interface INpcDirectory {
  count(): number;
  getName(npcId: string): string | undefined;
}

/** Owned by Claude 3 (Phase 9). Quest state queries for other systems. */
export interface IQuestService {
  isCompleted(questId: string): boolean;
}
