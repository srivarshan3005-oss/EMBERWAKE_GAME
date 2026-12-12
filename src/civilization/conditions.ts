import type { DiplomaticStatus } from './diplomacy';
import type { SettlementTier } from './growth';
import type { Season } from './seasons';
import type { TribeId } from './tribes';

export const TIER_ORDER: readonly SettlementTier[] = ['camp', 'hamlet', 'village', 'town', 'city'];
export const STATUS_ORDER: readonly DiplomaticStatus[] = ['unmet', 'hostile', 'wary', 'neutral', 'friendly', 'allied'];

/** Read-only view of the world that quests, endings and generators evaluate against. */
export interface WorldQuery {
  day(): number; season(): Season; population(): number; tier(): SettlementTier; pacts(): number; alliances(): number;
  trust(): number; era(): number; stock(item: string): number;
  standing(t: TribeId): { status: DiplomaticStatus; affinity: number; trust: number };
  hasFlag(f: string): boolean; questDone(id: string): boolean; hasLore(id: string): boolean;
  animals(species?: string, region?: string): number; domesticated(): number; biodiversity(): number;
  sitesFound(): number; siteFound(id: string): boolean; regionsVisited(): number; fragments(): number; hostile(): number;
  routeSafety(t: TribeId): number; bond(storyId: string): number;
  playerPosition(): { x: number; z: number } | null; sitePosition(id: string): { x: number; z: number } | null;
}

export type Cond =
  | { t: 'pop'; min: number } | { t: 'tier'; min: SettlementTier } | { t: 'pacts'; min: number } | { t: 'alliances'; min: number }
  | { t: 'trust'; min: number } | { t: 'era'; min: number } | { t: 'stock'; item: string; min: number }
  | { t: 'standing'; tribe: TribeId; min: number } | { t: 'status'; tribe: TribeId; atLeast: DiplomaticStatus }
  | { t: 'flag'; flag: string; not?: boolean } | { t: 'season'; is: Season } | { t: 'day'; min: number }
  | { t: 'quest'; id: string; done?: boolean } | { t: 'lore'; id: string }
  | { t: 'animals'; species?: string; min?: number; max?: number } | { t: 'domesticated'; min: number }
  | { t: 'biodiversity'; min: number } | { t: 'sites'; min: number } | { t: 'site'; id: string } | { t: 'regions'; min: number }
  | { t: 'fragments'; min: number } | { t: 'hostile'; min: number } | { t: 'routeSafety'; tribe: TribeId; max: number }
  | { t: 'bond'; story: string; min: number } | { t: 'near'; x: number; z: number; r: number } | { t: 'nearSite'; id: string; r?: number }
  | { t: 'all'; of: Cond[] } | { t: 'any'; of: Cond[] } | { t: 'not'; c: Cond };

export function evalCond(c: Cond, q: WorldQuery): boolean {
  switch (c.t) {
    case 'pop': return q.population() >= c.min;
    case 'tier': return TIER_ORDER.indexOf(q.tier()) >= TIER_ORDER.indexOf(c.min);
    case 'pacts': return q.pacts() >= c.min;
    case 'alliances': return q.alliances() >= c.min;
    case 'trust': return q.trust() >= c.min;
    case 'era': return q.era() >= c.min;
    case 'stock': return q.stock(c.item) >= c.min;
    case 'standing': return q.standing(c.tribe).affinity >= c.min;
    case 'status': return STATUS_ORDER.indexOf(q.standing(c.tribe).status) >= STATUS_ORDER.indexOf(c.atLeast);
    case 'flag': return q.hasFlag(c.flag) !== (c.not === true);
    case 'season': return q.season() === c.is;
    case 'day': return q.day() >= c.min;
    case 'quest': return q.questDone(c.id) === (c.done !== false);
    case 'lore': return q.hasLore(c.id);
    case 'animals': { const n = q.animals(c.species); return (c.min === undefined || n >= c.min) && (c.max === undefined || n <= c.max); }
    case 'domesticated': return q.domesticated() >= c.min;
    case 'biodiversity': return q.biodiversity() >= c.min;
    case 'sites': return q.sitesFound() >= c.min;
    case 'site': return q.siteFound(c.id);
    case 'regions': return q.regionsVisited() >= c.min;
    case 'fragments': return q.fragments() >= c.min;
    case 'hostile': return q.hostile() >= c.min;
    case 'routeSafety': return q.routeSafety(c.tribe) <= c.max;
    case 'bond': return q.bond(c.story) >= c.min;
    case 'near': { const p = q.playerPosition(); return !!p && Math.hypot(p.x - c.x, p.z - c.z) <= c.r; }
    case 'nearSite': { const p = q.playerPosition(), s = q.sitePosition(c.id); return !!p && !!s && Math.hypot(p.x - s.x, p.z - s.z) <= (c.r ?? 25); }
    case 'all': return c.of.every((x) => evalCond(x, q));
    case 'any': return c.of.some((x) => evalCond(x, q));
    case 'not': return !evalCond(c.c, q);
  }
}
