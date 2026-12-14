import * as THREE from 'three';
import type { PetrifiedHuman } from './types';
import { ROSTER_BY_ID } from './roster';

interface StatueVisual { group: THREE.Group; shell: THREE.Mesh[]; glow: THREE.Mesh; particles: THREE.Points; skinMats: THREE.MeshStandardMaterial[]; phase: number }

const STONE = new THREE.Color(0x8d8a84);
const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** Procedural petrified humans: pose by discovery place, damage by condition, plus the revival animation. */
export class RevivalVisuals {
  readonly root = new THREE.Group();
  private visuals = new Map<string, StatueVisual>();
  private rubble = new Map<string, THREE.Group>();
  private time = 0;
  constructor() { this.root.name = 'revival-statues'; }

  sync(statues: readonly PetrifiedHuman[], px: number, pz: number, dt: number): void {
    this.time += dt;
    const live = new Set<string>();
    for (const s of statues) {
      if (Math.hypot(s.position.x - px, s.position.z - pz) > 150) continue;
      if (s.revived) { this.ensureRubble(s); continue; }
      live.add(s.id);
      let v = this.visuals.get(s.id);
      if (!v) { v = this.build(s); this.visuals.set(s.id, v); this.root.add(v.group); }
      this.animate(v, s);
    }
    for (const [id, v] of this.visuals) if (!live.has(id)) { this.root.remove(v.group); dispose(v.group); this.visuals.delete(id); }
  }

