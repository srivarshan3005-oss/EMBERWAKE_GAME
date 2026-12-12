import type { Vec3 } from '../types';

export interface PlayerSnapshot {
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  grounded: boolean;
  swimming: boolean;
  sprinting: boolean;
}

/**
 * The ONE player controller. Other systems never move the player directly;
 * they use the hooks below (locks, speed modifiers, sprint gating).
 */
export interface IPlayerService {
  /** Feet position. Live object — read only, do not mutate. */
  readonly position: Readonly<Vec3>;
  /** Body facing (radians, 0 faces -Z). */
  readonly yaw: number;
  /** Camera/look direction (radians, 0 faces -Z). Use this for "what is the player looking at". */
  readonly lookYaw: number;
  readonly eyeHeight: number;
  readonly grounded: boolean;
  readonly swimming: boolean;
  readonly sprinting: boolean;
  readonly isMoving: boolean;

  getSnapshot(): PlayerSnapshot;
  /** Teleport to (x, z) and snap to the ground there. */
  teleportTo(x: number, z: number, y?: number): void;
  /** Apply a bounded world-space impulse, used by traversal and vehicle dismounts. */
  applyImpulse(x: number, y: number, z: number): void;

  /** Disable movement/look while a UI panel is open. Multiple owners stack; movement resumes when all unlock. */
  lockControls(owner: string): void;
  unlockControls(owner: string): void;
  readonly controlsLocked: boolean;

  /** Multiplier on walk/sprint speed (e.g. 0.6 when encumbered). Pass 1 to clear. Modifiers multiply. */
  setSpeedModifier(source: string, multiplier: number): void;
  /** Survival can block sprinting (e.g. exhausted). */
  setSprintBlocked(source: string, blocked: boolean): void;
}
