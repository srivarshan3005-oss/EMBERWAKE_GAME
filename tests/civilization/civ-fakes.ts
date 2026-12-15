import { CivilizationSystem, type CivilizationConfig, type TribeId } from '../../src/civilization';
import { makeDeps } from './fakes';

export function makeCiv(opts: { seed?: number; config?: CivilizationConfig; withPlayer?: boolean; capacity?: number; era?: number } = {}) {
  const f = makeDeps();
  const playerPos = { x: 0, y: 0, z: 0 };
  const housing = { cap: opts.capacity ?? 6, capacity() { return this.cap; } };
  const tech = { era: opts.era ?? 1, currentEra() { return this.era; } };
  const civ = new CivilizationSystem(
    { ...f.deps, ...(opts.withPlayer ? { player: { position: () => ({ ...playerPos }) } } : {}), housing, tech },
    { seed: opts.seed ?? 1, ...(opts.config ?? {}) },
  );
  return { ...f, civ, playerPos, housing, tech };
}

export type Civ = ReturnType<typeof makeCiv>;

/** Contact + raise standing + sign a trade pact. */
export function friendWith(civ: Civ['civ'], id: TribeId, affinity = 40, trust = 20): void {
  civ.diplomacy.contact(id);
  civ.diplomacy.adjust(id, affinity, trust);
  const r = civ.diplomacy.proposeTradePact(id);
  if (!r.ok) throw new Error(`pact failed: ${r.reason}`);
}

export const events = (log: Array<[string, unknown]>, type: string) => log.filter(([t]) => t === type).map(([, p]) => p as Record<string, unknown>);
