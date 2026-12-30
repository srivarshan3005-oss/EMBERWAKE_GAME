/**
 * Procedural character animation. Pure maths: no Three.js, no DOM.
 *
 * Conventions (all radians):
 *  - hip / shoulder: positive swings the limb FORWARD.
 *  - knee / elbow: positive flexes the joint (shin goes backward, forearm goes forward).
 *  - rootPitch / spine / head: positive leans or looks FORWARD/DOWN.
 *  - *Spread: positive moves the limb outward, away from the body centre line.
 *
 * The controller blends locomotion clips by weight, layers timed action clips on top
 * (upper body or full body) and applies landing squash, so transitions are always smooth.
 */

export interface Pose {
  rootY: number; rootPitch: number; rootRoll: number;
  spine: number; spineTwist: number; spineRoll: number;
  head: number; headYaw: number;
  hipL: number; hipR: number; hipSpreadL: number; hipSpreadR: number; kneeL: number; kneeR: number;
  shoulderL: number; shoulderR: number; shoulderSpreadL: number; shoulderSpreadR: number; elbowL: number; elbowR: number;
}
export type PoseKey = keyof Pose;
export const POSE_KEYS: readonly PoseKey[] = [
  'rootY', 'rootPitch', 'rootRoll', 'spine', 'spineTwist', 'spineRoll', 'head', 'headYaw',
  'hipL', 'hipR', 'hipSpreadL', 'hipSpreadR', 'kneeL', 'kneeR',
  'shoulderL', 'shoulderR', 'shoulderSpreadL', 'shoulderSpreadR', 'elbowL', 'elbowR',
];
const UPPER_KEYS: readonly PoseKey[] = [
  'spine', 'spineTwist', 'spineRoll', 'head', 'headYaw',
  'shoulderL', 'shoulderR', 'shoulderSpreadL', 'shoulderSpreadR', 'elbowL', 'elbowR',
];

export const NEUTRAL_POSE: Readonly<Pose> = Object.freeze({
  rootY: 0, rootPitch: 0, rootRoll: 0, spine: 0, spineTwist: 0, spineRoll: 0, head: 0, headYaw: 0,
  hipL: 0, hipR: 0, hipSpreadL: 0.02, hipSpreadR: 0.02, kneeL: 0, kneeR: 0,
  shoulderL: 0, shoulderR: 0, shoulderSpreadL: 0.035, shoulderSpreadR: 0.035, elbowL: 0.12, elbowR: 0.12,
});
export const createPose = (): Pose => ({ ...NEUTRAL_POSE });

export type LocomotionState =
  | 'idle' | 'walk' | 'run' | 'sprint' | 'jump' | 'fall' | 'crouch' | 'crouchWalk'
  | 'climb' | 'swim' | 'dive' | 'vault';
export type ActionState =
  | 'gather' | 'craft' | 'build' | 'interact' | 'examine' | 'revive' | 'reaction' | 'death' | 'recover' | 'celebrate';
export type AnimState = LocomotionState | ActionState;

export const LOCOMOTION_STATES: readonly LocomotionState[] = ['idle', 'walk', 'run', 'sprint', 'jump', 'fall', 'crouch', 'crouchWalk', 'climb', 'swim', 'dive', 'vault'];
export const ACTION_STATES: readonly ActionState[] = ['gather', 'craft', 'build', 'interact', 'examine', 'revive', 'reaction', 'death', 'recover', 'celebrate'];

/** Actions that move the whole body (legs included); the rest only drive the upper body. */
const FULL_BODY: ReadonlySet<ActionState> = new Set<ActionState>(['revive', 'death', 'recover', 'celebrate', 'reaction']);
/** Higher priority actions are never interrupted by a lower one that arrives within the same moment. */
export const ACTION_PRIORITY: Readonly<Record<ActionState, number>> = {
  interact: 1, examine: 2, craft: 2, build: 2, gather: 3, celebrate: 4, reaction: 5, revive: 6, recover: 7, death: 8,
};

export interface AnimInput {
  /** Horizontal speed in units/s. */
  speed: number;
  /** Vertical speed in units/s. */
  vy: number;
  grounded: boolean;
  swimming: boolean;
  diving: boolean;
  crouched: boolean;
  climbing: boolean;
  /** -1 climbing down, 0 holding, 1 climbing up. */
  climbDir: number;
  vaulting: boolean;
  carrying: boolean;
  /** Optional yaw rate in rad/s (positive turns right). Adds a banking lean while turning. */
  turnRate?: number;
}
export const IDLE_INPUT: Readonly<AnimInput> = Object.freeze({
  speed: 0, vy: 0, grounded: true, swimming: false, diving: false, crouched: false, climbing: false, climbDir: 0, vaulting: false, carrying: false,
});

