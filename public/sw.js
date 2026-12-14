// Auto-updating Service Worker for AtoZ 1v1 PWA
// __SW_BUILD_ID__ and __SW_PRECACHE_URLS__ are stamped automatically on every production build.
const SW_VERSION = 'atoz-pwa-__SW_BUILD_ID__';
const RAW_PRECACHE_URLS = '__SW_PRECACHE_URLS__';
const APP_SHELL_URLS = Array.isArray(RAW_PRECACHE_URLS)
  ? RAW_PRECACHE_URLS
  : ['/play?app=1', '/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SW_VERSION);
      // Download every core shell and entry bundle before completing install so
      // updates only prompt "Restart" once the new build is genuinely downloaded.
      await Promise.all(
        APP_SHELL_URLS.map(async (url) => {
          const res = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
          if (!res || !res.ok) {
            throw new Error(`Failed to precache ${url}: ${res ? res.status : 'network error'}`);
          }
          await cache.put(url, res);
        })
      );
      // On first-ever install (no existing controller), activate immediately.
      // On upgrades, stay in waiting state until the user taps Restart (or closes all windows).
      if (!self.registration.active) {
        await self.skipWaiting();
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SW_VERSION).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never serve stale versions, service worker scripts, manifests, or API calls from cache.
  if (
    url.pathname === '/version.json' ||
    url.pathname === '/sw.js' ||
    url.pathname === '/manifest.json' ||
    url.pathname === '/health' ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  // Cache-first with runtime caching for immutable bundles, self-hosted fonts, and small SFX.
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/fonts/') ||
    url.pathname.startsWith('/audio/sfx/')
  ) {
    event.respondWith(
      caches.open(SW_VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const networkRes = await fetch(req);
        if (networkRes && networkRes.ok && networkRes.status === 200) {
          void cache.put(req, networkRes.clone());
        }
        return networkRes;
      })
    );
    return;
  }

  // For document navigations, always prefer live network (bypassing HTTP cache) and
  // fall back to the active build's cached app shell only if offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req.url, { cache: 'no-store', redirect: 'follow', credentials: 'same-origin' }).catch(
        async () => {
          const cache = await caches.open(SW_VERSION);
          return (
            (await cache.match(req.url)) ||
            (await cache.match('/play?app=1')) ||
            (await cache.match('/')) ||
            Response.error()
          );
        }
      )
    );
  }
});
