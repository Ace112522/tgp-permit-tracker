// TGP Reminders - phone app helper (service worker).
// 1. Keeps a copy of the app on the phone so it opens with no internet (newest version first when online).
// 2. Receives photos shared from the phone's Gallery / Camera "Share" menu.
// 3. Checks for reminders that are due when Android lets it run in the background, and when a notification is tapped.
// Your reminders and photos live in the phone's own storage and are never touched by updates.
importScripts('core.js');
const CACHE = 'tgp-reminders-v1';
const CORE = ['./', 'core.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/badge-96.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('tgp-reminders') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Photos shared to the app from another app (Android share sheet)
  if (req.method === 'POST' && url.pathname.endsWith('/share')) {
    e.respondWith((async () => {
      try {
        const form = await req.formData();
        const files = form.getAll('photos').filter(f => f && f.size);
        const text = [form.get('title'), form.get('text')].filter(Boolean).join(' ').trim();
        const stamp = Date.now();
        let i = 0;
        for (const f of files) {
          await R.Store.put('inbox', { id: 'in' + stamp + '-' + (i++), blob: f, name: f.name || 'photo', text, at: stamp });
        }
        if (!files.length && text) await R.Store.put('inbox', { id: 'in' + stamp + '-t', blob: null, text, at: stamp });
      } catch (err) { /* ignore */ }
      return Response.redirect('./?shared=1', 303);
    })());
    return;
  }
  if (req.method !== 'GET' || !url.pathname.includes('/reminders/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? './' : req;
    const net = fetch(req, { cache: 'no-cache' }).then(res => { if (res && res.ok) cache.put(key, res.clone()); return res; });
    net.catch(() => {});
    const timeout = new Promise(r => setTimeout(r, 3000, null));
    try { const res = await Promise.race([net, timeout]); if (res) return res; } catch (err) {}
    const hit = await cache.match(key, { ignoreSearch: true });
    return hit || net;
  })());
});

// Background check (Chrome on Android, installed app only; Android decides how often, usually a few times a day)
self.addEventListener('periodicsync', e => {
  if (e.tag === 'check-reminders') e.waitUntil(R.fireDue(self.registration));
});
// Page asks the helper to check now
self.addEventListener('message', e => {
  if (e.data === 'check') e.waitUntil(R.fireDue(self.registration));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data && e.notification.data.id;
  const target = './' + (id ? '#item=' + encodeURIComponent(id) : '');
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (w.url.includes('/reminders/')) { await w.focus(); w.postMessage({ open: id }); return; }
    }
    await self.clients.openWindow(target);
    await R.fireDue(self.registration);
  })());
});
