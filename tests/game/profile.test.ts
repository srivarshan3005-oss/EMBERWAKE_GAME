import { describe, expect, it } from 'vitest';
import { ProfileStore, normalizeProfileName } from '@/game/ProfileStore';
import type { KeyValueStorage } from '@/game/SettingsStore';
import type { MatchResult } from '@/shared/contracts/match';

class Mem implements KeyValueStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
}
const result = (over: Partial<MatchResult> = {}): MatchResult => ({ matchId: 'm', outcome: 'defeat', placement: 7, totalTeams: 20, kills: 2, damageDealt: 100, survivalSeconds: 90, seed: 1, participants: [], ...over });

describe('ProfileStore', () => {
  it('reads the legacy keys written by earlier versions', () => {
    const storage = new Mem();
    storage.values.set('emberwake.profile.name', '  Ash   Walker ');
    storage.values.set('emberwake.profile.outfit', '0x765044');
    storage.values.set('emberwake.profile.slot', 'journey-2');
    const profile = new ProfileStore(storage);
    expect(profile.name).toBe('Ash Walker');
    expect(profile.outfit).toBe('0x765044');
    expect(profile.slot).toBe('journey-2');
    expect(profile.characterId).toBe('kairo');
  });

  it('rejects unknown outfits, slots and characters instead of trusting storage', () => {
    const storage = new Mem();
    storage.values.set('emberwake.profile.outfit', '0xdeadbeef');
    storage.values.set('emberwake.profile.slot', '../../etc');
    storage.values.set('emberwake.profile.character', 'nobody');
    const profile = new ProfileStore(storage);
    expect(profile.outfit).toBe('0x46534d');
    expect(profile.slot).toBe('autosave');
    expect(profile.characterId).toBe('kairo');
    profile.setSlot('nope');
    profile.setOutfit('nope');
    expect(profile.slot).toBe('autosave');
  });

  it('persists choices and accumulates career stats across instances', () => {
    const storage = new Mem();
    const a = new ProfileStore(storage);
    a.setCharacter('sena');
    a.setName('x'.repeat(40));
    a.recordMatch(result());
    a.recordMatch(result({ outcome: 'victory', placement: 1, kills: 5, matchId: 'm2' }));
    a.recordDeath();
    const b = new ProfileStore(storage);
    expect(b.characterId).toBe('sena');
    expect(b.name).toHaveLength(18);
    expect(b.stats).toEqual({ matchesPlayed: 2, victories: 1, kills: 7, deaths: 1, bestPlacement: 1, survivalSeconds: 180 });
  });

  it('survives corrupt stats and unavailable storage', () => {
    const storage = new Mem();
    storage.values.set('emberwake.profile.stats.v1', '{"matchesPlayed":-5,"kills":"lots","bestPlacement":0}');
    expect(new ProfileStore(storage).stats).toMatchObject({ matchesPlayed: 0, kills: 0, bestPlacement: null });
    const blocked = new ProfileStore({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    blocked.setName('Kira');
    expect(blocked.name).toBe('Kira');
    expect(blocked.persistent).toBe(false);
    expect(normalizeProfileName('   ')).toBe('Wayfarer');
  });
});
