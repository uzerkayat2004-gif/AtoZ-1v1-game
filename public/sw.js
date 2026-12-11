// Auto-updating Service Worker for AtoZ 1v1 PWA (/play?app=1)
// __SW_BUILD_ID__ is stamped automatically on every production build so browsers detect updates immediately.
const SW_VERSION = 'atoz-pwa-__SW_BUILD_ID__';
const APP_SHELL_URLS = ['/play?app=1', '/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(SW_VERSION);
        await Promise.allSettled(
          APP_SHELL_URLS.map((url) =>
            fetch(url, { cache: 'reload' }).then((res) => {
              if (res && res.ok) return cache.put(url, res);
            })
          )
        );
      } catch {
        // Never block install if a pre-warm request fails
      }
      // On first-ever install (no existing controller), activate immediately.
      // On upgrades, stay in waiting state until the user taps "Restart Now".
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

  // For document navigations, always prefer live network and fall back to cached shell only if offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cache = await caches.open(SW_VERSION);
        return (await cache.match('/play?app=1')) || (await cache.match('/')) || Response.error();
      })
    );
  }
});
