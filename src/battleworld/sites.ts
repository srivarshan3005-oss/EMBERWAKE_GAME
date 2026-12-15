import type { DoorSide } from '@/world/StructureLayer';
import { WALL_H, type Rect, type SiteBuilder } from './SiteBuilder';
import type { ArchStyle, LootTier } from './types';

const CAR_COLORS = [0x8f2a2a, 0x2b4f7a, 0xc7c2b3, 0x3a3f45, 0x5a7a4a, 0xb08a2a];
const CRATE = 0x8a6a3c;

const opposite: Record<DoorSide, DoorSide> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** Cardinal side of `r` that faces point (px, pz). */
function faceToward(r: Rect, px: number, pz: number): DoorSide {
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const dx = px - cx;
  const dz = pz - cz;
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? 'e' : 'w';
  return dz > 0 ? 's' : 'n';
}

interface GridOpts {
  spacing: number;
  half: number;
  style: ArchStyle;
  mix: { tower: number; mid: number; shell: number };
  streetHalf: number;
  paved: boolean;
  shellHeight: [number, number];
  roof: 'flat' | 'gable' | 'parapet';
  damaged?: boolean;
  skipChance?: number;
  towerHeight?: [number, number];
  lamps?: boolean;
  cars?: number;
}

/** Street-grid district: city, town and abandoned quarter share this generator. */
export function gridDistrict(b: SiteBuilder, o: GridOpts): void {
  const { rng } = b;
  const S = o.spacing;
  const reach = b.radius * 0.96;
  for (let i = -o.half; i <= o.half; i++) {
    const off = i * S;
    if (Math.abs(off) < reach - 14) {
      const dz = Math.sqrt(reach * reach - off * off);
      b.street([{ x: b.cx + off, z: b.cz - dz }, { x: b.cx + off, z: b.cz + dz }], o.streetHalf, o.paved);
      b.street([{ x: b.cx - dz, z: b.cz + off }, { x: b.cx + dz, z: b.cz + off }], o.streetHalf, o.paved);
      if (i === 0) {
        b.gates.push({ x: b.cx, z: b.cz - dz }, { x: b.cx, z: b.cz + dz }, { x: b.cx - dz, z: b.cz }, { x: b.cx + dz, z: b.cz });
      }
    }
  }
  const c = o.streetHalf + 2.3;
  for (let i = -o.half; i < o.half; i++) {
    for (let j = -o.half; j < o.half; j++) {
      const blk: Rect = { x0: b.cx + i * S + c, x1: b.cx + (i + 1) * S - c, z0: b.cz + j * S + c, z1: b.cz + (j + 1) * S - c };
      const mx = (blk.x0 + blk.x1) / 2;
      const mz = (blk.z0 + blk.z1) / 2;
      const dist = Math.hypot(mx - b.cx, mz - b.cz);
      if (dist > b.radius - 16) continue;
      if (rng.chance(o.skipChance ?? 0.08)) {
        b.cover('crate', mx + (rng.next() - 0.5) * 8, mz + (rng.next() - 0.5) * 8, 1.2, 1.0, 1.2, CRATE, rng.chance(0.5) ? b.tier : undefined);
        continue;
      }
      const roll = rng.next() * (o.mix.tower + o.mix.mid + o.mix.shell);
      fillBlock(b, blk, dist, roll, o);
    }
  }
  if (o.cars) {
    for (let k = 0; k < o.cars; k++) {
      const vertical = rng.chance(0.5);
      const line = Math.round((rng.next() * 2 - 1) * o.half) * S;
      const along = (rng.next() * 2 - 1) * (b.radius * 0.8);
      const lane = (rng.chance(0.5) ? 1 : -1) * (o.streetHalf * 0.5);
      const x = vertical ? b.cx + line + lane : b.cx + along;
      const z = vertical ? b.cz + along : b.cz + line + lane;
      if (!b.insideCircle(x, z, 8)) continue;
      if (!b.free({ x0: x - 1, x1: x + 1, z0: z - 1, z1: z + 1 }, 0.5)) continue;
      b.cover('wreck', x, z, 4.4, 1.45, 1.9, rng.pick(CAR_COLORS), undefined, vertical);
    }
  }
  if (o.lamps !== false) {
    for (let i = -o.half; i <= o.half; i++) {
      for (let t = -reach + 12; t < reach - 6; t += 24) {
        const px = b.cx + i * S + o.streetHalf + 1.1;
        const pz = b.cz + t;
        if (b.insideCircle(px, pz, 6) && b.free({ x0: px, x1: px, z0: pz, z1: pz }, 0.4)) b.lamp(px, pz);
      }
    }
  }
}

