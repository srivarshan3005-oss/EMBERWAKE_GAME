import type { SaveEnvelope, SaveSlotInfo, SaveStorage } from '@/shared/contracts/save';

/** In-memory storage: used by tests and as a fallback when IndexedDB is unavailable (e.g. private mode). */
export class MemorySaveStorage implements SaveStorage {
  private readonly slots = new Map<string, string>();

  async put(envelope: SaveEnvelope): Promise<void> {
    this.slots.set(envelope.slot, JSON.stringify(envelope));
  }
  async get(slot: string): Promise<SaveEnvelope | null> {
    const raw = this.slots.get(slot);
    return raw === undefined ? null : (JSON.parse(raw) as SaveEnvelope);
  }
  async remove(slot: string): Promise<void> {
    this.slots.delete(slot);
  }
  async list(): Promise<SaveSlotInfo[]> {
    return [...this.slots.values()].map((raw) => {
      const e = JSON.parse(raw) as SaveEnvelope;
      return { slot: e.slot, savedAt: e.savedAt };
    });
  }
}
