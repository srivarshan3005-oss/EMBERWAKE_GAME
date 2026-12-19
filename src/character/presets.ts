/**
 * Original appearance presets for the five named survivors. Pure data: no Three.js, no DOM.
 *
 * Palette indices refer to the shared arrays in appearance.ts, so presets are valid
 * `CharacterAppearance` values and pass through `sanitizeAppearance` unchanged.
 */
import { sanitizeAppearance } from './appearance';
import type { CharacterAppearance } from './appearance';
import { DEFAULT_FACE_PROFILE } from './face';
import type { FaceProfile } from './face';
import type { CharacterId } from '@/shared/types';

export const PRESET_IDS: readonly CharacterId[] = ['kairo', 'mira', 'doran', 'sena', 'taven'];

const make = (a: Partial<CharacterAppearance> & { name: string }): CharacterAppearance => sanitizeAppearance(a);

export const CHARACTER_PRESETS: Readonly<Record<CharacterId, Readonly<CharacterAppearance>>> = Object.freeze({
  // Frontier scout: lean, alert, weathered. Swept hair, stubble, headband, green field jacket.
  kairo: Object.freeze(make({
    name: 'Kairo', skinTone: 1, hairStyle: 'swept', hairColor: 1, eyeColor: 1, facialHair: 'stubble', height: 1.02, build: 0.98,
    outfit: 'ranger', outfitColor: 0x46534d, headwear: 'headband', backpack: true, face: 'classic', brows: 'straight',
  })),
  // Field herbalist: slight build, auburn long hair, green eyes, scholar's satchel.
  mira: Object.freeze(make({
    name: 'Mira', skinTone: 0, hairStyle: 'long', hairColor: 6, eyeColor: 2, facialHair: 'none', height: 0.94, build: 0.9,
    outfit: 'scholar', outfitColor: 0x5c7a5a, headwear: 'none', backpack: true, face: 'narrow', brows: 'arched',
  })),
  // Forge engineer: short, broad and strong; spiky dark hair, full beard, work goggles.
  doran: Object.freeze(make({
    name: 'Doran', skinTone: 2, hairStyle: 'spiky', hairColor: 0, eyeColor: 1, facialHair: 'beard', height: 0.95, build: 1.14,
    outfit: 'smith', outfitColor: 0x765044, headwear: 'goggles', backpack: false, face: 'broad', brows: 'heavy',
  })),
  // Coast navigator: navy hair in a bun, blue eyes, headband, harbour-blue jacket.
  sena: Object.freeze(make({
    name: 'Sena', skinTone: 1, hairStyle: 'bun', hairColor: 7, eyeColor: 3, facialHair: 'none', height: 0.99, build: 0.94,
    outfit: 'ranger', outfitColor: 0x46576f, headwear: 'headband', backpack: true, face: 'classic', brows: 'soft',
  })),
  // Ridge warden: tall, dark-skinned, hooded, grey eyes, stern angular face.
  taven: Object.freeze(make({
    name: 'Taven', skinTone: 3, hairStyle: 'short', hairColor: 1, eyeColor: 4, facialHair: 'stubble', height: 1.09, build: 1.06,
    outfit: 'ranger', outfitColor: 0x55606a, headwear: 'hood', backpack: true, face: 'angular', brows: 'straight',
  })),
}) as Readonly<Record<CharacterId, Readonly<CharacterAppearance>>>;

/** How each character's face rests and moves. Distinct on purpose so they read differently even at rest. */
export const CHARACTER_FACE_PROFILES: Readonly<Record<CharacterId, FaceProfile>> = Object.freeze({
  kairo: { resting: 'focused', restingStrength: 0.18, blinkRate: 1, gaze: 1.1 },
  mira: { resting: 'happy', restingStrength: 0.3, blinkRate: 1.15, gaze: 1 },
  doran: { resting: 'focused', restingStrength: 0.12, blinkRate: 0.85, gaze: 0.8 },
  sena: { resting: 'happy', restingStrength: 0.16, blinkRate: 1.1, gaze: 1.35 },
  taven: { resting: 'angry', restingStrength: 0.1, blinkRate: 0.75, gaze: 0.6 },
});

export const isPresetId = (v: unknown): v is CharacterId => typeof v === 'string' && (PRESET_IDS as readonly string[]).includes(v);

/** A fresh, mutable copy of a named preset. */
export function presetAppearance(id: CharacterId): CharacterAppearance { return { ...CHARACTER_PRESETS[id] }; }

/** Looks a preset up by display name or id, case-insensitively. Returns null for unknown names. */
export function presetForName(name: string): CharacterAppearance | null {
  const id = String(name).trim().toLowerCase();
  return isPresetId(id) ? presetAppearance(id) : null;
}

export function faceProfileFor(id: CharacterId | string | null | undefined): FaceProfile {
  return isPresetId(id) ? CHARACTER_FACE_PROFILES[id] : DEFAULT_FACE_PROFILE;
}

const LOOK_KEYS = ['skinTone', 'hairStyle', 'hairColor', 'eyeColor', 'facialHair', 'height', 'build', 'outfit', 'outfitColor', 'headwear', 'backpack', 'face', 'brows'] as const;
/** The named preset whose look the appearance currently matches exactly (the name is ignored), or null. */
export function matchPreset(a: Readonly<CharacterAppearance>): CharacterId | null {
  for (const id of PRESET_IDS) {
    const p = CHARACTER_PRESETS[id];
    if (LOOK_KEYS.every((k) => a[k] === p[k])) return id;
  }
  return null;
}
