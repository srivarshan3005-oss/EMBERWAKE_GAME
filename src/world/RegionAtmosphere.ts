import { REGIONS } from '@/shared/regions';
import type { RegionId } from '@/shared/types';

/** How a region colours and thickens the air. Tints blend smoothly across region borders. */
export interface RegionAtmosphereProfile {
  /** Linear-ish rgb 0..1 the fog/sky is pulled toward. */
  readonly tint: readonly [number, number, number];
  /** 0..1 strength of that pull. */
  readonly tintMix: number;
  /** Multiplier of fog distance (below 1 = thicker air). */
  readonly fogScale: number;
  /** Multiplier of direct sun intensity. */
  readonly sunScale: number;
}

export const REGION_ATMOSPHERE: Readonly<Record<RegionId, RegionAtmosphereProfile>> = {
  verdant_expanse: { tint: [0.55, 0.72, 0.58], tintMix: 0.2, fogScale: 0.88, sunScale: 0.95 },
  ironback_highlands: { tint: [0.72, 0.8, 0.92], tintMix: 0.12, fogScale: 1.18, sunScale: 1.0 },
  silverflow_basin: { tint: [0.8, 0.88, 0.92], tintMix: 0.05, fogScale: 1.05, sunScale: 1.03 },
  endless_coast: { tint: [0.7, 0.86, 1.0], tintMix: 0.1, fogScale: 1.28, sunScale: 1.05 },
  sunken_plains: { tint: [0.95, 0.86, 0.62], tintMix: 0.14, fogScale: 1.1, sunScale: 1.04 },
  mistveil_wetlands: { tint: [0.78, 0.84, 0.82], tintMix: 0.32, fogScale: 0.55, sunScale: 0.86 },
  forgotten_reach: { tint: [0.7, 0.62, 0.74], tintMix: 0.2, fogScale: 0.8, sunScale: 0.9 },
};

export interface AtmosphereState {
  r: number;
  g: number;
  b: number;
  tintMix: number;
  fogScale: number;
  sunScale: number;
}

export const NEUTRAL_ATMOSPHERE: Readonly<AtmosphereState> = { r: 1, g: 1, b: 1, tintMix: 0, fogScale: 1, sunScale: 1 };

/** Weighted blend of every region's profile (weights are the sampler's region weights, summing to 1). */
export function blendAtmosphere(weights: ArrayLike<number>, out: AtmosphereState): AtmosphereState {
  out.r = out.g = out.b = out.tintMix = out.fogScale = out.sunScale = 0;
  let mixSum = 0;
  for (let i = 0; i < REGIONS.length; i++) {
    const w = weights[i] ?? 0;
    if (w <= 0) continue;
    const p = REGION_ATMOSPHERE[(REGIONS[i] as (typeof REGIONS)[number]).id];
    // Tint colour is weighted by how strongly each region tints, so a clear region does not wash out a misty one.
    const cw = w * p.tintMix;
    out.r += p.tint[0] * cw;
    out.g += p.tint[1] * cw;
    out.b += p.tint[2] * cw;
    mixSum += cw;
    out.tintMix += w * p.tintMix;
    out.fogScale += w * p.fogScale;
    out.sunScale += w * p.sunScale;
  }
  if (mixSum > 0) {
    out.r /= mixSum;
    out.g /= mixSum;
    out.b /= mixSum;
  } else {
    out.r = out.g = out.b = 1;
  }
  return out;
}

/** Exponential approach of `current` toward `target`; frame-rate independent. */
export function smoothAtmosphere(current: AtmosphereState, target: Readonly<AtmosphereState>, dt: number, rate = 0.6): void {
  const k = 1 - Math.exp(-Math.max(0, dt) * rate);
  current.r += (target.r - current.r) * k;
  current.g += (target.g - current.g) * k;
  current.b += (target.b - current.b) * k;
  current.tintMix += (target.tintMix - current.tintMix) * k;
  current.fogScale += (target.fogScale - current.fogScale) * k;
  current.sunScale += (target.sunScale - current.sunScale) * k;
}
