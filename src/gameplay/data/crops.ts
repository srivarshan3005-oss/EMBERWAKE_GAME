import type { BiomeId } from '../contracts/types';
import type { YieldSpec } from './nodes';
import { EXT_CROP_DEFS } from './ext/cropsExt';

export interface CropDef {
  id: string;
  name: string;
  seedItem: string;
  /** Seconds from planting to ripe under ideal conditions (full moisture, fertility 1, growth multiplier 1). */
  growSeconds: number;
  produce: readonly YieldSpec[];
  /** Seeds returned on harvest. */
  seedReturn: { min: number; max: number };
  /** Biome growth multipliers; unlisted biomes use 1. */
  biomeGrowth: Partial<Record<BiomeId, number>>;
  requiredTech?: string;
}

const BASE_CROP_DEFS: readonly CropDef[] = [
  { id: 'millet', name: 'Millet', seedItem: 'millet_seed', growSeconds: 1200,
    produce: [{ itemId: 'millet', min: 4, max: 6 }], seedReturn: { min: 1, max: 2 },
    biomeGrowth: { silverflow_basin: 1.2, sunken_plains: 1.15, ironback_highlands: 0.7, endless_coast: 0.8 }, requiredTech: 'agriculture' },
  { id: 'tuber', name: 'Tuber', seedItem: 'tuber_cutting', growSeconds: 900,
    produce: [{ itemId: 'tuber', min: 3, max: 5 }], seedReturn: { min: 1, max: 2 },
    biomeGrowth: { verdant_expanse: 1.15, mistveil_wetlands: 1.1, ironback_highlands: 0.8 }, requiredTech: 'agriculture' },
  { id: 'flax', name: 'Flax', seedItem: 'flax_seed', growSeconds: 1500,
    produce: [{ itemId: 'flax_fiber', min: 3, max: 5 }], seedReturn: { min: 1, max: 2 },
    biomeGrowth: { silverflow_basin: 1.2, endless_coast: 1.1 }, requiredTech: 'agriculture' },
  { id: 'healing_herb', name: 'Healing Herb', seedItem: 'herb_seed', growSeconds: 1000,
    produce: [{ itemId: 'healing_herb', min: 2, max: 4 }], seedReturn: { min: 1, max: 1 },
    biomeGrowth: { mistveil_wetlands: 1.3, verdant_expanse: 1.1, sunken_plains: 0.8 }, requiredTech: 'agriculture' },
];

export const CROP_DEFS: readonly CropDef[] = [...BASE_CROP_DEFS, ...EXT_CROP_DEFS];
