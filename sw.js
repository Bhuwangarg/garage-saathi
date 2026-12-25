/* Service worker — installable, fully usable offline, and instant to open.
 *
 * STALE-WHILE-REVALIDATE for the app shell (same-origin GETs): answer from the
 * cache immediately, then refresh it from the network in the background.
 *
 * This used to be network-first, and that is what made the app slow to open.
 * Network-first only falls back to the cache when the fetch REJECTS — a fetch
 * that is merely slow does not reject, it just takes as long as it takes. The
 * whole shell, app.js included, is served by a Python serverless function whose
 * cold start was measured at ~9s, and the CDN only holds it for 300s. So the
 * first person to open the app after a quiet spell waited out a cold container
 * while holding a device with a perfect copy of every byte already on it.
 *
 * The cost of the swap is that a load can serve the previous build. That is
 * handled rather than accepted: the revalidation compares what came back with
 * what was cached, and tells the page when the code actually changed, so the
 * app can reload itself at a moment that is not in the middle of somebody's
 * job card. Being one load behind is not the same as being stale.
 *
 * Data lives in IndexedDB, so the shell is all this caches. Cross-origin
 * requests (the sync server, uploads, the Anthropic API) are NOT intercepted.
 */
const CACHE = 'garage-saathi-v149';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './seed-data.js',
  './seed-docs.js',
  './db.js',
  './pullapply.js',
  './i18n-hi.js',
  './ui/tokens.css',
  './ui/components.css',
  './ui/login.css',
  './ui/screens.css',
  './ui/icons.js',
  './sync.js',
  './duty.js',
  './gate.js',
  './trace.js',
  './app.js',
  './manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  // Resilient (non-atomic) precache: one failed/slow asset (e.g. the large
  // seed-data.js) must NOT fail the whole install, or the old worker gets stuck.
  e.waitUntil(
    caches.open(CACHE)
      // `reload` skips the browser's HTTP cache. The host sends max-age=300, so a
      // plain add() could store a five-minute-old styles.css beside a new app.js,
      // and a new screen would render with the previous build's stylesheet.
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Web-push: show the notification the server sent, and focus the app on tap. */
self.addEventListener('push', (e) => {
  let d = { title: 'Garage Saathi', body: '', url: '/' };
  try { if (e.data) d = Object.assign(d, e.data.json()); } catch (_) { if (e.data) d.body = e.data.text(); }
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, icon: './icon-192.png', badge: './icon-192.png',
    data: { url: d.url || '/' }, tag: d.tag, renotify: true,
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cls) => {
    for (const c of cls) { if ('focus' in c) return c.focus(); }
    if (self.clients.openWindow) return self.clients.openWindow(target);
  }));
});

/* Tell every open tab that the code on disk has moved on.
 *
 * Pushing the message is not enough on its own. Revalidation starts the moment
 * the worker serves app.js and can finish before the page has finished parsing
 * it — so on a fast connection the message is posted before the page exists to
 * hear it, and the update is never announced. The flag below is the other half:
 * the page asks as well as listens, and the answer survives the race. */
let pendingUpdate = '';

async function notifyUpdated(path) {
  pendingUpdate = path;
  const cls = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of cls) c.postMessage({ type: 'shell-updated', path });
}

/* The worker can be shut down between events, taking `pendingUpdate` with it.
 * That is survivable and deliberately not worked around: the new bytes are
 * already in the cache by then, so the next ordinary open runs them. Losing the
 * flag costs a reload that would have been a convenience, never the update. */
self.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'ask-update') return;
  const reply = { type: 'shell-updated', path: pendingUpdate };
  if (e.ports && e.ports[0]) e.ports[0].postMessage(pendingUpdate ? reply : { type: 'none' });
  else if (pendingUpdate && e.source) e.source.postMessage(reply);
});

/* Refresh one cached entry, and say so if the bytes actually changed.
 *
 * The comparison is on the response body, not on headers: this shell is served
 * by a function that sets no ETag or Last-Modified, so there is nothing else
 * to compare. Only the files that carry behaviour are worth announcing — a
 * changed icon is not a reason to reload anybody's screen.
 *
 * `oldText` is read by the CALLER, before the cached response is handed to the
 * page. A Response body can be consumed once: cloning it here, after the page
 * has already started reading it, throws — and because that throw looked
 * exactly like "the file is unchanged", updates stopped being announced at all
 * while the cache underneath was refreshing perfectly correctly. */
