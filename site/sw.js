const CACHE_NAME = 'biipod-shell-v29';
const SHELL = ['/', '/index.html', '/styles.css?v=29', '/app.js?v=29', '/skins.js?v=29', '/icon.svg', '/download.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('biipod-shell-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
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
