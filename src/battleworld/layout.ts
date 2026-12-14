import { Rng, hash2 } from '@/core/Rng';
import { WORLD_HALF } from '@/config/constants';
import { TerrainSampler } from '@/world/TerrainSampler';
import { StructureLayer } from '@/world/StructureLayer';
import type { Structure } from '@/world/StructureLayer';
import type { RegionId } from '@/shared/types';
import { SiteBuilder } from './SiteBuilder';
import * as S from './sites';
import type { ArchStyle, BattleLayout, BridgeSpan, LootTier, RoadPath, Site, SiteKind } from './types';

const STEP = 16;
const N = (2 * WORLD_HALF) / STEP + 1;
const LIM = WORLD_HALF - 150;

/** Coarse base-height grid (before pads/roads/structures) used for placement and road planning. */
class HeightGrid {
  readonly data = new Float32Array(N * N);
  constructor(sampler: TerrainSampler) {
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) this.data[i * N + j] = sampler.baseHeightAt(-WORLD_HALF + i * STEP, -WORLD_HALF + j * STEP);
  }
  at(x: number, z: number): number {
    const fx = Math.max(0, Math.min(N - 1.001, (x + WORLD_HALF) / STEP));
    const fz = Math.max(0, Math.min(N - 1.001, (z + WORLD_HALF) / STEP));
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const d = this.data;
    const a = (d[i * N + j] as number) * (1 - tz) + (d[i * N + j + 1] as number) * tz;
    const b = (d[(i + 1) * N + j] as number) * (1 - tz) + (d[(i + 1) * N + j + 1] as number) * tz;
    return a * (1 - tx) + b * tx;
  }
  node(i: number, j: number): number {
    return this.data[i * N + j] as number;
  }
}

interface Plan {
  kind: SiteKind;
  style: ArchStyle;
  count: number;
  radius: number;
  blend: number;
  hMin: number;
  hMax: number;
  tol: number;
  regions?: RegionId[];
  desert?: boolean;
  tier?: LootTier;
  names: string[];
  blurb: string;
  mode?: 'coast' | 'airstrip' | 'lighthouse';
  hidden?: boolean;
  build(b: SiteBuilder, water: { dx: number; dz: number } | null, desert: boolean): void;
  tint: readonly [number, number, number, number];
}

