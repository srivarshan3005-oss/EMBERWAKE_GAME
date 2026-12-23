import type { ItemStack, StackSpec, ToolKind } from '../contracts/types';
import { SaveDataError, asArray, asNumber, asRecord, asString } from '../util/errors';
import type { ItemRegistry } from './items';

export interface InventoryState {
  slots: (ItemStack | null)[];
}

export type InventoryChangeListener = (itemId: string, delta: number, total: number) => void;

/** Slot-based inventory. Used for the player, storage chests, and any future container. */
export class Inventory {
  private slots: (ItemStack | null)[];
  /** Optional second container (a hitched handcart) that receives whatever does not fit here. Not counted by count()/has(). */
  overflow: Inventory | null = null;

  constructor(
    readonly ownerId: string,
    readonly slotCount: number,
    private readonly registry: ItemRegistry,
    private readonly onChange?: InventoryChangeListener,
  ) {
    if (!Number.isInteger(slotCount) || slotCount < 1) throw new RangeError('slotCount must be a positive integer');
    this.slots = new Array<ItemStack | null>(slotCount).fill(null);
  }

  getSlots(): readonly (Readonly<ItemStack> | null)[] {
    return this.slots;
  }

  count(itemId: string): number {
    let n = 0;
    for (const s of this.slots) if (s && s.itemId === itemId) n += s.count;
    return n;
  }

  has(itemId: string, count = 1): boolean {
    return this.count(itemId) >= count;
  }

  /** Checks the registered item catalogue without requiring the player to own the item. */
  hasDefinition(itemId: string): boolean {
    return this.registry.has(itemId);
  }

  hasAll(specs: readonly StackSpec[]): boolean {
    for (const [itemId, need] of aggregate(specs)) if (this.count(itemId) < need) return false;
    return true;
  }

  isEmpty(): boolean {
    return this.slots.every((s) => s === null);
  }

  /** How many more of `itemId` would fit right now. */
  freeSpaceFor(itemId: string): number {
    const max = this.registry.get(itemId).stackSize;
    let space = 0;
    for (const s of this.slots) {
      if (s === null) space += max;
      else if (s.itemId === itemId) space += max - s.count;
    }
    return space;
  }

  canAdd(itemId: string, count: number): boolean {
    return this.freeSpaceFor(itemId) >= count;
  }

  /** True if every spec would fit simultaneously (accounts for slot competition between items). */
  canAddAll(specs: readonly StackSpec[]): boolean {
    const scratch = this.cloneSilent();
    for (const spec of specs) if (scratch.add(spec.itemId, spec.count) > 0) return false;
    return true;
  }

  /** Adds items; returns the number that did NOT fit. */
  add(itemId: string, count: number, durability?: number): number {
    assertCount(count);
    const def = this.registry.get(itemId);
    let remaining = count;
    if (def.stackSize > 1) {
      for (const s of this.slots) {
        if (remaining === 0) break;
        if (s && s.itemId === itemId && s.count < def.stackSize) {
          const take = Math.min(def.stackSize - s.count, remaining);
          s.count += take;
          remaining -= take;
        }
      }
    }
    for (let i = 0; i < this.slots.length && remaining > 0; i++) {
      if (this.slots[i] !== null) continue;
      const take = Math.min(def.stackSize, remaining);
      const stack: ItemStack = { itemId, count: take };
      if (def.tool) stack.durability = durability ?? def.tool.durability;
      this.slots[i] = stack;
      remaining -= take;
    }
    const added = count - remaining;
    if (added > 0) this.onChange?.(itemId, added, this.count(itemId));
    if (remaining > 0 && this.overflow) remaining = this.overflow.add(itemId, remaining, durability);
    return remaining;
  }

