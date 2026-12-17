/* Saathi Next's service worker. Served from /next/, so the browser caps its scope at /next/; on the day the server
 * answers "/" with next/index.html (NEXT_AT_ROOT=1) it is registered with scope "/" and the server allows that for
 * this one file (sync_server.py, test_next_serve.py).
 *
 * What it is for: the shell opens with no signal. The data is in IndexedDB (v2's database, through v2's data
 * modules), so the shell is all there is to keep.
 *
 *  - INSTALL keeps every file of the shell, or fails. One file missing fails the whole install: the browser throws
 *    this worker away and the one before it stays in charge, whole. A half-kept shell would work until the yard
 *    went offline and not before, which is the one failure nobody could see coming.
 *  - FETCH is network-first for a shell file, and the kept copy when the network fails. A deploy therefore arrives
 *    on the next open that has signal; there is no worker-to-page negotiation about builds as in v2/sw.js ("One
 *    build, whole"), which Saathi Next has not asked for. Each fetch that succeeds refreshes the kept copy.
 *  - EVERYTHING ELSE goes straight to the network and is never kept: /pull, /push, uploads, /v2/data/..., v1 and
 *    v2's own pages. Only exact shell paths, and the page itself, are answered here. The worker answers a /v2/ path
 *    only if it is one of the data modules in SHELL, so v2's own page (if this worker is in charge of "/") is
 *    never answered with anything of Saathi Next's.
 *
 * This file is not in SHELL: a worker that can serve itself from a cache is a device that can pin an old worker,
 * and it is served no-cache. */

const CACHE = 'garage-saathi-next-5';
const PREFIX = 'garage-saathi-next-';

/* SHELL is index.html's <link rel="stylesheet"> and <script src> list, in the same order, plus the document itself.
 * They are THE SAME LIST: test_next_frame.js compares them entry for entry. */
const SHELL = [
  './',
  'index.html',
  'tokens.css',
  'kit.css',
  'frame.css',
  'signin.css',
  'screens/owner.css',
  'screens/fleet.css',
  'screens/floor.css',
  'screens/counter.css',
  'sheets/sheets.css',
  'sheets/busadmin.css',
  'sheets/crew.css',
  'sheets/logins.css',
  'sheets/passes.css',
  'sheets/stock.css',
  'sheets/workshop.css',
  'sheets/routes.css',
  'sheets/busmap.css',
  'sheets/company.css',
  'sheets/importxl.css',
  'sheets/adoption.css',
  'sheets/insurance.css',
  'desk.css',
  'kit.js',
  'words.js',
  'insurewords.js',
  'icons.js',
  '/v2/db.js',
  '/v2/sync.js',
  '/v2/pullapply.js',
  '/v2/night.js',
  '/v2/fmt.js',
  '/v2/odo.js',
  '/v2/cost.js',
  '/v2/outside.js',
  '/v2/seats.js',
  '/v2/crewrv.js',
  '/v2/caps.js',
  '/v2/history.js',
  '/v2/cache.js',
  '/v2/claimrules.js',
  '/v2/insure.js',
  'session.js',
  'app.js',
  'signin.js',
  'screens/today.js',
  'screens/inbox.js',
  'screens/money.js',
  'screens/fleet.js',
  'screens/yard.js',
  'screens/jobcard.js',
  'screens/tonight.js',
  'screens/mywork.js',
  'screens/counter.js',
  'screens/me.js',
  'screens/profile.js',
  'screens/insurance.js',
  'sheets/busadmin.js',
  'sheets/crew.js',
  'sheets/logins.js',
  'sheets/passes.js',
  'sheets/stock.js',
  'sheets/workshop.js',
  'sheets/routes.js',
  'sheets/busmap.js',
  'sheets/company.js',
  'sheets/setup.js',
  'sheets/importxl.js',
  'sheets/adoption.js',
  'sheets/insurance.js',
  'sheets/claims.js',
  'sheets/insurers.js',
  'desk.js',
];

/* Kept too, because the page needs them offline, but not in index.html's script and link list. */
const ALSO = [
  'manifest.webmanifest',
  'fonts/inter-400.woff2',
  'fonts/inter-500.woff2',
  'fonts/inter-600.woff2',
  'fonts/inter-400-rupee.woff2',
  'fonts/inter-500-rupee.woff2',
  'fonts/inter-600-rupee.woff2',
];

const HERE = self.location.href;
const KEPT = new Set(SHELL.concat(ALSO).map((u) => new URL(u, HERE).pathname));
const INDEX = new URL('index.html', HERE).pathname;
const DOC_PATHS = new Set([new URL('./', HERE).pathname, INDEX, '/next', '/']);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const urls = Array.from(new Set(SHELL.concat(ALSO).map((u) => new URL(u, HERE).href)));
    // no-store: never the browser's own cache, so a kept copy is a copy the server just sent
    const got = await Promise.all(urls.map(async (u) => {
      const r = await fetch(new Request(u, { cache: 'no-store' }));
      if (!r.ok) throw new Error('shell file ' + u + ' answered ' + r.status);
      return [u, r];
    }));
    const c = await caches.open(CACHE);
    await Promise.all(got.map(([u, r]) => c.put(u, r)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isDoc = req.mode === 'navigate' && DOC_PATHS.has(url.pathname);
  if (!isDoc && !KEPT.has(url.pathname)) return;          // not ours: the network answers, nothing is kept
  event.respondWith((async () => {
    const c = await caches.open(CACHE);
    const key = isDoc ? INDEX : url.pathname;
    try {
      const r = await fetch(req);
      /* A page fetched at "/" is never written down as OUR page: if NEXT_AT_ROOT has been switched off since, "/"
         is v2's, and keeping it as the shell would open v2's page in place of this one when offline. */
      if (r && r.ok && url.pathname !== '/') c.put(key, r.clone());
      return r;
    } catch (e) {
      const kept = await c.match(key);
      if (kept) return kept;
      throw e;
    }
  })());
});
