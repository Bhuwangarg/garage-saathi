/* Saathi Next's service worker. Served from /next/, so the browser caps its scope at /next/; on the day the server
 * answers "/" with next/index.html (NEXT_AT_ROOT=1) it is registered with scope "/" and the server allows that for
 * this one file (sync_server.py, test_next_serve.py).
 *
 * What it is for: the shell opens with no signal, and an open with signal does not download it again. The data is
 * in IndexedDB (v2's database, through v2's data modules), so the shell is all there is to keep.
 *
 * ONE BUILD, KEPT WHOLE, AND ONE QUESTION PER OPEN (speed audit of 17 Dec, #5a). Until this the worker asked the
 * network first for every file, so every open downloaded the whole shell -- 69 requests, 1.86 MB -- before anything
 * showed. Now an open first asks the server which build it is (PROBE: the server stamps every file of v2 with
 * X-GS-Build, the commit it was deployed from), and then:
 *
 *  - THE BUILD THE DEVICE KEEPS WHOLE: the page and every file come from that build's cache. Nothing else is
 *    downloaded.
 *  - A NEW BUILD: every file of it is downloaded once, into a cache named for it, and the page waits for that and
 *    then opens from it. So the very next open after a deploy runs the deploy, and no page and no cache ever holds
 *    files of two builds. A build is whole only when every file answered ok, every file of v2 said this build, and
 *    the server still said this build once all of them were in (a deploy landing half-way is not taken); only then
 *    is WHOLE written into it, and only then does the build before it go. The open waits while files keep coming,
 *    however slow the line. If one fails, the open runs the build kept before, whole. If none comes for STALL_MS, so
 *    does the open, and the download goes on behind it for the next one (until GIVE_UP_MS with none).
 *  - A NEW BUILD WHOSE PAGE NAMES OTHER FILES than SHELL (a deploy that added a file to index.html or took one away;
 *    test_next_frame.js holds SHELL equal to index.html's list, so that deploy brings a worker of its own): this
 *    worker cannot keep it whole, so it keeps none of it -- the page is read first, and no cache is made -- and the
 *    open runs it from the server, page and files (FRESH), asked of the server itself: the browser's own copies are
 *    the build before, and under the server's stale-while-revalidate the browser answers with them. The deploy's own
 *    worker, installing meanwhile, keeps the build, and takes the page over; until it has, an open with no signal runs
 *    the build kept before, whole.
 *  - A NEW BUILD THERE IS NO ROOM FOR (the disk is full): run from the server the same way, page and files, and the
 *    build before stays for an open with no signal. It is tried again at each open.
 *  - A KEPT FILE THE DISK LOST OR DAMAGED (a power cut soon after it was written; the build is marked whole all the
 *    same): it comes from the server and is put back into the build, that file alone.
 *  - CACHE STORAGE ITSELF FAILING (a disk that cannot be read): the page and its files from the server, as if this
 *    worker were not here.
 *  - NO SIGNAL (no answer within PROBE_MS, or a server error): the newest build kept whole. An answer that comes
 *    after PROBE_MS still counts: a new build it names is taken behind that open, for the next one. Without that, a
 *    line always slower than PROBE_MS would keep a device on the build it has for good.
 *  - A SERVER THAT NAMES NO BUILD to key on -- "dev-..." (a local server, a deploy made from a folder) is named by the
 *    files of v2/ alone, so a change to next/ would not show in it -- gets the rules from before this change, in a
 *    cache of their own (NET_CACHE): every file from the network first, its copy kept, the copy when the network
 *    fails. Such a server never gets the fast open; for that it would have to name the build of next/'s files too.
 *  - EVERYTHING ELSE goes straight to the network and is never kept: /pull, /push, uploads, /v2/data/..., v1 and
 *    v2's own pages. Only exact shell paths, and the page itself, are answered here. "/" is the server's to give,
 *    and it says beside its build when "/" is this app's (X-GS-Root: next); a server that does not is asked for "/", and
 *    what it sends is this app's page only when its <base> is /next/. When it is not, it is answered as the server sent
 *    it and nothing that page asks for is answered from here.
 *
 * Why no device is left without its code by any of this: a build is written whole or never used; the build before
 * goes only once the next one is whole; an install that cannot take a build whole fails, and the worker before it
 * stays in charge with what it kept; with no signal the newest whole build opens, which is the one the last open with
 * signal ran or a newer one taken behind it (for a server that names no build, the copies kept; after an open of a
 * build this worker cannot keep, the build before it until the deploy's own worker has kept that); a page opened from
 * one build is given that build's files for as long as the build is kept. Two workers share the device's caches (the
 * one in charge and the deploy's own, installing), and can be taking one build into one cache at once: a download that
 * stops deletes only a cache it opened itself (not one the page named other files for, or that never came) and never
 * one that is whole, which the other worker may have kept in place of the build before; and once one of them has it
 * whole, the other writes nothing more into it. Nothing here reloads a page: one that is left open for days asks which
 * build is newest, is told once that is whole here, and loads itself again (session.js, "a page that nobody closes").
 *
 * This file is not in SHELL: a worker that can serve itself from a cache is a device that can pin an old worker,
 * and it is served no-cache. */

