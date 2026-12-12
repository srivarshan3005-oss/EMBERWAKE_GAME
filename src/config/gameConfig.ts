import type { GameConfig } from '@/shared/contracts/module';

export interface DeviceInfo {
  isTouch: boolean;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
}

/** Pure function so it can be unit-tested. URL params: ?quality=low|medium|high&debug=1 */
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
  const table = {
    low: { viewDistanceChunks: 3, maxPixelRatio: 1.25, shadows: false },
    medium: { viewDistanceChunks: 5, maxPixelRatio: 1.5, shadows: false },
    high: { viewDistanceChunks: 6, maxPixelRatio: 2, shadows: true },
  } as const;
  return { quality, ...table[quality], debug: params.get('debug') === '1' };
}
