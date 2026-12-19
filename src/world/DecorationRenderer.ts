import * as THREE from 'three';
import { applyWindSway } from './WindUniforms';
import type { Decoration, DecorationKind } from './Decorations';

interface Look {
  readonly geo: () => THREE.BufferGeometry;
  readonly color: (t: number, out: THREE.Color) => THREE.Color;
  /** GPU wind sway amount (0 = rigid). */
  readonly sway: number;
  readonly emissive?: number;
}

const tr = (g: THREE.BufferGeometry, y: number, sy = 1, sx = 1): THREE.BufferGeometry => {
  g.scale(sx, sy, sx);
  g.translate(0, y, 0);
  return g;
};

/** Low-poly shapes: every kind is a handful of triangles because thousands may be on screen. */
const LOOKS: Readonly<Record<DecorationKind, Look>> = {
  fern: { geo: () => tr(new THREE.ConeGeometry(0.5, 0.9, 5, 1, true), 0.45), color: (t, c) => c.setRGB(0.1 + t * 0.07, 0.36 + t * 0.14, 0.12), sway: 1.2 },
  flower: { geo: () => tr(new THREE.OctahedronGeometry(0.16, 0), 0.4, 1.2), color: (t, c) => (t < 0.33 ? c.setRGB(0.95, 0.82, 0.25) : t < 0.66 ? c.setRGB(0.9, 0.35, 0.55) : c.setRGB(0.55, 0.5, 0.95)), sway: 1.5 },
  grass_tuft: { geo: () => tr(new THREE.ConeGeometry(0.28, 0.7, 4), 0.35), color: (t, c) => c.setRGB(0.32 + t * 0.14, 0.5 + t * 0.12, 0.17), sway: 1.4 },
  mushroom: { geo: () => tr(new THREE.SphereGeometry(0.22, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0.2), color: (t, c) => (t < 0.5 ? c.setRGB(0.72, 0.28, 0.2) : c.setRGB(0.82, 0.74, 0.55)), sway: 0 },
  pebbles: { geo: () => tr(new THREE.IcosahedronGeometry(0.2, 0), 0.08, 0.6), color: (t, c) => c.setRGB(0.5 + t * 0.15, 0.48 + t * 0.12, 0.44 + t * 0.1), sway: 0 },
  shell: { geo: () => tr(new THREE.ConeGeometry(0.16, 0.2, 6), 0.08, 0.7, 1.2), color: (t, c) => c.setRGB(0.92, 0.82 + t * 0.1, 0.74 + t * 0.12), sway: 0 },
  driftwood: { geo: () => tr(new THREE.CylinderGeometry(0.1, 0.14, 1.9, 5).rotateZ(Math.PI / 2), 0.12), color: (t, c) => c.setRGB(0.5 + t * 0.1, 0.42 + t * 0.07, 0.32), sway: 0 },
  crystal: { geo: () => tr(new THREE.OctahedronGeometry(0.34, 0), 0.5, 2.1), color: (t, c) => c.setRGB(0.4 + t * 0.2, 0.78, 0.95 - t * 0.15), sway: 0, emissive: 0.35 },
  rubble: { geo: () => tr(new THREE.BoxGeometry(0.5, 0.3, 0.4), 0.12), color: (t, c) => c.setRGB(0.55 + t * 0.1, 0.52 + t * 0.08, 0.46 + t * 0.06), sway: 0 },
  scree: { geo: () => tr(new THREE.IcosahedronGeometry(0.3, 0), 0.1, 0.6), color: (t, c) => c.setRGB(0.4 + t * 0.14, 0.4 + t * 0.12, 0.4 + t * 0.1), sway: 0 },
  lily: { geo: () => tr(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 8), 0), color: (t, c) => c.setRGB(0.14 + t * 0.06, 0.45 + t * 0.12, 0.2), sway: 0 },
  bone_arch: { geo: () => tr(new THREE.TorusGeometry(0.9, 0.11, 4, 8, Math.PI), 0), color: (t, c) => c.setRGB(0.88, 0.84 + t * 0.05, 0.74), sway: 0 },
};

const KINDS = Object.keys(LOOKS) as DecorationKind[];

/** Instanced rendering of decorations. Geometry and materials are shared by every chunk. */
export class DecorationRenderer {
  private readonly geo = new Map<DecorationKind, THREE.BufferGeometry>();
  private readonly mat = new Map<DecorationKind, THREE.MeshLambertMaterial>();

  constructor() {
    for (const kind of KINDS) {
      const look = LOOKS[kind];
      this.geo.set(kind, look.geo());
      const material = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, side: kind === 'fern' ? THREE.DoubleSide : THREE.FrontSide });
      if (look.emissive) material.emissive = new THREE.Color(0x2b6f88).multiplyScalar(look.emissive);
      if (look.sway > 0) applyWindSway(material, look.sway);
      this.mat.set(kind, material);
    }
  }

  build(items: readonly Decoration[]): THREE.Group {
    const group = new THREE.Group();
    group.name = 'decorations';
    const by = new Map<DecorationKind, Decoration[]>();
    for (const d of items) {
      const list = by.get(d.kind);
      if (list) list.push(d);
      else by.set(d.kind, [d]);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();
    for (const [kind, list] of by) {
      const mesh = new THREE.InstancedMesh(this.geo.get(kind) as THREE.BufferGeometry, this.mat.get(kind) as THREE.Material, list.length);
      const look = LOOKS[kind];
      list.forEach((d, i) => {
        e.set(0, d.rotation, 0);
        q.setFromEuler(e);
        p.set(d.x, d.y - 0.02, d.z);
        sc.setScalar(d.scale);
        m.compose(p, q, sc);
        mesh.setMatrixAt(i, m);
        mesh.setColorAt(i, look.color(d.tint, c));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
    }
    return group;
  }

  /** Frees per-chunk instance buffers. Shared geometry and materials are kept. */
  disposeGroup(group: THREE.Group): void {
    for (const child of group.children) if (child instanceof THREE.InstancedMesh) child.dispose();
    group.removeFromParent();
  }

  dispose(): void {
    for (const g of this.geo.values()) g.dispose();
    for (const m of this.mat.values()) m.dispose();
    this.geo.clear();
    this.mat.clear();
  }
}
