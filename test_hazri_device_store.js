/* The crew hazri's client data layer: the store on the device, and the two calls Next makes for it.
 * Run: node test_hazri_device_store.js   (no browser; exits non-zero on any failure)
 *
 * Contract: docs/v2/plan/crew-hazri-contract.md §0.11, §3 (`at`), §10.0, §11 "The phone", §14; the slice is H2 of
 * crew-hazri-backend-slices.md.
 *
 * What is under test is the real v2/db.js, v2/sync.js and v2/cache.js, loaded the way a page loads them, against a
 * fake server and an in-memory IndexedDB (the one of test_v2_insurance_db.js).
 *
 * Why each check matters:
 *   1-2. every device holds the store, a new one and one already at v31, and the upgrade loses nothing;
 *   3.   a mark made on the phone is sent, and the stored night the server writes is kept: a store missing from
 *        sync.js's list is written on the device and never leaves it;
 *   4.   the phone prunes by the night (`at`), not by when the row was last touched;
 *   5.   a copy filled before the store existed had its cursor go past whatever was in it, so it reads it once from
 *        the beginning;
 *   6.   Close and an older month need the server's answer, the 409's list of nights included.
 *
 * HAZRI_DB_SYNC / HAZRI_DB_DB point at a changed copy of v2/sync.js / v2/db.js, for the tripwire runs.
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
const ROOT = __dirname;
const read = (env, file) => fs.readFileSync((env && process.env[env]) || path.join(ROOT, 'v2', file), 'utf8');
const SRC = { db: read('HAZRI_DB_DB', 'db.js'), sync: read('HAZRI_DB_SYNC', 'sync.js'),
  pull: read(null, 'pullapply.js'), cache: read(null, 'cache.js') };
const pullApply = () => { const box = { module: { exports: {} } }; vm.runInNewContext(SRC.pull, box, { filename: 'v2/pullapply.js' }); return box.module.exports; };
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 86400000;

/* ---- IndexedDB, with transactions that commit or abort whole ----------------------------------------------------
 * `log` holds every db.transaction() call (its store list and mode). `failPut(store, row)` makes that put fail, as a
 * full disk or a bad value does: the request errors and the transaction aborts, and nothing it wrote is kept. A store
 * not named when the transaction opened throws, as the real one does. A write is seen by other transactions once its
 * own has committed, so a row is read straight off the store only after quiet() (no transaction left to run).
 * Requests answer on setImmediate, not setTimeout: on Windows a zero timeout can be 15 ms, which made every save here
 * take seconds and the checks depend on how fast the machine was. */
