import { DEFAULT_BINDINGS } from '@/input/InputState';

/** Pure settings model for graphics, controls and accessibility. No DOM, no renderer: fully unit-testable. */
export type GraphicsPreset = 'auto' | 'low' | 'medium' | 'high' | 'ultra' | 'cinematic' | 'custom';
export type Level3 = 'low' | 'medium' | 'high';
/** Presets that carry concrete values (everything except auto/custom). */
export type ConcretePreset = Level3 | 'ultra' | 'cinematic';
/** Requested drawing-buffer height. 0 = device native x render scale. 2160 asks for a genuine 3840x2160 buffer. */
export type TargetHeight = 0 | 1080 | 1440 | 2160;
export const TARGET_HEIGHTS: readonly TargetHeight[] = [0, 1080, 1440, 2160];
const PRESET_NAMES: readonly GraphicsPreset[] = ['auto', 'low', 'medium', 'high', 'ultra', 'cinematic', 'custom'];

export interface GraphicsSettings {
  preset: GraphicsPreset;
  /** Chunk radius streamed around the player (2..8). */
  renderDistance: number;
  /** Multiplier on the device pixel ratio (0.5..2). */
  renderScale: number;
  /** 0 = uncapped. */
  frameCap: 0 | 30 | 45 | 60 | 90 | 120;
  adaptiveResolution: boolean;
  shadows: boolean;
  particles: Level3;
  environment: Level3;
  mobileMode: boolean;
  /** Requested drawing-buffer height; the controller reports what the device actually granted. */
  targetHeight: TargetHeight;
}

export interface ControlSettings {
  mouseSensitivity: number;
  cameraSensitivity: number;
  touchSensitivity: number;
  invertY: boolean;
  /** action -> key codes. Only actions listed in REMAPPABLE are persisted. */
  bindings: Record<string, string[]>;
}

export interface AccessibilitySettings {
  /** Continuous UI scale 0.8..1.6. */
  uiScale: number;
  largerText: boolean;
  largerControls: boolean;
  reducedMotion: boolean;
  /** 0..1 strength of camera-motion effects. */
  cameraMotion: number;
  highContrast: boolean;
  clearFeedback: boolean;
}

export interface AllSettings { graphics: GraphicsSettings; controls: ControlSettings; accessibility: AccessibilitySettings }

export const SETTINGS_KEY = 'emberwake.settings.v2';
const LEGACY_KEY = 'emberwake.settings.v1';

export const GRAPHICS_PRESETS: Record<ConcretePreset, Omit<GraphicsSettings, 'preset' | 'mobileMode'>> = {
  low: { renderDistance: 3, renderScale: 0.8, frameCap: 30, adaptiveResolution: true, shadows: false, particles: 'low', environment: 'low', targetHeight: 0 },
  medium: { renderDistance: 5, renderScale: 1, frameCap: 60, adaptiveResolution: true, shadows: false, particles: 'medium', environment: 'medium', targetHeight: 0 },
  high: { renderDistance: 6, renderScale: 1.15, frameCap: 0, adaptiveResolution: false, shadows: true, particles: 'high', environment: 'high', targetHeight: 0 },
  ultra: { renderDistance: 7, renderScale: 1.25, frameCap: 0, adaptiveResolution: true, shadows: true, particles: 'high', environment: 'high', targetHeight: 1440 },
  cinematic: { renderDistance: 8, renderScale: 1.5, frameCap: 0, adaptiveResolution: true, shadows: true, particles: 'high', environment: 'high', targetHeight: 2160 },
};

export const DEFAULT_GRAPHICS: GraphicsSettings = { preset: 'auto', ...GRAPHICS_PRESETS.medium, mobileMode: false };
export const DEFAULT_ACCESSIBILITY: AccessibilitySettings = { uiScale: 1, largerText: false, largerControls: false, reducedMotion: false, cameraMotion: 1, highContrast: false, clearFeedback: false };

/** Actions players may rebind. U (revival) and Y (full map) stay defaults unless the player changes them knowingly. */
export const REMAPPABLE: ReadonlyArray<{ action: string; label: string }> = [
  { action: 'moveForward', label: 'Move forward' }, { action: 'moveBack', label: 'Move back' },
  { action: 'moveLeft', label: 'Move left' }, { action: 'moveRight', label: 'Move right' },
  { action: 'jump', label: 'Jump' }, { action: 'sprint', label: 'Sprint' }, { action: 'crouch', label: 'Crouch' },
  { action: 'interact', label: 'Interact / gather' }, { action: 'attack', label: 'Attack' },
  { action: 'inventory', label: 'Inventory' }, { action: 'crafting', label: 'Crafting' },
  { action: 'build', label: 'Build' }, { action: 'research', label: 'Science / research' },
  { action: 'civilization', label: 'Civilization' }, { action: 'revival', label: 'Humanity Registry' },
  { action: 'journal', label: 'Missions / journal' }, { action: 'worldMap', label: 'Full map' },
  { action: 'toggleView', label: 'Change camera view' }, { action: 'cart', label: 'Hitch / unload / unhitch handcart' }, { action: 'pause', label: 'Pause / menu' },
  { action: 'coopPanel', label: 'Co-op panel' }, { action: 'comms', label: 'Communication log' },
  { action: 'coopPing', label: 'Co-op ping' }, { action: 'coopTalk', label: 'Push-to-talk' }, { action: 'coopChat', label: 'Co-op chat' },
];

