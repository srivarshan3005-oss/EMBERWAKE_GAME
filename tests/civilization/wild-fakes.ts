import { RegionLayout, SeasonClock, WildlifeSystem, type WildlifeConfig, type WildlifeDeps, type Vec3 } from '../../src/civilization';
import { FakeStock } from './fakes';

export function makeWild(cfg: WildlifeConfig = {}, over: Partial<WildlifeDeps> = {}) {
  const stock = new FakeStock();
  const log: Array<[string, Record<string, unknown>]> = [];
  const player: { pos: Vec3 | null } = { pos: null };
  const deps: WildlifeDeps = {
    world: { isWalkable: () => true, groundHeightAt: () => 0 },
    regions: new RegionLayout(),
    stockpile: stock,
    events: { emit: (t, p) => { log.push([t, p as unknown as Record<string, unknown>]); } },
    penCenter: () => ({ x: 14, y: 0, z: 14 }),
    playerPosition: () => player.pos,
    ...over,
  };
  const w = new WildlifeSystem(deps, { dayLengthSeconds: 120, stepSeconds: 4, seed: 1, ...cfg });
  const clock = new SeasonClock(40);
  /** Simulate `days` days using real steps and the daily tick. */
  const run = (days: number, from = 0) => {
    for (let d = from; d < from + days; d++) {
      if (clock.isSeasonStart(d)) w.onSeason(clock.seasonOf(d));
      for (let t = 0; t < 120; t += 4) w.update(4);
      w.dailyTick(d + 1, clock.seasonOf(d), clock.vegetation(clock.seasonOf(d)));
    }
  };
  return { w, stock, log, player, clock, run };
}
export const evs = (log: Array<[string, Record<string, unknown>]>, t: string) => log.filter(([x]) => x === t).map(([, p]) => p);
