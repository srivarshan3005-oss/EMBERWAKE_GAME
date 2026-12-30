import type { CivDeps } from './context';
import { DiplomacySystem, type DiplomacySave } from './diplomacy';
import { TribeEconomy, type EconomyEvent } from './economy';
import { GoodsCatalog } from './goods';
import type { SaveContributor } from './ports';
import { PLAYER_ID } from './relationships';
import { Rng } from './rng';
import { SettlementGrowth, type SettlementTier } from './growth';
import { addXp, skillLevel } from './skills';
import { TradeSystem, type TradeOrder, type TradeSave } from './trade';
import { TRIBE_DEFS, TRIBE_IDS, type TribeId, type TribeState } from './tribes';
import type { Vec3 } from './types';
import { VillagerManager, type VillagerSave } from './villagers';

export const CIVILIZATION_SAVE_KEY = 'civilization';
export const CIVILIZATION_SAVE_VERSION = 1;

export interface CivilizationConfig {
  seed?: number;
  /** Game seconds per economy day. Default 600. */
  dayLengthSeconds?: number;
  caravanSpeed?: number;
  autoDispatchSeconds?: number;
  /** Distance at which the player automatically meets a tribe (needs deps.player). */
  contactRadius?: number;
  tribeSites?: Partial<Record<TribeId, Vec3>>;
  goods?: GoodsCatalog;
}

export interface CivilizationSave {
  version: number; day: number; accumulator: number; rngState: number;
  villagers: VillagerSave; economy: TribeState[]; diplomacy: DiplomacySave; trade: TradeSave; tier: SettlementTier;
}

export interface TribeSummary {
  id: TribeId; name: string; status: string; affinity: number; trust: number; population: number; era: number;
  tradePact: boolean; allied: boolean; rivals: TribeId[]; allies: TribeId[]; famine: boolean;
}
export interface CivilizationSnapshot { day: number; tier: SettlementTier; score: number; population: number; communityTrust: number; tribes: TribeSummary[] }

/**
 * Phase 7 + Phase 8 facade. Register THIS as the single save contributor (key 'civilization');
 * it nests the VillagerManager state. Do not also register the VillagerManager.
 */
export class CivilizationSystem implements SaveContributor<CivilizationSave> {
  readonly key = CIVILIZATION_SAVE_KEY;
  readonly version = CIVILIZATION_SAVE_VERSION;
  readonly villagers: VillagerManager;
  readonly economy: TribeEconomy;
  readonly diplomacy: DiplomacySystem;
  readonly trade: TradeSystem;
  readonly growth: SettlementGrowth;
  readonly dayLength: number;
  day = 0;
  private accumulator = 0;
  private readonly rng: Rng;
  private readonly sites: Record<TribeId, Vec3>;

  constructor(private readonly deps: CivDeps, config: CivilizationConfig = {}) {
    const seed = config.seed ?? 1;
    this.dayLength = config.dayLengthSeconds ?? 600;
    this.rng = new Rng((seed ^ 0x9e3779b9) >>> 0);
    this.sites = Object.fromEntries(TRIBE_DEFS.map((d) => [d.id, { ...(config.tribeSites?.[d.id] ?? d.home) }])) as Record<TribeId, Vec3>;
    this.villagers = new VillagerManager(deps, seed);
    const book = this.villagers.relationships;
    this.economy = new TribeEconomy(config.goods ?? new GoodsCatalog());
    this.diplomacy = new DiplomacySystem({
      book, economy: this.economy, events: deps.events, rng: this.rng, stockpile: deps.stockpile,
      reputation: () => this.villagers.communityTrust(),
    });
    this.trade = new TradeSystem({
      economy: this.economy, diplomacy: this.diplomacy, stockpile: deps.stockpile, events: deps.events, rng: this.rng, book,
      origin: () => deps.settlement.storageLocation(),
      negotiationLevel: () => this.negotiationLevel(),
      onCompleted: (o) => this.rewardMerchant(o),
    }, { caravanSpeed: config.caravanSpeed ?? 3.5, autoDispatchSeconds: config.autoDispatchSeconds ?? 120, sites: this.sites });
    this.villagers.attachTrade(this.trade);
    this.growth = new SettlementGrowth({
      manager: this.villagers, stockpile: deps.stockpile, settlement: deps.settlement, housing: deps.housing, tech: deps.tech,
      diplomacy: this.diplomacy, economy: this.economy, events: deps.events, rng: this.rng, book,
    });
    this.contactRadius = config.contactRadius ?? 60;
  }
  private readonly contactRadius: number;

  siteOf(id: TribeId): Vec3 { return { ...this.sites[id] }; }
  /** A new world seed can change which ground is dry. Updated in place: trade reads the same object. */
  setSites(sites: Partial<Record<TribeId, Vec3>>): void { for (const id of TRIBE_IDS) { const s = sites[id]; if (s) this.sites[id] = { ...s }; } }

