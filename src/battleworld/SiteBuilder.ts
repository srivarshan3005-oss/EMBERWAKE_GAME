import type { Rng } from '@/core/Rng';
import type { Door, DoorSide, Structure } from '@/world/StructureLayer';
import type { ArchStyle, BuildingSpec, LootKind, LootPoint, LootTier, PropSpec, RoadPath } from './types';

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const WALL_H = 3.4;
export const WALL_T = 0.5;
const RAMP_SLOPE = 0.42;
const RAMP_WIDTH = 2.8;

const SIDES: readonly DoorSide[] = ['n', 's', 'e', 'w'];

export interface ShellOpts {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  face: DoorSide;
  style: ArchStyle;
  height: number;
  roof: BuildingSpec['roof'];
  doorWidth?: number;
  backDoor?: boolean;
  partition?: boolean;
  windows?: boolean;
  damaged?: boolean;
  loot?: number;
  lootTier?: LootTier;
  palette?: number;
}

/** Accumulates one settlement's buildings, collision structures, props, streets and loot. */
export class SiteBuilder {
  readonly buildings: BuildingSpec[] = [];
  readonly props: PropSpec[] = [];
  readonly loot: LootPoint[] = [];
  readonly structures: Structure[] = [];
  readonly streets: RoadPath[] = [];
  readonly footprints: Rect[] = [];
  /** Points on the pad edge where long-distance roads join the site's own streets. */
  readonly gates: Array<{ x: number; z: number }> = [];
  private counter = 0;

  constructor(
    readonly id: string,
    readonly cx: number,
    readonly cz: number,
    readonly y: number,
    readonly radius: number,
    readonly tier: LootTier,
    readonly rng: Rng,
  ) {}

  nextId(prefix: string): string {
    return `${this.id}:${prefix}${this.counter++}`;
  }

  free(r: Rect, margin: number): boolean {
    for (const f of this.footprints) {
      if (r.x1 + margin > f.x0 && r.x0 - margin < f.x1 && r.z1 + margin > f.z0 && r.z0 - margin < f.z1) return false;
    }
    return true;
  }

  insideCircle(x: number, z: number, pad = 0): boolean {
    return Math.hypot(x - this.cx, z - this.cz) <= this.radius - pad;
  }

  rectInside(r: Rect, pad = 0): boolean {
    return this.insideCircle(r.x0, r.z0, pad) && this.insideCircle(r.x1, r.z0, pad) && this.insideCircle(r.x0, r.z1, pad) && this.insideCircle(r.x1, r.z1, pad);
  }

  street(points: Array<{ x: number; z: number }>, halfWidth: number, paved: boolean): void {
    this.streets.push({ id: this.nextId('st'), fromId: this.id, toId: this.id, paved, halfWidth, points });
  }

  addLoot(kind: LootKind, x: number, y: number, z: number, tier: LootTier = this.tier): void {
    this.loot.push({ id: this.nextId('l'), siteId: this.id, kind, tier, x, y, z });
  }

  prop(p: PropSpec): void {
    this.props.push(p);
  }

  /** Solid collidable cover (crate, barrier, vehicle, container, tank) plus its visual prop. */
  cover(kind: PropSpec['kind'], x: number, z: number, sx: number, sy: number, sz: number, color: number, lootTier?: LootTier, rotated = false): void {
    const hx = (rotated ? sz : sx) / 2;
    const hz = (rotated ? sx : sz) / 2;
    const r: Rect = { x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz };
    this.structures.push({ kind: 'block', id: this.nextId('c'), x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, top: this.y + sy });
    this.footprints.push(r);
    this.props.push({ kind, x, y: this.y, z, sx: rotated ? sz : sx, sy, sz: rotated ? sx : sz, rot: 0, color });
    if (lootTier) this.addLoot('crate', x, this.y + sy, z, lootTier);
  }

  lamp(x: number, z: number): void {
    this.props.push({ kind: 'lamp', x, y: this.y, z, sx: 0.25, sy: 5.4, sz: 0.25, rot: 0, color: 0x3a3d42, emissive: true });
  }

