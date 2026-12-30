import * as THREE from 'three';
import { Rng, hash2 } from '@/core/Rng';
import { caveWallTop } from './CaveSites';
import type { CaveSite } from '@/shared/contracts/caves';

const WALL_COLORS: Readonly<Record<string, number>> = {
  ironback_highlands: 0x5d5a58,
  forgotten_reach: 0x7a7468,
  mistveil_wetlands: 0x555c55,
  endless_coast: 0x8a8576,
  silverflow_basin: 0x6e6f6c,
  sunken_plains: 0x7d7358,
  verdant_expanse: 0x5b5a4c,
};

/**
 * Draws caves: rock walls that match the collision shell exactly (door gap included), a rock roof, a boulder
 * hillside on top, and one warm point light that follows the player inside. All geometry is simple boxes and
 * instanced boulders; the light is permanently in the scene (intensity 0 outside) so the shader never recompiles.
 */
export class CaveRenderer {
  readonly root = new THREE.Group();
  readonly glow = new THREE.PointLight(0xffc38a, 0, 24, 1.6);
  private readonly boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly boulderGeo = new THREE.IcosahedronGeometry(1, 0);
  private readonly wallMaterials = new Map<string, THREE.MeshLambertMaterial>();
  private readonly boulderMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  private readonly groups = new Map<string, THREE.Group>();

  constructor(private readonly groundAt: (x: number, z: number) => number) {
    this.root.name = 'caves';
    this.glow.name = 'cave-glow';
    this.root.add(this.glow);
  }

  get siteCount(): number {
    return this.groups.size;
  }

  /** Replaces every cave. Safe to call repeatedly (e.g. when island terrain removes a site). */
  setSites(sites: readonly CaveSite[]): void {
    for (const g of this.groups.values()) this.disposeGroup(g);
    this.groups.clear();
    for (const site of sites) {
      const group = this.buildSite(site);
      this.groups.set(site.id, group);
      this.root.add(group);
    }
  }

