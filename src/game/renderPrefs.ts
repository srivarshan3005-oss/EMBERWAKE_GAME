import { runtimeSettings } from '@/config/runtimeSettings';
import { TARGET_HEIGHTS, type TargetHeight } from './renderTarget';

/**
 * Premium render preferences layered on the live Low/Medium/High tiers. Kept in their own versioned key so the
 * shared engine settings contract and existing saves are untouched.
 *   premium 'ultra'     -> +1 chunk of view distance on the High tier
 *   premium 'cinematic' -> +2 chunks and the high-resolution target below
 */
export type PremiumPreset = 'standard' | 'ultra' | 'cinematic';
export type VisualStylePref = 'auto' | 'anime' | 'realistic';
export interface RenderPrefs { premium: PremiumPreset; targetHeight: TargetHeight; style: VisualStylePref; ambientOcclusion: boolean }

export const RENDER_PREFS_KEY = 'emberwake.render.v1';
export const DEFAULT_RENDER_PREFS: Readonly<RenderPrefs> = Object.freeze({ premium: 'standard', targetHeight: 0, style: 'auto', ambientOcclusion: false });
export const PREMIUM_VIEW_BONUS: Readonly<Record<PremiumPreset, number>> = { standard: 0, ultra: 1, cinematic: 2 };

export function sanitizeRenderPrefs(raw: unknown): RenderPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const premium: PremiumPreset = r['premium'] === 'ultra' || r['premium'] === 'cinematic' ? r['premium'] : 'standard';
  const targetHeight = TARGET_HEIGHTS.includes(r['targetHeight'] as TargetHeight) ? (r['targetHeight'] as TargetHeight) : 0;
  const style: VisualStylePref = r['style'] === 'anime' || r['style'] === 'realistic' ? r['style'] : 'auto';
  return { premium, targetHeight, style, ambientOcclusion: r['ambientOcclusion'] === true };
}

export function loadRenderPrefs(storage: Pick<Storage, 'getItem'> | null | undefined): RenderPrefs {
  try { return sanitizeRenderPrefs(JSON.parse(storage?.getItem(RENDER_PREFS_KEY) ?? '{}')); } catch { return { ...DEFAULT_RENDER_PREFS }; }
}

export function saveRenderPrefs(storage: Pick<Storage, 'setItem'> | null | undefined, p: RenderPrefs): boolean {
  try { storage?.setItem(RENDER_PREFS_KEY, JSON.stringify(p)); return Boolean(storage); } catch { return false; }
}

type Listener = (p: Readonly<RenderPrefs>) => void;
const listeners = new Set<Listener>();
let current: RenderPrefs = { ...DEFAULT_RENDER_PREFS };

function safeStorage(): Storage | null { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } }

export function getRenderPrefs(): Readonly<RenderPrefs> { return current; }

/** Mirror into the shared live values so the renderer reads them without importing the settings UI. */
function publish(): void {
  runtimeSettings.renderTargetHeight = current.targetHeight;
  runtimeSettings.visualStyle = current.style;
  runtimeSettings.ambientOcclusion = current.ambientOcclusion;
  runtimeSettings.aoFullResolution = current.premium !== 'standard';
  runtimeSettings.viewDistanceBonus = PREMIUM_VIEW_BONUS[current.premium];
}

export function initRenderPrefs(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Readonly<RenderPrefs> {
  current = loadRenderPrefs(storage); publish(); return current;
}

export function setRenderPrefs(patch: Partial<RenderPrefs>, storage: Pick<Storage, 'setItem'> | null = safeStorage()): Readonly<RenderPrefs> {
  current = sanitizeRenderPrefs({ ...current, ...patch });
  publish(); saveRenderPrefs(storage, current);
  for (const fn of [...listeners]) fn(current);
  return current;
}

export function onRenderPrefsChanged(fn: Listener): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
