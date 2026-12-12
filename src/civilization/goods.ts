/** Trade goods. Item ids are plain strings so they line up with Claude 2's item ids. */
export type Bundle = Record<string, number>;

export interface GoodDef { id: string; baseValue: number; minEra: number; perishable?: boolean }

export const DEFAULT_GOODS: readonly GoodDef[] = [
  { id: 'food', baseValue: 2, minEra: 1, perishable: true },
  { id: 'wood', baseValue: 2, minEra: 1 },
  { id: 'stone', baseValue: 2, minEra: 1 },
  { id: 'fiber', baseValue: 2, minEra: 1 },
  { id: 'herbs', baseValue: 3, minEra: 1 },
  { id: 'clay', baseValue: 2, minEra: 1 },
  { id: 'hide', baseValue: 4, minEra: 1 },
  { id: 'salt', baseValue: 5, minEra: 1 },
  { id: 'ore', baseValue: 6, minEra: 3 },
  { id: 'tools', baseValue: 12, minEra: 2 },
  { id: 'pottery', baseValue: 8, minEra: 2 },
  { id: 'cloth', baseValue: 9, minEra: 2 },
  { id: 'medicine', baseValue: 14, minEra: 2 },
  { id: 'iron_ingot', baseValue: 20, minEra: 4 },
  { id: 'meat', baseValue: 3, minEra: 1, perishable: true },
  { id: 'fish', baseValue: 3, minEra: 1, perishable: true },
  { id: 'eggs', baseValue: 3, minEra: 1, perishable: true },
  { id: 'milk', baseValue: 3, minEra: 1, perishable: true },
  { id: 'bone', baseValue: 1, minEra: 1 },
  { id: 'feathers', baseValue: 2, minEra: 1 },
  { id: 'wool', baseValue: 5, minEra: 2 },
  { id: 'relic', baseValue: 30, minEra: 1 },
  { id: 'lattice_shard', baseValue: 60, minEra: 3 },
];

export class GoodsCatalog {
  private readonly goods = new Map<string, GoodDef>();
  constructor(defs: readonly GoodDef[] = DEFAULT_GOODS) { for (const d of defs) this.register(d); }
  register(def: GoodDef): void {
    if (!(def.baseValue > 0)) throw new Error(`Good ${def.id} needs a positive baseValue`);
    this.goods.set(def.id, { ...def });
  }
  has(id: string): boolean { return this.goods.has(id); }
  get(id: string): GoodDef | undefined { return this.goods.get(id); }
  all(): GoodDef[] { return [...this.goods.values()]; }
  value(id: string): number { return this.goods.get(id)?.baseValue ?? 1; }
  isPerishable(id: string): boolean { return this.goods.get(id)?.perishable === true; }
}

/** Keeps only finite, positive, whole quantities. */
export function cleanBundle(b: Bundle): Bundle {
  const out: Bundle = {};
  for (const [k, q] of Object.entries(b)) {
    const n = Math.floor(q);
    if (Number.isFinite(n) && n > 0) out[k] = n;
  }
  return out;
}

export const bundleIsEmpty = (b: Bundle): boolean => Object.keys(b).length === 0;
