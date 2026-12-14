import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraRig } from '@/player/CameraRig';
import { runtimeSettings } from '@/config/runtimeSettings';
import { resolveFeatureCollisions, PLAYER_RADIUS } from '@/player/collision';
import { MOTOR, createMotorState, stepMotor } from '@/player/PlayerMotor';
import type { MotorInput, MotorWorld } from '@/player/PlayerMotor';
import type { WorldFeature } from '@/shared/contracts/world';

const DT = 1 / 60;
const idle: MotorInput = { moveX: 0, moveZ: 0, cameraYaw: 0, sprint: false, jump: false };
const mods = { speedMultiplier: 1, sprintAllowed: true };
const flat = (h = 5): MotorWorld => ({ getHeightAt: () => h, waterLevel: 0, halfSize: 1024 });
const run = (s: ReturnType<typeof createMotorState>, i: MotorInput, w: MotorWorld, secs: number, m = mods): void => {
  for (let t = 0; t < Math.round(secs / DT); t++) stepMotor(s, i, w, m, DT);
};

describe('stepMotor', () => {
  it('falls and lands on the ground', () => {
    const s = createMotorState(0, 20, 0);
    run(s, idle, flat(5), 3);
    expect(s.y).toBe(5);
    expect(s.grounded).toBe(true);
  });
  it('walks forward (-Z at yaw 0) near walk speed; sprint is faster', () => {
    const w = flat();
    const a = createMotorState(0, 5, 0); a.grounded = true;
    run(a, { ...idle, moveZ: 1 }, w, 2);
    expect(a.z).toBeLessThan(-6);
    expect(Math.abs(a.x)).toBeLessThan(1e-6);
    const b = createMotorState(0, 5, 0); b.grounded = true;
    run(b, { ...idle, moveZ: 1, sprint: true }, w, 2);
    expect(b.z).toBeLessThan(a.z);
    expect(b.sprinting).toBe(true);
  });
  it('movement is relative to camera yaw', () => {
    const s = createMotorState(0, 5, 0); s.grounded = true;
    run(s, { ...idle, moveZ: 1, cameraYaw: -Math.PI / 2 }, flat(), 1); // facing +X
    expect(s.x).toBeGreaterThan(2);
  });
  it('jumps only from the ground and returns to it', () => {
    const w = flat();
    const s = createMotorState(0, 5, 0); s.grounded = true;
    stepMotor(s, { ...idle, jump: true }, w, mods, DT);
    expect(s.y).toBeGreaterThan(5);
    expect(s.grounded).toBe(false);
    const peak = (() => { let p = s.y; for (let i = 0; i < 120; i++) { stepMotor(s, { ...idle, jump: true }, w, mods, DT); p = Math.max(p, s.y); } return p; })();
    expect(peak).toBeGreaterThan(6);
    expect(peak).toBeLessThan(7.5);
    run(s, idle, w, 2);
    expect(s.grounded).toBe(true);
  });
  it('is blocked by a cliff but can climb a walkable slope', () => {
    const cliff: MotorWorld = { getHeightAt: (x) => (x > 3 ? 20 : 5), waterLevel: 0, halfSize: 1024 };
    const s = createMotorState(0, 5, 0); s.grounded = true;
    run(s, { ...idle, moveX: 1 }, cliff, 3);
    expect(s.x).toBeLessThanOrEqual(3.05);
    const ramp: MotorWorld = { getHeightAt: (x) => 5 + Math.max(0, x) * 0.6, waterLevel: 0, halfSize: 1024 };
    const r = createMotorState(0, 5, 0); r.grounded = true;
    run(r, { ...idle, moveX: 1 }, ramp, 3);
    expect(r.x).toBeGreaterThan(8);
    expect(r.y).toBeCloseTo(5 + r.x * 0.6, 1);
  });
  it('slides along a wall instead of stopping dead', () => {
    const wall: MotorWorld = { getHeightAt: (x) => (x > 3 ? 20 : 5), waterLevel: 0, halfSize: 1024 };
    const s = createMotorState(0, 5, 0); s.grounded = true;
    run(s, { ...idle, moveX: 1, moveZ: 1 }, wall, 2);
    expect(s.z).toBeLessThan(-3);
  });
  it('swims in deep water, slower, and floats near the surface', () => {
    const sea: MotorWorld = { getHeightAt: () => -10, waterLevel: 0, halfSize: 1024 };
    const s = createMotorState(0, -9, 0);
    run(s, { ...idle, moveZ: 1, sprint: true }, sea, 3);
    expect(s.swimming).toBe(true);
    expect(s.sprinting).toBe(false);
    expect(s.y).toBeGreaterThan(-3);
    expect(s.y).toBeLessThan(0.5);
    expect(-s.z / 3).toBeLessThan(MOTOR.swimSpeed + 0.1);
  });
  it('speed modifiers and sprint blocking apply', () => {
    const w = flat();
    const a = createMotorState(0, 5, 0); a.grounded = true;
    run(a, { ...idle, moveZ: 1 }, w, 2, { speedMultiplier: 0.5, sprintAllowed: true });
    const b = createMotorState(0, 5, 0); b.grounded = true;
    run(b, { ...idle, moveZ: 1 }, w, 2);
    expect(Math.abs(a.z)).toBeLessThan(Math.abs(b.z) * 0.6);
    const c = createMotorState(0, 5, 0); c.grounded = true;
    run(c, { ...idle, moveZ: 1, sprint: true }, w, 1, { speedMultiplier: 1, sprintAllowed: false });
    expect(c.sprinting).toBe(false);
  });
  it('stays inside the world border', () => {
    const s = createMotorState(1010, 5, 0); s.grounded = true;
    run(s, { ...idle, moveX: 1 }, flat(), 3);
    expect(s.x).toBeLessThanOrEqual(1024 - MOTOR.borderMargin);
  });
  it('is deterministic', () => {
    const go = (): number => { const s = createMotorState(0, 9, 0); run(s, { ...idle, moveZ: 1, moveX: 0.3, sprint: true }, flat(), 2); return s.x * 1000 + s.z; };
    expect(go()).toBe(go());
  });
});

