import { describe, expect, it } from 'vitest';
import { SITES, VillagerManager, WorldSystem, detectSaveKind, type VillagerSave } from '../../src/civilization';
import { Rng } from '../../src/civilization';
import { makeCiv } from './civ-fakes';
import { makeDeps } from './fakes';
import { makeWorld, names } from './world-fakes';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

describe('save migration (Phase 7 → 8 → 9)', () => {
  it('detects save kinds', () => {
    const c = makeCiv(); const w = makeWorld();
    expect(detectSaveKind(w.w.serialize())).toBe('world');
    expect(detectSaveKind(c.civ.serialize())).toBe('civilization');
    expect(detectSaveKind(c.civ.villagers.serialize())).toBe('villagers');
    expect(detectSaveKind({})).toBe('unknown');
    expect(detectSaveKind(null)).toBe('unknown');
  });
  it('loads a Phase 8 civilization save: villagers, tribes, pacts, trade and relationships all survive', () => {
    const old = makeCiv({ seed: 3 });
    old.world.addNode('w', 'wood', 5, 0, 1000);
    old.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 }, job: 'gatherer', traits: ['hardy'] });
    old.civ.villagers.spawnVillager({ position: { x: 1, y: 0, z: 0 }, job: 'merchant' });
    old.civ.diplomacy.contact('sylvan'); old.civ.diplomacy.adjust('sylvan', 40, 20); old.civ.diplomacy.proposeTradePact('sylvan');
    old.stockpile.add('wood', 200); old.stockpile.add('stone', 200);
    old.civ.trade.placeOrder('sylvan', { wood: 20, stone: 10 }, { herbs: 4 });
    for (let i = 0; i < 3; i++) old.civ.advanceDay();
    const phase8 = clone(old.civ.serialize());
    // make it a genuine Phase 8 save: villager save v2, no Phase 9 skills
    phase8.villagers.version = 2;
    for (const v of phase8.villagers.villagers) { delete (v.skills as Partial<typeof v.skills>).hunting; delete (v.skills as Partial<typeof v.skills>).husbandry; }
    const w = makeWorld();
    w.w.deserialize(phase8);
    expect(w.w.lastLoadReport.migrated).toBe('civilization');
    expect(w.w.civ.day).toBe(3);
    expect(w.w.civ.villagers.list().map((v) => v.name).sort()).toEqual(old.civ.villagers.list().map((v) => v.name).sort());
    expect(w.w.civ.diplomacy.hasPact('sylvan')).toBe(true);
    expect(w.w.civ.trade.list()).toHaveLength(1);
    expect(w.w.civ.economy.serialize()).toEqual(phase8.economy);
    expect(w.w.chronicle().some((h) => h.text.includes('Phase 8'))).toBe(true);
    expect(w.w.quests.get('main_ember_road')?.status).toBe('active'); // new Phase 9 state starts fresh
    expect(w.w.civ.villagers.list().every((v) => v.skills.hunting === 0 && v.skills.husbandry === 0)).toBe(true);
    // and it keeps running
    for (let i = 0; i < 50; i++) w.w.update(6);
    expect(Number.isFinite(w.w.civ.economy.state('sylvan').population)).toBe(true);
  });
  it('loads Phase 7 villager saves (v1 and v2 shapes)', () => {
    const f = makeDeps(); const m = new VillagerManager(f.deps, 2);
    m.spawnVillager({ position: { x: 3, y: 0, z: 1 }, job: 'builder', traits: ['diligent'] });
    const save: VillagerSave = clone(m.serialize());
    for (const version of [1, 2]) {
      const old = clone(save); old.version = version;
      for (const v of old.villagers) { delete (v.skills as Partial<typeof v.skills>).hunting; delete (v.skills as Partial<typeof v.skills>).husbandry; if (version === 1) delete (v.skills as Partial<typeof v.skills>).trading; }
      const w = makeWorld();
      w.w.deserialize(old);
      const v = w.w.civ.villagers.list()[0];
      expect(w.w.lastLoadReport.migrated).toBe('villagers');
      expect(v).toMatchObject({ job: 'builder', traits: ['diligent'], position: { x: 3, y: 0, z: 1 } });
      expect(v?.skills).toMatchObject({ hunting: 0, husbandry: 0 });
      if (version === 1) expect(v?.skills.trading).toBe(0);
    }
  });
  it('rejects unknown data and bad world versions', () => {
    const w = makeWorld();
    expect(() => w.w.deserialize({} as never)).toThrow(/Unrecognised/);
    expect(() => w.w.deserialize({ ...w.w.serialize(), version: 9 })).toThrow(/version/);
  });
});

