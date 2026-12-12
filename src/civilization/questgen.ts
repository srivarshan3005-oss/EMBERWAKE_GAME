import type { AidRequest } from './diplomacy';
import type { QuestDef } from './quests';
import type { Rng } from './rng';
import type { TribeId } from './tribes';
import type { WorldEvent } from './worldevents';

/** Live-world facts the generator turns into quests. The facade implements this from Phase 7/8/9 state. */
export interface GenEnv {
  day: number;
  hungryVillager(): { id: string; name: string } | null;
  feud(): { a: { id: string; name: string }; b: { id: string; name: string } } | null;
  aidRequests(): AidRequest[];
  endangered(): Array<{ species: string; name: string; baseline: number; sacredTo?: TribeId }>;
  predatorNear(): { species: string; name: string } | null;
  dangerousRoute(): TribeId | null;
  activeEvents(): WorldEvent[];
  tribeName(t: TribeId): string;
}

const one = (def: Omit<QuestDef, 'start' | 'stages'> & { title: string; text: string; objectives: QuestDef['stages'][number]['objectives']; onComplete: NonNullable<QuestDef['stages'][number]['onComplete']> } & Partial<QuestDef['stages'][number]>): QuestDef => {
  const { text, objectives, onComplete, timeLimitDays, failIf, failText, ...rest } = def;
  return { ...rest, start: 's', stages: [{ id: 's', title: def.title, text, objectives, onComplete, next: null, ...(timeLimitDays !== undefined ? { timeLimitDays } : {}), ...(failIf ? { failIf } : {}), ...(failText ? { failText } : {}) }] };
};

