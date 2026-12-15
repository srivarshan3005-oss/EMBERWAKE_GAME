import type { PerfAdvice, PerfSnapshot, IPerformanceService } from '@/shared/contracts/engine';

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export interface PerformanceMonitorOptions {
  targetFps?: number;
  /** Frames kept for the percentile window. */
  windowFrames?: number;
  /** Frames slower than this count as hitches. */
  longFrameMs?: number;
  heapMb?: () => number | null;
}

const LOWER_AFTER_SECONDS = 3;
const RAISE_AFTER_SECONDS = 20;
const COOLDOWN_SECONDS = 6;

/**
 * Frame-time statistics plus hysteresis quality advice. Pure and clock-free: callers feed real frame deltas,
 * so it is deterministic under test and never touches the DOM.
 */
export class PerformanceMonitor implements IPerformanceService {
  private readonly frames: Float32Array;
  private count = 0;
  private cursor = 0;
  private emaMs = 16.7;
  private longFrameCount = 0;
  private lowSeconds = 0;
  private highSeconds = 0;
  private cooldown = 0;
  private target: number;
  private render: RenderStats = { drawCalls: 0, triangles: 0, geometries: 0, textures: 0 };
  private cachedP95 = 0;
  private p95Age = Infinity;
  private readonly longFrameMs: number;
  private readonly heapMb: () => number | null;

  constructor(options: PerformanceMonitorOptions = {}) {
    this.frames = new Float32Array(Math.max(10, options.windowFrames ?? 120));
    this.target = options.targetFps ?? 60;
    this.longFrameMs = options.longFrameMs ?? 50;
    this.heapMb = options.heapMb ?? defaultHeapMb;
  }

  /**
   * @param realDt real elapsed seconds of the frame
   * @param observe feed the quality-advice window (only while the simulation is running; menu frames are throttled on purpose)
   */
  record(realDt: number, render?: RenderStats, observe = true): void {
    if (!(realDt > 0) || !Number.isFinite(realDt)) return;
    const ms = Math.min(realDt, 1) * 1000;
    this.frames[this.cursor] = ms;
    this.cursor = (this.cursor + 1) % this.frames.length;
    this.count = Math.min(this.count + 1, this.frames.length);
    this.emaMs += (ms - this.emaMs) * 0.1;
    this.p95Age += realDt;
    if (ms > this.longFrameMs) this.longFrameCount++;
    if (render) this.render = render;
    if (!observe) {
      this.lowSeconds = this.highSeconds = 0;
      return;
    }
    this.cooldown = Math.max(0, this.cooldown - realDt);
    const fps = 1000 / this.emaMs;
    if (fps < this.target * 0.85) {
      this.lowSeconds += realDt;
      this.highSeconds = 0;
    } else if (fps > this.target * 0.97) {
      this.highSeconds += realDt;
      this.lowSeconds = 0;
    } else {
      this.lowSeconds = this.highSeconds = 0;
    }
  }

  setTargetFps(fps: number): void {
    this.target = Number.isFinite(fps) && fps >= 15 ? fps : 60;
    this.lowSeconds = this.highSeconds = 0;
  }

  advice(): PerfAdvice {
    if (this.lowSeconds >= LOWER_AFTER_SECONDS) return 'lower';
    if (this.highSeconds >= RAISE_AFTER_SECONDS && this.cooldown <= 0) return 'raise';
    return 'hold';
  }

  acknowledge(): void {
    this.lowSeconds = this.highSeconds = 0;
    this.cooldown = COOLDOWN_SECONDS;
    this.emaMs = 1000 / this.target; // restart the estimate so one change is judged on fresh frames
  }

  get snapshot(): PerfSnapshot {
    return {
      fps: 1000 / this.emaMs,
      frameMs: this.emaMs,
      frameMsP95: this.p95(),
      longFrames: this.longFrameCount,
      drawCalls: this.render.drawCalls,
      triangles: this.render.triangles,
      geometries: this.render.geometries,
      textures: this.render.textures,
      heapMb: this.heapMb(),
    };
  }

  private p95(): number {
    if (this.count === 0) return 0;
    if (this.p95Age < 0.5) return this.cachedP95;
    const copy = Array.from(this.frames.subarray(0, this.count)).sort((a, b) => a - b);
    this.cachedP95 = copy[Math.min(copy.length - 1, Math.floor(copy.length * 0.95))] ?? 0;
    this.p95Age = 0;
    return this.cachedP95;
  }
}

function defaultHeapMb(): number | null {
  const memory = (globalThis as { performance?: { memory?: { usedJSHeapSize?: number } } }).performance?.memory;
  return memory?.usedJSHeapSize ? memory.usedJSHeapSize / (1024 * 1024) : null;
}
