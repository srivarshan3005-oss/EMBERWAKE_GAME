import type { CropDef } from '../crops';

/** Science & industry expansion crops: unlocked by Crop Selection. */
export const EXT_CROP_DEFS: readonly CropDef[] = [
  { id: 'barley', name: 'Barley', seedItem: 'barley_seed', growSeconds: 1100,
    produce: [{ itemId: 'barley', min: 4, max: 6 }], seedReturn: { min: 1, max: 2 },
    biomeGrowth: { ironback_highlands: 1.15, sunken_plains: 1.1, endless_coast: 0.85, mistveil_wetlands: 0.8 }, requiredTech: 'crop_selection' },
  { id: 'legume', name: 'Field Beans', seedItem: 'bean_seed', growSeconds: 1000,
    produce: [{ itemId: 'beans', min: 3, max: 5 }], seedReturn: { min: 1, max: 2 },
    biomeGrowth: { verdant_expanse: 1.15, silverflow_basin: 1.1, ironback_highlands: 0.75 }, requiredTech: 'crop_selection' },
];
