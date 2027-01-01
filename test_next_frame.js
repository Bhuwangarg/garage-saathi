/* Tests for next/ frame: index.html, app.js, session.js, sw.js, screens/profile.js.
 * Run: node test_next_frame.js   (needs no browser; exits non-zero on any failure)
 *
 * What the spec (saathi-next-frontend-slices.md, N2) asks this file to hold:
 *   1. the homes table is the UX's: at most four tabs, none for mechanic / store / driver / conductor, and each
 *      role's tabs and home exactly as ux.md says (Money is a Fleet segment for the supervisor, never a tab)
 *   2. index.html loads no file of v2/ui/ or v2/screens/ (Saathi Next reads v2's DATA modules only)
 *   3. sw.js's precache list is index.html's asset list, entry for entry
 * Plus what the frame has to get right and nothing else would notice:
 *   - the script order is a dependency order (kit, words, icons, v2 data, session, app, signin, screens, desk)
 *   - every file index.html names is on disk, or is one of the other slices' files (listed here by name, so a
 *     typo in a path is red and an unlanded slice is not)
 *   - session.js owns `S`, and a chosen sign-out clears S, drops the kept PIN (UX Sign-in D) and asks for the pad
 *     for THAT person
 *   - the Profile sheet shows each owner extra only to a role that holds its cap, flips Check in -> time +
 *     Check out from the attendance records, and shows "Not sent" only when something is waiting; a refused
 *     insurance record reads as insurance ui 2.6 says (slice 5b)
 *   - App.sheet: an unknown name does not throw; a spec's onOpen is handed the handle; a duplicate id throws
 *   - a change the server did not accept is said when it happens, once, in words and in both languages, and what is
 *     refused is named on Not sent (in a browser: test_next_refused.js)
 *   - the first copy of a person's records: a screen is told that it is still arriving until it is on the device and has
 *     been read, never for ever, and then the screen and every open sheet that asked are drawn again, once
 *
 * Each claim was broken once, alone, and watched go red; the mutation in the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const read = (p) => fs.readFileSync(p, 'utf8');

let fails = 0;
const pending = [];
function test(name, fn) {
  const report = (e) => { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; };
  try {
    const r = fn();
    if (r && typeof r.then === 'function') pending.push(r.then(() => console.log('  ok  ' + name), report));
    else console.log('  ok  ' + name);
  } catch (e) { report(e); }
}

/* ------------------------------------------------------------------ 1. homes */

function freshApp() {
  delete require.cache[require.resolve(path.join(NEXT, 'app.js'))];
  return require(path.join(NEXT, 'app.js'));
}
const App = freshApp();

/* Written from ux.md "The app, by role" and the slice cut, NOT read from app.js. */
const UX = {
  owner: { home: 'today', tabs: ['today', 'inbox', 'money', 'fleet'] },
  supervisor: { home: 'yard', tabs: ['yard', 'tonight', 'inbox', 'fleet'] },
  crewmanager: { home: 'tonight', tabs: ['tonight', 'diesel', 'people', 'reviews'] },
  office: { home: 'people', tabs: ['people', 'insurance', 'reviews'] },   // insurance ui 3 / 11.6, changed on purpose in slice 5b; home unchanged
  mechanic: { home: 'mywork', tabs: null },
  store: { home: 'counter', tabs: null },
  driver: { home: 'me', tabs: null },
  conductor: { home: 'me', tabs: null }
};

test('every role has the home and tabs the UX gives it', () => {
  Object.keys(UX).forEach((r) => assert.deepStrictEqual(App.homes(r), UX[r], r));
});
test('no role has more than four tabs, and the roles with one place have none', () => {
  Object.keys(UX).forEach((r) => {
    const h = App.homes(r);
    if (h.tabs) assert.ok(h.tabs.length <= 4, r + ' has ' + h.tabs.length + ' tabs');
  });
  ['mechanic', 'store', 'driver', 'conductor'].forEach((r) => assert.strictEqual(App.homes(r).tabs, null, r + ' must have no tab bar'));
});
test("a home that has tabs is one of them, and supervisor's Money is not a tab", () => {
  Object.keys(UX).forEach((r) => { const h = App.homes(r); if (h.tabs) assert.ok(h.tabs.indexOf(h.home) >= 0, r); });
  assert.ok(App.homes('supervisor').tabs.indexOf('money') < 0);
});
test('a role the app does not know has no home (the frame says so, it does not guess)', () => {
  assert.strictEqual(App.homes('janitor'), null);
  assert.strictEqual(App.homes(''), null);
});
test('homes() hands out a copy: a caller cannot edit the table', () => {
  App.homes('owner').tabs.push('x');
  assert.strictEqual(App.homes('owner').tabs.length, 4);
});

/* ------------------------------------------------------------------ 2 and 3. index.html and sw.js */

const html = read(path.join(NEXT, 'index.html'));
const swSrc = read(path.join(NEXT, 'sw.js'));
// comments carry the words "v2/ui" on purpose; what matters is what the page LOADS
const htmlNoComments = html.replace(/<!--[\s\S]*?-->/g, '');
const refs = [];
htmlNoComments.replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g, (m, h) => { refs.push(h); return m; });
htmlNoComments.replace(/<script\b[^>]*\bsrc="([^"]+)"/g, (m, h) => { refs.push(h); return m; });

/* The files of the other slices index.html names up front (N1 kit is on disk and not listed). A path that is
   neither on disk nor here is a typo. */
const OTHER_SLICES = new Set([
  'signin.js', 'signin.css',
  'screens/today.js', 'screens/inbox.js', 'screens/money.js', 'screens/fleet.js', 'screens/owner.css', 'screens/fleet.css',
  'screens/yard.js', 'screens/jobcard.js', 'screens/tonight.js', 'screens/mywork.js', 'screens/floor.css',
  'screens/counter.js', 'screens/me.js', 'screens/counter.css',
  'desk.js', 'desk.css'
]);
const abs = (u) => (u.charAt(0) === '/' ? u : '/next/' + u);

