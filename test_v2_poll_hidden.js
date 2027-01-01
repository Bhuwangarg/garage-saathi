/* Garage Saathi v2 -- the background poll, and a page nobody is looking at.
 * Run: node test_v2_poll_hidden.js     Exits non-zero on any failure.
 *
 * MEASURED (the sweep's speed-report.md cause #7, 17 Dec 2026): v2/sync.js asked the server for news every four
 * seconds, all day, on every open device, whether anybody could see the page or not -- an office PC with the app
 * minimised or in a tab behind another, a phone in a pocket with the tab still open. Each empty poll is five SQL
 * statements on the server, one of them a write (the rate limit), and 0.12-0.43 s of the device's CPU a minute; a
 * hundred open devices are 1,500 polls a minute (computed). Nothing in v2/sync.js or next/ looked at whether the page
 * was visible.
 *
 * The rule, in the real v2/db.js and v2/sync.js against an in-memory IndexedDB, a fake server and a fake clock (the
 * poll's own timers run on it; work queued for "now" runs on the real event loop, as the IndexedDB fake does):
 *   P1  a page somebody can see polls every four seconds, as before;
 *   P2  a hidden page polls about once a minute -- not never: what it owes the server still goes;
 *   P3  the page coming back into view asks at once, not at the next tick;
 *   P4  so does the window getting focus, and P5 the network coming back (that one was already so);
 *   P6  a save on a hidden page goes out at once (the 600 ms after a local write), not at the next minute;
 *   P7  a hidden page whose push failed sends it again on the slow cadence, until it is gone;
 *   P8  a hidden page whose clock is set back (a fast Windows 7 clock corrected, D3) still asks on its next round,
 *       not once the clock has caught up with the last time it asked.
 * The mutants at the end break the change one way each, and a check must go red for each.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const DB_SRC = fs.readFileSync(path.join(ROOT, 'v2', 'db.js'), 'utf8');
const SYNC_FILE = path.join(ROOT, 'v2', 'sync.js');
/* The stores this build syncs, as v2/sync.js lists them. A copy that has already read each of them from its beginning
   keeps that list in v2Stores; without it, the first ticks also read the stores newest to this build from 0
   (readNewStores), one page a tick, and a tick here would ask twice for a reason that is not this file's subject. */
const ALL_STORES = (function () {
  const m = /const STORES = \[([\s\S]*?)\];/.exec(fs.readFileSync(SYNC_FILE, 'utf8'));
  const names = m ? m[1].replace(/\/\/[^\n]*/g, '').match(/'[a-z0-9]+'/gi) || [] : [];
  return names.map((n) => n.slice(1, -1));
})();
if (ALL_STORES.length < 30 || ALL_STORES.indexOf('users') < 0) throw new Error('could not read the store list from v2/sync.js: ' + ALL_STORES.join(','));
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// test_v2_stale.js's IndexedDB: requests answer on a later turn, a transaction completes once all of it has.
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

// A few turns of the real loop: enough for a tick's fetches and IndexedDB callbacks.
const settle = async (n = 40) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

/* The clock the poll runs on. A timer for later waits for advance(); one for "now" (0 ms) runs on the real loop. The
 * timers keep their own time, as a browser's do; `wall` is what Date says, which setBack() moves without them. */
function fakeClock(start) {
  let now = start, seq = 0, skew = 0;
  const due = new Map();
  const kit = {
    now: () => now,
    wall: () => now + skew,
    setBack: (ms) => { skew -= ms; },
    setTimeout: (fn, ms) => {
      if (!(ms > 0)) return setTimeout(fn, 0);
      const id = ++seq; due.set(id, { at: now + ms, fn }); return id;
    },
    clearTimeout: (id) => { if (typeof id === 'number') due.delete(id); else clearTimeout(id); },
    setInterval: (fn, ms) => { const id = ++seq; due.set(id, { at: now + ms, fn, every: ms }); return id; },
    clearInterval: (id) => { if (typeof id === 'number') due.delete(id); else clearInterval(id); },
    // Move the clock on, firing each timer that falls due on the way, in order, and letting its work finish.
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        due.forEach((t, id) => { if (t.at <= end && (!next || t.at < next.t.at)) next = { id, t }; });
        if (!next) break;
        now = next.t.at;
        if (next.t.every) next.t.at += next.t.every; else due.delete(next.id);
        next.t.fn();
        await settle();
      }
      now = end;
      await settle();
    },
    stop: () => due.clear(),
  };
  return kit;
}

