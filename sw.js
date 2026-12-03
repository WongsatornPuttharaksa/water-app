/* Service worker: offline cache + notification actions */
const CACHE = "jibnam-v2";
const ASSETS = ["./", "index.html", "style.css", "app.js", "manifest.json", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first for app files (so updates show up), fall back to cache when offline
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && new URL(e.request.url).origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const ml = e.notification.data?.ml || 250;
  const action = e.action; // "drink" | "snooze" | "" (body tap)
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = all[0];
    if (client) {
      if (action === "drink") client.postMessage({ type: "drink", ml });
      if (action === "snooze") client.postMessage({ type: "snooze" });
      return client.focus();
    }
    const q = action === "drink" ? `?drink=${ml}` : action === "snooze" ? "?snooze=1" : "";
    return self.clients.openWindow(`./${q}`);
  })());
});
