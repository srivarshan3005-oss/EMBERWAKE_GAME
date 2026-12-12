import type { CivContext } from './context';
import type { ResourceKind } from './ports';
import { adjustNeed } from './needs';
import { addXp, efficiency, skillLevel } from './skills';
import type { Activity, JobId, SkillId, Vec3, Villager } from './types';

export const CARRY_CAPACITY = 4;
export const BASE_WORK_SECONDS = 4;

/** Target stock per resource at population 4; scaled by population/4 (min 1). */
export const STOCK_GOALS: Record<ResourceKind, { item: string; goal: number }> = {
  forage: { item: 'food', goal: 20 },
  wood: { item: 'wood', goal: 30 },
  stone: { item: 'stone', goal: 15 },
  fiber: { item: 'fiber', goal: 15 },
};

export interface JobHandler {
  readonly id: JobId;
  readonly skill: SkillId | null;
  plan(ctx: CivContext, v: Villager): Activity | null;
  complete(ctx: CivContext, v: Villager, a: Activity): void;
}

export function workDuration(v: Villager, skill: SkillId, speed = 1): number {
  const diligence = v.traits.includes('diligent') ? 1.15 : 1;
  return BASE_WORK_SECONDS / (efficiency(skillLevel(v, skill)) * diligence * Math.max(0.2, speed));
}

export function deliverActivity(ctx: CivContext): Activity {
  return { type: 'deliver', target: ctx.settlement.storageLocation(), duration: 1, elapsed: 0 };
}

function dist2(a: Vec3, b: Vec3): number { return (a.x - b.x) ** 2 + (a.z - b.z) ** 2; }

function nearest<T extends { position: Vec3 }>(items: T[], from: Vec3): T | null {
  let best: T | null = null, bd = Infinity;
  for (const it of items) { const d = dist2(it.position, from); if (d < bd) { bd = d; best = it; } }
  return best;
}

function work(target: Vec3, targetId: string, duration: number, data?: Activity['data']): Activity {
  return { type: 'work', target, targetId, duration, elapsed: 0, ...(data ? { data } : {}) };
}

/** Adds goods to the villager's carry; mixed goods go straight to storage (documented simplification). */
function addToCarry(ctx: CivContext, v: Villager, item: string, qty: number): void {
  if (qty <= 0) return;
  if (!v.carry) v.carry = { item, qty };
  else if (v.carry.item === item) v.carry.qty += qty;
  else ctx.stockpile.add(item, qty);
}

function levelUp(ctx: CivContext, v: Villager, skill: SkillId, xp: number): void {
  const lvl = addXp(v, skill, xp);
  if (lvl !== null) ctx.events.emit('villager:skillLevelUp', { id: v.id, skill, level: lvl });
}

/** Resource kinds ordered from most to least needed. */
export function resourcePriority(ctx: CivContext): ResourceKind[] {
  const scale = Math.max(1, ctx.villagers.size / 4);
  const ratio = (k: ResourceKind) => ctx.stockpile.count(STOCK_GOALS[k].item) / (STOCK_GOALS[k].goal * scale);
  return (Object.keys(STOCK_GOALS) as ResourceKind[]).sort((a, b) => ratio(a) - ratio(b));
}

const gatherer: JobHandler = {
  id: 'gatherer', skill: 'gathering',
  plan(ctx, v) {
    if (v.carry && v.carry.qty >= CARRY_CAPACITY) return deliverActivity(ctx);
    for (const kind of resourcePriority(ctx)) {
      const item = STOCK_GOALS[kind].item;
      const node = ctx.world.findNearestResource(kind, v.position, 80);
      if (!node) continue;
      if (v.carry && v.carry.item !== item) return deliverActivity(ctx);
      return work(node.position, node.id, workDuration(v, 'gathering', ctx.workSpeed), { item });
    }
    return v.carry ? deliverActivity(ctx) : null;
  },
  complete(ctx, v, a) {
    const item = String(a.data?.item ?? '');
    const got = ctx.world.harvestNode(a.targetId ?? '', Math.max(1, Math.round(2 * efficiency(skillLevel(v, 'gathering')))));
    if (got > 0 && item) { addToCarry(ctx, v, item, got); levelUp(ctx, v, 'gathering', 3); }
  },
};

const farmer: JobHandler = {
  id: 'farmer', skill: 'farming',
  plan(ctx, v) {
    if (v.carry && v.carry.qty >= CARRY_CAPACITY) return deliverActivity(ctx);
    const plot = nearest(ctx.settlement.farmPlots().filter((p) => p.needsWork), v.position);
    if (!plot) return v.carry ? deliverActivity(ctx) : null;
    return work(plot.position, plot.id, workDuration(v, 'farming', ctx.workSpeed));
  },
  complete(ctx, v, a) {
    const out = ctx.settlement.tendPlot(a.targetId ?? '', efficiency(skillLevel(v, 'farming')));
    if (out) addToCarry(ctx, v, out.item, out.qty);
    levelUp(ctx, v, 'farming', 3);
  },
};

