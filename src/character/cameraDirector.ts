/** Pure keyframe camera paths for cinematics and interaction framing. */
import type { CameraShot } from '@/player/CameraRig';

export interface Keyframe { t: number; x: number; y: number; z: number; lx: number; ly: number; lz: number; fov?: number }
export interface CinematicPath { duration: number; frames: Keyframe[] }

const smooth = (t: number): number => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };

/** Samples a camera shot at time `t` by smoothly interpolating between the surrounding keyframes. */
export function sampleShot(path: CinematicPath, t: number): CameraShot {
  const f = path.frames;
  const first = f[0];
  const last = f[f.length - 1];
  if (!first || !last) return { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0 };
  if (t <= first.t) return toShot(first);
  if (t >= last.t) return toShot(last);
  for (let i = 0; i < f.length - 1; i++) {
    const a = f[i] as Keyframe; const b = f[i + 1] as Keyframe;
    if (t >= a.t && t <= b.t) {
      const k = smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
      const mix = (p: number, q: number): number => p + (q - p) * k;
      const fov = a.fov !== undefined && b.fov !== undefined ? mix(a.fov, b.fov) : (a.fov ?? b.fov);
      return { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), lx: mix(a.lx, b.lx), ly: mix(a.ly, b.ly), lz: mix(a.lz, b.lz), ...(fov !== undefined ? { fov } : {}) };
    }
  }
  return toShot(last);
}
function toShot(k: Keyframe): CameraShot { return { x: k.x, y: k.y, z: k.z, lx: k.lx, ly: k.ly, lz: k.lz, ...(k.fov !== undefined ? { fov: k.fov } : {}) }; }

/** An orbit around a point, e.g. era-advance or celebration shots. */
export function orbitPath(cx: number, cy: number, cz: number, radius: number, height: number, startAngle: number, sweep: number, duration: number, fovFrom = 62, fovTo = 52): CinematicPath {
  const frames: Keyframe[] = [];
  const steps = Math.max(2, Math.ceil(duration * 2));
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const a = startAngle + sweep * k;
    frames.push({ t: duration * k, x: cx + Math.sin(a) * radius, y: cy + height, z: cz + Math.cos(a) * radius, lx: cx, ly: cy + 1.4, lz: cz, fov: fovFrom + (fovTo - fovFrom) * k });
  }
  return { duration, frames };
}

/** Three-beat revival cinematic: wide establishing, close on the thaw, then a slow pull-back as they awaken. */
export function revivalPath(sx: number, sy: number, sz: number, facing: number, duration: number): CinematicPath {
  // `facing` is the direction from the statue toward the player (radians in the XZ plane, atan2(dx,dz)).
  const at = (ang: number, r: number, h: number): { x: number; y: number; z: number } => ({ x: sx + Math.sin(ang) * r, y: sy + h, z: sz + Math.cos(ang) * r });
  const a = at(facing + 0.7, 5.2, 2.0); const b = at(facing + 0.25, 2.7, 1.55); const c = at(facing - 0.35, 3.0, 1.6); const d = at(facing - 1.0, 6.0, 2.4);
  const mk = (t: number, p: { x: number; y: number; z: number }, ly: number, fov: number): Keyframe => ({ t, ...p, lx: sx, ly: sy + ly, lz: sz, fov });
  return { duration, frames: [mk(0, a, 1.2, 60), mk(duration * 0.3, b, 1.45, 46), mk(duration * 0.7, c, 1.45, 42), mk(duration, d, 1.3, 56)] };
}

/** Over-the-shoulder framing used while examining something. */
export function examinePath(px: number, py: number, pz: number, tx: number, ty: number, tz: number, duration: number): CinematicPath {
  const dx = tx - px; const dz = tz - pz; const len = Math.max(0.01, Math.hypot(dx, dz));
  const ux = dx / len; const uz = dz / len;
  const sx = -uz; const sz = ux; // sideways
  const cam = { x: px - ux * 1.9 + sx * 1.1, y: py + 1.9, z: pz - uz * 1.9 + sz * 1.1 };
  const look = { x: (px + tx) / 2, y: ty + 1.3, z: (pz + tz) / 2 };
  return { duration, frames: [
    { t: 0, ...cam, lx: look.x, ly: look.y, lz: look.z, fov: 62 },
    { t: duration, x: cam.x + ux * 0.5, y: cam.y - 0.15, z: cam.z + uz * 0.5, lx: look.x, ly: look.y, lz: look.z, fov: 50 },
  ] };
}

/** Slow rising shot used while the survivor is down. */
export function fallenPath(px: number, py: number, pz: number, yaw: number, duration: number): CinematicPath {
  const a = yaw + Math.PI;
  return orbitPath(px, py, pz, 3.5, 1.2, a, 0.9, duration, 60, 50);
}
