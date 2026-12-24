import type { ActionId, IInputService } from '@/shared/contracts/input';

export const DEFAULT_BINDINGS: Readonly<Record<string, readonly string[]>> = {
  moveForward: ['KeyW', 'ArrowUp'],
  moveBack: ['KeyS', 'ArrowDown'],
  moveLeft: ['KeyA', 'ArrowLeft'],
  moveRight: ['KeyD', 'ArrowRight'],
  jump: ['Space', 'Touch:jump'],
  sprint: ['ShiftLeft', 'ShiftRight', 'Touch:sprint'],
  interact: ['KeyE', 'Touch:interact'],
  toggleView: ['KeyV', 'Touch:view'],
  /** Hitch / unload / unhitch the handcart. */
  cart: ['Backslash', 'Equal', 'Touch:cart'],
  pause: ['Escape', 'KeyP', 'Touch:pause'],
  debug: ['F3'],
  inventory: ['KeyI', 'Touch:inventory'],
  crafting: ['KeyC', 'Touch:crafting'],
  journal: ['KeyJ', 'Touch:missions'],
  // M opens the Expeditions panel only. Y is the arena match panel only. The backquote key opens the full map of whichever mode
  // is active: the survival map outside a match (`fullMap`, MapHudModule) and the arena world map during one (`worldMap`,
  // BattleMapModule); each handler ignores the key in the other mode, so one press never opens two maps.
  map: ['KeyM', 'Touch:map'],
  worldMap: ['Backquote'],
  fullMap: ['Backquote'],
  revival: ['KeyU', 'Touch:revival'],
  research: ['KeyT', 'Touch:science'],
  build: ['KeyB', 'Touch:build'],
  gather: ['KeyX', 'Touch:gather'],
  character: ['KeyZ', 'Touch:character'],
  adventure: ['KeyN'],
  villagers: ['KeyL'],
  civilization: ['KeyO', 'Touch:civilization'],
  blocks: ['KeyG'],
  climate: ['KeyH'],
  stockpile: ['KeyK'],
  // Science & industry panels (Claude 4). Every letter key is already bound, so these use punctuation keys.
  techtree: ['BracketLeft'],
  lab: ['BracketRight'],
  industry: ['Semicolon'],
  frontierPanel: ['Touch:frontier'],
  // Co-op and communication (Claude 7). Every letter key is taken, so these use punctuation keys that do not clash with
  // U (revival), Y (map), X (gather) or Z (survivor panel).
  coopPanel: ['Period', 'Touch:coop'],
  comms: ['Comma', 'Touch:comms'],
  coopPing: ['Slash', 'Touch:ping'],
  coopTalk: ['Quote', 'Touch:talk'],
  coopChat: ['Enter'],
  crouch: ['ControlLeft', 'ControlRight', 'Touch:crouch'],
  attack: ['KeyR', 'Touch:attack'],
  grapple: ['KeyF', 'Touch:grapple'],
  tether: ['KeyQ', 'Touch:tether'],
};

const ALWAYS_ON: ReadonlySet<string> = new Set(['pause', 'debug', 'coopPanel', 'comms']);

/** Pure input model (no DOM). The DOM layer feeds it key codes, look deltas and touch axes. */
/** Player preference applied to mouse and touch look. */
export const lookSettings = { sensitivity: 1, touchSensitivity: 1, /** Overall camera multiplier applied to mouse and touch. */ cameraSensitivity: 1, invertY: false };

export class InputState implements IInputService {
  readonly isTouch: boolean;
  private readonly down = new Set<string>();
  private readonly pressedThisFrame = new Set<string>();
  private readonly bindings = new Map<string, Set<string>>();
  /** Actions whose keyboard codes were chosen by the player; later module bind() calls must not re-add defaults. */
  private readonly overridden = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private zoom = 0;
  private enabled = true;
  private readonly touchAxis = { x: 0, y: 0 };
  private readonly moveOut = { x: 0, y: 0 };

  constructor(isTouch = false) {
    this.isTouch = isTouch;
    for (const [action, codes] of Object.entries(DEFAULT_BINDINGS)) this.bindings.set(action, new Set(codes));
  }

