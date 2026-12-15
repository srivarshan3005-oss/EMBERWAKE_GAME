import { describe, expect, it } from 'vitest';
import { PLAYER_ID, temperamentDrift, tribeNode } from '../../src/civilization';
import { events, friendWith, makeCiv } from './civ-fakes';

describe('contact and status', () => {
  it('starts unmet, and first contact sets temperament-based standing', () => {
    const { civ, log } = makeCiv();
    expect(civ.diplomacy.statusOf('sylvan')).toBe('unmet');
    expect(civ.diplomacy.contact('sylvan')).toBe(true);
    expect(civ.diplomacy.contact('sylvan')).toBe(false);
    expect(civ.diplomacy.bond('sylvan').affinity).toBe(10);
    civ.diplomacy.contact('ashenfolk');
    expect(civ.diplomacy.bond('ashenfolk').affinity).toBe(-15);
    expect(civ.diplomacy.statusOf('ashenfolk')).toBe('wary');
    expect(events(log, 'diplomacy:contact')).toHaveLength(2);
  });
  it('maps affinity to status and emits status changes', () => {
    const { civ, log } = makeCiv();
    civ.diplomacy.contact('sylvan');
    civ.diplomacy.adjust('sylvan', 20, 0);
    expect(civ.diplomacy.statusOf('sylvan')).toBe('friendly');
    expect(events(log, 'diplomacy:statusChanged').some((e) => e.to === 'friendly')).toBe(true);
  });
  it('contacts tribes automatically when the player walks close (player port)', () => {
    const { civ, playerPos } = makeCiv({ withPlayer: true });
    civ.update(0.1);
    expect(civ.diplomacy.isMet('sylvan')).toBe(false);
    const s = civ.siteOf('sylvan');
    Object.assign(playerPos, { x: s.x + 30, z: s.z });
    civ.update(0.1);
    expect(civ.diplomacy.isMet('sylvan')).toBe(true);
    expect(civ.diplomacy.isMet('rivermark')).toBe(false);
  });
});

describe('gifts', () => {
  it('removes goods, helps more for needed goods, and diminishes within a day', () => {
    const { civ, stockpile } = makeCiv();
    civ.diplomacy.contact('stoneveil');
    stockpile.add('food', 100); stockpile.add('wood', 100);
    const a0 = civ.diplomacy.bond('stoneveil').affinity;
    expect(civ.diplomacy.gift('stoneveil', { food: 10 }).ok).toBe(true); // stoneveil lacks food
    const g1 = civ.diplomacy.bond('stoneveil').affinity - a0;
    expect(stockpile.count('food')).toBe(90);
    civ.diplomacy.gift('stoneveil', { food: 10 });
    const g2 = civ.diplomacy.bond('stoneveil').affinity - a0 - g1;
    expect(g2).toBeLessThan(g1);
    civ.advanceDay();
  });
  it('rejects bad gifts', () => {
    const { civ, stockpile } = makeCiv();
    expect(civ.diplomacy.gift('sylvan', { food: 1 }).reason).toBe('unmet');
    civ.diplomacy.contact('sylvan');
    expect(civ.diplomacy.gift('sylvan', {}).reason).toBe('emptyOffer');
    expect(civ.diplomacy.gift('sylvan', { food: 5 }).reason).toBe('insufficientGoods');
    expect(stockpile.count('food')).toBe(0);
  });
});

describe('trade pacts', () => {
  it('requires standing, varies by temperament, and reports what is missing', () => {
    const { civ } = makeCiv();
    expect(civ.diplomacy.proposeTradePact('rivermark').reason).toBe('unmet');
    civ.diplomacy.contact('stoneveil');
    const refused = civ.diplomacy.proposeTradePact('stoneveil');
    expect(refused.ok).toBe(false);
    expect(refused.reason).toBe('tooLowStanding');
    expect(refused.needed).toBeGreaterThan(0);
    civ.diplomacy.contact('windward');
    expect(civ.diplomacy.proposeTradePact('windward').ok).toBe(true); // mercantile, low threshold
    expect(civ.diplomacy.proposeTradePact('windward').reason).toBe('alreadyAgreed');
  });
  it('is helped by community trust (Phase 7 reputation)', () => {
    const a = makeCiv(); a.civ.diplomacy.contact('stoneveil'); a.civ.diplomacy.adjust('stoneveil', 14, 0);
    expect(a.civ.diplomacy.proposeTradePact('stoneveil').ok).toBe(false);
    const b = makeCiv(); b.civ.diplomacy.contact('stoneveil'); b.civ.diplomacy.adjust('stoneveil', 14, 0);
    const v = b.civ.villagers.spawnVillager({ position: { x: 0, y: 0, z: 0 } });
    b.civ.villagers.relationships.adjust(PLAYER_ID, v.id, 0, 100);
    expect(b.civ.villagers.communityTrust()).toBe(100);
    expect(b.civ.diplomacy.proposeTradePact('stoneveil').ok).toBe(true);
  });
  it('can be cancelled at a diplomatic cost', () => {
    const { civ, log } = makeCiv();
    friendWith(civ, 'sylvan');
    const a = civ.diplomacy.bond('sylvan').affinity;
    expect(civ.diplomacy.cancelTradePact('sylvan')).toBe(true);
    expect(civ.diplomacy.hasPact('sylvan')).toBe(false);
    expect(civ.diplomacy.bond('sylvan').affinity).toBeLessThan(a);
    expect(events(log, 'diplomacy:pactCancelled')).toHaveLength(1);
    expect(civ.diplomacy.cancelTradePact('sylvan')).toBe(false);
  });
});

