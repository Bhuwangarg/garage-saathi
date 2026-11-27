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
    transaction: (n) => txObj(Array.isArray(n) ? n : [n]),
    close() {},
    onversionchange: null,
  };
  return {
    stores,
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

const MUTANTS = [
  ['a read clears every mark it finished, as before round 5',
   "      if (snap && snap.gen && (_dirtyGen.get(n) || 0) !== (snap.gen.get(n) || 0)) return;   // marked again since\n", '', /^W[12]/],
  ['a pull page does not mark its store again when it has landed',
   "      os.transaction.oncomplete = () => { _markDirty(store); res(); };   // landed: see _dirtyGen\n      os.transaction.onerror = () => rej(os.transaction.error);\n      os.transaction.onabort",
   "      os.transaction.oncomplete = () => { res(); };\n      os.transaction.onerror = () => rej(os.transaction.error);\n      os.transaction.onabort", /^W2/],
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
