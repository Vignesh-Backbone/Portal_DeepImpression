/* Backbone — service worker.
 * - Makes the portal installable as an app.
 * - Shows phone/desktop alerts sent by the portal (Web Push) and opens the right page when tapped.
 * - Shows a small "you're offline" page when there is no connection. Nothing private is cached.
 */
const OFFLINE_URL = '/offline.html';
const CACHE = 'bb-shell-v2';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([OFFLINE_URL, '/icons/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Pages always come from the network (so data is never stale); only when that fails is the offline page shown.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.mode !== 'navigate') return;
  event.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'Backbone', body: event.data ? event.data.text() : '' }; }
  const title = data.title || 'Backbone';
  event.waitUntil((async () => {
    // A chat message pops up on the chat icon while Desk is in front, so no second alert (iPhone needs one for every push).
    if (String(data.tag || '').startsWith('chat-') && !/iPhone|iPad|iPod/.test(self.navigator.userAgent)) {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (wins.some((w) => w.focused)) return;
    }
    await self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: data.tag || undefined,
    data: { url: data.url || '/notifications' },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin && 'focus' in w) {
        await w.focus();
        if ('navigate' in w) { try { await w.navigate(url); } catch (e) { /* cross-origin guard */ } }
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
