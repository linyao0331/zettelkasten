// 改了任何檔案就把版本號加一，手機才會抓新版。
const CACHE = "zettelkasten-v2";
const FILES = ["./", "index.html", "style.css", "app.js", "core.js", "db.js", "manifest.webmanifest", "fonts/wenkai-tc.woff2", "fonts/wenkai-latin.woff2", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("zettelkasten-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(e.request.mode === "navigate" ? "./" : e.request)) ?? fetch(e.request);
  })());
});
