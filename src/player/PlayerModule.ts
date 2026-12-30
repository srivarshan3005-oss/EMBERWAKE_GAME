import type * as THREE from 'three';
import { lerp } from '@/core/math';
import { CameraRig } from './CameraRig';
import type { PlayerAvatar } from './PlayerAvatar';
import { insideSolidBox, resolveFeatureCollisions, resolveSolidBoxes } from './collision';
import type { SolidBox } from './collision';
import { Traversal } from '@/character/traversal';
import type { TraversalWorld } from '@/character/traversal';
import { FeatureRenderer } from '@/world/FeatureRenderer';
import { createToken } from '@/core/ServiceRegistry';
import { createMotorState, stepMotor } from './PlayerMotor';
import type { MotorState } from './PlayerMotor';
import type { IPlayerService, PlayerSnapshot } from '@/shared/contracts/player';
import type { Saveable } from '@/shared/contracts/save';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { IWorldService, WorldFeature } from '@/shared/contracts/world';
import type { BiomeId, RegionId, Vec3 } from '@/shared/types';
import type { AnimInput } from '@/character/animation';
import { Tokens } from '@/shared/tokens';
import { createAvatar } from '@/character/avatarFactory';

const EYE_HEIGHT = 1.62;

/** Gives other modules (the character system) access to the visible avatar. */
export const PlayerAvatarToken = createToken<PlayerAvatar>('player-avatar');

