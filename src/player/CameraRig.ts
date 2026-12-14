import * as THREE from 'three';
import { clamp, damp } from '@/core/math';
import { runtimeSettings } from '@/config/runtimeSettings';
import type { Vec3 } from '@/shared/types';

export type ViewMode = 'third' | 'first';

const MIN_DIST = 2.2;
const MAX_DIST = 9;
const BASE_FOV = 70;

/** A scripted camera placement (interaction framing, cinematics, portrait). */
export interface CameraShot {
  x: number; y: number; z: number;
  lx: number; ly: number; lz: number;
  fov?: number;
}

/**
 * Third/first-person camera. Yaw 0 looks toward -Z; pitch > 0 looks up.
 * Adds terrain/feature collision, smooth first<->third transitions, look sensitivity,
 * scripted shots (interaction + cinematic blending), sprint FOV and impact shake.
 */
export class CameraRig {
  yaw = 0;
  pitch = 0.15;
  mode: ViewMode = 'third';
  /** Multiplier on look input (mouse and touch). */
  sensitivity = 1;
  invertY = false;
  /** Seconds for first<->third transitions; 0 switches instantly. */
  viewTransitionSeconds = 0;
  /** Extra solid test beyond terrain (trees, rocks). Return true when the point is inside a solid. */
  occluded: ((x: number, y: number, z: number) => boolean) | null = null;
  /** 0..1 where 1 is fully third-person. */
  viewBlend = 1;
  /** Whether the camera is currently pulled in by geometry. */
  colliding = false;
  private distance = 5;
  private currentDistance = 5;
  private fovGoal = BASE_FOV;
  private shot: CameraShot | null = null;
  private lastShot: CameraShot | null = null;
  private shotWeight = 0;
  private shotRate = 4;
  private shake = 0;
  private time = 0;
  private readonly pivot = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly shotPos = new THREE.Vector3();
  private readonly shotLook = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    this.viewBlend = this.mode === 'third' ? 1 : 0;
  }

  get targetDistance(): number { return this.distance; }
  get shotActive(): boolean { return this.shot !== null || this.shotWeight > 0.002; }

  toggleMode(): void { this.mode = this.mode === 'third' ? 'first' : 'third'; }

  /** Look + zoom input. dx/dy in radians (mouse right/down are positive). */
  applyInput(dx: number, dy: number, zoom: number): void {
    const s = this.sensitivity * clamp(runtimeSettings.cameraMotion, 0, 1);
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch - dy * s * (this.invertY ? -1 : 1), -1.35, 1.35);
    if (zoom !== 0) this.distance = clamp(this.distance + zoom * 0.7, MIN_DIST, MAX_DIST);
  }

  /** Smoothly frames a scripted shot; pass `rate` for how quickly it blends in. */
  setShot(shot: CameraShot | null, rate = 4): void {
    this.shot = shot;
    if (shot) this.lastShot = shot;
    this.shotRate = rate;
    if (shot && this.shotWeight <= 0.002) this.shotPos.set(shot.x, shot.y, shot.z);
  }
  /** Updates the active shot's placement without restarting the blend. */
  updateShot(shot: CameraShot): void { this.shot = shot; this.lastShot = shot; }

  /** Sets the preferred third-person distance (clamped); used by saved camera settings. */
  setDistance(d: number): void { this.distance = clamp(d, MIN_DIST, MAX_DIST); }
  get zoomRange(): { min: number; max: number } { return { min: MIN_DIST, max: MAX_DIST }; }

  setFov(fov: number): void { this.fovGoal = fov; }
  addShake(amount: number): void { this.shake = Math.min(1, this.shake + amount); }

  update(dt: number, target: Vec3, eyeHeight: number, groundAt: (x: number, z: number) => number, sprinting = false): void {
    this.time += dt;
    this.currentDistance += (this.distance - this.currentDistance) * damp(10, dt);
    const goal = this.mode === 'third' ? 1 : 0;
    if (this.viewTransitionSeconds <= 0) this.viewBlend = goal;
    else this.viewBlend += clamp(goal - this.viewBlend, -dt / this.viewTransitionSeconds, dt / this.viewTransitionSeconds);

    const cp = Math.cos(this.pitch);
    this.eye.set(target.x, target.y + eyeHeight, target.z);
    this.dir.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);

    // Third-person desired position with collision march.
    this.pivot.set(target.x, target.y + 1.55, target.z);
    this.desired.set(
      this.pivot.x + Math.sin(this.yaw) * cp * this.distance,
      this.pivot.y - Math.sin(this.pitch) * this.distance,
      this.pivot.z + Math.cos(this.yaw) * cp * this.distance,
    );
    const limit = this.collisionLimit(groundAt);
    this.colliding = limit < this.distance - 0.05;
    const wanted = Math.min(this.currentDistance, limit);
    if (wanted < this.currentDistance) this.currentDistance = wanted;
    this.desired.set(
      this.pivot.x + Math.sin(this.yaw) * cp * this.currentDistance,
      this.pivot.y - Math.sin(this.pitch) * this.currentDistance,
      this.pivot.z + Math.cos(this.yaw) * cp * this.currentDistance,
    );
    const floor = groundAt(this.desired.x, this.desired.z) + 0.6;
    if (this.desired.y < floor) this.desired.y = floor;

    const b = this.viewBlend;
    const pos = this.shotPos;
    const lookAt = this.look;
    if (b <= 0.001) {
      pos.copy(this.eye);
      lookAt.copy(this.eye).addScaledVector(this.dir, 10);
    } else {
      pos.copy(this.eye).lerp(this.desired, b);
      lookAt.copy(this.eye).addScaledVector(this.dir, 10).lerp(this.pivot, b);
    }

    // Scripted shot blend (interaction, portrait, cinematic).
    const shotGoal = this.shot ? 1 : 0;
    this.shotWeight += (shotGoal - this.shotWeight) * damp(this.shotRate, dt);
    if (this.shotWeight < 0.002 && !this.shot) this.shotWeight = 0;
    const active = this.shot ?? this.lastShot;
    if (active && this.shotWeight > 0) {
      const w = this.shotWeight;
      this.shotLook.set(active.lx, active.ly, active.lz);
      pos.lerp(this.desired.set(active.x, active.y, active.z), w);
      lookAt.lerp(this.shotLook, w);
      if (this.shot?.fov) this.fovGoal = this.shot.fov;
    }

    // Impact shake.
    if (this.shake > 0.002) {
      const s = this.shake * 0.12;
      pos.x += Math.sin(this.time * 61) * s; pos.y += Math.sin(this.time * 53 + 1) * s; pos.z += Math.cos(this.time * 47) * s;
      this.shake *= Math.exp(-dt * 6);
    } else this.shake = 0;

    this.camera.position.copy(pos);
    if (b <= 0.001 && this.shotWeight === 0) this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    else this.camera.lookAt(lookAt);

    // FOV: sprint widens slightly, shots may request their own.
    const fovTarget = this.shotWeight > 0.5 ? this.fovGoal : BASE_FOV + (sprinting ? 7 : 0);
    if (Math.abs(this.camera.fov - fovTarget) > 0.05) {
      this.camera.fov += (fovTarget - this.camera.fov) * damp(6, dt);
      this.camera.updateProjectionMatrix();
    }
    if (!this.shot) this.fovGoal = BASE_FOV;
  }

  /** Largest distance along the pivot->desired ray that stays clear of terrain and solids. */
  private collisionLimit(groundAt: (x: number, z: number) => number): number {
    const steps = 12;
    const px = this.pivot.x; const py = this.pivot.y; const pz = this.pivot.z;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = px + (this.desired.x - px) * t;
      const y = py + (this.desired.y - py) * t;
      const z = pz + (this.desired.z - pz) * t;
      const solid = y < groundAt(x, z) + 0.3 || (this.occluded?.(x, y, z) ?? false);
      if (solid) return Math.max(0.9, this.distance * ((i - 1) / steps) - 0.15);
    }
    return this.distance;
  }

  /** Slow, close orbit around the survivor, used for the 3D title/lobby presentation. */
  orbit(time: number, center: Vec3, groundAt: (x: number, z: number) => number): void {
    const a = time * 0.105;
    const r = 10.5;
    const x = center.x + Math.sin(a) * r;
    const z = center.z + Math.cos(a) * r;
    this.camera.position.set(x, Math.max(groundAt(x, z) + 3.8, center.y + 4.1), z);
    this.camera.lookAt(center.x, center.y + 1.15, center.z);
  }
}
