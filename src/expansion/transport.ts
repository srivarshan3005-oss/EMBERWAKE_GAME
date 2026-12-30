/** Pure rules for the player's transport: the skiff (research-gated) and the handcart. No engine imports so they are unit-testable. */

export const SKIFF_TECH = 'woodworking';
export const CART_TECH = 'wheel_and_axle';
export const CART_ITEM = 'handcart';
/** Extra slots the hitched cart adds. This is the whole bonus: it cannot hold more than this. */
export const CART_SLOTS = 16;
export const CART_SPEED = 0.85;
/** The cart is stopped before the water is this deep (metres below the surface); the skiff or a ford is needed beyond. */
export const CART_MAX_WATER_DEPTH = 0.6;

export interface CartState { hitched: boolean; contents: unknown }
export type CartAction = 'hitch' | 'unload' | 'unhitch';

export function skiffAccess(isResearched: (techId: string) => boolean): { ok: true } | { ok: false; message: string } {
  return isResearched(SKIFF_TECH) ? { ok: true } : { ok: false, message: 'The skiff needs joinery you have not learned yet. Research "Woodworking" at a research table.' };
}

/** What the hitch key does right now. `null` means the key has nothing to do (no cart in the pack and none hitched). */
export function cartAction(hitched: boolean, cartItemCount: number, cartLoad: number): CartAction | null {
  if (hitched) return cartLoad > 0 ? 'unload' : 'unhitch';
  return cartItemCount > 0 ? 'hitch' : null;
}

export function cartPrompt(action: CartAction, cartLoad: number): string {
  if (action === 'hitch') return 'Hitch handcart';
  if (action === 'unload') return `Unload handcart (${cartLoad} item${cartLoad === 1 ? '' : 's'})`;
  return 'Unhitch handcart';
}

export function cartBlockedByWater(depth: number): boolean { return depth >= CART_MAX_WATER_DEPTH; }

/** Short label for a KeyboardEvent.code, as shown in prompts ("Backslash" -> "\\", "KeyX" -> "X"). */
export function keyDisplay(code: string): string {
  const named: Record<string, string> = { Backslash: '\\', Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`', BracketLeft: '[', BracketRight: ']', Space: 'Space' };
  if (named[code]) return named[code];
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}