  /** Reseeds civilization economy, diplomacy, trade, growth and villager decisions. */
  reseed(seed: number): void {
    this.rng.state = (seed ^ 0x9e3779b9) >>> 0;
    this.villagers.reseed(seed);
  }

  // ---- simulation ----------------------------------------------------
  update(dt: number): void {
    if (dt <= 0) return;
    this.villagers.update(dt);
    this.trade.update(dt);
    this.discoverNearby();
    this.accumulator += dt;
    while (this.accumulator >= this.dayLength) { this.accumulator -= this.dayLength; this.advanceDay(); }
  }

  /** Runs one economy/diplomacy/growth day. Public so the game (sleep, time skip) and tests can drive it. */
  advanceDay(): void {
    this.day += 1;
    for (const ev of this.economy.dailyTick(this.rng)) this.emitEconomy(ev);
    this.diplomacy.dailyTick(this.day, this.ambassadors());
    this.trade.dailyOffers(this.day);
    this.trade.simulateTribeTrade();
    this.growth.dailyTick();
  }

  private emitEconomy(ev: EconomyEvent): void {
    const e = this.deps.events;
    if (ev.type === 'shortage') e.emit('economy:shortage', { tribeId: ev.tribeId, good: ev.good });
    else if (ev.type === 'famine') e.emit('economy:famine', { tribeId: ev.tribeId });
    else if (ev.type === 'eraAdvanced') e.emit('tribe:eraAdvanced', { tribeId: ev.tribeId, era: ev.era });
  }

  private discoverNearby(): void {
    const p = this.deps.player?.position();
    if (!p) return;
    for (const id of TRIBE_IDS) {
      const s = this.sites[id];
      if (!this.diplomacy.isMet(id) && Math.hypot(s.x - p.x, s.z - p.z) <= this.contactRadius) this.diplomacy.contact(id);
    }
  }

  /** Mean player-trust of resident villagers who immigrated from each tribe. */
  private ambassadors(): Map<string, number> {
    const sums = new Map<string, { t: number; n: number }>();
    for (const v of this.villagers.list()) {
      if (!v.community) continue;
      const s = sums.get(v.community) ?? { t: 0, n: 0 };
      s.t += this.villagers.relationships.get(PLAYER_ID, v.id).trust; s.n += 1;
      sums.set(v.community, s);
    }
    return new Map([...sums].map(([k, s]) => [k, s.t / s.n]));
  }

  private negotiationLevel(): number {
    let best = 1;
    for (const v of this.villagers.list()) if (v.job === 'merchant') best = Math.max(best, skillLevel(v, 'trading'));
    return best;
  }

  private rewardMerchant(o: TradeOrder): void {
    if (!o.merchantId) return;
    const v = this.villagers.get(o.merchantId);
    if (!v) return;
    const lvl = addXp(v, 'trading', 5 + o.value * 0.2);
    if (lvl !== null) this.deps.events.emit('villager:skillLevelUp', { id: v.id, skill: 'trading', level: lvl });
    this.villagers.relationships.adjust(PLAYER_ID, v.id, 1, 1);
  }

  // ---- read model for UI / Phase 9 ----------------------------------
  snapshot(): CivilizationSnapshot {
    return {
      day: this.day, tier: this.growth.tier, score: this.growth.score(), population: this.villagers.population,
      communityTrust: this.villagers.communityTrust(),
      tribes: TRIBE_IDS.map((id) => {
        const b = this.diplomacy.bond(id), s = this.economy.state(id);
        return { id, name: this.economy.def(id).name, status: this.diplomacy.statusOf(id), affinity: b.affinity, trust: b.trust,
          population: s.population, era: s.era, tradePact: this.diplomacy.hasPact(id), allied: this.diplomacy.isAlliedWithPlayer(id),
          rivals: TRIBE_IDS.filter((t) => this.diplomacy.areRivals(id, t)), allies: this.diplomacy.tribeAllies(id), famine: s.famineDays > 0 };
      }),
    };
  }

  // ---- persistence ---------------------------------------------------
  serialize(): CivilizationSave {
    return {
      version: CIVILIZATION_SAVE_VERSION, day: this.day, accumulator: this.accumulator, rngState: this.rng.state,
      villagers: this.villagers.serialize(), economy: this.economy.serialize(), diplomacy: this.diplomacy.serialize(),
      trade: this.trade.serialize(), tier: this.growth.tier,
    };
  }

  deserialize(data: CivilizationSave): void {
    if (data.version !== CIVILIZATION_SAVE_VERSION) throw new Error(`Unsupported civilization save version ${data.version}`);
    this.villagers.deserialize(data.villagers);
    this.economy.deserialize(data.economy);
    this.diplomacy.deserialize(data.diplomacy);
    this.trade.deserialize(data.trade);
    this.day = data.day; this.accumulator = data.accumulator; this.rng.state = data.rngState; this.growth.tier = data.tier;
  }
}
