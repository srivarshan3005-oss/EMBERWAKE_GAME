import { describe, expect, it } from 'vitest';
import { AUDIO_KEY, DEFAULT_AUDIO, channelGain, loadAudio, masterGain, sanitizeAudio, saveAudio } from '@/audio/audioSettings';
import { DEFAULT_GRAPHICS, SETTINGS_KEY, loadSettings, sanitizeGraphics, saveSettings, withPreset } from '@/game/settingsModel';

class MemoryStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}

describe('audio settings persistence and validation', () => {
  it('round-trips channel levels and mute states', () => {
    const storage = new MemoryStorage();
    const settings = { ...DEFAULT_AUDIO, master: 0.9, music: 0.25, mutedChannels: { ambient: true } };
    saveAudio(storage as unknown as Storage, settings);
    expect(storage.getItem(AUDIO_KEY)).not.toBeNull();
    expect(loadAudio(storage as unknown as Storage)).toEqual(settings);
    expect(channelGain(settings, 'ambient')).toBe(0);
    expect(masterGain(settings)).toBe(0.9);
  });

  it('clamps invalid levels and safely handles malformed persisted JSON', () => {
    expect(sanitizeAudio({ master: 3, music: -1, effects: Number.NaN, muted: 'yes' })).toEqual({
      ...DEFAULT_AUDIO, master: 1, music: 0,
    });
    const storage = new MemoryStorage();
    storage.values.set(AUDIO_KEY, '{broken');
    expect(loadAudio(storage as unknown as Storage)).toEqual(DEFAULT_AUDIO);
  });
});

describe('graphics settings validation and migration', () => {
  it('clamps render settings and falls back for invalid enum values', () => {
    expect(sanitizeGraphics({ renderDistance: 99, renderScale: 0.1, preset: 'bogus-preset', particles: 'max' })).toMatchObject({
      preset: 'auto', renderDistance: 8, renderScale: 0.5, particles: DEFAULT_GRAPHICS.particles,
    });
  });

  it('migrates legacy v1 preferences and persists the v2 schema', () => {
    const storage = new MemoryStorage();
    storage.values.set('emberwake.settings.v1', JSON.stringify({ quality: 'high', reducedMotion: true, uiScale: 'large' }));
    storage.values.set('emberwake.sensitivity', '1.4');
    const migrated = loadSettings(storage);
    expect(migrated.graphics.preset).toBe('high');
    expect(migrated.accessibility.reducedMotion).toBe(true);
    expect(migrated.accessibility.uiScale).toBe(1.1);
    expect(migrated.controls.mouseSensitivity).toBe(1.4);
    expect(saveSettings(storage, migrated)).toBe(true);
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}')).toHaveProperty('graphics');
  });

  it('resolves a concrete preset without losing mobile mode', () => {
    const current = { ...DEFAULT_GRAPHICS, mobileMode: true };
    expect(withPreset(current, 'low', 'medium')).toMatchObject({ preset: 'low', renderDistance: 3, mobileMode: true });
  });
});
