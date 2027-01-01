import type { EventBus } from '@/core/EventBus';
import type { Logger } from '@/core/Logger';
import { silentLogger } from '@/core/Logger';
import { DEFAULT_SLOT } from '@/config/constants';
import type { GameEvents } from '@/shared/events';
import type { ISaveService, SaveEnvelope, SaveSection, SaveStorage, Saveable } from '@/shared/contracts/save';

export function isSaveEnvelope(v: unknown): v is SaveEnvelope {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Partial<SaveEnvelope>;
  if (
    e.format !== 'emberwake-save' || e.formatVersion !== 1 ||
    typeof e.slot !== 'string' || e.slot.length === 0 || e.slot.length > 128 ||
    typeof e.savedAt !== 'number' || !Number.isFinite(e.savedAt) || e.savedAt < 0 ||
    typeof e.sections !== 'object' || e.sections === null || Array.isArray(e.sections)
  ) return false;
  const sections = Object.entries(e.sections as Record<string, unknown>);
  if (sections.length > 128) return false;
  return sections.every(([id, value]) => {
    if (!id || id.length > 128 || !value || typeof value !== 'object' || Array.isArray(value)) return false;
    const section = value as Partial<SaveSection>;
    return Number.isSafeInteger(section.version) && (section.version ?? 0) >= 1 && Object.hasOwn(section, 'data');
  });
}

/**
 * The single save system. Sections are applied in registration order, which follows module
 * dependency order, so (for example) the world is restored before the player.
 * Sections whose owner registers late (module loaded after a load) are applied on registration.
 */
export class SaveManager implements ISaveService {
  readonly defaultSlot = DEFAULT_SLOT;
  private selectedSlot = DEFAULT_SLOT;
  /** Section ids that failed to restore during the most recent load. */
  lastLoadErrors: string[] = [];
  private readonly saveables = new Map<string, Saveable>();
  private pending: SaveEnvelope | null = null;
  private readonly suspensions = new Set<string>();
  /** Serializes storage access: autosave, pause-save and manual save can never interleave their writes. */
  private queue: Promise<unknown> = Promise.resolve();
  private warnings: string[] = [];

  constructor(
    private readonly storage: SaveStorage,
    private readonly events?: EventBus<GameEvents>,
    private readonly log: Logger = silentLogger,
    private readonly now: () => number = Date.now,
  ) {}

  get activeSlot(): string {
    return this.selectedSlot;
  }

  get suspended(): boolean {
    return this.suspensions.size > 0;
  }

  get lastSaveWarnings(): readonly string[] {
    return this.warnings;
  }

  suspend(owner: string): void {
    this.suspensions.add(owner);
  }

