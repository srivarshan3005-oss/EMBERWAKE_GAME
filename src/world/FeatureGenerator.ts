import { Rng, hash2 } from '@/core/Rng';
import { CHUNK_SIZE, WATER_LEVEL } from '@/config/constants';
import type { TerrainSample } from './TerrainSampler';
import type { TerrainSampler } from './TerrainSampler';
import type { WorldFeature } from '@/shared/contracts/world';
import type { BiomeId, FeatureKind } from '@/shared/types';

type Table = ReadonlyArray<readonly [FeatureKind, number]>;

/** Per-attempt probability of each feature kind, by biome. Remaining probability = nothing. */
const TABLES: Readonly<Partial<Record<BiomeId, Table>>> = {
  rainforest: [['tree', 0.62], ['bush', 0.2], ['rock', 0.03]],
  highland: [['rock', 0.2], ['ore_outcrop', 0.05], ['tree', 0.07], ['bush', 0.05]],
  alpine: [['rock', 0.18], ['ore_outcrop', 0.06]],
  fertile_valley: [['tree', 0.1], ['bush', 0.18]],
  riverbank: [['reed', 0.22], ['bush', 0.1], ['tree', 0.06]],
  beach: [['rock', 0.03], ['bush', 0.03], ['tree', 0.03]],
  grassland: [['tree', 0.03], ['bush', 0.07], ['rock', 0.02]],
  wetland: [['reed', 0.3], ['tree', 0.12], ['bush', 0.12]],
  ruins: [['ruin_pillar', 0.08], ['rock', 0.12], ['bush', 0.05], ['tree', 0.02]],
  desert: [['cactus', 0.1], ['rock', 0.07], ['bush', 0.012]],
};

const KIND_CODE: Readonly<Record<FeatureKind, string>> = {
  tree: 't',
  rock: 'r',
  bush: 'b',
  reed: 'd',
  ore_outcrop: 'o',
  ruin_pillar: 'p',
  cactus: 'c',
};

const ATTEMPTS = 150;
const MIN_SPACING: Readonly<Record<FeatureKind, number>> = {
  tree: 3.2,
  rock: 2.2,
  bush: 1.6,
  reed: 1.0,
  ore_outcrop: 3,
  ruin_pillar: 4,
  cactus: 3,
};

/** Deterministic features for one chunk. Same seed + chunk => identical ids and positions. */
export function generateChunkFeatures(sampler: TerrainSampler, cx: number, cz: number): WorldFeature[] {
  const rng = new Rng(hash2(sampler.seed ^ 0xfea7, cx, cz));
  const out: WorldFeature[] = [];
  const sample: TerrainSample = { height: 0, region: 'verdant_expanse', biome: 'rainforest', river: 0 };
  const x0 = cx * CHUNK_SIZE;
  const z0 = cz * CHUNK_SIZE;
  for (let i = 0; i < ATTEMPTS; i++) {
    // Always consume the same number of random values per attempt so ids stay stable.
    const x = x0 + rng.next() * CHUNK_SIZE;
    const z = z0 + rng.next() * CHUNK_SIZE;
    const roll = rng.next();
    const scaleRoll = rng.next();
    const rotation = rng.next() * Math.PI * 2;
    sampler.sample(x, z, sample);
    const table = TABLES[sample.biome];
    if (!table) continue;
    let acc = 0;
    let kind: FeatureKind | null = null;
    for (const [k, p] of table) {
      acc += p;
      if (roll < acc) {
        kind = k;
        break;
      }
    }
    if (!kind) continue;
    const h = sample.height;
    if (kind === 'reed' ? h < WATER_LEVEL - 0.4 || h > 1.6 : h < WATER_LEVEL + 0.5) continue;
    if (kind === 'tree' || kind === 'ruin_pillar') {
      if (sampler.slopeAt(x, z) > 0.9) continue;
    }
    // Keep building footprints, doorways and road corridors clear of vegetation and rocks.
    const layer = sampler.structureLayer;
    if (layer) {
      if (layer.coversFootprint(x, z, 2.6)) continue;
      const road = layer.roadAt(x, z);
      if (road.distance < 1.6) continue;
    }
    const spacing = MIN_SPACING[kind];
    let blocked = false;
    for (const f of out) {
      const dx = f.x - x;
      const dz = f.z - z;
      if (dx * dx + dz * dz < spacing * spacing) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    const base = kind === 'tree' ? (sample.biome === 'rainforest' ? 1.1 + scaleRoll * 1.1 : 0.8 + scaleRoll * 0.7) : 0.6 + scaleRoll * 1.4;
    out.push({
      id: `${KIND_CODE[kind]}:${cx}:${cz}:${i}`,
      kind,
      x,
      y: h,
      z,
      scale: base,
      rotation,
      biome: sample.biome,
      region: sample.region,
    });
  }
  return out;
}