const builder: JobHandler = {
  id: 'builder', skill: 'building',
  plan(ctx, v) {
    const site = nearest(ctx.settlement.constructionSites().filter((s) => s.remainingWork > 0), v.position);
    return site ? work(site.position, site.id, workDuration(v, 'building', ctx.workSpeed)) : null;
  },
  complete(ctx, v, a) {
    ctx.settlement.contributeLabor(a.targetId ?? '', 5 * efficiency(skillLevel(v, 'building')));
    levelUp(ctx, v, 'building', 4);
  },
};

export const HEAL_BELOW = 60;

const healer: JobHandler = {
  id: 'healer', skill: 'medicine',
  plan(ctx, v) {
    let patient: Villager | null = null;
    for (const p of ctx.villagers.values()) {
      if (p.id !== v.id && p.needs.health < HEAL_BELOW && (!patient || p.needs.health < patient.needs.health)) patient = p;
    }
    return patient ? work(patient.position, patient.id, workDuration(v, 'medicine', ctx.workSpeed), { patient: patient.id }) : null;
  },
  complete(ctx, v, a) {
    const patient = ctx.villagers.get(String(a.data?.patient ?? ''));
    if (!patient) return;
    adjustNeed(patient, 'health', 25 * efficiency(skillLevel(v, 'medicine')));
    const bond = ctx.relationships.interact(v.id, patient.id, 'heal', ctx.rng, v.traits, patient.traits);
    ctx.events.emit('relationship:changed', { a: v.id, b: patient.id, affinity: bond.affinity, trust: bond.trust });
    levelUp(ctx, v, 'medicine', 5);
  },
};

const merchant: JobHandler = {
  id: 'merchant', skill: 'trading',
  plan(ctx, v) {
    const order = ctx.trade?.nextPendingOrder();
    if (!order) return null;
    return work(ctx.settlement.storageLocation(), order.id, workDuration(v, 'trading', ctx.workSpeed), { order: order.id });
  },
  complete(ctx, v, a) {
    ctx.trade?.prepare(String(a.data?.order ?? ''), v);
    levelUp(ctx, v, 'trading', 3);
  },
};

const hunter: JobHandler = {
  id: 'hunter', skill: 'hunting',
  plan(ctx, v) {
    if (!ctx.wildlife) return null;
    const t = ctx.wildlife.findHuntTarget(v.position, 120);
    return t ? work(t.position, t.id, workDuration(v, 'hunting', ctx.workSpeed) * 1.5) : null;
  },
  complete(ctx, v, a) {
    if (!ctx.wildlife) return;
    const res = ctx.wildlife.attemptHunt(a.targetId ?? '', v);
    for (const [item, qty] of Object.entries(res.drops)) {
      if (item === 'meat') addToCarry(ctx, v, item, qty); else ctx.stockpile.add(item, qty);
    }
    levelUp(ctx, v, 'hunting', res.killed ? 8 : 1);
  },
};

const herder: JobHandler = {
  id: 'herder', skill: 'husbandry',
  plan(ctx, v) {
    const p = ctx.wildlife?.nextProduct();
    return p ? work(p.position, p.id, workDuration(v, 'husbandry', ctx.workSpeed)) : null;
  },
  complete(ctx, v, a) {
    const out = ctx.wildlife?.collectProduct(a.targetId ?? '', v);
    if (out) addToCarry(ctx, v, out.item, out.qty);
    levelUp(ctx, v, 'husbandry', 3);
  },
};

const craftsman: JobHandler = {
  id: 'craftsman', skill: 'crafting',
  plan(ctx, v) {
    const activity = ctx.workshop?.nextOrder(v.id) ?? null;
    if (activity) activity.duration /= efficiency(skillLevel(v, 'crafting')) * Math.max(0.2, ctx.workSpeed);
    return activity;
  },
  complete(ctx, v, a) {
    const orderId = String(a.data?.orderId ?? '');
    if (orderId) ctx.workshop?.completeOrder(orderId, v.id);
    levelUp(ctx, v, 'crafting', 4);
  },
};

const unemployed: JobHandler = { id: 'unemployed', skill: null, plan: () => null, complete: () => undefined };

export const JOB_HANDLERS: Record<JobId, JobHandler> = { unemployed, gatherer, farmer, builder, healer, merchant, hunter, herder, craftsman };
