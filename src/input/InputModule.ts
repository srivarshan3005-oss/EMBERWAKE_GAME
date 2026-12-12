import { DomInput } from './DomInput';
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

  init(ctx: GameContext): void {
    this.state = new InputState(detectTouch());
    const game = ctx.services.get(Tokens.Game);
    this.dom = new DomInput(this.state, ctx.render.canvas, () => game.phase === 'playing');
    ctx.services.register(Tokens.Input, this.state);
    if (this.state.isTouch) this.touch = new TouchControls(this.state, ctx.services.get(Tokens.Ui).root);
    ctx.events.on('game:phaseChanged', ({ to }) => {
      this.state.setGameplayEnabled(to === 'playing');
      this.touch?.setVisible(to === 'playing');
      if (to !== 'playing') this.dom.releaseLock();
    });
    this.state.setGameplayEnabled(false);
  }

  lateUpdate(): void {
    this.state.endFrame();
  }

  dispose(): void {
    this.dom.dispose();
    this.touch?.dispose();
  }
}
