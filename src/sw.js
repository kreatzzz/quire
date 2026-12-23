// Quire's service worker. vite.config.ts fills in VERSION and ASSETS at build time.
// It precaches the app shell and the MuPDF wasm so Quire opens offline.
// Only app files (and trust lists and text recognition, on first use) are cached: documents never pass through here.
const VERSION = "__QUIRE_VERSION__";
const ASSETS = __QUIRE_ASSETS__;
const CACHE = `quire-${VERSION}`;
const PATHS = new Set(ASSETS);

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
});

// The page asks for this when no document is open (see src/pwa.ts), then reloads.
self.addEventListener("message", (e) => {
  if (e.data === "skip-waiting") self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("quire-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Navigations (including file-handler launches) get the cached shell.
  const key = req.mode === "navigate" ? "/" : PATHS.has(url.pathname) ? url.pathname : null;
  if (key) return e.respondWith(caches.match(key, { cacheName: CACHE }).then((hit) => hit ?? fetch(req)));
  // Trust lists and text recognition are big and not always needed: cache them on first use.
  if (/^\/(trust|ocr)\/|^\/assets\/(tesseract-core|worker\.min)/.test(url.pathname)) e.respondWith(cacheOnUse(req));
});

async function cacheOnUse(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}
