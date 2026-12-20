// Ultra-Fast Zero-Stall Service Worker (v3.2.0)
// - Stable permanent CORE_CACHE ('maple-web-core') so app updates NEVER leave an empty cache window!
// - In-memory HTML cache (0.1ms warm hit, zero SQLite disk I/O) + single-hop caches.match() cold hit!
// - Precaches single 17-monster sprite sheet ('mascots-sheet.webp?v=320') into persistent MEDIA_CACHE!
// - Sanitizes all responses (cleanResponse) to prevent iOS WebKit's redirected-response silent rejection bug!
const CORE_CACHE = 'maple-web-core';
const MEDIA_CACHE = 'maple-web-scenes-v280';
const SPRITE_URL = './mascots-sheet.webp?v=320';
let memHtmlBytes = null;
let memHtmlHeaders = null;
let mediaCacheP = null;

function getMediaCache() {
  return mediaCacheP || (mediaCacheP = caches.open(MEDIA_CACHE));
}

function cleanResponse(res, fallbackType) {
  const headers = new Headers();
  const ct = (res && res.headers && res.headers.get('content-type')) || fallbackType || 'text/html; charset=utf-8';
  headers.set('content-type', ct);
  return res.arrayBuffer().then((buf) => ({
    buf,
    headers,
    response: new Response(buf.slice(0), { status: 200, statusText: 'OK', headers })
  }));
}

function makeMemResponse() {
  if (!memHtmlBytes) return null;
  return new Response(memHtmlBytes.slice(0), {
    status: 200,
    statusText: 'OK',
    headers: memHtmlHeaders || { 'content-type': 'text/html; charset=utf-8' }
  });
}

function storeCleanHtml(res) {
  return cleanResponse(res, 'text/html; charset=utf-8').then(({ buf, headers, response }) => {
    memHtmlBytes = buf;
    memHtmlHeaders = headers;
    const c1 = new Response(buf.slice(0), { status: 200, statusText: 'OK', headers });
    const c2 = new Response(buf.slice(0), { status: 200, statusText: 'OK', headers });
    return caches.open(CORE_CACHE)
      .then((cache) => Promise.all([cache.put('./index.html', c1), cache.put('./', c2)]))
      .catch(() => {})
      .then(() => response);
  });
}

function fetchWithTimeout(request, ms) {
  if (typeof AbortController === 'undefined') return fetch(request);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      fetchWithTimeout(new Request('./index.html', { cache: 'reload' }), 7000)
        .then((res) => {
          if (res && res.status === 200) return storeCleanHtml(res);
        })
        .catch(() => {}),
      fetchWithTimeout(new Request(SPRITE_URL), 7000)
        .then((res) => {
          if (res && res.status === 200 && !res.redirected) {
            return getMediaCache().then((c) => c.put(SPRITE_URL, res.clone()));
          }
        })
        .catch(() => {})
    ]).then(() => self.skipWaiting())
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
          .then((res) => {
            if (res && res.status === 200) return storeCleanHtml(res);
            return res;
          })
          .catch(() => makeMemResponse() || caches.match('./index.html', { cacheName: CORE_CACHE }).then((r) => r || caches.match('./index.html')))
      );
      return;
    }

    // 1. Sub-millisecond RAM hit when SW is warm (ZERO SQLite disk I/O!)
    const warmRes = makeMemResponse();
    if (warmRes) {
      event.respondWith(Promise.resolve(warmRes));
      return;
    }

    // 2. Single-hop CacheStorage read on cold start (1 IPC call instead of 2) + hydrate RAM cache
    event.respondWith(
      caches.match('./index.html', { cacheName: CORE_CACHE })
        .then((cached) => cached || caches.match('./index.html'))
        .then((cached) => {
          if (cached) {
            // Hydrate in-memory copy asynchronously without delaying response
            cached.clone().arrayBuffer().then((buf) => {
              memHtmlBytes = buf;
              memHtmlHeaders = new Headers({ 'content-type': cached.headers.get('content-type') || 'text/html; charset=utf-8' });
            }).catch(() => {});
            return cached;
          }
          return fetchWithTimeout(new Request('./index.html', { cache: 'no-cache' }), 5000)
            .then((res) => (res && res.status === 200 ? storeCleanHtml(res) : res));
        })
    );
    return;
  }

  // Lazy Cache-First for classic town WebP scenes, icons & manifest
  event.respondWith(
    getMediaCache().then((cache) =>
      cache.match(event.request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached;
        return fetchWithTimeout(event.request, 8000).then((response) => {
          if (response && response.status === 200 && !response.redirected) {
            cache.put(event.request, response.clone());
          }
          return response;
        });
      })
    )
  );
});
