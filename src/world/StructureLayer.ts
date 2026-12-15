/**
 * Pure, render-free world structures: settlement pads, road corridors and walkable/solid structures
 * (building shells with doorways, solid blocks, ramps). Everything here is deterministic data with
 * cheap spatial-hash queries, so terrain collision never depends on what is currently rendered.
 */
import { lerp, smoothstep } from '@/core/math';

export type DoorSide = 'n' | 's' | 'e' | 'w';
export interface Door {
  readonly side: DoorSide;
  /** Coordinate of the door centre along the wall (x for n/s walls, z for e/w walls). */
  readonly at: number;
  readonly width: number;
}

interface StructureBase {
  readonly id: string;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}
/** Solid box whose top is walkable (rooftops, crates, cover, pier decks). */
export interface BlockStructure extends StructureBase {
  readonly kind: 'block';
  readonly top: number;
}
/** Hollow building: solid walls with doorway gaps, walkable floor, optional interior partition. */
export interface ShellStructure extends StructureBase {
  readonly kind: 'shell';
  readonly floorY: number;
  readonly wallTop: number;
  readonly thick: number;
  readonly doors: readonly Door[];
  readonly partition?: { readonly axis: 'x' | 'z'; readonly at: number; readonly doorAt: number; readonly doorWidth: number };
  /** Extra wall gaps (damaged walls of abandoned buildings). */
  readonly breaches?: readonly Door[];
}
/** Linear walkable ramp: height rises along `axis` from `yLow` (at the low edge) to `yHigh`. */
export interface RampStructure extends StructureBase {
  readonly kind: 'ramp';
  readonly axis: 'x' | 'z';
  /** +1: height increases with the coordinate; -1: decreases. */
  readonly dir: 1 | -1;
  readonly yLow: number;
  readonly yHigh: number;
}
export type Structure = BlockStructure | ShellStructure | RampStructure;

export interface SitePad {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly blend: number;
  readonly y: number;
  /** Optional ground tint (linear-ish 0..1 rgb) painted into the terrain vertex colours. */
  readonly tint?: readonly [number, number, number];
  readonly tintAlpha?: number;
}

export interface RoadSegment {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
  readonly halfWidth: number;
  readonly paved: boolean;
}

export interface PaintSample {
  r: number;
  g: number;
  b: number;
  /** 0 = leave the biome colour alone, 1 = fully replace it. */
  a: number;
}

const CELL = 32;
const cellKey = (ix: number, iz: number): number => (ix + 256) * 1024 + (iz + 256);

/** Raised deck height used by road crossings over water. */
export const ROAD_DECK_Y = 1.05;

export class StructureLayer {
  private readonly padGrid = new Map<number, SitePad[]>();
  private readonly structGrid = new Map<number, Structure[]>();
  private readonly roadGrid = new Map<number, RoadSegment[]>();
  private readonly byId = new Map<string, Structure>();
  padCount = 0;
  structureCount = 0;
  roadSegmentCount = 0;