describe('alliances, rivalries and hostility', () => {
  it('needs a pact, standing and trust; and forms/breaks', () => {
    const { civ, log } = makeCiv();
    civ.diplomacy.contact('rivermark');
    expect(civ.diplomacy.proposeAlliance('rivermark').reason).toBe('needsTradePact');
    civ.diplomacy.adjust('rivermark', 10, 0);
    civ.diplomacy.proposeTradePact('rivermark');
    expect(civ.diplomacy.proposeAlliance('rivermark').reason).toBe('tooLowStanding');
    civ.diplomacy.adjust('rivermark', 40, 0);
    expect(civ.diplomacy.proposeAlliance('rivermark').reason).toBe('tooLowTrust');
    civ.diplomacy.adjust('rivermark', 0, 40);
    expect(civ.diplomacy.proposeAlliance('rivermark').ok).toBe(true);
    expect(civ.diplomacy.statusOf('rivermark')).toBe('allied');
    expect(civ.snapshot().tribes.find((t) => t.id === 'rivermark')?.allied).toBe(true);
    expect(events(log, 'diplomacy:allianceFormed')).toHaveLength(1);
    expect(civ.diplomacy.breakAlliance('rivermark')).toBe(true);
    expect(civ.diplomacy.statusOf('rivermark')).not.toBe('allied');
  });
  it('lore rivalries form on the first day, and block allying with both sides', () => {
    const { civ, log } = makeCiv();
    civ.advanceDay();
    expect(civ.diplomacy.areRivals('stoneveil', 'ashenfolk')).toBe(true);
    expect(events(log, 'diplomacy:rivalryFormed').length).toBeGreaterThan(0);
    friendWith(civ, 'stoneveil', 60, 50);
    expect(civ.diplomacy.proposeAlliance('stoneveil').ok).toBe(true);
    friendWith(civ, 'ashenfolk', 60, 50);
    expect(civ.diplomacy.proposeAlliance('ashenfolk').reason).toBe('conflictsWithAlly');
  });
  it('an ally’s rival resents the player over time', () => {
    const { civ } = makeCiv();
    civ.advanceDay();
    friendWith(civ, 'stoneveil', 60, 50); civ.diplomacy.proposeAlliance('stoneveil');
    civ.diplomacy.contact('ashenfolk');
    const before = civ.diplomacy.bond('ashenfolk').affinity;
    for (let i = 0; i < 10; i++) civ.advanceDay();
    expect(civ.diplomacy.bond('ashenfolk').affinity).toBeLessThan(before);
  });
  it('hostility cancels pacts and alliances, imposes an embargo, and recovers with hysteresis', () => {
    const { civ, log } = makeCiv();
    friendWith(civ, 'sylvan', 60, 50);
    civ.diplomacy.proposeAlliance('sylvan');
    expect(civ.diplomacy.isAlliedWithPlayer('sylvan')).toBe(true);
    civ.diplomacy.denounce('sylvan'); civ.diplomacy.denounce('sylvan');
    expect(civ.diplomacy.isAlliedWithPlayer('sylvan')).toBe(false); // standing fell below 25
    civ.diplomacy.adjust('sylvan', -60, 0);
    expect(civ.diplomacy.statusOf('sylvan')).toBe('hostile');
    expect(civ.diplomacy.hasPact('sylvan')).toBe(false);
    expect(civ.diplomacy.isEmbargoed('sylvan')).toBe(true);
    expect(civ.diplomacy.proposeTradePact('sylvan').reason).toBe('embargo');
    expect(events(log, 'diplomacy:allianceBroken').length).toBeGreaterThan(0);
    civ.diplomacy.adjust('sylvan', 25, 0); // about -12: still inside the hysteresis band
    expect(civ.diplomacy.isEmbargoed('sylvan')).toBe(true);
    civ.diplomacy.adjust('sylvan', 5, 0); // about -7: embargo lifts
    expect(civ.diplomacy.isEmbargoed('sylvan')).toBe(false);
  });
  it('denouncing a tribe upsets its allies', () => {
    const { civ } = makeCiv();
    civ.diplomacy.contact('rivermark'); civ.diplomacy.contact('windward');
    // force a tribe↔tribe alliance
    civ.villagers.relationships.adjust(tribeNode('rivermark'), tribeNode('windward'), 30, 20);
    for (let i = 0; i < 80 && !civ.diplomacy.areAllied('rivermark', 'windward'); i++) civ.advanceDay();
    expect(civ.diplomacy.areAllied('rivermark', 'windward')).toBe(true);
    const before = civ.diplomacy.bond('windward').affinity;
    civ.diplomacy.denounce('rivermark');
    expect(civ.diplomacy.bond('windward').affinity).toBeLessThan(before);
  });
  it('temperament drift is symmetric', () => {
    expect(temperamentDrift('martial', 'proud')).toBe(temperamentDrift('proud', 'martial'));
    expect(temperamentDrift('martial', 'martial')).toBeLessThan(0);
    expect(temperamentDrift('welcoming', 'mercantile')).toBeGreaterThan(0);
  });
});