const soon = (fn) => setImmediate(fn);
function newIDB(seed) {
  const stores = {};
  let version = 0;
  if (seed) {
    version = seed.version;
    for (const n of Object.keys(seed.stores)) stores[n] = { keyPath: seed.stores[n].keyPath, rows: new Map(seed.stores[n].rows || []) };
  }
  const log = [];
  const line = [];
  const idb = { stores, log, failPut: null, get version() { return version; } };
  const GONE = {};
  function txn(names, mode) {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    const staged = new Map();                         // 'store\u0000key' -> row, or GONE
    let pending = 0, started = false, over = false;
    const held = [];
    const finish = () => { over = true; line.shift(); if (line.length) line[0].begin(); };
    const commit = () => {
      for (const [k, v] of staged) {
        const i = k.indexOf('\u0000');
        const s = stores[k.slice(0, i)], key = k.slice(i + 1);
        if (v === GONE) s.rows.delete(key); else s.rows.set(key, v);
      }
      finish();
      if (t.oncomplete) t.oncomplete();
    };
    const abort = (e) => {
      staged.clear();
      t.error = e;
      finish();
      if (t.onerror) t.onerror();
      if (t.onabort) t.onabort();
    };
    const sched = () => soon(() => { if (started && !pending && !over) commit(); });
    const run = (r, fn) => {
      pending++;
      soon(() => {
        pending--;
        if (over) return;
        try { r.result = fn(); } catch (e) { r.error = e; if (r.onerror) r.onerror(); abort(e); return; }
        if (r.onsuccess) r.onsuccess();
        sched();
      });
    };
    const request = (fn) => { const r = { onsuccess: null, onerror: null, result: undefined, error: null }; if (started) run(r, fn); else held.push([r, fn]); return r; };
    t.begin = () => { started = true; held.splice(0).forEach((x) => run(x[0], x[1])); sched(); };
    const read = (n, key) => { const k = n + '\u0000' + key; return staged.has(k) ? (staged.get(k) === GONE ? undefined : staged.get(k)) : stores[n].rows.get(key); };
    t.objectStore = (n) => {
      if (names.indexOf(n) < 0) throw new Error('NotFoundError: ' + n + ' not in this transaction');
      const s = stores[n];
      if (!s) throw new Error('NotFoundError: no object store ' + n);
      return {
        transaction: t,
        get: (k) => request(() => clone(read(n, String(k)))),
        getAll: () => request(() => {
          const keys = new Set([...s.rows.keys()]);
          for (const k of staged.keys()) if (k.indexOf(n + '\u0000') === 0) keys.add(k.slice(n.length + 1));
          return [...keys].map((k) => read(n, k)).filter((v) => v !== undefined).map(clone);
        }),
        put: (o) => request(() => {
          if (idb.failPut && idb.failPut(n, o)) { const e = new Error('QuotaExceededError: the disk is full'); e.name = 'QuotaExceededError'; throw e; }
          staged.set(n + '\u0000' + String(o[s.keyPath]), clone(o)); return o[s.keyPath];
        }),
        delete: (k) => request(() => { staged.set(n + '\u0000' + String(k), GONE); }),
        clear: () => request(() => { for (const k of s.rows.keys()) staged.set(n + '\u0000' + k, GONE); }),
      };
    };
    line.push(t);
    if (line.length === 1) t.begin();
    return t;
  }
  const db = {
    objectStoreNames: { contains: (n) => !!stores[n] },
    createObjectStore: (n, o) => { stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
    transaction: (n, mode) => { const names = Array.isArray(n) ? n.slice() : [n]; log.push({ names, mode: mode || 'readonly' }); return txn(names, mode || 'readonly'); },
    close() {},
    onversionchange: null,
  };
  idb.open = (name, v) => {
    const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
    soon(() => {
      req.result = db;
      if (v > version) { const was = version; version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db }, oldVersion: was, newVersion: v }); }
      if (req.onsuccess) req.onsuccess();
    });
    return req;
  };
  idb.deleteDatabase = () => { const req = { onsuccess: null }; soon(() => { if (req.onsuccess) req.onsuccess(); }); return req; };
  idb.databases = async () => [];
  // Every transaction opened so far has committed or aborted (a few turns with none waiting, as one may open another).
  idb.quiet = async () => {
    for (let calm = 0; calm < 5;) { await new Promise((r) => setImmediate(r)); calm = line.length ? 0 : calm + 1; }
  };
  return idb;
}

/* ---- the server ---------------------------------------------------------------------------------------------------
 * Pushes are kept as sent; `asked` holds every pull's query; `table` is what a pull answers from, by rev and by store;
 * `hazri(url)` is the two hazri routes' answer ({ status, body }, or 'offline') and `calls` what they were asked. */
function newServer() { return { pushes: [], asked: [], table: {}, pulls: 0, calls: [], hazri: null }; }
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body,
  clone: () => ({ json: async () => body }), headers: { get: () => null } });