/** Codes the player may never bind (they would lock the keyboard shortcuts for browser-level behaviour). */
const RESERVED_CODES: ReadonlySet<string> = new Set(['F5', 'F11', 'F12', 'MetaLeft', 'MetaRight', 'ContextMenu', 'Tab']);

/** Built-in keyboard codes for every action (touch codes removed). Derived from the real input table so they cannot drift. */
const keyboardDefaults = (): Record<string, readonly string[]> => Object.fromEntries(
  Object.entries(DEFAULT_BINDINGS).map(([action, codes]) => [action, codes.filter((c) => !c.startsWith('Touch:'))] as const),
);
export const DEFAULT_CONTROLS_BINDINGS: Readonly<Record<string, readonly string[]>> = keyboardDefaults();

export const DEFAULT_CONTROLS: ControlSettings = { mouseSensitivity: 1, cameraSensitivity: 1, touchSensitivity: 1, invertY: false, bindings: {} };

const num = (v: unknown, min: number, max: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
const lvl = (v: unknown, fallback: Level3): Level3 => (v === 'low' || v === 'medium' || v === 'high' ? v : fallback);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

export function sanitizeGraphics(raw: unknown): GraphicsSettings {
  const r = rec(raw);
  const preset: GraphicsPreset = PRESET_NAMES.includes(r['preset'] as GraphicsPreset) ? (r['preset'] as GraphicsPreset) : 'auto';
  const target: TargetHeight = TARGET_HEIGHTS.includes(r['targetHeight'] as TargetHeight) ? (r['targetHeight'] as TargetHeight) : 0;
  const cap = [0, 30, 45, 60, 90, 120].includes(r['frameCap'] as number) ? (r['frameCap'] as GraphicsSettings['frameCap']) : DEFAULT_GRAPHICS.frameCap;
  return {
    preset, renderDistance: Math.round(num(r['renderDistance'], 2, 8, DEFAULT_GRAPHICS.renderDistance)),
    renderScale: Math.round(num(r['renderScale'], 0.5, 2, DEFAULT_GRAPHICS.renderScale) * 20) / 20,
    frameCap: cap, adaptiveResolution: bool(r['adaptiveResolution'], DEFAULT_GRAPHICS.adaptiveResolution),
    shadows: bool(r['shadows'], DEFAULT_GRAPHICS.shadows), particles: lvl(r['particles'], DEFAULT_GRAPHICS.particles),
    environment: lvl(r['environment'], DEFAULT_GRAPHICS.environment), mobileMode: bool(r['mobileMode'], false), targetHeight: target,
  };
}

/** Selecting a concrete preset overwrites the individual values; 'auto' is resolved against the device by the controller. */
export function withPreset(current: GraphicsSettings, preset: GraphicsPreset, autoLevel: Level3): GraphicsSettings {
  if (preset === 'custom') return { ...current, preset };
  const level: ConcretePreset = preset === 'auto' ? autoLevel : preset;
  return { ...current, ...GRAPHICS_PRESETS[level], preset };
}

/** Editing any individual graphics value turns the preset into 'custom'. */
export function withGraphicsChange(current: GraphicsSettings, patch: Partial<Omit<GraphicsSettings, 'preset'>>): GraphicsSettings {
  return sanitizeGraphics({ ...current, ...patch, preset: 'custom' });
}

export function isBindable(code: string): boolean {
  return /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Space|Enter|Backquote|Minus|Equal|Bracket(Left|Right)|Semicolon|Quote|Comma|Period|Slash|Backslash|Shift(Left|Right)|Control(Left|Right)|Alt(Left|Right)|Escape|F([1-9]|1[0-2])|Numpad\w+)$/.test(code) && !RESERVED_CODES.has(code);
}

export function sanitizeControls(raw: unknown): ControlSettings {
  const r = rec(raw);
  const bindings: Record<string, string[]> = {};
  const known = new Set(REMAPPABLE.map((x) => x.action));
  for (const [action, codes] of Object.entries(rec(r['bindings']))) {
    if (!known.has(action) || !Array.isArray(codes)) continue;
    const clean = [...new Set(codes.filter((c): c is string => typeof c === 'string' && isBindable(c)))].slice(0, 3);
    if (clean.length) bindings[action] = clean;
  }
  return {
    mouseSensitivity: num(r['mouseSensitivity'], 0.3, 2.5, 1), cameraSensitivity: num(r['cameraSensitivity'], 0.3, 2.5, 1),
    touchSensitivity: num(r['touchSensitivity'], 0.3, 2.5, 1), invertY: bool(r['invertY'], false), bindings,
  };
}

