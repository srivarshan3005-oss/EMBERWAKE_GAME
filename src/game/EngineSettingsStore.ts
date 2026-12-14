import type { EngineSettings } from '@/shared/contracts/engine';
import type { KeyValueStorage } from './SettingsStore';

const STORAGE_KEY = 'emberwake.engine.v1';

export const DEFAULT_ENGINE_SETTINGS: Readonly<EngineSettings> = Object.freeze({
  fpsCap: 0,
  adaptiveQuality: true,
  audio: Object.freeze({ master: 0.8, music: 0.6, sfx: 0.9, ui: 0.8, voice: 1, muted: false }),
});

const volume = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

/** Field-by-field validation of untrusted (stored or patched) engine settings. */
export function sanitizeEngineSettings(value: unknown, base: EngineSettings = DEFAULT_ENGINE_SETTINGS): EngineSettings {
  const record = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const audio = record.audio && typeof record.audio === 'object' ? (record.audio as Record<string, unknown>) : {};
  const fps = record.fpsCap;
  return {
    fpsCap: fps === 0 || fps === 30 || fps === 45 || fps === 60 ? fps : base.fpsCap,
    adaptiveQuality: typeof record.adaptiveQuality === 'boolean' ? record.adaptiveQuality : base.adaptiveQuality,
    audio: {
      master: volume(audio.master, base.audio.master),
      music: volume(audio.music, base.audio.music),
      sfx: volume(audio.sfx, base.audio.sfx),
      ui: volume(audio.ui, base.audio.ui),
      voice: volume(audio.voice, base.audio.voice),
      muted: typeof audio.muted === 'boolean' ? audio.muted : base.audio.muted,
    },
  };
}

/** Local, versioned store for engine-level settings (frame cap, adaptive quality, audio mix). */
export class EngineSettingsStore {
  constructor(private readonly storage?: KeyValueStorage) {}

  load(): EngineSettings {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      return raw ? sanitizeEngineSettings(JSON.parse(raw)) : sanitizeEngineSettings({});
    } catch {
      return sanitizeEngineSettings({});
    }
  }

  save(settings: EngineSettings): boolean {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
      return Boolean(this.storage);
    } catch {
      return false;
    }
  }
}
