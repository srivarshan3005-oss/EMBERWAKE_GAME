import { isEditableTarget } from '@/input/DomInput';
import { RESTART_NOTES, type SettingsManager } from './SettingsManager';
import { GRAPHICS_PRESETS, REMAPPABLE, effectiveBindings, type GraphicsSettings, type Level3 } from './settingsModel';

export interface SettingsScreenHandle { element: HTMLElement; refresh(): void; dispose(): void }

const keyLabel = (code: string): string => code.replace(/^Key/, '').replace(/^Digit/, '').replace('ArrowUp', '↑').replace('ArrowDown', '↓').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ShiftLeft', 'L-Shift').replace('ShiftRight', 'R-Shift').replace('ControlLeft', 'L-Ctrl').replace('ControlRight', 'R-Ctrl');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Tabbed settings screen. All changes go through SettingsManager so they are applied and persisted immediately. */
export function createSettingsScreen(manager: SettingsManager, audioControls: () => HTMLElement, onClose: () => void): SettingsScreenHandle {
  const screen = el('div', 'ew-screen ew-settings-screen');
  screen.style.cssText = 'display:none;background:rgba(5,8,10,.94);z-index:50;overflow:auto;justify-content:flex-start';
  screen.setAttribute('role', 'dialog'); screen.setAttribute('aria-label', 'Settings');
  const cleanups: Array<() => void> = [];
  let captureOff: (() => void) | null = null;

  const tabs = el('div', 'ew-settings-tabs');
  tabs.setAttribute('role', 'tablist');
  const body = el('div', 'ew-settings-body');
  const names = ['Graphics', 'Controls', 'Accessibility', 'Audio'] as const;
  type Tab = (typeof names)[number];
  let active: Tab = 'Graphics';
  const tabButtons = new Map<Tab, HTMLButtonElement>();

  const row = (label: string, control: HTMLElement, hint?: string): HTMLElement => {
    const wrap = el('label', 'ew-setting-row');
    wrap.append(el('span', 'ew-setting-label', label), control);
    if (hint) wrap.title = hint;
    return wrap;
  };
  const slider = (min: number, max: number, step: number, value: number, onInput: (v: number) => void, aria: string): HTMLElement => {
    const box = el('span', 'ew-setting-slider');
    const input = el('input'); input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
    input.setAttribute('aria-label', aria);
    const out = el('output', '', String(value));
    input.addEventListener('input', () => { out.textContent = input.value; onInput(Number(input.value)); });
    box.append(input, out);
    return box;
  };
  const check = (value: boolean, onChange: (v: boolean) => void, aria: string): HTMLInputElement => {
    const c = el('input'); c.type = 'checkbox'; c.checked = value; c.setAttribute('aria-label', aria);
    c.addEventListener('change', () => onChange(c.checked));
    return c;
  };
  const select = <T extends string>(options: ReadonlyArray<readonly [T, string]>, value: T, onChange: (v: T) => void, aria: string): HTMLSelectElement => {
    const s = el('select', 'ew-input'); s.setAttribute('aria-label', aria);
    for (const [v, text] of options) s.add(new Option(text, v));
    s.value = value;
    s.addEventListener('change', () => onChange(s.value as T));
    return s;
  };
  const button = (text: string, run: () => void): HTMLButtonElement => {
    const b = el('button', 'ew-btn', text); b.type = 'button'; b.addEventListener('click', run); return b;
  };

  const graphicsTab = (): HTMLElement => {
    const box = el('div'); const g = manager.settings.graphics;
    const lv: ReadonlyArray<readonly [Level3, string]> = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']];
    box.append(
      row('Quality preset', select([['auto', 'Auto (this device)'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra'], ['cinematic', 'Cinematic'], ['custom', 'Custom']] as const, g.preset, (v) => { manager.setPreset(v); render(); }, 'Quality preset')),
      row('Render distance (chunks)', slider(2, 8, 1, g.renderDistance, (v) => { manager.updateGraphics({ renderDistance: v }); note.textContent = RESTART_NOTES['renderDistance'] ?? ''; presetSync(); }, 'Render distance')),
      row('Rendering scale', slider(0.5, 2, 0.05, g.renderScale, (v) => { manager.updateGraphics({ renderScale: v }); presetSync(); }, 'Rendering scale')),
      row('Target resolution', select([['0', 'Device native × scale'], ['1080', '1080p'], ['1440', '1440p'], ['2160', '4K (3840×2160)']] as const, String(g.targetHeight) as '0', (v) => { manager.updateGraphics({ targetHeight: Number(v) as GraphicsSettings['targetHeight'] }); presetSync(); }, 'Target resolution'), 'Asks for a real drawing buffer of this height. Desktop only; the line below shows what your device actually granted.'),
      row('Frame-rate cap', select([['0', 'Uncapped'], ['30', '30 FPS'], ['45', '45 FPS'], ['60', '60 FPS'], ['90', '90 FPS'], ['120', '120 FPS']] as const, String(g.frameCap) as '0', (v) => { manager.updateGraphics({ frameCap: Number(v) as GraphicsSettings['frameCap'] }); presetSync(); }, 'Frame-rate cap')),
      row('Adaptive resolution', check(g.adaptiveResolution, (v) => { manager.updateGraphics({ adaptiveResolution: v }); presetSync(); }, 'Adaptive resolution'), 'Lowers resolution automatically when frames run long.'),
      row('Shadows', check(g.shadows, (v) => { manager.updateGraphics({ shadows: v }); presetSync(); }, 'Shadows')),
      row('Effects & particles', select(lv, g.particles, (v) => { manager.updateGraphics({ particles: v }); presetSync(); }, 'Effects and particle quality')),
      row('Environmental detail', select(lv, g.environment, (v) => { manager.updateGraphics({ environment: v }); presetSync(); }, 'Environmental detail')),
      row('Mobile performance mode', check(g.mobileMode, (v) => { manager.updateGraphics({ mobileMode: v }); presetSync(); }, 'Mobile performance mode'), 'Caps distance, resolution, shadows and frame rate for phones and tablets.'),
    );
    const note = el('p', 'ew-menu-copy', manager.restartRequired.includes('renderDistance') ? RESTART_NOTES['renderDistance'] ?? '' : 'Graphics settings apply immediately. Presets: ' + (Object.keys(GRAPHICS_PRESETS) as Level3[]).join(', ') + '.');
    const summary = el('p', 'ew-menu-copy');
    const presetSync = (): void => {
      const r = manager.resolvedGraphics;
      summary.textContent = r ? `Active: ${r.chunkRadius}-chunk radius · buffer ${r.bufferWidth}×${r.bufferHeight}${r.targetHeight ? (r.targetReached ? ` (target ${r.targetHeight}p met)` : ` (target ${r.targetHeight}p NOT reached on this device)`) : ''} · pixel ratio ${r.pixelRatio.toFixed(2)} · shadows ${r.shadows ? 'on' : 'off'} · ${r.frameCap ? r.frameCap + ' FPS cap' : 'uncapped'}${r.adaptive ? ' · adaptive' : ''}` : '';
    };
    presetSync();
    box.append(note, summary);
    return box;
  };

  const controlsTab = (): HTMLElement => {
    const box = el('div'); const c = manager.settings.controls;
    const msg = el('p', 'ew-menu-copy'); msg.setAttribute('role', 'status');
    box.append(
      row('Mouse sensitivity', slider(0.3, 2.5, 0.1, c.mouseSensitivity, (v) => manager.updateControls({ mouseSensitivity: v }), 'Mouse sensitivity')),
      row('Camera sensitivity', slider(0.3, 2.5, 0.1, c.cameraSensitivity, (v) => manager.updateControls({ cameraSensitivity: v }), 'Camera sensitivity')),
      row('Touch sensitivity', slider(0.3, 2.5, 0.1, c.touchSensitivity, (v) => manager.updateControls({ touchSensitivity: v }), 'Touch sensitivity')),
      row('Invert camera (vertical)', check(c.invertY, (v) => manager.updateControls({ invertY: v }), 'Invert vertical camera')),
    );
    const list = el('div', 'ew-keylist');
    const eff = effectiveBindings(c);
    for (const { action, label } of REMAPPABLE) {
      const b = button((eff[action] ?? []).map(keyLabel).join(' / ') || '—', () => beginCapture(action, label, b, msg));
      b.setAttribute('aria-label', `Rebind ${label}`);
      list.append(row(label, b));
    }
    box.append(el('p', 'ew-menu-copy', 'Click a key, then press the new key. Esc cancels. Conflicting keys are refused. Mobile uses on-screen buttons.'), list, msg,
      button('Restore default controls', () => { manager.resetControls(); msg.textContent = 'Controls restored to defaults.'; render(); }));
    return box;
  };

  const beginCapture = (action: string, label: string, btn: HTMLButtonElement, msg: HTMLElement): void => {
    captureOff?.();
    btn.textContent = 'Press a key…';
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault(); e.stopPropagation();
      if (e.code === 'Escape') { msg.textContent = 'Rebind cancelled.'; stop(); render(); return; }
      const result = manager.remapAction(action, e.code);
      msg.textContent = result.ok ? `${label} is now ${keyLabel(e.code)}.` : result.reason;
      stop(); render();
    };
    const stop = (): void => { window.removeEventListener('keydown', onKey, true); captureOff = null; };
    window.addEventListener('keydown', onKey, true);
    captureOff = stop;
  };

  const accessibilityTab = (): HTMLElement => {
    const box = el('div'); const a = manager.settings.accessibility;
    box.append(
      row('Interface scale', slider(0.8, 1.6, 0.05, a.uiScale, (v) => manager.updateAccessibility({ uiScale: v }), 'Interface scale')),
      row('Larger text', check(a.largerText, (v) => manager.updateAccessibility({ largerText: v }), 'Larger text')),
      row('Larger controls', check(a.largerControls, (v) => manager.updateAccessibility({ largerControls: v }), 'Larger controls')),
      row('Reduced motion', check(a.reducedMotion, (v) => manager.updateAccessibility({ reducedMotion: v }), 'Reduced motion')),
      row('Camera movement strength', slider(0, 1, 0.05, a.cameraMotion, (v) => manager.updateAccessibility({ cameraMotion: v }), 'Camera movement strength')),
      row('High contrast', check(a.highContrast, (v) => manager.updateAccessibility({ highContrast: v }), 'High contrast')),
      row('Clear interaction feedback', check(a.clearFeedback, (v) => manager.updateAccessibility({ clearFeedback: v }), 'Clear interaction feedback'), 'Stronger focus outlines and pressed states.'),
      button('Restore accessibility defaults', () => { manager.resetAccessibility(); render(); }),
    );
    return box;
  };

  const builders: Record<Tab, () => HTMLElement> = { Graphics: graphicsTab, Controls: controlsTab, Accessibility: accessibilityTab, Audio: audioControls };

  const render = (): void => {
    captureOff?.();
    body.replaceChildren(builders[active]());
    for (const [name, b] of tabButtons) { b.setAttribute('aria-selected', String(name === active)); b.classList.toggle('ew-tab-on', name === active); }
  };
  for (const name of names) {
    const b = button(name, () => { active = name; render(); });
    b.setAttribute('role', 'tab');
    tabButtons.set(name, b); tabs.append(b);
  }
  const stopKeys = (e: KeyboardEvent): void => { if (isEditableTarget(e.target)) e.stopPropagation(); };
  screen.addEventListener('keydown', stopKeys); cleanups.push(() => screen.removeEventListener('keydown', stopKeys));
  screen.append(el('div', 'ew-title', 'SETTINGS'), tabs, body, el('p', 'ew-menu-copy', 'Settings are stored locally on this device and apply immediately.'), button('Save & Return', () => { captureOff?.(); manager.save(); onClose(); }));
  render();
  return { element: screen, refresh: render, dispose: () => { captureOff?.(); cleanups.splice(0).forEach((f) => f()); screen.remove(); } };
}
