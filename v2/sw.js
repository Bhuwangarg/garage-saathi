/* v2's service worker.
 *
 * ## 1. The scope
 *
 * This file is served from /v2/. v2 is the app at "/" now (V2_AT_ROOT in
 * sync_server.py), so it registers this worker with scope "/", which the server
 * allows for this one file (Service-Worker-Allowed); `scripts/check-v2-isolation.sh`
 * holds that the widening is there, deliberate and narrow. The old app (v1) is
 * still in daily use at /index.html, inside that scope and NOT this worker's: its
 * document and its files are never answered with anything of this app's, and its
 * caches are never written or deleted (the hold, STAGE-1-FIXES.md).
 *
 * ## 2. One build, whole (round 2b, 26 Nov 2026)
 *
 * Until round 2b this answered each shell file from its cache and refreshed that
 * file alone, behind the page. A deploy therefore reached a device file by file:
 * the first open after it ran the previous build, an open could run files of two
 * builds (the audit's half-arrived deploy, evidence/round2-check), and a tab left
 * open ran the previous build for as long as it stayed open. Now:
 *
 *  - THE WORKER IS THE BUILD. The server writes the build into this file as it
 *    serves it (`BUILD`, below), so every deploy is a new worker, and a browser
 *    installs a new worker whenever this file's bytes change.
 *  - INSTALL IS ALL OR NOTHING. The install fetches every file of the shell from
 *    the network (`no-store`: never the browser's own cache), and takes a file only
 *    if it says it is this build (X-GS-Build; the page itself must carry
 *    data-build="<this build>"). Only when every file is in hand is any of it put
 *    into a cache named for this build. One file missing, failing, or from another
 *    build fails the whole install: the browser throws this worker away, and the
 *    worker before it stays in charge with its own cache, whole. The next update
 *    check tries again from the start.
 *  - FETCH SERVES ONE BUILD. A shell file is answered only from this worker's own
 *    build cache. Nothing is refreshed behind the page, file by file, any more.
 *  - OPEN TABS MOVE TOGETHER. When this worker takes over, it asks every open
 *    window of this app which build it runs. A page of this round or later answers,
 *    and moves itself onto the new build at a moment when nobody is typing in it
 *    (v2/boot.js, "Moving to a new build"). A page from before this round cannot
 *    answer: it is reloaded onto this build at once, and the reloaded page says
 *    that it was updated while it was open.
 *
 * Anything that is not the shell -- /pull, /push, uploads, the sync server -- goes
 * to the network and is never cached by this worker: /pull and /push must never be
 * served from a cache, and this worker holds nothing it cannot name. Data is in
 * IndexedDB, so the shell is all there is to cache.
 *
 * This file is excluded by name. A worker that can serve itself from a cache is a
 * device that can pin an old worker, which is the one failure with no way out from
 * the user's side. It is served `no-cache` (isolation invariant 5) and is not in
 * SHELL.
 */

/* The build this worker serves, written in by the server as it serves this file
 * (sync_server.py, _serve_static) -- the same id it writes into the page's
 * data-build. */
const BUILD = '__GS_BUILD__';
const PREFIX = 'garage-saathi-v2-';
/* The cache that holds this build, and only this build. */
const CACHE = PREFIX + BUILD;

/* SHELL is index.html's `<link>` and `<script>` list, in the same order, plus
 * the document itself. The two lists are THE SAME LIST: a file served but not
 * precached breaks offline and nothing else notices, so one slice owns both
 * files and test_v2_boot.js compares them entry for entry against what is on
 * disk. Adding a script to index.html without adding it here is a check
 * failure, by design. */
const SHELL = [
  './',
  'index.html',
  'ui/tokens.css',
  'ui/components.css',
  'ui/screens.css',
  'ui/shell.css',
  'ui/today.css',
  'ui/attention.css',
  'ui/work.css',
  'ui/duty.css',
  'ui/gate.css',
  'ui/buses.css',
  'ui/fuel.css',
  'ui/money.css',
  'ui/people.css',
  'ui/reviews.css',
  'ui/store.css',
  'ui/me.css',
  'ui/login.css',
  'ui/icons.js',
  'ui/words.js',
  'ui/states.js',
  'ui/overlay.js',
  'ui/photos.js',
  'ui/passes.js',
  'ui/nav.js',
  'db.js',
  'sync.js',
  'pullapply.js',
  'night.js',
  'fmt.js',
  'odo.js',
  'cost.js',
  'outside.js',
  'caps.js',
  'router.js',
  'cache.js',
  'shell.js',
  'login.js',
  'screens/attention.js',
  'screens/buses.js',
  'screens/duty.js',
  'screens/fuel.js',
  'screens/gate.js',
  'screens/jobcard.js',
  'screens/jobs.js',
  'screens/me.js',
  'screens/money.js',
  'screens/people.js',
  'screens/reviews.js',
  'screens/store.js',
  'screens/today.js',
  'boot.js',
];

