import { FIXED_STEP } from '@/config/constants';
import type { FrameInfo } from '@/shared/contracts/module';

export interface LoopCallbacks {
  isPlaying(): boolean;
  fixed(dt: number): void;
  frame(info: FrameInfo): void;
  /** Maximum rendered frames per second for the current state; 0 / undefined = every display refresh. */
  frameCap?(playing: boolean): number;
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
  private suspendedFlag = false;

  constructor(private readonly cb: LoopCallbacks) {}

  get isRunning(): boolean {
    return this.running;
  }

  /** While suspended (lost WebGL context) frames are skipped entirely and no simulation time passes. */
  setSuspended(suspended: boolean): void {
    this.suspendedFlag = suspended;
    if (!suspended) this.last = performance.now(); // do not treat the outage as one huge frame
  }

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
      if (this.suspendedFlag) return;
      const cap = this.cb.frameCap?.(this.cb.isPlaying()) ?? 0;
      // 1 ms of tolerance: rAF timestamps jitter, and a 60 fps cap must not skip every other 60 Hz frame.
      if (cap > 0 && now - this.last < 1000 / cap - 1) return;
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
