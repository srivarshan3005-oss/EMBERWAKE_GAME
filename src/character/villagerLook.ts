/**
 * Appearance and expression for NPC villagers drawn with the character system. Pure logic: no Three.js, no DOM.
 * The simulation (civilization/villagers) stays authoritative; this only decides how a villager looks and
 * which face they are making.
 */
import { BUILD_RANGE, EYE_COLORS, HAIR_COLORS, HEIGHT_RANGE, SKIN_TONES, appearanceFromSeed, sanitizeAppearance } from './appearance';
import type { CharacterAppearance } from './appearance';
import type { ExpressionName } from './face';
import { isPresetId, presetAppearance } from './presets';
import type { Appearance } from '@/revival/types';
import type { ActivityType, Needs } from '@/civilization/types';

/** FNV-1a hash used to give every villager a stable, id-derived look. */
export function villagerHash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Index of the palette colour closest to `color` (RGB distance). */
export function nearestPaletteIndex(palette: readonly number[], color: number): number {
  let best = 0; let bestD = Infinity;
  const r = (color >> 16) & 255; const g = (color >> 8) & 255; const b = color & 255;
  palette.forEach((c, i) => {
    const d = (((c >> 16) & 255) - r) ** 2 + (((c >> 8) & 255) - g) ** 2 + ((c & 255) - b) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

export interface VillagerLookInput {
  readonly id: string;
  readonly name: string;
  readonly storyId?: string;
  /** Authored look of a revived named character, if any. */
  readonly look?: Appearance;
}

/**
 * Character appearance for a villager.
 * - Named survivors (Kairo, Mira, Doran, Sena, Taven) keep their authored preset.
 * - Other revived characters keep their authored colours, build and hair style.
 * - Everyone else gets a stable, varied look derived from their id.
 * The result always passes `sanitizeAppearance`, so it is safe to hand to `PlayerAvatar.setAppearance`.
 */
export function villagerAppearance(v: VillagerLookInput): CharacterAppearance {
  const seeded = appearanceFromSeed(villagerHash(v.id), v.name);
  if (v.storyId && isPresetId(v.storyId)) return sanitizeAppearance({ ...presetAppearance(v.storyId), name: v.name });
  const look = v.look;
  if (!look) return seeded;
  return sanitizeAppearance({
    ...seeded,
    name: v.name,
    skinTone: nearestPaletteIndex(SKIN_TONES, look.skin),
    hairColor: nearestPaletteIndex(HAIR_COLORS, look.hair),
    eyeColor: Math.min(seeded.eyeColor, EYE_COLORS.length - 1),
    hairStyle: look.hairStyle,
    outfitColor: look.outfit,
    height: Math.min(HEIGHT_RANGE.max, Math.max(HEIGHT_RANGE.min, look.height)),
    build: Math.min(BUILD_RANGE.max, Math.max(BUILD_RANGE.min, look.build)),
  }, seeded);
}

/** Sets a villager's face from their needs and activity. Returns null when the resting look should show. */
export function villagerExpression(needs: Partial<Needs> | undefined, activity: ActivityType | undefined): { name: ExpressionName; intensity: number } | null {
  const low = (n: number | undefined, limit: number): boolean => typeof n === 'number' && Number.isFinite(n) && n < limit;
  if (low(needs?.health, 20)) return { name: 'pain', intensity: 0.7 };
  if (activity === 'sleep') return { name: 'asleep', intensity: 1 };
  if (low(needs?.hunger, 15) || low(needs?.rest, 15)) return { name: 'tired', intensity: 0.9 };
  if (low(needs?.social, 15)) return { name: 'sad', intensity: 0.6 };
  if (activity === 'work') return { name: 'focused', intensity: 0.45 };
  if (activity === 'socialize') return { name: 'happy', intensity: 0.7 };
  return null;
}