const PLANS: Plan[] = [
  { kind: 'airport', style: 'airport', count: 1, radius: 128, blend: 48, hMin: 2.5, hMax: 12, tol: 6, regions: ['sunken_plains', 'silverflow_basin', 'verdant_expanse'], mode: 'airstrip', names: ['Skyreach Airfield'], blurb: 'Runway, hangars and a control tower: wide open ground with strong loot.', build: (b) => S.buildAirport(b), tint: [0.42, 0.43, 0.44, 0.5] },
  { kind: 'harbor', style: 'harbor', count: 2, radius: 72, blend: 34, hMin: 1.8, hMax: 4.2, tol: 3, mode: 'coast', names: ['Saltgate Harbor', 'Driftwood Docks'], blurb: 'Docks, warehouses and container stacks on the shoreline.', build: (b, w) => S.buildHarbor(b, w ?? { dx: 0, dz: 1 }), tint: [0.45, 0.44, 0.42, 0.62] },
  { kind: 'city', style: 'modern', count: 3, radius: 100, blend: 52, hMin: 2.5, hMax: 16, tol: 5, regions: ['silverflow_basin', 'sunken_plains', 'verdant_expanse'], names: ['Halcyon Reach', 'Meridian', 'Vantage City', 'Auroria'], blurb: 'Dense streets, towers and rooftop routes.', build: (b) => S.buildCity(b), tint: [0.38, 0.39, 0.4, 0.7] },
  { kind: 'industrial', style: 'industrial', count: 2, radius: 82, blend: 40, hMin: 2.5, hMax: 30, tol: 5, regions: ['silverflow_basin', 'ironback_highlands', 'sunken_plains'], names: ['Kiln Row', 'Ironworks Yard', 'Smelter Flats'], blurb: 'Warehouses, tanks and container yards.', build: (b) => S.buildIndustrial(b), tint: [0.33, 0.32, 0.3, 0.75] },
  { kind: 'research', style: 'research', count: 2, radius: 70, blend: 36, hMin: 6, hMax: 60, tol: 8, regions: ['forgotten_reach', 'ironback_highlands', 'mistveil_wetlands'], names: ['Helix Institute', 'Project Glasshouse', 'Aegis Station'], blurb: 'A fenced research compound with top-tier supplies.', build: (b) => S.buildResearch(b), tint: [0.62, 0.64, 0.66, 0.7] },
  { kind: 'town', style: 'residential', count: 4, radius: 68, blend: 36, hMin: 2.5, hMax: 22, tol: 5, regions: ['silverflow_basin', 'sunken_plains', 'verdant_expanse', 'mistveil_wetlands'], names: ['Ferncross', 'Stillwater', 'Millbrook', 'Oakhaven', 'Tidewick', 'Ravenford'], blurb: 'Houses and shops along a street grid.', build: (b) => S.buildTown(b), tint: [0.5, 0.48, 0.42, 0.45] },
  { kind: 'abandoned', style: 'abandoned', count: 2, radius: 72, blend: 36, hMin: 2.5, hMax: 30, tol: 5, regions: ['forgotten_reach', 'verdant_expanse', 'sunken_plains', 'mistveil_wetlands'], names: ['Hollowgate', 'Ashfall District', 'Old Quarter'], blurb: 'A collapsed district: broken walls, open breaches and rubble cover.', build: (b) => S.buildAbandoned(b), tint: [0.42, 0.4, 0.36, 0.5] },
  { kind: 'village', style: 'rural', count: 6, radius: 48, blend: 28, hMin: 2.5, hMax: 24, tol: 5, regions: ['verdant_expanse', 'mistveil_wetlands', 'silverflow_basin', 'forgotten_reach', 'endless_coast'], names: ['Alder End', 'Wren Hollow', 'Thistledown', 'Marrow Bend', 'Lowmere', 'Cobble Rest', 'Fenwick', 'Honeywell'], blurb: 'A quiet village of timber homes.', build: (b) => S.buildVillage(b, false), tint: [0.52, 0.45, 0.32, 0.4] },
  { kind: 'village', style: 'rural', count: 2, radius: 48, blend: 28, hMin: 2, hMax: 24, tol: 6, desert: true, names: ['Dune Rest', 'Sandglass Outpost'], blurb: 'A desert outpost of flat-roofed houses.', build: (b) => S.buildVillage(b, true), tint: [0.72, 0.6, 0.4, 0.45] },
  { kind: 'farm', style: 'rural', count: 6, radius: 58, blend: 28, hMin: 2.5, hMax: 16, tol: 4, regions: ['silverflow_basin', 'sunken_plains'], names: ['Sunfield Farm', 'Rookery Farm', 'Hollow Barley', 'Windrow Acres', 'Bramble Fold', 'Longfurrow'], blurb: 'Farmhouse, barn, silos and crop fields.', build: (b) => S.buildFarm(b), tint: [0.5, 0.42, 0.28, 0.35] },
  { kind: 'landmark', style: 'ruin', count: 1, radius: 24, blend: 16, hMin: 2.2, hMax: 9, tol: 6, mode: 'lighthouse', tier: 2, names: ['Beacon Point Lighthouse'], blurb: 'A coastal lighthouse with a keeper cottage.', build: (b) => S.buildLighthouse(b), tint: [0.55, 0.52, 0.46, 0.4] },
  { kind: 'landmark', style: 'industrial', count: 1, radius: 22, blend: 16, hMin: 50, hMax: 95, tol: 9, regions: ['ironback_highlands'], tier: 2, names: ['Skyline Relay Tower'], blurb: 'A radio relay tower on the highest ridge.', build: (b) => S.buildRadioTower(b), tint: [0.5, 0.5, 0.5, 0.4] },
  { kind: 'landmark', style: 'ruin', count: 1, radius: 24, blend: 16, hMin: 8, hMax: 50, tol: 8, regions: ['forgotten_reach'], tier: 3, names: ['The Standing Circle'], blurb: 'Ancient monoliths guard a hidden altar.', build: (b) => S.buildMonolith(b), tint: [0.52, 0.5, 0.45, 0.35] },
  { kind: 'landmark', style: 'modern', count: 1, radius: 58, blend: 24, hMin: 2.5, hMax: 14, tol: 5, regions: ['sunken_plains', 'silverflow_basin'], tier: 2, names: ['Old Colosseum Stadium'], blurb: 'A ruined stadium with climbable stands.', build: (b) => S.buildStadium(b), tint: [0.5, 0.5, 0.48, 0.4] },
  { kind: 'landmark', style: 'ruin', count: 1, radius: 30, blend: 20, hMin: 2.5, hMax: 30, tol: 6, regions: ['sunken_plains', 'verdant_expanse', 'mistveil_wetlands'], tier: 3, names: ['Downed Airliner'], blurb: 'A crashed airliner you can search from the inside.', build: (b) => S.buildCrashSite(b), tint: [0.45, 0.43, 0.4, 0.35] },
  { kind: 'hidden', style: 'research', count: 3, radius: 20, blend: 12, hMin: 14, hMax: 80, tol: 7, regions: ['ironback_highlands', 'forgotten_reach'], hidden: true, tier: 3, names: ['Cold Bunker', 'Sealed Shelter', 'Silent Vault'], blurb: 'A sealed bunker nobody mapped.', build: (b) => S.buildBunker(b), tint: [0.5, 0.5, 0.5, 0.3] },
  { kind: 'hidden', style: 'rural', count: 3, radius: 18, blend: 12, hMin: 4, hMax: 30, tol: 6, regions: ['verdant_expanse', 'mistveil_wetlands', 'silverflow_basin'], hidden: true, tier: 3, names: ['Hermit Cabin', 'Trapper Lodge', 'Lost Homestead'], blurb: 'A hidden cabin deep in the wild.', build: (b) => S.buildCabin(b), tint: [0.45, 0.38, 0.28, 0.3] },
  { kind: 'hidden', style: 'rural', count: 2, radius: 18, blend: 12, hMin: 3, hMax: 20, tol: 6, regions: ['sunken_plains', 'endless_coast'], hidden: true, tier: 3, names: ["Smugglers' Camp", 'Drifter Camp'], blurb: 'A cache left at an abandoned camp.', build: (b) => S.buildCamp(b), tint: [0.5, 0.42, 0.3, 0.3] },
];

