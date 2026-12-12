export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

/** Pure calendar: day number → season. A year is four equal seasons. */
export class SeasonClock {
  readonly seasonLength: number;
  constructor(readonly yearLengthDays = 40) { this.seasonLength = Math.max(1, Math.floor(yearLengthDays / 4)); }
  dayOfYear(day: number): number { return ((day % (this.seasonLength * 4)) + this.seasonLength * 4) % (this.seasonLength * 4); }
  year(day: number): number { return Math.floor(day / (this.seasonLength * 4)); }
  seasonOf(day: number): Season { return SEASONS[Math.floor(this.dayOfYear(day) / this.seasonLength)] as Season; }
  isSeasonStart(day: number): boolean { return this.dayOfYear(day) % this.seasonLength === 0; }
  /** Vegetation growth multiplier. */
  vegetation(s: Season): number { return s === 'spring' ? 1.3 : s === 'summer' ? 1 : s === 'autumn' ? 0.8 : 0.4; }
  /** Crop / forage yield multiplier for tribal food production. */
  harvest(s: Season): number { return s === 'spring' ? 0.9 : s === 'summer' ? 1.1 : s === 'autumn' ? 1.25 : 0.6; }
}