// Resolved once, against this worker's own URL, so every comparison below is
// between absolute paths and a relative entry cannot quietly mean two things.
const SHELL_PATHS = new Set(SHELL.map((u) => new URL(u, self.location.href).pathname));
const INDEX_PATH = new URL('index.html', self.location.href).pathname;
const SELF_PATH = self.location.pathname;
// The two entries that are the document ('./' and 'index.html'): each must say it is this build.
const DOC_PATHS = new Set([new URL('./', self.location.href).pathname, INDEX_PATH]);
const abs = (pathname) => new URL(pathname, self.location.origin).href;

/* The directory this worker is served from, and therefore the set of documents
 * it is entitled to answer: "/" (v2 is the app there) and anything under /v2/.
 * v1's own document sits at /index.html, inside the scope and NOT ours. Every
 * navigation of ours resolves to INDEX_PATH, which IS in the shell, so without
 * this asking for v1 would hand back v2. */
const V2_DIR = new URL('./', self.location.href).pathname;
function isOurs(pathname) {
  return pathname === '/' || pathname.indexOf(V2_DIR) === 0;
}

/* ===== Install: every file of this build, or none ========================= */

/* One file, from the network and never from the browser's cache. A connection
 * that drops is tried again (a busy local server refuses connections under load;
 * a phone's network blinks): the install is all or nothing about what it KEEPS,
 * not about the first attempt. A file that is answered, and is wrong, is not
 * retried -- a wrong build will not become this one. */
async function takeOne(url) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let res;
    try {
      res = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
      continue;
    }
    if (!res || res.status !== 200 || res.redirected) {
      throw new Error('not taken: ' + url + ' answered ' + (res ? res.status : 'nothing'));
    }
    const said = res.headers.get('X-GS-Build');
    if (said !== null && said !== BUILD) {
      throw new Error('not taken: ' + url + ' is build ' + said + ', this worker is ' + BUILD);
    }
    return res;
  }
  throw lastErr || new Error('not taken: ' + url);
}

/* The whole shell into this build's cache. Nothing is put into the cache until
 * every file is in hand and has said it is this build, so a failed install
 * leaves nothing of itself that could be served. */
async function takeBuild() {
  const urls = SHELL.map((u) => new URL(u, self.location.href).href);
  const got = await Promise.all(urls.map((u) => takeOne(u)));
  for (let i = 0; i < urls.length; i++) {
    if (!DOC_PATHS.has(new URL(urls[i]).pathname)) continue;
    const text = await got[i].clone().text();
    if (text.indexOf('data-build="' + BUILD + '"') < 0) {
      throw new Error('not taken: the page at ' + urls[i] + ' is not build ' + BUILD);
    }
  }
  const cache = await caches.open(CACHE);
  await Promise.all(urls.map((u, i) => cache.put(u, got[i])));
}

self.addEventListener('install', (e) => {
  // A rejection here fails the install: the browser discards this worker and the
  // one before it stays in charge, with its own build, whole.
  e.waitUntil(takeBuild().then(() => self.skipWaiting()));
});

/* ===== Activate: drop older builds, take the pages, move them ============== */

/* How long a page has to answer "which build are you?". A page of this round
 * answers in milliseconds; one that is still loading, or from before this round,
 * does not answer at all. Fetches from every page wait while a worker activates,
 * so this is kept short. */
const ASK_MS = 1500;

function ask(client, ms) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const ch = new MessageChannel();
    const timer = setTimeout(() => finish(null), ms);
    ch.port1.onmessage = (ev) => { clearTimeout(timer); finish(ev.data || {}); };
    try {
      client.postMessage({ type: 'gs-build?', build: BUILD }, [ch.port2]);
    } catch (err) {
      clearTimeout(timer);
      finish(null);
    }
  });
}

/* Every open window of THIS app (never the old app's: its document is not ours)
 * is told the build now in charge, in the same message that asks which build it
 * runs. A page that answers moves itself, when nobody is typing in it. A page that
 * does not answer is from before this round and could not be asked about anything
 * else either: it is reloaded now, onto this build, and the new page is told why,
 * so a person who had something half-typed there is told to check it. */
async function moveWindows() {
  const wins = await self.clients.matchAll({ type: 'window' });
  const ours = wins.filter((w) => { try { return isOurs(new URL(w.url).pathname); } catch (err) { return false; } });
  const answers = await Promise.all(ours.map((w) => ask(w, ASK_MS)));
  ours.forEach((w, i) => {
    const a = answers[i];
    if (a && a.type === 'gs-page') return;
    // Not awaited: the reload's own request waits for this worker to finish activating.
    Promise.resolve()
      .then(() => w.navigate(w.url))
      .then((now) => { if (now) now.postMessage({ type: 'gs-moved', build: BUILD }); })
      .catch(() => { /* the window closed, or was not ours to move */ });
  });
}

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // Drop every cache of an earlier v2 build. Only v2's own caches are touched by
  // name: the old app's cache is on the same origin and is not this app's to
  // delete (the hold).
  const keys = await caches.keys();
  await Promise.all(keys.filter((k) => k.startsWith('garage-saathi-v2-') && k !== CACHE)
    .map((k) => caches.delete(k)));
  await self.clients.claim();
  await moveWindows().catch(() => {});
})()));