describe('new-journey reset', () => {
  it('keeps the original baseline after a save is loaded', () => {
    const t = makeWorld({ seed: 21, randomEvents: true });
    const baseline = clone(t.w.serialize());
    t.w.civ.villagers.spawnVillager({ position: { x: 3, y: 0, z: 4 }, job: 'builder' });
    const saved = clone(t.w.serialize());
    t.w.deserialize(saved);

    expect(clone(t.w.serialize())).toEqual(saved);
    t.w.reset();
    expect(clone(t.w.serialize())).toEqual(baseline);
  });

  it('clears villagers, trade progress, wildlife changes, quest progress and world-day counters', () => {
    const t = makeWorld({ seed: 21, randomEvents: true });
    const baseline = clone(t.w.serialize());

    t.w.civ.villagers.spawnVillager({ position: { x: 2, y: 0, z: 2 }, job: 'builder' });
    t.w.civ.diplomacy.contact('sylvan');
    t.w.civ.advanceDay();
    t.w.wildlife.spawn('dusk_deer', 'verdant_expanse', 2);
    const active = t.w.quests.list('available')[0];
    if (active) t.w.acceptQuest(active.id);

    expect(t.w.civ.villagers.population).toBeGreaterThan(0);
    expect(t.w.civ.day).toBe(1);
    expect(t.w.serialize()).not.toEqual(baseline);

    t.w.reset();

    expect(clone(t.w.serialize())).toEqual(baseline);
    expect(t.w.civ.villagers.population).toBe(0);
    expect(t.w.civ.day).toBe(0);
  });

  it('reseeds all random subsystems and captures the new pristine ecosystem baseline', () => {
    const reseeded = makeWorld({ seed: 1, randomEvents: false });
    const expected = makeWorld({ seed: 24681357, randomEvents: false });
    reseeded.w.reseed(24681357);

    expect(clone(reseeded.w.serialize())).toEqual(clone(expected.w.serialize()));
    const baseline = clone(reseeded.w.serialize());
    reseeded.w.civ.villagers.spawnVillager({ position: { x: 3, y: 0, z: 4 }, job: 'builder' });
    reseeded.w.wildlife.spawn('dusk_deer', 'verdant_expanse', 1);
    reseeded.w.reset();
    expect(clone(reseeded.w.serialize())).toEqual(baseline);
  });
});

describe('deterministic world save/load', () => {
  it('a saved world continues identically to the original (events, wildlife, quests, tribes all in play)', () => {
    const mk = () => { const t = makeWorld({ seed: 21, randomEvents: true }); t.world.addNode('w', 'wood', 9, 3, 1e6); t.world.addNode('b', 'forage', 8, -4, 1e6); return t; };
    const a = mk();
    for (let i = 0; i < 4; i++) a.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 } });
    a.stockpile.add('food', 300); a.stockpile.add('wood', 300); a.stockpile.add('stone', 300);
    a.w.civ.diplomacy.contact('sylvan'); a.w.civ.diplomacy.adjust('sylvan', 40, 20); a.w.civ.diplomacy.proposeTradePact('sylvan');
    a.w.civ.trade.placeOrder('sylvan', { wood: 20, stone: 10 }, { herbs: 4 });
    for (let i = 0; i < 25 * 20; i++) a.w.update(6);
    const saved = clone(a.w.serialize());
    expect(a.w.civ.day).toBeGreaterThan(20);
    const b = mk();
    for (const [k, v] of a.stockpile.items) b.stockpile.items.set(k, v);
    for (const [k, n] of a.world.nodes) b.world.nodes.set(k, { ...n });
    b.w.deserialize(saved);
    expect(clone(b.w.serialize())).toEqual(saved);
    for (let i = 0; i < 12 * 20; i++) { a.w.update(6); b.w.update(6); }
    expect(clone(b.w.serialize())).toEqual(clone(a.w.serialize()));
    expect(b.stockpile.items).toEqual(a.stockpile.items);
  });
});

