/* Garage Saathi v2 -- a tab follows the device: when the person signed in on this device is no longer this tab's
 * person, the tab leaves its person at once (the audit's return order of 26 Nov 2026, point 4:
 * evidence/round2b-check/RETURN-ORDER.md). Run: node test_v2_follow_device.js     Exits non-zero on any failure.
 *
 * WHAT THE AUDIT MEASURED (p6, on round 2's 1234fde and on the live 0965f96): the owner in two tabs, tab 1 on People;
 * he signs out in tab 2. 35 s later, after a mechanic had signed in on tab 2, tab 1 still had the owner signed in,
 * 114 crew records (111 with salary) in the screens' memory, People readable, and had made 13 to 14 pulls since the
 * sign-out. Nothing listened for the `storage` event, and Sync.logout() forgot the token in its own tab only.
 *
 * WHAT IS REQUIRED, and checked below:
 *   - the tab finds out from the `storage` event for the names that say who is signed in, when it comes back into
 *     view, and at the start of every sync tick (a tab the browser froze must not wake and sync as somebody who left);
 *   - it leaves at once, whatever is on screen: none of their records stays in its memory, and it fetches and sends
 *     nothing as them again;
 *   - it signs nobody out: no logout, no actor written, no kept PIN dropped, no Cache.signedOut -- the device's
 *     session may be the next person's by now. A reload that reads the device's state is enough;
 *   - the same person signing in again (a new session for the same id) is not a change;
 *   - signed in on the kept PIN with no session is a person too;
 *   and, so that a tab never signs out a person signed in on the kept PIN in another tab: a page that opens (a new
 *   tab, a reload, the page that comes back from leaving or from a move) and finds no session, or a session the server
 *   ended, forgets the actor in its own tab only.
 *
 * HOW. Part 1 runs the REAL v2/db.js and v2/sync.js, twice, over ONE localStorage -- two tabs of one device -- against
 * a fake server that records who every pull and push was made as (the harness of test_v2_own_state.js). Part 2 runs
 * the REAL v2/boot.js in a stub window whose storage, visibility and sync status a check drives, against stubs that
 * record every call that could sign somebody out.
 *
 * RED ON 8be2002 (and on 1234fde, 0965f96): export it and point this at it --
 *     git archive 8be2002 | tar -x -C /tmp/gs-8be2002 && V2DV_ROOT=/tmp/gs-8be2002 node test_v2_follow_device.js
 * The checks marked GUARD hold there too; every other one fails there.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(process.env.V2DV_ROOT || __dirname);
const ONLY = process.env.V2DV_ONLY || '';
let fails = 0;
let ran = 0;
const cases = [];
function check(name, fn) { cases.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const settle = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

const EXP = Math.floor(Date.now() / 1000) + 6 * 3600;
const tok = (uid, n) => uid + '.' + (EXP + (n || 0)) + '.sig' + (n || '');

/* =====================================================================================================================
 * PART 1: the real sync engine, in two tabs of one device
 * ===================================================================================================================== */
function newIDB() {
  const stores = {};
  let version = 0;
  function txObj() {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    let pending = 0, settled = false;
    const sched = () => setTimeout(() => { if (pending || settled) return; settled = true; if (t.oncomplete) t.oncomplete(); }, 0);
    const request = (fn) => {
      const r = { onsuccess: null, onerror: null, result: undefined, error: null };
      pending++;
      setTimeout(() => {
        pending--;
        try { r.result = fn(); } catch (e) { r.error = e; if (r.onerror) r.onerror(); sched(); return; }
        if (r.onsuccess) r.onsuccess();
        sched();
      }, 0);
      return r;
    };
    t.objectStore = (n) => {
      const s = stores[n];
      if (!s) throw new Error('NotFoundError: no object store ' + n);
      return {
        transaction: t,
        get: (k) => request(() => clone(s.rows.get(String(k)))),
        getAll: () => request(() => [...s.rows.values()].map(clone)),
        put: (o) => request(() => { s.rows.set(String(o[s.keyPath]), clone(o)); return o[s.keyPath]; }),
        delete: (k) => request(() => { s.rows.delete(String(k)); }),
        clear: () => request(() => { s.rows.clear(); }),
      };
    };
    sched();
    return t;
  }
  const db = {
    objectStoreNames: { contains: (n) => !!stores[n] },
    createObjectStore: (n, o) => { stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
    transaction: () => txObj(), close() {}, onversionchange: null,
  };
  return {
    open() {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      setTimeout(() => { req.result = db; if (!version) { version = 1; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } }); } if (req.onsuccess) req.onsuccess(); }, 0);
      return req;
    },
    databases: async () => [{ name: 'garage-saathi-v2', version: 29 }],
  };
}

