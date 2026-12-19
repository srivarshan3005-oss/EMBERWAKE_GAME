/**
 * Compact multiplayer encoding of a character look. Pure data: no Three.js, no DOM.
 *
 * A look is an array of 13 small integers. Every slot is an index into the shared appearance lists (or a quantised
 * number), so the packet is about 50 bytes, can never carry free text, and decodes through `sanitizeAppearance`.
 * The player's display name is not part of the look: it travels in the existing `hello` / roster `name` field.
 *
 * Compatibility: the field is optional on the wire. Peers that predate it ignore it and peers that omit it are
 * drawn with the default look in their outfit colour (the previous behaviour). Never reorder the slots; to add a
 * slot append it and accept shorter arrays by leaving the missing slot at its default.
 */
import {
  BROW_STYLES, BUILD_RANGE, DEFAULT_APPEARANCE, EYE_COLORS, FACE_SHAPES, FACIAL_HAIR, HAIR_COLORS, HAIR_STYLES, HEADWEAR,
  HEIGHT_RANGE, OUTFIT_STYLES, SKIN_TONES, sanitizeAppearance,
} from './appearance';
import type { CharacterAppearance } from './appearance';

export type LookWire = readonly number[];

/** Steps used to quantise height and build over their ranges (0..LOOK_STEPS). */
export const LOOK_STEPS = 100;
export const LOOK_SLOTS = 13;

/** Largest legal value of each slot, in wire order. */
const SLOT_MAX: readonly number[] = [
  SKIN_TONES.length - 1, HAIR_STYLES.length - 1, HAIR_COLORS.length - 1, EYE_COLORS.length - 1, FACIAL_HAIR.length - 1,
  LOOK_STEPS, LOOK_STEPS, OUTFIT_STYLES.length - 1, 0xffffff, HEADWEAR.length - 1, 1, FACE_SHAPES.length - 1, BROW_STYLES.length - 1,
];

const quantise = (value: number, lo: number, hi: number): number => Math.round(((Math.min(hi, Math.max(lo, value)) - lo) / (hi - lo)) * LOOK_STEPS);
const dequantise = (step: number, lo: number, hi: number): number => lo + (step / LOOK_STEPS) * (hi - lo);

/** Encodes an appearance (name excluded). */
export function encodeLook(a: Readonly<CharacterAppearance>): number[] {
  const s = sanitizeAppearance(a);
  return [
    s.skinTone, HAIR_STYLES.indexOf(s.hairStyle), s.hairColor, s.eyeColor, FACIAL_HAIR.indexOf(s.facialHair),
    quantise(s.height, HEIGHT_RANGE.min, HEIGHT_RANGE.max), quantise(s.build, BUILD_RANGE.min, BUILD_RANGE.max),
    OUTFIT_STYLES.indexOf(s.outfit), s.outfitColor, HEADWEAR.indexOf(s.headwear), s.backpack ? 1 : 0,
    FACE_SHAPES.indexOf(s.face), BROW_STYLES.indexOf(s.brows),
  ];
}

/** True when `value` is a well-formed look: an array of exactly 13 integers, each within its slot's range. */
export function isLookWire(value: unknown): value is LookWire {
  if (!Array.isArray(value) || value.length !== LOOK_SLOTS) return false;
  return value.every((v, i) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= (SLOT_MAX[i] as number));
}

/**
 * Decodes a look into a safe appearance. Returns null when the value is not a valid look, so callers keep the
 * default look. `name` is applied after sanitising.
 */
export function decodeLook(value: unknown, name: string): CharacterAppearance | null {
  if (!isLookWire(value)) return null;
  const [skin, hairStyle, hairColor, eyeColor, facialHair, height, build, outfit, outfitColor, headwear, backpack, face, brows] = value as readonly number[] as [
    number, number, number, number, number, number, number, number, number, number, number, number, number,
  ];
  return sanitizeAppearance({
    name,
    skinTone: skin, hairStyle: HAIR_STYLES[hairStyle], hairColor, eyeColor, facialHair: FACIAL_HAIR[facialHair],
    height: dequantise(height, HEIGHT_RANGE.min, HEIGHT_RANGE.max), build: dequantise(build, BUILD_RANGE.min, BUILD_RANGE.max),
    outfit: OUTFIT_STYLES[outfit], outfitColor, headwear: HEADWEAR[headwear], backpack: backpack === 1,
    face: FACE_SHAPES[face], brows: BROW_STYLES[brows],
  }, { ...DEFAULT_APPEARANCE, name });
}

/** Stable string key for change detection (same look, same key). */
export function lookKey(look: LookWire | null | undefined): string { return look ? look.join(',') : ''; }
