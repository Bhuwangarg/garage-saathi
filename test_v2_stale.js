/* Tests for v2's half of the stale refusal — and for the ONE thing it must not
 * grow. Run: node test_v2_stale.js
 *
 * Lives at the repo root, not in v2/, because scripts/run-tests.py discovers
 * test_*.js at the root only. A test in v2/ would never run, and a test nobody
 * runs is not a test.
 *
 * What is under test is the real v2/db.js and the real v2/sync.js, loaded the way
 * a page loads them — a plain script, a window, a localStorage — against a FAKE
 * server and an in-memory IndexedDB. Both fakes are below and both are small on
 * purpose: the point of this file is the module's behaviour, so anything clever in
 * the harness would be the thing being tested.
 *
 * The bug: `LIVE-ISSUES.md` issue 1. The server drops a push that loses the
 * `updatedAt` comparison, v2/sync.js clears the whole batch under the comment
 * "everything else landed", and a change vanishes while the screen says it sent.
 * The fix is a re-apply, and contract §4.0 is the rule it is built on — no screen
 * ever asks a person to adjudicate a clock, because `updatedAt` comes off the
 * pushing device's clock and a phone set forward wins every comparison. The last
 * section of this file is what keeps that rule: it asserts the ABSENCE of a
 * confirmation path, which is the only check in the cut that guards a thing's
 * absence.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
function check(name, cond) { console.log((cond ? '  ok  ' : ' FAIL ') + name); if (!cond) fails++; }

const ROOT = __dirname;
const DB_SRC = fs.readFileSync(path.join(ROOT, 'v2', 'db.js'), 'utf8');
const SYNC_SRC = fs.readFileSync(path.join(ROOT, 'v2', 'sync.js'), 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/* ---- a two-page IndexedDB ------------------------------------------------
 * Enough of the API for db.js to run unchanged: requests call back on a later
 * turn, and a transaction completes only once everything queued on it has. That
 * second part matters — bulkRawGet and bulkPutRaw wait on the TRANSACTION rather
 * than on each request, which is the whole reason they exist. */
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

/* ---- the fake server -----------------------------------------------------
 * /push answers from `reply(body)`, so each case below says what the server does
 * and nothing else has to. /pull is always empty: this file is about what the
 * client does with a refusal, and the drain has its own tests. */
function load(seed, opts) {
  const idb = newIDB();
  const store = stored(Object.assign({
    token: 'u-sup.sig', clockOffset: '0', lastRev: '10', outbox: '[]',
    // Both one-shot migrations already done, so start() is one tick and not a
    // full re-read of the table.
    syncHeal_pullPaging_v1: '1', syncBackfill_compdefvendtrip_v1: '1',
  }, seed || {}));
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const timers = new Set();
  const server = { pushes: [], pulls: 0, pullRecords: [], reply: () => ({ ok: true, applied: 1, rejected: 0, refused: [], maxRev: 11 }) };
  // `__notJson`: a body that does not parse, as a body cut off after its headers or a page from a box on the way reads.
  const res = (status, body) => ({
    ok: status >= 200 && status < 300, status,
    json: async () => { if (body && body.__notJson) throw new SyntaxError('Unexpected token < in JSON at position 0'); return body; },
    clone: () => ({ json: async () => body }),
    headers: { get: () => null },
  });
  /* A clock a case can move on (`opts.clock.ms`), for a wait the engine sets itself -- the back-off after a failed
   * tick. Every other case runs on the real one. */
  const clock = (opts && opts.clock) || null;
  const SandboxDate = clock ? class extends Date { static now() { return Date.now() + clock.ms; } } : Date;
  const sandbox = {
    console, JSON, Math, Date: SandboxDate, Promise, Set, Map, Object, Array, Number, String, Error,
    indexedDB: idb.idb,
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); return clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; },
    clearInterval: (id) => { timers.delete(id); return clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    AbortController: typeof AbortController !== 'undefined' ? AbortController : undefined,
    PullApply: require('./v2/pullapply.js'),
    async fetch(url, opts) {
      const body = opts && opts.body ? JSON.parse(opts.body) : null;
      if (String(url).indexOf('/push') >= 0) {
        server.pushes.push(body);
        // `server.gate`, when a case sets it: something done on the device while this push is on its way.
        if (server.gate) await server.gate(body);
        const r = server.reply(body, server.pushes.length);
        return res(r.status || 200, r);
      }
      if (String(url).indexOf('/pull') >= 0) {
        server.pulls++;
        // `server.clock`, when a case sets it: the server's own time, sent as every real pull sends it.
        return res(200, Object.assign({ records: server.pullRecords, maxRev: 10, more: false, tableMax: 10 },
                                      server.clock ? { serverTime: server.clock() } : {}));
      }
      return res(200, {});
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
    server, ls, store, ctx,
    DB: vm.runInContext('DB', ctx),
    Sync: vm.runInContext('Sync', ctx),
    STORES: vm.runInContext('Object.keys(STORES)', ctx),
    stopTimers: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); },
  };
}
// A few turns of the loop: enough for a tick's fetches and IndexedDB callbacks.
const settle = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

/* The record the two devices are fighting over, and the shape of the refusal.
 *
 * The server's stored copy is stamped TEN MINUTES AHEAD of this device, because
 * that is the real case: the other phone's clock is set forward, which is why it
 * wins every comparison and why nobody can be asked to adjudicate it. */
const AHEAD = Date.now() + 600000;
const SERVER_BUS = { id: 'b1', regNo: 'RJ14 PA 1023', company: 'Pink City Travels', odometer: 184320, updatedAt: AHEAD };
const staleRefusal = (extra) => ({
  ok: true, applied: 0, rejected: 1, maxRev: 11,
  refused: [Object.assign({ store: 'buses', id: 'b1', reason: 'stale',
    server: { data: SERVER_BUS, updatedAt: AHEAD, rev: 7 } }, extra || {})],
});

// A device that pulled the bus, then edited its registration offline.
async function pending(h) {
  await h.DB.putRaw('buses', clone(SERVER_BUS));                 // the server's copy is the base
  const local = clone(SERVER_BUS);
  local.regNo = 'RJ14 PA 9999';                                  // this device's change
  await h.DB.put('buses', local);                                // a local write: stamps updatedAt
}
// The outbox is read from storage when the module loads, so a pending key has to
// be there before it does -- exactly as it is on a device that was closed with a
// change unsent.
const PENDING_BUS = { outbox: JSON.stringify(['buses|b1']) };