/* One tab: the real db.js and sync.js over `store`, the device's localStorage. `server` is shared by the tabs. */
function tab(store, server, name) {
  const writes = [];
  const ls = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { writes.push(String(k)); store[k] = String(v); },
    removeItem: (k) => { writes.push(String(k)); delete store[k]; },
  };
  const timers = new Set();
  const statuses = [];
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, clone: () => ({ json: async () => body }), headers: { get: () => null } });
  const who = (opts) => String((opts && opts.headers && opts.headers.Authorization) || '').replace(/^Bearer /, '').split('.')[0];
  const sandbox = {
    console, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error, URL,
    indexedDB: newIDB(),
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); return clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; },
    clearInterval: (id) => { timers.delete(id); return clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    AbortController: undefined,
    PullApply: require(path.join(ROOT, 'v2/pullapply.js')),
    async fetch(url, opts) {
      const u = String(url);
      if (u.indexOf('/pull') >= 0) {
        server.pulls.push({ tab: name, who: who(opts) });
        if (server.hold) await server.hold;
        const rows = server.rows;
        return res(200, { records: rows.map((r) => ({ store: r.store, id: r.id, rev: r.rev, data: clone(r.data), updatedAt: r.data.updatedAt })),
          maxRev: rows.reduce((m, r) => Math.max(m, r.rev), 0), more: false, tableMax: rows.reduce((m, r) => Math.max(m, r.rev), 0) });
      }
      if (u.indexOf('/auth/login') >= 0) {
        const b = JSON.parse(opts.body);
        return res(200, { token: tok(b.userId, 5), user: { id: b.userId, name: b.userId, role: 'supervisor' } });
      }
      if (u.indexOf('/push') >= 0) {
        const b = JSON.parse(opts.body);
        server.pushes.push({ tab: name, who: who(opts), n: b.records.length });
        return res(200, { ok: true, applied: b.records.length, rejected: 0, refused: [], maxRev: 0 });
      }
      return res(200, { ok: true });
    },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.window.localStorage = ls;
  sandbox.window.addEventListener = () => {};
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('v2/db.js'), ctx, { filename: 'v2/db.js' });
  vm.runInContext(read('v2/sync.js'), ctx, { filename: 'v2/sync.js' });
  const t = {
    name, writes, statuses, DB: vm.runInContext('DB', ctx), Sync: vm.runInContext('Sync', ctx),
    stop: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); },
  };
  return t;
}
function device(state) {
  const store = Object.assign({}, state || {});
  const server = { rows: [{ store: 'vendors', id: 'v1', rev: 1, data: { id: 'v1', name: 'Vendor one', updatedAt: Date.now() - 60000 } }], pulls: [], pushes: [], hold: null };
  return { store, server };
}
/* A tab opened on the device and started, as Boot.enter() starts it once the person is known. */
async function opened(dev, name) {
  const t = tab(dev.store, dev.server, name);
  if (typeof t.Sync.settleOwn === 'function') await t.Sync.settleOwn();
  t.Sync.start({ onStatus: (s) => t.statuses.push(s) });
  await settle();
  return t;
}
const pullsBy = (dev, name) => dev.server.pulls.filter((p) => p.tab === name);
async function ticks(t, n) { for (let i = 0; i < (n || 2); i++) { await t.Sync.tick(); await settle(20); } }
const leftIt = (t) => { const i = t.Sync.info(); return i.left === true; };
// What another tab does to the device: Boot.signOut()'s two writes; login.js's sign-in on a session or the kept PIN.
const signOutThere = (dev) => { delete dev.store.v2Token; dev.store.v2SyncActor = ''; };
const signInThere = (dev, uid, n) => { dev.store.v2Token = tok(uid, n); dev.store.v2SyncActor = uid; };
const keptPinThere = (dev, uid) => { delete dev.store.v2Token; dev.store.v2SyncActor = uid; };

