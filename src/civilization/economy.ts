import { GoodsCatalog, type Bundle } from './goods';
import type { Rng } from './rng';
import { FOOD_PER_PERSON_PER_DAY, TRIBE_DEFS, type TribeDef, type TribeId, type TribeState } from './tribes';

export type EconomyEvent =
  | { type: 'shortage'; tribeId: TribeId; good: string }
  | { type: 'famine'; tribeId: TribeId }
  | { type: 'eraAdvanced'; tribeId: TribeId; era: number }
  | { type: 'populationChanged'; tribeId: TribeId; delta: number };

export interface EconomyModifier { id: string; tribeId: TribeId | '*'; good: string; kind: 'production' | 'consumption'; mult: number }

export interface MarketLine { good: string; price: number; stock: number; status: 'surplus' | 'balanced' | 'scarce' }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const MAX_ERA = 8;
const STOCK_CAP = 400;

/** Supply/demand model for the six tribal markets. Pure data + daily tick; no I/O. */
export class TribeEconomy {
  readonly states = new Map<TribeId, TribeState>();
  /** Temporary modifiers from world events. NOT persisted here: their owner (event system) re-adds them on load. */
  private modifiers: EconomyModifier[] = [];
  /** Seasonal production factor per good (set by the world layer). */
  seasonFactor: (good: string) => number = () => 1;
  private readonly defs = new Map<TribeId, TribeDef>();

  constructor(readonly catalog: GoodsCatalog = new GoodsCatalog(), defs: readonly TribeDef[] = TRIBE_DEFS) {
    for (const d of defs) {
      this.defs.set(d.id, d);
      this.states.set(d.id, { id: d.id, population: d.population, era: d.era, development: 40 * d.era ** 1.4 * 0.3,
        stock: { ...d.stock }, reserved: {}, productionMod: 1, famineDays: 0, tradeValueToday: 0 });
    }
  }

  ids(): TribeId[] { return [...this.defs.keys()]; }
  def(id: TribeId): TribeDef { const d = this.defs.get(id); if (!d) throw new Error(`Unknown tribe ${id}`); return d; }
  state(id: TribeId): TribeState { const s = this.states.get(id); if (!s) throw new Error(`Unknown tribe ${id}`); return s; }

  private scale(id: TribeId): number { return this.state(id).population / this.def(id).population; }

  addModifier(m: EconomyModifier): void { this.modifiers.push({ ...m }); }
  removeModifiers(id: string): void { this.modifiers = this.modifiers.filter((m) => m.id !== id); }
  removeModifiersWithPrefix(prefix: string): void { this.modifiers = this.modifiers.filter((m) => !m.id.startsWith(prefix)); }
  modifierCount(): number { return this.modifiers.length; }
  private modMult(id: TribeId, good: string, kind: EconomyModifier['kind']): number {
    let r = 1;
    for (const m of this.modifiers) if (m.kind === kind && (m.tribeId === '*' || m.tribeId === id) && (m.good === '*' || m.good === good)) r *= m.mult;
    return r;
  }
  /** Direct population change from disasters/disease (min 5). Returns the actual delta. */
  adjustPopulation(id: TribeId, delta: number): number {
    const s = this.state(id), before = s.population;
    s.population = Math.max(5, Math.min(80, s.population + delta));
    return s.population - before;
  }

  consumptionOf(id: TribeId, good: string): number {
    const base = good === 'food' ? this.state(id).population * FOOD_PER_PERSON_PER_DAY : (this.def(id).consumption[good] ?? 0) * this.scale(id);
    return base * this.modMult(id, good, 'consumption');
  }

  productionOf(id: TribeId, good: string): number {
    const d = this.def(id), s = this.state(id);
    let rate = d.production[good] ?? 0;
    for (const e of d.eraProduction) if (e.good === good && s.era >= e.era) rate += e.rate;
    return rate * s.productionMod * this.scale(id) * this.seasonFactor(good) * this.modMult(id, good, 'production');
  }

  private goodsOf(id: TribeId): string[] {
    const d = this.def(id);
    const set = new Set<string>([...Object.keys(d.production), ...Object.keys(d.consumption), ...Object.keys(this.state(id).stock), 'food']);
    for (const e of d.eraProduction) set.add(e.good);
    return [...set].sort();
  }

  target(id: TribeId, good: string): number {
    const cons = this.consumptionOf(id, good);
    return Math.max(12, cons * (good === 'food' ? 8 : 6));
  }

  available(id: TribeId, good: string): number {
    const s = this.state(id);
    return Math.max(0, (s.stock[good] ?? 0) - (s.reserved[good] ?? 0));
  }

  /** Price per unit as this tribe values it right now. */
  price(id: TribeId, good: string): number {
    const ratio = this.target(id, good) / Math.max(this.available(id, good), 0.5);
    return this.catalog.value(good) * clamp(ratio ** 0.6, 0.4, 3);
  }

