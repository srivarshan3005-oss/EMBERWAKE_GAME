import { describe, expect, it } from 'vitest';
import { GoodsCatalog, Rng, TribeEconomy, cleanBundle, TRIBE_IDS } from '../../src/civilization';
import { makeCiv } from './civ-fakes';

describe('goods', () => {
  it('cleans bundles and validates catalog entries', () => {
    expect(cleanBundle({ a: 2.9, b: 0, c: -1, d: NaN })).toEqual({ a: 2 });
    const c = new GoodsCatalog();
    expect(c.value('wood')).toBe(2);
    expect(c.value('mystery')).toBe(1);
    expect(() => c.register({ id: 'bad', baseValue: 0, minEra: 1 })).toThrow();
    c.register({ id: 'amber', baseValue: 30, minEra: 3 });
    expect(c.has('amber')).toBe(true);
  });
});

describe('prices (supply and demand)', () => {
  it('rise when stock falls, fall when it piles up, and stay clamped', () => {
    const e = new TribeEconomy();
    const base = e.price('sylvan', 'stone');
    e.state('sylvan').stock.stone = 1;
    const scarce = e.price('sylvan', 'stone');
    e.state('sylvan').stock.stone = 300;
    const glut = e.price('sylvan', 'stone');
    expect(scarce).toBeGreaterThan(base);
    expect(glut).toBeLessThan(base);
    expect(scarce).toBeLessThanOrEqual(2 * 3 + 1e-9);
    expect(glut).toBeGreaterThanOrEqual(2 * 0.4 - 1e-9);
  });
  it('reservations reduce availability and can be released or consumed', () => {
    const e = new TribeEconomy();
    const s0 = e.available('sylvan', 'food');
    expect(e.reserve('sylvan', { food: 10 })).toBe(true);
    expect(e.available('sylvan', 'food')).toBeCloseTo(s0 - 10);
    expect(e.reserve('sylvan', { food: 1e6 })).toBe(false);
    e.release('sylvan', { food: 10 });
    expect(e.available('sylvan', 'food')).toBeCloseTo(s0);
    e.reserve('sylvan', { food: 10 });
    e.consumeReserved('sylvan', { food: 10 });
    expect(e.state('sylvan').stock.food).toBeCloseTo(s0 - 10);
    expect(e.state('sylvan').reserved.food).toBe(0);
  });
  it('reports surplus, scarcity and a market report', () => {
    const e = new TribeEconomy();
    e.state('stoneveil').stock.stone = 500;
    e.state('stoneveil').stock.wood = 0;
    expect(e.surplus('stoneveil').some(([g]) => g === 'stone')).toBe(true);
    expect(e.needs('stoneveil').some(([g]) => g === 'wood')).toBe(true);
    const lines = e.marketReport('stoneveil');
    expect(lines.find((l) => l.good === 'stone')?.status).toBe('surplus');
    expect(lines.find((l) => l.good === 'wood')?.status).toBe('scarce');
  });
});

describe('daily economy', () => {
  it('produces and consumes, and food-deficit tribes starve without trade', () => {
    const e = new TribeEconomy(); const rng = new Rng(3);
    const start = e.state('stoneveil').population;
    const events: string[] = [];
    for (let d = 0; d < 60; d++) for (const ev of e.dailyTick(rng)) events.push(`${ev.type}:${ev.tribeId}`);
    expect(e.state('stoneveil').population).toBeLessThan(start);
    expect(events).toContain('famine:stoneveil');
    expect(e.state('stoneveil').stock.stone ?? 0).toBeGreaterThan(40); // produced
  });
  it('food producers stay healthy and grow', () => {
    const e = new TribeEconomy(); const rng = new Rng(3);
    for (let d = 0; d < 40; d++) e.dailyTick(rng);
    expect(e.state('rivermark').population).toBeGreaterThanOrEqual(28);
  });
  it('tribes advance eras through development and unlock era production', () => {
    const e = new TribeEconomy(); const rng = new Rng(1);
    const era0 = e.state('rivermark').era;
    e.state('rivermark').development = 40 * era0 ** 1.4 - 0.1;
    e.recordTradeValue('rivermark', 100);
    const ev = e.dailyTick(rng);
    expect(ev.some((x) => x.type === 'eraAdvanced' && x.tribeId === 'rivermark')).toBe(true);
    expect(e.state('rivermark').era).toBe(era0 + 1);
    expect(e.productionOf('rivermark', 'tools')).toBeGreaterThan(0);
  });
  it('serialises round-trip', () => {
    const e = new TribeEconomy(); const rng = new Rng(2);
    for (let d = 0; d < 5; d++) e.dailyTick(rng);
    const e2 = new TribeEconomy(); e2.deserialize(JSON.parse(JSON.stringify(e.serialize())));
    expect(e2.serialize()).toEqual(e.serialize());
  });
});

describe('integrated tribal economy (with tribe↔tribe trade)', () => {
  it('keeps every tribe alive over 60 days and moves goods between tribes', () => {
    const c = makeCiv({ seed: 5 });
    const start = Object.fromEntries(TRIBE_IDS.map((t) => [t, c.civ.economy.state(t).population]));
    for (let d = 0; d < 60; d++) c.civ.advanceDay();
    for (const t of TRIBE_IDS) expect(c.civ.economy.state(t).population, t).toBeGreaterThanOrEqual(Math.floor((start[t] ?? 0) * 0.6));
    expect(c.civ.trade.tribeExchanges).toBeGreaterThan(0);
    expect(c.civ.economy.state('stoneveil').population).toBeGreaterThan(5);
  });
});
