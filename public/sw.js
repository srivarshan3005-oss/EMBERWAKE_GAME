/* EMBERWAKE service worker: makes the installed app load and play fully offline.
   The build id and file list below are filled in by the build (vite.config.ts). */
const BUILD_ID = '__BUILD_ID__';
const PRECACHE = __PRECACHE__;
const CACHE = `emberwake-${BUILD_ID}`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const scope = self.registration.scope;
    // Individually tolerant: one missing optional file must not block installation.
    await Promise.allSettled(PRECACHE.map((path) => cache.add(new Request(new URL(path, scope).href, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('emberwake-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;

  if (req.mode === 'navigate') {
    // Network first for the page so updates arrive, cached shell when offline.
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(CACHE);
        cache.put(new URL('./', self.registration.scope).href, fresh.clone()).catch(() => undefined);
        return fresh;
      } catch {
        const cache = await caches.open(CACHE);
        return (await cache.match(req, { ignoreSearch: true, ignoreVary: true })) ?? (await cache.match(new URL('./', self.registration.scope).href, { ignoreVary: true })) ?? (await cache.match(new URL('index.html', self.registration.scope).href, { ignoreVary: true })) ?? Response.error();
      }
    })());
    return;
  }

  // Everything else: cache first (build output is content-hashed), fill the cache on a miss.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone()).catch(() => undefined);
      return res;
    } catch {
      return Response.error();
    }
  })());
});