/** Top of a feature the player can vault; trees, pillars and tall ruins are walls, not obstacles. */
export function vaultableTop(kind: string, y: number, scale: number): number {
  if (kind === 'rock') return y + 0.9 * scale;
  if (kind === 'ore_outcrop') return y + 1.1 * scale;
  return -Infinity;
}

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
  readonly traversal = new Traversal();
  /** Set by the character module: carrying a heavy load blocks vaulting and climbing. */
  carrying = false;
  /** Set by the survival layer: false when too tired to climb. */
  staminaOk = true;
  /** Stamina the traversal asked to spend since last read (the character module drains it). */
  pendingStamina = 0;
  /** True once on the frame traversal found a cliff that is too high to climb. */
  tooHighNotice = false;
  /** Air supply 0..1 while diving. */
  breath = 1;
  /** Building volumes that block walking and the camera. Filled by the character module. */
  solidBoxes: readonly SolidBox[] = [];
  /** Peak landing speed since last read (units/s); the survival layer converts it to fall damage. */
  impactSpeed = 0;
  private prevJump = false;
  private readonly featureScratch: WorldFeature[] = [];
  private readonly traversalWorld: TraversalWorld;
  region: RegionId | null = null;
  biome: BiomeId | null = null;

  constructor(private readonly world: IWorldService, camera: THREE.PerspectiveCamera) {
    this.motor = createMotorState(world.spawnPoint.x, world.spawnPoint.y, world.spawnPoint.z);
    this.rig = new CameraRig(camera);
    this.traversalWorld = {
      getHeightAt: (x, z) => world.getHeightAt(x, z),
      obstacleTopAt: (x, z) => {
        let top = world.getHeightAt(x, z);
        for (const f of this.nearby) {
          const r = FeatureRenderer.collisionRadius(f.kind, f.scale) + 0.15;
          if (r > 0.15 && Math.hypot(x - f.x, z - f.z) <= r) top = Math.max(top, vaultableTop(f.kind, f.y, f.scale));
        }
        return top;
      },
    };
    this.rig.occluded = (x, y, z) => {
      if (insideSolidBox(x, y, z, this.solidBoxes)) return true;
      const list = this.featureScratch;
      list.length = 0;
      world.queryFeatures(x, z, 2.5, list);
      for (const f of list) {
        if (f.kind === 'bush' || f.kind === 'reed') continue;
        const r = FeatureRenderer.collisionRadius(f.kind, f.scale);
        if (r === 0) continue;
        const top = f.kind === 'tree' ? f.y + 4.5 * f.scale : f.kind === 'ruin_pillar' ? f.y + 3.4 * f.scale : f.y + 1.1 * f.scale;
        if (y < top && Math.hypot(x - f.x, z - f.z) < r) return true;
      }
      return false;
    };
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
    this.traversal.cancel();
    this.impactSpeed = 0;
    this.prevJump = false;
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
    this.breath = 1; this.carrying = false; this.pendingStamina = 0; this.impactSpeed = 0;
    const s = this.world.spawnPoint;
    this.teleportTo(s.x, s.z);
    this.rig.yaw = 0;
    this.rig.pitch = 0.15;
    this.motor.yaw = 0;
    this.region = null;
    this.biome = null;
  }

  /** True while climbing or mantling a ledge. */
  get climbing(): boolean { return this.traversal.mode === 'climb'; }
  get vaulting(): boolean { return this.traversal.mode === 'vault' || this.traversal.mode === 'mantle'; }
  get diving(): boolean { return this.motor.diving; }
  /** True when the eyes are below the water surface. */
  get submerged(): boolean { return this.motor.swimming && this.motor.y + EYE_HEIGHT < this.world.waterLevel; }

  /** One fixed physics step. `moveX/moveZ/jump/sprint` come from input (zero when locked). */
  step(dt: number, moveX: number, moveZ: number, sprint: boolean, jump: boolean, crouch = false): void {
    this.prev.x = this.motor.x; this.prev.y = this.motor.y; this.prev.z = this.motor.z;
    const locked = this.controlsLocked;
    const m = this.motor;

    // Nearby solids feed both traversal probes and collision.
    this.nearby.length = 0;
    this.world.queryFeatures(m.x, m.z, 4, this.nearby);
    const sin = Math.sin(this.rig.yaw);
    const cos = Math.cos(this.rig.yaw);
    let wx = locked ? 0 : cos * moveX - sin * moveZ;
    let wz = locked ? 0 : -sin * moveX - cos * moveZ;
    const mag = Math.min(1, Math.hypot(wx, wz));
    const wl = Math.hypot(wx, wz);
    if (wl > 1e-4) { wx /= wl; wz /= wl; }
    const jumpPressed = jump && !this.prevJump && !locked;
    this.prevJump = jump;
    const tr = this.traversal.step(dt, m, {
      wishX: wx, wishZ: wz, moveMag: mag, jumpPressed, jumpHeld: jump && !locked, crouchHeld: crouch && !locked,
      grounded: m.grounded, swimming: m.swimming, locked, carrying: this.carrying, staminaOk: this.staminaOk,
    }, this.traversalWorld);
    this.pendingStamina += tr.staminaCost;
    if (tr.tooHigh) this.tooHighNotice = true;

    const vyBefore = m.vy;
    const groundedBefore = m.grounded;
    if (this.traversal.active) {
      m.sprinting = false; m.moving = false; m.swimming = false; m.crouched = false; m.diving = false;
    } else {
      stepMotor(
        m,
        {
          moveX: locked ? 0 : moveX, moveZ: locked ? 0 : moveZ, cameraYaw: this.rig.yaw,
          sprint: !locked && sprint && !this.carrying, jump: !locked && jump && !(this.carrying && m.grounded),
          crouch: !locked && crouch, dive: !locked && crouch,
        },
        this.world,
        { speedMultiplier: this.speedMultiplier * (this.carrying ? 0.64 : 1), sprintAllowed: this.sprintAllowed },
        dt,
      );
      this.xz.x = m.x;
      this.xz.z = m.z;
      resolveFeatureCollisions(this.xz, this.nearby);
      m.x = this.xz.x;
      m.z = this.xz.z;
      if (!groundedBefore && m.grounded && !m.swimming && vyBefore < -12) this.impactSpeed = Math.max(this.impactSpeed, -vyBefore);
    }
    if (this.solidBoxes.length > 0 && !this.traversal.active) {
      this.xz.x = m.x; this.xz.z = m.z;
      resolveSolidBoxes(this.xz, m.y, this.solidBoxes);
      m.x = this.xz.x; m.z = this.xz.z;
    }

    // Air supply: only the head under water drains it.
    if (this.submerged) this.breath = Math.max(0, this.breath - dt / 24);
    else this.breath = Math.min(1, this.breath + dt / 3);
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
    this.breath = 1; this.carrying = false; this.pendingStamina = 0; this.impactSpeed = 0;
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
  private readonly animInput: AnimInput = { speed: 0, vy: 0, grounded: true, swimming: false, diving: false, crouched: false, climbing: false, climbDir: 0, vaulting: false, carrying: false, turnRate: 0 };
  private lastAvatarYaw: number | null = null;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const world = ctx.services.get(Tokens.World);
    this.player = new PlayerController(world, ctx.render.camera);
    // Private materials: the arena stone effect tints this avatar's materials and must not leak onto shared ones.
    this.avatar = createAvatar({ privateMaterials: true });
    ctx.render.scene.add(this.avatar.group);
    ctx.services.register(PlayerAvatarToken, this.avatar);
    this.player.rig.viewTransitionSeconds = 0.3;
    ctx.events.on('player:outfitChanged', ({ color }) => this.avatar.setOutfitColor(color));
    ctx.events.on('player:styleChanged', ({ hairStyle, accessory }) => { this.avatar.setHairStyle(hairStyle); this.avatar.setAccessory(accessory); });
    ctx.events.on('player:facePresetChanged', ({ facePreset }) => this.avatar.setFacePreset(facePreset));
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
    p.rig.update(frame.dt || frame.realDt, visual, p.eyeHeight, groundAt, p.motor.sprinting);

    this.avatar.group.visible = p.rig.viewBlend > 0.2;
    this.avatar.group.position.set(vx, vy, vz);
    this.avatar.group.rotation.y = p.motor.yaw;
    const ai = this.animInput;
    ai.speed = Math.hypot(p.motor.vx, p.motor.vz); ai.vy = p.motor.vy; ai.grounded = p.motor.grounded;
    ai.swimming = p.motor.swimming; ai.diving = p.motor.diving; ai.crouched = p.motor.crouched;
    ai.climbing = p.climbing; ai.climbDir = p.traversal.climbDir; ai.vaulting = p.vaulting; ai.carrying = p.carrying;
    const yaw = p.motor.yaw;
    if (this.lastAvatarYaw !== null && frame.dt > 0) {
      const d = Math.atan2(Math.sin(yaw - this.lastAvatarYaw), Math.cos(yaw - this.lastAvatarYaw));
      // Yaw rate in the avatar's convention: positive = turning right. Clamped inside the animation controller.
      ai.turnRate = -d / frame.dt;
    } else ai.turnRate = 0;
    this.lastAvatarYaw = yaw;
    this.avatar.step(frame.dt, ai);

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