export interface ActionRequest {
  state: ActionState;
  /** Clip flavour, e.g. gather: 'chop' | 'mine' | 'forage' | 'fish'. */
  variant?: string;
  /** Seconds. Use Infinity for states held until `clearAction` (death). */
  duration: number;
}

const L1 = 0.36; // hip -> knee
const L2 = 0.46; // knee -> sole
export const LEG_LENGTH = 0.82;

/**
 * Two-bone leg solver. `drop` lowers the hips, `forward` places the foot ahead of the hip.
 * Returns the hip swing and knee flex that keep the sole on the ground.
 */
export function legIK(drop: number, forward = 0): { hip: number; knee: number } {
  const d = Math.max(0.05, LEG_LENGTH - drop);
  let D = Math.hypot(forward, d);
  D = Math.min(L1 + L2 - 1e-4, Math.max(Math.abs(L1 - L2) + 1e-4, D));
  const knee = Math.PI - Math.acos(clampUnit((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2)));
  const alpha = Math.acos(clampUnit((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)));
  return { hip: Math.atan2(forward, d) + alpha, knee };
}
function clampUnit(v: number): number { return Math.max(-1, Math.min(1, v)); }
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const ease = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };

/** Distance covered by one full gait cycle (two steps) for each cyclic clip, in world units. */
export const STRIDE_LENGTH = { walk: 1.7, run: 2.1, sprint: 2.2 } as const;
/** Highest leg cadence (rad/s of gait phase, about 4 steps per second) so fast movement never looks frantic. */
export const MAX_STRIDE_OMEGA = 13;
const STRIDE_MATCH = 0.45;

/**
 * Gait phase rate for a ground speed. Starts from the original speed-based cadence and moves
 * part of the way towards true stride matching (feet moving at ground speed), capped by
 * MAX_STRIDE_OMEGA. This reduces foot sliding without making the legs flail; it cannot remove it
 * entirely at the game's high movement speeds.
 */
export function strideOmega(speed: number, w: { walk: number; run: number; sprint: number }): number {
  const v = Math.max(0, Number.isFinite(speed) ? speed : 0);
  const legacy = 3 + v * 1.15;
  const total = w.walk + w.run + w.sprint;
  if (total < 0.01) return legacy;
  const len = (w.walk * STRIDE_LENGTH.walk + w.run * STRIDE_LENGTH.run + w.sprint * STRIDE_LENGTH.sprint) / total;
  const matched = (2 * Math.PI * v) / len;
  return Math.min(Math.max(legacy, MAX_STRIDE_OMEGA), legacy + Math.max(0, matched - legacy) * STRIDE_MATCH);
}

interface ClipCtx { ph: number; time: number; speed: number; variant: string; prog: number; dir: number }