/* ---- the base snapshot, which the re-apply is built on -------------------- */
{
  const h = load();
  (async () => {
    await pending(h);
    const touched = await h.DB.touched('buses', 'b1');
    check('DB.touched names the field this device changed', touched.length === 1 && touched[0] === 'regNo');
    check('…and not the fields it left alone',
          touched.indexOf('company') < 0 && touched.indexOf('odometer') < 0);
    // parts is the store §4.4 says is NOT fixed. A base for it would make the lost
    // decrement look recoverable, and it is not.
    await h.DB.put('parts', { id: 'p1', qty: 11 });
    check('a store with no residual fields records no base', (await h.DB.touched('parts', 'p1')).length === 0);

    /* A record this device created itself, with no server copy behind it. Two
     * phones can still produce one id -- the ids are stable by design so two
     * writers make one record -- so this path reaches a stale refusal too, and
     * its base is "nothing", which makes every field it carries this device's. */
    await h.DB.put('jobcards', { id: 'j9', problem: 'Brakes weak', status: 'open' });
    let t = await h.DB.touched('jobcards', 'j9');
    check('a locally created record counts its own fields as changed',
          t.sort().join(',') === 'problem,status');
    // A second edit before the first has been pushed still measures against the
    // last state the server knew -- which is still nothing. Re-basing on every
    // write would forget the first edit and push only the second.
    await h.DB.put('jobcards', { id: 'j9', problem: 'Brakes weak', status: 'in-progress' });
    t = await h.DB.touched('jobcards', 'j9');
    check('…and a second edit does not move the base off the first',
          t.sort().join(',') === 'problem,status');
    h.stopTimers();
  })().catch((e) => { check('base snapshot threw: ' + e.message, false); });
}

/* ---- "stale" is a re-apply, not a loss ----------------------------------- */
async function staleCase() {
  const h = load(PENDING_BUS);
  const seen = { calls: 0, reasons: [] };
  await pending(h);
  h.server.reply = () => staleRefusal();
  h.Sync.start({ onRefused: (n, reasons) => { seen.calls++; seen.reasons.push(...reasons); } });
  await settle();
  h.stopTimers();

  const row = await h.DB._rawGet('buses', 'b1');
  check('a "stale" refusal keeps the key in the outbox', h.Sync.info().pending === 1);
  check('…and does NOT quarantine it', h.Sync.info().quarantined === 0);
  check('…and tells nobody: the device is still working on it', seen.calls === 0);
  check('…and counts it as in-flight for Me\'s device state', h.Sync.info().stale === 1);
  check('the re-applied record stamps server.updatedAt + 1', row.updatedAt === AHEAD + 1);
  check('…which is strictly greater than the stored copy, as step 6 compares', row.updatedAt > AHEAD);
  check('…keeps this device\'s change', row.regNo === 'RJ14 PA 9999');
  check('…and takes the rest from the server\'s copy', row.odometer === 184320 && row.company === 'Pink City Travels');

  // The next tick pushes the re-applied record, which is the whole point: the
  // change reaches the server instead of sitting here looking sent.
  h.server.reply = () => ({ ok: true, applied: 1, rejected: 0, refused: [], maxRev: 12 });
  await h.Sync.tick();
  await settle();
  h.stopTimers();
  const second = h.server.pushes[h.server.pushes.length - 1].records[0];
  check('the next push carries the re-applied record', second.data.regNo === 'RJ14 PA 9999');
  check('…at the stamp above the server\'s copy', second.updatedAt === AHEAD + 1);
  check('…and once it lands the outbox is empty', h.Sync.info().pending === 0);
  check('…and the key keeps no retry budget', h.Sync.info().stale === 0);
  check('…and no base snapshot either', (await h.DB.touched('buses', 'b1')).length === 0);
}

/* ---- bounded: exactly two rounds, then a reason and a Retry --------------- */
async function budgetCase() {
  const h = load(PENDING_BUS);
  const seen = { calls: 0, reasons: [] };
  await pending(h);
  h.server.reply = () => staleRefusal();             // two people both editing: never resolves
  h.Sync.start({ onRefused: (n, reasons) => { seen.calls++; seen.reasons.push(...reasons); } });
  await settle();
  for (let i = 0; i < 6; i++) { await h.Sync.tick(); await settle(8); }
  h.stopTimers();

  check('an unresolvable collision stops, it does not loop', h.server.pushes.length === 3);
  check('…after exactly 2 re-apply rounds', h.Sync.info().stale === 0);
  check('…then quarantines with a reason of its own', h.Sync.info().staleUnresolved === 1);
  check('…which is "stale-unresolved"', h.Sync.info().reasons.join(',') === 'stale-unresolved');
  check('…and surfaces through cbRefused, once', seen.calls === 1 && seen.reasons.length === 1);
  check('…with the reason, for a screen to show beside a Retry', seen.reasons[0] === 'stale-unresolved');
  check('Retry is clearQuarantine, and it gives the key another go',
        (h.Sync.clearQuarantine(), h.Sync.info().quarantined === 0 && h.Sync.info().pending === 1));
}

/* ---- the server copy over the byte cap ----------------------------------- */
async function cappedCase() {
  const h = load(PENDING_BUS);
  await pending(h);
  // One stale job card with inline photos must not become a 6 MiB response, so the
  // server names the refusal and omits the copy. The key waits a tick for /pull to
  // deliver it — inside the SAME budget, or the cap would be a way round it.
  h.server.reply = () => staleRefusal({ server: undefined });
  h.Sync.start({});
  await settle();
  check('a refusal with no server copy defers rather than quarantines',
        h.Sync.info().pending === 1 && h.Sync.info().quarantined === 0);
  check('…and the local change is untouched while it waits',
        (await h.DB._rawGet('buses', 'b1')).regNo === 'RJ14 PA 9999');
  for (let i = 0; i < 6; i++) { await h.Sync.tick(); await settle(8); }
  h.stopTimers();
  check('…and spends the same two rounds, not an unbounded wait',
        h.server.pushes.length === 3 && h.Sync.info().staleUnresolved === 1);
}

