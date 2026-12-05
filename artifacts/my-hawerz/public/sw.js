/* hawerz PWA — Safari-safe: never trap the app on a stale shell. */
const CACHE = "hawerz-static-v34";
const STATIC = [
  "/hawerz-logo.png",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-512-maskable.png",
  "/favicon.svg",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        STATIC.map((url) =>
          cache.add(url).catch(() => {
            /* skip missing — do not fail install */
          }),
        ),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API — identity + vault must always hit the network.
  if (url.pathname.startsWith("/api/")) return;

  // HTML / app navigations: always network. Never serve a cached index that
  // points at old hashed JS (Safari blank screen after publish).
  if (req.mode === "navigate" || req.destination === "document") {
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(
            "<!doctype html><title>hawerz</title><p>You’re offline. Reconnect and reopen hawerz.</p>",
            { headers: { "Content-Type": "text/html; charset=utf-8" } },
          ),
      ),
    );
    return;
  }

  // Hashed Vite assets + scripts/styles: network first, cache as backup.
  if (
    url.pathname.startsWith("/assets/") ||
    req.destination === "script" ||
    req.destination === "style"
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req)),
    );
    return;
  }

  // Icons / manifest: cache first.
  event.respondWith(
    caches.match(req).then(
      (cached) =>
        cached ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