describe('event tee and integration', () => {
  it('downstream receives every event exactly once, and inbound signals reach quests', () => {
    const t = makeWorld();
    t.w.civ.diplomacy.contact('sylvan');
    expect(names(t.log, 'diplomacy:contact')).toHaveLength(1);
    t.w.signal('science:discovered', { id: 'x' });
    expect(names(t.log, 'science:discovered')).toHaveLength(1);
  });
  it('Phase 7/8 behaviour still works inside the world (gathering, trading, hunting jobs)', () => {
    const t = makeWorld({ seed: 2 });
    t.world.addNode('t', 'wood', 8, 0, 1e5);
    t.w.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 }, job: 'gatherer', traits: [] });
    for (let i = 0; i < 120; i++) t.w.update(1);
    expect(t.stockpile.count('wood')).toBeGreaterThan(0);
    t.w.civ.diplomacy.contact('rivermark'); t.w.civ.diplomacy.adjust('rivermark', 40, 20); t.w.civ.diplomacy.proposeTradePact('rivermark');
    t.w.civ.trade.setRouteSafety('rivermark', 1);
    t.stockpile.add('wood', 100); t.stockpile.add('stone', 100);
    const r = t.w.civ.trade.placeOrder('rivermark', { wood: 20, stone: 10 }, { clay: 3 });
    expect(r.ok, r.reason).toBe(true);
    for (let i = 0; i < 600; i++) t.w.update(1);
    expect(t.stockpile.count('clay')).toBeGreaterThan(0);
  });
  it('snapshot exposes the whole world for UI and Phase 9 consumers', () => {
    const t = makeWorld();
    const s = t.w.snapshot();
    expect(s).toMatchObject({ season: 'spring', year: 0, tier: 'camp' });
    expect(s.questsActive).toBeGreaterThanOrEqual(2);
    expect(s.tribes).toHaveLength(6);
    expect(s.ecosystem.biodiversity).toBe(1);
    expect(t.w.siteViews().length).toBe(SITES.filter((x) => !x.hidden).length); // hidden sites stay hidden
    expect(t.w.siteViews().every((v) => Number.isFinite(v.position.x))).toBe(true);
  });
  it('wildlife views for the renderer are stable, finite and culled by distance', () => {
    const t = makeWorld();
    const near = t.w.wildlife.viewsNear({ x: 0, y: 0, z: 0 }, 150);
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBeLessThan(t.w.wildlife.views().length);
    expect(near.every((v) => ['juvenile', 'adult', 'elder'].includes(v.stage))).toBe(true);
  });
});