/* ---- every other reason quarantines exactly as before -------------------- */
async function otherReasonsCase() {
  const h = load(PENDING_BUS);
  const seen = { calls: 0, reasons: [] };
  await pending(h);
  h.server.reply = () => ({ ok: true, applied: 0, rejected: 1, maxRev: 11,
    refused: [{ store: 'buses', id: 'b1', reason: 'role may not write this store' }] });
  h.Sync.start({ onRefused: (n, reasons) => { seen.calls++; seen.reasons.push(...reasons); } });
  await settle();
  h.stopTimers();
  check('a non-stale refusal still quarantines', h.Sync.info().quarantined === 1);
  check('…and still fires cbRefused with the server\'s own words',
        seen.calls === 1 && seen.reasons[0] === 'role may not write this store');
  check('…and is not counted as a staleness case', h.Sync.info().staleUnresolved === 0 && h.Sync.info().stale === 0);
  check('…and the record is not rewritten behind the refusal',
        (await h.DB._rawGet('buses', 'b1')).regNo === 'RJ14 PA 9999');

  // And the other half of that path: what the server did NOT name really did land.
  const h2 = load(PENDING_BUS);
  await pending(h2);
  h2.server.reply = () => ({ ok: true, applied: 1, rejected: 0, refused: [], maxRev: 12 });
  h2.Sync.start({});
  await settle();
  h2.stopTimers();
  check('an applied record leaves the outbox', h2.Sync.info().pending === 0);
}

/* ---- an answer this device cannot read settles nothing (server bug D5) ----
 * A 2xx whose body would not parse -- cut off after its headers on a phone's link, or a page some box between the
 * phone and the server answered with -- was read as "an older server took all of it", and the whole batch left the
 * list with nobody told: measured, both records of a batch gone, and whatever the lost body refused or found stale
 * never looked at. Only a body that parsed and says ok settles anything; the rest stays for the next tick, which
 * the server takes as the same write again. */
const TWO_PENDING = { outbox: JSON.stringify(['buses|b1', 'jobcards|j1']) };
async function twoPending(h) {
  await pending(h);
  await h.DB.put('jobcards', { id: 'j1', problem: 'Brakes weak', status: 'open' });
}
const APPLIED_TWO = () => ({ ok: true, applied: 2, rejected: 0, refused: [], maxRev: 12 });

async function unreadableCase() {
  const clock = { ms: 0 };
  const h = load(TWO_PENDING, { clock });
  const seen = { calls: 0 };
  await twoPending(h);
  h.server.reply = () => ({ __notJson: true, status: 200 });
  h.Sync.start({ onRefused: () => { seen.calls++; } });
  await settle();
  check('a 200 whose body cannot be read keeps the whole batch on the list', h.Sync.info().pending === 2);
  check('…puts nothing aside and tells nobody of a refusal', h.Sync.info().quarantined === 0 && seen.calls === 0);
  check('…and is not taken for a tick that sent', h.Sync.info().status !== 'synced' && !!h.Sync.info().lastError);
  check('…and the list on disk still names both, for a reload', JSON.parse(h.store.v2Outbox || '[]').length === 2);

  // The next tick sends both again (past the back-off the failed tick set), and a real answer takes them off.
  clock.ms += 600000;
  h.server.reply = APPLIED_TWO;
  await h.Sync.tick();
  await settle();
  h.stopTimers();
  const again = h.server.pushes[h.server.pushes.length - 1];
  check('the next tick sends the same batch again', h.server.pushes.length === 2 && again.records.length === 2);
  check('…and an answer that says ok takes it off the list', h.Sync.info().pending === 0);
}

// A body that parses and does not say ok is no confirmation either: every answer the server gives a push it took says
// `ok: true` (sync_server.py push()).
async function notOkCase() {
  const h = load(TWO_PENDING);
  await twoPending(h);
  h.server.reply = () => ({ applied: 2 });
  h.Sync.start({});
  await settle();
  h.stopTimers();
  check('a 200 that parses but does not say ok keeps the batch too', h.Sync.info().pending === 2 && h.Sync.info().quarantined === 0);

  // The older server's answer -- it parsed, it says ok, it names nothing -- still settles the batch, as it always did.
  const h2 = load(TWO_PENDING);
  await twoPending(h2);
  h2.server.reply = () => ({ ok: true, maxRev: 12 });
  h2.Sync.start({});
  await settle();
  h2.stopTimers();
  check('an answer that says ok with no `refused` list still settles the batch', h2.Sync.info().pending === 0);
}

// The one-at-a-time walk, after a 4xx for the whole batch, reads each answer by the same rule.
async function unreadableOneCase() {
  const h = load(TWO_PENDING);
  await twoPending(h);
  h.server.reply = (body) => (body.records.length > 1 ? { status: 413, error: 'push too large' } : { __notJson: true, status: 200 });
  h.Sync.start({});
  await settle();
  h.stopTimers();
  check('a record sent on its own, answered 200 with a body that cannot be read, stays on the list',
        h.server.pushes.length === 2 && h.server.pushes[1].records.length === 1 && h.Sync.info().pending === 2
        && h.Sync.info().quarantined === 0);
}

/* ---- the other end of the same loss: a pull that overtakes a pending edit --
 * B3 owns the rule (v2/pullapply.js); these three are the wiring in THIS file,
 * and each of them was wrong in a way that read as working. The page's pending
 * fields have to be handed to decidePage as data (it is pure and DB.touched() is
 * not), the residual has to arrive with its reason rather than as a count, and
 * the fallback path has to write the WINNER and not the arriving record. */
const REMOTE_NEWER = Date.now() + 900000;          // the other device's copy, newer
function pullOf(extra) {
  return Object.assign({ id: 'b1', regNo: 'RJ14 PA 1023', company: 'Rajasthan Roadlinks',
                         odometer: 190000, updatedAt: REMOTE_NEWER }, extra || {});
}
// lastRev 0 so the tick pulls BEFORE it pushes, and a push that cannot reach the
// server so the key is still pending while the page is applied.
const PULL_FIRST = Object.assign({}, { outbox: JSON.stringify(['buses|b1']), lastRev: '0' });
function offlinePush(h, rows) {
  h.server.pullRecords = rows;
  h.server.reply = () => { throw new Error('offline'); };
}

