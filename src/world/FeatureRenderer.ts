import * as THREE from 'three';
import type { WorldFeature } from '@/shared/contracts/world';
import type { FeatureKind } from '@/shared/types';
import { applyWindSway } from './WindUniforms';

type Slot = 'trunk' | 'crown' | 'rock' | 'bush' | 'reed' | 'pillar' | 'cactus';

/** Low-poly instanced rendering of world features. Geometry/materials are shared across all chunks. */
export class FeatureRenderer {
  setShadows(on: boolean): void { this.shadows = on; }
  private readonly geo: Record<Slot, THREE.BufferGeometry>;
  private readonly mat: Record<Slot, THREE.Material>;

  constructor(private shadows: boolean) {
    const g = (geo: THREE.BufferGeometry, y: number, sy = 1): THREE.BufferGeometry => {
      if (sy !== 1) geo.scale(1, sy, 1);
      geo.translate(0, y, 0);
      return geo;
    };
    this.geo = {
      trunk: g(new THREE.CylinderGeometry(0.14, 0.22, 1.8, 6), 0.9),
      crown: g(new THREE.IcosahedronGeometry(1.25, 0), 2.5, 0.95),
      rock: g(new THREE.IcosahedronGeometry(0.75, 0), 0.3, 0.7),
      bush: g(new THREE.IcosahedronGeometry(0.55, 0), 0.3, 0.8),
      reed: g(new THREE.ConeGeometry(0.1, 1.4, 4), 0.7),
      pillar: g(new THREE.BoxGeometry(0.9, 3.4, 0.9), 1.7),
      cactus: g(new THREE.CylinderGeometry(0.2, 0.26, 2.2, 7), 1.1),
    };
    const lambert = (): THREE.Material => new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    this.mat = { trunk: lambert(), crown: lambert(), rock: lambert(), bush: lambert(), reed: lambert(), pillar: lambert(), cactus: lambert() };
    // Wind sway for foliage, driven by one shared uniform block (see WindUniforms).
    for (const slot of ['crown', 'bush', 'reed', 'cactus'] as const) applyWindSway(this.mat[slot] as THREE.MeshLambertMaterial, slot === 'cactus' ? 0.25 : slot === 'reed' ? 1.6 : slot === 'bush' ? 0.9 : 1);
  }

  /** Visible collision radius used by the player (same numbers drive rendering scale). */
  static collisionRadius(kind: FeatureKind, scale: number): number {
    switch (kind) {
      case 'tree': return 0.32 * scale;
      case 'rock': return 0.55 * scale;
      case 'ore_outcrop': return 0.7 * scale;
      case 'ruin_pillar': return 0.5 * scale;
      case 'cactus': return 0.32 * scale;
      default: return 0;
    }
  }

  build(features: readonly WorldFeature[]): THREE.Group {
    const group = new THREE.Group();
    const by: Record<Slot, WorldFeature[]> = { trunk: [], crown: [], rock: [], bush: [], reed: [], pillar: [], cactus: [] };
    for (const f of features) {
      switch (f.kind) {
        case 'tree': by.trunk.push(f); by.crown.push(f); break;
        case 'rock': case 'ore_outcrop': by.rock.push(f); break;
        case 'bush': by.bush.push(f); break;
        case 'reed': by.reed.push(f); break;
        case 'ruin_pillar': by.pillar.push(f); break;
        case 'cactus': by.cactus.push(f); break;
      }
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();
    for (const slot of Object.keys(by) as Slot[]) {
      const list = by[slot];
      if (list.length === 0) continue;
      const mesh = new THREE.InstancedMesh(this.geo[slot], this.mat[slot], list.length);
      list.forEach((f, i) => {
        e.set(0, f.rotation, 0);
        q.setFromEuler(e);
        p.set(f.x, f.y - 0.05, f.z);
        const s = f.scale;
        sc.set(s, slot === 'reed' ? s * (0.8 + (f.rotation % 1) * 0.6) : s, s);
        m.compose(p, q, sc);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, this.color(slot, f, c));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      const caster = slot === 'trunk' || slot === 'crown' || slot === 'pillar';
      mesh.userData['shadowCaster'] = caster;
      mesh.castShadow = this.shadows && caster;
      group.add(mesh);
    }
    return group;
  }

  private color(slot: Slot, f: WorldFeature, c: THREE.Color): THREE.Color {
    const v = (f.rotation * 7.31) % 1; // stable per-instance variation
    switch (slot) {
      case 'trunk': return c.setRGB(0.32 + v * 0.08, 0.22 + v * 0.05, 0.13);
      case 'crown':
        return f.biome === 'rainforest' ? c.setRGB(0.1 + v * 0.06, 0.38 + v * 0.14, 0.12) : c.setRGB(0.22 + v * 0.1, 0.45 + v * 0.1, 0.16);
      case 'rock':
        return f.kind === 'ore_outcrop' ? c.setRGB(0.55 + v * 0.1, 0.34, 0.24) : c.setRGB(0.42 + v * 0.12, 0.41 + v * 0.1, 0.4 + v * 0.08);
      case 'bush': return c.setRGB(0.2 + v * 0.1, 0.42 + v * 0.1, 0.17);
      case 'reed': return c.setRGB(0.5 + v * 0.1, 0.55 + v * 0.1, 0.25);
      case 'cactus': return c.setRGB(0.2 + v * 0.08, 0.46 + v * 0.1, 0.22);
      default: return c.setRGB(0.66 + v * 0.06, 0.62 + v * 0.05, 0.52);
    }
  }

  /** Frees per-chunk GPU buffers. Shared geometry/materials are kept. */
  disposeGroup(group: THREE.Group): void {
    for (const child of group.children) if (child instanceof THREE.InstancedMesh) child.dispose();
    group.removeFromParent();
  }

  dispose(): void {
    for (const g of Object.values(this.geo)) g.dispose();
    for (const m of Object.values(this.mat)) m.dispose();
  }
}
