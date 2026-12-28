// 온라인이면 항상 최신 파일, 오프라인이면 마지막으로 받은 파일을 쓴다.
const PREFIX = 'emro-lunch-helper-';
const CACHE = `${PREFIX}v2`;
const FILES = ['./', 'css/app.css', 'js/app.js', 'js/calc.js', 'js/dom.js', 'js/holidays.js', 'js/importer.js', 'js/store.js', 'js/transfer.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
});
self.addEventListener('activate', (e) => {
  // 같은 github.io 주소의 다른 프로젝트 캐시는 건드리지 않는다.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