const PREFIX = 'garage-saathi-next-';
const BUILD_PREFIX = PREFIX + 'build-';     // + the build's name: one cache per build, whole or never used
const NET_CACHE = PREFIX + 'net';           // the rules from before, for a server that names no build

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
  'screens/ontime.css',
  'sheets/sheets.css',
  'sheets/busadmin.css',
  'sheets/dieselcal.css',
  'sheets/hazri.css',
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
  'sheets/parity.css',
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
  '/duty.js',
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
  'screens/ontime.js',
  'screens/insurance.js',
  'sheets/busadmin.js',
  'sheets/dieselcal.js',
  'sheets/hazri.js',
  'sheets/hazriui.js',
  'sheets/hazrinight.js',
  'sheets/hazriperson.js',
  'sheets/hazrimonth.js',
  'sheets/hazripersonmonth.js',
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
  'sheets/oldclaims.js',
  'sheets/adoption.js',
  'sheets/step.js',
  'sheets/billread.js',
  'sheets/jobhistory.js',
  'sheets/reviewfind.js',
  'sheets/whowas.js',
  'sheets/breakdown.js',
  'sheets/suppliers.js',
  'sheets/tripcash.js',
  'sheets/changelog.js',
  'sheets/insurance.js',
  'sheets/claims.js',
  'sheets/insurers.js',
  'sheets/mine.js',
  'sheets/challan.js',
  'sheets/alerts.js',
  'desk.js',
];

/* Kept too, because the page needs them offline, but not in index.html's script and link list. A deploy that changes
 * this list and not SHELL is not seen by the worker in charge, which keeps the deploy with the list it has: if it keeps
 * it first, the deploy's own worker finds the build whole and adds nothing to it, so with no signal the page does
 * without the new file (a font falls back) until a page has asked for it with signal (mend). */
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
const INDEX = new URL('index.html', HERE).href;
const DIR = new URL('./', HERE).pathname;
const DOC_PATHS = new Set([DIR, new URL(INDEX).pathname, '/next', '/']);
const ALL = Array.from(new Set(SHELL.concat(ALSO).map((u) => new URL(u, HERE).href)));
/* A build's files: all of them, the page once (as index.html; "./" is the same file, and a page is always looked up
 * as index.html). */
const TAKE = ALL.filter((u) => new URL(u).pathname !== DIR);
/* Written into a build's cache last, once every file is in and checked: the one sign that the cache is whole. A cache
 * without it (a download cut off, the worker stopped half-way through writing) never answers a page. */
const WHOLE = new URL('sw.js?whole', HERE).href;
/* Which build the server is. One of v2's files in SHELL, because the server says the build on every file of v2 and on
 * none of next/'s, and one that is there for as long as this app is; at an address of its own (the query), so its
 * answer is never taken for the file. */
