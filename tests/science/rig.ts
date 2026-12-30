import { makeGame } from '../helpers/gameHelpers';
import { ProgressionHub, type HubGameplay } from '../../src/science/hub';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';
import { BLUEPRINT_DEFS } from '../../src/gameplay/data/blueprints';
import { TECH_DEFS } from '../../src/gameplay/data/tech';
import { ITEM_DEFS } from '../../src/gameplay/data/items';

/** Real gameplay layer + progression hub wired the same way ScienceProgressModule wires them, with test doubles for the world. */
export function rig(seed = 5, slots = 60, opts: { externalRevival?: boolean } = {}) {
  const t = makeGame(seed, slots);
  const stock = new Map<string, number>();
  const spawned: string[] = [];
  const toasts: string[] = [];
  const signals: string[] = [];
  const emitted: string[] = [];
  const clock = { day: 1 };
  const pos = { x: 0, y: 0, z: 0 };
  const hub = new ProgressionHub({
    gameplay: t.g as unknown as HubGameplay, recipes: RECIPE_DEFS, blueprints: BLUEPRINT_DEFS, techs: TECH_DEFS, items: ITEM_DEFS,
    stockpile: { count: (i) => stock.get(i) ?? 0, add: (i, q) => { stock.set(i, (stock.get(i) ?? 0) + q); }, remove: (i, q) => { if ((stock.get(i) ?? 0) < q) return false; stock.set(i, (stock.get(i) ?? 0) - q); return true; } },
    env: { daylight: () => 1, windMps: () => 8, hasFlowingWater: () => true, raining: () => false },
    site: { isLand: () => true, regionAt: () => 'verdant_expanse' },
    nearFreshWater: () => true,
    player: { position: () => ({ ...pos }), setSpeedModifier: () => undefined },
    day: () => clock.day, freeHousing: () => 10, personPresent: () => true, population: () => 4,
    workforce: { healerSkill: () => 0, operatorBonus: () => 1, awardTeamXp: () => undefined },
    ...(opts.externalRevival ? { externalRevival: { revivedCount: () => 0, scholarCount: () => 0 } } : {}),
    spawnPerson: (s) => { spawned.push(s.id); return `v_${s.id}`; },
    emit: (type) => { emitted.push(type); }, notify: (m) => toasts.push(m), signal: (type, p) => signals.push(`${type}:${(p as { id: string }).id}`),
  });
  hub.setWorldSeed(seed);
  // Wire the same gameplay events the module forwards.
  t.bus.on('research:completed', (p) => hub.onResearchCompleted(p.techId));
  t.bus.on('craft:completed', (p) => hub.onCrafted(p.recipeId, p.outputs));
  t.bus.on('structure:completed', (p) => hub.onStructureCompleted(p.blueprintId));
  return { ...t, hub, clock, stock, spawned, toasts, signals, emitted, pos };
}

