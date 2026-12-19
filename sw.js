// Ağ öncelikli servis çalışanı: yalnızca uygulamanın statik dosyalarını saklar.
const CACHE = 'avsync-v2';
const STATIC_PATHS = new Set([
  './', './index.html', './styles.css', './audio.js', './session.js', './sync.js',
  './app.js', './manifest.webmanifest', './icon.svg', './vendor/peerjs.min.js',
  './peerjs.min.js'
].map((path) => new URL(path, self.registration.scope).pathname));

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await caches.delete('avsync-v1');
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin ||
      !STATIC_PATHS.has(url.pathname) ||
      (url.search && !/^\?v=[a-zA-Z0-9._-]+$/.test(url.search))) return;
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && !res.redirected) {
        try {
          const cache = await caches.open(CACHE);
          await cache.put(req, res.clone());
        } catch (e) {}
      }
      return res;
    } catch (e) {
      const cache = await caches.open(CACHE);
      return (await cache.match(req)) || Response.error();
    }
  })());
});