function fillBlock(b: SiteBuilder, blk: Rect, dist: number, roll: number, o: GridOpts): void {
  const { rng } = b;
  const w = blk.x1 - blk.x0;
  const d = blk.z1 - blk.z0;
  const mx = (blk.x0 + blk.x1) / 2;
  const mz = (blk.z0 + blk.z1) / 2;
  const jitter = (n: number): number => (rng.next() - 0.5) * n;
  const centerBias = Math.max(0, 1 - dist / (b.radius * 0.7));
  if (roll < o.mix.tower && (o.towerHeight !== undefined) && centerBias > 0.15) {
    const fw = w * (0.62 + rng.next() * 0.2);
    const fd = d * (0.62 + rng.next() * 0.2);
    const [lo, hi] = o.towerHeight;
    b.mass({ x0: mx - fw / 2, x1: mx + fw / 2, z0: mz - fd / 2, z1: mz + fd / 2, height: lo + (hi - lo) * Math.min(1, centerBias + rng.next() * 0.4), style: o.style, roof: 'parapet' });
    return;
  }
  if (roll < o.mix.tower + o.mix.mid) {
    const fw = w * (0.5 + rng.next() * 0.2);
    const fd = d * (0.5 + rng.next() * 0.2);
    const r: Rect = { x0: mx - fw / 2 + jitter(3), x1: mx + fw / 2 + jitter(3), z0: mz - fd / 2 + jitter(3), z1: mz + fd / 2 + jitter(3) };
    b.mass({ ...r, height: 6.6 + rng.next() * 4.6, style: o.style, roof: 'parapet', access: true });
    return;
  }
  const split = w >= 22 && d >= 22 && rng.chance(0.5);
  const parts: Rect[] = split
    ? [{ x0: blk.x0 + 1, x1: mx - 2.7, z0: blk.z0 + 1, z1: blk.z1 - 1 }, { x0: mx + 2.7, x1: blk.x1 - 1, z0: blk.z0 + 1, z1: blk.z1 - 1 }]
    : [{ x0: blk.x0 + 0.5 + rng.next() * 2, x1: blk.x1 - 0.5 - rng.next() * 2, z0: blk.z0 + 0.5 + rng.next() * 2, z1: blk.z1 - 0.5 - rng.next() * 2 }];
  for (const r of parts) {
    const face = faceToward(r, b.cx, b.cz) === 'n' && rng.chance(0.5) ? rng.pick<DoorSide>(['n', 's', 'e', 'w']) : faceToward(r, mx + jitter(40), mz + jitter(40));
    const roofType = o.roof;
    b.shell({
      ...r, face: rng.pick([face, face, opposite[face]]), style: o.style,
      height: o.shellHeight[0] + rng.next() * (o.shellHeight[1] - o.shellHeight[0]),
      roof: roofType, backDoor: rng.chance(0.45), partition: rng.chance(0.6), damaged: o.damaged, doorWidth: o.style === 'modern' ? 2.6 : 1.9,
      loot: 1 + rng.int(0, 3), windows: true,
    });
  }
  if (rng.chance(0.35)) {
    const px = blk.x0 + rng.next() * w;
    const pz = blk.z0 + rng.next() * d;
    if (b.free({ x0: px - 0.7, x1: px + 0.7, z0: pz - 0.7, z1: pz + 0.7 }, 0.6)) b.cover('crate', px, pz, 1.2, 0.95, 1.2, CRATE, rng.chance(0.35) ? b.tier : undefined);
  }
}

