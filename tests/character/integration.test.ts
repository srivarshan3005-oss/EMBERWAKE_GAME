import * as THREE from 'three';
import { GameLoop } from '@/core/GameLoop';
import { describe, expect, it } from 'vitest';
import { PlayerController } from '@/player/PlayerModule';
import { PlayerAvatar } from '@/player/PlayerAvatar';
import { CameraRig } from '@/player/CameraRig';
import { MOTOR, createMotorState, stepMotor } from '@/player/PlayerMotor';
import { appearanceFromSeed, HAIR_STYLES, OUTFIT_STYLES } from '@/character/appearance';
import { SiteField, StatueField, stonePose } from '@/character/CharacterVisuals';
import { generateExploration } from '@/character/exploration';
import { generatePetrified } from '@/character/petrified';
import type { PlaceWorld } from '@/character/placement';
import { POSE_KEYS } from '@/character/animation';
import type { IWorldService } from '@/shared/contracts/world';

const DT = 1 / 60;
/** Flat ground with a 5-unit cliff wall at z < -3 and a 0.9-unit step at x > 20. */
function world(): IWorldService {
  return {
    seed: 1, size: 2048, halfSize: 1024, waterLevel: 0, spawnPoint: { x: 0, y: 2, z: 0 }, isReady: true,
    getHeightAt: (x: number, z: number) => (z < -3 ? 7 : 2) + (x > 20 ? 0.9 : 0),
    getSlopeAt: () => 0, getRegionAt: () => 'verdant_expanse', getBiomeAt: () => 'forest', isWater: () => false,
    queryFeatures: (_x: number, _z: number, _r: number, out: never[] = []) => out, getFeature: () => undefined,
    removeFeature: () => false, isFeatureRemoved: () => false, discoverRegion: () => false, discoveredRegions: [],
    clock: { hour: 12, day: 1, dayLengthSeconds: 600, daylight: 1, isNight: false, setHour: () => undefined },
  } as unknown as IWorldService;
}

describe('PlayerController traversal', () => {
  it('climbs a cliff and ends up standing on top', () => {
    const c = new PlayerController(world(), new THREE.PerspectiveCamera());
    c.teleportTo(0, 0);
    let climbed = false;
    for (let i = 0; i < 900; i++) { c.step(DT, 0, 1, false, false); climbed = climbed || c.climbing; }
    expect(climbed).toBe(true);
    expect(c.motor.y).toBeGreaterThan(6.5);
    expect(c.motor.z).toBeLessThan(-3);
    expect(c.pendingStamina).toBeGreaterThan(0);
  });
  it('will not climb with a heavy load', () => {
    const c = new PlayerController(world(), new THREE.PerspectiveCamera());
    c.teleportTo(0, 0); c.carrying = true;
    for (let i = 0; i < 300; i++) c.step(DT, 0, 1, false, false);
    expect(c.climbing).toBe(false); expect(c.motor.y).toBeLessThan(3);
  });
  it('vaults a low ledge when jumping toward it', () => {
    const c = new PlayerController(world(), new THREE.PerspectiveCamera());
    c.teleportTo(19.2, 0); c.rig.yaw = -Math.PI / 2; // facing +X
    let vaulted = false;
    for (let i = 0; i < 150; i++) { c.step(DT, 0, 1, false, i === 5); vaulted = vaulted || c.vaulting; }
    expect(vaulted).toBe(true); expect(c.motor.x).toBeGreaterThan(20.5); expect(c.motor.y).toBeCloseTo(2.9, 0);
  });
});

describe('swimming and diving', () => {
  const lake = { getHeightAt: () => -6, waterLevel: 0, halfSize: 1024 };
  it('dives below the surface, runs out of air, and surfaces', () => {
    const s = createMotorState(0, -0.5, 0); s.swimming = true;
    const mods = { speedMultiplier: 1, sprintAllowed: true };
    for (let i = 0; i < 240; i++) stepMotor(s, { moveX: 0, moveZ: 0, cameraYaw: 0, sprint: false, jump: false, dive: true }, lake, mods, DT);
    expect(s.diving).toBe(true); expect(s.y).toBeLessThan(-2.5);
    for (let i = 0; i < 240; i++) stepMotor(s, { moveX: 0, moveZ: 0, cameraYaw: 0, sprint: false, jump: false }, lake, mods, DT);
    expect(s.diving).toBe(false); expect(s.y).toBeGreaterThan(-1.6);
    expect(MOTOR.walkSpeed).toBeGreaterThan(0);
  });
});