const ANNOUNCE = /\/(app|sync|db)\.js$|\/styles\.css$|\/index\.html$|\/$/;

async function revalidate(request, oldText) {
  let res;
  try {
    res = await fetch(request, { cache: 'no-store' });
  } catch (e) {
    return;                                    // offline: the cached copy stands
  }
  if (!res || !res.ok) return;
  const copy = res.clone();
  let changed = false;
  if (oldText != null && ANNOUNCE.test(new URL(request.url).pathname)) {
    try {
      changed = (await res.clone().text()) !== oldText;
    } catch (e) { changed = false; }
  }
  try {
    const c = await caches.open(CACHE);
    await c.put(request, copy);
  } catch (e) { /* quota or opaque — the app still works */ }
  if (changed) notifyUpdated(new URL(request.url).pathname);
}

/* The shell goes to the NETWORK first.
 *
 * Everything here was cache-first with a background refresh. That is right for an
 * app that rarely changes and wrong for one being fixed hour by hour: every
 * deploy was invisible until the SECOND load. A fix could be live on the server,
 * verified there, and the person who reported the bug still saw the bug -- so
 * they are told it is fixed while their screen says otherwise, which is worse
 * than not shipping it.
 *
 * Network-first with a short timeout for the HTML, the scripts and the
 * stylesheets only: online, always the deployed version; on a slow or dead
 * connection the cached copy answers and the yard keeps working. Everything
 * else -- icons, images, uploads -- stays cache-first, which is what it should
 * be, because those do not change when a bug is fixed.
 */
const FRESH_FIRST = /\.(?:js|css)$|\/index\.html$|\/$/;
const SHELL_TIMEOUT_MS = 2500;

async function fromNetworkFirst(request) {
  let timer;
  const timeout = new Promise((res) => { timer = setTimeout(() => res(null), SHELL_TIMEOUT_MS); });
  let res = null;
  try {
    res = await Promise.race([fetch(request), timeout]);
  } catch (e) { res = null; }
  clearTimeout(timer);
  if (res && res.ok) {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
    return res;
  }
  // Slow, offline, or an error page: whatever is cached is better than nothing.
  const cached = await caches.match(request);
  return cached || res || fetch(request);
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;   // API / uploads / Anthropic → pass through to network

  /* v2 is a second client of the same server, served from /v2/ while v1 keeps
   * running for the office. This worker's scope is '/', so without this line it
   * would intercept every v2 request: the first load would be cached into v1's
   * cache, later loads answered from it, and an offline navigation to /v2/ would
   * be handed v1's shell -- the wrong app, with no way for the person to tell.
   *
   * v2 registers its own worker at /v2/sw.js, whose scope the browser caps at
   * its own directory. Two workers then coexist, the more specific scope winning
   * for pages under /v2/. Passing through here keeps that clean from the very
   * first load rather than from whenever v2's worker happens to activate.
   *
   * No existing v1 path begins with /v2/, so this changes nothing the office
   * uses today. */
  if (url.pathname === '/v2' || url.pathname.startsWith('/v2/')) return;
  /* Pictures and papers open only for somebody signed in (22 Dec 2026), and this cache does not ask who. Saathi Next can
   * find this worker at '/' for one page after the old app was open here. */
  if (url.pathname.startsWith('/photos/')) return;

  e.respondWith((async () => {
    if (FRESH_FIRST.test(url.pathname)) return fromNetworkFirst(request);
    const cached = await caches.match(request);
    if (cached) {
      // Read the old bytes BEFORE handing the response over — see revalidate().
      // Only for the files worth announcing; everything else skips the read.
      let oldText = null;
      if (ANNOUNCE.test(url.pathname)) {
        try { oldText = await cached.clone().text(); } catch (err) { oldText = null; }
      }
      // Answer now; catch up in the background. waitUntil keeps the worker
      // alive for the refresh without the page waiting on a byte of it.
      e.waitUntil(revalidate(request, oldText));
      return cached;
    }
    // Nothing cached (first run, or a file added since install): this one has
    // to go to the network, and is cached on the way through.
    try {
      const res = await fetch(request);
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      // Offline with nothing cached. For a navigation, the shell is the only
      // useful answer — without this a deep link opens the browser's dinosaur
      // instead of the app that is sitting in the cache.
      if (request.mode === 'navigate') {
        const shell = await caches.match('./index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
