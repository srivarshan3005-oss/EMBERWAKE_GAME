import * as THREE from 'three';
import { ROAD_DECK_Y } from '@/world/StructureLayer';
import type { Door } from '@/world/StructureLayer';
import { WALL_H, WALL_T } from './SiteBuilder';
import type { ArchStyle, BridgeSpan, BuildingSpec, PropSpec, Site } from './types';

/** [wall, trim/roof] colour pairs per architectural style (original palettes). */
const PALETTES: Readonly<Record<ArchStyle, ReadonlyArray<readonly [number, number]>>> = {
  modern: [[0x9aa6ad, 0x3b4650], [0xb7b2a6, 0x56606a], [0x6f8794, 0x2c3a44], [0xc9cdd0, 0x4a525a]],
  residential: [[0xd8c8a6, 0x8a4b36], [0xb9c7a0, 0x6d4a3a], [0xcfa98a, 0x5d4637], [0xc2cbd3, 0x7a3e3a]],
  industrial: [[0x7d8185, 0x4a4f54], [0x9a8a6a, 0x55504a], [0x6a7a83, 0x3b4146], [0x8c7b76, 0x4a3f3a]],
  abandoned: [[0x7f7a70, 0x4b463e], [0x8b8478, 0x514b42], [0x6f6b64, 0x3e3a34], [0x857d6e, 0x453f36]],
  research: [[0xe3e7ea, 0x7a8791], [0xd2d9de, 0x5f6e79], [0xc8d0d6, 0x4f5d68], [0xeef0f1, 0x8794a0]],
  rural: [[0xb98f62, 0x6b3e2a], [0xa9835a, 0x5a3a28], [0xd2b48a, 0x8a5a3a], [0xc7a173, 0x6a4430]],
  harbor: [[0x8a99a3, 0x4d5b66], [0xa38a6e, 0x59493a], [0x7b8a8a, 0x3d4a4a], [0xb0a58f, 0x5c564a]],
  airport: [[0xcfd5d8, 0x6c7a86], [0xb9c2c8, 0x56646f], [0xd8d6cf, 0x727a80], [0xa9b4bb, 0x4a5863]],
  ruin: [[0x8d897d, 0x58544b], [0x9b9688, 0x625d52], [0x7c786d, 0x4d493f], [0xa09b8c, 0x666155]],
};

type Kind = 'box' | 'cyl' | 'cone' | 'prism' | 'wedge' | 'win' | 'glow';

