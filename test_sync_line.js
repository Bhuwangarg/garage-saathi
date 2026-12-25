/* Garage Saathi v2 -- the sync on a line that is slow, or that stops: does what waits get through?
 * Run: node test_sync_line.js     Exits non-zero on any failure.
 *
 * MEASURED (22 Dec 2026, real Chrome, the line held to 6 KB a second): sixty saves of 1.5 KB, none of them on the server
 * after 100 s. v2/sync.js gave every push fifteen seconds, whatever was in it, and sent the same ones again whole, so
 * a backlog the line could not carry in fifteen seconds never went at all.
 *
 * The real v2/db.js and v2/sync.js against an in-memory IndexedDB, a fake clock (test_v2_poll_hidden.js's) and a server
 * at the end of a line of its own: every byte takes its time, an answer comes piece by piece, and a request can hang.
 * All times here are that clock's. test_sync_line_server.js asks the real server what it makes of the same pushes.
 *
 *   L1   sixty saves of 1.5 KB on a line of 6 KB a second are all there in 100 s;
 *   L2   on 1 KB a second, and on 300 bytes, they all get there too, only later;
 *   L3   one record too big for the line in fifteen seconds gets there: a megabyte at 6 KB a second;
 *   L4   a small one gets there on a line that needs longer than fifteen seconds for it;
 *   L5   a server that never answers is given up on: a small save in fifteen seconds, then a minute at the most, a
 *        megabyte in ten minutes; and everything goes once it answers;
 *   L6   what is cut into smaller pushes arrives in the order it was saved;
 *   L7   but a part's count and the stock lines that explain it always go in one push, whatever stands between them;
 *   L8   a good line still takes 250 records in one push, and is back to that soon after a push that hung;
 *   L9   a push still out for one person does not hold up the next one to sign in on the device, and nor does a page;
 *   L10  an answer that stops after its first bytes is given up on after 25 seconds, and the sync goes on: a push's, one
 *        record's of a batch the server turned down whole, a page's; and so are the names of the sign-in screen, the
 *        sign-in, and every call that makes or changes a login;
 *   L11  a page that keeps coming is let finish, however long it takes, and arrives letter for letter; and the minutes it
 *        was on its way are not taken for the phone's clock being fast, which would stamp the next saves that much early;
 *   L12  the signal is back: what was saved goes in seconds, also when a request from before is still out;
 *   L13  a push that fails does not keep out what is new: the page is asked for in the same round, and the wait after a
 *        failure stays; not with no network, a session that has ended or a server that asked for a pause.
 *
 * L10 and L11, measured the same day: with the first bytes of a push's answer come and no more, one push in 70 s and
 * nothing in or out, because the limit came off with the headers; and a page had 25 seconds for the whole of it.
 * The mutants at the end break the change one way each, and a check must go red for each.
 *
 * SYNCLINE_ROOT: another tree's v2/, to see what it does. SYNCLINE_ONLY: a pattern, the checks to run. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(process.env.SYNCLINE_ROOT || __dirname);
const DB_SRC = fs.readFileSync(path.join(ROOT, 'v2', 'db.js'), 'utf8');
const SYNC_SRC = fs.readFileSync(path.join(ROOT, 'v2', 'sync.js'), 'utf8');
const PULLAPPLY = require(path.join(ROOT, 'v2', 'pullapply.js'));
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const turn = () => new Promise((r) => setImmediate(r));

/* Every step the database, or a timer for "now", has made. Nothing else moves on its own between two of the clock's
 * timers, so when a few turns of the real loop bring no more steps, the page has done all it can until time passes. */
let steps = 0;
const settle = async () => { for (let still = 0, last = -1; still < 6;) { await turn(); if (steps === last) still++; else { still = 0; last = steps; } } };
const now0 = (fn) => setImmediate(() => { steps++; fn(); });

