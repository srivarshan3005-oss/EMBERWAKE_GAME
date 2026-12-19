import { describe, expect, it } from 'vitest';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

function roundTrip(t: ReturnType<typeof makeGame>): void {
  const c = t.saves.contributors.get('gameplay');
  if (!c) throw new Error('gameplay contributor missing');
  c.deserialize(JSON.parse(JSON.stringify(c.serialize())), c.version);
}

describe('structure repair', () => {
  it('prices repair by missing HP, consumes materials atomically, and restores full HP', () => {
    const { g, bus } = makeGame();
    unlockTechs(g, ['shelter_building']);
    const id = buildNow(g, 'thatch_hut', 40, 40); // cost: wood 8, plant_fiber 10, rope 2; maxHp 120
    expect(g.construction.repairCost(id)).toBeNull(); // undamaged
    g.construction.damage(id, 60); // 50% missing -> ceil(count * 0.5 * 0.5)
    expect(g.construction.repairCost(id)).toEqual([
      { itemId: 'wood', count: 2 }, { itemId: 'plant_fiber', count: 3 }, { itemId: 'rope', count: 1 },
    ]);
    // Short on one ingredient: nothing is consumed and HP does not change.
    g.inventory.add('wood', 2);
    g.inventory.add('plant_fiber', 3);
    expect(g.construction.repair(id, g.inventory)).toEqual({ ok: false, reason: 'insufficient_materials' });
    expect(g.inventory.count('wood')).toBe(2);
    expect(g.construction.getStructure(id)?.hp).toBe(60);
    g.inventory.add('rope', 1);
    const r = g.construction.repair(id, g.inventory);
    expect(r).toMatchObject({ ok: true, restoredHp: 60 });
    expect(g.construction.getStructure(id)?.hp).toBe(120);
    expect(g.inventory.count('wood')).toBe(0);
    expect(g.inventory.count('plant_fiber')).toBe(0);
    expect(g.inventory.count('rope')).toBe(0);
    expect(bus.events('structure:repaired')).toEqual([{ structureId: id, hp: 120, restoredHp: 60 }]);
    expect(g.construction.repair(id, g.inventory)).toEqual({ ok: false, reason: 'undamaged' });
  });

  it('rejects unknown and unfinished structures and never costs less than one of each material', () => {
    const { g } = makeGame();
    expect(g.construction.repair('nope', g.inventory)).toEqual({ ok: false, reason: 'unknown_structure' });
    g.inventory.add('wood', 3);
    g.inventory.add('stone', 3);
    const site = g.construction.place('campfire', 10, 10, 0, g.inventory);
    if (!site.ok) throw new Error(site.reason);
    expect(g.construction.repair(site.structure.id, g.inventory)).toEqual({ ok: false, reason: 'not_complete' });
    const camp = buildNow(g, 'campfire', 30, 30);
    g.construction.damage(camp, 1);
    expect(g.construction.repairCost(camp)).toEqual([{ itemId: 'wood', count: 1 }, { itemId: 'stone', count: 1 }]);
  });

  it('is offered as an interactable action only while damaged, and performs through the action API', () => {
    const { g, player } = makeGame();
    const id = buildNow(g, 'lean_to', 5, 5);
    player.moveTo(5, 5);
    const actionsOf = () => g.getInteractables({ x: 5, y: 0, z: 5 }).find((i) => i.id === id)?.actions ?? [];
    expect(actionsOf()).not.toContain('repair');
    g.construction.damage(id, 30);
    expect(actionsOf()).toContain('repair');
    expect(actionsOf()).not.toContain('upgrade'); // must be at full health first
    expect(g.perform(id, { type: 'repair' })).toEqual({ ok: false, reason: 'insufficient_materials' });
    g.inventory.add('wood', 6);
    g.inventory.add('plant_fiber', 6);
    const r = g.perform(id, { type: 'repair' });
    expect(r.ok).toBe(true);
    expect(g.construction.getStructure(id)?.hp).toBe(60);
    player.moveTo(500, 500);
    g.construction.damage(id, 5);
    expect(g.perform(id, { type: 'repair' })).toEqual({ ok: false, reason: 'out_of_range' });
  });

  it('survives a save/load round trip with HP intact', () => {
    const t = makeGame();
    unlockTechs(t.g, ['shelter_building']);
    const id = buildNow(t.g, 'thatch_hut', 40, 40);
    t.g.construction.damage(id, 45);
    roundTrip(t);
    expect(t.g.construction.getStructure(id)?.hp).toBe(75);
    expect(t.g.construction.repairCost(id)).not.toBeNull();
  });
});