// A page's event targets: what was listened for, and a way to fire it. The same listener twice is one, as in a browser.
function target(extra) {
  const on = {};
  return Object.assign({
    addEventListener(type, fn) { const l = on[type] || (on[type] = []); if (l.indexOf(fn) < 0) l.push(fn); },
    removeEventListener(type, fn) { const l = on[type] || []; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); },
    fire(type) { (on[type] || []).slice().forEach((fn) => fn({ type })); },
  }, extra || {});
}

let PATCHED = null;
function load() {
  const clock = fakeClock(Date.UTC(2026, 11, 17, 9, 0, 0));
  const idb = newIDB();
  const store = { v2OwnState: JSON.stringify({ settled: true }), v2Token: 'u-sup.sig', v2ClockOffset: '0',
    v2LastRev: '10', v2Outbox: '[]', v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1',
    v2Stores: JSON.stringify(ALL_STORES) };
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  // The server: every request it sees, at the fake clock's time. `failPushes`: that many pushes find no network.
  const server = { pulls: [], pushes: [], got: [], failPushes: 0 };
  const res = (body) => ({ ok: true, status: 200, json: async () => body, clone: () => ({ json: async () => body }), headers: { get: () => null } });
  const document = target({ hidden: false, visibilityState: 'visible' });
  const SandboxDate = class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.wall()); }
    static now() { return clock.wall(); }
  };
  const sandbox = {
    console, JSON, Math, Date: SandboxDate, Promise, Set, Map, Object, Array, Number, String, Error,
    indexedDB: idb.idb,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    AbortController: typeof AbortController !== 'undefined' ? AbortController : undefined,
    PullApply: require('./v2/pullapply.js'),
    document,
    async fetch(url, opts) {
      const body = opts && opts.body ? JSON.parse(opts.body) : null;
      if (String(url).indexOf('/push') >= 0) {
        server.pushes.push(clock.now());
        if (server.failPushes > 0) { server.failPushes--; throw new TypeError('Failed to fetch'); }
        (body.records || []).forEach((r) => server.got.push(r.store + '|' + r.id));
        return res({ ok: true, applied: (body.records || []).length, rejected: 0, refused: [], maxRev: 11 });
      }
      if (String(url).indexOf('/pull') >= 0) {
        server.pulls.push(clock.now());
        return res({ records: [], maxRev: 10, more: false, tableMax: 10 });
      }
      return res({});
    },
  };
  const win = target();
  Object.keys(win).forEach((k) => { sandbox[k] = win[k]; });
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.localStorage = ls;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(DB_SRC, ctx, { filename: 'v2/db.js' });
  vm.runInContext(PATCHED || fs.readFileSync(SYNC_FILE, 'utf8'), ctx, { filename: 'v2/sync.js' });
  const h = {
    clock, server, document, window: sandbox,
    DB: vm.runInContext('DB', ctx),
    Sync: vm.runInContext('Sync', ctx),
    // Hide or show the page, as the browser does: the flag first, then the event.
    show(visible) {
      document.hidden = !visible;
      document.visibilityState = visible ? 'visible' : 'hidden';
      document.fire('visibilitychange');
    },
    // Signed in, started, and the start's own ticks over: what follows is the poll's alone.
    async start() {
      h.Sync.start({});
      await settle();
      await clock.advance(1000);
    },
  };
  return h;
}

const since = (list, t) => list.filter((x) => x > t).length;

const TESTS = [];
const test = (name, fn) => TESTS.push({ name, fn });

test('P1 a page somebody can see asks the server every four seconds, as before', async () => {
  const h = load();
  await h.start();
  const t0 = h.clock.now();
  await h.clock.advance(60000);
  const n = since(h.server.pulls, t0);
  h.clock.stop();
  if (n < 14 || n > 16) throw new Error('a visible page asked ' + n + ' times in a minute, not 15');
});

test('P2 a hidden page asks about once a minute: five times in five minutes, not 75 and not none', async () => {
  const h = load();
  await h.start();
  h.show(false);
  const t0 = h.clock.now();
  await h.clock.advance(300000);
  const n = since(h.server.pulls, t0);
  h.clock.stop();
  if (n < 4 || n > 6) throw new Error('a page nobody could see asked ' + n + ' times in five minutes');
});

