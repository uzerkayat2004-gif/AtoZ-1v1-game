// Minimal network-first Service Worker enabling native PWA Install App (opens /play?app=1 directly)
const SW_VERSION = 'atoz-pwa-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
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

self.addEventListener('fetch', () => {
  // Pass through to network so Cloudflare edge + live APIs are always fresh.
});