const feat = (kind: WorldFeature['kind'], x: number, z: number, scale = 1): WorldFeature => ({ id: 'f', kind, x, y: 0, z, scale, rotation: 0, biome: 'rainforest', region: 'verdant_expanse' });

describe('resolveFeatureCollisions', () => {
  it('pushes the player out of a tree trunk but ignores bushes', () => {
    const p = { x: 0.1, z: 0 };
    resolveFeatureCollisions(p, [feat('tree', 0, 0)]);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(0.32 + PLAYER_RADIUS, 5);
    const q = { x: 0.05, z: 0 };
    resolveFeatureCollisions(q, [feat('bush', 0, 0), feat('reed', 0, 0)]);
    expect(q.x).toBe(0.05);
  });
  it('handles exact overlap without NaN', () => {
    const p = { x: 0, z: 0 };
    resolveFeatureCollisions(p, [feat('rock', 0, 0)]);
    expect(Number.isFinite(p.x) && Number.isFinite(p.z)).toBe(true);
  });
});

describe('CameraRig', () => {
  it('clamps pitch and zoom, and keeps the camera above terrain', () => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    rig.applyInput(0, -100, 100);
    expect(rig.pitch).toBeLessThanOrEqual(1.35);
    expect(rig.targetDistance).toBeLessThanOrEqual(9);
    rig.applyInput(0, 100, -100);
    expect(rig.pitch).toBeGreaterThanOrEqual(-1.35);
    expect(rig.targetDistance).toBeGreaterThanOrEqual(2.2);
    rig.update(1, { x: 0, y: 5, z: 0 }, 1.6, () => 30);
    expect(cam.position.y).toBeGreaterThanOrEqual(30.6 - 1e-6);
  });
  it('yaw 0 puts the camera behind (+Z) the player; first person sits at eye height', () => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    rig.pitch = 0;
    for (let i = 0; i < 100; i++) rig.update(0.1, { x: 0, y: 0, z: 0 }, 1.6, () => -100);
    expect(cam.position.z).toBeGreaterThan(3);
    rig.toggleMode();
    rig.update(0.1, { x: 1, y: 2, z: 3 }, 1.6, () => 0);
    expect(cam.position.toArray()).toEqual([1, 3.6, 3]);
  });
});


describe('CameraRig accessibility movement strength', () => {
  it('scales look rotation and permits full rotation at the default strength', () => {
    const camera = new THREE.PerspectiveCamera();
    const rig = new CameraRig(camera);
    runtimeSettings.cameraMotion = 1;
    rig.applyInput(0.5, 0.25, 0);
    expect(rig.yaw).toBeCloseTo(-0.5);
    expect(rig.pitch).toBeCloseTo(-0.1);
  });
  it('reduces camera rotation to zero when camera movement strength is zero', () => {
    const camera = new THREE.PerspectiveCamera();
    const rig = new CameraRig(camera);
    runtimeSettings.cameraMotion = 0;
    rig.applyInput(0.5, 0.25, 0);
    expect(rig.yaw).toBe(0);
    expect(rig.pitch).toBe(0.15);
    runtimeSettings.cameraMotion = 1;
  });
});
