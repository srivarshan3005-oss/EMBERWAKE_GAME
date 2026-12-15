import { describe, expect, it } from 'vitest';
import { CivilizationSystem, VillagerManager, createClockPort, createEventPort, createStockpilePort, type CivilizationSave, type VillagerSave } from '../../src/civilization';
import { events, friendWith, makeCiv } from './civ-fakes';
import { makeDeps, run } from './fakes';

describe('settlement growth', () => {
  it('does not grow without housing, food or health; grows when all are present', () => {
    const c = makeCiv({ seed: 3, capacity: 1 });
    c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    c.stockpile.add('food', 1000);
    for (let i = 0; i < 40; i++) c.civ.advanceDay();
    expect(c.civ.villagers.population).toBe(1); // housing full
    c.housing.cap = 20;
    c.stockpile.items.set('food', 0);
    for (let i = 0; i < 40; i++) c.civ.advanceDay();
    expect(c.civ.villagers.population).toBe(1); // no food
    c.stockpile.add('food', 5000);
    for (let i = 0; i < 40; i++) c.civ.advanceDay();
    expect(c.civ.villagers.population).toBeGreaterThan(1);
    expect(c.civ.villagers.population).toBeLessThanOrEqual(20);
    expect(events(c.log, 'settlement:populationGrew').length).toBeGreaterThan(0);
  });
  it('friendly pact tribes send immigrants who keep their community tag and trust the player', () => {
    const c = makeCiv({ seed: 8, capacity: 50 });
    c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    c.stockpile.add('food', 100000);
    friendWith(c.civ, 'sylvan', 40, 20);
    for (let i = 0; i < 80; i++) { c.civ.diplomacy.adjust('sylvan', 0.5, 0); c.civ.advanceDay(); }
    const settlers = c.civ.villagers.list().filter((v) => v.community === 'sylvan');
    expect(settlers.length).toBeGreaterThan(0);
    expect(events(c.log, 'settlement:populationGrew').some((e) => e.source === 'immigration')).toBe(true);
    const s = settlers[0];
    expect(s ? c.civ.villagers.relationships.get('player', s.id).trust : 0).toBeGreaterThan(0);
  });
  it('resident ambassadors improve a tribe’s attitude over time', () => {
    const a = makeCiv(); const b = makeCiv();
    for (const c of [a, b]) c.civ.diplomacy.contact('windward');
    a.civ.diplomacy.dailyTick(1, new Map([['windward', 100]]));
    b.civ.diplomacy.dailyTick(1);
    expect(a.civ.diplomacy.bond('windward').affinity).toBeGreaterThan(b.civ.diplomacy.bond('windward').affinity);
  });
  it('settlement tier follows population, pacts, alliances and the tech era', () => {
    const c = makeCiv({ capacity: 100, era: 1 });
    const tiers: string[] = [];
    const tier = () => { c.civ.advanceDay(); tiers.push(c.civ.growth.tier); return c.civ.growth.tier; };
    expect(tier()).toBe('camp');
    for (let i = 0; i < 6; i++) c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    expect(tier()).toBe('hamlet');
    for (let i = 0; i < 6; i++) c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    friendWith(c.civ, 'rivermark');
    expect(tier()).toBe('village');
    for (let i = 0; i < 12; i++) c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    friendWith(c.civ, 'windward');
    c.tech.era = 3;
    expect(tier()).toBe('town');
    for (let i = 0; i < 24; i++) c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    c.civ.diplomacy.adjust('rivermark', 60, 60); c.civ.diplomacy.proposeAlliance('rivermark');
    c.tech.era = 5;
    expect(tier()).toBe('city');
    expect(events(c.log, 'settlement:tierChanged').length).toBeGreaterThanOrEqual(4);
    expect(c.civ.growth.score()).toBeGreaterThan(60);
  });
});

describe('end-to-end through the facade', () => {
  it('player meets a tribe, befriends it, signs a pact, a merchant trades, goods arrive, tribe develops', () => {
    const c = makeCiv({ withPlayer: true, seed: 11 });
    const site = c.civ.siteOf('rivermark');
    Object.assign(c.playerPos, { x: site.x + 10, z: site.z });
    c.civ.update(0.1);
    expect(c.civ.diplomacy.isMet('rivermark')).toBe(true);
    c.stockpile.add('wood', 100); c.stockpile.add('stone', 100); c.stockpile.add('fiber', 50);
    expect(c.civ.diplomacy.gift('rivermark', { wood: 15, fiber: 10 }).ok).toBe(true);
    c.civ.diplomacy.adjust('rivermark', 10, 5);
    expect(c.civ.diplomacy.proposeTradePact('rivermark').ok).toBe(true);
    c.civ.trade.setRouteSafety('rivermark', 1);
    const merchant = c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 }, job: 'merchant', traits: [] });
    const placed = c.civ.trade.placeOrder('rivermark', { wood: 20, stone: 10 }, { pottery: 3 });
    expect(placed.ok, placed.reason).toBe(true);
    run((dt) => c.civ.update(dt), 700, 1);
    expect(c.stockpile.count('pottery')).toBe(3);
    expect(merchant.skills.trading).toBeGreaterThan(0);
    const snap = c.civ.snapshot();
    expect(snap.tribes).toHaveLength(6);
    expect(snap.tribes.find((t) => t.id === 'rivermark')?.tradePact).toBe(true);
    expect(snap.day).toBe(1); // 700s crossed one 600s day
  });
  it('days advance with game time and drive the economy', () => {
    const c = makeCiv({ config: { dayLengthSeconds: 100 } });
    const f0 = c.civ.economy.state('sylvan').stock.food;
    run((dt) => c.civ.update(dt), 350, 5);
    expect(c.civ.day).toBe(3);
    expect(c.civ.economy.state('sylvan').stock.food).not.toBe(f0);
  });
  it('Phase 7 behaviour is preserved inside the facade (gatherer loop still works)', () => {
    const c = makeCiv();
    c.world.addNode('t1', 'wood', 8, 0);
    c.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 }, job: 'gatherer', traits: [] });
    run((dt) => c.civ.update(dt), 120, 0.5);
    expect(c.stockpile.count('wood')).toBeGreaterThan(0);
  });
});

