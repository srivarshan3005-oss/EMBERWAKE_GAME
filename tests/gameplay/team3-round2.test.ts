import { describe, expect, it } from 'vitest';
import { MAX_STRUCTURES } from '../../src/gameplay/construction/construction';
import { CLOTHING_ITEM_DEFS, CLOTHING_RECIPE_DEFS } from '../../src/gameplay/data/ext/clothingExt';
import { isSharedAction } from '../../src/multiplayer/DuoProtocol';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

const roundTrip = (t: ReturnType<typeof makeGame>): void => {
  const c = t.saves.contributors.get('gameplay');
  if (!c) throw new Error('no contributor');
  c.deserialize(JSON.parse(JSON.stringify(c.serialize())), c.version);
};

describe('inventory management', () => {
  it('moves, merges, swaps and splits stacks without creating or destroying items', () => {
    const { g } = makeGame();
    g.inventory.add('wood', 70); // stack size 50 -> 50 + 20
    g.inventory.add('stone', 5);
    const slots = () => g.inventory.getSlots();
    expect(g.inventory.moveSlot(1, 0)).toBe(false); // merge onto a full stack: nothing can move
    expect(g.inventory.count('wood')).toBe(70);
    expect(g.inventory.moveSlot(2, 0)).toBe(true); // different item: swap
    expect(slots()[0]?.itemId).toBe('stone');
    expect(g.inventory.splitStack(0, 2)).toBe(true);
    expect(g.inventory.count('stone')).toBe(5);
    expect(g.inventory.splitStack(0, 99)).toBe(false);
    expect(g.inventory.splitStack(0, 0)).toBe(false);
    expect(g.inventory.splitStack(0, 1.5)).toBe(false);
    expect(g.inventory.moveSlot(0, 0)).toBe(false);
    expect(g.inventory.moveSlot(-1, 0)).toBe(false);
    expect(g.inventory.moveSlot(0, 999)).toBe(false);
    expect(g.inventory.count('wood')).toBe(70);
  });

  it('refuses to discard more than is held and never goes negative', () => {
    const { g } = makeGame();
    g.inventory.add('stone', 3);
    expect(g.inventory.discard('stone', 4)).toBe(false);
    expect(g.inventory.count('stone')).toBe(3);
    expect(g.inventory.discard('stone', 3)).toBe(true);
    expect(() => g.inventory.discard('stone', -1)).toThrow();
  });

  it('transfers to and from storage atomically, in range only, keeping tool wear', () => {
    const { g, player } = makeGame();
    unlockTechs(g, ['communal_hearth']);
    const chest = buildNow(g, 'storage_chest', 10, 10);
    player.moveTo(10, 10);
    g.inventory.add('stone', 30);
    expect(g.transferToStorage(chest, 'stone', 20)).toEqual({ ok: true });
    expect(g.inventory.count('stone')).toBe(10);
    expect(g.construction.getStorage(chest)?.count('stone')).toBe(20);
    expect(g.transferToStorage(chest, 'stone', 11)).toEqual({ ok: false, reason: 'missing_item' });
    expect(g.takeFromStorage(chest, 'stone', 21)).toEqual({ ok: false, reason: 'missing_item' });
    expect(g.transferToStorage(chest, 'stone', 0)).toEqual({ ok: false, reason: 'invalid_count' });
    expect(g.transferToStorage(chest, 'bogus', 1)).toEqual({ ok: false, reason: 'unknown_item' });
    expect(g.transferToStorage('ghost', 'stone', 1)).toEqual({ ok: false, reason: 'unknown_structure' });
    // A worn axe keeps its durability across a round trip.
    g.inventory.add('stone_axe', 1);
    const slot = g.inventory.getSlots().findIndex((s) => s?.itemId === 'stone_axe');
    g.inventory.damageTool(slot, 7);
    const wear = g.inventory.getSlots()[slot]?.durability;
    g.transferToStorage(chest, 'stone_axe', 1);
    g.takeFromStorage(chest, 'stone_axe', 1);
    expect(g.inventory.getSlots().find((s) => s?.itemId === 'stone_axe')?.durability).toBe(wear);
    player.moveTo(200, 200);
    expect(g.takeFromStorage(chest, 'stone', 1)).toEqual({ ok: false, reason: 'out_of_range' });
    // Total stone is conserved: 10 carried + 20 stored.
    expect(g.inventory.count('stone') + (g.construction.getStorage(chest)?.count('stone') ?? 0)).toBe(30);
  });

  it('fails cleanly when the destination is full', () => {
    const { g, player } = makeGame(1, 2);
    unlockTechs(g, ['communal_hearth']);
    const chest = buildNow(g, 'storage_chest', 10, 10);
    player.moveTo(10, 10);
    const store = g.construction.getStorage(chest);
    for (let i = 0; i < 20; i++) store?.add('wood', 50);
    g.inventory.add('wood', 5);
    expect(g.transferToStorage(chest, 'wood', 5)).toEqual({ ok: false, reason: 'storage_full' });
    expect(g.inventory.count('wood')).toBe(5);
  });
});

