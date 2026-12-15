import type { BiomeId, ToolKind } from '../contracts/types';

export interface YieldSpec {
  itemId: string;
  min: number;
  max: number;
  /** Probability 0..1 that this entry drops at all (default 1). */
  chance?: number;
}

export interface ResourceNodeDef {
  id: string;
  name: string;
  /** Required tool; omit for hand-gatherable nodes. */
  tool?: { kind: ToolKind; minTier: number };
  /** Work units to deplete. A strike deals 1 + tool tier (1 with bare hands). */
  hits: number;
  yields: readonly YieldSpec[];
  respawnSeconds: number;
  placement: 'land' | 'water';
  /** Probability per 8 m cell that this node appears, by biome. */
  density: Partial<Record<BiomeId, number>>;
}

export const RESOURCE_NODE_DEFS: readonly ResourceNodeDef[] = [
  { id: 'fallen_branches', name: 'Fallen Branches', hits: 1, respawnSeconds: 600, placement: 'land',
    yields: [{ itemId: 'wood', min: 1, max: 3 }],
    density: { verdant_expanse: 0.35, silverflow_basin: 0.2, sunken_plains: 0.12, mistveil_wetlands: 0.2, ironback_highlands: 0.1, forgotten_reach: 0.1, endless_coast: 0.08 } },
  { id: 'broadleaf_tree', name: 'Broadleaf Tree', tool: { kind: 'axe', minTier: 1 }, hits: 6, respawnSeconds: 1800, placement: 'land',
    yields: [{ itemId: 'wood', min: 4, max: 6 }, { itemId: 'plant_fiber', min: 1, max: 1, chance: 0.3 }],
    density: { verdant_expanse: 0.3, silverflow_basin: 0.15, mistveil_wetlands: 0.12, ironback_highlands: 0.05, sunken_plains: 0.03, forgotten_reach: 0.06 } },
  { id: 'fiber_bush', name: 'Fibrous Shrub', hits: 1, respawnSeconds: 400, placement: 'land',
    yields: [{ itemId: 'plant_fiber', min: 2, max: 3 }],
    density: { verdant_expanse: 0.25, sunken_plains: 0.25, silverflow_basin: 0.2, mistveil_wetlands: 0.2, endless_coast: 0.1, forgotten_reach: 0.05 } },
  { id: 'berry_bush', name: 'Berry Bush', hits: 1, respawnSeconds: 900, placement: 'land',
    yields: [{ itemId: 'berries', min: 2, max: 4 }],
    density: { verdant_expanse: 0.12, silverflow_basin: 0.1, mistveil_wetlands: 0.1, sunken_plains: 0.04 } },
  { id: 'loose_stones', name: 'Loose Stones', hits: 2, respawnSeconds: 900, placement: 'land',
    yields: [{ itemId: 'stone', min: 2, max: 3 }, { itemId: 'flint', min: 1, max: 1, chance: 0.4 }],
    density: { ironback_highlands: 0.35, endless_coast: 0.12, forgotten_reach: 0.12, silverflow_basin: 0.1, sunken_plains: 0.08, verdant_expanse: 0.06 } },
  { id: 'stone_outcrop', name: 'Stone Outcrop', tool: { kind: 'pickaxe', minTier: 1 }, hits: 6, respawnSeconds: 2400, placement: 'land',
    yields: [{ itemId: 'stone', min: 5, max: 8 }, { itemId: 'flint', min: 1, max: 2 }],
    density: { ironback_highlands: 0.3, forgotten_reach: 0.2, sunken_plains: 0.02, verdant_expanse: 0.02 } },
  { id: 'clay_bank', name: 'Clay Bank', hits: 3, respawnSeconds: 1500, placement: 'land',
    yields: [{ itemId: 'clay', min: 2, max: 4 }],
    density: { silverflow_basin: 0.2, mistveil_wetlands: 0.2, endless_coast: 0.08 } },
  { id: 'sand_bank', name: 'Sand Bank', hits: 2, respawnSeconds: 900, placement: 'land',
    yields: [{ itemId: 'sand', min: 3, max: 5 }],
    density: { endless_coast: 0.35 } },
  { id: 'reed_bed', name: 'Reed Bed', hits: 1, respawnSeconds: 500, placement: 'land',
    yields: [{ itemId: 'reed', min: 2, max: 4 }, { itemId: 'plant_fiber', min: 1, max: 1, chance: 0.5 }],
    density: { mistveil_wetlands: 0.3, silverflow_basin: 0.15, endless_coast: 0.08 } },
  { id: 'healing_herb_patch', name: 'Healing Herb Patch', hits: 1, respawnSeconds: 1200, placement: 'land',
    yields: [{ itemId: 'healing_herb', min: 1, max: 3 }, { itemId: 'herb_seed', min: 1, max: 1, chance: 0.25 }],
    density: { mistveil_wetlands: 0.3, verdant_expanse: 0.08, forgotten_reach: 0.05 } },
  { id: 'copper_vein', name: 'Copper Vein', tool: { kind: 'pickaxe', minTier: 1 }, hits: 8, respawnSeconds: 3600, placement: 'land',
    yields: [{ itemId: 'copper_ore', min: 2, max: 4 }],
    density: { ironback_highlands: 0.12, forgotten_reach: 0.06 } },
  { id: 'iron_vein', name: 'Iron Vein', tool: { kind: 'pickaxe', minTier: 2 }, hits: 10, respawnSeconds: 4000, placement: 'land',
    yields: [{ itemId: 'iron_ore', min: 2, max: 4 }],
    density: { ironback_highlands: 0.08, forgotten_reach: 0.04 } },
  { id: 'fish_spot', name: 'Fishing Spot', tool: { kind: 'spear', minTier: 1 }, hits: 2, respawnSeconds: 600, placement: 'water',
    yields: [{ itemId: 'raw_fish', min: 1, max: 3 }],
    density: { endless_coast: 0.15, silverflow_basin: 0.1, mistveil_wetlands: 0.06 } },
  { id: 'wild_grain_patch', name: 'Wild Grain', hits: 1, respawnSeconds: 1500, placement: 'land',
    yields: [{ itemId: 'millet_seed', min: 2, max: 4 }],
    density: { sunken_plains: 0.3, silverflow_basin: 0.12 } },
  { id: 'tuber_patch', name: 'Tuber Patch', hits: 2, respawnSeconds: 1500, placement: 'land',
    yields: [{ itemId: 'tuber', min: 1, max: 2 }, { itemId: 'tuber_cutting', min: 1, max: 2 }],
    density: { verdant_expanse: 0.1, mistveil_wetlands: 0.08, silverflow_basin: 0.05 } },
  { id: 'wild_flax', name: 'Wild Flax', hits: 1, respawnSeconds: 1500, placement: 'land',
    yields: [{ itemId: 'flax_seed', min: 1, max: 3 }, { itemId: 'plant_fiber', min: 1, max: 2 }],
    density: { silverflow_basin: 0.1, endless_coast: 0.08, sunken_plains: 0.04 } },
  // --- Science & industry expansion (Claude 4) ---
  { id: 'coal_seam', name: 'Coal Seam', tool: { kind: 'pickaxe', minTier: 1 }, hits: 8, respawnSeconds: 3600, placement: 'land',
    yields: [{ itemId: 'coal', min: 2, max: 4 }],
    density: { ironback_highlands: 0.1, forgotten_reach: 0.06, sunken_plains: 0.02 } },
  { id: 'limestone_outcrop', name: 'Limestone Outcrop', tool: { kind: 'pickaxe', minTier: 1 }, hits: 6, respawnSeconds: 2400, placement: 'land',
    yields: [{ itemId: 'limestone', min: 3, max: 5 }],
    density: { ironback_highlands: 0.12, silverflow_basin: 0.06, endless_coast: 0.06, verdant_expanse: 0.03 } },
  { id: 'salt_flat', name: 'Salt Flat', hits: 2, respawnSeconds: 1800, placement: 'land',
    yields: [{ itemId: 'salt', min: 2, max: 4 }],
    density: { endless_coast: 0.15, sunken_plains: 0.05 } },
  { id: 'tin_vein', name: 'Tin Vein', tool: { kind: 'pickaxe', minTier: 2 }, hits: 9, respawnSeconds: 4000, placement: 'land',
    yields: [{ itemId: 'tin_ore', min: 2, max: 3 }],
    density: { ironback_highlands: 0.06, forgotten_reach: 0.05 } },
  { id: 'emberbloom_patch', name: 'Emberbloom Patch', hits: 1, respawnSeconds: 2400, placement: 'land',
    yields: [{ itemId: 'emberbloom', min: 1, max: 2 }],
    density: { forgotten_reach: 0.08, mistveil_wetlands: 0.03 } },
  { id: 'willow_stand', name: 'Willow Stand', tool: { kind: 'knife', minTier: 1 }, hits: 1, respawnSeconds: 900, placement: 'land',
    yields: [{ itemId: 'willow_bark', min: 2, max: 3 }],
    density: { silverflow_basin: 0.12, mistveil_wetlands: 0.15, sunken_plains: 0.05 } },
  { id: 'wild_barley_patch', name: 'Wild Barley', hits: 1, respawnSeconds: 1500, placement: 'land',
    yields: [{ itemId: 'barley_seed', min: 2, max: 4 }],
    density: { sunken_plains: 0.1, silverflow_basin: 0.06, ironback_highlands: 0.04 } },
  { id: 'wild_legume_patch', name: 'Wild Legumes', hits: 1, respawnSeconds: 1500, placement: 'land',
    yields: [{ itemId: 'bean_seed', min: 2, max: 3 }, { itemId: 'beans', min: 1, max: 2, chance: 0.4 }],
    density: { verdant_expanse: 0.08, silverflow_basin: 0.06 } },
];