describe('structure upgrade', () => {
  it('charges target cost minus 60% salvage of the old structure, then upgrades in place', () => {
    const { g, bus } = makeGame();
    unlockTechs(g, ['shelter_building', 'woodworking']);
    const id = buildNow(g, 'lean_to', 60, 60); // wood 6, fiber 6 -> salvage 3 wood, 3 fiber
    expect(g.construction.getUpgradeTarget(id)?.id).toBe('thatch_hut');
    // thatch_hut: wood 8, fiber 10, rope 2 -> need wood 5, fiber 7, rope 2
    expect(g.construction.upgradeCost(id)).toEqual([
      { itemId: 'wood', count: 5 }, { itemId: 'plant_fiber', count: 7 }, { itemId: 'rope', count: 2 },
    ]);
    g.inventory.add('wood', 5);
    g.inventory.add('plant_fiber', 7);
    expect(g.construction.upgrade(id, g.inventory)).toEqual({ ok: false, reason: 'insufficient_materials' });
    expect(g.inventory.count('wood')).toBe(5); // nothing consumed on failure
    g.inventory.add('rope', 2);
    const r = g.construction.upgrade(id, g.inventory);
    expect(r).toMatchObject({ ok: true, blueprintId: 'thatch_hut' });
    const s = g.construction.getStructure(id);
    expect(s?.blueprintId).toBe('thatch_hut');
    expect(s?.hp).toBe(120);
    expect(s?.position).toMatchObject({ x: 60, z: 60 });
    expect(g.construction.getAll()).toHaveLength(1);
    expect(g.inventory.count('wood')).toBe(0);
    expect(bus.events('structure:upgraded')).toEqual([{ structureId: id, fromBlueprintId: 'lean_to', blueprintId: 'thatch_hut' }]);
    expect(bus.events('structure:completed').at(-1)).toMatchObject({ structureId: id, blueprintId: 'thatch_hut' });
    // Housing in the settlement reflects the new building: lean_to 1 -> thatch_hut 2.
    expect(g.settlement.getHousingCapacity()).toBe(2);
  });

  it('keeps storage contents when a chest becomes a storehouse and persists across save/load', () => {
    const t = makeGame();
    const { g } = t;
    unlockTechs(g, ['communal_hearth', 'craft_guild']);
    const id = buildNow(g, 'storage_chest', 20, 20);
    g.construction.getStorage(id)?.add('stone', 17);
    for (const c of g.construction.upgradeCost(id) ?? []) g.inventory.add(c.itemId, c.count);
    expect(g.construction.upgrade(id, g.inventory).ok).toBe(true);
    const store = g.construction.getStorage(id);
    expect(store?.slotCount).toBe(48);
    expect(store?.count('stone')).toBe(17);
    roundTrip(t);
    expect(g.construction.getStructure(id)?.blueprintId).toBe('storehouse');
    expect(g.construction.getStorage(id)?.count('stone')).toBe(17);
    expect(g.construction.getStorage(id)?.slotCount).toBe(48);
  });

  it('refuses when locked, damaged, blocked, unfinished or without an upgrade path', () => {
    const { g, world } = makeGame();
    const id = buildNow(g, 'lean_to', 60, 60);
    expect(g.construction.upgrade(id, g.inventory)).toEqual({ ok: false, reason: 'locked' });
    unlockTechs(g, ['shelter_building']);
    g.construction.damage(id, 5);
    expect(g.construction.upgrade(id, g.inventory)).toEqual({ ok: false, reason: 'damaged' });
    const camp = buildNow(g, 'campfire', 90, 90);
    expect(g.construction.upgrade(camp, g.inventory)).toEqual({ ok: false, reason: 'no_upgrade' });
    expect(g.construction.upgrade('ghost', g.inventory)).toEqual({ ok: false, reason: 'unknown_structure' });
    // A neighbour that the larger footprint would overlap blocks the upgrade (and costs nothing).
    const hut = buildNow(g, 'lean_to', 120, 120);
    buildNow(g, 'campfire', 122.2, 120);
    for (const c of g.construction.upgradeCost(hut) ?? []) g.inventory.add(c.itemId, c.count);
    const before = g.inventory.serialize();
    expect(g.construction.upgrade(hut, g.inventory)).toEqual({ ok: false, reason: 'overlaps_structure' });
    expect(g.inventory.serialize()).toEqual(before);
    world.buildable = () => false;
    expect(g.construction.upgrade(hut, g.inventory).ok).toBe(false);
  });

  it('performs through the action API for a single-player actor', () => {
    const { g, player } = makeGame();
    unlockTechs(g, ['shelter_building']);
    const id = buildNow(g, 'lean_to', 5, 5);
    player.moveTo(5, 5);
    expect(g.getInteractables({ x: 5, y: 0, z: 5 }).find((i) => i.id === id)?.actions).toContain('upgrade');
    for (const c of g.construction.upgradeCost(id) ?? []) g.inventory.add(c.itemId, c.count);
    const r = g.perform(id, { type: 'upgrade' });
    expect(r).toEqual({ ok: true, detail: 'upgraded to Thatch Hut' });
  });
});
