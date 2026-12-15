import type { RecipeDef } from '../gameplay/data/recipes';
import type { StationId } from '../gameplay/contracts/types';
import type { Activity, Vec3 } from './types';
import type { StockpilePort } from './ports';

export interface WorkshopStation { id: string; station: StationId; position: Vec3; operational: boolean }
export interface WorkshopStationPort { find(station: StationId): WorkshopStation | null }
export interface WorkshopOrder {
  id: string;
  recipeId: string;
  quantity: number;
  remainingSeconds: number;
  status: 'queued' | 'working' | 'blocked' | 'completed';
  reserved: boolean;
  assignedVillagerId: string | null;
  stationId: string;
}
export interface WorkshopSave { version: 1; nextId: number; orders: WorkshopOrder[] }

/** Persistent settlement production queue. Inputs are reserved when an order is placed. */
export class WorkshopAutomation {
  private readonly recipes = new Map<string, RecipeDef>();
  private orders: WorkshopOrder[] = [];
  private nextId = 1;

  constructor(
    recipes: readonly RecipeDef[],
    private readonly stockpile: StockpilePort,
    private readonly stations: WorkshopStationPort,
    private readonly isUnlocked: (recipeId: string) => boolean,
    private readonly emit: (type: string, payload: unknown) => void = () => undefined,
  ) {
    for (const recipe of recipes) this.recipes.set(recipe.id, recipe);
  }

  enqueue(recipeId: string, quantity = 1): { ok: true; orderId: string } | { ok: false; reason: 'unknown_recipe' | 'locked' | 'invalid_quantity' | 'missing_station' | 'missing_materials' } {
    const recipe = this.recipes.get(recipeId);
    if (!recipe) return { ok: false, reason: 'unknown_recipe' };
    if (!this.isUnlocked(recipeId)) return { ok: false, reason: 'locked' };
    if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) return { ok: false, reason: 'invalid_quantity' };
    const station = this.stations.find(recipe.station);
    if (!station?.operational) return { ok: false, reason: 'missing_station' };
    if (recipe.inputs.some((input) => this.stockpile.count(input.itemId) < input.count * quantity)) return { ok: false, reason: 'missing_materials' };

