/** Minimal DOM stand-in so DOM-creating modules can run in the node test environment. */
export class FakeElement {
  style: Record<string, string> = {};
  classList = { add: (_c: string) => undefined, remove: (_c: string) => undefined };
  children: FakeElement[] = [];
  className = ''; textContent = ''; type = ''; min = ''; max = ''; step = ''; value = ''; maxLength = 0; id = ''; parent: FakeElement | null = null;
  appendChild(c: FakeElement): FakeElement { c.parent = this; this.children.push(c); return c; }
  append(...c: FakeElement[]): void { for (const x of c) this.appendChild(x); }
  replaceChildren(...c: FakeElement[]): void { this.children = []; this.append(...c); }
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this); this.parent = null; }
  addEventListener(): void { /* no-op */ }
  removeEventListener(): void { /* no-op */ }
  setAttribute(): void { /* no-op */ }
}
export function installFakeDom(): { storage: Map<string, string>; root: FakeElement } {
  const storage = new Map<string, string>();
  const root = new FakeElement();
  (globalThis as Record<string, unknown>).document = { createElement: () => new FakeElement(), head: new FakeElement(), body: root };
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); }, removeItem: (k: string) => { storage.delete(k); },
  };
  return { storage, root };
}
