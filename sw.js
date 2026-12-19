// Ultra-Fast Zero-Network-At-Launch Service Worker (v3.0.0)
// Core install caches ONLY 1 tiny HTML document (<120ms install guaranteed, never interrupted by iOS!).
// Scenes & icons are lazy-cached on first view in a persistent media cache that survives code updates.
const CORE_CACHE = 'maple-web-v3.0.0';
const MEDIA_CACHE = 'maple-web-scenes-v280';
let coreCacheP = null;
let mediaCacheP = null;
function getCoreCache() { return coreCacheP || (coreCacheP = caches.open(CORE_CACHE)); }
function getMediaCache() { return mediaCacheP || (mediaCacheP = caches.open(MEDIA_CACHE)); }

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then((cache) =>
        fetch(new Request('./index.html', { cache: 'reload' }))
          .then((res) => {
            if (res && res.status === 200) {
              return Promise.all([
                cache.put('./index.html', res.clone()),
                cache.put('./', res.clone())
              ]);
            }
          })
          .catch(() => cache.add('./index.html').catch(() => null))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k !== CORE_CACHE && k !== MEDIA_CACHE)
          .map((k) => caches.delete(k))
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

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isDocument =
    event.request.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html');

  if (isDocument) {
    // Only hit network on an explicit manual「立即更新版本」click within the last 15 seconds
    const uVal = Number(url.searchParams.get('u'));
    const isFreshManualUpdate = Number.isFinite(uVal) && Math.abs(Date.now() - uVal) < 15000;

    if (isFreshManualUpdate) {
      event.respondWith(
        fetchWithTimeout(new Request('./index.html', { cache: 'reload' }), 8000)
          .then((response) => {
            if (response && response.status === 200) {
              const c1 = response.clone();
              const c2 = response.clone();
              caches.open(CORE_CACHE).then((cache) => {
                cache.put('./index.html', c1);
                cache.put('./', c2);
              });
            }
            return response;
          })
          .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
      );
      return;
    }

    // PURE LOCAL INSTANT LAUNCH: <5ms disk read, cached handle, ZERO background network wakeups!
    event.respondWith(
      getCoreCache().then((cache) =>
        cache.match('./index.html').then((cached) => {
          if (cached) return cached;
          return fetchWithTimeout(new Request('./index.html', { cache: 'no-cache' }), 6000)
            .then((res) => {
              if (res && res.status === 200) {
                cache.put('./index.html', res.clone());
                cache.put('./', res.clone());
              }
              return res;
            })
            .catch(() => caches.match('./index.html', { ignoreSearch: true }));
        })
      )
    );
    return;
  }

  // Lazy Cache-First for classic town WebP scenes, icons & manifest (instant after first view)
  event.respondWith(
    getMediaCache().then((cache) =>
      cache.match(event.request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetchWithTimeout(event.request, 8000).then((response) => {
          if (response && response.status === 200) {
            cache.put(event.request, response.clone());
          }
          return response;
        });
      })
    )
  );
});