check('the owner signs out in another tab: this tab\'s next tick finds the device has nobody, leaves, and fetches and sends nothing more as him', async () => {
  const dev = device({ v2Token: tok('u-owner'), v2SyncActor: 'u-owner' });
  const t1 = await opened(dev, 't1');
  await ticks(t1);
  const before = pullsBy(dev, 't1').length;
  const pushedBefore = dev.server.pushes.filter((p) => p.tab === 't1').length;
  assert(before > 0 && pullsBy(dev, 't1').every((p) => p.who === 'u-owner'), 'the tab did not sync as the owner to start with');
  signOutThere(dev);
  await ticks(t1, 4);
  assert(pullsBy(dev, 't1').length === before, 'the tab went on pulling as the owner after he signed out: ' + (pullsBy(dev, 't1').length - before) + ' more');
  assert(leftIt(t1), 'the tab did not say it has left its person: ' + JSON.stringify(t1.Sync.info().left));
  assert(t1.statuses.indexOf('left') >= 0, 'the tab did not tell the page (status) that it has left its person: ' + JSON.stringify(t1.statuses));
  t1.Sync.kick && t1.Sync.kick();
  await new Promise((r) => setTimeout(r, 800));
  await settle();
  await t1.DB.put('vendors', { id: 'v-after', name: 'Saved after he left' });   // a write in the tab after it has left
  await new Promise((r) => setTimeout(r, 800));
  await settle();
  assert(pullsBy(dev, 't1').length === before && dev.server.pushes.filter((p) => p.tab === 't1').length === pushedBefore,
    'a sync asked for after the tab had left still went out');
  t1.stop();
});

check('somebody else signing in on the device makes the tab leave: with a session, or on the kept PIN with none', async () => {
  for (const how of ['session', 'kept PIN']) {
    const dev = device({ v2Token: tok('u-owner'), v2SyncActor: 'u-owner' });
    const t1 = await opened(dev, 't1');
    await ticks(t1);
    const before = pullsBy(dev, 't1').length;
    if (how === 'session') signInThere(dev, 'u-sup'); else keptPinThere(dev, 'u-m1');
    await ticks(t1, 3);
    assert(leftIt(t1) && pullsBy(dev, 't1').length === before, 'with somebody else signed in by ' + how + ', the tab stayed the owner\'s: '
      + (pullsBy(dev, 't1').length - before) + ' more pulls, as ' + JSON.stringify([...new Set(pullsBy(dev, 't1').map((p) => p.who))]));
    t1.stop();
  }
});

check('GUARD the same person signing in again (a new session for the same id) is not a change: the tab carries on', async () => {
  const dev = device({ v2Token: tok('u-owner'), v2SyncActor: 'u-owner' });
  const t1 = await opened(dev, 't1');
  await ticks(t1);
  const before = pullsBy(dev, 't1').length;
  signInThere(dev, 'u-owner', 77);
  await ticks(t1, 3);
  assert(!leftIt(t1) && pullsBy(dev, 't1').length > before, 'the tab left (or stopped) when the same person signed in again');
  t1.stop();
});

