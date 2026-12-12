import { describe, expect, it } from 'vitest';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { Inventory } from '../../src/gameplay/inventory/inventory';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { SaveDataError } from '../../src/gameplay/util/errors';

const reg = new ItemRegistry(ITEM_DEFS);
const make = (slots = 4) => new Inventory('t', slots, reg);

describe('Inventory', () => {
  it('stacks up to stackSize then spills into new slots and reports leftovers', () => {
    const inv = make(2);
    expect(inv.add('stone', 60)).toBe(0); // 50 + 10
    expect(inv.count('stone')).toBe(60);
    expect(inv.add('stone', 50)).toBe(10); // only 40 more fit
    expect(inv.count('stone')).toBe(100);
  });

  it('rejects non-positive and fractional counts and unknown items', () => {
    const inv = make();
    expect(() => inv.add('stone', 0)).toThrow(RangeError);
    expect(() => inv.add('stone', 1.5)).toThrow(RangeError);
    expect(() => inv.add('nope', 1)).toThrow(/Unknown item/);
  });

  it('remove is all-or-nothing', () => {
    const inv = make();
    inv.add('wood', 5);
    expect(inv.remove('wood', 6)).toBe(false);
    expect(inv.count('wood')).toBe(5);
    expect(inv.remove('wood', 5)).toBe(true);
    expect(inv.isEmpty()).toBe(true);
  });

  it('removeAll is atomic across several items, including duplicate specs', () => {
    const inv = make();
    inv.add('wood', 3);
    inv.add('stone', 1);
    expect(inv.removeAll([{ itemId: 'wood', count: 2 }, { itemId: 'stone', count: 2 }])).toBe(false);
    expect(inv.count('wood')).toBe(3);
    expect(inv.removeAll([{ itemId: 'wood', count: 1 }, { itemId: 'wood', count: 2 }])).toBe(true);
    expect(inv.count('wood')).toBe(0);
  });

  it('canAddAll accounts for slot competition', () => {
    const inv = make(1);
    expect(inv.canAddAll([{ itemId: 'wood', count: 10 }, { itemId: 'stone', count: 1 }])).toBe(false);
    expect(inv.canAddAll([{ itemId: 'wood', count: 50 }])).toBe(true);
    expect(inv.count('wood')).toBe(0); // dry run must not mutate
  });

  it('tools take a slot each, wear down, and break', () => {
    const inv = make();
    inv.add('stone_axe', 1);
    const best = inv.findBestTool('axe');
    expect(best).toEqual({ slot: 0, tier: 1 });
    let broke = false;
    for (let i = 0; i < 40; i++) broke = inv.damageTool(0, 1);
    expect(broke).toBe(true);
    expect(inv.findBestTool('axe')).toBeNull();
  });

  it('prefers the higher tier tool', () => {
    const inv = make();
    inv.add('stone_axe', 1);
    inv.add('copper_axe', 1);
    expect(inv.findBestTool('axe')?.tier).toBe(2);
  });

  it('containers keep existing at 0 charges and refill', () => {
    const inv = make();
    inv.add('water_skin', 1);
    const slot = inv.findBestTool('container')?.slot ?? -1;
    for (let i = 0; i < 5; i++) expect(inv.useCharge(slot)).toBe(true);
    expect(inv.useCharge(slot)).toBe(false);
    expect(inv.count('water_skin')).toBe(1);
    expect(inv.findBestTool('container')).toBeNull(); // empty skin is not "usable"
    expect(inv.refillContainers()).toBe(5);
    expect(inv.findBestTool('container')).not.toBeNull();
  });

  it('serializes and restores, dropping unknown items with a warning', () => {
    const a = make();
    a.add('wood', 7);
    a.add('stone_axe', 1);
    const state = JSON.parse(JSON.stringify(a.serialize()));
    state.slots[3] = { itemId: 'removed_item', count: 2 };
    const b = make();
    const warnings: string[] = [];
    b.restore(state, warnings);
    expect(b.count('wood')).toBe(7);
    expect(b.count('stone_axe')).toBe(1);
    expect(warnings).toHaveLength(1);
  });

  it('rejects malformed saves without changing contents', () => {
    const inv = make();
    inv.add('wood', 2);
    expect(() => inv.restore({ slots: [{ itemId: 'wood', count: 9999 }] })).toThrow(SaveDataError);
    expect(() => inv.restore({ slots: new Array(10).fill(null) })).toThrow(SaveDataError);
    expect(() => inv.restore('garbage')).toThrow(SaveDataError);
    expect(inv.count('wood')).toBe(2);
  });

  it('notifies listeners with deltas and totals', () => {
    const seen: [string, number, number][] = [];
    const inv = new Inventory('p', 4, reg, (i, d, t) => seen.push([i, d, t]));
    inv.add('wood', 3);
    inv.remove('wood', 1);
    expect(seen).toEqual([['wood', 3, 3], ['wood', -1, 2]]);
  });
});