/* A page asks which build is in charge (v2/boot.js, at its start and whenever its
 * controller changes), and whether this worker holds it whole: a page never moves
 * onto a build whose cache has lost its document. */
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type !== 'gs-build?') return;
  e.waitUntil(caches.match(abs(INDEX_PATH), { cacheName: CACHE }).then((hit) => {
    const reply = { type: 'gs-build', build: BUILD, whole: !!hit };
    if (e.ports && e.ports[0]) e.ports[0].postMessage(reply);
    else if (e.source) e.source.postMessage(reply);
  }));
});

/* ===== Fetch: one build ==================================================== */

/* Pages this worker had to answer from the network because its build's cache had
 * lost the document (site data cleared from outside, say). Their files come from
 * the network too, so such a page is one build -- the server's -- and never this
 * cache's files under the network's document. */
const FROM_NETWORK = new Set();
let refilling = null;

/* The build's cache lost something it had at install. The browser is asked for a
 * newer worker, and the cache is filled again from the network, if the network is
 * still serving this build. */
function repair() {
  try { self.registration.update().catch(() => {}); } catch (err) { /* no registration: nothing to update */ }
  if (!refilling) refilling = takeBuild().catch(() => {}).then(() => { refilling = null; });
  return refilling;
}

async function fromBuild(e, key, nav) {
  const hit = await caches.match(abs(key), { cacheName: CACHE });
  if (hit) return hit;
  e.waitUntil(repair());
  if (nav) {
    if (e.resultingClientId) FROM_NETWORK.add(e.resultingClientId);
    return fetch(abs(INDEX_PATH), { cache: 'no-store', credentials: 'same-origin' });
  }
  // One file of the build is missing and its page is this build's: only the
  // network's copy OF THIS BUILD may stand in for it.
  try {
    const res = await fetch(abs(key), { cache: 'no-store', credentials: 'same-origin' });
    if (res && res.ok && res.headers.get('X-GS-Build') === BUILD) return res;
  } catch (err) { /* offline */ }
  return Response.error();
}

/* ===== The old app's own files, when the network fails ===================== */

/* Once this app has been opened on a device, this worker holds "/" and the old
 * app's document reaches it too. It used to pass that straight to the network,
 * so with no signal the old app no longer opened at all ("This site can't be
 * reached"), where its own worker would have opened it from its own cache
 * (audit, round-2 check, limits-list-crew-manager-run H1-H4). Now: the network
 * first, exactly as before, and only when the network fails, the old app's OWN
 * saved copy, read from the old app's own cache. Never written, never deleted,
 * and never anything of this app's: only caches named as the old app names them
 * (garage-saathi-v<n>) are read. */
const OLD_APP_CACHE = /^garage-saathi-v\d+$/;
const OLD_APP_FILE = /\.(?:html|js|css|webmanifest|svg|png|jpe?g|ico|woff2)$/;

async function fromOldAppCache(request) {
  const names = (await caches.keys()).filter((k) => OLD_APP_CACHE.test(k));
  for (const n of names.reverse()) {
    const c = await caches.open(n);
    const hit = await c.match(request);
    if (hit) return hit;
  }
  return null;
}

async function oldAppOwn(request) {
  let res = null;
  try {
    res = await fetch(request);
    if (res && res.ok) return res;
  } catch (err) {
    res = null;
  }
  const own = await fromOldAppCache(request).catch(() => null);
  return own || res || Response.error();
}

self.addEventListener('fetch', (e) => {
  const request = e.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;   // the sync server, uploads: pass through
  if (url.pathname === SELF_PATH) return;            // never serve this worker from a cache

  /* A navigation anywhere under /v2/ is the one document. v2 has no URL routing
   * at all (`v2-ux.md §2.1`) -- the route is a variable in router.js and there is
   * no address bar to read -- so every navigation here resolves to index.html,
   * and an offline open of /v2/anything draws the app rather than the browser's
   * dinosaur. The old app's document is never answered with this app's. */
  const nav = request.mode === 'navigate';
  if (nav && !isOurs(url.pathname)) { e.respondWith(oldAppOwn(request)); return; }
  const key = nav ? INDEX_PATH : url.pathname;
  if (!SHELL_PATHS.has(key)) {
    // The old app's own files (outside /v2/, with a file's extension; never /pull,
    // /push or an upload): the network, then the old app's own copy.
    if (!isOurs(url.pathname) && OLD_APP_FILE.test(url.pathname) && url.pathname.indexOf('/uploads/') !== 0) {
      e.respondWith(oldAppOwn(request));
    }
    return;                                          // not the shell: straight to the network
  }
  if (!nav && e.clientId && FROM_NETWORK.has(e.clientId)) return;
  e.respondWith(fromBuild(e, key, nav));
});
