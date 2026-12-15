import { describe, expect, it } from 'vitest';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

function farm(biome: 'verdant_expanse' | 'silverflow_basin' = 'verdant_expanse') {
  const t = makeGame(1, 60);
  t.world.biome = biome;
  unlockTechs(t.g, ['agriculture']);
  const plot = buildNow(t.g, 'farm_plot', 200, 0);
  t.player.moveTo(201, 0);
  t.g.inventory.add('millet_seed', 5);
  t.g.inventory.add('water_skin', 1);
  return { ...t, plot };
}

/** Runs until ripe (auto-watering by hand like a diligent player); returns seconds taken or -1. */
function growToRipe(t: ReturnType<typeof farm>, limit = 4000): number {
  for (let s = 0; s < limit; s += 5) {
    const p = t.g.farming.getPlotState(t.plot);
    if (p && p.moisture < 0.3) {
      t.g.inventory.refillContainers();
      t.g.farming.waterWithSkin(t.plot, t.g.inventory);
    }
    t.g.farming.update(5);
    if (t.g.farming.getStage(t.plot) === 'ripe') return s + 5;
  }
  return -1;
}

describe('FarmingSystem', () => {
  it('crops are gated behind agriculture and plots need a finished farm_plot', () => {
    const { g } = makeGame();
    expect(g.science.isCropUnlocked('millet')).toBe(false);
    expect(g.farming.plant('nope', 'millet', g.inventory)).toEqual({ ok: false, reason: 'unknown_plot' });
    unlockTechs(g, ['agriculture']);
    expect(g.science.isCropUnlocked('millet')).toBe(true);
    g.inventory.add('wood', 2);
    g.inventory.add('plant_fiber', 2);
    const site = g.construction.place('farm_plot', 300, 0, 0, g.inventory);
    if (!site.ok) throw new Error(site.reason);
    expect(g.farming.plant(site.structure.id, 'millet', g.inventory)).toEqual({ ok: false, reason: 'plot_not_ready' });
  });

  it('plant -> water -> grow -> harvest gives produce plus seed back and drains fertility', () => {
    const t = farm();
    expect(t.g.farming.plant(t.plot, 'millet', t.g.inventory)).toEqual({ ok: true });
    expect(t.g.inventory.count('millet_seed')).toBe(4);
    expect(t.g.farming.plant(t.plot, 'millet', t.g.inventory)).toEqual({ ok: false, reason: 'plot_occupied' });
    expect(t.g.farming.harvest(t.plot, t.g.inventory)).toEqual({ ok: false, reason: 'not_ripe' });
    const secs = growToRipe(t);
    expect(secs).toBeGreaterThan(1000);
    expect(secs).toBeLessThan(2000);
    const fert = t.g.farming.getPlotState(t.plot)?.fertility ?? 0;
    const r = t.g.farming.harvest(t.plot, t.g.inventory);
    expect(r.ok).toBe(true);
    expect(t.g.inventory.count('millet')).toBeGreaterThanOrEqual(4);
    expect(t.g.inventory.count('millet')).toBeLessThanOrEqual(6);
    expect(t.g.inventory.count('millet_seed')).toBeGreaterThanOrEqual(5);
    expect(t.g.farming.getPlotState(t.plot)?.fertility).toBeCloseTo(fert - 0.25, 5);
    expect(t.g.farming.getStage(t.plot)).toBe('empty');
    expect(t.bus.count('crop:harvested')).toBe(1);
    expect(t.g.stats.cropsHarvested).toBe(1);
  });

  it('unwatered crops do not grow and wither after 10 dry minutes; clearing frees the plot', () => {
    const t = farm();
    t.g.farming.plant(t.plot, 'millet', t.g.inventory);
    for (let i = 0; i < 130; i++) t.g.farming.update(5);
    expect(t.g.farming.getPlotState(t.plot)?.growth).toBe(0);
    expect(t.g.farming.getStage(t.plot)).toBe('withered');
    expect(t.bus.count('crop:withered')).toBe(1);
    expect(t.g.farming.harvest(t.plot, t.g.inventory)).toEqual({ ok: false, reason: 'not_ripe' });
    expect(t.g.farming.clearWithered(t.plot)).toEqual({ ok: true });
    expect(t.g.farming.clearWithered(t.plot)).toEqual({ ok: false, reason: 'not_withered' });
    expect(t.g.farming.plant(t.plot, 'millet', t.g.inventory).ok).toBe(true);
  });

  it('rain waters crops for free', () => {
    const t = farm();
    t.g.farming.plant(t.plot, 'millet', t.g.inventory);
    t.env.raining = true;
    t.g.farming.update(60);
    expect(t.g.farming.getPlotState(t.plot)?.moisture).toBeCloseTo(0.6, 5);
    expect(t.g.farming.getPlotState(t.plot)?.growth).toBeGreaterThan(0);
  });

  it('water skins run out of charges and need refilling at fresh water or a well', () => {
    const t = farm();
    for (let i = 0; i < 5; i++) expect(t.g.farming.waterWithSkin(t.plot, t.g.inventory)).toEqual({ ok: true });
    expect(t.g.farming.waterWithSkin(t.plot, t.g.inventory)).toEqual({ ok: false, reason: 'no_water' });
    expect(t.g.refillWaterSkin()).toEqual({ ok: false, reason: 'no_fresh_water' });
    t.world.water = () => 'fresh';
    expect(t.g.refillWaterSkin()).toEqual({ ok: true });
    expect(t.g.refillWaterSkin()).toEqual({ ok: false, reason: 'nothing_to_refill' });
  });

  it('good-soil biomes grow crops faster than poor ones', () => {
    const planted = (b: 'verdant_expanse' | 'silverflow_basin') => {
      const t = farm(b);
      t.g.farming.plant(t.plot, 'millet', t.g.inventory);
      return t;
    };
    const fast = growToRipe(planted('silverflow_basin'));
    const slow = growToRipe(planted('verdant_expanse'));
    expect(fast).toBeGreaterThan(0);
    expect(fast).toBeLessThan(slow);
  });

  it('compost restores fertility, which speeds growth', () => {
    const a = farm();
    const b = farm();
    for (const t of [a, b]) {
      t.g.farming.plant(t.plot, 'millet', t.g.inventory);
      const s = t.g.farming.getPlotState(t.plot);
      if (s) (s as { fertility: number }).fertility = 0.2; // TEST CHEAT: degraded soil
    }
    b.g.inventory.add('compost', 1);
    expect(b.g.farming.fertilize(b.plot, b.g.inventory)).toEqual({ ok: true });
    expect(a.g.farming.fertilize(a.plot, a.g.inventory)).toEqual({ ok: false, reason: 'no_compost' });
    expect(growToRipe(b)).toBeLessThan(growToRipe(a));
  });

  it('irrigation channels slow moisture loss for nearby plots', () => {
    const t = farm();
    unlockTechs(t.g, ['agriculture', 'irrigation']);
    const other = buildNow(t.g, 'farm_plot', 260, 0);
    buildNow(t.g, 'irrigation_channel', 204, 4);
    expect(t.g.settlement.getMoistureDrainMultiplier({ x: 200, y: 0, z: 0 })).toBe(0.4);
    expect(t.g.settlement.getMoistureDrainMultiplier({ x: 260, y: 0, z: 0 })).toBe(1);
    for (const id of [t.plot, other]) { t.g.farming.water(id, 1); }
    for (let i = 0; i < 60; i++) t.g.farming.update(5);
    const wet = t.g.farming.getPlotState(t.plot)?.moisture ?? 0;
    const dry = t.g.farming.getPlotState(other)?.moisture ?? 0;
    expect(wet).toBeGreaterThan(dry);
  });

  it('removing a plot discards its crop state; saves round-trip crop progress', () => {
    const t = farm();
    t.g.farming.plant(t.plot, 'millet', t.g.inventory);
    t.g.farming.water(t.plot);
    for (let i = 0; i < 40; i++) t.g.farming.update(5);
    const snap = t.saves.snapshot();
    const u = makeGame(1, 60);
    u.saves.load(snap);
    expect(u.g.farming.getPlotState(t.plot)).toEqual(t.g.farming.getPlotState(t.plot));
    t.g.construction.demolish(t.plot, t.g.inventory);
    expect(t.g.farming.getPlotState(t.plot)).toBeUndefined();
  });

  it('player actions via perform: plant, water, harvest through the interactable list', () => {
    const t = farm();
    const find = () => t.g.getInteractables(t.player.getPosition()).find((i) => i.id === t.plot);
    expect(find()?.actions).toContain('plant');
    expect(t.g.perform(t.plot, { type: 'plant', cropId: 'millet' })).toEqual({ ok: true });
    expect(find()?.actions).toContain('water');
    expect(t.g.perform(t.plot, { type: 'water' })).toEqual({ ok: true });
    expect(t.g.perform(t.plot, { type: 'harvest' })).toEqual({ ok: false, reason: 'not_ripe' });
  });
});
