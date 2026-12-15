import { describe, expect, it } from 'vitest';
import {
  ARENA_KEY, ArenaStore, BUNDLES, HEROES, HUD_PRESET_COUNT, MAP_THEMES, STONE_TUNING, StoneRevive, cardinalFor, gridCell, headingDegrees, hudCssVars,
  matchReward, sanitizeHud, type KeyValueStorage,
} from '@/arena/arenaData';

class Mem implements KeyValueStorage {
  m = new Map<string, string>();
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void { this.m.set(k, v); }
}

describe('arena data', () => {
  it('has 4 maps with unique seeds and 9 heroes with unique ids', () => {
    expect(MAP_THEMES).toHaveLength(4);
    expect(new Set(MAP_THEMES.map((m) => m.seed)).size).toBe(4);
    expect(HEROES).toHaveLength(9);
    expect(new Set(HEROES.map((h) => h.id)).size).toBe(9);
    expect(HEROES[0]?.cost).toBe(0);
    expect(BUNDLES.length).toBeGreaterThanOrEqual(6);
  });
  it('computes compass headings and grid cells', () => {
    expect(headingDegrees(0)).toBe(0);
    expect(cardinalFor(headingDegrees(-Math.PI / 2))).toBe('E');
    expect(cardinalFor(headingDegrees(Math.PI))).toBe('S');
    expect(gridCell(-999, -999, 1000)).toBe('A1');
    expect(gridCell(999, 999, 1000)).toBe('H8');
    expect(gridCell(0, 0, 1000)).toBe('E5');
  });
  it('rewards winners most and always pays something', () => {
    const win = matchReward(1, 20, 5, true);
    const last = matchReward(20, 20, 0, false);
    expect(win.gold).toBeGreaterThan(last.gold);
    expect(last.gold).toBeGreaterThan(0);
  });
  it('sanitises HUD layouts', () => {
    expect(sanitizeHud({ fireSize: 500, fireOpacity: -4, iconSize: 'x' })).toEqual({ fireSize: 80, fireOpacity: 20, iconSize: 45, iconOpacity: 90 });
    expect(hudCssVars(sanitizeHud({}))['--ar-fire-scale']).toBe('1.000');
  });
});

describe('stone to human', () => {
  it('hardens, counts down and expires', () => {
    const s = new StoneRevive();
    expect(s.petrify(10)).toBe(true);
    expect(s.petrify(10)).toBe(false);
    s.tick(0.45);
    expect(s.stoneAmount).toBeCloseTo(0.5, 2);
    s.tick(1);
    expect(s.stoneAmount).toBe(1);
    expect(s.tick(9)).toBe('expired');
    expect(s.phase).toBe('human');
  });
  it('thaws from stone back to a normal human', () => {
    const s = new StoneRevive();
    s.petrify(STONE_TUNING.baseSeconds);
    s.tick(2);
    expect(s.beginThaw(0)).toBe(true);
    expect(s.beginThaw(0)).toBe(false);
    s.tick(STONE_TUNING.thawSeconds / 2);
    expect(s.stoneAmount).toBeCloseTo(0.5, 2);
    expect(s.tick(STONE_TUNING.thawSeconds)).toBe('revived');
    expect(s.stoneAmount).toBe(0);
    expect(s.active).toBe(false);
  });
  it('cannot thaw while human, and a faster thaw never drops below 1 s', () => {
    const s = new StoneRevive();
    expect(s.beginThaw()).toBe(false);
    s.petrify(30);
    s.beginThaw(99);
    expect(s.tick(0.99)).toBeNull();
    expect(s.tick(0.02)).toBe('revived');
  });
  it('does not expire once thawing has begun', () => {
    const s = new StoneRevive();
    s.petrify(1);
    s.beginThaw(0);
    expect(s.tick(2)).toBeNull();
    expect(s.phase).toBe('thawing');
  });
});

describe('arena store', () => {
  it('starts with one free hero and bundle and persists purchases', () => {
    const mem = new Mem();
    const a = new ArenaStore(mem);
    expect(a.state.heroes).toEqual(['kairo']);
    expect(a.reviveHero('mira')).toEqual({ ok: true });
    expect(a.reviveHero('mira')).toEqual({ ok: false, reason: 'owned' });
    expect(a.selectHero('mira')).toBe(true);
    expect(a.selectHero('doran')).toBe(false);
    expect(a.buyBundle('rust_runner').ok).toBe(true);
    expect(a.equipBundle('rust_runner')).toBe(true);
    const b = new ArenaStore(mem);
    expect(b.state.heroId).toBe('mira');
    expect(b.state.bundleId).toBe('rust_runner');
    expect(b.state.gold).toBe(5000 - 1500 - 2000);
  });
  it('rejects unaffordable purchases without spending', () => {
    const a = new ArenaStore(null);
    expect(a.reviveHero('ulric')).toEqual({ ok: false, reason: 'funds' });
    expect(a.buyBundle('golden_dawn')).toEqual({ ok: false, reason: 'funds' });
    expect(a.reviveHero('nobody')).toEqual({ ok: false, reason: 'unknown' });
    expect(a.state.gold).toBe(5000);
  });
  it('survives corrupt storage and keeps HUD presets independent', () => {
    const mem = new Mem();
    mem.setItem(ARENA_KEY, '{not json');
    const a = new ArenaStore(mem);
    expect(a.state.heroId).toBe('kairo');
    a.updateHud({ fireSize: 70 });
    a.setHudPreset(1);
    expect(a.hudLayout.fireSize).toBe(45);
    a.updateHud({ iconOpacity: 40 });
    a.setHudPreset(0);
    expect(a.hudLayout.fireSize).toBe(70);
    a.resetHud();
    expect(a.hudLayout.fireSize).toBe(45);
    expect(a.state.hud).toHaveLength(HUD_PRESET_COUNT);
  });
  it('drops unknown ids and invalid selections on load', () => {
    const mem = new Mem();
    mem.setItem(ARENA_KEY, JSON.stringify({ heroes: ['ghost'], heroId: 'ghost', mapId: 'nope', teamSize: 9, gold: -5 }));
    const a = new ArenaStore(mem);
    expect(a.state.heroes).toEqual(['kairo']);
    expect(a.state.mapId).toBe('verdant_crown');
    expect(a.state.teamSize).toBe(1);
    expect(a.state.gold).toBe(5000);
  });
});
