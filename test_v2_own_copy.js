/* The next person on the same device: each person's local copy is their own. Audit A3, D17 and "same refusal, two
 * fates" (REPORT.md section 3; the stage-1 hand-over).
 * Run: node test_v2_own_copy.js   (no browser; exits non-zero on any failure)
 *
 * WHAT WAS WRONG, measured in the audit (A3). The new app kept ONE copy of the data on a device and said it "belongs to
 * one person". When somebody else signed in it emptied every store and fetched everything again -- except a store that
 * still held the previous person's unsent work, which it SEALED: unreadable, drawn as "Loading" for ever, and retried
 * only at the next sign-in. A record the server had REFUSED counts as unsent and never leaves, so one refused job card
 * on the office PC sealed the job cards for everybody else on that PC for good (the owner's 9 Nov "the homepage doesn't
 * show anything ... in supervisor"). And every change of person rewound the cursor and downloaded the whole table
 * again. Two things kept making the refused records that seal it: the crew manager's seat assignment writes a bus record
 * the server lets only the owner and supervisor write (D17), and a refusal had two fates -- inside a batch it stays on
 * the list (and seals), alone it is answered 403 and dropped from the list with the server's real reason lost.
 *
 * THE RULE NOW (the report's option 1, plus option 3):
 *   - every person has a copy of their own on the device, with their own "to send" list, refusals, photo queue and
 *     cursor; a sign-in opens the person's own copy, and nobody's unsent or refused work wipes, seals or blocks it;
 *   - a person coming back to the device carries on from their own cursor: nothing is downloaded again;
 *   - nobody reads another person's rows: a new person's copy starts empty and is filled under their own session;
 *   - a refused record stays on its author's list, with the server's reason, whether it was refused alone or in a
 *     batch; a stale one is re-applied either way; its author can discard it (the server's copy comes back) or fix it
 *     and save it again (it is then sent again);
 *   - a device already holding the one shared copy moves to per-person copies without losing anybody's unsent or
 *     refused work;
 *   - at most MAX_COPIES copies are kept, the oldest-used go first, and a copy that still holds unsent or refused work
 *     is never removed, whatever the cap;
 *   - whether a person's copy stays on the device after they sign out is ONE switch (the owner's decision): kept, a
 *     return is instant; cleared, nothing of theirs is left but their unsent work.
 *
 * What is under test is the real v2/db.js, v2/sync.js and v2/cache.js, loaded the way a page loads them, against a
 * fake server and an in-memory IndexedDB that keeps databases apart by name (the existing fakes cannot: they hand
 * every name the same database, which is exactly the thing being changed).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? '  ok  ' : ' FAIL ') + name + (cond || detail === undefined ? '' : '\n        ' + detail));
  if (!cond) fails++;
}
const ROOT = path.resolve(process.env.OWNCOPY_ROOT || __dirname);
const read = (f) => fs.readFileSync(path.join(ROOT, 'v2', f), 'utf8');
const SRC = { db: read('db.js'), sync: read('sync.js'), cache: read('cache.js') };
// v2/cache.js's list of roles whose copy goes at sign-out, and that file with the list set to these roles.
const LIST = /const REMOVE_ON_SIGN_OUT = \[([^\]]*)\];/.exec(SRC.cache);
const listing = (roles) => SRC.cache.replace(LIST[0], 'const REMOVE_ON_SIGN_OUT = ' + JSON.stringify(roles) + ';');
/* A db.js from an OLDER build: a deploy reaches a device file by file, so for an open or two this build's sync.js can
 * run with one (the audit session's hand check of 24 Nov, measured with the live 0965f96 db.js). sync.js takes every
 * per-person step on one condition, the copy contract db.js declares, so an older db.js is this one without it --
 * which also keeps these checks off git (the real live file is used by test_v2_signin_browser.js). */
const OLDER_DB = SRC.db.replace(/\n  copyContract: 1,\n/, '\n');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const settle = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
async function until(cond, what, ms) {
  const end = Date.now() + (ms || 4000);
  for (;;) {
    if (await cond()) return true;
    if (Date.now() > end) throw new Error('timed out waiting for ' + what);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/* ---- IndexedDB, by name -----------------------------------------------------------------------------------------
 * One `dbs` per device (pass the same object to load() again to reload the page on the same device). A database has a
 * version and named stores; every read and write is a clone, as IndexedDB stores a copy. */
function newIDB(dbs) {
  function txObj(d) {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    let pending = 0, settled = false;
    const sched = () => setTimeout(() => {
      if (pending || settled) return;
      settled = true;
      if (t.oncomplete) t.oncomplete();
    }, 0);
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
      const s = d.stores[n];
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
  // Open connections by database name, so a delete can tell them (versionchange, newVersion null) as a browser does --
  // across every tab of the device, which shares one IndexedDB (kept on `dbs`, hidden from Object.keys).
  if (!dbs.__open) Object.defineProperty(dbs, '__open', { value: {}, enumerable: false });
  const open = dbs.__open;
  function conn(name) {
    const d = dbs[name];
    const c = {
      objectStoreNames: { contains: (n) => !!d.stores[n] },
      createObjectStore: (n, o) => { d.stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
      transaction: () => txObj(d),
      close() {
        open[name] = (open[name] || []).filter((x) => x !== c);
        const w = dbs.__waiting && dbs.__waiting[name];
        if (w && !open[name].length) { delete dbs.__waiting[name]; setTimeout(() => { delete dbs[name]; if (w.onsuccess) w.onsuccess(); }, 0); }
      },
      onversionchange: null,
    };
    (open[name] = open[name] || []).push(c);
    return c;
  }
  return {
    open(name, v) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null, error: null };
      setTimeout(() => {
        if (!dbs[name]) dbs[name] = { version: 0, stores: {} };
        // As a browser: with no number it is opened as it stands (a new one is 1), and never at a lower one than it has.
        if (v == null) v = dbs[name].version || 1;
        if (v < dbs[name].version) { req.error = { name: 'VersionError' }; if (req.onerror) req.onerror(); return; }
        const c = conn(name);
        req.result = c;
        if (v > dbs[name].version) { dbs[name].version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: c } }); }
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    },
    deleteDatabase(name) {
      const req = { onsuccess: null, onerror: null, onblocked: null };
      setTimeout(() => {
        (open[name] || []).slice().forEach((c) => { if (c.onversionchange) c.onversionchange({ oldVersion: 29, newVersion: null }); });
        // A connection that did not close (another tab that will not let go) blocks the delete: it waits, as a
        // browser's does, and finishes when the last one closes.
        if ((open[name] || []).length) {
          if (!dbs.__waiting) Object.defineProperty(dbs, '__waiting', { value: {}, enumerable: false });
          dbs.__waiting[name] = req;
          if (req.onblocked) req.onblocked();
          return;
        }
        delete dbs[name]; if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    },
    databases: async () => Object.keys(dbs).map((n) => ({ name: n, version: dbs[n].version })),
  };
}
/* A row straight out of a database on this device, or undefined; and every live (not deleted) id in a store. */
const rowIn = (dev, name, store, id) => { const d = dev.dbs[name]; const s = d && d.stores[store]; return s ? clone(s.rows.get(String(id))) : undefined; };
const idsIn = (dev, name, store) => { const d = dev.dbs[name]; const s = d && d.stores[store]; return s ? [...s.rows.values()].filter((r) => !r._deleted).map((r) => String(r.id)).sort() : []; };

/* ---- the server ---------------------------------------------------------------------------------------------------
 * Rows [{ store, id, rev, data, only? }]: `only` names the people a row is sent to (a crew note, a salary), absent =
 * everybody. A push applies each record unless `refuse(rec, who)` names a reason; 'stale' answers with the server's
 * copy, as sync_server.py does. A push of ONE record that is refused answers 403 carrying the same body, which is what
 * the real server does (sync_server.py, the /push route: "A single-record push that was refused still answers 403"). */
const ROLE = { 'u-owner': 'owner', 'u-sup': 'supervisor', 'u-store': 'store', 'u-cm': 'crewmanager', 'u-cond': 'conductor',
  'u-off': 'office', 'u-m1': 'mechanic', 'u-d1': 'driver', 'u-p7': 'driver', 'u-p8': 'conductor', 'u-p9': 'mechanic' };
function newServer(rows) {
  const srv = { rows: rows || [], rev: 0, pulls: [], pushes: [], refuse: null, down: false, page: 600 };
  srv.rev = srv.rows.reduce((m, r) => Math.max(m, r.rev), 0);
  srv.get = (store, id) => srv.rows.find((r) => r.store === store && r.id === id) || null;
  srv.add = (store, id, data, only) => {
    srv.rev += 1;
    const had = srv.get(store, id);
    const row = { store, id, rev: srv.rev, data: Object.assign(clone(data), { id }), only };
    if (had) Object.assign(had, row); else srv.rows.push(row);
    return row;
  };
  return srv;
}
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body,
  clone: () => ({ json: async () => body }), headers: { get: () => null } });
function serve(srv, url, opts) {
  const u = String(url);
  const who = String((opts && opts.headers && opts.headers.Authorization) || '').replace(/^Bearer /, '').split('.')[0];
  if (srv.down) return Promise.reject(new TypeError('Failed to fetch'));
  if (u.indexOf('/auth/login') >= 0) {
    const b = JSON.parse(opts.body);
    return Promise.resolve(res(200, { token: b.userId + '.' + (Math.floor(Date.now() / 1000) + 6 * 3600) + '.sig',
      user: { id: b.userId, name: b.userId, role: ROLE[b.userId] || 'driver' } }));
  }
  if (!who) return Promise.resolve(res(401, { error: 'unauthorized' }));
  if (u.indexOf('/pull') >= 0) {
    const since = Number((/[?&]since=(\d+)/.exec(u) || [])[1] || 0);
    const only = /[?&]store=([^&]+)/.exec(u), defer = /[?&]defer=([^&]+)/.exec(u);
    const inStores = only ? decodeURIComponent(only[1]).split(',') : null;
    const outStores = defer ? decodeURIComponent(defer[1]).split(',') : [];
    const mine = srv.rows.filter((r) => !r.only || r.only.indexOf(who) >= 0);
    const all = mine.filter((r) => r.rev > since && (!inStores || inStores.indexOf(r.store) >= 0) && outStores.indexOf(r.store) < 0)
      .sort((a, b) => a.rev - b.rev);
    const page = all.slice(0, srv.page);
    srv.pulls.push({ who, since, only: inStores, got: page.length });
    const tableMax = srv.rows.reduce((m, r) => Math.max(m, r.rev), 0);
    return Promise.resolve(res(200, { records: page.map((r) => ({ store: r.store, id: r.id, rev: r.rev, data: clone(r.data), updatedAt: r.data.updatedAt })),
      maxRev: page.length ? page[page.length - 1].rev : Math.max(since, tableMax), more: all.length > page.length, tableMax }));
  }
  if (u.indexOf('/push') >= 0) {
    const b = JSON.parse(opts.body);
    srv.pushes.push({ who, records: clone(b.records) });
    let applied = 0;
    const refused = [];
    for (const r of b.records) {
      const why = srv.refuse ? srv.refuse(r, who) : null;
      if (why === 'stale') {
        const s = srv.get(r.store, r.id);
        refused.push({ store: r.store, id: r.id, reason: 'stale', server: s ? { data: clone(s.data), updatedAt: s.data.updatedAt, rev: s.rev } : undefined });
        continue;
      }
      if (why) { refused.push({ store: r.store, id: r.id, reason: why }); continue; }
      srv.add(r.store, r.id, Object.assign(clone(r.data), { _by: who }));
      applied++;
    }
    const body = { ok: true, applied, rejected: refused.length, refused, maxRev: srv.rev };
    if (b.records.length === 1 && applied === 0 && refused.length) {
      return Promise.resolve(res(403, Object.assign({}, body, { error: 'role not permitted to write this record' })));
    }
    return Promise.resolve(res(200, body));
  }
  if (u.indexOf('/upload') >= 0) return Promise.resolve(res(200, { url: 'https://photos.example/p.jpg' }));
  return Promise.resolve(res(200, { ok: true }));
}

/* ---- a device, and the page on it ---------------------------------------------------------------------------------
 * `dev` holds the browser's storage: localStorage (`ls`) and IndexedDB (`dbs`). load(dev, srv) runs the page's three
 * files on it; load() again on the same `dev` is a reload. `o.src` replaces a file's source (the mutants). */
function device(ls, dbs) { return { ls: ls || {}, dbs: dbs || {} }; }
// The page's clock, `ms` ahead of the real one (a PC whose clock is wrong).
function aheadBy(ms) {
  return class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(Date.now() + ms); }
    static now() { return Date.now() + ms; }
  };
}
function load(dev, srv, o) {
  o = o || {};
  const writes = [];
  const store = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(dev.ls, k) ? dev.ls[k] : null),
    setItem: (k, v) => { if (dev.failSet && dev.failSet(String(k))) throw new Error('QuotaExceededError'); writes.push(String(k)); dev.ls[k] = String(v); },
    removeItem: (k) => { writes.push(String(k)); delete dev.ls[k]; },
  };
  const timers = new Set();
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    JSON, Math, Date: o.clockAhead ? aheadBy(o.clockAhead) : Date, Promise, Set, Map, Object, Array, Number, String, Error, TypeError, URL, RegExp,
    indexedDB: newIDB(dev.dbs),
    crypto: { getRandomValues(a) { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 4294967295); return a; } },
    setTimeout: (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); return clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; },
    clearInterval: (id) => { timers.delete(id); return clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    AbortController: undefined,
    PullApply: require(path.join(ROOT, 'v2', 'pullapply.js')),
    fetch: (url, opts) => serve(srv, url, opts),
    S: { user: null, route: null, stack: [], cache: {} },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.localStorage = store;
  sandbox.addEventListener = () => {};
  const ctx = vm.createContext(sandbox);
  vm.runInContext((o.src && o.src.db) || SRC.db, ctx, { filename: 'v2/db.js' });
  vm.runInContext((o.src && o.src.sync) || SRC.sync, ctx, { filename: 'v2/sync.js' });
  vm.runInContext((o.src && o.src.cache) || SRC.cache, ctx, { filename: 'v2/cache.js' });
  const h = {
    dev, srv, writes, sandbox,
    DB: vm.runInContext('DB', ctx),
    Sync: vm.runInContext('Sync', ctx),
    Cache: vm.runInContext('Cache', ctx),
    S: sandbox.S,
    stop: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); },
  };
  return h;
}
/* What Boot.start() does before anything else, on a build that has it: the old app's one-time hand-over, then the move
 * of a device from one shared copy to per-person copies. A build without one is judged on what it does without it.
 * Then Boot.enter(): a session stored on the device comes back (restoreSession) and that person's copy is opened
 * (Cache.scopeTo) before anything syncs; then wireSync(): Sync.start(), which wires local writes to the "to send" list. */