  resume(owner: string): void {
    this.suspensions.delete(owner);
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job, job);
    this.queue = run.catch(() => undefined);
    return run;
  }

  setActiveSlot(slot: string): void {
    const value = typeof slot === 'string' ? slot.trim() : '';
    if (!value || value.length > 128) throw new Error('Save slot must contain between 1 and 128 characters');
    this.selectedSlot = value;
  }

  async listSlots() {
    try {
      return await this.storage.list();
    } catch (err) {
      this.log.warn('save slot listing failed', err);
      return [];
    }
  }

  register(saveable: Saveable): void {
    if (this.saveables.has(saveable.saveId)) throw new Error(`Duplicate saveId "${saveable.saveId}"`);
    this.saveables.set(saveable.saveId, saveable);
    const section = this.pending?.sections[saveable.saveId];
    if (section) this.apply(saveable, section);
  }

  readSection(saveId: string): SaveSection | null {
    const s = this.saveables.get(saveId);
    if (!s) return null;
    return { version: s.saveVersion, data: JSON.parse(JSON.stringify(s.serialize() ?? null)) as unknown };
  }

  applySection(saveId: string, data: unknown, version: number): boolean {
    const s = this.saveables.get(saveId);
    if (!s) return false;
    s.deserialize(data, version);
    return true;
  }

  save(slot: string = this.selectedSlot, reason: 'manual' | 'auto' = 'manual'): Promise<boolean> {
    if (this.suspended) return Promise.resolve(this.refused(reason)); // e.g. a match is running: the journey slot stays untouched
    return this.enqueue(() => this.writeSave(slot, reason));
  }

  private refused(reason: 'manual' | 'auto'): false {
    this.log.warn(`${reason} save refused: saving is suspended by ${[...this.suspensions].join(', ')}`);
    return false;
  }

  private async writeSave(slot: string, reason: 'manual' | 'auto'): Promise<boolean> {
    if (this.suspended) return this.refused(reason);
    try {
      const sections: Record<string, SaveSection> = {};
      const warnings: string[] = [];
      let previous: SaveEnvelope | null | undefined;
      // A deliberate save accepts the current state over sections that would not load, but only after the whole
      // unreadable save is backed up. Autosaves never do: they keep the stored copy (below).
      if (reason === 'manual' && this.lastLoadErrors.length > 0 && this.pending) {
        const backup = `${this.pending.slot}.recovery`.slice(0, 128);
        await this.storage.put({ ...this.pending, slot: backup });
        this.log.warn(`unreadable save kept in slot "${backup}"; sections: ${this.lastLoadErrors.join(', ')}`);
        this.lastLoadErrors = [];
      }
      for (const s of this.saveables.values()) {
        // A section that failed to load was reset to empty. Writing that would destroy the player's stored progress
        // (research, inventory, buildings), so autosaves carry the stored copy forward.
        const stored = this.lastLoadErrors.includes(s.saveId) ? this.pending?.sections[s.saveId] : undefined;
        if (stored) {
          sections[s.saveId] = stored;
          warnings.push(s.saveId);
          continue;
        }
        try {
          // JSON round-trip guarantees plain, serializable data and drops accidental class instances.
          sections[s.saveId] = { version: s.saveVersion, data: JSON.parse(JSON.stringify(s.serialize() ?? null)) };
        } catch (err) {
          // One broken serializer must not destroy the whole save: keep that section's last stored copy.
          this.log.error(`serializing section "${s.saveId}" failed`, err);
          warnings.push(s.saveId);
          if (previous === undefined) previous = await this.storage.get(slot).catch(() => null);
          const kept = previous && isSaveEnvelope(previous) ? previous.sections[s.saveId] : undefined;
          if (kept) sections[s.saveId] = kept;
        }
      }
      const envelope: SaveEnvelope = { format: 'emberwake-save', formatVersion: 1, slot, savedAt: this.now(), sections };
      await this.storage.put(envelope);
      this.warnings = warnings;
      this.events?.emit('save:completed', { slot, reason });
      return true;
    } catch (err) {
      this.log.error('save failed', err);
      this.events?.emit('save:failed', { slot, error: err instanceof Error ? err.message : String(err) });
      return false;
    }
  }

  async load(slot: string = this.selectedSlot): Promise<boolean> {
    await this.queue; // never read a slot while a write to it is still in flight
    let envelope: SaveEnvelope | null;
    try {
      envelope = await this.storage.get(slot);
    } catch (err) {
      this.log.error('load failed', err);
      return false;
    }
    if (!envelope || !isSaveEnvelope(envelope)) return false;
    this.lastLoadErrors = [];
    this.pending = envelope;
    for (const s of this.saveables.values()) {
      const section = envelope.sections[s.saveId];
      if (section) this.apply(s, section);
      else s.reset?.();
    }
    this.events?.emit('save:loaded', { slot });
    return true;
  }

  async hasSave(slot: string = this.selectedSlot): Promise<boolean> {
    try {
      return isSaveEnvelope(await this.storage.get(slot));
    } catch {
      return false;
    }
  }

  deleteSave(slot: string = this.selectedSlot): Promise<void> {
    return this.enqueue(() => this.storage.remove(slot));
  }

  async exportSave(slot: string = this.selectedSlot): Promise<string | null> {
    try {
      const envelope = await this.storage.get(slot);
      if (!envelope || !isSaveEnvelope(envelope)) return null;
      return JSON.stringify(envelope);
    } catch (err) {
      this.log.error('save export failed', err);
      return null;
    }
  }

  async importSave(raw: string, slot: string = this.selectedSlot): Promise<boolean> {
    if (typeof raw !== 'string' || raw.length === 0 || raw.length > 50_000_000 || !slot || slot.length > 128) return false;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isSaveEnvelope(parsed)) return false;
      const imported: SaveEnvelope = {
        format: 'emberwake-save', formatVersion: 1, slot,
        savedAt: parsed.savedAt, sections: parsed.sections,
      };
      await this.enqueue(() => this.storage.put(imported));
      return true;
    } catch (err) {
      this.log.warn('save import rejected', err);
      return false;
    }
  }

  resetAll(): void {
    this.pending = null;
    this.lastLoadErrors = [];
    for (const s of this.saveables.values()) s.reset?.();
  }

  private apply(s: Saveable, section: SaveSection): void {
    try {
      s.deserialize(section.data, section.version);
    } catch (err) {
      this.log.error(`failed to restore section "${s.saveId}"`, err);
      this.lastLoadErrors.push(s.saveId);
      try {
        s.reset?.();
      } catch {
        /* ignore secondary failure */
      }
    }
  }
}
