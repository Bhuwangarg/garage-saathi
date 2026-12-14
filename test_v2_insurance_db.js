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
};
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
    srv.pushes.push(clone(b.records));
    // srv.refuse(record): the server's reason for turning one record away, as sync_server.py names it, or null.
    const refused = b.records.map((r) => (srv.refuse ? { store: r.store, id: r.id, reason: srv.refuse(r) } : null)).filter((r) => r && r.reason);
    return res(200, { ok: true, applied: b.records.length - refused.length, rejected: refused.length, refused, maxRev: 1 });
  }
  if (u.indexOf('/pull') >= 0) { srv.pulls++; return res(200, { records: [], maxRev: 1, more: false, tableMax: 1 }); }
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
    PullApply: require(path.join(ROOT, 'v2', 'pullapply.js')),
    // The picture shrinker, counted: a PDF must never be handed to it (contract §8).
    V2: { shrinkDataUrl: async (d) => { srv.shrunk.push(d); return ''; } },
    fetch: (url, opts) => serve(srv, url, opts),
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.localStorage = ls; sandbox.addEventListener = () => {};
  const ctx = vm.createContext(sandbox);
  vm.runInContext(SRC.db, ctx, { filename: 'v2/db.js' });
  vm.runInContext(SRC.sync, ctx, { filename: 'v2/sync.js' });
  return { dev, srv, ctx, DB: vm.runInContext('DB', ctx), Sync: vm.runInContext('Sync', ctx),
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

async function main() {
  /* ---- 1. the stores ------------------------------------------------------------------------------------------- */
  {
    const v1 = Number((/const DB_VERSION = (\d+);/.exec(fs.readFileSync(path.join(ROOT, 'db.js'), 'utf8')) || [])[1]);
    const v2 = Number((/const DB_VERSION = (\d+);/.exec(SRC.db) || [])[1]);
    check('1. v2\'s DB_VERSION is 31, and above v1\'s (' + v1 + ')', v2 === 31 && v2 > v1, 'v2 ' + v2 + ', v1 ' + v1);

    // A new device: every store in one upgrade, both new ones keyed by id.
    const dev = device(), srv = newServer();
    const h = await started(dev, srv);
    const st = dev.idb.stores;
    check('1. a new device opens both stores, keyed by id',
      !!st.policies && st.policies.keyPath === 'id' && !!st.claimnotes && st.claimnotes.keyPath === 'id' && dev.idb.version === 31);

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
    check('1. a device at v30 is taken to 31: both stores added, its claim kept',
      old.idb.version === 31 && !!old.idb.stores.policies && !!old.idb.stores.claimnotes && !!kept && !!rowOf(old, 'policies', 'hand-b1'));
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

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
