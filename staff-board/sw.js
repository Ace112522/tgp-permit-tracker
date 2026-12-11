// TGP Staff Board phone: keeps the app's own files so it opens even when the shop PC is off.
// Always tries the PC first (so updates arrive), falls back to the saved copy. Data comes from /api and is kept by the page.
const CACHE = 'staff-board-v2';
const FILES = ['/', '/phone.html', '/core.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon.png', '/icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms)); }
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const key = u.pathname === '/' ? '/phone.html' : u.pathname;
  e.respondWith((async () => {
    try {
      const r = await Promise.race([fetch(e.request, { cache: 'no-store' }), timeout(3500)]);
      if (r && r.ok) { const c = await caches.open(CACHE); c.put(key, r.clone()); }
      return r;
    } catch (err) {
      const hit = await caches.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});
//
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('/'))); });
