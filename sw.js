// TGP Babatngon Permit Tracker - phone app helper.
// Keeps a copy of the app on the phone so it opens with no internet.
// When there IS internet, it fetches the newest version first (so updates arrive by themselves),
// and falls back to the saved copy if the network is slow (3 s) or missing.
// Your permit list is NOT here: it is in the phone's own storage (and the laptop's data folder) and is never touched by updates.
const CACHE = 'tgp-permits-app';
const CORE = ['./', 'modules/catalog.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.includes('/reminders/')) return;   // the separate TGP Reminders app has its own helper   // the list itself always goes to the laptop, never the cache
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? './' : req;
    const net = fetch(req, { cache: 'no-cache' }).then(res => {
      if (res && res.ok) cache.put(key, res.clone());
      return res;
    });
    net.catch(() => {});
    const timeout = new Promise(r => setTimeout(r, 3000, null));
    try {
      const res = await Promise.race([net, timeout]);
      if (res) return res;
    } catch (err) { /* offline */ }
    const hit = await cache.match(key, { ignoreSearch: true });
    if (hit) return hit;
    return net;   // nothing saved yet: wait for the network
  })());
});