  /** Enterable hollow building (walls, doorway, floor, optional partition). */
  shell(o: ShellOpts): BuildingSpec {
    const { rng } = this;
    const w = o.x1 - o.x0;
    const d = o.z1 - o.z0;
    const alongOf = (side: DoorSide): { lo: number; hi: number } => (side === 'n' || side === 's' ? { lo: o.x0, hi: o.x1 } : { lo: o.z0, hi: o.z1 });
    const doorWidth = o.doorWidth ?? 1.9;
    const mk = (side: DoorSide, width: number): Door => {
      const a = alongOf(side);
      const mid = (a.lo + a.hi) / 2;
      const spread = Math.max(0, (a.hi - a.lo) / 2 - width / 2 - 1.2);
      return { side, at: mid + (rng.next() - 0.5) * spread * 0.6, width };
    };
    const opposite: Record<DoorSide, DoorSide> = { n: 's', s: 'n', e: 'w', w: 'e' };
    const apronOf = (d: Door): Rect => {
      const a = 1.6 + d.width / 2;
      return d.side === 'n' ? { x0: d.at - a, x1: d.at + a, z0: o.z0 - 3.4, z1: o.z0 } : d.side === 's' ? { x0: d.at - a, x1: d.at + a, z0: o.z1, z1: o.z1 + 3.4 } : d.side === 'w' ? { x0: o.x0 - 3.4, x1: o.x0, z0: d.at - a, z1: d.at + a } : { x0: o.x1, x1: o.x1 + 3.4, z0: d.at - a, z1: d.at + a };
    };
    let front = mk(o.face, doorWidth);
    if (!this.free(apronOf(front), 0.1)) {
      for (const side of [opposite[o.face], ...SIDES.filter((q) => q !== o.face && q !== opposite[o.face])]) {
        const alt = mk(side, doorWidth);
        if (this.free(apronOf(alt), 0.1)) {
          front = alt;
          break;
        }
      }
    }
    const doors: Door[] = [front];
    if (o.backDoor) {
      const back = mk(opposite[front.side], Math.min(doorWidth, 2.2));
      if (this.free(apronOf(back), 0.1)) doors.push(back);
    }
    const breaches: Door[] = [];
    if (o.damaged) {
      const count = 1 + rng.int(0, 2);
      for (let i = 0; i < count; i++) {
        const side = rng.pick(SIDES.filter((s) => s !== o.face));
        breaches.push(mk(side, 2.6 + rng.next() * 1.4));
      }
    }
    let partition: { axis: 'x' | 'z'; at: number; doorAt: number; doorWidth: number } | undefined;
    if (o.partition && w >= 11 && d >= 8) {
      const axis: 'x' | 'z' = w >= d ? 'x' : 'z';
      const lo = axis === 'x' ? o.x0 : o.z0;
      const hi = axis === 'x' ? o.x1 : o.z1;
      const olo = axis === 'x' ? o.z0 : o.x0;
      const ohi = axis === 'x' ? o.z1 : o.x1;
      // The partition meets two exterior walls; keep it clear of doorways/breaches on those walls.
      const meets = (side: DoorSide): boolean => (axis === 'x' ? side === 'n' || side === 's' : side === 'w' || side === 'e');
      const gapsOnEnds = [...doors, ...breaches].filter((g) => meets(g.side));
      for (let t = 0; t < 10 && !partition; t++) {
        const at = lo + (hi - lo) * (0.3 + rng.next() * 0.4);
        if (gapsOnEnds.every((g) => Math.abs(g.at - at) > g.width / 2 + 1.1)) {
          partition = { axis, at, doorAt: olo + (ohi - olo) * (0.35 + rng.next() * 0.3), doorWidth: 1.9 };
        }
      }
    }
    const floorY = this.y + 0.12;
    this.structures.push({
      kind: 'shell', id: this.nextId('s'), x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1,
      floorY, wallTop: this.y + WALL_H, thick: WALL_T, doors, partition, breaches: breaches.length ? breaches : undefined,
    });
    this.footprints.push({ x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1 });
    for (const d of doors) this.footprints.push(apronOf(d));
    const spec: BuildingSpec = {
      id: this.nextId('b'), style: o.style, x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1, baseY: this.y,
      height: Math.max(o.height, WALL_H + 0.4), roof: o.roof, enterable: true, doors: [...doors, ...breaches],
      palette: o.palette ?? rng.int(0, 4), windows: o.windows ?? true, damaged: Boolean(o.damaged),
    };
    this.buildings.push(spec);
    const n = o.loot ?? 1 + rng.int(0, 2);
    const kinds: LootKind[] = ['shelf', 'locker', 'floor', 'crate'];
    for (let i = 0; i < n; i++) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const px = o.x0 + WALL_T + 1 + rng.next() * Math.max(0.1, w - 2 * WALL_T - 2);
        const pz = o.z0 + WALL_T + 1 + rng.next() * Math.max(0.1, d - 2 * WALL_T - 2);
        if (partition && Math.abs((partition.axis === 'x' ? px : pz) - partition.at) < 1.3) continue;
        this.addLoot(rng.pick(kinds), px, floorY, pz, o.lootTier ?? this.tier);
        break;
      }
    }
    return spec;
  }

  /**
   * Solid building mass. When `access` is set and a clear strip exists, an exterior ramp climbs to a walkable
   * roof (the ramp runs alongside a wall; the player steps sideways onto the roof at its top).
   */
  mass(o: { x0: number; z0: number; x1: number; z1: number; height: number; style: ArchStyle; roof: BuildingSpec['roof']; access?: boolean; palette?: number; windows?: boolean }): BuildingSpec {
    const { rng } = this;
    const top = this.y + o.height;
    this.structures.push({ kind: 'block', id: this.nextId('m'), x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1, top });
    let ramp: BuildingSpec['ramp'];
    if (o.access && o.height <= 12) {
      const L = o.height / RAMP_SLOPE;
      const sides = SIDES.slice().sort(() => rng.next() - 0.5);
      for (const side of sides) {
        const flip = rng.chance(0.5);
        let r: Rect;
        let axis: 'x' | 'z';
        let dir: 1 | -1;
        if (side === 'w' || side === 'e') {
          axis = 'z';
          const xa = side === 'w' ? o.x0 - RAMP_WIDTH : o.x1;
          dir = flip ? -1 : 1;
          r = dir === 1 ? { x0: xa, x1: xa + RAMP_WIDTH, z0: o.z1 - 0.8 - L, z1: o.z1 - 0.8 } : { x0: xa, x1: xa + RAMP_WIDTH, z0: o.z0 + 0.8, z1: o.z0 + 0.8 + L };
        } else {
          axis = 'x';
          const za = side === 'n' ? o.z0 - RAMP_WIDTH : o.z1;
          dir = flip ? -1 : 1;
          r = dir === 1 ? { z0: za, z1: za + RAMP_WIDTH, x0: o.x1 - 0.8 - L, x1: o.x1 - 0.8 } : { z0: za, z1: za + RAMP_WIDTH, x0: o.x0 + 0.8, x1: o.x0 + 0.8 + L };
        }
        if (!this.rectInside(r, 4) || !this.free(r, 0.8)) continue;
        this.structures.push({ kind: 'ramp', id: this.nextId('r'), ...r, axis, dir, yLow: this.y, yHigh: top });
        this.footprints.push(r);
        ramp = { ...r, axis, dir };
        this.addLoot('roof', (o.x0 + o.x1) / 2 + (rng.next() - 0.5) * (o.x1 - o.x0) * 0.5, top, (o.z0 + o.z1) / 2 + (rng.next() - 0.5) * (o.z1 - o.z0) * 0.5, Math.min(3, this.tier + 1) as LootTier);
        break;
      }
    }
    this.footprints.push({ x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1 });
    const spec: BuildingSpec = {
      id: this.nextId('b'), style: o.style, x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1, baseY: this.y, height: o.height,
      roof: o.roof, enterable: false, doors: [], palette: o.palette ?? rng.int(0, 4), windows: o.windows ?? true, damaged: false, ramp,
    };
    this.buildings.push(spec);
    return spec;
  }

  /** A random point inside the pad that is clear of any footprint. */
  freePoint(rngOverride?: Rng): { x: number; z: number } {
    const rng = rngOverride ?? this.rng;
    for (let i = 0; i < 40; i++) {
      const a = rng.next() * Math.PI * 2;
      const r = Math.sqrt(rng.next()) * this.radius * 0.7;
      const x = this.cx + Math.cos(a) * r;
      const z = this.cz + Math.sin(a) * r;
      if (this.free({ x0: x, x1: x, z0: z, z1: z }, 2.5)) return { x, z };
    }
    return { x: this.cx, z: this.cz };
  }
}
