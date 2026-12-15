import type { Rng } from '@/core/Rng';
import type { LootTier } from './types';

export interface LootStack {
  readonly itemId: string;
  readonly count: number;
}

type Entry = readonly [itemId: string, min: number, max: number, weight: number];

/** Item ids all exist in the survival item registry (src/gameplay/data/items.ts). */
const TABLES: Readonly<Record<LootTier, readonly Entry[]>> = {
  1: [
    ['berries', 2, 6, 10], ['tuber', 1, 4, 7], ['dried_meat', 1, 3, 6], ['bandage', 1, 2, 7], ['plant_fiber', 3, 8, 8],
    ['flint', 1, 3, 6], ['wood', 3, 8, 8], ['stone', 2, 6, 7], ['reed', 2, 6, 4], ['healing_herb', 1, 3, 5], ['flatbread', 1, 2, 4],
  ],
  2: [
    ['bandage', 2, 4, 8], ['poultice', 1, 2, 6], ['cooked_meat', 1, 3, 7], ['flatbread', 2, 4, 6], ['rope', 1, 3, 7], ['planks', 3, 8, 7],
    ['nails', 4, 12, 6], ['charcoal', 3, 8, 5], ['stone_axe', 1, 1, 3], ['wooden_spear', 1, 1, 3], ['copper_ingot', 1, 4, 5],
    ['linen_cloth', 2, 5, 5], ['signal_flare', 1, 2, 3], ['preserved_ration', 1, 3, 4], ['water_skin', 1, 1, 2],
  ],
  3: [
    ['medicine_kit', 1, 2, 7], ['herbal_tincture', 1, 2, 5], ['iron_ingot', 2, 6, 6], ['steel_ingot', 1, 3, 4], ['copper_axe', 1, 1, 2],
    ['iron_axe', 1, 1, 2], ['iron_pickaxe', 1, 1, 2], ['battery_cell', 1, 3, 4], ['machine_parts', 1, 3, 4], ['gear', 2, 5, 4],
    ['solar_cell', 1, 2, 2], ['glass_lens', 1, 2, 3], ['copper_wire', 3, 9, 4], ['water_filter', 1, 1, 2], ['survey_chart', 1, 1, 2],
    ['preserved_ration', 2, 4, 6], ['signal_flare', 1, 3, 3],
  ],
};

/** Rolls two or three stacks for a loot container of the given tier. */
export function rollLoot(rng: Rng, tier: LootTier, bonus = 0): LootStack[] {
  const table = TABLES[tier];
  const total = table.reduce((a, e) => a + e[3], 0);
  const picks = 2 + (rng.chance(0.45 + bonus) ? 1 : 0);
  const out: LootStack[] = [];
  for (let i = 0; i < picks; i++) {
    let roll = rng.next() * total;
    for (const [itemId, min, max, weight] of table) {
      roll -= weight;
      if (roll <= 0) {
        const count = rng.int(min, max + 1);
        const existing = out.find((s) => s.itemId === itemId);
        if (existing) out[out.indexOf(existing)] = { itemId, count: existing.count + count };
        else out.push({ itemId, count });
        break;
      }
    }
  }
  return out;
}

export const LOOT_TIER_NAME: Readonly<Record<LootTier, string>> = { 1: 'Common', 2: 'Uncommon', 3: 'Rare' };
