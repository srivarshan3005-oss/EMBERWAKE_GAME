import * as THREE from 'three';
import type { PlayerAvatar } from '@/player/PlayerAvatar';
import { appearanceFromSeed } from './appearance';
import { presetForName } from './presets';
import { NEUTRAL_POSE, legIK } from './animation';
import type { Pose } from './animation';
import type { PetrifiedDef, PetrifiedStatus } from './petrified';
import type { CrateDef, CrateState, SiteDef } from './exploration';
import { createAvatar } from '@/character/avatarFactory';

type Ground = (x: number, z: number) => number;

/** Frozen "caught by the Stillfall" poses. */
export function stonePose(variant: number): Pose {
  const p: Pose = { ...NEUTRAL_POSE };
  switch (((variant % 6) + 6) % 6) {
    case 0: Object.assign(p, { shoulderL: 1.5, shoulderR: 1.35, elbowL: 0.3, elbowR: 0.4, hipL: 0.35, hipR: -0.25, kneeL: 0.3, spine: 0.1, head: -0.1 }); break;
    case 1: Object.assign(p, { hipL: 0.85, hipR: -0.7, kneeL: 1.0, kneeR: 0.4, shoulderL: -0.8, shoulderR: 0.9, elbowL: 1.3, elbowR: 1.3, spine: 0.25, rootPitch: 0.1, rootY: -0.08 }); break;
    case 2: Object.assign(p, { shoulderL: 2.6, shoulderR: 2.5, shoulderSpreadL: 0.5, shoulderSpreadR: 0.5, elbowL: 0.8, elbowR: 0.8, head: -0.3, spine: -0.1, hipL: 0.2, hipR: -0.1 }); break;
    case 3: { const l = legIK(0.34, 0.02); Object.assign(p, { hipL: l.hip, hipR: l.hip, kneeL: l.knee, kneeR: l.knee, rootY: -0.34, spine: 0.55, head: 0.2, shoulderL: 1.0, shoulderR: 1.0, elbowL: 1.2, elbowR: 1.2 }); break; }
    case 4: Object.assign(p, { shoulderR: 1.55, elbowR: 0.1, shoulderL: 0.25, head: 0.0, headYaw: 0.5, spineTwist: 0.4, hipL: 0.2, kneeL: 0.2 }); break;
    default: Object.assign(p, { shoulderL: 1.2, shoulderR: 1.2, elbowL: 1.6, elbowR: 1.6, spine: -0.1, hipL: 0.1 }); break;
  }
  return p;
}

const STONE_TINTS = [0x8d8a82, 0x7f7c75, 0x96938a, 0x76746d];

export class StatueView {
  readonly group = new THREE.Group();
  readonly live: PlayerAvatar;
  readonly stone: PlayerAvatar;
  private readonly crystals: THREE.Mesh[] = [];
  private readonly beacon: THREE.Mesh;
  private readonly glow: THREE.MeshBasicMaterial;
  private thaw = 0;

