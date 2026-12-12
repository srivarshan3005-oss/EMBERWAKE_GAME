import { createGameplay, type GameplayApi } from '../../src/gameplay';
import { makePorts } from './testPorts';

export function makeGame(seed = 1, inventorySlots = 30) {
  const t = makePorts();
  const g = createGameplay(t.ports, { seed, inventorySlots });
  return { ...t, g };
}

/** TEST CHEAT: marks techs as researched without paying for them. */
export function unlockTechs(g: GameplayApi, ids: string[]): void {
  g.science.restore({
    knowledge: g.science.getKnowledge(),
    completed: [...new Set([...g.science.getCompletedTechs(), ...ids])],
    active: null,
    discoveries: g.science.getDiscoveries(),
    experimentRuns: [],
  });
}

/** TEST CHEAT: grants materials, places the blueprint and finishes construction instantly. */
export function buildNow(g: GameplayApi, blueprintId: string, x: number, z: number, rotation = 0): string {
  const bp = g.construction.getBlueprint(blueprintId);
  if (!bp) throw new Error(`no blueprint ${blueprintId}`);
  for (const c of bp.cost) g.inventory.add(c.itemId, c.count);
  const r = g.construction.place(blueprintId, x, z, rotation, g.inventory);
  if (!r.ok) throw new Error(`place ${blueprintId} failed: ${r.reason}`);
  g.construction.addWork(r.structure.id, 9999);
  return r.structure.id;
}
