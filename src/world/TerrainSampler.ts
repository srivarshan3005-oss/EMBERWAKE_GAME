import { Noise2D } from '@/core/Noise';
import { lerp, smoothstep } from '@/core/math';
import { WATER_LEVEL, WORLD_HALF } from '@/config/constants';
import { REGIONS } from '@/shared/regions';
import { islandPatchHeight, type IslandTerrainPatch } from './IslandTerrainMath';
import type { PaintSample, StructureLayer } from './StructureLayer';
import type { BiomeId, RegionId } from '@/shared/types';

export interface TerrainSample {
  height: number;
  region: RegionId;
  biome: BiomeId;
  /** 0..1, 1 at a river centre line. */
  river: number;
}

const R = {
  verdant: 0,
  ironback: 1,
  silverflow: 2,
  coast: 3,
  sunken: 4,
  mistveil: 5,
  forgotten: 6,
} as const;
const REGION_COUNT = REGIONS.length;
const BLEND = 120; // blend distance between regions, world units
const WARP = 150; // domain-warp amplitude, world units

/**
 * Pure, deterministic terrain model: the single source of truth for height, region and biome.
 * Everything else (meshes, player collision, features) samples this, so they always agree.
 */
export class TerrainSampler {
  private readonly warpA: Noise2D;
  private readonly warpB: Noise2D;
  private readonly nA: Noise2D;
  private readonly nB: Noise2D;
  private readonly ridge: Noise2D;
  private readonly riverN: Noise2D;
  private readonly detail: Noise2D;
  private readonly w = new Float64Array(REGION_COUNT);
  private islandPatches: readonly IslandTerrainPatch[] = [];
  private layer: StructureLayer | null = null;
  private seaLanes: Array<{ ax: number; az: number; bx: number; bz: number; minX: number; maxX: number; minZ: number; maxZ: number; lengthSq: number }> = [];
  private readonly d = new Float64Array(REGION_COUNT);

  constructor(readonly seed: number) {
    const s = seed >>> 0;
    this.warpA = new Noise2D(s ^ 0x9e3779b1);
    this.warpB = new Noise2D(s ^ 0x7f4a7c15);
    this.nA = new Noise2D(s ^ 0x1234abcd);
    this.nB = new Noise2D(s ^ 0x55aa33cc);
    this.ridge = new Noise2D(s ^ 0xc0ffee11);
    this.riverN = new Noise2D(s ^ 0x0badf00d);
    this.detail = new Noise2D(s ^ 0xdeadbeef);
  }

  /** Fills region weights (sum to 1) and returns the index of the dominant region. */
  regionWeights(x: number, z: number, out: Float64Array = this.w): number {
    const wx = x + WARP * this.warpA.fbm(x * 0.0025, z * 0.0025, 2);
    const wz = z + WARP * this.warpB.fbm(x * 0.0025 + 71.3, z * 0.0025 - 40.7, 2);
    let min = Infinity;
    let best = 0;
    for (let i = 0; i < REGION_COUNT; i++) {
      const a = (REGIONS[i] as (typeof REGIONS)[number]).anchor;
      const dist = Math.hypot(wx - a.x, wz - a.z);
      this.d[i] = dist;
      if (dist < min) {
        min = dist;
        best = i;
      }
    }
    let sum = 0;
    for (let i = 0; i < REGION_COUNT; i++) {
      const v = Math.exp(-((this.d[i] as number) - min) / BLEND);
      out[i] = v < 0.02 ? 0 : v;
      sum += out[i] as number;
    }
    for (let i = 0; i < REGION_COUNT; i++) out[i] = (out[i] as number) / sum;
    return best;
  }

  regionAt(x: number, z: number): RegionId {
    return (REGIONS[this.regionWeights(x, z, new Float64Array(REGION_COUNT))] as (typeof REGIONS)[number]).id;
  }

