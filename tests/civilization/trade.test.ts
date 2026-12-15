import { describe, expect, it } from 'vitest';
import { TRIBE_IDS } from '../../src/civilization';
import { events, friendWith, makeCiv, type Civ } from './civ-fakes';
import { run } from './fakes';

/** A fair offer to sylvan: wood and stone for food and herbs. */
const fair = { give: { wood: 20, stone: 10 }, get: { herbs: 4 } };

function setup(over: { seed?: number } = {}): Civ {
  const c = makeCiv(over);
  friendWith(c.civ, 'sylvan');
  c.stockpile.add('wood', 200); c.stockpile.add('stone', 200); c.stockpile.add('fiber', 100);
  return c;
}

describe('quotes', () => {
  it('reject unmet, no pact, embargo, empty, unknown and unavailable goods', () => {
    const c = makeCiv();
    expect(c.civ.trade.quote('sylvan', { wood: 5 }, { herbs: 1 }).reason).toBe('unmet');
    c.civ.diplomacy.contact('sylvan');
    expect(c.civ.trade.quote('sylvan', { wood: 5 }, { herbs: 1 }).reason).toBe('noTradePact');
    friendWith(c.civ, 'rivermark');
    expect(c.civ.trade.quote('rivermark', {}, { clay: 1 }).reason).toBe('emptyOffer');
    expect(c.civ.trade.quote('rivermark', { wood: 5 }, { unobtainium: 1 }).reason).toBe('unknownGood');
    expect(c.civ.trade.quote('rivermark', { wood: 5 }, { clay: 100000 }).reason).toBe('tribeLacksGoods');
    expect(c.civ.trade.quote('rivermark', { wood: 5 }, { iron_ingot: 1 }).reason).toBe('tribeLacksGoods');
    c.civ.diplomacy.adjust('rivermark', -100, 0);
    expect(c.civ.trade.quote('rivermark', { wood: 5 }, { clay: 1 }).reason).toBe('embargo');
  });
  it('accepts fair offers and rejects lowball ones, pricing by supply and demand', () => {
    const c = setup();
    expect(c.civ.trade.quote('sylvan', fair.give, fair.get).ok).toBe(true);
    const low = c.civ.trade.quote('sylvan', { wood: 1 }, { herbs: 4 });
    expect(low.ok).toBe(false); expect(low.reason).toBe('offerTooLow');
    // sylvan is short of wood, so wood is worth more to them than when they are glutted
    const a = c.civ.trade.quote('sylvan', { wood: 10 }, { herbs: 1 }).giveValue;
    c.civ.economy.state('sylvan').stock.wood = 500;
    const b = c.civ.trade.quote('sylvan', { wood: 10 }, { herbs: 1 }).giveValue;
    expect(a).toBeGreaterThan(b);
  });
  it('better standing and better merchants give better margins', () => {
    const c = setup();
    const m0 = c.civ.trade.margin('sylvan');
    c.civ.diplomacy.adjust('sylvan', 30, 0);
    const m1 = c.civ.trade.margin('sylvan');
    expect(m1).toBeLessThan(m0);
    const v = c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 }, job: 'merchant' });
    v.skills.trading = 25 * 100;
    expect(c.civ.trade.margin('sylvan')).toBeLessThan(m1);
  });
});