function clipIdle(o: Pose, c: ClipCtx): void {
  const b = Math.sin(c.time * 1.9);
  o.spine = 0.012 * b; o.head = 0.01 * b; o.headYaw = Math.sin(c.time * 0.5) * 0.05;
  o.shoulderSpreadL = o.shoulderSpreadR = 0.05 + 0.01 * b;
}
/** Walk/run/sprint share a gait generator with different amplitudes. */
function gait(o: Pose, ph: number, hip: number, knee: number, elbow: number, arm: number, lean: number, bob: number): void {
  const s = Math.sin(ph);
  const cl = Math.cos(ph);
  o.hipL = s * hip; o.hipR = -s * hip;
  o.kneeL = knee * 0.25 + knee * Math.max(0, cl); o.kneeR = knee * 0.25 + knee * Math.max(0, -cl);
  o.shoulderL = -s * arm; o.shoulderR = s * arm;
  o.elbowL = elbow + elbow * 0.35 * Math.max(0, -cl); o.elbowR = elbow + elbow * 0.35 * Math.max(0, cl);
  o.spine = lean; o.spineTwist = s * hip * 0.14; o.head = -lean * 0.8;
  o.rootPitch = lean * 0.2;
  o.rootY = -LEG_LENGTH * (1 - Math.cos(hip)) * 0.85 + Math.abs(Math.cos(ph)) * bob - bob * 0.5;
  o.rootRoll = s * 0.02;
}
function clipWalk(o: Pose, c: ClipCtx): void { gait(o, c.ph, 0.55, 0.65, 0.2, 0.5, 0.05, 0.035); }
function clipRun(o: Pose, c: ClipCtx): void { gait(o, c.ph, 0.85, 1.15, 1.35, 0.85, 0.2, 0.07); }
function clipSprint(o: Pose, c: ClipCtx): void { gait(o, c.ph, 1.0, 1.55, 1.65, 1.05, 0.34, 0.09); o.shoulderSpreadL = o.shoulderSpreadR = 0.02; }
function clipJump(o: Pose): void {
  o.hipL = 0.75; o.kneeL = 1.25; o.hipR = 0.15; o.kneeR = 0.55;
  o.shoulderL = o.shoulderR = 1.5; o.shoulderSpreadL = o.shoulderSpreadR = 0.35; o.elbowL = o.elbowR = 0.5;
  o.spine = 0.08; o.head = -0.1; o.rootY = 0.04;
}
function clipFall(o: Pose, c: ClipCtx): void {
  const w = Math.sin(c.time * 7) * 0.05;
  o.hipL = 0.35 + w; o.kneeL = 0.7; o.hipR = 0.1 - w; o.kneeR = 0.4;
  o.shoulderL = o.shoulderR = 0.5; o.shoulderSpreadL = o.shoulderSpreadR = 1.05 + w; o.elbowL = o.elbowR = 0.35;
  o.spine = 0.05; o.head = -0.12;
}
function clipCrouch(o: Pose, c: ClipCtx): void {
  const leg = legIK(0.34, 0.02);
  o.hipL = o.hipR = leg.hip; o.kneeL = o.kneeR = leg.knee; o.rootY = -0.34;
  o.hipSpreadL = o.hipSpreadR = 0.1;
  o.spine = 0.28; o.head = -0.22; o.shoulderL = o.shoulderR = 0.4; o.elbowL = o.elbowR = 0.6;
  o.spine += Math.sin(c.time * 1.9) * 0.012;
}
function clipCrouchWalk(o: Pose, c: ClipCtx): void {
  clipCrouch(o, c);
  const s = Math.sin(c.ph);
  o.hipL += s * 0.32; o.hipR -= s * 0.32;
  o.kneeL += 0.3 * Math.max(0, Math.cos(c.ph)); o.kneeR += 0.3 * Math.max(0, -Math.cos(c.ph));
  o.rootY = -0.3 + Math.abs(Math.cos(c.ph)) * 0.02;
  o.shoulderL = 0.4 - s * 0.25; o.shoulderR = 0.4 + s * 0.25;
}
function clipClimb(o: Pose, c: ClipCtx): void {
  const s = Math.sin(c.ph);
  o.rootPitch = 0.12; o.spine = 0.08; o.head = -0.35;
  o.shoulderL = 2.55 + s * 0.35; o.shoulderR = 2.55 - s * 0.35; o.elbowL = 0.5 - s * 0.25; o.elbowR = 0.5 + s * 0.25;
  o.shoulderSpreadL = o.shoulderSpreadR = 0.28;
  o.hipL = 0.85 - s * 0.45; o.hipR = 0.85 + s * 0.45; o.kneeL = 1.3 - s * 0.4; o.kneeR = 1.3 + s * 0.4;
  o.hipSpreadL = o.hipSpreadR = 0.12; o.rootY = -0.2; o.spineTwist = s * 0.08;
}
function clipSwim(o: Pose, c: ClipCtx): void {
  o.rootPitch = 1.1; o.rootY = 0.12; o.spine = 0.1; o.head = -1.0;
  o.shoulderL = c.ph; o.shoulderR = c.ph + Math.PI; o.elbowL = 0.3; o.elbowR = 0.3; o.shoulderSpreadL = o.shoulderSpreadR = 0.12;
  const k = Math.sin(c.ph * 2.4) * 0.35;
  o.hipL = k; o.hipR = -k; o.kneeL = 0.25 + Math.max(0, -k); o.kneeR = 0.25 + Math.max(0, k);
  o.spineTwist = Math.sin(c.ph) * 0.2; o.rootRoll = Math.sin(c.ph) * 0.12;
}
function clipDive(o: Pose, c: ClipCtx): void {
  o.rootPitch = 1.35; o.rootY = 0.1; o.spine = 0.05; o.head = -0.9;
  const pull = Math.sin(c.ph * 0.8);
  o.shoulderL = o.shoulderR = 2.85 - Math.max(0, pull) * 0.9; o.shoulderSpreadL = o.shoulderSpreadR = 0.1 + Math.max(0, pull) * 0.5;
  o.elbowL = o.elbowR = 0.1;
  const k = Math.sin(c.ph * 2) * 0.3;
  o.hipL = -0.05 + k; o.hipR = -0.05 - k; o.kneeL = 0.2 + Math.max(0, -k); o.kneeR = 0.2 + Math.max(0, k);
}
function clipVault(o: Pose, c: ClipCtx): void {
  const p = clamp01(c.prog);
  const up = Math.sin(p * Math.PI);
  o.rootPitch = 0.25 * up; o.rootY = 0.1 * up; o.spine = 0.3 * up; o.head = -0.2;
  o.shoulderL = o.shoulderR = 1.0 + 1.1 * (1 - Math.abs(p - 0.35) * 2.2 > 0 ? up : 0); o.shoulderSpreadL = o.shoulderSpreadR = 0.15; o.elbowL = o.elbowR = 0.25;
  o.hipL = 1.45 * up; o.kneeL = 1.55 * up; o.hipR = 0.2 + 0.5 * up; o.kneeR = 0.4 + 0.9 * up;
}

