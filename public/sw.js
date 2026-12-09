/*
 * jemput service worker: caches the app shell so the roll call opens offline.
 * - Precaches the start page, the manifests (one per language) and icons on install.
 * - Hashed build assets (/assets/...) are cache-first (their names change when the content changes).
 * - Page navigations are network-first, falling back to the cached start page when offline.
 * - Other same-origin GET requests are stale-while-revalidate.
 * - Cache lookups ignore the Vary header: preview/static servers may send "Vary: Origin", and
 *   <script crossorigin>/<link crossorigin> requests carry an Origin header while precache
 *   requests do not, which would otherwise make cached assets miss.
 * Bump VERSION to drop old caches.
 */
const VERSION = 'v1';
const CACHE = `jemput-${VERSION}`;
const SCOPE = new URL(self.registration.scope);
const START_URL = new URL('./', SCOPE).href;
const PRECACHE = [
  './',
  './manifest.webmanifest',
  './manifest.ms.webmanifest',
  './manifest.zh.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
].map((p) => new URL(p, SCOPE).href);

/** Stores the page and the build assets it references, so the first visit is enough to work offline. */
async function precacheStartPage(cache) {
  const response = await fetch(START_URL, { cache: 'reload' });
  if (!response.ok) return;
  const html = await response.clone().text();
  await cache.put(START_URL, response);
  const assets = new Set();
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url = new URL(m[1], START_URL);
    if (
      url.origin === SCOPE.origin &&
      url.pathname.startsWith(new URL('assets/', SCOPE).pathname)
    ) {
      assets.add(url.href);
    }
  }
  await Promise.all([...assets].map((u) => cache.add(u).catch(() => undefined)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(PRECACHE.slice(1));
      await precacheStartPage(cache).catch(() => undefined);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('jemput-') && k !== CACHE).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function networkFirstPage(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(START_URL, response.clone());
    return response;
  } catch (error) {
    const cached =
      (await cache.match(request, { ignoreVary: true })) ||
      (await cache.match(START_URL, { ignoreVary: true }));
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreVary: true });
  const update = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  if (cached) return cached;
  const response = await update;
  if (response) return response;
  return Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== SCOPE.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(request));
  } else if (url.pathname.startsWith(new URL('assets/', SCOPE).pathname)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});
