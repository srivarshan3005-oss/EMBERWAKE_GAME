import * as THREE from 'three';
import { WATER_LEVEL, WORLD_SIZE } from '@/config/constants';
import { createToken } from '@/core/ServiceRegistry';
import { ChunkRenderer } from './ChunkRenderer';
import { SkyLighting } from './SkyLighting';
import { WorldService } from './WorldService';
import { createWaterBump } from './WaterTexture';
import type { IGraphicsService } from '@/shared/contracts/engine';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

/** Foundation-internal: lets the game flow force-load and flush terrain around a point. */
export interface WorldStreaming {
  /** Synchronously load and build everything around (x, z). Use for new game / continue. */
  prepare(x: number, z: number): void;
  /** Live chunk radius (clamped 2..8). Fog/sky range keeps its startup size until restart. */
  setViewDistance(chunks: number): void;
  /** Live shadow toggle for sun light, terrain and trees. */
  setShadows(on: boolean): void;
}
export const WorldStreamingToken = createToken<WorldStreaming>('world-streaming');

export class WorldModule implements GameModule {
  readonly id = 'world';
  readonly dependsOn = ['save', 'game', 'graphics'] as const;
  private ctx!: GameContext;
  private world!: WorldService;
  private chunks!: ChunkRenderer;
  private sky!: SkyLighting;
  private water!: THREE.Mesh;
  private waterBump: THREE.Texture | null = null;
  private baseRadius = 5;
  /** Manual chunk-radius override (only set through the legacy streaming contract). */
  private manualRadius: number | null = null;
  private graphics: IGraphicsService | undefined;
  private readonly offs: Array<() => void> = [];

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.baseRadius = ctx.config.viewDistanceChunks;
    this.graphics = ctx.services.tryGet(Tokens.Graphics);
    this.world = new WorldService(ctx.events);
    ctx.services.register(Tokens.World, this.world);
    ctx.services.get(Tokens.Save).register(this.world);

    this.chunks = new ChunkRenderer(this.world, ctx.config.shadows);
    ctx.render.scene.add(this.chunks.root);
    this.sky = new SkyLighting(ctx.render.scene, ctx.render.camera.far, ctx.config.shadows);

    const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE * 4, WORLD_SIZE * 4);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhongMaterial({ color: 0x2f88b3, transparent: true, opacity: 0.72, shininess: 90, specular: 0x99ccee, depthWrite: false });
    this.waterBump = createWaterBump();
    if (this.waterBump) {
      waterMat.bumpMap = this.waterBump;
      waterMat.bumpScale = 0.9;
    }
    this.waterBump = createWaterBump();
    if (this.waterBump) {
      waterMat.bumpMap = this.waterBump;
      waterMat.bumpScale = 0.9;
    }
    this.water = new THREE.Mesh(waterGeo, waterMat);
    this.water.position.y = WATER_LEVEL;
    this.water.renderOrder = 1;
    ctx.render.scene.add(this.water);

    this.offs.push(
      ctx.events.on('world:chunkLoaded', ({ cx, cz }) => this.chunks.enqueue(cx, cz)),
      ctx.events.on('world:chunkUnloaded', ({ cx, cz }) => this.chunks.remove(cx, cz)),
      ctx.events.on('world:featureRemoved', ({ id }) => {
        const [, cx, cz] = id.split(':');
        this.chunks.refreshFeatures(Number(cx), Number(cz));
      }),
    );
    ctx.services.register(WorldStreamingToken, {
      prepare: (x, z) => {
        this.chunks.clear();
        this.world.loadAround(x, z, this.radius);
        this.chunks.process(Infinity, x, z);
      },
      setViewDistance: (chunks) => { this.manualRadius = Math.min(8, Math.max(2, Math.round(chunks))); },
      setShadows: (on) => { this.chunks.setShadows(on); this.sky.setShadows(on); },
    });
    // Backdrop for the main menu.
    const s = this.world.spawnPoint;
    this.world.loadAround(s.x, s.z, this.radius);
    this.chunks.process(Infinity, s.x, s.z);
  }

  update(frame: FrameInfo): void {
    const player = this.ctx.services.tryGet(Tokens.Player);
    const phase = this.ctx.services.get(Tokens.Game).phase;
    const focus = phase === 'menu' || !player ? this.world.spawnPoint : player.position;
    this.world.clock.update(frame.dt);
    this.world.loadAround(focus.x, focus.z, this.radius, 2);
    this.chunks.process(4, focus.x, focus.z);
    const cam = this.ctx.render.camera.position;
    this.sky.update(this.world.clock, focus, cam);
    if (this.waterBump) {
      this.waterBump.offset.x += frame.realDt * 0.0021;
      this.waterBump.offset.y += frame.realDt * 0.0013;
    }
    if (this.waterBump) {
      this.waterBump.offset.x += frame.realDt * 0.0021;
      this.waterBump.offset.y += frame.realDt * 0.0013;
    }
    (this.water.material as THREE.MeshPhongMaterial).color.setScalar(1).multiplyScalar(0.35 + 0.65 * this.world.clock.daylight).multiply(WATER_TINT);
  }

  /** Follows the live graphics tier (settings or adaptive quality) instead of the boot-time value. */
  private get radius(): number {
    return this.manualRadius ?? this.graphics?.profile.viewDistanceChunks ?? this.baseRadius;
  }

  get stats(): { builtChunks: number; pendingChunks: number } {
    return { builtChunks: this.chunks.builtCount, pendingChunks: this.chunks.pendingCount };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.chunks.dispose();
    this.sky.dispose();
    this.water.geometry.dispose();
    this.waterBump?.dispose();
    (this.water.material as THREE.Material).dispose();
    this.water.removeFromParent();
  }
}

const WATER_TINT = new THREE.Color(0x2f88b3);