const PROBE = new URL('/v2/seats.js?build', HERE).href;
const PROBE_MS = 3000;      // an open waits this long for the server to say its build, then opens what it keeps
const STALL_MS = 10000;     // a new build's download with no file in for this long: the open goes on without it
/* ...and with none for this long the download itself stops, so the next open starts it again. Nobody waits on an
 * install, or on a download's last question once the open has gone on, so those wait this long for the server to say
 * its build: on a line slower than the waits above it is the only way a build gets in. */
const GIVE_UP_MS = 60000;
const OFFLINE = 'offline';  // what ask() says when nothing answered
const NET = 'net';          // ...when the server answered and named no build to key on
const PASS = 'pass';        // what a page this worker leaves alone is remembered as: "/" when it is not this app's
/* ...and a page of a build this worker cannot keep: its files from the server, asked each time (no-cache), never a
 * kept copy or the browser's own. */
const FRESH = 'fresh';
const NAMED = /^[0-9A-Za-z._-]{1,40}$/;
/* What Cache Storage says when it takes nothing more: over its quota; the disk full, or not to be written; and there, a
 * file over the one a stopped download left, which cannot be deleted either (a disk filled for real, 22 Dec). A file whose
 * download broke off while it was written is a NetworkError, and not one of them. */
const NO_ROOM = new Set(['QuotaExceededError', 'UnknownError', 'InvalidAccessError']);
/* What a page of this app names, as test_next_frame.js reads index.html: SHELL without the page itself. */
const NAMES = new Set(SHELL.filter((u) => u !== './' && u !== 'index.html').map((u) => new URL(u, HERE).pathname));

let installedAs = null;     // the cache this worker's install filled or found whole
const whole = new Set();    // caches seen whole: WHOLE is in them, and a whole cache is never written again
const taking = new Map();   // cache name -> the download of that build now under way, shared by every open that wants it
/* Page (client id) -> what its files come from: the cache it opened from, NET, FRESH or PASS. A page this worker does
 * not know (the worker has been started again since, or the page came before it) is answered from the newest whole
 * build, which is the one it opened from unless a deploy has since been taken whole. */
const served = new Map();
let leaving = null;

/* What the server says it is, whenever it answers: a build's name, NET, or OFFLINE (no answer, or a server error: the
 * build kept opens rather than a page of errors). no-store: the browser's own cache never answers it. said.root: it said
 * beside it that "/" is this app's. */
function ask(said) {
  return fetch(new Request(PROBE, { cache: 'no-store' })).then((r) => {
    const b = r.ok ? r.headers.get('X-GS-Build') : null;
    if (said) said.root = r.headers.get('X-GS-Root') === 'next';
    return r.status >= 500 ? OFFLINE : b && NAMED.test(b) && b.indexOf('dev-') !== 0 ? b : NET;
  }, () => OFFLINE);
}

/* What `asked` says if it says it within ms, else OFFLINE. */
function within(asked, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(OFFLINE), ms);
    asked.then((b) => { clearTimeout(t); resolve(b); });
  });
}
const probe = (ms) => within(ask(), ms);

/* Whether a page of a build names exactly the files this worker keeps (NAMES), read as test_next_frame.js reads
 * index.html: comments out, then every stylesheet link and script, against the page's own address. */
function namesSame(html) {
  const got = new Set();
  const body = html.replace(/<!--[\s\S]*?-->/g, '');
  body.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g, (m, h) => { got.add(new URL(h, INDEX).pathname); return m; });
  body.replace(/<script\b[^>]*\bsrc="([^"]+)"/g, (m, h) => { got.add(new URL(h, INDEX).pathname); return m; });
  if (got.size !== NAMES.size) return false;
  for (const p of got) if (!NAMES.has(p)) return false;
  return true;
}

