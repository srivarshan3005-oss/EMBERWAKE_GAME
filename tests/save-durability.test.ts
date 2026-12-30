import { describe, expect, it } from 'vitest';
import { IndexedDbSaveStorage } from '../src/save/IndexedDbSaveStorage';

/** Fake IndexedDB: requests always succeed; `abort` decides whether the transaction then commits. */
function factory(opts: { abort?: boolean; failOpens?: number }): IDBFactory {
  let fails = opts.failOpens ?? 0;
  const db = {
    objectStoreNames: { contains: () => true }, close: () => {},
    transaction: () => {
      const tx: Record<string, unknown> = { error: null };
      const request = () => {
        const req: Record<string, unknown> = {};
        setTimeout(() => {
          (req.onsuccess as (() => void) | undefined)?.();
          setTimeout(() => (tx[opts.abort ? 'onabort' : 'oncomplete'] as (() => void) | undefined)?.(), 0);
        }, 0);
        return req;
      };
      tx.objectStore = () => ({ put: request });
      return tx;
    },
  };
  return { open: () => {
    const req: Record<string, unknown> = { result: db, error: new Error('open failed') };
    const fail = fails-- > 0;
    setTimeout(() => (req[fail ? 'onerror' : 'onsuccess'] as () => void)(), 0);
    return req;
  } } as unknown as IDBFactory;
}
const save = { format: 'emberwake-save', formatVersion: 1, slot: 'a', savedAt: 1, sections: {} } as never;

describe('save durability', () => {
  it('rejects a write whose transaction aborts', async () => {
    await expect(new IndexedDbSaveStorage(factory({ abort: true })).put(save)).rejects.toThrow();
  });
  it('retries opening the database after a failure', async () => {
    const s = new IndexedDbSaveStorage(factory({ failOpens: 1 }));
    await expect(s.put(save)).rejects.toThrow('open failed');
    await expect(s.put(save)).resolves.toBeUndefined();
  });
});
