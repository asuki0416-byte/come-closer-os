/* COME CLOSER OS — Service Worker */
const CACHE = "cc-os-v8";
const ASSETS = [
  "./",
  "./index.html",
  "./app.js",
  "./canon.js",
  "./advisor.js",
  "./vault.js",
  "./habits.js",
  "./cavern.js",
  "./relations.js",
  "./dive.js",
  "./images.js",
  "./data.js",
  "./seed-questions.sample.json",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-180.png",
];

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

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Firebase 同期リクエストはキャッシュしない
  if (url.hostname.endsWith("firebasedatabase.app")) return;
  if (e.request.method !== "GET") return;
  // ネットワーク優先・失敗時キャッシュ（更新が反映されやすい）
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, clone));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
