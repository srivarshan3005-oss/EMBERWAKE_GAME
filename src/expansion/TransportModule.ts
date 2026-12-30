import type { GameContext, GameModule } from '@/shared/contracts/module';
import type { Saveable } from '@/shared/contracts/save';
import { Tokens } from '@/shared/tokens';
import type { IPlayerService } from '@/shared/contracts/player';
import type { WorldService } from '@/world/WorldService';
import { GameplayApiToken } from '@/gameplay/FoundationGameplayModule';
import type { GameplayApi } from '@/gameplay/GameplayModule';
import { Inventory } from '@/gameplay/inventory/inventory';
import { CART_ITEM, CART_SLOTS, CART_SPEED, cartAction, cartBlockedByWater, cartPrompt, keyDisplay } from '@/expansion/transport';

interface TransportSave { version: 1; hitched: boolean; cart: unknown }

/**
 * Handcart: hitching it (the `cart` key) adds a 16-slot container that receives whatever does not fit in the backpack.
 * The cart is slower (no sprint), cannot be pulled into deep water, and cannot be unhitched while it still holds items.
 * Only the local player's cart exists; it is not synchronised in co-op (documented limitation).
 */
export class TransportModule implements GameModule, Saveable {
  readonly id = 'transport';
  readonly dependsOn = ['world', 'player', 'input', 'game', 'save', 'gameplay'] as const;
  readonly saveId = 'transport';
  readonly saveVersion = 1;
  private ctx!: GameContext;
  private world!: WorldService;
  private player!: IPlayerService;
  private gameplay!: GameplayApi;
  private cart!: Inventory;
  private hitchedFlag = false;
  private lastSafe = { x: 0, z: 0 };
  private lastHint: string | null = null;
  private lastBlockToast = -Infinity;
  private clock = 0;

  get hitched(): boolean { return this.hitchedFlag; }
  /** Total items currently in the cart. */
  get load(): number { let n = 0; for (const s of this.cart.getSlots()) if (s) n += s.count; return n; }
  get cartInventory(): Inventory { return this.cart; }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    this.world = ctx.services.get(Tokens.World) as WorldService;
    this.player = ctx.services.get(Tokens.Player);
    this.gameplay = ctx.services.get(GameplayApiToken);
    this.cart = new Inventory('cart:player', CART_SLOTS, this.gameplay.items);
    ctx.services.get(Tokens.Save).register(this);
  }

  fixedUpdate(dt: number): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    this.clock += dt;
    if (this.hitchedFlag) this.guardWater();
    this.publishHint();
  }

  /** Key edges are read once per rendered frame: wasPressed() stays true all frame and fixedUpdate may run several ticks. */
  update(): void {
    if (this.ctx.services.get(Tokens.Game).phase !== 'playing') return;
    if (this.ctx.services.get(Tokens.Input).wasPressed('cart')) this.press();
  }

  /** The hitch key: hitch, unload into the backpack, or unhitch, whichever applies. */
  press(): void {
    const action = cartAction(this.hitchedFlag, this.gameplay.inventory.count(CART_ITEM), this.load);
    if (action === null) { this.toast('You need a handcart: research Wheel and Axle, then build one at a workbench.', 'info'); return; }
    if (action === 'hitch') {
      if (!this.gameplay.inventory.remove(CART_ITEM, 1)) return;
      this.setHitched(true);
      this.toast('Handcart hitched: 16 extra slots catch what your pack cannot hold. You move slower and cannot sprint or enter deep water.', 'success');
    } else if (action === 'unload') {
      const inv = this.gameplay.inventory;
      inv.overflow = null; // move cart contents into the pack itself, never back into the cart
      let moved = 0;
      for (const s of this.cart.getSlots()) {
        if (!s) continue;
        const { itemId, count } = s;
        const fit = count - inv.add(itemId, count);
        if (fit > 0) { this.cart.remove(itemId, fit); moved += fit; }
      }
      inv.overflow = this.cart;
      this.toast(this.load > 0 ? `Unloaded ${moved}; ${this.load} still in the cart (make room in your pack).` : `Unloaded ${moved} item${moved === 1 ? '' : 's'}. The cart is empty.`, this.load > 0 ? 'warning' : 'success');
    } else {
      const inv = this.gameplay.inventory;
      inv.overflow = null;
      if (inv.add(CART_ITEM, 1) > 0) { inv.overflow = this.cart; this.toast('Make room in your pack to take the handcart back.', 'warning'); return; }
      this.setHitched(false);
      this.toast('Handcart unhitched and stowed.', 'info');
    }
  }

  private setHitched(on: boolean): void {
    this.hitchedFlag = on;
    this.gameplay.inventory.overflow = on ? this.cart : null;
    this.player.setSpeedModifier('cart', on ? CART_SPEED : 1);
    this.player.setSprintBlocked('cart', on);
    if (on) this.lastSafe = { x: this.player.position.x, z: this.player.position.z };
    // Refresh the prompt immediately instead of waiting for the next fixed tick.
    this.publishHint();
  }

  private waterDepth(x: number, z: number): number { return this.world.waterLevel - this.world.getHeightAt(x, z); }

  /** The cart cannot be hauled into deep water: the player is put back at the last dry spot. */
  private guardWater(): void {
    const p = this.player.position;
    if (cartBlockedByWater(this.waterDepth(p.x, p.z))) {
      this.player.teleportTo(this.lastSafe.x, this.lastSafe.z);
      if (this.clock - this.lastBlockToast > 3) {
        this.lastBlockToast = this.clock;
        this.toast('The handcart cannot cross deep water. Unhitch it and take the skiff, or find a ford.', 'warning');
      }
    } else {
      this.lastSafe = { x: p.x, z: p.z };
    }
  }

  private publishHint(): void {
    const action = cartAction(this.hitchedFlag, this.gameplay.inventory.count(CART_ITEM), this.load);
    const text = action ? cartPrompt(action, this.load) : null;
    const input = this.ctx.services.get(Tokens.Input) as unknown as { keyCodes?: (a: string) => string[] };
    const code = input.keyCodes?.('cart')[0];
    const key = code ? keyDisplay(code) : undefined;
    const signature = `${text ?? ''}|${key ?? ''}`;
    if (signature !== this.lastHint) { this.lastHint = signature; this.ctx.events.emit('transport:hint', key ? { text, key } : { text }); }
  }

  private toast(message: string, kind: 'info' | 'success' | 'warning'): void { this.ctx.events.emit('ui:toast', { message, kind }); }

  serialize(): TransportSave { return { version: 1, hitched: this.hitchedFlag, cart: this.cart.serialize() }; }

  deserialize(raw: unknown): void {
    this.setHitched(false);
    this.cart.restore({ slots: [] });
    if (!raw || typeof raw !== 'object') return;
    const data = raw as Partial<TransportSave>;
    const warnings: string[] = [];
    try { this.cart.restore(data.cart ?? { slots: [] }, warnings); } catch { this.cart.restore({ slots: [] }); }
    if (data.hitched === true) this.setHitched(true);
  }

  reset(): void { this.setHitched(false); this.cart.restore({ slots: [] }); }

  dispose(): void { this.setHitched(false); }
}
