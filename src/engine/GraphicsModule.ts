import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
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
    this.controller = new GraphicsController({ render: ctx.render, config: ctx.config, events: ctx.events, perf });
    ctx.services.register(Tokens.Graphics, this.controller);
    const sync = (): void => {
      const { quality, adaptiveQuality, fpsCap } = settings.values;
      this.controller.setAdaptive(adaptiveQuality);
      perf.setTargetFps(fpsCap || 60);
      this.controller.setTier(quality);
    };
    sync();
    this.off = ctx.events.on('settings:changed', ({ keys }) => {
      if (keys.some((key) => key === 'quality' || key === 'adaptiveQuality' || key === 'fpsCap')) sync();
    });
  }

  update(frame: FrameInfo): void {
    this.controller.tick(frame.realDt, this.ctx.services.tryGet(Tokens.Game)?.phase === 'playing');
  }

  dispose(): void {
    this.off?.();
  }
}
