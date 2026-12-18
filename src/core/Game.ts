import { ToonPost, resolveToonEnabled } from '../engine/ToonPost';
import * as THREE from 'three';
import { EventBus } from './EventBus';
import { disposeObject3D } from './Disposal';
import { GameLoop } from './GameLoop';
import type { Logger } from './Logger';
import { ModuleManager, type InitReport } from './ModuleManager';
import { ServiceRegistry } from './ServiceRegistry';
import { IDLE_FPS, QUALITY_PROFILES, farPlaneFor } from '@/config/qualityProfiles';
import type { GameEvents } from '@/shared/events';
import '@/shared/contracts/engineEvents';
import type { FrameInfo, GameConfig, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

export interface GameOptions {
  canvas: HTMLCanvasElement;
  config: GameConfig;
  log: Logger;
}

/** Consecutive failed renders before the engine gives up and reports a fatal error instead of spamming. */
const MAX_CONSECUTIVE_RENDER_FAILURES = 90;

/** Composition root: owns the renderer, scene, services, modules and the loop. */
export class Game {
  readonly events: EventBus<GameEvents>;
  readonly services = new ServiceRegistry();
  readonly modules: ModuleManager;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  private toon: ToonPost | null = null;
  readonly ctx: GameContext;
  private readonly loop: GameLoop;
  private readonly onResize = (): void => this.resize();
  private readonly onContextLost = (event: Event): void => {
    event.preventDefault(); // required, otherwise the browser never fires `webglcontextrestored`
    this.contextLost = true;
    this.loop.setSuspended(true);
    this.opts.log.warn('WebGL context lost; rendering suspended until it is restored');
    this.events.emit('engine:contextLost', {});
    this.pauseForContextLoss();
  };
  private readonly onContextRestored = (): void => {
    this.contextLost = false;
    this.lastW = this.lastH = 0;
    this.resize();
    this.loop.setSuspended(false);
    this.opts.log.info('WebGL context restored');
    this.events.emit('engine:contextRestored', {});
  };
  private resizeObserver: ResizeObserver | null = null;
  private lastW = 0;
  private lastH = 0;
  private contextLost = false;
  private renderFailures = 0;
  private disposed = false;

  constructor(private readonly opts: GameOptions) {
    const { canvas, config, log } = opts;
    this.events = new EventBus<GameEvents>(log);
    this.modules = new ModuleManager(log, {
      onFailed: (failure) =>
        this.events.emit('engine:moduleFailed', { id: failure.id, stage: failure.reason, optional: failure.optional, message: failure.message }),
      onQuarantined: (id) => {
        this.events.emit('engine:moduleQuarantined', { id });
        this.events.emit('ui:toast', { message: `A game system ("${id}") stopped after repeated errors. Save and reload if something looks wrong.`, kind: 'warning' });
      },
    });
    const profile = QUALITY_PROFILES[config.quality];
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: profile.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, config.maxPixelRatio));
    this.renderer.shadowMap.enabled = config.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, farPlaneFor(config.viewDistanceChunks));
    if (resolveToonEnabled(window.location.search, config.quality)) {
      try {
        this.toon = new ToonPost(this.renderer, this.scene, this.camera, profile.antialias ? 4 : 0);
      } catch (error) {
        log.warn('anime style unavailable, using classic rendering', error);
      }
    }
    this.ctx = {
      services: this.services,
      events: this.events,
      log,
      render: { scene: this.scene, camera: this.camera, renderer: this.renderer, canvas },
      config,
    };
    this.loop = new GameLoop({
      isPlaying: () => this.services.tryGet(Tokens.Game)?.phase === 'playing',
      fixed: (dt) => this.modules.fixedUpdate(dt),
      frame: (info) => this.renderFrame(info),
      frameCap: (playing) => (playing ? this.playingFrameCap() : IDLE_FPS),
    });
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.onResize);
      this.resizeObserver.observe(canvas);
    }
    this.resize();
  }

  addModule(module: GameModule): this {
    this.modules.add(module);
    return this;
  }

  /** Initializes every module and starts the loop. Throws `ModuleInitError` if a required module fails. */
  async start(): Promise<InitReport> {
    try {
      const report = await this.modules.initAll(this.ctx);
      this.loop.start();
      return report;
    } catch (error) {
      this.dispose(); // never leave a half-initialized engine running behind the error screen
      throw error;
    }
  }

  get isContextLost(): boolean {
    return this.contextLost;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loop.stop();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    this.opts.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.opts.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.modules.disposeAll();
    // Anything a module forgot to free: walk what is left in the scene and release its GPU resources.
    for (const child of [...this.scene.children]) disposeObject3D(child);
    this.events.clear();
    this.toon?.dispose();
    this.renderer.dispose();
  }

  private renderFrame(info: FrameInfo): void {
    this.modules.update(info);
    this.modules.lateUpdate(info);
    if (this.contextLost) return;
    try {
      if (this.toon) {
        try {
          this.toon.render();
        } catch (error) {
          this.opts.log.warn('anime style failed, switching to classic rendering', error);
          this.toon.dispose();
          this.toon = null;
          this.renderer.render(this.scene, this.camera);
        }
      } else {
        this.renderer.render(this.scene, this.camera);
      }
      this.renderFailures = 0;
    } catch (error) {
      this.renderFailures++;
      if (this.renderFailures === 1) this.opts.log.error('render failed', error);
      if (this.renderFailures >= MAX_CONSECUTIVE_RENDER_FAILURES) {
        this.loop.stop();
        this.events.emit('engine:error', {
          source: 'renderer',
          message: 'The graphics renderer keeps failing. Try lowering the graphics quality or reloading the page.',
          fatal: true,
        });
      }
    }
  }

  private playingFrameCap(): number {
    return this.services.tryGet(Tokens.Settings)?.values.fpsCap ?? this.opts.config.fpsCap ?? 0;
  }

  /** The simulation must not run unattended while nothing can be drawn. */
  private pauseForContextLoss(): void {
    const flow = this.services.tryGet(Tokens.Flow);
    if (flow?.isSimulating && flow.state !== 'playerDead') flow.pause();
  }

  private resize(): void {
    const w = this.opts.canvas.clientWidth || window.innerWidth;
    const h = this.opts.canvas.clientHeight || window.innerHeight;
    if (w === this.lastW && h === this.lastH) return; // avoid reallocating the drawing buffer for no-op events
    if (w <= 0 || h <= 0) return;
    this.lastW = w;
    this.lastH = h;
    this.renderer.setSize(w, h, false);
    this.toon?.setSize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
