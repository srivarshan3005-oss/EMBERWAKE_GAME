/**
 * Reference-counted cache for GPU resources (geometries, materials, textures) that many
 * characters can share. Pure TypeScript: no Three.js, no DOM, so it is unit-testable anywhere.
 *
 * A resource is created on first `acquire`, reused afterwards and disposed exactly once,
 * when the last holder calls `release`.
 */
export class RefCountedCache<T> {
  private readonly entries = new Map<string, { value: T; refs: number }>();
  private readonly disposer: (value: T) => void;

  constructor(disposer: (value: T) => void) {
    this.disposer = disposer;
  }

  /** Returns the cached value for `key`, creating it with `create` when absent. Adds one reference. */
  acquire(key: string, create: () => T): T {
    const hit = this.entries.get(key);
    if (hit) { hit.refs++; return hit.value; }
    const value = create();
    this.entries.set(key, { value, refs: 1 });
    return value;
  }

  /** Drops one reference. Unknown keys are ignored so double-release can never throw. */
  release(key: string): void {
    const hit = this.entries.get(key);
    if (!hit) return;
    hit.refs--;
    if (hit.refs <= 0) {
      this.entries.delete(key);
      this.disposer(hit.value);
    }
  }

  refsOf(key: string): number { return this.entries.get(key)?.refs ?? 0; }
  get size(): number { return this.entries.size; }

  /** Disposes everything regardless of holders (engine shutdown / tests). */
  clear(): void {
    for (const e of this.entries.values()) this.disposer(e.value);
    this.entries.clear();
  }
}
