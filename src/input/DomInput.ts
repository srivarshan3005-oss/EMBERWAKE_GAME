import type { InputState } from './InputState';

const LOOK_SENSITIVITY = 0.0023;

/** True when the event target is somewhere the player types or operates a form control. */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'range', 'submit', 'reset', 'file', 'color'].includes(type);
  }
  return false;
}

/** Attaches browser keyboard/mouse listeners to an InputState. */
export class DomInput {
  private lastEscapeKey = 0;
  private readonly cleanups: Array<() => void> = [];

  constructor(
    private readonly state: InputState,
    private readonly canvas: HTMLCanvasElement,
    private readonly canLock: () => boolean,
  ) {
    const on = <K extends keyof WindowEventMap>(t: K, h: (e: WindowEventMap[K]) => void, target: Window = window): void => {
      target.addEventListener(t, h as EventListener);
      this.cleanups.push(() => target.removeEventListener(t, h as EventListener));
    };
    on('keydown', (e) => {
      if (e.repeat) return;
      if (isEditableTarget(e.target) && e.code !== 'Escape') return;
      if (e.code === 'Escape') this.lastEscapeKey = performance.now();
      if (this.state.isBoundCode(e.code)) e.preventDefault();
      this.state.keyDown(e.code);
    });
    on('keyup', (e) => this.state.keyUp(e.code));
    on('blur', () => this.state.releaseAll());

    const onMove = (e: MouseEvent): void => {
      if (document.pointerLockElement === this.canvas) this.state.addLook(e.movementX * LOOK_SENSITIVITY, e.movementY * LOOK_SENSITIVITY);
    };
    document.addEventListener('mousemove', onMove);
    this.cleanups.push(() => document.removeEventListener('mousemove', onMove));

    const onWheel = (e: WheelEvent): void => {
      this.state.addZoom(Math.sign(e.deltaY));
    };
    this.canvas.addEventListener('wheel', onWheel, { passive: true });
    this.cleanups.push(() => this.canvas.removeEventListener('wheel', onWheel));

    const onClick = (): void => {
      if (!this.state.isTouch && this.canLock() && document.pointerLockElement !== this.canvas) {
        void Promise.resolve(this.canvas.requestPointerLock()).catch(() => undefined);
      }
    };
    this.canvas.addEventListener('click', onClick);
    this.cleanups.push(() => this.canvas.removeEventListener('click', onClick));

    // Chrome swallows the Escape keydown when it releases pointer lock: synthesize a pause once.
    const onLockChange = (): void => {
      if (document.pointerLockElement !== this.canvas && this.canLock() && performance.now() - this.lastEscapeKey > 250) {
        this.state.tap('Escape');
      }
    };
    document.addEventListener('pointerlockchange', onLockChange);
    this.cleanups.push(() => document.removeEventListener('pointerlockchange', onLockChange));

    const onCtx = (e: Event): void => e.preventDefault();
    this.canvas.addEventListener('contextmenu', onCtx);
    this.cleanups.push(() => this.canvas.removeEventListener('contextmenu', onCtx));
  }

  releaseLock(): void {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  dispose(): void {
    for (const c of this.cleanups) c();
    this.cleanups.length = 0;
  }
}
