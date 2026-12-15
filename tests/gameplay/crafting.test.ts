import { describe, expect, it } from 'vitest';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

const tick = (g: ReturnType<typeof makeGame>['g'], seconds: number) => { for (let i = 0; i < seconds; i++) g.update(1); };

describe('CraftingSystem', () => {
  it('hand-crafts: consumes inputs on enqueue, delivers outputs when time elapses', () => {
    const { g, bus } = makeGame();
    g.inventory.add('plant_fiber', 3);
    const r = g.crafting.enqueue('rope');
    expect(r.ok).toBe(true);
    expect(g.inventory.count('plant_fiber')).toBe(0);
    expect(g.inventory.count('rope')).toBe(0);
    tick(g, 1);
    expect(g.inventory.count('rope')).toBe(0);
    tick(g, 1);
    expect(g.inventory.count('rope')).toBe(1);
    expect(bus.events('craft:completed')).toEqual([{ recipeId: 'rope', outputs: [{ itemId: 'rope', count: 1 }] }]);
    expect(g.stats.itemsCrafted).toBe(1);
  });

  it('rejects unknown, locked, and under-supplied crafts without side effects', () => {
    const { g } = makeGame();
    expect(g.crafting.enqueue('nope')).toEqual({ ok: false, reason: 'unknown_recipe' });
    g.inventory.add('wood', 9);
    expect(g.crafting.enqueue('charcoal')).toEqual({ ok: false, reason: 'locked' });
    expect(g.crafting.enqueue('rope')).toEqual({ ok: false, reason: 'missing_ingredients' });
    expect(g.inventory.count('wood')).toBe(9);
    expect(g.crafting.getQueue()).toHaveLength(0);
  });

  it('technology unlocks recipes', () => {
    const { g } = makeGame();
    g.inventory.add('wood', 3);
    expect(g.crafting.canCraft('charcoal')).toEqual({ ok: false, reason: 'locked' });
    unlockTechs(g, ['fire_control']);
    expect(g.crafting.listUnlockedRecipes().some((r) => r.id === 'charcoal')).toBe(true);
    expect(g.crafting.canCraft('charcoal')).toEqual({ ok: false, reason: 'missing_station' });
  });

  it('station recipes need a LIT station nearby and pause when the player walks away', () => {
    const { g, player } = makeGame();
    const camp = buildNow(g, 'campfire', 200, 0);
    player.moveTo(201, 0);
    g.inventory.add('raw_fish', 2);
    expect(g.crafting.canCraft('cook_fish')).toEqual({ ok: false, reason: 'missing_station' }); // unlit
    g.inventory.add('wood', 1);
    expect(g.construction.addFuel(camp, g.inventory)).toMatchObject({ ok: true });
    expect(g.crafting.enqueue('cook_fish').ok).toBe(true);
    tick(g, 2);
    player.moveTo(260, 0); // out of range: progress must stall
    tick(g, 30);
    expect(g.inventory.count('cooked_fish')).toBe(0);
    player.moveTo(201, 0);
    tick(g, 3);
    expect(g.inventory.count('cooked_fish')).toBe(1);
  });

  it('campfire goes out when fuel runs out and cooking stops being possible', () => {
    const { g, player } = makeGame();
    const camp = buildNow(g, 'campfire', 200, 0);
    player.moveTo(201, 0);
    g.inventory.add('wood', 1);
    g.construction.addFuel(camp, g.inventory); // 120 s
    expect(g.construction.isLit(camp)).toBe(true);
    for (let i = 0; i < 25; i++) g.construction.update(5);
    expect(g.construction.isLit(camp)).toBe(false);
    g.inventory.add('raw_fish', 1);
    expect(g.crafting.canCraft('cook_fish')).toEqual({ ok: false, reason: 'missing_station' });
  });

  it('queue is bounded and cancel refunds ingredients', () => {
    const { g } = makeGame();
    g.inventory.add('plant_fiber', 18);
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = g.crafting.enqueue('rope');
      if (r.ok) ids.push(r.queueId);
    }
    expect(ids).toHaveLength(5);
    expect(g.crafting.enqueue('rope')).toEqual({ ok: false, reason: 'queue_full' });
    expect(g.inventory.count('plant_fiber')).toBe(3);
    expect(g.crafting.cancel(ids[4] as number)).toBe(true);
    expect(g.inventory.count('plant_fiber')).toBe(6);
    expect(g.crafting.cancel(9999)).toBe(false);
  });

  it('outputs that do not fit wait in a pending tray and are claimed when space appears', () => {
    const { g } = makeGame();
    g.inventory.add('plant_fiber', 3);
    g.inventory.add('stone', 1450); // 29 slots of stone
    expect(g.crafting.enqueue('rope').ok).toBe(true); // frees the fibre slot
    g.inventory.add('stone', 50); // ...and we immediately fill it
    tick(g, 3);
    expect(g.inventory.count('rope')).toBe(0);
    expect(g.crafting.getPending()).toEqual([{ itemId: 'rope', count: 1 }]);
    g.inventory.remove('stone', 50);
    tick(g, 1);
    expect(g.inventory.count('rope')).toBe(1);
    expect(g.crafting.getPending()).toEqual([]);
  });


  it('completes the staged pottery chain: shape, air-dry, then kiln-fire', () => {
    const { g, player } = makeGame();
    unlockTechs(g, ['pottery', 'food_preservation']);
    buildNow(g, 'drying_rack', 200, 0);
    const kiln = buildNow(g, 'kiln', 210, 0);
    g.inventory.add('clay', 2);
    g.inventory.add('charcoal', 1);
    g.inventory.add('wood', 1);
    expect(g.construction.addFuel(kiln, g.inventory)).toMatchObject({ ok: true });

    expect(g.crafting.enqueue('shape_clay_brick').ok).toBe(true);
    tick(g, 5);
    expect(g.inventory.count('wet_clay_brick')).toBe(2);

    player.moveTo(201, 0);
    expect(g.crafting.enqueue('dry_clay_brick').ok).toBe(true);
    tick(g, 45);
    expect(g.inventory.count('wet_clay_brick')).toBe(0);
    expect(g.inventory.count('dried_clay_brick')).toBe(2);

    player.moveTo(211, 0);
    expect(g.crafting.enqueue('fired_brick').ok).toBe(true);
    tick(g, 20);
    expect(g.inventory.count('dried_clay_brick')).toBe(0);
    expect(g.inventory.count('charcoal')).toBe(0);
    expect(g.inventory.count('fired_brick')).toBe(2);
  });

  it('queue state survives a save/load round trip', () => {
    const a = makeGame();
    a.g.inventory.add('plant_fiber', 6);
    a.g.crafting.enqueue('rope');
    a.g.crafting.enqueue('rope');
    tick(a.g, 1);
    const snap = a.saves.snapshot();
    const b = makeGame();
    b.saves.load(snap);
    expect(b.g.crafting.getQueue()).toEqual(a.g.crafting.getQueue());
    tick(b.g, 5);
    expect(b.g.inventory.count('rope')).toBe(2);
  });
});
