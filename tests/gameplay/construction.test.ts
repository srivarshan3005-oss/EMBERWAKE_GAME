import { describe, expect, it } from 'vitest';
import { footprintAabb } from '../../src/gameplay/construction/construction';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

describe('ConstructionSystem', () => {
  it('places a site, consumes the full cost, builds with work, then completes', () => {
    const { g, bus } = makeGame();
    g.inventory.add('wood', 5);
    g.inventory.add('stone', 5);
    const r = g.construction.place('campfire', 100, 100, 0, g.inventory);
    if (!r.ok) throw new Error(r.reason);
    expect(g.inventory.count('wood')).toBe(2);
    expect(g.inventory.count('stone')).toBe(2);
    expect(r.structure.complete).toBe(false);
    expect(g.construction.addWork(r.structure.id, 1)).toEqual({ ok: true, completed: false });
    expect(g.construction.addWork(r.structure.id, 2)).toEqual({ ok: true, completed: true });
    expect(g.construction.addWork(r.structure.id, 1)).toEqual({ ok: false, reason: 'already_complete' });
    expect(bus.count('structure:placed')).toBe(1);
    expect(bus.count('structure:completed')).toBe(1);
    expect(bus.count('structure:workProgress')).toBe(2);
    expect(g.stats.structuresBuilt).toBe(1);
  });

  it('validates materials, unlocks and unknown blueprints before consuming anything', () => {
    const { g } = makeGame();
    expect(g.construction.place('campfire', 0, 300, 0, g.inventory)).toEqual({ ok: false, reason: 'insufficient_materials' });
    expect(g.construction.place('storage_chest', 0, 300, 0, g.inventory)).toEqual({ ok: false, reason: 'locked' });
    expect(g.construction.place('castle', 0, 300, 0, g.inventory)).toEqual({ ok: false, reason: 'unknown_blueprint' });
    expect(g.construction.getAll()).toHaveLength(0);
  });

  it('rejects unbuildable, steep and overlapping sites', () => {
    const { g, world } = makeGame();
    world.buildable = (x) => x < 50;
    expect(g.construction.validatePlacement('campfire', 60, 0)).toBe('not_buildable');
    world.buildable = () => true;
    world.height = (x) => x * 2;
    expect(g.construction.validatePlacement('campfire', 10, 0)).toBe('too_steep');
    world.height = () => 0;
    buildNow(g, 'campfire', 20, 20);
    expect(g.construction.validatePlacement('campfire', 20.5, 20)).toBe('overlaps_structure');
    expect(g.construction.validatePlacement('campfire', 22, 20)).toBeNull();
  });

  it('rotation changes the footprint used for overlap checks', () => {
    const a = footprintAabb({ x: 0, y: 0, z: 0 }, 0, 4, 1);
    const b = footprintAabb({ x: 0, y: 0, z: 0 }, Math.PI / 2, 4, 1);
    expect(a.maxX - a.minX).toBeCloseTo(4);
    expect(b.maxX - b.minX).toBeCloseTo(1);
    expect(b.maxZ - b.minZ).toBeCloseTo(4);
  });

  it('cannot build on top of live resource nodes, but can once they are gathered', () => {
    const { g, player } = makeGame();
    g.resources.populateArea({ minX: 0, minZ: 0, maxX: 96, maxZ: 96 });
    const node = g.resources.getNodesNear({ x: 48, y: 0, z: 48 }, 200).find((n) => n.defId === 'fallen_branches');
    if (!node) throw new Error('no node');
    expect(g.construction.validatePlacement('campfire', node.position.x, node.position.z)).toBe('blocked_by_resource');
    player.moveTo(node.position.x, node.position.z);
    expect(g.perform(node.id, { type: 'gather' }).ok).toBe(true);
    expect(g.construction.validatePlacement('campfire', node.position.x, node.position.z)).not.toBe('blocked_by_resource');
  });

  it('completed chests provide storage; stockpile aggregates it', () => {
    const { g } = makeGame();
    unlockTechs(g, ['communal_hearth']);
    const chest = buildNow(g, 'storage_chest', 100, 0);
    const storage = g.construction.getStorage(chest);
    expect(storage?.slotCount).toBe(20);
    storage?.add('wood', 12);
    expect(g.settlement.getStockpile().get('wood')).toBe(12);
    expect(g.settlement.findStorageWith('wood')?.id).toBe(chest);
    expect(g.settlement.findStorageWith('stone')).toBeNull();
  });

  it('refuelling prefers weak fuel, caps at capacity, and burning reduces it', () => {
    const { g } = makeGame();
    const camp = buildNow(g, 'campfire', 100, 0);
    expect(g.construction.addFuel(camp, g.inventory)).toEqual({ ok: false, reason: 'no_fuel_item' });
    g.inventory.add('charcoal', 1);
    g.inventory.add('wood', 1);
    g.construction.addFuel(camp, g.inventory);
    expect(g.inventory.count('wood')).toBe(0);
    expect(g.inventory.count('charcoal')).toBe(1);
    expect(g.construction.getStructure(camp)?.fuelSeconds).toBe(120);
    g.construction.update(20);
    expect(g.construction.getStructure(camp)?.fuelSeconds).toBe(100);
    g.inventory.add('charcoal', 10);
    for (let i = 0; i < 10; i++) g.construction.addFuel(camp, g.inventory);
    expect(g.construction.getStructure(camp)?.fuelSeconds).toBeLessThanOrEqual(1800);
    expect(g.construction.addFuel(buildNow(g, 'lean_to', 150, 0), g.inventory)).toEqual({ ok: false, reason: 'not_fuelled' });
  });

  it('demolish refunds 60% of a finished structure (floored) and 90% of an unfinished site', () => {
    const { g } = makeGame();
    const done = buildNow(g, 'campfire', 100, 0);
    const before = g.inventory.count('wood');
    expect(g.construction.demolish(done, g.inventory)).toEqual({ ok: true });
    expect(g.inventory.count('wood') - before).toBe(1); // floor(3 * 0.6)
    g.inventory.add('wood', 3);
    g.inventory.add('stone', 3);
    const site = g.construction.place('campfire', 100, 0, 0, g.inventory);
    if (!site.ok) throw new Error(site.reason);
    const w = g.inventory.count('wood');
    g.construction.demolish(site.structure.id, g.inventory);
    expect(g.inventory.count('wood') - w).toBe(2); // floor(3 * 0.9)
    expect(g.construction.demolish('ghost', g.inventory)).toEqual({ ok: false, reason: 'unknown_structure' });
  });

  it('refuses to demolish non-empty storage or when the refund will not fit', () => {
    const { g } = makeGame(1, 2);
    unlockTechs(g, ['communal_hearth']);
    const chest = buildNow(g, 'storage_chest', 100, 0);
    g.construction.getStorage(chest)?.add('wood', 1);
    expect(g.construction.demolish(chest, g.inventory)).toEqual({ ok: false, reason: 'storage_not_empty' });
    g.construction.getStorage(chest)?.remove('wood', 1);
    for (const id of ['wood', 'rope']) if (g.inventory.count(id) > 0) g.inventory.remove(id, g.inventory.count(id));
    g.inventory.add('stone', 50);
    g.inventory.add('copper_ore', 30);
    expect(g.construction.demolish(chest, g.inventory)).toEqual({ ok: false, reason: 'inventory_full' });
    expect(g.construction.getStructure(chest)).toBeDefined();
  });

  it('damage destroys structures at 0 hp and emits demolished', () => {
    const { g, bus } = makeGame();
    const camp = buildNow(g, 'campfire', 100, 0);
    g.construction.damage(camp, 5);
    expect(g.construction.getStructure(camp)?.hp).toBe(15);
    g.construction.damage(camp, 50);
    expect(g.construction.getStructure(camp)).toBeUndefined();
    expect(bus.events('structure:demolished')).toEqual([{ structureId: camp, blueprintId: 'campfire' }]);
  });

  it('serialize/restore preserves structures, fuel and chest contents', () => {
    const a = makeGame();
    unlockTechs(a.g, ['communal_hearth']);
    const camp = buildNow(a.g, 'campfire', 100, 0);
    a.g.inventory.add('wood', 2);
    a.g.construction.addFuel(camp, a.g.inventory);
    const chest = buildNow(a.g, 'storage_chest', 120, 0);
    a.g.construction.getStorage(chest)?.add('stone', 9);
    const snap = a.saves.snapshot();

    const b = makeGame();
    b.saves.load(snap);
    expect(b.g.construction.getAll().map((s) => s.id).sort()).toEqual([camp, chest].sort());
    expect(b.g.construction.getStructure(camp)?.fuelSeconds).toBe(120);
    expect(b.g.construction.getStorage(chest)?.count('stone')).toBe(9);
    expect(b.g.settlement.getLevel()).toBe(a.g.settlement.getLevel());
    // ids keep counting upward, never colliding with restored ones
    const next = buildNow(b.g, 'campfire', 300, 0);
    expect([camp, chest]).not.toContain(next);
  });

  it('player actions: build needs proximity and stamina', () => {
    const { g, player } = makeGame();
    g.inventory.add('wood', 3);
    g.inventory.add('stone', 3);
    const r = g.construction.place('campfire', 100, 100, 0, g.inventory);
    if (!r.ok) throw new Error(r.reason);
    expect(g.perform(r.structure.id, { type: 'build' })).toEqual({ ok: false, reason: 'out_of_range' });
    player.moveTo(101, 100);
    expect(g.perform(r.structure.id, { type: 'build' })).toEqual({ ok: true, detail: 'progress' });
    g.perform(r.structure.id, { type: 'build' });
    expect(g.perform(r.structure.id, { type: 'build' })).toEqual({ ok: true, detail: 'completed' });
    expect(g.perform('missing', { type: 'build' })).toEqual({ ok: false, reason: 'unknown_target' });
    g.inventory.add('wood', 3);
    g.inventory.add('stone', 3);
    const second = g.construction.place('campfire', 110, 100, 0, g.inventory);
    if (!second.ok) throw new Error(second.reason);
    player.moveTo(110, 100);
    g.vitals.spendStamina(g.vitals.state.stamina);
    expect(g.perform(second.structure.id, { type: 'build' })).toEqual({ ok: false, reason: 'exhausted' });
  });
});