async function isWhole(name) {
  if (whole.has(name)) return true;
  if (!(await caches.match(WHOLE, { cacheName: name }))) return false;
  whole.add(name);
  return true;
}

/* The newest build kept whole. Caches are listed in the order they were made, and a build's is made when its download
 * starts; the build before a deploy is deleted once the deploy is whole, so there is seldom more than one. */
async function newestWhole() {
  const names = (await caches.keys()).filter((n) => n.indexOf(BUILD_PREFIX) === 0);
  for (let i = names.length - 1; i >= 0; i--) if (await isWhole(names[i])) return names[i];
  return null;
}

/* Every other cache of this worker goes -- earlier builds, half-written ones, the rules-from-before cache -- once `name`
 * is whole (for the rules-from-before cache: holds the page, as it does once filled whole). Not a download under way:
 * it is newer, and its own end decides. Read from Cache Storage here, not from memory: two workers share it (the one
 * in charge and the one installing, or one per scope), and a cache the other one deleted must never be the one
 * everything else is deleted for. */
async function keepOnly(name) {
  if (!(await caches.match(name === NET_CACHE ? INDEX : WHOLE, { cacheName: name }))) { whole.delete(name); return; }
  const names = await caches.keys();
  await Promise.all(names.filter((n) => n !== name && n.indexOf(PREFIX) === 0 && !taking.has(n)).map((n) => {
    whole.delete(n);
    return caches.delete(n);
  }));
}

/* The copy a build keeps, as a page is given it. Kept, a file is good for as long as its build is, so the server's
 * cache words for it (max-age=0, stale-while-revalidate: written for the edge and the browser's own cache) do not go
 * with it. Given to a page with them, Chrome took the file as stale and fetched it again behind the page, past this
 * worker: 41 to 56 of the shell's files on each warm open measured (test_next_sw_browser.js, 19 Dec). no-cache: a page
 * that wants the file again asks here again. */