check('signed in on the kept PIN with no session is a person too: the tab leaves when that person signs out, or somebody else signs in', async () => {
  for (const how of ['signs out', 'somebody else signs in']) {
    const dev = device({ v2SyncActor: 'u-m1' });
    const t1 = await opened(dev, 't1');
    t1.Sync.setActor('u-m1');                       // login.js, after the kept PIN: no session, the mechanic signs edits
    await ticks(t1);
    assert(t1.Sync.info().nosession === true, 'the test meant a sign-in on the kept PIN with no session');
    assert(!leftIt(t1), 'a tab signed in on the kept PIN left before anything changed on the device');
    if (how === 'signs out') signOutThere(dev); else signInThere(dev, 'u-sup');
    await ticks(t1, 2);
    assert(leftIt(t1), 'a tab signed in on the kept PIN did not leave when its person ' + how);
    t1.stop();
  }
});

check('GUARD a tab with nobody signed in follows nobody: another tab\'s sign-in does not make it leave or sync', async () => {
  const dev = device({});
  const t1 = await opened(dev, 't1');
  await ticks(t1);
  signInThere(dev, 'u-sup');
  await ticks(t1, 2);
  assert(!pullsBy(dev, 't1').length, 'a tab on the sign-in screen synced as somebody another tab signed in');
  assert(!leftIt(t1), 'a tab with nobody signed in took itself for one that has left its person');
  t1.stop();
});

check('a tab that left without a reload (no signal, the old app\'s worker in charge) syncs again for whoever signs in on it next', async () => {
  const dev = device({ v2Token: tok('u-owner'), v2SyncActor: 'u-owner' });
  const t1 = await opened(dev, 't1');
  await ticks(t1);
  signOutThere(dev);
  await ticks(t1, 2);
  assert(leftIt(t1), 'the tab did not leave');
  // The supervisor signs in on this tab: login.js, then Boot.enter() starting the sync again.
  const r = await t1.Sync.login('u-sup', '0000');
  assert(r && r.user, 'the fake server did not sign the supervisor in');
  t1.Sync.setActor('u-sup');
  t1.Sync.start({ onStatus: (x) => t1.statuses.push(x) });
  await settle();
  await ticks(t1, 2);
  assert(!leftIt(t1) && pullsBy(dev, 't1').some((p) => p.who === 'u-sup'), 'after a new sign-in on a tab that had left, it does not sync: '
    + JSON.stringify({ left: t1.Sync.info().left, by: [...new Set(pullsBy(dev, 't1').map((p) => p.who))] }));
  t1.stop();
});

check('a tab that leaves signs nobody out: it writes nothing of the device\'s session, its person or its kept PINs', async () => {
  const dev = device({ v2Token: tok('u-owner'), v2SyncActor: 'u-owner', creds: '{"u-m1":"kept"}' });
  const t1 = await opened(dev, 't1');
  await ticks(t1);
  signInThere(dev, 'u-sup');
  const mark = t1.writes.length;
  await ticks(t1, 3);
  if (typeof t1.Sync.leave === 'function') t1.Sync.leave();
  await settle();
  const wrote = t1.writes.slice(mark).filter((k) => ['v2Token', 'v2SyncActor', 'creds', 'token', 'syncActor'].indexOf(k) >= 0);
  assert(leftIt(t1), 'the tab did not leave');
  assert(!wrote.length, 'leaving wrote the device\'s ' + JSON.stringify(wrote));
  assert(dev.store.v2Token === tok('u-sup') && dev.store.v2SyncActor === 'u-sup' && dev.store.creds === '{"u-m1":"kept"}',
    'the device\'s session is not what the other tab left: ' + JSON.stringify({ token: dev.store.v2Token, actor: dev.store.v2SyncActor, creds: dev.store.creds }));
  t1.stop();
});