  /** Removes `count` of an item. Returns false (and changes nothing) if not enough are held. */
  remove(itemId: string, count: number): boolean {
    assertCount(count);
    if (this.count(itemId) < count) return false;
    let remaining = count;
    for (let i = this.slots.length - 1; i >= 0 && remaining > 0; i--) {
      const s = this.slots[i];
      if (!s || s.itemId !== itemId) continue;
      const take = Math.min(s.count, remaining);
      s.count -= take;
      remaining -= take;
      if (s.count === 0) this.slots[i] = null;
    }
    this.onChange?.(itemId, -count, this.count(itemId));
    return true;
  }

  /** Atomically removes every spec, or nothing at all. */
  removeAll(specs: readonly StackSpec[]): boolean {
    if (!this.hasAll(specs)) return false;
    for (const [itemId, n] of aggregate(specs)) this.remove(itemId, n);
    return true;
  }

  /**
   * Moves the stack in `from` onto slot `to`: merges same-item stacks up to the stack limit, swaps with a
   * different item, or moves into an empty slot. Never creates or destroys items. Returns false on invalid slots.
   */
  moveSlot(from: number, to: number): boolean {
    if (!this.validSlot(from) || !this.validSlot(to) || from === to) return false;
    const a = this.slots[from];
    const b = this.slots[to];
    if (!a) return false;
    if (!b) {
      this.slots[to] = a;
      this.slots[from] = null;
      return true;
    }
    const max = this.registry.get(a.itemId).stackSize;
    if (a.itemId === b.itemId && max > 1) {
      const take = Math.min(max - b.count, a.count);
      b.count += take;
      a.count -= take;
      if (a.count === 0) this.slots[from] = null;
      return take > 0;
    }
    this.slots[from] = b;
    this.slots[to] = a;
    return true;
  }

  /** Splits `count` items off a stack into the first empty slot. Tools (stack size 1) cannot be split. */
  splitStack(slot: number, count: number): boolean {
    if (!this.validSlot(slot) || !Number.isInteger(count) || count < 1) return false;
    const s = this.slots[slot];
    if (!s || count >= s.count) return false;
    const empty = this.slots.findIndex((x) => x === null);
    if (empty < 0) return false;
    s.count -= count;
    this.slots[empty] = { itemId: s.itemId, count };
    return true;
  }

  /**
   * Tidies the backpack: merges partial stacks, then orders by category and name. Tool wear is preserved
   * (single-item stacks are never merged). Conserves every item; slots beyond the used ones become empty.
   */
  sort(): void {
    const order = ['tool', 'clothing', 'medicine', 'food', 'seed', 'fuel', 'material', 'resource'];
    const stacks: ItemStack[] = [];
    const merged = new Map<string, number>();
    for (const s of this.slots) {
      if (!s) continue;
      const max = this.registry.get(s.itemId).stackSize;
      if (max === 1 || s.durability !== undefined) { stacks.push({ ...s }); continue; }
      merged.set(s.itemId, (merged.get(s.itemId) ?? 0) + s.count);
    }
    for (const [itemId, total] of merged) {
      const max = this.registry.get(itemId).stackSize;
      for (let left = total; left > 0; left -= max) stacks.push({ itemId, count: Math.min(max, left) });
    }
    const rank = (id: string): number => { const i = order.indexOf(this.registry.get(id).category); return i < 0 ? order.length : i; };
    stacks.sort((a, b) => rank(a.itemId) - rank(b.itemId) || this.registry.get(a.itemId).name.localeCompare(this.registry.get(b.itemId).name) || b.count - a.count);
    for (let i = 0; i < this.slots.length; i++) this.slots[i] = stacks[i] ?? null;
  }

  /** Removes and returns the whole stack in a slot (keeps tool wear), or null if empty/invalid. */
  takeSlot(slot: number): ItemStack | null {
    if (!this.validSlot(slot)) return null;
    const s = this.slots[slot];
    if (!s) return null;
    this.slots[slot] = null;
    this.onChange?.(s.itemId, -s.count, this.count(s.itemId));
    return s;
  }

  /** Permanently destroys `count` of an item (atomic: false and no change if not enough are held). */
  discard(itemId: string, count: number): boolean {
    return this.remove(itemId, count);
  }

  private validSlot(i: number): boolean {
    return Number.isInteger(i) && i >= 0 && i < this.slots.length;
  }

