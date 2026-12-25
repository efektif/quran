/*
 * Service worker: offline reading for the static export.
 *
 * - Navigations: network-first, falling back to cache (and finally the home
 *   shell) so users always get fresh pages when online.
 * - /data/*.json: stale-while-revalidate, so a corrected data file replaces
 *   the cached copy on the next online visit instead of staying stale
 *   forever; the "Unduh semua data" action pre-fills quran-data-v1.
 * - /_next/static/*: cache-first (content-hashed, never changes).
 * - Other same-origin files (route payloads, icons): stale-while-revalidate,
 *   so a deploy never leaves them stale for good.
 * - Third-party requests (everyayah audio) go straight to the network: they
 *   are opaque range requests the cache could never store.
 */
const SHELL_CACHE = "quran-shell-v1";
const DATA_CACHE = "quran-data-v1";
const RUNTIME_CACHE = "quran-runtime-v2";

const SHELL_URLS = ["/", "/index.html", "/manifest.webmanifest", "/icons/icon-1024.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => ![SHELL_CACHE, DATA_CACHE, RUNTIME_CACHE].includes(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function cacheFirst(request, cacheName) {
  return caches.open(cacheName).then(async (cache) => {
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  });
}

/**
 * Serve the cached copy immediately and refresh it from the network in the
 * background. Data corrections then reach returning users on their next
 * online visit — no cache-name bump needed. Offline, the cached copy (or a
 * network error on a cold cache) is all there is.
 */
async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then(async (response) => {
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => undefined);
  if (cached) return cached;
  return (await network) ?? Response.error();
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    const shell = await caches.open(SHELL_CACHE);
    return (await shell.match("/index.html")) ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.origin === self.location.origin && url.pathname.startsWith("/data/")) {
    event.respondWith(staleWhileRevalidate(request, DATA_CACHE));
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, RUNTIME_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
});