interface Placed {
  x: number;
  z: number;
  r: number;
}

function placeAt(rng: Rng, grid: HeightGrid, base: TerrainSampler, plan: Plan, placed: Placed[], relaxed: boolean): { x: number; z: number; y: number; water: { dx: number; dz: number } | null } | null {
  const attempts = plan.mode === 'coast' || plan.mode === 'lighthouse' ? 1400 : 500;
  const tol = relaxed ? plan.tol * 1.5 : plan.tol;
  for (let a = 0; a < attempts; a++) {
    const x = rng.range(-LIM, LIM);
    const z = rng.range(-LIM, LIM);
    const h = grid.at(x, z);
    if (h < plan.hMin || h > plan.hMax) continue;
    let ok = true;
    for (const p of placed) {
      if (Math.hypot(p.x - x, p.z - z) < p.r + plan.radius + 36) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    // Ring flatness (uses the coarse grid; cheap).
    let lo = h;
    let hi = h;
    let sum = h;
    const ringR = plan.mode === 'airstrip' ? 0 : plan.radius * 0.85;
    const count = ringR > 0 ? 8 : 0;
    const shoreline = plan.mode === 'coast' || plan.mode === 'lighthouse';
    for (let k = 0; k < count; k++) {
      const ang = (k / count) * Math.PI * 2;
      const rh = grid.at(x + Math.cos(ang) * ringR, z + Math.sin(ang) * ringR);
      if (shoreline && rh < 0.5) continue; // the seaward side of a harbour/lighthouse is meant to be water
      if (rh < plan.hMin - 1.2) {
        ok = false;
        break;
      }
      lo = Math.min(lo, rh);
      hi = Math.max(hi, rh);
      sum += rh;
    }
    if (!ok || hi - lo > tol) continue;
    if (plan.mode === 'airstrip') {
      for (let t = -120; t <= 120 && ok; t += 24) {
        for (const off of [-30, 0, 44]) {
          const rh = grid.at(x + t, z + off);
          if (rh < 2.2 || Math.abs(rh - h) > (relaxed ? 3.4 : 2.4)) {
            ok = false;
            break;
          }
        }
      }
      if (!ok) continue;
    }
    let water: { dx: number; dz: number } | null = null;
    if (plan.mode === 'coast' || plan.mode === 'lighthouse') {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const near = grid.at(x + dx * 56, z + dz * 56);
        const far = grid.at(x + dx * 96, z + dz * 96);
        const back = grid.at(x - dx * 52, z - dz * 52);
        if (near < -0.8 && far < -1 && back > 1.2) {
          water = { dx, dz };
          break;
        }
      }
      if (!water && plan.mode === 'coast') continue;
      if (plan.mode === 'lighthouse') {
        let wet = false;
        for (let k = 0; k < 8 && !wet; k++) wet = grid.at(x + Math.cos(k * 0.785) * 44, z + Math.sin(k * 0.785) * 44) < -0.5;
        if (!wet) continue;
      }
    }
    if (plan.regions && !relaxed && !plan.regions.includes(base.regionAt(x, z))) continue;
    const mask = base.desertMask(x, z);
    if (plan.desert === true ? mask < 0.55 : plan.desert === undefined && plan.kind !== 'landmark' && mask > 0.75 && plan.kind !== 'hidden') continue;
    const y = Math.round(((h + sum / (count + 1)) / 2) * 10) / 10;
    if (shoreline && y > plan.hMax) continue;
    return { x, z, y: Math.max(plan.mode === 'coast' ? 1.5 : 2.2, y), water };
  }
  return null;
}

