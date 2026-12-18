/**
 * Save contract. ONE save system for the whole game. Every module that has persistent
 * state implements `Saveable` and registers it with ISaveService.
 *
 * Reserved section ids (do not reuse):
 *   Claude 1: 'game', 'world', 'player'
 *   Claude 2: 'inventory', 'survival', 'crafting', 'construction', 'farming', 'settlement', 'research'
 *   Claude 3: 'npc', 'tribes', 'trade', 'economy', 'quests', 'wildlife', 'events', 'story'
 */
export interface Saveable {
  readonly saveId: string;
  /** Bump when the serialized shape changes; `deserialize` receives the version that was stored. */
  readonly saveVersion: number;
  /** Return plain JSON-serializable data only (no class instances, Maps, Sets, functions, NaN/Infinity). */
  serialize(): unknown;
  /** Restore state. Must tolerate older versions and must not throw on missing optional fields. */
  deserialize(data: unknown, storedVersion: number): void;
  /** Optional: called before a load applies, so stale state can be cleared (e.g. on New Game). */
  reset?(): void;
}

export interface SaveSection {
  version: number;
  data: unknown;
}

export interface SaveEnvelope {
  format: 'emberwake-save';
  formatVersion: 1;
  slot: string;
  savedAt: number;
  sections: Record<string, SaveSection>;
}

export interface SaveSlotInfo {
  slot: string;
  savedAt: number;
}

export interface SaveStorage {
  put(envelope: SaveEnvelope): Promise<void>;
  get(slot: string): Promise<SaveEnvelope | null>;
  remove(slot: string): Promise<void>;
  list(): Promise<SaveSlotInfo[]>;
}

export interface ISaveService {
  register(saveable: Saveable): void;
  /** Select the local save slot used by calls that omit an explicit slot. */
  setActiveSlot(slot: string): void;
  readonly activeSlot: string;
  /** List locally stored save slots and their timestamps. */
  listSlots(): Promise<SaveSlotInfo[]>;
  save(slot?: string, reason?: 'manual' | 'auto'): Promise<boolean>;
  load(slot?: string): Promise<boolean>;
  hasSave(slot?: string): Promise<boolean>;
  deleteSave(slot?: string): Promise<void>;
  /** Export a saved world as a portable JSON document. */
  exportSave(slot?: string): Promise<string | null>;
  /** Validate and store a portable JSON save without applying it to the running world. */
  importSave(raw: string, slot?: string): Promise<boolean>;
  /** Reset every registered saveable to its new-game state. */
  resetAll(): void;
  /** Co-op: read one registered section's current state (null when no such saveable is registered). */
  readSection?(saveId: string): SaveSection | null;
  /** Co-op: apply state to one registered saveable. Returns false when none is registered under that id. */
  applySection?(saveId: string, data: unknown, version: number): boolean;
  readonly defaultSlot: string;
  /**
   * Block every write (manual and automatic) while any owner holds a suspension. Used so a battle royale
   * match can never overwrite the journey slot. Idempotent per owner.
   */
  suspend(owner: string): void;
  resume(owner: string): void;
  readonly suspended: boolean;
  /** Sections whose fresh state could not be serialized in the last save (their previous stored copy was kept). */
  readonly lastSaveWarnings: readonly string[];
}
