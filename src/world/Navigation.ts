import { featureCollisionRadius } from './FeatureCollision';
import type { INavigationService, NavOptions, NavPathResult, TerrainRayHit } from '@/shared/contracts/navigation';
import type { WorldFeature } from '@/shared/contracts/world';
import type { Vec3 } from '@/shared/types';

/** The slice of the world the navigator needs (WorldService satisfies it; tests can stub it). */
export interface NavWorld {
  readonly waterLevel: number;
  readonly halfSize: number;
  getHeightAt(x: number, z: number): number;
  queryFeatures(x: number, z: number, radius: number, out?: WorldFeature[]): WorldFeature[];
}

const DEFAULTS = { cell: 2, maxSlope: 1.0, stepHeight: 0.45, agentRadius: 0.35, wadeDepth: 0.8, maxNodes: 6000, smooth: true } as const;
type Resolved = { cell: number; maxSlope: number; stepHeight: number; agentRadius: number; wadeDepth: number; maxNodes: number; smooth: boolean };

function resolve(o?: NavOptions): Resolved {
  return {
    cell: Math.max(0.5, o?.cell ?? DEFAULTS.cell),
    maxSlope: o?.maxSlope ?? DEFAULTS.maxSlope,
    stepHeight: o?.stepHeight ?? DEFAULTS.stepHeight,
    agentRadius: o?.agentRadius ?? DEFAULTS.agentRadius,
    wadeDepth: o?.wadeDepth ?? DEFAULTS.wadeDepth,
    maxNodes: Math.max(50, o?.maxNodes ?? DEFAULTS.maxNodes),
    smooth: o?.smooth ?? DEFAULTS.smooth,
  };
}

const OFFSET = 32768;
const cellKey = (ix: number, iz: number): number => (ix + OFFSET) * 65536 + (iz + OFFSET);

interface Node {
  ix: number;
  iz: number;
  g: number;
  f: number;
  parent: Node | null;
  closed: boolean;
  /** Position in the heap (-1 when not open). */
  slot: number;
}

/** Minimal binary min-heap keyed on `f` with decrease-key support. */
class OpenSet {
  private readonly items: Node[] = [];
  get size(): number { return this.items.length; }
  push(n: Node): void {
    n.slot = this.items.length;
    this.items.push(n);
    this.up(n.slot);
  }
  update(n: Node): void { this.up(n.slot); }
  pop(): Node | undefined {
    const top = this.items[0];
    if (!top) return undefined;
    const last = this.items.pop() as Node;
    if (this.items.length > 0) {
      this.items[0] = last;
      last.slot = 0;
      this.down(0);
    }
    top.slot = -1;
    return top;
  }
  private up(i: number): void {
    const items = this.items;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((items[p] as Node).f <= (items[i] as Node).f) break;
      this.swap(i, p);
      i = p;
    }
  }
  private down(i: number): void {
    const items = this.items;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < items.length && (items[l] as Node).f < (items[m] as Node).f) m = l;
      if (r < items.length && (items[r] as Node).f < (items[m] as Node).f) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }
  private swap(a: number, b: number): void {
    const items = this.items;
    const na = items[a] as Node;
    const nb = items[b] as Node;
    items[a] = nb;
    items[b] = na;
    na.slot = b;
    nb.slot = a;
  }
}

/**
 * Grid A* pathfinding and walkability queries over the live world. Features are only known for loaded chunks,
 * so paths far from the player ignore trees/rocks (the terrain itself is always available).
 */
export class NavigationService implements INavigationService {
  private readonly scratch: WorldFeature[] = [];
  constructor(private readonly world: NavWorld) {}

  isWalkable(x: number, z: number, options?: NavOptions): boolean {
    return this.walkable(x, z, resolve(options));
  }

