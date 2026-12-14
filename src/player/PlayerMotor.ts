import { angleDelta, clamp, damp } from '@/core/math';

export interface MotorWorld {
  getHeightAt(x: number, z: number): number;
  readonly waterLevel: number;
  readonly halfSize: number;
}

export interface MotorInput {
  /** Right (+) / left (-), [-1, 1]. */
  moveX: number;
  /** Forward (+) / back (-), [-1, 1]. */
  moveZ: number;
  /** Camera yaw; movement is camera-relative. yaw 0 faces -Z. */
  cameraYaw: number;
  sprint: boolean;
  jump: boolean;
  crouch?: boolean;
  /** While swimming, descend below the surface. */
  dive?: boolean;
}

export interface MotorState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Body facing. */
  yaw: number;
  grounded: boolean;
  swimming: boolean;
  sprinting: boolean;
  moving: boolean;
  crouched: boolean;
  diving: boolean;
}

export interface MotorModifiers {
  speedMultiplier: number;
  sprintAllowed: boolean;
}

export const MOTOR = {
  walkSpeed: 4.6,
  sprintSpeed: 7.8,
  swimSpeed: 2.8,
  wadeFactor: 0.7,
  jumpSpeed: 7.2,
  gravity: 24,
  terminalFall: 45,
  groundAccel: 14,
  airAccel: 3,
  /** Maximum walkable terrain slope (rise/run). 1.2 ~ 50 degrees. */
  maxSlope: 1.2,
  stepHeight: 0.45,
  snapDown: 0.4,
  /** Water deeper than this at the feet means swimming. */
  swimDepth: 1.1,
  borderMargin: 6,
  turnRate: 14,
} as const;

export function createMotorState(x: number, y: number, z: number): MotorState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, grounded: false, swimming: false, sprinting: false, moving: false, crouched: false, diving: false };
}

/** Pure character physics: no DOM, no Three.js. Deterministic for a given input stream. */
export function stepMotor(s: MotorState, input: MotorInput, world: MotorWorld, mods: MotorModifiers, dt: number): void {
  const groundHere = world.getHeightAt(s.x, s.z);
  const depth = world.waterLevel - groundHere;
  s.swimming = depth > MOTOR.swimDepth;
  const wading = !s.swimming && depth > 0.3;

  // Wish direction (camera-relative). Forward f = (-sin yaw, -cos yaw), right r = (cos yaw, -sin yaw).
  const sin = Math.sin(input.cameraYaw);
  const cos = Math.cos(input.cameraYaw);
  let wx = cos * input.moveX - sin * input.moveZ;
  let wz = -sin * input.moveX - cos * input.moveZ;
  const wlen = Math.hypot(wx, wz);
  if (wlen > 1) {
    wx /= wlen;
    wz /= wlen;
  }
  s.moving = wlen > 0.05;
  s.crouched = Boolean(input.crouch && s.grounded && !s.swimming);
  s.diving = Boolean(input.dive && s.swimming);
  s.sprinting = input.sprint && s.moving && !s.swimming && !s.crouched && mods.sprintAllowed;

  let speed = s.swimming ? MOTOR.swimSpeed : s.sprinting ? MOTOR.sprintSpeed : s.crouched ? MOTOR.walkSpeed * 0.42 : MOTOR.walkSpeed;
  if (wading) speed *= MOTOR.wadeFactor;
  if (s.diving) speed *= 0.85;
  speed *= mods.speedMultiplier;

  const rate = s.grounded || s.swimming ? MOTOR.groundAccel : MOTOR.airAccel;
  const k = damp(rate, dt);
  s.vx += (wx * speed - s.vx) * k;
  s.vz += (wz * speed - s.vz) * k;

  if (s.moving) s.yaw += angleDelta(s.yaw, Math.atan2(-wx, -wz)) * damp(MOTOR.turnRate, dt);

  // --- horizontal move with slope/step blocking ---
  const tryMove = (nx: number, nz: number): boolean => {
    const dist = Math.hypot(nx - s.x, nz - s.z);
    if (dist < 1e-6) return true;
    const gNew = world.getHeightAt(nx, nz);
    const climb = gNew - s.y;
    if (climb <= MOTOR.stepHeight) return true;
    const slope = (gNew - groundHere) / dist;
    return s.grounded && slope <= MOTOR.maxSlope;
  };
  const nx = s.x + s.vx * dt;
  const nz = s.z + s.vz * dt;
  if (tryMove(nx, nz)) {
    s.x = nx;
    s.z = nz;
  } else if (tryMove(nx, s.z)) {
    s.x = nx;
    s.vz = 0;
  } else if (tryMove(s.x, nz)) {
    s.z = nz;
    s.vx = 0;
  } else {
    s.vx = s.vz = 0;
  }
  const limit = world.halfSize - MOTOR.borderMargin;
  s.x = clamp(s.x, -limit, limit);
  s.z = clamp(s.z, -limit, limit);

  // --- vertical ---
  const ground = world.getHeightAt(s.x, s.z);
  if (s.swimming) {
    s.grounded = false;
    const target = s.diving ? Math.max(ground + 0.1, world.waterLevel - 3.4) : world.waterLevel - 1.0; // surface keeps the head above water
    s.vy += (input.jump ? 5 : (target - s.y) * 6 - s.vy * 0.5) * dt * 4;
    s.vy = clamp(s.vy, -6, 6);
    s.y = Math.max(s.y + s.vy * dt, ground);
  } else {
    const wasGrounded = s.grounded;
    if (wasGrounded && input.jump) {
      s.vy = MOTOR.jumpSpeed;
      s.grounded = false;
    }
    s.vy = Math.max(s.vy - MOTOR.gravity * dt, -MOTOR.terminalFall);
    s.y += s.vy * dt;
    if (s.y <= ground) {
      s.y = ground;
      if (s.vy < 0) s.vy = 0;
      s.grounded = true;
    } else if (wasGrounded && s.vy <= 0 && s.y - ground <= MOTOR.snapDown) {
      s.y = ground; // stick to descending slopes
      s.vy = 0;
      s.grounded = true;
    } else {
      s.grounded = false;
    }
  }
}
