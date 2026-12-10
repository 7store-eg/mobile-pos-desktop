const PRECACHE_MANIFEST = self.__WB_MANIFEST || [];
const CACHE_VERSION = "pos-offline-v3";
const APP_CACHE = `${CACHE_VERSION}-app`;
const DATA_CACHE = `${CACHE_VERSION}-data`;
const ROUTES = ["/", "/dashboard", "/products", "/invoices", "/returns", "/reports", "/settings", "/login"];
const STATIC_ASSETS = ["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png", ...ROUTES, ...PRECACHE_MANIFEST.map((entry) => entry.url || entry)];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    await Promise.allSettled(STATIC_ASSETS.map((url) => cache.add(new Request(url, { cache: "reload" }))));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => ![APP_CACHE, DATA_CACHE].includes(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheName, fallbackUrl = "/") {
  const cache = await caches.open(cacheName);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.status === 200) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackUrl) return (await cache.match(fallbackUrl)) || Response.error();
    return Response.error();
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const fresh = await fetch(request);
  if (fresh && fresh.status === 200) cache.put(request, fresh.clone());
  return fresh;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET") return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, APP_CACHE, "/"));
    return;
  }

  if (url.origin === location.origin) {
    event.respondWith(cacheFirst(request, APP_CACHE));
    return;
  }

  if (/fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) {
    event.respondWith(cacheFirst(request, APP_CACHE));
    return;
  }

  if (url.pathname.includes("/rest/v1/")) {
    event.respondWith(networkFirst(request, DATA_CACHE, null));
  }
});

async function tellClientsToSync() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  clients.forEach((client) => client.postMessage({ type: "POS_RUN_SYNC" }));
}

self.addEventListener("sync", (event) => {
  if (event.tag === "pos-sync") event.waitUntil(tellClientsToSync());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "POS_SYNC_PENDING") tellClientsToSync();
  if (event.data?.type === "WARM_ROUTES") {
    event.waitUntil((async () => {
      const cache = await caches.open(APP_CACHE);
      await Promise.allSettled(ROUTES.map((route) => cache.add(route)));
    })());
  }
});
