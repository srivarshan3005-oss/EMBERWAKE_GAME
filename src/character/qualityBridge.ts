/**
 * Connects the engine's graphics tier to character quality (LOD distances and material detail).
 *
 * The engine currently publishes the tiers 'low' | 'medium' | 'high' on `engine:qualityChanged`, together with
 * the adaptive render scale. Character quality also understands 'ultra' and 'cinematic' so those presets map
 * one-to-one as soon as the graphics settings expose them. Anything unknown falls back to a device-derived
 * safe tier, and a failure here can never affect rendering or gameplay.
 */
import type { GameContext } from '@/shared/contracts/module';
import { Tokens } from '@/shared/tokens';
import '@/shared/contracts/engineEvents';
import { effectiveCharacterQuality, fallbackCharacterQuality, readDeviceHints, setCharacterQuality } from './lod';
import type { CharacterQuality, DeviceHints } from './lod';

/** Applies the graphics tier now and on every change. Returns the unsubscribe function. */
export function bindCharacterQuality(ctx: Pick<GameContext, 'services' | 'events'>, hints: DeviceHints = readDeviceHints()): () => void {
  const fallback: CharacterQuality = fallbackCharacterQuality(hints);
  const apply = (tier: unknown, scale: unknown): void => {
    try { setCharacterQuality(effectiveCharacterQuality(tier, scale, fallback)); } catch { /* quality is cosmetic; never throw into the game */ }
  };
  let gfx: { tier: unknown; resolutionScale: unknown } | undefined;
  try { gfx = ctx.services.tryGet(Tokens.Graphics); } catch { gfx = undefined; }
  if (gfx) apply(gfx.tier, gfx.resolutionScale);
  else setCharacterQuality(fallback);
  return ctx.events.on('engine:qualityChanged', ({ tier, resolutionScale }) => apply(tier, resolutionScale));
}
