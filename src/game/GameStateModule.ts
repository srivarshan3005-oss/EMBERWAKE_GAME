import { eraRank } from '@/shared/lore';
import type { IGameState } from '@/shared/contracts/game';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import type { EraId, GamePhase } from '@/shared/types';
import type { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/shared/events';
import { Tokens } from '@/shared/tokens';

export class GameState implements IGameState, Saveable {
  readonly saveId = 'game';
  readonly saveVersion = 1;
  phase: GamePhase = 'boot';
  era: EraId = 'survival';
  playtimeSeconds = 0;

  constructor(private readonly events: EventBus<GameEvents>) {}

  setPhase(phase: GamePhase): void {
    if (phase === this.phase) return;
    const from = this.phase;
    this.phase = phase;
    this.events.emit('game:phaseChanged', { from, to: phase });
  }

  setEra(era: EraId): void {
    if (eraRank(era) <= eraRank(this.era)) return; // eras only advance
    const from = this.era;
    this.era = era;
    this.events.emit('game:eraChanged', { from, to: era });
  }

  serialize(): unknown {
    return { era: this.era, playtimeSeconds: this.playtimeSeconds };
  }

  deserialize(data: unknown): void {
    const d = (data ?? {}) as { era?: EraId; playtimeSeconds?: number };
    this.era = d.era && eraRank(d.era) >= 0 ? d.era : 'survival';
    this.playtimeSeconds = typeof d.playtimeSeconds === 'number' && d.playtimeSeconds >= 0 ? d.playtimeSeconds : 0;
  }

  reset(): void {
    this.era = 'survival';
    this.playtimeSeconds = 0;
  }
}

export class GameStateModule implements GameModule {
  readonly id = 'game';
  readonly dependsOn = ['save'] as const;
  private state!: GameState;

  init(ctx: GameContext): void {
    this.state = new GameState(ctx.events);
    ctx.services.register(Tokens.Game, this.state);
    ctx.services.get(Tokens.Save).register(this.state);
  }

  fixedUpdate(dt: number): void {
    this.state.playtimeSeconds += dt;
  }
}