// ---- action clips --------------------------------------------------------------------------
const swing = (prog: number, loops: number): number => { const x = (prog * loops) % 1; return x < 0.55 ? ease(x / 0.55) : 1 - ease((x - 0.55) / 0.45); };

function clipGather(o: Pose, c: ClipCtx): void {
  const sw = swing(c.prog, c.variant === 'forage' ? 2 : 3);
  switch (c.variant) {
    case 'mine': // overhead pickaxe strikes
      o.spine = 0.1 + 0.25 * sw; o.shoulderR = lerp(2.5, 0.3, sw); o.shoulderL = lerp(2.2, 0.5, sw); o.elbowR = lerp(0.9, 0.3, sw); o.elbowL = o.elbowR;
      o.shoulderSpreadL = o.shoulderSpreadR = 0.1; o.head = 0.2 * sw; o.hipSpreadL = o.hipSpreadR = 0.1; break;
    case 'fish': { // spear thrust
      const t = ease(Math.sin(c.prog * Math.PI * 4) * 0.5 + 0.5);
      o.spine = 0.2; o.shoulderR = lerp(1.9, 1.0, t); o.shoulderL = 0.9; o.elbowR = lerp(1.1, 0.2, t); o.elbowL = 0.8; o.head = 0.25; break;
    }
    case 'forage': { // stoop and pick
      const leg = legIK(0.22, 0.05);
      o.rootY = -0.22; o.hipL = o.hipR = leg.hip; o.kneeL = o.kneeR = leg.knee; o.spine = 0.75; o.head = 0.2;
      o.shoulderL = 0.9 + 0.3 * sw; o.shoulderR = 1.1 - 0.3 * sw; o.elbowL = o.elbowR = 0.5; break;
    }
    default: // chop (axe)
      o.spine = 0.12 + 0.3 * sw; o.spineTwist = lerp(0.25, -0.25, sw); o.shoulderR = lerp(2.45, 0.25, sw); o.shoulderL = lerp(2.0, 0.55, sw);
      o.elbowR = lerp(1.0, 0.25, sw); o.elbowL = o.elbowR * 0.9; o.shoulderSpreadL = o.shoulderSpreadR = 0.08; o.head = 0.15 * sw;
      o.hipSpreadL = o.hipSpreadR = 0.12;
  }
}
function clipCraft(o: Pose, c: ClipCtx): void {
  const t = Math.sin(c.time * (c.variant === 'hammer' ? 9 : 5));
  o.spine = 0.22; o.head = 0.38;
  o.shoulderL = 0.95 + t * 0.12; o.shoulderR = 0.95 - t * 0.12; o.elbowL = 1.55 + t * 0.2; o.elbowR = 1.55 - t * 0.2;
  o.shoulderSpreadL = o.shoulderSpreadR = 0.12; o.headYaw = Math.sin(c.time * 1.3) * 0.12;
}
function clipBuild(o: Pose, c: ClipCtx): void {
  const sw = swing(c.time * 0.9 % 1, 1);
  o.spine = 0.18 + 0.12 * sw; o.spineTwist = lerp(0.12, -0.12, sw);
  o.shoulderR = lerp(2.1, 0.7, sw); o.elbowR = lerp(1.2, 0.3, sw); o.shoulderL = 0.95; o.elbowL = 1.3; o.head = 0.28;
  o.hipSpreadL = o.hipSpreadR = 0.14; o.shoulderSpreadR = 0.1;
}
function clipInteract(o: Pose, c: ClipCtx): void {
  const e = Math.sin(clamp01(c.prog) * Math.PI);
  o.shoulderR = 1.45 * e; o.elbowR = 0.35 * e + 0.12; o.spine = 0.12 * e; o.head = 0.1 * e; o.spineTwist = -0.1 * e;
}
function clipExamine(o: Pose, c: ClipCtx): void {
  const e = Math.min(1, ease(c.prog * 5)) * (1 - ease((c.prog - 0.9) * 10));
  const w = Math.sin(c.time * 1.6) * 0.1;
  o.shoulderL = 0.95 * e; o.shoulderR = 1.05 * e; o.elbowL = 1.95 * e + 0.12; o.elbowR = 1.85 * e + 0.12;
  o.shoulderSpreadL = o.shoulderSpreadR = 0.18; o.head = 0.42 * e; o.headYaw = w * e; o.spine = 0.1 * e; o.spineTwist = w * 0.4 * e;
}
function clipRevive(o: Pose, c: ClipCtx): void {
  const e = ease(c.prog * 6);
  const pulse = Math.sin(c.time * 5) * 0.5 + 0.5;
  const front = legIK(0.4, 0.28);
  o.rootY = -0.42 * e; o.hipL = front.hip * e; o.kneeL = front.knee * e; o.hipR = -0.45 * e; o.kneeR = 2.3 * e;
  o.spine = 0.45 * e; o.head = 0.25 * e;
  o.shoulderL = (1.25 + 0.15 * pulse) * e; o.shoulderR = (1.25 + 0.15 * pulse) * e; o.elbowL = o.elbowR = 0.35 * e + 0.12;
  o.shoulderSpreadL = o.shoulderSpreadR = (0.2 + 0.2 * pulse) * e + 0.04;
}
function clipReaction(o: Pose, c: ClipCtx): void {
  const e = Math.sin(clamp01(c.prog) * Math.PI);
  o.spine = -0.35 * e; o.head = -0.3 * e; o.rootPitch = -0.1 * e;
  o.shoulderSpreadL = o.shoulderSpreadR = 0.2 + 0.7 * e; o.shoulderL = o.shoulderR = 0.5 * e; o.elbowL = o.elbowR = 0.4 * e + 0.12;
  o.hipL = 0.25 * e; o.kneeL = 0.5 * e;
}
function clipDeath(o: Pose, c: ClipCtx): void {
  const e = ease(c.prog);
  o.rootPitch = -1.5 * e; o.rootY = -0.62 * e; o.spine = -0.05 * e; o.head = -0.3 * e; o.headYaw = 0.35 * e;
  o.hipL = 0.35 * e; o.hipR = 0.1 * e; o.kneeL = 0.5 * e; o.kneeR = 0.2 * e; o.hipSpreadL = o.hipSpreadR = 0.22 * e;
  o.shoulderL = 0.2 * e; o.shoulderR = 0.35 * e; o.shoulderSpreadL = o.shoulderSpreadR = 0.9 * e + 0.04;
}
function clipRecover(o: Pose, c: ClipCtx): void {
  // Rise from lying (death pose), through a kneeling push-up, to standing.
  const p = clamp01(c.prog);
  const lying = 1 - ease(p / 0.55);
  const kneel = Math.sin(clamp01(p / 0.55) * Math.PI) * 0.5 + (p < 0.55 ? 0 : 0.5 * (1 - ease((p - 0.55) / 0.45)));
  clipDeath(o, { ...c, prog: 1 });
  const dead = { ...o };
  Object.assign(o, NEUTRAL_POSE);
  for (const k of POSE_KEYS) o[k] = lerp(NEUTRAL_POSE[k], dead[k], lying);
  const leg = legIK(0.3, 0.1);
  o.hipL += leg.hip * kneel * 0.6; o.kneeL += leg.knee * kneel * 0.6; o.spine += 0.35 * kneel; o.rootY -= 0.2 * kneel;
  o.shoulderL += 0.6 * kneel; o.shoulderR += 0.6 * kneel;
  o.head += Math.sin(p * 9) * 0.05;
}
function clipCelebrate(o: Pose, c: ClipCtx): void {
  const hop = Math.abs(Math.sin(c.time * 6));
  const e = Math.min(1, c.prog * 8) * (1 - ease((c.prog - 0.88) * 8));
  o.rootY = hop * 0.12 * e; o.shoulderL = o.shoulderR = (2.75 + Math.sin(c.time * 12) * 0.12) * e;
  o.shoulderSpreadL = o.shoulderSpreadR = 0.5 * e + 0.04; o.elbowL = o.elbowR = 0.25 * e + 0.12;
  o.hipL = o.hipR = 0.15 * (1 - hop) * e; o.kneeL = o.kneeR = 0.3 * (1 - hop) * e; o.head = -0.18 * e; o.spine = -0.05 * e;
}

