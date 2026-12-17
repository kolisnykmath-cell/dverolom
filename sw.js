/* Дверолом: офлайн-кеш. Сторінка береться з мережі (щоб оновлення
   приходили одразу), а без інтернету — з кешу. Картинки — з кешу. */
const VERSION = '5b82d370b3';
const CACHE = 'dverolom-' + VERSION;
const CORE = ['./', 'index.html', 'web/peerjs.min.js', 'web/claude-shim.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('dverolom-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const same = url.origin === location.origin;
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!same && !font) return;
  if (same && url.pathname.includes('/art/') || font) {
    // картинки і шрифти: з кешу, інакше з мережі й покласти в кеш
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }))));
    return;
  }
  // сторінка і скрипти: спершу мережа, без неї — кеш
  e.respondWith(fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return r; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('index.html'))));
});
