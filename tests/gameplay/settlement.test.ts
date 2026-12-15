import { describe, expect, it } from 'vitest';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

describe('SettlementSystem', () => {
  it('starts as wilderness and levels up as requirements are met (never down)', () => {
    const { g, bus } = makeGame(1, 100);
    expect(g.settlement.getLevelName()).toBe('Wilderness');
    expect(g.settlement.getNextLevelProgress()?.requirements.every((r) => !r.met)).toBe(true);
    const camp = buildNow(g, 'campfire', 100, 0);
    expect(g.settlement.getLevel()).toBe(1);
    expect(g.settlement.getLevelName()).toBe('Camp');

    unlockTechs(g, ['communal_hearth', 'agriculture', 'shelter_building']);
    buildNow(g, 'thatch_hut', 120, 0);
    buildNow(g, 'storage_chest', 130, 0);
    const progress = g.settlement.getNextLevelProgress();
    expect(progress?.name).toBe('Homestead');
    expect(progress?.requirements.filter((r) => !r.met).map((r) => r.label)).toEqual(['A farm plot']);
    buildNow(g, 'farm_plot', 140, 0);
    expect(g.settlement.getLevel()).toBe(2);
    expect(bus.events('settlement:leveled')).toEqual([{ level: 1, name: 'Camp' }, { level: 2, name: 'Homestead' }]);

    g.construction.demolish(camp, g.inventory);
    expect(g.settlement.getLevel()).toBe(2);
  });

  it('station availability is distance-bound and fuel-bound', () => {
    const { g } = makeGame();
    unlockTechs(g, ['village_charter']);
    buildNow(g, 'workbench', 100, 0);
    const camp = buildNow(g, 'campfire', 100, 5);
    const near = { x: 100, y: 0, z: 2 };
    expect(g.settlement.getAvailableStations(near).has('workbench')).toBe(true);
    expect(g.settlement.getAvailableStations({ x: 130, y: 0, z: 0 }).has('workbench')).toBe(false);
    expect(g.settlement.getAvailableStations(near).has('campfire')).toBe(false); // unlit
    g.inventory.add('wood', 1);
    g.construction.addFuel(camp, g.inventory);
    expect(g.settlement.getAvailableStations(near).has('campfire')).toBe(true);
    expect(g.settlement.getAvailableStations(near).has('hand')).toBe(true);
    expect(g.settlement.hasStation('workbench')).toBe(true);
    expect(g.settlement.hasStation('forge')).toBe(false);
  });

  it('lit fires warm the player with distance falloff; shelter blocks rain', () => {
    const { g } = makeGame();
    const camp = buildNow(g, 'campfire', 100, 0);
    expect(g.settlement.getWarmthBonusC({ x: 100, y: 0, z: 1 })).toBe(0);
    g.inventory.add('wood', 1);
    g.construction.addFuel(camp, g.inventory);
    const close = g.settlement.getWarmthBonusC({ x: 100, y: 0, z: 0 });
    const far = g.settlement.getWarmthBonusC({ x: 100, y: 0, z: 5 });
    expect(close).toBe(10);
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(close);
    expect(g.settlement.getWarmthBonusC({ x: 100, y: 0, z: 20 })).toBe(0);
    buildNow(g, 'lean_to', 200, 0);
    expect(g.settlement.isSheltered({ x: 200, y: 0, z: 1 })).toBe(true);
    expect(g.settlement.isSheltered({ x: 210, y: 0, z: 0 })).toBe(false);
  });

  it('survival loop: cold night is survivable by a fire and lethal without one', () => {
    const cold = makeGame();
    cold.env.temperatureC = -5;
    for (let i = 0; i < 1500; i++) cold.g.update(1);
    expect(cold.g.vitals.state.bodyTemp).toBeLessThan(35);

    const warm = makeGame();
    warm.env.temperatureC = -5;
    warm.player.moveTo(100, 0);
    const camp = buildNow(warm.g, 'campfire', 100, 0);
    buildNow(warm.g, 'lean_to', 101, 3);
    for (let i = 0; i < 1500; i++) {
      if (!warm.g.construction.isLit(camp)) { warm.g.inventory.add('wood', 1); warm.g.construction.addFuel(camp, warm.g.inventory); }
      warm.g.update(1);
    }
    expect(warm.g.vitals.state.bodyTemp).toBeGreaterThanOrEqual(35);
    expect(warm.g.vitals.state.dead).toBe(false);
  });

  it('exposes work orders for villagers: build, water, harvest, clear, refuel', () => {
    const { g } = makeGame(1, 60);
    unlockTechs(g, ['agriculture']);
    const plot = buildNow(g, 'farm_plot', 100, 0);
    const camp = buildNow(g, 'campfire', 120, 0);
    g.inventory.add('wood', 2);
    g.inventory.add('plant_fiber', 2);
    const site = g.construction.place('farm_plot', 140, 0, 0, g.inventory);
    if (!site.ok) throw new Error(site.reason);
    g.inventory.add('millet_seed', 1);
    g.farming.plant(plot, 'millet', g.inventory);
    const kinds = () => g.getWorkOrders().map((o) => `${o.kind}:${o.targetId}`);
    expect(kinds()).toEqual(expect.arrayContaining([`build:${site.structure.id}`, `water:${plot}`, `refuel:${camp}`]));
    expect(g.getWorkOrders()[0]?.kind).toBe('water'); // highest priority first
    for (let i = 0; i < 400; i++) {
      g.farming.water(plot, 1); // a diligent farmer keeps the crop wet
      g.farming.update(5);
    }
    expect(kinds()).toContain(`harvest:${plot}`);
  });

  it('housing capacity and comfort feed the villager system', () => {
    const { g } = makeGame(1, 60);
    unlockTechs(g, ['shelter_building', 'woodworking']);
    buildNow(g, 'thatch_hut', 100, 0);
    buildNow(g, 'wooden_house', 120, 0);
    expect(g.settlement.getHousingCapacity()).toBe(6);
    expect(g.settlement.getStats().comfort).toBe(6);
  });
});