describe('camera rig', () => {
  it('pulls in against solids and scales look by sensitivity', () => {
    const rig = new CameraRig(new THREE.PerspectiveCamera());
    rig.occluded = (x, _y, z) => Math.hypot(x, z - 2.5) < 1; // pillar between the pivot and the camera
    for (let i = 0; i < 5; i++) rig.update(DT, { x: 0, y: 0, z: 0 }, 1.6, () => -100);
    expect(rig.colliding).toBe(true);
    const a = new CameraRig(new THREE.PerspectiveCamera()); const b = new CameraRig(new THREE.PerspectiveCamera()); b.sensitivity = 2; b.invertY = true;
    a.applyInput(0.1, 0.1, 0); b.applyInput(0.1, 0.1, 0);
    expect(b.yaw).toBeCloseTo(a.yaw * 2, 6); expect(Math.sign(b.pitch - 0.15)).toBe(-Math.sign(a.pitch - 0.15));
  });
  it('blends toward a scripted shot and back', () => {
    const cam = new THREE.PerspectiveCamera();
    const rig = new CameraRig(cam);
    rig.setShot({ x: 10, y: 5, z: 10, lx: 0, ly: 1, lz: 0, fov: 40 }, 8);
    for (let i = 0; i < 180; i++) rig.update(DT, { x: 0, y: 0, z: 0 }, 1.6, () => 0);
    expect(cam.position.x).toBeGreaterThan(9); expect(cam.fov).toBeLessThan(45);
    rig.setShot(null, 8);
    for (let i = 0; i < 300; i++) rig.update(DT, { x: 0, y: 0, z: 0 }, 1.6, () => 0);
    expect(cam.position.x).toBeLessThan(1); expect(rig.shotActive).toBe(false);
  });
  it('transitions first/third person gradually when configured', () => {
    const rig = new CameraRig(new THREE.PerspectiveCamera());
    rig.viewTransitionSeconds = 0.4; rig.toggleMode();
    rig.update(0.1, { x: 0, y: 0, z: 0 }, 1.6, () => -100);
    expect(rig.viewBlend).toBeGreaterThan(0.1); expect(rig.viewBlend).toBeLessThan(0.9);
    for (let i = 0; i < 40; i++) rig.update(0.05, { x: 0, y: 0, z: 0 }, 1.6, () => -100);
    expect(rig.viewBlend).toBe(0);
  });
});

describe('avatar and visuals', () => {
  it('applies every hair style, outfit and pose without NaNs', () => {
    const av = new PlayerAvatar();
    for (const hairStyle of HAIR_STYLES) for (const outfit of OUTFIT_STYLES) av.setAppearance({ ...appearanceFromSeed(3, 'T'), hairStyle, outfit });
    av.setHeld('axe'); av.setCarrying(true);
    for (let v = 0; v < 6; v++) { const p = stonePose(v); for (const k of POSE_KEYS) expect(Number.isFinite(p[k])).toBe(true); av.applyPose(p); }
    av.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(av.group);
    expect(box.max.y - box.min.y).toBeGreaterThan(1.5); expect(box.max.y - box.min.y).toBeLessThan(2.4);
    av.dispose();
  });
  it('builds, streams and disposes statues and sites', () => {
    const scene = new THREE.Scene();
    const w: PlaceWorld = { seed: 4, halfSize: 1024, waterLevel: 0, spawn: { x: 0, z: 0 }, getHeightAt: () => 3, getSlopeAt: () => 0.1, getRegionAt: () => 'verdant_expanse' };
    const g = generateExploration(w); const pet = generatePetrified(w, g.sites);
    const d = pet.defs[0]!;
    const statues = new StatueField(scene, () => 3);
    statues.sync(d.x, d.z, pet.defs, () => 'discovered', 0);
    const view = statues.get(d.id)!;
    expect(view).toBeDefined(); view.setThaw(0.5); view.wake(0.5); view.setThaw(1);
    statues.sync(d.x + 5000, d.z, pet.defs, () => 'discovered', 0);
    expect(statues.views.size).toBe(0);
    const sites = new SiteField(scene, () => 3);
    const s = g.sites.find((x) => x.kind === 'city')!;
    sites.sync(s.x, s.z, g.sites, () => true, () => false, [], DT);
    expect(scene.children.length).toBeGreaterThan(0);
    sites.dispose(); statues.dispose();
  });
});

describe('frame-rate independence (real GameLoop)', () => {
  const flat = { ...world(), getHeightAt: () => 2 } as IWorldService;
  const simulate = (fps: number, jitter = 0): { distance: number; apex: number; yawSettle: number } => {
    const c = new PlayerController(flat, new THREE.PerspectiveCamera());
    c.teleportTo(0, 0);
    let jumpFrames = 0; let apex = 0;
    const loop = new GameLoop({
      isPlaying: () => true,
      fixed: (dt) => { c.step(dt, 0, 1, true, jumpFrames > 0 && jumpFrames < 4); apex = Math.max(apex, c.motor.y); },
      frame: () => undefined,
    });
    let t = 0; let n = 0;
    while (t < 5) { const dt = 1 / fps + (jitter ? ((n++ % 3) - 1) * jitter / fps : 0); loop.advance(dt); t += dt; if (t > 2 && t < 2.1) jumpFrames++; }
    const rig = new CameraRig(new THREE.PerspectiveCamera());
    for (let tt = 0; tt < 1; tt += 1 / fps) rig.update(1 / fps, { x: 0, y: 0, z: 0 }, 1.6, () => -100);
    return { distance: Math.abs(c.motor.z), apex: apex - 2, yawSettle: rig.targetDistance };
  };
  it('walks and sprints the same distance at 30, 60, 144 and 240 fps, with jitter', () => {
    const ref = simulate(60);
    for (const fps of [30, 144, 240]) expect(Math.abs(simulate(fps).distance - ref.distance) / ref.distance).toBeLessThan(0.03);
    expect(Math.abs(simulate(75, 0.4).distance - ref.distance) / ref.distance).toBeLessThan(0.03);
    expect(ref.distance).toBeGreaterThan(25);
  });
});
