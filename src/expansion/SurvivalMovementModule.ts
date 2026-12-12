import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';

/** Makes sprinting a survival decision: exertion drains stamina and exhaustion blocks sprint. */
export class SurvivalMovementModule implements GameModule {
  readonly id = 'survival-movement';
  readonly dependsOn = ['gameplay', 'player', 'game'] as const;
  fixedUpdate(dt: number): void {
    const api = this.ctx.services.get(GameplayApiToken);
    const player = this.ctx.services.get(Tokens.Player);
    const stamina = api.vitals.state.stamina;
    if (player.sprinting) api.vitals.spendStamina(dt * 13);
    const current = api.vitals.state.stamina;
    player.setSprintBlocked('survival-exhaustion', current < 8 || (player.sprinting && current < 2));
    if (current >= 22 && stamina <= current) player.setSprintBlocked('survival-exhaustion', false);
  }
  private ctx!: GameContext;
  init(ctx: GameContext): void { this.ctx = ctx; }
}
