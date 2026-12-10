/*
 * Offline play. The game is cached as it loads, so once it has been opened
 * online it opens and plays with no connection.
 *
 * - The page itself: from the network when there is one (so an update shows
 *   at once), else the cached copy.
 * - Built files (their names change with every build): cached once, kept.
 * - Everything else (the player list, icons, flags): the cached copy at once,
 *   refreshed in the background.
 */
const CACHE = "mcsop-v1";
const scope = new URL(self.registration.scope);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(scope.href)).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const put = (request, response) => {
  if (response && response.ok && response.type === "basic") {
    const copy = response.clone();
    caches.open(CACHE).then((c) => c.put(request, copy));
  }
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((r) => put(scope.href, r))
        .catch(() => caches.match(scope.href).then((r) => r || caches.match(request))),
    );
    return;
  }

  if (url.pathname.startsWith(scope.pathname + "assets/")) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((r) => put(request, r))));
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => {
      const fresh = fetch(request)
        .then((r) => put(request, r))
        .catch(() => hit);
      return hit || fresh;
    }),
  );
});
