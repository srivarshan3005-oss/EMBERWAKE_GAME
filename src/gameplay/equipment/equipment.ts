import type { ItemDef, ItemRegistry, WearSlot } from '../inventory/items';
import type { Inventory } from '../inventory/inventory';
import { SaveDataError, asRecord, asString } from '../util/errors';

export const WEAR_SLOTS: readonly WearSlot[] = ['head', 'body', 'feet'];
/** Body temperature the clothing model aims for; clothing never pushes effective temperature past it. */
export const COMFORT_C = 18;

export type EquipResult = { ok: true; replaced?: string } | { ok: false; reason: 'not_wearable' | 'missing_item' | 'unknown_item' };
export type UnequipResult = { ok: true; itemId: string } | { ok: false; reason: 'invalid_slot' | 'nothing_equipped' | 'inventory_full' };

/**
 * Per-player worn clothing. Worn items leave the inventory (so they can never be duplicated) and re-enter it on removal.
 * Clothing only insulates against cold: it adds warmth up to the comfort temperature and never causes overheating.
 */
export class EquipmentSystem {
  private worn: Partial<Record<WearSlot, string>> = {};

  constructor(private readonly items: ItemRegistry, private readonly inventory: Inventory) {}

  getEquipped(): Readonly<Partial<Record<WearSlot, string>>> {
    return this.worn;
  }

  equip(itemId: string): EquipResult {
    if (!this.items.has(itemId)) return { ok: false, reason: 'unknown_item' };
    const wear = this.items.get(itemId).wear;
    if (!wear) return { ok: false, reason: 'not_wearable' };
    if (!this.inventory.has(itemId)) return { ok: false, reason: 'missing_item' };
    const previous = this.worn[wear.slot];
    this.inventory.remove(itemId, 1);
    if (previous) this.inventory.add(previous, 1); // a slot was just freed, and worn items have stack size 1
    this.worn[wear.slot] = itemId;
    return previous ? { ok: true, replaced: previous } : { ok: true };
  }

  unequip(slot: WearSlot): UnequipResult {
    if (!WEAR_SLOTS.includes(slot)) return { ok: false, reason: 'invalid_slot' };
    const itemId = this.worn[slot];
    if (!itemId) return { ok: false, reason: 'nothing_equipped' };
    if (!this.inventory.canAdd(itemId, 1)) return { ok: false, reason: 'inventory_full' };
    this.inventory.add(itemId, 1);
    delete this.worn[slot];
    return { ok: true, itemId };
  }

  private defs(): ItemDef[] {
    return Object.values(this.worn).map((id) => this.items.get(id as string));
  }

  /** Raw insulation of everything worn, in degrees C. */
  totalWarmthC(): number {
    return this.defs().reduce((n, d) => n + (d.wear?.warmthC ?? 0), 0);
  }

  /** Warmth that actually helps at this ambient temperature (0 when it is already comfortable). */
  warmthBonusC(ambientC: number): number {
    if (ambientC >= COMFORT_C) return 0;
    return Math.min(this.totalWarmthC(), COMFORT_C - ambientC);
  }

  hasRainProtection(): boolean {
    return this.defs().some((d) => d.wear?.rainproof === true);
  }

  serialize(): { worn: Partial<Record<WearSlot, string>> } {
    return { worn: { ...this.worn } };
  }

  /** Missing data (older saves) clears equipment. Unknown or mis-slotted ids are dropped with a warning. */
  restore(data: unknown, warnings?: string[]): void {
    const next: Partial<Record<WearSlot, string>> = {};
    if (data !== undefined && data !== null) {
      const worn = asRecord(asRecord(data, 'equipment').worn, 'equipment.worn');
      for (const slot of WEAR_SLOTS) {
        if (worn[slot] === undefined) continue;
        const id = asString(worn[slot], `equipment.${slot}`);
        if (!this.items.has(id) || this.items.get(id).wear?.slot !== slot) {
          warnings?.push(`dropped invalid equipment "${id}" in slot ${slot}`);
          continue;
        }
        next[slot] = id;
      }
    }
    this.worn = next;
  }
}
export { SaveDataError };

/**
 * Host-side ledger of clothing worn by connected guests. Worn items are removed from the shared pack
 * when equipped (so two players can never wear the same item) and returned when the guest takes them off or leaves.
 * Each guest only ever receives their own entry.
 */
export class PeerEquipmentLedger {
  private readonly peers = new Map<string, EquipmentSystem>();

  constructor(private readonly items: ItemRegistry, private readonly inventory: Inventory) {}

  private of(peerId: string): EquipmentSystem {
    let e = this.peers.get(peerId);
    if (!e) { e = new EquipmentSystem(this.items, this.inventory); this.peers.set(peerId, e); }
    return e;
  }

  equip(peerId: string, itemId: string): EquipResult { return this.of(peerId).equip(itemId); }
  unequip(peerId: string, slot: WearSlot): UnequipResult { return this.of(peerId).unequip(slot); }
  worn(peerId: string): Readonly<Partial<Record<WearSlot, string>>> { return this.peers.get(peerId)?.getEquipped() ?? {}; }
  serializeFor(peerId: string): { worn: Partial<Record<WearSlot, string>> } { return this.of(peerId).serialize(); }

  /** Returns everything a leaving guest wore to the shared pack. Items that do not fit stay in the ledger (never lost). */
  release(peerId: string): { returned: number; kept: number } {
    const e = this.peers.get(peerId);
    if (!e) return { returned: 0, kept: 0 };
    let returned = 0;
    for (const slot of WEAR_SLOTS) if (e.unequip(slot).ok) returned++;
    const kept = Object.keys(e.getEquipped()).length;
    if (kept === 0) this.peers.delete(peerId);
    return { returned, kept };
  }

  /** Every item currently held in trust (for saving the host's world without losing guests' clothing). */
  heldItems(): string[] {
    return [...this.peers.values()].flatMap((e) => Object.values(e.getEquipped()) as string[]);
  }

  releaseAll(): void {
    for (const id of [...this.peers.keys()]) this.release(id);
  }
}