// -------------------------------------------------------------------------------------------
// Road planning (A* on the coarse grid) and bridge detection
// -------------------------------------------------------------------------------------------
class MinHeap {
  private readonly items: Array<{ f: number; n: number }> = [];
  get size(): number {
    return this.items.length;
  }
  push(f: number, n: number): void {
    const a = this.items;
    a.push({ f, n });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((a[p] as { f: number }).f <= (a[i] as { f: number }).f) break;
      [a[p], a[i]] = [a[i] as { f: number; n: number }, a[p] as { f: number; n: number }];
      i = p;
    }
  }
  pop(): { f: number; n: number } {
    const a = this.items;
    const top = a[0] as { f: number; n: number };
    const last = a.pop() as { f: number; n: number };
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && (a[l] as { f: number }).f < (a[m] as { f: number }).f) m = l;
        if (r < a.length && (a[r] as { f: number }).f < (a[m] as { f: number }).f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i] as { f: number; n: number }, a[m] as { f: number; n: number }];
        i = m;
      }
    }
    return top;
  }
}

const toNode = (v: number): number => Math.max(0, Math.min(N - 1, Math.round((v + WORLD_HALF) / STEP)));

function findPath(grid: HeightGrid, ax: number, az: number, bx: number, bz: number): Array<{ x: number; z: number }> | null {
  const si = toNode(ax);
  const sj = toNode(az);
  const ti = toNode(bx);
  const tj = toNode(bz);
  const start = si * N + sj;
  const goal = ti * N + tj;
  const g = new Float32Array(N * N).fill(Infinity);
  const from = new Int32Array(N * N).fill(-1);
  const heap = new MinHeap();
  g[start] = 0;
  heap.push(0, start);
  const lim = N - 5;
  while (heap.size > 0) {
    const { n } = heap.pop();
    if (n === goal) break;
    const i = (n / N) | 0;
    const j = n % N;
    const h0 = grid.node(i, j);
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if (di === 0 && dj === 0) continue;
        const ni = i + di;
        const nj = j + dj;
        if (ni < 5 || nj < 5 || ni > lim || nj > lim) continue;
        const h1 = grid.node(ni, nj);
        if (h1 < -3.2) continue;
        const dist = (di !== 0 && dj !== 0 ? 1.4142 : 1) * STEP;
        const slope = Math.abs(h1 - h0) / dist;
        let cost = dist * (1 + 26 * slope * slope);
        if (h1 < 0.4 || h0 < 0.4) cost += dist * 7;
        const nn = ni * N + nj;
        const ng = (g[n] as number) + cost;
        if (ng < (g[nn] as number)) {
          g[nn] = ng;
          from[nn] = n;
          heap.push(ng + Math.hypot(ni - ti, nj - tj) * STEP * 0.95, nn);
        }
      }
    }
  }
  if (from[goal] === -1 && goal !== start) return null;
  const pts: Array<{ x: number; z: number }> = [];
  for (let n = goal; n !== -1; n = from[n] as number) pts.push({ x: -WORLD_HALF + ((n / N) | 0) * STEP, z: -WORLD_HALF + (n % N) * STEP });
  pts.reverse();
  return pts;
}