  private regionHeight(i: number, x: number, z: number): number {
    switch (i) {
      case R.verdant:
        return 10 + 9 * this.nA.fbm(x * 0.006, z * 0.006, 4) + 2.5 * this.detail.fbm(x * 0.03, z * 0.03, 2);
      case R.ironback:
        return 38 + 62 * this.ridge.ridged(x * 0.0035, z * 0.0035, 5) + 7 * this.detail.fbm(x * 0.02, z * 0.02, 3);
      case R.silverflow:
        return 3.5 + 5 * this.nB.fbm(x * 0.004, z * 0.004, 3) + 1 * this.detail.fbm(x * 0.04, z * 0.04, 2);
      case R.coast: {
        const island = Math.max(0, this.nA.fbm(x * 0.011 + 100, z * 0.011 + 55, 3));
        return -5 + 8 * this.nB.fbm(x * 0.005, z * 0.005, 3) + 22 * island;
      }
      case R.sunken:
        return 2.2 + 4 * this.nB.fbm(x * 0.003, z * 0.003, 3) + 0.8 * this.detail.fbm(x * 0.05, z * 0.05, 2);
      case R.mistveil:
        return 0.9 + 2.2 * this.nA.fbm(x * 0.01, z * 0.01, 4);
      default: {
        const h = 24 + 20 * this.nB.fbm(x * 0.004, z * 0.004, 3);
        const s = h / 5;
        const f = Math.floor(s);
        return (f + smoothstep(0.3, 0.7, s - f)) * 5; // terraced ruins plateau
      }
    }
  }

