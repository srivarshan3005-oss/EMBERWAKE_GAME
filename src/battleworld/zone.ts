import { Rng, hash2 } from '@/core/Rng';

export interface Circle {
  x: number;
  z: number;
  r: number;
}

export interface ZonePhase {
  /** Target radius of this phase's safe circle. */
  readonly radius: number;
  /** Seconds the previous circle stays before shrinking. */
  readonly waitSec: number;
  readonly shrinkSec: number;
  /** Damage per second outside the circle while this phase is active. */
  readonly dps: number;
}

export const ZONE_PHASES: readonly ZonePhase[] = [
  { radius: 760, waitSec: 70, shrinkSec: 45, dps: 1 },
  { radius: 480, waitSec: 55, shrinkSec: 40, dps: 2 },
  { radius: 290, waitSec: 45, shrinkSec: 35, dps: 4 },
  { radius: 160, waitSec: 40, shrinkSec: 30, dps: 7 },
  { radius: 70, waitSec: 30, shrinkSec: 25, dps: 11 },
  { radius: 18, waitSec: 20, shrinkSec: 20, dps: 16 },
];

export type ZoneStatus = 'waiting' | 'shrinking' | 'final';

export interface ZoneHost {
  isLand(x: number, z: number): boolean;
  /** Candidate centres (settlement centres) used to bias circles toward places worth fighting over. */
  anchors: ReadonlyArray<{ x: number; z: number }>;
}

/** Deterministic shrinking safe zone. Pure logic: no rendering, no time source. */
export class SafeZone {
  /** Phase targets, each contained in the previous one. */
  readonly targets: Circle[] = [];
  readonly current: Circle = { x: 0, z: 0, r: 1450 };
  private from: Circle = { x: 0, z: 0, r: 1450 };
  phase = 0;
  status: ZoneStatus = 'waiting';
  private timer = 0;

  constructor(seed: number, host: ZoneHost, phases: readonly ZonePhase[] = ZONE_PHASES) {
    const rng = new Rng(hash2(seed ^ 0x20e3, 5, 11));
    let prev: Circle = { x: 0, z: 0, r: 880 };
    for (const p of phases) {
      let best: Circle | null = null;
      let bestScore = -Infinity;
      for (let t = 0; t < 24; t++) {
        const a = rng.next() * Math.PI * 2;
        const off = Math.sqrt(rng.next()) * Math.max(0, prev.r - p.radius) * 0.9;
        const c: Circle = { x: prev.x + Math.cos(a) * off, z: prev.z + Math.sin(a) * off, r: p.radius };
        if (!host.isLand(c.x, c.z)) continue;
        let near = Infinity;
        for (const s of host.anchors) near = Math.min(near, Math.hypot(s.x - c.x, s.z - c.z));
        const score = -near + rng.next() * 60;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      prev = best ?? { x: prev.x, z: prev.z, r: p.radius };
      this.targets.push(prev);
    }
    this.phases = phases;
    this.timer = phases[0]?.waitSec ?? 0;
  }
  private readonly phases: readonly ZonePhase[];

  get phaseCount(): number {
    return this.phases.length;
  }
  /** Circle that will be the safe zone after the current wait/shrink. */
  get next(): Circle {
    return this.targets[Math.min(this.phase, this.targets.length - 1)] as Circle;
  }
  get dps(): number {
    return (this.phases[Math.min(this.phase, this.phases.length - 1)] as ZonePhase).dps;
  }
  get secondsLeft(): number {
    return Math.max(0, this.timer);
  }

  update(dt: number): void {
    if (this.status === 'final') return;
    this.timer -= dt;
    if (this.status === 'waiting') {
      if (this.timer <= 0) {
        this.status = 'shrinking';
        this.from = { ...this.current };
        this.timer = (this.phases[this.phase] as ZonePhase).shrinkSec;
      }
    } else {
      const total = (this.phases[this.phase] as ZonePhase).shrinkSec;
      const t = Math.min(1, Math.max(0, 1 - this.timer / total));
      const to = this.next;
      this.current.x = this.from.x + (to.x - this.from.x) * t;
      this.current.z = this.from.z + (to.z - this.from.z) * t;
      this.current.r = this.from.r + (to.r - this.from.r) * t;
      if (this.timer <= 0) {
        this.current.x = to.x;
        this.current.z = to.z;
        this.current.r = to.r;
        if (this.phase >= this.phases.length - 1) {
          this.status = 'final';
        } else {
          this.phase++;
          this.status = 'waiting';
          this.timer = (this.phases[this.phase] as ZonePhase).waitSec;
        }
      }
    }
  }

  /** Metres outside the current safe circle (0 when inside). */
  outsideBy(x: number, z: number): number {
    return Math.max(0, Math.hypot(x - this.current.x, z - this.current.z) - this.current.r);
  }
}