function simplify(points: Array<{ x: number; z: number }>, tol: number): Array<{ x: number; z: number }> {
  if (points.length < 3) return points;
  const a = points[0] as { x: number; z: number };
  const b = points[points.length - 1] as { x: number; z: number };
  let best = 0;
  let idx = -1;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i] as { x: number; z: number };
    const d = Math.abs((p.x - a.x) * dz - (p.z - a.z) * dx) / len;
    if (d > best) {
      best = d;
      idx = i;
    }
  }
  if (best <= tol) return [a, b];
  const left = simplify(points.slice(0, idx + 1), tol);
  const right = simplify(points.slice(idx), tol);
  return [...left.slice(0, -1), ...right];
}

function findBridges(base: TerrainSampler, road: RoadPath, out: BridgeSpan[]): void {
  let wetStart: { x: number; z: number } | null = null;
  let last: { x: number; z: number } | null = null;
  let n = 0;
  const flush = (): void => {
    if (wetStart && last && Math.hypot(last.x - wetStart.x, last.z - wetStart.z) >= 3) {
      const dx = last.x - wetStart.x;
      const dz = last.z - wetStart.z;
      const len = Math.hypot(dx, dz) || 1;
      out.push({ id: `${road.id}:br${n++}`, x0: wetStart.x - (dx / len) * 6, z0: wetStart.z - (dz / len) * 6, x1: last.x + (dx / len) * 6, z1: last.z + (dz / len) * 6, halfWidth: road.halfWidth });
    }
    wetStart = null;
  };
  for (let i = 0; i < road.points.length - 1; i++) {
    const a = road.points[i] as { x: number; z: number };
    const b = road.points[i + 1] as { x: number; z: number };
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(len / 3));
    for (let k = 0; k <= steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps;
      const z = a.z + ((b.z - a.z) * k) / steps;
      if (base.baseHeightAt(x, z) < 0.9) {
        if (!wetStart) wetStart = { x, z };
        last = { x, z };
      } else if (wetStart) flush();
    }
  }
  if (wetStart) flush();
}