  private material(region: string): THREE.MeshLambertMaterial {
    let m = this.wallMaterials.get(region);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color: WALL_COLORS[region] ?? 0x66625c, flatShading: true });
      this.wallMaterials.set(region, m);
    }
    return m;
  }

  private box(group: THREE.Group, mat: THREE.Material, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void {
    if (x1 - x0 < 0.01 || z1 - z0 < 0.01 || y1 - y0 < 0.01) return;
    const m = new THREE.Mesh(this.boxGeo, mat);
    m.scale.set(x1 - x0, y1 - y0, z1 - z0);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  private buildSite(site: CaveSite): THREE.Group {
    const group = new THREE.Group();
    group.name = site.id;
    const mat = this.material(site.region);
    const { x0, z0, x1, z1 } = site.bounds;
    const t = site.wallThickness;
    const y0 = site.floorY - 0.4;
    const top = caveWallTop(site);
    const doorHalf = 2.2;
    // The doorway sits on one wall: build that wall in two pieces around the gap, the others whole.
    const wall = (side: 'n' | 's' | 'w' | 'e'): void => {
      const alongX = side === 'n' || side === 's';
      const [a0, a1] = alongX ? [x0, x1] : [z0, z1];
      const [p0, p1] = side === 'n' ? [z0, z0 + t] : side === 's' ? [z1 - t, z1] : side === 'w' ? [x0, x0 + t] : [x1 - t, x1];
      const gaps = site.doorSide === side ? [[(alongX ? site.entrance.x : site.entrance.z) - doorHalf, (alongX ? site.entrance.x : site.entrance.z) + doorHalf]] : [];
      let cursor = a0;
      for (const [g0, g1] of [...gaps, [a1, a1]] as Array<[number, number]>) {
        if (alongX) this.box(group, mat, cursor, g0, p0, p1, y0, top);
        else this.box(group, mat, p0, p1, cursor, g0, y0, top);
        cursor = g1;
      }
    };
    wall('n'); wall('s'); wall('w'); wall('e');
    // Lintel above the doorway so the opening reads as a cave mouth rather than a gap in a fence.
    const door = site.entrance;
    const lintelTop = top + 0.8;
    if (site.doorSide === 'n' || site.doorSide === 's') this.box(group, mat, door.x - doorHalf - 0.3, door.x + doorHalf + 0.3, site.doorSide === 'n' ? z0 : z1 - t, site.doorSide === 'n' ? z0 + t : z1, top - 1.2, lintelTop);
    else this.box(group, mat, site.doorSide === 'w' ? x0 : x1 - t, site.doorSide === 'w' ? x0 + t : x1, door.z - doorHalf - 0.3, door.z + doorHalf + 0.3, top - 1.2, lintelTop);
    // Roof slab over the whole chamber.
    this.box(group, mat, x0, x1, z0, z1, top, top + 0.9);

    // Boulder hillside: a deterministic heap on and around the chamber, tallest away from the doorway.
    const rng = new Rng(hash2(0xb0a1d, Math.round(site.x), Math.round(site.z)));
    const count = 46;
    const mesh = new THREE.InstancedMesh(this.boulderGeo, this.boulderMaterial, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();
    const backX = site.doorSide === 'w' ? 1 : site.doorSide === 'e' ? -1 : 0;
    const backZ = site.doorSide === 'n' ? 1 : site.doorSide === 's' ? -1 : 0;
    const base = new THREE.Color(WALL_COLORS[site.region] ?? 0x66625c);
    for (let i = 0; i < count; i++) {
      const ring = i < 20 ? 0 : 1; // first 20 sit on the roof, the rest spill around the walls
      let x = site.x + (rng.next() - 0.5) * (x1 - x0 + (ring ? 10 : 0));
      let z = site.z + (rng.next() - 0.5) * (z1 - z0 + (ring ? 10 : 0));
      // Keep the doorway clear: push boulders that would block the approach to the sides.
      const inFront = (x - door.x) * -backX + (z - door.z) * -backZ;
      const lateral = Math.abs(backX !== 0 ? z - door.z : x - door.x);
      if (ring && inFront > -6 && inFront < 9 && lateral < doorHalf + 2.2) {
        if (backX !== 0) z += (z >= door.z ? 1 : -1) * (doorHalf + 3);
        else x += (x >= door.x ? 1 : -1) * (doorHalf + 3);
      }
      const behind = ((x - site.x) * backX + (z - site.z) * backZ) / 6; // -1 at the doorway side .. +1 at the back
      const size = (ring ? 1.3 + rng.next() * 1.9 : 1.6 + rng.next() * 1.6) * (1 + Math.max(0, behind) * 0.6);
      const y = ring ? this.groundAt(x, z) + size * 0.35 : top + 0.5 + size * 0.2 + Math.max(0, behind) * 0.8;
      e.set(rng.next() * 3, rng.next() * 6, rng.next() * 3);
      q.setFromEuler(e);
      p.set(x, y, z);
      sc.set(size * (0.9 + rng.next() * 0.5), size * (0.55 + rng.next() * 0.35), size * (0.9 + rng.next() * 0.5));
      m.compose(p, q, sc);
      mesh.setMatrixAt(i, m);
      const v = 0.85 + rng.next() * 0.3;
      mesh.setColorAt(i, c.copy(base).multiplyScalar(v));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    return group;
  }

  /** Moves the glow to the player while inside (`darkness` 0..1); intensity 0 outside. */
  updateGlow(x: number, y: number, z: number, darkness: number): void {
    this.glow.intensity = 1.6 * darkness;
    if (darkness > 0.001) this.glow.position.set(x, y + 1.6, z);
  }

  private disposeGroup(group: THREE.Group): void {
    group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    group.removeFromParent();
  }

  dispose(): void {
    for (const g of this.groups.values()) this.disposeGroup(g);
    this.groups.clear();
    this.boxGeo.dispose();
    this.boulderGeo.dispose();
    this.boulderMaterial.dispose();
    for (const m of this.wallMaterials.values()) m.dispose();
    this.wallMaterials.clear();
    this.glow.dispose();
    this.root.removeFromParent();
  }
}
