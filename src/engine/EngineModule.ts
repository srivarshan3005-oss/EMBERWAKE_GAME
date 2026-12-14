import { AssetManager } from '@/core/AssetManager';
import { PerformanceMonitor } from '@/core/PerformanceMonitor';
import { SceneManager } from '@/core/SceneManager';
import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import '@/shared/contracts/engineEvents';

/**
 * Core engine services every other module can rely on: asset cache, scene-root ownership and frame
 * performance monitoring. Registered first so everything else can depend on it.
 */
export class EngineModule implements GameModule {
  readonly id = 'engine';
  private ctx!: GameContext;
  private assets!: AssetManager;
  private scenes!: SceneManager;
  private perf!: PerformanceMonitor;
  private off: (() => void) | undefined;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.assets = new AssetManager({ log: ctx.log.child('assets') });
    this.scenes = new SceneManager(ctx.render.scene, ctx.log.child('scenes'));
    this.perf = new PerformanceMonitor({ targetFps: ctx.config.fpsCap || 60 });
    ctx.services.register(Tokens.Assets, this.assets);
    ctx.services.register(Tokens.Scenes, this.scenes);
    ctx.services.register(Tokens.Perf, this.perf);
    this.off = ctx.events.on('flow:stateChanged', ({ to }) => this.scenes.setFlowState(to));
  }

  update(frame: FrameInfo): void {
    const { info } = this.ctx.render.renderer;
    const playing = this.ctx.services.tryGet(Tokens.Game)?.phase === 'playing';
    this.perf.record(
      frame.realDt,
      { drawCalls: info.render.calls, triangles: info.render.triangles, geometries: info.memory.geometries, textures: info.memory.textures },
      playing,
    );
  }

  dispose(): void {
    this.off?.();
    this.scenes.disposeAll();
    this.assets.dispose();
  }
}