export function buildCity(b: SiteBuilder): void {
  gridDistrict(b, {
    spacing: 36, half: 2, style: 'modern', mix: { tower: 3.2, mid: 3, shell: 4 }, streetHalf: 3.4, paved: true,
    shellHeight: [6.8, 13.6], roof: 'parapet', towerHeight: [20, 46], cars: 14, skipChance: 0.05,
  });
}

export function buildTown(b: SiteBuilder): void {
  gridDistrict(b, {
    spacing: 30, half: 2, style: 'residential', mix: { tower: 0, mid: 1, shell: 7 }, streetHalf: 2.8, paved: true,
    shellHeight: [5.6, 8.2], roof: 'gable', cars: 6, skipChance: 0.12,
  });
}

export function buildAbandoned(b: SiteBuilder): void {
  gridDistrict(b, {
    spacing: 30, half: 2, style: 'abandoned', mix: { tower: 1.2, mid: 1.4, shell: 5 }, streetHalf: 3, paved: true,
    shellHeight: [4.4, 9.4], roof: 'flat', towerHeight: [14, 26], damaged: true, cars: 12, skipChance: 0.25, lamps: false,
  });
  for (let i = 0; i < 12; i++) {
    const p = b.freePoint();
    b.cover('crate', p.x, p.z, 2.6, 1.3, 2.0, 0x6b665c, i % 4 === 0 ? b.tier : undefined);
  }
}

export function buildVillage(b: SiteBuilder, desert: boolean): void {
  const { rng } = b;
  const reach = b.radius * 0.94;
  b.street([{ x: b.cx - reach, z: b.cz }, { x: b.cx + reach, z: b.cz }], 2.1, false);
  b.gates.push({ x: b.cx - reach, z: b.cz }, { x: b.cx + reach, z: b.cz });
  const count = 7 + rng.int(0, 3);
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const along = -reach * 0.78 + (i >> 1) * ((reach * 1.56) / Math.max(1, (count >> 1) - 1 + 1)) + rng.next() * 3;
    const w = 7 + rng.next() * 4;
    const d = 6 + rng.next() * 3.5;
    const gap = 5.5 + rng.next() * 2;
    const r: Rect = side < 0 ? { x0: b.cx + along, x1: b.cx + along + w, z0: b.cz - gap - d, z1: b.cz - gap } : { x0: b.cx + along, x1: b.cx + along + w, z0: b.cz + gap, z1: b.cz + gap + d };
    if (!b.rectInside(r, 3) || !b.free(r, 2.2)) continue;
    b.shell({ ...r, face: side < 0 ? 's' : 'n', style: 'rural', height: desert ? 4.4 : 5.8, roof: desert ? 'flat' : 'gable', partition: rng.chance(0.5), loot: 1 + rng.int(0, 2), palette: desert ? 2 : rng.int(0, 4) });
  }
  // Well, market stalls and hay.
  b.prop({ kind: 'stone', x: b.cx, y: b.y, z: b.cz - 9, sx: 1.6, sy: 1.1, sz: 1.6, rot: 0, color: 0x7a7a74 });
  for (let i = 0; i < 6; i++) {
    const p = b.freePoint();
    b.cover('crate', p.x, p.z, 1.3, 1.0, 1.3, CRATE, i % 3 === 0 ? b.tier : undefined);
  }
}