async function boot(h) {
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  if (typeof h.Sync.settleCopies === 'function') await h.Sync.settleCopies(h.Cache && h.Cache.KEEP_THROUGH_REBUILD);
  const back = typeof h.Sync.tokenUser === 'function' ? h.Sync.tokenUser() : '';
  if (back && (await h.DB.get('users', back))) {
    h.Sync.setActor(back);
    h.S.user = { id: back, name: back, role: ROLE[back] };
    await h.Cache.scopeTo(back);
  }
  h.Sync.start({});
  await settle(30);
}
/* A sign-in, as login.js and Boot.enter() do it: the server checks the PIN, the person becomes the one who signs local
 * edits, and their copy is opened before a store is read. Then the first sync, driven here rather than on a timer. */
async function signIn(h, uid, stores) {
  const r = await h.Sync.login(uid, '0000');
  if (!r || !r.user) throw new Error('the fake server did not sign ' + uid + ' in');
  h.Sync.setActor(uid);
  h.S.user = { id: uid, name: uid, role: ROLE[uid] };
  const scoped = await h.Cache.scopeTo(uid);
  await syncNow(h);
  if (stores) await h.Cache.load(stores);
  return scoped;
}
async function syncNow(h) {
  for (let i = 0; i < 12; i++) {
    await h.Sync.tick();
    await settle(10);
    const i2 = h.Sync.info();
    if (i2.status === 'synced' && i2.lastRev >= i2.tableMax && i2.tableMax > 0) {
      const again = h.srv.pushes.length;
      await h.Sync.tick(); await settle(10);
      if (h.srv.pushes.length === again) return;
    }
  }
}
// Boot.signOut(): the session ends, nobody signs edits, the screens' memory goes -- and the copy is handled as the
// sign-out switch says.
async function signOut(h, uid) {
  h.Sync.logout();
  h.Sync.setActor('');
  h.S.user = null;
  h.S.cache = {};
  if (typeof h.Cache.signedOut === 'function') await h.Cache.signedOut(uid, ROLE[uid]);
  await settle(20);
}

// The parts this round adds, asked for in a way that answers (emptily) on a build without them: on such a build each
// check below then reports red on its own instead of the whole run stopping at the first missing function.
const copiesOf = (h) => (typeof h.Sync.copies === 'function' ? h.Sync.copies() : {});
// A promise's outcome, or 'hung' if it has none within `ms`.
const within = (p, ms) => Promise.race([Promise.resolve(p).then(() => 'done', (e) => 'threw: ' + (e && e.message)),
  new Promise((r) => setTimeout(() => r('hung'), ms))]);
// The browser lost every delete still waiting on a tab (it was closed): nothing will finish them by itself.
const dropWaiting = (dbs) => { if (dbs.__waiting) Object.keys(dbs.__waiting).forEach((k) => { delete dbs.__waiting[k]; }); };
// db.js's own table of stores, as the page has it.
const vmStores = (h) => vm.runInContext('STORES', h.sandbox);
const dbOf = (h) => (typeof h.DB.name === 'function' ? h.DB.name() : '');
const nsOf = (c, uid) => ((c && c[uid] && c[uid].ns) || '');
const T0 = Date.now() - 3 * 86400000;
const card = (id, extra) => Object.assign({ id, busId: 'b1', problem: 'Brake noise ' + id, status: 'open', updatedAt: T0 }, extra || {});
const fleet = () => [
  { store: 'users', id: 'u-owner', rev: 1, data: { id: 'u-owner', name: 'Owner', role: 'owner', updatedAt: T0 } },
  { store: 'users', id: 'u-sup', rev: 2, data: { id: 'u-sup', name: 'Supervisor', role: 'supervisor', updatedAt: T0 } },
  { store: 'users', id: 'u-cond', rev: 3, data: { id: 'u-cond', name: 'Conductor', role: 'conductor', updatedAt: T0 } },
  { store: 'buses', id: 'b1', rev: 4, data: { id: 'b1', regNo: 'RJ14 PB 1001', updatedAt: T0 } },
  { store: 'jobcards', id: 'j1', rev: 5, data: card('j1') },
  { store: 'jobcards', id: 'j2', rev: 6, data: card('j2') },
  { store: 'jobcards', id: 'j3', rev: 7, data: card('j3') },
  { store: 'crewnotes', id: 'n1', rev: 8, data: { id: 'n1', crewId: 'd1', text: 'about a driver', updatedAt: T0 }, only: ['u-owner', 'u-sup'] },
  { store: 'vendors', id: 'v1', rev: 9, data: { id: 'v1', name: 'Shree Auto', updatedAt: T0 } },
  { store: 'digest', id: 'dg1', rev: 10, data: { id: 'dg1', week: '2026-W47', text: 'the managers\' Monday summary', updatedAt: T0 }, only: ['u-owner', 'u-sup'] },
];
const CLOSE_REFUSAL = 'job needs before and after photos (or a vendor bill) to close';
const refuseClose = (r) => (r.store === 'jobcards' && r.data && r.data.status === 'done' && !(r.data.afterPhotos || []).length ? CLOSE_REFUSAL : null);
const pendingOf = (h) => JSON.parse(JSON.stringify(h.Sync.info().pending));
const keysPushed = (srv, who) => [].concat.apply([], srv.pushes.filter((p) => !who || p.who === who).map((p) => p.records.map((r) => r.store + '|' + r.id)));

