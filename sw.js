// Maintenance IFS — service worker. Only handles Web Push (no caching, no fetch handler).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { title: 'Maintenance IFS', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Maintenance IFS', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: 'assets/logo.png',
    badge: 'assets/logo.png',
    data: { url: d.url || './', reqId: d.reqId || null },
    renotify: !!d.tag,
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || './';
  const reqId = event.notification.data && event.notification.data.reqId;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if ('focus' in c) { try { await c.focus(); c.postMessage({ type: 'open-req', reqId }); return; } catch (e) {} }
    }
    if (self.clients.openWindow) await self.clients.openWindow(reqId ? url + (url.includes('?') ? '&' : '?') + 'req=' + encodeURIComponent(reqId) : url);
  })());
});
