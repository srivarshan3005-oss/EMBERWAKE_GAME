import type { GameConfig } from '@/shared/contracts/module';
import { QUALITY_PROFILES } from './qualityProfiles';

export interface DeviceInfo {
  isTouch: boolean;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
}

/**
 * Pure function so it can be unit-tested.
 * URL params: ?quality=low|medium|high  ?debug=1  ?fps=30|45|60  ?adaptive=0
 */
export function createGameConfig(params: URLSearchParams, device: DeviceInfo): GameConfig {
  const requested = params.get('quality');
  let quality: GameConfig['quality'];
  if (requested === 'low' || requested === 'medium' || requested === 'high') {
    quality = requested;
  } else if (device.isTouch || (device.deviceMemoryGb !== undefined && device.deviceMemoryGb <= 4)) {
    quality = 'low';
  } else if ((device.hardwareConcurrency ?? 8) <= 4) {
    quality = 'medium';
  } else {
    quality = 'high';
  }
  const { viewDistanceChunks, maxPixelRatio, shadows } = QUALITY_PROFILES[quality];
  const fps = Number(params.get('fps'));
  return {
    quality,
    viewDistanceChunks,
    maxPixelRatio,
    shadows,
    debug: params.get('debug') === '1',
    fpsCap: fps === 30 || fps === 45 || fps === 60 ? fps : 0,
    adaptiveQuality: params.get('adaptive') !== '0',
  };
}
