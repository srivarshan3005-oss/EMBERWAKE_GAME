import { describe, expect, it } from 'vitest';
import { isSharedAction, parseDuoPacket, type SharedAction } from '../../src/multiplayer/DuoProtocol';
import { installGuestProxies } from '../../src/multiplayer/coop/GuestProxies';
import { isInventoryAction, runInventoryAction, type InventorySharedAction } from '../../src/multiplayer/coop/InventoryActions';
import { buildNow, makeGame, unlockTechs } from '../helpers/gameHelpers';

const J = (v: unknown): string => JSON.stringify(v);
const direct = <T,>(fn: () => T): T => fn();

describe('co-op inventory protocol validation', () => {
  it('accepts well-formed equip/unequip/deposit/withdraw/discard/consume requests', () => {
    for (const a of [
      { type: 'equip', itemId: 'hide_wrap' }, { type: 'unequip', slot: 'body' }, { type: 'consume', itemId: 'cooked_fish' },
      { type: 'deposit', itemId: 'stone', count: 5 }, { type: 'withdraw', itemId: 'stone', count: 9999 }, { type: 'discard', itemId: 'stone', count: 1 },
    ]) expect(isSharedAction(a)).toBe(true);
  });

  it('rejects bad counts, slots, extra fields and non-strings', () => {
    for (const bad of [
      { type: 'deposit', itemId: 'stone', count: 0 }, { type: 'deposit', itemId: 'stone', count: -3 }, { type: 'discard', itemId: 'stone', count: 1.5 },
      { type: 'withdraw', itemId: 'stone', count: 10_000 }, { type: 'withdraw', itemId: 'stone', count: '5' }, { type: 'discard', itemId: 'stone', count: Number.NaN },
      { type: 'discard', itemId: 'stone', count: Infinity }, { type: 'deposit', itemId: 'stone' }, { type: 'deposit', count: 3 }, { type: 'deposit', itemId: 'x'.repeat(200), count: 1 },
      { type: 'unequip', slot: 'hands' }, { type: 'unequip', slot: 7 }, { type: 'unequip' }, { type: 'equip' }, { type: 'equip', itemId: 5 },
      { type: 'equip', itemId: 'hide_wrap', slot: 'body' }, { type: 'consume', itemId: 'stone', count: 99 }, { type: 'discard', itemId: '', count: 1 },
    ]) expect(isSharedAction(bad), JSON.stringify(bad)).toBe(false);
  });

  it('parses the private equipment/consumed packets and rejects forged shapes', () => {
    expect(parseDuoPacket(J({ v: 1, t: 'equipment', worn: { body: 'hide_wrap', head: 'fiber_hood' } }))).not.toBeNull();
    expect(parseDuoPacket(J({ v: 1, t: 'equipment', worn: {} }))).not.toBeNull();
    for (const bad of [
      { v: 1, t: 'equipment' }, { v: 1, t: 'equipment', worn: null }, { v: 1, t: 'equipment', worn: { hands: 'x' } },
      { v: 1, t: 'equipment', worn: { body: 7 } }, { v: 1, t: 'equipment', worn: { body: 'y'.repeat(100) } },
      { v: 1, t: 'equipment', worn: { head: 'a', body: 'b', feet: 'c', extra: 'd' } }, { v: 1, t: 'consumed' }, { v: 1, t: 'consumed', itemId: 3 },
    ]) expect(parseDuoPacket(JSON.stringify(bad)), JSON.stringify(bad)).toBeNull();
    expect(parseDuoPacket(J({ v: 1, t: 'consumed', itemId: 'bandage' }))).not.toBeNull();
  });
});

