/** Original, asset-free survivor appearance model. Pure data: no Three.js, no DOM. */

export const SKIN_TONES: readonly number[] = [0xf0c8a0, 0xd9a77c, 0xb98262, 0x8d5a3b, 0x6a4129, 0x4a2c1e];
export const HAIR_COLORS: readonly number[] = [0x211d1a, 0x403128, 0x6b4a2f, 0x9a6b3a, 0xc9a45c, 0x8a8a86, 0x7a2f22, 0x2a3b55];
export const EYE_COLORS: readonly number[] = [0x25211e, 0x4a3320, 0x3d6b5a, 0x3b5f8a, 0x6a6f73];
export const OUTFIT_COLORS: readonly number[] = [0x46534d, 0x5a4a3a, 0x3f4f66, 0x6b3d36, 0x5d5a3a, 0x4a3f5c, 0x2f3b3a, 0x7a6b52];

/** The original six styles. Seeded survivors keep drawing from this list so their looks never change between versions. */
export const LEGACY_HAIR_STYLES = ['cropped', 'short', 'swept', 'long', 'tied', 'bald'] as const;
export const HAIR_STYLES = [...LEGACY_HAIR_STYLES, 'bun', 'spiky', 'curly', 'braid', 'mohawk'] as const;
export type HairStyle = (typeof HAIR_STYLES)[number];
export const FACIAL_HAIR = ['none', 'stubble', 'beard'] as const;
export type FacialHair = (typeof FACIAL_HAIR)[number];
export const OUTFIT_STYLES = ['field', 'scholar', 'ranger', 'smith'] as const;
export type OutfitStyle = (typeof OUTFIT_STYLES)[number];
export const LEGACY_HEADWEAR = ['none', 'headband', 'goggles', 'hat'] as const;
export const HEADWEAR = [...LEGACY_HEADWEAR, 'hood'] as const;
export type Headwear = (typeof HEADWEAR)[number];
/** Head/face proportion families. Additive to version-1 saves: a missing value reads as 'classic'. */
export const FACE_SHAPES = ['classic', 'round', 'angular', 'broad', 'narrow'] as const;
export type FaceShape = (typeof FACE_SHAPES)[number];
export const BROW_STYLES = ['straight', 'arched', 'heavy', 'soft'] as const;
export type BrowStyle = (typeof BROW_STYLES)[number];

export const HEIGHT_RANGE = { min: 0.9, max: 1.1 } as const;
export const BUILD_RANGE = { min: 0.88, max: 1.14 } as const;

export interface CharacterAppearance {
  name: string;
  skinTone: number;
  hairStyle: HairStyle;
  hairColor: number;
  eyeColor: number;
  facialHair: FacialHair;
  /** Vertical scale multiplier. */
  height: number;
  /** Horizontal (width/depth) scale multiplier. */
  build: number;
  outfit: OutfitStyle;
  /** 0xRRGGBB outfit colour (kept in sync with the lobby outfit selector). */
  outfitColor: number;
  headwear: Headwear;
  backpack: boolean;
  /** Added after save version 1; absent in older data and then defaults to 'classic'. */
  face: FaceShape;
  /** Added after save version 1; absent in older data and then defaults to 'straight'. */
  brows: BrowStyle;
}

export const DEFAULT_APPEARANCE: Readonly<CharacterAppearance> = Object.freeze({
  name: 'Survivor',
  skinTone: 2,
  hairStyle: 'short',
  hairColor: 0,
  eyeColor: 0,
  facialHair: 'stubble',
  height: 1,
  build: 1,
  outfit: 'field',
  outfitColor: 0x46534d,
  headwear: 'none',
  backpack: true,
  face: 'classic',
  brows: 'straight',
});

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const index = (v: unknown, length: number, fallback: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < length ? v : fallback;
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list as readonly unknown[]).includes(v) ? (v as T) : fallback;

/** Validates untrusted data (old saves, imports, localStorage) into a safe appearance. */
export function sanitizeAppearance(raw: unknown, base: Readonly<CharacterAppearance> = DEFAULT_APPEARANCE): CharacterAppearance {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.replace(/[^\p{L}\p{N} '-]/gu, '').trim().slice(0, 18) : '';
  const num = (v: unknown, lo: number, hi: number, fb: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fb);
  const color = (v: unknown, fb: number): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 0xffffff ? v : fb);
  return {
    name: name || base.name,
    skinTone: index(r.skinTone, SKIN_TONES.length, base.skinTone),
    hairStyle: oneOf(HAIR_STYLES, r.hairStyle, base.hairStyle),
    hairColor: index(r.hairColor, HAIR_COLORS.length, base.hairColor),
    eyeColor: index(r.eyeColor, EYE_COLORS.length, base.eyeColor),
    facialHair: oneOf(FACIAL_HAIR, r.facialHair, base.facialHair),
    height: num(r.height, HEIGHT_RANGE.min, HEIGHT_RANGE.max, base.height),
    build: num(r.build, BUILD_RANGE.min, BUILD_RANGE.max, base.build),
    outfit: oneOf(OUTFIT_STYLES, r.outfit, base.outfit),
    outfitColor: color(r.outfitColor, base.outfitColor),
    headwear: oneOf(HEADWEAR, r.headwear, base.headwear),
    backpack: typeof r.backpack === 'boolean' ? r.backpack : base.backpack,
    face: oneOf(FACE_SHAPES, r.face, base.face),
    brows: oneOf(BROW_STYLES, r.brows, base.brows),
  };
}

/** Stable preset generator so every revived survivor keeps a recognisable, deterministic look. */
export function appearanceFromSeed(seed: number, name: string): CharacterAppearance {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  const next = (): number => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967296;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  return {
    name,
    skinTone: Math.floor(next() * SKIN_TONES.length),
    hairStyle: pick(LEGACY_HAIR_STYLES),
    hairColor: Math.floor(next() * HAIR_COLORS.length),
    eyeColor: Math.floor(next() * EYE_COLORS.length),
    facialHair: pick(FACIAL_HAIR),
    height: HEIGHT_RANGE.min + next() * (HEIGHT_RANGE.max - HEIGHT_RANGE.min),
    build: BUILD_RANGE.min + next() * (BUILD_RANGE.max - BUILD_RANGE.min),
    outfit: pick(OUTFIT_STYLES),
    outfitColor: pick(OUTFIT_COLORS),
    headwear: pick(LEGACY_HEADWEAR),
    backpack: next() > 0.35,
    // Drawn last so every earlier value of an existing seed is unchanged.
    face: pick(FACE_SHAPES),
    brows: pick(BROW_STYLES),
  };
}