describe('clothing and equipment', () => {
  it('clothing recipes are well-formed and use obtainable inputs', () => {
    expect(CLOTHING_ITEM_DEFS.every((d) => d.wear && d.stackSize === 1)).toBe(true);
    const { g } = makeGame();
    for (const r of CLOTHING_RECIPE_DEFS) {
      expect(g.crafting.getRecipe(r.id)).toBeDefined();
      for (const i of r.inputs) expect(g.items.has(i.itemId)).toBe(true);
    }
  });

  it('equipping removes the item from the backpack and swapping returns the old piece', () => {
    const { g } = makeGame();
    g.inventory.add('hide_wrap', 1);
    g.inventory.add('linen_tunic', 1);
    expect(g.equipment.equip('hide_wrap')).toEqual({ ok: true });
    expect(g.inventory.count('hide_wrap')).toBe(0);
    expect(g.equipment.equip('linen_tunic')).toEqual({ ok: true, replaced: 'hide_wrap' });
    expect(g.inventory.count('hide_wrap')).toBe(1);
    expect(g.inventory.count('linen_tunic')).toBe(0);
    expect(g.equipment.equip('stone')).toEqual({ ok: false, reason: 'not_wearable' });
    expect(g.equipment.equip('hide_boots')).toEqual({ ok: false, reason: 'missing_item' });
    expect(g.equipment.equip('nothing')).toEqual({ ok: false, reason: 'unknown_item' });
    expect(g.equipment.unequip('body')).toEqual({ ok: true, itemId: 'linen_tunic' });
    expect(g.equipment.unequip('body')).toEqual({ ok: false, reason: 'nothing_equipped' });
  });

  it('refuses to unequip into a full pack and never loses the item', () => {
    const { g } = makeGame(1, 1);
    g.inventory.add('hide_wrap', 1);
    g.equipment.equip('hide_wrap');
    g.inventory.add('stone', 1);
    expect(g.equipment.unequip('body')).toEqual({ ok: false, reason: 'inventory_full' });
    expect(g.equipment.getEquipped().body).toBe('hide_wrap');
  });

  it('keeps the body warmer in the cold, but gives nothing when it is already comfortable', () => {
    const run = (wear: boolean, ambient: number): number => {
      const { g, env } = makeGame();
      env.temperatureC = ambient;
      if (wear) { g.inventory.add('hide_wrap', 1); g.inventory.add('hide_boots', 1); g.equipment.equip('hide_wrap'); g.equipment.equip('hide_boots'); }
      for (let i = 0; i < 600; i++) g.update(1);
      return g.vitals.state.bodyTemp;
    };
    const bare = run(false, 4);
    const dressed = run(true, 4);
    expect(dressed).toBeGreaterThan(bare + 0.5);
    expect(run(true, 22)).toBeCloseTo(run(false, 22), 5);
    expect(run(true, 30)).toBeCloseTo(run(false, 30), 5); // clothing never causes overheating
  });

  it('a hood protects from rain chill', () => {
    const run = (hood: boolean): number => {
      const { g, env } = makeGame();
      env.temperatureC = 10;
      env.raining = true;
      if (hood) { g.inventory.add('fiber_hood', 1); g.equipment.equip('fiber_hood'); }
      for (let i = 0; i < 600; i++) g.update(1);
      return g.vitals.state.bodyTemp;
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });

  it('persists, is dropped safely when invalid, stays per-player in co-op, and old saves still load', () => {
    const t = makeGame();
    t.g.inventory.add('hide_wrap', 1);
    t.g.equipment.equip('hide_wrap');
    roundTrip(t);
    expect(t.g.equipment.getEquipped().body).toBe('hide_wrap');
    const c = t.saves.contributors.get('gameplay');
    const full = JSON.parse(JSON.stringify(c?.serialize())) as Record<string, unknown>;
    delete full.equipment; // a save written before clothing existed
    c?.deserialize(full, c.version);
    expect(t.g.equipment.getEquipped()).toEqual({});
    full.equipment = { worn: { body: 'stone', head: 'ghost_item' } };
    c?.deserialize(full, c.version);
    expect(t.g.equipment.getEquipped()).toEqual({});
    // Shared (host -> guest) state must not carry or overwrite worn clothing.
    t.g.inventory.add('fiber_hood', 1);
    t.g.equipment.equip('fiber_hood');
    const shared = t.g.serializeSharedState() as Record<string, unknown>;
    expect(shared.equipment).toBeUndefined();
    t.g.restoreSharedState(shared);
    expect(t.g.equipment.getEquipped().head).toBe('fiber_hood');
  });

  it('hide wrap is craftable from the start with real ingredients', () => {
    const { g } = makeGame();
    g.inventory.add('hide', 3);
    g.inventory.add('rope', 1);
    expect(g.crafting.enqueue('hide_wrap')).toMatchObject({ ok: true });
    expect(g.inventory.count('hide')).toBe(0);
    g.update(0.9);
    for (let i = 0; i < 10; i++) g.crafting.update(1);
    expect(g.inventory.count('hide_wrap')).toBe(1);
  });
});

describe('survival feedback and resting', () => {
  it('reports plain-language effects, most urgent first', () => {
    const { g } = makeGame();
    expect(g.getSurvivalStatus()).toEqual([]);
    g.vitals.restore({ ...g.vitals.serialize(), hunger: 0, thirst: 10, bodyTemp: 34.5, sicknessSeconds: 30 });
    const status = g.getSurvivalStatus();
    expect(status.map((s) => s.id)).toEqual(['starving', 'hypothermia', 'thirsty', 'sick']);
    expect(status[0]?.severity).toBe('danger');
    expect(status.every((s) => s.text.length > 10)).toBe(true);
  });

  it('standing still recovers health and stamina faster than moving', () => {
    const recover = (moving: boolean): { hp: number; st: number } => {
      const { g, player } = makeGame();
      g.vitals.restore({ ...g.vitals.serialize(), health: 40, stamina: 0 });
      for (let i = 0; i < 4; i++) {
        if (moving) player.moveTo(i * 3, 0);
        g.update(1);
      }
      return { hp: g.vitals.state.health, st: g.vitals.state.stamina };
    };
    const still = recover(false);
    const walking = recover(true);
    expect(still.hp).toBeGreaterThan(walking.hp);
    expect(still.st).toBeGreaterThan(walking.st);
  });

  it('a very cold unprepared player is told how to recover', () => {
    const { g, env } = makeGame();
    env.temperatureC = -15;
    for (let i = 0; i < 120; i++) g.update(1);
    expect(g.vitals.state.dead).toBe(false);
    expect(g.getSurvivalStatus().some((s) => s.id === 'hypothermia' && /fire|clothing/i.test(s.text))).toBe(true);
  });
});

describe('construction hardening', () => {
  it('caps the number of structures', () => {
    const { g } = makeGame();
    for (let i = 0; i < MAX_STRUCTURES; i++) {
      (g.construction as unknown as { structures: Map<string, unknown> }).structures.set(`x${i}`, { id: `x${i}`, blueprintId: 'campfire', position: { x: 5000 + i * 10, y: 0, z: 5000 }, rotationY: 0, complete: true, workDone: 3, hp: 20, fuelSeconds: 0 });
    }
    g.inventory.add('wood', 3);
    g.inventory.add('stone', 3);
    expect(g.construction.place('campfire', 0, 0, 0, g.inventory)).toEqual({ ok: false, reason: 'structure_limit' });
    expect(g.inventory.count('wood')).toBe(3);
  });

  it('clamps tampered saves: no bonus HP, fuel or work', () => {
    const t = makeGame();
    const id = buildNow(t.g, 'campfire', 30, 30);
    const c = t.saves.contributors.get('gameplay');
    const data = JSON.parse(JSON.stringify(c?.serialize())) as { construction: { structures: { id: string; hp: number; fuelSeconds: number; workDone: number }[] } };
    const st = data.construction.structures.find((s) => s.id === id);
    if (!st) throw new Error('missing');
    st.hp = 1e9; st.fuelSeconds = 1e9; st.workDone = 1e9;
    c?.deserialize(data, c.version);
    const s = t.g.construction.getStructure(id);
    expect(s?.hp).toBe(20);
    expect(s?.fuelSeconds).toBe(1800);
    expect(s?.workDone).toBe(3);
    expect(t.g.construction.repairCost(id)).toBeNull();
  });
});

describe('repair/upgrade regression (round 2)', () => {
  it('repair cost grows with damage and never exceeds half the build cost (rounded up)', () => {
    const { g } = makeGame();
    unlockTechs(g, ['shelter_building', 'woodworking']);
    const id = buildNow(g, 'wooden_house', 50, 50); // planks 12, rope 4, stone 4 ; hp 250
    let last = 0;
    for (const dmg of [10, 60, 125, 249]) {
      g.construction.getStructure(id)!.hp = 250 - dmg;
      const cost = g.construction.repairCost(id) ?? [];
      const total = cost.reduce((n, c) => n + c.count, 0);
      expect(total).toBeGreaterThanOrEqual(last);
      last = total;
      expect(cost.find((c) => c.itemId === 'planks')?.count).toBeLessThanOrEqual(6);
    }
  });

  it('a full-health structure never wastes materials, and failed repairs leave everything untouched', () => {
    const { g } = makeGame();
    const id = buildNow(g, 'campfire', 30, 30);
    g.inventory.add('wood', 5);
    g.inventory.add('stone', 5);
    const before = JSON.stringify(g.inventory.serialize());
    expect(g.construction.repair(id, g.inventory)).toEqual({ ok: false, reason: 'undamaged' });
    expect(JSON.stringify(g.inventory.serialize())).toBe(before);
    g.construction.damage(id, 10);
    g.inventory.remove('stone', 5);
    expect(g.construction.repair(id, g.inventory)).toEqual({ ok: false, reason: 'insufficient_materials' });
    expect(g.inventory.count('wood')).toBe(5);
    expect(g.construction.getStructure(id)?.hp).toBe(10);
  });

  it('upgrade chains cannot be skipped and each step needs its own unlock', () => {
    const { g } = makeGame();
    unlockTechs(g, ['shelter_building']);
    const id = buildNow(g, 'lean_to', 60, 60);
    for (const c of g.construction.upgradeCost(id) ?? []) g.inventory.add(c.itemId, c.count);
    expect(g.construction.upgrade(id, g.inventory).ok).toBe(true);
    expect(g.construction.getStructure(id)?.blueprintId).toBe('thatch_hut');
    for (const c of g.construction.upgradeCost(id) ?? []) g.inventory.add(c.itemId, c.count);
    expect(g.construction.upgrade(id, g.inventory)).toEqual({ ok: false, reason: 'locked' }); // woodworking missing
    expect(g.construction.getStructure(id)?.blueprintId).toBe('thatch_hut');
    unlockTechs(g, ['woodworking']);
    expect(g.construction.upgrade(id, g.inventory).ok).toBe(true);
    expect(g.construction.getUpgradeTarget(id)).toBeNull(); // end of chain
    expect(g.construction.upgrade(id, g.inventory)).toEqual({ ok: false, reason: 'no_upgrade' });
    expect(g.construction.getAll()).toHaveLength(1);
  });

  it('an upgrade that would not fit the terrain is refused for free', () => {
    const { g, world } = makeGame();
    unlockTechs(g, ['shelter_building']);
    const id = buildNow(g, 'lean_to', 60, 60);
    for (const c of g.construction.upgradeCost(id) ?? []) g.inventory.add(c.itemId, c.count);
    const before = JSON.stringify(g.inventory.serialize());
    world.height = (x) => x * 2; // steep
    expect(g.construction.upgrade(id, g.inventory)).toEqual({ ok: false, reason: 'too_steep' });
    expect(JSON.stringify(g.inventory.serialize())).toBe(before);
  });

  it('upgrading an incomplete site is refused, and co-op rejects malformed repair/upgrade requests', () => {
    const { g } = makeGame();
    g.inventory.add('wood', 6);
    g.inventory.add('plant_fiber', 6);
    const site = g.construction.place('lean_to', 10, 10, 0, g.inventory);
    if (!site.ok) throw new Error(site.reason);
    expect(g.construction.upgrade(site.structure.id, g.inventory)).toEqual({ ok: false, reason: 'not_complete' });
    for (const bad of [{ type: 'repair', amount: 999 }, { type: 'upgrade', to: 'laboratory' }, { type: 'Repair' }, { type: 'upgrade ' }, 'repair', null, { type: 'repair', hp: 1 }]) {
      expect(isSharedAction(bad)).toBe(false);
    }
  });

  it('repaired and upgraded structures keep their state through save/load', () => {
    const t = makeGame();
    unlockTechs(t.g, ['shelter_building']);
    const id = buildNow(t.g, 'lean_to', 60, 60);
    t.g.construction.damage(id, 20);
    for (const c of t.g.construction.repairCost(id) ?? []) t.g.inventory.add(c.itemId, c.count);
    t.g.construction.repair(id, t.g.inventory);
    for (const c of t.g.construction.upgradeCost(id) ?? []) t.g.inventory.add(c.itemId, c.count);
    t.g.construction.upgrade(id, t.g.inventory);
    t.g.construction.damage(id, 10);
    roundTrip(t);
    const s = t.g.construction.getStructure(id);
    expect(s).toMatchObject({ blueprintId: 'thatch_hut', hp: 110, complete: true });
    expect(s?.position).toMatchObject({ x: 60, z: 60 });
  });
});

describe('regional survival envelope', () => {
  it('the coldest and hottest modelled regional weather never kills an unprepared player on its own', () => {
    // Observed ClimateSystem envelope across all seven regions: about 6 to 37 C, rain on over half of windows.
    for (const [ambient, raining] of [[6.2, true], [6.2, false], [36.8, false], [36.8, true]] as const) {
      const { g, env } = makeGame();
      env.temperatureC = ambient;
      env.raining = raining;
      for (let i = 0; i < 900; i++) {
        g.vitals.restore({ ...g.vitals.serialize(), hunger: 100, thirst: 100 }); // isolate temperature
        g.update(1);
      }
      expect(g.vitals.state.bodyTemp).toBeGreaterThan(35);
      expect(g.vitals.state.bodyTemp).toBeLessThan(39.5);
      expect(g.vitals.state.dead).toBe(false);
    }
  });
});
