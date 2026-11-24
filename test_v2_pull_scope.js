/* A page the server sent for one copy of the data must not be written into another.
 * Run: node test_v2_pull_scope.js   (no browser; exits non-zero on any failure)
 *
 * Lives at the repo root, like every suite scripts/run-tests.py finds. What is under test is the real v2/db.js and
 * the real v2/sync.js, loaded the way a page loads them, against a fake server and an in-memory IndexedDB -- the same
 * two small fakes test_v2_stale.js uses, for the same reason: the module is what is being tested, not the harness.
 *
 * THE BUG (found 23 Nov 2026, by the browser check that runs the real old app). Stage 1 made a sign-in pull at once
 * (audit A1), and a sign-in can also start a REBUILD of this device's copy (v2/cache.js scopeTo: the copy on this
 * phone was somebody else's, or nobody's that it can name -- which is every PC that ran the old app). The rebuild
 * empties each store and then reads it back to prove it is empty; a store that is not empty is held back as "could
 * not be rebuilt", and every screen and the old-app clean-up wait on it until the next sign-in. The sign-in's own
 * pull was writing its first page into the stores WHILE they were being emptied, so the read-back found rows: seen
 * as the vendors store held back in 2 full runs of test_v2_signin_browser.js out of 3. And nothing checked that a
 * page was still for the person signed in when it landed, so a page fetched for one person could be written after
 * another had signed in.
 *
 * THE RULE: a page is written only if, when it lands, the device still holds the copy it was fetched for -- the same
 * person signed in, no rebuild under way, and no rewind of the cursor since it was asked for. Otherwise it is dropped
 * unwritten and the cursor stays where it was: the rebuild ends by rewinding the cursor and fetching everything again
 * (and that refetch follows at once), and a new sign-in fetches its own. A page that landed after the rebuild's
 * rewind would otherwise carry the cursor forward past it, and the emptied stores would never be fetched again.
 *
 * MUTANTS, each watched going red on 23 Nov 2026: remove the rewind test in sameCopy (v2/sync.js) and case 3 fails;
 * the rebuild test, case 1; the session test, case 2; the page check in pullPage, cases 1 and 2; reset()'s
 * "if busy, pull right after", case 3. Case 4 is the control that ordinary pages still land. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? '  ok  ' : ' FAIL ') + name + (cond || detail === undefined ? '' : '\n        ' + detail));
  if (!cond) fails++;
}
const ROOT = __dirname;
const DB_SRC = fs.readFileSync(path.join(ROOT, 'v2', 'db.js'), 'utf8');
const SYNC_SRC = fs.readFileSync(path.join(ROOT, 'v2', 'sync.js'), 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/* ---- an IndexedDB, as test_v2_stale.js has it ------------------------------------------------------------------ */
function newIDB() {
  const stores = {};
  let version = 0;
  function txObj() {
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
    transaction: () => txObj(),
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

/* Stored as this build stores them: under this app's own names (v2/sync.js, takeOwnState -- the owner's hold of
 * 23 Nov 2026, when the new app stopped sharing the old app's sync names). The seeds are written as the engine's code
 * names them; the one-time hand-over is marked done, so nothing is taken from the shared names. */
const STORED_AS = { token: 'v2Token', clockOffset: 'v2ClockOffset', lastRev: 'v2LastRev', lastRevDeferred: 'v2LastRevDeferred',
  tableMax: 'v2TableMax', outbox: 'v2Outbox', syncHeal_pullPaging_v1: 'v2SyncHeal_pullPaging_v1',
  syncBackfill_compdefvendtrip_v1: 'v2SyncBackfill_compdefvendtrip_v1' };
function stored(seed) {
  const out = { v2OwnState: JSON.stringify({ settled: true }) };
  Object.keys(seed).forEach((k) => { out[STORED_AS[k] || k] = seed[k]; });
  return out;
}

/* ---- the page, with a server whose /pull answers only when the case says so ----------------------------------- */
function load(seed) {
  const idb = newIDB();
  const store = stored(Object.assign({
    // Both cursors at 10, so a tick is ONE request on the main cursor (PullApply.drainPlan: 'plain').
    token: 'u-sup.sig', clockOffset: '0', lastRev: '10', lastRevDeferred: '10', outbox: '[]',
    syncHeal_pullPaging_v1: '1', syncBackfill_compdefvendtrip_v1: '1',
  }, seed || {}));
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const timers = new Set();
  // Each /pull waits on a gate the case opens, and answers with the records for the session it was SENT with.
  const server = { pulls: [], gates: [], recordsFor: () => [] };
  const res = (status, body) => ({
    ok: status >= 200 && status < 300, status,
    json: async () => body,
    clone: () => ({ json: async () => body }),
    headers: { get: () => null },
  });
  const sandbox = {
    console, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error,
    indexedDB: idb.idb,
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); return clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; },
    clearInterval: (id) => { timers.delete(id); return clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    AbortController: undefined,
    PullApply: require('./v2/pullapply.js'),
    async fetch(url, opts) {
      const auth = (opts && opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || '';
      if (String(url).indexOf('/pull') >= 0) {
        const who = auth.replace(/^Bearer /, '').split('.')[0];
        server.pulls.push(who);
        await new Promise((open) => server.gates.push(open));
        return res(200, { records: server.recordsFor(who), maxRev: 20, more: false, tableMax: 20 });
      }
      if (String(url).indexOf('/auth/login') >= 0) {
        const b = JSON.parse(opts.body);
        return res(200, { token: b.userId + '.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig',
          user: { id: b.userId, name: b.userId, role: 'owner' } });
      }
      return res(200, { ok: true, applied: 0, rejected: 0, refused: [], maxRev: 20 });
    },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.window.localStorage = ls;
  sandbox.window.addEventListener = () => {};
  const ctx = vm.createContext(sandbox);
  vm.runInContext(DB_SRC, ctx, { filename: 'v2/db.js' });
  vm.runInContext(SYNC_SRC, ctx, { filename: 'v2/sync.js' });
  return {
    server, store, sandbox,
    DB: vm.runInContext('DB', ctx),
    Sync: vm.runInContext('Sync', ctx),
    stopTimers: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); },
  };
}
const settle = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const vendor = (id) => ({ store: 'vendors', id, data: { id, name: 'Vendor ' + id, updatedAt: Date.now() - 1000 }, updatedAt: Date.now() - 1000 });
async function until(cond, what) {
  for (let i = 0; i < 400; i++) { if (cond()) return true; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error('timed out waiting for ' + what);
}

(async () => {
  /* 1. A page that lands while the copy is being rebuilt. */
  {
    const h = load();
    h.server.recordsFor = () => [vendor('v-during')];
    let rebuilding = false;
    h.sandbox.Cache = { rebuilding: () => rebuilding };
    h.Sync.start({});
    await until(() => h.server.gates.length >= 1, 'the first pull');
    rebuilding = true;                           // a sign-in started a rebuild while that page was on the wire
    h.server.gates.splice(0).forEach((open) => open());
    await settle();
    const got = await h.DB._rawGet('vendors', 'v-during');
    check('a page that lands while this device\'s copy is being rebuilt is not written into it', !got,
      'the vendor from that page is in the store being rebuilt');
    check('...and the cursor does not move past it, so the rebuild\'s own fetch brings it back', h.store.v2LastRev === '10',
      'lastRev is ' + h.store.v2LastRev);
    h.stopTimers();
  }

  /* 2. A page fetched for a person who has since been replaced by another. */
  {
    const h = load();
    h.server.recordsFor = (who) => [vendor('v-for-' + who)];
    h.Sync.start({});
    await until(() => h.server.gates.length >= 1, 'the supervisor\'s pull');
    h.Sync.logout();
    await h.Sync.login('u-owner', '0000');      // somebody else signs in while the supervisor's page is on the wire
    const first = h.server.gates.shift();
    first();                                      // the supervisor's page lands now
    await settle();
    h.server.gates.splice(0).forEach((open) => open());   // and then the owner's own
    await settle();
    const sup = await h.DB._rawGet('vendors', 'v-for-u-sup');
    const own = await h.DB._rawGet('vendors', 'v-for-u-owner');
    check('a page fetched for the person signed in before is not written once somebody else has signed in', !sup,
      'the supervisor\'s page was written after the owner signed in');
    check('...and the page fetched for the person signed in now is', !!own, 'the owner\'s own page was not written');
    h.stopTimers();
  }

  /* 3. A page requested before the cursor was rewound. The rebuild ends with Sync.reset(), and the sign-in's own pull
   *    can still be on the wire then: landing after it, the page would carry the cursor forward past the rewind and
   *    the stores the rebuild emptied would never be fetched again. */
  {
    const h = load();
    h.server.recordsFor = () => [vendor('v-before-rewind')];
    h.sandbox.Cache = { rebuilding: () => false };
    h.Sync.start({});
    await until(() => h.server.gates.length >= 1, 'the pull');
    h.Sync.reset();                              // the rebuild's rewind, while that page is on the wire
    h.server.gates.shift()();                    // the old page lands
    await settle();
    check('a page requested before the cursor was rewound is not written after it', !(await h.DB._rawGet('vendors', 'v-before-rewind')),
      'it was written, and the rewind was undone');
    check('...and the refetch the rewind asked for follows at once, from the start', h.server.gates.length >= 1 && h.store.v2LastRev !== '20',
      'gates waiting: ' + h.server.gates.length + ', lastRev ' + h.store.v2LastRev);
    h.server.gates.splice(0).forEach((open) => open());
    await settle();
    h.server.gates.splice(0).forEach((open) => open());
    await settle();
    check('...and that refetch is written', !!(await h.DB._rawGet('vendors', 'v-before-rewind')), 'it was not');
    h.stopTimers();
  }

  /* 4. The control: an ordinary page, same person, no rebuild, is written and moves the cursor. */
  {
    const h = load();
    h.server.recordsFor = () => [vendor('v-plain')];
    h.sandbox.Cache = { rebuilding: () => false };
    h.Sync.start({});
    await until(() => h.server.gates.length >= 1, 'the pull');
    h.server.gates.splice(0).forEach((open) => open());
    await settle();
    h.server.gates.splice(0).forEach((open) => open());
    await settle();
    check('an ordinary page is written', !!(await h.DB._rawGet('vendors', 'v-plain')), 'it was not');
    check('...and moves the cursor', h.store.v2LastRev === '20', 'lastRev is ' + h.store.v2LastRev);
    h.stopTimers();
  }

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(' FAIL the harness itself: ' + (e && e.stack || e)); process.exit(1); });
