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

/* The worker itself, run in a vm against a fake network and cache */
function runWorker(net) {
  const listeners = {}, cache = {};
  const self = {
    location: { href: 'https://x.test/next/sw.js', origin: 'https://x.test' },
    addEventListener: (n, f) => { listeners[n] = f; },
    skipWaiting: () => Promise.resolve(), clients: { claim: () => Promise.resolve() }
  };
  const ctx = vm.createContext({
    self, URL, Request: function (u) { this.url = u; },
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
const ok = (u) => Promise.resolve({ ok: true, status: 200, url: u, clone() { return this; } });

test('sw.js install keeps every shell file, and one missing file fails the whole install', async () => {
  const good = runWorker((u) => ok(u));
  let p; good.listeners.install({ waitUntil: (x) => { p = x; } });
  await p;
  assert.strictEqual(Object.keys(good.cache).length, new Set(SHELL.concat(ALSO).map((u) => new URL(u, 'https://x.test/next/sw.js').href)).size);
  const bad = runWorker((u) => Promise.resolve(/signin\.js$/.test(u) ? { ok: false, status: 404 } : { ok: true, status: 200, url: u, clone() { return this; } }));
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
    w.listeners.fetch({ request: { method: 'GET', url, mode: mode || 'cors' }, respondWith: (x) => { called = true; answered = x; } });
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
  w.listeners.fetch({ request: { method: 'GET', url: 'https://x.test/', mode: 'navigate' }, respondWith: (x) => { answered = x; } });
  await answered;
  assert.strictEqual(Object.keys(w.cache).length, before);
});

/* ------------------------------------------------------------------ session.js */

function loadSession(over) {
  const store = {};
  const win = {
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    addEventListener() {}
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
/* Insurance spec 2.6, last table row (slice 5b): Profile's "not accepted by the server" reads an insurance refusal through
   InsureWords.refusals. Broken once each and watched go red (5b report): the title kept as "<store> <id>"; inRefShort
   dropped; Fix kept for stale-unresolved; Fix dropped for another reason; the policy opened without the insurance cap;
   Discard letting go of one key of a bus only; the row opening with App.sheet instead of App.swap. */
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
/* each drawn row, in order: its title, its sub, whether it carries Fix, what Discard lets go of, what it opens */
function refusedRows(body) {
  return body.split('<div class="k-row"').slice(1).map((r) => ({
    title: ((/k-row-title">([^<]*)</.exec(r) || [])[1] || ''),
    sub: ((/k-row-sub">([^<]*)</.exec(r) || [])[1] || ''),
    fix: r.indexOf('data-act="pfFix"') >= 0,
    drop: ((/data-act="pfDrop" data-args="([^"]*)"/.exec(r) || [])[1] || ''),
    opens: ((/data-act="pfPolicy" data-args="([^"]*)"/.exec(r) || [])[1] || '')
  }));
}
test('Profile, refused (insurance 2.6): a policy refusal is "<reg>\'s policy" / "Somebody else changed it first", no Fix for stale-unresolved in any store, Discard and the policy stay', () => {
  const { defs } = loadProfile();
  global.Sync = { info: () => ({ pending: 0 }), refused: () => REFUSED };
  try {
    const rows = refusedRows(defs.pfRefused.fn(undefined, ctxFor('office', { buses: REF_BUSES })).body);
    assert.deepStrictEqual(rows, [
      { title: 'RJ00 XX 0001&#39;s policy', sub: 'Somebody else changed it first', fix: false, drop: 'buses|b1\npolicies|po-b1-2027-01-01', opens: 'b1' },
      { title: 'RJ00 XX 0002&#39;s policy', sub: 'invalid: reason missing', fix: true, drop: 'policies|off-b2', opens: 'b2' },
      { title: 'An insurer choice', sub: 'Somebody else changed it first', fix: false, drop: 'meta|garage', opens: '' },
      { title: 'jobcards j1', sub: 'stale-unresolved', fix: false, drop: 'jobcards|j1', opens: '' },
      { title: 'jobcards j2', sub: 'invalid: no bus', fix: true, drop: 'jobcards|j2', opens: '' },
      { title: 'buses b3', sub: 'stale-unresolved', fix: false, drop: 'buses|b3', opens: '' }
    ], 'b3 has no policy and none refused: it keeps Profile\'s own wording');
    const store = refusedRows(defs.pfRefused.fn(undefined, ctxFor('store', { buses: REF_BUSES })).body);
    assert.strictEqual(store[0].title, 'RJ00 XX 0001&#39;s policy');
    assert.deepStrictEqual(store.map((r) => r.opens), ['', '', '', '', '', ''], 'a role without insurance is offered no policy to open');
  } finally { delete global.Sync; }
});
/* the async Profile checks swap global Kit / App / Sync: they run one after another, never interleaved */
let profileChain = Promise.resolve();
const serial = (fn) => () => (profileChain = profileChain.then(fn, fn));
test('Profile, refused (insurance 2.6): the row opens the policy through App.swap; Discard lets go of every key of that bus', serial(async () => {
  const { defs } = loadProfile();
  const acts = {}, calls = [], realKit = global.Kit;
  global.Sync = { info: () => ({ pending: 0 }), refused: () => REFUSED, discard: (k) => { calls.push('discard:' + k); return Promise.resolve(); }, retry: () => false };
  global.Kit = Object.assign(Object.create(realKit), { on: (el, act, fn) => { acts[act] = fn; }, dialog: () => Promise.resolve(true), toast() {} });
  global.App = { swap: (h, name, args) => calls.push('swap:' + name + ':' + JSON.stringify(args)), sheet: (name) => calls.push('sheet:' + name) };
  try {
    const ctx = ctxFor('office', { buses: REF_BUSES });
    const spec = defs.pfRefused.fn(undefined, ctx);
    const h = { el: {}, update() {} };
    spec.onOpen(h);
    acts.pfPolicy({ args: 'b1' });
    assert.deepStrictEqual(calls, ['swap:policy:{"busId":"b1"}']);
    calls.length = 0;
    acts.pfDrop({ args: 'buses|b1\npolicies|po-b1-2027-01-01' });
    await new Promise((r) => setTimeout(r, 0));
    assert.deepStrictEqual(calls, ['discard:buses|b1', 'discard:policies|po-b1-2027-01-01']);
    calls.length = 0;
    const lockedSpec = defs.pfRefused.fn(undefined, ctxFor('store', { buses: REF_BUSES }));
    lockedSpec.onOpen(h);
    acts.pfPolicy({ args: 'b1' });
    assert.deepStrictEqual(calls, [], 'a role without insurance opened the policy');
  } finally { global.Kit = realKit; delete global.Sync; }
}));
/* Fix round 1 (5b review, Important 1 and Minor 1). Broken once each and watched go red (report): Fix retrying the joined
   string instead of each key; Discard's failure swallowed (no word). */
test('Profile, refused (insurance 2.6): Fix on a bus with two refused keys sends each again, and the row goes once both are taken; a Discard that fails says so', serial(async () => {
  const { defs } = loadProfile();
  const acts = {}, retried = [], toasts = [], realKit = global.Kit;
  let list = [ref('buses|b1', 'invalid: premium too long'), ref('policies|po-b1-2027-01-01', 'invalid: premium too long')];
  global.Sync = { info: () => ({ pending: 0 }), refused: () => list.slice(),
    retry: (k) => { retried.push(k); const n = list.length; list = list.filter((r) => r.key !== k); return list.length < n; },
    discard: () => Promise.reject(new Error('the device could not be written')) };
  global.Kit = Object.assign(Object.create(realKit), { on: (el, act, fn) => { acts[act] = fn; }, dialog: () => Promise.resolve(true), toast: (w) => toasts.push(w) });
  global.App = { swap() {}, sheet() {} };
  try {
    if (!global.W.all().shNotSaved) freshApp();          // app.js registers the shared sheet words
    const ctx = ctxFor('office', { buses: REF_BUSES });
    const spec = defs.pfRefused.fn(undefined, ctx);
    const first = refusedRows(spec.body);
    assert.deepStrictEqual(first, [{ title: 'RJ00 XX 0001&#39;s policy', sub: 'invalid: premium too long', fix: true, drop: 'buses|b1\npolicies|po-b1-2027-01-01', opens: 'b1' }]);
    let body = spec.body;
    const h = { el: {}, update(b) { body = b; } };
    spec.onOpen(h);
    acts.pfFix({ args: first[0].drop });
    assert.deepStrictEqual(retried, ['buses|b1', 'policies|po-b1-2027-01-01'], 'each key is sent again');
    assert.deepStrictEqual(toasts, ['Sent again']);
    assert.strictEqual(refusedRows(body).length, 0, 'the row is still drawn after both keys were taken');
    list = [ref('buses|b1', 'invalid: premium too long')];
    toasts.length = 0;
    acts.pfDrop({ args: 'buses|b1' });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    assert.deepStrictEqual(toasts, ['Not saved. Try again.'], 'a Discard that failed was not said');
  } finally { global.Kit = realKit; delete global.Sync; }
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
  const LISTED = ['busTop', 'busesTop', 'moneyMore', 'busCrew', 'busesTool', 'peopleTool', 'peopleTop', 'personSignin', 'personNotes', 'personActions', 'fillActions', 'fuelFoot',
    'counterMore', 'partActions', 'yardAway', 'yardMech', 'tonightFoot', 'myworkFoot', 'jobActions', 'reviewActions'];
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
