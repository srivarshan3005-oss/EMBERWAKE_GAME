export interface SwingPoint { x: number; y: number; z: number }
export interface RopeSwingState {
  anchor: SwingPoint;
  position: SwingPoint;
  velocity: SwingPoint;
  ropeLength: number;
}
export interface RopeSwingStep { state: RopeSwingState; grounded: boolean; tension: number }

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const finite = (v: number, fallback = 0): number => Number.isFinite(v) ? v : fallback;

/** Integrates a constrained pendulum rope with bounded substeps and terrain collision. */
export function stepRopeSwing(
  input: RopeSwingState,
  moveX: number,
  moveZ: number,
  dt: number,
  groundAt: (x: number, z: number) => number,
): RopeSwingStep {
  const state: RopeSwingState = {
    anchor: { ...input.anchor }, position: { ...input.position }, velocity: { ...input.velocity },
    ropeLength: clamp(finite(input.ropeLength, 12), 4, 36),
  };
  const total = clamp(finite(dt), 0, 0.1);
  const steps = Math.max(1, Math.ceil(total / (1 / 120)));
  const h = total / steps;
  const ix = clamp(finite(moveX), -1, 1);
  const iz = clamp(finite(moveZ), -1, 1);
  let grounded = false;
  let peakTension = 0;

  for (let i = 0; i < steps; i++) {
    const p = state.position;
    const v = state.velocity;
    // Player input accelerates sideways; gravity remains the dominant swing force.
    v.x += ix * 9.5 * h;
    v.z += iz * 9.5 * h;
    v.y -= 20.5 * h;
    p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;

    const dx = p.x - state.anchor.x;
    let dy = p.y - state.anchor.y;
    const dz = p.z - state.anchor.z;
    let distance = Math.hypot(dx, dy, dz);
    if (distance < 1e-5) { dy = -1; distance = 1; }
    if (distance > state.ropeLength) {
      const nx = dx / distance; const ny = dy / distance; const nz = dz / distance;
      p.x = state.anchor.x + nx * state.ropeLength;
      p.y = state.anchor.y + ny * state.ropeLength;
      p.z = state.anchor.z + nz * state.ropeLength;
      const radial = v.x * nx + v.y * ny + v.z * nz;
      if (radial > 0) {
        v.x -= nx * radial; v.y -= ny * radial; v.z -= nz * radial;
      }
      peakTension = Math.max(peakTension, Math.max(0, distance - state.ropeLength) * 30 + Math.abs(radial));
    }

    // Small air drag prevents endless energy gain while preserving useful momentum.
    const drag = Math.max(0, 1 - 0.055 * h);
    v.x *= drag; v.y *= drag; v.z *= drag;
    const floor = finite(groundAt(p.x, p.z)) + 1.1;
    if (p.y < floor) {
      p.y = floor;
      if (v.y < 0) v.y = 0;
      grounded = true;
      // The tether automatically releases on a safe landing.
      break;
    }
  }
  state.position.x = finite(state.position.x); state.position.y = finite(state.position.y); state.position.z = finite(state.position.z);
  state.velocity.x = clamp(finite(state.velocity.x), -28, 28);
  state.velocity.y = clamp(finite(state.velocity.y), -32, 32);
  state.velocity.z = clamp(finite(state.velocity.z), -28, 28);
  return { state, grounded, tension: peakTension };
}

/** Carries the current world-space swing velocity into a bounded release impulse. */
export function ropeReleaseVelocity(state: RopeSwingState, boost = 1): SwingPoint {
  const safeBoost = clamp(finite(boost, 1), 0.7, 1.6);
  return {
    x: clamp(state.velocity.x * safeBoost, -18, 18),
    y: clamp(state.velocity.y * safeBoost + 0.45, -14, 16),
    z: clamp(state.velocity.z * safeBoost, -18, 18),
  };
}
