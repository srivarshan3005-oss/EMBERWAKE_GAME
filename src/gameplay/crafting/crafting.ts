import type { EventSink, PlayerPort } from '../contracts/ports';
import type { StackSpec, StationId, Vec3 } from '../contracts/types';
import type { RecipeDef } from '../data/recipes';
import type { Inventory } from '../inventory/inventory';
import type { ItemRegistry } from '../inventory/items';
import { asArray, asNumber, asRecord, asString, SaveDataError } from '../util/errors';

export interface UnlockQuery {
  isRecipeUnlocked(recipeId: string): boolean;
  isBlueprintUnlocked(blueprintId: string): boolean;
  isCropUnlocked(cropId: string): boolean;
}

export interface StationQuery {
  /** Stations usable from this position (always includes 'hand'; fuelled stations only when lit). */
  getAvailableStations(pos: Vec3): ReadonlySet<StationId>;
}

export type CraftBlockReason = 'unknown_recipe' | 'locked' | 'missing_station' | 'missing_ingredients';
export type CraftCheck = { ok: true } | { ok: false; reason: CraftBlockReason };
export type EnqueueResult = { ok: true; queueId: number } | { ok: false; reason: CraftBlockReason | 'queue_full' };

interface QueueEntry {
  id: number;
  recipeId: string;
  remaining: number;
}

export class CraftingSystem {
  /** Technology and workshop refinements speed up the player's craft queue (1 = baseline). */
  speedMultiplier = 1;
  private readonly recipes = new Map<string, RecipeDef>();
  private queue: QueueEntry[] = [];
  private pending: StackSpec[] = [];
  private nextId = 1;

  constructor(
    defs: readonly RecipeDef[],
    private readonly items: ItemRegistry,
    private readonly inventory: Inventory,
    private readonly stations: StationQuery,
    private readonly unlocks: UnlockQuery,
    private readonly player: PlayerPort,
    private readonly events: EventSink,
    private readonly maxQueue = 5,
  ) {
    for (const d of defs) this.recipes.set(d.id, d);
  }

  getRecipe(id: string): RecipeDef | undefined {
    return this.recipes.get(id);
  }

  /** Every recipe the player has unlocked (regardless of materials/station). */
  listUnlockedRecipes(): RecipeDef[] {
    return [...this.recipes.values()].filter((r) => this.unlocks.isRecipeUnlocked(r.id));
  }

  canCraft(recipeId: string): CraftCheck {
    const r = this.recipes.get(recipeId);
    if (!r) return { ok: false, reason: 'unknown_recipe' };
    if (!this.unlocks.isRecipeUnlocked(recipeId)) return { ok: false, reason: 'locked' };
    if (!this.stations.getAvailableStations(this.player.getPosition()).has(r.station)) return { ok: false, reason: 'missing_station' };
    if (!this.inventory.hasAll(r.inputs)) return { ok: false, reason: 'missing_ingredients' };
    return { ok: true };
  }

  /** Validates, consumes ingredients immediately, and queues the craft. */
  enqueue(recipeId: string): EnqueueResult {
    const check = this.canCraft(recipeId);
    if (!check.ok) return check;
    if (this.queue.length >= this.maxQueue) return { ok: false, reason: 'queue_full' };
    const r = this.recipes.get(recipeId) as RecipeDef;
    this.inventory.removeAll(r.inputs);
    const entry: QueueEntry = { id: this.nextId++, recipeId, remaining: r.craftSeconds };
    this.queue.push(entry);
    return { ok: true, queueId: entry.id };
  }

  /** Cancels a queued craft and returns its ingredients (overflow goes to the pending tray). */
  cancel(queueId: number): boolean {
    const i = this.queue.findIndex((q) => q.id === queueId);
    if (i < 0) return false;
    const [entry] = this.queue.splice(i, 1);
    const r = this.recipes.get((entry as QueueEntry).recipeId) as RecipeDef;
    this.deliver(r.inputs);
    return true;
  }

  getQueue(): readonly Readonly<QueueEntry>[] {
    return this.queue;
  }

  getPending(): readonly StackSpec[] {
    return this.pending;
  }

  /** Moves pending outputs into the inventory as space allows. Returns count of items moved. */
  claimPending(): number {
    let moved = 0;
    const still: StackSpec[] = [];
    for (const p of this.pending) {
      const fit = Math.min(p.count, this.inventory.freeSpaceFor(p.itemId));
      if (fit > 0) {
        this.inventory.add(p.itemId, fit);
        moved += fit;
      }
      if (p.count - fit > 0) still.push({ itemId: p.itemId, count: p.count - fit });
    }
    this.pending = still;
    return moved;
  }

  /** Advances the head of the queue. Fuelled/stationary crafts pause while their station is unavailable. */
  update(dt: number): void {
    if (this.pending.length > 0) this.claimPending();
    const head = this.queue[0];
    if (!head || dt <= 0) return;
    const r = this.recipes.get(head.recipeId) as RecipeDef;
    if (!this.stations.getAvailableStations(this.player.getPosition()).has(r.station)) return;
    head.remaining -= dt * this.speedMultiplier;
    if (head.remaining > 0) return;
    this.queue.shift();
    this.deliver(r.outputs);
    this.events.emit('craft:completed', { recipeId: r.id, outputs: r.outputs.map((o) => ({ ...o })) });
  }

  serialize(): { nextId: number; queue: QueueEntry[]; pending: StackSpec[] } {
    return { nextId: this.nextId, queue: this.queue.map((q) => ({ ...q })), pending: this.pending.map((p) => ({ ...p })) };
  }

  restore(data: unknown): void {
    const r = asRecord(data, 'crafting');
    const nextId = asNumber(r.nextId, 'nextId', 1);
    const queue = asArray(r.queue, 'queue').map((e, i): QueueEntry => {
      const q = asRecord(e, `queue[${i}]`);
      const recipeId = asString(q.recipeId, 'recipeId');
      if (!this.recipes.has(recipeId)) throw new SaveDataError(`unknown recipe ${recipeId}`);
      return { id: asNumber(q.id, 'id', 1), recipeId, remaining: asNumber(q.remaining, 'remaining', 0) };
    });
    const pending = asArray(r.pending, 'pending').map((e, i): StackSpec => {
      const p = asRecord(e, `pending[${i}]`);
      const itemId = asString(p.itemId, 'itemId');
      if (!this.items.has(itemId)) throw new SaveDataError(`unknown item ${itemId}`);
      return { itemId, count: asNumber(p.count, 'count', 1) };
    });
    this.nextId = nextId;
    this.queue = queue;
    this.pending = pending;
  }

  /** Puts items in the inventory; whatever does not fit waits in the pending tray (saved, auto-claimed). */
  deliver(specs: readonly StackSpec[]): void {
    for (const s of specs) {
      const leftover = this.inventory.add(s.itemId, s.count);
      if (leftover > 0) this.addPending(s.itemId, leftover);
    }
  }

  private addPending(itemId: string, count: number): void {
    const existing = this.pending.find((p) => p.itemId === itemId);
    if (existing) existing.count += count;
    else this.pending.push({ itemId, count });
  }
}