  private ensureRubble(s: PetrifiedHuman): void {
    if (this.rubble.has(s.id)) return;
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: STONE, roughness: 1 });
    const seed = hash(s.id);
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.2 + ((seed >> i) % 4) * 0.08, 0.12, 0.2 + ((seed >> (i + 3)) % 4) * 0.06), mat);
      m.position.set(Math.cos(i * 1.9) * 0.6, 0.06, Math.sin(i * 1.9) * 0.6); m.rotation.y = i; g.add(m);
    }
    g.position.set(s.position.x, s.position.y, s.position.z);
    this.root.add(g); this.rubble.set(s.id, g);
  }

  private build(s: PetrifiedHuman): StatueVisual {
    const c = ROSTER_BY_ID.get(s.characterId);
    const group = new THREE.Group();
    const seed = hash(s.id);
    const stone = (tint = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: STONE.clone().offsetHSL(0, 0, tint), roughness: 0.97 });
    const shellMat = stone(((seed % 7) - 3) * 0.01);
    const skin = new THREE.Color(c?.appearance.skin ?? 0xc9906a), cloth = new THREE.Color(c?.appearance.outfit ?? 0x667788);
    const shell: THREE.Mesh[] = [];
    const skinMats: THREE.MeshStandardMaterial[] = [];
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, rz = 0): THREE.Mesh => {
      const mat = shellMat.clone(); (mat as THREE.MeshStandardMaterial & { userData: { skin?: THREE.Color; cloth?: THREE.Color } }).userData.skin = skin;
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.rotation.z = rz; m.castShadow = true; m.receiveShadow = true;
      group.add(m); shell.push(m); skinMats.push(mat); return m;
    };
    const h = c?.appearance.height ?? 1, b = c?.appearance.build ?? 1;
    const pose = seed % 4; // 0 standing, 1 reaching, 2 crouching, 3 arm raised
    const crouch = pose === 2 ? 0.45 : 0;
    add(new THREE.BoxGeometry(0.5 * b, 0.67, 0.3 * b), 0, (1.0 - crouch) * h, 0);
    add(new THREE.IcosahedronGeometry(0.19, 1), 0, (1.55 - crouch) * h, 0);
    for (const side of [-1, 1]) {
      const leg = add(new THREE.BoxGeometry(0.19, 0.62 - crouch * 0.4, 0.2), side * 0.13, (0.48 - crouch * 0.1) * h, 0);
      leg.rotation.x = crouch ? -0.5 * (side + 1.5) : 0;
      const arm = add(new THREE.BoxGeometry(0.14, 0.58, 0.15), side * 0.34, (1.05 - crouch) * h, 0);
      if (pose === 1) { arm.rotation.x = -1.3; arm.position.set(side * 0.3, (1.15 - crouch) * h, -0.25); }
      if (pose === 3 && side === 1) { arm.rotation.z = -2.7; arm.position.set(0.3, (1.45 - crouch) * h, 0); }
    }
    group.scale.set(1, h, 1);
    // Weathering: moss for weathered, dark cracks for cracked, broken head & rubble for fragmentary.
    if (s.condition !== 'sound') {
      const moss = new THREE.MeshStandardMaterial({ color: 0x5f7d45, roughness: 1 });
      for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.09 + (i % 2) * 0.04, 6, 4), moss); m.position.set(Math.cos(i * 1.7) * 0.2, 0.2 + i * 0.28, 0.14); m.scale.y = 0.4; group.add(m); }
    }
    if (s.condition === 'cracked' || s.condition === 'fragmentary') {
      const dark = new THREE.MeshBasicMaterial({ color: 0x1b1a19 });
      for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.4, 0.02), dark); m.position.set(-0.2 + i * 0.1, 0.7 + (i % 3) * 0.2, 0.16); m.rotation.z = 0.5 - i * 0.3; group.add(m); }
    }
    if (s.condition === 'fragmentary' && !s.mended) {
      shell[1]!.position.set(0.5, 0.2, 0.5); // fallen head
      const rub = new THREE.MeshStandardMaterial({ color: STONE, roughness: 1 });
      for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.18), rub); m.position.set(Math.cos(i * 2.3) * 0.7, 0.06, Math.sin(i * 2.3) * 0.7); m.rotation.y = i; group.add(m); }
    }
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 5, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd18a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    glow.position.y = 2.5; group.add(glow);
    const pg = new THREE.BufferGeometry(); const n = 40; const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = (Math.random() - 0.5) * 1.2; arr[i * 3 + 1] = Math.random() * 2; arr[i * 3 + 2] = (Math.random() - 0.5) * 1.2; }
    pg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const particles = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffe0a0, size: 0.08, transparent: true, opacity: 0, depthWrite: false }));
    group.add(particles);
    group.position.set(s.position.x, s.position.y, s.position.z);
    group.rotation.y = (seed % 628) / 100;
    void cloth;
    return { group, shell, glow, particles, skinMats, phase: seed % 100 };
  }

  private animate(v: StatueVisual, s: PetrifiedHuman): void {
    const p = s.reviving;
    const glowMat = v.glow.material as THREE.MeshBasicMaterial;
    const pMat = v.particles.material as THREE.PointsMaterial;
    if (p > 0) {
      // Stone warms to flesh tones from the feet up while light climbs the sleeper.
      for (const mat of v.skinMats) {
        const skin = (mat.userData as { skin?: THREE.Color }).skin;
        if (skin) mat.color.copy(STONE).lerp(skin, Math.min(1, p * 1.3));
        mat.emissive.setHex(0xffb060); mat.emissiveIntensity = Math.sin(p * Math.PI) * 0.6;
      }
      glowMat.opacity = Math.sin(p * Math.PI) * 0.35;
      pMat.opacity = Math.min(1, p * 3) * 0.9;
      const pos = v.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) { let y = pos.getY(i) + 0.02 + (i % 5) * 0.004; if (y > 2.4) y = 0; pos.setY(i, y); }
      pos.needsUpdate = true;
      v.group.position.x += Math.sin(this.time * 40) * 0.0008 * (1 - p);
    } else {
      glowMat.opacity = s.discovered ? 0.04 + Math.sin(this.time * 1.5 + v.phase) * 0.02 : 0;
      pMat.opacity = 0;
    }
  }

  dispose(): void {
    for (const v of this.visuals.values()) dispose(v.group);
    for (const g of this.rubble.values()) dispose(g);
    this.visuals.clear(); this.rubble.clear();
  }
}

function dispose(g: THREE.Object3D): void {
  g.traverse((n) => {
    if (n instanceof THREE.Mesh || n instanceof THREE.Points) {
      n.geometry.dispose();
      const m = n.material; for (const x of Array.isArray(m) ? m : [m]) x.dispose();
    }
  });
}