  // --- IInputService ---
  get gameplayEnabled(): boolean {
    return this.enabled;
  }
  setGameplayEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.releaseAll();
  }
  bind(action: ActionId, codes: readonly string[]): void {
    let set = this.bindings.get(action);
    if (!set) {
      set = new Set();
      this.bindings.set(action, set);
    }
    if (this.overridden.has(action)) return;
    for (const c of codes) set.add(c);
  }

  /** Replace the keyboard codes of the given actions (touch codes are kept). `worldMap` also drives the shared `map` action. */
  applyBindings(custom: Readonly<Record<string, readonly string[]>>): void {
    const replace = (action: string, keys: readonly string[]): void => {
      const old = this.bindings.get(action) ?? new Set<string>();
      const next = new Set<string>(keys);
      for (const c of old) if (c.startsWith('Touch:')) next.add(c);
      this.bindings.set(action, next);
      this.overridden.add(action);
    };
    for (const [action, keys] of Object.entries(custom)) {
      replace(action, keys);
      if (action === 'worldMap') replace('map', ['KeyM', ...keys]);
    }
  }

  /** Back to the built-in bindings (including the U and Y shortcuts). */
  resetBindings(): void {
    this.overridden.clear();
    for (const [action, codes] of Object.entries(DEFAULT_BINDINGS)) this.bindings.set(action, new Set(codes));
  }

  keyCodes(action: string): string[] {
    return [...(this.bindings.get(action) ?? [])].filter((c) => !c.startsWith('Touch:'));
  }
  private allowed(action: string): boolean {
    return this.enabled || ALWAYS_ON.has(action);
  }
  isDown(action: ActionId): boolean {
    if (!this.allowed(action)) return false;
    return this.anyOf(action, this.down);
  }
  wasPressed(action: ActionId): boolean {
    if (!this.allowed(action)) return false;
    return this.anyOf(action, this.pressedThisFrame);
  }
  private anyOf(action: string, set: ReadonlySet<string>): boolean {
    const codes = this.bindings.get(action);
    if (!codes) return false;
    for (const c of codes) if (set.has(c)) return true;
    return false;
  }
  get move(): Readonly<{ x: number; y: number }> {
    if (!this.enabled) {
      this.moveOut.x = this.moveOut.y = 0;
      return this.moveOut;
    }
    let x = (this.isDown('moveRight') ? 1 : 0) - (this.isDown('moveLeft') ? 1 : 0) + this.touchAxis.x;
    let y = (this.isDown('moveForward') ? 1 : 0) - (this.isDown('moveBack') ? 1 : 0) + this.touchAxis.y;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    this.moveOut.x = x;
    this.moveOut.y = y;
    return this.moveOut;
  }
  consumeLook(): { dx: number; dy: number } {
    const r = { dx: this.enabled ? this.lookX : 0, dy: this.enabled ? this.lookY : 0 };
    this.lookX = this.lookY = 0;
    return r;
  }
  consumeZoom(): number {
    const z = this.enabled ? this.zoom : 0;
    this.zoom = 0;
    return z;
  }

  // --- feeding API (DOM layer / tests) ---
  keyDown(code: string): void {
    if (!this.down.has(code)) this.pressedThisFrame.add(code);
    this.down.add(code);
  }
  keyUp(code: string): void {
    this.down.delete(code);
  }
  /** Simulate a tap (down + up) that is visible for exactly one frame. */
  tap(code: string): void {
    this.pressedThisFrame.add(code);
  }
  addLook(dx: number, dy: number): void {
    this.lookX += dx * lookSettings.sensitivity * lookSettings.cameraSensitivity;
    this.lookY += dy * lookSettings.sensitivity * lookSettings.cameraSensitivity * (lookSettings.invertY ? -1 : 1);
  }
  addTouchLook(dx: number, dy: number): void {
    this.lookX += dx * lookSettings.touchSensitivity * lookSettings.cameraSensitivity;
    this.lookY += dy * lookSettings.touchSensitivity * lookSettings.cameraSensitivity * (lookSettings.invertY ? -1 : 1);
  }
  addZoom(dz: number): void {
    this.zoom += dz;
  }
  setTouchAxis(x: number, y: number): void {
    this.touchAxis.x = x;
    this.touchAxis.y = y;
  }
  releaseAll(): void {
    this.down.clear();
    this.pressedThisFrame.clear();
    this.lookX = this.lookY = this.zoom = 0;
    this.touchAxis.x = this.touchAxis.y = 0;
  }
  /** Call once per frame after every module has updated. */
  endFrame(): void {
    this.pressedThisFrame.clear();
  }
  isBoundCode(code: string): boolean {
    for (const set of this.bindings.values()) if (set.has(code)) return true;
    return false;
  }
}
