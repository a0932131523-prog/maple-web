const CACHE_NAME = 'maple-web-v2.4.0';
const ASSETS = [
  './',
  './index.html',
  './manifest.json?v=240',
  './icon-180.png?v=240',
  './icon-192.png?v=240',
  './icon-512.png?v=240',
  './mascot-mushroom.png?v=220',
  './mascot-slime.png?v=220',
  './mascot-yeti.png?v=220',
  './bg-maple-dark.jpg?v=230',
  './bg-maple-elnath.jpg?v=240',
  './bg-maple-hill.jpg?v=240',
  './bg-maple-temple.jpg?v=240'
];

// Throttle background network revalidation to avoid fighting iOS cold-start radio wakeup
let lastBgCheckAt = 0;
const BG_CHECK_INTERVAL_MS = 15 * 60 * 1000;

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

function fetchWithTimeout(request, ms) {
  if (typeof AbortController === 'undefined') return fetch(request);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

// Ultra-Fast Cache-First Engine for 0ms Instant Cold Launch on iPhone Standalone PWA
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isDocument =
    event.request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html');

  if (isDocument) {
    // Only treat ?u=<timestamp> as explicit manual refresh if triggered within the last 15s!
    // Prevents iOS Standalone PWA persisted ?u= URLs from EVER bypassing cache on future relaunches.
    const uVal = Number(url.searchParams.get('u'));
    const isFreshManualUpdate = Number.isFinite(uVal) && Math.abs(Date.now() - uVal) < 15000;

    if (isFreshManualUpdate) {
      event.respondWith(
        fetchWithTimeout(new Request('./index.html', { cache: 'reload' }), 8000)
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

    // Normal launch: serve cached HTML in <10ms directly from Cache Storage (0ms network wait!)
    event.respondWith(
      caches.match('./index.html').then((cached) => {
        if (cached) {
          const now = Date.now();
          if (now - lastBgCheckAt > BG_CHECK_INTERVAL_MS) {
            lastBgCheckAt = now;
            event.waitUntil(
              fetchWithTimeout(new Request('./index.html', { cache: 'no-cache' }), 4000)
                .then((res) => {
                  if (res && res.status === 200) {
                    return caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', res.clone()));
                  }
                })
                .catch(() => null)
            );
          }
          return cached;
        }
        // First-ever launch before cache is warm
        return fetchWithTimeout(new Request('./index.html', { cache: 'no-cache' }), 6000)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
            }
            return res;
          })
          .catch(() => caches.match('./'));
      })
    );
    return;
  }

  // Static assets (icons & manifest): Cache-first ignoring query string
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetchWithTimeout(event.request, 5000).then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      });
    })
  );
});
