const CACHE_NAME = 'biipod-shell-v26';
const SHELL = ['/', '/index.html', '/styles.css?v=26', '/app.js?v=26', '/skins.js?v=26', '/icon.svg', '/download.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.headers.has("Range")) return;
  if (url.pathname.startsWith('/api/') || url.pathname.endsWith('.apk') || url.pathname.endsWith('update.json')) {
    return;
  }
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
