import { WorldSystem, type WorldConfig, type Vec3 } from '../../src/civilization';
import { makeDeps } from './fakes';

export function makeWorld(cfg: WorldConfig = {}, opts: { era?: number; capacity?: number } = {}) {
  const f = makeDeps();
  const player: { pos: Vec3 } = { pos: { x: 0, y: 0, z: 0 } };
  const tech = { era: opts.era ?? 1, currentEra() { return this.era; } };
  const housing = { cap: opts.capacity ?? 10, capacity() { return this.cap; } };
  const w = new WorldSystem({ ...f.deps, player: { position: () => ({ ...player.pos }) }, housing, tech }, { seed: 1, dayLengthSeconds: 120, randomEvents: false, wildlife: { stepSeconds: 4 }, ...cfg });
  const days = (n: number) => { for (let i = 0; i < n; i++) { for (let t = 0; t < 120; t += 4) w.update(4); } };
  return { ...f, w, player, tech, housing, days };
}
export type World = ReturnType<typeof makeWorld>;
export const names = (log: Array<[string, unknown]>, t: string) => log.filter(([x]) => x === t).map(([, p]) => p as Record<string, unknown>);
