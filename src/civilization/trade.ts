import type { TradeHooks } from './context';
import type { DiplomacySystem } from './diplomacy';
import type { TribeEconomy } from './economy';
import { cleanBundle, bundleIsEmpty, type Bundle } from './goods';
import type { EventPort, StockpilePort } from './ports';
import type { RelationshipBook } from './relationships';
import type { Rng } from './rng';
import { skillLevel } from './skills';
import { TRIBE_IDS, tribeNode, type Temperament, type TribeId } from './tribes';
import type { Vec3, Villager } from './types';

export type OrderStatus = 'pending' | 'outbound' | 'returning' | 'completed' | 'cancelled';

export interface TradeOrder {
  id: string; tribeId: TribeId; give: Bundle; get: Bundle;
  status: OrderStatus;
  /** Value (in trade units) of the goods the tribe parts with. */
  value: number;
  waited: number; elapsed: number; legTime: number;
  merchantId: string | null; merchantLevel: number;
  /** Set on completion: fraction of the returning cargo lost to the road (0 = none). */
  lostFraction: number;
}

export interface Quote { ok: boolean; reason?: string; giveValue: number; getValue: number; required: number; margin: number }
export interface OrderResult { ok: boolean; reason?: string; order?: TradeOrder; quote?: Quote }
export interface RouteState { safety: number; trips: number }
export interface VisitorOffer { id: string; tribeId: TribeId; bring: Bundle; want: Bundle; expiresDay: number }
export interface CaravanView { orderId: string; tribeId: TribeId; heading: 'outbound' | 'returning'; progress: number; position: Vec3; merchantId: string | null }

export interface TradeConfig {
  caravanSpeed: number;
  /** A pending order with no merchant is dispatched with a hired runner after this many seconds. */
  autoDispatchSeconds: number;
  sites: Record<TribeId, Vec3>;
}

export interface TradeDeps {
  economy: TribeEconomy;
  diplomacy: DiplomacySystem;
  stockpile: StockpilePort;
  events: EventPort;
  rng: Rng;
  book: RelationshipBook;
  origin: () => Vec3;
  /** Highest trading level among the settlement's merchants (1 if none). */
  negotiationLevel: () => number;
  /** Called when an order returns home. */
  onCompleted: (order: TradeOrder) => void;
}

export interface TradeSave {
  orders: TradeOrder[]; routes: Record<string, RouteState>; offers: VisitorOffer[];
  nextOrder: number; nextOffer: number; completed: number; totalValue: number; tribeExchanges: number;
}

const BASE_MARGIN: Record<Temperament, number> = { mercantile: 0.1, welcoming: 0.05, proud: 0.15, wary: 0.15, martial: 0.2 };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
export const MAX_ROUTE_LEVEL = 3;

export class TradeSystem implements TradeHooks {
  private orders = new Map<string, TradeOrder>();
  private routes = new Map<TribeId, RouteState>();
  private offers = new Map<string, VisitorOffer>();
  private nextOrder = 1;
  private nextOffer = 1;
  /** Weather/danger slowdown (1 = normal). Set by world events; not persisted. */
  speedFactor = 1;
  /** Transient route danger from world events (storms, fire…). Not persisted; events re-apply it on load. */
  private hazards = new Map<TribeId, number>();
  completed = 0;
  totalValue = 0;
  tribeExchanges = 0;

  constructor(private readonly d: TradeDeps, private readonly cfg: TradeConfig) {
    for (const t of TRIBE_IDS) this.routes.set(t, { safety: 0.9, trips: 0 });
  }

  // ---- routes --------------------------------------------------------
  route(id: TribeId): RouteState { return { ...(this.routes.get(id) as RouteState) }; }
  routeLevel(id: TribeId): number { return Math.min(MAX_ROUTE_LEVEL, Math.floor((this.routes.get(id)?.trips ?? 0) / 5)); }
  distance(id: TribeId): number { const o = this.d.origin(), s = this.cfg.sites[id]; return Math.hypot(s.x - o.x, s.z - o.z); }
  /** Phase 9 hooks (bandits, wildlife, weather) lower or raise this. */
  setRouteSafety(id: TribeId, safety: number): void { const r = this.routes.get(id); if (r) r.safety = clamp(safety, 0, 1); }
  setHazard(id: TribeId, amount: number): void { if (amount <= 0) this.hazards.delete(id); else this.hazards.set(id, amount); }
  clearHazards(): void { this.hazards.clear(); }
  effectiveSafety(id: TribeId): number { return clamp((this.routes.get(id)?.safety ?? 0.9) + 0.03 * this.routeLevel(id) - (this.hazards.get(id) ?? 0), 0, 0.98); }

