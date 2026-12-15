export interface StockpileEntry { item: string; qty: number }
export interface StockpileSave { version: 1; items: Record<string, number> }

const ALIASES: Readonly<Record<string, readonly string[]>> = {
  food: ['berries', 'tuber', 'fish', 'meat', 'raw_fish', 'raw_meat', 'cooked_fish', 'cooked_meat', 'cooked_tuber', 'flatbread', 'dried_meat', 'millet', 'preserved_ration'],
  fiber: ['plant_fiber', 'flax_fiber', 'reed', 'linen_cloth'],
  herbs: ['healing_herb', 'herbal_tincture', 'poultice'],
  medicine: ['healing_herb', 'herbal_tincture', 'poultice'],
  meat: ['raw_meat', 'cooked_meat', 'dried_meat'],
  fish: ['raw_fish', 'cooked_fish'],
};

/**
 * Persistent settlement-owned goods, deliberately separate from the player's backpack.
 * Generic civilization goods (food/fiber) aggregate their concrete item equivalents for
 * economic planning while retaining individual item counts for player-facing transfers.
 */
export class SettlementStockpile {
  private readonly items = new Map<string, number>();

  count(item: string): number {
    const names = [item, ...(ALIASES[item] ?? [])];
    return names.reduce((total, name) => total + (this.items.get(name) ?? 0), 0);
  }

  add(item: string, qty: number): void {
    if (!item || !Number.isInteger(qty) || qty <= 0) return;
    this.items.set(item, (this.items.get(item) ?? 0) + qty);
  }

  /** Removes a concrete good or an aggregate alias atomically. */
  remove(item: string, qty: number): boolean {
    if (!item || !Number.isInteger(qty) || qty <= 0 || this.count(item) < qty) return false;
    let remaining = qty;
    const names = [item, ...(ALIASES[item] ?? [])];
    for (const name of names) {
      if (remaining <= 0) break;
      const held = this.items.get(name) ?? 0;
      const take = Math.min(held, remaining);
      if (take > 0) {
        const after = held - take;
        if (after > 0) this.items.set(name, after);
        else this.items.delete(name);
        remaining -= take;
      }
    }
    return remaining === 0;
  }

  entries(): StockpileEntry[] {
    return [...this.items.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([item, qty]) => ({ item, qty }));
  }

  serialize(): StockpileSave {
    return { version: 1, items: Object.fromEntries(this.items) };
  }

  deserialize(data: unknown): void {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid settlement stockpile save');
    const raw = (data as { items?: unknown }).items;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Missing settlement stockpile items');
    const next = new Map<string, number>();
    for (const [item, qty] of Object.entries(raw)) {
      if (typeof qty !== 'number' || !Number.isSafeInteger(qty) || qty < 0 || qty > 10_000_000) continue;
      if (qty > 0) next.set(item, qty);
    }
    this.items.clear();
    for (const [item, qty] of next) this.items.set(item, qty);
  }

  reset(): void {
    this.items.clear();
  }
}