export function buildFarm(b: SiteBuilder): void {
  const { rng } = b;
  b.shell({ x0: b.cx - 22, x1: b.cx - 11, z0: b.cz - 8, z1: b.cz + 1, face: 'e', style: 'rural', height: 6.2, roof: 'gable', partition: true, loot: 2 });
  b.shell({ x0: b.cx - 6, x1: b.cx + 14, z0: b.cz - 8, z1: b.cz + 4, face: 'w', style: 'rural', height: 8.4, roof: 'gable', doorWidth: 4.2, loot: 2, backDoor: true, windows: false });
  for (let i = 0; i < 2; i++) b.mass({ x0: b.cx + 18 + i * 6, x1: b.cx + 22 + i * 6, z0: b.cz - 7, z1: b.cz - 3, height: 12.5, style: 'rural', roof: 'parapet', windows: false });
  b.street([{ x: b.cx - b.radius * 0.94, z: b.cz + 8 }, { x: b.cx + b.radius * 0.94, z: b.cz + 8 }], 2, false);
  b.gates.push({ x: b.cx - b.radius * 0.94, z: b.cz + 8 }, { x: b.cx + b.radius * 0.94, z: b.cz + 8 });
  for (let i = 0; i < 6; i++) {
    const col = i % 2 === 0 ? 0xb99b4b : 0x5f8a3a;
    const fx = b.cx - 24 + (i % 3) * 25;
    const fz = b.cz + 18 + Math.floor(i / 3) * 22;
    if (Math.hypot(fx - b.cx, fz - b.cz) < b.radius - 12) b.prop({ kind: 'field', x: fx, y: b.y, z: fz, sx: 22, sy: 0.06, sz: 17, rot: 0, color: col });
  }
  for (let i = 0; i < 5; i++) {
    const p = b.freePoint();
    b.cover('crate', p.x, p.z, 1.4, 1.0, 1.4, 0xb59b57, i % 2 === 0 ? b.tier : undefined);
  }
  if (rng.chance(0.6)) b.cover('wreck', b.cx + 4, b.cz + 14, 3.6, 1.8, 2.0, 0x4d7d3a);
}

export function buildIndustrial(b: SiteBuilder): void {
  const { rng } = b;
  const reach = b.radius * 0.94;
  b.street([{ x: b.cx - reach, z: b.cz }, { x: b.cx + reach, z: b.cz }], 3.6, true);
  b.street([{ x: b.cx, z: b.cz - reach }, { x: b.cx, z: b.cz + reach }], 3.6, true);
  b.gates.push({ x: b.cx - reach, z: b.cz }, { x: b.cx + reach, z: b.cz }, { x: b.cx, z: b.cz - reach }, { x: b.cx, z: b.cz + reach });
  const slots: Rect[] = [
    { x0: b.cx - 58, x1: b.cx - 22, z0: b.cz - 34, z1: b.cz - 16 }, { x0: b.cx + 22, x1: b.cx + 58, z0: b.cz - 36, z1: b.cz - 18 },
    { x0: b.cx - 56, x1: b.cx - 20, z0: b.cz + 18, z1: b.cz + 36 }, { x0: b.cx + 20, x1: b.cx + 46, z0: b.cz + 20, z1: b.cz + 34 },
  ];
  for (const r of slots) {
    if (!b.rectInside(r, 2) || !b.free(r, 1)) continue;
    const south = r.z0 > b.cz;
    b.shell({ ...r, face: south ? 'n' : 's', style: 'industrial', height: 9 + rng.next() * 4, roof: 'flat', doorWidth: 5.4, backDoor: true, partition: false, loot: 3, windows: false });
  }
  for (let i = 0; i < 3; i++) {
    const x = b.cx - 12 + i * 9;
    const z = b.cz - 56;
    if (b.insideCircle(x, z, 8)) b.cover('tank', x, z, 6.4, 9, 6.4, 0xc9c4b4);
  }
  if (b.insideCircle(b.cx + 40, b.cz + 52, 6)) b.mass({ x0: b.cx + 38.5, x1: b.cx + 41.5, z0: b.cz + 50.5, z1: b.cz + 53.5, height: 36, style: 'industrial', roof: 'none', windows: false });
  for (let i = 0; i < 9; i++) {
    const p = b.freePoint();
    b.cover('container', p.x, p.z, 6.1, 2.6, 2.5, rng.pick([0x9a3b2f, 0x2f5f8a, 0x4d7a4a, 0xb07a2a]), i % 3 === 0 ? b.tier : undefined, rng.chance(0.5));
  }
  b.prop({ kind: 'crane', x: b.cx + 4, y: b.y, z: b.cz + 28, sx: 4, sy: 20, sz: 4, rot: 0, color: 0xc2a02a });
}