  // ---- quoting & ordering -------------------------------------------
  margin(id: TribeId): number {
    const base = BASE_MARGIN[this.d.economy.def(id).temperament];
    const affinity = this.d.diplomacy.bond(id).affinity;
    const m = base * (1 - clamp(affinity / 250, 0, 0.3)) * (1 - 0.03 * (this.d.negotiationLevel() - 1));
    return Math.max(0.02, m);
  }

  quote(id: TribeId, giveIn: Bundle, getIn: Bundle): Quote {
    const give = cleanBundle(giveIn), get = cleanBundle(getIn);
    const fail = (reason: string, g = 0, t = 0, req = 0, m = 0): Quote => ({ ok: false, reason, giveValue: g, getValue: t, required: req, margin: m });
    const { economy, diplomacy } = this.d;
    if (!diplomacy.isMet(id)) return fail('unmet');
    if (diplomacy.isEmbargoed(id)) return fail('embargo');
    if (!diplomacy.hasPact(id)) return fail('noTradePact');
    if (bundleIsEmpty(give) || bundleIsEmpty(get)) return fail('emptyOffer');
    const era = economy.state(id).era;
    for (const g of [...Object.keys(give), ...Object.keys(get)]) if (!economy.catalog.has(g)) return fail('unknownGood');
    for (const [g, q] of Object.entries(get)) {
      if ((economy.catalog.get(g)?.minEra ?? 1) > era + 1) return fail('tribeLacksGoods');
      if (economy.available(id, g) < q) return fail('tribeLacksGoods');
    }
    let giveValue = 0, getValue = 0;
    for (const [g, q] of Object.entries(give)) giveValue += q * economy.price(id, g);
    for (const [g, q] of Object.entries(get)) getValue += q * economy.price(id, g);
    const margin = this.margin(id), required = getValue * (1 + margin);
    return { ok: giveValue >= required, ...(giveValue >= required ? {} : { reason: 'offerTooLow' }), giveValue, getValue, required, margin };
  }

  placeOrder(id: TribeId, giveIn: Bundle, getIn: Bundle): OrderResult {
    const quote = this.quote(id, giveIn, getIn);
    if (!quote.ok) return { ok: false, reason: quote.reason ?? 'rejected', quote };
    const give = cleanBundle(giveIn), get = cleanBundle(getIn);
    for (const [g, q] of Object.entries(give)) if (this.d.stockpile.count(g) < q) return { ok: false, reason: 'insufficientGoods', quote };
    if (!this.d.economy.reserve(id, get)) return { ok: false, reason: 'tribeLacksGoods', quote };
    for (const [g, q] of Object.entries(give)) this.d.stockpile.remove(g, q);
    const order: TradeOrder = { id: `order_${this.nextOrder++}`, tribeId: id, give, get, status: 'pending', value: quote.getValue,
      waited: 0, elapsed: 0, legTime: 0, merchantId: null, merchantLevel: 1, lostFraction: 0 };
    this.orders.set(order.id, order);
    this.d.events.emit('trade:orderPlaced', { id: order.id, tribeId: id });
    return { ok: true, order: { ...order }, quote };
  }

  cancelOrder(orderId: string): boolean {
    const o = this.orders.get(orderId);
    if (!o || o.status !== 'pending') return false;
    for (const [g, q] of Object.entries(o.give)) this.d.stockpile.add(g, q);
    this.d.economy.release(o.tribeId, o.get);
    o.status = 'cancelled';
    this.d.events.emit('trade:orderCancelled', { id: o.id, tribeId: o.tribeId });
    return true;
  }

  // ---- TradeHooks (merchant job) ------------------------------------
  pendingCount(): number { return this.list().filter((o) => o.status === 'pending').length; }
  nextPendingOrder(): { id: string } | null { const o = this.list().find((x) => x.status === 'pending'); return o ? { id: o.id } : null; }
  prepare(orderId: string, merchant: Villager): void { this.dispatch(orderId, merchant.id, skillLevel(merchant, 'trading')); }

  private dispatch(orderId: string, merchantId: string | null, level: number): void {
    const o = this.orders.get(orderId);
    if (!o || o.status !== 'pending') return;
    o.status = 'outbound'; o.merchantId = merchantId; o.merchantLevel = level; o.elapsed = 0;
    o.legTime = this.legTime(o.tribeId);
    this.d.events.emit('trade:caravanDeparted', { id: o.id, tribeId: o.tribeId });
  }