/* CHANGED ON PURPOSE, round 3 returned a fourth time (evidence/round3-check/RETURN-ORDER-4.md, point 1). This case's
 * other device changed only the odometer and carried this device's field, regNo, forward as it was, and that was
 * called a residual collision: "the server's copy is not ours". That rule is what told a closer "The server did not
 * take a change: stale-conflict (status)" when the owner only asked for a part on a card whose close was waiting for
 * its photos. A field collides now only when the server's copy is neither this device's value nor the value it
 * started from. So the collision here is a real one, the other device setting regNo to something else, and the case
 * it used to be (regNo carried forward) is pullCarriedCase below: a merge, nobody told. What is checked of the wiring
 * is unchanged: the residual arrives with its reason and its field, never as a toast, and the base stays the server's. */
async function pullConflictCase() {
  const h = load(PULL_FIRST);
  const seen = { calls: 0, reasons: [] };
  await pending(h);
  offlinePush(h, [{ store: 'buses', id: 'b1', rev: 9, data: pullOf({ regNo: 'RJ14 PA 5555' }) }]);
  h.Sync.start({ onRefused: (n, reasons) => { seen.calls++; seen.reasons.push(...reasons); },
                 onConflict: () => { seen.conflictToast = true; } });
  await settle();
  h.stopTimers();
  const row = await h.DB._rawGet('buses', 'b1');
  check('a remote winner does NOT discard the pending edit', h.Sync.info().pending === 1);
  check('…and this device\'s own field survives the write', row.regNo === 'RJ14 PA 9999');
  check('…while the rest of the record is the server\'s', row.odometer === 190000);
  check('…and the residual collision arrives with a reason', seen.calls === 1 && /stale-conflict/.test(seen.reasons[0]));
  check('…naming the field, so the person can see what it was about', /regNo/.test(seen.reasons[0]));
  check('…and not as a bare count in a toast', !seen.conflictToast);
  // The base must still be the SERVER's copy, or the next refusal is unresolvable.
  check('…and the pending change is still measurable against the server\'s copy',
        (await h.DB.touched('buses', 'b1')).join(',') === 'regNo');
}

// CHANGED ON PURPOSE with pullConflictCase above: the other device carried regNo forward and changed another field.
async function pullCarriedCase() {
  const h = load(PULL_FIRST);
  const seen = { calls: 0, reasons: [] };
  await pending(h);
  offlinePush(h, [{ store: 'buses', id: 'b1', rev: 9, data: pullOf() }]);
  h.Sync.start({ onRefused: (n, reasons) => { seen.calls++; seen.reasons.push(...reasons); } });
  await settle();
  h.stopTimers();
  const row = await h.DB._rawGet('buses', 'b1');
  check('a field the other device carried forward is no collision: the key is kept and nobody is told', h.Sync.info().pending === 1 && seen.calls === 0);
  check('…and this device\'s field is put back on the server\'s copy', row.regNo === 'RJ14 PA 9999' && row.odometer === 190000);
}

async function pullMergeCase() {
  const h = load(PULL_FIRST);
  const seen = { calls: 0, reasons: [] };
  await pending(h);
  // The other device already carries this device's value, so there is nothing to
  // decide: a merge, which is nobody's problem and nobody is told about.
  offlinePush(h, [{ store: 'buses', id: 'b1', rev: 9, data: pullOf({ regNo: 'RJ14 PA 9999' }) }]);
  h.Sync.start({ onRefused: (n, reasons) => { seen.calls++; seen.reasons.push(...reasons); } });
  await settle();
  h.stopTimers();
  const row = await h.DB._rawGet('buses', 'b1');
  check('a merge keeps the key and tells nobody', h.Sync.info().pending === 1 && seen.calls === 0);
  check('…and takes the arriving record', row.odometer === 190000 && row.regNo === 'RJ14 PA 9999');
}

async function pullFallbackCase() {
  const h = load(PULL_FIRST);
  await pending(h);
  offlinePush(h, [{ store: 'buses', id: 'b1', rev: 9, data: pullOf() }]);
  // One row in a store aborts the whole transaction, so the page is redone a
  // record at a time. That path only ever runs when something is already wrong,
  // which is exactly why it must not quietly drop the re-applied fields.
  h.DB.bulkPutRaw = async () => { throw new Error('transaction aborted'); };
  h.Sync.start({});
  await settle();
  h.stopTimers();
  const row = await h.DB._rawGet('buses', 'b1');
  check('the one-at-a-time fallback writes the winner, not the arriving record',
        row.regNo === 'RJ14 PA 9999' && row.odometer === 190000);
  check('…and still keeps the key', h.Sync.info().pending === 1);
}

/* ---- a PC whose clock runs fast (server bug D3, 17 Dec 2026) --------------
 * A save was stamped with the device's own clock. A PC three hours fast -- a Windows 7 machine with a flat CMOS
 * battery -- stamped its saves three hours ahead; the server clamps what it stores, the PC kept its own stamp, its
 * pull then took every later edit by somebody else for older than its copy, and its next save put the old values
 * back (t_clock_ahead.py: the owner's remark reverted). The engine knows the server's clock (clockOffset, off every
 * pull's serverTime): saves are stamped with it, and the pull judges stamps against it. */
const FAST = 3 * 3600 * 1000;
const serverNow = () => Date.now() - FAST;        // this PC is FAST ahead of the server
const nearServer = (t) => typeof t === 'number' && Math.abs(t - serverNow()) < 5000;

async function fastClockStampCase() {
  const h = load({ clockOffset: String(-FAST) });
  const a = await h.DB.put('jobcards', { id: 'j1', problem: 'Brakes weak', status: 'open' });
  check('D3 a save on a PC three hours fast is stamped with the server\'s clock (DB.put)', nearServer(a.updatedAt));
  const b = await h.DB.patch('jobcards', 'j1', (c) => { c.problem = 'Brakes weak, pulls left'; });
  check('D3 …and a change made where it lies (DB.patch)', nearServer(b && b.updatedAt));
  await h.DB.putMany([{ store: 'buses', obj: { id: 'b9', regNo: 'RJ14 PA 0009' } }]);
  check('D3 …and several in one go (DB.putMany)', nearServer((await h.DB._rawGet('buses', 'b9')).updatedAt));
  await h.DB.bulkPut('parts', [{ id: 'p9', qty: 4 }]);
  check('D3 …and an import (DB.bulkPut)', nearServer((await h.DB._rawGet('parts', 'p9')).updatedAt));
  await h.DB.softDel('jobcards', 'j1');
  check('D3 …and a delete (DB.softDel)', nearServer((await h.DB._rawGet('jobcards', 'j1')).updatedAt));
  h.stopTimers();
}

