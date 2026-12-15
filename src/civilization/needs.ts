import type { Needs, NeedId, Villager } from './types';

export const NEED_IDS: readonly NeedId[] = ['hunger', 'rest', 'social', 'health'];
export const CRITICAL_THRESHOLD = 10;

const clamp = (v: number) => Math.max(0, Math.min(100, v));

export function newNeeds(): Needs { return { hunger: 90, rest: 90, social: 70, health: 100 }; }

/** Advances passive need decay/recovery. `sleeping` switches rest from decay to recovery. */
export function tickNeeds(v: Villager, dt: number, sleeping: boolean, decay: Partial<Record<NeedId, number>> = {}): NeedId[] {
  const hardy = v.traits.includes('hardy') ? 0.8 : 1;
  const sociable = v.traits.includes('sociable') ? 1.3 : 1;
  const crossed: NeedId[] = [];
  const before = { ...v.needs };

  v.needs.hunger = clamp(v.needs.hunger - 0.12 * hardy * (decay.hunger ?? 1) * dt * (sleeping ? 0.5 : 1));
  v.needs.rest = clamp(v.needs.rest + (sleeping ? 1.5 : -0.08 * (decay.rest ?? 1)) * dt);
  v.needs.social = clamp(v.needs.social - 0.06 * sociable * (decay.social ?? 1) * dt);

  if (v.needs.hunger <= 0) v.needs.health = clamp(v.needs.health - 0.2 * dt);
  else if (v.needs.hunger > 50 && v.needs.rest > 20) v.needs.health = clamp(v.needs.health + 0.05 * dt);

  for (const id of NEED_IDS) {
    if (before[id] > CRITICAL_THRESHOLD && v.needs[id] <= CRITICAL_THRESHOLD) crossed.push(id);
  }
  return crossed;
}

export function adjustNeed(v: Villager, id: NeedId, delta: number): void {
  v.needs[id] = clamp(v.needs[id] + delta);
}