  private legTime(id: TribeId): number {
    return Math.max(5, this.distance(id) / (this.cfg.caravanSpeed * this.speedFactor * (1 + 0.1 * this.routeLevel(id))));
  }

  // ---- queries -------------------------------------------------------
  list(): TradeOrder[] { return [...this.orders.values()]; }
  order(id: string): TradeOrder | undefined { const o = this.orders.get(id); return o ? { ...o } : undefined; }

  caravans(): CaravanView[] {
    const out: CaravanView[] = [];
    for (const o of this.orders.values()) {
      if (o.status !== 'outbound' && o.status !== 'returning') continue;
      const t = o.legTime > 0 ? clamp(o.elapsed / o.legTime, 0, 1) : 1;
      const a = this.d.origin(), b = this.cfg.sites[o.tribeId];
      out.push({ orderId: o.id, tribeId: o.tribeId, heading: o.status, progress: t, merchantId: o.merchantId,
        position: o.status === 'outbound' ? lerp(a, b, t) : lerp(b, a, t) });
    }
    return out;
  }

  // ---- simulation ----------------------------------------------------
  update(dt: number): void {
    for (const o of this.orders.values()) {
      if (o.status === 'pending') {
        o.waited += dt;
        if (o.waited >= this.cfg.autoDispatchSeconds) this.dispatch(o.id, null, 1);
      } else if (o.status === 'outbound' || o.status === 'returning') {
        o.elapsed += dt;
        if (o.elapsed >= o.legTime) { if (o.status === 'outbound') this.arrive(o); else this.finish(o); }
      }
    }
  }

  private arrive(o: TradeOrder): void {
    const { economy, diplomacy, events } = this.d;
    for (const [g, q] of Object.entries(o.give)) economy.add(o.tribeId, g, q);
    economy.consumeReserved(o.tribeId, o.get);
    economy.recordTradeValue(o.tribeId, o.value);
    diplomacy.recordTrade(o.tribeId, o.value);
    o.status = 'returning'; o.elapsed = 0; o.legTime = this.legTime(o.tribeId);
    events.emit('trade:caravanArrived', { id: o.id, tribeId: o.tribeId });
  }

  private finish(o: TradeOrder): void {
    const chance = clamp(((1 - this.effectiveSafety(o.tribeId)) * 0.6) / (1 + 0.05 * (o.merchantLevel - 1)), 0, 0.8);
    if (this.d.rng.next() < chance) o.lostFraction = this.d.rng.range(0.25, 0.75);
    for (const [g, q] of Object.entries(o.get)) {
      const kept = Math.floor(q * (1 - o.lostFraction));
      if (kept > 0) this.d.stockpile.add(g, kept);
    }
    const r = this.routes.get(o.tribeId);
    if (r) r.trips += 1;
    o.status = 'completed';
    this.completed += 1; this.totalValue += o.value * (1 - o.lostFraction);
    this.d.events.emit('trade:completed', { id: o.id, tribeId: o.tribeId, lost: o.lostFraction > 0, value: o.value });
    this.d.onCompleted(o);
    this.prune();
  }

  private prune(): void {
    const done = this.list().filter((o) => o.status === 'completed' || o.status === 'cancelled');
    for (const o of done.slice(0, Math.max(0, done.length - 30))) this.orders.delete(o.id);
  }

  // ---- visitor merchants --------------------------------------------
  offersList(): VisitorOffer[] { return [...this.offers.values()]; }

  /** Friendly tribes send merchants carrying surplus and asking for what they lack. */
  dailyOffers(day: number): void {
    const { economy, diplomacy, rng } = this.d;
    for (const o of [...this.offers.values()]) if (o.expiresDay <= day) this.dropOffer(o);
    for (const id of diplomacy.metTribes()) {
      if (this.offers.size >= 8) break;
      const st = diplomacy.statusOf(id);
      if (!(diplomacy.hasPact(id) || st === 'friendly' || st === 'allied') || diplomacy.isEmbargoed(id)) continue;
      if ([...this.offers.values()].some((x) => x.tribeId === id) || rng.next() >= 0.35) continue;
      const sur = economy.surplus(id), need = economy.needs(id).filter(([g]) => !sur.some(([s]) => s === g));
      const bring = sur[Math.floor(rng.next() * sur.length)], want = need[Math.floor(rng.next() * need.length)];
      if (!bring || !want) continue;
      const bq = Math.min(bring[1], 12), bundle = { [bring[0]]: bq };
      const bringValue = bq * economy.catalog.value(bring[0]);
      const wq = Math.max(1, Math.ceil((bringValue * (1 + this.margin(id))) / economy.catalog.value(want[0])));
      if (!economy.reserve(id, bundle)) continue;
      const offer: VisitorOffer = { id: `offer_${this.nextOffer++}`, tribeId: id, bring: bundle, want: { [want[0]]: wq }, expiresDay: day + 3 };
      this.offers.set(offer.id, offer);
    }
  }

