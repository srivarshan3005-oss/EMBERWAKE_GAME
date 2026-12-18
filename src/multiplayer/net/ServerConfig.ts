/** Where the optional cooperative backend lives, plus locally stored profile credentials and ICE settings. */

export const DEFAULT_STUN: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

const KEY_SERVER = 'emberwake.coop.server';
const KEY_PROFILE = 'emberwake.coop.profile';
const KEY_ICE = 'emberwake.coop.ice';

export interface StoredProfile { profileId: string; secret: string }

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function browserStorage(): KeyValueStore | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** Accepts ws(s):// or http(s):// URLs, with or without a path; returns a normalized ws(s):// URL or null. */
export function normalizeServerUrl(input: string | null | undefined): string | null {
  const text = (input ?? '').trim();
  if (!text) return null;
  let candidate = text;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = `${/^(localhost|127\.|\[::1\]|10\.|192\.168\.)/i.test(candidate) ? 'ws' : 'wss'}://${candidate}`;
  }
  try {
    const url = new URL(candidate);
    if (url.protocol === 'http:') url.protocol = 'ws:';
    else if (url.protocol === 'https:') url.protocol = 'wss:';
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
    if (url.pathname === '' || url.pathname === '/') url.pathname = '/ws';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

export interface ServerUrlSources {
  search?: string;
  storage?: KeyValueStore | null;
  buildTime?: string;
  hostname?: string;
}

/** Order: ?server= query → saved setting → build-time VITE_EMBERWAKE_SERVER → localhost default (only on localhost). */
export function resolveServerUrl(sources: ServerUrlSources = {}): string | null {
  const search = sources.search ?? (typeof location !== 'undefined' ? location.search : '');
  const storage = sources.storage === undefined ? browserStorage() : sources.storage;
  const hostname = sources.hostname ?? (typeof location !== 'undefined' ? location.hostname : '');
  const fromQuery = normalizeServerUrl(new URLSearchParams(search).get('server'));
  if (fromQuery) return fromQuery;
  const saved = normalizeServerUrl(storage?.getItem(KEY_SERVER));
  if (saved) return saved;
  const build = normalizeServerUrl(sources.buildTime ?? (import.meta.env?.VITE_EMBERWAKE_SERVER as string | undefined));
  if (build) return build;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') return 'ws://localhost:8787/ws';
  return null;
}

export function saveServerUrl(url: string | null, storage: KeyValueStore | null = browserStorage()): void {
  try {
    if (!storage) return;
    if (url) storage.setItem(KEY_SERVER, url); else storage.removeItem(KEY_SERVER);
  } catch { /* storage unavailable */ }
}

export function loadStoredProfile(storage: KeyValueStore | null = browserStorage()): StoredProfile | null {
  try {
    const raw = storage?.getItem(KEY_PROFILE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredProfile>;
    return typeof parsed.profileId === 'string' && typeof parsed.secret === 'string' ? { profileId: parsed.profileId, secret: parsed.secret } : null;
  } catch { return null; }
}
export function saveStoredProfile(profile: StoredProfile | null, storage: KeyValueStore | null = browserStorage()): void {
  try {
    if (!storage) return;
    if (profile) storage.setItem(KEY_PROFILE, JSON.stringify(profile)); else storage.removeItem(KEY_PROFILE);
  } catch { /* storage unavailable */ }
}

/** Optional user-supplied ICE servers (e.g. their own coturn TURN relay) as a JSON array. */
export function loadCustomIceServers(storage: KeyValueStore | null = browserStorage()): RTCIceServer[] {
  try {
    const raw = storage?.getItem(KEY_ICE);
    return raw ? sanitizeIceServers(JSON.parse(raw)) : [];
  } catch { return []; }
}
export function saveCustomIceServers(json: string, storage: KeyValueStore | null = browserStorage()): RTCIceServer[] {
  const trimmed = json.trim();
  if (!trimmed) { try { storage?.removeItem(KEY_ICE); } catch { /* ignore */ } return []; }
  const parsed = sanitizeIceServers(JSON.parse(trimmed));
  if (parsed.length === 0) throw new Error('No valid ICE servers found. Expected a JSON array like [{"urls":"turn:host:3478","username":"u","credential":"p"}].');
  try { storage?.setItem(KEY_ICE, JSON.stringify(parsed)); } catch { /* ignore */ }
  return parsed;
}

export function sanitizeIceServers(value: unknown): RTCIceServer[] {
  if (!Array.isArray(value)) return [];
  const out: RTCIceServer[] = [];
  for (const entry of value.slice(0, 8)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const urls = (Array.isArray(e.urls) ? e.urls : [e.urls]).filter((u): u is string => typeof u === 'string' && /^(stun|stuns|turn|turns):/i.test(u) && u.length < 200);
    if (urls.length === 0) continue;
    const server: RTCIceServer = { urls: urls.length === 1 ? (urls[0] as string) : urls };
    if (typeof e.username === 'string') server.username = e.username.slice(0, 200);
    if (typeof e.credential === 'string') server.credential = e.credential.slice(0, 400);
    out.push(server);
  }
  return out;
}

/** Combines custom → server-provided → default STUN, without duplicates. */
export function mergeIceServers(...lists: ReadonlyArray<readonly RTCIceServer[] | undefined>): RTCIceServer[] {
  const seen = new Set<string>();
  const out: RTCIceServer[] = [];
  for (const list of lists) {
    for (const server of list ?? []) {
      const key = JSON.stringify([server.urls, server.username ?? '']);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(server);
    }
  }
  return out;
}