  constructor(readonly def: PetrifiedDef, ground: Ground) {
    // Named survivors (Kairo, Mira, Doran, Sena, Taven) keep their authored look; everyone else is seeded.
    const look = presetForName(def.name) ?? appearanceFromSeed(def.appearanceSeed, def.name);
    this.live = createAvatar();
    this.live.setAppearance(look);
    this.stone = createAvatar();
    this.stone.setAppearance(look);
    this.stone.petrify(STONE_TINTS[def.appearanceSeed % STONE_TINTS.length] ?? 0x8d8a82, def.grade);
    const pose = stonePose(def.pose);
    this.stone.applyPose(pose);
    this.live.applyPose(pose);
    this.live.group.visible = false;
    this.group.add(this.live.group, this.stone.group);
    this.group.position.set(def.x, ground(def.x, def.z), def.z);
    this.group.rotation.y = def.yaw;

    // Mineral growths communicate how deep the petrification runs.
    this.glow = new THREE.MeshBasicMaterial({ color: 0x9fe9ff, transparent: true, opacity: 0.85 });
    const spikes = def.grade === 1 ? 0 : def.grade === 2 ? 4 : 9;
    for (let i = 0; i < spikes; i++) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.22 + (i % 3) * 0.08, 5), this.glow);
      c.position.set(Math.sin(i * 2.4) * 0.28, 1.35 + (i % 4) * 0.12, Math.cos(i * 2.1) * 0.12);
      c.rotation.set(Math.sin(i) * 0.5, 0, Math.cos(i * 1.7) * 0.7);
      this.group.add(c);
      this.crystals.push(c);
    }
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 4.2, 6, 1, true), new THREE.MeshBasicMaterial({ color: 0xbff3ff, transparent: true, opacity: 0.0, depthWrite: false }));
    this.beacon.position.y = 3.6;
    this.group.add(this.beacon);
  }

  /** Selects the level of detail of both figures from the distance to the viewer. */
  setDistance(distance: number): void {
    this.live.updateLod(distance);
    this.stone.updateLod(distance);
  }

  /** 0 = stone, 1 = fully living. */
  setThaw(t: number): void {
    this.thaw = Math.max(0, Math.min(1, t));
    this.live.group.visible = this.thaw > 0.02;
    this.stone.setStoneOpacity(1 - this.thaw);
    this.stone.group.visible = this.thaw < 0.99;
    this.glow.opacity = 0.85 * (1 - this.thaw) + Math.sin(this.thaw * Math.PI) * 0.6;
  }

  /** Living survivor eases from the frozen pose into a relaxed stance. */
  wake(t: number): void {
    const e = Math.max(0, Math.min(1, t));
    const from = stonePose(this.def.pose);
    const p: Pose = { ...NEUTRAL_POSE };
    for (const k of Object.keys(p) as Array<keyof Pose>) p[k] = from[k] + (NEUTRAL_POSE[k] - from[k]) * e;
    this.live.applyPose(p);
  }

  /** Visibility cue for discovered but unrevived statues. */
  setStatus(s: PetrifiedStatus, time: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(time * 2 + this.def.appearanceSeed);
    (this.beacon.material as THREE.MeshBasicMaterial).opacity = s === 'hidden' ? 0 : 0.06 + 0.08 * pulse;
    for (const c of this.crystals) c.scale.setScalar(1 + (s === 'hidden' ? 0 : 0.12 * pulse));
  }

  dispose(): void {
    this.group.removeFromParent();
    this.live.dispose(); this.stone.dispose();
    this.beacon.geometry.dispose(); (this.beacon.material as THREE.Material).dispose();
    for (const c of this.crystals) c.geometry.dispose();
    this.glow.dispose();
  }
}

/** Streams statue views in and out around the player (statues are heavy: ~200 meshes each). */
export class StatueField {
  readonly views = new Map<string, StatueView>();
  constructor(private readonly scene: THREE.Scene, private readonly ground: Ground, private readonly showRange = 130) {}

  sync(px: number, pz: number, defs: readonly PetrifiedDef[], statusOf: (id: string) => PetrifiedStatus, time: number): void {
    for (const d of defs) {
      const st = statusOf(d.id);
      const dist = Math.hypot(d.x - px, d.z - pz);
      const view = this.views.get(d.id);
      if (st === 'revived' || dist > this.showRange * 1.25) {
        if (view) { view.dispose(); this.views.delete(d.id); }
        continue;
      }
      if (!view && dist <= this.showRange) {
        const v = new StatueView(d, this.ground);
        this.scene.add(v.group);
        this.views.set(d.id, v);
      }
      const shown = this.views.get(d.id);
      shown?.setDistance(dist);
      shown?.setStatus(st, time);
    }
  }
  get(id: string): StatueView | undefined { return this.views.get(id); }
  dispose(): void { for (const v of this.views.values()) v.dispose(); this.views.clear(); }
}

interface SiteBuild { group: THREE.Group; disposables: Array<{ dispose(): void }> }