  private walkable(x: number, z: number, o: Resolved): boolean {
    const limit = this.world.halfSize - 6;
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > limit || Math.abs(z) > limit) return false;
    const h = this.world.getHeightAt(x, z);
    if (h < this.world.waterLevel - o.wadeDepth) return false;
    // Local relief: the steepest rise to any of four probes one cell away. Comparing against the centre (not a
    // central difference) also rejects the middle of a thin wall, which a symmetric difference cannot see.
    // Probe one full cell away so thin walls (2 units) and cliff edges are rejected even at their centre line.
    const e = Math.max(0.75, o.cell);
    const dh = Math.max(
      Math.abs(this.world.getHeightAt(x + e, z) - h), Math.abs(this.world.getHeightAt(x - e, z) - h),
      Math.abs(this.world.getHeightAt(x, z + e) - h), Math.abs(this.world.getHeightAt(x, z - e) - h),
    );
    if (dh / e > o.maxSlope) return false;
    const near = this.world.queryFeatures(x, z, 3.2, (this.scratch.length = 0, this.scratch));
    for (const f of near) {
      const r = featureCollisionRadius(f.kind, f.scale);
      if (r === 0) continue;
      const fx = f.x - x;
      const fz = f.z - z;
      const min = r + o.agentRadius;
      if (fx * fx + fz * fz < min * min) return false;
    }
    return true;
  }

  /** Can an agent step from one point to the next (no wall / cliff between)? */
  private canStep(ax: number, az: number, ah: number, bx: number, bz: number, o: Resolved): boolean {
    const bh = this.world.getHeightAt(bx, bz);
    const dist = Math.hypot(bx - ax, bz - az);
    const rise = Math.abs(bh - ah);
    return rise <= o.stepHeight || rise / Math.max(dist, 1e-6) <= o.maxSlope;
  }

  nearestWalkable(x: number, z: number, radius = 12, options?: NavOptions): Vec3 | null {
    const o = resolve(options);
    if (this.walkable(x, z, o)) return { x, y: this.world.getHeightAt(x, z), z };
    const step = Math.max(1, o.cell * 0.5);
    for (let r = step; r <= radius; r += step) {
      const samples = Math.max(8, Math.ceil((Math.PI * 2 * r) / step));
      for (let i = 0; i < samples; i++) {
        const a = (i / samples) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (this.walkable(px, pz, o)) return { x: px, y: this.world.getHeightAt(px, pz), z: pz };
      }
    }
    return null;
  }

  lineOfSight(from: { x: number; z: number }, to: { x: number; z: number }, options?: NavOptions): boolean {
    return this.los(from.x, from.z, to.x, to.z, resolve(options));
  }

  private los(ax: number, az: number, bx: number, bz: number, o: Resolved): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    // Sample finer than the thinnest solid (a 0.64 m trunk) so a straight walk cannot skip over one.
    const steps = Math.max(1, Math.ceil(dist / 0.5));
    // Solidity is checked finely (every sample); the climb rule is checked per cell-length hop, exactly like the
    // A* edges, so a bumpy-but-walkable slope is not rejected by half-metre noise.
    let px = ax;
    let pz = az;
    let ph = this.world.getHeightAt(ax, az);
    let since = 0;
    const hop = Math.max(o.cell, 1);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      if (!this.walkable(x, z, o)) return false;
      since += dist / steps;
      if (since >= hop - 1e-6 || i === steps) {
        if (!this.canStep(px, pz, ph, x, z, o)) return false;
        px = x;
        pz = z;
        ph = this.world.getHeightAt(x, z);
        since = 0;
      }
    }
    return true;
  }

  findPath(from: { x: number; z: number }, to: { x: number; z: number }, options?: NavOptions): NavPathResult {
    const o = resolve(options);
    const empty: NavPathResult = { found: false, partial: false, path: [], length: 0, expanded: 0 };
    const start = this.nearestWalkable(from.x, from.z, 8, options);
    const goal = this.nearestWalkable(to.x, to.z, 8, options);
    if (!start || !goal) return empty;
    const cell = o.cell;
    const sx = Math.round(start.x / cell);
    const sz = Math.round(start.z / cell);
    const gx = Math.round(goal.x / cell);
    const gz = Math.round(goal.z / cell);
    const nodes = new Map<number, Node>();
    const walkCache = new Map<number, boolean>();
    const midCache = new Map<number, boolean>();
    /**
     * An edge must be walkable all the way along, not just at its end cells, or a path could clip a trunk that
     * sits between two cells. Open ground is cheap (midpoint only); near solid features the edge is walked at
     * the same fine resolution line-of-sight uses, so path edges and smoothing always agree.
     */
    const midOk = (ax: number, az: number, bx: number, bz: number): boolean => {
      const k = cellKey(ax + bx, az + bz);
      let v = midCache.get(k);
      if (v === undefined) {
        const mx = ((ax + bx) * cell) / 2;
        const mz = ((az + bz) * cell) / 2;
        v = this.walkable(mx, mz, o);
        if (v) v = this.los(ax * cell, az * cell, bx * cell, bz * cell, o);
        midCache.set(k, v);
      }
      return v;
    };
    const isOk = (ix: number, iz: number): boolean => {
      const k = cellKey(ix, iz);
      let v = walkCache.get(k);
      if (v === undefined) {
        v = this.walkable(ix * cell, iz * cell, o);
        walkCache.set(k, v);
      }
      return v;
    };
    const octile = (ix: number, iz: number): number => {
      const dx = Math.abs(ix - gx);
      const dz = Math.abs(iz - gz);
      return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * cell;
    };
    const open = new OpenSet();
    const first: Node = { ix: sx, iz: sz, g: 0, f: octile(sx, sz), parent: null, closed: false, slot: -1 };
    nodes.set(cellKey(sx, sz), first);
    open.push(first);
    let best = first;
    let bestH = octile(sx, sz);
    let expanded = 0;
    let reached: Node | null = null;
    const wadeLine = this.world.waterLevel;
    while (open.size > 0) {
      const cur = open.pop() as Node;
      cur.closed = true;
      expanded++;
      if (cur.ix === gx && cur.iz === gz) { reached = cur; break; }
      const h = octile(cur.ix, cur.iz);
      if (h < bestH) { bestH = h; best = cur; }
      if (expanded >= o.maxNodes) break;
      const cx = cur.ix * cell;
      const cz = cur.iz * cell;
      const ch = this.world.getHeightAt(cx, cz);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (dx === 0 && dz === 0) continue;
          const nx = cur.ix + dx;
          const nz = cur.iz + dz;
          if (!isOk(nx, nz)) continue;
          // No corner cutting: both orthogonal neighbours of a diagonal move must be walkable too.
          if (dx !== 0 && dz !== 0 && (!isOk(cur.ix + dx, cur.iz) || !isOk(cur.ix, cur.iz + dz))) continue;
          const wx = nx * cell;
          const wz = nz * cell;
          if (!this.canStep(cx, cz, ch, wx, wz, o) || !midOk(cur.ix, cur.iz, nx, nz)) continue;
          const nh = this.world.getHeightAt(wx, wz);
          const wading = nh < wadeLine ? 2.2 : 1;
          const slopePenalty = 1 + Math.min(1.5, Math.abs(nh - ch) / cell);
          const step = (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1) * cell * wading * slopePenalty;
          const g = cur.g + step;
          const k = cellKey(nx, nz);
          let n = nodes.get(k);
          if (!n) {
            n = { ix: nx, iz: nz, g, f: g + octile(nx, nz), parent: cur, closed: false, slot: -1 };
            nodes.set(k, n);
            open.push(n);
          } else if (!n.closed && g < n.g) {
            n.g = g;
            n.f = g + octile(nx, nz);
            n.parent = cur;
            if (n.slot >= 0) open.update(n);
          }
        }
      }
    }
    const end = reached ?? best;
    const cells: Array<{ x: number; z: number }> = [];
    for (let n: Node | null = end; n; n = n.parent) cells.push({ x: n.ix * cell, z: n.iz * cell });
    cells.reverse();
    // Replace the grid-snapped ends with the exact requested start/goal.
    cells[0] = { x: start.x, z: start.z };
    if (reached) cells[cells.length - 1] = { x: goal.x, z: goal.z };
    const pts = o.smooth ? this.smoothPath(cells, o) : cells;
    const path: Vec3[] = pts.map((p) => ({ x: p.x, y: this.world.getHeightAt(p.x, p.z), z: p.z }));
    let length = 0;
    for (let i = 1; i < path.length; i++) length += Math.hypot((path[i] as Vec3).x - (path[i - 1] as Vec3).x, (path[i] as Vec3).z - (path[i - 1] as Vec3).z);
    return { found: reached !== null, partial: reached === null, path, length, expanded };
  }

  private smoothPath(cells: Array<{ x: number; z: number }>, o: Resolved): Array<{ x: number; z: number }> {
    if (cells.length <= 2) return cells;
    const out = [cells[0] as { x: number; z: number }];
    let anchor = 0;
    while (anchor < cells.length - 1) {
      let far = anchor + 1;
      // Look ahead at most 40 cells: keeps smoothing near-linear even on very long, winding paths.
      for (let i = Math.min(cells.length - 1, anchor + 40); i > anchor + 1; i--) {
        const a = cells[anchor] as { x: number; z: number };
        const b = cells[i] as { x: number; z: number };
        if (this.los(a.x, a.z, b.x, b.z, o)) { far = i; break; }
      }
      out.push(cells[far] as { x: number; z: number });
      anchor = far;
    }
    return out;
  }

  raycastTerrain(origin: Vec3, direction: Vec3, maxDistance: number, step = 0.5): TerrainRayHit {
    const len = Math.hypot(direction.x, direction.y, direction.z);
    if (!(len > 0) || !(maxDistance > 0)) return { hit: false, point: { ...origin }, distance: 0 };
    const dx = direction.x / len;
    const dy = direction.y / len;
    const dz = direction.z / len;
    const s = Math.max(0.05, step);
    let prevT = 0;
    for (let t = s; ; t = Math.min(maxDistance, t + s)) {
      const x = origin.x + dx * t;
      const y = origin.y + dy * t;
      const z = origin.z + dz * t;
      const ground = this.world.getHeightAt(x, z);
      if (y <= ground) {
        // Bisect between the last free sample and this one for a precise contact point.
        let lo = prevT;
        let hi = t;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          const my = origin.y + dy * mid;
          if (my <= this.world.getHeightAt(origin.x + dx * mid, origin.z + dz * mid)) hi = mid;
          else lo = mid;
        }
        const px = origin.x + dx * hi;
        const pz = origin.z + dz * hi;
        return { hit: true, point: { x: px, y: this.world.getHeightAt(px, pz), z: pz }, distance: hi };
      }
      prevT = t;
      if (t >= maxDistance) break;
    }
    return { hit: false, point: { x: origin.x + dx * maxDistance, y: origin.y + dy * maxDistance, z: origin.z + dz * maxDistance }, distance: maxDistance };
  }
}