async function fastClockPullCase(road) {
  const h = load({ clockOffset: String(-FAST) });
  h.server.clock = serverNow;
  /* 'one at a time': the page's write fails, so its winners are redone a record at a time (applyEachInTurn), which
   * reads and judges each stamp again. Judged there by the PC's own clock, the copy it holds wins after all, and the
   * owner's edit the page had chosen is written nowhere. */
  if (road) h.DB.bulkPutRaw = async () => { throw new Error('transaction aborted'); };
  const on = road ? ', ' + road : '';
  const card = { id: 'jc-1', busId: 'b1', problem: 'brake noise', priority: 'normal', status: 'open' };
  // The supervisor's remark, saved on this PC before the fix and sent: on disk with the PC's own stamp.
  await h.DB.putRaw('jobcards', Object.assign({}, card, { remark: 'check pads', updatedAt: Date.now() - 60000 }));
  // The owner changes the remark afterwards, on a correct clock.
  const ownerAt = serverNow() - 1000;
  h.server.pullRecords = [{ store: 'jobcards', id: 'jc-1', rev: 11, updatedAt: ownerAt,
    data: Object.assign({}, card, { remark: 'pads replaced - verify', updatedAt: ownerAt }) }];
  h.Sync.start({});
  await settle();
  const row = await h.DB._rawGet('jobcards', 'jc-1');
  check('D3 the owner\'s later edit lands on a PC whose copy is stamped three hours fast' + on, row.remark === 'pads replaced - verify');
  // The supervisor raises the priority on the copy the PC now holds.
  h.server.pullRecords = [];
  await h.DB.patch('jobcards', 'jc-1', (c) => { c.priority = 'high'; });
  await h.Sync.tick();
  await settle();
  h.stopTimers();
  const sent = h.server.pushes.map((p) => p.records).reduce((a, b) => a.concat(b), []).filter((r) => r.id === 'jc-1').pop();
  check('D3 …and the PC\'s next save carries the owner\'s remark, not the one it held' + on,
        !!sent && sent.data.remark === 'pads replaced - verify' && sent.data.priority === 'high');
  check('D3 …stamped with the server\'s clock, not the PC\'s' + on, !!sent && nearServer(sent.updatedAt));
}

/* ---- the copy a change started from (server bug D2, 17 Dec 2026) ----------
 * A device sent its whole record with only its own stamp, so the server could not tell an edit made on the copy it
 * holds from one made on a copy somebody has changed since. The auditor's t_lost_update.py: a mechanic's phone
 * holds job card jc-7, goes offline, adds a note; the supervisor closes the card meanwhile; the phone comes back,
 * its copy is newer than the close, and its push puts the card back open -- the close gone, closedBy left over.
 * Now every pushed record of the five R stores carries `base`: the server's updatedAt of the copy its pending change
 * started from (the shared contract: a stored row newer than `base` is stale, as today's stale path is). */
const R_JOB = ['problem', 'priority', 'remark', 'notes', 'status'];   // sync_server.py _MERGE_REFUSE['jobcards']
const sentOf = (h, id) => h.server.pushes.map((p) => p.records).reduce((a, b) => a.concat(b), []).filter((r) => r.id === id);
const lastSent = (h, id) => sentOf(h, id).pop();

/* The server of the shared contract, for job cards: rows kept here, a record whose `base` is older than the stored row
 * is stale, and so is one whose stamp is not newer (today's rule, which is all a record without `base` meets); stale
 * with a residual R field different is refused with the server's copy, as sync_server.py refuses it. The domain merge
 * is left out: no case below has a field one would decide. */
function contractServer(h, rows) {
  const table = {};
  let rev = 20;
  for (const d of rows) table['jobcards|' + d.id] = { data: clone(d), updatedAt: d.updatedAt, rev: ++rev };
  h.server.table = table;
  h.server.reply = (body) => {
    const refused = [];
    let applied = 0;
    for (const rec of body.records) {
      const k = rec.store + '|' + rec.id, row = table[k];
      const stale = !!row && ((Number.isInteger(rec.base) && row.updatedAt > rec.base) || !(rec.updatedAt > row.updatedAt));
      if (stale && R_JOB.some((f) => JSON.stringify(rec.data[f]) !== JSON.stringify(row.data[f]))) {
        refused.push({ store: rec.store, id: rec.id, reason: 'stale', server: { data: clone(row.data), updatedAt: row.updatedAt, rev: row.rev } });
        continue;
      }
      const at = stale ? row.updatedAt + 1 : rec.updatedAt;
      table[k] = { data: Object.assign(clone(rec.data), { updatedAt: at }), updatedAt: at, rev: ++rev };
      applied++;
    }
    return { ok: true, applied: applied, rejected: refused.length, refused: refused, maxRev: rev };
  };
}