  setIslandPatches(patches: readonly IslandTerrainPatch[]): void {
    this.islandPatches = patches.map((patch) => ({ ...patch }));
    this.seaLanes = [];
    if (this.islandPatches.length < 2) return;
    // A deterministic minimum-spanning network gives every island a navigable sea route
    // without replacing the rest of the existing continent terrain with ocean.
    const connected = new Set<number>([0]);
    while (connected.size < this.islandPatches.length) {
      let bestDistance = Infinity;
      let bestFrom = -1;
      let bestTo = -1;
      for (const from of connected) {
        const a = this.islandPatches[from]!;
        for (let to = 0; to < this.islandPatches.length; to++) {
          if (connected.has(to)) continue;
          const b = this.islandPatches[to]!;
          const distance = (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
          if (distance < bestDistance) { bestDistance = distance; bestFrom = from; bestTo = to; }
        }
      }
      if (bestFrom < 0 || bestTo < 0) break;
      const a = this.islandPatches[bestFrom]!;
      const b = this.islandPatches[bestTo]!;
      const minX = Math.min(a.x, b.x) - 60;
      const maxX = Math.max(a.x, b.x) + 60;
      const minZ = Math.min(a.z, b.z) - 60;
      const maxZ = Math.max(a.z, b.z) + 60;
      this.seaLanes.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, minX, maxX, minZ, maxZ, lengthSq: bestDistance });
      connected.add(bestTo);
    }
  }

  /** True when island patches or sea lanes override the terrain at (x, z) (structures are ignored there). */
  touchesIslandOverlay(x: number, z: number): boolean {
    return this.islandPatches.length > 0 && this.islandTouches(x, z);
  }

  private islandTouches(x: number, z: number): boolean {
    for (const p of this.islandPatches) if (Math.abs(x - p.x) <= p.radius + 28 && Math.abs(z - p.z) <= p.radius + 28) return true;
    for (const lane of this.seaLanes) {
      if (x < lane.minX || x > lane.maxX || z < lane.minZ || z > lane.maxZ) continue;
      const dx = lane.bx - lane.ax;
      const dz = lane.bz - lane.az;
      const t = Math.max(0, Math.min(1, ((x - lane.ax) * dx + (z - lane.az) * dz) / Math.max(1, lane.lengthSq)));
      if (Math.hypot(x - (lane.ax + dx * t), z - (lane.az + dz * t)) < 60) return true;
    }
    return false;
  }

  private applyIslandOverlay(x: number, z: number, baseHeight: number): number {
    let landHeight: number | null = null;
    let inWaterRing = false;
    for (const lane of this.seaLanes) {
      if (x < lane.minX || x > lane.maxX || z < lane.minZ || z > lane.maxZ) continue;
      const dx = lane.bx - lane.ax;
      const dz = lane.bz - lane.az;
      const t = Math.max(0, Math.min(1, ((x - lane.ax) * dx + (z - lane.az) * dz) / Math.max(1, lane.lengthSq)));
      const distance = Math.hypot(x - (lane.ax + dx * t), z - (lane.az + dz * t));
      if (distance < 60) {
        const blend = 1 - smoothstep(40, 60, distance);
        baseHeight = lerp(baseHeight, -2.6, blend);
      }
    }
    for (const patch of this.islandPatches) {
      const dx = x - patch.x;
      const dz = z - patch.z;
      if (Math.abs(dx) > patch.radius + 28 || Math.abs(dz) > patch.radius + 28) continue;
      const distance = Math.hypot(dx, dz);
      if (distance < patch.radius) {
        const h = islandPatchHeight(x, z, patch);
        if (h !== null) landHeight = landHeight === null ? h : Math.max(landHeight, h);
      } else if (distance < patch.radius + 28) {
        inWaterRing = true;
      }
    }
    if (landHeight !== null) return landHeight;
    return inWaterRing ? Math.min(baseHeight, -2.6) : baseHeight;
  }

  riverMask(x: number, z: number): number {
    const r = Math.abs(this.riverN.fbm(x * 0.0028 + 37.1, z * 0.0028 - 12.9, 3));
    return 1 - smoothstep(0, 0.03, r);
  }

  /** Installs settlement pads, roads and structures (see StructureLayer). Null removes them. */
  setLayer(layer: StructureLayer | null): void {
    this.layer = layer;
  }
  get structureLayer(): StructureLayer | null {
    return this.layer;
  }

  /** 0..1 desert coverage; the arid belt lives in the south-west of the continent. */
  desertMask(x: number, z: number): number {
    const dist = Math.hypot(x + 720, z - 380) / 430;
    return 1 - smoothstep(0.55, 1.0, dist + 0.3 * this.nA.fbm(x * 0.006 + 9.1, z * 0.006 - 4.4, 3));
  }

  /** Terrain with settlement pads and road causeways but WITHOUT structures (this is what gets meshed). */
  groundHeightAt(x: number, z: number): number {
    const layer = this.layer;
    if (!layer) return this.baseHeightAt(x, z);
    // Pads and roads shape the continent first; island patches (sea lanes, islets) still win on top of them.
    return this.applyIslandOverlay(x, z, layer.applyRoads(x, z, layer.applyPads(x, z, this.coreHeightAt(x, z))));
  }

  /** Collision surface: ground plus walkable structure surfaces (floors, walls, roofs, ramps). */
  heightAt(x: number, z: number): number {
    const g = this.groundHeightAt(x, z);
    const layer = this.layer;
    if (!layer) return g;
    // Island patches / sea lanes are authoritative: settlement structures never stand in their water rings.
    if (this.islandPatches.length > 0 && this.islandTouches(x, z)) return g;
    const s = layer.structureHeightAt(x, z);
    return s !== null && s > g ? s : g;
  }

  paintAt(x: number, z: number, out: PaintSample): PaintSample {
    out.a = 0;
    return this.layer ? this.layer.paintAt(x, z, out) : out;
  }

  /** The original continent height function (no pads, roads or structures). Layout generation samples this. */
  baseHeightAt(x: number, z: number): number {
    return this.applyIslandOverlay(x, z, this.coreHeightAt(x, z));
  }

  /** Continent height before island patches, pads, roads and structures. */
  private coreHeightAt(x: number, z: number): number {
    const w = this.w;
    this.regionWeights(x, z, w);
    let h = 0;
    for (let i = 0; i < REGION_COUNT; i++) {
      const wi = w[i] as number;
      if (wi > 0) h += wi * this.regionHeight(i, x, z);
    }
    const river = this.riverMask(x, z);
    if (river > 0) {
      const f = river * (0.3 + 0.7 * (w[R.silverflow] as number)) * (1 - 0.8 * (w[R.ironback] as number)) * (1 - (w[R.coast] as number));
      h = lerp(h, Math.min(h, -2.2), f);
    }
    const edge = Math.max(Math.abs(x), Math.abs(z)) / WORLD_HALF;
    return h - 45 * smoothstep(0.84, 1.0, edge);
  }

  slopeAt(x: number, z: number): number {
    const e = 1.5;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  /** Full sample. Pass `out` to avoid allocation in hot loops. */
  sample(x: number, z: number, out: TerrainSample = { height: 0, region: 'verdant_expanse', biome: 'rainforest', river: 0 }): TerrainSample {
    const best = this.regionWeights(x, z, this.w);
    const w = this.w;
    let h = 0;
    for (let i = 0; i < REGION_COUNT; i++) {
      const wi = w[i] as number;
      if (wi > 0) h += wi * this.regionHeight(i, x, z);
    }
    const river = this.riverMask(x, z);
    if (river > 0) {
      const f = river * (0.3 + 0.7 * (w[R.silverflow] as number)) * (1 - 0.8 * (w[R.ironback] as number)) * (1 - (w[R.coast] as number));
      h = lerp(h, Math.min(h, -2.2), f);
    }
    const edge = Math.max(Math.abs(x), Math.abs(z)) / WORLD_HALF;
    h -= 45 * smoothstep(0.84, 1.0, edge);
    if (this.layer) h = this.layer.applyRoads(x, z, this.layer.applyPads(x, z, h));
    h = this.applyIslandOverlay(x, z, h);
    out.height = h;
    out.river = river;
    out.region = (REGIONS[best] as (typeof REGIONS)[number]).id;
    out.biome = biomeFor(out.region, h, river);
    if (out.biome === 'grassland' && this.desertMask(x, z) > 0.5) out.biome = 'desert';
    return out;
  }

  biomeAt(x: number, z: number): BiomeId {
    return this.sample(x, z).biome;
  }
}