export function buildResearch(b: SiteBuilder): void {
  const { rng } = b;
  const R = Math.min(44, b.radius * 0.66);
  const wall = (x0: number, z0: number, x1: number, z1: number): void => {
    b.structures.push({ kind: 'block', id: b.nextId('f'), x0, z0, x1, z1, top: b.y + 2.4 });
    b.props.push({ kind: 'barrier', x: (x0 + x1) / 2, y: b.y, z: (z0 + z1) / 2, sx: x1 - x0, sy: 2.4, sz: z1 - z0, rot: 0, color: 0x9aa0a6 });
  };
  const gate = 3.2;
  wall(b.cx - R, b.cz - R, b.cx - gate, b.cz - R + 0.8);
  wall(b.cx + gate, b.cz - R, b.cx + R, b.cz - R + 0.8);
  wall(b.cx - R, b.cz + R - 0.8, b.cx - gate, b.cz + R);
  wall(b.cx + gate, b.cz + R - 0.8, b.cx + R, b.cz + R);
  wall(b.cx - R, b.cz - R, b.cx - R + 0.8, b.cz + R);
  wall(b.cx + R - 0.8, b.cz - R, b.cx + R, b.cz + R);
  b.street([{ x: b.cx, z: b.cz - b.radius * 0.94 }, { x: b.cx, z: b.cz + b.radius * 0.94 }], 3, true);
  b.gates.push({ x: b.cx, z: b.cz - b.radius * 0.94 }, { x: b.cx, z: b.cz + b.radius * 0.94 });
  b.shell({ x0: b.cx - 16, x1: b.cx + 16, z0: b.cz - 10, z1: b.cz + 8, face: 's', style: 'research', height: 7.6, roof: 'flat', doorWidth: 3.2, partition: true, loot: 4, lootTier: 3, backDoor: true });
  b.shell({ x0: b.cx - 36, x1: b.cx - 22, z0: b.cz - 8, z1: b.cz + 4, face: 'e', style: 'research', height: 5.6, roof: 'flat', loot: 2, lootTier: 3 });
  b.shell({ x0: b.cx + 22, x1: b.cx + 36, z0: b.cz - 8, z1: b.cz + 4, face: 'w', style: 'research', height: 5.6, roof: 'flat', loot: 2, lootTier: 3 });
  b.mass({ x0: b.cx - 4, x1: b.cx + 4, z0: b.cz + 18, z1: b.cz + 26, height: 7.2, style: 'research', roof: 'parapet', access: true });
  b.mass({ x0: b.cx + 20, x1: b.cx + 25, z0: b.cz + 18, z1: b.cz + 23, height: 22, style: 'research', roof: 'none', windows: false });
  b.prop({ kind: 'tower', x: b.cx + 22.5, y: b.y + 22, z: b.cz + 20.5, sx: 7, sy: 3, sz: 7, rot: 0, color: 0xdfe4e8 });
  for (let i = 0; i < 7; i++) {
    const p = { x: b.cx + (rng.next() - 0.5) * R * 1.6, z: b.cz + (rng.next() - 0.5) * R * 1.6 };
    if (b.free({ x0: p.x, x1: p.x, z0: p.z, z1: p.z }, 3)) b.cover('crate', p.x, p.z, 1.4, 1.1, 1.4, 0x5c6b73, i % 2 === 0 ? 3 : undefined);
  }
}

