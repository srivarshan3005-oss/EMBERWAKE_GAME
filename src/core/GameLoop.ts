import { FIXED_STEP } from '@/config/constants';
import type { FrameInfo } from '@/shared/contracts/module';

export interface LoopCallbacks {
  isPlaying(): boolean;
  fixed(dt: number): void;
  frame(info: FrameInfo): void;
}

/**
 * Fixed-timestep simulation with a variable-rate render step.
 * `advance()` is public so the loop is fully testable without requestAnimationFrame.
 */
export class GameLoop {
  readonly fixedStep = FIXED_STEP;
  readonly maxSubSteps = 5;
  private accumulator = 0;
  private time = 0;
  private rafId = 0;
  private last = 0;
  private running = false;

  constructor(private readonly cb: LoopCallbacks) {}

  advance(realDt: number): FrameInfo {
    const clamped = Math.min(Math.max(realDt, 0), 0.25);
    this.time += clamped;
    const playing = this.cb.isPlaying();
    if (playing) {
      this.accumulator += clamped;
      let steps = 0;
      while (this.accumulator >= this.fixedStep && steps < this.maxSubSteps) {
        this.cb.fixed(this.fixedStep);
        this.accumulator -= this.fixedStep;
        steps++;
      }
      if (steps === this.maxSubSteps) this.accumulator = 0; // spiral-of-death guard
    } else {
      this.accumulator = 0;
    }
    const info: FrameInfo = {
      dt: playing ? clamped : 0,
      realDt: clamped,
      time: this.time,
      alpha: playing ? this.accumulator / this.fixedStep : 1,
    };
    this.cb.frame(info);
    return info;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number): void => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      this.advance((now - this.last) / 1000);
      this.last = now;
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }
}