function keepable(r) {
  const h = new Headers(r.headers);
  h.set('Cache-Control', 'no-cache');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
/* `r` again with what has been read of it: what this worker does with an answer it had to read. Never the answer itself
 * beside a clone that was read first: given to a page, one of those came empty now and then (22 Dec, on a machine slowed
 * to an old PC's pace: 5 opens of 172 were without kit.js, a blank page; of 674 without such a clone, none). */
function again(r, body) {
  return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
}

/* A kept file; null when the disk has lost it, or left it cut short or empty (a power cut soon after it was written:
 * Chrome finds that as it opens the copy, and answers nothing). */
async function kept(name, key) {
  return (await caches.match(key, { cacheName: name }).catch(() => null)) || null;
}
/* A kept page, read to its end before it is given; null when it cannot be. A copy damaged in its middle shows it only
 * at the last byte, and the open of such a page never ended (22 Dec, a page changed on the disk of a real Chrome).
 * Chrome 109, the office's, says nothing of it: the page came empty, as if that were all of it, and the open was a white
 * page (26 Dec, 109.0.5414.119). So a page is whole when its last tag is there. The page alone: reading every file first
 * took 130 ms of the 820 of a warm open on a machine slowed to an old PC's pace, and Chrome drops a script it finds
 * damaged while a page reads it, so the next open gets that one from the server. */
async function keptDoc(name) {
  const r = await kept(name, INDEX);
  try {
    const html = r && await r.text();
    return html && /<\/html>\s*$/.test(html) ? again(r, html) : null;
  } catch (e) { return null; }
}

/* A file a whole build should hold and cannot give: the server's, for the page that asks, and put back into the build
 * behind it, so that the next open has it with no signal. The rest of the build is as good as it was. */
async function mend(event, name, key) {
  const r = await fetch(new Request(key, { cache: 'no-store' }));
  if (!r.ok || r.redirected) return r;
  const body = await r.arrayBuffer();
  event.waitUntil(putBack(name, key, again(r, body)).catch(() => {}));
  return keepable(again(r, body));
}
/* ...if it is of that build, which only the server can say of a file of next/: asked once the file is in, as take()
 * asks once all of them are. */
async function putBack(name, key, r) {
  if (BUILD_PREFIX + (await probe(GIVE_UP_MS)) !== name || !(await caches.match(WHOLE, { cacheName: name }))) return;
  await (await caches.open(name)).put(key, keepable(r));
}

/* Every file of `build`, downloaded once, into the cache named for it. t.done resolves with the cache's name once the
 * build is whole (written whole here, or by the other worker meanwhile), and rejects -- deleting what it wrote, unless
 * the other worker has made it whole -- if any file fails, any file of v2 says another build, the server says another
 * build once they are all in, or no file comes for GIVE_UP_MS. t.quiet: no file for STALL_MS. t.cannot: the build is
 * good and this worker cannot keep it -- its page names other files than SHELL (and nothing was written), or there is
 * no room for it -- so the open runs it from the server, starting with t.page(), its page as it came. */
function take(build) {
  const name = BUILD_PREFIX + build;
  if (taking.has(name)) return taking.get(name);
  const stop = new AbortController();
  const t = { name, quiet: false, waiters: new Set(), done: null, cannot: false, page: null, opened: false };
  let quietTimer = null;
  let giveUpTimer = null;
  let giveUp = null;
  const gaveUp = new Promise((resolve, reject) => { giveUp = reject; });
  const moved = () => {
    clearTimeout(quietTimer);
    clearTimeout(giveUpTimer);
    t.quiet = false;
    quietTimer = setTimeout(() => { t.quiet = true; t.waiters.forEach((f) => f()); }, STALL_MS);
    giveUpTimer = setTimeout(() => giveUp(new Error('build ' + build + ': no file came for ' + GIVE_UP_MS / 1000 + ' s')), GIVE_UP_MS);
  };
  const one = async (u) => {
    // no-store: never the browser's own cache, so a kept copy is a copy the server just sent
    const r = await fetch(new Request(u, { cache: 'no-store', signal: stop.signal }));
    if (!r.ok) throw new Error('shell file ' + u + ' answered ' + r.status);
    if (r.redirected) throw new Error('shell file ' + u + ' was redirected');
    const said = new URL(u).pathname.indexOf('/v2/') === 0 ? r.headers.get('X-GS-Build') : build;
    if (said !== build) throw new Error('shell file ' + u + ' is build ' + said + ', not ' + build);
    return r;
  };
  const write = (p) => p.catch((e) => { if (e && NO_ROOM.has(e.name)) t.cannot = true; throw e; });
  t.done = (async () => {
    moved();
    // the page before any cache is opened: what it names decides whether this worker can keep the build at all
    const [doc, html] = await Promise.race([gaveUp, one(INDEX).then(async (r) => [r, await r.text()])]);
    t.page = () => again(doc, html);
    if (!namesSame(html)) {
      t.cannot = true;
      throw new Error('the page of build ' + build + ' names other files than this worker keeps');
    }
    const c = await write(caches.open(name));
    t.opened = true;
    /* Two workers can take one build at once, into its one cache: the one in charge, for an open, and the deploy's
       own, installing (a deploy that changed this file). Once the other has it whole, nothing more is written into it
       from here -- a file that came after a later deploy landed would mix two builds in a whole cache -- and it is
       kept as the other wrote it. */
    const already = new Error('build ' + build + ' was kept whole by the other worker');
    const put = async (u, r) => {
      if (await caches.match(WHOLE, { cacheName: name })) throw already;
      await write(c.put(u, keepable(r)));
      moved();
    };
    try {
      await put(INDEX, t.page());
      await Promise.race([gaveUp, Promise.all(TAKE.filter((u) => u !== INDEX).map(async (u) => put(u, await one(u))))]);
      const now = await probe(GIVE_UP_MS);
      if (now !== build) throw new Error('the server said ' + now + ' once the files of build ' + build + ' were in');
      await write(c.put(WHOLE, new Response(build)));
    } catch (e) {
      if (e !== already) throw e;
      stop.abort();                                        // what is still coming is kept already
    }
    // deleted while it was written (by the other worker): the marker went nowhere, and the build is not kept
    if (!(await caches.match(WHOLE, { cacheName: name }))) throw new Error('build ' + build + ' was deleted while it was taken');
    whole.add(name);
    return name;
  })();
  taking.set(name, t);
  const end = () => { clearTimeout(quietTimer); clearTimeout(giveUpTimer); };
  t.done.then(() => { end(); taking.delete(name); }, () => {
    end();
    stop.abort();
    whole.delete(name);
    /* Deleted before it is let go, so a later download of the same build starts in a cache of its own -- only a cache
       this download opened (before that, one of this name is the other worker's, perhaps being filled), and never one
       that is whole (the other worker kept it, and may have let the build before it go). */
    if (!t.opened) { taking.delete(name); return; }
    return caches.match(WHOLE, { cacheName: name }).then((w) => w || caches.delete(name)).catch(() => {})
      .then(() => { taking.delete(name); });
  });
  return t;
}

/* What an open waits for: the build whole (its cache's name), or null once the download has failed or gone quiet. */
function waitFor(t) {
  if (t.quiet) return Promise.resolve(null);
  return new Promise((resolve) => {
    const off = () => { t.waiters.delete(off); resolve(null); };
    t.waiters.add(off);
    t.done.then((n) => { t.waiters.delete(off); resolve(n); }, off);
  });
}

/* The rules from before, kept for a server that names no build: every file, all or nothing, into NET_CACHE. */
async function keepNet() {
  const got = await Promise.all(ALL.map(async (u) => {
    const r = await fetch(new Request(u, { cache: 'no-store' }));
    if (!r.ok) throw new Error('shell file ' + u + ' answered ' + r.status);
    return [u, r];
  }));
  const c = await caches.open(NET_CACHE);
  await Promise.all(got.map(([u, r]) => c.put(u, r)));
}

/* The server names no build now, and builds kept from when it did are still here. Pages run what the network sends
 * now, so with no signal those builds must not be what opens -- an older build than the one that ran can find the
 * database a version ahead of it. The copies are filled whole from the server first, and then the builds go. */
function leaveBuilds() {
  if (!leaving) leaving = keepNet().then(() => keepOnly(NET_CACHE)).catch(() => {}).then(() => { leaving = null; });
  return leaving;
}

function remember(id, how) {
  if (!id) return;
  served.delete(id);
  served.set(id, how);
  if (served.size > 64) served.delete(served.keys().next().value);
}

/* What the server sends for "/", and whether it is this app's page: it is exactly when its base is /next/. Null when
 * nothing comes, or a server error, which is no page to show in place of what is kept. */
async function askRoot(event) {
  try {
    const r = await fetch(event.request);
    if (r.status >= 500) return null;
    if (!r.ok) return { r, ours: false };
    const html = await r.text();
    return { r: again(r, html), ours: /<base href="\/next\/">/.test(html) };
  } catch (e) { return null; }
}

/* The page from what is kept: the newest whole build, else the copies kept by the rules from before, else whatever
 * the network gives. */
async function keptPage(event, id) {
  const name = await newestWhole();
  const doc = name ? await keptDoc(name) : await (await caches.open(NET_CACHE)).match(INDEX);
  if (doc) { remember(id, name || NET_CACHE); return doc; }
  remember(id, NET);
  return fetch(event.request);
}

/* A build the server named too late for the open that asked: taken behind that open, for the next one. One kept whole
 * already may be why that open waited for the network all the same: its page damaged. */
async function behind(b) {
  if (b === OFFLINE || b === NET) return;
  const name = BUILD_PREFIX + b;
  if (!(await caches.match(WHOLE, { cacheName: name }))) return take(b).done.then(keepOnly, () => {});
  if (await keptDoc(name)) return;
  const r = await fetch(new Request(INDEX, { cache: 'no-store' }));
  if (r.ok && !r.redirected) await putBack(name, INDEX, r);
}

/* The page of a build kept whole; null when neither the build nor the server gives it. */
async function pageOf(event, name) {
  const doc = await keptDoc(name);
  if (doc) return doc;
  const r = await mend(event, name, INDEX).catch(() => null);
  return r && r.ok ? r : null;
}

async function page(event, atRoot) {
  const id = event.resultingClientId || '';
  const said = {};
  const asked = ask(said);
  const b = await within(asked, PROBE_MS);
  if (b === OFFLINE) {
    event.waitUntil(asked.then(behind));
    return keptPage(event, id);
  }
  /* "/" is the server's to give. It is asked for only when the answer to the question does not say whose it is, or names
     no build to open: that answer comes at once, "/" can take the half minute a function needs to start, and the open
     waited for both. */
  const root = atRoot && (b === NET || !said.root) ? await askRoot(event) : null;
  if (root && !root.ours) { remember(id, PASS); return root.r; }

  if (b === NET) {
    let doc;
    try {
      doc = atRoot ? root.r : await fetch(event.request);
    } catch (e) {                                              // nothing came (at "/", root is null)
      return keptPage(event, id);
    }
    /* A page fetched at "/" is never written down as OUR page: if NEXT_AT_ROOT has been switched off since, "/" is
       v2's, and keeping it as the shell would open v2's page in place of this one when offline. */
    if (doc.ok && !atRoot) { const copy = doc.clone(); caches.open(NET_CACHE).then((c) => c.put(INDEX, copy)).catch(() => {}); }
    remember(id, NET);
    if (await newestWhole()) event.waitUntil(leaveBuilds());
    return doc;
  }

  // asked of Cache Storage and not of memory: the other worker, or the browser making room, may have deleted it since
  const name = BUILD_PREFIX + b;
  let got = (await caches.match(WHOLE, { cacheName: name })) ? name : null;
  if (!got) {
    whole.delete(name);
    const t = take(b);
    got = await waitFor(t);
    if (!got && t.cannot) { remember(id, FRESH); return t.page(); }
  }
  const doc = got ? await pageOf(event, got) : null;
  if (doc) {
    remember(id, got);
    event.waitUntil(keepOnly(got));
    return doc;
  }
  const t = taking.get(name);
  if (t) event.waitUntil(t.done.then(keepOnly, () => {}));
  return keptPage(event, id);
}

/* A file from the network first, its copy written down when `keep` (the rules from before); a kept copy when the
 * network fails. */
async function netFirst(req, key, keep) {
  try {
    const r = await fetch(req);
    if (keep && r && r.ok) { const copy = r.clone(); caches.open(NET_CACHE).then((c) => c.put(key, copy)).catch(() => {}); }
    return r;
  } catch (e) {
    const name = await newestWhole();
    const copy = (name && (await kept(name, key))) || (await (await caches.open(NET_CACHE)).match(key));
    if (copy) return copy;
    throw e;
  }
}

/* A file of a build run from the server (FRESH). Asked for once more when it does not come: nothing kept can take its
 * place, and the page would be left without it. */
async function fresh(req) {
  const get = () => fetch(new Request(req, { cache: 'no-cache' }));
  const r = await get().catch(() => null);
  return keepable(r && r.status < 500 ? r : await get());
}

async function file(event, req, url, how) {
  const key = url.origin + url.pathname;
  if (how === NET) return netFirst(req, key, true);
  if (how) {
    const r = await kept(how, key);
    if (r) return r;
    if (await caches.match(WHOLE, { cacheName: how })) return mend(event, how, key);
  }
  /* A page this worker does not know, or whose cache has gone. A file of next/ is one only this app asks for: from the
     newest whole build. One of v2's may be asked for by v2's own page at "/": from the network first, as before. */
  const name = await newestWhole();
  if (!name) return netFirst(req, key, true);
  if (url.pathname.indexOf('/v2/') !== 0) return (await kept(name, key)) || mend(event, name, key);
  return netFirst(req, key, false);
}

/* Whatever goes wrong in here, with signal the app opens: the page from the server, and its files after it. */
function plain(event) {
  remember(event.resultingClientId || '', FRESH);
  return fetch(event.request);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const b = await probe(GIVE_UP_MS);
    if (b === OFFLINE) throw new Error('the server did not answer: the worker before this one stays in charge');
    if (b === NET) {
      await keepNet();
      installedAs = NET_CACHE;
    } else {
      installedAs = BUILD_PREFIX + b;
      if (!(await isWhole(installedAs))) await take(b).done;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // earlier workers kept everything in one cache each (garage-saathi-next-<n>): what they held is in this one's now
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.indexOf(PREFIX) === 0 && n !== NET_CACHE && n.indexOf(BUILD_PREFIX) !== 0).map((n) => caches.delete(n)));
    if (installedAs) await keepOnly(installedAs);
    await self.clients.claim();
  })());
});