describe('aid and ally support', () => {
  it('famine produces aid requests; fulfilling them builds trust; ignoring them costs it', () => {
    const { civ, stockpile, log } = makeCiv({ seed: 2 });
    civ.diplomacy.contact('stoneveil');
    for (let i = 0; i < 6 && civ.diplomacy.aidRequests().length === 0; i++) civ.advanceDay();
    const req = civ.diplomacy.aidRequests().find((r) => r.tribeId === 'stoneveil');
    expect(req).toBeDefined();
    expect(events(log, 'diplomacy:aidRequested').length).toBeGreaterThan(0);
    if (!req) return;
    expect(civ.diplomacy.fulfillAid(req.id).reason).toBe('insufficientGoods');
    stockpile.add('food', req.qty);
    const a = civ.diplomacy.bond('stoneveil');
    expect(civ.diplomacy.fulfillAid(req.id).ok).toBe(true);
    const b = civ.diplomacy.bond('stoneveil');
    expect(b.affinity).toBeGreaterThan(a.affinity); expect(b.trust).toBeGreaterThan(a.trust);
    expect(civ.diplomacy.fulfillAid(req.id).reason).toBe('unknownRequest');
    // ignoring: new request expires
    for (let i = 0; i < 8; i++) civ.advanceDay();
    const t0 = civ.diplomacy.bond('stoneveil').trust;
    for (let i = 0; i < 8; i++) civ.advanceDay();
    expect(civ.diplomacy.bond('stoneveil').trust).toBeLessThanOrEqual(t0 + 1);
  });
  it('allies share surplus goods, with a cooldown', () => {
    const { civ, stockpile } = makeCiv();
    friendWith(civ, 'rivermark', 60, 50);
    expect(civ.diplomacy.requestAllyAid('rivermark').reason).toBe('notAllied');
    civ.diplomacy.proposeAlliance('rivermark');
    civ.economy.state('rivermark').stock.clay = 200;
    const r = civ.diplomacy.requestAllyAid('rivermark');
    expect(r.ok).toBe(true);
    expect(Object.values(r.bundle ?? {}).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    expect(stockpile.count(Object.keys(r.bundle ?? {})[0] ?? 'x')).toBeGreaterThan(0);
    expect(civ.diplomacy.requestAllyAid('rivermark').reason).toBe('cooldown');
  });
  it('allied tribes slowly grow friendlier', () => {
    const { civ } = makeCiv();
    friendWith(civ, 'rivermark', 60, 50); civ.diplomacy.proposeAlliance('rivermark');
    const a = civ.diplomacy.bond('rivermark').affinity;
    for (let i = 0; i < 5; i++) civ.advanceDay();
    expect(civ.diplomacy.bond('rivermark').affinity).toBeGreaterThan(a);
  });
});

describe('diplomacy persistence', () => {
  it('round-trips state', () => {
    const { civ } = makeCiv();
    friendWith(civ, 'sylvan', 60, 50); civ.diplomacy.proposeAlliance('sylvan');
    for (let i = 0; i < 4; i++) civ.advanceDay();
    const s = JSON.parse(JSON.stringify(civ.diplomacy.serialize()));
    const other = makeCiv();
    other.civ.diplomacy.deserialize(s);
    expect(other.civ.diplomacy.serialize()).toEqual(civ.diplomacy.serialize());
    expect(other.civ.diplomacy.isAlliedWithPlayer('sylvan')).toBe(true);
  });
});