function makePrism(): THREE.BufferGeometry {
  // Triangular prism, ridge along X, base y=0, unit width/depth/height.
  const v = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0, 1, -0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5];
  const idx = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 0, 3, 5, 0, 5, 2];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function makeWedge(): THREE.BufferGeometry {
  // Height rises from 0 at z=-0.5 to 1 at z=+0.5; unit width (x) and length (z).
  const v = [-0.5, 0, -0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 1, 0.5, 0.5, 1, 0.5];
  const idx = [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 0, 4, 5, 0, 5, 1, 0, 2, 4, 1, 5, 3];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

class Batch {
  private readonly m: Record<Kind, number[]> = { box: [], cyl: [], cone: [], prism: [], wedge: [], win: [], glow: [] };
  private readonly c: Record<Kind, number[]> = { box: [], cyl: [], cone: [], prism: [], wedge: [], win: [], glow: [] };
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpS = new THREE.Vector3();
  private readonly tmpE = new THREE.Euler();
  private readonly tmpC = new THREE.Color();

  add(kind: Kind, cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, color: number, rotY = 0, centered = false): number {
    this.tmpE.set(0, rotY, 0);
    this.tmpQ.setFromEuler(this.tmpE);
    // Box/cyl/cone/win/glow geometries are unit-height centred at the origin; prism/wedge sit on y=0.
    const lift = kind === 'prism' || kind === 'wedge' || centered ? 0 : sy / 2;
    this.tmpP.set(cx, y0 + lift, cz);
    this.tmpS.set(sx, sy, sz);
    this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
    this.m[kind].push(...this.tmpM.elements);
    this.tmpC.setHex(color);
    this.c[kind].push(this.tmpC.r, this.tmpC.g, this.tmpC.b);
    return this.c[kind].length / 3 - 1;
  }
  count(kind: Kind): number {
    return this.c[kind].length / 3;
  }
  take(kind: Kind): { matrices: Float32Array; colors: Float32Array; n: number } {
    return { matrices: new Float32Array(this.m[kind]), colors: new Float32Array(this.c[kind]), n: this.c[kind].length / 3 };
  }
}

export interface SiteView {
  readonly group: THREE.Group;
  setRoofHidden(buildingId: string, hidden: boolean): void;
  dispose(): void;
}

/** Instanced, per-site mesh builder with shared geometry/materials. One draw call per primitive kind per site. */
export class SettlementRenderer {
  private readonly geo: Record<Kind, THREE.BufferGeometry>;
  private readonly mats: Record<Kind, THREE.Material>;
  private readonly windowMat: THREE.MeshLambertMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private night = 0;

  constructor(private readonly shadows: boolean) {
    this.geo = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 14),
      cone: new THREE.ConeGeometry(0.5, 1, 4),
      prism: makePrism(),
      wedge: makeWedge(),
      win: new THREE.BoxGeometry(1, 1, 1),
      glow: new THREE.BoxGeometry(1, 1, 1),
    };
    const lambert = (): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    this.windowMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffc977, emissiveIntensity: 0 });
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    this.mats = { box: lambert(), cyl: lambert(), cone: lambert(), prism: lambert(), wedge: lambert(), win: this.windowMat, glow: this.glowMat };
  }

  /** 0 = day, 1 = night: windows and lamps light up. */
  setNight(n: number): void {
    this.night = n;
    this.windowMat.emissiveIntensity = n * 0.95;
    this.glowMat.color.setRGB(0.55 + 0.45 * n, 0.55 + 0.4 * n, 0.5 + 0.1 * n);
  }
  get nightLevel(): number {
    return this.night;
  }

  private finish(batch: Batch, name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const kind of ['box', 'cyl', 'cone', 'prism', 'wedge', 'win', 'glow'] as const) {
      const { matrices, colors, n } = batch.take(kind);
      if (n === 0) continue;
      const mesh = new THREE.InstancedMesh(this.geo[kind], this.mats[kind], n);
      (mesh.instanceMatrix as THREE.InstancedBufferAttribute).set(matrices);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = this.shadows && (kind === 'box' || kind === 'prism');
      mesh.receiveShadow = this.shadows;
      mesh.userData.kind = kind;
      group.add(mesh);
    }
    return group;
  }

  // ---------------------------------------------------------------- full detail

  buildFull(site: Site): SiteView {
    const batch = new Batch();
    const roofRefs = new Map<string, Array<{ kind: Kind; index: number }>>();
    for (const b of site.buildings) this.addBuilding(batch, b, roofRefs);
    for (const p of site.props) this.addProp(batch, p);
    const group = this.finish(batch, `site:${site.id}`);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const saved = new Map<string, THREE.Matrix4>();
    const meshOf = (k: Kind): THREE.InstancedMesh | undefined => group.children.find((c) => c.userData.kind === k) as THREE.InstancedMesh | undefined;
    return {
      group,
      setRoofHidden(buildingId, hidden): void {
        const refs = roofRefs.get(buildingId);
        if (!refs) return;
        for (const r of refs) {
          const mesh = meshOf(r.kind);
          if (!mesh) continue;
          const key = `${r.kind}:${r.index}`;
          if (hidden) {
            const m = new THREE.Matrix4();
            mesh.getMatrixAt(r.index, m);
            saved.set(key, m);
            mesh.setMatrixAt(r.index, zero);
          } else {
            const m = saved.get(key);
            if (m) mesh.setMatrixAt(r.index, m);
          }
          mesh.instanceMatrix.needsUpdate = true;
        }
      },
      dispose: () => this.disposeGroup(group),
    };
  }

  private addBuilding(batch: Batch, b: BuildingSpec, roofRefs: Map<string, Array<{ kind: Kind; index: number }>>): void {
    const pal = PALETTES[b.style][b.palette % 4] as readonly [number, number];
    const wall = pal[0];
    const trim = pal[1];
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const refs: Array<{ kind: Kind; index: number }> = [];
    roofRefs.set(b.id, refs);
    const damageTint = b.damaged ? 0x77706a : wall;
    if (b.enterable) {
      // floor slab
      batch.add('box', cx, b.baseY, cz, w, 0.12, d, 0x6f6a62);
      this.addShellWalls(batch, b, b.damaged ? damageTint : wall, trim);
      const upper = b.height - WALL_H;
      if (b.damaged) {
        // collapsed roof: only a partial slab remains
        refs.push({ kind: 'box', index: batch.add('box', cx - w * 0.2, b.baseY + WALL_H, cz, w * 0.55, 0.3, d, trim) });
      } else {
        refs.push({ kind: 'box', index: batch.add('box', cx, b.baseY + WALL_H, cz, w + 0.3, 0.3, d + 0.3, trim) });
        if (upper > 0.6) refs.push({ kind: 'box', index: batch.add('box', cx, b.baseY + WALL_H + 0.3, cz, w, upper - 0.3, d, wall) });
      }
      if (!b.damaged) this.addRoof(batch, b, refs, trim);
      if (b.windows) this.addWindows(batch, b, refs, true);
    } else {
      batch.add('box', cx, b.baseY, cz, w, b.height, d, b.damaged ? damageTint : wall);
      this.addRoof(batch, b, undefined, trim);
      if (b.windows) this.addWindows(batch, b, undefined, false);
      if (b.ramp) {
        const r = b.ramp;
        const rise = b.height;
        const len = r.axis === 'z' ? r.z1 - r.z0 : r.x1 - r.x0;
        const wid = r.axis === 'z' ? r.x1 - r.x0 : r.z1 - r.z0;
        const rot = r.axis === 'z' ? (r.dir === 1 ? 0 : Math.PI) : r.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
        batch.add('wedge', (r.x0 + r.x1) / 2, b.baseY, (r.z0 + r.z1) / 2, wid, rise, len, 0x7c7f82, rot);
      }
    }
    void d;
  }

  private addRoof(batch: Batch, b: BuildingSpec, refs: Array<{ kind: Kind; index: number }> | undefined, trim: number): void {
    const w = b.x1 - b.x0;
    const d = b.z1 - b.z0;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const top = b.baseY + b.height;
    if (b.roof === 'gable') {
      const along = w >= d;
      const rh = Math.min(2.8, Math.min(w, d) * 0.32);
      const i = batch.add('prism', cx, top, cz, along ? w + 0.8 : d + 0.8, rh, along ? d + 0.8 : w + 0.8, trim, along ? 0 : Math.PI / 2);
      refs?.push({ kind: 'prism', index: i });
    } else if (b.roof === 'parapet') {
      const i = batch.add('box', cx, top, cz, w + 0.4, 0.5, d + 0.4, trim);
      refs?.push({ kind: 'box', index: i });
    } else if (b.roof === 'flat' && !refs) {
      batch.add('box', cx, top, cz, w + 0.2, 0.25, d + 0.2, trim);
    }
  }

  private addShellWalls(batch: Batch, b: BuildingSpec, wall: number, trim: number): void {
    const gaps = (side: Door['side']): Door[] => b.doors.filter((d) => d.side === side).sort((a, c) => a.at - c.at);
    const run = (lo: number, hi: number, gapList: Door[], emit: (a: number, c: number, h: number, y: number) => void): void => {
      let cursor = lo;
      for (const g of gapList) {
        const g0 = g.at - g.width / 2;
        const g1 = g.at + g.width / 2;
        if (g0 > cursor) emit(cursor, g0, WALL_H, 0);
        emit(g0, g1, WALL_H - 2.5, 2.5); // lintel above the doorway
        cursor = Math.max(cursor, g1);
      }
      if (cursor < hi) emit(cursor, hi, WALL_H, 0);
    };
    const t = WALL_T;
    run(b.x0, b.x1, gaps('n'), (a, c, h, y) => batch.add('box', (a + c) / 2, b.baseY + y, b.z0 + t / 2, c - a, h, t, wall));
    run(b.x0, b.x1, gaps('s'), (a, c, h, y) => batch.add('box', (a + c) / 2, b.baseY + y, b.z1 - t / 2, c - a, h, t, wall));
    run(b.z0 + t, b.z1 - t, gaps('w'), (a, c, h, y) => batch.add('box', b.x0 + t / 2, b.baseY + y, (a + c) / 2, t, h, c - a, wall));
    run(b.z0 + t, b.z1 - t, gaps('e'), (a, c, h, y) => batch.add('box', b.x1 - t / 2, b.baseY + y, (a + c) / 2, t, h, c - a, wall));
    batch.add('box', (b.x0 + b.x1) / 2, b.baseY, (b.z0 + b.z1) / 2, b.x1 - b.x0 + 0.4, 0.3, b.z1 - b.z0 + 0.4, trim); // plinth ring (below floor top)
  }

  private addWindows(batch: Batch, b: BuildingSpec, refs: Array<{ kind: Kind; index: number }> | undefined, enterable: boolean): void {
    const rows = Math.max(1, Math.floor((b.height - 1.2) / 3.2));
    const cap = 70;
    let placed = 0;
    const door = (side: Door['side'], at: number): boolean => b.doors.some((d) => d.side === side && Math.abs(d.at - at) < d.width / 2 + 0.9);
    const sides: Array<[Door['side'], number, number, number, number, boolean]> = [
      ['n', b.x0, b.x1, b.z0 - 0.07, 0, true],
      ['s', b.x0, b.x1, b.z1 + 0.07, 0, true],
      ['w', b.z0, b.z1, b.x0 - 0.07, 0, false],
      ['e', b.z0, b.z1, b.x1 + 0.07, 0, false],
    ];
    for (const [side, lo, hi, fixed, , alongX] of sides) {
      const len = hi - lo;
      const cols = Math.floor((len - 1.5) / 3.6);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (placed >= cap) return;
          const at = lo + (len / (cols + 1)) * (c + 1);
          const y = b.baseY + 1.5 + r * 3.2;
          if (r === 0 && door(side, at)) continue;
          if (b.ramp && ((side === 'w' && b.ramp.x1 <= b.x0 + 0.1 && b.ramp.x1 > b.x0 - 3.5) || (side === 'e' && b.ramp.x0 >= b.x1 - 0.1) || (side === 'n' && b.ramp.z1 <= b.z0 + 0.1) || (side === 's' && b.ramp.z0 >= b.z1 - 0.1))) continue;
          const upper = enterable && y > b.baseY + WALL_H - 0.2;
          const lit = ((Math.floor(at * 7.3) + r * 13 + c * 5) & 3) !== 0 ? 0x24384a : 0x31495e;
          const idx = alongX
            ? batch.add('win', at, y, fixed, 1.4, 1.5, 0.14, lit)
            : batch.add('win', fixed, y, at, 0.14, 1.5, 1.4, lit);
          if (upper) refs?.push({ kind: 'win', index: idx });
          placed++;
        }
      }
    }
  }

  private addProp(batch: Batch, p: PropSpec): void {
    switch (p.kind) {
      case 'tank':
      case 'silo':
        batch.add('cyl', p.x, p.y, p.z, p.sx, p.sy, p.sz, p.color);
        break;
      case 'tent':
        batch.add('cone', p.x, p.y, p.z, p.sx * 1.35, p.sy, p.sz * 1.35, p.color, Math.PI / 4);
        break;
      case 'lamp':
        batch.add('box', p.x, p.y, p.z, 0.16, p.sy, 0.16, p.color);
        batch.add('glow', p.x, p.y + p.sy, p.z, 0.7, 0.28, 0.7, 0xfff1c4, 0, true);
        break;
      case 'tower':
        batch.add('glow', p.x, p.y + p.sy / 2, p.z, p.sx, p.sy, p.sz, p.color, p.rot, true);
        break;
      case 'crane':
        batch.add('box', p.x - 1.6, p.y, p.z, 0.5, p.sy, 0.5, p.color);
        batch.add('box', p.x + 1.6, p.y, p.z, 0.5, p.sy, 0.5, p.color);
        batch.add('box', p.x + 6, p.y + p.sy, p.z, 18, 0.9, 0.9, p.color);
        break;
      case 'wedge':
        batch.add('wedge', p.x, p.y, p.z, Math.abs(Math.sin(p.rot)) > 0.5 ? p.sz : p.sx, p.sy, Math.abs(Math.sin(p.rot)) > 0.5 ? p.sx : p.sz, p.color, p.rot);
        break;
      case 'stone':
        batch.add('box', p.x, p.y, p.z, p.sx, p.sy, p.sz, p.color, p.rot);
        break;
      case 'wreck':
        batch.add('box', p.x, p.y + 0.15, p.z, p.sx, p.sy, p.sz, p.color, p.rot);
        if (p.sx < 6 && p.sy < 2) batch.add('box', p.x, p.y + p.sy * 0.75, p.z, p.sx * 0.5, p.sy * 0.5, p.sz * 0.9, 0x1d2a35, p.rot);
        break;
      default:
        batch.add('box', p.x, p.y, p.z, p.sx, p.sy, p.sz, p.color, p.rot);
    }
  }

  // ---------------------------------------------------------------- far LOD

  /** One draw call: building silhouettes only. */
  buildProxy(site: Site): THREE.Group {
    const batch = new Batch();
    for (const b of site.buildings) {
      const pal = PALETTES[b.style][b.palette % 4] as readonly [number, number];
      batch.add('box', (b.x0 + b.x1) / 2, b.baseY, (b.z0 + b.z1) / 2, b.x1 - b.x0, b.height, b.z1 - b.z0, pal[0]);
    }
    return this.finish(batch, `proxy:${site.id}`);
  }

  // ---------------------------------------------------------------- bridges

  buildBridge(span: BridgeSpan): THREE.Group {
    const batch = new Batch();
    const dx = span.x1 - span.x0;
    const dz = span.z1 - span.z0;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const cx = (span.x0 + span.x1) / 2;
    const cz = (span.z0 + span.z1) / 2;
    const width = span.halfWidth * 2 + 1.2;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    // Local (side, along) -> world.
    const at = (side: number, along: number): [number, number] => [cx + side * cosY + along * sinY, cz - side * sinY + along * cosY];
    batch.add('box', cx, ROAD_DECK_Y - 0.3, cz, width, 0.34, len, 0x6c675e, yaw);
    for (const s of [-1, 1]) {
      const [rx, rz] = at((s * (width - 0.2)) / 2, 0);
      batch.add('box', rx, ROAD_DECK_Y + 0.04, rz, 0.18, 0.9, len, 0x8c8f91, yaw);
    }
    for (let t = -len / 2 + 2; t <= len / 2 - 1; t += 8) {
      for (const s of [-1, 1]) {
        const [px, pz] = at((s * (width - 0.2)) / 2, t);
        batch.add('box', px, ROAD_DECK_Y, pz, 0.3, 1.1, 0.3, 0x5f6366);
      }
      const [qx, qz] = at(0, t);
      batch.add('box', qx, -3.4, qz, width - 1, 3.8, 1.1, 0x5b5750, yaw);
    }
    return this.finish(batch, `bridge:${span.id}`);
  }

  private disposeGroup(group: THREE.Group): void {
    for (const c of group.children) if (c instanceof THREE.InstancedMesh) c.dispose();
    group.removeFromParent();
  }

  disposeView(group: THREE.Group): void {
    this.disposeGroup(group);
  }

  dispose(): void {
    for (const g of Object.values(this.geo)) g.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
  }
}
