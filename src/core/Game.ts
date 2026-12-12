import * as THREE from 'three';
import { EventBus } from './EventBus';
import { GameLoop } from './GameLoop';
import type { Logger } from './Logger';
import { ModuleManager } from './ModuleManager';
import { ServiceRegistry } from './ServiceRegistry';
import type { GameEvents } from '@/shared/events';
import type { GameConfig, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

export interface GameOptions {
  canvas: HTMLCanvasElement;
  config: GameConfig;
  log: Logger;
}

/** Composition root: owns the renderer, scene, services, modules and the loop. */
export class Game {
  readonly events: EventBus<GameEvents>;
  readonly services = new ServiceRegistry();
  readonly modules: ModuleManager;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly ctx: GameContext;
  private readonly loop: GameLoop;
  private readonly onResize = (): void => this.resize();

  constructor(private readonly opts: GameOptions) {
    const { canvas, config, log } = opts;
    this.events = new EventBus<GameEvents>(log);
    this.modules = new ModuleManager(log);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: config.quality !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, config.maxPixelRatio));
    this.renderer.shadowMap.enabled = config.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, config.viewDistanceChunks * 64 + 256);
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
      frame: (info) => {
        this.modules.update(info);
        this.modules.lateUpdate(info);
        this.renderer.render(this.scene, this.camera);
      },
    });
    window.addEventListener('resize', this.onResize);
    this.resize();
  }

  addModule(module: GameModule): this {
    this.modules.add(module);
    return this;
  }

  async start(): Promise<void> {
    await this.modules.initAll(this.ctx);
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    window.removeEventListener('resize', this.onResize);
    this.modules.disposeAll();
    this.renderer.dispose();
  }

  private resize(): void {
    const w = this.opts.canvas.clientWidth || window.innerWidth;
    const h = this.opts.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
