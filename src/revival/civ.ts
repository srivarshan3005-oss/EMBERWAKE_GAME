import type { CivMetricId, CivReport, ExpertSkills } from './types';
import { skillSum } from './expertise';

export interface CivInputs {
  population: number;
  housingCapacity: number;
  foodStock: number;
  avgHealth: number;
  avgSocial: number;
  avgAffinity: number;
  openConflicts: number;
  /** Complete structures by blueprint id. */
  built: ReadonlyMap<string, number>;
  people: readonly ExpertSkills[];
  techCount: number;
  techTotal: number;
  outposts: number;
  revived: number;
  totalSleepers: number;
}

const clamp = (v: number, lo = 0, hi = 100): number => Math.max(lo, Math.min(hi, v));
const n = (m: ReadonlyMap<string, number>, ...ids: string[]): number => ids.reduce((t, id) => t + (m.get(id) ?? 0), 0);

export interface TierDef {
  tier: number;
  name: string;
  need: ReadonlyArray<{ label: string; met: (r: { pop: number; index: number; m: Record<CivMetricId, number>; revived: number }) => boolean }>;
}

export const CIV_TIERS: readonly TierDef[] = [
  { tier: 0, name: 'Stranded', need: [] },
  { tier: 1, name: 'Waking Camp', need: [{ label: 'Population 2', met: (r) => r.pop >= 2 }, { label: 'Restoration index 12', met: (r) => r.index >= 12 }] },
  { tier: 2, name: 'Hamlet of the Woken', need: [{ label: 'Population 5', met: (r) => r.pop >= 5 }, { label: 'Housing 50', met: (r) => r.m.housing >= 50 }, { label: 'Restoration index 24', met: (r) => r.index >= 24 }] },
  { tier: 3, name: 'Village', need: [{ label: 'Population 9', met: (r) => r.pop >= 9 }, { label: 'Food 40', met: (r) => r.m.food >= 40 }, { label: 'Water 40', met: (r) => r.m.water >= 40 }, { label: 'Restoration index 34', met: (r) => r.index >= 34 }] },
  { tier: 4, name: 'Town', need: [{ label: 'Population 14', met: (r) => r.pop >= 14 }, { label: 'Education 25', met: (r) => r.m.education >= 25 }, { label: 'Health 40', met: (r) => r.m.health >= 40 }, { label: 'Restoration index 44', met: (r) => r.index >= 44 }] },
  { tier: 5, name: 'Township', need: [{ label: 'Population 20', met: (r) => r.pop >= 20 }, { label: 'Infrastructure 30', met: (r) => r.m.infrastructure >= 30 }, { label: 'Technology 25', met: (r) => r.m.technology >= 25 }, { label: 'Restoration index 54', met: (r) => r.index >= 54 }] },
  { tier: 6, name: 'City of Dawn', need: [{ label: 'Population 26', met: (r) => r.pop >= 26 }, { label: 'Production 40', met: (r) => r.m.production >= 40 }, { label: 'Safety 50', met: (r) => r.m.safety >= 50 }, { label: 'Restoration index 64', met: (r) => r.index >= 64 }] },
  { tier: 7, name: 'Beacon of Humanity', need: [{ label: 'Population 32', met: (r) => r.pop >= 32 }, { label: 'Everyone woken', met: (r) => r.revived >= 24 }, { label: 'Restoration index 74', met: (r) => r.index >= 74 }] },
];

export const WEIGHTS: Readonly<Record<Exclude<CivMetricId, 'population'>, number>> = {
  food: 0.14, housing: 0.12, water: 0.1, safety: 0.1, health: 0.1, education: 0.09, technology: 0.09, production: 0.09, infrastructure: 0.09, cohesion: 0.08,
};