describe('persistence', () => {
  const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

  it('saves mid-run (orders in flight, offers, alliances) and resumes identically', () => {
    const mk = () => { const c = makeCiv({ seed: 21 }); c.world.addNode('w', 'wood', 9, 3, 1e6); return c; };
    const a = mk();
    friendWith(a.civ, 'sylvan', 60, 50); a.civ.diplomacy.proposeAlliance('sylvan');
    friendWith(a.civ, 'windward', 40, 20);
    a.stockpile.add('wood', 300); a.stockpile.add('stone', 300); a.stockpile.add('food', 500);
    for (let i = 0; i < 3; i++) a.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 }, job: i === 0 ? 'merchant' : 'gatherer' });
    a.civ.trade.placeOrder('sylvan', { wood: 20, stone: 10 }, { herbs: 4 });
    run((dt) => a.civ.update(dt), 800, 1);
    a.civ.trade.placeOrder('windward', { wood: 20, stone: 10 }, { salt: 3 });
    run((dt) => a.civ.update(dt), 60, 1);
    const saved = clone(a.civ.serialize());
    expect(saved.version).toBe(1);
    expect(saved.trade.orders.some((o) => o.status === 'outbound' || o.status === 'returning' || o.status === 'pending')).toBe(true);
    expect(saved.diplomacy.alliances.length).toBeGreaterThan(0);

    const b = mk();
    for (const [k, v] of a.stockpile.items) b.stockpile.items.set(k, v);
    for (const [k, n] of a.world.nodes) b.world.nodes.set(k, { ...n });
    b.civ.deserialize(saved);
    expect(clone(b.civ.serialize())).toEqual(saved);

    run((dt) => a.civ.update(dt), 1500, 1);
    run((dt) => b.civ.update(dt), 1500, 1);
    expect(clone(b.civ.serialize())).toEqual(clone(a.civ.serialize()));
    expect(b.stockpile.items).toEqual(a.stockpile.items);
  });

  it('rejects unsupported versions', () => {
    const c = makeCiv();
    const s = c.civ.serialize();
    expect(() => c.civ.deserialize({ ...s, version: 99 } as CivilizationSave)).toThrow();
  });

  it('migrates a Phase 7 (v1) villager save: adds the trading skill and keeps everything else', () => {
    const f = makeDeps();
    const m = new VillagerManager(f.deps, 1);
    const v = m.spawnVillager({ position: { x: 1, y: 0, z: 2 }, job: 'gatherer', traits: ['hardy'] });
    const v2: VillagerSave = clone(m.serialize());
    v2.version = 1;
    for (const x of v2.villagers) delete (x.skills as Partial<typeof x.skills>).trading;
    const m2 = new VillagerManager(makeDeps().deps, 5);
    m2.deserialize(v2);
    const loaded = m2.get(v.id);
    expect(loaded?.skills.trading).toBe(0);
    expect(loaded?.job).toBe('gatherer');
    expect(loaded?.traits).toEqual(['hardy']);
    expect(loaded?.position).toEqual({ x: 1, y: 0, z: 2 });
  });

  it('save contributor contract is satisfied', () => {
    const c = makeCiv();
    expect(c.civ.key).toBe('civilization');
    expect(typeof c.civ.version).toBe('number');
    expect(() => JSON.stringify(c.civ.serialize())).not.toThrow();
  });
});

describe('adapters', () => {
  it('event port forwards typed events', () => {
    const seen: Array<[string, unknown]> = [];
    const port = createEventPort((t, p) => seen.push([t, p]));
    port.emit('trade:completed', { id: 'o', tribeId: 'sylvan', lost: false, value: 3 });
    expect(seen).toEqual([['trade:completed', { id: 'o', tribeId: 'sylvan', lost: false, value: 3 }]]);
  });
  it('stockpile port never over-removes', () => {
    const stock = new Map<string, number>([['wood', 3]]);
    const port = createStockpilePort({
      count: (i) => stock.get(i) ?? 0, add: (i, q) => stock.set(i, (stock.get(i) ?? 0) + q),
      remove: (i, q) => { stock.set(i, (stock.get(i) ?? 0) - q); return true; },
    });
    expect(port.remove('wood', 5)).toBe(false);
    expect(stock.get('wood')).toBe(3);
    expect(port.remove('wood', 2)).toBe(true);
  });
  it('clock port derives the hour of day from game seconds', () => {
    let t = 0;
    const clock = createClockPort(() => t, 600, 8);
    expect(clock.hourOfDay()).toBe(8);
    t = 300; expect(clock.hourOfDay()).toBe(20);
    t = 600; expect(clock.hourOfDay()).toBe(8);
  });
  it('a CivilizationSystem can be built purely from adapter-made ports', () => {
    const f = makeDeps();
    const civ = new CivilizationSystem({ ...f.deps, events: createEventPort(() => undefined), stockpile: createStockpilePort(f.stockpile) });
    civ.update(1);
    expect(civ.snapshot().tribes).toHaveLength(6);
  });
});