check('a pull already on the wire when the person signed out lands on a tab that has left: nothing of it goes into the copy', async () => {
  const dev = device({ v2Token: tok('u-owner'), v2SyncActor: 'u-owner' });
  const t1 = await opened(dev, 't1');
  await ticks(t1);
  dev.server.rows.push({ store: 'vendors', id: 'v-late', rev: 9, data: { id: 'v-late', name: 'Landed late', updatedAt: Date.now() } });
  let release;
  dev.server.hold = new Promise((r) => { release = r; });
  const pulling = t1.Sync.tick();
  await settle(10);
  signOutThere(dev);
  assert(typeof t1.Sync.leftDevice === 'function' && t1.Sync.leftDevice(), 'the tab could not be asked whether it has left (Sync.leftDevice)');
  t1.Sync.leave();                                  // what the page does on the storage event
  release();
  dev.server.hold = null;
  await pulling.catch(() => {});
  await settle();
  assert(!(await t1.DB.get('vendors', 'v-late')), 'a pull made as the owner was applied after the tab had left him');
  t1.stop();
});

/* =====================================================================================================================
 * PART 2: boot.js -- when it looks, how it leaves, and what it never does
 * ===================================================================================================================== */
function page(o) {
  o = o || {};
  const calls = [];
  const winL = {}, docL = {};
  const p = { reloads: 0, hidden: false, online: o.online !== false, left: false, statusOpts: null, calls, store: {} };
  const rec = (name) => function () { calls.push([name].concat([].slice.call(arguments))); };
  const doc = {
    get hidden() { return p.hidden; },
    documentElement: { getAttribute(n) { return n === 'data-build' ? 'A' : null; }, setAttribute() {}, dataset: {}, style: {} },
    activeElement: { tagName: 'TEXTAREA' },                  // somebody typing
    querySelector(sel) { return /dialog\[open\]/.test(sel) ? { tagName: 'DIALOG' } : null; },   // ...in an open sheet
    querySelectorAll() { return []; }, getElementById() { return null; },
    addEventListener(type, fn) { (docL[type] = docL[type] || []).push(fn); },
    removeEventListener() {},
    createElement() { return { style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {} } }; },
    head: { appendChild() {} }, body: null,
  };
  const ctl = o.oldAppWorker ? { scriptURL: 'http://localhost/sw.js' } : { scriptURL: 'http://localhost/v2/sw.js' };
  const w = {
    Math, JSON, Promise, Object, Array, String, Number, Boolean, Error, RegExp, Date, console,
    MessageChannel: function () { this.port1 = {}; this.port2 = {}; },
    navigator: { get onLine() { return p.online; }, userAgent: 'node', language: 'en',
      serviceWorker: { controller: ctl, addEventListener() {}, startMessages() {}, getRegistration() { return Promise.resolve(null); } } },
    location: { href: 'http://localhost/v2/', origin: 'http://localhost', pathname: '/v2/', reload() { p.reloads++; } },
    document: doc,
    sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    localStorage: { getItem(k) { return k in p.store ? p.store[k] : null; }, setItem(k, v) { calls.push(['localStorage.setItem', k]); p.store[k] = String(v); }, removeItem(k) { calls.push(['localStorage.removeItem', k]); delete p.store[k]; } },
    addEventListener(type, fn) { (winL[type] = winL[type] || []).push(fn); },
    removeEventListener() {},
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    DB: { get: async (s, id) => ({ id, role: 'owner', name: 'Owner' }), copyContract: 1 },
    Sync: {
      personNames: ['v2Token', 'v2SyncActor'],
      start(opts) { p.statusOpts = opts; },
      info() { return { left: p.left, status: p.left ? 'left' : 'synced', authed: !p.left }; },
      tokenUser() { return o.tokenUser === undefined ? 'u-owner' : o.tokenUser; },
      tokenExpiry() { return o.expired ? Date.now() - 1000 : Date.now() + 3600000; },
      now() { return Date.now(); },
      leftDevice() { calls.push(['leftDevice']); return p.left; },
      leave: rec('Sync.leave'), logout: rec('Sync.logout'), setActor: rec('Sync.setActor'), setActorHere: rec('Sync.setActorHere'),
      settleOwn: async () => {}, settleCopies: async () => 0,
    },
    Login: { forgetPin: rec('Login.forgetPin'), resume: rec('Login.resume') },
    Cache: { load: async () => ({}), prune: async () => 0, scopeTo: async () => ({ action: 'same', dropped: [], kept: [] }), signedOut: rec('Cache.signedOut') },
    Caps: { screensFor: () => ['today', 'people', 'me'] },
    Router: { go: () => true, onChange() {}, current: () => ({ id: 'people', params: null }) },
    PullApply: { FIRST_STORES: ['buses'], replicaState: () => ({ behind: 0, complete: true }) },
    Shell: { mount() {}, forgetSaid: rec('Shell.forgetSaid'), status() { return false; } },
  };
  w.window = w; w.self = w;
  const ctx = vm.createContext(w);
  vm.runInContext(read('v2/boot.js'), ctx, { filename: 'v2/boot.js' });
  p.Boot = ctx.Boot;
  p.S = () => ctx.Boot.S;
  p.start = async () => { await ctx.Boot.start(); await settle(); };
  p.storage = (key) => { (winL.storage || []).forEach((f) => f({ key, newValue: null })); };
  p.visible = () => { p.hidden = false; (docL.visibilitychange || []).forEach((f) => f({})); };
  p.statusChanged = () => { if (p.statusOpts && p.statusOpts.onStatus) p.statusOpts.onStatus('left'); };
  // Every call that would sign somebody out, or write who the device's person is.
  p.signOuts = () => calls.filter((c) => ['Sync.logout', 'Sync.setActor', 'Login.forgetPin', 'Cache.signedOut'].indexOf(c[0]) >= 0
    || (c[0].indexOf('localStorage') === 0 && ['v2Token', 'v2SyncActor', 'creds'].indexOf(c[1]) >= 0));
  return p;
}
async function signedInPage(o) {
  const p = page(o);
  await p.start();
  assert(p.S().user && p.S().user.id === 'u-owner', 'the page did not start signed in as the owner');
  p.S().cache = { drivers: [{ id: 'd1', salary: 12000 }], people: [{ id: 'p1' }] };
  p.calls.length = 0;
  return p;
}

