import type { CivContext } from './context';
import { HEAL_BELOW, JOB_HANDLERS } from './jobs';
import { skillLevel } from './skills';
import type { JobId, Villager } from './types';

export const JOB_PRIORITY: readonly JobId[] = ['healer', 'builder', 'craftsman', 'merchant', 'hunter', 'herder', 'farmer', 'gatherer'];

/** How many villagers each job could usefully employ right now. */
export function computeDemand(ctx: CivContext): Record<JobId, number> {
  const pop = ctx.villagers.size;
  const injured = [...ctx.villagers.values()].filter((v) => v.needs.health < HEAL_BELOW).length;
  const plots = ctx.settlement.farmPlots().filter((p) => p.needsWork).length;
  const sites = ctx.settlement.constructionSites().filter((s) => s.remainingWork > 0);
  const work = sites.reduce((n, s) => n + s.remainingWork, 0);

  const healer = pop > 1 && injured > 0 ? 1 : 0;
  const builder = Math.min(Math.ceil(work / 20), Math.ceil(pop * 0.4));
  const farmer = Math.min(plots, Math.ceil(pop * 0.3));
  const pending = ctx.trade?.pendingCount() ?? 0;
  const merchant = pending > 0 ? Math.min(pending, Math.max(1, Math.ceil(pop * 0.25))) : 0;
  const hunter = ctx.wildlife && ctx.stockpile.count('food') + ctx.stockpile.count('meat') < pop * 5 ? Math.min(ctx.wildlife.huntDemand(), Math.max(1, Math.ceil(pop * 0.25))) : 0;
  const herder = ctx.wildlife ? Math.min(ctx.wildlife.herdDemand(), Math.max(1, Math.ceil(pop * 0.2))) : 0;
  const pendingProduction = ctx.workshop?.pendingCount() ?? 0;
  const craftsman = pendingProduction > 0 ? Math.min(pendingProduction, Math.max(1, Math.ceil(pop * 0.25))) : 0;
  const gatherer = Math.max(0, pop - healer - builder - craftsman - farmer - merchant - hunter - herder);
  return { unemployed: 0, healer, builder, merchant, hunter, herder, farmer, gatherer, craftsman };
}

function aptitude(v: Villager, job: JobId): number {
  const s = JOB_HANDLERS[job].skill;
  return s ? skillLevel(v, s) : 0;
}

/**
 * Rebalances automatic jobs. Player-locked villagers are never touched and count
 * toward demand. Existing assignments are kept where demand allows (best skilled stay).
 * Returns [villagerId, from, to] for every change so the caller can emit events.
 */
export function autoAssign(ctx: CivContext): Array<[string, JobId, JobId]> {
  const demand = computeDemand(ctx);
  const used: Record<JobId, number> = { unemployed: 0, healer: 0, builder: 0, merchant: 0, hunter: 0, herder: 0, farmer: 0, gatherer: 0, craftsman: 0 };
  const all = [...ctx.villagers.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const v of all) if (v.jobLocked) used[v.job]++;

  const free = all.filter((v) => !v.jobLocked).sort((a, b) => aptitude(b, b.job) - aptitude(a, a.job));
  const pool: Villager[] = [];
  for (const v of free) {
    if (v.job !== 'unemployed' && used[v.job] < demand[v.job]) used[v.job]++;
    else pool.push(v);
  }
  const changes: Array<[string, JobId, JobId]> = [];
  const assign = (v: Villager, job: JobId) => {
    used[job]++;
    if (v.job !== job) { changes.push([v.id, v.job, job]); v.job = job; }
  };
  for (const job of JOB_PRIORITY) {
    while (used[job] < demand[job] && pool.length > 0) {
      pool.sort((a, b) => aptitude(b, job) - aptitude(a, job) || (a.id < b.id ? -1 : 1));
      assign(pool.shift() as Villager, job);
    }
  }
  for (const v of pool) assign(v, 'gatherer');
  return changes;
}
