import type { SaveEnvelope, SaveSlotInfo, SaveStorage } from '@/shared/contracts/save';

const DB_NAME = 'emberwake';
const STORE = 'saves';

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

/** Local-only save storage. No network, no accounts. */
export class IndexedDbSaveStorage implements SaveStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(private readonly factory: IDBFactory = indexedDB) {}

  private db(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const req = this.factory.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'slot' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB open blocked'));
    });
    return this.dbPromise;
  }

  private async store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    return (await this.db()).transaction(STORE, mode).objectStore(STORE);
  }

  async put(envelope: SaveEnvelope): Promise<void> {
    await wrap((await this.store('readwrite')).put(envelope));
  }
  async get(slot: string): Promise<SaveEnvelope | null> {
    const v = await wrap((await this.store('readonly')).get(slot));
    return (v as SaveEnvelope | undefined) ?? null;
  }
  async remove(slot: string): Promise<void> {
    await wrap((await this.store('readwrite')).delete(slot));
  }
  async list(): Promise<SaveSlotInfo[]> {
    const all = (await wrap((await this.store('readonly')).getAll())) as SaveEnvelope[];
    return all.map((e) => ({ slot: e.slot, savedAt: e.savedAt }));
  }
}
