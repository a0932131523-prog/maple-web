const CACHE_NAME = 'maple-web-v1.8.0';
const ASSETS = [
  './',
  './index.html',
  './manifest.json?v=180',
  './icon-180.png?v=180',
  './icon-192.png?v=180',
  './icon-512.png?v=180'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        ASSETS.map((asset) =>
          fetch(new Request(asset, { cache: 'reload' }))
            .then((res) => (res && res.status === 200 ? cache.put(asset, res) : null))
            .catch(() => cache.add(asset).catch(() => null))
        )
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// Cache-First (Stale-While-Revalidate) for INSTANT 0ms cold launch on iPhone!
// Never blocks opening the app waiting for GitHub/4G/5G network round-trips.
// Updates silently in the background for next launch, or immediately when `?u=` manual check is used.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isDocument = event.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');

  if (isDocument) {
    // Explicit manual update check (`?u=...`) goes straight to network
    if (url.searchParams.has('u')) {
      event.respondWith(
        fetch(new Request('./index.html', { cache: 'reload' }))
          .then((response) => {
            if (response && response.status === 200) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
            }
            return response;
          })
          .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
      );
      return;
    }

    // Normal launch: serve cached HTML INSTANTLY (<20ms), refresh cache quietly in background
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match('./index.html').then((cached) => {
          const bgUpdate = fetch(new Request('./index.html', { cache: 'no-cache' }))
            .then((response) => {
              if (response && response.status === 200) {
                cache.put('./index.html', response.clone());
              }
              return response;
            })
            .catch(() => null);

          if (cached) {
            event.waitUntil(bgUpdate);
            return cached;
          }
          return bgUpdate.then((netRes) => netRes || cache.match('./'));
        })
      )
    );
    return;
  }

  // Cache-first for icons & manifest
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
