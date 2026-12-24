const CACHE_NAME = "infosec-ai-shell-v4";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/infosec-logo.svg",
  "/infosec-icon.svg",
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key =>
          (key.startsWith("bugtan-ai-shell-") || key.startsWith("infosec-ai-shell-")) &&
          key !== CACHE_NAME
        ).map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") ||
      url.pathname === "/sitemap.xml" || url.pathname === "/robots.txt") {
    // Let crawlers and browser requests fetch these files directly from the Worker.
    return;
  }

  // Always revalidate the visible branding assets so a replaced logo cannot remain stale.
  if (url.pathname === "/infosec-logo.svg" || url.pathname === "/infosec-icon.svg" ||
      url.pathname === "/manifest.webmanifest") {
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.ok) {
          caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
        }
        return response;
      }).catch(async () => (await caches.match(request)) || Response.error())
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).then(response => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put("/", copy));
        }
        return response;
      }).catch(async () => {
        const cached = await caches.match("/");
        return cached || new Response("InfoSec AI offline है। Internet से दोबारा जुड़ें।", {
          status: 503,
          headers: {"Content-Type":"text/plain; charset=utf-8"}
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => cached || fetch(request))
  );
});