(async () => {
  /* ===== A3, the report's measured run: owner with a refused card -> sign out -> supervisor signs in ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    srv.refuse = refuseClose;
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['jobcards', 'crewnotes']);
    // The owner closes j1 without photos, and notes something on j2, in one go: one batch. The server takes j2 and
    // refuses j1. (A batch, as in the audit's run: refused alone, today's build drops the record from its list.)
    const j1 = await h.DB.get('jobcards', 'j1');
    j1.status = 'done'; j1.closedAt = Date.now();
    await h.DB.put('jobcards', j1);
    const j2 = await h.DB.get('jobcards', 'j2');
    j2.remark = 'waiting for the part';
    await h.DB.put('jobcards', j2);
    await syncNow(h);
    const refusedForOwner = h.Sync.info().quarantined;
    await signOut(h, 'u-owner');
    await signIn(h, 'u-sup', ['jobcards', 'crewnotes', 'vendors']);
    const cards = h.S.cache.jobcards;
    check('A3 1. one refused card of the owner\'s does not seal the job cards for the supervisor who signs in next: his '
      + 'list is read, and it holds his three cards', refusedForOwner === 1 && Array.isArray(cards) && cards.length === 3
      && h.Cache.unread().length === 0,
    JSON.stringify({ refusedForOwner, cards: cards && cards.map((c) => c.id + ':' + c.status), unread: h.Cache.unread() }));
    const supJ1 = (cards || []).find((c) => c.id === 'j1');
    check('...and what he sees of j1 is the server\'s card, not the owner\'s refused change', !!supJ1 && supJ1.status === 'open',
      JSON.stringify(supJ1));
    check('...and nothing the supervisor\'s sign-in sent was the owner\'s', keysPushed(srv, 'u-sup').indexOf('jobcards|j1') < 0,
      'the supervisor sent ' + JSON.stringify(keysPushed(srv, 'u-sup')));
    await signOut(h, 'u-sup');
    await signIn(h, 'u-owner', ['jobcards']);
    const back = (h.S.cache.jobcards || []).find((c) => c.id === 'j1');
    check('A3 2. the owner signs back in: his refused card is still waiting for him, with his change, as refused',
      h.Sync.info().quarantined === 1 && h.Sync.info().pending >= 1 && !!back && back.status === 'done',
      JSON.stringify({ info: { quarantined: h.Sync.info().quarantined, pending: h.Sync.info().pending, reasons: h.Sync.info().reasons }, j1: back }));
    h.stop();
  }

  /* ===== A3, a returning person downloads nothing again ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    const ownerAt = h.Sync.info().lastRev;
    await signOut(h, 'u-owner');
    await signIn(h, 'u-sup');
    srv.add('vendors', 'v2', { name: 'New since', updatedAt: Date.now() });       // one record saved meanwhile
    await signOut(h, 'u-sup');
    const n = srv.pulls.length;
    await signIn(h, 'u-owner');
    const mine = srv.pulls.slice(n).filter((p) => p.who === 'u-owner');
    const got = mine.reduce((s, p) => s + p.got, 0);
    check('A3 3. the owner comes back to the device: his first pull starts from his own cursor, not from 0, and brings '
      + 'only what is new', ownerAt > 0 && mine.length > 0 && mine[0].since === ownerAt && got === 1,
    JSON.stringify({ ownerCursorWhenHeLeft: ownerAt, hisPullsNow: mine }));
    h.stop();
  }

  /* ===== nobody reads another person's rows ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['crewnotes']);
    const ownerHad = (h.S.cache.crewnotes || []).length;
    await signOut(h, 'u-owner');
    await signIn(h, 'u-cond', ['crewnotes', 'users']);
    const raw = await h.DB.all('crewnotes');
    check('A3 4. a conductor signing in after the owner reads none of the owner\'s rows: the crew note is in neither his '
      + 'screens\' memory nor the database he reads (REV-AUTH F1 still holds)', ownerHad === 1
      && !(h.S.cache.crewnotes || []).length && !raw.length,
    JSON.stringify({ ownerHad, inMemory: h.S.cache.crewnotes, onDisk: raw }));
    // And over EVERY store: read them all into memory, and look for the rows only the owner was sent.
    const all = Object.keys(vmStores(h));
    await h.Cache.load(all);
    const leaked = [];
    all.forEach((st) => (h.S.cache[st] || []).forEach((r) => { if (r && (r.id === 'n1' || r.id === 'dg1')) leaked.push(st + '|' + r.id); }));
    const disk = [].concat(idsIn(dev, dbOf(h), 'crewnotes'), idsIn(dev, dbOf(h), 'digest'));
    check('...nor in ANY store of his memory or of the database he reads, read whole', !leaked.length && !disk.length && all.length > 30,
      JSON.stringify({ leaked, disk, stores: all.length }));
    h.stop();
  }

  /* ===== nobody's unsent work is wiped or sealed by a hand-over ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['vendors']);
    srv.down = true;                                  // the owner adds a vendor with the server out of reach
    await h.DB.put('vendors', { id: 'v-owner', name: 'Added by the owner, unsent' });
    await settle(20);
    await h.Sync.tick();
    await signOut(h, 'u-owner');
    srv.down = false;
    await signIn(h, 'u-sup', ['vendors']);
    const supVendors = h.S.cache.vendors;
    check('A3 5. the owner\'s unsent vendor neither seals nor joins the supervisor\'s vendors: his list is read and is '
      + 'exactly the server\'s', Array.isArray(supVendors) && supVendors.map((v) => v.id).sort().join(',') === 'v1'
      && h.Cache.unread().indexOf('vendors') < 0 && keysPushed(srv).indexOf('vendors|v-owner') < 0,
    JSON.stringify({ vendors: supVendors && supVendors.map((v) => v.id), unread: h.Cache.unread(), pushed: keysPushed(srv) }));
    await signOut(h, 'u-sup');
    await signIn(h, 'u-owner');
    check('...and when the owner signs back in, his vendor goes, under his name', keysPushed(srv, 'u-owner').indexOf('vendors|v-owner') >= 0
      && !!srv.get('vendors', 'v-owner') && srv.get('vendors', 'v-owner').data._by === 'u-owner',
    JSON.stringify({ pushes: srv.pushes.map((p) => p.who + ':' + p.records.map((r) => r.id).join(',')) }));
    h.stop();
  }

  /* ===== same refusal, two fates ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['jobcards']);
    srv.refuse = refuseClose;
    const j2 = await h.DB.get('jobcards', 'j2');
    j2.status = 'done';
    await h.DB.put('jobcards', j2);                   // ONE record on the list, so the server answers 403
    await syncNow(h);
    const i = h.Sync.info();
    check('TWO FATES 1. a refused record pushed on its own stays on its author\'s list, refused with the server\'s own '
      + 'reason -- as it does when refused inside a batch', i.pending === 1 && i.quarantined === 1 && i.reasons.indexOf(CLOSE_REFUSAL) >= 0,
    JSON.stringify({ pending: i.pending, quarantined: i.quarantined, reasons: i.reasons }));
    h.stop();
  }
  {
    // A STALE refusal of one record: the server holds a later copy (changed on another device), so it refuses this
    // device's older one and sends its own back; the device puts its change on top and sends again.
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['jobcards']);
    srv.add('jobcards', 'j3', Object.assign(card('j3'), { priority: 'high', remark: 'changed on another device', updatedAt: Date.now() + 60000 }));
    let stale = 0;
    srv.refuse = (r) => {
      const s = srv.get(r.store, r.id);
      if (s && Number(r.data.updatedAt) <= Number(s.data.updatedAt)) { stale++; return 'stale'; }
      return null;
    };
    const j3 = await h.DB.get('jobcards', 'j3');
    j3.problem = 'Brake noise j3, pads changed';
    await h.DB.put('jobcards', j3);                   // ONE record, and stale: the server answers 403
    for (let k = 0; k < 5; k++) { await h.Sync.tick(); await settle(10); }
    const sj3 = srv.get('jobcards', 'j3').data;
    check('TWO FATES 2. a STALE record pushed on its own is re-applied over the server\'s copy and sent again, as one '
      + 'inside a batch is: both changes reach the server', stale >= 1 && /pads changed/.test(sj3.problem)
      && sj3.remark === 'changed on another device' && h.Sync.info().pending === 0 && h.Sync.info().quarantined === 0,
    JSON.stringify({ stale, server: sj3, pending: h.Sync.info().pending, quarantined: h.Sync.info().quarantined, reasons: h.Sync.info().reasons }));
    h.stop();
  }

  /* ===== a refused record: its author can fix it, or discard it ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    srv.refuse = refuseClose;
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['jobcards']);
    const j1 = await h.DB.get('jobcards', 'j1');
    j1.status = 'done';
    await h.DB.put('jobcards', j1);
    const j2 = await h.DB.get('jobcards', 'j2');
    j2.status = 'done';
    await h.DB.put('jobcards', j2);
    await syncNow(h);
    const listed = typeof h.Sync.refused === 'function' ? h.Sync.refused() : null;
    check('A3 6. each refused record is named, one by one, with the server\'s reason', Array.isArray(listed)
      && listed.map((x) => x.key).sort().join(',') === 'jobcards|j1,jobcards|j2' && listed.every((x) => x.reason === CLOSE_REFUSAL),
    JSON.stringify(listed));
    // Fixed: the after photo goes on and the card is saved again. It is sent again, and taken.
    const fix = await h.DB.get('jobcards', 'j1');
    fix.afterPhotos = ['https://photos.example/after.jpg'];
    await h.DB.put('jobcards', fix);
    await syncNow(h);
    check('A3 7. a refused card that its author fixes and saves again is sent again, and the server takes it',
      !!srv.get('jobcards', 'j1') && srv.get('jobcards', 'j1').data.status === 'done', JSON.stringify(srv.get('jobcards', 'j1')));
    // Discarded: off the list, nothing sent, and the server's card comes back on this device.
    const before = srv.pushes.length;
    const ok = typeof h.Sync.discard === 'function' ? await h.Sync.discard('jobcards|j2') : false;
    await syncNow(h);
    await h.Cache.load(['jobcards']);
    const local = await h.DB.get('jobcards', 'j2');
    check('A3 8. its author can discard a refused change: it leaves the list, nothing is sent, and the server\'s card '
      + 'is back on the device', ok === true && h.Sync.info().pending === 0 && h.Sync.info().quarantined === 0
      && keysPushed({ pushes: srv.pushes.slice(before) }).indexOf('jobcards|j2') < 0 && !!local && local.status === 'open',
    JSON.stringify({ ok, info: { pending: h.Sync.info().pending, quarantined: h.Sync.info().quarantined }, local }));
    h.stop();
  }

  /* ===== a device in today's layout moves to per-person copies and loses nothing ===== */
  {
    // What the live build (0965f96) leaves on the office PC after the owner's refused card and a supervisor's
    // sign-in that was held: ONE copy (garage-saathi-v2), marked as the owner's, ONE list with both people's work.
    const dev = device({
      v2ReplicaFor: 'u-owner',
      v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
      v2Outbox: JSON.stringify(['jobcards|j1', 'fuel|f-sup']),
      v2OutboxBy: JSON.stringify({ 'jobcards|j1': 'u-owner', 'fuel|f-sup': 'u-sup' }),
      v2Quarantine: JSON.stringify({ 'jobcards|j1': { at: 1, status: 403, reason: CLOSE_REFUSAL } }),
      v2LastRev: '9', v2LastRevDeferred: '9', v2TableMax: '9', v2PullScope: 'full:v2',
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1', v2DeviceId: 'dev-office',
    });
    const srv = newServer(fleet());
    srv.refuse = refuseClose;
    const h0 = load(dev, srv);
    // The shared copy's rows: the server's, plus the two unsent records.
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    await h0.DB.putRaw('jobcards', card('j1', { status: 'done', closedAt: Date.now(), updatedAt: Date.now() }));
    await h0.DB.putRaw('fuel', { id: 'f-sup', busId: 'b1', litres: 120, at: Date.now(), updatedAt: Date.now() });
    h0.stop();
    const h = load(dev, srv);                        // this build opens on that device
    await boot(h);
    await signIn(h, 'u-sup', ['jobcards', 'fuel']);
    check('MIGRATION 1. the supervisor signs in on a device that held one shared copy: his lists are read (nothing '
      + 'sealed), and his unsent fill goes, under his name', h.Cache.unread().length === 0 && Array.isArray(h.S.cache.jobcards)
      && h.S.cache.jobcards.length === 3 && !!srv.get('fuel', 'f-sup') && srv.get('fuel', 'f-sup').data._by === 'u-sup',
    JSON.stringify({ unread: h.Cache.unread(), cards: h.S.cache.jobcards && h.S.cache.jobcards.length, fill: srv.get('fuel', 'f-sup') }));
    check('...and he did not send, or see, the owner\'s refused card', keysPushed(srv).indexOf('jobcards|j1') < 0
      && ((h.S.cache.jobcards || []).find((c) => c.id === 'j1') || {}).status === 'open', JSON.stringify(keysPushed(srv)));
    await signOut(h, 'u-sup');
    await signIn(h, 'u-owner', ['jobcards']);
    const j1 = (h.S.cache.jobcards || []).find((c) => c.id === 'j1');
    // Two people used this device, so the copy marked as the owner's is not given to him as it stood: it is emptied
    // but for his own waiting and refused work, and he downloads it once (MIGRATION 3 says why).
    check('MIGRATION 2. the owner signs in: his refused card is still on his list, refused, with his change -- and, the '
      + 'device having had a second person on it, his copy is read again from the start, once', h.Sync.info().quarantined === 1
      && !!j1 && j1.status === 'done' && srv.pulls.some((p) => p.who === 'u-owner' && p.since === 0 && !p.only),
    JSON.stringify({ quarantined: h.Sync.info().quarantined, j1, ownerPulls: srv.pulls.filter((p) => p.who === 'u-owner') }));
    h.stop();
  }

  /* ===== a first copy that a SECOND person filled is not given to the first as it stands (the audit, 24 Nov) =====
   * What the live build leaves when a conductor's unsent check-in held the hand-over and the owner then signed in: the
   * copy is still marked as the conductor's, and it holds what the server sends the OWNER (here a crew note and the
   * Monday summary, sent to owner and supervisor only). Measured on the 100-bus copy: a mechanic's copy, adopted as it
   * stood, held 114 crew records and about 38,400 GPS events. Any trace of a second person on the device makes the copy of
   * unknown provenance; each trace is tried here on its own. */
  {
    const traces = {
      recent: { 'gs-recent': JSON.stringify(['u-owner', 'u-cond']) },
      session: { v2Token: 'u-owner.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig' },
      signer: { v2SyncActor: 'u-owner' },
      work: { v2Outbox: JSON.stringify(['attendance|a-cond', 'vendors|v-own']),
              v2OutboxBy: JSON.stringify({ 'attendance|a-cond': 'u-cond', 'vendors|v-own': 'u-owner' }) },
    };
    const out = {};
    for (const t of Object.keys(traces)) {
      const dev = device(Object.assign({
        v2ReplicaFor: 'u-cond',
        v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
        v2Outbox: JSON.stringify(['attendance|a-cond']),
        v2OutboxBy: JSON.stringify({ 'attendance|a-cond': 'u-cond' }),
        v2LastRev: '10', v2LastRevDeferred: '10', v2TableMax: '10', v2PullScope: 'full:v2',
        v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1', v2DeviceId: 'dev-yard',
      }, traces[t]));
      const srv = newServer(fleet());
      const h0 = load(dev, srv);
      for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));          // what the owner's sign-in fetched
      await h0.DB.putRaw('attendance', { id: 'a-cond', userId: 'u-cond', type: 'in', at: Date.now(), updatedAt: Date.now() });
      await h0.DB.putRaw('vendors', { id: 'v-own', name: 'Saved by the owner', updatedAt: Date.now() });
      h0.stop();
      const h = load(dev, srv);
      await boot(h);
      await signIn(h, 'u-cond');
      const all = Object.keys(vmStores(h));
      await h.Cache.load(all);
      const leaked = [];
      all.forEach((st) => (h.S.cache[st] || []).forEach((r) => { if (r && (r.id === 'n1' || r.id === 'dg1')) leaked.push('memory ' + st + '|' + r.id); }));
      ['crewnotes', 'digest'].forEach((st) => idsIn(dev, dbOf(h), st).forEach((id) => leaked.push('disk ' + st + '|' + id)));
      out[t] = { leaked, sent: !!srv.get('attendance', 'a-cond') && srv.get('attendance', 'a-cond').data._by === 'u-cond' };
      h.stop();
    }
    check('MIGRATION 3. a copy marked as the conductor\'s but filled by the owner\'s sign-in is not his as it stands: with '
      + 'any one trace of a second person on the device (recent names, a session, a signer, their work on the list) none '
      + 'of the owner\'s rows reach his memory or the database he reads -- and his own unsent check-in still goes, under '
      + 'him', Object.keys(out).length === 4 && Object.keys(out).every((t) => !out[t].leaked.length && out[t].sent),
    JSON.stringify(out));
  }
  {
    /* Nobody but the owner ever used this app here -- the old app keeps crew members' PINs on his PC all the same (it
     * keeps every PIN the server hands it when he signs in: measured, 164 on the 100-bus copy), and those say nothing
     * about who used the PC. The copy is his as it stands, and nothing is downloaded again. */
    const madeUp = () => String(1000 + Math.floor(Math.random() * 9000));
    const dev = device({
      v2ReplicaFor: 'u-owner',
      v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
      v2Outbox: JSON.stringify(['vendors|v-own']),
      v2OutboxBy: JSON.stringify({ 'vendors|v-own': 'u-owner' }),
      v2LastRev: '10', v2LastRevDeferred: '10', v2TableMax: '10', v2PullScope: 'full:v2',
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1', v2DeviceId: 'dev-owners-pc',
      v2ReadAgain: '1',      // what every copy reads again once, behind the cursor, is test_v2_own_state.js 8's; here, the move's own rule
      'gs-recent': JSON.stringify(['u-owner']), creds: JSON.stringify({ 'u-d1': madeUp(), 'u-p7': madeUp(), 'u-p8': madeUp() }),
    });
    const srv = newServer(fleet());
    const h0 = load(dev, srv);
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    await h0.DB.putRaw('vendors', { id: 'v-own', name: 'Saved by the owner, unsent', updatedAt: Date.now() });
    h0.stop();
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['jobcards', 'crewnotes']);
    check('MIGRATION 4. a PC nobody but the owner has used -- the old app\'s crew PINs on it notwithstanding -- keeps his '
      + 'copy as it stands: his cards and his crew note are there, his unsent vendor goes, and nothing is downloaded from '
      + 'the start', (h.S.cache.jobcards || []).length === 3 && (h.S.cache.crewnotes || []).length === 1
      && !!srv.get('vendors', 'v-own') && !srv.pulls.some((p) => p.who === 'u-owner' && p.since === 0 && !p.only),
    JSON.stringify({ cards: (h.S.cache.jobcards || []).length, notes: (h.S.cache.crewnotes || []).length, pulls: srv.pulls.filter((p) => p.who === 'u-owner') }));
    h.stop();
  }
  {
    // A move that stops half-way (here: the browser's storage full as the supervisor's list is written) leaves no
    // database that nothing on the device names: the next start makes the same one again, or removes it.
    const dev = device({
      v2ReplicaFor: 'u-owner',
      v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
      v2Outbox: JSON.stringify(['fuel|f-sup']), v2OutboxBy: JSON.stringify({ 'fuel|f-sup': 'u-sup' }),
      v2LastRev: '9', v2TableMax: '9', v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1',
    });
    const srv = newServer(fleet());
    const h0 = load(dev, srv);
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    await h0.DB.putRaw('fuel', { id: 'f-sup', busId: 'b1', litres: 120, at: Date.now(), updatedAt: Date.now() });
    h0.stop();
    dev.failSet = (k) => k === 'v2Outbox:u-sup';
    const h = load(dev, srv);
    const r = typeof h.Sync.settleCopies === 'function' ? await h.Sync.settleCopies(['users', 'outboxbase']) : 'no move';
    await settle(20);
    const named = new Set([].concat(Object.values(JSON.parse(dev.ls.v2Copies || '{}')).map((e) => e.db),
      JSON.parse(dev.ls.v2Doomed || '[]'), ['garage-saathi-v2']));
    const unnamed = Object.keys(dev.dbs).filter((n) => !named.has(n));
    check('MIGRATION 5. a move that stops half-way leaves no database that nothing on the device names',
      r === -1 && !unnamed.length && !dev.ls.v2CopiesMoved && JSON.parse(dev.ls.v2Outbox).indexOf('fuel|f-sup') >= 0,
      JSON.stringify({ r, unnamed, moved: dev.ls.v2CopiesMoved || null }));
    h.stop();
  }

  /* ===== a deploy that reaches the device file by file: this build's sync.js with the live db.js for one open =====
   * The service worker refreshes each file on its own, so an open can run a mix. With the live db.js nothing per person
   * can be done properly, so nothing per person may be done or recorded: no move, no copy, no copy's cursor -- and the
   * device reads nothing until the rest arrives. Then the whole build moves it, privacy step and all. */
  {
    check('SKEW 0. an older db.js -- this one without the copy contract -- is what the checks below run with',
      OLDER_DB !== SRC.db && !/copyContract/.test(OLDER_DB.replace(/\/\*[\s\S]*?\*\//g, '')), 'the contract line was not found in v2/db.js');
    // The audit's device pc2c: the conductor first (his check-in unsent), the owner after, under the live build.
    const dev = device({
      v2ReplicaFor: 'u-cond',
      v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
      v2Outbox: JSON.stringify(['attendance|a-cond']),
      v2OutboxBy: JSON.stringify({ 'attendance|a-cond': 'u-cond' }),
      v2LastRev: '10', v2LastRevDeferred: '10', v2TableMax: '10', v2PullScope: 'full:v2',
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1', v2DeviceId: 'dev-pc2c',
      'gs-recent': JSON.stringify(['u-owner', 'u-cond']),
    });
    const srv = newServer(fleet());
    const h0 = load(dev, srv);
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    await h0.DB.putRaw('attendance', { id: 'a-cond', userId: 'u-cond', type: 'in', at: Date.now(), updatedAt: Date.now() });
    h0.stop();
    const mixedOpen = load(dev, srv, { src: { db: OLDER_DB } });
    await boot(mixedOpen);
    const afterMixed = { moved: dev.ls.v2CopiesMoved || null, copies: dev.ls.v2Copies || null };
    mixedOpen.stop();
    const h = load(dev, srv);                         // the rest arrived
    await boot(h);
    await signIn(h, 'u-cond');
    const all = Object.keys(vmStores(h));
    await h.Cache.load(all);
    const leaked = [];
    all.forEach((st) => (h.S.cache[st] || []).forEach((r) => { if (r && (r.id === 'n1' || r.id === 'dg1')) leaked.push(st + '|' + r.id); }));
    check('SKEW 1. an open with this build\'s sync.js and an older db.js records no move and no copy; the next whole open '
      + 'moves the device WITH its privacy step: none of the owner\'s rows reach the conductor, and his check-in goes',
    !afterMixed.moved && !afterMixed.copies && /"mixed":true/.test(dev.ls.v2CopiesMoved || '') && !leaked.length
      && !!srv.get('attendance', 'a-cond'), JSON.stringify({ afterMixed, moved: dev.ls.v2CopiesMoved, leaked }));
    h.stop();
  }
  {
    // The audit's device pc2d: the owner's refused card on the shared copy, the supervisor still signed in when the
    // mixed open comes.
    const dev = device({
      v2ReplicaFor: 'u-owner',
      v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
      v2Outbox: JSON.stringify(['jobcards|j1']), v2OutboxBy: JSON.stringify({ 'jobcards|j1': 'u-owner' }),
      v2Quarantine: JSON.stringify({ 'jobcards|j1': { at: 1, status: 403, reason: CLOSE_REFUSAL } }),
      v2LastRev: '10', v2LastRevDeferred: '10', v2TableMax: '10', v2PullScope: 'full:v2',
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1', v2DeviceId: 'dev-pc2d',
      v2Token: 'u-sup.' + (Math.floor(Date.now() / 1000) + 6 * 3600) + '.sig', v2SyncActor: 'u-sup',
      'gs-recent': JSON.stringify(['u-sup', 'u-owner']),
    });
    const srv = newServer(fleet());
    srv.refuse = refuseClose;
    const h0 = load(dev, srv);
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    await h0.DB.putRaw('jobcards', card('j1', { status: 'done', closedAt: Date.now(), updatedAt: Date.now() }));
    h0.stop();
    const mixedOpen = load(dev, srv, { src: { db: OLDER_DB } });
    await boot(mixedOpen);                            // his session comes back with the page
    await mixedOpen.Cache.load(['jobcards', 'buses']);
    const why = typeof mixedOpen.Cache.unreadWhy === 'function' ? mixedOpen.Cache.unreadWhy() : {};
    const during = { scope: Object.keys(why).some((k) => why[k] === mixedOpen.Cache.UNKNOWN_SCOPE), cards: mixedOpen.S.cache.jobcards, unread: mixedOpen.Cache.unread(),
      copies: dev.ls.v2Copies || null, cursor: Object.keys(dev.ls).filter((k) => /:u-sup$/.test(k)), moved: dev.ls.v2CopiesMoved || null };
    mixedOpen.stop();
    const n = srv.pulls.length;
    const h = load(dev, srv);                         // the rest arrived; his session comes back again
    await boot(h);
    await syncNow(h);
    await h.Cache.load(['jobcards']);
    const mine = copiesOf(h)['u-sup'];
    check('SKEW 2. with the supervisor signed in during an open with an older db.js, the device reads nothing and says '
      + 'so, and records no copy and no cursor of his', during.scope === true && during.cards === undefined
      && during.unread.length > 0 && !during.copies && !during.cursor.length && !during.moved, JSON.stringify(during));
    check('...and once the rest arrives his copy is his own and fills from the start: his cards are there, read from 0',
      !!mine && mine.db !== 'garage-saathi-v2' && (h.S.cache.jobcards || []).length === 3
      && srv.pulls.slice(n).some((p) => p.who === 'u-sup' && p.since === 0), JSON.stringify({ mine, cards: (h.S.cache.jobcards || []).length, pulls: srv.pulls.slice(n) }));
    h.stop();
  }

  {
    // A sign-in during such an open is still a sign-in -- the session stands, and the device reads nothing.
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv, { src: { db: OLDER_DB } });
    await boot(h);
    const r = await h.Sync.login('u-cond', '0000');
    h.Sync.setActor('u-cond');
    h.S.user = { id: 'u-cond', name: 'u-cond', role: 'conductor' };
    const scoped = await h.Cache.scopeTo('u-cond');
    check('SKEW 3. a sign-in during an open out of step with db.js still signs the person in, and opens no copy: the '
      + 'device reads nothing until the rest arrives', !!(r && r.user) && h.Sync.info().authed === true
      && scoped.action === 'unscoped' && !dev.ls.v2Copies && !dev.ls.v2CopiesMoved,
    JSON.stringify({ r, authed: h.Sync.info().authed, scoped: scoped.action, copies: dev.ls.v2Copies || null }));
    h.stop();
  }
  {
    /* After the device has moved, an older db.js again: a deploy rolled back, arriving file by file. Nobody's copy
     * opens -- this db.js could not open it, and every save and page would go to the first database while the copy's
     * cursor moved on -- and nothing new is recorded. */
    const dev = device();
    const srv = newServer(fleet());
    const h0 = load(dev, srv);
    await boot(h0);
    await signIn(h0, 'u-owner'); await signOut(h0, 'u-owner');
    h0.stop();
    const before = dev.ls.v2Copies;
    const h = load(dev, srv, { src: { db: OLDER_DB } });
    await boot(h);
    await signIn(h, 'u-sup');
    const supNames = Object.keys(dev.ls).filter((k) => /:u-sup$/.test(k));
    check('SKEW 5. on a device that has moved, an open with an older db.js opens nobody\'s copy and records none: the '
      + 'supervisor signing in then reads nothing, and no copy or cursor of his is written', !!dev.ls.v2CopiesMoved
      && dev.ls.v2Copies === before && !supNames.length && (h.Cache.unread() || []).length >= 0 && h.S.cache.jobcards === undefined,
    JSON.stringify({ copies: dev.ls.v2Copies, before, supNames, cards: h.S.cache.jobcards }));
    h.stop();
  }
  if (LIST) {
    // With a role on the sign-out list, a sign-out during such an open removes nothing and forgets nothing.
    const dev = device({
      v2ReplicaFor: 'u-owner',
      v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
      v2LastRev: '10', v2LastRevDeferred: '10', v2TableMax: '10', v2PullScope: 'full:v2',
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1',
    });
    const srv = newServer(fleet());
    const h0 = load(dev, srv);
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    h0.stop();
    const h = load(dev, srv, { src: { db: OLDER_DB, cache: listing(['owner']) } });
    await boot(h);
    await signIn(h, 'u-owner');
    const kept = () => JSON.stringify(Object.keys(dev.ls).filter((k) => k !== 'v2Token' && k !== 'v2SyncActor').sort());  // the session goes at any sign-out
    const before = kept();
    await signOut(h, 'u-owner');
    check('SKEW 4. with the owner\'s role on the list, his sign-out during an open out of step with db.js removes nothing '
      + 'and forgets nothing: his copy is still the one marked his, whole', dev.ls.v2ReplicaFor === 'u-owner'
      && !dev.ls.v2Anon && !dev.ls.v2FirstRetired && kept() === before
      && idsIn(dev, 'garage-saathi-v2', 'jobcards').length === 3,
    JSON.stringify({ replica: dev.ls.v2ReplicaFor, anon: dev.ls.v2Anon || null, retired: dev.ls.v2FirstRetired || null,
      lost: JSON.parse(before).filter((k) => !(k in dev.ls)) }));
    h.stop();
  }
  {
    // A move that stopped half-way is done whole at the next start -- and nobody's copy opens before that: a copy
    // opened first would make its person the device's own at the move, and the move would then take the first
    // person's refused card off their list and out of the database.
    const dev = device({
      v2ReplicaFor: 'u-owner',
      v2OwnState: JSON.stringify({ at: 1, keys: 0, session: false, reread: 0, settled: true }),
      v2Outbox: JSON.stringify(['jobcards|j1', 'fuel|f-sup']),
      v2OutboxBy: JSON.stringify({ 'jobcards|j1': 'u-owner', 'fuel|f-sup': 'u-sup' }),
      v2Quarantine: JSON.stringify({ 'jobcards|j1': { at: 1, status: 403, reason: CLOSE_REFUSAL } }),
      v2LastRev: '9', v2LastRevDeferred: '9', v2TableMax: '9', v2PullScope: 'full:v2',
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1',
    });
    const srv = newServer(fleet());
    srv.refuse = refuseClose;
    const h0 = load(dev, srv);
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    await h0.DB.putRaw('jobcards', card('j1', { status: 'done', closedAt: Date.now(), updatedAt: Date.now() }));
    await h0.DB.putRaw('fuel', { id: 'f-sup', busId: 'b1', litres: 120, at: Date.now(), updatedAt: Date.now() });
    h0.stop();
    dev.failSet = (k) => k === 'v2Outbox:u-sup';      // the browser's storage full, half-way through the move
    const h1 = load(dev, srv);
    await boot(h1);
    dev.failSet = null;
    await signIn(h1, 'u-sup');                        // before the move has been done whole
    const between = { moved: dev.ls.v2CopiesMoved || null, replica: dev.ls.v2ReplicaFor };
    await signOut(h1, 'u-sup');
    h1.stop();
    const h2 = load(dev, srv);                        // the next start
    await boot(h2);
    await signIn(h2, 'u-owner', ['jobcards']);
    const j1 = (h2.S.cache.jobcards || []).find((c) => c.id === 'j1');
    check('MIGRATION 6. after a move that stopped half-way, a sign-in opens no copy until the move has been done whole; '
      + 'then the owner\'s refused card is still his, refused, with his change, and the supervisor\'s fill went under him',
    !between.moved && between.replica === 'u-owner' && h2.Sync.info().quarantined === 1 && !!j1 && j1.status === 'done'
      && !!srv.get('fuel', 'f-sup') && srv.get('fuel', 'f-sup').data._by === 'u-sup',
    JSON.stringify({ between, quarantined: h2.Sync.info().quarantined, j1, fill: srv.get('fuel', 'f-sup') }));
    h2.stop();
  }

  /* ===== a copy holding unsent or refused work is never evicted ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    srv.refuse = (r, who) => (who === 'u-store' && r.store === 'jobcards' ? 'role may not write this store' : null);
    const h = load(dev, srv);
    await boot(h);
    // The storekeeper leaves a refused record; then eight more people use the device, one after another.
    await signIn(h, 'u-store', ['jobcards']);
    const c = await h.DB.get('jobcards', 'j3');
    c.remark = 'store wrote this';
    await h.DB.put('jobcards', c);
    await syncNow(h);
    const refused = h.Sync.info().quarantined;
    await signOut(h, 'u-store');
    const people = ['u-owner', 'u-sup', 'u-cond', 'u-off', 'u-m1', 'u-d1', 'u-p7', 'u-p8'];
    for (const p of people) { await signIn(h, p); await signOut(h, p); }
    const copies = typeof h.Sync.copies === 'function' ? h.Sync.copies() : null;
    const MAX = h.Cache.MAX_COPIES || (h.Sync.MAX_COPIES);
    const names = copies ? Object.keys(copies) : [];
    check('EVICTION 1. after nine people on one device, at most MAX_COPIES copies are kept, the oldest-used went first, '
      + 'and the storekeeper\'s copy, which holds a refused record, is still there with it', refused === 1 && !!copies && !!MAX
      && names.length <= MAX && names.indexOf('u-store') >= 0 && names.indexOf('u-owner') < 0 && names.indexOf('u-p8') >= 0,
    JSON.stringify({ refused, MAX, copies: names }));
    const storeDb = copies && copies['u-store'] && copies['u-store'].db;
    check('...and its database is on the device, with the storekeeper\'s change still in it', !!storeDb
      && (rowIn(dev, storeDb, 'jobcards', 'j3') || {}).remark === 'store wrote this'
      && Object.keys(dev.dbs).length <= MAX + 0, JSON.stringify({ storeDb, dbs: Object.keys(dev.dbs) }));
    await signIn(h, 'u-store');
    check('...and the storekeeper, signing in again, still finds it refused on his list', h.Sync.info().quarantined === 1,
      JSON.stringify(h.Sync.info().reasons));
    h.stop();
  }

  /* ===== ...nor a copy another tab still has open; and a copy that was removed is never given its old name again ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    const people = ['u-owner', 'u-sup', 'u-cond', 'u-off', 'u-m1', 'u-d1'];
    for (const p of people) { await signIn(h, p); await signOut(h, p); }
    const before = copiesOf(h);
    if (!before['u-owner'] || !before['u-sup']) { before['u-owner'] = before['u-owner'] || {}; before['u-sup'] = before['u-sup'] || {}; }
    // Another tab of this browser has the owner's copy open (it marks it every tick), and the supervisor's is the
    // next-oldest. Two more people sign in here.
    dev.ls['v2Live:' + before['u-owner'].db] = String(Date.now());
    await signIn(h, 'u-p7'); await signOut(h, 'u-p7');
    const mid = copiesOf(h);
    check('EVICTION 2. a copy another tab still has open is not removed, however old: the next-oldest goes instead',
      !!mid['u-owner'] && !mid['u-sup'] && !!dev.dbs[before['u-owner'].db], JSON.stringify(Object.keys(mid)));
    delete dev.ls['v2Live:' + before['u-owner'].db];
    await signIn(h, 'u-p8'); await signOut(h, 'u-p8');
    const gone = copiesOf(h);
    await signIn(h, 'u-owner'); await signOut(h, 'u-owner');
    await signIn(h, 'u-sup');
    const back = copiesOf(h);
    check('EVICTION 3. once that tab let go the owner\'s copy went too, and coming back he -- and the supervisor, whose '
      + 'copy went first -- each get a database never used before: a removal still waiting on another tab can never land '
      + 'on a new copy', !gone['u-owner'] && !!back['u-owner'] && back['u-owner'].db !== before['u-owner'].db
      && !!back['u-sup'] && back['u-sup'].db !== before['u-sup'].db,
    JSON.stringify({ owner: [before['u-owner'].db, back['u-owner'] && back['u-owner'].db], sup: [before['u-sup'].db, back['u-sup'] && back['u-sup'].db] }));
    h.stop();
  }

  /* ===== a tab whose copy another tab removed never makes it again ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const tab1 = load(dev, srv);
    await boot(tab1);
    await signIn(tab1, 'u-owner');
    const ownerDb = dbOf(tab1);
    dev.ls['v2Live:' + ownerDb] = '1';           // tab1 has gone quiet: a background tab the browser froze --
    tab1.stop();                                 // frozen for real: its timers stop, so it beats no more
    const tab2 = load(dev, srv);
    await boot(tab2);
    for (const p of ['u-sup', 'u-cond', 'u-off', 'u-m1', 'u-d1', 'u-p7']) {
      await signIn(tab2, p); await signOut(tab2, p);
      dev.ls['v2Live:' + ownerDb] = '1';
    }
    const removed = !copiesOf(tab2)['u-owner'] && !dev.dbs[ownerDb];
    srv.down = true;
    const saved = await tab1.DB.put('vendors', { id: 'v-zombie', name: 'Saved in the frozen tab' }).then(() => 'saved', (e) => 'refused: ' + e.message);
    check('EVICTION 4. a frozen tab whose copy another tab removed does not make it again: its next save fails, and '
      + 'says so, instead of landing in a new empty database nobody will ever send from', removed && /^refused/.test(saved)
      && !dev.dbs[ownerDb], JSON.stringify({ removed, saved, remade: !!dev.dbs[ownerDb] }));
    tab1.stop(); tab2.stop();
  }

  /* ===== whose copy goes at sign-out: one list of roles, shipped empty (the audit session's decision, 24 Nov) ===== */
  {
    check('SWITCH 0. whose copy is removed when they sign out is one list of roles, REMOVE_ON_SIGN_OUT in v2/cache.js, '
      + 'and it ships empty', !!LIST && LIST[1].trim() === '', LIST ? LIST[0] : 'no such constant');
    // As shipped: nobody's copy goes.
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    const kept = {};
    for (const uid of ['u-owner', 'u-sup', 'u-cond']) {
      await signIn(h, uid);
      const db = dbOf(h);
      await signOut(h, uid);
      kept[uid] = !!copiesOf(h)[uid] && !!dev.dbs[db] && idsIn(dev, db, 'jobcards').length === 3;
    }
    const n = srv.pulls.length;
    await signIn(h, 'u-owner', ['jobcards']);
    check('SWITCH 1. as shipped, a sign-out removes nothing: the owner\'s, the supervisor\'s and the conductor\'s copies '
      + 'are all still on the device, whole, and the owner coming back downloads nothing from the start',
    Object.keys(kept).length === 3 && Object.keys(kept).every((u) => kept[u]) && !srv.pulls.slice(n).some((p) => p.since === 0),
    JSON.stringify({ kept, pulls: srv.pulls.slice(n) }));
    h.stop();
  }
  if (LIST) {
    // The owner's role on the list, and nothing of his only on this device.
    {
      const dev = device();
      const srv = newServer(fleet());
      const h = load(dev, srv, { src: { cache: listing(['owner']) } });
      await boot(h);
      await signIn(h, 'u-owner', ['jobcards']);
      const ownerDb = dbOf(h);
      await signOut(h, 'u-owner');
      const holding = Object.keys(dev.dbs).filter((d) => ['jobcards', 'crewnotes', 'digest', 'vendors', 'buses']
        .some((st) => idsIn(dev, d, st).length));
      const names = Object.keys(dev.ls).filter((k) => /:u-owner$/.test(k) || k === 'v2Live:' + ownerDb);
      check('SWITCH 2. with the owner\'s role on the list and nothing of his only on this device, his sign-out removes '
        + 'his copy: off the record, its database gone, none of his rows in any database on the device, none of his '
        + 'names left', !copiesOf(h)['u-owner'] && !dev.dbs[ownerDb] && !holding.length && !names.length,
      JSON.stringify({ copies: copiesOf(h), stillThere: !!dev.dbs[ownerDb], holding, names }));
      // What the sign-in screen reads while nobody is signed in (v2/login.js: users and meta, and nothing else).
      const open = dbOf(h);
      await h.Cache.load(['users', 'meta']);
      const shapes = (h.S.cache.users || []).map((u) => Object.keys(u).sort().join(','));
      const nobodys = !Object.keys(copiesOf(h)).some((u) => copiesOf(h)[u].db === open);
      check('...and the sign-in screen still has every name to show, and only names (id, name, role), from a database '
        + 'that is nobody\'s', open !== ownerDb && nobodys && (h.S.cache.users || []).length === 3
        && shapes.every((x) => x === 'id,name,role,updatedAt')
        && Object.keys(h.S.cache).every((k) => k === 'users' || k === 'meta'),
      JSON.stringify({ open, nobodys, users: h.S.cache.users, inMemory: Object.keys(h.S.cache) }));
      // The page reloaded while nobody is signed in: it opens the names, not an empty first database.
      const again = load(dev, srv, { src: { cache: listing(['owner']) } });
      await boot(again);
      await again.Cache.load(['users', 'meta']);
      check('...and a page opened while nobody is signed in reads those names, and nothing else',
        dbOf(again) === open && (again.S.cache.users || []).length === 3
        && Object.keys(again.S.cache).every((k) => k === 'users' || k === 'meta'),
      JSON.stringify({ db: dbOf(again), open, users: again.S.cache.users, inMemory: Object.keys(again.S.cache) }));
      again.stop();
      const n = srv.pulls.length;
      await signIn(h, 'u-owner', ['jobcards']);
      check('...his next sign-in downloads his copy again, from the start, into a database never used before -- and '
        + 'the database the sign-in screen read is gone, with nothing left to remove',
      srv.pulls.slice(n).some((p) => p.who === 'u-owner' && p.since === 0) && dbOf(h) !== ownerDb && dbOf(h) !== open
        && (h.S.cache.jobcards || []).length === 3 && !dev.dbs[open] && JSON.parse(dev.ls.v2Doomed || '[]').length === 0,
      JSON.stringify({ pulls: srv.pulls.slice(n), db: dbOf(h), openStill: !!dev.dbs[open], doomed: dev.ls.v2Doomed }));
      await signOut(h, 'u-owner');
      await signIn(h, 'u-sup');
      const supDb = dbOf(h);
      await signOut(h, 'u-sup');
      check('...a role that is not on the list keeps its copy: the supervisor\'s is whole after his sign-out',
        !!copiesOf(h)['u-sup'] && idsIn(dev, supDb, 'jobcards').length === 3 && idsIn(dev, supDb, 'crewnotes').length === 1,
        JSON.stringify(copiesOf(h)));
      h.stop();
    }
    // The owner's role on the list, and something of his that exists only on this device.
    {
      const whole = {}, then = {};
      for (const kind of ['unsent', 'refused', 'photo']) {
        const dev = device();
        const srv = newServer(fleet());
        srv.refuse = refuseClose;
        const h = load(dev, srv, { src: { cache: listing(['owner']) } });
        await boot(h);
        await signIn(h, 'u-owner', ['jobcards']);
        const ownerDb = dbOf(h);
        if (kind === 'unsent') { srv.down = true; await h.DB.put('vendors', { id: 'v-only-here', name: 'Not sent yet' }); }
        if (kind === 'refused') {
          const j1 = clone((h.S.cache.jobcards || []).find((r) => r.id === 'j1'));
          await h.DB.put('jobcards', Object.assign(j1, { status: 'done' }));
          await syncNow(h);
        }
        if (kind === 'photo') { srv.down = true; h.Sync.queuePhoto('jobcards', 'j2', 'billPhotos', 'data:image/jpeg;base64,AAAA'); }
        await settle(20);
        await signOut(h, 'u-owner');
        const c = copiesOf(h);
        whole[kind] = !!c['u-owner'] && c['u-owner'].db === ownerDb && idsIn(dev, ownerDb, 'jobcards').length === 3
          && idsIn(dev, ownerDb, 'crewnotes').length === 1;
        // The same test at his next sign-out: once nothing of his is only here, the copy goes.
        srv.down = false;
        await signIn(h, 'u-owner', ['jobcards']);
        if (kind === 'refused') h.Sync.discard('jobcards|j1');
        await syncNow(h);
        await signOut(h, 'u-owner');
        then[kind] = !copiesOf(h)['u-owner'] && !dev.dbs[ownerDb]
          && (kind !== 'unsent' || !!srv.get('vendors', 'v-only-here'))
          && (kind !== 'photo' || /photos\.example/.test(JSON.stringify((srv.get('jobcards', 'j2') || {}).data || {})));
        h.stop();
      }
      check('SWITCH 3. with the owner\'s role on the list, his sign-out keeps the WHOLE copy while anything of his exists '
        + 'only on this device: unsent work, a refused record, a photo waiting to go', whole.unsent && whole.refused && whole.photo,
      JSON.stringify(whole));
      check('...and the same test runs at his next sign-out: once that work has gone (or he discarded it), the copy goes',
        then.unsent && then.refused && then.photo, JSON.stringify(then));
    }
  }

  /* ===== a copy not opened for 30 days goes; at most 6; a wrong clock costs a download, never work ===== */
  {
    const caps = /const MAX_COPIES = (\d+);/.exec(SRC.cache), days = /const COPY_UNUSED_DAYS = (\d+);/.exec(SRC.cache);
    check('EXPIRY 0. two constants in v2/cache.js: MAX_COPIES = 6 and COPY_UNUSED_DAYS = 30',
      !!caps && caps[1] === '6' && !!days && days[1] === '30', JSON.stringify({ caps: caps && caps[0], days: days && days[0] }));
    const dev = device();
    const srv = newServer(fleet());
    srv.refuse = refuseClose;
    const h = load(dev, srv);
    await boot(h);
    for (const uid of ['u-owner', 'u-sup', 'u-cond', 'u-store', 'u-m1']) {
      await signIn(h, uid, ['jobcards']);
      if (uid === 'u-cond') { srv.down = true; await h.DB.put('vendors', { id: 'v-cond', name: 'The conductor\'s, unsent' }); await settle(20); srv.down = false; }
      if (uid === 'u-store') {
        const j3 = clone((h.S.cache.jobcards || []).find((r) => r.id === 'j3'));
        await h.DB.put('jobcards', Object.assign(j3, { status: 'done' }));
        await syncNow(h);
      }
      if (uid === 'u-m1') { srv.down = true; h.Sync.queuePhoto('jobcards', 'j2', 'billPhotos', 'data:image/jpeg;base64,BBBB'); srv.down = false; }
      await signOut(h, uid);
      if (uid === 'u-cond' || uid === 'u-m1') srv.down = false;
    }
    const DAY = 86400000;
    const c = JSON.parse(dev.ls.v2Copies || '{}');  // (a build without a record of copies: each check below says red)
    const was = {};
    Object.keys(c).forEach((u) => { was[u] = c[u].db; });
    const age = { 'u-owner': 31, 'u-sup': 29, 'u-cond': 400, 'u-store': 45, 'u-m1': 45 };
    // owner: no work, goes; supervisor: opened 29 days ago, stays; conductor: unsent work, stays however old;
    // storekeeper: a refused record, stays; mechanic: a photo waiting to go, stays.
    Object.keys(age).forEach((u) => { if (c[u]) c[u].used = Date.now() - age[u] * DAY; });
    dev.ls.v2Copies = JSON.stringify(c);
    h.stop();
    const h2 = load(dev, srv);
    await boot(h2);
    await signIn(h2, 'u-off');                     // his sign-in sends his own work only: theirs is still there to count
    const after = copiesOf(h2);
    check('EXPIRY 1. a copy not opened for 30 days goes at the next sign-in: the owner\'s (31 days) is off the record and '
      + 'its database gone; the supervisor\'s (29 days) stays', !after['u-owner'] && !dev.dbs[was['u-owner']]
      && !!after['u-sup'] && !!dev.dbs[was['u-sup']], JSON.stringify({ after: Object.keys(after), ownerDb: !!dev.dbs[was['u-owner']] }));
    check('EXPIRY 2. ...but never a copy holding unsent work (400 days), a refused record or a photo waiting to go (45 days), '
      + 'nor the signed-in person\'s', ['u-cond', 'u-store', 'u-m1', 'u-off'].every((u) => after[u] && dev.dbs[after[u].db])
      && !!rowIn(dev, was['u-cond'], 'vendors', 'v-cond'), JSON.stringify(Object.keys(after)));
    h2.stop();
    srv.down = false;

    // The PC's clock a year ahead: every copy looks unused. It may cost downloads; it never costs work.
    const dev3 = device();
    const srv3 = newServer(fleet());
    srv3.refuse = refuseClose;
    const h3 = load(dev3, srv3);
    await boot(h3);
    await signIn(h3, 'u-owner'); await signOut(h3, 'u-owner');
    await signIn(h3, 'u-sup'); srv3.down = true;
    await h3.DB.put('vendors', { id: 'v-sup', name: 'The supervisor\'s, unsent' }); await settle(20);
    await signOut(h3, 'u-sup'); srv3.down = false;
    const supDb = (copiesOf(h3)['u-sup'] || {}).db;
    h3.stop();
    const ahead = load(dev3, srv3, { clockAhead: 365 * DAY });
    await boot(ahead);
    await signIn(ahead, 'u-cond');
    const during = copiesOf(ahead);
    ahead.stop();
    const right = load(dev3, srv3);                // the clock put right
    await boot(right);
    await signIn(right, 'u-sup');
    const supSent = !!srv3.get('vendors', 'v-sup') && srv3.get('vendors', 'v-sup').data._by === 'u-sup';
    await signOut(right, 'u-sup');
    const n = srv3.pulls.length;
    await signIn(right, 'u-owner', ['jobcards']);
    check('EXPIRY 3. a PC clock a year ahead costs the owner one download and nobody any work: the supervisor\'s copy '
      + 'with his unsent fill stayed, and the fill went under him once the clock was right; the owner\'s copy went, and he '
      + 'downloaded it again', !!during['u-sup'] && during['u-sup'].db === supDb && !during['u-owner'] && supSent
      && srv3.pulls.slice(n).some((p) => p.who === 'u-owner' && p.since === 0) && (right.S.cache.jobcards || []).length === 3,
    JSON.stringify({ during: Object.keys(during), supSent, pulls: srv3.pulls.slice(n) }));
    right.stop();
  }

  /* ===== removing a copy never hangs a sign-out or a sign-in; a held-up delete is tried again ===== */
  if (LIST) {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv, { src: { cache: listing(['owner']) } });
    await boot(h);
    await signIn(h, 'u-owner');
    const ownerDb = dbOf(h);
    // A second tab, frozen, holds the owner's database open and does not let go when asked.
    const frozen = await new Promise((res) => { const r = newIDB(dev.dbs).open(ownerDb); r.onsuccess = () => res(r.result); });
    const out = await within(signOut(h, 'u-owner'), 3000);
    check('REMOVE 1. with another tab holding the owner\'s database open, his sign-out still finishes: his copy is off '
      + 'the record, and its database is listed to be removed at the next chance', out === 'done' && !copiesOf(h)['u-owner']
      && JSON.parse(dev.ls.v2Doomed || '[]').indexOf(ownerDb) >= 0, JSON.stringify({ out, doomed: dev.ls.v2Doomed }));
    const inn = await within(signIn(h, 'u-sup', ['jobcards']), 3000);
    check('...and the next sign-in is not held up by it either', inn === 'done' && h.S.user.id === 'u-sup'
      && (h.S.cache.jobcards || []).length === 3, JSON.stringify({ inn }));
    // The browser lost the waiting delete (it was closed), then the frozen tab let go. The next chance removes it.
    dropWaiting(dev.dbs);
    frozen.close();
    await signOut(h, 'u-sup');
    await signIn(h, 'u-cond');
    check('...and once that tab lets go, the next sign-in removes the database, and nothing is left to remove',
      !dev.dbs[ownerDb] && JSON.parse(dev.ls.v2Doomed || '[]').indexOf(ownerDb) < 0, JSON.stringify({ still: !!dev.dbs[ownerDb], doomed: dev.ls.v2Doomed }));
    h.stop();
  }

  /* ===== a save in flight when its author's copy is removed, or when another person's copy is opened ===== */
  if (LIST) {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv, { src: { cache: listing(['owner']) } });
    await boot(h);
    await signIn(h, 'u-owner');
    srv.down = true;
    const saving = h.DB.put('vendors', { id: 'v-at-out', name: 'Saved as he signed out' }).then(() => 'saved', (e) => 'refused: ' + e.message);
    await signOut(h, 'u-owner');
    const how = await saving;
    await settle(20);
    const c = copiesOf(h);
    const listed = !!c['u-owner'] && JSON.parse(dev.ls['v2Outbox' + nsOf(c, 'u-owner')] || '[]').indexOf('vendors|v-at-out') >= 0
      && !!rowIn(dev, c['u-owner'].db, 'vendors', 'v-at-out');
    const nowhere = !Object.keys(dev.dbs).some((d) => rowIn(dev, d, 'vendors', 'v-at-out'));
    check('RACE 4. a save under way as its author signs out, with his role on the list: it lands and his copy stays with '
      + 'it on his list, or it fails and says so -- never a copy removed with his work inside',
    (how === 'saved' && listed) || (/^refused/.test(how) && nowhere), JSON.stringify({ how, listed, nowhere, copies: Object.keys(c) }));
    h.stop();
  }
  if (LIST) {
    // The same, with the save placed at the worst moment: already on its way into his database (past the copy check)
    // when the sign-out leaves that database for the sign-in names -- so it is listed only after the copy is judged.
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv, { src: { cache: listing(['owner']) } });
    await boot(h);
    await signIn(h, 'u-owner');
    const ownerDb = dbOf(h);
    srv.down = true;
    let saving = null;
    const putIn = h.DB.putIn;
    h.DB.putIn = async function () {
      const r = await putIn.apply(this, arguments);
      saving = h.DB.put('vendors', { id: 'v-on-its-way', name: 'On its way in at the sign-out' }).then(() => 'saved', (e) => 'refused: ' + e.message);
      for (let i = 0; i < 40; i++) await Promise.resolve();
      return r;
    };
    await signOut(h, 'u-owner');
    const how = saving ? await saving : 'never started';
    await settle(20);
    const c = copiesOf(h);
    const listed = !!c['u-owner'] && c['u-owner'].db === ownerDb
      && JSON.parse(dev.ls['v2Outbox' + nsOf(c, 'u-owner')] || '[]').indexOf('vendors|v-on-its-way') >= 0
      && !!rowIn(dev, ownerDb, 'vendors', 'v-on-its-way');
    check('RACE 6. a save already on its way into his database as his sign-out leaves it lands there, is listed there, '
      + 'and his copy stays: the copy is judged only once every save on its way into it has landed', how === 'saved' && listed,
    JSON.stringify({ how, listed, copies: Object.keys(c) }));
    h.stop();
  }
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    const ownerDb = dbOf(h);
    srv.down = true;
    // The write has passed the copy check and is on its way into the owner's database when the next person signs in.
    const saving = h.DB.put('vendors', { id: 'v-in-flight', name: 'Landing as the copy changed' }).then(() => 'saved', (e) => 'refused: ' + e.message);
    for (let i = 0; i < 40; i++) await Promise.resolve();
    h.Sync.logout(); h.Sync.setActor('');
    if (typeof h.Sync.useCopy === 'function') h.Sync.useCopy('u-sup');
    const how = await saving;
    await settle(20);
    const c = copiesOf(h);
    const ownList = JSON.parse(dev.ls['v2Outbox' + nsOf(c, 'u-owner')] || '[]');
    const supList = JSON.parse(dev.ls['v2Outbox' + nsOf(c, 'u-sup')] || '[]');
    check('RACE 5. a save that was already on its way into the owner\'s database when the supervisor\'s copy opened '
      + 'lands there and is listed there: on the owner\'s list, not the supervisor\'s', how === 'saved'
      && !!rowIn(dev, ownerDb, 'vendors', 'v-in-flight') && ownList.indexOf('vendors|v-in-flight') >= 0
      && supList.indexOf('vendors|v-in-flight') < 0, JSON.stringify({ how, ownList, supList }));
    h.stop();
  }

  /* ===== a write that lands after its author signed out stays on that copy's list ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    srv.down = true;
    const pending = h.DB.put('vendors', { id: 'v-late', name: 'Saved as the owner signs out' });
    await signOut(h, 'u-owner');
    srv.down = false;
    await pending;
    await signIn(h, 'u-sup');
    check('LATE 1. a write the owner started that lands after he signed out stays on the list of the copy it was written '
      + 'to: the supervisor who signs in next never sends it', keysPushed(srv, 'u-sup').indexOf('vendors|v-late') < 0, JSON.stringify(keysPushed(srv, 'u-sup')));
    await signOut(h, 'u-sup');
    await signIn(h, 'u-owner');
    check('...and the owner\'s next sign-in sends it, under him', !!srv.get('vendors', 'v-late') && srv.get('vendors', 'v-late').data._by === 'u-owner',
      JSON.stringify(srv.get('vendors', 'v-late')));
    h.stop();
  }

  /* ===== a save under way when the copy changes lands where it is listed, or nowhere ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    const ownerDb = dbOf(h);
    srv.down = true;
    // The save starts on the owner's copy; the supervisor's copy is opened before it reaches the database.
    const saving = h.DB.put('vendors', { id: 'v-mid', name: 'Saved as the copy changed' }).then(() => 'saved', () => 'refused');
    h.Sync.logout(); h.Sync.setActor('');
    if (typeof h.Sync.useCopy === 'function') h.Sync.useCopy('u-sup');
    const how = await saving;
    await settle(30);
    const supDb = dbOf(h);
    const c = copiesOf(h);
    const ownList = JSON.parse(dev.ls['v2Outbox' + nsOf(c, 'u-owner')] || '[]');
    const supList = c['u-sup'] ? JSON.parse(dev.ls['v2Outbox' + nsOf(c, 'u-sup')] || '[]') : ['(no copy of his own)'];
    const inOwner = !!rowIn(dev, ownerDb, 'vendors', 'v-mid'), inSup = !!rowIn(dev, supDb, 'vendors', 'v-mid');
    check('RACE 1. a save under way when another person\'s copy is opened either lands in the copy it started on, and '
      + 'is on that copy\'s list, or lands nowhere and says so: never a row in one copy listed on another\'s',
    (how === 'saved' && inOwner && !inSup && ownList.indexOf('vendors|v-mid') >= 0 && supList.indexOf('vendors|v-mid') < 0)
      || (how === 'refused' && !inOwner && !inSup && ownList.indexOf('vendors|v-mid') < 0 && supList.indexOf('vendors|v-mid') < 0),
    JSON.stringify({ how, inOwner, inSup, ownList, supList }));
    h.stop();
  }

  /* ===== an answer to a push made from one copy changes nothing in the next ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    let release = null;
    const realServe = h.sandbox.fetch;
    h.sandbox.fetch = (url, opts) => {
      if (String(url).indexOf('/push') >= 0 && !release) {
        return new Promise((r) => { release = () => r(serve(Object.assign({}, srv, { refuse: () => 'role may not write this store' }), url, opts)); });
      }
      return realServe(url, opts);
    };
    await h.DB.put('vendors', { id: 'v-slow', name: 'Pushed on a slow line' });
    const ticking = h.Sync.tick();
    await until(() => !!release, 'the push on the wire');
    await signOut(h, 'u-owner');
    h.sandbox.fetch = realServe;
    await signIn(h, 'u-sup');
    release();
    await ticking.catch(() => {});
    await settle(30);
    const c = copiesOf(h);
    const supQ = c['u-sup'] ? JSON.parse(dev.ls['v2Quarantine' + nsOf(c, 'u-sup')] || '{}') : { '(no copy of his own)': 1 };
    const ownList = JSON.parse(dev.ls['v2Outbox' + nsOf(c, 'u-owner')] || '[]');
    check('RACE 2. the answer to a push the owner made, landing after the supervisor\'s copy was opened, puts nothing on '
      + 'the supervisor\'s lists and takes nothing off the owner\'s', !Object.keys(supQ).length && ownList.indexOf('vendors|v-slow') >= 0,
    JSON.stringify({ supQuarantine: supQ, ownerList: ownList }));
    h.stop();
  }

  /* ===== a pull page part-written when another person's copy is opened goes no further ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    const ownerAt = h.Sync.info().lastRev;
    // A page for the owner carrying two stores; the supervisor's copy is opened as its first store is written.
    srv.add('vendors', 'v-p1', { name: 'Page vendor', updatedAt: Date.now() });
    srv.add('jobcards', 'j-p1', card('j-p1', { updatedAt: Date.now() }));
    const realBulk = h.DB.bulkPutRaw;
    let switched = false;
    h.DB.bulkPutRaw = function (store, rows, gen) {
      if (!switched) { switched = true; h.Sync.logout(); if (typeof h.Sync.useCopy === 'function') h.Sync.useCopy('u-sup'); }
      return realBulk.call(h.DB, store, rows, gen);
    };
    await h.Sync.tick().catch(() => {});
    await settle(30);
    h.DB.bulkPutRaw = realBulk;
    const c = copiesOf(h);
    const supDb = (c['u-sup'] || {}).db || 'garage-saathi-v2', ownDb = (c['u-owner'] || {}).db || 'garage-saathi-v2';
    const ownRev = Number(dev.ls['v2LastRev' + nsOf(c, 'u-owner')] || 0);
    const supRev = c['u-sup'] ? Number(dev.ls['v2LastRev' + nsOf(c, 'u-sup')] || 0) : -1;
    const supSkips = Object.keys(JSON.parse(dev.ls['v2PullSkips' + nsOf(c, 'u-sup')] || '{}'));
    check('RACE 3. a page of the owner\'s, part-written when the supervisor\'s copy is opened, writes nothing into the '
      + 'supervisor\'s copy -- nor into his cursor or his list of records that would not store -- and the owner\'s cursor '
      + 'does not move past it', switched && !rowIn(dev, supDb, 'vendors', 'v-p1') && !rowIn(dev, supDb, 'jobcards', 'j-p1')
      && ownRev === ownerAt && !rowIn(dev, ownDb, 'jobcards', 'j-p1') && supRev === 0 && !supSkips.length,
    JSON.stringify({ switched, inSup: [!!rowIn(dev, supDb, 'vendors', 'v-p1'), !!rowIn(dev, supDb, 'jobcards', 'j-p1')], ownRev, ownerAt, supRev, supSkips }));
    h.stop();
  }

  /* ===== a refusal found while another person's copy is being opened is on nobody else's list =====
   * The re-apply after a "stale" answer may put the change on the refused list, from what it has just read. The list
   * is the open copy's, so it looks again, once it has read, whether the copy it read is still the open one. */
  {
    const listOf = (dev, h, uid, name) => dev.ls[name + nsOf(copiesOf(h), uid)];
    const opens = (h, uid) => { h.Sync.logout(); h.Sync.setActor(''); if (typeof h.Sync.useCopy === 'function') h.Sync.useCopy(uid); };
    // The owner's change is answered "stale", and the supervisor's copy opens as the re-apply reads.
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    srv.down = true;
    await h.DB.get('jobcards', 'j1').then((j) => h.DB.put('jobcards', Object.assign({}, j, { remark: 'waiting for the part' })));
    srv.down = false;
    let answered = false, switched = false;
    srv.refuse = () => { answered = true; return 'stale'; };
    const read = h.DB._rawGet;
    h.DB._rawGet = async function () {
      if (answered && !switched) { switched = true; opens(h, 'u-sup'); }     // not the push's own reads
      return read.apply(h.DB, arguments);
    };
    await h.Sync.tick().catch(() => {});
    await settle(30);
    const supQ = JSON.parse(listOf(dev, h, 'u-sup', 'v2Quarantine') || '{}'), ownQ = JSON.parse(listOf(dev, h, 'u-owner', 'v2Quarantine') || '{}');
    check('RACE 7. a "stale" answer to the owner\'s change to a job card, being re-applied as the supervisor\'s copy opens, puts nothing on '
      + 'the supervisor\'s refused list, and the change is still on the owner\'s to send', switched
      && !Object.keys(supQ).length && !Object.keys(ownQ).length && JSON.parse(listOf(dev, h, 'u-owner', 'v2Outbox') || '[]').indexOf('jobcards|j1') >= 0,
    JSON.stringify({ switched, supQ, ownQ }));
    h.stop();

    /* A go or a hold on a gate check sent again since goes on that list too (v2/sync.js refuseStep, 22 Dec), from the
     * re-apply and from a pull. Each has read whose change it was before it says so, and looks again first. */
    const sent = (at, items) => ({ busId: 'b1', regNo: 'RJ14 PB 1001', status: 'awaiting', sentAt: at, items, updatedAt: at });
    const go = async (d) => d.DB.put('gatechecks', Object.assign({}, await d.DB.get('gatechecks', 'g1'), { status: 'approved', decision: { reason: 'one trip' }, updatedAt: Date.now() }));
    const decided = async (then) => {             // the owner approves the first sending with no signal, and it is sent again
      const dev2 = device(), srv2 = newServer(fleet());
      srv2.add('gatechecks', 'g1', sent(T0, { ac: { ok: false } }));
      const h2 = load(dev2, srv2);
      await boot(h2);
      await signIn(h2, 'u-owner');
      srv2.down = true;
      await go(h2);
      if (then) await then(dev2, srv2, h2);
      srv2.down = false;
      srv2.add('gatechecks', 'g1', sent(Date.now(), { ac: { ok: true }, tyres: { ok: false } }));
      return [dev2, srv2, h2];
    };
    {
      const [dev2, srv2, h2] = await decided();
      let refused = false, opened = false;
      srv2.refuse = () => { refused = true; return 'stale'; };
      const named = h2.DB.touchedMany;
      h2.DB.touchedMany = async (...a) => { const got = await named.apply(h2.DB, a); if (refused && !opened) { opened = true; opens(h2, 'u-sup'); } return got; };
      await h2.Sync.tick().catch(() => {});
      await settle(30);
      const q = JSON.parse(listOf(dev2, h2, 'u-sup', 'v2Quarantine') || '{}');
      check('RACE 8. the owner\'s approval of a gate check sent again since, being re-applied as the supervisor\'s copy opens, puts nothing on the '
        + 'supervisor\'s refused list, and is still on the owner\'s to send', opened && !Object.keys(q).length
        && JSON.parse(listOf(dev2, h2, 'u-owner', 'v2Outbox') || '[]').indexOf('gatechecks|g1') >= 0, JSON.stringify({ opened, q }));
      h2.stop();
    }
    {
      // Both have approved it on this device, and the supervisor's pull has read their row when the owner's copy opens.
      const [dev2, srv2, h2] = await decided(async (d, sv, x) => {
        await signOut(x, 'u-owner');
        sv.down = false; await signIn(x, 'u-sup'); sv.down = true;
        await go(x);
      });
      const named = h2.DB.touchedMany, rows = h2.DB.bulkRawGet;
      let next = false, opened = false;
      h2.DB.touchedMany = async (...a) => { const got = await named.apply(h2.DB, a); next = !opened; return got; };
      h2.DB.bulkRawGet = async function (store) {
        const got = await rows.apply(h2.DB, arguments);
        if (next && store === 'gatechecks') { next = false; opened = true; opens(h2, 'u-owner'); }
        return got;
      };
      await h2.Sync.reset().catch(() => {});       // the cursor rewound: this tick pulls before it pushes
      await settle(30);
      const q = JSON.parse(listOf(dev2, h2, 'u-owner', 'v2Quarantine') || '{}');
      check('RACE 9. what a pull of the supervisor\'s finds about their own approval, as the owner\'s copy opens, does not put the owner\'s '
        + 'approval of the same check on the refused list', opened && !Object.keys(q).length
        && JSON.parse(listOf(dev2, h2, 'u-owner', 'v2Outbox') || '[]').indexOf('gatechecks|g1') >= 0, JSON.stringify({ opened, q }));
      h2.stop();
    }
  }

  /* ===== the first person on a new device uses the first database ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    check('FIRST 1. the first person on a device nobody has used gets the first database, and no second one is made',
      (copiesOf(h)['u-owner'] || {}).db === 'garage-saathi-v2' && Object.keys(dev.dbs).join(',') === 'garage-saathi-v2',
      JSON.stringify({ copies: copiesOf(h), dbs: Object.keys(dev.dbs) }));
    h.stop();
    // A first database that something was fetched into, with no owner on record, is not handed to anybody.
    // As a device that has run before: its one-time jobs done (or the backfill would queue rows and the heal rewind).
    const dev2 = device({ v2LastRev: '9', v2TableMax: '9', v2CopiesMoved: '{}', v2SyncHeal_pullPaging_v1: '1',
                          v2SyncBackfill_compdefvendtrip_v1: '1' });
    const srv2 = newServer(fleet());
    const h0 = load(dev2, srv2);
    for (const r of fleet()) await h0.DB.putRaw(r.store, clone(r.data));
    h0.stop();
    const h2 = load(dev2, srv2);
    await boot(h2);
    await signIn(h2, 'u-cond');
    check('FIRST 2. a first database holding rows of unknown provenance is not given to the first person who signs in',
      dbOf(h2) !== '' && dbOf(h2) !== 'garage-saathi-v2' && !(h2.S.cache.crewnotes || []).length, JSON.stringify({ db: dbOf(h2) }));
    h2.stop();
  }

  /* ===== the cap never removes the old app's database ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    dev.dbs['garage-saathi'] = { version: 28, stores: { jobcards: { keyPath: 'id', rows: new Map([['j-old', { id: 'j-old' }]]) } } };
    const h = load(dev, srv);
    const gone = typeof h.DB.deleteNamed === 'function' ? await h.DB.deleteNamed('garage-saathi') : '(no such guard)';
    check('HOLD 1. this app never deletes the old app\'s database, whatever it is asked', gone === false && !!dev.dbs['garage-saathi'],
      JSON.stringify({ gone, dbs: Object.keys(dev.dbs) }));
    h.stop();
  }

  /* ===== a version of the app that is taken back opens what a later one left on the device ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner', ['jobcards']);
    srv.down = true;
    await h.DB.put('vendors', { id: 'v-waits', name: 'Written with no signal', updatedAt: Date.now() });
    await settle();
    h.stop();
    // A later version ran on this device: each of its databases has one more store and a higher number. Then that version
    // was taken back, and this one opens on the same device. A browser refuses a database at a lower number than it has.
    const ownerDb = dbOf(h);
    Object.keys(dev.dbs).forEach((n) => { dev.dbs[n].version += 1; dev.dbs[n].stores.later = { keyPath: 'id', rows: new Map([['x', { id: 'x' }]]) }; });
    const was = dev.dbs[ownerDb].version;
    srv.down = false;
    const h2 = load(dev, srv);
    const opened = await within(boot(h2).then(() => h2.Cache.load(['jobcards', 'vendors'])), 5000);
    check('BACK 1. taken back to this version, the app opens the copy a later version moved on: the owner\'s job cards are '
      + 'there, and what he wrote with no signal still waits or has gone', opened === 'done' && h2.S.user && h2.S.user.id === 'u-owner'
      && (h2.S.cache.jobcards || []).length === 3 && (h2.S.cache.vendors || []).some((v) => v.id === 'v-waits'),
      JSON.stringify({ opened, user: h2.S.user, cards: (h2.S.cache.jobcards || []).length }));
    if (opened === 'done') await syncNow(h2);
    check('...his change reaches the server', !!srv.get('vendors', 'v-waits'), JSON.stringify(srv.pushes.length));
    check('...and the later version finds its own store and number as it left them', dev.dbs[ownerDb].version === was
      && dev.dbs[ownerDb].stores.later.rows.size === 1, JSON.stringify({ was, is: dev.dbs[ownerDb].version }));
    h2.stop();
  }

  /* ===== D2, third revision: the left-over snapshots of a copy go when it is opened, not only at a page's start ===== */
  {
    const dev = device();
    const srv = newServer(fleet());
    const h = load(dev, srv);
    await boot(h);
    await signIn(h, 'u-owner');
    await signOut(h, 'u-owner');
    await signIn(h, 'u-sup');
    const ownerDb = (copiesOf(h)['u-owner'] || {}).db;
    const held = ownerDb && dev.dbs[ownerDb] && dev.dbs[ownerDb].stores.outboxbase;
    // What bc79b27 left beside every job card it pulled into the owner's copy: its R fields, no stamp.
    for (const id of ['j1', 'j2', 'j3']) {
      if (held) held.rows.set('jobcards|' + id, { key: 'jobcards|' + id, store: 'jobcards', id,
        base: { problem: 'Brake noise ' + id, status: 'open' }, at: Date.now() - 86400000 });
    }
    await signOut(h, 'u-sup');
    await signIn(h, 'u-owner');
    const left = held ? [...held.rows.keys()] : null;
    check('D2 the owner signs back in on a PC the supervisor used since: the snapshots an earlier build left in the owner\'s '
      + 'copy beside every record it pulled are gone', !!held && left.length === 0, JSON.stringify({ ownerDb, left }));
    h.stop();
  }

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(' FAIL the harness itself: ' + (e && e.stack || e)); process.exit(1); });
