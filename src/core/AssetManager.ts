import * as THREE from 'three';
import type {
  AssetKind,
  AssetLoadOptions,
  AssetLoader,
  AssetRequest,
  AssetStats,
  IAssetService,
} from '@/shared/contracts/engine';
import type { Logger } from './Logger';
import { silentLogger } from './Logger';

export class AssetLoadError extends Error {
  constructor(
    readonly kind: string,
    readonly url: string,
    readonly attempts: number,
    detail: string,
  ) {
    super(`Failed to load ${kind} "${url}" after ${attempts} attempt(s): ${detail}`);
    this.name = 'AssetLoadError';
  }
}

interface Entry {
  kind: string;
  url: string;
  refs: number;
  value?: unknown;
  promise: Promise<unknown>;
  ready: boolean;
}

export interface AssetManagerOptions {
  log?: Logger;
  /** Injectable so retries do not slow tests down. */
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
}

const DEFAULT_RETRIES = 2;
const DEFAULT_TIMEOUT_MS = 15_000;
const PRELOAD_CONCURRENCY = 4;

function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

/**
 * Reference-counted asset cache: identical concurrent requests share one fetch, failures retry with backoff,
 * and the last `release` disposes the underlying resource (e.g. a GPU texture). Everything is same-origin /
 * bundled, so it works fully offline once the files are cached by the browser or service worker.
 */
export class AssetManager implements IAssetService {
  private readonly entries = new Map<string, Entry>();
  private readonly loaders = new Map<string, AssetLoader>();
  private readonly log: Logger;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly fetchImpl: () => typeof fetch;
  private failedCount = 0;
  private loadedCount = 0;
  private retriedCount = 0;

  constructor(options: AssetManagerOptions = {}) {
    this.log = options.log ?? silentLogger;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.fetchImpl = () => options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.registerBuiltIns();
  }

  registerLoader<T>(kind: AssetKind, loader: AssetLoader<T>): void {
    this.loaders.set(kind, loader as AssetLoader);
  }

  async load<T = unknown>(kind: AssetKind, url: string, options: AssetLoadOptions = {}): Promise<T> {
    const key = `${kind}:${url}`;
    let entry = this.entries.get(key);
    if (!entry) {
      const created: Entry = {
        kind,
        url,
        refs: 0,
        ready: false,
        promise: Promise.resolve(),
      };
      created.promise = this.fetchWithRetry(kind, url, options).then(
        (value) => {
          created.value = value;
          created.ready = true;
          this.loadedCount++;
          return value;
        },
        (error: unknown) => {
          if (this.entries.get(key) === created) this.entries.delete(key);
          this.failedCount++;
          throw error;
        },
      );
      this.entries.set(key, created);
      entry = created;
    }
    entry.refs++;
    try {
      return (await entry.promise) as T;
    } catch (error) {
      entry.refs--;
      throw error;
    }
  }

  async preload(
    requests: readonly AssetRequest[],
    onProgress?: (done: number, total: number, request: AssetRequest) => void,
    options: AssetLoadOptions = {},
  ): Promise<{ failed: { request: AssetRequest; error: string }[] }> {
    const failed: { request: AssetRequest; error: string }[] = [];
    let done = 0;
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < requests.length) {
        const request = requests[next++]!;
        try {
          await this.load(request.kind, request.url, options);
        } catch (error) {
          failed.push({ request, error: error instanceof Error ? error.message : String(error) });
        }
        done++;
        onProgress?.(done, requests.length, request);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PRELOAD_CONCURRENCY, requests.length) }, worker));
    return { failed };
  }

  has(kind: AssetKind, url: string): boolean {
    return this.entries.get(`${kind}:${url}`)?.ready === true;
  }

  peek<T = unknown>(kind: AssetKind, url: string): T | undefined {
    const entry = this.entries.get(`${kind}:${url}`);
    return entry?.ready ? (entry.value as T) : undefined;
  }

  release(kind: AssetKind, url: string): void {
    const key = `${kind}:${url}`;
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.refs = Math.max(0, entry.refs - 1);
    if (entry.refs > 0 || !entry.ready) return;
    this.entries.delete(key);
    this.disposeEntry(entry);
  }

  get stats(): AssetStats {
    let cached = 0;
    let inFlight = 0;
    for (const entry of this.entries.values()) {
      if (entry.ready) cached++;
      else inFlight++;
    }
    return { cached, inFlight, failed: this.failedCount, loaded: this.loadedCount, retried: this.retriedCount };
  }

  dispose(): void {
    for (const entry of this.entries.values()) if (entry.ready) this.disposeEntry(entry);
    this.entries.clear();
  }

  private disposeEntry(entry: Entry): void {
    try {
      this.loaders.get(entry.kind)?.dispose?.(entry.value);
    } catch (error) {
      this.log.warn(`asset dispose failed for ${entry.kind} ${entry.url}`, error);
    }
  }

  private async fetchWithRetry(kind: string, url: string, options: AssetLoadOptions): Promise<unknown> {
    const loader = this.loaders.get(kind);
    if (!loader) throw new AssetLoadError(kind, url, 0, `no loader registered for kind "${kind}"`);
    const retries = Math.max(0, options.retries ?? DEFAULT_RETRIES);
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let lastError = 'unknown error';
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (options.signal?.aborted) throw new DOMException('Asset load aborted', 'AbortError');
      const controller = new AbortController();
      const onAbort = (): void => controller.abort();
      options.signal?.addEventListener('abort', onAbort, { once: true });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      try {
        return await loader.load(url, controller.signal);
      } catch (error) {
        if (isAbort(error) && !timedOut) throw error; // caller cancelled: never retry
        lastError = timedOut ? `timed out after ${timeoutMs} ms` : error instanceof Error ? error.message : String(error);
        this.log.warn(`asset ${kind} ${url} attempt ${attempt + 1} failed: ${lastError}`);
        if (attempt < retries) {
          this.retriedCount++;
          await this.sleep(Math.min(2000, 250 * 2 ** attempt));
        }
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
      }
    }
    throw new AssetLoadError(kind, url, retries + 1, lastError);
  }

  private async request(url: string, signal: AbortSignal): Promise<Response> {
    const response = await this.fetchImpl()(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }

  private registerBuiltIns(): void {
    this.registerLoader<unknown>('json', { load: async (url, signal) => (await this.request(url, signal)).json() as Promise<unknown> });
    this.registerLoader<string>('text', { load: async (url, signal) => (await this.request(url, signal)).text() });
    this.registerLoader<ArrayBuffer>('arrayBuffer', { load: async (url, signal) => (await this.request(url, signal)).arrayBuffer() });
    this.registerLoader<THREE.Texture>('texture', {
      load: (url, signal) =>
        new Promise<THREE.Texture>((resolve, reject) => {
          if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'));
          const onAbort = (): void => reject(new DOMException('aborted', 'AbortError'));
          signal.addEventListener('abort', onAbort, { once: true });
          new THREE.TextureLoader().load(
            url,
            (texture) => {
              signal.removeEventListener('abort', onAbort);
              resolve(texture);
            },
            undefined,
            () => {
              signal.removeEventListener('abort', onAbort);
              reject(new Error('texture failed to load'));
            },
          );
        }),
      dispose: (texture) => texture.dispose(),
    });
  }
}
