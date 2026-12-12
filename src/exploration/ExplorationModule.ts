import type { FrameInfo, GameContext, GameModule } from '@/shared/contracts/module';
import type { ISaveService } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import { ExpeditionSystem } from './ExpeditionSystem';
import { createToken } from '@/core/ServiceRegistry';

export const ExpeditionToken = createToken<ExpeditionSystem>('ExpeditionSystem');

export class ExplorationModule implements GameModule {
  readonly id = 'exploration';
  readonly dependsOn = ['save', 'game'] as const;
  private ctx: GameContext | null = null;
  private system: ExpeditionSystem | null = null;
  private readonly offs: Array<() => void> = [];
  init(ctx: GameContext): void {
    this.ctx = ctx;
    const game = ctx.services.get(Tokens.Game);
    const saves = ctx.services.get(Tokens.Save) as ISaveService;
    const world = ctx.services.get(Tokens.World);
    this.system = new ExpeditionSystem(world.seed);
    ctx.services.register(ExpeditionToken, this.system);
    this.offs.push(ctx.events.on('world:seedChanged', ({ seed }) => this.system?.reseed(seed)));
    saves.register({
      saveId: this.system.saveId,
      saveVersion: this.system.saveVersion,
      serialize: () => this.system!.serialize(),
      deserialize: (data, version) => this.system!.deserialize(data, version),
      reset: () => this.system!.reseed(ctx.services.get(Tokens.World).seed),
    });
    ctx.log.info('Exploration system initialized', { islands: this.system.listIslands().length, phase: game.phase });
  }
  update(frame: FrameInfo): void {
    if (this.ctx?.services.get(Tokens.Game).phase === 'playing') this.system?.advance(frame.dt);
  }
  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    if (this.ctx) this.ctx.services.unregister(ExpeditionToken);
    this.ctx = null; this.system = null;
  }
}