/** Renders ruins, abandoned cities, research stations, caches, clues, resource patches and supply crates. */
export class SiteField {
  private readonly built = new Map<string, SiteBuild>();
  private readonly crateMeshes = new Map<string, THREE.Mesh>();
  private readonly shared: Array<{ dispose(): void }> = [];
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly stone = new THREE.MeshStandardMaterial({ color: 0x8b8880, roughness: 0.95 });
  private readonly moss = new THREE.MeshStandardMaterial({ color: 0x5f6f4b, roughness: 1 });
  private readonly wood = new THREE.MeshStandardMaterial({ color: 0x6d4c2d, roughness: 0.9 });
  private readonly glint = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.8 });
  private readonly glass = new THREE.MeshStandardMaterial({ color: 0x7fd6c2, emissive: 0x2a7f6c, emissiveIntensity: 0.9, roughness: 0.2 });
  private readonly cloth = new THREE.MeshStandardMaterial({ color: 0xb04a3a, roughness: 0.9 });
  private readonly crystal = new THREE.MeshStandardMaterial({ color: 0xf0b25a, emissive: 0xb86a1b, emissiveIntensity: 0.8, roughness: 0.4 });
  private time = 0;

  constructor(private readonly scene: THREE.Scene, private readonly ground: Ground, private readonly range = 280) {
    this.shared.push(this.box, this.stone, this.moss, this.wood, this.glint, this.glass, this.cloth, this.crystal);
  }

  sync(px: number, pz: number, sites: readonly SiteDef[], discovered: (id: string) => boolean, searched: (id: string) => boolean,
    crates: ReadonlyArray<{ def: CrateDef; state: CrateState; x: number; z: number }>, dt: number): void {
    this.time += dt;
    for (const s of sites) {
      const d = Math.hypot(s.x - px, s.z - pz);
      const b = this.built.get(s.id);
      if (d > this.range * 1.3) { if (b) this.destroy(s.id, b); continue; }
      if (!b && d <= this.range) this.build(s);
      const cur = this.built.get(s.id);
      if (cur) {
        // Undiscovered caches stay buried and unmarked; everything else is visible from afar.
        cur.group.visible = !(s.kind === 'cache' && searched(s.id));
        const marker = cur.group.getObjectByName('marker');
        if (marker) { marker.visible = discovered(s.id) && !searched(s.id); marker.rotation.y = this.time * 1.4; marker.position.y = 1.6 + Math.sin(this.time * 2) * 0.12; }
        const g = cur.group.getObjectByName('glint');
        if (g) g.visible = !searched(s.id);
      }
    }
    for (const c of crates) {
      let m = this.crateMeshes.get(c.def.id);
      const near = Math.hypot(c.x - px, c.z - pz) <= this.range;
      if (!near || c.state !== 'ground') { if (m) { m.visible = false; } if (!near || c.state === 'delivered') continue; }
      if (!m) {
        m = new THREE.Mesh(this.box, this.wood);
        m.scale.set(0.9, 0.62, 0.62);
        m.castShadow = true; m.receiveShadow = true;
        this.scene.add(m);
        this.crateMeshes.set(c.def.id, m);
      }
      m.visible = c.state === 'ground';
      m.position.set(c.x, this.ground(c.x, c.z) + 0.31, c.z);
    }
  }

  private build(s: SiteDef): void {
    const group = new THREE.Group();
    group.position.set(s.x, this.ground(s.x, s.z), s.z);
    const disposables: Array<{ dispose(): void }> = [];
    const add = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, parent: THREE.Object3D = group): THREE.Mesh => {
      const m = new THREE.Mesh(this.box, mat);
      m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    for (const p of s.pieces) {
      const gy = this.ground(s.x + p.dx, s.z + p.dz) - group.position.y;
      if (s.kind === 'city') {
        add(this.stone, p.w, p.h, 0.4, p.dx, gy + p.h / 2, p.dz, p.rot);
        add(this.stone, 0.4, p.h * 0.8, p.d, p.dx + Math.cos(p.rot) * p.w * 0.5, gy + p.h * 0.4, p.dz - Math.sin(p.rot) * p.w * 0.5, p.rot);
        add(this.wood, p.w * 0.6, 0.15, p.d * 0.6, p.dx, gy + 0.5, p.dz, p.rot); // table or bench
      } else {
        add(this.stone, p.w, p.h, p.d, p.dx, gy + p.h / 2, p.dz, p.rot);
        if (p.h > 2.4) add(this.moss, p.w * 0.55, 0.18, p.d * 0.55, p.dx, gy + p.h + 0.05, p.dz, p.rot);
      }
    }
    switch (s.kind) {
      case 'research': {
        add(this.wood, 2.4, 0.9, 1.2, 0, 0.45, 0);
        add(this.glass, 0.25, 0.4, 0.25, -0.5, 1.1, 0); add(this.glass, 0.2, 0.3, 0.2, 0.2, 1.05, 0.1);
        add(this.cloth, 0.05, 2.4, 0.05, 2, 1.2, 1.4); add(this.cloth, 0.8, 0.5, 0.04, 2.4, 2.2, 1.4);
        break;
      }
      case 'cache': {
        const mound = add(this.moss, 1.3, 0.35, 1.0, 0, 0.1, 0);
        mound.rotation.y = 0.3;
        add(this.wood, 0.5, 0.3, 0.4, 0.1, 0.35, 0.05, 0.4);
        const g = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), this.glint);
        g.name = 'glint'; g.position.y = 0.9; group.add(g); disposables.push(g.geometry);
        break;
      }
      case 'clue': {
        add(this.stone, 0.5, 0.35, 0.5, 0, 0.18, 0); add(this.stone, 0.4, 0.3, 0.4, 0.05, 0.5, 0.02, 0.5); add(this.stone, 0.3, 0.25, 0.3, 0, 0.78, 0, 1);
        add(this.wood, 0.06, 2.2, 0.06, 0.9, 1.1, 0); add(this.cloth, 0.7, 0.45, 0.03, 1.25, 1.9, 0);
        break;
      }
      case 'resource': {
        for (let i = 0; i < 6; i++) {
          const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7 + (i % 3) * 0.25, 5), this.crystal);
          c.position.set(Math.sin(i * 1.7) * 0.9, 0.35, Math.cos(i * 2.3) * 0.9); c.rotation.z = Math.sin(i) * 0.35; group.add(c); disposables.push(c.geometry);
        }
        break;
      }
      default: break;
    }
    if (s.kind !== 'cache') {
      const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), this.glint);
      marker.name = 'marker'; marker.visible = false; group.add(marker); disposables.push(marker.geometry);
    }
    this.scene.add(group);
    this.built.set(s.id, { group, disposables });
  }

  private destroy(id: string, b: SiteBuild): void {
    b.group.removeFromParent();
    for (const d of b.disposables) d.dispose();
    this.built.delete(id);
  }

  dispose(): void {
    for (const [id, b] of [...this.built]) this.destroy(id, b);
    for (const m of this.crateMeshes.values()) m.removeFromParent();
    this.crateMeshes.clear();
    for (const d of this.shared) d.dispose();
  }
}