/* A page that is left open asks which build is newest (session.js). It is told once that build is whole here, so that
 * loading it again shows it at once; of one that cannot be had it hears nothing, and asks again another time. A build whose
 * page names other files than SHELL is for the deploy's own worker to keep, and a page that is never opened again has the
 * browser look for that one once a day at most: asked for here. */
self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (!port || !event.data || event.data.type !== 'gs-newest?') return;
  event.waitUntil((async () => {
    const b = await probe(GIVE_UP_MS);
    await behind(b);
    if (await caches.match(WHOLE, { cacheName: BUILD_PREFIX + b })) port.postMessage({ type: 'gs-newest', build: b });
    else await self.registration.update();
  })().catch(() => {}));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    if (DOC_PATHS.has(url.pathname)) event.respondWith(page(event, url.pathname === '/').catch(() => plain(event)));
    return;                                                  // not this app's page: the network's
  }
  if (!KEPT.has(url.pathname)) return;                       // not ours: the network answers, nothing is kept
  const how = served.get(event.clientId || '');
  if (how === PASS) return;                                  // "/" that is not this app's
  if (how === FRESH) { event.respondWith(fresh(req)); return; }
  event.respondWith(file(event, req, url, how).catch(() => fetch(req)));
});

/* ALERTS (saathi-next-follow-up-ui.md section 5). The server sends {title, body, event, id, url, tag}. The two alerts of
 * one gate check share a tag, so "held" takes the place of "waiting", and it sounds again. */