async function serve(srv, url, opts) {
  const u = String(url);
  if (u.indexOf('/hazri/') >= 0) {
    srv.calls.push({ url: u, opts: opts || {} });
    const a = srv.hazri ? srv.hazri(u) : { status: 200, body: {} };
    if (a === 'offline') throw new TypeError('Failed to fetch');
    return res(a.status, a.body);
  }
  if (u.indexOf('/push') >= 0) {
    const b = JSON.parse(opts.body);
    srv.pushes.push(clone(b.records));
    // `stamps`: as sync_server.py does (test_hazri_server.py 3c), a mark it takes is stored one above the stamp it
    // came with and carries `receivedAt`, so the phone's next pull brings it back with it.
    if (srv.stamps) b.records.filter((r) => r.store === 'hazri' && /^hz-/.test(r.id)).forEach((r) => {
      const at = r.updatedAt + 1, rev = 1 + Math.max(1, ...Object.keys(srv.table).map((k) => srv.table[k].rev));
      srv.table['hazri|' + r.id] = { store: 'hazri', id: r.id, rev, updatedAt: at,
        data: Object.assign(clone(r.data), { updatedAt: at, receivedAt: at, by: 'u-sup' }) };
    });
    return res(200, { ok: true, applied: b.records.length, rejected: 0, refused: [], maxRev: 1 });
  }
  if (u.indexOf('/pull') >= 0) {
    srv.pulls++;
    const q = new URL(u).searchParams, only = (q.get('store') || '').split(',').filter(Boolean), since = Number(q.get('since') || 0);
    srv.asked.push({ only, since });
    const all = Object.keys(srv.table).map((k) => srv.table[k]), max = Math.max(1, ...all.map((r) => r.rev));
    return res(200, { records: clone(all.filter((r) => r.rev > since && (!only.length || only.indexOf(r.store) >= 0))), maxRev: max, more: false, tableMax: max });
  }
  return res(200, { ok: true });
}

/* ---- a page on a device -------------------------------------------------------------------------------------------
 * `dev` is the device: its small storage (`ls`) and its IndexedDB (`idb`). page() again on the same `dev` is a reload. */
const TOKEN = 'u-sup.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig';
function device(seed) { return { ls: { v2Token: TOKEN, v2SyncActor: 'u-sup' }, idb: newIDB(seed) }; }
function page(dev, srv) {
  const ls = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(dev.ls, k) ? dev.ls[k] : null),
    setItem: (k, v) => { dev.ls[k] = String(v); },
    removeItem: (k) => { delete dev.ls[k]; },
  };
  const timers = new Set();
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error, TypeError, URL, RegExp,
    indexedDB: dev.idb,
    setTimeout: (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; },
    clearInterval: (id) => { timers.delete(id); clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    navigator: { onLine: true },
    AbortController: undefined,
    PullApply: pullApply(),
    fetch: (url, opts) => serve(srv, url, opts),
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.localStorage = ls;
  sandbox.addEventListener = () => {};
  const ctx = vm.createContext(sandbox);
  for (const k of ['db', 'sync', 'cache']) vm.runInContext(SRC[k], ctx, { filename: 'v2/' + k + '.js' });
  return { dev, srv, ctx, DB: vm.runInContext('DB', ctx), Sync: vm.runInContext('Sync', ctx), Cache: vm.runInContext('Cache', ctx),
    stop: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); } };
}
async function started(dev, srv) {
  const h = page(dev, srv);
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  h.Sync.start({});
  await ticks(h, 1);
  return h;
}
/* `n` whole ticks, each seen to its pull, then the database left with nothing to commit. */
async function ticks(h, n) {
  const want = h.srv.pulls + n, end = Date.now() + 10000;
  while (h.srv.pulls < want && Date.now() < end) { await h.Sync.tick(); await sleep(2); }
  await h.dev.idb.quiet();
}
async function stopped(h) { h.stop(); await sleep(30); await h.dev.idb.quiet(); }
const rowOf = (dev, store, id) => clone(dev.idb.stores[store] && dev.idb.stores[store].rows.get(String(id)));
const rowsOf = (dev) => JSON.stringify(Object.keys(dev.idb.stores).sort().map((n) => [n, [...dev.idb.stores[n].rows]]));

