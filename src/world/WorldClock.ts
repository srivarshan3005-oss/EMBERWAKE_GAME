import { DAY_LENGTH_SECONDS, START_HOUR } from '@/config/constants';
import { smoothstep } from '@/core/math';
import type { IWorldClock } from '@/shared/contracts/world';

export class WorldClock implements IWorldClock {
  hour = START_HOUR;
  day = 1;
  constructor(
    readonly dayLengthSeconds = DAY_LENGTH_SECONDS,
    private readonly onHour?: (hour: number, day: number) => void,
    private readonly onDay?: (day: number) => void,
  ) {}

  /** Sun elevation in [-1, 1]; sunrise at 6:00, noon at 12:00, sunset at 18:00. */
  get sunElevation(): number {
    return Math.sin(((this.hour - 6) / 12) * Math.PI);
  }
  get daylight(): number {
    return smoothstep(-0.12, 0.25, this.sunElevation);
  }
  get isNight(): boolean {
    return this.daylight < 0.15;
  }

  setHour(hour: number): void {
    this.hour = ((hour % 24) + 24) % 24;
  }

  update(dt: number): void {
    const prevHour = Math.floor(this.hour);
    this.hour += (dt / this.dayLengthSeconds) * 24;
    if (this.hour >= 24) {
      this.hour -= 24;
      this.day++;
      this.onDay?.(this.day);
    }
    const nowHour = Math.floor(this.hour);
    if (nowHour !== prevHour) this.onHour?.(nowHour, this.day);
  }

  reset(): void {
    this.hour = START_HOUR;
    this.day = 1;
  }
}