type Clip = (o: Pose, c: ClipCtx) => void;
const LOCO_CLIPS: Readonly<Record<LocomotionState, Clip>> = {
  idle: clipIdle, walk: clipWalk, run: clipRun, sprint: clipSprint, jump: clipJump, fall: clipFall,
  crouch: clipCrouch, crouchWalk: clipCrouchWalk, climb: clipClimb, swim: clipSwim, dive: clipDive, vault: clipVault,
};
const ACTION_CLIPS: Readonly<Record<ActionState, Clip>> = {
  gather: clipGather, craft: clipCraft, build: clipBuild, interact: clipInteract, examine: clipExamine,
  revive: clipRevive, reaction: clipReaction, death: clipDeath, recover: clipRecover, celebrate: clipCelebrate,
};
/** Seconds a typical one-shot action lasts; modules may override per call. */
export const DEFAULT_ACTION_SECONDS: Readonly<Record<ActionState, number>> = {
  gather: 1.1, craft: 1.8, build: 1.1, interact: 0.8, examine: 2.4, revive: 6, reaction: 0.55, death: Infinity, recover: 2.4, celebrate: 2.2,
};

interface ActionLayer { req: ActionRequest; time: number; weight: number; target: number }

export class AnimationController {
  readonly pose: Pose = createPose();
  readonly weights: Record<LocomotionState, number> = {
    idle: 1, walk: 0, run: 0, sprint: 0, jump: 0, fall: 0, crouch: 0, crouchWalk: 0, climb: 0, swim: 0, dive: 0, vault: 0,
  };
  /** Smoothed 0..1 weight of arms-carrying overlay. */
  carryWeight = 0;
  /** Seconds a locomotion clip takes to fade (blend time). */
  blendSeconds = 0.12;
  private readonly layers: ActionLayer[] = [];
  private readonly scratch = createPose();
  private readonly acc = createPose();
  private stridePhase = 0;
  private time = 0;
  private landAmount = 0;
  /** Smoothed landing squash used for the pose; `landAmount` itself jumps at impact. */
  private landVisual = 0;
  private smoothSpeed = 0;
  private turnLean = 0;
  private lastGrounded = true;
  private lastVy = 0;
  private vaultTime = 0;