check('the storage event for who is signed in makes the tab leave at once, a sheet half-typed or not: a reload, and none of their records in memory', async () => {
  const p = await signedInPage();
  p.left = true;                                    // the other tab signed him out
  p.storage('v2Token');
  await settle();
  assert(p.reloads === 1, 'the tab did not leave at once on the storage event: reloads ' + p.reloads);
  assert(!p.S().user && !Object.keys(p.S().cache || {}).length, 'the tab still holds the person or their records: ' + JSON.stringify({ user: p.S().user, cache: Object.keys(p.S().cache || {}) }));
  assert(p.calls.some((c) => c[0] === 'Sync.leave'), 'the tab\'s sync was not stopped as it left');
  const q = await signedInPage();
  q.left = true;
  q.storage('v2SyncActor');                         // a sign-in on the kept PIN writes only this one
  await settle();
  assert(q.reloads === 1, 'the actor\'s name in storage did not make the tab look');
  const r = await signedInPage();
  r.left = true;
  r.storage(null);                                  // localStorage.clear() in another tab
  await settle();
  assert(r.reloads === 1, 'storage cleared in another tab did not make the tab look');
});

check('only the names that say who is signed in make it look; and when nothing changed, it stays', async () => {
  const p = await signedInPage();
  p.storage('v2Outbox');
  p.storage('v2LastRev');
  await settle();
  assert(!p.calls.some((c) => c[0] === 'leftDevice'), 'every write to storage made the tab look: ' + JSON.stringify(p.calls));
  p.storage('v2Token');                             // the same person signed in again: nothing to leave
  await settle();
  assert(p.calls.some((c) => c[0] === 'leftDevice') && p.reloads === 0 && p.S().user, 'the tab left though its person is still the device\'s');
});

