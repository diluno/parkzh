// App shell + parking data: cache first. Map tiles: stale-while-revalidate, capped.
const APP = 'bluezone-app-v3';
const TILES = 'bluezone-tiles-v1';
const MAX_TILES = 1500;
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest',
  'data/blue.json', 'vendor/maplibre-gl.mjs', 'vendor/maplibre-gl-worker.mjs', 'vendor/maplibre-gl.css',
  'icons/apple-touch-icon.png', 'icons/icon-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k !== APP && k !== TILES).map((k) => caches.delete(k)),
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  if (url.origin === location.origin) {
    // network first for the page itself so updates arrive, cache first for the rest
    if (e.request.mode === 'navigate') {
      e.respondWith(fetch(e.request).then((r) => {
        caches.open(APP).then((c) => c.put('./', r.clone()));
        return r;
      }).catch(() => caches.match('./')));
      return;
    }
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
    return;
  }

  if (url.hostname === 'vectortiles.geo.admin.ch') {
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then((r) => {
        if (r.ok) c.put(e.request, r.clone()).then(() => trim(c));
        return r;
      }).catch(() => hit);
      return hit || net;
    }));
  }
});

let trimming = false;
async function trim(cache) {
  if (trimming) return;
  trimming = true;
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
  trimming = false;
}