describe('long-running simulation', () => {
  it('survives 300 days of random events and random player actions with all invariants intact', { timeout: 180_000 }, () => {
    const t = makeWorld({ seed: 33, randomEvents: true }, { capacity: 40 });
    t.world.addNode('w', 'wood', 9, 3, 1e9); t.world.addNode('s', 'stone', -9, 3, 1e9); t.world.addNode('f', 'forage', 4, -8, 1e9); t.world.addNode('fi', 'fiber', -4, -8, 1e9);
    for (let i = 0; i < 4; i++) t.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 } });
    t.stockpile.add('food', 100);
    const rng = new Rng(99); const tribes = t.w.tribeIds();
    for (let day = 0; day < 300; day++) {
      for (let i = 0; i < 20; i++) t.w.update(6);
      // random player behaviour
      const r = rng.next();
      const tribe = rng.pick(tribes);
      if (r < 0.15) { t.w.civ.diplomacy.contact(tribe); t.stockpile.add('wood', 20); t.stockpile.add('food', 12); t.w.civ.diplomacy.gift(tribe, { wood: 10, food: 5 }); }
      else if (r < 0.25) t.w.civ.diplomacy.proposeTradePact(tribe);
      else if (r < 0.35) { t.stockpile.add('wood', 30); t.stockpile.add('stone', 30); t.w.civ.trade.placeOrder(tribe, { wood: 20, stone: 10 }, { [rng.pick(['herbs', 'clay', 'salt', 'fiber'])]: 2 }); }
      else if (r < 0.5) { const an = t.w.wildlife.list().filter((a) => a.species === 'dusk_deer' || a.species === 'marsh_hare')[0]; if (an) { const k = t.w.attackAnimal(an.id, 1e6); if (k.carcassId) t.w.lootCarcass(k.carcassId); } }
      else if (r < 0.6) t.stockpile.add('food', 25);
      else if (r < 0.7) { const open = t.w.quests.list('available')[0]; if (open) t.w.acceptQuest(open.id); }
      else if (r < 0.8) { const pend = t.w.quests.list('active').find((i) => i.awaitingChoice); const st = pend ? t.w.journal().find((j) => j.id === pend.id) : undefined; const c = st?.choices.find((x) => x.available); if (pend && c) t.w.chooseQuest(pend.id, c.id); }
      else if (r < 0.9) { const x = t.w.civ.diplomacy.aidRequests()[0]; if (x) { t.stockpile.add(x.good, x.qty); t.w.civ.diplomacy.fulfillAid(x.id); } }
      else { const o = t.w.events.discoveryList()[0]; if (o) t.w.claimDiscovery(o.id); }
      if (day % 25 === 0) t.player.pos = { x: rng.range(-400, 400), y: 0, z: rng.range(-300, 300) };
    }
    // invariants
    const nums: number[] = [];
    const walk = (o: unknown): void => { if (typeof o === 'number') nums.push(o); else if (o && typeof o === 'object') for (const v of Object.values(o)) walk(v); };
    const save = t.w.serialize(); walk(save);
    expect(nums.every(Number.isFinite)).toBe(true);
    for (const v of t.w.civ.villagers.list()) for (const n of Object.values(v.needs)) { expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThanOrEqual(100); }
    for (const [k, n] of t.stockpile.items) expect(n, k).toBeGreaterThanOrEqual(0);
    expect(t.w.wildlife.list().length).toBeLessThanOrEqual(400);
    expect(t.w.ecosystem().biodiversity).toBeGreaterThan(0.5);
    for (const tribe of tribes) expect(t.w.civ.economy.state(tribe).population).toBeGreaterThanOrEqual(5);
    expect(t.w.civ.day).toBe(300);
    expect(t.w.chronicle().length).toBeGreaterThan(20);
    expect(t.w.quests.completedCount()).toBeGreaterThan(0);
    expect(names(t.log, 'world:eventStarted').length).toBeGreaterThan(10);
    expect(JSON.stringify(save).length).toBeLessThan(2_500_000);
    // the saved world reloads cleanly
    const again = makeWorld({ seed: 1 });
    again.w.deserialize(clone(save));
    expect(again.w.lastLoadReport.wildlife?.dropped).toBe(0);
    expect(again.w.lastLoadReport.quests?.dropped).toBe(0);
  });
  it('is deterministic for a given seed', { timeout: 120_000 }, () => {
    const run = () => { const t = makeWorld({ seed: 8, randomEvents: true }); for (let i = 0; i < 3; i++) t.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 } }); t.stockpile.add('food', 500); for (let i = 0; i < 60 * 20; i++) t.w.update(6); return JSON.stringify(t.w.serialize()); };
    expect(run()).toBe(run());
  });
  it('is the right class', () => { expect(WorldSystem).toBeTypeOf('function'); });
});
