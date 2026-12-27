/* The insurance tracker's client data layer: the two new stores, the policy PDF that waits on the device, the one
 * save, and the order a correction goes out in.
 * Run: node test_v2_insurance_db.js   (no browser; exits non-zero on any failure)
 *
 * Contract: docs/v2/plan/insurance-tracker-contract.md §0.2, §0.9, §4.1.1, §4.1.3, §5.2, §8, §12.1; the slice is B3
 * of insurance-tracker-backend-slices.md.
 *
 * What is under test is the real v2/db.js and v2/sync.js, loaded the way a page loads them, against a fake server and
 * an in-memory IndexedDB. The IndexedDB here keeps a transaction's writes to itself until it commits and throws them
 * all away if one request fails, as a browser does: the claim in check 2 is that one save is ALL OR NOTHING, and a
 * stand-in that wrote each put as it came could not tell. Transactions run one after another in the order opened.
 *
 * Why each check matters to the frontend, which builds against these files (frontend slices S4):
 *   1. both stores exist on every device, a new one and one already at v30, and both are sent and kept;
 *   2. the bus, the `po-` record and the in-hand mark are one local transaction: all land or none do;
 *   3. a PDF taken with no signal is a `data:application/pdf` URL on the record. It never goes out inside a push
 *      (JOINED), it comes back on the waiting list after a reload that lost the list (PHOTO_STORES), it goes to
 *      /upload as it is and its link replaces it, and a size refusal is final: a PDF is never made smaller;
 *   4. a correction that moves the expiry sends the new record BEFORE the old one's tombstone (§4.1.3, §5.2), so no
 *      device is ever left with neither term for the bus. The tombstone goes in a later push than the new record, once
 *      the server has taken it, whatever order the save named them in and whether or not the old record was itself
 *      still waiting to go; while the server refuses the new record, the tombstone is not sent at all. (The server
 *      keeps the right enteredBy in either order since B1; the order is the device's good practice, kept because it
 *      costs one line in push().)
 *   9. a paper of a bus changed on this device and not sent yet is kept when a pull brings a newer copy of that bus, and
 *      every other paper is the newer copy's; the next push says which paper it changed (contract 4.7, `papers`) and leaves
 *      the server with both people's papers.
 *
 * DOC_MAX_MB = 3 (§0.10, §12.1) is the UI's constant (v2/ui/policy.js, frontend IN2), checked before the upload is
 * tried. Nothing in db.js or sync.js measures a file; their half is check 3's last part: what the server refuses for
 * size stays refused.
 *
 * INSURANCE_DB_SYNC / INSURANCE_DB_DB point at a changed copy of v2/sync.js / v2/db.js, for the tripwire runs; the
 * real files are never edited from here.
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
const SRC = {
  db: fs.readFileSync(process.env.INSURANCE_DB_DB || path.join(ROOT, 'v2', 'db.js'), 'utf8'),
  sync: fs.readFileSync(process.env.INSURANCE_DB_SYNC || path.join(ROOT, 'v2', 'sync.js'), 'utf8'),
  pull: fs.readFileSync(path.join(ROOT, 'v2', 'pullapply.js'), 'utf8'),
};
// v2/pullapply.js from SRC.pull, so a check can break it as it breaks sync.js.
const pullApply = () => { const box = { module: { exports: {} } }; vm.runInNewContext(SRC.pull, box, { filename: 'v2/pullapply.js' }); return box.module.exports; };
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');

/* A made-up PDF: the bytes start %PDF- as /upload sniffs for, and hold no policy, number or name. */
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n% test fixture\n%%EOF\n').toString('base64');
const HEX = '0123456789abcdef0123456789abcdef';
const PDF_URL = 'https://files.example/uploads/' + HEX + '.pdf';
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
 * `upload(data, n)`: the upload's own answer, { status, body }, 'offline' for no answer at all, or null for the
 * usual one (a link named as this server names an upload). Pushes are kept as sent, batch by batch. `pulls` counts
 * the pulls answered: every tick ends with one, so it is how a check knows a tick has run to its end. */
function newServer() { return { pushes: [], uploads: [], upload: null, shrunk: [], pulls: 0 }; }
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body,
  clone: () => ({ json: async () => body }), headers: { get: () => null } });
async function serve(srv, url, opts) {
  const u = String(url);
  if (u.indexOf('/upload') >= 0) {
    const data = (() => { try { return JSON.parse(opts.body).data; } catch (e) { return ''; } })();
    srv.uploads.push(data);
    const a = srv.upload ? srv.upload(data, srv.uploads.length) : null;
    if (a === 'offline') throw new TypeError('Failed to fetch');
    if (a) return res(a.status, a.body || {});
    return res(200, { url: PDF_URL });
  }
  if (u.indexOf('/push') >= 0) {
    const b = JSON.parse(opts.body);
    if (srv.down) throw new TypeError('Failed to fetch');
    srv.pushes.push(clone(b.records));
    const slow = srv.hold || null;                     // srv.hold(): the answer is this long on its way back
    // srv.refuse(record): the server's reason for turning one record away, as sync_server.py names it, or null.
    // srv.extra(record): what a refusal carries besides, as the server's own copy on a stale one.
    const refused = b.records.map((r) => (srv.refuse ? Object.assign({ store: r.store, id: r.id, reason: srv.refuse(r) }, srv.extra ? srv.extra(r) : null) : null)).filter((r) => r && r.reason);
    if (slow) await slow();
    return res(200, { ok: true, applied: b.records.length - refused.length, rejected: refused.length, refused, maxRev: 1 });
  }
  if (u.indexOf('/pull') >= 0) {
    srv.pulls++;
    if (!srv.table) return res(200, { records: [], maxRev: 1, more: false, tableMax: 1 });
    // srv.table: { 'store|id': { store, id, rev, data } }, answered by rev and by store as the server does.
    const q = new URL(u).searchParams, only = (q.get('store') || '').split(',').filter(Boolean), since = Number(q.get('since') || 0);
    const all = Object.keys(srv.table).map((k) => srv.table[k]), max = Math.max(1, ...all.map((r) => r.rev));
    return res(200, { records: clone(all.filter((r) => r.rev > since && (!only.length || only.indexOf(r.store) >= 0))), maxRev: max, more: false, tableMax: max });
  }
  return res(200, { ok: true });
}

/* ---- a page on a device --------------------------------------------------------------------------------------------
 * `dev` is the device: its small storage (`ls`) and its IndexedDB (`idb`). page() again on the same `dev` is a reload.
 * `o.lsFull(name)`: the browser refuses that write, as a full localStorage does. */
const signedIn = () => ({ v2Token: 'u-sup.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig', v2SyncActor: 'u-sup' });
function device(seed) { return { ls: signedIn(), idb: newIDB(seed) }; }
function page(dev, srv, o) {
  o = o || {};
  const ls = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(dev.ls, k) ? dev.ls[k] : null),
    setItem: (k, v) => { if (o.lsFull && o.lsFull(String(k))) { const e = new Error('exceeded the quota'); e.name = 'QuotaExceededError'; throw e; } dev.ls[k] = String(v); },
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
    AbortController: undefined,
    PullApply: pullApply(),
    // The picture shrinker, counted: a PDF must never be handed to it (contract §8).
    V2: { shrinkDataUrl: async (d) => { srv.shrunk.push(d); return ''; } },
    fetch: (url, opts) => serve(srv, url, opts),
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.localStorage = ls;
  const heard = {};                                   // what the page listens for: online() is the signal coming back
  sandbox.addEventListener = (ev, fn) => { (heard[ev] = heard[ev] || []).push(fn); };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(SRC.db, ctx, { filename: 'v2/db.js' });
  vm.runInContext(SRC.sync, ctx, { filename: 'v2/sync.js' });
  return { dev, srv, ctx, DB: vm.runInContext('DB', ctx), Sync: vm.runInContext('Sync', ctx),
    online: () => (heard.online || []).forEach((fn) => fn()),
    stop: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); } };
}
async function started(dev, srv, o) {
  const h = page(dev, srv, o);
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  h.Sync.start({});
  await ticks(h, 1);
  return h;
}
/* `n` whole ticks, each seen to its pull (Sync.tick returns at once while another tick is running, so calling it is
 * not the same as a tick having run), then the database left with nothing to commit. */
async function ticks(h, n) {
  const want = h.srv.pulls + n, end = Date.now() + 10000;
  while (h.srv.pulls < want && Date.now() < end) { await h.Sync.tick(); await sleep(2); }
  await h.dev.idb.quiet();
}
// The page left alone: no tick of it still running when the next page loads on the same device (a reload).
async function stopped(h) { h.stop(); await sleep(30); await h.dev.idb.quiet(); }
const sent = (srv) => [].concat.apply([], srv.pushes);
const sentOf = (srv, store, id) => sent(srv).filter((r) => r.store === store && r.id === id);
const rowOf = (dev, store, id) => clone(dev.idb.stores[store] && dev.idb.stores[store].rows.get(String(id)));
const queueOf = (dev) => { try { return JSON.parse(dev.ls.v2PhotoQueue || '{}') || {}; } catch (e) { return {}; } };

const BUS = (extra) => Object.assign({ id: 'b1', regNo: 'RJ14 PA 0001', updatedAt: Date.now() - 3 * DAY,
  docs: [{ type: 'Insurance', number: 'TEST/0001', expiry: Date.UTC(2026, 2, 15), photo: '' }] }, extra || {});