function newIDB() {
  const dbs = {};
  function transaction(stores) {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    let pending = 0, settled = false;
    const sched = () => now0(() => { if (pending || settled) return; settled = true; if (t.oncomplete) t.oncomplete(); });
    const request = (fn) => {
      const r = { onsuccess: null, onerror: null, result: undefined, error: null };
      pending++;
      now0(() => {
        pending--;
        try { r.result = fn(); } catch (e) { r.error = e; if (r.onerror) r.onerror(); sched(); return; }
        if (r.onsuccess) r.onsuccess();
        sched();
      });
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
  return {
    open(name, v) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      now0(() => {
        const d = dbs[name] || (dbs[name] = { version: 0, stores: {} });
        const db = req.result = {
          objectStoreNames: { contains: (n) => !!d.stores[n] },
          createObjectStore: (n, o) => { d.stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
          transaction: () => transaction(d.stores), close() {}, onversionchange: null,
        };
        if (v > d.version) { d.version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } }); }
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };
}

/* The clock everything runs on: a timer waits for advance(), one for "now" runs on the real loop. */
function fakeClock(start) {
  let now = start, seq = 0;
  const due = new Map();
  const kit = {
    now: () => now,
    setTimeout: (fn, ms) => { if (!(ms > 0)) return now0(fn); const id = ++seq; due.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id) => { if (typeof id === 'number') due.delete(id); else if (id) clearImmediate(id); },
    setInterval: (fn, ms) => { const id = ++seq; due.set(id, { at: now + ms, fn, every: ms }); return id; },
    async advance(ms, done) {
      const end = now + ms;
      for (;;) {
        if (done && done()) return true;
        let next = null;
        due.forEach((t, id) => { if (t.at <= end && (!next || t.at < next.t.at)) next = { id, t }; });
        if (!next) break;
        now = Math.max(now, next.t.at);
        if (next.t.every) next.t.at += next.t.every; else due.delete(next.id);
        next.t.fn();
        await settle();
      }
      now = end;
      await settle();
      return !!(done && done());
    },
    stop: () => due.clear(),
  };
  return kit;
}

let PATCHED = null;
/* A device of the crew manager's, signed in, its line `up` and `down` bytes a millisecond with `lag` ms each way. */
function load(net) {
  const clock = fakeClock(Date.UTC(2026, 11, 22, 9, 0, 0));
  const kept = { v2OwnState: JSON.stringify({ settled: true }), v2Token: 'u-cm.sig', v2ClockOffset: '0',
    v2LastRev: '10', v2Outbox: '[]', v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1' };
  const line = Object.assign({ up: Infinity, down: Infinity, lag: 50, off: false, how: () => '' }, net || {});
  /* What the server saw: `asked`, every request there was and how long it was held; `pushes`, those it has whole;
   * `has`, the records it took. */
  const server = { asked: [], pushes: [], has: new Map(), first: [], page: () => ({ records: [], maxRev: 10, more: false, tableMax: 10 }) };
  function serve(where, url, body) {
    if (where === 'push') {
      const recs = JSON.parse(body).records;
      server.pushes.push({ at: clock.now(), keys: recs.map((r) => r.store + '|' + r.id), recs });
      if (server.no && server.no(recs)) return [400, { error: 'the request could not be read' }];
      if (server.fails) return [server.fails, { error: 'it failed' }];
      recs.forEach((r) => { const k = r.store + '|' + r.id; if (!server.has.has(k)) server.first.push(k); server.has.set(k, r); });
      return [200, { ok: true, applied: recs.length, rejected: 0, refused: [], maxRev: 11 }];
    }
    if (where === 'pull') return [200, server.page(url)];
    if (where === 'login') { const id = JSON.parse(body).userId; return [200, { token: id + '.1.sig', user: { id, name: 'Somebody', role: 'crewmanager' } }]; }
    return [200, {}];
  }
  function fetchIt(url, opts) {
    const where = String(url).split('?')[0].split('/').pop(), body = (opts && opts.body) || '', signal = opts && opts.signal;
    const ask = { where, at: clock.now(), bytes: body.length, held: null };
    server.asked.push(ask);
    const ended = () => { if (ask.held === null) ask.held = clock.now() - ask.at; };
    return new Promise((resolve, reject) => {
      const timers = [];
      let over = false, fail = reject;
      const later = (ms, fn) => timers.push(clock.setTimeout(() => { if (!over) fn(); }, Math.max(1, ms)));
      const giveUp = () => {
        over = true; ended(); timers.forEach(clock.clearTimeout);
        fail(Object.assign(new Error('signal is aborted without reason'), { name: 'AbortError' }));
      };
      if (signal) { if (signal.aborted) { giveUp(); return; } signal.addEventListener('abort', giveUp); }
      if (line.off) { later(1, () => { ended(); reject(new TypeError('Failed to fetch')); }); return; }
      const how = line.how(where, server.asked.filter((a) => a.where === where).length) || '';
      if (how === 'hang') return;                                // the server never hears of it, and nobody says so
      later(line.lag + body.length / line.up, () => {
        const [status, said] = serve(where, String(url), body);
        if (how === 'mute') return;                              // it did as it was asked, and its answer never comes
        const bytes = Buffer.from(JSON.stringify(said));
        let given = 0;
        /* The next piece of the answer, when the line has brought it: 5,000 bytes, so a letter of Hindi is cut in two. */
        const read = () => new Promise((ok, no) => {
          fail = no;
          if (over) { giveUp(); return; }
          if (given >= bytes.length) { over = true; ended(); ok({ done: true, value: undefined }); return; }
          if (how === 'half' && given) return;                   // it stopped after its first piece
          const n = how === 'half' ? Math.min(20, bytes.length - 1) : Math.min(5000, bytes.length - given);
          later(n / line.down, () => { const value = new Uint8Array(bytes.subarray(given, given + n)); given += n; ok({ done: false, value }); });
        });
        const whole = async () => { const got = []; for (;;) { const p = await read(); if (p.done) return JSON.parse(Buffer.concat(got.map((x) => Buffer.from(x))).toString('utf8')); got.push(p.value); } };
        const answer = { ok: status >= 200 && status < 300, status, headers: { get: () => null }, body: { getReader: () => ({ read }) }, json: whole, clone: () => answer };
        later(line.lag, () => resolve(answer));
      });
    });
  }
  const on = {};
  const SandboxDate = class extends Date {
    constructor(...a) { if (a.length) super(...a); else super(clock.now()); }
    static now() { return clock.now(); }
  };
  /* No luck in it: a wait after a failure is one fifth shorter or longer by Math.random (backoffMs), and with it moved
   * the moment at which the case of L12 began. One time in some it began where its mutant is no slower, and none went red
   * (GitHub, 25 Dec 2026; with the middle each time it is, and with every other part tried from 0 to 0.999). */
  const calm = Object.create(Math, { random: { value: () => 0.5 } });
  const w = {
    console: { log() {}, info() {}, warn() {}, error() {} }, JSON, Math: calm, Date: SandboxDate, Promise, Set, Map, Object, Array, Number, String, Error,
    indexedDB: newIDB(), AbortController, TextDecoder, Uint8Array,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearTimeout,
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    localStorage: { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); }, removeItem: (k) => { delete kept[k]; } },
    PullApply: PULLAPPLY,
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener: (type, fn) => { (on[type] = on[type] || []).push(fn); }, removeEventListener() {},
    fetch: fetchIt,
  };
  w.window = w; w.self = w;
  const ctx = vm.createContext(w);
  vm.runInContext(DB_SRC, ctx, { filename: 'v2/db.js' });
  vm.runInContext(PATCHED || SYNC_SRC, ctx, { filename: 'v2/sync.js' });
  const h = {
    clock, line, server, DB: vm.runInContext('DB', ctx), Sync: vm.runInContext('Sync', ctx), said: [],
    cursor: () => Number(kept.v2LastRev),
    async save(rec) { const p = h.DB.put('buses', rec); await settle(); await p; },
    owed: () => h.Sync.info().pending,
    /* Signed in with no signal, `records` saved one after another, and the line back: what a phone does in the yard. */
    async backlog(records) {
      line.off = true;
      await h.Sync.settleCopies([]);
      h.Sync.start({ onStatus: (x) => h.said.push(x) });
      await settle();
      for (const r of records) { h.Sync.setActor('u-cm'); const p = h.DB.put(r.store, clone(r.data)); await settle(); await p; }
      if (h.owed() !== records.length) throw new Error('the case did not start: ' + h.owed() + ' waiting of ' + records.length);
      line.off = false;
      server.asked.length = 0;
      h.t0 = clock.now();
      (on.online || []).forEach((fn) => fn({ type: 'online' }));
      await settle();
    },
    // The phone has a signal again, and says so to the page.
    async signal() { h.t0 = clock.now(); (on.online || []).forEach((fn) => fn({ type: 'online' })); await settle(); },
    // Until nothing waits any more, or `ms` have gone by. Answers the seconds it took, or null.
    async gone(ms) { return (await clock.advance(ms, () => !h.owed())) ? (clock.now() - h.t0) / 1000 : null; },
  };
  return h;
}

const text = (n) => 'x'.repeat(n);
const saves = (n, size, store) => Array.from({ length: n }, (_, i) => ({ store: store || 'buses',
  data: { id: 'r' + String(i + 1).padStart(3, '0'), note: text(size) } }));
const pushesOf = (h) => h.server.asked.filter((a) => a.where === 'push');
const said = [];                                                     // what was measured, for the reader
const say = (s) => { if (!PATCHED) said.push(s); };

const TESTS = [];
const test = (name, fn) => TESTS.push({ name, fn });

test('L1 sixty saves of 1.5 KB on a line of 6 KB a second are all on the server in 100 s', async () => {
  const h = load({ up: 6, down: 6, lag: 300 });
  await h.backlog(saves(60, 1430));
  const s = await h.gone(100000);
  h.clock.stop();
  if (s === null) throw new Error(h.server.has.size + ' of 60 were there after 100 s, in ' + pushesOf(h).length + ' pushes');
  if (h.server.has.size !== 60) throw new Error('nothing waits, and the server has ' + h.server.has.size + ' of 60');
  say('60 saves of 1.5 KB at 6 KB/s: ' + s.toFixed(0) + ' s, ' + pushesOf(h).length + ' pushes');
});

test('L2 on 1 KB a second, and on 300 bytes a second, they all get there', async () => {
  for (const [up, minutes] of [[1, 6], [0.3, 20]]) {
    const h = load({ up, down: up, lag: 700 });
    await h.backlog(saves(60, 1430));
    const s = await h.gone(minutes * 60000);
    h.clock.stop();
    if (s === null) throw new Error(h.server.has.size + ' of 60 were there after ' + minutes + ' minutes at ' + up * 1000 + ' bytes a second');
    say('the same at ' + up * 1000 + ' bytes/s: ' + s.toFixed(0) + ' s, ' + pushesOf(h).length + ' pushes');
  }
});

test('L3 a record of a megabyte gets there at 6 KB a second', async () => {
  const h = load({ up: 6, down: 6, lag: 300 });
  await h.backlog([{ store: 'purchases', data: { id: 'pu1', vendorName: 'A vendor', billPhoto: 'data:image/jpeg;base64,' + text(1000000) } }]);
  const s = await h.gone(600000);
  h.clock.stop();
  if (s === null) throw new Error('it was not there after ten minutes: tries of ' + pushesOf(h).map((a) => Math.round(a.held / 1000) + ' s').join(', '));
  say('one record of 1 MB at 6 KB/s: ' + s.toFixed(0) + ' s, tries of ' + pushesOf(h).map((a) => Math.round(a.held / 1000) + ' s').join(', '));
});

test('L4 a save of 3 KB gets there on a line that needs half a minute for it', async () => {
  const h = load({ up: 0.1, down: 1, lag: 700 });
  await h.backlog(saves(1, 2900));
  const s = await h.gone(180000);
  h.clock.stop();
  if (s === null) throw new Error('it was not there after three minutes: tries of ' + pushesOf(h).map((a) => Math.round(a.held / 1000) + ' s').join(', '));
});

test('L5 a server that never answers is given up on, a small save in 15 s and then a minute, a megabyte in ten; and all goes once it answers', async () => {
  for (const [what, records, first, most] of [
    ['five small saves', saves(5, 1000), 15000, 61000],
    ['a megabyte', [{ store: 'purchases', data: { id: 'pu1', billPhoto: 'data:image/jpeg;base64,' + text(1000000) } }], 15000, 600000]]) {
    const h = load({ how: (where) => (where === 'push' ? 'hang' : '') });
    await h.backlog(records);
    await h.clock.advance(5400000);                                  // an hour and a half of it
    const held = pushesOf(h).filter((a) => a.held !== null).map((a) => a.held);
    if (held.length < 5) throw new Error(what + ': ' + held.length + ' tries ended in ninety minutes: a push is waited for without end');
    if (held[0] > first + 1) throw new Error(what + ': the first try was waited for ' + held[0] / 1000 + ' s');
    if (Math.max(...held) > most) throw new Error(what + ': a try was waited for ' + Math.max(...held) / 1000 + ' s');
    h.line.how = () => '';
    const s = await h.clock.advance(1500000, () => !h.owed());
    h.clock.stop();
    if (!s) throw new Error(what + ': the server answers again, and ' + h.owed() + ' still wait');
    say('a server that never answers, ' + what + ': tries of ' + held.slice(0, 6).map((x) => Math.round(x / 1000) + ' s').join(', ') + (held.length > 6 ? ' ...' : ''));
  }
});

/* An incident before the claim made on it, a pass before the card that closes on it, the way the app saves them. */
const MIXED = ['drivers', 'incidents', 'claims', 'gatepasses', 'jobcards', 'buses', 'attendance', 'vendors'];
test('L6 what a slow line cuts into smaller pushes arrives in the order it was saved', async () => {
  const h = load({ up: 2, down: 2, lag: 300 });
  const list = Array.from({ length: 48 }, (_, i) => ({ store: MIXED[i % MIXED.length],
    data: { id: 'm' + String(i + 1).padStart(2, '0'), note: text(300 + (i * 397) % 2400) } }));
  await h.backlog(list);
  const s = await h.gone(300000);
  h.clock.stop();
  if (s === null) throw new Error(h.server.has.size + ' of 48 were there after five minutes');
  const answered = h.server.pushes.length;
  if (answered < 4) throw new Error('the case cut nothing: ' + answered + ' pushes');
  const want = list.map((r) => r.store + '|' + r.data.id).join(' '), got = h.server.first.join(' ');
  if (want !== got) throw new Error('they came in another order: ' + got.slice(0, 300));
});

/* Three issues of each of twenty-four parts from the counter, offline, and a card touched now and then: an issue writes
 * the part's new count and its stock line. The server calls a changed count explained only by the stock lines stored in
 * the same push (sync_server.py _log_stock_moves), and shows the owner the others as stock nobody accounts for. */
test('L7 a part\'s count and the stock lines waiting with it are never in two pushes', async () => {
  const h = load({ up: 0.5, down: 0.5, lag: 300 });
  const list = [], linesOf = {};
  for (let round = 0; round < 3; round++) {
    for (let i = 1; i <= 24; i++) {
      const p = 'p' + i, id = 'l' + round + '-' + i;
      if (!round) list.push({ store: 'parts', data: { id: p, name: 'A part', qty: 97, note: text(200) } });
      list.push({ store: 'ledger', data: { id, partId: p, type: 'out', qty: 1, note: text(500) } });
      (linesOf[p] = linesOf[p] || []).push('ledger|' + id);
      if (i % 6 === 0) list.push({ store: 'jobcards', data: { id: 'j' + round + i, note: text(700) } });
    }
  }
  await h.backlog(list);
  const s = await h.gone(600000);
  h.clock.stop();
  if (s === null) throw new Error(h.owed() + ' of ' + list.length + ' still waited after ten minutes');
  if (h.server.pushes.length < 5) throw new Error('the case cut nothing: ' + h.server.pushes.length + ' pushes');
  const apart = [];
  h.server.pushes.forEach((p, i) => p.keys.forEach((k) => {
    if (k.indexOf('parts|') !== 0) return;
    const lines = linesOf[k.slice(6)], missing = lines.filter((l) => p.keys.indexOf(l) < 0);
    if (missing.length) apart.push(k + ' went in push ' + (i + 1) + ' without ' + missing.length + ' of its ' + lines.length + ' stock lines');
  }));
  if (apart.length) throw new Error(apart.slice(0, 3).join('; ') + ' (' + apart.length + ' of 24 parts)');
  const cards = (keys) => keys.filter((k) => k.indexOf('jobcards|') === 0).join(' ');
  if (cards(h.server.first) !== cards(list.map((r) => r.store + '|' + r.data.id))) throw new Error('the cards came as ' + cards(h.server.first));
});

test('L8 a good line takes 250 records in one push, and is soon back to that after one that hung', async () => {
  const h = load({ up: 500, down: 500, lag: 40 });
  await h.backlog(saves(250, 1430));
  const s = await h.gone(30000);
  h.clock.stop();
  if (s === null || pushesOf(h).length !== 1) throw new Error('250 records took ' + pushesOf(h).length + ' pushes, and ' + s + ' s');
  const g = load({ up: 500, down: 500, lag: 40, how: (where, n) => (where === 'push' && n === 1 ? 'hang' : '') });
  await g.backlog(saves(250, 1430));
  const back = await g.gone(60000);
  g.clock.stop();
  if (back === null || pushesOf(g).length > 4) throw new Error('after one push that hung, 250 records took ' + pushesOf(g).length + ' pushes, and ' + back + ' s');
  say('250 records on a good line: 1 push; when the first one hangs: ' + pushesOf(g).length + ' pushes, ' + back.toFixed(0) + ' s');
});

test('L9 a push or a page still out for the person before does not hold up the next one to sign in', async () => {
  for (const [where, tries] of [['push', 2], ['pull', 1]]) {
    // the push given up on once, and out again for a minute; the page on its way, at 60 bytes a second
    const h = load({ how: (w, n) => (w === 'push' && where === 'push' && n <= 2 ? 'hang' : '') });
    if (where === 'pull') { h.line.down = 0.06; h.server.page = () => ({ records: [], maxRev: 10, more: false, tableMax: 10, flags: [text(20000)] }); }
    await h.backlog(where === 'push' ? [{ store: 'purchases', data: { id: 'pu1', billPhoto: 'data:image/jpeg;base64,' + text(1000000) } }] : saves(1, 100));
    const asked = () => h.server.asked.filter((a) => a.where === where);
    await h.clock.advance(60000, () => asked().length === tries);
    await h.clock.advance(10000);
    if (asked().length !== tries || asked()[tries - 1].held !== null) throw new Error('the case did not start: ' + JSON.stringify(asked()));
    h.Sync.logout();
    h.line.down = Infinity; h.said.length = 0;
    const signIn = h.Sync.login('u-two', 'not a real one', { timeoutMs: 20000 });
    await h.clock.advance(1000);
    if (!((await signIn) || {}).user) throw new Error('the next person was not signed in: ' + JSON.stringify(await signIn));
    h.Sync.setActor('u-two');
    const t0 = h.clock.now();
    await h.save({ id: 'n1', note: 'theirs' });
    const gone = await h.clock.advance(300000, () => h.server.has.has('buses|n1'));
    h.clock.stop();
    if (!gone || h.clock.now() - t0 > 5000) throw new Error('a ' + where + ' was out, and what they saved ' + (gone ? 'took ' + (h.clock.now() - t0) / 1000 + ' s' : 'was not there after five minutes'));
    if (h.said.indexOf('offline') >= 0) throw new Error('a ' + where + ' was called off, and the next one was told that there is no signal: ' + h.said.join(', '));
    if (h.server.has.has('purchases|pu1')) throw new Error('the bill of the person before went under the next one\'s name');
  }
});

test('L10 an answer that stops after its first bytes is given up on after 25 seconds, and the sync goes on', async () => {
  for (const [what, where, nth, no] of [
    ['a push', 'push', 1], ['one record of a batch turned down whole', 'push', 2, (recs) => recs.length > 1], ['a page', 'pull', 1]]) {
    const h = load({ how: (w, n) => (w === where && n === nth ? 'half' : '') });
    h.server.no = no;
    await h.backlog(saves(3, 500));
    await h.clock.advance(5000);
    await h.save({ id: 'late', note: 'saved while the answer stood still' });
    const s = await h.gone(60000), half = h.server.asked.filter((a) => a.where === where)[nth - 1];
    h.clock.stop();
    if (s === null || !h.server.has.has('buses|late')) throw new Error('the answer to ' + what + ' stopped, and ' + h.owed() + ' still waited after a minute');
    if (!(half.held <= 25200)) throw new Error('the answer to ' + what + ' was waited for ' + half.held / 1000 + ' s');
  }
  for (const how of ['half', 'hang']) {
    const h = load({ how: (w) => (w === 'pull' || w === 'push' ? '' : how) });
    for (const [what, call] of [['the names of the sign-in screen', () => h.Sync.roster()], ['a sign-in', () => h.Sync.login('u-two', 'not a real one', { timeoutMs: 20000 }).then((r) => { if (r && r.offline) throw new Error('offline'); })],
      ['a new login', () => h.Sync.addStaff({ name: 'Somebody', role: 'driver' })], ['a new PIN', () => h.Sync.setPin('u-two', 'not a real one')], ['a new name', () => h.Sync.renameStaff('u-two', 'Somebody')],
      ['a login taken off', () => h.Sync.deleteStaff('u-two')], ['the logins of a bus', () => h.Sync.registerRoster([])]]) {
      let end = '';
      call().then(() => { end = 'answered'; }, () => { end = 'given up'; });
      await h.clock.advance(26000);
      if (end !== 'given up') throw new Error(what + ' (' + how + '): ' + (end || 'still waiting') + ' after 26 s');
    }
    h.clock.stop();
  }
});

test('L11 a page that keeps coming is let finish, however long it takes, and arrives letter for letter', async () => {
  const h = load({ up: 6, down: 6, lag: 300 }), note = 'क्लच प्लेट घिस गई '.repeat(12);
  const rows = Array.from({ length: 1000 }, (_, i) => ({ store: 'buses', id: 'h' + i, rev: 11 + i, updatedAt: 5, data: { id: 'h' + i, note, updatedAt: 5 } }));
  h.server.page = (url) => Object.assign({ maxRev: 1010, more: false, tableMax: 1010, serverTime: h.clock.now() }, { records: /since=10&/.test(url) ? rows : [] });
  await h.backlog(saves(1, 100));
  const there = await h.clock.advance(300000, () => h.cursor() === 1010), s = (h.clock.now() - h.t0) / 1000;
  await h.save({ id: 'next' });
  h.clock.stop();
  if (!there) throw new Error('a page of ' + Math.round(Buffer.byteLength(JSON.stringify(rows)) / 1000) + ' KB was not in after five minutes at 6 KB a second');
  let got = null; h.DB.all('buses').then((r) => { got = r; }); await settle();
  const right = got.filter((r) => r.id[0] === 'h' && r.note === note).length;
  if (right !== 1000) throw new Error(right + ' of its 1,000 records arrived as they were sent');
  const late = h.clock.now() - got.find((r) => r.id === 'next').updatedAt;
  if (Math.abs(late) > 1000) throw new Error('what was saved after it is stamped ' + Math.round(late / 1000) + ' s early');
  say('a page of ' + Math.round(Buffer.byteLength(JSON.stringify(rows)) / 1000) + ' KB at 6 KB/s: ' + s.toFixed(0) + ' s');
});

test('L12 the signal is back after an hour without it: what was saved goes in seconds, also when a request of before is still out, and when the first one fails', async () => {
  const OUT = 'a request of before is still out', FLAPS = OUT + ' and the signal comes and goes';
  for (const [what, most] of [['nothing is out', 2], [OUT, 6], [FLAPS, 6], ['the first one fails', 9]]) {
    const h = load({ how: () => 'hang' });
    await h.backlog(saves(1, 500));
    await h.clock.advance(3600000);
    const out = () => h.server.asked.some((a) => a.held === null);
    if (!(await h.clock.advance(900000, () => out() === (what.indexOf(OUT) === 0)))) throw new Error(what + ': the case did not start');
    h.line.how = () => '';
    h.line.off = what === 'the first one fails';
    await h.signal();
    if (h.line.off) { await h.clock.advance(1000); h.line.off = false; }
    const back = h.t0;
    for (let i = 0; what === FLAPS && i < 30 && !(await h.clock.advance(1000, () => !h.owed())); i++) await h.signal();
    h.t0 = back;
    const s = await h.gone(1200000);
    h.clock.stop();
    if (s === null || s > most) throw new Error(what + ': ' + (s === null ? 'still waiting after twenty minutes' : 'it went after ' + s.toFixed(0) + ' s'));
    say('the signal is back, and ' + what + ': ' + s.toFixed(1) + ' s');
  }
});

test('L13 what the server fails on, or the line does not carry, keeps nothing new out', async () => {
  const NEWS = { store: 'vendors', id: 'v-new', rev: 12, updatedAt: 5, data: { id: 'v-new', name: 'New', updatedAt: 5 } };
  for (const [what, how, fails, heard] of [['the server fails on it', '', 500, true], ['its answer never comes', 'hang', 0, true], ['its answer stops half way', 'half', 0, true],
    ['the session has ended', '', 401, false], ['the server asks for a pause', '', 429, false], ['there is no network', 'off', 0, false]]) {
    const h = load();
    await h.backlog(saves(1, 500));
    const all = () => h.server.asked.every((a) => a.held !== null);
    if (!(await h.clock.advance(60000, () => !h.owed() && all() && h.server.asked[h.server.asked.length - 1].where === 'pull'))) throw new Error(what + ': the case did not start');
    await h.clock.advance(50);                                         // that round is over, and the next is seconds away
    h.line.how = (where) => (where === 'push' && how !== 'off' ? how : '');
    h.server.fails = fails;
    h.server.page = () => ({ records: [NEWS], maxRev: 12, more: false, tableMax: 12 });
    h.line.off = how === 'off';
    h.server.asked.length = 0;
    await h.save({ id: 'r900', note: 'x' });                           // goes after a moment, in a round of its own
    await h.clock.advance(30000, () => h.server.asked.length > 0 && all());
    await h.clock.advance(100, () => h.server.asked.length > 1);
    await h.clock.advance(5000, all);
    const order = h.server.asked.map((a) => a.where).join(' ');
    if (heard && !(order === 'push pull' && await h.DB._rawGet('vendors', 'v-new') && h.cursor() === 12)) throw new Error(what + ': the phone heard nothing new (' + order + ')');
    if (heard && !h.owed()) throw new Error(what + ': and what did not go is off the list');
    if (!heard && order !== 'push') throw new Error(what + ': a page was asked for all the same (' + order + ')');
    if (heard) {                                                       // the failure is told, and its wait grows as before
      const n = pushesOf(h).length;
      await h.clock.advance(600000);
      const more = pushesOf(h).length - n;
      if (more > 12) throw new Error(what + ': ' + more + ' more tries in ten minutes: the wait after a failure is gone');
      if (h.said.indexOf(fails ? 'error' : 'offline') < 0) throw new Error(what + ': the failure was not told: ' + [...new Set(h.said)].join(', '));
    }
    h.clock.stop();
  }
});

const MUTANTS = [
  ['a push given up on is sent again whole',
   "      if (bound.signal && bound.signal.aborted) pushRoom = Math.min(pushRoom, size) / 4;\n", '', /^L[12]/],
  ['a record too big for the line has no longer than the others',
   "PUSH_TIMEOUT_MS * Math.max(1, size / pushRoom)", "PUSH_TIMEOUT_MS", /^L[34]/],
  ['a server that never answers is waited for without end',
   "Math.min(PHOTO_STILL_MS + size / PHOTO_SLOWEST, PUSH_TIMEOUT_MS * Math.max(1, size / pushRoom))",
   "PUSH_TIMEOUT_MS * Math.max(1, size / pushRoom)", /^L5/],
  ['the batches never grow again',
   "      pushRoom = Math.min(PUSH_MAX_BYTES, Math.max(pushRoom, carries));\n", "      void carries;\n", /^L8/],
  ['a record that does not fit is passed over, and later ones go before it',
   "(recs.length && bytes + size > pushRoom)) full = true;", "(recs.length && bytes + size > pushRoom)) continue;", /^L6/],
  ['a full batch leaves the stock lines of its parts for the next one',
   "      if (full && !mayBelong(key)) continue;\n", "      if (full) break;\n", /^L7/],
  ['a full batch takes every stock line there is',
   "      if (full && !partsIn.has(part)) continue;\n", "      if (full && !part) continue;\n", /^L7/],
  ['a push stays out when somebody else signs in',
   "    if (wire && wire.stop) wire.stop();", "    void wire;", /^L9/],
  ['a push called off for somebody else is told as a line that failed',
   "      if (gen !== copyGen) throw staleCopy();  // called off\n      if (bound", "      if (bound", /^L9/],
  ['a page stays out when somebody else signs in',
   "const bound = wire = boundRequest(PULL_TIMEOUT_MS);", "const bound = boundRequest(PULL_TIMEOUT_MS);", /^L9/],
  ['a page called off for somebody else is told as a line that failed',
   "      if (gen !== copyGen) throw staleCopy();  // called off\n      throw e;", "      throw e;", /^L9/],
  ['the limit on a push comes off with the headers',
   "try { j = await readAnswer(res, bound); } catch (e) { cut = e; }", "bound.clear(); try { j = await res.json(); } catch (e) { cut = e; }", /^L10/],
  ['the names of the sign-in screen have no limit',
   "headers: { 'Accept': 'application/json' }, signal: bound.signal });", "headers: { 'Accept': 'application/json' } });", /^L10/],
  ['a page has 25 seconds in all',
   "      bound.again(PULL_TIMEOUT_MS);\n      text +=", "      text +=", /^L11/],
  ['a page of minutes puts the phone\'s clock back by as long as it was on its way',
   "Math.min(at - asked, 600000)", "Math.min(at - asked, PULL_TIMEOUT_MS)", /^L11/],
  ['a letter that comes in two pieces is read as two',
   "letters.decode(p.value, { stream: true })", "letters.decode(p.value)", /^L11/],
  ['a request of before counts as a failure of the line that is back',
   "if (failKind === 'offline' && begun !== lineUps) pullAfter = true;", "if (false) pullAfter = true;", /^L12/],
  ['a request of before is waited for to its end',
   "    if (wire && wire.soon) wire.soon(LINE_BACK_MS);\n", "", /^L12/],
  ['a signal that comes and goes puts off the end of a request of before',
   "if (!last) { again(wait); last = true; }", "again(wait);", /^L12/],
  ['a push that did not go ends the round',
   "catch (e) { if (!mayPull(e)) throw e; unsent = e; }", "catch (e) { throw e; }", /^L13/],
  ['a page is asked for whatever became of the push',
   "if (!mayPull(e)) throw e;", "", /^L13/],
  ['a push that did not go is not told',
   "        if (unsent) throw unsent;\n", "", /^L13/],
  ['the wait begins again where it had grown to',
   "    if (failKind === 'offline') failStreak = 0;\n", "", /^L12/],
];

async function run(filter) {
  let red = 0;
  for (const t of TESTS) {
    if (filter && !filter.test(t.name)) continue;
    try { await t.fn(); if (!PATCHED) console.log('  ok  ' + t.name); } catch (e) {
      red++;
      if (!PATCHED) console.log(' FAIL ' + t.name + '\n        ' + String((e && e.message) || e));
    }
  }
  return red;
}

(async () => {
  const t0 = Date.now();
  const only = process.env.SYNCLINE_ONLY ? new RegExp(process.env.SYNCLINE_ONLY) : null;
  let fails = await run(only);
  said.forEach((s) => console.log('        ' + s));
  for (const [what, from, to, which] of only ? [] : MUTANTS) {
    if (SYNC_SRC.split(from).length !== 2) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in v2/sync.js once, so it proves nothing'); continue; }
    PATCHED = SYNC_SRC.replace(from, () => to);
    const red = await run(which);
    PATCHED = null;
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log((fails ? '\n' + fails + ' FAILED' : '\nall ok') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
  process.exit(fails ? 1 : 0);
})();