  surplus(id: TribeId): Array<[string, number]> {
    const out: Array<[string, number]> = [];
    for (const g of this.goodsOf(id)) {
      const q = Math.floor(this.available(id, g) - this.target(id, g) * 1.3);
      if (q > 0 && (this.catalog.get(g)?.minEra ?? 1) <= this.state(id).era + 1) out.push([g, q]);
    }
    return out;
  }

  /** Goods the tribe consumes but is running short of. */
  needs(id: TribeId): Array<[string, number]> {
    const out: Array<[string, number]> = [];
    for (const g of this.goodsOf(id)) {
      if (this.consumptionOf(id, g) <= 0) continue;
      const have = this.available(id, g), t = this.target(id, g);
      if (have < t * 0.6) out.push([g, Math.ceil(t - have)]);
    }
    return out;
  }

  add(id: TribeId, good: string, qty: number): void { const s = this.state(id); s.stock[good] = (s.stock[good] ?? 0) + qty; }
  take(id: TribeId, good: string, qty: number): boolean {
    if (this.available(id, good) + 1e-9 < qty) return false;
    const s = this.state(id); s.stock[good] = (s.stock[good] ?? 0) - qty; return true;
  }
  reserve(id: TribeId, b: Bundle): boolean {
    for (const [g, q] of Object.entries(b)) if (this.available(id, g) < q) return false;
    const s = this.state(id);
    for (const [g, q] of Object.entries(b)) s.reserved[g] = (s.reserved[g] ?? 0) + q;
    return true;
  }
  release(id: TribeId, b: Bundle): void {
    const s = this.state(id);
    for (const [g, q] of Object.entries(b)) s.reserved[g] = Math.max(0, (s.reserved[g] ?? 0) - q);
  }
  /** Moves reserved goods out of the tribe's stock (the caravan took them). */
  consumeReserved(id: TribeId, b: Bundle): void {
    this.release(id, b);
    const s = this.state(id);
    for (const [g, q] of Object.entries(b)) s.stock[g] = Math.max(0, (s.stock[g] ?? 0) - q);
  }
  recordTradeValue(id: TribeId, value: number): void { this.state(id).tradeValueToday += value; }

  marketReport(id: TribeId): MarketLine[] {
    return this.goodsOf(id).map((g) => {
      const have = this.available(id, g), t = this.target(id, g);
      const status: MarketLine['status'] = have > t * 1.3 ? 'surplus' : have < t * 0.6 ? 'scarce' : 'balanced';
      return { good: g, price: this.price(id, g), stock: Math.floor(have), status };
    });
  }

  dailyTick(rng: Rng): EconomyEvent[] {
    const events: EconomyEvent[] = [];
    for (const id of this.ids()) {
      const s = this.state(id);
      s.productionMod = clamp(s.productionMod + (1 - s.productionMod) * 0.1 + rng.range(-0.1, 0.1), 0.7, 1.3);
      for (const g of this.goodsOf(id)) {
        const p = this.productionOf(id, g);
        if (p > 0) s.stock[g] = Math.min(STOCK_CAP, (s.stock[g] ?? 0) + p);
      }
      let foodShort = false;
      for (const g of this.goodsOf(id)) {
        const need = this.consumptionOf(id, g);
        if (need <= 0) continue;
        const have = s.stock[g] ?? 0;
        s.stock[g] = Math.max(0, have - need);
        if (have < need) { events.push({ type: 'shortage', tribeId: id, good: g }); if (g === 'food') foodShort = true; }
        if (this.catalog.isPerishable(g)) s.stock[g] = (s.stock[g] ?? 0) * 0.98;
      }
      s.famineDays = foodShort ? s.famineDays + 1 : 0;
      if (foodShort) events.push({ type: 'famine', tribeId: id });
      if (s.famineDays >= 2 && s.population > 5) {
        s.population -= 1; s.famineDays = 0; s.development = Math.max(0, s.development - 2);
        events.push({ type: 'populationChanged', tribeId: id, delta: -1 });
      } else if (!foodShort && this.available(id, 'food') >= s.population * FOOD_PER_PERSON_PER_DAY * 10 && s.population < 80 && rng.next() < 0.2) {
        s.population += 1;
        events.push({ type: 'populationChanged', tribeId: id, delta: 1 });
      }
      s.development += 0.2 + s.population * 0.01 + s.tradeValueToday * 0.02;
      s.tradeValueToday = 0;
      if (s.era < MAX_ERA && s.development >= 40 * s.era ** 1.4) {
        s.era += 1;
        events.push({ type: 'eraAdvanced', tribeId: id, era: s.era });
      }
    }
    return events;
  }

  serialize(): TribeState[] { return JSON.parse(JSON.stringify([...this.states.values()])) as TribeState[]; }
  deserialize(list: readonly TribeState[]): void {
    for (const t of list) if (this.states.has(t.id)) this.states.set(t.id, JSON.parse(JSON.stringify(t)) as TribeState);
  }
}