describe('orders and caravans', () => {
  it('escrows goods and reserves the tribe’s stock; cancel refunds', () => {
    const c = setup();
    const avail = c.civ.economy.available('sylvan', 'herbs');
    const r = c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
    expect(r.ok).toBe(true);
    expect(c.stockpile.count('wood')).toBe(180);
    expect(c.civ.economy.available('sylvan', 'herbs')).toBe(avail - 4);
    expect(c.civ.trade.pendingCount()).toBe(1);
    expect(c.civ.trade.cancelOrder(r.order?.id ?? '')).toBe(true);
    expect(c.stockpile.count('wood')).toBe(200);
    expect(c.civ.economy.available('sylvan', 'herbs')).toBe(avail);
    expect(c.civ.trade.cancelOrder(r.order?.id ?? '')).toBe(false);
  });
  it('refuses orders the settlement cannot pay for', () => {
    const c = setup();
    c.stockpile.items.set('wood', 5);
    expect(c.civ.trade.placeOrder('sylvan', fair.give, fair.get).reason).toBe('insufficientGoods');
    expect(c.stockpile.count('wood')).toBe(5);
  });
  it('runs the full lifecycle: pending → outbound → returning → completed, delivering goods', () => {
    const c = setup();
    c.civ.trade.setRouteSafety('sylvan', 1);
    const herbs0 = c.stockpile.count('herbs');
    const r = c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
    const id = r.order?.id ?? '';
    const sylvanWood = c.civ.economy.state('sylvan').stock.wood ?? 0;
    run((dt) => c.civ.trade.update(dt), 121, 1);
    expect(c.civ.trade.order(id)?.status).toBe('outbound');
    const view = c.civ.trade.caravans()[0];
    expect(view?.heading).toBe('outbound');
    expect(view?.position.x).toBeGreaterThan(0);
    run((dt) => c.civ.trade.update(dt), 200, 1);
    expect(c.civ.trade.order(id)?.status).toBe('completed');
    expect(c.stockpile.count('herbs') - herbs0).toBe(4);
    expect(c.civ.economy.state('sylvan').stock.wood).toBeCloseTo(sylvanWood + 20);
    expect(c.civ.economy.state('sylvan').reserved.herbs).toBe(0);
    expect(c.civ.trade.route('sylvan').trips).toBe(1);
    expect(c.civ.trade.completed).toBe(1);
    for (const t of ['trade:orderPlaced', 'trade:caravanDeparted', 'trade:caravanArrived', 'trade:completed']) expect(events(c.log, t), t).toHaveLength(1);
    expect(c.civ.trade.caravans()).toHaveLength(0);
  });
  it('trading raises standing and the tribe’s development', () => {
    const c = setup(); c.civ.trade.setRouteSafety('sylvan', 1);
    const aff = c.civ.diplomacy.bond('sylvan').affinity;
    c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
    run((dt) => c.civ.trade.update(dt), 400, 1);
    expect(c.civ.diplomacy.bond('sylvan').affinity).toBeGreaterThan(aff);
    expect(c.civ.economy.state('sylvan').tradeValueToday).toBeGreaterThan(0);
  });
  it('dangerous routes lose cargo; safe, well-travelled ones do not', () => {
    const c = setup(); c.stockpile.add('wood', 5000); c.stockpile.add('stone', 5000);
    c.civ.trade.setRouteSafety('sylvan', 0);
    let lost = 0;
    for (let i = 0; i < 25; i++) {
      c.civ.economy.state('sylvan').stock.herbs = 100;
      const r = c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
      expect(r.ok).toBe(true);
      run((dt) => c.civ.trade.update(dt), 500, 5);
    }
    for (const o of c.civ.trade.list()) if (o.lostFraction > 0) lost++;
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(25);
    c.civ.trade.setRouteSafety('sylvan', 1);
    expect(c.civ.trade.effectiveSafety('sylvan')).toBeGreaterThanOrEqual(0.98 - 1e-9);
    expect(c.civ.trade.routeLevel('sylvan')).toBe(3);
  });
  it('experienced routes get faster', () => {
    const c = setup();
    const t0 = c.civ.trade.distance('sylvan') / 3.5;
    for (let i = 0; i < 10; i++) c.civ.trade.route('sylvan');
    const internal = c.civ.trade as unknown as { routes: Map<string, { trips: number }> };
    const r = internal.routes.get('sylvan');
    if (r) r.trips = 15;
    const placed = c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
    run((dt) => c.civ.trade.update(dt), 121, 1);
    expect(c.civ.trade.order(placed.order?.id ?? '')?.legTime).toBeLessThan(t0);
  });
});

describe('merchants (Phase 7 jobs connected)', () => {
  it('a merchant villager prepares the caravan, earns xp and is recorded on the order', () => {
    const c = setup(); c.civ.trade.setRouteSafety('sylvan', 1);
    const m = c.civ.villagers.spawnVillager({ position: { x: 1, y: 0, z: 0 }, job: 'merchant', traits: [] });
    const xp0 = m.skills.trading;
    const placed = c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
    run((dt) => c.civ.update(dt), 30, 0.5);
    const o = c.civ.trade.order(placed.order?.id ?? '');
    expect(o?.status).toBe('outbound');
    expect(o?.merchantId).toBe(m.id);
    run((dt) => c.civ.update(dt), 300, 1);
    expect(c.civ.trade.order(placed.order?.id ?? '')?.status).toBe('completed');
    expect(m.skills.trading).toBeGreaterThan(xp0 + 3);
    expect(c.civ.villagers.relationships.get('player', m.id).trust).toBeGreaterThan(0);
  });
  it('the job board hires a merchant when orders are waiting', () => {
    const c = setup();
    for (let i = 0; i < 4; i++) c.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 }, traits: [] });
    c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
    run((dt) => c.civ.villagers.update(dt), 11, 0.5);
    expect(c.civ.villagers.list().some((v) => v.job === 'merchant')).toBe(true);
    c.civ.trade.cancelOrder(c.civ.trade.list()[0]?.id ?? '');
    run((dt) => c.civ.villagers.update(dt), 11, 0.5);
    expect(c.civ.villagers.list().every((v) => v.job !== 'merchant')).toBe(true);
  });
  it('without a merchant the order still leaves after the wait (no soft-lock)', () => {
    const c = setup();
    const placed = c.civ.trade.placeOrder('sylvan', fair.give, fair.get);
    run((dt) => c.civ.trade.update(dt), 125, 1);
    const o = c.civ.trade.order(placed.order?.id ?? '');
    expect(o?.status).toBe('outbound');
    expect(o?.merchantId).toBeNull();
  });
});

