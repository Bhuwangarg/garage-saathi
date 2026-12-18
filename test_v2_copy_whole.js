/* Garage Saathi v2 -- round 5: the screens' copy holds what the device holds.
 * Run: node test_v2_copy_whole.js     Exits non-zero on any failure.
 *
 * MEASURED (evidence/round5/WORKLOG.md, the copy probe): one sign-in in three left the screens' copy (S.cache) with
 * 1,946 of the device's 2,401 parts, while the device said it was complete and nothing was marked to be read again, so
 * the Store catalogue could not find the other 455. A pull page wrote parts while Cache.load() was reading them: the
 * read saw the rows from before the write, and then cleared the mark the write had set (v2/cache.js load, v2/db.js
 * clearDirty). The rule, in the real v2/db.js against an in-memory IndexedDB:
 *   W1  a store marked again while a read of it was under way keeps its mark when that read is done;
 *   W2  a write marks its store once more when it has landed, so a read that began between the write's first mark and
 *       its landing (and saw the rows from before it) cannot clear it;
 *   W3  a store marked only before the read began is cleared by that read: nothing is read twice for nothing.
 *
 * SPEED, MEASURED (the sweep's speed-report.md cause #2b, 17 Dec 2026): a pull page of a store with base snapshots
 * (job cards, buses, crew, components, gate checks: v2/db.js R_FIELDS) wrote each row's base in a transaction of its
 * own, awaited one after the other -- 1.1-1.3 ms a row against 0.08-0.12 ms in the other stores, 2.5-2.9 s of the
 * owner's first sync at a 4x CPU slowdown. The page's bases go in one transaction now, and nothing else about them
 * moved:
 *   B1  a page's bases are ONE transaction, and they have landed before the page's own rows are written, as before;
 *   B2  each base is what it was: the row's R fields as the server sent them, at the row's stamp (none when the row
 *       carries none), and a value too big to hold is marked unbounded rather than kept;
 *   B3  the round 5 rule holds on this path too: a read that began before an R store's page landed cannot clear it.
 * Each broken once below (MUTANTS): a check must go red.
 *
 * The in-memory IndexedDB is test_v2_outside_db.js's: requests answer on a later turn and a transaction completes once
 * everything queued on it has.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const DB_FILE = path.join(ROOT, 'v2', 'db.js');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function newIDB() {
  const stores = {};
  const log = [];
  let version = 0;
  function txObj(names) {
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
      if (names.indexOf(n) < 0) throw new Error('NotFoundError: ' + n + ' not in this transaction');
      const s = stores[n];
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
    // Every transaction asked for, with its stores, its mode and how many bases were held when it began: B1 reads them.
    transaction: (n, mode) => {
      const names = Array.isArray(n) ? n : [n];
      log.push({ names: names.slice(), mode: mode || 'readonly', bases: stores.outboxbase ? stores.outboxbase.rows.size : 0 });
      return txObj(names);
    },
    close() {},
    onversionchange: null,
  };
  return {
    stores,
    log,
    idb: {
      open(name, v) {
        const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
        setTimeout(() => {
          req.result = db;
          if (v > version) { version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } }); }
          if (req.onsuccess) req.onsuccess();
        }, 0);
        return req;
      },
    },
  };
}

let PATCHED = null;
function load() {
  const idb = newIDB();
  const sandbox = {
    console, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error,
    crypto: require('crypto').webcrypto, indexedDB: idb.idb, setTimeout, clearTimeout,
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(PATCHED || fs.readFileSync(DB_FILE, 'utf8'), ctx, { filename: 'v2/db.js' });
  return { idb, DB: vm.runInContext('DB', ctx) };
}

const PAGE = (from, n) => { const out = []; for (let i = from; i < from + n; i++) out.push({ id: 'p' + String(i).padStart(4, '0'), name: 'Part ' + i, qty: 1, updatedAt: 1000 + i }); return out; };
// Job cards as a pull page brings them: the R fields (problem, priority, remark, notes, status) and others beside them.
const CARDS = (from, n) => { const out = []; for (let i = from; i < from + n; i++) out.push({ id: 'jc' + String(i).padStart(4, '0'), busId: 'b' + i, problem: 'Brakes ' + i, priority: i % 2 ? 'high' : 'normal', status: 'open', notes: [{ by: 'u-m1', text: 'checked' }], updatedAt: 5000 + i }); return out; };

const TESTS = [];
const test = (name, fn) => TESTS.push({ name, fn });

test('W1 a store marked again while a read of it was under way keeps its mark when that read is done', async () => {
  const { DB } = load();
  await DB.bulkPutRaw('parts', PAGE(1, 3));
  const snap = DB.dirtySnapshot();                       // what Cache.load() reads under
  const rows = await DB.all('parts');
  DB.markDirty('parts');                                 // a pull page lands while the read is being used
  DB.clearDirty(new Set(['parts']), snap);
  if (!DB.dirtySnapshot().has('parts')) throw new Error('the read of ' + rows.length + ' rows cleared a mark set after it began');
});

test('W2 a write marks its store again once it has landed: a read that began after its first mark cannot clear it', async () => {
  const { DB } = load();
  await DB.bulkPutRaw('parts', PAGE(1, 3));
  DB.clearDirty();
  const writing = DB.bulkPutRaw('parts', PAGE(4, 3));    // marks first, then opens its write
  const snap = DB.dirtySnapshot();                       // a read begins now: it holds the rows from before the write
  await writing;
  DB.clearDirty(new Set(['parts']), snap);
  if (!DB.dirtySnapshot().has('parts')) throw new Error('a read that began before the page landed cleared the store, and the page is not in what it read');
});

test('W3 a store marked only before the read began is cleared by that read', async () => {
  const { DB } = load();
  await DB.bulkPutRaw('parts', PAGE(1, 3));
  const snap = DB.dirtySnapshot();
  await DB.all('parts');
  DB.clearDirty(new Set(['parts']), snap);
  if (DB.dirtySnapshot().has('parts')) throw new Error('a store read since its last mark is still marked: it would be read again for nothing');
});

test('B1 a pull page of a store with bases writes them in ONE transaction, before the page\'s own rows', async () => {
  const { DB, idb } = load();
  await DB.bulkPutRaw('parts', PAGE(1, 1));              // the database is open: what follows is the page's alone
  idb.log.length = 0;
  await DB.bulkPutRaw('jobcards', CARDS(1, 40));
  const writes = idb.log.filter((t) => t.mode === 'readwrite');
  const bases = writes.filter((t) => t.names.indexOf('outboxbase') >= 0);
  const rows = writes.filter((t) => t.names.indexOf('jobcards') >= 0);
  if (bases.length !== 1) throw new Error('a page of 40 job cards wrote its bases in ' + bases.length + ' transactions, not one');
  if (rows.length !== 1 || writes.indexOf(bases[0]) > writes.indexOf(rows[0])) throw new Error('the bases were not written before the page\'s own rows');
  if (rows[0].bases !== 40) throw new Error('the page\'s own rows were written with ' + rows[0].bases + ' of its 40 bases landed');
  if (idb.stores.outboxbase.rows.size !== 40) throw new Error('not every card has its base: ' + idb.stores.outboxbase.rows.size);
});

test('B2 each base a page writes is the server\'s copy of the R fields, at its stamp, as before', async () => {
  const { DB, idb } = load();
  const cards = CARDS(1, 3);
  delete cards[1].priority;                              // a field the row does not carry is no part of its base
  delete cards[2].updatedAt;                             // a row with no stamp: no stamp is guessed for its base
  const big = [];
  for (let i = 0; i < 40; i++) big.push({ item: 'tyres', ok: false, photo: 'data:image/jpeg;base64,' + 'A'.repeat(600) });
  await DB.bulkPutRaw('jobcards', cards);
  await DB.bulkPutRaw('gatechecks', [{ id: 'gc1', busId: 'b1', items: big, updatedAt: 7000 }]);
  const got = (k) => idb.stores.outboxbase.rows.get(k);
  const a = got('jobcards|jc0001'), b = got('jobcards|jc0002'), c = got('jobcards|jc0003'), g = got('gatechecks|gc1');
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  if (!a || a.store !== 'jobcards' || a.id !== 'jc0001' || a.baseAt !== 5001
      || !same(a.base, { problem: 'Brakes 1', priority: 'high', notes: [{ by: 'u-m1', text: 'checked' }], status: 'open' })) throw new Error('a card\'s base is not the server\'s copy at its stamp: ' + JSON.stringify(a));
  if (!b || 'priority' in b.base || b.baseAt !== 5002) throw new Error('a field the row does not carry turned up in its base: ' + JSON.stringify(b));
  if (!c || c.baseAt !== null) throw new Error('a row with no stamp was given one for its base: ' + JSON.stringify(c));
  if (!g || g.unbounded !== true || g.base || g.baseAt !== 7000) throw new Error('a base too big to hold was kept: ' + JSON.stringify(g && Object.keys(g)));
  if (idb.stores.outboxbase.rows.size !== 4) throw new Error('bases written for rows that have none to write: ' + idb.stores.outboxbase.rows.size);
});

test('B3 a read that began before an R store\'s page landed cannot clear its mark', async () => {
  const { DB } = load();
  await DB.bulkPutRaw('jobcards', CARDS(1, 3));
  DB.clearDirty();
  const writing = DB.bulkPutRaw('jobcards', CARDS(4, 3));
  const snap = DB.dirtySnapshot();
  await writing;
  DB.clearDirty(new Set(['jobcards']), snap);
  if (!DB.dirtySnapshot().has('jobcards')) throw new Error('a read that began before the page landed cleared the job cards, and the page is not in what it read');
});

const MUTANTS = [
  ['a read clears every mark it finished, as before round 5',
   "      if (snap && snap.gen && (_dirtyGen.get(n) || 0) !== (snap.gen.get(n) || 0)) return;   // marked again since\n", '', /^W[12]/],
  ['a pull page does not mark its store again when it has landed',
   "      os.transaction.oncomplete = () => { _markDirty(store); res(); };   // landed: see _dirtyGen\n      os.transaction.onerror = () => rej(os.transaction.error);\n      os.transaction.onabort",
   "      os.transaction.oncomplete = () => { res(); };\n      os.transaction.onerror = () => rej(os.transaction.error);\n      os.transaction.onabort", /^W2/],
  ['a pull page writes its bases a transaction a row, as before #2b',
   "      const bases = [];\n      for (const o of rows) {\n        const row = _baseRow(store, o[STORES[store] || 'id'], o);\n        if (row && row.id != null) bases.push(row);\n      }\n      await this._putBases(bases, gen);\n",
   "      for (const o of rows) {\n        const row = _baseRow(store, o[STORES[store] || 'id'], o);\n        if (row && row.id != null) await this._putBase(row, gen);\n      }\n", /^B1/],
  ['a pull page\'s rows are written before its bases have landed',
   "      os.transaction.oncomplete = () => res();\n      os.transaction.onerror = () => rej(os.transaction.error);\n      os.transaction.onabort = () => rej(os.transaction.error || new Error('the bases of a pull page were not written'));\n      rows.forEach((row) => os.put(row));\n",
   "      rows.forEach((row) => os.put(row));\n      res();\n", /^B1/],
];

async function run(filter) {
  let red = 0;
  for (const t of TESTS) {
    if (filter && !filter.test(t.name)) continue;
    try { await t.fn(); if (!filter) console.log('  ok  ' + t.name); } catch (e) {
      red++;
      if (!filter) console.log(' FAIL ' + t.name + '\n        ' + String((e && e.message) || e));
    }
  }
  return red;
}

(async () => {
  let fails = await run(null);
  const real = fs.readFileSync(DB_FILE, 'utf8');
  for (const [what, from, to, which] of MUTANTS) {
    if (real.indexOf(from) < 0) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in v2/db.js, so it proves nothing'); continue; }
    PATCHED = real.replace(from, to);
    const red = await run(which);
    PATCHED = null;
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.log('FAIL ' + ((e && e.stack) || e)); process.exitCode = 1; });