    const removed: Array<{ itemId: string; count: number }> = [];
    for (const input of recipe.inputs) {
      const count = input.count * quantity;
      if (!this.stockpile.remove(input.itemId, count)) {
        for (const prior of removed) this.stockpile.add(prior.itemId, prior.count);
        return { ok: false, reason: 'missing_materials' };
      }
      removed.push({ itemId: input.itemId, count });
    }
    const id = `workorder_${this.nextId++}`;
    this.orders.push({ id, recipeId, quantity, remainingSeconds: recipe.craftSeconds * quantity, status: 'queued', reserved: true, assignedVillagerId: null, stationId: station.id });
    this.emit('workshop:orderQueued', { id, recipeId, quantity, stationId: station.id });
    return { ok: true, orderId: id };
  }

  /** Called by the craftsman job planner. A worker owns at most one order. */
  nextOrder(villagerId: string): Activity | null {
    this.refreshOrders();
    const owned = this.orders.find((o) => o.assignedVillagerId === villagerId && o.status === 'working');
    const order = owned ?? this.orders.find((o) => o.status === 'queued' && o.assignedVillagerId === null);
    if (!order) return null;
    const recipe = this.recipes.get(order.recipeId);
    const station = recipe ? this.stations.find(recipe.station) : null;
    if (!recipe || !station?.operational) {
      if (order.assignedVillagerId === villagerId) {
        order.assignedVillagerId = null;
        order.status = 'blocked';
      }
      return null;
    }
    order.assignedVillagerId = villagerId;
    order.status = 'working';
    order.stationId = station.id;
    return { type: 'work', target: { ...station.position }, targetId: station.id, duration: order.remainingSeconds, elapsed: 0, data: { orderId: order.id } };
  }

  completeOrder(orderId: string, villagerId: string): boolean {
    const order = this.orders.find((o) => o.id === orderId);
    if (!order || order.status !== 'working' || order.assignedVillagerId !== villagerId) return false;
    const recipe = this.recipes.get(order.recipeId);
    const station = recipe ? this.stations.find(recipe.station) : null;
    if (!recipe || !station?.operational) {
      if (recipe && order.reserved) for (const input of recipe.inputs) this.stockpile.add(input.itemId, input.count * order.quantity);
      order.reserved = false;
      order.status = 'blocked';
      order.assignedVillagerId = null;
      order.remainingSeconds = recipe ? recipe.craftSeconds * order.quantity : order.remainingSeconds;
      this.emit('workshop:orderBlocked', { id: order.id, reason: 'missing_station' });
      return false;
    }
    for (const output of recipe.outputs) this.stockpile.add(output.itemId, output.count * order.quantity);
    order.reserved = false;
    order.status = 'completed';
    order.assignedVillagerId = null;
    order.remainingSeconds = 0;
    this.emit('workshop:orderCompleted', { id: order.id, recipeId: recipe.id, quantity: order.quantity });
    return true;
  }

  releaseWorker(villagerId: string): void {
    for (const order of this.orders) {
      if (order.assignedVillagerId !== villagerId || order.status !== 'working') continue;
      order.assignedVillagerId = null;
      order.status = 'queued';
    }
  }

  cancel(orderId: string): boolean {
    const index = this.orders.findIndex((o) => o.id === orderId && o.status !== 'completed');
    if (index < 0) return false;
    const [order] = this.orders.splice(index, 1);
    const recipe = this.recipes.get(order!.recipeId);
    if (recipe && order!.reserved) for (const input of recipe.inputs) this.stockpile.add(input.itemId, input.count * order!.quantity);
    this.emit('workshop:orderCancelled', { id: orderId });
    return true;
  }

  pendingCount(): number {
    this.refreshOrders();
    return this.orders.filter((order) => order.status === 'queued' || order.status === 'working').length;
  }

  private refreshOrders(): void {
    for (const order of this.orders) {
      if (order.status === 'completed') continue;
      const recipe = this.recipes.get(order.recipeId);
      const station = recipe ? this.stations.find(recipe.station) : null;
      if (!station?.operational) {
        if (order.reserved && recipe) for (const input of recipe.inputs) this.stockpile.add(input.itemId, input.count * order.quantity);
        order.reserved = false;
        order.status = 'blocked';
        order.assignedVillagerId = null;
        continue;
      }
      if (order.status === 'blocked' && recipe && !order.reserved) {
        if (recipe.inputs.every((input) => this.stockpile.count(input.itemId) >= input.count * order.quantity)) {
          const removed: Array<{ itemId: string; count: number }> = [];
          let complete = true;
          for (const input of recipe.inputs) {
            const count = input.count * order.quantity;
            if (!this.stockpile.remove(input.itemId, count)) { complete = false; break; }
            removed.push({ itemId: input.itemId, count });
          }
          if (complete) { order.reserved = true; order.status = 'queued'; order.remainingSeconds = recipe.craftSeconds * order.quantity; }
          else for (const input of removed) this.stockpile.add(input.itemId, input.count);
        }
      }
    }
  }

  list(): readonly Readonly<WorkshopOrder>[] { return this.orders.map((order) => ({ ...order })); }

  reset(): void {
    for (const order of this.orders) {
      if (order.status === 'completed' || !order.reserved) continue;
      const recipe = this.recipes.get(order.recipeId);
      if (recipe) for (const input of recipe.inputs) this.stockpile.add(input.itemId, input.count * order.quantity);
    }
    this.orders = [];
    this.nextId = 1;
  }

  serialize(): WorkshopSave { return { version: 1, nextId: this.nextId, orders: this.orders.map((order) => ({ ...order })) }; }

  deserialize(data: unknown): void {
    if (!data || typeof data !== 'object') throw new Error('Invalid workshop save');
    const raw = data as Partial<WorkshopSave>;
    if (raw.version !== 1 || !Number.isSafeInteger(raw.nextId) || !Array.isArray(raw.orders)) throw new Error('Unsupported workshop save');
    const restored = raw.orders.map((value) => {
      const order = value as WorkshopOrder;
      if (!order || typeof order.id !== 'string' || !this.recipes.has(order.recipeId) || !Number.isSafeInteger(order.quantity) || order.quantity < 1 || order.quantity > 100 || !Number.isFinite(order.remainingSeconds) || order.remainingSeconds < 0 || typeof order.reserved !== 'boolean' || !['queued', 'working', 'blocked', 'completed'].includes(order.status)) throw new Error('Invalid workshop order');
      return { ...order, assignedVillagerId: null, status: order.status === 'completed' ? 'completed' as const : order.status === 'blocked' ? 'blocked' as const : 'queued' as const };
    });
    this.nextId = raw.nextId as number;
    this.orders = restored;
  }
}
