export type StandardAction =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'sprint'
  | 'interact'
  | 'toggleView'
  | 'pause'
  | 'debug'
  // Reserved keys; the Foundation only binds them. Owning teams implement the panels.
  | 'inventory'
  | 'crafting'
  | 'journal'
  | 'map'
  | 'research';

export type ActionId = StandardAction | (string & Record<never, never>);

export interface IInputService {
  isDown(action: ActionId): boolean;
  /** True on the frame the action went down. */
  wasPressed(action: ActionId): boolean;
  /** Movement axes in [-1, 1]: x = right, y = forward. Keyboard and touch combined. */
  readonly move: Readonly<{ x: number; y: number }>;
  /** Accumulated look delta since last call (radians). Resets on read. */
  consumeLook(): { dx: number; dy: number };
  /** Accumulated zoom delta since last call. Resets on read. */
  consumeZoom(): number;
  /** Add key codes (KeyboardEvent.code) to an action. Additive; never removes existing bindings. */
  bind(action: ActionId, codes: readonly string[]): void;
  /** When false, only `pause` and `debug` report input. Menus/panels use this. */
  setGameplayEnabled(enabled: boolean): void;
  readonly gameplayEnabled: boolean;
  readonly isTouch: boolean;
  /** Player key remapping (settings layer). Optional so lightweight test doubles stay valid. */
  applyBindings?(custom: Readonly<Record<string, readonly string[]>>): void;
  resetBindings?(): void;
  keyCodes?(action: ActionId): string[];
}

/**
 * Who currently owns the player's input. `gameplay` and `spectate` deliver movement/look/actions to the
 * simulation; every other context only keeps `pause` and `debug` alive.
 */
export type InputContextId = 'gameplay' | 'menu' | 'dead' | 'spectate' | 'cinematic' | 'panel';

export interface IInputRouter {
  readonly active: InputContextId;
  readonly gameplayActive: boolean;
  /** The context the game flow wants when no overlay owner is active. */
  setBase(context: InputContextId): void;
  /** A panel, cinematic or minigame takes input; the most recent owner wins. Re-pushing moves the owner on top. */
  push(owner: string, context: InputContextId): void;
  pop(owner: string): void;
}