export function effectiveBindings(c: ControlSettings): Record<string, readonly string[]> {
  const out: Record<string, readonly string[]> = { ...DEFAULT_CONTROLS_BINDINGS };
  for (const [a, codes] of Object.entries(c.bindings)) out[a] = codes;
  if (c.bindings['worldMap']) out['map'] = ['KeyM', ...c.bindings['worldMap']];
  return out;
}

/** Which other action already uses this code (or null)? Used to refuse conflicting remaps. */
export function findConflict(c: ControlSettings, action: string, code: string): string | null {
  const group = (x: string): string => (x === 'map' ? 'worldMap' : x);
  for (const [a, codes] of Object.entries(effectiveBindings(c))) if (group(a) !== group(action) && codes.includes(code)) return a;
  return null;
}

export type RemapResult = { ok: true; controls: ControlSettings } | { ok: false; reason: string };

/** Replace the primary key of an action. Conflicts are rejected, never silently stolen. */
export function remap(c: ControlSettings, action: string, code: string): RemapResult {
  if (!REMAPPABLE.some((x) => x.action === action)) return { ok: false, reason: 'That action cannot be remapped.' };
  if (!isBindable(code)) return { ok: false, reason: 'That key cannot be used.' };
  const conflict = findConflict(c, action, code);
  if (conflict) {
    const label = REMAPPABLE.find((x) => x.action === conflict)?.label ?? conflict;
    return { ok: false, reason: `${code.replace(/^Key/, '')} is already used for “${label}”.` };
  }
  const current = effectiveBindings(c)[action] ?? [];
  return { ok: true, controls: { ...c, bindings: { ...c.bindings, [action]: [code, ...current.slice(1).filter((x) => x !== code)] } } };
}

export function sanitizeAccessibility(raw: unknown): AccessibilitySettings {
  const r = rec(raw);
  return {
    uiScale: Math.round(num(r['uiScale'], 0.8, 1.6, 1) * 20) / 20, largerText: bool(r['largerText'], false), largerControls: bool(r['largerControls'], false),
    reducedMotion: bool(r['reducedMotion'], false), cameraMotion: num(r['cameraMotion'], 0, 1, 1), highContrast: bool(r['highContrast'], false), clearFeedback: bool(r['clearFeedback'], false),
  };
}

type Store = Pick<Storage, 'getItem'>;
type StoreW = Pick<Storage, 'setItem'>;

/** Loads v2, migrating the older v1 keys (quality / reducedMotion / uiScale / sensitivity) when v2 is absent. */
export function loadSettings(storage: Store | null | undefined): AllSettings {
  let v2: Record<string, unknown> | null = null;
  try { const raw = storage?.getItem(SETTINGS_KEY); if (raw) v2 = rec(JSON.parse(raw)); } catch { v2 = null; }
  if (v2) return { graphics: sanitizeGraphics(v2['graphics']), controls: sanitizeControls(v2['controls']), accessibility: sanitizeAccessibility(v2['accessibility']) };
  const all: AllSettings = { graphics: { ...DEFAULT_GRAPHICS }, controls: { ...DEFAULT_CONTROLS, bindings: {} }, accessibility: { ...DEFAULT_ACCESSIBILITY } };
  try {
    const v1 = rec(JSON.parse(storage?.getItem(LEGACY_KEY) ?? '{}'));
    if (v1['quality'] === 'low' || v1['quality'] === 'medium' || v1['quality'] === 'high') all.graphics = withPreset(all.graphics, v1['quality'], 'medium');
    if (typeof v1['reducedMotion'] === 'boolean') all.accessibility.reducedMotion = v1['reducedMotion'];
    if (v1['uiScale'] === 'small') all.accessibility.uiScale = 0.9;
    if (v1['uiScale'] === 'large') all.accessibility.uiScale = 1.1;
  } catch { /* defaults */ }
  const mouse = Number(storage?.getItem('emberwake.sensitivity'));
  const touch = Number(storage?.getItem('emberwake.touchSensitivity'));
  all.controls = sanitizeControls({ mouseSensitivity: Number.isFinite(mouse) && mouse > 0 ? mouse : 1, touchSensitivity: Number.isFinite(touch) && touch > 0 ? touch : 1 });
  return all;
}

export function saveSettings(storage: StoreW | null | undefined, s: AllSettings): boolean {
  try { storage?.setItem(SETTINGS_KEY, JSON.stringify(s)); return Boolean(storage); } catch { return false; }
}