async function main() {
  /* ---- 1. a new device ------------------------------------------------------------------------------------------ */
  {
    const dev = device(), h = page(dev, newServer());
    await h.DB.get('hazri', 'none').catch(() => {});
    await stopped(h);
    const st = dev.idb.stores.hazri;
    check('1. a new device opens hazri, keyed by id, at version 32',
      !!st && st.keyPath === 'id' && dev.idb.version === 32, 'version ' + dev.idb.version);
  }

  /* ---- 2. the upgrade ------------------------------------------------------------------------------------------- */
  {
    const p0 = page(device(), newServer());
    const keyed = vm.runInContext('STORES', p0.ctx);
    p0.stop();
    const at31 = { version: 31, stores: {} };
    for (const n of Object.keys(keyed)) if (n !== 'hazri') at31.stores[n] = { keyPath: keyed[n], rows: [] };
    at31.stores.policies.rows = [['off-b1', { id: 'off-b1', kind: 'off', busId: 'b1', on: true, updatedAt: 1 }]];
    const dev = device(at31), h = page(dev, newServer());
    const kept = await h.DB.get('policies', 'off-b1');
    await stopped(h);
    check('2. a device at v31 is taken to 32: hazri added, its policy row kept',
      dev.idb.version === 32 && !!dev.idb.stores.hazri && !!kept && kept.on === true, 'version ' + dev.idb.version);
  }

  /* ---- 3. sent and kept ----------------------------------------------------------------------------------------- */
  {
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    const MARK = { id: 'hz-2026-12-25-dev1abcd', at: Date.UTC(2026, 11, 25, 0, 30), night: '2026-12-25',
      kind: 'mark', person: 'u-test', mark: 'leave' };
    let threw = '';
    try { await h.DB.put('hazri', clone(MARK)); } catch (e) { threw = String(e && e.message || e); }
    await ticks(h, 2);
    const went = [].concat.apply([], srv.pushes).filter((r) => r.store === 'hazri' && r.id === MARK.id);
    const data = went.length ? clone(went[0].data) : {};
    delete data.updatedAt;                              // the data layer's own stamp
    check('3. a hz- record goes out in a push, unchanged',
      !threw && went.length === 1 && JSON.stringify(data) === JSON.stringify(MARK), threw || JSON.stringify(went));
    const night = { id: 'hn-2026-12-24', at: Date.UTC(2026, 11, 24, 0, 30), night: '2026-12-24', people: {}, updatedAt: 5 };
    srv.table['hazri|' + night.id] = { store: 'hazri', id: night.id, rev: 7, updatedAt: 5, data: night };
    await ticks(h, 2);
    await stopped(h);
    const got = rowOf(dev, 'hazri', night.id);
    check('3. a pulled hn- record is stored', !!got && got.night === '2026-12-24', JSON.stringify(got));
  }

  /* ---- 4. the prune --------------------------------------------------------------------------------------------- */
  {
    const dev = device(), h = page(dev, newServer());
    const now = Date.now();
    // updatedAt is today's on both, so only `at` can tell them apart.
    await h.DB.putRaw('hazri', { id: 'hn-old', at: now - 101 * DAY, updatedAt: now });
    await h.DB.putRaw('hazri', { id: 'hn-new', at: now - 99 * DAY, updatedAt: now });
    await h.Cache.prune();
    await stopped(h);
    check('4. the device keeps 100 days of hazri', h.Cache.LOCAL_HISTORY_DAYS.hazri === 100, String(h.Cache.LOCAL_HISTORY_DAYS.hazri));
    check('4. …a record whose `at` is 101 days old is dropped, one 99 days old kept',
      !rowOf(dev, 'hazri', 'hn-old') && !!rowOf(dev, 'hazri', 'hn-new'));
  }

  /* ---- 5. a copy filled before the store existed ---------------------------------------------------------------- */
  for (const listed of [true, false]) {
    const dev = device(), srv = newServer();
    srv.table['vendors|v1'] = { store: 'vendors', id: 'v1', rev: 30, data: { id: 'v1', name: 'Test Vendor', updatedAt: 1 } };
    await stopped(await started(dev, srv));              // a copy with a cursor past nothing to do with hazri
    if (listed) dev.ls.v2Stores = JSON.stringify(JSON.parse(dev.ls.v2Stores || '[]').filter((s) => s !== 'hazri'));
    else delete dev.ls.v2Stores;
    srv.asked.length = 0;
    for (let opening = 0; opening < 2; opening++) {
      const h = await started(dev, srv);
      await ticks(h, 4);
      await stopped(h);
    }
    const again = srv.asked.filter((p) => p.only.indexOf('hazri') >= 0);
    check('5. a copy ' + (listed ? 'whose store list lacks hazri' : 'with no store list') + ' reads hazri from 0 exactly once',
      again.length === 1 && again[0].since === 0 && JSON.parse(dev.ls.v2Stores || '[]').indexOf('hazri') >= 0,
      JSON.stringify(again));
  }

  /* ---- 6. the two calls ----------------------------------------------------------------------------------------- */
  {
    const dev = device(), srv = newServer();
    const h = page(dev, srv);
    await h.DB.putRaw('hazri', { id: 'hn-2026-12-24', at: Date.now(), updatedAt: 1 });
    await dev.idb.quiet();
    const before = rowsOf(dev);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const ask = async (name, ym) => { try { return await h.Sync[name](ym); } catch (e) { return { threw: String(e && e.message || e) }; } };

    const closed = { ok: true, already: false, record: { store: 'hazri', id: 'hm-2026-12', data: { id: 'hm-2026-12' }, updatedAt: 1, rev: 9 } };
    srv.hazri = () => ({ status: 200, body: closed });
    const r1 = await ask('hazriClose', '2026-12');
    const c = srv.calls[0] || { url: '', opts: {} };
    check('6. hazriClose POSTs {"month"} to /hazri/close with the session header',
      c.url === 'http://localhost:8766/hazri/close' && c.opts.method === 'POST' && same(JSON.parse(c.opts.body || 'null'), { month: '2026-12' })
        && (c.opts.headers || {}).Authorization === 'Bearer ' + TOKEN, JSON.stringify(c));
    check('6. …and hands back the 200\'s body', same(r1, { ok: true, body: closed }), JSON.stringify(r1));

    const open = { error: 'items_open', open: 2, nights: [{ date: '2026-12-03', n: 2 }] };
    srv.hazri = () => ({ status: 409, body: open });
    const r2 = await ask('hazriClose', '2026-12');
    check('6. a 409 gives its status and its body', same(r2, { failed: 409, body: open }), JSON.stringify(r2));

    const month = { month: '2026-12', firstNight: '2026-12-01', records: [{ store: 'hazri', id: 'hn-2026-12-02', data: {}, updatedAt: 1, rev: 3 }], serverTime: 1 };
    srv.hazri = () => ({ status: 200, body: month });
    srv.calls.length = 0;
    const r3 = await ask('hazriMonth', '2026-12');
    const m = srv.calls[0] || { url: '', opts: {} };
    check('6. hazriMonth asks /v2/data/hazri/month?ym=, with the session header and no cache',
      m.url === 'http://localhost:8766/v2/data/hazri/month?ym=2026-12' && !m.opts.method && m.opts.cache === 'no-store'
        && (m.opts.headers || {}).Authorization === 'Bearer ' + TOKEN, JSON.stringify(m));
    check('6. …and hands back the month', same(r3, { ok: true, body: month }), JSON.stringify(r3));

    // An answer that is not JSON (a gateway's own page): the status still stands.
    h.ctx.fetch = async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('not JSON'); } });
    const bad = [await ask('hazriClose', '2026-12'), await ask('hazriMonth', '2026-12')];
    check('6. a refusal with no JSON gives body null', same(bad, [{ failed: 502, body: null }, { failed: 502, body: null }]), JSON.stringify(bad));

    h.ctx.fetch = async () => { throw new TypeError('Failed to fetch'); };
    const thrown = [await ask('hazriClose', '2026-12'), await ask('hazriMonth', '2026-12')];
    let asked = 0;
    h.ctx.fetch = async () => { asked++; return res(200, {}); };
    h.ctx.navigator.onLine = false;
    const off = [await ask('hazriClose', '2026-12'), await ask('hazriMonth', '2026-12')];
    check('6. offline gives {offline: true}, whether the request throws or the browser says so before it',
      same(thrown.concat(off), [{ offline: true }, { offline: true }, { offline: true }, { offline: true }]) && asked === 0,
      JSON.stringify({ thrown, off, asked }));
    await stopped(h);
    check('6. neither call changes a store', rowsOf(dev) === before);
  }

  /* ---- 7. the power goes before the list reaches the disk (review the-floor-1) ---------------------------------
   * Chrome commits IndexedDB at once and holds the small storage back (more than 30 s and less than 60 s, measured by
   * the review). A mark made with no signal and the power cut inside that: the mark is on the device, and the list that
   * says it still has to go is as it was before it. At the next start every hz- entry here that the server never took
   * (no `receivedAt`, which the server stamps on each it accepts) goes back on the list, and nothing else does. */
  {
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    const nightNow = '2026-12-26';
    const hz = (tag, extra) => Object.assign({ id: 'hz-' + nightNow + '-' + tag, night: nightNow, crewId: 'c-test', mark: 'absent',
      busId: null, seat: null, over: [], via: 'night', madeAt: Date.UTC(2026, 11, 26, 15, 0) }, extra || {});
    const TAKEN = hz('taken', { receivedAt: Date.UTC(2026, 11, 26, 15, 1), by: 'u-sup' });     // as a pull brings it
    const STORED = { id: 'hn-2026-12-25', night: '2026-12-25', people: {}, items: [], storedAt: Date.UTC(2026, 11, 26, 0, 31) };
    await h.DB.putRaw('hazri', clone(TAKEN));
    await h.DB.putRaw('hazri', clone(STORED));
    await dev.idb.quiet();
    const outboxKey = Object.keys(dev.ls).filter((k) => /^v2Outbox/.test(k) && !/^v2OutboxBy/.test(k));
    const atDisk = clone(dev.ls);                                   // the small storage as the disk last had it
    h.ctx.navigator.onLine = false;
    h.ctx.fetch = async () => { throw new TypeError('Failed to fetch'); };
    const MARK = hz('cut'), REFUSED = hz('refused', { mark: 'leave' });
    await h.DB.put('hazri', clone(MARK));
    await h.DB.put('hazri', clone(REFUSED));
    await dev.idb.quiet();
    const listedBefore = outboxKey.some((k) => (dev.ls[k] || '').indexOf('hazri|' + MARK.id) >= 0);
    await stopped(h);
    // the cut: the database keeps both marks, the small storage loses what it had not written; the server had refused one
    dev.ls = atDisk;
    const qKey = Object.keys(dev.ls).filter((k) => /^v2Quarantine/.test(k))[0] || 'v2Quarantine';
    const q = JSON.parse(dev.ls[qKey] || '{}');
    q['hazri|' + REFUSED.id] = { at: 1, status: 403, reason: 'a change to a night that has ended needs a reason' };
    dev.ls[qKey] = JSON.stringify(q);
    const lost = !Object.keys(dev.ls).some((k) => /^v2Outbox/.test(k) && (dev.ls[k] || '').indexOf(MARK.id) >= 0);
    srv.pushes.length = 0;
    srv.stamps = true;
    const h2 = await started(dev, srv);
    await ticks(h2, 3);
    await stopped(h2);
    const went = [].concat.apply([], srv.pushes).filter((r) => r.store === 'hazri').map((r) => r.id);
    srv.pushes.length = 0;
    const h3 = await started(dev, srv);
    await ticks(h3, 3);
    await stopped(h3);
    const third = [].concat.apply([], srv.pushes).filter((r) => r.store === 'hazri').map((r) => r.id);
    check('7. the cut is made: the mark was listed, and after it the list on the disk does not have it',
      listedBefore && lost && !!rowOf(dev, 'hazri', MARK.id), JSON.stringify({ listedBefore, lost, outboxKey }));
    check('7. at the next start the mark made here that the server never took is sent, once',
      went.filter((id) => id === MARK.id).length === 1, JSON.stringify(went));
    check('7. …and not one the server has (it has a receivedAt), nor a stored night, nor one it refused',
      went.indexOf(TAKEN.id) < 0 && went.indexOf(STORED.id) < 0 && went.indexOf(REFUSED.id) < 0, JSON.stringify(went));
    check('7. …and once the server\'s copy is back with its receivedAt, the start after sends none of them again',
      !third.length && (rowOf(dev, 'hazri', MARK.id) || {}).receivedAt != null,
      JSON.stringify({ third, mark: rowOf(dev, 'hazri', MARK.id) }));
  }

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.log(' FAIL the harness itself: ' + (e && e.stack || e)); process.exit(1); });
