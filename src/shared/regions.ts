import type { RegionId } from './types';

export interface RegionInfo {
  readonly id: RegionId;
  readonly name: string;
  readonly description: string;
  /** Region anchor in world units (x, z). World spans [-1024, 1024]. */
  readonly anchor: { readonly x: number; readonly z: number };
}

export const REGIONS: readonly RegionInfo[] = [
  { id: 'verdant_expanse', name: 'Verdant Expanse', description: 'Dense jungle where the journey begins.', anchor: { x: 0, z: 0 } },
  { id: 'ironback_highlands', name: 'Ironback Highlands', description: 'Mountains, minerals and caves.', anchor: { x: -600, z: -520 } },
  { id: 'silverflow_basin', name: 'Silverflow Basin', description: 'Rivers and fertile valleys.', anchor: { x: 620, z: 300 } },
  { id: 'endless_coast', name: 'Endless Coast', description: 'Oceans, beaches and islands.', anchor: { x: 0, z: 860 } },
  { id: 'sunken_plains', name: 'Sunken Plains', description: 'Open grasslands and wildlife.', anchor: { x: -650, z: 260 } },
  { id: 'mistveil_wetlands', name: 'Mistveil Wetlands', description: 'Medicinal plants and misty wetlands.', anchor: { x: 600, z: -450 } },
  { id: 'forgotten_reach', name: 'Forgotten Reach', description: 'Ancient ruins and lost knowledge.', anchor: { x: 40, z: -860 } },
];

export const REGION_BY_ID: Readonly<Record<RegionId, RegionInfo>> = Object.fromEntries(
  REGIONS.map((r) => [r.id, r]),
) as Record<RegionId, RegionInfo>;
