import { describe, expect, it } from 'vitest';
import type { WorldEvent } from '../../src/civilization';
import { makeWorld, names, type World } from './world-fakes';

const ev = (t: World, kind: string) => t.w.events.activeEvents().find((e) => e.kind === kind) as WorldEvent;

describe('natural disasters change real gameplay state', () => {
  it('drought: slows vegetation, raises thirst, cuts tribal food, reveals the sunken hall, then recovery follows', () => {
    const t = makeWorld();
    const p0 = t.w.civ.economy.productionOf('sylvan', 'food');
    expect(t.w.story.isHidden('sunken_hall')).toBe(true);
    const e = t.w.events.start('drought', { region: 'verdant_expanse', severity: 2, durationDays: 4 }) as WorldEvent;
    expect(t.w.wildlife.regionStateOf('verdant_expanse')).toMatchObject({ growthMod: 0.3, thirstMod: 1.6 });
    expect(t.w.civ.economy.productionOf('sylvan', 'food')).toBeCloseTo(p0 * 0.6);
    expect(t.w.story.isHidden('sunken_hall')).toBe(false);
    expect(names(t.log, 'world:disaster')[0]).toMatchObject({ kind: 'drought' });
    for (let i = 0; i < 5; i++) t.w.advanceDay();
    expect(t.w.events.isActive('drought')).toBe(false);
    expect(t.w.events.isActive('recovery')).toBe(true);
    expect(t.w.wildlife.regionStateOf('verdant_expanse').growthMod).toBe(1);
    expect(e.id).toBeTruthy();
  });
  it('flood: tribes lose stock, routes get dangerous, and a settlement flood hits the stockpile and villagers', () => {
    const t = makeWorld();
    t.w.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    t.w.civ.villagers.spawnVillager({ position: { x: 1, y: 0, z: 0 } });
    t.stockpile.add('food', 100); t.stockpile.add('wood', 100);
    const food0 = t.w.civ.economy.state('rivermark').stock.food ?? 0;
    const safe0 = t.w.civ.trade.effectiveSafety('rivermark');
    t.w.events.start('flood', { region: 'silverflow_basin', severity: 2 });
    expect(t.w.civ.economy.state('rivermark').stock.food).toBeLessThan(food0);
    expect(t.w.civ.trade.effectiveSafety('rivermark')).toBeLessThan(safe0);
    const social = t.w.civ.villagers.list().map((v) => v.needs.social);
    t.w.events.start('flood', { region: 'sunken_plains', severity: 2 });
    expect(t.stockpile.count('food')).toBeLessThan(100);
    expect(t.w.civ.villagers.list().map((v) => v.needs.social).some((s, i) => s < (social[i] ?? 0))).toBe(true);
  });
  it('wildfire: kills animals, scorches vegetation, burns tribal wood, endangers routes', () => {
    const t = makeWorld({ seed: 3 });
    const wood0 = t.w.civ.economy.state('sylvan').stock.wood ?? 0;
    const n0 = t.w.wildlife.count(undefined, 'verdant_expanse');
    const v0 = t.w.wildlife.regionStateOf('verdant_expanse').vegetation;
    const e = t.w.events.start('wildfire', { region: 'verdant_expanse', severity: 3 }) as WorldEvent;
    expect(t.w.wildlife.count(undefined, 'verdant_expanse')).toBeLessThan(n0);
    expect(Number(e.data.animalsLost)).toBeGreaterThan(0);
    expect(t.w.wildlife.regionStateOf('verdant_expanse').vegetation).toBeLessThan(v0);
    expect(t.w.civ.economy.state('sylvan').stock.wood).toBeLessThan(wood0);
    expect(t.w.environment().weather).toBe('smoke');
  });
  it('storm: slows caravans and work, raises need decay, and restores everything when it passes', () => {
    const t = makeWorld();
    t.w.events.start('storm', { severity: 2 });
    expect(t.w.civ.trade.speedFactor).toBeLessThan(1);
    expect(t.w.civ.villagers.environment.workSpeed).toBeLessThan(1);
    expect(t.w.civ.villagers.environment.needDecay.rest).toBeGreaterThan(1);
    expect(t.w.civ.trade.effectiveSafety('sylvan')).toBeLessThan(0.9);
    expect(t.w.environment().weather).toBe('storm');
    for (let i = 0; i < 3; i++) t.w.advanceDay();
    expect(t.w.civ.trade.speedFactor).toBe(1);
    expect(t.w.civ.villagers.environment.workSpeed).toBe(1);
    expect(t.w.environment().weather).toBe('clear');
  });
  it('storms slow real work: gathering takes longer', () => {
    const run = (storm: boolean) => {
      const t = makeWorld(); t.world.addNode('t', 'wood', 6, 0, 1e5);
      t.w.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 }, job: 'gatherer', traits: [] });
      if (storm) t.w.events.start('storm', { severity: 1, durationDays: 99 });
      for (let i = 0; i < 100; i++) t.w.civ.villagers.update(1);
      return t.stockpile.count('wood');
    };
    expect(run(true)).toBeLessThan(run(false));
  });
  it('disease: tribal outbreaks cost people; settlement outbreaks hurt villagers, are treatable, and healers have work', () => {
    const t = makeWorld({ seed: 2 });
    const pop0 = t.w.civ.economy.state('greenhollow').population;
    t.w.events.start('disease', { tribeId: 'greenhollow', severity: 3, durationDays: 6 });
    expect(t.w.civ.economy.state('greenhollow').population).toBeLessThan(pop0);
    for (let i = 0; i < 5; i++) t.w.advanceDay();
    expect(t.w.civ.economy.state('greenhollow').population).toBeLessThan(pop0 - 1);
    const s = makeWorld({ seed: 2 });
    for (let i = 0; i < 6; i++) s.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 }, traits: [] });
    const e = s.w.events.start('disease', { region: 'sunken_plains', severity: 2, durationDays: 10 }) as WorldEvent;
    expect(e.data.settlement).toBe(true);
    for (let i = 0; i < 4; i++) s.w.advanceDay();
    expect(Math.min(...s.w.civ.villagers.list().map((v) => v.needs.health))).toBeLessThan(90);
    (s.w.civ.villagers.list()[0] as { needs: { health: number } }).needs.health = 30;
    s.w.civ.villagers.update(11);
    expect(s.w.civ.villagers.list().some((v) => v.job === 'healer')).toBe(true);
    expect(s.w.treatOutbreak(e.id, 1).reason).toBe('insufficientGoods');
    s.stockpile.add('herbs', 8);
    const end0 = ev(s, 'disease').endDay;
    expect(s.w.treatOutbreak(e.id, 2)).toMatchObject({ ok: true, used: 2 });
    expect(ev(s, 'disease').endDay).toBeLessThan(end0);
    expect(s.stockpile.count('herbs')).toBe(4);
  });
  it('disease spreads to the settlement through trade with an infected partner', () => {
    const t = makeWorld({ seed: 2 });
    t.w.civ.diplomacy.contact('sylvan'); t.w.civ.diplomacy.adjust('sylvan', 40, 20); t.w.civ.diplomacy.proposeTradePact('sylvan');
    t.w.events.start('disease', { tribeId: 'sylvan', severity: 3, durationDays: 40 });
    let infected = false;
    for (let d = 0; d < 40 && !infected; d++) { t.w.civ.trade.completed += 1; t.w.advanceDay(); infected = t.w.events.isActive('disease', (e) => e.data.settlement === true); }
    expect(infected).toBe(true);
  });
});

