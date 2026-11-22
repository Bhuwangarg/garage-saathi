/* v1's service worker, retired. Served at /sw.js while v2 is the app (sync_server.py, _serve_static).
 *
 * WHY. Audit C1, 22 Nov 2026: two apps were live on the same data. Every device that ever opened v1 holds a
 * service-worker registration for "/" whose script is /sw.js, and v1's worker answered page loads from its own
 * cached copy of v1's page -- so an installed icon, or a slow connection, could put a person back in the old app
 * after the new one had replaced it. The browser re-fetches a registered worker's script by itself (on a page
 * load, at least once a day, and /sw.js is served no-cache), so changing what that address serves is the one way
 * to reach every such device without anybody being talked through a menu.
 *
 * WHAT IT DOES, and nothing else:
 *   - takes over at once (skipWaiting + clients.claim), so the old worker stops answering today;
 *   - deletes v1's caches, which are named garage-saathi-v<number> (v1's last was garage-saathi-v149). v2's own
 *     caches are garage-saathi-v2-<n> and are never touched, and neither is any database;
 *   - answers NO fetch. With no fetch listener every request goes to the network, which serves v2 at "/" and at
 *     /index.html, and v2's page then registers v2's own worker for "/" in this one's place.
 *
 * It does not unregister itself: v2's registration replaces it on the next page load anyway, and an unregister
 * would also end any push subscription the device has, which is the alerts' business and not this file's.
 * The two push listeners below are v1's, kept so a device still on this worker shows an alert properly rather than
 * the browser's generic one, for the short time until v2's worker takes over.
 *
 * WHAT IT CANNOT DO: v1's records live in IndexedDB (garage-saathi), which a worker clearing caches does not
 * touch and must not. That clean-up is v2's, on the page, once it can prove nothing there is unsent:
 * Cache.retireOldApp() in v2/cache.js.
 */
'use strict';

const OLD_CACHE = /^garage-saathi-v\d+$/;

self.addEventListener('install', (e) => {
  e.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => OLD_CACHE.test(k)).map((k) => caches.delete(k)));
    } catch (err) { /* nothing cached, or no Cache API: nothing to retire */ }
    await self.clients.claim();
  })());
});

/* v1's alert listeners, unchanged, so an alert that reaches this worker still reads as one. */
self.addEventListener('push', (e) => {
  let d = { title: 'Garage Saathi', body: '', url: '/' };
  try { if (e.data) d = Object.assign(d, e.data.json()); } catch (_) { if (e.data) d.body = e.data.text(); }
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png',
    data: { url: d.url || '/' }, tag: d.tag, renotify: true,
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cls) => {
    for (const c of cls) { if ('focus' in c) return c.focus(); }
    if (self.clients.openWindow) return self.clients.openWindow(target);
    return null;
  }));
});