async function baseSentCase() {
  const h = load({ outbox: JSON.stringify(['jobcards|j1', 'jobcards|j2', 'parts|p1', 'buses|b2']) });
  const S0 = Date.now() - 600000;
  await h.DB.putRaw('jobcards', { id: 'j1', problem: 'Brakes weak', priority: 'normal', status: 'open', updatedAt: S0 });
  await h.DB.patch('jobcards', 'j1', (c) => { c.priority = 'high'; });
  await h.DB.patch('jobcards', 'j1', (c) => { c.remark = 'pads ordered'; });          // a second edit, still offline
  await h.DB.put('jobcards', { id: 'j2', problem: 'Wiper stuck', status: 'open' });     // made here, from nothing
  await h.DB.put('parts', { id: 'p1', qty: 4 });                                        // no R fields: §4.4 F store
  // A snapshot the build before this one took: it holds the fields and no stamp.
  await h.DB._putBase({ key: 'buses|b2', store: 'buses', id: 'b2', base: { regNo: 'RJ14 PA 0002' }, at: Date.now() });
  await h.DB.put('buses', { id: 'b2', regNo: 'RJ14 PA 2002' });
  h.server.reply = () => ({ ok: true, applied: 4, rejected: 0, refused: [], maxRev: 12 });
  h.Sync.start({});
  await settle();
  h.stopTimers();
  const j1 = lastSent(h, 'j1'), j2 = lastSent(h, 'j2'), p1 = lastSent(h, 'p1'), b2 = lastSent(h, 'b2');
  check('D2 a pushed job card carries `base`, the server\'s stamp of the copy its change started from', !!j1 && j1.base === S0);
  check('D2 …two edits offline, and `base` is still the copy the first one started from', !!j1 && j1.data.remark === 'pads ordered' && j1.base === S0);
  check('D2 a record made on this device started from nothing: `base` 0', !!j2 && j2.base === 0);
  check('D2 a store with no R fields sends no `base`', !!p1 && !('base' in p1));
  check('D2 a snapshot with no stamp in it (an earlier build\'s) sends no `base`, not a guess', !!b2 && !('base' in b2));
  // Taken, nothing saved since: off the list, and its base with it -- not written again for every record a push carried.
  check('D2 …and a record the server took leaves no base behind', h.Sync.info().pending === 0 && !(await h.DB._rawGet('outboxbase', 'jobcards|j1')));
}

/* A stamp this PC's own fast clock put on a save, before saves were stamped with the server's (D3 above), is no copy the
 * server ever held: the server stored that save clamped to its own time. Sent as `base` it would say this change was
 * made on a copy newer than any the server has -- never stale, whatever landed since -- and, the shared contract says,
 * let an owner's or a supervisor's push take a reading somebody else moved up back down. A base more than the server's
 * five minutes ahead of its clock is not known, and is not sent; one inside them is, on either road a record goes by. */
async function baseFastCase() {
  for (const road of ['in a batch', 'one at a time']) {
    const h = load({ clockOffset: String(-FAST), outbox: JSON.stringify(['jobcards|j1', 'jobcards|j2']) });
    // Saved here, and sent, before this build: on disk with the PC's own stamp.
    await h.DB.putRaw('jobcards', { id: 'j1', problem: 'Brakes weak', status: 'open', updatedAt: Date.now() - 60000 });
    await h.DB.patch('jobcards', 'j1', (c) => { c.remark = 'pads ordered'; });
    // A copy stamped by a phone set four minutes forward, which the server keeps as it came.
    const near = serverNow() + 4 * 60000;
    await h.DB.putRaw('jobcards', { id: 'j2', problem: 'Wiper stuck', status: 'open', updatedAt: near });
    await h.DB.patch('jobcards', 'j2', (c) => { c.remark = 'blade ordered'; });
    h.server.reply = (body) => (road === 'one at a time' && body.records.length > 1 ? { status: 413, error: 'push too large' }
      : { ok: true, applied: body.records.length, rejected: 0, refused: [], maxRev: 12 });
    h.Sync.start({});
    await settle();
    h.stopTimers();
    const j1 = lastSent(h, 'j1'), j2 = lastSent(h, 'j2');
    const alone = road === 'one at a time' ? !!j1 && !!j2 && sentOf(h, 'j1').length === 2 : true;
    check('D2 a copy stamped by this PC\'s fast clock sends no `base`, ' + road,
          alone && !!j1 && !('base' in j1) && j1.data.remark === 'pads ordered');
    check('D2 …while one stamped inside the server\'s five minutes sends its stamp, ' + road, alone && !!j2 && j2.base === near);
  }
}

async function baseStaleCase() {
  const h = load({ outbox: JSON.stringify(['jobcards|j1']) });
  const S0 = Date.now() - 600000, S1 = Date.now() - 60000;
  await h.DB.putRaw('jobcards', { id: 'j1', problem: 'Brakes weak', priority: 'normal', status: 'open', updatedAt: S0 });
  await h.DB.patch('jobcards', 'j1', (c) => { c.remark = 'pads ordered'; });
  // The server's copy: somebody raised the priority since. Its own data says an older stamp than the row is kept
  // under, as a row written before the server stamped its payloads still can; the row's stamp is what `base` is.
  const srv = { id: 'j1', problem: 'Brakes weak', priority: 'high', status: 'open', updatedAt: S1 - 5000 };
  h.server.reply = (body, n) => (n === 1
    ? { ok: true, applied: 0, rejected: 1, maxRev: 11, refused: [{ store: 'jobcards', id: 'j1', reason: 'stale', server: { data: srv, updatedAt: S1, rev: 11 } }] }
    : { ok: true, applied: 1, rejected: 0, refused: [], maxRev: 12 });
  h.Sync.start({});
  await settle();
  await h.Sync.tick();
  await settle();
  h.stopTimers();
  const sent = sentOf(h, 'j1');
  check('D2 a stale refusal re-applies, and the push after it carries the server copy\'s stamp as `base`',
        sent.length === 2 && sent[0].base === S0 && sent[1].base === S1);
  check('D2 …with this device\'s change on the server\'s copy', sent.length === 2 && sent[1].data.remark === 'pads ordered' && sent[1].data.priority === 'high');
}

/* A pull lands the server's copy under a change still owed only when that copy wins, and only then is the change
 * measured from it: a copy that did not win was never taken here, and calling it the base would tell the server this
 * device had seen an edit its push is about to put back. */
