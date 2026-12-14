import type { PlayerSettings, QualityPreference, UiScale } from '@/shared/contracts/engine';

export type { PlayerSettings, QualityPreference, UiScale };

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DEFAULT_PLAYER_SETTINGS: Readonly<PlayerSettings> = Object.freeze({
  quality: 'auto',
  reducedMotion: false,
  uiScale: 'normal',
});

const STORAGE_KEY = 'emberwake.settings.v1';

/** Small, versioned local settings store. Invalid or unavailable storage safely falls back to defaults. */
export class SettingsStore {
  constructor(private readonly storage?: KeyValueStorage) {}

  load(): PlayerSettings {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PLAYER_SETTINGS };
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== 'object') return { ...DEFAULT_PLAYER_SETTINGS };
      return sanitizePlayerSettings(value as Record<string, unknown>);
    } catch {
      return { ...DEFAULT_PLAYER_SETTINGS };
    }
  }

  save(settings: PlayerSettings): boolean {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
      return Boolean(this.storage);
    } catch {
      return false;
    }
  }
}

/** Field-by-field validation: any invalid field falls back to its default, never to an unsafe value. */
export function sanitizePlayerSettings(record: Record<string, unknown>, base: PlayerSettings = DEFAULT_PLAYER_SETTINGS): PlayerSettings {
  return {
    quality: isQuality(record.quality) ? record.quality : base.quality,
    reducedMotion: typeof record.reducedMotion === 'boolean' ? record.reducedMotion : base.reducedMotion,
    uiScale: isUiScale(record.uiScale) ? record.uiScale : base.uiScale,
  };
}

function isQuality(value: unknown): value is QualityPreference {
  return value === 'auto' || value === 'low' || value === 'medium' || value === 'high';
}

function isUiScale(value: unknown): value is UiScale {
  return value === 'small' || value === 'normal' || value === 'large';
}