export function computeCivReport(i: CivInputs): CivReport {
  const pop = i.population;
  const b = i.built;
  const farms = n(b, 'farm_plot');
  const sources = n(b, 'well', 'water_cistern', 'watermill', 'revival_basin', 'irrigation_channel');

  const housing = pop === 0 ? (i.housingCapacity > 0 ? 60 : 0) : clamp((i.housingCapacity / pop) * 80);
  const food = pop === 0 ? clamp(20 + i.foodStock) : clamp((i.foodStock / (pop * 1.5)) * 12 + Math.min(20, farms * 5) + n(b, 'granary', 'smokehouse', 'drying_rack') * 4);
  const water = pop === 0 ? clamp(sources * 40 + 20) : clamp(20 + 80 * Math.min(1, (sources * 10) / pop));
  const defense = n(b, 'watchtower') * 12 + n(b, 'stone_wall') * 6 + n(b, 'fortified_gate') * 8 + n(b, 'spike_trap') * 4 + n(b, 'street_lamp') * 2 + n(b, 'community_hall') * 3;
  const safety = clamp(15 + defense + skillSum(i.people, 'hunting') * 2.5 + skillSum(i.people, 'leadership') * 1.5 + i.outposts * 4);
  const health = pop === 0 ? 50 : clamp(i.avgHealth * 0.75 + n(b, 'clinic') * 8 + n(b, 'field_hospital') * 12 + skillSum(i.people, 'medicine') * 1.5 + n(b, 'water_cistern', 'well') * 3);
  const education = clamp(skillSum(i.people, 'teaching') * 6 + n(b, 'schoolhouse') * 20 + n(b, 'archive_library') * 15 + n(b, 'research_table', 'laboratory') * 3);
  const technology = clamp((i.techCount / Math.max(1, i.techTotal)) * 160);
  const stations = n(b, 'workbench', 'kiln', 'furnace', 'forge', 'laboratory', 'machine_workshop', 'manufactory', 'restoration_lab', 'watermill', 'windmill', 'generator_shed');
  const production = clamp(stations * 8 + skillSum(i.people, 'manufacturing') * 3 + skillSum(i.people, 'crafting') * 2);
  const infrastructure = clamp(
    n(b, 'paved_road') * 8 + n(b, 'bridge_crossing') * 10 + n(b, 'street_lamp') * 4 + n(b, 'power_pylon') * 5 + n(b, 'storehouse') * 6 + n(b, 'granary') * 6
    + n(b, 'well', 'water_cistern') * 5 + n(b, 'community_hall') * 8 + n(b, 'market_hall') * 8 + i.outposts * 6 + skillSum(i.people, 'engineering') * 2,
  );
  const conflictPenalty = i.openConflicts * 15;
  const crowd = pop > 0 && i.housingCapacity < pop ? Math.min(25, (pop - i.housingCapacity) * 5) : 0;
  const cohesion = pop === 0 ? 50 : clamp(i.avgSocial * 0.5 + (50 + i.avgAffinity * 0.5) * 0.5 + skillSum(i.people, 'leadership') * 3 + n(b, 'community_hall') * 8 - conflictPenalty - crowd);
  const population = clamp((pop / 50) * 100);

  const metrics: Record<CivMetricId, number> = { population, housing, food, water, safety, health, education, technology, production, infrastructure, cohesion };
  let index = 0;
  for (const k of Object.keys(WEIGHTS) as Array<keyof typeof WEIGHTS>) index += metrics[k] * WEIGHTS[k];
  for (const k of Object.keys(metrics) as CivMetricId[]) metrics[k] = Math.round(metrics[k] * 10) / 10;
  index = Math.round(index * 10) / 10;

  const ctx = { pop, index, m: metrics, revived: i.revived };
  let tier = 0;
  for (const t of CIV_TIERS) { if (t.need.every((x) => x.met(ctx))) tier = t.tier; else break; }
  const next = CIV_TIERS[tier + 1];
  return {
    metrics, index, tier, tierName: CIV_TIERS[tier]?.name ?? 'Stranded', nextTierName: next?.name ?? null,
    nextTierNeeds: next ? next.need.filter((x) => !x.met(ctx)).map((x) => x.label) : [],
    populationCap: Math.max(2, Math.floor(i.housingCapacity) + tier * 2), revived: i.revived, totalSleepers: i.totalSleepers,
  };
}