export function biomeFor(region: RegionId, h: number, river: number): BiomeId {
  if (h < WATER_LEVEL - 3) return 'deep_water';
  if (h < WATER_LEVEL) return 'shallows';
  if (river > 0.05 && h < 2.5 && region !== 'mistveil_wetlands') return 'riverbank';
  if (h < 1.5 && region !== 'mistveil_wetlands' && region !== 'silverflow_basin') return 'beach';
  switch (region) {
    case 'verdant_expanse':
      return 'rainforest';
    case 'ironback_highlands':
      return h > 78 ? 'alpine' : 'highland';
    case 'silverflow_basin':
      return river > 0.05 ? 'riverbank' : 'fertile_valley';
    case 'endless_coast':
      return h < 3 ? 'beach' : 'grassland';
    case 'sunken_plains':
      return 'grassland';
    case 'mistveil_wetlands':
      return 'wetland';
    default:
      return 'ruins';
  }
}

export const BIOME_COLORS: Readonly<Record<BiomeId, readonly [number, number, number]>> = {
  rainforest: [0.13, 0.4, 0.14],
  highland: [0.42, 0.4, 0.36],
  alpine: [0.82, 0.84, 0.88],
  fertile_valley: [0.38, 0.55, 0.2],
  riverbank: [0.5, 0.45, 0.28],
  beach: [0.86, 0.78, 0.55],
  shallows: [0.62, 0.62, 0.5],
  deep_water: [0.2, 0.28, 0.36],
  grassland: [0.55, 0.62, 0.26],
  wetland: [0.26, 0.4, 0.28],
  ruins: [0.5, 0.46, 0.4],
  desert: [0.8, 0.66, 0.4],
};
