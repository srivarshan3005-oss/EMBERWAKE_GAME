import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import * as THREE from 'three';
import { initRenderPrefs, onRenderPrefsChanged } from '@/game/renderPrefs';
import { GraphicsController } from './GraphicsController';
import '@/shared/contracts/engineEvents';

/** Owns the live graphics tier: reacts to settings, applies profiles, and adapts to the measured frame rate. */
export class GraphicsModule implements GameModule {
  readonly id = 'graphics';
  readonly dependsOn = ['settings', 'engine'] as const;
  private ctx!: GameContext;
  private controller!: GraphicsController;
  private off: (() => void) | undefined;

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const settings = ctx.services.get(Tokens.Settings);
    const perf = ctx.services.get(Tokens.Perf);
    initRenderPrefs();
    const renderer = ctx.render.renderer;
    const size = new THREE.Vector2();
    this.controller = new GraphicsController({
      render: ctx.render, config: ctx.config, events: ctx.events, perf,
      viewport: () => {
        // A renderer that cannot report its size (test doubles, exotic backends) just means no render target is applied.
        if (typeof renderer.getSize !== 'function') return undefined;
        renderer.getSize(size);
        return { cssWidth: size.x, cssHeight: size.y, maxBufferEdge: Math.min(renderer.capabilities?.maxTextureSize ?? 4096, 8192) };
      },
      isTouch: () => typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches ?? false),
    });
    ctx.services.register(Tokens.Graphics, this.controller);
    const sync = (): void => {
      const { quality, adaptiveQuality, fpsCap } = settings.values;
      this.controller.setAdaptive(adaptiveQuality);
      perf.setTargetFps(fpsCap || 60);
      this.controller.setTier(quality);
    };
    sync();
    const offPrefs = onRenderPrefsChanged(() => this.controller.refresh());
    const offSettings = ctx.events.on('settings:changed', ({ keys }) => {
      if (keys.some((key) => key === 'quality' || key === 'adaptiveQuality' || key === 'fpsCap')) sync();
    });
    // The target ratio depends on the viewport, so recompute (debounced) when the window or orientation changes.
    let resizeTimer: ReturnType<typeof setTimeout> | undefined;
    const onResize = (): void => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => this.controller.refresh(), 250); };
    window.addEventListener('resize', onResize);
    this.off = (): void => { offPrefs(); offSettings(); clearTimeout(resizeTimer); window.removeEventListener('resize', onResize); };
  }

  update(frame: FrameInfo): void {
    this.controller.tick(frame.realDt, this.ctx.services.tryGet(Tokens.Game)?.phase === 'playing');
  }

  dispose(): void {
    this.off?.();
  }
}
