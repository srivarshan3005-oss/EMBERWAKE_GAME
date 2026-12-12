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
}
