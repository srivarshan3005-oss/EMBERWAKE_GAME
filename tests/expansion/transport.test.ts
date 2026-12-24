import { describe, expect, it } from 'vitest';
import { ITEM_DEFS } from '../../src/gameplay/data/items';
import { Inventory } from '../../src/gameplay/inventory/inventory';
import { ItemRegistry } from '../../src/gameplay/inventory/items';
import { keyDisplay, CART_ITEM, CART_SLOTS, CART_TECH, SKIFF_TECH, cartAction, cartBlockedByWater, cartPrompt, skiffAccess } from '../../src/expansion/transport';
import { RECIPE_DEFS } from '../../src/gameplay/data/recipes';

const reg = new ItemRegistry(ITEM_DEFS);


describe('skiff research gate', () => {
  it('refuses without Woodworking and allows with it', () => {
    expect(skiffAccess(() => false)).toMatchObject({ ok: false });
    expect(skiffAccess((id) => id === SKIFF_TECH)).toEqual({ ok: true });
    expect(SKIFF_TECH).toBe('woodworking');
  });
});

describe('handcart rules', () => {
  it('has an item and a recipe unlocked by Wheel and Axle', () => {
    expect(reg.has(CART_ITEM)).toBe(true);
    expect(reg.get(CART_ITEM).stackSize).toBe(1);
    const recipe = RECIPE_DEFS.find((r) => r.id === 'handcart');
    expect(recipe?.requiredTech).toBe(CART_TECH);
  });
  it('picks the right action and prompt for the hitch key', () => {
    expect(cartAction(false, 0, 0)).toBeNull();
    expect(cartAction(false, 1, 0)).toBe('hitch');
    expect(cartAction(true, 0, 5)).toBe('unload');
    expect(cartAction(true, 0, 0)).toBe('unhitch');
    expect(cartPrompt('hitch', 0)).toBe('Hitch handcart');
    expect(cartPrompt('unload', 1)).toBe('Unload handcart (1 item)');
    expect(cartPrompt('unload', 7)).toBe('Unload handcart (7 items)');
    expect(cartPrompt('unhitch', 0)).toBe('Unhitch handcart');
  });
  it('blocks deep water but not a shallow ford', () => {
    expect(cartBlockedByWater(0.2)).toBe(false);
    expect(cartBlockedByWater(0.6)).toBe(true);
    expect(cartBlockedByWater(3)).toBe(true);
  });
});

describe('cart as overflow container (no duplication, hard capacity)', () => {
  it('receives only what the pack cannot hold, and conserves every item', () => {
    const pack = new Inventory('pack', 2, reg);
    const cart = new Inventory('cart', CART_SLOTS, reg);
    pack.overflow = cart;
    const total = 2 * 50 + CART_SLOTS * 50; // stone stacks to 50
    const leftover = pack.add('stone', total + 37);
    expect(leftover).toBe(37); // exactly the excess, nothing more is invented
    expect(pack.count('stone') + cart.count('stone')).toBe(total);
    expect(pack.count('stone')).toBe(100);
  });
  it('is not used while the pack has room, and canAddAll includes the cart', () => {
    const pack = new Inventory('pack', 1, reg);
    const cart = new Inventory('cart', 2, reg);
    pack.overflow = cart;
    pack.add('stone', 10);
    expect(cart.count('stone')).toBe(0);
    expect(pack.canAddAll([{ itemId: 'stone', count: 140 }])).toBe(true);
    expect(pack.canAddAll([{ itemId: 'stone', count: 141 }])).toBe(false);
    expect(pack.count('stone')).toBe(10); // the dry run changed nothing
  });
  it('without a cart the pack keeps its old behaviour', () => {
    const pack = new Inventory('pack', 1, reg);
    expect(pack.add('stone', 70)).toBe(20);
    expect(pack.canAddAll([{ itemId: 'stone', count: 51 }])).toBe(false);
  });
  it('cart contents round-trip through serialize/restore', () => {
    const cart = new Inventory('cart', CART_SLOTS, reg);
    cart.add('wood', 33); cart.add('stone', 12);
    const copy = new Inventory('cart', CART_SLOTS, reg);
    copy.restore(JSON.parse(JSON.stringify(cart.serialize())));
    expect(copy.count('wood')).toBe(33);
    expect(copy.count('stone')).toBe(12);
  });
});

describe('keyDisplay', () => {
  it('shows readable labels for the cart key and common codes', () => {
    expect(keyDisplay('Backslash')).toBe('\\');
    expect(keyDisplay('Equal')).toBe('=');
    expect(keyDisplay('KeyX')).toBe('X');
    expect(keyDisplay('Digit5')).toBe('5');
  });
});
