/** Pure vaulting and climbing logic layered on the walking motor. No Three.js, no DOM. */
import type { MotorState } from '@/player/PlayerMotor';

export const TRAVERSAL = {
  vaultMinRise: 0.55,
  vaultMaxRise: 1.35,
  climbMinRise: 1.3,
  climbMaxRise: 7,
  climbUpSpeed: 2.2,
  climbDownSpeed: 2.6,
  climbStaminaPerSecond: 6,
  mantleSeconds: 0.5,
  blockedSecondsToClimb: 0.18,
} as const;

export interface TraversalWorld {
  getHeightAt(x: number, z: number): number;
  /** Highest solid surface at a point: terrain or the top of a low feature such as a rock. */
  obstacleTopAt(x: number, z: number): number;
}

export interface TraversalInput {
  /** Unit world-space move direction; zero when there is no move intent. */
  wishX: number;
  wishZ: number;
  moveMag: number;
  jumpPressed: boolean;
  jumpHeld: boolean;
  crouchHeld: boolean;
  grounded: boolean;
  swimming: boolean;
  locked: boolean;
  carrying: boolean;
  staminaOk: boolean;
}

export type TraversalMode = 'none' | 'vault' | 'climb' | 'mantle';
export interface TraversalResult { staminaCost: number; tooHigh: boolean; started: TraversalMode | null }

export class Traversal {
  mode: TraversalMode = 'none';
  /** -1 down, 0 holding, 1 up (valid while climbing). */
  climbDir = 0;
  /** 0..1 progress for vault and mantle. */
  progress = 0;
  private blocked = 0;
  private dirX = 0;
  private dirZ = -1;
  private sx = 0; private sy = 0; private sz = 0;
  private tx = 0; private ty = 0; private tz = 0;
  private dur = 0.5;
  private topY = 0;
  private tooHighLatch = false;

  get active(): boolean { return this.mode !== 'none'; }

  cancel(): void { this.mode = 'none'; this.progress = 0; this.climbDir = 0; this.blocked = 0; }

  step(dt: number, m: MotorState, input: TraversalInput, world: TraversalWorld): TraversalResult {
    const out: TraversalResult = { staminaCost: 0, tooHigh: false, started: null };
    if (input.locked || input.swimming) {
      if (this.active) this.release(m, false);
      this.blocked = 0;
      return out;
    }
    switch (this.mode) {
      case 'vault': this.stepVault(dt, m); return out;
      case 'mantle': this.stepMantle(dt, m); return out;
      case 'climb': return this.stepClimb(dt, m, input, world, out);
      default: break;
    }
    if (input.moveMag < 0.3 || input.carrying) { this.blocked = 0; this.tooHighLatch = false; return out; }
    const dx = input.wishX; const dz = input.wishZ;

    // Vault: jump toward a low obstacle or ledge.
    const rise = Math.max(world.obstacleTopAt(m.x + dx * 0.55, m.z + dz * 0.55), world.obstacleTopAt(m.x + dx * 0.9, m.z + dz * 0.9)) - m.y;
    if (input.jumpPressed && input.grounded && rise >= TRAVERSAL.vaultMinRise && rise <= TRAVERSAL.vaultMaxRise) {
      for (let d = 1.3; d <= 3.4; d += 0.3) {
        const px = m.x + dx * d; const pz = m.z + dz * d;
        const ground = world.getHeightAt(px, pz);
        if (world.obstacleTopAt(px, pz) <= ground + 0.05 && Math.abs(ground - m.y) <= TRAVERSAL.vaultMaxRise + 0.1) {
          this.begin('vault', m, dx, dz, px, ground, pz, 0.42 + d * 0.06);
          out.started = 'vault';
          return out;
        }
      }
    }

    // Climb: push into a cliff the walking motor cannot step up.
    const wallRise = world.getHeightAt(m.x + dx * 0.9, m.z + dz * 0.9) - m.y;
    if (input.grounded && wallRise > TRAVERSAL.climbMinRise && Math.hypot(m.vx, m.vz) < 1.8) {
      this.blocked += dt;
      if (this.blocked >= TRAVERSAL.blockedSecondsToClimb) {
        const top = this.findLedge(m, dx, dz, world);
        if (top && input.staminaOk) {
          this.dirX = dx; this.dirZ = dz; this.topY = top.y; this.tx = top.x; this.tz = top.z; this.ty = top.y;
          this.begin('climb', m, dx, dz, m.x, m.y, m.z, 1);
          out.started = 'climb';
        } else if (!top && !this.tooHighLatch) {
          this.tooHighLatch = true;
          out.tooHigh = true;
        }
      }
    } else {
      this.blocked = Math.max(0, this.blocked - dt * 2);
      if (wallRise <= TRAVERSAL.climbMinRise) this.tooHighLatch = false;
    }
    return out;
  }