async function basePullCase() {
  const clock = { ms: 0 };
  const h = load({ outbox: JSON.stringify(['jobcards|j1', 'jobcards|j3']), lastRev: '0' }, { clock });
  const S = Date.now() - 600000, A3 = Date.now() - 60000, R1 = Date.now() + 900000;
  await h.DB.putRaw('jobcards', { id: 'j1', problem: 'Horn', priority: 'normal', status: 'open', updatedAt: S });
  await h.DB.patch('jobcards', 'j1', (c) => { c.remark = 'relay'; });
  await h.DB.putRaw('jobcards', { id: 'j3', problem: 'AC', priority: 'normal', status: 'open', updatedAt: S });
  await h.DB.patch('jobcards', 'j3', (c) => { c.remark = 'gas low'; });
  offlinePush(h, [
    // Its data stamped older than the row, as baseStaleCase's: the row's stamp is the base.
    { store: 'jobcards', id: 'j1', rev: 9, updatedAt: R1, data: { id: 'j1', problem: 'Horn', priority: 'high', status: 'open', updatedAt: R1 - 5000 } },
    { store: 'jobcards', id: 'j3', rev: 10, updatedAt: A3, data: { id: 'j3', problem: 'AC', priority: 'high', status: 'open', updatedAt: A3 } },
    { store: 'jobcards', id: 'j4', rev: 11, updatedAt: A3, data: { id: 'j4', problem: 'Seat', status: 'open', updatedAt: A3 } },
  ]);
  h.Sync.start({});
  await settle();
  clock.ms += 600000;                                                   // past the back-off the offline push set
  h.server.pullRecords = [];
  h.server.reply = () => ({ ok: true, applied: 2, rejected: 0, refused: [], maxRev: 12 });
  await h.Sync.tick();
  await settle();
  h.stopTimers();
  const j1 = lastSent(h, 'j1'), j3 = lastSent(h, 'j3');
  check('D2 a pulled copy that wins over a change still owed becomes its base, at the copy\'s stamp',
        !!j1 && j1.base === R1 && j1.data.remark === 'relay' && j1.data.priority === 'high');
  check('D2 …and one that did not win leaves the base where the change started, though the page had a winner',
        !!j3 && j3.base === S && j3.data.remark === 'gas low');
}

// The same when the page's write fails and its records are written one at a time (applyEachInTurn).
async function basePullFallbackCase() {
  const clock = { ms: 0 };
  const h = load({ outbox: JSON.stringify(['jobcards|j1']), lastRev: '0' }, { clock });
  const S = Date.now() - 600000, R1 = Date.now() + 60000;
  await h.DB.putRaw('jobcards', { id: 'j1', problem: 'Horn', priority: 'normal', status: 'open', updatedAt: S });
  await h.DB.patch('jobcards', 'j1', (c) => { c.remark = 'relay'; });
  offlinePush(h, [{ store: 'jobcards', id: 'j1', rev: 9, updatedAt: R1,
    data: { id: 'j1', problem: 'Horn', priority: 'high', status: 'open', updatedAt: R1 - 5000 } }]);
  h.DB.bulkPutRaw = async () => { throw new Error('transaction aborted'); };
  h.Sync.start({});
  await settle();
  clock.ms += 600000;                                                   // past the back-off the offline push set
  h.server.pullRecords = [];
  h.server.reply = () => ({ ok: true, applied: 1, rejected: 0, refused: [], maxRev: 12 });
  await h.Sync.tick();
  await settle();
  h.stopTimers();
  const j1 = lastSent(h, 'j1');
  check('D2 …and so does one written a record at a time when the page\'s write fails',
        !!j1 && j1.base === R1 && j1.data.remark === 'relay' && j1.data.priority === 'high');
}

/* A save made while its record's push is on its way keeps the key on the list (writeSeq). The server took the copy that
 * went, so the change still owed now sits on THAT copy: measured from the first base instead, the next push would read
 * as made on a copy the server has moved past, and a field put back between the two -- high, then normal again --
 * would be nobody's change and never go. */
async function baseSavedDuringPushCase() {
  const clock = { ms: 0 };
  const h = load({ outbox: JSON.stringify(['jobcards|j1']) }, { clock });
  const S0 = Date.now() - 600000;
  const card = { id: 'j1', problem: 'Brakes weak', priority: 'normal', remark: 'check pads', status: 'open', updatedAt: S0 };
  await h.DB.putRaw('jobcards', clone(card));
  await h.DB.patch('jobcards', 'j1', (c) => { c.priority = 'high'; c.remark = 'pads ordered'; });
  contractServer(h, [card]);
  h.server.gate = async (body) => {
    h.server.gate = null;
    clock.ms += 1000;                                                    // a second later: not the same stamp
    await h.DB.patch('jobcards', 'j1', (c) => { c.priority = 'normal'; });       // put back while the push is out
  };
  h.Sync.start({});
  await settle();
  for (let i = 0; i < 3 && h.Sync.info().pending; i++) { await h.Sync.tick(); await settle(); }
  h.stopTimers();
  const sent = sentOf(h, 'j1');
  const row = h.server.table['jobcards|j1'].data;
  check('D2 a save made while the push was out goes next, from the copy that push left on the server',
        sent.length === 2 && sent[1].base === sent[0].updatedAt);
  check('D2 …and a field put back meanwhile reaches the server put back', row.priority === 'normal' && row.remark === 'pads ordered');
  check('D2 …with nothing left owed and nothing put aside', h.Sync.info().pending === 0 && h.Sync.info().quarantined === 0);
}

// The same move on the two other roads a record is taken by: an older server's answer, with no `refused` list, and
// the one-at-a-time walk after a 4xx for the whole batch.
async function baseSavedOtherRoadsCase() {
  for (const road of ['an older server', 'one at a time']) {
    const clock = { ms: 0 };
    const h = load({ outbox: JSON.stringify(['jobcards|j1']) }, { clock });
    await h.DB.putRaw('jobcards', { id: 'j1', problem: 'Brakes weak', priority: 'normal', status: 'open', updatedAt: Date.now() - 600000 });
    await h.DB.patch('jobcards', 'j1', (c) => { c.priority = 'high'; });
    const taken = road === 'one at a time' ? 2 : 1;                       // the push the server takes
    h.server.gate = async () => {
      if (h.server.pushes.length !== taken) return;
      clock.ms += 1000;
      await h.DB.patch('jobcards', 'j1', (c) => { c.priority = 'normal'; });
    };
    h.server.reply = (body, n) => (n < taken ? { status: 413, error: 'push too large' }
      : road === 'an older server' ? { ok: true, maxRev: 12 } : { ok: true, applied: 1, rejected: 0, refused: [], maxRev: 12 });
    h.Sync.start({});
    await settle();
    await h.Sync.tick();
    await settle();
    h.stopTimers();
    const sent = sentOf(h, 'j1');
    check('D2 …and the same when ' + (road === 'one at a time' ? 'it goes one at a time after a 4xx, `base` and all' : 'an older server takes it'),
          sent.length === taken + 1 && Number.isInteger(sent[0].base) && sent[taken - 1].base === sent[0].base && sent[taken].base === sent[taken - 1].updatedAt
          && sent[taken].data.priority === 'normal');
  }
}