describe('opportunities, emergencies and phenomena', () => {
  it('migration brings game; discovery can be claimed once and expires', () => {
    const t = makeWorld({ seed: 5 });
    const n0 = t.w.wildlife.list().length;
    const m = t.w.events.start('migration', { region: 'sunken_plains', severity: 2 }) as WorldEvent;
    expect(t.w.wildlife.list().length).toBe(n0 + Number(m.data.count));
    const d = t.w.events.start('discovery', { region: 'forgotten_reach', severity: 2 }) as WorldEvent;
    const id = String(d.data.discovery);
    expect(names(t.log, 'world:discovery').some((x) => x.id === id)).toBe(true);
    const got: Record<string, number> = {};
    expect(t.w.claimDiscovery(id, (i, q) => { got[i] = q; })).not.toBeNull();
    expect(Object.keys(got).length).toBeGreaterThan(0);
    expect(t.w.claimDiscovery(id)).toBeNull();
    const d2 = t.w.events.start('discovery', { severity: 1, durationDays: 2 }) as WorldEvent;
    for (let i = 0; i < 3; i++) t.w.advanceDay();
    expect(t.w.events.discoveryList().some((x) => x.id === String(d2.data.discovery))).toBe(false);
  });
  it('tribal emergencies need a known tribe, cut its food, and raise an aid request', () => {
    const t = makeWorld();
    expect(t.w.events.start('tribal_emergency')).toBeNull();
    t.w.civ.diplomacy.contact('windward');
    const p0 = t.w.civ.economy.productionOf('windward', 'food');
    const e = t.w.events.start('tribal_emergency', { severity: 2 }) as WorldEvent;
    expect(e.tribeId).toBe('windward');
    expect(t.w.civ.economy.productionOf('windward', 'food')).toBeCloseTo(p0 * 0.5);
    expect(t.w.civ.diplomacy.aidRequests().some((r) => r.tribeId === 'windward')).toBe(true);
  });
  it('famine is reactive: it starts when a tribe starves and ends with a recovery boom', () => {
    const t = makeWorld();
    t.w.civ.diplomacy.contact('stoneveil');
    t.w.civ.economy.state('stoneveil').famineDays = 3;
    t.w.events.dailyTick(1, 'spring', false);
    expect(t.w.events.isActive('famine', (e) => e.tribeId === 'stoneveil')).toBe(true);
    t.w.civ.economy.state('stoneveil').famineDays = 0;
    t.w.events.dailyTick(2, 'spring', false);
    expect(t.w.events.isActive('famine')).toBe(false);
    expect(t.w.events.isActive('recovery', (e) => e.tribeId === 'stoneveil')).toBe(true);
  });
  it('emberfall unlocks lore and brings back silver stags; the glass tide boosts the coast', () => {
    const t = makeWorld({ seed: 6 });
    for (const a of t.w.wildlife.list().filter((x) => x.species === 'silver_stag')) t.w.wildlife.attack(a.id, 1e6);
    expect(t.w.wildlife.count('silver_stag')).toBe(0);
    t.w.events.start('phenomenon', { region: 'forgotten_reach' });
    expect(t.w.story.hasLore('emberfall_lore')).toBe(true);
    expect(t.w.wildlife.count('silver_stag')).toBe(2);
    const p0 = t.w.civ.economy.productionOf('windward', 'food');
    t.w.events.start('phenomenon', { region: 'endless_coast' });
    expect(t.w.story.hasLore('glass_tide_lore')).toBe(true);
    expect(t.w.civ.economy.productionOf('windward', 'food')).toBeCloseTo(p0 * 1.3);
    expect(t.w.wildlife.regionStateOf('endless_coast').aquaticFood).toBeCloseTo(1.5);
  });
  it('seasonal festivals fire on season start, lift spirits and warm friendly tribes', () => {
    const t = makeWorld();
    for (let i = 0; i < 4; i++) t.w.civ.villagers.spawnVillager({ position: { x: i, y: 0, z: 0 } });
    for (const v of t.w.civ.villagers.list()) v.needs.social = 20;
    t.w.civ.diplomacy.contact('sylvan'); t.w.civ.diplomacy.adjust('sylvan', 30, 0);
    const a0 = t.w.civ.diplomacy.bond('sylvan').affinity;
    for (let i = 0; i < 12; i++) t.w.advanceDay(); // day 10 = summer start; its effects run from day 11
    expect(t.w.events.isActive('festival')).toBe(true);
    expect(t.w.events.activeEvents().find((e) => e.kind === 'festival')?.name).toBe('Highsun Fair');
    expect(t.w.civ.villagers.list().every((v) => v.needs.social > 20)).toBe(true);
    expect(t.w.civ.diplomacy.bond('sylvan').affinity).toBeGreaterThan(a0);
    expect(names(t.log, 'world:seasonStarted').map((s) => s.season)).toContain('summer');
  });
  it('milestones are recorded once', () => {
    const t = makeWorld();
    expect(t.w.events.milestone('x', 'First')).toBe(true);
    expect(t.w.events.milestone('x', 'First')).toBe(false);
    expect(names(t.log, 'world:milestone')).toHaveLength(1);
    expect(t.w.chronicle().some((h) => h.kind === 'milestone')).toBe(true);
  });
});

