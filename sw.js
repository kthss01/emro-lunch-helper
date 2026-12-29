// 온라인이면 항상 최신 파일, 오프라인이면 마지막으로 받은 파일을 쓴다.
const PREFIX = 'emro-lunch-helper-';
const CACHE = `${PREFIX}v5`;
const INBOX = 'emro-lunch-inbox'; // 공유받은 문자를 앱이 꺼내 갈 때까지만 둔다
const FILES = ['./', 'css/app.css', 'js/app.js', 'js/calc.js', 'js/chat.js', 'js/dom.js', 'js/holidays.js', 'js/importer.js', 'js/inbox.js', 'js/sms.js', 'js/store.js', 'js/transfer.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png'];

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
// 안드로이드 공유로 받은 글. 여기서 받아 처리하므로 서버로 전송되지 않는다.
async function receiveShare(request) {
  try {
    const form = await request.formData();
    const text = ['title', 'text'].map((k) => form.get(k)).filter((v) => typeof v === 'string' && v).join('\n').slice(0, 5000);
    await (await caches.open(INBOX)).put('shared', new Response(text));
  } catch { /* 받지 못했으면 앱만 연다 */ }
  return Response.redirect(self.registration.scope, 303);
}
self.addEventListener('fetch', (e) => {
  if (e.request.method === 'POST' && e.request.url === new URL('share', self.registration.scope).href) { e.respondWith(receiveShare(e.request)); return; }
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
