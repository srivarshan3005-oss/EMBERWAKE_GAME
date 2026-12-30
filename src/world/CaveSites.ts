import { Rng, hash2 } from '@/core/Rng';
import { smoothstep } from '@/core/math';
import { WATER_LEVEL } from '@/config/constants';
import { REGIONS } from '@/shared/regions';
import type { CaveSide, CaveSite, ICaveService } from '@/shared/contracts/caves';
import type { RegionId } from '@/shared/types';
import type { ShellStructure, SitePad, StructureLayer } from './StructureLayer';
import type { TerrainSampler } from './TerrainSampler';

const WIDTH = 16; // x extent
const DEPTH = 12; // z extent
const THICK = 2.2;
const WALL_HEIGHT = 4.6;
const PAD_RADIUS = 18;
const PAD_BLEND = 14;

interface Plan {
  readonly region: RegionId;
  readonly count: number;
  readonly names: readonly string[];
  readonly minH: number;
  readonly maxH: number;
}

/** How many caves each region gets. Ironback (the mountain region) has the most. */
const PLANS: readonly Plan[] = [
  { region: 'ironback_highlands', count: 3, names: ['Deepvein Hollow', 'Ironback Gullet', 'Slate Throat Cave'], minH: 24, maxH: 95 },
  { region: 'forgotten_reach', count: 1, names: ['Whispering Catacomb'], minH: 8, maxH: 60 },
  { region: 'silverflow_basin', count: 1, names: ['Silverflow Grotto'], minH: 3, maxH: 30 },
  { region: 'endless_coast', count: 1, names: ['Tidewash Sea Cave'], minH: 3.5, maxH: 30 },
  { region: 'mistveil_wetlands', count: 1, names: ['Mistveil Sinkhole'], minH: 1.6, maxH: 12 },
  { region: 'sunken_plains', count: 1, names: ['Hollow Barrow'], minH: 3, maxH: 22 },
  { region: 'verdant_expanse', count: 1, names: ['Rootbound Den'], minH: 4, maxH: 40 },
];

const OUTWARD: Readonly<Record<CaveSide, readonly [number, number]>> = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };

/**
 * Sites already installed into a layer. The battle-world layer is cached per seed and shared, so a later world
 * with the same seed (New Game, Load) must get the identical caves instead of re-running placement against
 * pads and walls that earlier caves already added to that very layer.
 */
const INSTALLED = new WeakMap<StructureLayer, CaveSite[]>();

/** Deterministic caves for a seed. Reads the sampler; the result for a given layer never changes. */
export function generateCaveSites(sampler: TerrainSampler): CaveSite[] {
  const layer = sampler.structureLayer;
  const known = layer ? INSTALLED.get(layer) : undefined;
  if (known) return [...known];
  const sites: CaveSite[] = [];
  PLANS.forEach((plan) => {
    const regionIndex = REGIONS.findIndex((r) => r.id === plan.region);
    const anchor = REGIONS[regionIndex]?.anchor;
    if (!anchor) return;
    for (let k = 0; k < plan.count; k++) {
      const rng = new Rng(hash2(sampler.seed ^ 0xca7e5, regionIndex, k));
      for (let attempt = 0; attempt < 260; attempt++) {
        const reach = 140 + Math.min(attempt, 120) * 2.2;
        const a = rng.next() * Math.PI * 2;
        const r = Math.sqrt(rng.next()) * reach;
        const x = Math.round(anchor.x + Math.cos(a) * r);
        const z = Math.round(anchor.z + Math.sin(a) * r);
        const h = sampler.heightAt(x, z);
        if (h < plan.minH || h > plan.maxH || sampler.regionAt(x, z) !== plan.region) continue;
        if (sites.some((s) => Math.hypot(s.x - x, s.z - z) < 80)) continue;
        // The footprint corners must be dry land on moderate ground so the flattening pad stays natural.
        const corners = [[-WIDTH / 2, -DEPTH / 2], [WIDTH / 2, -DEPTH / 2], [-WIDTH / 2, DEPTH / 2], [WIDTH / 2, DEPTH / 2]].map(([dx, dz]) => sampler.heightAt(x + (dx as number), z + (dz as number)));
        if (Math.min(...corners) < WATER_LEVEL + 1.4 || Math.max(...corners) - Math.min(...corners) > 9) continue;
        if (layer && !siteIsFree(layer, x, z)) continue;
        sites.push(buildSite(sampler, plan.names[k] ?? `${plan.region} cave ${k + 1}`, plan.region, x, z, h, rng));
        break;
      }
    }
  });
  return sites;
}

/** No settlement pad, road or structure may influence the cave footprint. */
function siteIsFree(layer: StructureLayer, x: number, z: number): boolean {
  const reach = PAD_RADIUS + PAD_BLEND;
  for (let dx = -reach; dx <= reach; dx += reach / 2) {
    for (let dz = -reach; dz <= reach; dz += reach / 2) {
      if (layer.coversFootprint(x + dx, z + dz, 6)) return false;
      if (layer.roadAt(x + dx, z + dz).distance < 14) return false;
      if (layer.applyPads(x + dx, z + dz, 1234.5) !== 1234.5) return false;
    }
  }
  return true;
}