/** Short-lived glowing particle burst used by the revival sequence and discoveries. */
export class BurstFx {
  private readonly points: THREE.Points;
  private readonly positions: Float32Array;
  private readonly velocity: Float32Array;
  private age = 0;
  private life = 0;
  private readonly count = 90;

  constructor(scene: THREE.Scene) {
    this.positions = new Float32Array(this.count * 3);
    this.velocity = new Float32Array(this.count * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xbff3ff, size: 0.16, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
  }

  start(x: number, y: number, z: number, seconds: number, color = 0xbff3ff): void {
    for (let i = 0; i < this.count; i++) {
      const a = (i / this.count) * Math.PI * 2 * 5;
      const r = 0.2 + (i % 9) * 0.07;
      this.positions[i * 3] = x + Math.cos(a) * r; this.positions[i * 3 + 1] = y + (i % 17) * 0.1; this.positions[i * 3 + 2] = z + Math.sin(a) * r;
      this.velocity[i * 3] = Math.cos(a) * 0.25; this.velocity[i * 3 + 1] = 0.5 + (i % 5) * 0.25; this.velocity[i * 3 + 2] = Math.sin(a) * 0.25;
    }
    (this.points.material as THREE.PointsMaterial).color.set(color);
    this.age = 0; this.life = seconds; this.points.visible = true;
  }

  update(dt: number): void {
    if (!this.points.visible) return;
    this.age += dt;
    const k = this.age / this.life;
    if (k >= 1) { this.points.visible = false; return; }
    for (let i = 0; i < this.count * 3; i++) this.positions[i] = (this.positions[i] ?? 0) + (this.velocity[i] ?? 0) * dt;
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.material as THREE.PointsMaterial).opacity = Math.sin(Math.min(1, k) * Math.PI) * 0.95;
  }

  dispose(): void { this.points.removeFromParent(); this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); }
}