const POLICY = (expiry, extra) => Object.assign({ id: 'po-b1-' + expiry, kind: 'policy', busId: 'b1', number: 'TEST/0001',
  start: null, expiry, premium: 12000, idv: null, cover: 'comp', pdf: [], how: 'walk', renews: null, correctedFrom: null }, extra || {});

/* Break one line of sync.js ('sync') or pullapply.js ('pull') at a time, in memory: the scenario must say the thing that
 * line is there for. */
async function mutants(n, run, list) {
  for (const [file, what, from, to, says] of list) {
    const froms = [].concat(from), tos = [].concat(to);            // one line, or two that only break together
    const whole = SRC[file], times = froms.reduce((n, f) => (n === 1 ? whole.split(f).length - 1 : n), 1);
    let red = [];
    if (times === 1) { SRC[file] = froms.reduce((s, f, i) => s.replace(f, () => tos[i]), whole); try { red = await run(); } finally { SRC[file] = whole; } }
    check(n + '. MUTANT must fail: ' + what, times === 1 && red.some((x) => x.indexOf(says) >= 0), times === 1 ? 'said: ' + red.join('; ') : 'the anchor is in ' + file + ' ' + times + ' times, not once');
  }
}

async function main() {
  /* ---- 1. the stores ------------------------------------------------------------------------------------------- */
  {
    const v1 = Number((/const DB_VERSION = (\d+);/.exec(fs.readFileSync(path.join(ROOT, 'db.js'), 'utf8')) || [])[1]);
    const v2 = Number((/const DB_VERSION = (\d+);/.exec(SRC.db) || [])[1]);
    check('1. v2\'s DB_VERSION is at least 31, and above v1\'s (' + v1 + ')', v2 >= 31 && v2 > v1, 'v2 ' + v2 + ', v1 ' + v1);

    // A new device: every store in one upgrade, both new ones keyed by id.
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    const st = dev.idb.stores;
    check('1. a new device opens both stores, keyed by id',
      !!st.policies && st.policies.keyPath === 'id' && !!st.claimnotes && st.claimnotes.keyPath === 'id' && dev.idb.version >= 31);

    // Both are SENT: a store missing from sync.js's list is written on the device and never leaves it.
    await h.DB.put('policies', { id: 'off-b1', kind: 'off', busId: 'b1', on: true, reason: 'sold' });
    await h.DB.put('claimnotes', { id: 'cn-dev1abc', claimId: 'cl-i1', incidentId: 'i1', text: 'surveyor called', lookAgain: null });
    await ticks(h, 3);
    await stopped(h);
    check('1. a policies record and a claimnotes record both go out in a push',
      sentOf(srv, 'policies', 'off-b1').length > 0 && sentOf(srv, 'claimnotes', 'cn-dev1abc').length > 0,
      'pushed: ' + sent(srv).map((r) => r.store + '|' + r.id).join(', '));

    // A device already at v30, holding a claim: the upgrade adds the two and loses nothing.
    const at30 = { version: 30, stores: {} };
    const p0 = page(device(), newServer());
    const keyed = vm.runInContext('STORES', p0.ctx);
    p0.stop();
    for (const n of Object.keys(keyed)) if (n !== 'policies' && n !== 'claimnotes') at30.stores[n] = { keyPath: keyed[n], rows: [] };
    at30.stores.claims.rows = [['cl-i9', { id: 'cl-i9', incidentId: 'i9', busId: 'b1', updatedAt: 1 }]];
    const old = device(at30), srv30 = newServer();
    const h30 = page(old, srv30);
    const kept = await h30.DB.get('claims', 'cl-i9');
    await h30.DB.put('policies', { id: 'hand-b1', kind: 'hand', busId: 'b1', on: true, note: '' });
    await stopped(h30);
    check('1. a device at v30 is taken to 31 or later: both stores added, its claim kept',
      old.idb.version >= 31 && !!old.idb.stores.policies && !!old.idb.stores.claimnotes && !!kept && !!rowOf(old, 'policies', 'hand-b1'));
  }

  /* ---- 2. one save is one transaction: all or nothing (contract §0.9, §5.2) -------------------------------------- */
  const SAVE = (dev) => [
    { store: 'buses', obj: BUS({ docs: [{ type: 'Insurance', number: 'TEST/0001', expiry: Date.UTC(2027, 2, 15), photo: '' }] }) },
    { store: 'policies', obj: POLICY('2027-03-15', { how: 'renew', renews: 'po-b1-2026-03-15' }) },
    { store: 'policies', obj: { id: 'hand-b1', kind: 'hand', busId: 'b1', on: false, note: '' } },
  ];
  {
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    await h.DB.putRaw('buses', BUS());                                  // the bus as pulled
    await h.DB.putRaw('policies', { id: 'hand-b1', kind: 'hand', busId: 'b1', on: true, note: 'agent has it' });
    dev.idb.log.length = 0;
    await h.DB.putMany(SAVE(dev));
    const mine = dev.idb.log.filter((t) => t.mode === 'readwrite' && (t.names.indexOf('policies') >= 0 || t.names.indexOf('buses') >= 0));
    const bus = rowOf(dev, 'buses', 'b1'), po = rowOf(dev, 'policies', 'po-b1-2027-03-15'), hand = rowOf(dev, 'policies', 'hand-b1');
    check('2. the bus, the po- record and the in-hand mark are written in ONE readwrite transaction',
      mine.length === 1 && mine[0].names.indexOf('buses') >= 0 && mine[0].names.indexOf('policies') >= 0,
      JSON.stringify(mine));
    check('2. …and all three landed', !!bus && bus.docs[0].expiry === Date.UTC(2027, 2, 15) && !!po && !!hand && hand.on === false);
    const out = h.Sync.pendingIds('buses').concat(h.Sync.pendingIds('policies')).sort();
    check('2. …each of the three is on the list to send', JSON.stringify(out) === JSON.stringify(['b1', 'hand-b1', 'po-b1-2027-03-15']), JSON.stringify(out));
    await stopped(h);
  }
  {
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    await h.DB.putRaw('buses', BUS());
    await h.DB.putRaw('policies', { id: 'hand-b1', kind: 'hand', busId: 'b1', on: true, note: 'agent has it' });
    await dev.idb.quiet();
    // The base putMany would take for the bus (an R store) is part of the save too: it must not be left behind either.
    const now = () => ({ bus: rowOf(dev, 'buses', 'b1'), base: rowOf(dev, 'outboxbase', 'buses|b1'),
      po: rowOf(dev, 'policies', 'po-b1-2027-03-15'), hand: rowOf(dev, 'policies', 'hand-b1') });
    const before = now();
    dev.idb.failPut = (store, row) => store === 'policies' && row.id === 'hand-b1';   // the LAST of the three fails
    let threw = '';
    try { await h.DB.putMany(SAVE(dev)); } catch (e) { threw = String(e && e.message || e); }
    dev.idb.failPut = null;
    await dev.idb.quiet();
    const out = h.Sync.pendingIds('buses').concat(h.Sync.pendingIds('policies'));
    const after = now();
    await stopped(h);
    check('2. when one write of the save fails, the save says so', !!threw, 'putMany resolved');
    check('2. …and NONE of it is kept: the bus and its base as they were, no po- record, the mark still on',
      !!before.bus && !before.po && JSON.stringify(after) === JSON.stringify(before), JSON.stringify(after));
    check('2. …and nothing of it is on the list to send', out.length === 0, JSON.stringify(out));
  }

  /* ---- 3. the PDF that waits (contract §4.1.1, §8) -------------------------------------------------------------- */
  {
    const ID = 'po-b1-2027-03-15';
    const dev = device(), srv = newServer();
    srv.upload = () => 'offline';                                     // the upload cannot go now
    // The small storage will not take the waiting list, so only the record's own mark can bring the PDF back.
    const h = await started(dev, srv, { lsFull: (k) => /photoqueue/i.test(k) });
    await h.DB.putRaw('buses', BUS());
    // The save as the frontend makes it (contract §8; frontend slices §2.2): the bytes on the record, marked as this
    // device's in the same write (Sync.markTaken), then put on the waiting list.
    const rec = POLICY('2027-03-15', { how: 'renew', pdf: [PDF] });
    h.Sync.markTaken(rec, 'pdf', PDF);
    await h.DB.putMany([{ store: 'buses', obj: SAVE(dev)[0].obj }, { store: 'policies', obj: rec }]);
    const listed = h.Sync.queuePhoto('policies', ID, 'pdf', PDF);
    await ticks(h, 4);
    await stopped(h);
    const went = sentOf(srv, 'policies', ID);
    const here = rowOf(dev, 'policies', ID);
    check('3. a data:application/pdf URL is not refused by the queue: an upload of it was tried', srv.uploads.indexOf(PDF) >= 0,
      srv.uploads.length + ' upload(s)');
    check('3. the record goes out while the PDF waits, with pdf: [] -- no bytes on the wire',
      went.length > 0 && went.every((r) => Array.isArray(r.data.pdf) && r.data.pdf.length === 0),
      JSON.stringify(went.map((r) => r.data.pdf)));
    check('3. …no push carries the PDF\'s bytes anywhere, nor this device\'s marks',
      JSON.stringify(srv.pushes).indexOf('data:application/pdf') < 0 && JSON.stringify(srv.pushes).indexOf('_unsent') < 0);
    check('3. …while the device\'s copy keeps the bytes, marked as its own',
      !!here && JSON.stringify(here.pdf) === JSON.stringify([PDF]) && !!here._unsent && Array.isArray(here._unsent.pdf) && here._unsent.pdf.length === 1);
    check('3. the small storage could not keep the waiting list (so the reload below is the real test)', listed === false && !dev.ls.v2PhotoQueue);

    // A reload, the list lost: requeueUnsent puts the PDF back from the record's mark (PHOTO_STORES).
    const h2 = await started(dev, srv);
    await ticks(h2, 2);
    const q = queueOf(dev);
    check('3. after a reload that lost the list, the PDF is back on it',
      Object.keys(q).some((k) => k.split('|')[0] === 'policies' && k.split('|')[1] === ID && k.split('|')[2] === 'pdf' && q[k] === PDF),
      JSON.stringify(Object.keys(q)));

    // The signal back: the PDF goes to /upload as it is, its link replaces it, and the next push carries the link.
    const tried = srv.uploads.length;
    srv.upload = null;
    await ticks(h2, 6);
    await stopped(h2);
    const after = rowOf(dev, 'policies', ID);
    const last = sentOf(srv, 'policies', ID).slice(-1)[0];
    check('3. the PDF went to /upload exactly as it was taken', srv.uploads.slice(tried).indexOf(PDF) >= 0 && srv.shrunk.length === 0);
    check('3. its link replaced the bytes on the device, and the mark came off',
      !!after && JSON.stringify(after.pdf) === JSON.stringify([PDF_URL]) && after._unsent === undefined, JSON.stringify(after && after.pdf));
    check('3. the next push carried pdf: [link]', !!last && JSON.stringify(last.data.pdf) === JSON.stringify([PDF_URL]),
      JSON.stringify(last && last.data.pdf));
    check('3. …and the waiting list is empty', Object.keys(queueOf(dev)).length === 0, JSON.stringify(queueOf(dev)));
  }
  {
    // Too big (413): a PDF is never made smaller, so the refusal is final -- tried once, off the list, said so.
    const ID = 'po-b1-2027-03-15';
    const dev = device(), srv = newServer();
    srv.upload = (d) => (d === PDF ? { status: 413, body: { error: 'upload too large (max 4 MB)' } } : null);
    const h = await started(dev, srv);
    const rec = POLICY('2027-03-15', { pdf: [PDF] });
    h.Sync.markTaken(rec, 'pdf', PDF);
    await h.DB.putMany([{ store: 'policies', obj: rec }]);
    h.Sync.queuePhoto('policies', ID, 'pdf', PDF);
    await ticks(h, 6);
    await stopped(h);
    const here = rowOf(dev, 'policies', ID);
    check('3. a PDF the server calls too big is tried ONCE and never handed to the picture shrinker',
      srv.uploads.filter((d) => d === PDF).length === 1 && srv.shrunk.length === 0,
      srv.uploads.length + ' upload(s), ' + srv.shrunk.length + ' shrink(s)');
    check('3. …it is off the waiting list, known as refused, and marked so on the record (not as waiting)',
      Object.keys(queueOf(dev)).length === 0 && !!h.Sync.photoRefused(PDF) && !!here && here._unsent === undefined &&
      !!here._refusedHere && Array.isArray(here._refusedHere.pdf));
    check('3. …and its bytes still never went out in a push', JSON.stringify(srv.pushes).indexOf('data:application/pdf') < 0);
  }

  /* ---- 4. a correction: the new record before the old one's tombstone (contract §4.1.3, §5.2) -------------------- */
  const OLD = 'po-b1-2026-03-15', NEW = 'po-b1-2026-03-20';
  const correction = (order) => {
    const entries = {
      bus: { store: 'buses', obj: BUS({ docs: [{ type: 'Insurance', number: 'TEST/0001', expiry: Date.UTC(2026, 2, 20), photo: '' }] }) },
      rec: { store: 'policies', obj: POLICY('2026-03-20', { how: 'correct', correctedFrom: OLD }) },
      tomb: { store: 'policies', obj: { id: OLD, kind: 'policy', busId: 'b1', _deleted: true, correctedTo: NEW } },
    };
    return order.map((k) => entries[k]);
  };
  // Which push (0, 1, ...) first carried the new record, and which the tombstone: the tombstone must come in a LATER
  // one, once the server has answered for the new record, not merely after it in the same batch.
  const order = (srv) => {
    const at = (fn) => srv.pushes.findIndex((b) => b.some(fn));
    const n = at((r) => r.store === 'policies' && r.id === NEW);
    const t = at((r) => r.store === 'policies' && r.id === OLD && r.data && r.data._deleted);
    return { n, t, ok: n >= 0 && t > n,
      seen: srv.pushes.map((b) => '[' + b.map((r) => r.id + (r.data && r.data._deleted ? '(deleted)' : '')).join(', ') + ']').join(' ') };
  };
  {
    // The old record came from the server and nothing of it is waiting: the save's own order.
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    await h.DB.putRaw('buses', BUS());
    await h.DB.putRaw('policies', POLICY('2026-03-15'));
    await h.DB.putMany(correction(['bus', 'rec', 'tomb']));
    await ticks(h, 4);
    await stopped(h);
    const o = order(srv);
    check('4. a correction sends the new po- record BEFORE the old one\'s tombstone (in a later push)', o.ok, o.seen);
  }
  {
    /* The old record is itself still waiting to go (saved with no signal, then corrected before a tick): the list keeps
     * a key where it was FIRST written, so the old one stands ahead of its replacement. */
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    await h.DB.putRaw('buses', BUS());
    await h.DB.put('policies', POLICY('2026-03-15'));
    await h.DB.putMany(correction(['bus', 'rec', 'tomb']));
    const listed = h.Sync.pendingIds('policies');
    await ticks(h, 6);
    await stopped(h);
    const o = order(srv);
    check('4. …also when the old record was still waiting to go, listed ahead of its replacement',
      JSON.stringify(listed) === JSON.stringify([OLD, NEW]) && o.ok, 'listed ' + JSON.stringify(listed) + '; sent ' + o.seen);
  }
  {
    // A save that names the tombstone first.
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    await h.DB.putRaw('buses', BUS());
    await h.DB.putRaw('policies', POLICY('2026-03-15'));
    await h.DB.putMany(correction(['bus', 'tomb', 'rec']));
    await ticks(h, 6);
    await stopped(h);
    const o = order(srv);
    check('4. …and when the save named the tombstone first', o.ok, o.seen);
  }
  {
    /* The server refuses the replacement: the tombstone stays back, so the old term stays on the server rather than the
     * bus losing both. Fixed and saved again, the replacement goes, and the tombstone after it. */
    const dev = device(), srv = newServer();
    srv.refuse = (r) => (r.store === 'policies' && r.id === NEW && r.data.number === 'TEST/0001' ? 'a policy number is at most 60 characters' : null);
    const h = await started(dev, srv);
    await h.DB.putRaw('buses', BUS());
    await h.DB.putRaw('policies', POLICY('2026-03-15'));
    await h.DB.putMany(correction(['bus', 'rec', 'tomb']));
    await ticks(h, 4);
    const held = order(srv);
    await h.DB.patch('policies', NEW, (r) => { r.number = 'TEST/0002'; });
    await ticks(h, 4);
    await stopped(h);
    const o = order(srv);
    check('4. while the server refuses the replacement the tombstone is not sent; fixed, the replacement goes, then it',
      held.n >= 0 && held.t < 0 && o.ok && sent(srv).filter((r) => r.id === NEW && r.data.number === 'TEST/0002').length > 0,
      'while refused: ' + held.seen + '; after: ' + o.seen);
  }

  /* ---- 5. the lists, as written --------------------------------------------------------------------------------- */
  {
    const syncStores = noComments((SRC.sync.match(/const STORES = \[[\s\S]*?\];/) || [''])[0]);
    const photo = (/const PHOTO_STORES = \[([^\]]*)\]/.exec(SRC.sync) || [])[1] || '';
    check('5. sync.js syncs both stores', syncStores.indexOf("'policies'") >= 0 && syncStores.indexOf("'claimnotes'") >= 0);
    check('5. PHOTO_STORES holds policies, and still incidents and claims',
      /'policies'/.test(photo) && /'incidents'/.test(photo) && /'claims'/.test(photo), photo);
    check('5. db.js keys both by id and creates no index',
      /\bpolicies:\s*'id'/.test(SRC.db) && /\bclaimnotes:\s*'id'/.test(SRC.db) && !/createIndex/.test(SRC.db));
  }

  /* ---- 6. THE OFFICE'S POLICY SAVE (insurance-tracker-owner-answers.md 2) ------------------------------------------
   * The office's copies of the garage row and of a bus with a crew phone come `_redacted`, and no `_redacted` copy is
   * pushed: the server would store the gaps. One exception, for the one write the server cuts down to its insurance part
   * (insurance_rules.part_write): a `_redacted` bus, or meta/garage, that Policy.save marked `_insurancePart`. What goes
   * still says `_redacted`, which is what the server refuses from a login that may write the whole record. */
  const officeSave = async () => {
    const dev = device(), srv = newServer(), bad = [];
    const want = (ok, what) => { if (!ok) bad.push(what); };
    srv.refuse = (r) => (r.store === 'buses' && r.id === 'b3' ? 'that insurer is not in the list' : null);
    const h = await started(dev, srv);
    const red = (o) => Object.assign({ _redacted: true }, o), mark = (o) => Object.assign({ _insurancePart: true }, o);
    await h.DB.put('buses', mark(red(BUS())));
    await h.DB.put('meta', mark(red({ key: 'garage', name: 'Test Garage', policyInsurer: { 'TEST/0001': 'ins1' } })));
    await h.DB.put('buses', red(BUS({ id: 'b2' })));                    // a redacted bus nobody marked
    await h.DB.put('drivers', mark(red({ id: 'd1', name: 'Test' })));   // the mark on a store it means nothing on
    await h.DB.put('buses', mark(red(BUS({ id: 'b3' }))));              // marked, and the server turns it away
    await ticks(h, 3);
    const bus = sentOf(srv, 'buses', 'b1')[0], garage = sentOf(srv, 'meta', 'garage')[0];
    want(bus && bus.data.docs[0].number === 'TEST/0001', 'the office\'s marked bus was not pushed');
    want(garage && garage.data.policyInsurer['TEST/0001'] === 'ins1', 'the office\'s marked garage row was not pushed');
    want(bus && garage && bus.data._redacted === true && garage.data._redacted === true, 'a pushed copy no longer says _redacted');
    want(!sentOf(srv, 'buses', 'b2').length, 'an unmarked _redacted bus was pushed');
    want(!sentOf(srv, 'drivers', 'd1').length, 'a marked _redacted crew record was pushed');
    const turned = h.Sync.refused();
    want(turned.length === 1 && turned[0].store === 'buses' && turned[0].id === 'b3' && turned[0].reason === 'that insurer is not in the list',
      'the refused save is not on the refused list with its reason: ' + JSON.stringify(turned));
    await stopped(h);
    return bad;
  };
  {
    const bad = await officeSave();
    check('6. the office\'s policy save is pushed (its _redacted bus and garage row, still saying _redacted); no other _redacted copy is; a refusal is on the refused list', !bad.length, bad.join('; '));
    // Which copies are such a save is PullApply.insuranceSave's to say, for the push and for the pull (check 8).
    const LINE = 'if (rec.data && rec.data._redacted && !PullApply.insuranceSave(rec.store, rec.id, rec.data)) { dropKey(key); saveOutbox(began); continue; }';
    const PART = "if (!row || (store !== 'buses' && !(store === 'meta' && id === 'garage'))) return false;";
    await mutants('6', officeSave, [
      ['sync', 'the exception gone: the save lost without a word', LINE, LINE.replace(' && !PullApply.insuranceSave(rec.store, rec.id, rec.data)', ''), 'marked bus was not pushed'],
      ['sync', 'every _redacted copy let through', LINE, '', 'unmarked _redacted bus was pushed'],
      ['pull', 'the mark let through on any store', PART, 'if (!row) return false;', 'crew record was pushed'],
      ['pull', 'the garage row left out of the exception', PART, PART.replace("id === 'garage'", 'false'), 'garage row was not pushed'],
      ['sync', '_redacted taken off on the way out', '      rec = outgoing(rec); ', '      rec = outgoing(rec); rec.data = Object.assign({}, rec.data); delete rec.data._redacted; ', 'no longer says _redacted'],
    ]);
  }

  /* ---- 8. AN OFFICE SAVE STILL WAITING TO BE SENT OUTLIVES A PULL (insurance-tracker-owner-answers.md 2) ----------------
   * The sends fail, a pull gets through (after a rewind the pull goes first) and brings a newer copy of the same bus and
   * of the garage row: somebody typed an odometer, somebody linked another policy. The renewal is put back on top with
   * `_insuranceSeen` as it was when the office edited, and goes when a send gets through. Then the server's copy is
   * taken as ever. Every other _redacted copy is replaced, as before. `o.plain`: a bus with nothing taken out, which
   * carries no mark and is known by `_insuranceSeen`. */
  const EXP = Date.UTC(2026, 2, 15), NEXT = Date.UTC(2027, 2, 15);
  const paper = (number, expiry) => ({ type: 'Insurance', number, expiry, photo: '' });
  const fitness = (number) => ({ type: 'Fitness', number, expiry: NEXT, photo: '' });
  const heldSave = async (o) => {
    o = o || {};
    const dev = device(), srv = newServer(), bad = [], want = (ok, what) => { if (!ok) bad.push(what); };
    const red = o.plain ? {} : { _redacted: true }, mark = o.plain ? {} : { _insurancePart: true };
    const t0 = Date.now() - 3 * DAY;
    const at = (rev, store, id, data) => { srv.table[store + '|' + id] = { store, id, rev, data }; };
    const bus = (rev, t, more) => at(rev, 'buses', 'b1', Object.assign(BUS({ updatedAt: t, odometer: rev, docs: [paper('TEST/0001', EXP), fitness('F' + rev)] }), red, { _insuranceSeen: { 'TEST/0001': EXP } }, more));
    const garage = (rev, t, links) => at(rev, 'meta', 'garage', { key: 'garage', name: 'Test Garage', updatedAt: t, _redacted: true, policyInsurer: links, _insuranceSeen: links });
    srv.table = {};
    bus(10, t0); garage(11, t0, { 'TEST/0001': 'ins1' });
    at(12, 'buses', 'b2', Object.assign(BUS({ id: 'b2', updatedAt: t0, odometer: 12 }), { _redacted: true, _insuranceSeen: {} }));
    const h = await started(dev, srv);
    await ticks(h, 3);                                                 // the device's own one-time rewind (healOnce) is over
    // The office renews, and the sends fail.
    const mine = rowOf(dev, 'buses', 'b1'), g0 = rowOf(dev, 'meta', 'garage'), b2 = rowOf(dev, 'buses', 'b2');
    want(!!mine && !!g0 && !!b2, 'the first pull did not bring the rows');
    if (bad.length) { await stopped(h); return bad; }
    srv.down = true;
    await h.DB.put('buses', Object.assign(mine, mark, { docs: mine.docs.concat([paper('TEST/0002', NEXT)]) }));
    await h.DB.put('meta', Object.assign(g0, { _insurancePart: true, policyInsurer: { 'TEST/0001': 'ins1', 'TEST/0002': 'ins2' } }));
    await h.DB.put('buses', Object.assign(b2, { docs: [paper('TEST/0099', NEXT)] }));   // a _redacted copy that is no such save
    // Somebody else's changes, and the pull that brings them.
    const t1 = Date.now() + 1000, theirs = o.theirs ? { docs: [paper('TEST/0001', EXP), paper('TEST/0009', NEXT), fitness('F20')], _insuranceSeen: { 'TEST/0001': EXP, 'TEST/0009': NEXT } } : {};
    bus(20, t1, theirs); garage(21, t1, { 'TEST/0001': 'ins1', 'TEST/0007': 'ins1' });
    at(22, 'buses', 'b2', Object.assign(BUS({ id: 'b2', updatedAt: t1, odometer: 22 }), { _redacted: true, _insuranceSeen: {} }));
    const pulls = srv.pulls;
    await h.Sync.reset();
    for (let i = 0; i < 400 && srv.pulls === pulls; i++) { await h.Sync.tick(); await sleep(5); }
    await sleep(60); await dev.idb.quiet();
    want(srv.pulls > pulls && !srv.pushes.length, 'the pull did not run with the sends failing');
    const held = rowOf(dev, 'buses', 'b1'), gHeld = rowOf(dev, 'meta', 'garage'), numbers = (b) => b.docs.map((d) => d.number).join(' ');
    want(numbers(held).indexOf('TEST/0002') >= 0, 'the pull took the renewal off the bus: ' + numbers(held));
    want(held.odometer === 20 && numbers(held).indexOf('F20') >= 0 && numbers(held).indexOf('F10') < 0, 'the rest of the bus is not the copy that arrived');
    want(JSON.stringify(held._insuranceSeen) === JSON.stringify({ 'TEST/0001': EXP }), '_insuranceSeen on the bus is not as it was: ' + JSON.stringify(held._insuranceSeen));
    want(gHeld.policyInsurer['TEST/0002'] === 'ins2' && gHeld.policyInsurer['TEST/0007'] === 'ins1', 'the garage row does not hold both links: ' + JSON.stringify(gHeld.policyInsurer));
    want(JSON.stringify(gHeld._insuranceSeen) === JSON.stringify({ 'TEST/0001': 'ins1' }), '_insuranceSeen on the garage row is not as it was: ' + JSON.stringify(gHeld._insuranceSeen));
    want(numbers(rowOf(dev, 'buses', 'b2')) === 'TEST/0001', 'another _redacted copy was kept over the server\'s');
    // The sends get through. `o.theirs`: somebody else renewed it too, and the server says stale.
    const copy = srv.table['buses|b1'].data;
    if (o.theirs) {
      srv.refuse = (r) => (r.store === 'buses' && r.id === 'b1' ? 'stale' : null);
      srv.extra = (r) => (o.theirs === 'big' || r.id !== 'b1' ? null : { server: { data: clone(copy), updatedAt: copy.updatedAt, rev: 20 } });
    }
    srv.down = false;
    await ticks(h, 3);
    const out = sentOf(srv, 'buses', 'b1')[0], gOut = sentOf(srv, 'meta', 'garage')[0];
    want(out && numbers(out.data).indexOf('TEST/0002') >= 0, 'the renewal was not sent');
    want(gOut && gOut.data.policyInsurer['TEST/0002'] === 'ins2', 'the link was not sent');
    want(out && gOut && JSON.stringify(out.data._insuranceSeen) === JSON.stringify({ 'TEST/0001': EXP }) && gOut.data._redacted === true && (o.plain || out.data._redacted === true), 'what was sent does not say what it was made on');
    if (o.theirs) {
      const b = rowOf(dev, 'buses', 'b1'), turned = h.Sync.refused();
      want(sentOf(srv, 'buses', 'b1').length === 1, 'a refused save was sent again: ' + sentOf(srv, 'buses', 'b1').length);
      want(turned.length === 1 && turned[0].id === 'b1', 'the refusal is not on the refused list: ' + JSON.stringify(turned));
      want(numbers(b) === numbers(copy) && JSON.stringify(b._insuranceSeen) === JSON.stringify(copy._insuranceSeen) && !b._insurancePart, 'the server\'s copy did not take its place: ' + JSON.stringify(b));
    } else {
      // Landed: the server restamps its own copy, and that is what the device holds, its marks gone.
      bus(30, Date.now() + 2000, { docs: [paper('TEST/0001', EXP), paper('TEST/0002', NEXT), fitness('F30')], _insuranceSeen: { 'TEST/0001': EXP, 'TEST/0002': NEXT } });
      await ticks(h, 2);
      const b = rowOf(dev, 'buses', 'b1');
      want(b.odometer === 30 && !b._insurancePart && JSON.stringify(b._insuranceSeen) === JSON.stringify({ 'TEST/0001': EXP, 'TEST/0002': NEXT }), 'once landed, the device does not hold the server\'s copy: ' + JSON.stringify(b));
      want(!h.Sync.pendingIds('buses').length && !h.Sync.refused().length, 'something is still on a list');
    }
    await stopped(h);
    return bad;
  };
  {
    for (const [what, o] of [['a _redacted bus and the garage row', {}], ['a bus with nothing taken out', { plain: true }]]) {
      const bad = await heldSave(o);
      check('8. an office save not sent yet is kept through a pull and sent, saying what it was made on; then the server\'s copy is taken: ' + what, !bad.length, bad.join('; '));
    }
    for (const [what, o] of [['the server\'s copy comes with the refusal', { theirs: 'small' }], ['the copy is too big to come, and is fetched', { theirs: 'big' }]]) {
      const bad = await heldSave(o);
      check('8. somebody else renewed it meanwhile: sent once, on the refused list, and the device holds what is stored: ' + what, !bad.length, bad.join('; '));
    }
    const KEEP = 'if (owed && !turnedDown(key) && insuranceSave(r.store, r.id, local)) {';
    const SEENLINE = 'if (seen === undefined) delete data._insuranceSeen; else data._insuranceSeen = seen;';
    await mutants('8', heldSave, [
      ['pull', 'the server\'s copy over the pending save, as before', KEEP, 'if (false) {', 'the pull took the renewal off the bus'],
      ['pull', '_insuranceSeen taken from the copy that arrived', SEENLINE, '', '_insuranceSeen on the garage row is not as it was'],
      ['pull', 'the device\'s links over the server\'s', 'data.policyInsurer = Object.assign({}, r.data.policyInsurer);', 'data.policyInsurer = {};', 'does not hold both links'],
      ['pull', 'the bus\'s other papers kept old', '.filter(function (d) { return !isInsurance(d); }).concat(docsOf(local).filter(isInsurance))', '.slice(0, 0).concat(docsOf(local))', 'is not the copy that arrived'],
      ['db', 'the garage row left as it stands until its push, as every row that goes whole', '  meta:       [],\n', '', 'does not hold both links'],
      ['pull', 'every pending _redacted copy kept', 'return row._redacted === true ? row._insurancePart === true : !!row._insuranceSeen;', 'return true;', 'another _redacted copy was kept'],
    ]);
    await mutants('8', () => heldSave({ plain: true }), [
      ['pull', 'a bus with nothing taken out not known for a save', ' : !!row._insuranceSeen;', ' : false;', 'the pull took the renewal off the bus'],
    ]);
    const TAKE = ['await DB.putRaw(mine.store, srv ? srv.data : Object.assign({}, mine.data, { updatedAt: 0 }),\n              srv ? asBase(srv.data, srv.updatedAt) : undefined, dgPush);'];
    await mutants('8', () => heldSave({ theirs: 'small' }), [
      ['sync', 'the refused save left on the device', TAKE, '', 'the server\'s copy did not take its place'],
    ]);
    await mutants('8', () => heldSave({ theirs: 'big' }), [
      ['sync', 'the copy that did not come never fetched', 'if (!srv) addRefetch(mine.store);', '', 'the server\'s copy did not take its place'],
      ['sync', 'a refused save held against the copy fetched for it', "refused: putAside, sameBase: DB.sameBase, rFields: DB.rFields, by: madeBy,\n          touched: touched, bases: bases });", "sameBase: DB.sameBase, rFields: DB.rFields, by: madeBy,\n          touched: touched, bases: bases });", 'the server\'s copy did not take its place'],
    ]);
  }

  /* ---- 9. A BUS'S PAPERS CHANGED HERE AND NOT SENT YET OUTLIVE A PULL, from a login that may write the whole bus --------
   * A supervisor renews a bus with no signal, and before the save goes a pull brings a newer copy of that bus. The copy's
   * `docs` used to replace the renewal, the key then sent the server its own papers back, and nobody was told. What is
   * under test is the whole way: the save's base (db.js), the pull (pullapply.js), the next push, and the server after it.
   * `lands` is the server's own answer for a bus, from sync_server.py: _union_papers, the odometer that only goes up, the
   * later stamp a corrected copy is given; and for a push that says which copy it was made on and what it changed there
   * (contract 4.7: base, touched, and papers), every other field and every other paper as stored, never "stale". One that
   * does not say it, and the server from before the pair (`srv.old`), judges the record whole: "stale" when its stamp is not
   * above the stored one. test_sync_sendings.js tells the same with sync_server.py itself. */
  const unionPapers = (old, sent) => {
    const key = (d) => JSON.stringify([d.type, d.number]), ver = (d) => d.ver || 0, seen = {};
    const out = sent.map((d) => {
      seen[key(d)] = 1;
      const was = old.filter((x) => key(x) === key(d))[0];
      if (!was) return d;
      const win = ver(was) > ver(d) && (was.removedAt || d.removedAt) ? was : d, top = Math.max(ver(was), ver(d));
      return top && ver(win) !== top ? Object.assign({}, win, { ver: top }) : win;
    });
    return out.concat(old.filter((d) => !seen[key(d)]));
  };
  const R_BUS = ['regNo', 'company', 'model', 'chassis', 'engine'];
  const keepPapers = (old, sent, named) => {
    const key = (type, number) => JSON.stringify([type, number]), mine = named.map((p) => key(p[0], p[1]));
    return sent.map((d) => (mine.indexOf(key(d.type, d.number)) >= 0 ? d : old.filter((x) => key(x.type, x.number) === key(d.type, d.number))[0] || d));
  };
  const lands = (srv) => {
    const at = (r) => srv.table[r.store + '|' + r.id];
    srv.refuse = (r) => {
      const row = at(r), old = row && row.data, data = clone(r.data), before = JSON.stringify(data);
      const pair = !!old && !srv.old && Number.isInteger(r.base) && Array.isArray(r.touched);
      if (pair) {
        Object.keys(Object.assign({}, old, data)).forEach((k) => {
          if (k === 'updatedAt' || r.touched.indexOf(k) >= 0) return;
          if (k in old) data[k] = clone(old[k]); else delete data[k];
        });
        if (r.store === 'buses' && r.touched.indexOf('docs') >= 0 && Array.isArray(r.papers)) data.docs = keepPapers(old.docs || [], data.docs || [], r.papers);
        if (old.updatedAt > r.base || data.updatedAt <= old.updatedAt) data.updatedAt = Math.max(data.updatedAt, Date.now(), old.updatedAt) + 1;
      }
      if (old) {
        if (r.store === 'buses') { data.docs = unionPapers(old.docs || [], data.docs || []); data.odometer = Math.max(old.odometer || 0, data.odometer || 0); }
        Object.keys(old).forEach((k) => { if (!(k in data) && R_BUS.indexOf(k) < 0) data[k] = old[k]; });
        if (JSON.stringify(Object.assign({}, data, { updatedAt: 0 })) === JSON.stringify(Object.assign({}, old, { updatedAt: 0 }))) return null;
        if (JSON.stringify(data) !== before) data.updatedAt = Math.max(data.updatedAt + 1, Date.now(), old.updatedAt + 1);
        if (!(data.updatedAt > old.updatedAt)) return 'stale';
      }
      srv.rev = (srv.rev || 100) + 1;
      srv.table[r.store + '|' + r.id] = { store: r.store, id: r.id, rev: srv.rev, data };
      return null;
    };
    srv.extra = (r) => { const row = at(r); return row ? { server: { data: clone(row.data), updatedAt: row.data.updatedAt, rev: row.rev } } : null; };
  };
  const PIC = (n) => 'data:image/jpeg;base64,' + new Array(n + 1).join('A');
  const of = (bus, number) => (bus.docs || []).filter((d) => d.number === number)[0] || {};
  const nums = (bus) => (bus.docs || []).map((d) => d.number).join(' ');
  /* A yard: the bus as the server has it, this device with its copy of it, and the ways the two of them move. */
  const yard = async (o) => {
    o = o || {};
    const dev = device(), srv = newServer();
    srv.table = {};
    const docs = [paper('TEST/0001', EXP), { type: 'Fitness', number: 'FIT-1', expiry: 1, photo: '' }, { type: 'Permit', number: 'PER-1', expiry: 1, photo: o.pic || '' }];
    srv.table['buses|b1'] = { store: 'buses', id: 'b1', rev: 10, data: BUS({ updatedAt: Date.now() - 3 * DAY, odometer: 100, company: 'Test Roadways', docs }) };
    lands(srv);
    const h = await started(dev, srv);
    await ticks(h, 3);                                  // the device's own one-time rewind is over
    const y = { dev, srv, h, bad: [], want: (ok, what) => { if (!ok) y.bad.push(what); },
      here: () => rowOf(dev, 'buses', 'b1'), there: () => srv.table['buses|b1'].data, note: () => rowOf(dev, 'outboxbase', 'buses|b1') };
    // A save here, with the signal gone: what a screen does, a read and then a put.
    y.save = async (fn, how) => {
      srv.down = true;
      const b = await h.DB.get('buses', 'b1');
      fn(b);
      if (how === 'many') await h.DB.putMany([{ store: 'buses', obj: b }]);
      else if (how === 'bulk') await h.DB.bulkPut('buses', [b]);
      else if (how === 'patch') await h.DB.patch('buses', 'b1', (row) => { fn(row); });
      else await h.DB.put('buses', b);
      await dev.idb.quiet();
    };
    // Somebody else's save, on the server already. `ahead`: how far its stamp is past now (their clock, or a later save).
    y.theirs = (fn, ahead, stamp) => {
      const b = clone(y.there());
      fn(b);
      b.updatedAt = stamp !== undefined ? stamp : Date.now() + (ahead === undefined ? 60000 : ahead);
      srv.rev = (srv.rev || 100) + 1;
      srv.table['buses|b1'] = { store: 'buses', id: 'b1', rev: srv.rev, data: b };
    };
    // The pull gets through, the sends do not.
    y.pull = async () => {
      srv.down = true;
      const n = srv.pulls, sent0 = srv.pushes.length;
      await h.Sync.reset();
      for (let i = 0; i < 400 && srv.pulls === n; i++) { h.online(); await sleep(5); }
      await sleep(30); await dev.idb.quiet();
      y.want(srv.pulls > n && srv.pushes.length === sent0, 'the pull did not run with the sends failing');
    };
    y.signal = async () => { srv.down = false; h.online(); await ticks(h, 3); };
    y.landed = () => {
      y.want(!h.Sync.refused().length, 'it is on the refused list: ' + JSON.stringify(h.Sync.refused()));
      y.want(!h.Sync.pendingIds('buses').length, 'it is still waiting');
    };
    y.end = async () => { await stopped(h); return y.bad; };
    return y;
  };
  const renewed = (b) => { b.docs = (b.docs || []).concat([paper('TEST/0002', NEXT)]); };
  const change = (number, more) => (b) => { b.docs = b.docs.map((d) => (d.number === number ? Object.assign({}, d, more) : d)); };
  const removed = (number) => (b) => { b.docs = b.docs.map((d) => (d.number === number ? Object.assign({}, d, { ver: (d.ver || 0) + 1, removedAt: Date.now(), removedBy: 'u-x' }) : d)); };
  const both = (...fns) => (b) => fns.forEach((fn) => fn(b));
  const full = {
    // The bug itself, by each way a screen writes a bus.
    renewal: async (how) => {
      const y = await yard();
      await y.save(renewed, how);
      y.theirs(both(change('FIT-1', { expiry: 2 }), (b) => { b.odometer = 200; b.docs.push({ type: 'PUC', number: 'PUC-9', expiry: 9 }); }));
      await y.pull();
      const b = y.here();
      y.want(nums(b).indexOf('TEST/0002') >= 0, 'the pull took the renewal off the bus: ' + nums(b));
      y.want(of(b, 'FIT-1').expiry === 2 && nums(b).indexOf('PUC-9') >= 0 && b.odometer === 200, 'the rest is not the copy that arrived: ' + JSON.stringify(b));
      y.want(y.h.Sync.pendingIds('buses').length === 1, 'the save is not waiting any more');
      await y.signal();
      const s = y.there();
      y.want(nums(s).indexOf('TEST/0002') >= 0 && of(s, 'FIT-1').expiry === 2 && nums(s).indexOf('PUC-9') >= 0, 'the server does not hold both people\'s papers: ' + JSON.stringify(s.docs));
      y.landed();
      return y.end();
    },
    // An odometer typed here is no claim on any paper -- nor is a paper written back in another key order.
    odometer: async () => {
      const y = await yard();
      await y.save((b) => { b.odometer = 150; b.docs = b.docs.map((d) => ({ photo: d.photo, expiry: d.expiry, number: d.number, type: d.type, removedAt: null })); });
      y.theirs(both(change('FIT-1', { expiry: 2 }), removed('PER-1')));
      await y.pull();
      y.want(of(y.here(), 'FIT-1').expiry === 2 && !!of(y.here(), 'PER-1').removedAt, 'an old paper went over somebody\'s newer one: ' + JSON.stringify(y.here().docs));
      await y.signal();
      y.want(of(y.there(), 'FIT-1').expiry === 2 && !!of(y.there(), 'PER-1').removedAt, 'the server got an old paper: ' + JSON.stringify(y.there().docs));
      return y.end();
    },
    // One paper, two people: the server's rule, so the screen shows what the next push will store.
    removal: async () => {
      const y = await yard();
      await y.save(both(removed('PER-1'), change('FIT-1', { expiry: 5 }), change('TEST/0001', { expiry: 7 })));
      y.theirs(both(change('PER-1', { expiry: 3 }), removed('FIT-1'), change('TEST/0001', { expiry: 8 })));
      await y.pull();
      const b = y.here();
      y.want(!!of(b, 'PER-1').removedAt && of(b, 'PER-1').ver === 1, 'a paper removed here came back: ' + JSON.stringify(of(b, 'PER-1')));
      y.want(!!of(b, 'FIT-1').removedAt, 'a paper the other person removed came back: ' + JSON.stringify(of(b, 'FIT-1')));
      y.want(of(b, 'TEST/0001').expiry === 7, 'a paper both changed is not the one the server would keep: ' + JSON.stringify(of(b, 'TEST/0001')));
      await y.signal();
      y.want(JSON.stringify(y.there().docs) === JSON.stringify(b.docs), 'the server does not hold what the screen showed: ' + JSON.stringify(y.there().docs));
      y.landed();
      return y.end();
    },
    // Three edits and two pulls before one push: measured against the papers before the FIRST edit, then against the copy that arrived.
    several: async () => {
      const y = await yard();
      await y.save(renewed);
      await y.save(change('FIT-1', { expiry: 5 }));
      await y.save((b) => { b.odometer = 170; });
      y.theirs(change('PER-1', { expiry: 3 }));
      await y.pull();
      y.want(nums(y.here()).indexOf('TEST/0002') >= 0 && of(y.here(), 'FIT-1').expiry === 5 && of(y.here(), 'PER-1').expiry === 3, 'the first pull: ' + JSON.stringify(y.here().docs));
      y.theirs(change('PER-1', { expiry: 4 }), 120000);
      await y.pull();
      y.want(nums(y.here()).indexOf('TEST/0002') >= 0 && of(y.here(), 'FIT-1').expiry === 5 && of(y.here(), 'PER-1').expiry === 4, 'the second pull: ' + JSON.stringify(y.here().docs));
      await y.signal();
      y.want(nums(y.there()).indexOf('TEST/0002') >= 0 && of(y.there(), 'FIT-1').expiry === 5 && of(y.there(), 'PER-1').expiry === 4, 'the server: ' + JSON.stringify(y.there().docs));
      y.landed();
      return y.end();
    },
    // A copy that arrived and was OLDER than the edit is not what the papers here came from.
    older: async () => {
      const y = await yard();
      // Another bus in the same page, whose copy IS taken: a page with nothing to write is not written at all.
      const other = (t) => { y.srv.rev = (y.srv.rev || 100) + 1; y.srv.table['buses|b2'] = { store: 'buses', id: 'b2', rev: y.srv.rev, data: BUS({ id: 'b2', updatedAt: t }) }; };
      await y.save((b) => { b.odometer = 150; });
      y.theirs(change('FIT-1', { expiry: 2 }), -60000);
      other(Date.now());
      await y.pull();
      y.want(of(y.here(), 'FIT-1').expiry === 1, 'the older copy was taken: this checks nothing');
      y.theirs(change('PER-1', { expiry: 3 }));
      await y.pull();
      y.want(of(y.here(), 'FIT-1').expiry === 2 && of(y.here(), 'PER-1').expiry === 3, 'an old paper went over somebody\'s newer one: ' + JSON.stringify(y.here().docs));
      return y.end();
    },
    // An edit made while a push is out: what that push carried is the server's from then on.
    during: async () => {
      const y = await yard();
      await y.save(change('FIT-1', { expiry: 5 }));
      const land = y.srv.refuse;
      let second = null;
      y.srv.refuse = (r) => { if (!second && r.store === 'buses') second = (async () => { const b = await y.h.DB.get('buses', 'b1'); renewed(b); await y.h.DB.put('buses', b); })(); return land(r); };
      const slow = y.srv.hold = () => new Promise((r) => setTimeout(r, 60));
      y.srv.down = false; y.h.online();
      for (let i = 0; i < 400 && !second; i++) await sleep(5);
      await second; y.srv.down = true;                  // the second edit is in; nothing more goes
      await sleep(120); await y.dev.idb.quiet();
      y.want(!!slow && of(y.there(), 'FIT-1').expiry === 5 && nums(y.there()).indexOf('TEST/0002') < 0 && y.h.Sync.pendingIds('buses').length === 1, 'the second edit did not fall inside the push: this checks nothing');
      y.srv.hold = null;
      y.theirs(change('FIT-1', { expiry: 6 }));
      await y.pull();
      y.want(nums(y.here()).indexOf('TEST/0002') >= 0, 'the edit made during the push was lost: ' + nums(y.here()));
      y.want(of(y.here(), 'FIT-1').expiry === 6, 'a paper already sent went back over the next person\'s: ' + JSON.stringify(of(y.here(), 'FIT-1')));
      await y.signal();
      y.want(nums(y.there()).indexOf('TEST/0002') >= 0 && of(y.there(), 'FIT-1').expiry === 6, 'the server: ' + JSON.stringify(y.there().docs));
      y.landed();
      return y.end();
    },
    /* Sent by the version before this one and never answered: what that sending carried of the papers nobody can say, so the
     * whole list is meant, here and in the push, as that version meant it. Nothing of this device's is lost. */
    before: async () => {
      const y = await yard();
      await y.save(both(renewed, change('FIT-1', { expiry: 5 })));
      const rows = y.dev.idb.stores.outboxbase.rows, n = clone(rows.get('buses|b1'));
      y.want(!!n && n.whole === true && !n.sent, 'no snapshot of the copy the save was made on: ' + JSON.stringify(n));
      n.sent = { last: ['pg-old', 1], over: { 'pg-old': 1 }, f: { docs: { a: ['pg-old', 1], w: ['pg-old', 1], v: [1, 2] } } };
      rows.set('buses|b1', n);
      y.theirs(both(change('TEST/0001', { expiry: 8 }), (b) => { b.odometer = 210; }));
      await y.pull();
      const b = y.here();
      y.want(nums(b).indexOf('TEST/0002') >= 0 && of(b, 'FIT-1').expiry === 5, 'a paper changed here was let go: ' + JSON.stringify(b.docs));
      y.want(b.odometer === 210, 'the rest is not the copy that arrived: ' + b.odometer);
      await y.signal();
      const out = sentOf(y.srv, 'buses', 'b1')[0] || { touched: [] };
      y.want(out.touched.indexOf('docs') >= 0 && !('papers' in out), 'sent as ' + JSON.stringify([out.touched, out.papers]));
      y.want(nums(y.there()).indexOf('TEST/0002') >= 0 && of(y.there(), 'FIT-1').expiry === 5, 'the server: ' + JSON.stringify(y.there().docs));
      y.landed();
      return y.end();
    },
    // NOT waiting, and a snapshot an earlier build left beside it, of a copy long gone: the first edit is measured on the row as it stands.
    leftOver: async (how) => {
      const y = await yard();
      y.dev.idb.stores.outboxbase.rows.set('buses|b1', { key: 'buses|b1', store: 'buses', id: 'b1', whole: true, at: 1, baseAt: 1,
        base: { id: 'b1', regNo: 'RJ14 PA 0001', docs: [{ type: 'Permit', number: 'PER-1', expiry: 9, photo: '' }] } });
      await y.save(change('FIT-1', { expiry: 5 }), how);
      y.theirs(change('PER-1', { expiry: 3 }));
      await y.pull();
      y.want(of(y.here(), 'FIT-1').expiry === 5 && of(y.here(), 'PER-1').expiry === 3, 'the first edit was measured on the left-over: ' + JSON.stringify(y.here().docs));
      await y.signal();
      const out = sentOf(y.srv, 'buses', 'b1')[0] || {};
      y.want(JSON.stringify(out.papers) === '[["Fitness","FIT-1"]]', 'sent as a change of ' + JSON.stringify(out.papers));
      return y.end();
    },
    // A renewal saved together with a field two people can disagree on: the refusal is re-applied, and the papers with it.
    // Only a server from before the pair says stale to a bus; gone back to it, the device must still lose nothing.
    stale: async () => {
      const y = await yard();
      y.srv.old = true;
      await y.save(both(renewed, (b) => { b.company = 'Mine'; }));
      y.theirs(both(change('FIT-1', { expiry: 2 }), (b) => { b.company = 'Theirs'; }));
      await y.signal();
      y.want(y.srv.pushes.length > 1, 'it was not refused as stale first: this checks nothing');
      y.want(y.there().company === 'Mine' && nums(y.there()).indexOf('TEST/0002') >= 0, 'the server: ' + y.there().company + ', ' + nums(y.there()));
      y.want(nums(y.here()).indexOf('TEST/0002') >= 0, 'the re-apply took the renewal off the bus: ' + nums(y.here()));
      y.want(of(y.there(), 'FIT-1').expiry === 2 && of(y.here(), 'FIT-1').expiry === 2, 'the re-apply put an old paper back: ' + JSON.stringify(y.there().docs));
      y.landed();
      return y.end();
    },
    /* THE NEXT PERSON'S SAVE, ONE MILLISECOND AFTER THE COPY THAT ARRIVED. The row here, with this device's papers put back
     * on that copy, is no newer than it, or that save would never be taken; what goes says the copy it stands on. */
    nextMs: async () => {
      const y = await yard();
      await y.save(renewed);
      y.theirs(change('FIT-1', { expiry: 2 }));
      await y.pull();
      const t2 = y.there().updatedAt;
      y.theirs(both(change('FIT-1', { expiry: 3 }), (b) => { b.company = 'Theirs'; }), 0, t2 + 1);
      await y.pull();
      const b = y.here();
      y.want(of(b, 'FIT-1').expiry === 3 && b.company === 'Theirs', 'the save of one millisecond later was missed: ' + JSON.stringify([b.company, b.docs]));
      y.want(nums(b).indexOf('TEST/0002') >= 0, 'the renewal went with it: ' + nums(b));
      await y.signal();
      const out = sentOf(y.srv, 'buses', 'b1')[0] || { data: {} };
      y.want(out.base === t2 + 1 && JSON.stringify(out.papers) === '[["Insurance","TEST/0002"]]' && !('papers' in out.data) && !('_papers' in out.data), 'sent as ' + JSON.stringify([out.base - t2, out.papers]));
      const s = y.there();
      y.want(of(s, 'FIT-1').expiry === 3 && s.company === 'Theirs' && nums(s).indexOf('TEST/0002') >= 0, 'the server: ' + JSON.stringify([s.company, s.docs]));
      y.landed();
      await ticks(y.h, 1);
      y.want(y.here().updatedAt === s.updatedAt, 'once sent, the row here is not the server\'s own: ' + JSON.stringify(y.here()));
      return y.end();
    },
    /* The same save, on the server and not pulled here when ours goes. Ours says which paper it changed, so a paper added
     * meanwhile, one changed in place and a field all stand beside it, and nobody is told to look again. */
    nextMsThere: async (added) => {
      const y = await yard();
      await y.save(renewed);
      y.theirs(change('FIT-1', { expiry: 2 }));
      await y.pull();
      y.theirs(added ? (b) => { b.docs.push({ type: 'PUC', number: 'PUC-9', expiry: 9 }); } : both(change('FIT-1', { expiry: 3 }), (b) => { b.company = 'Theirs'; }), 0, y.there().updatedAt + 1);
      const theirs = clone(y.there());
      await y.signal();
      const s = y.there();
      y.want(theirs.docs.every((d) => JSON.stringify(of(s, d.number)) === JSON.stringify(d)) && s.company === theirs.company, 'the save of one millisecond later was written over: ' + JSON.stringify(s));
      y.want(nums(s).indexOf('TEST/0002') >= 0, 'the server does not hold both: ' + JSON.stringify(s));
      await ticks(y.h, 1);
      y.want(of(y.here(), 'FIT-1').expiry === of(theirs, 'FIT-1').expiry && y.here().company === theirs.company && nums(y.here()).indexOf('TEST/0002') >= 0, 'here: ' + JSON.stringify(y.here()));
      y.landed();
      return y.end();
    },
    /* The same save, reaching the server AFTER ours, its stamp older than ours: it says the copy it was made on and what it
     * changed there, and is taken beside ours. */
    nextMsLate: async () => {
      const y = await yard();
      await y.save(renewed);
      y.theirs(change('FIT-1', { expiry: 2 }));
      const copy = clone(y.there());                    // what the other person's device holds
      await y.pull();
      await y.signal();
      y.want(y.there().updatedAt > copy.updatedAt, 'ours is not stored above the copy: ' + (y.there().updatedAt - copy.updatedAt));
      const late = (more, t) => y.srv.refuse({ store: 'buses', id: 'b1', base: copy.updatedAt, touched: Object.keys(more), data: Object.assign(clone(copy), more, { updatedAt: t }) });
      y.want(late({ company: 'Theirs' }, copy.updatedAt + 1) === null, 'the other person\'s save was refused as stale');
      y.want(y.there().company === 'Theirs' && nums(y.there()).indexOf('TEST/0002') >= 0, 'the server does not hold both: ' + JSON.stringify(y.there()));
      await ticks(y.h, 1);
      y.want(y.here().company === 'Theirs' && nums(y.here()).indexOf('TEST/0002') >= 0, 'this device missed it: ' + JSON.stringify(y.here()));
      return y.end();
    },
    /* ...and where both changed a paper in place, two different ones, on two real devices that hold one copy: both stand,
     * whatever the stamps, and nobody is told anything. */
    nextMsLevel: async (what) => {
      const y = await yard();
      y.theirs((b) => { b.odometer = 110; }, 0);
      const other = await started(device(), y.srv);      // the other person's device: it holds the same copy
      await ticks(other, 3); await ticks(y.h, 1);
      const t2 = y.there().updatedAt, rows = other.dev.idb.stores.buses.rows;
      y.want(y.here().updatedAt === t2 && rows.get('b1').updatedAt === t2, 'the two devices do not hold one copy: this checks nothing');
      y.srv.down = true;
      const b = await other.DB.get('buses', 'b1');
      (what === 'field' ? (r) => { r.company = 'Theirs'; } : change('PER-1', { expiry: 3 }))(b);
      await other.DB.put('buses', b); await other.dev.idb.quiet();
      rows.set('b1', Object.assign(clone(rows.get('b1')), { updatedAt: t2 + 1 }));       // saved one millisecond after the copy
      y.srv.refuse({ store: 'buses', id: 'b1', base: t2, touched: ['docs'], papers: [['Fitness', 'FIT-1']], data: Object.assign(clone(y.there()), { updatedAt: t2 + 1, docs: y.there().docs.map((d) => (d.number === 'FIT-1' ? Object.assign({}, d, { expiry: 5 }) : d)) }) });
      y.want(of(y.there(), 'FIT-1').expiry === 5, 'ours is not stored: this checks nothing');
      y.srv.down = false; other.online(); await ticks(other, 3);
      const s = y.there(), theirs = rowOf(other.dev, 'buses', 'b1');
      y.want(of(s, 'FIT-1').expiry === 5, 'ours was written over: ' + JSON.stringify(s.docs));
      y.want(!other.Sync.refused().length, 'somebody was told to look again: ' + JSON.stringify(other.Sync.refused()));
      if (what === 'field') y.want(s.company === 'Theirs', 'the field did not land: ' + s.company);
      else y.want(of(s, 'PER-1').expiry === 3 && of(theirs, 'PER-1').expiry === 3 && of(theirs, 'FIT-1').expiry === 5, 'the two papers do not both stand: ' + JSON.stringify([s.docs, theirs.docs]));
      await stopped(other);
      return y.end();
    },
    // A paper's photo kept as bytes is compared, and is not stored a second time.
    photo: async () => {
      const y = await yard({ pic: PIC(300000) });
      await y.save((b) => { b.docs = b.docs.map((d) => (d.number === 'PER-1' ? Object.assign({}, d, { photo: PIC(299999) + 'B' }) : d)); });
      const size = JSON.stringify(y.note()).length;
      y.want(size < 1000, 'the snapshot holds ' + size + ' characters');
      y.theirs(change('FIT-1', { expiry: 2 }));
      await y.pull();
      y.want(of(y.here(), 'PER-1').photo.slice(-1) === 'B' && of(y.here(), 'FIT-1').expiry === 2, 'a new photo on a paper was not kept');
      y.want(JSON.stringify(y.note()).length < 1000, 'the snapshot after the pull holds the photo');
      return y.end();
    },
  };
  {
    for (const [what, run] of [
      ['a renewal saved in one transaction with its policy (putMany) is kept through the pull, beside every paper that arrived; then the server holds both', () => full.renewal('many')],
      ['...the same, by a plain put', () => full.renewal('put')], ['...by DB.patch', () => full.renewal('patch')], ['...by bulkPut', () => full.renewal('bulk')],
      ['an odometer typed here puts no old paper over somebody\'s newer one', full.odometer],
      ['one paper changed or removed by both: as the server would keep it, here and there', full.removal],
      ['several edits and two pulls before one push', full.several],
      ['a copy older than the edit does not move what the papers are measured against', full.older],
      ['an edit made while a push is out: kept, and what was sent is not put back over the next person\'s change', full.during],
      ['a bus the version before this one sent and had no answer for: its papers go back whole, as that version meant them, and nothing here is lost', full.before],
      ['a bus nobody owed, an old snapshot left beside it: its first edit is measured on the row as it stands', () => full.leftOver('put')],
      ['...by putMany', () => full.leftOver('many')], ['...by DB.patch', () => full.leftOver('patch')], ['...by bulkPut', () => full.leftOver('bulk')],
      ['a server from before the pair: a renewal saved with the company changed, refused as stale and re-applied, keeps its papers and everybody else\'s', full.stale],
      ['somebody\'s save one millisecond after the copy that arrived is taken here, under the renewal, and both reach the server', full.nextMs],
      ['...that save on the server and not pulled yet: a paper added is joined to ours', () => full.nextMsThere(true)],
      ['...a field and a paper changed there: ours lands beside both, and nobody is told to look again', () => full.nextMsThere(false)],
      ['...that save reaching the server after ours: taken, not refused as stale, and it arrives here', full.nextMsLate],
      ['...a field changed there by another real device while ours changed a paper: both held', () => full.nextMsLevel('field')],
      ['...another paper of the same bus changed there: both held, here and there', () => full.nextMsLevel('paper')],
      ['a photo held as bytes on a paper is compared and not stored again', full.photo],
    ]) {
      const bad = await run();
      check('9. ' + what, !bad.length, bad.join('; '));
    }
    const NAME = 'if (!had.has(_paperPrint(d))) name(d.type, d.number);', PUT = 'for (const f of step.names) PullApply.putBack(store, merged, srv.data, local, f, was[id]);';
    for (const [run, list] of [
      [() => full.renewal('many'), [
        ['pull', 'the arriving papers over the renewal, as before', 'if (kept) data.docs = kept;', '', 'the pull took the renewal off the bus'],
      ]],
      [full.odometer, [
        ['db', 'every paper here taken for this device\'s change', NAME, 'name(d.type, d.number);', 'an old paper went over'],
        ['db', 'a paper written back in another order read as changed', 'Object.keys(x).sort().forEach((n) =>', 'Object.keys(x).forEach((n) =>', 'an old paper went over'],
        ['db', 'a field a paper holds as null read as a change', 'if (d[k] !== null && d[k] !== undefined) has[k] = d[k];', 'has[k] = d[k];', 'an old paper went over'],
      ]],
      [full.removal, [
        ['pull', 'ours always wins, whatever the counter says', 'const win = a > b && (theirs.removedAt || ours.removedAt) ? theirs : ours;', 'const win = ours;', 'a paper the other person removed came back'],
      ]],
      [full.older, [['sync', 'a copy that was not written taken for the base', "if (won.has(key + '|' + r.rev) && stillOwed(key) && DB.rebase)", 'if (stillOwed(key) && DB.rebase)', 'an old paper went over']]],
      [full.during, [['sync', 'what was sent still read as this device\'s change', 'try { await DB.rebase(rec.store, rec.id, rec.data, dgPush, { heard: heardBy(rec), base: rec.base }); }', 'try { }', 'a paper already sent went back over']]],
      [() => full.leftOver('put'), [['db', 'which papers changed not said', 'if (papers) said.papers = papers;', '', 'sent as a change of']]],
      [() => full.nextMsThere(false), [['db', 'which papers changed not said', 'if (papers) said.papers = papers;', '', 'was written over']]],
      [full.stale, [
        ['sync', 'the stale re-apply leaves the server\'s papers', PUT, "for (const f of step.names) if (f !== 'docs') PullApply.putBack(store, merged, srv.data, local, f, was[id]);", 'the re-apply took the renewal off the bus'],
        ['sync', 'the stale re-apply puts the whole list back', PUT, 'for (const f of step.names) PullApply.putBack(store, merged, srv.data, local, f, null);', 'the re-apply put an old paper back'],
      ]],
      [full.photo, [['db', 'a list too big to keep read as one paper', 'big.p = _papersOf(v).map(_paperPrint);', 'big.q = 1;', 'a new photo on a paper was not kept']]],
    ]) await mutants('9', run, list);
  }

  /* ---- 7. WHICH BUSES ARE IN SERVICE STAYS ON THE DEVICE (insurance-tracker-owner-answers.md 1) ------------------------
   * Policy.refreshActive keeps the server's answer as this device's own row in `meta`. It is never sent: putRaw lists
   * nothing, and of `meta` the garage row alone is listed even by a plain put. */
  const staysHere = async () => {
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    const row = (at) => ({ key: 'insActive', asOf: at, days: 30, at, updatedAt: at, buses: [{ busId: 'b1', reg: 'MP09AB1234', sources: ['gps'], lastSeen: at }] });
    await h.DB.putRaw('meta', row(1), undefined, h.DB.gen());
    await h.DB.put('meta', row(2));
    await h.DB.put('meta', { key: 'garage', name: 'Test Garage' });
    await ticks(h, 3);
    const out = { kept: rowOf(dev, 'meta', 'insActive'), sent: sentOf(srv, 'meta', 'insActive').length, garage: sentOf(srv, 'meta', 'garage').length, left: h.Sync.pendingIds('meta') };
    await stopped(h);
    return out;
  };
  {
    const good = (o) => !!o.kept && o.kept.at === 2 && o.sent === 0 && o.garage > 0 && !o.left.length;
    const a = await staysHere();
    check('7. the in-service answer is on the device and never pushed; the garage row beside it is', good(a), JSON.stringify(a));
    const whole = SRC.sync, from = "if (store === 'meta' && id !== 'garage' && String(id).indexOf('away:') !== 0) return;", n = whole.split(from).length - 1;
    let b = null;
    if (n === 1) { SRC.sync = whole.replace(from, ''); try { b = await staysHere(); } finally { SRC.sync = whole; } }
    check('7. MUTANT must fail: every row of meta put on the list to send', n === 1 && !!b && b.sent > 0, n === 1 ? JSON.stringify(b) : 'the anchor is in sync.js ' + n + ' times, not once');
  }

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