  /** The dominant locomotion state right now (highest weight). */
  get locomotion(): LocomotionState {
    let best: LocomotionState = 'idle';
    for (const s of LOCOMOTION_STATES) if (this.weights[s] > this.weights[best]) best = s;
    return best;
  }
  /** The action currently driving the pose, if any. */
  get action(): ActionRequest | null {
    let best: ActionLayer | null = null;
    for (const l of this.layers) if (l.target > 0 && (!best || l.weight >= best.weight)) best = l;
    return best ? best.req : null;
  }
  get isDead(): boolean { return this.layers.some((l) => l.req.state === 'death' && l.target > 0); }
  get landSquash(): number { return this.landAmount; }

  /** Starts an action. Returns false when a higher-priority action is already running. */
  playAction(state: ActionState, duration = DEFAULT_ACTION_SECONDS[state], variant = ''): boolean {
    const current = this.action;
    if (current && current.state !== state && ACTION_PRIORITY[current.state] > ACTION_PRIORITY[state]) return false;
    const existing = this.layers.find((l) => l.req.state === state && l.target > 0);
    if (existing) {
      existing.time = 0;
      existing.req = { state, duration, variant };
      return true;
    }
    for (const l of this.layers) l.target = 0;
    this.layers.push({ req: { state, duration, variant }, time: 0, weight: 0, target: 1 });
    return true;
  }
  /** Ends a held action (e.g. death) or any running action so locomotion takes over. */
  clearAction(state?: ActionState): void {
    for (const l of this.layers) if (!state || l.req.state === state) l.target = 0;
  }
  reset(): void {
    this.layers.length = 0; this.landAmount = 0; this.landVisual = 0; this.smoothSpeed = 0; this.turnLean = 0; this.carryWeight = 0;
    for (const s of LOCOMOTION_STATES) this.weights[s] = s === 'idle' ? 1 : 0;
    this.lastGrounded = true; this.lastVy = 0;
    Object.assign(this.pose, NEUTRAL_POSE);
  }