// The auditor's t_lost_update.py, against the contract's server: the close and the note both survive.
async function lostUpdateCase() {
  const h = load(Object.assign({}, { outbox: JSON.stringify(['jobcards|jc-7']), lastRev: '0' }));
  const S0 = Date.now() - 3600000, S1 = Date.now() - 600000;
  const open = { id: 'jc-7', busId: 'b1', problem: 'AC not cooling', priority: 'normal', status: 'open', updatedAt: S0 };
  await h.DB.putRaw('jobcards', clone(open));                                     // the mechanic's phone holds it
  const closed = Object.assign({}, open, { status: 'done', closedBy: 'u-sup', updatedAt: S1 });
  contractServer(h, [closed]);                                                    // the supervisor closes it
  await h.DB.patch('jobcards', 'jc-7', (c) => { c.notes = 'compressor clutch replaced'; });   // offline, a note
  // Back online: the pull brings the close, which is older than the note, beside a card that does land.
  h.server.pullRecords = [
    { store: 'jobcards', id: 'jc-7', rev: 21, updatedAt: S1, data: clone(closed) },
    { store: 'jobcards', id: 'jc-8', rev: 22, updatedAt: S1, data: { id: 'jc-8', problem: 'Seat torn', status: 'open', updatedAt: S1 } },
  ];
  h.Sync.start({});
  await settle();
  h.server.pullRecords = [];
  for (let i = 0; i < 3 && h.Sync.info().pending; i++) { await h.Sync.tick(); await settle(); }
  h.stopTimers();
  const row = h.server.table['jobcards|jc-7'].data;
  check('D2 a note added offline to a card closed meanwhile does not reopen it (t_lost_update.py)',
        row.status === 'done' && row.closedBy === 'u-sup');
  check('D2 …and the note is on the server too', row.notes === 'compressor clutch replaced');
  check('D2 …and nothing is left owed', h.Sync.info().pending === 0 && h.Sync.info().quarantined === 0);
}

/* ---- the check that guards an absence ------------------------------------
 * Contract §4.0 and the brief: no "Overwrite?", no "keep mine or theirs?", no
 * timestamp offered as a tie-break. A phone set back loses every comparison, so
 * its user would be asked to confirm an overwrite on every save, would learn the
 * dialog means nothing, and would click through — which launders data loss into
 * consent. Both stage-2 designers wrote their screens against that rule.
 *
 * Asserted by grepping the module, because the way this rule breaks is a future
 * builder adding a dialog quietly, and no behavioural test would catch it. */
function noDialogCase() {
  const src = SYNC_SRC.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  const BANNED = [
    ['confirm() dialog', /\bconfirm\s*\(/],
    ['window.confirm reference', /window\s*\.\s*confirm/],
    ['native prompt()', /(^|[^.\w])prompt\s*\(/],
    ['"overwrite" affordance', /overwrite/i],
    ['keep-mine / keep-theirs choice', /keep\s*(mine|yours|theirs|local|server)/i],
    ['"which copy" question', /which\s+(copy|version)/i],
    ['conflict callback asking the caller to choose', /onConflictChoice|chooseVersion|resolveConflict\s*\(/],
  ];
  for (const [what, re] of BANNED) {
    check('v2/sync.js has no ' + what, !re.test(src));
  }
  // The absence has to be real, not an artifact of stripping comments: prove the
  // scan can see the code it is scanning.
  check('…and the scan is looking at live code, not only at comments',
        /reapplyStale/.test(src) && /'stale'/.test(src));
  // There is deliberately no confirm-shaped export either: the frontend has
  // nothing to ask, because there is nothing a person can be asked about a clock.
  const h = load();
  h.stopTimers();
  const exported = Object.keys(h.Sync);
  check('…and Sync exports nothing confirm-shaped',
        !exported.some((k) => /confirm|overwrite|chooseVersion|resolveConflict/i.test(k)));
}

/* ---- job 1: v2's own database -------------------------------------------- */
function isolationCase() {
  const v1 = fs.readFileSync(path.join(ROOT, 'db.js'), 'utf8');
  const nameOf = (src) => (src.match(/DB_NAME = '([^']+)'/) || [])[1];
  check('v2 names its own IndexedDB database', nameOf(DB_SRC) && nameOf(DB_SRC) !== nameOf(v1));
  const v1v = Number((v1.match(/DB_VERSION = (\d+)/) || [])[1]);
  const v2v = Number((DB_SRC.match(/DB_VERSION = (\d+)/) || [])[1]);
  // Monotonic above whatever this tree has already opened: onupgradeneeded only
  // fires on a bump, so a version that went backwards would throw VersionError on
  // the machines doing the testing.
  check('…at a version its new store can actually be created on', v2v > v1v);
  const h = load();
  h.stopTimers();
  check('nightlist is a store v2 has', h.STORES.indexOf('nightlist') >= 0);
  check('outboxbase is a store v2 has', h.STORES.indexOf('outboxbase') >= 0);
  // The device-local one must never leave the device: markDirty returns early for
  // a store that is not in sync's list, exactly as it does for meta.seeded.
  // Comments stripped first, and the LITERAL looked for rather than the word: the
  // array's own comment explains why outboxbase is not in it, and a check that
  // trips on its own documentation teaches people to delete checks.
  const syncStores = (SYNC_SRC.match(/const STORES = \[[\s\S]*?\];/) || [''])[0]
    .replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');
  check('…and sync never carries it', syncStores.indexOf("'outboxbase'") < 0);
  check('…while nightlist does sync', syncStores.indexOf("'nightlist'") >= 0);
}

(async () => {
  await staleCase();
  await budgetCase();
  await cappedCase();
  await otherReasonsCase();
  await unreadableCase();
  await notOkCase();
  await unreadableOneCase();
  await pullConflictCase();
  await pullCarriedCase();
  await pullMergeCase();
  await pullFallbackCase();
  await fastClockStampCase();
  await fastClockPullCase();
  await fastClockPullCase('one at a time');
  await baseSentCase();
  await baseFastCase();
  await baseStaleCase();
  await basePullCase();
  await basePullFallbackCase();
  await baseSavedDuringPushCase();
  await baseSavedOtherRoadsCase();
  await lostUpdateCase();
  noDialogCase();
  isolationCase();
  await settle(5);
  console.log(fails ? `\n${fails} FAILED` : '\nall ok');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
