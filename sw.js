/* Cho trang chạy khi không có mạng. Đổi BAN mỗi lần sửa mã để máy tải bản mới. */
const BAN = 'nhap-quan-v2';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'truong.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(BAN).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== BAN).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (url.origin !== location.origin && !font) return; // không đụng tới Apps Script
  e.respondWith(caches.open(BAN).then(async c => {
    const cu = await c.match(req, { ignoreSearch: !font });
    const moi = fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => cu);
    return cu || moi;
  }));
});