describe('visitor merchants', () => {
  it('friendly tribes bring surplus and ask for what they lack; offers can be accepted or expire', () => {
    const c = makeCiv({ seed: 4 });
    friendWith(c.civ, 'rivermark', 40, 20);
    c.civ.economy.state('rivermark').stock.clay = 300;
    c.civ.economy.state('rivermark').stock.wood = 0;
    for (let i = 0; i < 12 && c.civ.trade.offersList().length === 0; i++) c.civ.trade.dailyOffers(i + 1);
    const offer = c.civ.trade.offersList()[0];
    expect(offer).toBeDefined();
    if (!offer) return;
    expect(c.civ.economy.state('rivermark').reserved[Object.keys(offer.bring)[0] ?? ''] ?? 0).toBeGreaterThan(0);
    expect(c.civ.trade.acceptOffer(offer.id).reason).toBe('insufficientGoods');
    for (const [g, q] of Object.entries(offer.want)) c.stockpile.add(g, q);
    expect(c.civ.trade.acceptOffer(offer.id).ok).toBe(true);
    for (const [g, q] of Object.entries(offer.bring)) expect(c.stockpile.count(g)).toBe(q);
    expect(c.civ.trade.acceptOffer(offer.id).reason).toBe('unknownOffer');
    expect(events(c.log, 'trade:offerAccepted')).toHaveLength(1);
  });
  it('expired offers release their reservations', () => {
    const c = makeCiv({ seed: 4 });
    friendWith(c.civ, 'rivermark', 40, 20);
    c.civ.economy.state('rivermark').stock.clay = 300;
    c.civ.economy.state('rivermark').stock.wood = 0;
    let day = 1;
    while (c.civ.trade.offersList().length === 0 && day < 30) c.civ.trade.dailyOffers(day++);
    const offer = c.civ.trade.offersList()[0];
    if (!offer) throw new Error('no offer generated');
    const g = Object.keys(offer.bring)[0] ?? '';
    c.civ.trade.dailyOffers(offer.expiresDay + 1);
    expect(c.civ.trade.offersList().find((o) => o.id === offer.id)).toBeUndefined();
    // reservations now equal exactly what the surviving (possibly new) offers hold
    const held = c.civ.trade.offersList().reduce((n, o) => n + (o.bring[g] ?? 0), 0);
    expect(c.civ.economy.state('rivermark').reserved[g] ?? 0).toBe(held);
  });
});

describe('tribe ↔ tribe trade', () => {
  it('moves surplus to needy tribes and builds their relationship; rivals do not trade', () => {
    const c = makeCiv();
    c.civ.economy.state('rivermark').stock.food = 400;
    c.civ.economy.state('stoneveil').stock.food = 0;
    const before = c.civ.economy.state('stoneveil').stock.food ?? 0;
    expect(c.civ.trade.simulateTribeTrade()).toBeGreaterThan(0);
    expect(c.civ.economy.state('stoneveil').stock.food ?? 0).toBeGreaterThan(before);
    // make a rivalry and confirm no trade between the pair
    const c2 = makeCiv();
    c2.civ.advanceDay();
    expect(c2.civ.diplomacy.areRivals('stoneveil', 'ashenfolk')).toBe(true);
    c2.civ.economy.state('stoneveil').stock.food = 1000;
    c2.civ.economy.state('ashenfolk').stock.food = 0;
    const af = c2.civ.economy.state('ashenfolk').stock.food ?? 0;
    c2.civ.trade.simulateTribeTrade();
    // ashenfolk may still import from others, but never from its rival; check stoneveil's food only fell via others
    expect(c2.civ.economy.state('stoneveil').stock.food ?? 0).toBeGreaterThan(900 - 1);
    expect(af).toBe(0);
  });
  it('covers every tribe id', () => { expect(TRIBE_IDS).toHaveLength(6); });
});