  private findLedge(m: MotorState, dx: number, dz: number, world: TraversalWorld): { x: number; y: number; z: number } | null {
    for (let d = 0.9; d <= 3.6; d += 0.25) {
      const px = m.x + dx * d; const pz = m.z + dz * d;
      const h = world.getHeightAt(px, pz);
      if (h <= m.y + TRAVERSAL.climbMinRise) continue;
      if (h > m.y + TRAVERSAL.climbMaxRise) return null;
      const next = world.getHeightAt(px + dx * 0.5, pz + dz * 0.5);
      if (Math.abs(next - h) < 0.7) return { x: px + dx * 0.35, y: h, z: pz + dz * 0.35 };
    }
    return null;
  }

  private begin(mode: TraversalMode, m: MotorState, dx: number, dz: number, tx: number, ty: number, tz: number, dur: number): void {
    this.mode = mode; this.progress = 0; this.dur = dur; this.dirX = dx; this.dirZ = dz;
    this.sx = m.x; this.sy = m.y; this.sz = m.z;
    if (mode === 'vault') { this.tx = tx; this.ty = ty; this.tz = tz; }
    m.vx = m.vz = m.vy = 0; m.grounded = false; m.sprinting = false;
    m.yaw = Math.atan2(-dx, -dz);
  }

  private stepVault(dt: number, m: MotorState): void {
    this.progress = Math.min(1, this.progress + dt / this.dur);
    const t = this.progress;
    const e = t * t * (3 - 2 * t);
    m.x = this.sx + (this.tx - this.sx) * e; m.z = this.sz + (this.tz - this.sz) * e;
    m.y = this.sy + (this.ty - this.sy) * e + Math.sin(Math.PI * t) * 0.55;
    m.vx = m.vz = m.vy = 0;
    if (t >= 1) this.release(m, true, 0.4);
  }

  private stepMantle(dt: number, m: MotorState): void {
    this.progress = Math.min(1, this.progress + dt / TRAVERSAL.mantleSeconds);
    const e = this.progress * this.progress * (3 - 2 * this.progress);
    m.x = this.sx + (this.tx - this.sx) * e; m.z = this.sz + (this.tz - this.sz) * e;
    m.y = this.sy + (this.ty - this.sy) * e + Math.sin(Math.PI * this.progress) * 0.18;
    m.vx = m.vz = m.vy = 0;
    if (this.progress >= 1) this.release(m, true, 0.6);
  }

  private stepClimb(dt: number, m: MotorState, input: TraversalInput, world: TraversalWorld, out: TraversalResult): TraversalResult {
    const forward = input.moveMag > 0.2 && input.wishX * this.dirX + input.wishZ * this.dirZ > 0.3;
    const back = input.moveMag > 0.2 && input.wishX * this.dirX + input.wishZ * this.dirZ < -0.3;
    if (input.jumpPressed) { // leap away from the wall
      this.release(m, false);
      m.vx = -this.dirX * 4.5; m.vz = -this.dirZ * 4.5; m.vy = 5.5;
      return out;
    }
    this.climbDir = input.crouchHeld || back ? -1 : forward || input.jumpHeld ? 1 : 0;
    if (this.climbDir > 0 && !input.staminaOk) { this.release(m, false); return out; }
    if (this.climbDir > 0) { m.y += TRAVERSAL.climbUpSpeed * dt; out.staminaCost = TRAVERSAL.climbStaminaPerSecond * dt; }
    else if (this.climbDir < 0) m.y -= TRAVERSAL.climbDownSpeed * dt;
    m.vx = m.vz = m.vy = 0; m.grounded = false;
    const ground = world.getHeightAt(m.x, m.z);
    if (this.climbDir < 0 && m.y <= ground + 0.02) { m.y = ground; this.release(m, true, 0); return out; }
    if (m.y >= this.topY - 0.1) {
      this.mode = 'mantle'; this.progress = 0; this.sx = m.x; this.sy = m.y; this.sz = m.z; this.climbDir = 0;
      this.ty = this.topY;
    }
    return out;
  }

  private release(m: MotorState, grounded: boolean, exitSpeed = 0): void {
    this.mode = 'none'; this.progress = 0; this.climbDir = 0; this.blocked = 0;
    m.grounded = grounded;
    m.vx = this.dirX * exitSpeed; m.vz = this.dirZ * exitSpeed; m.vy = 0;
  }
}