test('P3 the page coming back into view asks at once, not at the next tick', async () => {
  const h = load();
  await h.start();
  h.show(false);
  await h.clock.advance(30000);                         // hidden half a minute: nothing was due
  const before = h.server.pulls.length;
  h.show(true);
  await settle();                                       // no time passes
  const n = h.server.pulls.length - before;
  h.clock.stop();
  if (n !== 1) throw new Error('the page came back into view and asked ' + n + ' times before any time passed');
});

test('P4 the window getting focus asks at once', async () => {
  const h = load();
  await h.start();
  await h.clock.advance(2000);                          // between two ticks
  const before = h.server.pulls.length;
  h.window.fire('focus');
  await settle();
  const n = h.server.pulls.length - before;
  h.clock.stop();
  if (n !== 1) throw new Error('focus asked ' + n + ' times before any time passed');
});

test('P5 the network coming back asks at once, hidden or not', async () => {
  const h = load();
  await h.start();
  h.show(false);
  await h.clock.advance(20000);
  const before = h.server.pulls.length;
  h.window.fire('online');
  await settle();
  const n = h.server.pulls.length - before;
  h.clock.stop();
  if (n !== 1) throw new Error('the network came back and the page asked ' + n + ' times');
});

test('P6 a save on a hidden page goes out at once, not at the next minute', async () => {
  const h = load();
  await h.start();
  h.show(false);
  await h.clock.advance(10000);
  await h.DB.put('buses', { id: 'b9', regNo: 'RJ14 PA 0009' });
  await h.clock.advance(1000);                          // the 600 ms after a local write, and no more
  h.clock.stop();
  if (h.server.got.indexOf('buses|b9') < 0) throw new Error('a save on a hidden page was not sent within a second');
  if (h.Sync.info().pending !== 0) throw new Error('the save is still waiting: ' + h.Sync.info().pending);
});

test('P7 a hidden page whose push failed sends it again on the slow cadence, until it is gone', async () => {
  const h = load();
  await h.start();
  h.show(false);
  await h.clock.advance(10000);
  h.server.failPushes = 2;                              // the save's own push, and the next one
  await h.DB.put('buses', { id: 'b9', regNo: 'RJ14 PA 0009' });
  await h.clock.advance(1000);
  if (!h.server.pushes.length || h.Sync.info().pending !== 1) throw new Error('the first push did not fail as the case needs');
  await h.clock.advance(180000);
  h.clock.stop();
  if (h.server.got.indexOf('buses|b9') < 0) throw new Error('a change owed by a hidden page was not sent in three minutes');
  if (h.Sync.info().pending !== 0) throw new Error('the change is still waiting: ' + h.Sync.info().pending);
});

test('P8 a hidden page whose clock is set back an hour still asks on its next round, not an hour later', async () => {
  const h = load();
  await h.start();
  h.show(false);
  await h.clock.advance(10000);
  h.clock.setBack(3600000);                              // the PC's clock is put right: an hour back
  const t0 = h.clock.now();
  await h.clock.advance(70000);
  const n = since(h.server.pulls, t0);
  h.clock.stop();
  if (n < 1) throw new Error('a hidden page whose clock was set back an hour did not ask in the 70 s after');
});

const MUTANTS = [
  ['a hidden page asks every four seconds, as before',
   "    if (polled === true && pageHidden() && since >= 0 && since < POLL_HIDDEN_MS - POLL_MS / 2) return;   // THE POLL, above\n", '', /^P2/],
  ['a hidden page never asks at all',
   "if (polled === true && pageHidden() && since >= 0 && since < POLL_HIDDEN_MS - POLL_MS / 2) return;",
   "if (polled === true && pageHidden()) return;", /^P[27]/],
  ['a hidden page whose clock was set back waits for the clock to catch up',
   "pageHidden() && since >= 0 && since <", "pageHidden() && since <", /^P8/],
  ['nothing asks when the page is seen again',
   "document.addEventListener('visibilitychange', onShown);", "void onShown;", /^P3/],
  ['nothing asks when the window gets focus',
   "    window.addEventListener('focus', onFocus);\n", '', /^P4/],
  ['a save on a hidden page waits for the slow poll',
   "kickTimer = setTimeout(tick, 600); }", "kickTimer = setTimeout(poll, 600); }", /^P6/],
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
  const real = fs.readFileSync(SYNC_FILE, 'utf8');
  for (const [what, from, to, which] of MUTANTS) {
    if (real.indexOf(from) < 0) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in v2/sync.js, so it proves nothing'); continue; }
    PATCHED = real.replace(from, to);
    const red = await run(which);
    PATCHED = null;
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
