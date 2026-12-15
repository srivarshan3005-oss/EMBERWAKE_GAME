import { CHARACTERS } from '@/shared/lore';
import type { CareerStats, IProfileService } from '@/shared/contracts/flow';
import type { MatchResult } from '@/shared/contracts/match';
import type { CharacterId } from '@/shared/types';
import type { KeyValueStorage } from './SettingsStore';

export const OUTFIT_CHOICES: readonly { value: string; label: string }[] = [
  { value: '0x46534d', label: 'Moss field jacket' },
  { value: '0x765044', label: 'Rust expedition jacket' },
  { value: '0x46576f', label: 'Slate expedition jacket' },
];
export const SAVE_SLOTS: readonly { value: string; label: string }[] = [
  { value: 'autosave', label: 'Existing Quick Save' },
  { value: 'journey-1', label: 'Journey Slot 1' },
  { value: 'journey-2', label: 'Journey Slot 2' },
  { value: 'journey-3', label: 'Journey Slot 3' },
];

// Legacy raw-string keys are kept so an upgrade never loses a player's name, outfit or slot.
const KEYS = {
  name: 'emberwake.profile.name',
  outfit: 'emberwake.profile.outfit',
  slot: 'emberwake.profile.slot',
  character: 'emberwake.profile.character',
  stats: 'emberwake.profile.stats.v1',
} as const;

export const DEFAULT_PROFILE_NAME = 'Wayfarer';
const EMPTY_STATS: CareerStats = { matchesPlayed: 0, victories: 0, kills: 0, deaths: 0, bestPlacement: null, survivalSeconds: 0 };

export function isCharacterId(value: unknown): value is CharacterId {
  return typeof value === 'string' && Object.hasOwn(CHARACTERS, value);
}

export function normalizeProfileName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 18) || DEFAULT_PROFILE_NAME;
}

const nonNegative = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);

/** Device-local profile. Replaces the scattered localStorage reads that used to live inside the flow UI. */
export class ProfileStore implements IProfileService {
  private nameValue = DEFAULT_PROFILE_NAME;
  private outfitValue = OUTFIT_CHOICES[0]!.value;
  private slotValue = SAVE_SLOTS[0]!.value;
  private characterValue: CharacterId = 'kairo';
  private statsValue: CareerStats = { ...EMPTY_STATS };
  /** False once a write failed: the UI can tell the player their choices will not survive a reload. */
  persistent = true;

  constructor(private readonly storage?: KeyValueStorage) {
    this.nameValue = normalizeProfileName(this.read(KEYS.name) ?? '');
    const outfit = this.read(KEYS.outfit);
    if (OUTFIT_CHOICES.some((o) => o.value === outfit)) this.outfitValue = outfit!;
    const slot = this.read(KEYS.slot);
    if (SAVE_SLOTS.some((s) => s.value === slot)) this.slotValue = slot!;
    const character = this.read(KEYS.character);
    if (isCharacterId(character)) this.characterValue = character;
    this.statsValue = this.readStats();
  }

  get name(): string {
    return this.nameValue;
  }
  get outfit(): string {
    return this.outfitValue;
  }
  get slot(): string {
    return this.slotValue;
  }
  get characterId(): CharacterId {
    return this.characterValue;
  }
  get stats(): Readonly<CareerStats> {
    return this.statsValue;
  }

  setName(name: string): string {
    this.nameValue = normalizeProfileName(name);
    this.write(KEYS.name, this.nameValue);
    return this.nameValue;
  }

  setOutfit(outfit: string): void {
    if (!OUTFIT_CHOICES.some((o) => o.value === outfit)) return;
    this.outfitValue = outfit;
    this.write(KEYS.outfit, outfit);
  }

  setSlot(slot: string): void {
    if (!SAVE_SLOTS.some((s) => s.value === slot)) return;
    this.slotValue = slot;
    this.write(KEYS.slot, slot);
  }

  setCharacter(id: CharacterId): void {
    if (!isCharacterId(id)) return;
    this.characterValue = id;
    this.write(KEYS.character, id);
  }

  recordMatch(result: MatchResult): void {
    const s = this.statsValue;
    this.statsValue = {
      matchesPlayed: s.matchesPlayed + 1,
      victories: s.victories + (result.outcome === 'victory' ? 1 : 0),
      kills: s.kills + result.kills,
      deaths: s.deaths,
      bestPlacement: s.bestPlacement === null ? result.placement : Math.min(s.bestPlacement, result.placement),
      survivalSeconds: s.survivalSeconds + Math.max(0, result.survivalSeconds),
    };
    this.writeStats();
  }

  recordDeath(): void {
    this.statsValue = { ...this.statsValue, deaths: this.statsValue.deaths + 1 };
    this.writeStats();
  }

  private readStats(): CareerStats {
    try {
      const raw = this.read(KEYS.stats);
      if (!raw) return { ...EMPTY_STATS };
      const v = JSON.parse(raw) as Record<string, unknown>;
      const best = typeof v.bestPlacement === 'number' && Number.isFinite(v.bestPlacement) && v.bestPlacement >= 1 ? Math.floor(v.bestPlacement) : null;
      return {
        matchesPlayed: Math.floor(nonNegative(v.matchesPlayed)),
        victories: Math.floor(nonNegative(v.victories)),
        kills: Math.floor(nonNegative(v.kills)),
        deaths: Math.floor(nonNegative(v.deaths)),
        bestPlacement: best,
        survivalSeconds: nonNegative(v.survivalSeconds),
      };
    } catch {
      return { ...EMPTY_STATS };
    }
  }

  private writeStats(): void {
    this.write(KEYS.stats, JSON.stringify(this.statsValue));
  }

  private read(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string): void {
    try {
      if (!this.storage) throw new Error('no storage');
      this.storage.setItem(key, value);
    } catch {
      this.persistent = false;
    }
  }
}
