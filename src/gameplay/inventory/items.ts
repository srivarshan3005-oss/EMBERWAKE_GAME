import type { ToolKind } from '../contracts/types';

export type ItemCategory = 'resource' | 'material' | 'tool' | 'food' | 'medicine' | 'seed' | 'fuel' | 'clothing';

export type WearSlot = 'head' | 'body' | 'feet';

export interface ConsumableEffect {
  hunger?: number;
  thirst?: number;
  health?: number;
  /** Adds this many seconds of sickness (e.g. raw meat). */
  sicknessSeconds?: number;
  cureSickness?: boolean;
}

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  stackSize: number;
  tool?: { kind: ToolKind; tier: number; durability: number };
  consumable?: ConsumableEffect;
  /** Clothing: occupies a slot and insulates against cold (see EquipmentSystem). */
  wear?: { slot: WearSlot; warmthC: number; rainproof?: boolean };
  /** Seconds of burn time this item adds to a fire/kiln/furnace. */
  fuelSeconds?: number;
}

export class ItemRegistry {
  private readonly byId = new Map<string, ItemDef>();
  constructor(defs: readonly ItemDef[]) {
    for (const d of defs) {
      if (this.byId.has(d.id)) throw new Error(`Duplicate item id: ${d.id}`);
      if (!Number.isInteger(d.stackSize) || d.stackSize < 1) throw new Error(`Bad stackSize for ${d.id}`);
      if (d.wear && d.stackSize !== 1) throw new Error(`Wearable ${d.id} must have stackSize 1`);
      if (d.tool && d.stackSize !== 1) throw new Error(`Tool ${d.id} must have stackSize 1`);
      this.byId.set(d.id, d);
    }
  }
  has(id: string): boolean {
    return this.byId.has(id);
  }
  get(id: string): ItemDef {
    const d = this.byId.get(id);
    if (!d) throw new Error(`Unknown item id: ${id}`);
    return d;
  }
  all(): readonly ItemDef[] {
    return [...this.byId.values()];
  }
}