test('index.html loads no file of v2/ui/ or v2/screens/', () => {
  const bad = refs.filter((r) => /\/?v2\/(ui|screens)\//.test(abs(r)));
  assert.deepStrictEqual(bad, []);
  assert.ok(refs.length > 30, 'the page names ' + refs.length + ' assets: the parse found too few to mean anything');
});
test('index.html is the /next/ document: <base href="/next/">, and a manifest of its own', () => {
  assert.ok(/<base href="\/next\/">/.test(htmlNoComments));
  assert.ok(/<link rel="manifest" href="manifest\.webmanifest">/.test(htmlNoComments));
});
test('every file index.html names is on disk or belongs to another slice (by name)', () => {
  const missing = refs.filter((r) => {
    if (r.charAt(0) === '/') return !fs.existsSync(path.join(ROOT, r));
    return !fs.existsSync(path.join(NEXT, r)) && !OTHER_SLICES.has(r);
  });
  assert.deepStrictEqual(missing, []);
});
test('the script order is a dependency order', () => {
  const js = refs.filter((r) => /\.js$/.test(r));
  const at = (n) => { const i = js.indexOf(n); assert.ok(i >= 0, n + ' is not loaded'); return i; };
  assert.ok(at('kit.js') < at('/v2/db.js') && at('words.js') < at('/v2/db.js') && at('icons.js') < at('/v2/db.js'));
  ['/v2/db.js', '/v2/sync.js', '/v2/pullapply.js', '/v2/night.js', '/v2/fmt.js', '/v2/odo.js', '/v2/cost.js', '/v2/outside.js',
    '/v2/seats.js', '/v2/crewrv.js', '/v2/caps.js', '/v2/history.js', '/v2/cache.js',
    '/v2/claimrules.js', '/v2/insure.js'].forEach((m) => assert.ok(at(m) < at('session.js'), m));
  assert.ok(at('/v2/db.js') < at('/v2/sync.js') && at('/v2/sync.js') < at('/v2/pullapply.js') && at('/v2/pullapply.js') < at('/v2/night.js'));
  assert.ok(at('session.js') < at('app.js') && at('app.js') < at('signin.js'));
  js.filter((r) => /^screens\//.test(r)).forEach((s) => assert.ok(at('signin.js') < at(s), s));
  assert.ok(at('screens/profile.js') < at('desk.js') && at('desk.js') === js.length - 1);
});

/* sw.js's SHELL, read out of the source without running a worker */
const shellSrc = /const SHELL = \[([\s\S]*?)\];/.exec(swSrc);
const alsoSrc = /const ALSO = \[([\s\S]*?)\];/.exec(swSrc);
const quoted = (m) => (m ? (m[1].match(/'([^']+)'/g) || []).map((q) => q.slice(1, -1)) : []);
const SHELL = quoted(shellSrc), ALSO = quoted(alsoSrc);
const resolve = (u) => (u === './' ? '/next/' : abs(u));

/* next_seam_kit.js named two suites that were never there (review, 22 Dec 2026). Whoever changes a shared helper reads its
   head to know what to run. */
test('a suite named in the head of a shared helper is there, and one the seam kit names uses it', () => {
  const named = (f) => Array.from(new Set((/^\/\*[\s\S]*?\*\//.exec(read(path.join(ROOT, f))) || [''])[0].match(/\btest_\w+\.(?:js|py)\b/g) || []));
  const helpers = fs.readdirSync(ROOT).filter((f) => /\.js$/.test(f) && !/^test_/.test(f));
  const gone = [];
  helpers.forEach((f) => named(f).forEach((s) => { if (!fs.existsSync(path.join(ROOT, s))) gone.push(f + ' names ' + s); }));
  assert.deepStrictEqual(gone, []);
  const users = named('next_seam_kit.js');
  assert.ok(users.length > 1, 'the seam kit names its suites: ' + users);
  users.forEach((s) => assert.ok(/require\('\.\/next_seam_kit\.js'\)/.test(read(path.join(ROOT, s))), s + ' does not use the seam kit'));
});
test("sw.js's precache list is index.html's asset list, entry for entry, plus the page itself", () => {
  const want = ['/next/', '/next/index.html'].concat(refs.map(abs));
  assert.deepStrictEqual(SHELL.map(resolve), want);
});
test('what sw.js keeps besides the list (fonts, manifest) is on disk', () => {
  assert.ok(ALSO.length >= 4);
  ALSO.forEach((f) => assert.ok(fs.existsSync(path.join(NEXT, f)), f));
});
test('sw.js is not its own cache entry, and carries no Service-Worker-Allowed of its own', () => {
  assert.ok(SHELL.indexOf('sw.js') < 0);
  assert.ok(!/Service-Worker-Allowed/.test(swSrc.replace(/\/\*[\s\S]*?\*\//g, '')));
});
test('sw.js fails the whole install when one file does not answer (no half-kept shell)', () => {
  assert.ok(/if \(!r\.ok\) throw/.test(swSrc));
});

/* The worker itself, run in a vm against a fake network and cache. The fake server names no build (no X-GS-Build on
 * any answer), so these are the worker's rules for such a server -- the rules it always had; its builds are
 * test_next_sw.js's. */
function runWorker(net) {
  const listeners = {}, cache = {};
  const self = {
    location: { href: 'https://x.test/next/sw.js', origin: 'https://x.test' },
    addEventListener: (n, f) => { listeners[n] = f; },
    skipWaiting: () => Promise.resolve(), clients: { claim: () => Promise.resolve() }
  };
  const ctx = vm.createContext({
    self, URL, Request: function (u) { this.url = u; }, setTimeout, clearTimeout,
    fetch: (r) => net(typeof r === 'string' ? r : r.url || r.href),
    caches: {
      open: () => Promise.resolve({
        put: (k, r) => { cache[String(k.url || k)] = r; return Promise.resolve(); },
        match: (k) => Promise.resolve(cache[new URL(String(k), 'https://x.test').href])
      }),
      keys: () => Promise.resolve([]), delete: () => Promise.resolve()
    }
  });
  vm.runInContext(read(path.join(NEXT, 'sw.js')), ctx);
  return { listeners, cache };
}
const ok = (u) => Promise.resolve({ ok: true, status: 200, url: u, headers: { get: () => null }, clone() { return this; } });
/* A fetch event's waitUntil, as every FetchEvent has: what the worker goes on doing after it has answered. */
const held = (p) => { Promise.resolve(p).catch(() => {}); };

test('sw.js install keeps every shell file, and one missing file fails the whole install', async () => {
  const good = runWorker((u) => ok(u));
  let p; good.listeners.install({ waitUntil: (x) => { p = x; } });
  await p;
  assert.strictEqual(Object.keys(good.cache).length, new Set(SHELL.concat(ALSO).map((u) => new URL(u, 'https://x.test/next/sw.js').href)).size);
  const bad = runWorker((u) => Promise.resolve(/signin\.js$/.test(u) ? { ok: false, status: 404 } : { ok: true, status: 200, url: u, headers: { get: () => null }, clone() { return this; } }));
  let q; bad.listeners.install({ waitUntil: (x) => { q = x; } });
  await assert.rejects(q, /signin\.js/);
  assert.strictEqual(Object.keys(bad.cache).length, 0, 'nothing is kept from a failed install');
});
test('sw.js answers a shell file from the cache when the network fails, and leaves everything else to the network', async () => {
  let up = true;
  const w = runWorker((u) => (up ? ok(u) : Promise.reject(new Error('offline'))));
  let p; w.listeners.install({ waitUntil: (x) => { p = x; } });
  await p;
  const ask = (url, mode) => {
    let answered = null, called = false;
    w.listeners.fetch({ request: { method: 'GET', url, mode: mode || 'cors' }, respondWith: (x) => { called = true; answered = x; }, waitUntil: held });
    return { called, answered };
  };
  up = false;
  const kit = ask('https://x.test/next/kit.js');
  assert.ok(kit.called, 'a shell file is answered by the worker');
  assert.strictEqual((await kit.answered).url, 'https://x.test/next/kit.js', 'from the kept copy, offline');
  const dep = ask('https://x.test/v2/db.js');
  assert.ok(dep.called && (await dep.answered).url === 'https://x.test/v2/db.js', "a v2 data module in SHELL is kept too");
  assert.ok(!ask('https://x.test/pull?since=0').called, '/pull is never answered by the worker');
  assert.ok(!ask('https://x.test/v2/data/pull').called, '/v2/data/ is never answered');
  assert.ok(!ask('https://x.test/v2/index.html', 'navigate').called, "v2's own page is never answered with anything of next's");
  assert.ok(!ask('https://x.test/v2/screens/me.js').called, 'a v2 screen is not in the shell');
  const page = ask('https://x.test/next/', 'navigate');
  assert.strictEqual((await page.answered).url, 'https://x.test/next/index.html', 'the page itself opens offline');
});
test('sw.js never keeps a page fetched at "/" as its own (if NEXT_AT_ROOT was switched off, "/" is v2)', async () => {
  const w = runWorker((u) => ok(u));
  const before = Object.keys(w.cache).length;
  let answered;
  w.listeners.fetch({ request: { method: 'GET', url: 'https://x.test/', mode: 'navigate' }, respondWith: (x) => { answered = x; }, waitUntil: held });
  await answered;
  assert.strictEqual(Object.keys(w.cache).length, before);
});

/* ------------------------------------------------------------------ session.js */

function loadSession(over) {
  const store = {};
  const win = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    addEventListener() {}, setTimeout: () => 0, clearTimeout() {}        // no timer ever goes off here
  };
  Object.assign(win, over || {});
  const ctx = vm.createContext(win);
  ctx.window = win;
  vm.runInContext(read(path.join(NEXT, 'session.js')) + '\n;this.__S = S; this.__Session = Session;', ctx);
  return { win, store, S: win.__S, Session: win.__Session };
}

test('session.js declares S with the four fields v2/cache.js reads, before anything calls Cache', () => {
  const { S } = loadSession();
  assert.deepStrictEqual(Object.keys(S).sort(), ['cache', 'route', 'stack', 'user']);
  assert.strictEqual(JSON.stringify(S.cache), '{}');
  assert.strictEqual(S.user, null);
});
test('v2/cache.js finds that S (the seam: without it every Cache call throws)', () => {
  const { win } = loadSession();
  win.DB = { onChange() {}, dirtySnapshot() { return new Set(); } };
  vm.runInContext(read(path.join(ROOT, 'v2', 'cache.js')), vm.createContext(Object.assign(win, { window: win })));
  assert.ok(win.Cache && typeof win.Cache.load === 'function');
});
test('a chosen sign-out clears S, logs out, drops that person\'s kept PIN only, and asks the pad for them', () => {
  const calls = [];
  const { win, store, S, Session } = loadSession({
    Sync: { logout() { calls.push('logout'); }, setActor(a) { calls.push('actor:' + a); } },
    Cache: { signedOut(id, role) { calls.push('signedOut:' + id + ':' + role); return Promise.resolve(); } }
  });
  store.creds = JSON.stringify({ 'u-d1': 'x', 'u-m1': 'y' });
  S.user = { id: 'u-d1', role: 'driver' };
  S.cache = { buses: [1] };
  Session.hooks.askPin = (u, note) => calls.push('pad:' + (u && u.id) + ':' + note);
  Session.signOut();
  assert.strictEqual(S.user, null);
  assert.strictEqual(JSON.stringify(S.cache), '{}');
  assert.deepStrictEqual(JSON.parse(store.creds), { 'u-m1': 'y' }, 'only the signed-out person\'s PIN goes');
  assert.ok(calls.indexOf('logout') >= 0 && calls.indexOf('actor:') >= 0, 'the next person\'s edits must not go out under this name: ' + calls);
  assert.ok(calls.indexOf('signedOut:u-d1:driver') >= 0);
  assert.ok(calls.indexOf('pad:u-d1:null') >= 0, 'the pad opens for the same person (UX D): ' + calls);
  assert.strictEqual(store.nextPicturesOut, 'out', 'nothing reached the server: that the pictures go is still owed (test_next_photos.js)');
});
test('an ended session keeps the kept PIN and says why on the pad', () => {
  const calls = [];
  const { store, S, Session } = loadSession({ Sync: { setActorHere() {} } });
  store.creds = JSON.stringify({ 'u-d1': 'x' });
  S.user = { id: 'u-d1', role: 'driver' };
  Session.hooks.askPin = (u, note) => calls.push(u.id + ':' + note);
  Session.expire();
  assert.deepStrictEqual(calls, ['u-d1:ended']);
  assert.deepStrictEqual(JSON.parse(store.creds), { 'u-d1': 'x' });
  assert.strictEqual(S.user, null);
});

/* ------------------------------------------------------------------ App registry and sheets */

test('a screen registered twice throws (two slices claiming one id)', () => {
  const A = freshApp();
  A.screen('x', { render() {} });
  assert.throws(() => A.screen('x', { render() {} }), /twice/);
  assert.throws(() => A.screen('y', {}), /render/);
});
test('controls() gathers every screen\'s and every sheet\'s declared controls', () => {
  const A = freshApp();
  A.screen('s1', { render() {}, controls: { closeJob: { id: 'a', where: 'screen' } } });
  A.defineSheet('sh1', () => null, { viewAdoption: { id: 'b', where: 'sheet:sh1' } });
  assert.deepStrictEqual(A.controls(), { s1: { closeJob: { id: 'a', where: 'screen' } }, sh1: { viewAdoption: { id: 'b', where: 'sheet:sh1' } } });
});
test('App.sheet with a name nobody defined does not throw (a cross-slice typo surfaces on tap, not as a crash)', () => {
  const A = freshApp();
  assert.strictEqual(A.sheet('nope'), null);
});
test('App.sheet opens the spec with its name and origin, then hands the handle to onOpen', () => {
  global.Kit = { sheet: { open: (o) => ({ el: {}, close() {}, spec: o }) }, toast() {} };
  try {
    const A = freshApp();
    let got = null;
    A.defineSheet('thing', (args) => ({ title: 'T', body: 'b', onOpen: (h) => { got = h; }, detent: args && args.d }));
    const origin = { tag: 'row' };
    const h = A.sheet('thing', { d: 'medium' }, origin);
    assert.strictEqual(h.spec.name, 'thing');
    assert.strictEqual(h.spec.origin, origin);
    assert.strictEqual(h.spec.detent, 'medium');
    assert.strictEqual(got, h, 'onOpen is the only way a sheet can wire its taps');
  } finally { delete global.Kit; }
});
test('ctx.can reads the capability table for the signed-in role', () => {
  global.S = { user: { id: 'u', role: 'store' }, cache: { buses: [{ id: 1 }] } };
  global.Caps = require(path.join(ROOT, 'v2', 'caps.js'));
  try {
    const c = freshApp().context(false);
    assert.strictEqual(c.can('issuePart'), true);
    assert.strictEqual(c.can('closeJob'), false);
    assert.deepStrictEqual(c.rows('buses'), [{ id: 1 }]);
    assert.deepStrictEqual(c.rows('nothing'), []);
    assert.strictEqual(c.desk, false);
  } finally { delete global.S; delete global.Caps; }
});

/* ------------------------------------------------------------------ the first copy */

/* The frame, the session, the words and v2's own cache in one window, over a device and a Sync that are what the test says
   they are, and a clock that moves when it is told to. What is held here is when ctx.arriving says that the first copy is
   still coming, when it stops, and what is drawn again then. What each screen does not say meanwhile is in that screen's own
   suite; the server's own pages are in a browser, in test_next_first_copy_browser.js. */
function copyPage(o) {
  o = o || {};
  const rows = {}, dirty = new Set(), timers = [], kept = {};
  let clock = 0;
  const info = Object.assign({ lastRev: 0, lastRevDeferred: 0, tableMax: 0, lastSyncAt: null, status: 'syncing' }, o.info || {});
  const win = {
    console: { info() {}, warn() {}, error() {} },
    setTimeout: (fn, ms) => { timers.push({ at: clock + (ms || 0), fn }); return timers.length; }, clearTimeout() {}, addEventListener() {},
    localStorage: { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); } },
    DB: {
      name: () => 'the copy', onChange() {}, dirtySnapshot: () => new Set(dirty), clearDirty: (done) => done.forEach((n) => dirty.delete(n)),
      all: (n) => (page.broken === n ? Promise.reject(new Error('this store cannot be read')) : Promise.resolve((rows[n] || []).slice()))
    },
    Sync: { info: () => info }
  };
  win.window = win;
  vm.createContext(win);
  ['next/words.js', 'next/icons.js', 'next/kit.js', 'next/session.js', 'v2/cache.js', 'v2/caps.js', 'next/app.js'].forEach((f) => vm.runInContext(read(path.join(ROOT, f)), win));
  vm.runInContext('this.S = S; this.App = App; this.W = W; this.Kit = Kit; this.Session = Session;', win);
  win.S.user = { id: 'u-m1', name: 'Test Mechanic', role: 'mechanic' };
  const page = {
    win, info, drawn: [], broken: null, ctx: win.App.context(false),
    /* what a page of the pull puts on the device; the screens hold what they read before until somebody reads again */
    put(store, list) { rows[store] = list; dirty.add(store); },
    async pass(ms) {
      const to = clock + ms, turn = () => new Promise((r) => setImmediate(r));
      for (;;) {
        const due = timers.filter((x) => x.at <= to).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1);
        clock = due.at;
        due.fn();
        await turn();
      }
      clock = to;
      await turn();
    }
  };
  win.Session.hooks.draw = () => { page.drawn.push([page.ctx.arriving(), page.ctx.rows('jobcards').length]); };
  return page;
}

test('the first copy: a screen is told it is loading until the last page is on the device AND has been read, then is drawn', async () => {
  const p = copyPage();
  await p.ctx.load(['jobcards']);
  assert.strictEqual(p.ctx.arriving(), 'Loading', 'nothing has come');
  p.info.tableMax = 900;                            // the first page says how far the table goes
  await p.pass(400);
  p.info.lastRev = 500;
  p.put('jobcards', [{ id: 'j1' }]);
  await p.pass(400);
  assert.strictEqual(p.ctx.arriving(), 'Loading', 'half of it is here');
  assert.deepStrictEqual(p.drawn, [], 'and nothing is drawn for it: Session draws the pages as they come');
  p.info.lastRev = 900;
  p.put('jobcards', [{ id: 'j1' }, { id: 'j2' }]);
  assert.strictEqual(p.ctx.arriving(), 'Loading', 'all of it is on the device, and the screens hold what they read before: "nothing here" would be said of the old rows');
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), '');
  assert.deepStrictEqual(p.drawn, [['', 2]], 'drawn once, with the rows of the last page in hand');
});
test('the first copy ends at the top of the table as it stood when it began: a tracker that saves an event every few seconds does not hold it open', async () => {
  const p = copyPage({ info: { tableMax: 900, lastRev: 0 } });
  assert.strictEqual(p.ctx.arriving(), 'Loading');
  Object.assign(p.info, { tableMax: 950, lastRev: 900 });
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), '');
  Object.assign(p.info, { tableMax: 990 });
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), '', 'and what is saved afterwards does not open it again');
});
test('the first copy of an empty table ends with the first whole sync, and a person who has had one is never told it again', async () => {
  const p = copyPage();
  assert.strictEqual(p.ctx.arriving(), 'Loading');
  await p.pass(3000);
  assert.strictEqual(p.ctx.arriving(), 'Loading', 'a server that has said nothing yet');
  p.info.lastSyncAt = 1;
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), '');
  const back = copyPage({ info: { tableMax: 9000, lastRev: 100, lastSyncAt: 5 } });
  assert.strictEqual(back.ctx.arriving(), '', 'a morning\'s catching up of a device that was here before');
  assert.strictEqual(back.ctx.arriving(null, 'gpsevents'), '');
});
test('a store that cannot be read is not waited for: it is empty, as it was, once the copy is here', async () => {
  const p = copyPage({ info: { tableMax: 900 } });
  p.broken = 'jobcards';
  await p.ctx.load(['jobcards', 'buses']);
  assert.strictEqual(p.ctx.arriving(), 'Loading');
  p.info.lastRev = 900;
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), '');
  assert.deepStrictEqual(p.drawn, [['', 0]]);
});
test('a device that cannot fetch its first copy says that it needs a connection, in both languages, and goes on when it has one', async () => {
  const p = copyPage({ info: { status: 'offline' } });
  assert.strictEqual(p.ctx.arriving(), 'Needs a connection');
  p.win.W.setLang('hi');
  assert.strictEqual(p.ctx.arriving(), 'इंटरनेट चाहिए');
  p.info.status = 'nosession';
  assert.strictEqual(p.ctx.arriving(), 'इंटरनेट चाहिए', 'signed in with the PIN the device kept, and no session with the server');
  Object.assign(p.info, { status: 'syncing', tableMax: 900 });
  assert.strictEqual(p.ctx.arriving(), 'लोड हो रहा है');
  p.info.lastRev = 900;
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), '');
});
test('an open sheet that asked with its own redraw is drawn once when the copy is here, however often it asked, and one that throws holds nobody up', async () => {
  const p = copyPage({ info: { tableMax: 900 } }), done = [];
  const mine = () => { done.push('mine:' + p.ctx.arriving(mine)); }, broken = () => { done.push('broken'); throw new Error('this sheet cannot be drawn'); };
  assert.strictEqual(p.ctx.arriving(broken), 'Loading');
  assert.strictEqual(p.ctx.arriving(mine), 'Loading');
  assert.strictEqual(p.ctx.arriving(mine), 'Loading');
  await p.pass(800);
  assert.deepStrictEqual(done, []);
  p.info.lastRev = 900;
  await p.pass(5000);
  assert.deepStrictEqual(done, ['broken', 'mine:']);
  assert.strictEqual(p.drawn.length, 1);
});
test('the GPS events come last and have an end of their own: nothing else waits for them', async () => {
  const p = copyPage({ info: { tableMax: 900 } }), done = [];
  assert.strictEqual(p.ctx.arriving(() => done.push('gps'), 'gpsevents'), 'Loading');
  assert.strictEqual(p.ctx.arriving(() => done.push('rest')), 'Loading');
  p.info.lastRev = 900;
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), '', 'the rest is here');
  assert.strictEqual(p.ctx.arriving(null, 'gpsevents'), 'Loading', 'they are not');
  assert.deepStrictEqual(done, ['rest']);
  p.info.lastRevDeferred = 900;
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(null, 'gpsevents'), '');
  assert.deepStrictEqual(done, ['rest', 'gps']);
});
test('signing out, or somebody else signing in, throws the watch away: no sheet of the person before is drawn for the next', async () => {
  const p = copyPage({ info: { tableMax: 900 } }), done = [];
  p.ctx.arriving(() => done.push('of the first'));
  p.win.S.user = null;
  assert.strictEqual(p.ctx.arriving(), '', 'nobody is signed in');
  p.info.lastRev = 900;
  await p.pass(800);
  assert.deepStrictEqual([done, p.drawn], [[], []]);
  /* the next person's copy is their own: it begins at nothing, and has its own top */
  Object.assign(p.info, { lastRev: 0, tableMax: 1200 });
  p.win.S.user = { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' };
  assert.strictEqual(p.ctx.arriving(() => done.push('of the second')), 'Loading');
  p.info.lastRev = 900;
  await p.pass(800);
  assert.strictEqual(p.ctx.arriving(), 'Loading');
  /* a third at once, with no moment between them */
  p.win.S.user = { id: 'u-store', name: 'Test Store', role: 'store' };
  assert.strictEqual(p.ctx.arriving(() => done.push('of the third')), 'Loading');
  await p.pass(400);                                // the watch of the second looks once more, and finds that it is over
  p.info.tableMax = 1300;
  assert.strictEqual(p.ctx.arriving(), 'Loading');
  p.info.lastRev = 1200;
  await p.pass(800);
  assert.deepStrictEqual(done, ['of the third']);
  assert.strictEqual(p.ctx.arriving(), '', 'it ends where it was to end when it began');
});
test('the next person signs in while the last read of the copy before is out: nothing of the person before is drawn', async () => {
  const p = copyPage({ info: { tableMax: 900 } }), done = [], held = [];
  p.win.S.cache.jobcards = [];
  p.ctx.arriving(() => done.push('of the first'));
  p.win.DB.all = () => new Promise((answer) => held.push(answer));
  p.put('jobcards', []);
  p.info.lastRev = 900;
  await p.pass(800);
  assert.strictEqual(held.length, 1, 'the read is out');
  p.win.S.user = { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' };
  Object.assign(p.info, { lastRev: 0, tableMax: 1200 });
  assert.strictEqual(p.ctx.arriving(), 'Loading');
  held[0]([]);
  await p.pass(0);
  assert.deepStrictEqual([done, p.drawn, p.ctx.arriving()], [[], [], 'Loading']);
});
test('a sync that cannot be asked holds no screen at "Loading"', () => {
  const p = copyPage();
  p.win.Sync.info = () => { throw new Error('no copy is open'); };
  assert.strictEqual(p.ctx.arriving(), '');
  p.win.Sync = undefined;
  assert.strictEqual(p.ctx.arriving(), '');
});
test('somebody typing in a search box when the copy is here types on: a screen is drawn at once, for Session would wait until they leave the box, and the cursor is put back', async () => {
  for (const [what, onScreen, inSheet] of [['the box of the screen', true, false], ['of a sheet on a phone', false, true], ['of a sheet at the desk', true, true]]) {
    const p = copyPage({ info: { tableMax: 900 } }), did = [];
    const drawn = { focus: (o) => did.push('focus ' + JSON.stringify(o)), setSelectionRange: (from, to) => did.push('cursor ' + from + '-' + to) };
    const holds = (name) => ({ querySelector: (s) => { did.push(name + ' ' + s); return drawn; } }), sheet = holds('sheet');
    p.win.document = Object.assign(holds('page'), {
      activeElement: { id: 'x-q', selectionStart: 1, selectionEnd: 3, classList: { contains: (c) => c === 'k-search-in' }, closest: (s) => (s === '#screen' && onScreen ? {} : s === '[data-sheet]' && inSheet ? sheet : null) },
      getElementById: (id) => { did.push('draw ' + id); return null; }           // the frame is not there: nothing to draw into
    });
    p.ctx.arriving(() => did.push('its own redraw'));
    p.info.lastRev = 900;
    await p.pass(800);
    assert.deepStrictEqual(did.filter((x, i) => x !== did[i - 1]), ['its own redraw'].concat(onScreen ? ['draw app'] : [], [(inSheet ? 'sheet' : 'page') + ' #x-q', 'focus {"preventScroll":true}', 'cursor 1-3']), what);
    assert.strictEqual(p.drawn.length, onScreen ? 0 : 1, what + ': the screen is ' + (onScreen ? 'left to Session' : 'not drawn'));
  }
});

/* A sheet that is drawn once, as most are: it asks ctx.arriving() while it is being made and hands App its words. */
function sheetPage(o) {
  const p = copyPage(o), line = {}, shown = [];
  p.win.Kit.sheet.open = (spec) => {
    const h = { spec, el: { isConnected: true, addEventListener() {}, querySelector: (s) => (s === '.fl-backrow' ? null : (line[s] = line[s] || {})) }, close() {}, update: (b) => { shown.push(b); }, said: spec.body,
      renew: (b) => { if (b !== h.said) { h.said = b; shown.push(b); } } };
    return h;
  };
  return Object.assign(p, { shown, line: (n) => (line['.k-sheet-' + n] || {}).innerHTML });
}
test('a sheet that says something is still arriving is made again by App when it is here: title, line and body, on the page and in what the desk draws it from', async () => {
  const p = sheetPage({ info: { tableMax: 900 } }), wired = [];
  p.win.App.defineSheet('bills', (args, ctx) => {
    const coming = ctx.arriving(), n = ctx.rows('jobcards').length;
    return { title: coming ? 'Bills' : 'Bills & papers ' + args.of, sub: coming || undefined, body: coming ? 'skeleton' : n + ' rows', onOpen: () => { wired.push('open'); } };
  });
  await p.ctx.load(['jobcards']);
  const h = p.win.App.sheet('bills', { of: 'x' });
  assert.deepStrictEqual([h.spec.title, h.spec.sub, h.spec.body], ['Bills', 'Loading', 'skeleton']);
  p.put('jobcards', [{ id: 'j1' }]);
  p.info.lastRev = 900;
  await p.pass(800);
  assert.deepStrictEqual(p.shown, ['1 rows']);
  assert.deepStrictEqual([p.line('title'), p.line('sub')], ['Bills &amp; papers x', ''], 'the line under the title said "Loading"');
  assert.deepStrictEqual([h.spec.title, h.spec.sub, h.spec.body], ['Bills & papers x', undefined, '1 rows'], 'the desk draws a sheet again from its spec when the one above it closes');
  assert.deepStrictEqual(wired, ['open'], 'its taps are wired once');
  await p.pass(5000);
  assert.strictEqual(p.shown.length, 1);
});
test('a sheet whose own record had not come had nothing to wire: it is wired when it is made again, unless it has been closed', async () => {
  for (const open of [true, false]) {
    const p = sheetPage({ info: { tableMax: 900 } }), wired = [];
    p.win.App.defineSheet('card', (args, ctx) => (ctx.arriving() ? { title: 'Loading', body: 'skeleton' } : { title: 'The card', body: 'the card', onOpen: (h) => { wired.push(h); } }));
    const h = p.win.App.sheet('card', { id: 'j1' });
    h.el.isConnected = open;
    p.info.lastRev = 900;
    await p.pass(800);
    assert.deepStrictEqual(p.shown, ['the card']);
    assert.strictEqual(wired.length, open ? 1 : 0, open ? 'it cannot be tapped' : 'a sheet that is not on the page is wired');
    assert.strictEqual(typeof h.spec.onOpen, 'function', 'on the desk it is wired when it is shown again');
  }
});
test('a sheet that has its own redraw, or that did not ask, is not made again by App', async () => {
  const p = sheetPage({ info: { tableMax: 900 } });
  let made = 0, own = 0;
  const again = () => { own++; };
  p.win.App.defineSheet('own', (args, ctx) => { made++; ctx.arriving(again); return { title: 'T', body: 'b' }; });
  p.win.App.defineSheet('plain', () => { made++; return { title: 'T', body: 'b' }; });
  p.win.App.sheet('own');
  p.win.App.sheet('plain');
  p.info.lastRev = 900;
  await p.pass(800);
  assert.deepStrictEqual([made, own, p.shown], [2, 1, []]);
});

/* ------------------------------------------------------------------ Profile */

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
const Caps = require(path.join(ROOT, 'v2', 'caps.js'));

function loadProfile() {
  const defs = {};
  global.App = { defineSheet(n, fn, c) { defs[n] = { fn, controls: c }; } };
  delete require.cache[require.resolve(path.join(NEXT, 'screens', 'profile.js'))];
  const P = require(path.join(NEXT, 'screens', 'profile.js'));
  return { P, defs };
}
function ctxFor(role, rows, over) {
  const NOW = new Date(2026, 11, 7, 12, 0).getTime();
  return Object.assign({
    user: { id: 'u-1', name: 'Vajid Khan', role },
    role, can: (c) => Caps.can(role, c), now: () => NOW,
    rows: (s) => (rows && rows[s]) || [], load: () => Promise.resolve(), write: () => Promise.resolve(),
    open() {}, go() {}, redraw() {}, desk: false
  }, over || {});
}
const at = (h, m) => new Date(2026, 11, 7, h, m).getTime();

test('profile.js defines the sheets profile, pfCheck, pfRefused and declares a control for each owner extra', () => {
  const { defs } = loadProfile();
  assert.ok(defs.profile && defs.pfCheck && defs.pfRefused);
  ['viewAdoption', 'garageSetup', 'manageStaff'].forEach((cap) => {
    assert.ok(defs.profile.controls[cap], cap + ' has no control');
    assert.strictEqual(defs.profile.controls[cap].where, 'sheet:profile');
    assert.ok(Caps.PERMS[cap], cap + ' is not a capability');
  });
});
test('each owner extra is drawn only to a role that holds its cap', () => {
  const { defs } = loadProfile();
  const body = (role) => defs.profile.fn(undefined, ctxFor(role)).body;
  const has = (b, id) => b.indexOf('data-control="' + id + '"') >= 0;
  const owner = body('owner'), sup = body('supervisor'), mech = body('mechanic');
  assert.ok(has(owner, 'profile-adoption') && has(owner, 'profile-setup') && has(owner, 'profile-staff'), 'owner');
  assert.ok(!has(sup, 'profile-adoption') && has(sup, 'profile-setup') && has(sup, 'profile-staff'), 'supervisor: adoption is the owner\'s alone');
  assert.ok(!has(mech, 'profile-adoption') && !has(mech, 'profile-setup') && !has(mech, 'profile-staff'), 'mechanic');
  [owner, sup, mech].forEach((b) => assert.ok(has(b, 'profile-signout') && has(b, 'profile-checkin'), 'every role can sign out and check in'));
});
test('Change your PIN is there for all eight roles, first of its group, and opens the sheet pfPin', () => {
  const { defs } = loadProfile();
  assert.ok(defs.pfPin, 'the sheet is not defined');
  const roles = ['owner', 'supervisor', 'crewmanager', 'store', 'mechanic', 'driver', 'conductor', 'office'];
  assert.strictEqual(roles.length, new Set(roles).size);
  roles.forEach((role) => {
    const b = defs.profile.fn(undefined, ctxFor(role)).body;
    const row = (b.match(/<button[^>]*data-control="profile-pin"[^>]*>[\s\S]*?<\/button>/) || [''])[0];
    assert.ok(row && /data-act="pfOpen"/.test(row) && /data-args="pfPin"/.test(row) && row.indexOf('Change your PIN') >= 0, role + ': ' + row);
    /* the first row of the group it is in: what stands before it in the group is nothing */
    const group = b.split('<div class="k-group').filter((g) => g.indexOf('data-control="profile-pin"') >= 0)[0];
    assert.strictEqual((group.match(/data-control="[^"]+"/) || [''])[0], 'data-control="profile-pin"', role);
  });
});
test('attendance: nothing today is Check in; an "in" today shows the time and Check out; an "out" newest is Check in again', () => {
  const { defs, P } = loadProfile();
  const mk = (rows) => defs.profile.fn(undefined, ctxFor('mechanic', { attendance: rows })).body;
  assert.ok(mk([]).indexOf('data-act="pfCheckIn"') >= 0);
  const inRow = { id: 'a1', userId: 'u-1', type: 'in', at: at(8, 2) };
  const b = mk([inRow]);
  assert.ok(b.indexOf('Checked in at 08:02') >= 0 && b.indexOf('data-act="pfCheckOut"') >= 0 && b.indexOf('data-act="pfCheckIn"') < 0, 'checked in');
  const b2 = mk([inRow, { id: 'a2', userId: 'u-1', type: 'out', at: at(10, 0) }]);
  assert.ok(b2.indexOf('data-act="pfCheckIn"') >= 0 && b2.indexOf('Checked in at') < 0, 'checked out');
  const other = mk([{ id: 'a3', userId: 'someone-else', type: 'in', at: at(8, 2) }]);
  assert.ok(other.indexOf('data-act="pfCheckIn"') >= 0, 'another person\'s check-in is not mine');
  const yest = mk([{ id: 'a4', userId: 'u-1', type: 'in', at: at(8, 2) - 86400000 }]);
  assert.ok(yest.indexOf('data-act="pfCheckIn"') >= 0, 'yesterday\'s check-in does not count as today');
  assert.strictEqual(P.state([inRow], 'u-1', at(12, 0)).checkedIn, true);
});
test('"Not sent" is drawn only when something is waiting or refused', () => {
  const { defs } = loadProfile();
  const body = () => defs.profile.fn(undefined, ctxFor('store')).body;
  global.Sync = { info: () => ({ pending: 0 }), refused: () => [] };
  try {
    assert.ok(body().indexOf('Not sent') < 0);
    global.Sync = { info: () => ({ pending: 3 }), refused: () => [] };
    assert.ok(body().indexOf('3 waiting to send') >= 0);
    global.Sync = { info: () => ({ pending: 0 }), refused: () => [{ key: 'jobcards|j1', store: 'jobcards', id: 'j1', reason: 'x' }] };
    const b = body();
    assert.ok(b.indexOf('1 not accepted by the server') >= 0 && b.indexOf('data-act="pfRefusedOpen"') >= 0);
  } finally { delete global.Sync; }
});
/* Insurance spec 2.6, last table row, as the list stands since a refused change has a page of its own (small rules UI
   6.4): what was refused of a bus's policy is one row, read through InsureWords.refusals, and its step says the whole
   sentence, opens the policy for whoever holds `insurance`, and lets go of every key of that bus. The same in Chrome:
   test_next_refused.js K4. */
global.Insure = require(path.join(ROOT, 'v2', 'insure.js'));
global.ClaimRules = require(path.join(ROOT, 'v2', 'claimrules.js'));
global.InsureWords = require(path.join(NEXT, 'insurewords.js'));
const REF_BUSES = [
  { id: 'b1', regNo: 'RJ00 XX 0001', docs: [{ type: 'Insurance', number: 'TEST-0001', expiry: Date.UTC(2027, 0, 1) }] },
  { id: 'b2', regNo: 'RJ00 XX 0002', docs: [] },
  { id: 'b3', regNo: 'RJ00 XX 0003', docs: [] }
];
const ref = (key, reason) => ({ key, store: key.split('|')[0], id: key.split('|')[1], reason: reason || 'stale-unresolved', by: 'u-1' });
const REFUSED = [ref('buses|b1'), ref('policies|po-b1-2027-01-01'), ref('policies|off-b2', 'invalid: reason missing'),
  ref('meta|garage'), ref('jobcards|j1'), ref('jobcards|j2', 'invalid: no bus'), ref('buses|b3')];
/* each drawn row, in order: its title, its sub, and the key it is known by */
function refusedRows(body) {
  return body.split('data-act="pfFix"').slice(1).map((r) => ({
    id: ((/^ data-args="([^"]*)"/.exec(r) || [])[1] || ''),
    title: ((/k-row-title">([^<]*)</.exec(r) || [])[1] || ''),
    sub: ((/k-row-sub">([^<]*)</.exec(r) || [])[1] || '')
  }));
}
test('Profile, refused (insurance 2.6): a policy refusal is one row for the bus, "<reg>\'s policy" and "Somebody else changed it first"; every other row keeps the record and the reason in words', () => {
  const { defs } = loadProfile();
  global.Sync = { info: () => ({ pending: 0 }), refused: () => REFUSED };
  const STALE = 'Someone else changed this record first, and your change could not be put on top. Open it, look, and save again.';
  const want = [
    { id: 'buses|b1', title: 'RJ00 XX 0001&#39;s policy', sub: 'Somebody else changed it first' },
    { id: 'policies|off-b2', title: 'RJ00 XX 0002&#39;s policy', sub: 'invalid: reason missing' },
    { id: 'meta|garage', title: 'An insurer choice', sub: 'Somebody else changed it first' },
    { id: 'jobcards|j1', title: 'Job card', sub: STALE },
    { id: 'jobcards|j2', title: 'Job card', sub: 'invalid: no bus' },
    { id: 'buses|b3', title: 'Bus', sub: STALE }
  ];
  try {
    ['office', 'store'].forEach((role) => {
      const body = defs.pfRefused.fn(undefined, ctxFor(role, { buses: REF_BUSES })).body;
      assert.deepStrictEqual(refusedRows(body), want, role + ': b3 has no policy and none refused, so it keeps Profile\'s own wording');
    });
  } finally { delete global.Sync; }
});
/* the async Profile checks swap global Kit / App / Sync: they run one after another, never interleaved */
let profileChain = Promise.resolve();
const serial = (fn) => () => (profileChain = profileChain.then(fn, fn));
const tick = async () => { for (let n = 0; n < 4; n++) await new Promise((r) => setTimeout(r, 0)); };
/* the list open for `role`, and the row `id` pressed: the step's words and buttons, and what is done from it */
async function refusedStep(role, refused, id, over) {
  const { defs } = loadProfile(), realKit = global.Kit, acts = {};
  const x = { calls: [], toasts: [], step: null, list: refused.slice(), body: '', press: async (act, args) => { acts[act]({ args }); await tick(); } };
  const off = (k) => { x.list = x.list.filter((r) => r.key !== k); };
  global.Sync = Object.assign({ info: () => ({ pending: 0 }), refused: () => x.list.slice(),
    retry: (k) => { x.calls.push('retry:' + k); off(k); return true; }, discard: (k) => { x.calls.push('discard:' + k); off(k); return Promise.resolve(true); } }, over || {});
  global.Kit = Object.assign(Object.create(realKit), { on: (el, act, fn) => { acts[act] = fn; }, dialog: () => Promise.resolve(true), toast: (w) => x.toasts.push(w) });
  global.App = { sheet: (name, args) => x.calls.push('sheet:' + name + ':' + JSON.stringify(args)) };
  global.NextStep = { open: (h, s) => { let up = true; x.step = s; return { on: () => up, end() { up = false; x.step = null; s.onBack(); } }; } };
  x.done = () => { global.Kit = realKit; delete global.Sync; delete global.NextStep; };
  const spec = defs.pfRefused.fn(undefined, ctxFor(role, { buses: REF_BUSES }));
  spec.onOpen({ el: {}, update(b) { x.body = b; }, close() { x.calls.push('close'); } });
  await tick();
  await x.press('pfFix', id);
  x.has = (act) => x.step.footer.indexOf('data-act="' + act + '"') >= 0;
  return x;
}
test('Profile, refused (insurance 2.6): the step says the whole sentence, opens the policy only for who holds insurance, offers no Send again when somebody else was first, and drops every key of the bus', serial(async () => {
  let x = await refusedStep('office', REFUSED, 'buses|b1');
  try {
    assert.ok(x.step.body.indexOf('RJ00 XX 0001&#39;s policy') >= 0 && x.step.body.indexOf('Not saved: somebody else changed RJ00 XX 0001&#39;s policy first.') >= 0, x.step.body);
    assert.ok(x.step.body.indexOf('It opens with your change in it') < 0, 'the office\'s copy was replaced: nothing of theirs is in it');
    assert.deepStrictEqual(['pfOpenIt', 'pfAgain', 'pfDropMine'].map(x.has), [true, false, true]);
    await x.press('pfDropMine');
    assert.deepStrictEqual(x.calls, ['discard:buses|b1', 'discard:policies|po-b1-2027-01-01']);
    assert.ok(!x.step && refusedRows(x.body).every((r) => r.id !== 'buses|b1'), 'the list has it still');
  } finally { x.done(); }
  x = await refusedStep('owner', REFUSED, 'buses|b1');
  try {
    assert.ok(x.step.body.indexOf('This device still shows what you entered.') >= 0, x.step.body);
    await x.press('pfOpenIt');
    await new Promise((r) => setTimeout(r, 330));
    assert.deepStrictEqual(x.calls, ['close', 'sheet:policy:{"busId":"b1"}']);
  } finally { x.done(); }
  x = await refusedStep('store', REFUSED, 'policies|off-b2');
  try { assert.deepStrictEqual(['pfOpenIt', 'pfAgain', 'pfDropMine'].map(x.has), [false, true, true], 'a role without insurance is offered no policy to open'); } finally { x.done(); }
  x = await refusedStep('owner', REFUSED, 'meta|garage');
  try { assert.deepStrictEqual(['pfOpenIt', 'pfAgain', 'pfDropMine'].map(x.has), [false, false, true]); } finally { x.done(); }
}));
test('Profile, refused (insurance 2.6): Send again on a bus with two refused keys sends each, and the row goes; a drop that fails says so', serial(async () => {
  const two = [ref('buses|b1', 'invalid: premium too long'), ref('policies|po-b1-2027-01-01', 'invalid: premium too long')];
  let x = await refusedStep('office', two, 'buses|b1');
  try {
    assert.ok(x.step.body.indexOf('It opens with your change in it') >= 0, x.step.body);
    await x.press('pfAgain');
    assert.deepStrictEqual(x.calls, ['retry:buses|b1', 'retry:policies|po-b1-2027-01-01'], 'each key is sent again');
    assert.deepStrictEqual(x.toasts, ['Sent again']);
    assert.strictEqual(refusedRows(x.body).length, 0, 'the row is still drawn after both keys were taken');
  } finally { x.done(); }
  if (!global.W.all().shNotSaved) freshApp();          // app.js registers the shared sheet words
  x = await refusedStep('office', two.slice(0, 1), 'buses|b1', { discard: () => Promise.reject(new Error('the device could not be written')) });
  try {
    await x.press('pfDropMine');
    assert.deepStrictEqual(x.toasts, ['Not saved. Try again.'], 'a drop that failed was not said');
  } finally { x.done(); }
}));
test('the sign-out question is asked in ui.md 7.2\'s order: work waiting, then records removed, then the plain one', () => {
  const { P } = loadProfile();
  assert.deepStrictEqual(P.signOutMessage({ pending: 2, role: 'store', removeRoles: ['store'] }), { id: 'pfSignOutWaiting', args: [2] });
  assert.deepStrictEqual(P.signOutMessage({ pending: 0, role: 'store', removeRoles: ['store'] }), { id: 'pfSignOutRemoved' });
  assert.deepStrictEqual(P.signOutMessage({ pending: 0, role: 'owner', removeRoles: ['store'] }), { id: 'pfSignOutPlain' });
});
test('the attendance record is v2\'s, field for field: late by the cutoff, flagged without a position or outside the radius', () => {
  const { P } = loadProfile();
  const base = { id: 'a-1', userId: 'u-1', kind: 'in', selfie: 'data:x', at: at(9, 30) };
  const garage = { key: 'garage', locSet: true, lat: 26.9, lng: 75.8, radiusM: 200, lateCutoff: '09:00' };
  const near = P.record(Object.assign({}, base, { garage, pos: { coords: { latitude: 26.9, longitude: 75.8 } } }));
  assert.deepStrictEqual(Object.keys(near).sort(), ['at', 'dist', 'flagged', 'id', 'lat', 'late', 'lng', 'selfie', 'type', 'userId']);
  assert.strictEqual(near.late, true);
  assert.strictEqual(near.flagged, false);
  assert.strictEqual(near.dist, 0);
  const far = P.record(Object.assign({}, base, { garage, pos: { coords: { latitude: 26.95, longitude: 75.8 } } }));
  assert.strictEqual(far.flagged, true);
  const none = P.record(Object.assign({}, base, { garage, pos: null }));
  assert.ok(none.flagged && none.lat === null && none.dist === null);
  const out = P.record(Object.assign({}, base, { kind: 'out', garage, pos: null }));
  assert.strictEqual(out.late, false, 'a check-out is never late');
  const placeholder = P.record(Object.assign({}, base, { garage: { locSet: false, lat: 1, lng: 1, radiusM: 1 }, pos: { coords: { latitude: 26.9, longitude: 75.8 } } }));
  assert.strictEqual(placeholder.dist, null, 'a distance off a placeholder garage point is not a number');
});
test('every word profile.js and app.js register has English and Hindi', () => {
  const miss = Object.keys(global.W.all()).filter((id) => /^(pf|fr)[A-Z]/.test(id)).filter((id) => !global.W.all()[id].en || !global.W.all()[id].hi);
  assert.deepStrictEqual(miss, []);
  assert.ok(Object.keys(global.W.all()).filter((id) => /^pf[A-Z]/.test(id)).length > 20);
});

/* ------------------------------------------------------------------ a change the server did not accept */

/* The real words, icons, kit, session and Profile in one window, as the page has them. A refusal arrives as v2/sync.js
   hands one over: on Sync.refused()'s list, newest first, and then the callback Session gave Sync.start. What is held here
   is what is said, about which record, and to whom: Kit.note writes down what it is asked to put up. How the note sits on
   the page is test_next_refused.js's, in a browser. */
const GATE_WHY = 'only a check waiting for the office can be approved or held';
const DECIDED_OLD = 'this check changed after you decided: look at it again, then decide';
const SENT_AGAIN = 'this check was sent again after you opened it: look at it again, then decide';
const FLEET = {
  buses: { b1: { id: 'b1', regNo: 'XX00 RR 0001' }, b2: { id: 'b2', regNo: 'XX00 RR 0002' }, b9: { id: 'b9', regNo: 'XX00 RR 0009', _deleted: true } },
  drivers: { c1: { id: 'c1', name: 'Test Driver' } }, parts: { p1: { id: 'p1', name: 'Brake pad' } }, vendors: { v1: { id: 'v1', name: 'Test Traders' } },
  gatechecks: { g1: { id: 'g1', busId: 'b1', regNo: 'XX00 RR 0001' }, g2: { id: 'g2', busId: 'b2', regNo: 'XX00 RR 0002' } },
  jobcards: { j1: { id: 'j1', busId: 'b1', problem: 'Brakes make a noise' } }
};
async function refusalPage(o) {
  o = o || {};
  const rows = Object.assign({}, FLEET, o.rows || {}), list = [], defs = {}, notes = [], opened = [], kept = {};
  let wired = null, at = 1000;
  const win = {
    addEventListener() {}, setTimeout, clearTimeout, console, location: { reload() {} },
    localStorage: { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); } },
    DB: { _rawGet: (s, id) => (o.read ? o.read(s, id, rows) : Promise.resolve((rows[s] || {})[id] || null)) },
    Sync: { start: (opts) => { wired = opts; }, refused: () => list.slice().sort((a, b) => b.at - a.at), info: () => ({ pending: 0 }), logout() {}, setActor() {}, setActorHere() {}, leave() {},
      retry: (k) => off(k), discard: (k) => Promise.resolve(off(k)) },
    App: { defineSheet(n, fn) { defs[n] = fn; }, sheet(n, a, el) { opened.push([n, el]); return { el: {} }; } }
  };
  const off = (k) => { const i = list.findIndex((r) => r.key === k); if (i >= 0) list.splice(i, 1); return i >= 0; };
  win.window = win;
  vm.createContext(win);
  ['words.js', 'icons.js', 'kit.js', 'session.js', 'screens/profile.js'].forEach((f) => vm.runInContext(read(path.join(NEXT, f)), win));
  /* a step stands in the sheet's own element (sheets/step.js, drawn in test_next_refused.js): here only that it is open,
     and the way back */
  win.NextStep = { open: (h, step) => { let up = true; return { on: () => up, end() { up = false; step.onBack(); } }; } };
  win.Kit.note = (spec) => {
    const n = { spec, el: { note: notes.length }, up: true, close() { if (n.up) { n.up = false; if (spec.onGone) spec.onGone(); } } };
    notes.forEach((x) => { x.up = false; });       // the kit has one note: the next takes its place, and that is not "gone"
    notes.push(n);
    return n;
  };
  win.Kit.toast = () => {};
  win.W.setLang(o.lang || 'en');
  if (o.user !== null) await win.Session.enter({ id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' });
  else win.Sync.start({});
  const settle = () => new Promise((r) => setTimeout(r, 5));
  const page = {
    win, list, notes, opened, defs, settle, sync: () => wired, clock: (to) => { at = to; },
    /* the server's answer to one push (or one page of a pull): every record it did not take, then the one call */
    refuse(recs, reasons) {
      recs.forEach((r) => { off(r[0] + '|' + r[1]); list.unshift({ key: r[0] + '|' + r[1], store: r[0], id: r[1], reason: r[2], status: 403, at: ++at, by: 'u-sup' }); });
      const all = reasons || recs.map((r) => r[2]);
      wired.onRefused(all.length, all);
      return settle();
    },
    up: () => notes.filter((n) => n.up)[0] || null,
    says() { const n = page.up(); return n ? [n.spec.title].concat(Array.from(n.spec.lines)) : null; },
    /* the Not sent list, open: the element it is on, and what it shows, row by row as [name, reason] */
    openList() {
      const taps = [], el = { addEventListener: (t, fn) => { taps.push(fn); }, contains: () => true, querySelector: () => null };
      const spec = defs.pfRefused(undefined, { can: () => true });
      let body = spec.body;
      const h = { el, update: (b) => { body = b; }, close: () => { if (spec.onClose) spec.onClose(); } };
      if (spec.onOpen) spec.onOpen(h);
      const text = (s) => s.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      return {
        close: h.close, html: () => body,
        rows: () => body.split(/class="k-row(?: k-row-tap)?"/).slice(1).map((r) => [(/k-row-title">([\s\S]*?)<\/span>/.exec(r) || [])[1], (/k-row-sub">([\s\S]*?)<\/span>/.exec(r) || [])[1]].map((x) => text(String(x)))),
        tap(act, args) {
          const b = { getAttribute: (n) => ({ 'data-act': act, 'data-args': args }[n] === undefined ? null : { 'data-act': act, 'data-args': args }[n]), closest: () => b, parentElement: null };
          taps.forEach((fn) => fn({ target: b }));
          return settle();
        }
      };
    }
  };
  return page;
}
const WHERE = { en: 'It is in Profile, under Not sent.', hi: 'यह प्रोफ़ाइल में "भेजा नहीं गया" के नीचे है।' };

test('a refusal is said the moment it happens: the record in words, the server\'s own reason and where it is kept, in both languages', async () => {
  const en = await refusalPage();
  await en.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.ok(en.up(), 'the server did not take the change, and nothing was said');
  assert.deepStrictEqual(en.says(), ['The server did not take a change', 'Gate check: XX00 RR 0001', GATE_WHY, WHERE.en]);
  const hi = await refusalPage({ lang: 'hi' });
  await hi.refuse([['jobcards', 'j1', 'you are not on this job']]);
  assert.deepStrictEqual(hi.says(), ['सर्वर ने एक बदलाव नहीं लिया', 'जॉब कार्ड: XX00 RR 0001 · Brakes make a noise', 'you are not on this job', WHERE.hi]);
});
test('a tap on it opens the Not sent list from where the note is, and the list, once open by any road, takes the note down', async () => {
  const p = await refusalPage();
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.ok(p.up(), 'nothing was said');
  p.up().spec.onTap(p.up().el);
  assert.deepStrictEqual(p.opened, [['pfRefused', p.up().el]]);
  assert.ok(p.up(), 'the note is gone although no list opened: "Discard this?" was asked first, say, and answered Keep editing');
  const list = p.openList();
  await p.settle();
  assert.strictEqual(p.up(), null, 'the list shows it, and the note is still up');
  /* the list is on the screen: what comes now is a row of it, with no note over the rows */
  await p.refuse([['gatechecks', 'g2', GATE_WHY]]);
  assert.deepStrictEqual(list.rows().map((r) => r[0]), ['Gate check: XX00 RR 0002', 'Gate check: XX00 RR 0001'], 'the open list does not show it');
  assert.strictEqual(p.up(), null, 'the list shows it, and a note over it says it once more');
  /* a row's step stands in the list's place: said, with nothing to open a second time */
  await list.tap('pfFix', 'gatechecks|g2');
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.ok(p.up(), 'a step stands in the list\'s place, a refusal came, and nothing says so');
  p.up().spec.onTap(p.up().el);
  assert.strictEqual(p.opened.length, 1);
  assert.strictEqual(p.up(), null);
  list.close();
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  p.up().spec.onTap(p.up().el);
  assert.strictEqual(p.opened.length, 2, 'the list was closed, and the tap opens nothing');
});

const DAY = new Date(2026, 11, 7, 9, 30).getTime();
/* [store, its row (or null: not on this device), English, Hindi] */
const NAMED = [
  ['jobcards', { busId: 'b1', problem: 'Brakes  make a\nnoise' }, 'Job card: XX00 RR 0001 · Brakes make a noise', 'जॉब कार्ड: XX00 RR 0001 · Brakes make a noise'],
  ['buses', { regNo: 'XX00 RR 0007' }, 'Bus: XX00 RR 0007', 'बस: XX00 RR 0007'],
  ['drivers', { name: 'Test Conductor' }, 'Crew: Test Conductor', 'स्टाफ़: Test Conductor'],
  ['users', { name: 'Test Mechanic' }, 'Staff login: Test Mechanic', 'स्टाफ़ का लॉगिन: Test Mechanic'],
  ['parts', { name: 'Air filter' }, 'Part: Air filter', 'पार्ट: Air filter'],
  ['fuel', { busId: 'b1', at: DAY }, 'Fuel fill: XX00 RR 0001 · 7 Dec', 'डीज़ल भराई: XX00 RR 0001 · 7 दिस॰'],
  ['def', { busId: 'b2', loggedAt: DAY }, 'Fuel fill: XX00 RR 0002 · 7 Dec', 'डीज़ल भराई: XX00 RR 0002 · 7 दिस॰'],
  ['dutylog', { crewId: 'c1', busId: 'b1' }, 'Duty board: Test Driver · XX00 RR 0001', 'ड्यूटी बोर्ड: Test Driver · XX00 RR 0001'],
  ['nightlist', { date: '2026-12-07' }, 'Duty board: 7 Dec', 'ड्यूटी बोर्ड: 7 दिस॰'],
  ['gatechecks', { busId: 'b2' }, 'Gate check: XX00 RR 0002', 'गेट चेक: XX00 RR 0002'],
  ['gatepasses', { no: 'OJ-12', busId: 'b1' }, 'Gate pass: OJ-12 · XX00 RR 0001', 'गेट पास: OJ-12 · XX00 RR 0001'],
  ['purchases', { vendorId: 'v1', billNo: 'B-77' }, 'Bill: Test Traders · B-77', 'बिल: Test Traders · B-77'],
  ['vendors', { name: 'Other Traders' }, 'Supplier: Other Traders', 'सप्लायर: Other Traders'],
  ['ledger', { partId: 'p1', at: DAY }, 'Stock: Brake pad · 7 Dec', 'स्टॉक: Brake pad · 7 दिस॰'],
  ['audits', { at: DAY }, 'Stock count: 7 Dec', 'स्टॉक की गिनती: 7 दिस॰'],
  ['driverreports', { busId: 'b1', problem: 'Horn is dead' }, 'Report: XX00 RR 0001 · Horn is dead', 'रिपोर्ट: XX00 RR 0001 · Horn is dead'],
  ['incidents', { driverId: 'c1', at: DAY }, 'Incident: Test Driver · 7 Dec', 'घटना: Test Driver · 7 दिस॰'],
  ['crewnotes', { crewId: 'c1', at: DAY }, 'Note: Test Driver · 7 Dec', 'नोट: Test Driver · 7 दिस॰'],
  ['attendance', { userId: 'u-sup', at: DAY }, 'Attendance: 7 Dec', 'हाज़िरी: 7 दिस॰'],
  ['components', { label: 'Test tyre', serial: 'S-9' }, 'Tyres and batteries: Test tyre · S-9', 'टायर और बैटरी: Test tyre · S-9'],
  ['breakdowns', { busId: 'b1', at: DAY }, 'Breakdown: XX00 RR 0001 · 7 Dec', 'ब्रेकडाउन: XX00 RR 0001 · 7 दिस॰'],
  ['claims', { busId: 'b1' }, 'Insurance claim: XX00 RR 0001', 'बीमा क्लेम: XX00 RR 0001'],
  ['routes', { name: 'Test City A - B' }, 'Route: Test City A - B', 'रूट: Test City A - B'],
  ['rbalias', { name: 'Tst Drvr' }, 'redBus name: Tst Drvr', 'redBus नाम: Tst Drvr'],
  ['meta', {}, 'Garage setup', 'गैराज सेटअप'],
  /* a kind nobody gave a word, a bus since deleted, a record the refused change itself deletes, a bus only the record knows */
  ['trips', { busId: 'b1' }, 'Record: XX00 RR 0001', 'रिकॉर्ड: XX00 RR 0001'],
  ['gatechecks', { busId: 'b9' }, 'Gate check: XX00 RR 0009', 'गेट चेक: XX00 RR 0009'],
  ['parts', { name: 'Old filter', _deleted: true }, 'Part: Old filter', 'पार्ट: Old filter'],
  ['gatechecks', { busId: 'gone', regNo: 'XX00 RR 0005' }, 'Gate check: XX00 RR 0005', 'गेट चेक: XX00 RR 0005'],
  /* half known, and not known at all: only then the id */
  ['fuel', { busId: 'gone', at: DAY }, 'Fuel fill: 7 Dec', 'डीज़ल भराई: 7 दिस॰'],
  ['jobcards', {}, 'Job card: x31', 'जॉब कार्ड: x31'],
  ['gatechecks', null, 'Gate check: x32', 'गेट चेक: x32']
];
test('Not sent names every record in words, read from the device by its id, and shows an id only when nothing better is known', async () => {
  for (const lang of ['en', 'hi']) {
    const rows = {};
    NAMED.forEach((n, i) => { if (n[1]) { rows[n[0]] = rows[n[0]] || Object.assign({}, FLEET[n[0]]); rows[n[0]]['x' + (i + 1)] = Object.assign({ id: 'x' + (i + 1) }, n[1]); } });
    const p = await refusalPage({ lang, rows });
    NAMED.forEach((n, i) => p.list.push({ key: n[0] + '|x' + (i + 1), store: n[0], id: 'x' + (i + 1), reason: 'no', status: 403, at: 900 - i, by: 'u-sup' }));
    const list = p.openList();
    await p.settle();
    assert.deepStrictEqual(list.rows().map((r) => r[0]), NAMED.map((n) => n[lang === 'en' ? 2 : 3]));
  }
});
test('a record that cannot be read still says its kind, and the note is still put up', async () => {
  const p = await refusalPage({ read: () => Promise.reject(new Error('no such store')) });
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.deepStrictEqual(p.says(), ['The server did not take a change', 'Gate check: g1', GATE_WHY, WHERE.en]);
});

const STALE = { en: 'Someone else changed this record first, and your change could not be put on top. Open it, look, and save again.',
  hi: 'किसी और ने यही रिकॉर्ड पहले बदल दिया और आपका बदलाव उस पर नहीं लग सका। उसे खोलकर देखें और फिर से सेव करें।' };
const OLD = { en: 'This check changed after you decided. Look at it again, then decide.', hi: 'आपके फ़ैसले के बाद यह जाँच बदल गई है। इसे दोबारा देखें, फिर फ़ैसला करें।' };
const AGAIN = { en: 'This check was sent again after you opened it. Look at it again, then decide.', hi: 'यह जाँच आपके खोलने के बाद फिर से भेजी गई है। इसे दोबारा देखें, फिर फ़ैसला करें।' };
/* the small rules' refusals: the server's sentence, then what each language says */
const SMALL = [
  ['only the owner or a supervisor marks a bill as paid', 'Only the owner or a supervisor marks a bill as paid.', 'बिल चुकाया गया है, यह सिर्फ़ मालिक या सुपरवाइज़र लिखते हैं।'],
  ['a bill cannot be changed after it is entered', 'A bill cannot be changed after it is entered.', 'दर्ज होने के बाद बिल नहीं बदला जा सकता।'],
  ['this report is already being dealt with', 'This report is already being dealt with, so it was not taken back.', 'इस रिपोर्ट पर काम शुरू हो चुका है, इसलिए यह वापस नहीं ली गई।'],
  ['only the owner corrects the odometer of a bus', 'Only the owner corrects the odometer of a bus.', 'बस के मीटर की रीडिंग सिर्फ़ मालिक ठीक करते हैं।'],
  ['the reading of this bus changed after it was opened', 'The reading of this bus changed after you opened it. Drop your change, look at the bus, then correct it again.',
    'आपके खोलने के बाद इस बस की रीडिंग बदल गई। अपना बदलाव हटाइए, बस देखिए, फिर ठीक कीजिए।']
];
test('each of those sentences is one the server says, to the letter', () => {
  const server = read(path.join(__dirname, 'sync_server.py'));
  SMALL.forEach((w) => assert.ok(server.indexOf('"' + w[0] + '"') >= 0, 'sync_server.py never says "' + w[0] + '"'));
});
test('the reasons the app knows are said in the person\'s language, on the note and in the list; one that is a letter off is shown as it came', async () => {
  for (const lang of ['en', 'hi']) {
    const cases = [['stale-unresolved', STALE[lang]], [DECIDED_OLD, OLD[lang]], [SENT_AGAIN, AGAIN[lang]],
      ...SMALL.map((w) => [w[0], w[lang === 'en' ? 1 : 2]]),
      ['stale-unresolved.', 'stale-unresolved.'], [DECIDED_OLD + '.', DECIDED_OLD + '.'], ['This check was sent again', 'This check was sent again'], ['toString', 'toString']];
    for (const [why, words] of cases) {
      const p = await refusalPage({ lang });
      await p.refuse([['gatechecks', 'g1', why]]);
      assert.ok(p.up(), 'nothing was said');
      assert.strictEqual(p.says()[2], words);
      const list = p.openList();
      await p.settle();
      assert.strictEqual(list.rows()[0][1], words);
    }
  }
});
test('two people changing one thing is said as that: the person\'s own value is kept and on its way, and nothing says it is under Not sent', async () => {
  const words = { en: ['Two people changed the same thing', 'What you saved was kept and is on its way.'], hi: ['दो लोगों ने एक ही चीज़ बदली', 'आपका बदलाव रखा गया है और भेजा जा रहा है।'] };
  for (const lang of ['en', 'hi']) {
    for (const why of ['stale-conflict (problem, priority)', 'stale-conflict']) {
      const p = await refusalPage({ lang });
      p.list.push({ key: 'jobcards|j1', store: 'jobcards', id: 'j1', reason: 'you are not on this job', status: 403, at: 1, by: 'u-sup' });     // an old refusal, nothing to do with it
      await p.refuse([], [why]);
      assert.ok(p.up(), 'nothing was said');
      assert.deepStrictEqual(p.says(), words[lang]);
      if (p.up().spec.onTap) p.up().spec.onTap(p.up().el);
      assert.deepStrictEqual(p.opened, [], 'the tap opened a list this change is not on');
    }
  }
  /* only that exact form: anything else is a refusal like the others, and is on the list */
  const p = await refusalPage();
  await p.refuse([['jobcards', 'j1', 'stale-conflicts are not allowed']]);
  assert.deepStrictEqual(p.says(), ['The server did not take a change', 'Job card: XX00 RR 0001 · Brakes make a noise', 'stale-conflicts are not allowed', WHERE.en]);
});
test('several at once are one note about the newest, with the count; one that comes while the note is up is added to it', async () => {
  const p = await refusalPage();
  await p.refuse([['gatechecks', 'g1', GATE_WHY], ['gatechecks', 'g2', GATE_WHY], ['jobcards', 'j1', 'you are not on this job']]);
  assert.strictEqual(p.notes.length, 1, 'one call, ' + p.notes.length + ' notes');
  assert.deepStrictEqual(p.says(), ['The server did not take 3 changes', 'Job card: XX00 RR 0001 · Brakes make a noise, and 2 more', 'you are not on this job', 'They are in Profile, under Not sent.']);
  await p.refuse([['buses', 'b2', 'your role may not change this']]);
  assert.strictEqual(p.says()[0], 'The server did not take 4 changes');
  assert.strictEqual(p.says()[1], 'Bus: XX00 RR 0002, and 3 more');
  /* the same record refused again is the same one change */
  await p.refuse([['buses', 'b2', 'your role may not change this']]);
  assert.strictEqual(p.says()[0], 'The server did not take 4 changes');
  /* once it has gone, the next refusal is counted from one */
  p.up().close();
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.strictEqual(p.says()[0], 'The server did not take a change');
  const hi = await refusalPage({ lang: 'hi' });
  await hi.refuse([['gatechecks', 'g1', GATE_WHY], ['gatechecks', 'g2', GATE_WHY]]);
  assert.deepStrictEqual(hi.says(), ['सर्वर ने 2 बदलाव नहीं लिए', 'गेट चेक: XX00 RR 0002 और 1 अन्य', GATE_WHY, 'ये प्रोफ़ाइल में "भेजा नहीं गया" के नीचे हैं।']);
});
test('refusals one after the other, faster than a record is read, are all in the note', async () => {
  const p = await refusalPage({ read: (s, id, rows) => new Promise((r) => setTimeout(() => r((rows[s] || {})[id] || null), 20)) });
  p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  await p.refuse([['gatechecks', 'g2', GATE_WHY]]);
  /* until the note is up, however slow the machine; then as long again for a second one that must not come */
  for (const end = Date.now() + 5000; !p.notes.length && Date.now() < end;) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 90));
  assert.strictEqual(p.notes.length, 1, p.notes.length + ' notes for two refusals read together');
  assert.deepStrictEqual(p.says().slice(0, 2), ['The server did not take 2 changes', 'Gate check: XX00 RR 0002, and 1 more']);
});
test('a pull that brings both: the refused one is named, and the other is said beside it, not counted with it', async () => {
  const p = await refusalPage();
  await p.refuse([['gatechecks', 'g1', DECIDED_OLD]], ['stale-conflict (problem)', DECIDED_OLD]);
  assert.deepStrictEqual(p.says(), ['The server did not take a change', 'Gate check: XX00 RR 0001', OLD.en, WHERE.en, 'Two people changed the same thing. What you saved was kept and is on its way.']);
  p.up().close();
  await p.refuse([['gatechecks', 'g2', GATE_WHY]]);
  assert.deepStrictEqual(p.says(), ['The server did not take a change', 'Gate check: XX00 RR 0002', GATE_WHY, WHERE.en], 'the one after it says again what two people changed');
});
test('a refusal is said once: not the older ones on the list, not again for the same one, and again only when the server refuses it again', async () => {
  const p = await refusalPage();
  p.list.push({ key: 'jobcards|j1', store: 'jobcards', id: 'j1', reason: 'you are not on this job', status: 403, at: 1, by: 'u-sup' });
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.ok(p.up(), 'nothing was said');
  assert.strictEqual(p.says()[0], 'The server did not take a change', 'a refusal from before was counted as new');
  p.up().close();
  const list = p.openList();
  await p.settle();
  assert.strictEqual(p.notes.length, 1);
  await list.tap('pfFix', 'gatechecks|g1');     // the row is pressed, and its step offers Send again
  await list.tap('pfAgain');
  assert.deepStrictEqual(list.rows().map((r) => r[0]), ['Job card: XX00 RR 0001 · Brakes make a noise'], 'Send again takes it off the list');
  assert.strictEqual(p.up(), null);
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.deepStrictEqual(list.rows().map((r) => r[0]), ['Gate check: XX00 RR 0001', 'Job card: XX00 RR 0001 · Brakes make a noise'], 'the open list does not show it again');
  assert.strictEqual(p.up(), null, 'the open list has it back, and a note over it says it once more');
  await list.tap('pfFix', 'gatechecks|g1');
  await list.tap('pfAgain');
  list.close();
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.ok(p.up(), 'sent again and refused again with the list closed, and nothing was said');
  assert.strictEqual(p.says()[1], 'Gate check: XX00 RR 0001');
  /* the phone's clock set back since: the new one is not the newest on the list, and the one said before is not said for it */
  p.clock(500);
  await p.refuse([['gatechecks', 'g2', GATE_WHY]]);
  assert.strictEqual(p.says()[1], 'Gate check: XX00 RR 0002, and 1 more');
});
test('signed out, a session that ended, a device somebody else took over: the note goes with the person, and one still being read is never put up', async () => {
  const ways = { 'signed out': (p) => p.win.Session.signOut(), 'the session ended': (p) => p.win.Session.expire(),
    'signed out in another tab': (p) => { p.win.Sync.info = () => ({ left: true }); p.sync().onStatus('idle'); } };
  for (const way of Object.keys(ways)) {
    const p = await refusalPage();
    await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
    assert.ok(p.up(), way + ': nothing was said');
    ways[way](p);
    assert.strictEqual(p.up(), null, way + ': the note is left up for the next person');
    /* the answer lands, and the person is gone before the record's name is read */
    const late = await refusalPage();
    late.refuse([['gatechecks', 'g2', GATE_WHY]]);
    ways[way](late);
    await late.settle();
    assert.strictEqual(late.notes.length, 0, way + ': a note for somebody who has gone');
  }
  /* the next person's own refusal is counted from one, with nothing of the last person's in it */
  const p = await refusalPage();
  await p.refuse([['gatechecks', 'g1', DECIDED_OLD]], ['stale-conflict (problem)', DECIDED_OLD]);
  p.win.Session.signOut();
  await p.win.Session.enter({ id: 'u-m1', name: 'Test Mechanic', role: 'mechanic' });
  await p.refuse([['jobcards', 'j1', 'you are not on this job']]);
  assert.deepStrictEqual(p.says(), ['The server did not take a change', 'Job card: XX00 RR 0001 · Brakes make a noise', 'you are not on this job', WHERE.en]);
});
test('a refusal that arrives with nobody signed in is not said', async () => {
  const p = await refusalPage();
  p.win.Session.expire();
  await p.refuse([['gatechecks', 'g1', GATE_WHY]]);
  assert.strictEqual(p.notes.length, 0);
});

/* ------------------------------------------------------------------ the slot seam (S0 of saathi-next-gaps) */

function slotCtx(held) { return { can: (c) => held.indexOf(c) >= 0, role: 'owner' }; }
function slotApp() { const A = freshApp(); A._resetSlots(); return A; }
const titles = (rows) => rows.map((r) => (/k-row-title">([^<]*)</.exec(r) || [])[1]);

test('slot: a row that names no capability is drawn for nobody, and a held-nothing reader sees nothing', () => {
  const A = slotApp();
  A.slot('busTop', [{ title: 'No cap, no row' }, { cap: '', title: 'Empty cap' }, { cap: 'addBus', title: 'Held' }, { cap: 'liveMap', title: 'Not held' }]);
  assert.deepStrictEqual(titles(A.slotRows('busTop', slotCtx(['addBus', 'liveMap']), {})), ['Held', 'Not held']);
  assert.deepStrictEqual(titles(A.slotRows('busTop', slotCtx(['addBus']), {})), ['Held']);
  /* deny by default is the entry's own missing cap, not whatever can() happens to answer: a reader who may do everything
     (can() true for any string, undefined included) still gets no row for an entry that names none */
  assert.deepStrictEqual(titles(A.slotRows('busTop', { can: () => true }, {})), ['Held', 'Not held']);
  assert.deepStrictEqual(A.slotRows('busTop', slotCtx([]), {}), []);
  assert.strictEqual(A.slotGroup('busTop', slotCtx([]), {}), '', 'an empty slot is no group at all');
  assert.deepStrictEqual(A.slotRows('nobody-drew-this', slotCtx(['addBus']), {}), []);
});
test('slot: order sorts ascending whatever the registration order; equal orders keep registration order', () => {
  const A = slotApp();
  A.slot('counterMore', { cap: 'addBus', title: 'C', order: 30 });
  A.slot('counterMore', { cap: 'addBus', title: 'A', order: 10 });
  A.slot('counterMore', { cap: 'addBus', title: 'B2', order: 20 });
  A.slot('counterMore', { cap: 'addBus', title: 'B1', order: 20 });
  A.slot('counterMore', { cap: 'addBus', title: 'Last' });
  assert.deepStrictEqual(titles(A.slotRows('counterMore', slotCtx(['addBus']))), ['A', 'B2', 'B1', 'C', 'Last']);
});
test('slot: title, sub, right and args may be functions of (ctx, rec); a title of null drops the row', () => {
  const A = slotApp();
  A.slot('busTop', [
    { cap: 'addBus', title: (ctx, rec) => (rec.matched ? null : 'Link GPS'), sheet: 'busGps', args: (ctx, rec) => ({ busId: rec.id }), sub: (c, r) => 'for ' + r.id, right: () => '2' },
    { cap: 'addBus', title: () => null, sheet: 'never' }
  ]);
  const unmatched = A.slotRows('busTop', slotCtx(['addBus']), { id: 'b1', matched: false });
  assert.strictEqual(unmatched.length, 1);
  assert.ok(/data-act="slot"/.test(unmatched[0]) && /k-chev/.test(unmatched[0]) && /for b1/.test(unmatched[0]));
  assert.ok(unmatched[0].indexOf(JSON.stringify({ sheet: 'busGps', args: { busId: 'b1' } }).replace(/"/g, '&quot;')) >= 0, unmatched[0]);
  assert.deepStrictEqual(A.slotRows('busTop', slotCtx(['addBus']), { id: 'b1', matched: true }), []);
});
test('slot: no sheet is an information row (no act, no chevron); an icon and a control carry through', () => {
  const A = slotApp();
  A.slot('busTop', { cap: 'liveMap', title: 'Last seen 2 h ago', icon: 'clock', control: 'bus-lastseen' });
  const r = A.slotRows('busTop', slotCtx(['liveMap']))[0];
  assert.ok(!/data-act/.test(r) && !/k-chev/.test(r) && /data-control="bus-lastseen"/.test(r) && /<svg/.test(r), r);
});
test('slot: link:true is the group head\'s link and never a row', () => {
  const A = slotApp();
  A.slot('yardMech', { cap: 'viewScoreboard', title: 'See all', sheet: 'mechBoard', link: true, control: 'yard-mech-all' });
  assert.deepStrictEqual(A.slotRows('yardMech', slotCtx(['viewScoreboard'])), []);
  assert.deepStrictEqual(A.slotLink('yardMech', slotCtx(['viewScoreboard'])), { label: 'See all', act: 'slot', args: { sheet: 'mechBoard', args: undefined }, control: 'yard-mech-all' });
  assert.strictEqual(A.slotLink('yardMech', slotCtx([])), null, 'no cap, no link');
});
test('slot: the + beside a search is drawn only for a reader who has an entry', () => {
  const A = slotApp();
  A.slot('busesTool', { cap: 'addBus', title: 'Add a bus', sheet: 'busAdd' });
  assert.strictEqual(A.slotTool('busesTool', slotCtx([])), '');
  const plus = A.slotTool('busesTool', slotCtx(['addBus']));
  assert.ok(/class="sh-plus"/.test(plus) && /aria-label="Add a bus"/.test(plus) && /data-act="slot"/.test(plus) && /<svg/.test(plus), plus);
});
test('slot: the one handler opens the named sheet with its args, from the tapped element', () => {
  const A = slotApp();
  const calls = [];
  A.slotOpen({ open: (n, a, el) => calls.push([n, a, el]) })({ args: { sheet: 'busGps', args: { busId: 'b1' } } });
  assert.deepStrictEqual(calls.map((c) => [c[0], c[1]]), [['busGps', { busId: 'b1' }]]);
});
test('every sheet stub index.html loads is on disk, and every slot name the hosts draw is one the UI doc lists', () => {
  const idx = read(path.join(NEXT, 'index.html'));
  const stubs = ['busadmin', 'crew', 'logins', 'passes', 'stock', 'workshop'];
  stubs.forEach((n) => {
    assert.ok(idx.indexOf('src="sheets/' + n + '.js"') >= 0 && idx.indexOf('href="sheets/' + n + '.css"') >= 0, n + ' not in index.html');
    assert.ok(fs.existsSync(path.join(NEXT, 'sheets', n + '.js')) && fs.existsSync(path.join(NEXT, 'sheets', n + '.css')), n);
  });
  assert.ok(idx.indexOf('href="sheets/sheets.css"') >= 0);
  const LISTED = ['busTop', 'busesTop', 'moneyMore', 'moneyOwed', 'yardDone', 'busCrew', 'busesTool', 'peopleTool', 'peopleTop', 'personSignin', 'personNotes', 'personActions', 'fillActions', 'fuelFoot',
    'counterMore', 'partActions', 'yardAway', 'yardMech', 'tonightFoot', 'myworkFoot', 'jobActions', 'reviewActions', 'busFoot',      // busFoot: saathi-next-small-rules-ui.md section 4
    'fuelTop',      // saathi-next-diesel-calendar-ui.md 2.5
    'tonightTop', 'personHazri'];     // crew-hazri-ui.md 2.5 (T1, F1)
  const used = {};
  fs.readdirSync(path.join(NEXT, 'screens')).filter((f) => /\.js$/.test(f)).forEach((f) => {
    const src = read(path.join(NEXT, 'screens', f));
    src.replace(/slot(?:Rows|Group|Tool|Link)\('([A-Za-z]+)'/g, (m, n) => { used[n] = f; return m; });
    src.replace(/toolbar\([^\n]*, '([A-Za-z]+)'\)/g, (m, n) => { used[n] = f; return m; });
  });
  Object.keys(used).forEach((n) => assert.ok(LISTED.indexOf(n) >= 0, 'host ' + used[n] + ' draws an unlisted slot "' + n + '"'));
  const missing = LISTED.filter((n) => !used[n]);
  assert.deepStrictEqual(missing, ['reviewActions'], 'every slot but the review card\'s is drawn by a host');
});

Promise.all(pending).then(() => {
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
});