  update(dt: number, input: AnimInput): Readonly<Pose> {
    const step = Math.min(Math.max(dt, 0), 0.1);
    this.time += step;

    // Landing detection (impact squash proportional to fall speed).
    if (input.grounded && !this.lastGrounded && !input.swimming && this.lastVy < -5) {
      this.landAmount = Math.max(this.landAmount, clamp01((-this.lastVy - 4) / 14) * 0.9 + 0.1);
    }
    this.lastGrounded = input.grounded; this.lastVy = input.vy;
    this.landAmount = Math.max(0, this.landAmount - step * 3.2);

    // Locomotion targets.
    const target = this.locomotionTargets(input);
    const k = Math.min(1, step / Math.max(0.01, this.blendSeconds));
    let sum = 0;
    for (const s of LOCOMOTION_STATES) { this.weights[s] += (target[s] - this.weights[s]) * k; sum += this.weights[s]; }
    if (sum > 0) for (const s of LOCOMOTION_STATES) this.weights[s] /= sum;

    // Phase advance depends on the dominant cyclic motion.
    this.smoothSpeed += (input.speed - this.smoothSpeed) * Math.min(1, step * 12);
    let omega = strideOmega(this.smoothSpeed, this.weights);
    if (input.climbing) omega = 2.5 + Math.abs(input.climbDir) * 4.5;
    else if (input.swimming) omega = (input.diving ? 2.2 : 3.2) + input.speed * 1.2;
    else if (input.crouched) omega = 2.4 + input.speed * 1.9;
    if (input.climbing && input.climbDir === 0) omega = 0;
    this.stridePhase += step * omega;
    // Standing still: settle the gait phase onto a foot-planted position so every start looks the same.
    if (this.weights.idle > 0.97 && input.speed < 0.25 && input.grounded) {
      const home = Math.round(this.stridePhase / (2 * Math.PI)) * 2 * Math.PI;
      this.stridePhase += (home - this.stridePhase) * Math.min(1, step * 6);
    }
    this.vaultTime = input.vaulting ? this.vaultTime + step : 0;

    // Weighted locomotion blend.
    const acc = this.acc;
    for (const key of POSE_KEYS) acc[key] = 0;
    for (const s of LOCOMOTION_STATES) {
      const w = this.weights[s];
      if (w < 0.002) continue;
      Object.assign(this.scratch, NEUTRAL_POSE);
      LOCO_CLIPS[s](this.scratch, { ph: this.stridePhase, time: this.time, speed: input.speed, variant: '', prog: s === 'vault' ? this.vaultTime / 0.55 : 0, dir: input.climbDir });
      for (const key of POSE_KEYS) acc[key] += this.scratch[key] * w;
    }
    Object.assign(this.pose, acc);

    // Landing squash on the legs (eased in over a few frames so impact never snaps the pose).
    this.landVisual += (this.landAmount - this.landVisual) * Math.min(1, step * 30);
    if (this.landVisual > 0.001) {
      const a = this.landVisual;
      const leg = legIK(0.3 * a, 0.05);
      this.pose.hipL = lerp(this.pose.hipL, leg.hip, a); this.pose.hipR = lerp(this.pose.hipR, leg.hip, a);
      this.pose.kneeL = lerp(this.pose.kneeL, leg.knee, a); this.pose.kneeR = lerp(this.pose.kneeR, leg.knee, a);
      this.pose.rootY = lerp(this.pose.rootY, -0.3 * a, a); this.pose.spine += 0.25 * a; this.pose.shoulderSpreadL += 0.3 * a; this.pose.shoulderSpreadR += 0.3 * a;
    }

    // Banking lean while turning (smoothed; only when grounded and moving so idle turns stay calm).
    const turnGoal = input.grounded && !input.swimming && !input.climbing ? Math.max(-3, Math.min(3, input.turnRate ?? 0)) * Math.min(1, this.smoothSpeed / 4) : 0;
    this.turnLean += (turnGoal - this.turnLean) * Math.min(1, step * 8);
    if (Math.abs(this.turnLean) > 0.002) {
      // Right turn (positive rate) banks and twists to the right; avatar +roll/+yaw lean left.
      this.pose.rootRoll -= this.turnLean * 0.05;
      this.pose.spineRoll -= this.turnLean * 0.04;
      this.pose.spineTwist -= this.turnLean * 0.03;
    }

    // Carry overlay (arms hold a load at the chest).
    const carryGoal = input.carrying && !input.climbing && !input.swimming ? 1 : 0;
    this.carryWeight += (carryGoal - this.carryWeight) * Math.min(1, step * 9);
    if (this.carryWeight > 0.002) {
      const w = this.carryWeight;
      const p = this.pose;
      p.shoulderL = lerp(p.shoulderL, 1.2, w); p.shoulderR = lerp(p.shoulderR, 1.2, w);
      p.elbowL = lerp(p.elbowL, 1.55, w); p.elbowR = lerp(p.elbowR, 1.55, w);
      p.shoulderSpreadL = lerp(p.shoulderSpreadL, -0.12, w); p.shoulderSpreadR = lerp(p.shoulderSpreadR, -0.12, w);
      p.spine = lerp(p.spine, p.spine - 0.12, w);
    }

    // Action layers (blended in order, newest on top).
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i];
      if (!l) continue;
      l.time += step;
      if (l.target > 0 && Number.isFinite(l.req.duration) && l.time >= l.req.duration) l.target = 0;
      const fade = l.req.state === 'death' ? 6 : l.req.state === 'recover' || l.req.state === 'revive' ? 5 : 10;
      l.weight += (l.target - l.weight) * Math.min(1, step * fade);
      if (l.target === 0 && l.weight < 0.01) { this.layers.splice(i, 1); continue; }
      this.applyLayer(l, input);
    }
    return this.pose;
  }

  private applyLayer(l: ActionLayer, input: AnimInput): void {
    const dur = Number.isFinite(l.req.duration) ? l.req.duration : 1.3;
    const prog = clamp01(l.time / Math.max(0.01, dur));
    Object.assign(this.scratch, NEUTRAL_POSE);
    ACTION_CLIPS[l.req.state](this.scratch, { ph: 0, time: l.time, speed: input.speed, variant: l.req.variant ?? '', prog, dir: 0 });
    // Moving players keep their legs; only full-body actions override them.
    const keys = FULL_BODY.has(l.req.state) ? POSE_KEYS : UPPER_KEYS;
    const w = ease(l.weight);
    for (const key of keys) this.pose[key] = lerp(this.pose[key], this.scratch[key], w);
    if (!FULL_BODY.has(l.req.state)) {
      // Stance actions lower the hips slightly so feet stay planted.
      this.pose.rootY = lerp(this.pose.rootY, this.pose.rootY + this.scratch.rootY, w);
      if (l.req.state !== 'interact' && l.req.state !== 'examine') {
        this.pose.hipSpreadL = lerp(this.pose.hipSpreadL, this.scratch.hipSpreadL, w);
        this.pose.hipSpreadR = lerp(this.pose.hipSpreadR, this.scratch.hipSpreadR, w);
      }
    }
  }

  private locomotionTargets(i: AnimInput): Record<LocomotionState, number> {
    const t: Record<LocomotionState, number> = { idle: 0, walk: 0, run: 0, sprint: 0, jump: 0, fall: 0, crouch: 0, crouchWalk: 0, climb: 0, swim: 0, dive: 0, vault: 0 };
    if (i.climbing) { t.climb = 1; return t; }
    if (i.vaulting) { t.vault = 1; return t; }
    if (i.swimming) { if (i.diving) t.dive = 1; else t.swim = 1; return t; }
    if (!i.grounded) {
      const rise = clamp01(i.vy / 4);
      t.jump = rise; t.fall = 1 - rise;
      return t;
    }
    if (i.crouched) {
      const m = clamp01(i.speed / 1.4);
      t.crouch = 1 - m; t.crouchWalk = m;
      return t;
    }
    const s = i.speed;
    if (s < 0.25) { t.idle = 1; return t; }
    if (s < 3.4) { const f = clamp01((s - 0.25) / 1.6); t.idle = 1 - f; t.walk = f; return t; }
    if (s < 5.6) { const f = clamp01((s - 3.4) / 2.2); t.walk = 1 - f; t.run = f; return t; }
    const f = clamp01((s - 5.6) / 2.2);
    t.run = 1 - f; t.sprint = f;
    return t;
  }
}