describe('host-side handling of guest inventory requests', () => {
  it('keeps every guest\'s clothing separate and removes it from the shared pack', () => {
    const { g } = makeGame();
    g.inventory.add('hide_wrap', 2);
    g.inventory.add('hide_boots', 1);
    expect(runInventoryAction(g, 'ann', 'world', { type: 'equip', itemId: 'hide_wrap' }, direct)).toMatchObject({ ok: true, equipmentChanged: true });
    expect(runInventoryAction(g, 'ben', 'world', { type: 'equip', itemId: 'hide_wrap' }, direct)).toMatchObject({ ok: true, equipmentChanged: true });
    expect(runInventoryAction(g, 'cy', 'world', { type: 'equip', itemId: 'hide_wrap' }, direct)).toMatchObject({ ok: false, detail: 'missing item', equipmentChanged: false });
    expect(runInventoryAction(g, 'ann', 'world', { type: 'equip', itemId: 'hide_boots' }, direct).ok).toBe(true);
    expect(g.peerEquipment.worn('ann')).toEqual({ body: 'hide_wrap', feet: 'hide_boots' });
    expect(g.peerEquipment.worn('ben')).toEqual({ body: 'hide_wrap' });
    expect(g.peerEquipment.worn('cy')).toEqual({});
    expect(g.equipment.getEquipped()).toEqual({}); // the host's own clothing is untouched
    expect(g.inventory.count('hide_wrap') + g.inventory.count('hide_boots')).toBe(0);
    expect(runInventoryAction(g, 'ann', 'world', { type: 'unequip', slot: 'head' }, direct)).toMatchObject({ ok: false, detail: 'nothing equipped' });
    expect(runInventoryAction(g, 'ann', 'world', { type: 'unequip', slot: 'body' }, direct)).toMatchObject({ ok: true, equipmentChanged: true });
    expect(g.inventory.count('hide_wrap')).toBe(1);
  });

  it('rejects equipping non-wearables and unknown items without side effects', () => {
    const { g } = makeGame();
    g.inventory.add('stone', 3);
    const before = JSON.stringify(g.inventory.serialize());
    expect(runInventoryAction(g, 'ann', 'world', { type: 'equip', itemId: 'stone' }, direct).ok).toBe(false);
    expect(runInventoryAction(g, 'ann', 'world', { type: 'equip', itemId: 'ghost' }, direct).ok).toBe(false);
    expect(JSON.stringify(g.inventory.serialize())).toBe(before);
  });

  it('storage deposit/withdraw use the guest\'s position for range and conserve items', () => {
    const { g, player } = makeGame();
    unlockTechs(g, ['communal_hearth']);
    const chest = buildNow(g, 'storage_chest', 10, 10);
    g.inventory.add('stone', 20);
    player.moveTo(500, 500); // the HOST is far away; the guest stands at the chest
    const guestAt = <T,>(fn: () => T): T => { player.moveTo(10, 10); try { return fn(); } finally { player.moveTo(500, 500); } };
    const far = <T,>(fn: () => T): T => fn();
    expect(runInventoryAction(g, 'ann', chest, { type: 'deposit', itemId: 'stone', count: 8 }, guestAt)).toMatchObject({ ok: true });
    expect(runInventoryAction(g, 'ann', chest, { type: 'deposit', itemId: 'stone', count: 8 }, far)).toMatchObject({ ok: false, detail: 'out of range' });
    expect(runInventoryAction(g, 'ann', chest, { type: 'withdraw', itemId: 'stone', count: 9 }, guestAt)).toMatchObject({ ok: false, detail: 'missing item' });
    expect(runInventoryAction(g, 'ann', chest, { type: 'withdraw', itemId: 'stone', count: 3 }, guestAt)).toMatchObject({ ok: true });
    expect(g.inventory.count('stone') + (g.construction.getStorage(chest)?.count('stone') ?? 0)).toBe(20);
    expect(runInventoryAction(g, 'ann', 'not-a-structure', { type: 'deposit', itemId: 'stone', count: 1 }, guestAt)).toMatchObject({ ok: false, detail: 'unknown structure' });
    const camp = buildNow(g, 'campfire', 25, 25);
    expect(runInventoryAction(g, 'ann', camp, { type: 'deposit', itemId: 'stone', count: 1 }, guestAt)).toMatchObject({ ok: false, detail: 'not storage' });
  });

  it('discard and consume operate on the shared pack exactly once', () => {
    const { g } = makeGame();
    g.inventory.add('stone', 6);
    g.inventory.add('cooked_fish', 1);
    expect(runInventoryAction(g, 'ann', 'world', { type: 'discard', itemId: 'stone', count: 7 }, direct)).toMatchObject({ ok: false });
    expect(runInventoryAction(g, 'ann', 'world', { type: 'discard', itemId: 'stone', count: 6 }, direct)).toMatchObject({ ok: true });
    expect(g.inventory.count('stone')).toBe(0);
    expect(runInventoryAction(g, 'ann', 'world', { type: 'consume', itemId: 'stone' }, direct)).toMatchObject({ ok: false, detail: 'not consumable' });
    const first = runInventoryAction(g, 'ann', 'world', { type: 'consume', itemId: 'cooked_fish' }, direct);
    expect(first).toMatchObject({ ok: true, consumedItemId: 'cooked_fish' });
    expect(g.inventory.count('cooked_fish')).toBe(0);
    // A second request for the same (now gone) item cannot duplicate the meal.
    expect(runInventoryAction(g, 'bob', 'world', { type: 'consume', itemId: 'cooked_fish' }, direct)).toMatchObject({ ok: false, detail: 'missing item' });
  });

  it('classifies only the five inventory request types', () => {
    const inv: SharedAction[] = [{ type: 'equip', itemId: 'a' }, { type: 'unequip', slot: 'head' }, { type: 'deposit', itemId: 'a', count: 1 }, { type: 'withdraw', itemId: 'a', count: 1 }, { type: 'discard', itemId: 'a', count: 1 }, { type: 'consume', itemId: 'a' }];
    expect(inv.every(isInventoryAction)).toBe(true);
    expect(isInventoryAction({ type: 'repair' })).toBe(false);
    const x: InventorySharedAction = { type: 'consume', itemId: 'a' };
    expect(x.type).toBe('consume');
  });
});