  private static insertRect<T>(grid: Map<number, T[]>, item: T, x0: number, z0: number, x1: number, z1: number): void {
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++) {
      for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) {
        const k = cellKey(ix, iz);
        const list = grid.get(k);
        if (list) list.push(item);
        else grid.set(k, [item]);
      }
    }
  }

  addPad(pad: SitePad): void {
    const r = pad.radius + pad.blend;
    StructureLayer.insertRect(this.padGrid, pad, pad.x - r, pad.z - r, pad.x + r, pad.z + r);
    this.padCount++;
  }
  addStructure(s: Structure): void {
    StructureLayer.insertRect(this.structGrid, s, s.x0, s.z0, s.x1, s.z1);
    this.byId.set(s.id, s);
    this.structureCount++;
  }
  addRoadSegment(seg: RoadSegment): void {
    const m = seg.halfWidth + 3;
    StructureLayer.insertRect(this.roadGrid, seg, Math.min(seg.ax, seg.bx) - m, Math.min(seg.az, seg.bz) - m, Math.max(seg.ax, seg.bx) + m, Math.max(seg.az, seg.bz) + m);
    this.roadSegmentCount++;
  }
  getStructure(id: string): Structure | undefined {
    return this.byId.get(id);
  }

  /** Blend terrain toward the nearest settlement pad (smooth flattening for building sites). */
  applyPads(x: number, z: number, h: number): number {
    const list = this.padGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return h;
    for (const p of list) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d >= p.radius + p.blend) continue;
      h = lerp(h, p.y, 1 - smoothstep(p.radius, p.radius + p.blend, d));
    }
    return h;
  }

  /** Distance to the nearest road centre line and that road's half width (Infinity when none near). */
  roadAt(x: number, z: number): { distance: number; halfWidth: number } {
    const list = this.roadGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    let best = Infinity;
    let hw = 0;
    if (!list) return { distance: best, halfWidth: hw };
    for (const s of list) {
      const dx = s.bx - s.ax;
      const dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2)) : 0;
      const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) - s.halfWidth;
      if (d < best) {
        best = d;
        hw = s.halfWidth;
      }
    }
    return { distance: Math.max(0, best), halfWidth: hw };
  }

  /** Paint (settlement ground + roads) to blend into terrain vertex colours. Fills and returns `out`. */
  paintAt(x: number, z: number, out: PaintSample): PaintSample {
    let padA = 0;
    let pr = 0;
    let pg = 0;
    let pb = 0;
    const plist = this.padGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (plist) {
      for (const p of plist) {
        if (!p.tint) continue;
        const d = Math.hypot(x - p.x, z - p.z);
        const a = (1 - smoothstep(p.radius * 0.8, p.radius + p.blend * 0.6, d)) * (p.tintAlpha ?? 0.6);
        if (a > padA) {
          padA = a;
          pr = p.tint[0];
          pg = p.tint[1];
          pb = p.tint[2];
        }
      }
    }
    let roadM = 0;
    let rr = 0.46;
    let rg = 0.38;
    let rb = 0.27;
    const rlist = this.roadGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (rlist) {
      let best = Infinity;
      for (const s of rlist) {
        const dx = s.bx - s.ax;
        const dz = s.bz - s.az;
        const len2 = dx * dx + dz * dz;
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2)) : 0;
        const d = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) - s.halfWidth;
        if (d < best) {
          best = d;
          if (s.paved) {
            rr = 0.23;
            rg = 0.24;
            rb = 0.26;
          } else {
            rr = 0.46;
            rg = 0.38;
            rb = 0.27;
          }
        }
      }
      roadM = best >= 1.4 ? 0 : 1 - smoothstep(0, 1.4, Math.max(0, best));
    }
    const a = 1 - (1 - padA) * (1 - roadM);
    out.a = a;
    if (a > 0) {
      out.r = (pr * padA * (1 - roadM) + rr * roadM) / a;
      out.g = (pg * padA * (1 - roadM) + rg * roadM) / a;
      out.b = (pb * padA * (1 - roadM) + rb * roadM) / a;
    }
    return out;
  }

  /** 0..1 road paint mask (1 on the carriageway, fading over 1.6 m). */
  roadMask(x: number, z: number): number {
    const r = this.roadAt(x, z);
    return r.distance >= 1.6 ? 0 : 1 - smoothstep(0, 1.6, r.distance);
  }

  /** Raises water crossings to a bridge/causeway deck; leaves dry ground untouched. */
  applyRoads(x: number, z: number, h: number): number {
    if (h >= ROAD_DECK_Y) return h;
    const r = this.roadAt(x, z);
    if (r.distance >= 2.2) return h;
    return lerp(h, ROAD_DECK_Y, 1 - smoothstep(0, 2.2, r.distance));
  }

  /** Walkable surface height of structures at (x, z), or null when no structure covers the point. */
  structureHeightAt(x: number, z: number): number | null {
    const list = this.structGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return null;
    let best: number | null = null;
    for (const s of list) {
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
      const h = surfaceOf(s, x, z);
      if (h !== null && (best === null || h > best)) best = h;
    }
    return best;
  }

  /** True when a point lies within `margin` of any structure footprint (used to clear vegetation). */
  coversFootprint(x: number, z: number, margin = 0): boolean {
    const list = this.structGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const s of list) if (x >= s.x0 - margin && x <= s.x1 + margin && z >= s.z0 - margin && z <= s.z1 + margin) return true;
    return false;
  }

  /** The shell a point is inside (interior or wall), for roof hiding and "inside building" checks. */
  shellAt(x: number, z: number): ShellStructure | null {
    const list = this.structGrid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return null;
    for (const s of list) if (s.kind === 'shell' && x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1) return s;
    return null;
  }
}

function inGap(doors: readonly Door[] | undefined, side: DoorSide, along: number): boolean {
  if (!doors) return false;
  for (const d of doors) if (d.side === side && Math.abs(along - d.at) < d.width / 2) return true;
  return false;
}

function surfaceOf(s: Structure, x: number, z: number): number | null {
  switch (s.kind) {
    case 'block':
      return s.top;
    case 'ramp': {
      const len = s.axis === 'x' ? s.x1 - s.x0 : s.z1 - s.z0;
      const pos = s.axis === 'x' ? x - s.x0 : z - s.z0;
      const t = Math.max(0, Math.min(1, len > 0 ? pos / len : 0));
      return s.dir === 1 ? lerp(s.yLow, s.yHigh, t) : lerp(s.yHigh, s.yLow, t);
    }
    case 'shell': {
      const edges: Array<[DoorSide, number, number]> = [
        ['w', x - s.x0, z],
        ['e', s.x1 - x, z],
        ['n', z - s.z0, x],
        ['s', s.z1 - z, x],
      ];
      for (const [side, dist, along] of edges) {
        if (dist < s.thick && !inGap(s.doors, side, along) && !inGap(s.breaches, side, along)) return s.wallTop;
      }
      const p = s.partition;
      if (p) {
        const c = p.axis === 'x' ? x : z;
        const along = p.axis === 'x' ? z : x;
        if (Math.abs(c - p.at) < s.thick * 0.5 && Math.abs(along - p.doorAt) >= p.doorWidth / 2) return s.wallTop;
      }
      return s.floorY;
    }
  }
}
