import type * as THREE from 'three';
import { lerp } from '@/core/math';
import { CameraRig } from './CameraRig';
import { PlayerAvatar } from './PlayerAvatar';
import { resolveFeatureCollisions } from './collision';
import { createMotorState, stepMotor } from './PlayerMotor';
import type { MotorState } from './PlayerMotor';
import type { IPlayerService, PlayerSnapshot } from '@/shared/contracts/player';
import type { Saveable } from '@/shared/contracts/save';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { IWorldService, WorldFeature } from '@/shared/contracts/world';
import type { BiomeId, RegionId, Vec3 } from '@/shared/types';
import { Tokens } from '@/shared/tokens';

const EYE_HEIGHT = 1.62;

export class PlayerController implements IPlayerService, Saveable {
  readonly saveId = 'player';
  readonly saveVersion = 1;
  readonly eyeHeight = EYE_HEIGHT;
  readonly motor: MotorState;
  readonly rig: CameraRig;
  /** Previous fixed-step position for render interpolation. */
  readonly prev = { x: 0, y: 0, z: 0 };
  readonly position: Vec3 = { x: 0, y: 0, z: 0 };
  private readonly locks = new Set<string>();
  private readonly speedMods = new Map<string, number>();
  private readonly sprintBlocks = new Set<string>();
  private readonly nearby: WorldFeature[] = [];
  private readonly xz = { x: 0, z: 0 };
  region: RegionId | null = null;
  biome: BiomeId | null = null;

  constructor(private readonly world: IWorldService, camera: THREE.PerspectiveCamera) {
    this.motor = createMotorState(world.spawnPoint.x, world.spawnPoint.y, world.spawnPoint.z);
    this.rig = new CameraRig(camera);
    this.syncPosition();
    this.prev.x = this.position.x; this.prev.y = this.position.y; this.prev.z = this.position.z;
  }

  get yaw(): number { return this.motor.yaw; }
  get lookYaw(): number { return this.rig.yaw; }
  get grounded(): boolean { return this.motor.grounded; }
  get swimming(): boolean { return this.motor.swimming; }
  get sprinting(): boolean { return this.motor.sprinting; }
  get isMoving(): boolean { return this.motor.moving; }
  get controlsLocked(): boolean { return this.locks.size > 0; }

  lockControls(owner: string): void { this.locks.add(owner); }
  unlockControls(owner: string): void { this.locks.delete(owner); }
  setSpeedModifier(source: string, multiplier: number): void {
    if (multiplier === 1) this.speedMods.delete(source);
    else this.speedMods.set(source, Math.max(0, multiplier));
  }
  setSprintBlocked(source: string, blocked: boolean): void {
    if (blocked) this.sprintBlocks.add(source);
    else this.sprintBlocks.delete(source);
  }
  get speedMultiplier(): number {
    let m = 1;
    for (const v of this.speedMods.values()) m *= v;
    return m;
  }
  get sprintAllowed(): boolean { return this.sprintBlocks.size === 0; }

  getSnapshot(): PlayerSnapshot {
    const m = this.motor;
    return {
      position: { x: m.x, y: m.y, z: m.z },
      velocity: { x: m.vx, y: m.vy, z: m.vz },
      yaw: m.yaw,
      grounded: m.grounded,
      swimming: m.swimming,
      sprinting: m.sprinting,
    };
  }

  applyImpulse(x: number, y: number, z: number): void {
    this.motor.vx += Math.max(-18, Math.min(18, Number.isFinite(x) ? x : 0));
    this.motor.vy += Math.max(-16, Math.min(16, Number.isFinite(y) ? y : 0));
    this.motor.vz += Math.max(-18, Math.min(18, Number.isFinite(z) ? z : 0));
    this.motor.grounded = false;
    this.motor.swimming = false;
  }

  teleportTo(x: number, z: number, y?: number): void {
    const lim = this.world.halfSize - 6;
    this.motor.x = Math.max(-lim, Math.min(lim, x));
    this.motor.z = Math.max(-lim, Math.min(lim, z));
    const ground = Math.max(this.world.getHeightAt(this.motor.x, this.motor.z), this.world.waterLevel - 1);
    this.motor.y = y === undefined ? ground : Math.max(this.world.waterLevel - 2, y);
    const terrainHeight = this.world.getHeightAt(this.motor.x, this.motor.z);
    this.motor.grounded = this.motor.y <= terrainHeight + 0.08;
    this.motor.swimming = y === undefined && this.world.waterLevel - terrainHeight > 1.1;
    this.motor.vx = this.motor.vy = this.motor.vz = 0;
    this.syncPosition();
    this.prev.x = this.position.x; this.prev.y = this.position.y; this.prev.z = this.position.z;
  }

  respawn(): void {
    const s = this.world.spawnPoint;
    this.teleportTo(s.x, s.z);
    this.rig.yaw = 0;
    this.rig.pitch = 0.15;
    this.motor.yaw = 0;
    this.region = null;
    this.biome = null;
  }