  /** Highest-tier usable tool of a kind (ties: the most worn one is used first). */
  findBestTool(kind: ToolKind): { slot: number; tier: number } | null {
    let best: { slot: number; tier: number; dur: number } | null = null;
    this.slots.forEach((s, slot) => {
      if (!s) return;
      const tool = this.registry.get(s.itemId).tool;
      if (!tool || tool.kind !== kind || (s.durability ?? 0) <= 0) return;
      const dur = s.durability ?? 0;
      if (!best || tool.tier > best.tier || (tool.tier === best.tier && dur < best.dur)) best = { slot, tier: tool.tier, dur };
    });
    return best ? { slot: (best as { slot: number }).slot, tier: (best as { tier: number }).tier } : null;
  }

  /** Wears a tool; the tool is destroyed at 0 durability. Returns true if it broke. */
  damageTool(slot: number, amount = 1): boolean {
    const s = this.slots[slot];
    if (!s || s.durability === undefined) return false;
    s.durability -= amount;
    if (s.durability <= 0) {
      this.slots[slot] = null;
      this.onChange?.(s.itemId, -1, this.count(s.itemId));
      return true;
    }
    return false;
  }

  /** Uses one charge of a reusable container (water skin). Never destroys the item. */
  useCharge(slot: number): boolean {
    const s = this.slots[slot];
    if (!s || s.durability === undefined || s.durability <= 0) return false;
    s.durability -= 1;
    return true;
  }

  /** Refills every container to full; returns how many charges were restored. */
  refillContainers(): number {
    let restored = 0;
    for (const s of this.slots) {
      if (!s) continue;
      const tool = this.registry.get(s.itemId).tool;
      if (tool?.kind === 'container' && s.durability !== undefined && s.durability < tool.durability) {
        restored += tool.durability - s.durability;
        s.durability = tool.durability;
      }
    }
    return restored;
  }

  serialize(): InventoryState {
    return { slots: this.slots.map((s) => (s ? { ...s } : null)) };
  }

  /**
   * Replaces contents from saved state. Validates first; throws SaveDataError and leaves contents
   * unchanged on bad data. Items no longer in the registry are dropped and reported via `warnings`.
   */
  restore(state: unknown, warnings?: string[]): void {
    const rec = asRecord(state, 'inventory');
    const raw = asArray(rec.slots, 'inventory.slots');
    if (raw.length > this.slotCount) throw new SaveDataError(`inventory has ${raw.length} slots, capacity is ${this.slotCount}`);
    const next: (ItemStack | null)[] = new Array<ItemStack | null>(this.slotCount).fill(null);
    raw.forEach((entry, i) => {
      if (entry === null) return;
      const e = asRecord(entry, `inventory.slots[${i}]`);
      const itemId = asString(e.itemId, 'itemId');
      if (!this.registry.has(itemId)) {
        warnings?.push(`dropped unknown item "${itemId}"`);
        return;
      }
      const def = this.registry.get(itemId);
      const count = asNumber(e.count, 'count', 1, def.stackSize);
      if (!Number.isInteger(count)) throw new SaveDataError('count must be an integer');
      const stack: ItemStack = { itemId, count };
      if (def.tool) stack.durability = e.durability === undefined ? def.tool.durability : asNumber(e.durability, 'durability', 0, def.tool.durability);
      next[i] = stack;
    });
    this.slots = next;
  }

  private cloneSilent(): Inventory {
    const copy = new Inventory(this.ownerId, this.slotCount, this.registry);
    copy.slots = this.slots.map((s) => (s ? { ...s } : null));
    copy.overflow = this.overflow ? this.overflow.cloneSilent() : null;
    return copy;
  }
}

function assertCount(count: number): void {
  if (!Number.isInteger(count) || count < 1) throw new RangeError(`count must be a positive integer, got ${count}`);
}

function aggregate(specs: readonly StackSpec[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of specs) m.set(s.itemId, (m.get(s.itemId) ?? 0) + s.count);
  return m;
}
