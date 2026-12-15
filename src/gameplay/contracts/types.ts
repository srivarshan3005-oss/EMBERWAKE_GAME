/** Shared value types used across the gameplay module. */

export type Vec3 = { x: number; y: number; z: number };

export type BiomeId =
  | 'verdant_expanse'
  | 'ironback_highlands'
  | 'silverflow_basin'
  | 'endless_coast'
  | 'sunken_plains'
  | 'mistveil_wetlands'
  | 'forgotten_reach';

export const ALL_BIOMES: readonly BiomeId[] = [
  'verdant_expanse',
  'ironback_highlands',
  'silverflow_basin',
  'endless_coast',
  'sunken_plains',
  'mistveil_wetlands',
  'forgotten_reach',
];

export type EraId =
  | 'survival'
  | 'community'
  | 'craftsmanship'
  | 'metallurgy'
  | 'engineering'
  | 'scientific'
  | 'electrical'
  | 'industrial';

export const ERA_ORDER: readonly EraId[] = [
  'survival',
  'community',
  'craftsmanship',
  'metallurgy',
  'engineering',
  'scientific',
  'electrical',
  'industrial',
];

export type StationId =
  | 'hand'
  | 'campfire'
  | 'drying_rack'
  | 'workbench'
  | 'kiln'
  | 'furnace'
  | 'forge'
  | 'research_table'
  | 'laboratory'
  // Science & industry expansion (Claude 4)
  | 'mill'
  | 'loom'
  | 'chem_bench'
  | 'apothecary'
  | 'machine_shop'
  | 'electronics_bench'
  | 'assembly_line'
  | 'medical_bay'
  | 'revival_bay'
  | 'printing_press'
  | 'revival_basin';

/** Every station id, used by content validation and UI. */
export const ALL_STATIONS: readonly StationId[] = [
  'hand', 'campfire', 'drying_rack', 'workbench', 'kiln', 'furnace', 'forge', 'research_table', 'laboratory',
  'mill', 'loom', 'chem_bench', 'apothecary', 'machine_shop', 'electronics_bench', 'assembly_line', 'medical_bay', 'revival_bay', 'printing_press', 'revival_basin',
];

export type ToolKind = 'axe' | 'pickaxe' | 'spear' | 'container' | 'knife';

/** A stack stored in an inventory. `durability` is uses-left for tools / charges for containers. */
export interface ItemStack {
  itemId: string;
  count: number;
  durability?: number;
}

/** Item + quantity used by recipes, costs and yields. */
export interface StackSpec {
  itemId: string;
  count: number;
}

export interface Bounds2 {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export type WaterKind = 'none' | 'fresh' | 'salt';

export function distance2D(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
