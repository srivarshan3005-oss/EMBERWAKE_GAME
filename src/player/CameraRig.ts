import * as THREE from 'three';
import { clamp, damp } from '@/core/math';
import type { Vec3 } from '@/shared/types';

export type ViewMode = 'third' | 'first';

const MIN_DIST = 2.2;
const MAX_DIST = 9;

/** Third/first-person camera with terrain avoidance. Yaw 0 looks toward -Z; pitch > 0 looks up. */
export class CameraRig {
  yaw = 0;
  pitch = 0.15;
  mode: ViewMode = 'third';
  private distance = 5;
  private currentDistance = 5;
  private readonly pivot = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  get targetDistance(): number {
    return this.distance;
  }

  toggleMode(): void {
    this.mode = this.mode === 'third' ? 'first' : 'third';
  }

  /** Look + zoom input. dx/dy in radians (mouse right/down are positive). */
  applyInput(dx: number, dy: number, zoom: number): void {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, -1.35, 1.35);
    if (zoom !== 0) this.distance = clamp(this.distance + zoom * 0.7, MIN_DIST, MAX_DIST);
  }

  update(dt: number, target: Vec3, eyeHeight: number, groundAt: (x: number, z: number) => number): void {
    this.currentDistance += (this.distance - this.currentDistance) * damp(10, dt);
    if (this.mode === 'first') {
      this.camera.position.set(target.x, target.y + eyeHeight, target.z);
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      return;
    }
    this.pivot.set(target.x, target.y + 1.55, target.z);
    const cp = Math.cos(this.pitch);
    this.desired.set(
      this.pivot.x + Math.sin(this.yaw) * cp * this.currentDistance,
      this.pivot.y - Math.sin(this.pitch) * this.currentDistance,
      this.pivot.z + Math.cos(this.yaw) * cp * this.currentDistance,
    );
    const floor = groundAt(this.desired.x, this.desired.z) + 0.6;
    if (this.desired.y < floor) this.desired.y = floor;
    this.camera.position.copy(this.desired);
    this.camera.lookAt(this.pivot);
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