check('when the tab comes back into view it looks again, and leaves if its person has gone', async () => {
  const p = await signedInPage();
  p.hidden = true;
  p.left = true;                                    // signed out elsewhere while this tab was out of sight (or frozen)
  await settle();
  p.visible();
  await settle();
  assert(p.reloads === 1, 'the tab did not leave when it came back into view: reloads ' + p.reloads);
});

check('the sync tick\'s own finding (status "left") makes the page leave', async () => {
  const p = await signedInPage();
  assert(p.statusOpts && typeof p.statusOpts.onStatus === 'function', 'Sync.start was not wired');
  p.left = true;
  p.statusChanged();
  await settle();
  assert(p.reloads === 1, 'the page did not leave when its sync found the device\'s person had changed');
});

check('leaving signs nobody out: no logout, no actor written, no kept PIN dropped, no Cache.signedOut, no session name touched', async () => {
  const p = await signedInPage();
  p.left = true;
  p.storage('v2Token');
  await settle();
  assert(p.reloads === 1, 'the tab did not leave');
  assert(!p.signOuts().length, 'leaving did what a sign-out does: ' + JSON.stringify(p.signOuts()));
});

check('with the old app\'s worker in charge and no signal, it leaves to the sign-in screen without a reload into nothing', async () => {
  const p = await signedInPage({ oldAppWorker: true, online: false });
  p.left = true;
  p.storage('v2Token');
  await settle();
  assert(p.reloads === 0, 'the tab reloaded with no signal and no worker of this app to open it');
  assert(!p.S().user && !Object.keys(p.S().cache || {}).length && p.S().route === 'login', 'the tab did not leave to the sign-in screen: '
    + JSON.stringify({ user: p.S().user, route: p.S().route }));
  assert(!p.signOuts().length, 'leaving did what a sign-out does: ' + JSON.stringify(p.signOuts()));
});

check('a page that opens with no session forgets the actor in its own tab only: a person signed in on the kept PIN in another tab stays signed in', async () => {
  const p = page({ tokenUser: '' });
  await p.start();
  assert(!p.S().user, 'the page opened signed in with no session');
  assert(!p.calls.some((c) => c[0] === 'Sync.setActor'), 'opening a page wrote the device\'s actor (another tab\'s sign-in on the kept PIN ends): '
    + JSON.stringify(p.calls.filter((c) => c[0] === 'Sync.setActor')));
  assert(p.calls.some((c) => c[0] === 'Sync.setActorHere' && c[1] === ''), 'the page did not forget a signer left in storage, in its own tab');
});

check('a session the server ended, at the open or while open, is forgotten in this tab only: the other tabs find it out themselves, when nobody is typing', async () => {
  const p = page({ expired: true });
  await p.start();
  assert(!p.S().user, 'an expired session opened signed in');
  assert(!p.calls.some((c) => c[0] === 'Sync.setActor'), 'an expired session at the open wrote the device\'s actor: ' + JSON.stringify(p.calls));
  const q = await signedInPage();
  assert(typeof q.Boot.expire === 'function' || typeof q.Boot._expire === 'function', 'boot.js has no way to end a session for a test to call');
  (q.Boot._expire || q.Boot.expire)();
  await settle();
  assert(!q.calls.some((c) => c[0] === 'Sync.setActor'), 'a session ended by the server wrote the device\'s actor: ' + JSON.stringify(q.calls));
  assert(q.calls.some((c) => c[0] === 'Sync.setActorHere' && c[1] === ''), 'a session ended by the server left this tab signing edits');
});

/* ===================================================================================================================== */
(async () => {
  for (const c of cases) {
    if (ONLY && c.name.indexOf(ONLY) < 0) continue;
    ran++;
    try { await c.fn(); console.log('  ok    ' + c.name); }
    catch (e) { fails++; console.log('  FAIL  ' + c.name + '\n        ' + e.message); }
  }
  console.log('\n' + (ran - fails) + ' passed, ' + fails + ' failed (' + ROOT + ')');
  process.exit(fails ? 1 : 0);
})();