describe('environment read model (contract for Claude 1 and Claude 2)', () => {
  it('reports season, weather, yield multipliers and danger', () => {
    const t = makeWorld();
    const base = t.w.environment();
    expect(base).toMatchObject({ weather: 'clear', season: 'spring' });
    t.w.events.start('drought', { region: 'sunken_plains', severity: 2 });
    const dry = t.w.environment();
    expect(dry.weather).toBe('drought');
    expect(dry.farmYield).toBeLessThan(base.farmYield);
    expect(dry.activeEvents[0]?.kind).toBe('drought');
    t.w.events.start('storm', { severity: 3 });
    expect(t.w.environment().travelDanger).toBeGreaterThan(0);
  });
});

describe('scheduler', () => {
  it('produces a believable mix of events over 12 years, deterministically, with a concurrency cap', () => {
    const run = (seed: number) => {
      const t = makeWorld({ seed, randomEvents: true });
      const started: string[] = []; let maxBusy = 0;
      for (let d = 0; d < 480; d++) { t.w.advanceDay(); maxBusy = Math.max(maxBusy, t.w.events.activeEvents().filter((e) => ['drought', 'flood', 'wildfire', 'storm'].includes(e.kind)).length); }
      for (const [type, p] of t.log) if (type === 'world:eventStarted') started.push(String((p as { kind: string }).kind));
      return { started, maxBusy, t };
    };
    const a = run(11), b = run(11);
    expect(a.started).toEqual(b.started);
    const kinds = new Set(a.started);
    for (const k of ['drought', 'storm', 'festival', 'migration', 'discovery']) expect(kinds.has(k), k).toBe(true);
    expect(a.started.filter((k) => k === 'festival').length).toBe(48);
    expect(a.maxBusy).toBeLessThanOrEqual(3);
    expect(a.started.length).toBeLessThan(400);
    expect(Number.isFinite(a.t.w.civ.economy.state('rivermark').population)).toBe(true);
  });
});

describe('event persistence', () => {
  it('re-applies continuous effects after load', () => {
    const a = makeWorld({ seed: 9 });
    a.w.events.start('drought', { region: 'verdant_expanse', severity: 3, durationDays: 20 });
    a.w.events.start('storm', { severity: 2, durationDays: 20 });
    a.w.events.start('discovery', { region: 'sunken_plains' });
    const saved = JSON.parse(JSON.stringify(a.w.serialize()));
    const b = makeWorld({ seed: 123 });
    b.w.deserialize(saved);
    expect(b.w.wildlife.regionStateOf('verdant_expanse').growthMod).toBe(0.3);
    expect(b.w.civ.trade.speedFactor).toBeLessThan(1);
    expect(b.w.civ.villagers.environment.workSpeed).toBeLessThan(1);
    expect(b.w.civ.economy.productionOf('sylvan', 'food')).toBeCloseTo(a.w.civ.economy.productionOf('sylvan', 'food'));
    expect(b.w.events.discoveryList()).toHaveLength(1);
    expect(b.w.events.activeEvents().map((e) => e.kind).sort()).toEqual(a.w.events.activeEvents().map((e) => e.kind).sort());
  });
});
