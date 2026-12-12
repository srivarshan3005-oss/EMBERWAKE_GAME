export type QualityPreference = 'auto' | 'low' | 'medium' | 'high';
export type UiScale = 'small' | 'normal' | 'large';

export interface PlayerSettings {
  quality: QualityPreference;
  reducedMotion: boolean;
  uiScale: UiScale;
}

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
      const record = value as Record<string, unknown>;
      return {
        quality: isQuality(record.quality) ? record.quality : 'auto',
        reducedMotion: typeof record.reducedMotion === 'boolean' ? record.reducedMotion : false,
        uiScale: isUiScale(record.uiScale) ? record.uiScale : 'normal',
      };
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

function isQuality(value: unknown): value is QualityPreference {
  return value === 'auto' || value === 'low' || value === 'medium' || value === 'high';
}

function isUiScale(value: unknown): value is UiScale {
  return value === 'small' || value === 'normal' || value === 'large';
}
