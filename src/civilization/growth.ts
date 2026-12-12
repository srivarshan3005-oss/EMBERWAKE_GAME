import type { DiplomacySystem } from './diplomacy';
import type { TribeEconomy } from './economy';
import type { EventPort, HousingPort, SettlementPort, StockpilePort, TechPort } from './ports';
import { PLAYER_ID, type RelationshipBook } from './relationships';
import type { Rng } from './rng';
import { TRIBE_IDS } from './tribes';
import type { Trait } from './types';
import type { VillagerManager } from './villagers';

export type SettlementTier = 'camp' | 'hamlet' | 'village' | 'town' | 'city';
export const DEFAULT_HOUSING = 6;
const TRAITS: readonly Trait[] = ['diligent', 'sociable', 'hardy', 'curious', 'gruff'];

export interface GrowthDeps {
  manager: VillagerManager;
  stockpile: StockpilePort;
  settlement: SettlementPort;
  housing: HousingPort | undefined;
  tech: TechPort | undefined;
  diplomacy: DiplomacySystem;
  economy: TribeEconomy;
  events: EventPort;
  rng: Rng;
  book: RelationshipBook;
}

/** Population growth, immigration and settlement tiers. */
export class SettlementGrowth {
  tier: SettlementTier = 'camp';
  constructor(private readonly d: GrowthDeps) {}

  capacity(): number { return Math.max(0, Math.floor(this.d.housing?.capacity() ?? DEFAULT_HOUSING)); }
  era(): number { return Math.max(1, Math.min(8, this.d.tech?.currentEra() ?? 1)); }

  computeTier(): SettlementTier {
    const pop = this.d.manager.population, pacts = this.d.diplomacy.pactCount(), allies = this.d.diplomacy.allianceCount(), era = this.era();
    if (pop >= 48 && allies >= 1 && era >= 5) return 'city';
    if (pop >= 24 && pacts >= 2 && era >= 3) return 'town';
    if (pop >= 12 && pacts >= 1) return 'village';
    if (pop >= 6) return 'hamlet';
    return 'camp';
  }

  /** Single comparable number for Phase 9 story gating. */
  score(): number {
    return this.d.manager.population + 5 * this.d.diplomacy.pactCount() + 10 * this.d.diplomacy.allianceCount() + 8 * this.era();
  }

  dailyTick(): void {
    const t = this.computeTier();
    if (t !== this.tier) { const from = this.tier; this.tier = t; this.d.events.emit('settlement:tierChanged', { from, to: t }); }
    const { manager, stockpile, settlement, diplomacy, economy, rng, book, events } = this.d;
    const pop = manager.population;
    if (pop === 0 || pop >= this.capacity()) return;
    if (stockpile.count('food') < pop * 3) return;
    const list = manager.list();
    if (list.reduce((s, v) => s + v.needs.health, 0) / list.length < 60) return;

    for (const id of TRIBE_IDS) {
      const st = diplomacy.statusOf(id), ts = economy.state(id);
      if (!diplomacy.hasPact(id) || diplomacy.isEmbargoed(id) || !(st === 'friendly' || st === 'allied') || ts.population <= 10) continue;
      if (rng.next() >= (ts.famineDays > 0 ? 0.4 : 0.15)) continue;
      ts.population -= 1;
      const v = manager.spawnVillager({ position: { ...settlement.gatheringPlace() }, community: id });
      book.adjust(PLAYER_ID, v.id, 5, 10);
      events.emit('settlement:populationGrew', { id: v.id, source: 'immigration' });
      return;
    }
    if (rng.next() < 0.25) {
      const v = manager.spawnVillager({ position: { ...settlement.gatheringPlace() }, traits: [rng.pick(TRAITS)] });
      events.emit('settlement:populationGrew', { id: v.id, source: 'birth' });
    }
  }
}
