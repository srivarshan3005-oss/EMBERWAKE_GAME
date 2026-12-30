import { icon } from '@/arena/heroArt';
import type { InputState } from './InputState';

const LOOK_SENSITIVITY = 0.0055;

type TouchBinding = { code: string; label: string; description: string; mode: 'hold' | 'tap' };

const QUICK: readonly TouchBinding[] = [
  { code: 'Touch:gather', label: 'GATHER', description: 'Gather the nearest resource', mode: 'tap' },
  { code: 'Touch:crafting', label: 'CRAFT', description: 'Open crafting', mode: 'tap' },
  { code: 'Touch:build', label: 'BUILD', description: 'Open building', mode: 'tap' },
  { code: 'Touch:inventory', label: 'BAG', description: 'Open inventory', mode: 'tap' },
  { code: 'Touch:map', label: 'MAP', description: 'Open map', mode: 'tap' },
  { code: 'Touch:character', label: 'ME', description: 'Open survivor panel', mode: 'tap' },
];

/** Primary combat/movement cluster: drawn as icons around the big fire (HIT) button. */
const ACTIONS: readonly TouchBinding[] = [
  { code: 'Touch:jump', label: 'JUMP', description: 'Jump', mode: 'hold' },
  { code: 'Touch:interact', label: 'USE', description: 'Interact or gather', mode: 'tap' },
  { code: 'Touch:attack', label: 'HIT', description: 'Attack', mode: 'tap' },
  { code: 'Touch:grapple', label: 'HOOK', description: 'Grapple to an island anchor', mode: 'tap' },
  { code: 'Touch:tether', label: 'TETHER', description: 'Use creature tether', mode: 'tap' },
  { code: 'Touch:crouch', label: 'CROUCH', description: 'Crouch while held', mode: 'hold' },
  { code: 'Touch:sprint', label: 'RUN', description: 'Sprint while held', mode: 'hold' },
  { code: 'Touch:view', label: 'VIEW', description: 'Change camera view', mode: 'tap' },
  { code: 'Touch:cart', label: 'CART', description: 'Hitch, unload or unhitch the handcart', mode: 'tap' },
];

const ICON_FOR: Readonly<Record<string, string>> = { JUMP: 'jump', USE: 'use', HIT: 'fire', HOOK: 'hook', TETHER: 'tether', CROUCH: 'crouch', RUN: 'run', VIEW: 'view' };

/** Secondary panels live behind the "more" button so the combat cluster stays clean. */
const MORE: readonly TouchBinding[] = [
  { code: 'Touch:inventory', label: 'BAG', description: 'Open inventory', mode: 'tap' },
  { code: 'Touch:crafting', label: 'CRAFT', description: 'Open crafting', mode: 'tap' },
  { code: 'Touch:science', label: 'SCI', description: 'Open science and research', mode: 'tap' },
  { code: 'Touch:civilization', label: 'CIV', description: 'Open civilization', mode: 'tap' },
  { code: 'Touch:revival', label: 'HUMAN', description: 'Open Humanity Registry', mode: 'tap' },
  { code: 'Touch:missions', label: 'QUEST', description: 'Open missions', mode: 'tap' },
  { code: 'Touch:map', label: 'MAP', description: 'Open full map', mode: 'tap' },
  { code: 'Touch:coop', label: 'CO-OP', description: 'Open the co-op panel', mode: 'tap' },
  { code: 'Touch:comms', label: 'LOG', description: 'Open the communication log', mode: 'tap' },
  { code: 'Touch:ping', label: 'PING', description: 'Ping what you are looking at (co-op)', mode: 'tap' },
  { code: 'Touch:talk', label: 'TALK', description: 'Push to talk (co-op voice)', mode: 'hold' },
];