  /** One fixed physics step. `moveX/moveZ/jump/sprint` come from input (zero when locked). */
  step(dt: number, moveX: number, moveZ: number, sprint: boolean, jump: boolean, crouch = false): void {
    this.prev.x = this.motor.x; this.prev.y = this.motor.y; this.prev.z = this.motor.z;
    const locked = this.controlsLocked;
    stepMotor(
      this.motor,
      { moveX: locked ? 0 : moveX, moveZ: locked ? 0 : moveZ, cameraYaw: this.rig.yaw, sprint: !locked && sprint, jump: !locked && jump, crouch: !locked && crouch },
      this.world,
      { speedMultiplier: this.speedMultiplier, sprintAllowed: this.sprintAllowed },
      dt,
    );
    this.nearby.length = 0;
    this.world.queryFeatures(this.motor.x, this.motor.z, 4, this.nearby);
    this.xz.x = this.motor.x;
    this.xz.z = this.motor.z;
    resolveFeatureCollisions(this.xz, this.nearby);
    this.motor.x = this.xz.x;
    this.motor.z = this.xz.z;
    this.syncPosition();
  }

  private syncPosition(): void {
    this.position.x = this.motor.x;
    this.position.y = this.motor.y;
    this.position.z = this.motor.z;
  }

  // ---- save ----
  serialize(): unknown {
    const m = this.motor;
    return { x: m.x, y: m.y, z: m.z, yaw: m.yaw, crouched: m.crouched, camYaw: this.rig.yaw, camPitch: this.rig.pitch, view: this.rig.mode };
  }
  deserialize(data: unknown): void {
    const d = (data ?? {}) as Record<string, unknown>;
    const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
    this.teleportTo(num(d.x, this.world.spawnPoint.x), num(d.z, this.world.spawnPoint.z));
    this.motor.yaw = num(d.yaw, 0);
    this.motor.crouched = d.crouched === true;
    this.rig.yaw = num(d.camYaw, 0);
    this.rig.pitch = num(d.camPitch, 0.15);
    this.rig.mode = d.view === 'first' ? 'first' : 'third';
    this.region = null;
    this.biome = null;
  }
  reset(): void {
    this.respawn();
  }
}

export class PlayerModule implements GameModule {
  readonly id = 'player';
  readonly dependsOn = ['world', 'input', 'save', 'game'] as const;
  private ctx!: GameContext;
  private player!: PlayerController;
  private avatar!: PlayerAvatar;
  private regionTimer = 0;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const world = ctx.services.get(Tokens.World);
    this.player = new PlayerController(world, ctx.render.camera);
    this.avatar = new PlayerAvatar();
    ctx.render.scene.add(this.avatar.group);
    ctx.events.on('player:outfitChanged', ({ color }) => this.avatar.setOutfitColor(color));
    ctx.services.register(Tokens.Player, this.player);
    ctx.services.get(Tokens.Save).register(this.player);
    ctx.events.on('game:phaseChanged', ({ to }) => {
      if (to === 'playing') this.regionTimer = 1; // announce the current region right away
    });
  }

  fixedUpdate(dt: number): void {
    const input = this.ctx.services.get(Tokens.Input);
    const mv = input.move;
    this.player.step(dt, mv.x, mv.y, input.isDown('sprint'), input.isDown('jump'), input.isDown('crouch'));
  }

  update(frame: FrameInfo): void {
    const { services, events } = this.ctx;
    const game = services.get(Tokens.Game);
    const world = services.get(Tokens.World);
    const input = services.get(Tokens.Input);
    const p = this.player;
    const groundAt = (x: number, z: number): number => world.getHeightAt(x, z);

    if (game.phase === 'menu') {
      // Present the same playable survivor in the 3D title lobby; no duplicate preview rig.
      this.avatar.group.visible = true;
      this.avatar.group.position.set(world.spawnPoint.x, world.spawnPoint.y, world.spawnPoint.z);
      this.avatar.group.rotation.y = Math.sin(frame.time * 0.22) * 0.16;
      this.avatar.animate(frame.realDt, 0, true);
      p.rig.orbit(frame.time, world.spawnPoint, groundAt);
      return;
    }
    if (game.phase === 'playing' && !p.controlsLocked) {
      const look = input.consumeLook();
      p.rig.applyInput(look.dx, look.dy, input.consumeZoom());
      if (input.wasPressed('toggleView')) p.rig.toggleMode();
    }

    const a = frame.alpha;
    const vx = lerp(p.prev.x, p.motor.x, a);
    const vy = lerp(p.prev.y, p.motor.y, a);
    const vz = lerp(p.prev.z, p.motor.z, a);
    const visual = { x: vx, y: vy, z: vz };
    p.rig.update(frame.dt || frame.realDt, visual, p.eyeHeight, groundAt);

    this.avatar.group.visible = p.rig.mode === 'third';
    this.avatar.group.position.set(vx, vy, vz);
    this.avatar.group.rotation.y = p.motor.yaw;
    this.avatar.group.scale.y = p.motor.crouched ? 0.72 : 1;
    this.avatar.animate(frame.dt, Math.hypot(p.motor.vx, p.motor.vz), p.motor.grounded);

    if (game.phase !== 'playing') return;
    this.regionTimer += frame.dt;
    if (this.regionTimer >= 0.5) {
      this.regionTimer = 0;
      const region = world.getRegionAt(p.motor.x, p.motor.z);
      if (region !== p.region) {
        const from = p.region;
        p.region = region;
        const isNew = world.discoverRegion(region);
        events.emit('player:regionChanged', { from, to: region, isNewDiscovery: isNew });
      }
      const biome = world.getBiomeAt(p.motor.x, p.motor.z);
      if (biome !== p.biome) {
        const from = p.biome;
        p.biome = biome;
        events.emit('player:biomeChanged', { from, to: biome });
      }
    }
  }

  dispose(): void {
    this.avatar.dispose();
  }
}