describe('guest proxies for inventory', () => {
  const setup = () => {
    const t = makeGame();
    const sent: { target: string; action: SharedAction }[] = [];
    const undo = installGuestProxies(t.g, undefined, (target, action) => { sent.push({ target, action }); return true; }, () => 0);
    return { ...t, sent, undo };
  };

  it('validates locally, then sends exactly one request to the host and changes nothing locally', () => {
    const { g, sent } = setup();
    g.inventory.add('hide_wrap', 1);
    g.inventory.add('stone', 5);
    g.inventory.add('cooked_fish', 1);
    expect(g.equipment.equip('hide_wrap')).toEqual({ ok: true });
    expect(g.equipment.equip('stone')).toEqual({ ok: false, reason: 'not_wearable' });
    expect(g.equipment.equip('hide_boots')).toEqual({ ok: false, reason: 'missing_item' });
    expect(g.transferToStorage('chest-1', 'stone', 3)).toEqual({ ok: true });
    expect(g.takeFromStorage('chest-1', 'stone', 3)).toEqual({ ok: true });
    expect(g.discardItem('stone', 2)).toEqual({ ok: true });
    expect(g.consume('cooked_fish')).toEqual({ ok: true });
    expect(sent.map((s) => s.action.type)).toEqual(['equip', 'deposit', 'withdraw', 'discard', 'consume']);
    expect(sent.every((s) => isSharedAction(s.action))).toBe(true);
    // The pack and vitals are untouched until the host's authoritative state arrives.
    expect(g.inventory.count('hide_wrap')).toBe(1);
    expect(g.inventory.count('stone')).toBe(5);
    expect(g.inventory.count('cooked_fish')).toBe(1);
    expect(g.equipment.getEquipped()).toEqual({});
  });

  it('never sends invalid requests', () => {
    const { g, sent } = setup();
    g.inventory.add('stone', 2);
    expect(g.discardItem('stone', 3)).toEqual({ ok: false, reason: 'missing_item' });
    expect(g.discardItem('stone', 0)).toEqual({ ok: false, reason: 'invalid_count' });
    expect(g.transferToStorage('c', 'stone', 10_000)).toEqual({ ok: false, reason: 'invalid_count' });
    expect(g.consume('stone')).toEqual({ ok: false, reason: 'not_consumable' });
    expect(g.equipment.unequip('head')).toEqual({ ok: false, reason: 'nothing_equipped' });
    expect(sent).toEqual([]);
  });

  it('guest queue cancel cannot refund a local copy, and removing the proxies restores offline behaviour', () => {
    const { g, undo } = setup();
    g.inventory.add('hide', 3); g.inventory.add('rope', 1);
    const q = g.crafting.getQueue();
    expect(q).toEqual([]);
    expect(g.crafting.cancel(1)).toBe(false);
    undo();
    g.inventory.add('hide_wrap', 1);
    expect(g.equipment.equip('hide_wrap')).toEqual({ ok: true }); // real local equip again
    expect(g.equipment.getEquipped().body).toBe('hide_wrap');
  });

  it('the host-sent worn mirror is applied locally and kept across shared-state restores', () => {
    const { g } = setup();
    g.equipment.restore({ worn: { body: 'hide_wrap' } }); // what the 'equipment' packet handler does
    expect(g.equipment.getEquipped().body).toBe('hide_wrap');
    const shared = g.serializeSharedState();
    g.restoreSharedState(shared);
    expect(g.equipment.getEquipped().body).toBe('hide_wrap');
    g.equipment.restore({ worn: { body: 'stone' } }); // forged: wrong item for the slot is dropped
    expect(g.equipment.getEquipped()).toEqual({});
  });
});