  private dropOffer(o: VisitorOffer): void { this.d.economy.release(o.tribeId, o.bring); this.offers.delete(o.id); }

  acceptOffer(offerId: string): { ok: boolean; reason?: string } {
    const o = this.offers.get(offerId);
    if (!o) return { ok: false, reason: 'unknownOffer' };
    for (const [g, q] of Object.entries(o.want)) if (this.d.stockpile.count(g) < q) return { ok: false, reason: 'insufficientGoods' };
    for (const [g, q] of Object.entries(o.want)) { this.d.stockpile.remove(g, q); this.d.economy.add(o.tribeId, g, q); }
    this.d.economy.consumeReserved(o.tribeId, o.bring);
    for (const [g, q] of Object.entries(o.bring)) this.d.stockpile.add(g, q);
    let value = 0;
    for (const [g, q] of Object.entries(o.bring)) value += q * this.d.economy.catalog.value(g);
    this.d.economy.recordTradeValue(o.tribeId, value);
    this.d.diplomacy.recordTrade(o.tribeId, value);
    this.completed += 1; this.totalValue += value;
    this.offers.delete(o.id);
    this.d.events.emit('trade:offerAccepted', { id: o.id, tribeId: o.tribeId });
    return { ok: true };
  }

  // ---- tribe ↔ tribe economy ---------------------------------------
  /** Surplus tribes sell to short tribes (barter at base values). Returns exchanges made. */
  simulateTribeTrade(): number {
    const { economy, diplomacy, book } = this.d;
    let n = 0;
    for (const a of TRIBE_IDS) for (const b of TRIBE_IDS) {
      if (a === b || diplomacy.areRivals(a, b)) continue;
      const sa = this.cfg.sites[a], sb = this.cfg.sites[b];
      if (Math.hypot(sa.x - sb.x, sa.z - sb.z) > 750) continue;
      for (const [g, need] of economy.needs(b)) {
        const sell = economy.surplus(a).find(([x]) => x === g);
        if (!sell) continue;
        const vg = economy.catalog.value(g) * 1.1;
        // Pay with whichever of b's surplus goods covers the most units of g.
        let best: { h: string; hq: number; q: number } | null = null;
        for (const [h, have] of economy.surplus(b)) {
          if (h === g) continue;
          const vh = economy.catalog.value(h);
          const q = Math.min(sell[1], need, 10, Math.floor((have * vh) / vg));
          if (q > 0 && (!best || q > best.q)) best = { h, q, hq: Math.min(have, Math.ceil((q * vg) / vh)) };
        }
        if (!best) continue;
        if (!economy.take(a, g, best.q) || !economy.take(b, best.h, best.hq)) continue;
        economy.add(b, g, best.q); economy.add(a, best.h, best.hq);
        const v = best.q * economy.catalog.value(g);
        economy.recordTradeValue(a, v); economy.recordTradeValue(b, v);
        book.adjust(tribeNode(a), tribeNode(b), 0.5, 0.3);
        n++;
      }
    }
    this.tribeExchanges += n;
    return n;
  }

  // ---- persistence ---------------------------------------------------
  serialize(): TradeSave {
    return {
      orders: JSON.parse(JSON.stringify(this.list())) as TradeOrder[], routes: Object.fromEntries(this.routes),
      offers: JSON.parse(JSON.stringify(this.offersList())) as VisitorOffer[], nextOrder: this.nextOrder, nextOffer: this.nextOffer,
      completed: this.completed, totalValue: this.totalValue, tribeExchanges: this.tribeExchanges,
    };
  }
  deserialize(s: TradeSave): void {
    this.orders = new Map(s.orders.map((o) => [o.id, { ...o }]));
    this.routes = new Map(TRIBE_IDS.map((t) => [t, { ...(s.routes[t] ?? { safety: 0.9, trips: 0 }) }]));
    this.offers = new Map(s.offers.map((o) => [o.id, { ...o }]));
    this.nextOrder = s.nextOrder; this.nextOffer = s.nextOffer;
    this.completed = s.completed; this.totalValue = s.totalValue; this.tribeExchanges = s.tribeExchanges;
  }
}
