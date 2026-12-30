import type { ItemDef } from '../../inventory/items';
import type { RecipeDef } from '../recipes';

const cloth = (id: string, name: string, slot: 'head' | 'body' | 'feet', warmthC: number, rainproof = false): ItemDef => ({
  id, name, category: 'clothing', stackSize: 1, wear: { slot, warmthC, rainproof: rainproof || undefined },
});

/** Survival clothing: made from hunted hide, plant fibre and (later) woven linen. Only helps in the cold. */
export const CLOTHING_ITEM_DEFS: readonly ItemDef[] = [
  cloth('hide_wrap', 'Hide Wrap', 'body', 5),
  cloth('hide_boots', 'Hide Boots', 'feet', 3),
  cloth('fiber_hood', 'Woven Fibre Hood', 'head', 2, true),
  cloth('linen_tunic', 'Linen Tunic', 'body', 4),
];

const rec = (id: string, name: string, station: RecipeDef['station'], inputs: [string, number][], output: string, craftSeconds: number, requiredTech?: string): RecipeDef => ({
  id, name, station, craftSeconds, requiredTech,
  inputs: inputs.map(([itemId, count]) => ({ itemId, count })),
  outputs: [{ itemId: output, count: 1 }],
});

export const CLOTHING_RECIPE_DEFS: readonly RecipeDef[] = [
  rec('hide_wrap', 'Stitch Hide Wrap', 'hand', [['hide', 3], ['rope', 1]], 'hide_wrap', 6),
  rec('hide_boots', 'Stitch Hide Boots', 'hand', [['hide', 2], ['rope', 1]], 'hide_boots', 5),
  rec('fiber_hood', 'Weave Fibre Hood', 'hand', [['plant_fiber', 6], ['rope', 1]], 'fiber_hood', 5),
  rec('linen_tunic', 'Sew Linen Tunic', 'workbench', [['linen_cloth', 4], ['rope', 1]], 'linen_tunic', 8, 'weaving'),
];