/** Returns candidate quests in priority order; the facade adds at most one per day (and respects open-quest caps). */
export function generateQuests(g: GenEnv, rng: Rng): QuestDef[] {
  const out: QuestDef[] = [];

  for (const r of g.aidRequests()) {
    out.push(one({ id: `gen_aid_${r.id}`, dedupe: `aid:${r.id}`, category: 'diplomacy', tribe: r.tribeId, giver: g.tribeName(r.tribeId), title: `Relief for ${g.tribeName(r.tribeId)}`,
      summary: `${g.tribeName(r.tribeId)} is short of ${r.good}.`, text: `${g.tribeName(r.tribeId)} asks for ${r.qty} ${r.good}. Gather it before they run out.`, expiresDay: r.expiresDay, timeLimitDays: Math.max(1, r.expiresDay - g.day),
      objectives: [{ id: 'goods', text: `Have ${r.qty} ${r.good}`, cond: { t: 'stock', item: r.good, min: r.qty } }], onComplete: [{ t: 'fulfillAid', request: r.id }, { t: 'trust', amount: 2 }] }));
  }

  for (const e of g.activeEvents()) {
    if (e.kind === 'disease' && e.data.settlement === true) {
      out.push(one({ id: `gen_medicine_${e.id}`, dedupe: `medicine:${e.id}`, category: 'event', giver: 'The healers', title: 'Fever in the Camp', summary: 'A fever is spreading through the settlement.',
        text: 'Gather herbs (or medicine) to treat the outbreak before it spreads.', expiresDay: e.endDay, timeLimitDays: Math.max(1, e.endDay - g.day),
        objectives: [{ id: 'herbs', text: 'Have 4 herbs', cond: { t: 'stock', item: 'herbs', min: 4 } }], onComplete: [{ t: 'treatOutbreak', doses: 2 }, { t: 'trust', amount: 3 }] }));
    }
    if (e.kind === 'festival') {
      out.push(one({ id: `gen_feast_${e.id}`, dedupe: `feast:${e.id}`, category: 'event', giver: 'The villagers', title: `Feast for the ${e.name}`, summary: 'The village wants to mark the season with a shared meal.',
        text: 'Bring 8 food for the feast.', expiresDay: e.endDay,
        objectives: [{ id: 'food', text: 'Have 8 food', cond: { t: 'stock', item: 'food', min: 8 } }], onComplete: [{ t: 'consume', item: 'food', qty: 8 }, { t: 'trust', amount: 5 }, { t: 'history', text: `The village feasted at the ${e.name}.` }] }));
    }
  }

  const hungry = g.hungryVillager();
  if (hungry && rng.next() < 0.6) {
    out.push(one({ id: `gen_hungry_${hungry.id}_${g.day}`, dedupe: `hungry:${hungry.id}`, category: 'npc', giver: hungry.name, title: `${hungry.name} Is Hungry`, summary: `${hungry.name} has not eaten properly in days.`,
      text: `${hungry.name} would be grateful for a meal.`, expiresDay: g.day + 4,
      objectives: [{ id: 'food', text: 'Have 4 food', cond: { t: 'stock', item: 'food', min: 4 } }], onComplete: [{ t: 'feedVillager', villager: hungry.id, qty: 4 }, { t: 'trust', amount: 2 }] }));
  }

  const pred = g.predatorNear();
  if (pred) {
    out.push(one({ id: `gen_predator_${pred.species}_${g.day}`, dedupe: `predator:${pred.species}`, category: 'wildlife', giver: 'The herders', title: `A ${pred.name} Near the Camp`, summary: `A ${pred.name} has been prowling too close.`,
      text: `Drive off or hunt the ${pred.name}.`, expiresDay: g.day + 10,
      objectives: [{ id: 'kill', text: `Hunt a ${pred.name}`, event: { type: 'wildlife:killed', match: { species: pred.species } }, count: 1 }], onComplete: [{ t: 'trust', amount: 4 }, { t: 'item', item: 'food', qty: 3 }] }));
  }

  const route = g.dangerousRoute();
  if (route) {
    out.push(one({ id: `gen_road_${route}_${g.day}`, dedupe: `road:${route}`, category: 'civilization', tribe: route, giver: 'The merchants', title: `Secure the Road to ${g.tribeName(route)}`, summary: 'Caravans are being lost on the road.',
      text: 'Hunt two predators along the route to make it safe again.', expiresDay: g.day + 10,
      objectives: [{ id: 'kill', text: 'Hunt 2 predators', event: { type: 'wildlife:killed', match: { diet: 'carnivore' } }, count: 2 }], onComplete: [{ t: 'routeSafety', tribe: route, delta: 0.1 }, { t: 'trust', amount: 3 }] }));
  }

  for (const s of g.endangered()) {
    const target = Math.max(2, Math.ceil(s.baseline * 0.6));
    out.push(one({ id: `gen_conserve_${s.species}_${g.day}`, dedupe: `conserve:${s.species}`, category: 'wildlife', giver: s.sacredTo ? g.tribeName(s.sacredTo) : 'The wardens', ...(s.sacredTo ? { tribe: s.sacredTo } : {}),
      title: `Guardians of the ${s.name}`, summary: `The ${s.name} is vanishing.`, text: `Spare the ${s.name} and let it recover to ${target} animals.`, timeLimitDays: 25,
      objectives: [{ id: 'pop', text: `${s.name} population ${target}+`, cond: { t: 'animals', species: s.species, min: target } }], failIf: { t: 'animals', species: s.species, max: 0 }, failText: 'extinct',
      onComplete: [...(s.sacredTo ? [{ t: 'standing' as const, tribe: s.sacredTo, affinity: 10, trust: 8 }] : []), { t: 'trust', amount: 3 }, { t: 'history', text: `The ${s.name} recovered.` }] }));
  }

  const feud = g.feud();
  if (feud && rng.next() < 0.5) {
    out.push(one({ id: `gen_feud_${feud.a.id}_${feud.b.id}_${g.day}`, dedupe: `feud:${feud.a.id}:${feud.b.id}`, category: 'npc', giver: feud.a.name, title: `${feud.a.name} and ${feud.b.name}`, summary: `${feud.a.name} and ${feud.b.name} are barely speaking.`,
      text: 'Show each of them a little kindness, and they may talk again.', expiresDay: g.day + 8,
      objectives: [{ id: 'a', text: `Give ${feud.a.name} a gift`, event: { type: 'villager:gifted', match: { id: feud.a.id } }, count: 1 }, { id: 'b', text: `Give ${feud.b.name} a gift`, event: { type: 'villager:gifted', match: { id: feud.b.id } }, count: 1 }],
      onComplete: [{ t: 'reconcile', a: feud.a.id, b: feud.b.id }, { t: 'trust', amount: 2 }] }));
  }
  return out;
}
