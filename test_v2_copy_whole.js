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
 * owner's first sync at a 4x CPU slowdown. The page's bases went in one transaction (#2b), and since the third
 * revision of D2 (19 Dec) a page writes none at all beside a record nobody owes a change to: 2,511 of them after the
 * owner's first sync of the fleet fixture, not one needed (v2/db.js, WHICH SNAPSHOT A SAVE KEEPS). So:
 *   B1  a page writes its rows in ONE transaction and no snapshot beside them;
 *   B2  the snapshot a record still owed is re-based on after its page (DB.rebase, v2/sync.js) is the row as the
 *       server sent it, every field but the stamps, at the row's stamp (none when the row carries none), and a field
 *       too big to hold is kept as its hash and its length;
 *   B3  the round 5 rule holds on this path too: a read that began before an R store's page landed cannot clear it.
 *
 * SPEED, MEASURED (the same report, 5b): Cache.load() read the stores it was asked for one after another, each getAll
 * waiting on the one before; read all at once, the owner's warm Cache.load went 2.6-3.1 s -> 1.47 s in the audit's
 * prototype. Its reads go out together now, against the real v2/cache.js on the same in-memory IndexedDB, and what
 * the round 5 rule asks of a read holds for each of them:
 *   C1  every store asked for is read at once, not one after another, and each is counted and held;
 *   C2  a store written while the reads are under way keeps its mark, and the next load reads the write;
 *   C3  a store that fails to read stays marked and unread (and [] where it had nothing), and the rest are read;
 *   C4  a store read again with nothing changed keeps the array the screens already hold; a changed one does not;
 *   C5  reads that come back after a sign-in opened another person's copy put none of their rows in memory: with every
 *       read out at once, that is every store the load asked for, not only the one read in flight.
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
const CACHE_FILE = path.join(ROOT, 'v2', 'cache.js');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function newIDB() {
  const stores = {};
  const log = [];
  // getAll()s asked and not yet answered, the most at once (C1), a promise they wait on before answering (C2), and a
  // store whose reads fail (C3).
  const reads = { open: 0, peak: 0, hold: null, fail: null };
  let version = 0;
  function txObj(names) {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    let pending = 0, settled = false;
    const sched = () => setTimeout(() => {
      if (pending || settled) return;
      settled = true;
      if (t.oncomplete) t.oncomplete();
    }, 0);
    const request = (fn, wait) => {
      const r = { onsuccess: null, onerror: null, result: undefined, error: null };
      pending++;
      const answer = () => setTimeout(() => {
        pending--;
        try { r.result = fn(); } catch (e) { r.error = e; if (r.onerror) r.onerror(); sched(); return; }
        if (r.onsuccess) r.onsuccess();
        sched();
      }, 0);
      if (wait) wait.then(answer); else answer();
      return r;
    };
    t.objectStore = (n) => {
      if (names.indexOf(n) < 0) throw new Error('NotFoundError: ' + n + ' not in this transaction');
      const s = stores[n];
      return {
        transaction: t,
        get: (k) => request(() => clone(s.rows.get(String(k)))),
        getAll: () => {
          reads.open++; reads.peak = Math.max(reads.peak, reads.open);
          const rows = [...s.rows.values()].map(clone);       // as they were when it was asked, as a transaction sees them
          return request(() => {
            reads.open--;
            if (reads.fail === n) throw new Error('UnknownError: the read of ' + n + ' failed');
            return rows;
          }, reads.hold);
        },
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
    reads,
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

let PATCHED = null;                                      // { file: source } while a mutant runs
const source = (file) => (PATCHED && PATCHED[file]) || fs.readFileSync(file, 'utf8');
function load(withCache) {
  const idb = newIDB();
  const sandbox = {
    console, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error,
    crypto: require('crypto').webcrypto, indexedDB: idb.idb, setTimeout, clearTimeout,
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(source(DB_FILE), ctx, { filename: 'v2/db.js' });
  if (!withCache) return { idb, DB: vm.runInContext('DB', ctx) };
  sandbox.S = { cache: {} };                                // boot.js's state, which cache.js reads at call time
  vm.runInContext(source(CACHE_FILE), ctx, { filename: 'v2/cache.js' });
  return { idb, DB: vm.runInContext('DB', ctx), Cache: sandbox.Cache, S: sandbox.S };
}

const PAGE = (from, n) => { const out = []; for (let i = from; i < from + n; i++) out.push({ id: 'p' + String(i).padStart(4, '0'), name: 'Part ' + i, qty: 1, updatedAt: 1000 + i }); return out; };
// Job cards as a pull page brings them: the R fields (problem, priority, remark, notes, status) and others beside them.
// Rows of any store keyed by id, stamped in turn.
const ROWS = (pre, from, n) => { const out = []; for (let i = from; i < from + n; i++) out.push({ id: pre + i, updatedAt: 9000 + i }); return out; };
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

/* CHANGED ON PURPOSE (D2, third revision, 19 Dec 2026): the page's bases were ONE transaction landed before its rows;
 * now there are none to write, for a record nobody owes. */
test('B1 a pull page of a store with snapshots writes its rows in ONE transaction, and no snapshot beside them', async () => {
  const { DB, idb } = load();
  await DB.bulkPutRaw('parts', PAGE(1, 1));              // the database is open: what follows is the page's alone
  idb.log.length = 0;
  await DB.bulkPutRaw('jobcards', CARDS(1, 40));
  const writes = idb.log.filter((t) => t.mode === 'readwrite');
  const bases = writes.filter((t) => t.names.indexOf('outboxbase') >= 0);
  const rows = writes.filter((t) => t.names.indexOf('jobcards') >= 0);
  if (bases.length) throw new Error('a page of 40 job cards nobody owes wrote snapshots, in ' + bases.length + ' transaction(s)');
  if (rows.length !== 1) throw new Error('a page of 40 job cards wrote its rows in ' + rows.length + ' transactions, not one');
  if (idb.stores.outboxbase.rows.size) throw new Error('snapshots held after the page: ' + idb.stores.outboxbase.rows.size);
  if (idb.stores.jobcards.rows.size !== 40) throw new Error('not every card landed: ' + idb.stores.jobcards.rows.size);
});

/* CHANGED ON PURPOSE (D2, third revision, 19 Dec 2026): a base is the server's whole copy now, every top-level field
 * but its stamps, and a field too big to hold is kept as its hash and length (`hashed`) rather than the whole base
 * marked unbounded. And it is written for a record still owed, which v2/sync.js re-bases on the server's copy once
 * the page has landed (DB.rebase), not beside every row of the page. */
test('B2 the snapshot a page re-bases a record still owed on is the server\'s whole copy, at its stamp, a field too big to hold as its hash', async () => {
  const { DB, idb } = load();
  const cards = CARDS(1, 3);
  delete cards[1].priority;                              // a field the row does not carry is no part of its base
  delete cards[2].updatedAt;                             // a row with no stamp: no stamp is guessed for its base
  const big = [];
  for (let i = 0; i < 40; i++) big.push({ item: 'tyres', ok: false, photo: 'data:image/jpeg;base64,' + 'A'.repeat(600) });
  const gc = { id: 'gc1', busId: 'b1', items: big, updatedAt: 7000, _by: 'u-sup' };
  await DB.bulkPutRaw('jobcards', cards);
  await DB.bulkPutRaw('gatechecks', [gc]);
  for (const c of cards) await DB.rebase('jobcards', c.id, c);
  await DB.rebase('gatechecks', 'gc1', gc);
  const got = (k) => idb.stores.outboxbase.rows.get(k);
  const a = got('jobcards|jc0001'), b = got('jobcards|jc0002'), c = got('jobcards|jc0003'), g = got('gatechecks|gc1');
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  if (!a || a.store !== 'jobcards' || a.id !== 'jc0001' || a.baseAt !== 5001 || a.whole !== true
      || !same(a.base, { id: 'jc0001', busId: 'b1', problem: 'Brakes 1', priority: 'high', status: 'open', notes: [{ by: 'u-m1', text: 'checked' }] })) throw new Error('a card\'s base is not the server\'s copy at its stamp: ' + JSON.stringify(a));
  if (!b || 'priority' in b.base || b.baseAt !== 5002) throw new Error('a field the row does not carry turned up in its base: ' + JSON.stringify(b));
  if (!c || c.baseAt !== null) throw new Error('a row with no stamp was given one for its base: ' + JSON.stringify(c));
  if (!g || g.unbounded || g.baseAt !== 7000 || 'items' in g.base || '_by' in g.base || !g.hashed || !(g.hashed.items.n > 16384)
      || !same(DB.hashOf(big), g.hashed.items)) throw new Error('a field too big to hold was not kept as its hash: ' + JSON.stringify(g && Object.keys(g)));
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

test('C1 Cache.load reads every store it is asked for at once, not one after another', async () => {
  const { DB, Cache, S, idb } = load(true);
  const names = ['parts', 'jobcards', 'fuel', 'buses', 'ledger'];
  await DB.bulkPutRaw('parts', PAGE(1, 4));
  await DB.bulkPutRaw('jobcards', CARDS(1, 3));
  await DB.bulkPutRaw('fuel', ROWS('f', 1, 2));
  await DB.bulkPutRaw('buses', ROWS('b', 1, 5));
  await DB.bulkPutRaw('ledger', ROWS('l', 1, 6));
  idb.reads.peak = 0;
  await Cache.load(names);
  if (idb.reads.peak < names.length) throw new Error('five stores were read ' + (idb.reads.peak === 1 ? 'one after another' : idb.reads.peak + ' at a time'));
  const held = names.map((n) => (S.cache[n] || []).length).join(',');
  if (held !== '4,3,2,5,6') throw new Error('the screens\' copy holds ' + held + ' rows, not 4,3,2,5,6');
  if (Cache.reads() !== 5 || Cache.unread().length) throw new Error('reads ' + Cache.reads() + ', unread ' + Cache.unread().join(','));
  if (names.some((n) => DB.dirtySnapshot().has(n))) throw new Error('a store read whole is still marked to be read again');
});

test('C2 a store written while Cache.load is reading keeps its mark, and the next load reads the write', async () => {
  const { DB, Cache, S, idb } = load(true);
  await DB.bulkPutRaw('parts', PAGE(1, 3));
  await DB.bulkPutRaw('fuel', ROWS('f', 1, 2));
  let answer = null;
  idb.reads.hold = new Promise((r) => { answer = r; });
  const loading = Cache.load(['parts', 'fuel']);          // its reads are asked for, and not answered yet
  await DB.bulkPutRaw('parts', PAGE(4, 3));               // a pull page lands, whole, while they are under way
  idb.reads.hold = null;
  answer();
  await loading;
  if (!DB.dirtySnapshot().has('parts')) throw new Error('the page that landed during the reads was cleared with them');
  if (DB.dirtySnapshot().has('fuel')) throw new Error('a store nothing wrote to is still marked');
  await Cache.load(['parts', 'fuel']);
  if (S.cache.parts.length !== 6) throw new Error('the next load holds ' + S.cache.parts.length + ' of the 6 parts');
});

test('C3 a store that fails to read stays marked and unread, and the others are read', async () => {
  const { DB, Cache, S, idb } = load(true);
  await DB.bulkPutRaw('parts', PAGE(1, 3));
  await DB.bulkPutRaw('fuel', ROWS('f', 1, 2));
  idb.reads.fail = 'fuel';
  await Cache.load(['fuel', 'parts']);
  if (!Array.isArray(S.cache.fuel) || S.cache.fuel.length) throw new Error('a store that could not be read and had nothing is not []: ' + JSON.stringify(S.cache.fuel));
  if (Cache.unread().join(',') !== 'fuel') throw new Error('unread is ' + JSON.stringify(Cache.unread()) + ', not fuel');
  if (!DB.dirtySnapshot().has('fuel')) throw new Error('a store that failed to read lost its mark, so nothing reads it again');
  if (S.cache.parts.length !== 3 || DB.dirtySnapshot().has('parts')) throw new Error('the store beside it was not read: ' + (S.cache.parts || []).length);
  idb.reads.fail = null;
  await Cache.load(['fuel', 'parts']);
  if (S.cache.fuel.length !== 2 || Cache.unread().length) throw new Error('the next load did not read it: ' + S.cache.fuel.length + ', unread ' + Cache.unread().join(','));
});

test('C4 a store read again with nothing changed keeps the array the screens hold; a changed one gets its rows', async () => {
  const { DB, Cache, S } = load(true);
  await DB.bulkPutRaw('parts', PAGE(1, 3));
  await DB.bulkPutRaw('fuel', ROWS('f', 1, 2));
  await Cache.load(['parts', 'fuel']);
  const parts = S.cache.parts, fuel = S.cache.fuel;
  await DB.bulkPutRaw('parts', PAGE(1, 3));               // the same rows again: marked, and nothing changed
  await DB.bulkPutRaw('fuel', ROWS('f', 3, 1));           // one more fill
  await Cache.load(['parts', 'fuel']);
  if (S.cache.parts !== parts) throw new Error('an unchanged store was given a new array: every memo keyed on it starts again');
  if (S.cache.fuel === fuel || S.cache.fuel.length !== 3) throw new Error('a changed store kept its old rows');
});

test('C5 reads that come back after a sign-in opened another person\'s copy put none of their rows in memory', async () => {
  const { DB, Cache, S, idb } = load(true);
  await DB.bulkPutRaw('parts', PAGE(1, 3));
  await DB.bulkPutRaw('fuel', ROWS('f', 1, 2));
  let answer = null;
  idb.reads.hold = new Promise((r) => { answer = r; });
  const loading = Cache.load(['parts', 'fuel']);          // asked of the copy open now, and held
  for (let i = 0; idb.reads.open < 1; i++) {
    if (i > 200) throw new Error('the load never asked for a read, so nothing can be in flight');
    await new Promise((r) => setTimeout(r, 0));
  }
  idb.reads.hold = null;
  idb.reads.fail = 'fuel';                                // one of them fails, as a read can
  DB.use('gs-v2-u-store');                                // a sign-in opens the storekeeper's copy (v2/sync.js useCopy)
  S.cache = {};                                           // ...and Cache.scopeTo empties the screens' memory
  answer();
  await loading;
  const held = ['parts', 'fuel'].filter((n) => S.cache[n] !== undefined);
  if (held.length) throw new Error('what came back from the copy before is in the next person\'s memory: ' + held.join(', '));
  if (Cache.unread().length) throw new Error('a read of the copy before that failed calls the next person\'s store unread: ' + Cache.unread().join(', '));
});

const MUTANTS = [
  ['a read clears every mark it finished, as before round 5',
   "      if (snap && snap.gen && (_dirtyGen.get(n) || 0) !== (snap.gen.get(n) || 0)) return;   // marked again since\n", '', /^W[12]/],
  ['a pull page does not mark its store again when it has landed',
   "      os.transaction.oncomplete = () => { _markDirty(store); res(); };   // landed: see _dirtyGen\n      os.transaction.onerror = () => rej(os.transaction.error);\n      os.transaction.onabort",
   "      os.transaction.oncomplete = () => { res(); };\n      os.transaction.onerror = () => rej(os.transaction.error);\n      os.transaction.onabort", /^W2/],
  ['a pull page writes a snapshot beside every row again, as before the third revision of D2',
   "    if (!rows || !rows.length) return [];\n    _markDirty(store);\n    const os = await tx(store, 'readwrite', gen);",
   "    if (!rows || !rows.length) return [];\n    if (R_FIELDS[store]) await this._putBases(rows.map((o) => _baseRow(store, o[STORES[store] || 'id'], o)).filter((r) => r && r.id != null), gen);\n    _markDirty(store);\n    const os = await tx(store, 'readwrite', gen);", /^B1/],
  ['Cache.load reads its stores one after another again, as before 5b',
   "    await Promise.all(todo.map(function (n) {\n      return Promise.resolve().then(function () { return db().all(n); }).then(function (rows) {\n",
   "    let chain = Promise.resolve();\n    await Promise.all(todo.map(function (n) {\n      return (chain = chain.catch(function () {}).then(function () { return db().all(n); })).then(function (rows) {\n",
   /^C1/, CACHE_FILE],
  ['rows read from the copy before a sign-in are put in the next person\'s memory',
   "        if (dbName() !== from) return;                    // read from the copy before: see above\n", '', /^C5/, CACHE_FILE],
  ['a read of the copy before that failed calls the next person\'s store unread',
   "        if (dbName() !== from) return;\n        if (s.cache[n] === undefined) s.cache[n] = [];\n",
   "        if (s.cache[n] === undefined) s.cache[n] = [];\n", /^C5/, CACHE_FILE],
  ['Cache.load clears what it read without the snapshot it read under',
   "    if (done.size) db().clearDirty(done, dirty);\n", "    if (done.size) db().clearDirty(done);\n", /^C2/, CACHE_FILE],
  ['a store that failed to read is cleared as if it had been read',
   "        markUnread(n, 'read failed');\n", "        markUnread(n, 'read failed'); done.add(n);\n", /^C3/, CACHE_FILE],
  ['a store read again with nothing changed is given the new array',
   "s.cache[n] = (had !== undefined && storeSig(had) === storeSig(rows)) ? had : rows;", "s.cache[n] = rows;", /^C4/, CACHE_FILE],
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
  for (const [what, from, to, which, file] of MUTANTS) {
    const f = file || DB_FILE, real = fs.readFileSync(f, 'utf8');
    if (real.indexOf(from) < 0) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in ' + path.relative(ROOT, f) + ', so it proves nothing'); continue; }
    PATCHED = { [f]: real.replace(from, to) };
    const red = await run(which);
    PATCHED = null;
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.log('FAIL ' + ((e && e.stack) || e)); process.exitCode = 1; });