export function buildAirport(b: SiteBuilder): void {
  const { rng } = b;
  b.prop({ kind: 'runway', x: b.cx, y: b.y, z: b.cz + 34, sx: 236, sy: 0.07, sz: 26, rot: 0, color: 0x2b2d30 });
  b.street([{ x: b.cx - b.radius * 0.94, z: b.cz - 22 }, { x: b.cx + b.radius * 0.94, z: b.cz - 22 }], 3, true);
  b.gates.push({ x: b.cx - b.radius * 0.94, z: b.cz - 22 }, { x: b.cx + b.radius * 0.94, z: b.cz - 22 });
  b.shell({ x0: b.cx - 34, x1: b.cx + 12, z0: b.cz - 56, z1: b.cz - 40, face: 's', style: 'airport', height: 9.5, roof: 'flat', doorWidth: 4.4, backDoor: true, partition: true, loot: 4, lootTier: 2 });
  b.mass({ x0: b.cx + 18, x1: b.cx + 24, z0: b.cz - 54, z1: b.cz - 48, height: 26, style: 'airport', roof: 'none', windows: false });
  b.prop({ kind: 'tower', x: b.cx + 21, y: b.y + 26, z: b.cz - 51, sx: 9, sy: 4, sz: 9, rot: 0, color: 0x9fc3d6, emissive: true });
  for (let i = 0; i < 2; i++) {
    const x0 = b.cx - 60 + i * 56;
    b.shell({ x0, x1: x0 + 30, z0: b.cz - 8, z1: b.cz + 12, face: 's', style: 'industrial', height: 10, roof: 'flat', doorWidth: 12, partition: false, loot: 3, windows: false });
  }
  for (let i = 0; i < 4; i++) {
    const x = b.cx - 80 + i * 44;
    b.cover('wreck', x, b.cz + 62, 11, 2.6, 2.6, rng.pick([0xe7e9ea, 0x4e7aa8, 0xb8c0c4]), i === 1 ? 3 : undefined);
  }
  for (let i = 0; i < 2; i++) b.cover('tank', b.cx + 56 + i * 9, b.cz - 40, 6, 6, 6, 0xd7d3c7);
  for (let i = 0; i < 6; i++) {
    const p = b.freePoint();
    if (Math.abs(p.z - (b.cz + 34)) > 16) b.cover('crate', p.x, p.z, 1.3, 1.0, 1.3, CRATE, i % 3 === 0 ? 2 : undefined);
  }
}

export function buildHarbor(b: SiteBuilder, water: { dx: number; dz: number }): void {
  const { rng } = b;
  const alongX = water.dx !== 0;
  const sign = alongX ? water.dx : water.dz;
  const deckTop = b.y + 0.12;
  for (let k = -1; k <= 1; k += 2) {
    const off = k * 15;
    const start = sign * b.radius * 0.3;
    const end = sign * (b.radius * 0.3 + 84);
    const lo = Math.min(start, end);
    const hi = Math.max(start, end);
    const x0 = alongX ? b.cx + lo : b.cx + off - 4;
    const x1 = alongX ? b.cx + hi : b.cx + off + 4;
    const z0 = alongX ? b.cz + off - 4 : b.cz + lo;
    const z1 = alongX ? b.cz + off + 4 : b.cz + hi;
    b.structures.push({ kind: 'block', id: b.nextId('p'), x0, z0, x1, z1, top: deckTop });
    b.props.push({ kind: 'pier', x: (x0 + x1) / 2, y: b.y, z: (z0 + z1) / 2, sx: x1 - x0, sy: 0.12, sz: z1 - z0, rot: 0, color: 0x7a6a52 });
    b.addLoot('crate', alongX ? b.cx + (lo + hi) / 2 + 20 : b.cx + off, deckTop, alongX ? b.cz + off : b.cz + (lo + hi) / 2 + 20, 2);
  }
  const back = -sign;
  const faceTowardWater: DoorSide = alongX ? (water.dx > 0 ? 'e' : 'w') : water.dz > 0 ? 's' : 'n';
  for (let i = 0; i < 3; i++) {
    const t = -34 + i * 34;
    const r: Rect = alongX
      ? { x0: b.cx + back * 40 - 8, x1: b.cx + back * 40 + 8, z0: b.cz + t - 7, z1: b.cz + t + 7 }
      : { x0: b.cx + t - 7, x1: b.cx + t + 7, z0: b.cz + back * 40 - 8, z1: b.cz + back * 40 + 8 };
    b.shell({ ...r, face: faceTowardWater, style: 'harbor', height: 8.5, roof: 'flat', doorWidth: 4.6, backDoor: true, partition: false, loot: 3, windows: false });
  }
  b.street(alongX ? [{ x: b.cx - b.radius * 0.94, z: b.cz }, { x: b.cx + b.radius * 0.94, z: b.cz }] : [{ x: b.cx, z: b.cz - b.radius * 0.94 }, { x: b.cx, z: b.cz + b.radius * 0.94 }], 3, true);
  b.gates.push(alongX ? { x: b.cx - sign * b.radius * 0.94, z: b.cz } : { x: b.cx, z: b.cz - sign * b.radius * 0.94 });
  for (let i = 0; i < 7; i++) {
    const p = b.freePoint();
    b.cover('container', p.x, p.z, 6.1, 2.6, 2.5, rng.pick([0x9a3b2f, 0x2f5f8a, 0x4d7a4a, 0xb07a2a]), i % 3 === 0 ? 2 : undefined, rng.chance(0.5));
  }
  b.prop({ kind: 'crane', x: b.cx + (alongX ? sign * 22 : 20), y: b.y, z: b.cz + (alongX ? 24 : sign * 22), sx: 4, sy: 22, sz: 4, rot: 0, color: 0xc2a02a });
}