self.addEventListener('push', (event) => {
  let m = null;
  try { m = event.data.json(); } catch (e) { /* not ours, or nothing: still one alert, as the browser demands */ }
  m = m || {};
  const o = { body: String(m.body || ''), icon: '/icons/icon-192.png', data: { event: m.event, id: m.id, url: m.url } };
  if (m.tag) { o.tag = String(m.tag); o.renotify = true; }
  event.waitUntil(self.registration.showNotification(String(m.title || 'Garage Saathi'), o));
});

/* A tap opens Saathi Next and nothing else. This worker may control the whole site, where the older apps live too: only
 * a window of this app is brought forward ("/" is one only where the server's own address for the tap says "/"). An open
 * window is told what was tapped and keeps what is typed in it; with none, the app is opened with it in the address. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  const atRoot = String(d.url || '').indexOf('/?') === 0;
  const ours = (p) => p === DIR || p === DIR + 'index.html' || p === '/next' || (atRoot && p === '/');
  const to = new URL(atRoot ? '/' : DIR, HERE);
  if (d.event && d.id) { to.searchParams.set('open', d.event); to.searchParams.set('id', d.id); }
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = open.find((c) => ours(new URL(c.url).pathname));
    if (!w) { await self.clients.openWindow(to.href); return; }
    w.postMessage({ type: 'gs-alert', event: d.event, id: d.id });
    await w.focus().catch(() => {});        // told already: a browser that will not raise it has still opened the sheet
  })());
});
