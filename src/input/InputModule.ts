import { DomInput } from './DomInput';
import { InputRouter } from './InputRouter';
import { InputState } from './InputState';
import { TouchControls } from './TouchControls';
import type { GameContext, GameModule } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';

export function detectTouch(): boolean {
  if (typeof window === 'undefined') return false;
  const hasTouch = 'ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0;
  if (!hasTouch) return false;
  const coarse = typeof window.matchMedia !== 'function' || window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(any-pointer: coarse)').matches;
  return coarse;
}

export class InputModule implements GameModule {
  readonly id = 'input';
  readonly dependsOn = ['ui', 'game'] as const;
  private state!: InputState;
  private dom!: DomInput;
  private touch: TouchControls | null = null;
  private router!: InputRouter;
  private offPhase: (() => void) | undefined;

  init(ctx: GameContext): void {
    this.state = new InputState(detectTouch());
    const game = ctx.services.get(Tokens.Game);
    this.dom = new DomInput(this.state, ctx.render.canvas, () => game.phase === 'playing');
    ctx.services.register(Tokens.Input, this.state);
    if (this.state.isTouch) this.touch = new TouchControls(this.state, ctx.services.get(Tokens.Ui).root);
    // The router is the single decision point for "does gameplay receive input right now?".
    this.router = new InputRouter((_active, gameplayActive) => {
      this.state.setGameplayEnabled(gameplayActive);
      this.touch?.setVisible(gameplayActive);
    });
    ctx.services.register(Tokens.InputRouter, this.router);
    // Coarse default; the game flow refines it (e.g. 'dead', 'spectate') on every flow transition.
    this.offPhase = ctx.events.on('game:phaseChanged', ({ to }) => {
      this.router.setBase(to === 'playing' ? 'gameplay' : 'menu');
      if (to !== 'playing') this.dom.releaseLock();
    });
    this.state.setGameplayEnabled(false);
  }

  lateUpdate(): void {
    this.state.endFrame();
  }

  dispose(): void {
    this.offPhase?.();
    this.dom.dispose();
    this.touch?.dispose();
  }
}
