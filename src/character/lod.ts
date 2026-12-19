/**
 * Character level-of-detail selection. Pure maths: no Three.js, no DOM.
 *
 *  LOD 0 - full detail: face rig, fingers, buckles, every hair and clothing piece, shadows.
 *  LOD 1 - mid distance: small details removed, spheres and capsules re-tessellated lower.
 *  LOD 2 - far: body masses only, lowest tessellation, no shadow casting from small parts,
 *          animation sampled at a reduced rate.
 *
 * Distances are in world units (the player is about 1.8 units tall).
 */
import { MIN_RESOLUTION_SCALE } from '@/config/qualityProfiles';
import type { CharacterLod } from './geometrySpec';

export type { CharacterLod } from './geometrySpec';
export type CharacterQuality = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';
export const CHARACTER_QUALITIES: readonly CharacterQuality[] = ['low', 'medium', 'high', 'ultra', 'cinematic'];

/** Distance (units) at which a character leaves LOD 0 and LOD 1, per quality tier. */
export const LOD_DISTANCES: Readonly<Record<CharacterQuality, { readonly lod1: number; readonly lod2: number; readonly cull: number }>> = {
  low: { lod1: 9, lod2: 22, cull: 70 },
  medium: { lod1: 14, lod2: 34, cull: 110 },
  high: { lod1: 22, lod2: 52, cull: 160 },
  ultra: { lod1: 30, lod2: 70, cull: 220 },
  cinematic: { lod1: 40, lod2: 90, cull: 300 },
};

/** How much per-pixel material work a character does. */
export type MaterialDetail = 'lite' | 'standard' | 'full';
/**
 * lite: plain diffuse skin and cloth (no sheen, no micro-bump) for phones and low-end GPUs.
 * standard: sheen without the bump maps. full: sheen plus procedural micro-bump.
 */
export const CHARACTER_QUALITY_PROFILES: Readonly<Record<CharacterQuality, { readonly materialDetail: MaterialDetail }>> = {
  low: { materialDetail: 'lite' },
  medium: { materialDetail: 'standard' },
  high: { materialDetail: 'full' },
  ultra: { materialDetail: 'full' },
  cinematic: { materialDetail: 'full' },
};

/** Fractional hysteresis band so characters standing at a boundary do not flicker between levels. */
export const LOD_HYSTERESIS = 0.12;

/** Seconds between pose updates at each level (0 = every frame). */
export const LOD_ANIM_INTERVAL: Readonly<Record<CharacterLod, number>> = { 0: 0, 1: 1 / 30, 2: 1 / 15 };

let currentQuality: CharacterQuality = 'high';
const qualityListeners = new Set<(q: CharacterQuality) => void>();
/** Sets the character quality. Unknown values are ignored. Listeners run only when the value actually changes. */
export function setCharacterQuality(q: CharacterQuality): void {
  if (!(CHARACTER_QUALITIES as readonly string[]).includes(q) || q === currentQuality) return;
  currentQuality = q;
  for (const fn of [...qualityListeners]) fn(q);
}
export function getCharacterQuality(): CharacterQuality { return currentQuality; }
/** Subscribes to quality changes; returns the unsubscribe function. */
export function onCharacterQualityChange(fn: (q: CharacterQuality) => void): () => void {
  qualityListeners.add(fn);
  return () => { qualityListeners.delete(fn); };
}

/** Parses a graphics preset name ('Low', 'ultra', ...). Returns null for 'auto', 'custom' and anything unknown. */
export function parseCharacterQuality(value: unknown): CharacterQuality | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return (CHARACTER_QUALITIES as readonly string[]).includes(v) ? (v as CharacterQuality) : null;
}
/** Maps a graphics preset to a character quality, using `fallback` for unknown or missing presets. */
export function characterQualityForPreset(preset: unknown, fallback: CharacterQuality = 'medium'): CharacterQuality {
  return parseCharacterQuality(preset) ?? fallback;
}
/** Moves `steps` tiers towards 'low' (never below it). */
export function stepDownQuality(q: CharacterQuality, steps: number): CharacterQuality {
  const i = CHARACTER_QUALITIES.indexOf(q);
  const n = Number.isFinite(steps) ? Math.max(0, Math.floor(steps)) : 0;
  return CHARACTER_QUALITIES[Math.max(0, (i < 0 ? 1 : i) - n)] as CharacterQuality;
}
/**
 * Character quality for a graphics tier plus the adaptive render scale. When the renderer has had to
 * shrink the frame to hold its frame rate the characters step down too: one tier below 0.8 and two tiers once the
 * scale is within 0.05 of the engine's floor (`MIN_RESOLUTION_SCALE`, 0.6). The engine never goes below that floor,
 * so the threshold is tied to it: the second step is reachable with the real graphics controller.
 */
export function effectiveCharacterQuality(tier: unknown, resolutionScale: unknown, fallback: CharacterQuality = 'medium'): CharacterQuality {
  const base = characterQualityForPreset(tier, fallback);
  const scale = typeof resolutionScale === 'number' && Number.isFinite(resolutionScale) ? resolutionScale : 1;
  return stepDownQuality(base, scale <= MIN_RESOLUTION_SCALE + 0.05 ? 2 : scale < 0.8 ? 1 : 0);
}

export interface DeviceHints { readonly deviceMemory?: number; readonly hardwareConcurrency?: number; readonly coarsePointer?: boolean }
/** Safe starting quality when no graphics service is available. Phones and small devices start at 'low'. */
export function fallbackCharacterQuality(h: DeviceHints): CharacterQuality {
  const mem = typeof h.deviceMemory === 'number' && h.deviceMemory > 0 ? h.deviceMemory : undefined;
  const cores = typeof h.hardwareConcurrency === 'number' && h.hardwareConcurrency > 0 ? h.hardwareConcurrency : undefined;
  if (h.coarsePointer || (mem !== undefined && mem <= 2) || (cores !== undefined && cores <= 4)) return 'low';
  if ((mem !== undefined && mem <= 4) || (cores !== undefined && cores <= 6)) return 'medium';
  return mem === undefined && cores === undefined ? 'medium' : 'high';
}
/** Reads device hints defensively (never throws, works outside a browser). */
export function readDeviceHints(): DeviceHints {
  try {
    const nav = (globalThis as { navigator?: { deviceMemory?: number; hardwareConcurrency?: number } }).navigator;
    const mm = (globalThis as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia;
    return { deviceMemory: nav?.deviceMemory, hardwareConcurrency: nav?.hardwareConcurrency, coarsePointer: mm ? mm('(pointer: coarse)').matches : undefined };
  } catch { return {}; }
}

export interface LodSelection { readonly lod: CharacterLod; readonly culled: boolean }

/**
 * Picks the level for `distance`. `previous` enables hysteresis: moving towards a better level
 * requires crossing the boundary by the hysteresis band, moving to a worse one does not.
 */
export function selectCharacterLod(distance: number, quality: CharacterQuality = currentQuality, previous: CharacterLod | null = null): LodSelection {
  const d = Number.isFinite(distance) ? Math.max(0, distance) : Infinity;
  const t = LOD_DISTANCES[quality];
  const band = (limit: number, level: CharacterLod): number => (previous !== null && previous > level ? limit * (1 - LOD_HYSTERESIS) : limit);
  let lod: CharacterLod = 2;
  if (d < band(t.lod1, 0)) lod = 0;
  else if (d < band(t.lod2, 1)) lod = 1;
  return { lod, culled: d > t.cull };
}