export function buildLighthouse(b: SiteBuilder): void {
  b.mass({ x0: b.cx - 3.5, x1: b.cx + 3.5, z0: b.cz - 3.5, z1: b.cz + 3.5, height: 30, style: 'ruin', roof: 'none', windows: false, palette: 1 });
  b.prop({ kind: 'tower', x: b.cx, y: b.y + 30, z: b.cz, sx: 5, sy: 3.2, sz: 5, rot: 0, color: 0xfff3b0, emissive: true });
  b.shell({ x0: b.cx + 8, x1: b.cx + 16, z0: b.cz - 3, z1: b.cz + 3.5, face: 'w', style: 'rural', height: 5.4, roof: 'gable', loot: 2, partition: false });
  b.cover('crate', b.cx - 6, b.cz + 4, 1.3, 1.0, 1.3, CRATE, 2);
}

export function buildRadioTower(b: SiteBuilder): void {
  b.mass({ x0: b.cx - 1.6, x1: b.cx + 1.6, z0: b.cz - 1.6, z1: b.cz + 1.6, height: 44, style: 'industrial', roof: 'none', windows: false });
  b.prop({ kind: 'tower', x: b.cx, y: b.y + 44, z: b.cz, sx: 3, sy: 3, sz: 3, rot: 0, color: 0xcc3333, emissive: true });
  b.shell({ x0: b.cx + 6, x1: b.cx + 13, z0: b.cz - 3, z1: b.cz + 2.5, face: 'w', style: 'industrial', height: 4.4, roof: 'flat', loot: 2, partition: false, windows: false });
  b.cover('crate', b.cx - 6, b.cz + 4, 1.3, 1.0, 1.3, CRATE, 3);
}

export function buildMonolith(b: SiteBuilder): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = b.cx + Math.cos(a) * 10;
    const z = b.cz + Math.sin(a) * 10;
    b.structures.push({ kind: 'block', id: b.nextId('st'), x0: x - 0.9, x1: x + 0.9, z0: z - 0.9, z1: z + 0.9, top: b.y + 6.2 });
    b.footprints.push({ x0: x - 0.9, x1: x + 0.9, z0: z - 0.9, z1: z + 0.9 });
    b.props.push({ kind: 'stone', x, y: b.y, z, sx: 1.8, sy: 6.2, sz: 1.8, rot: a, color: 0x8d8a80 });
  }
  b.structures.push({ kind: 'block', id: b.nextId('alt'), x0: b.cx - 1.6, x1: b.cx + 1.6, z0: b.cz - 1.6, z1: b.cz + 1.6, top: b.y + 1.1 });
  b.footprints.push({ x0: b.cx - 1.6, x1: b.cx + 1.6, z0: b.cz - 1.6, z1: b.cz + 1.6 });
  b.props.push({ kind: 'stone', x: b.cx, y: b.y, z: b.cz, sx: 3.2, sy: 1.1, sz: 3.2, rot: 0, color: 0xb9b3a3 });
  b.addLoot('hidden', b.cx, b.y + 1.1, b.cz, 3);
}