/** Virtual joystick, right-side camera drag and full action controls for touch devices. */
export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly stick: HTMLDivElement;
  private readonly knob: HTMLElement;
  private readonly activeButtons = new Set<() => void>();
  private readonly cleanups: Array<() => void> = [];
  private stickId: number | null = null;
  private lookId: number | null = null;
  private stickOrigin = { x: 0, y: 0 };
  private lastLook = { x: 0, y: 0 };
  private visible = false;

  constructor(private readonly state: InputState, host: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ew-touch';
    this.root.style.display = 'none';
    this.root.setAttribute('aria-label', 'Mobile game controls');

    this.stick = document.createElement('div');
    this.stick.className = 'ew-stick';
    this.stick.setAttribute('aria-hidden', 'true');
    this.knob = document.createElement('i');
    this.stick.appendChild(this.knob);
    this.root.appendChild(this.stick);

    const left = this.makeZone('left', '45%');
    const right = this.makeZone('right', '55%');
    this.bindMovement(left);
    this.bindLook(right);

    const system = document.createElement('div');
    system.className = 'ew-system-pad';
    this.root.appendChild(system);
    this.makeButton(system, 'II', 'Pause game', 'ew-tbtn--pause', 'Touch:pause', 'tap');
    this.makeButton(system, 'BUILD', 'Open building panel', 'ew-tbtn--quick-build', 'Touch:build', 'tap');
    this.makeButton(system, 'CHAR', 'Open character customization', 'ew-tbtn--quick-character', 'Touch:character', 'tap');
    this.makeButton(system, 'MENU', 'Open game panels', 'ew-tbtn--menu', 'Touch:frontier', 'tap');

    const quick = document.createElement('div');
    quick.className = 'ew-quick-pad';
    this.root.appendChild(quick);
    for (const q of QUICK) this.makeButton(quick, q.label, q.description, 'ew-tbtn--menu', q.code, q.mode);

    const actions = document.createElement('div');
    actions.className = 'ew-action-pad';
    this.root.appendChild(actions);
    for (const action of ACTIONS) {
      this.makeButton(actions, action.label, action.description, `ew-tbtn--${action.label.toLowerCase()}`, action.code, action.mode, ICON_FOR[action.label]);
    }
    const morePad = document.createElement('div');
    morePad.className = 'ew-more-pad';
    for (const m of MORE) this.makeButton(morePad, m.label, m.description, `ew-tbtn--${m.label.toLowerCase()}`, m.code, m.mode);
    const moreBtn = this.makeButton(actions, 'MORE', 'Show or hide more panels', 'ew-tbtn--more', 'Touch:more-toggle', 'tap', 'more');
    moreBtn.addEventListener('click', () => morePad.classList.toggle('open'));
    actions.appendChild(morePad);

    host.appendChild(this.root);
    const onWindowBlur = (): void => this.releaseAll();
    const onVisibility = (): void => { if (document.hidden) this.releaseAll(); };
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanups.push(() => window.removeEventListener('blur', onWindowBlur));
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
  }

  private makeZone(side: 'left' | 'right', width: string): HTMLDivElement {
    const zone = document.createElement('div');
    zone.className = `ew-touch-zone ew-touch-zone--${side}`;
    zone.style.width = width;
    this.root.appendChild(zone);
    return zone;
  }

  private listen<K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, handler: (event: HTMLElementEventMap[K]) => void): void {
    target.addEventListener(type, handler as EventListener, { passive: false });
    this.cleanups.push(() => target.removeEventListener(type, handler as EventListener));
  }

  private bindMovement(zone: HTMLElement): void {
    this.listen(zone, 'pointerdown', (event) => {
      const e = event as PointerEvent;
      if (this.stickId !== null || !this.visible) return;
      e.preventDefault();
      this.stickId = e.pointerId;
      try { zone.setPointerCapture(e.pointerId); } catch { /* Synthetic and embedded pointer implementations may not capture. */ }
      this.stickOrigin = { x: e.clientX, y: e.clientY };
      this.stick.style.display = 'block';
      this.stick.style.left = `${e.clientX - 60}px`;
      this.stick.style.top = `${e.clientY - 60}px`;
    });
    this.listen(zone, 'pointermove', (event) => {
      const e = event as PointerEvent;
      if (e.pointerId !== this.stickId) return;
      e.preventDefault();
      const max = 55;
      let dx = e.clientX - this.stickOrigin.x;
      let dy = e.clientY - this.stickOrigin.y;
      const length = Math.hypot(dx, dy);
      if (length > max) { dx = (dx / length) * max; dy = (dy / length) * max; }
      this.knob.style.transform = `translate(${dx}px,${dy}px)`;
      const dead = 0.12;
      const x = dx / max;
      const y = -dy / max;
      this.state.setTouchAxis(Math.abs(x) < dead ? 0 : x, Math.abs(y) < dead ? 0 : y);
    });
    const finish = (event: Event): void => {
      const e = event as PointerEvent;
      if (e.pointerId !== this.stickId) return;
      this.stickId = null;
      this.stick.style.display = 'none';
      this.knob.style.transform = '';
      this.state.setTouchAxis(0, 0);
    };
    this.listen(zone, 'pointerup', finish);
    this.listen(zone, 'pointercancel', finish);
    this.listen(zone, 'lostpointercapture', finish);
  }

  private bindLook(zone: HTMLElement): void {
    this.listen(zone, 'pointerdown', (event) => {
      const e = event as PointerEvent;
      if (this.lookId !== null || !this.visible) return;
      e.preventDefault();
      this.lookId = e.pointerId;
      try { zone.setPointerCapture(e.pointerId); } catch { /* Synthetic and embedded pointer implementations may not capture. */ }
      this.lastLook = { x: e.clientX, y: e.clientY };
    });
    this.listen(zone, 'pointermove', (event) => {
      const e = event as PointerEvent;
      if (e.pointerId !== this.lookId) return;
      e.preventDefault();
      this.state.addTouchLook((e.clientX - this.lastLook.x) * LOOK_SENSITIVITY, (e.clientY - this.lastLook.y) * LOOK_SENSITIVITY);
      this.lastLook = { x: e.clientX, y: e.clientY };
    });
    const finish = (event: Event): void => {
      if ((event as PointerEvent).pointerId === this.lookId) this.lookId = null;
    };
    this.listen(zone, 'pointerup', finish);
    this.listen(zone, 'pointercancel', finish);
    this.listen(zone, 'lostpointercapture', finish);
  }

  private makeButton(parent: HTMLElement, label: string, description: string, className: string, code: string, mode: 'hold' | 'tap', iconName?: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `ew-tbtn ${className}`;
    if (iconName) button.innerHTML = icon(iconName);
    else button.textContent = label;
    button.setAttribute('aria-label', description);
    button.title = description;
    if (mode === 'hold') button.setAttribute('aria-pressed', 'false');
    const pointers = new Set<number>();
    let down = false;
    const release = (): void => {
      pointers.clear();
      if (!down) return;
      down = false;
      button.classList.remove('on');
      if (mode === 'hold') {
        button.setAttribute('aria-pressed', 'false');
        this.state.keyUp(code);
      }
    };
    this.activeButtons.add(release);
    this.listen(button, 'pointerdown', (event) => {
      const e = event as PointerEvent;
      if (!this.visible || pointers.has(e.pointerId)) return;
      e.preventDefault();
      e.stopPropagation();
      pointers.add(e.pointerId);
      try { button.setPointerCapture(e.pointerId); } catch { /* Pointer capture may be unavailable in embedded browsers. */ }
      if (down) return;
      down = true;
      button.classList.add('on');
      if (mode === 'hold') {
        button.setAttribute('aria-pressed', 'true');
        this.state.keyDown(code);
      }
    });
    const finish = (event: Event): void => {
      const e = event as PointerEvent;
      if (!pointers.delete(e.pointerId)) return;
      // Trigger taps on completed pointer gestures for reliable mobile delivery.
      if (mode === 'tap' && e.type === 'pointerup') this.state.tap(code);
      if (pointers.size === 0) release();
    };
    this.listen(button, 'pointerup', finish);
    this.listen(button, 'pointercancel', finish);
    this.listen(button, 'lostpointercapture', finish);
    parent.appendChild(button);
    return button;
  }

  private releaseAll(): void {
    for (const release of this.activeButtons) release();
    this.stickId = null;
    this.lookId = null;
    this.stick.style.display = 'none';
    this.knob.style.transform = '';
    this.state.releaseAll();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.style.display = visible ? 'block' : 'none';
    if (!visible) this.releaseAll();
  }

  dispose(): void {
    this.releaseAll();
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    this.root.remove();
  }
}
