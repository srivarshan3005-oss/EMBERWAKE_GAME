export interface BoatMotionState { x: number; z: number; yaw: number; speed: number }
export interface GrapplePoint { x: number; y: number; z: number }

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/** Deterministic local skiff steering. The caller supplies the water-boundary predicate. */
export function stepBoatMotion(
  state: BoatMotionState,
  steer: number,
  throttle: number,
  dt: number,
  maxSpeed: number,
  canEnterWater: (x: number, z: number) => boolean,
): BoatMotionState {
  const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
  const inputX = clamp(Number.isFinite(steer) ? steer : 0, -1, 1);
  const inputY = clamp(Number.isFinite(throttle) ? throttle : 0, -1, 1);
  const yaw = state.yaw - inputX * 1.35 * safeDt;
  const targetSpeed = inputY * Math.max(0, maxSpeed);
  const acceleration = Math.abs(inputY) < 0.001 ? 2.4 : 5.2;
  const speed = state.speed + (targetSpeed - state.speed) * Math.min(1, acceleration * safeDt);
  const x = state.x - Math.sin(yaw) * speed * safeDt;
  const z = state.z - Math.cos(yaw) * speed * safeDt;
  if (!canEnterWater(x, z)) return { x: state.x, z: state.z, yaw, speed: 0 };
  return { x, z, yaw, speed };
}

/** Smooth bounded grapple arc shared by traversal runtime and deterministic tests. */
export function sampleGrappleArc(start: GrapplePoint, target: GrapplePoint, groundY: number, progress: number): GrapplePoint {
  const t = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
  if (t === 0) return { ...start };
  if (t === 1) return { x: target.x, y: groundY + 0.12, z: target.z };
  const eased = t * t * (3 - 2 * t);
  return {
    x: start.x + (target.x - start.x) * eased,
    z: start.z + (target.z - start.z) * eased,
    y: start.y + (groundY + 0.12 - start.y) * eased + Math.sin(Math.PI * t) * 5.5,
  };
}