// -------------------------------------------------------------------------------------------

export function generateBattleLayout(seed: number): BattleLayout {
  const base = new TerrainSampler(seed);
  const grid = new HeightGrid(base);
  const rng = new Rng(hash2(seed ^ 0xb47713, 17, 91));
  const placed: Placed[] = [];
  const sites: Site[] = [];
  const structures: Structure[] = [];
  const roads: RoadPath[] = [];
  const spawnPoints: Array<{ x: number; z: number; siteId: string }> = [];
  const gatesBySite = new Map<string, Array<{ x: number; z: number }>>();
  const counters = new Map<string, number>();

  for (const plan of PLANS) {
    for (let n = 0; n < plan.count; n++) {
      const spot = placeAt(rng, grid, base, plan, placed, false) ?? placeAt(rng, grid, base, plan, placed, true);
      if (!spot) continue;
      placed.push({ x: spot.x, z: spot.z, r: plan.radius });
      const idx = counters.get(plan.kind) ?? 0;
      counters.set(plan.kind, idx + 1);
      const id = `${plan.kind}-${idx}`;
      const name = plan.names[n % plan.names.length] ?? `${plan.kind} ${idx + 1}`;
      const b = new SiteBuilder(id, spot.x, spot.z, spot.y, plan.radius, plan.tier ?? S.SITE_LOOT_TIER[plan.kind] ?? 1, new Rng(hash2(seed ^ 0x51737, Math.round(spot.x), Math.round(spot.z))));
      plan.build(b, spot.water, plan.desert === true);
      const sp = new Rng(hash2(seed ^ 0x5a, Math.round(spot.x), Math.round(spot.z)));
      for (let k = 0; k < 3; k++) {
        const p = b.freePoint(sp);
        spawnPoints.push({ x: p.x, z: p.z, siteId: id });
      }
      const region = base.regionAt(spot.x, spot.z);
      sites.push({
        id, kind: plan.kind, name, x: spot.x, z: spot.z, y: spot.y, radius: plan.radius, style: plan.style, region,
        tier: plan.tier ?? S.SITE_LOOT_TIER[plan.kind] ?? 1, hidden: Boolean(plan.hidden), dropZone: !plan.hidden,
        buildings: b.buildings, props: b.props, loot: b.loot, blurb: plan.blurb,
      });
      structures.push(...b.structures);
      roads.push(...b.streets);
      gatesBySite.set(id, b.gates.length ? b.gates : [{ x: spot.x, z: spot.z }]);
    }
  }

  // Long-distance roads: minimum spanning tree over visible sites plus extra links, dirt tracks to hidden sites.
  const visible = sites.filter((s) => !s.hidden);
  const linked = new Set<string>();
  const edges: Array<[Site, Site]> = [];
  if (visible.length > 1) {
    const inTree = new Set<number>([0]);
    while (inTree.size < visible.length) {
      let best = Infinity;
      let ba = -1;
      let bb = -1;
      for (const i of inTree) {
        for (let j = 0; j < visible.length; j++) {
          if (inTree.has(j)) continue;
          const d = Math.hypot((visible[i] as Site).x - (visible[j] as Site).x, (visible[i] as Site).z - (visible[j] as Site).z);
          if (d < best) {
            best = d;
            ba = i;
            bb = j;
          }
        }
      }
      if (ba < 0) break;
      inTree.add(bb);
      edges.push([visible[ba] as Site, visible[bb] as Site]);
      linked.add(`${ba}-${bb}`);
    }
    for (let i = 0; i < visible.length; i++) {
      let bestJ = -1;
      let best = Infinity;
      for (let j = 0; j < visible.length; j++) {
        if (i === j || linked.has(`${i}-${j}`) || linked.has(`${j}-${i}`)) continue;
        const d = Math.hypot((visible[i] as Site).x - (visible[j] as Site).x, (visible[i] as Site).z - (visible[j] as Site).z);
        if (d < best) {
          best = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0 && best < 520 && rng.chance(0.55)) {
        linked.add(`${i}-${bestJ}`);
        edges.push([visible[i] as Site, visible[bestJ] as Site]);
      }
    }
  }
  for (const h of sites.filter((s) => s.hidden)) {
    if (!rng.chance(0.55)) continue;
    let best: Site | null = null;
    let bd = Infinity;
    for (const v of visible) {
      const d = Math.hypot(v.x - h.x, v.z - h.z);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    if (best && bd < 420) edges.push([best, h]);
  }
  const nearestGate = (s: Site, tx: number, tz: number): { x: number; z: number } => {
    let g = { x: s.x, z: s.z };
    let bd = Infinity;
    for (const c of gatesBySite.get(s.id) ?? []) {
      const d = Math.hypot(c.x - tx, c.z - tz);
      if (d < bd) {
        bd = d;
        g = c;
      }
    }
    return g;
  };
  let roadIdx = 0;
  for (const [a, b] of edges) {
    const ga = nearestGate(a, b.x, b.z);
    const gb = nearestGate(b, a.x, a.z);
    const raw = findPath(grid, ga.x, ga.z, gb.x, gb.z);
    if (!raw || raw.length < 2) continue;
    const pts = simplify([ga, ...raw.slice(1, -1), gb], 5);
    const paved = a.kind !== 'hidden' && b.kind !== 'hidden' && ['city', 'town', 'airport', 'industrial', 'harbor', 'research', 'abandoned'].includes(a.kind) && ['city', 'town', 'airport', 'industrial', 'harbor', 'research', 'abandoned'].includes(b.kind);
    roads.push({ id: `road-${roadIdx++}`, fromId: a.id, toId: b.id, paved, halfWidth: paved ? 3.4 : 2.1, points: pts });
  }
  const bridges: BridgeSpan[] = [];
  for (const r of roads) if (r.fromId !== r.toId) findBridges(base, r, bridges);

  return { seed, sites, roads, bridges, structures, spawnPoints };
}

const PAD_TINT: Partial<Record<string, readonly [number, number, number, number]>> = {};
for (const p of PLANS) PAD_TINT[`${p.kind}:${p.style}`] = p.tint;

/** Turns a layout into the collision/terrain StructureLayer (pads, road corridors, walls, floors, ramps). */
export function buildStructureLayer(layout: BattleLayout): StructureLayer {
  const layer = new StructureLayer();
  for (const s of layout.sites) {
    const t = PAD_TINT[`${s.kind}:${s.style}`] ?? ([0.5, 0.48, 0.42, 0.4] as const);
    layer.addPad({ x: s.x, z: s.z, radius: s.radius, blend: s.kind === 'city' ? 52 : s.kind === 'airport' ? 48 : 30, y: s.y, tint: [t[0], t[1], t[2]], tintAlpha: t[3] });
  }
  for (const r of layout.roads) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i] as { x: number; z: number };
      const b = r.points[i + 1] as { x: number; z: number };
      layer.addRoadSegment({ ax: a.x, az: a.z, bx: b.x, bz: b.z, halfWidth: r.halfWidth, paved: r.paved });
    }
  }
  for (const s of layout.structures) layer.addStructure(s);
  return layer;
}

interface Cached {
  layout: BattleLayout;
  layer: StructureLayer;
}
const CACHE = new Map<number, Cached>();

/** Layout + collision layer for a world seed (memoised: it is pure data, safe to share between samplers). */
export function getBattleWorld(seed: number): Cached {
  const key = seed >>> 0;
  let c = CACHE.get(key);
  if (!c) {
    const layout = generateBattleLayout(key);
    c = { layout, layer: buildStructureLayer(layout) };
    if (CACHE.size > 4) CACHE.delete(CACHE.keys().next().value as number);
    CACHE.set(key, c);
  }
  return c;
}
