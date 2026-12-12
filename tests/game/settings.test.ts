import { describe, expect, it } from 'vitest';
import { DEFAULT_PLAYER_SETTINGS, SettingsStore, type KeyValueStorage } from '../../src/game/SettingsStore';

class MemoryStorage implements KeyValueStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}

describe('SettingsStore', () => {
  it('returns safe defaults when no settings exist', () => {
    expect(new SettingsStore(new MemoryStorage()).load()).toEqual(DEFAULT_PLAYER_SETTINGS);
  });

  it('round-trips supported settings', () => {
    const store = new SettingsStore(new MemoryStorage());
    const settings = { quality: 'high' as const, reducedMotion: true, uiScale: 'large' as const };
    expect(store.save(settings)).toBe(true);
    expect(store.load()).toEqual(settings);
  });

  it('normalizes invalid fields and malformed JSON', () => {
    const storage = new MemoryStorage();
    storage.values.set('emberwake.settings.v1', '{bad json');
    expect(new SettingsStore(storage).load()).toEqual(DEFAULT_PLAYER_SETTINGS);
    storage.values.set('emberwake.settings.v1', JSON.stringify({ quality: 'ultra', reducedMotion: 'yes', uiScale: 'huge' }));
    expect(new SettingsStore(storage).load()).toEqual(DEFAULT_PLAYER_SETTINGS);
  });

  it('does not throw when storage is unavailable', () => {
    const store = new SettingsStore({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(store.load()).toEqual(DEFAULT_PLAYER_SETTINGS);
    expect(store.save({ ...DEFAULT_PLAYER_SETTINGS })).toBe(false);
  });
});
