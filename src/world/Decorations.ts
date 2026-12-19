import { Rng, hash2 } from '@/core/Rng';
import { CHUNK_SIZE, WATER_LEVEL } from '@/config/constants';
import type { TerrainSample, TerrainSampler } from './TerrainSampler';
import type { BiomeId, RegionId } from '@/shared/types';

/**
 * Decorations are purely visual ground detail (ferns, shells, mushrooms, crystals ...). They are NOT world
 * features: no ids, no collision, not gatherable and never saved, so adding or tuning them can never affect
 * a save file or gameplay. They are generated deterministically per chunk from the world seed.
 */
export type DecorationKind =
  | 'fern' | 'flower' | 'grass_tuft' | 'mushroom' | 'pebbles' | 'shell'
  | 'driftwood' | 'crystal' | 'rubble' | 'scree' | 'lily' | 'bone_arch';

export interface Decoration {
  readonly kind: DecorationKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scale: number;
  readonly rotation: number;
  /** 0..1 stable per-instance variation used for colour. */
  readonly tint: number;
}

type Entry = readonly [DecorationKind, number];
type Table = readonly Entry[];

/** Per-attempt probability by region+biome. Remaining probability = nothing. Each region reads differently. */
const REGION_TABLES: Readonly<Record<RegionId, Partial<Record<BiomeId, Table>>>> = {
  verdant_expanse: {
    rainforest: [['fern', 0.34], ['flower', 0.1], ['mushroom', 0.07], ['grass_tuft', 0.1]],
    beach: [['shell', 0.12], ['pebbles', 0.08]],
    riverbank: [['pebbles', 0.15], ['grass_tuft', 0.15]],
  },
  ironback_highlands: {
    highland: [['scree', 0.3], ['pebbles', 0.12], ['grass_tuft', 0.08], ['crystal', 0.015]],
    alpine: [['scree', 0.32], ['crystal', 0.03], ['pebbles', 0.1]],
    riverbank: [['pebbles', 0.2]],
    beach: [['pebbles', 0.2]],
  },
  silverflow_basin: {
    fertile_valley: [['flower', 0.2], ['grass_tuft', 0.3], ['fern', 0.05]],
    riverbank: [['pebbles', 0.2], ['lily', 0.08], ['grass_tuft', 0.15]],
    beach: [['pebbles', 0.18]],
  },
  endless_coast: {
    beach: [['shell', 0.2], ['driftwood', 0.05], ['pebbles', 0.1]],
    grassland: [['grass_tuft', 0.25], ['flower', 0.07], ['pebbles', 0.05]],
    shallows: [['shell', 0.02]],
  },
  sunken_plains: {
    grassland: [['grass_tuft', 0.42], ['flower', 0.08], ['pebbles', 0.05]],
    desert: [['scree', 0.1], ['pebbles', 0.12], ['bone_arch', 0.006]],
    riverbank: [['grass_tuft', 0.2]],
    beach: [['pebbles', 0.1]],
  },
  mistveil_wetlands: {
    wetland: [['mushroom', 0.2], ['lily', 0.14], ['fern', 0.2], ['grass_tuft', 0.1]],
    riverbank: [['lily', 0.12], ['mushroom', 0.1]],
    beach: [['driftwood', 0.04], ['pebbles', 0.06]],
  },
  forgotten_reach: {
    ruins: [['rubble', 0.3], ['crystal', 0.04], ['scree', 0.1], ['grass_tuft', 0.06]],
    highland: [['rubble', 0.1], ['scree', 0.15]],
    beach: [['rubble', 0.06], ['pebbles', 0.1]],
    riverbank: [['pebbles', 0.15]],
  },
};

const ATTEMPTS = 220;

/** Decoration kinds that float on water instead of standing on land. */
const WATER_KINDS: ReadonlySet<DecorationKind> = new Set<DecorationKind>(['lily']);

/** The decoration table for a region/biome (empty list = no decorations). Exposed for tests and tools. */
export function decorationTable(region: RegionId, biome: BiomeId): Table {
  return REGION_TABLES[region]?.[biome] ?? [];
}

/** Every decoration kind a region can produce (used by tests to prove regions look different). */
export function decorationKindsFor(region: RegionId): DecorationKind[] {
  const out = new Set<DecorationKind>();
  for (const table of Object.values(REGION_TABLES[region] ?? {})) for (const [kind] of table ?? []) out.add(kind);
  return [...out];
}

/**
 * Deterministic decorations for one chunk. `density` (0..1) thins the result for low-end devices
 * deterministically (a thinned set is always a subset of the full set at the same positions).
 */
export function generateChunkDecorations(sampler: TerrainSampler, cx: number, cz: number, density = 1): Decoration[] {
  const rng = new Rng(hash2(sampler.seed ^ 0xdec0a7e, cx, cz));
  const out: Decoration[] = [];
  const sample: TerrainSample = { height: 0, region: 'verdant_expanse', biome: 'rainforest', river: 0 };
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  const layer = sampler.structureLayer;
  const keep = Math.max(0, Math.min(1, density));
  for (let i = 0; i < ATTEMPTS; i++) {
    // Always consume the same number of random values per attempt so thinning keeps positions stable.
    const x = x0 + rng.next() * CHUNK_SIZE;
    const z = z0 + rng.next() * CHUNK_SIZE;
    const roll = rng.next();
    const scaleRoll = rng.next();
    const rotation = rng.next() * Math.PI * 2;
    const tint = rng.next();
    const thin = rng.next();
    if (thin > keep) continue;
    sampler.sample(x, z, sample);
    const table = REGION_TABLES[sample.region]?.[sample.biome];
    if (!table) continue;
    let acc = 0;
    let kind: DecorationKind | null = null;
    for (const [k, p] of table) {
      acc += p;
      if (roll < acc) { kind = k; break; }
    }
    if (!kind) continue;
    const h = sample.height;
    if (WATER_KINDS.has(kind)) {
      if (h > WATER_LEVEL - 0.15 || h < WATER_LEVEL - 1.6) continue;
    } else if (h < WATER_LEVEL + 0.12) continue;
    if (layer) {
      if (layer.coversFootprint(x, z, 1.5)) continue;
      if (layer.roadAt(x, z).distance < 1.2) continue;
    }
    if (kind !== 'scree' && kind !== 'rubble' && sampler.slopeAt(x, z) > 1.1) continue;
    const base = kind === 'bone_arch' ? 1.4 + scaleRoll * 0.8 : kind === 'crystal' ? 0.7 + scaleRoll * 1.1 : 0.55 + scaleRoll * 0.95;
    out.push({ kind, x, y: WATER_KINDS.has(kind) ? WATER_LEVEL + 0.02 : h, z, scale: base, rotation, tint });
  }
  return out;
}