function buildSite(sampler: TerrainSampler, name: string, region: RegionId, x: number, z: number, groundY: number, rng: Rng): CaveSite {
  // Open the doorway toward the lowest ground, like a real cave mouth facing the valley.
  const sides: CaveSide[] = ['n', 's', 'w', 'e'];
  let best: CaveSide = sides[rng.int(0, 4)] as CaveSide;
  let bestH = Infinity;
  for (const s of sides) {
    const [ox, oz] = OUTWARD[s];
    const out = (s === 'n' || s === 's' ? DEPTH : WIDTH) / 2 + PAD_RADIUS + PAD_BLEND + 6;
    const h = sampler.heightAt(x + ox * out, z + oz * out) + rng.next() * 0.01;
    if (h < bestH) { bestH = h; best = s; }
  }
  const x0 = x - WIDTH / 2;
  const x1 = x + WIDTH / 2;
  const z0 = z - DEPTH / 2;
  const z1 = z + DEPTH / 2;
  const entrance = best === 'n' ? { x, z: z0 } : best === 's' ? { x, z: z1 } : best === 'w' ? { x: x0, z } : { x: x1, z };
  return {
    id: `cave:${region}:${Math.abs(hash2(sampler.seed, x, z)).toString(36)}`,
    name, region, x, z,
    floorY: Math.round(groundY * 10) / 10,
    bounds: { x0, z0, x1, z1 },
    doorSide: best,
    entrance,
    wallThickness: THICK,
  };
}

/** The structure-layer shell that gives a cave its walls, doorway and inner chamber. */
export function caveShell(site: CaveSite): ShellStructure {
  const alongX = site.doorSide === 'n' || site.doorSide === 's';
  return {
    kind: 'shell',
    id: site.id,
    x0: site.bounds.x0, z0: site.bounds.z0, x1: site.bounds.x1, z1: site.bounds.z1,
    floorY: site.floorY,
    wallTop: site.floorY + WALL_HEIGHT,
    thick: site.wallThickness,
    doors: [{ side: site.doorSide, at: alongX ? site.entrance.x : site.entrance.z, width: 4.4 }],
    // A second, inner chamber behind a low connecting passage, off-centre so the way on is not obvious.
    partition: alongX
      ? { axis: 'z', at: site.doorSide === 'n' ? site.z + 1.5 : site.z - 1.5, doorAt: site.x + 2.2, doorWidth: 3.2 }
      : { axis: 'x', at: site.doorSide === 'w' ? site.x + 2 : site.x - 2, doorAt: site.z - 1.6, doorWidth: 3.2 },
  };
}

export function caveWallTop(site: CaveSite): number {
  return site.floorY + WALL_HEIGHT;
}

export function cavePad(site: CaveSite): SitePad {
  return { x: site.x, z: site.z, radius: PAD_RADIUS, blend: PAD_BLEND, y: site.floorY, tint: [0.34, 0.33, 0.32], tintAlpha: 0.55 };
}

/** Installs pads and shells into a layer. Idempotent (the layer is cached per seed and may be reused). */
export function installCaves(layer: StructureLayer, sites: readonly CaveSite[]): void {
  if (!INSTALLED.has(layer)) INSTALLED.set(layer, [...sites]);
  for (const site of sites) {
    if (layer.getStructure(site.id)) continue;
    layer.addPad(cavePad(site));
    layer.addStructure(caveShell(site));
  }
}

export class CaveService implements ICaveService {
  private list: readonly CaveSite[];
  constructor(sites: readonly CaveSite[] = []) {
    this.list = sites;
  }
  get sites(): readonly CaveSite[] {
    return this.list;
  }
  /** Replaces the active sites (the registered service object stays the same). */
  setSites(sites: readonly CaveSite[]): void {
    this.list = sites;
  }
  getSite(id: string): CaveSite | undefined {
    return this.sites.find((s) => s.id === id);
  }
  siteAt(x: number, z: number): CaveSite | null {
    for (const s of this.sites) if (x >= s.bounds.x0 && x <= s.bounds.x1 && z >= s.bounds.z0 && z <= s.bounds.z1) return s;
    return null;
  }
  nearest(x: number, z: number, maxDistance = 400): CaveSite | null {
    let best: CaveSite | null = null;
    let bd = maxDistance;
    for (const s of this.sites) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }
  darknessAt(x: number, z: number): number {
    const s = this.siteAt(x, z);
    if (!s) return 0;
    // Distance travelled inward from the doorway plane.
    const depth = s.doorSide === 'n' ? z - s.bounds.z0 : s.doorSide === 's' ? s.bounds.z1 - z : s.doorSide === 'w' ? x - s.bounds.x0 : s.bounds.x1 - x;
    return smoothstep(0.2, s.wallThickness + 5, depth);
  }
}
