import { lookSettings } from '@/input/InputState';
import { runtimeSettings } from '@/config/runtimeSettings';
import type { IInputService } from '@/shared/contracts/input';
import type { GraphicsController, ResolvedGraphics } from './GraphicsController';
import {
  DEFAULT_ACCESSIBILITY, DEFAULT_CONTROLS, loadSettings, remap, sanitizeAccessibility, sanitizeControls, saveSettings, withGraphicsChange, withPreset,
  type AccessibilitySettings, type AllSettings, type ControlSettings, type GraphicsPreset, type GraphicsSettings, type RemapResult,
} from './settingsModel';

type Listener = (s: Readonly<AllSettings>) => void;

/** Settings that need a restart to be fully effective, with the reason shown to the player. */
export const RESTART_NOTES: Readonly<Record<string, string>> = {
  renderDistance: 'Terrain streams in at the new distance immediately; sky and fog keep their startup range until you restart.',
};

/** Single owner of persisted graphics / control / accessibility settings. Applies them through injected ports. */
export class SettingsManager {
  private state: AllSettings;
  private readonly listeners = new Set<Listener>();
  private restartNeeded = new Set<string>();

  constructor(
    private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined,
    private readonly ports: { graphics: GraphicsController | null; input: IInputService | null; uiRoot: HTMLElement | null },
  ) {
    this.state = loadSettings(storage);
  }

  get settings(): Readonly<AllSettings> { return this.state; }
  get restartRequired(): readonly string[] { return [...this.restartNeeded]; }
  get resolvedGraphics(): ResolvedGraphics | null { return this.ports.graphics?.current ?? null; }

  subscribe(fn: Listener): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  /** Apply everything once at startup. */
  applyAll(): void {
    this.applyGraphics(); this.applyControls(); this.applyAccessibility();
  }

  // ---- graphics ----
  setPreset(preset: GraphicsPreset): void {
    const auto = this.ports.graphics?.autoLevel() ?? 'medium';
    this.state = { ...this.state, graphics: withPreset(this.state.graphics, preset, auto) };
    this.commit(() => this.applyGraphics());
  }

  updateGraphics(patch: Partial<Omit<GraphicsSettings, 'preset'>>): void {
    this.state = { ...this.state, graphics: withGraphicsChange(this.state.graphics, patch) };
    if (patch.renderDistance !== undefined) this.restartNeeded.add('renderDistance');
    this.commit(() => this.applyGraphics());
  }

  private applyGraphics(): void { this.ports.graphics?.apply(this.state.graphics); }

  // ---- controls ----
  updateControls(patch: Partial<Omit<ControlSettings, 'bindings'>>): void {
    this.state = { ...this.state, controls: sanitizeControls({ ...this.state.controls, ...patch }) };
    this.commit(() => this.applyControls());
  }

  remapAction(action: string, code: string): RemapResult {
    const result = remap(this.state.controls, action, code);
    if (result.ok) {
      this.state = { ...this.state, controls: sanitizeControls(result.controls) };
      this.commit(() => this.applyControls());
    }
    return result;
  }

  resetControls(): void {
    this.state = { ...this.state, controls: { ...DEFAULT_CONTROLS, bindings: {} } };
    this.ports.input?.resetBindings?.();
    this.commit(() => this.applyControls());
  }

  private applyControls(): void {
    const c = this.state.controls;
    lookSettings.sensitivity = c.mouseSensitivity;
    lookSettings.cameraSensitivity = c.cameraSensitivity;
    lookSettings.touchSensitivity = c.touchSensitivity;
    lookSettings.invertY = c.invertY;
    this.ports.input?.resetBindings?.();
    if (Object.keys(c.bindings).length) this.ports.input?.applyBindings?.(c.bindings);
  }

  // ---- accessibility ----
  updateAccessibility(patch: Partial<AccessibilitySettings>): void {
    this.state = { ...this.state, accessibility: sanitizeAccessibility({ ...this.state.accessibility, ...patch }) };
    this.commit(() => this.applyAccessibility());
  }

  resetAccessibility(): void {
    this.state = { ...this.state, accessibility: { ...DEFAULT_ACCESSIBILITY } };
    this.commit(() => this.applyAccessibility());
  }

  private applyAccessibility(): void {
    const a = this.state.accessibility;
    runtimeSettings.reducedMotion = a.reducedMotion;
    runtimeSettings.cameraMotion = a.reducedMotion ? Math.min(a.cameraMotion, 0.25) : a.cameraMotion;
    const root = this.ports.uiRoot;
    if (!root) return;
    root.style.zoom = String(a.uiScale);
    root.style.setProperty('--ew-ui-scale', String(a.uiScale));
    root.classList.toggle('ew-reduced-motion', a.reducedMotion);
    root.classList.toggle('ew-large-text', a.largerText);
    root.classList.toggle('ew-large-controls', a.largerControls);
    root.classList.toggle('ew-high-contrast', a.highContrast);
    root.classList.toggle('ew-clear-feedback', a.clearFeedback);
  }

  /** Per-frame hook (adaptive resolution). */
  update(realDt: number): void { this.ports.graphics?.update(realDt); }

  private commit(apply: () => void): void {
    apply();
    saveSettings(this.storage, this.state);
    for (const fn of [...this.listeners]) fn(this.state);
  }

  /** Persist the current state without changing it (used when leaving the settings screen). */
  save(): boolean { return saveSettings(this.storage, this.state); }
}