export function buildStadium(b: SiteBuilder): void {
  b.prop({ kind: 'field', x: b.cx, y: b.y, z: b.cz, sx: 62, sy: 0.06, sz: 38, rot: 0, color: 0x5c8f3e });
  const stand = (x0: number, z0: number, x1: number, z1: number, axis: 'x' | 'z', dir: 1 | -1): void => {
    b.structures.push({ kind: 'ramp', id: b.nextId('bl'), x0, z0, x1, z1, axis, dir, yLow: b.y, yHigh: b.y + 7 });
    b.footprints.push({ x0, z0, x1, z1 });
    b.props.push({ kind: 'wedge', x: (x0 + x1) / 2, y: b.y, z: (z0 + z1) / 2, sx: x1 - x0, sy: 7, sz: z1 - z0, rot: axis === 'z' ? (dir === 1 ? 0 : Math.PI) : dir === 1 ? Math.PI / 2 : -Math.PI / 2, color: 0x9a9890 });
  };
  stand(b.cx - 36, b.cz - 36, b.cx + 36, b.cz - 22, 'z', -1);
  stand(b.cx - 36, b.cz + 22, b.cx + 36, b.cz + 36, 'z', 1);
  b.addLoot('roof', b.cx - 20, b.y + 6.9, b.cz - 24, 2);
  b.addLoot('roof', b.cx + 20, b.y + 6.9, b.cz + 34, 2);
  b.shell({ x0: b.cx - 44, x1: b.cx - 36, z0: b.cz - 5, z1: b.cz + 5, face: 'e', style: 'modern', height: 4.6, roof: 'flat', loot: 2, partition: false });
  b.shell({ x0: b.cx + 36, x1: b.cx + 44, z0: b.cz - 5, z1: b.cz + 5, face: 'w', style: 'modern', height: 4.6, roof: 'flat', loot: 2, partition: false });
}

export function buildCrashSite(b: SiteBuilder): void {
  b.shell({ x0: b.cx - 16, x1: b.cx + 16, z0: b.cz - 2.4, z1: b.cz + 2.4, face: 'w', style: 'ruin', height: 5, roof: 'flat', doorWidth: 2.2, backDoor: true, partition: false, damaged: true, loot: 4, lootTier: 3, windows: false, palette: 2 });
  b.prop({ kind: 'wreck', x: b.cx + 4, y: b.y, z: b.cz - 15, sx: 22, sy: 0.7, sz: 6, rot: 0.3, color: 0xb8bcc0 });
  b.prop({ kind: 'wreck', x: b.cx - 18, y: b.y, z: b.cz + 12, sx: 7, sy: 4, sz: 1.2, rot: 0.5, color: 0xb8bcc0 });
  for (let i = 0; i < 5; i++) {
    const p = b.freePoint();
    b.cover('crate', p.x, p.z, 1.6, 1.0, 1.2, 0x555b60, i === 0 ? 3 : undefined);
  }
}

export function buildBunker(b: SiteBuilder): void {
  b.shell({ x0: b.cx - 4.5, x1: b.cx + 4.5, z0: b.cz - 3.5, z1: b.cz + 3.5, face: 's', style: 'research', height: 4.2, roof: 'flat', doorWidth: 1.9, partition: false, loot: 3, lootTier: 3, windows: false, palette: 3 });
}

export function buildCabin(b: SiteBuilder): void {
  b.shell({ x0: b.cx - 3.5, x1: b.cx + 3.5, z0: b.cz - 3, z1: b.cz + 3, face: 's', style: 'rural', height: 5.2, roof: 'gable', partition: false, loot: 2, lootTier: 3, palette: 1 });
  b.prop({ kind: 'stone', x: b.cx + 7, y: b.y, z: b.cz + 2, sx: 1.3, sy: 0.4, sz: 1.3, rot: 0, color: 0x4a3c30 });
}

export function buildCamp(b: SiteBuilder): void {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const x = b.cx + Math.cos(a) * 6;
    const z = b.cz + Math.sin(a) * 6;
    b.cover('tent', x, z, 3.2, 1.7, 3.2, 0x8a7d4a);
  }
  b.cover('crate', b.cx + 1, b.cz, 1.4, 1.0, 1.4, CRATE, 3);
  b.cover('crate', b.cx - 1.5, b.cz + 1.2, 1.4, 1.0, 1.4, CRATE, 3);
}

export const SITE_LOOT_TIER: Record<string, LootTier> = {
  city: 2, town: 1, village: 1, farm: 1, industrial: 2, research: 3, airport: 2, harbor: 2, abandoned: 2, landmark: 2, hidden: 3,
};
export { WALL_H };
