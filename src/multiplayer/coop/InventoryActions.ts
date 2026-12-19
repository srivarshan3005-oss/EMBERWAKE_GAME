import type { ActionResult, GameplayApi } from '@/gameplay/GameplayModule';
import type { SharedAction } from '../DuoProtocol';

export type InventoryActionType = 'equip' | 'unequip' | 'deposit' | 'withdraw' | 'discard' | 'consume';
export type InventorySharedAction = Extract<SharedAction, { type: InventoryActionType }>;

export function isInventoryAction(a: SharedAction): a is InventorySharedAction {
  return a.type === 'equip' || a.type === 'unequip' || a.type === 'deposit' || a.type === 'withdraw' || a.type === 'discard' || a.type === 'consume';
}

export interface InventoryActionOutcome {
  ok: boolean;
  detail: string;
  /** True when the requesting guest's worn clothing changed and must be re-sent to them (and only them). */
  equipmentChanged: boolean;
  /** Set when a guest consumed an item: the host removed it and the guest must now apply its effect. */
  consumedItemId?: string;
}

const words = (reason: string): string => reason.replace(/_/g, ' ');

/**
 * Host-side execution of a guest's inventory request. `as` runs a callback with the guest's replicated position
 * as the acting position so range checks use the guest, not the host. Clothing is held in the host's per-peer
 * ledger, so a worn item has left the shared pack and cannot be worn by two players.
 */
export function runInventoryAction(
  gameplay: GameplayApi,
  peerId: string,
  targetId: string,
  action: InventorySharedAction,
  as: <T>(fn: () => T) => T,
): InventoryActionOutcome {
  const fromResult = (r: ActionResult, done: string): InventoryActionOutcome =>
    r.ok ? { ok: true, detail: done, equipmentChanged: false } : { ok: false, detail: words(r.reason), equipmentChanged: false };
  switch (action.type) {
    case 'equip': {
      const r = gameplay.peerEquipment.equip(peerId, action.itemId);
      return r.ok ? { ok: true, detail: `${action.itemId.replace(/_/g, ' ')} equipped`, equipmentChanged: true } : { ok: false, detail: words(r.reason), equipmentChanged: false };
    }
    case 'unequip': {
      const r = gameplay.peerEquipment.unequip(peerId, action.slot);
      return r.ok ? { ok: true, detail: `${r.itemId.replace(/_/g, ' ')} removed`, equipmentChanged: true } : { ok: false, detail: words(r.reason), equipmentChanged: false };
    }
    case 'deposit': return fromResult(as(() => gameplay.transferToStorage(targetId, action.itemId, action.count)), 'stored');
    case 'withdraw': return fromResult(as(() => gameplay.takeFromStorage(targetId, action.itemId, action.count)), 'withdrawn');
    case 'consume': {
      // The host owns the shared pack, so it removes the item; the guest applies the effect to their own vitals.
      if (!gameplay.items.has(action.itemId) || !gameplay.items.get(action.itemId).consumable) return { ok: false, detail: 'not consumable', equipmentChanged: false };
      if (!gameplay.inventory.remove(action.itemId, 1)) return { ok: false, detail: 'missing item', equipmentChanged: false };
      return { ok: true, detail: 'consumed', equipmentChanged: false, consumedItemId: action.itemId };
    }
    case 'discard': return fromResult(gameplay.discardItem(action.itemId, action.count), 'discarded');
  }
}
