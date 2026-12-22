/* A gate check that has moved on since somebody decided it (contract 4.7, the amendment of 22 Dec 2026).
 * Run: node test_v2_gate_steps.js
 *
 * At the repo root, not in v2/, because scripts/run-tests.py discovers test_*.js at the root only.
 *
 * A go or a hold is about the check the office looked at, and what identifies that check is its sending: `sentAt`,
 * stamped by the server each time the person at the bus sends it. The bug (1c26720, and the live build before it): the
 * supervisor's phone holds the first sending, the AC failed. The owner holds the bus, the driver checks again, finds a
 * worn tyre and sends again. The supervisor approves on the old copy, with no signal. The server refuses that approval
 * -- and the pull then either put it back on top of the new sending, base and all, so the next push landed it on a
 * check nobody in the office had seen, or skipped the new sending because the approval was stamped later, and the
 * cursor passed it: the phone went on saying "approved" for a bus the server held as waiting, in nobody's Inbox.
 *
 * Every device here is the real v2/db.js, v2/pullapply.js and v2/sync.js in a page of its own, talking to a model
 * server that follows contract 4.7 and the amendment: the paired path, the gate check's guard, the pull's cursor. Each
 * story is run with the push first (a tick with a cursor) and with the pull first (a rewound cursor), with the decision
 * stamped before and after the second sending, and ends by comparing the device's row with the server's, field by
 * field. MUTANTS, at the end, breaks the rule one part at a time, and each part must turn a story red.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
function check(name, cond) { console.log((cond ? '  ok  ' : ' FAIL ') + name); if (!cond) fails++; }

const read = (f) => fs.readFileSync(path.join(__dirname, 'v2', f), 'utf8');
const REAL = { db: read('db.js'), pa: read('pullapply.js'), sync: read('sync.js') };
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// A value with its keys in order, absent the same as null: how the server compares two values, and this file two rows.
const canon = (v) => JSON.stringify(v === undefined ? null : v, (k, x) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return x;
  const o = {}; Object.keys(x).sort().forEach((n) => { o[n] = x[n]; }); return o;
});
const same = (a, b) => canon(a) === canon(b);
const settle = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

const KEY = 'gatechecks|g1';                                  // the one check of every story
// The words two people read: the server's on a push it refuses, and this build's on a pull (the screens match both).
const SENT_AGAIN = 'this check was sent again after you opened it: look at it again, then decide';
const MOVED_ON = 'this check changed after you decided: look at it again, then decide';
const NOT_WAITING = 'only a check waiting for the office can be approved or held';

/* ---- one clock for everybody ----------------------------------------------------------------------------------
 * Minutes from the start of the evening. Every device's clock is the server's here (clocks that differ have their own
 * tests, D3): what matters to a story is which of two things was stamped first. */
function world() {
  const w = { t: Date.UTC(2026, 11, 22, 12), at(min) { w.t = Math.max(w.t + 1, Date.UTC(2026, 11, 22, 12) + min * 60000); }, now: () => ++w.t };
  return w;
}

/* ---- the model server -----------------------------------------------------------------------------------------
 * Contract 4.7 with the amendment, for gate checks: sync_server.py push(), _keep_untouched and _guard_gatecheck, the
 * parts of them a gate check meets. `opts.sentAgain`: a decision or a sending that reached it once is taken again
 * quietly, for the answer that was lost. */
const PEOPLE = { 'd-ram': 'driver', 'u-sup': 'supervisor', 'u-own': 'owner' };
const META = ['updatedAt', '_by', '_byRole', '_org', '_createdBy', '_createdRole'];
const FIXED = ['busId', 'regNo', 'driverId', 'driverName', 'userId', 'startedAt', 'date', 'selfie'];
const ITEMS = ['ac', 'tyres', 'fuel'];                        // three of the ten: the rules read no more than their answers
const failedOf = (items) => ITEMS.filter((k) => items && items[k] && items[k].ok === false);
const outcome = (items) => (ITEMS.some((k) => !items || !items[k] || typeof items[k].ok !== 'boolean') ? 'incomplete' : failedOf(items).length ? 'fail' : 'pass');

function gateServer(w, opts) {
  const o = opts || {};
  const rows = {};
  let rev = 100;
  function guard(uid, old, data) {
    const role = PEOPLE[uid], office = role !== 'driver', was = old ? old.status : undefined;
    if (!office) {
      if (!same(data.decision, old && old.decision)) return 'only the office can approve or hold a bus';
      if (!old) { if (data.status !== 'open') return 'a gate check starts open'; data.userId = uid; return ''; }
      if (FIXED.some((k) => !same(data[k], old[k]))) return 'who did the check, when and the selfie cannot be changed';
      data.failedBefore = Array.from(new Set((old.failedBefore || []).concat(failedOf(old.items)))).sort();
      if (was !== 'open' && was !== 'held') return data.status !== was || !same(data.items, old.items) ? 'this check is already with the office or released' : '';
      if (data.status === 'open') return '';
      if (data.status === 'released') { if (outcome(data.items) !== 'pass') return 'a bus can only be released when every item passed'; data.releasedAt = w.now(); return ''; }
      if (data.status === 'awaiting') { if (outcome(data.items) !== 'fail') return 'only a check with a failed item goes to the office'; data.sentAt = w.now(); return ''; }
      return 'invalid gate check status';
    }
    if (was !== 'awaiting' || (data.status !== 'approved' && data.status !== 'held')) return NOT_WAITING;
    const may = ['status', 'decision', 'pastDecisions'].concat(META);
    if (Object.keys(old).some((k) => may.indexOf(k) < 0 && !same(data[k], old[k]))) return 'the office decides go or hold; it does not change the check';
    if (!data.decision || !String(data.decision.reason || '').trim()) return 'approving or holding a bus needs a reason';
    Object.assign(data.decision, { by: uid, byRole: role, at: w.now(), verdict: data.status === 'approved' ? 'go' : 'hold' });
    data.pastDecisions = (old.pastDecisions || []).concat(old.decision ? [clone(old.decision)] : []);
    return '';
  }
  // The same step sent again because its answer was lost: the stored check already carries it.
  function already(uid, old, data) {
    if (!o.sentAgain || !old) return false;
    if (PEOPLE[uid] === 'driver') return data.status === 'awaiting' && !!old.sentAt && old.userId === uid && same(data.items, old.items) && !same(data.sentAt, old.sentAt);
    const verdict = data.status === 'approved' ? 'go' : 'hold';
    return !!data.decision && [old.decision].concat(old.pastDecisions || []).some((d) => d && d.by === uid && d.verdict === verdict && d.reason === data.decision.reason && d.at >= (data.sentAt || 0));
  }
  function take(uid, rec) {
    const k = rec.store + '|' + rec.id, row = rows[k], old = row ? row.data : null;
    let at = rec.updatedAt > w.t + 300000 ? w.now() : rec.updatedAt;
    const data = Object.assign(clone(rec.data), { updatedAt: at, _by: uid, _byRole: PEOPLE[uid], _org: 'mahalaxmi' });
    data._createdBy = old ? old._createdBy : uid; data._createdRole = old ? old._createdRole : PEOPLE[uid];
    if (old && Object.keys(Object.assign({}, old, data)).every((f) => META.indexOf(f) >= 0 || same(old[f], data[f]))) return '';   // the same record again
    if (already(uid, old, data)) return '';
    const paired = !!old && Number.isInteger(rec.base) && rec.base >= 0 && Array.isArray(rec.touched) && rec.touched.every((f) => typeof f === 'string');
    const seen = data.sentAt, sent = JSON.stringify(data);
    if (paired) {
      Object.keys(Object.assign({}, old, data)).forEach((f) => {
        if (rec.touched.indexOf(f) >= 0 || META.indexOf(f) >= 0 || f === 'id') return;
        if (old[f] === undefined) delete data[f]; else data[f] = clone(old[f]);
      });
      if (old.status === 'awaiting' && (data.status === 'approved' || data.status === 'held') && PEOPLE[uid] !== 'driver' && old.userId !== uid && !same(seen, old.sentAt)) return SENT_AGAIN;
    }
    const why = guard(uid, old, data);
    if (why) return why;
    if (old) {
      data.items = Object.assign({}, old.items, data.items);                     // merged per item: absent is an old copy, not an un-tick
      Object.keys(old).forEach((f) => { if (!(f in data) && !(paired && rec.touched.indexOf(f) >= 0)) data[f] = clone(old[f]); });
    }
    // Corrected by a guard or the merge, or made on an old copy: a later stamp, so its author pulls it back.
    if ((paired && rec.base < row.updatedAt) || JSON.stringify(data) !== sent) at = Math.max(at + 1, w.now(), row ? row.updatedAt + 1 : 0);
    else if (paired && at <= row.updatedAt) at = row.updatedAt + 1;
    if (old && at <= row.updatedAt) return 'stale';
    rows[k] = { store: rec.store, id: rec.id, data: Object.assign(data, { updatedAt: at }), updatedAt: at, rev: ++rev };
    return '';
  }
  const s = {
    rows, pushes: [], next: null,
    row: () => clone(rows[KEY].data),
    revOf: () => rows[KEY].rev,
    push(uid, body) {
      const refused = [];
      body.records.forEach((rec) => {
        s.pushes.push(Object.assign({ from: uid }, clone(rec)));
        const why = s.next ? s.next(uid, rec) : take(uid, rec);
        if (!why) return;
        const row = rows[rec.store + '|' + rec.id];
        refused.push(Object.assign({ store: rec.store, id: rec.id, reason: why }, why === 'stale' ? { server: { data: clone(row.data), updatedAt: row.updatedAt, rev: row.rev } } : {}));
      });
      return { ok: true, applied: body.records.length - refused.length, rejected: refused.length, refused, maxRev: rev };
    },
    pull(url) {
      const q = new URL(url, 'http://localhost').searchParams;
      const only = q.get('store') ? q.get('store').split(',') : null, defer = q.get('defer') ? q.get('defer').split(',') : [];
      const records = Object.keys(rows).map((k) => rows[k]).filter((r) => r.rev > Number(q.get('since')) && (!only || only.indexOf(r.store) >= 0) && defer.indexOf(r.store) < 0)
        .sort((a, b) => a.rev - b.rev).map(clone);
      return { records, maxRev: rev, more: false, tableMax: rev, serverTime: w.now() };
    },
    /* Somebody on another phone, up to date: the stored check with `change` on it, sent as this build sends it. */
    act(uid, change) {
      const row = rows[KEY];
      const data = Object.assign(clone(row.data), clone(change));
      const why = take(uid, { store: 'gatechecks', id: row.id, data, updatedAt: w.now(), base: row.updatedAt, touched: Object.keys(change) });
      if (why) throw new Error('the story could not be told: ' + uid + ' ' + JSON.stringify(change).slice(0, 80) + ' -> ' + why);
    },
  };
  return s;
}

/* ---- an IndexedDB in memory: requests answer on a later turn, and transactions run one after another ---------- */
function newIDB() {
  const stores = {}, queue = [];
  let running = null, version = 0;
  function txObj() {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null }, waiting = [];
    let pending = 0, settled = false, started = false;
    const sched = () => setTimeout(() => {
      if (pending || settled || !started) return;
      settled = true;
      if (t.oncomplete) t.oncomplete();
      running = null;
      const next = queue.shift(); if (next) next();
    }, 0);
    const request = (fn) => {
      const r = { onsuccess: null, onerror: null, result: undefined, error: null };
      pending++;
      const run = () => setTimeout(() => { pending--; r.result = fn(); if (r.onsuccess) r.onsuccess(); sched(); }, 0);
      if (started) run(); else waiting.push(run);
      return r;
    };
    const begin = () => { running = t; started = true; waiting.splice(0).forEach((run) => run()); sched(); };
    if (running) queue.push(begin); else begin();
    t.objectStore = (n) => {
      const s = stores[n];
      return { transaction: t,
        get: (k) => request(() => clone(s.rows.get(String(k)))), getAll: () => request(() => [...s.rows.values()].map(clone)),
        put: (o) => request(() => { s.rows.set(String(o[s.keyPath]), clone(o)); }), delete: (k) => request(() => { s.rows.delete(String(k)); }),
        clear: () => request(() => { s.rows.clear(); }) };
    };
    return t;
  }
  const db = { objectStoreNames: { contains: (n) => !!stores[n] }, createObjectStore: (n, o) => { stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
    transaction: () => txObj(), close() {}, onversionchange: null };
  return { stores, idb: { open(name, v) {
    const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
    setTimeout(() => { req.result = db; if (v > version) { version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } }); } if (req.onsuccess) req.onsuccess(); }, 0);
    return req;
  } } };
}

/* ---- a device: the three real files, one person signed in ------------------------------------------------------
 * Nothing runs by itself: no poll and no kick (a timer of 400 ms or more never fires), so a story decides when each
 * tick happens. `online` false: no request leaves. `loseAnswer`: the server gets the push and its answer is lost.
 * `was`: the page of the same device that was closed before this one opened, whose database and storage it reads. */
async function device(w, server, uid, src, was) {
  const idb = was ? was.idb : newIDB();
  const store = was ? was.store : { v2OwnState: JSON.stringify({ settled: true }), v2Token: uid + '.sig', v2SyncActor: uid, v2ClockOffset: '0', v2Outbox: '[]',
    v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1' };
  const d = { uid, server, idb, online: true, loseAnswer: false, told: [], applied: 0, onPull: null, store };
  const res = (body) => ({ ok: true, status: 200, json: async () => body, clone: () => ({ json: async () => body }), headers: { get: () => null } });
  const sandbox = {
    console, JSON, Math, Promise, Set, Map, Object, Array, Number, String, Error, URL, AbortController,
    Date: class extends Date { static now() { return w.now(); } },
    indexedDB: idb.idb,
    setTimeout: (fn, ms) => (ms >= 400 ? 0 : setTimeout(fn, ms)), clearTimeout: (id) => clearTimeout(id),
    setInterval: () => 0, clearInterval: () => {},
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    async fetch(url, opts) {
      if (!d.online) throw new TypeError('Failed to fetch');
      if (String(url).indexOf('/push') >= 0) {
        const a = server.push(uid, JSON.parse(opts.body));
        if (d.loseAnswer) throw new TypeError('Failed to fetch');
        return res(clone(a));
      }
      if (String(url).indexOf('/pull') >= 0) { if (d.onPull) { const f = d.onPull; d.onPull = null; await f(); } return res(server.pull(String(url))); }
      return res({});
    },
  };
  sandbox.window = sandbox; sandbox.self = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(src.db, ctx, { filename: 'v2/db.js' });
  vm.runInContext(src.pa, ctx, { filename: 'v2/pullapply.js' });
  vm.runInContext(src.sync, ctx, { filename: 'v2/sync.js' });
  d.DB = vm.runInContext('DB', ctx); d.Sync = vm.runInContext('Sync', ctx);
  d.Sync.start({ onRefused: (n, reasons) => { d.told.push(...clone(reasons)); }, onApplied: (n) => { d.applied += n; } });
  await settle(120);                                          // its first sync
  d.tick = async () => { await d.Sync.tick(); await settle(); };
  // The cursor rewound, as a sign-in that is now sent more does (v2/cache.js scopeTo): this tick pulls before it pushes.
  d.pullFirst = async () => { await d.Sync.reset(); await settle(); };
  d.row = () => d.DB._rawGet('gatechecks', 'g1');
  d.listed = () => JSON.parse(store.v2Outbox || '[]').indexOf(KEY) >= 0;
  d.refusal = () => { const r = d.Sync.refused().filter((x) => x.key === KEY)[0]; return r ? r.reason : ''; };
  // The fields where this device's check is not the server's.
  d.differs = async () => { const a = (await d.row()) || {}, b = server.row(); return Object.keys(Object.assign({}, a, b)).filter((f) => !same(a[f], b[f])); };
  // Go or hold as the three screens write it (inbox.js decide, tonight.js and gate.js decisionOf): the check read again,
  // every other field as read, and no word of who: the server stamps that. False when it is not waiting for one.
  d.decide = async (v, reason) => {
    const c = await d.DB.get('gatechecks', 'g1');
    if (!c || c.status !== 'awaiting') return false;
    await d.DB.put('gatechecks', Object.assign({}, c, { status: v === 'go' ? 'approved' : 'held', decision: { reason }, updatedAt: w.now() }));
    return true;
  };
  // The person at the bus: answers, notes and the step, as tonight.js writes them (writeItem, setStatus).
  d.fill = async (change) => { const c = await d.DB.get('gatechecks', 'g1'); await d.DB.put('gatechecks', Object.assign({}, c, clone(change))); };
  return d;
}

const OK = { ok: true, photo: '/uploads/a.jpg' };
const AC_BAD = { ac: { ok: false, note: 'not cold' }, tyres: OK, fuel: OK };
const TYRE_BAD = { ac: OK, tyres: { ok: false, note: 'rear left worn to the wire' }, fuel: OK };
const ALL_OK = { ac: OK, tyres: OK, fuel: OK };
const START = { id: 'g1', busId: 'b1', regNo: 'RJ14 PA 1023', driverId: 'c-ram', driverName: 'Ram', date: '2026-12-22', selfie: '/uploads/s.jpg', startedAt: 1, status: 'open' };

/* The evening every story starts from: the driver starts the check at 18:00, sends it at 18:10 with the AC failed, and
 * the supervisor's phone has it at 18:12. Then it has no signal until 18:25. */
async function evening(src, opts) {
  const w = world(), server = gateServer(w, opts);
  const first = server.push('d-ram', { records: [{ store: 'gatechecks', id: 'g1', data: Object.assign(clone(START), { items: {} }), updatedAt: w.now(), base: 0, touched: [] }] });
  if (first.refused.length) throw new Error('the check did not start: ' + first.refused[0].reason);
  w.at(10); server.act('d-ram', { items: AC_BAD, status: 'awaiting' });
  w.at(12);
  const sup = await device(w, server, 'u-sup', src);
  if ((await sup.differs()).length) throw new Error('the phone does not have the first sending');
  sup.online = false;
  server.pushes.length = 0;
  return { w, server, sup, dev: sup };
}
const ownerHolds = (e) => e.server.act('u-own', { status: 'held', decision: { reason: 'get the AC looked at' } });
const sentWithTyre = (e) => e.server.act('d-ram', { items: TYRE_BAD, status: 'awaiting' });
const ON_THE_OLD = ['go', 'AC is fine for one trip'];

/* How a page of a pull is written (v2/sync.js pullPage): in one go; in one go that fails, so each record is read,
 * decided and written again on its own; a record at a time from the start, the store not reading in bulk; and in one go
 * whose base then will not move, so a row the server's copy is already in is decided again. */
const ROADS = {
  'a page': () => {},
  'a page whose write fails': (d) => { d.DB.bulkPutRaw = async () => { throw new Error('transaction aborted'); }; },
  'one at a time': (d) => {
    const named = d.DB.touchedMany, read = d.DB.bulkRawGet;
    let next = false;
    d.DB.touchedMany = async (...a) => { const r = await named.apply(d.DB, a); next = true; return r; };
    d.DB.bulkRawGet = async function (st) {
      if (next && st === 'gatechecks') { next = false; throw new Error('the store would not read'); }
      return read.apply(d.DB, arguments);
    };
  },
  'a page whose base will not move': (d) => {
    const move = d.DB.rebase;
    d.DB.rebase = async () => { d.DB.rebase = move; throw new Error('transaction aborted'); };
  },
  // Not a road of the pull: a push whose sending cannot be written down, so its snapshot stays where it was.
  'a start that could not be written down': (d) => {
    const down = d.DB.sending;
    d.DB.sending = async () => { d.DB.sending = down; throw new Error('transaction aborted'); };
  },
};
const ORDERS = ['the push first', 'the pull first'];
const CLOCKS = ['before', 'after'];
// The first sync once the signal is back, in either order.
async function backOnline(e, order, road) {
  const d = e.dev;
  ROADS[road || 'a page'](d);
  d.online = true; d.loseAnswer = false;
  if (order === 'the pull first') await d.pullFirst(); else await d.tick();
}

/* ---- the check was sent again: the decision was about another check ------------------------------------------- */
async function sentAgainStory(src, say, order, clock, road, then) {
  const e = await evening(src), { w, server, sup } = e;
  w.at(15); ownerHolds(e);
  if (clock === 'before') { w.at(19); await sup.decide(...ON_THE_OLD); }
  w.at(20); sentWithTyre(e);
  if (clock === 'after') { w.at(21); await sup.decide(...ON_THE_OLD); }
  const stood = server.row(), rev = server.revOf();
  w.at(25); await backOnline(e, order, road);
  say('an approval of the first sending never lands on the second: the server still holds it waiting, undecided', server.revOf() === rev && server.row().status === 'awaiting');
  say('...and the phone has the check as it stands, worn tyre and all, not "approved"', (await sup.differs()).length === 0 && (await sup.row()).status === 'awaiting');
  say('...the approval is on the refused list, its key still owed, as a refusal in a batch leaves it', !!sup.refusal() && sup.listed()
    && sup.Sync.info().quarantined === 1 && sup.Sync.refused()[0].by === 'u-sup');
  say('...with ' + (order === 'the push first' ? 'the server\'s own reason, which came first' : 'the reason, word for word'), sup.refusal() === (order === 'the push first' ? SENT_AGAIN : MOVED_ON));
  say('...its author is told, once', sup.told.length === 1 && sup.told[0] === sup.refusal());
  const went = server.pushes.length;
  for (const m of [26, 27]) { w.at(m); await sup.tick(); }
  say('...and nothing sends it again', server.pushes.length === went && went === (order === 'the push first' ? 1 : 0) && sup.told.length === 1 && server.revOf() === rev);
  w.at(30);
  const last = () => server.pushes[server.pushes.length - 1] || {};
  if (then === 'retry') {
    sup.Sync.retry(KEY); await sup.tick();
    say('Retry sends the server\'s own copy back, with nothing named, and changes nothing', server.pushes.length === went + 1 && last().base === stood.updatedAt
      && same(last().touched, []) && last().data.status === 'awaiting' && server.revOf() === rev && same(server.row(), stood));
    say('...and the key is off both lists, the phone still as the server', !sup.listed() && !sup.refusal() && (await sup.differs()).length === 0 && sup.told.length === 1);
  }
  if (then === 'discard') {
    const did = await sup.Sync.discard(KEY); await sup.tick(); await sup.tick();
    say('Discard takes it off both lists, and the server\'s copy comes back', did === true && !sup.listed() && !sup.refusal() && (await sup.differs()).length === 0
      && server.pushes.length === went && server.revOf() === rev);
  }
  if (then === 'decide again') {
    const saved = await sup.decide('hold', 'change the rear left tyre first');
    say('A new decision can be made, and takes the key off the refused list as it is saved', saved && !sup.refusal() && sup.listed());
    await sup.tick();
    const now = server.row(), by = (now.decision || {}).by, past = now.pastDecisions || [];
    say('...starts from the copy now on the phone, and goes with that copy\'s stamp as its base', server.pushes.length === went + 1 && last().base === stood.updatedAt
      && same(last().touched, ['decision', 'status']) && last().data.sentAt === stood.sentAt);
    say('...and stands: held by this person, the owner\'s hold kept among the past ones, the phone as the server', now.status === 'held' && by === 'u-sup'
      && now.decision.reason === 'change the rear left tyre first' && past.length === 1 && past[0].by === 'u-own'
      && (await sup.differs()).length === 0 && !sup.listed() && !sup.refusal() && sup.told.length === 1);
  }
  if (then === 'decided by the owner') {
    server.act('u-own', { status: 'approved', decision: { reason: 'tyre changed at the gate' } }); await sup.tick();
    say('Decided by the owner after all: the phone shows it, and its author is not told a second time', (await sup.row()).status === 'approved'
      && (await sup.differs()).length === 0 && sup.told.length === 1 && !!sup.refusal() && sup.listed());
  }
}
/* The tap lands while the tick's pull is on its way, after its push: how a phone with signal meets this. */
async function tapDuringPullStory(src, say) {
  const e = await evening(src), { w, server, sup } = e;
  w.at(15); ownerHolds(e);
  w.at(20); sentWithTyre(e);
  w.at(25); sup.online = true;
  sup.onPull = () => sup.decide(...ON_THE_OLD);
  await sup.tick();
  say('a decision saved while the second sending is on its way to the phone is refused there, told once, never sent', sup.refusal() === MOVED_ON && sup.told.length === 1
    && server.pushes.length === 0 && (await sup.differs()).length === 0 && sup.listed());
}
/* The page is closed the moment the server's copy has landed over the decision. The next one that opens has to say so:
 * nothing on the check itself does. */
async function pageClosedStory(src, say) {
  const e = await evening(src), { w, server, sup } = e;
  w.at(15); ownerHolds(e);
  w.at(19); await sup.decide(...ON_THE_OLD);
  w.at(20); sentWithTyre(e);
  const write = sup.DB.bulkPutRaw;
  sup.DB.bulkPutRaw = async (...a) => { await write.apply(sup.DB, a); await new Promise(() => {}); };
  w.at(25); sup.online = true; sup.Sync.reset().catch(() => {}); await settle(200);
  const next = await device(w, server, 'u-sup', src, sup);
  say('the page closed as the server\'s copy landed over a decision: the next one still has it on the refused list', next.refusal() === MOVED_ON && next.listed()
    && (await next.row()).status === 'awaiting' && server.pushes.length === 0);
}

/* ---- somebody else's answer stands: decided or released since -------------------------------------------------- */
async function overtakenStory(src, say, order, clock, how, road) {
  const e = await evening(src), { w, server, sup } = e;
  const theirs = () => {
    if (how === 'approved by the owner in the same words') { server.act('u-own', { status: 'approved', decision: { reason: ON_THE_OLD[1] } }); return; }
    ownerHolds(e);
    if (how === 'released') server.act('d-ram', { items: ALL_OK, status: 'released' });
  };
  if (clock === 'before') { w.at(19); await sup.decide(...ON_THE_OLD); }
  w.at(20); theirs();
  if (clock === 'after') { w.at(21); await sup.decide(...ON_THE_OLD); }
  const rev = server.revOf();
  w.at(25); await backOnline(e, order, road); w.at(26); await sup.tick();
  say('the answer that came first stands, on the server and on this phone', server.revOf() === rev && (await sup.differs()).length === 0);
  say('...and this person is told theirs did not count: refused, with a reason, once', sup.refusal() === (order === 'the push first' ? NOT_WAITING : MOVED_ON)
    && sup.told.length === 1 && sup.told[0] === sup.refusal() && sup.listed());
}

/* ---- the decision landed and its answer was lost ---------------------------------------------------------------
 * It stands, so nobody may read "not accepted" about it, whatever has happened to the check since. */
async function landedStory(src, say, order, since, sentAgain) {
  const e = await evening(src, { sentAgain }), { w, server, sup } = e;
  const go = since === 'it still stands';
  w.at(13); await sup.decide(go ? 'go' : 'hold', 'AC not cold');
  sup.online = true; sup.loseAnswer = true; await sup.tick(); sup.online = false;
  if (server.row().status !== (go ? 'approved' : 'held') || !sup.listed()) throw new Error('the decision did not land with its answer lost');
  if (!go) { w.at(20); sentWithTyre(e); }
  if (since === 'sent again, then approved by the owner') { w.at(22); server.act('u-own', { status: 'approved', decision: { reason: 'tyre changed at the gate' } }); }
  const rev = server.revOf();
  w.at(25); await backOnline(e, order);
  const told = sup.told.slice();
  for (const m of [26, 27]) { w.at(m); await sup.tick(); }
  const row = server.row(), theirs = [row.decision].concat(row.pastDecisions || []).filter((d) => d && d.by === 'u-sup');
  say('a decision that landed is on the record once, and the check is as the server has it', server.revOf() === rev && theirs.length === 1 && (await sup.differs()).length === 0);
  say('...it is not on the refused list, and nothing is owed', !sup.refusal() && sup.Sync.info().quarantined === 0 && !sup.listed());
  // A server that does not know a record sent again answers the push with its own refusal, before the pull can say the
  // decision stands. That is passed on as it comes; the refused list is put right by the pull.
  const refusedFirst = order === 'the push first' && !sentAgain;
  say(refusedFirst ? '...the one refusal said was the server\'s, in the push' : '...and nobody is told it was not accepted',
    same(told, refusedFirst ? [since === 'sent again' ? SENT_AGAIN : NOT_WAITING] : []) && sup.told.length === told.length);
}
/* ...and the pull has shown it, but the signal goes again before the next push, and the check moves on meanwhile. There
 * is nothing left to send: a record that names nothing is still judged as a change by the gate check's rules, and one
 * made on an older copy was refused by them, so a decision that stands was "not accepted" after all. */
async function landedThenSeenStory(src, say) {
  const e = await evening(src), { w, server, sup } = e;
  w.at(13); await sup.decide('hold', 'AC not cold');
  sup.online = true; sup.loseAnswer = true; await sup.tick();
  w.at(16); await sup.pullFirst(); sup.online = false;
  if (server.row().status !== 'held' || (await sup.differs()).length) throw new Error('the decision did not land, or the pull did not show it');
  w.at(20); sentWithTyre(e);
  w.at(25); await backOnline(e, 'the push first'); w.at(26); await sup.tick();
  say('a decision that landed and came back with a pull is not sent again, so nothing can be said against it', sup.told.length === 0 && !sup.refusal() && !sup.listed()
    && (await sup.differs()).length === 0 && (await sup.row()).status === 'awaiting');
}
/* A new decision saved in the moment between the page landing and the old one leaving the list: it is owed. */
async function decidedMeanwhileStory(src, say) {
  const e = await evening(src), { w, server, sup } = e;
  w.at(13); await sup.decide('hold', 'AC not cold');
  sup.online = true; sup.loseAnswer = true; await sup.tick(); sup.loseAnswer = false;
  w.at(20); sentWithTyre(e);
  const write = sup.DB.bulkPutRaw;
  let saved = false;
  sup.DB.bulkPutRaw = async (...a) => { const r = await write.apply(sup.DB, a); if (a[0] === 'gatechecks' && !saved) { saved = true; await sup.decide('go', 'tyre changed at the gate'); } return r; };
  w.at(25); await sup.pullFirst(); w.at(26); await sup.tick();
  const now = server.row();
  say('a new decision saved as that page lands is owed, and goes', saved && now.status === 'approved' && now.decision.by === 'u-sup' && now.decision.reason === 'tyre changed at the gate'
    && (await sup.differs()).length === 0 && !sup.listed() && sup.told.length === 0);
}
/* The same person held an earlier sending in the same words. That hold is on the record, and it is not this one. */
async function sameWordsStory(src, say, order) {
  const e = await evening(src), { w, server, sup } = e;
  w.at(13); sup.online = true; await sup.decide('hold', 'not in this state'); await sup.tick();
  w.at(14); sentWithTyre(e); await sup.tick(); sup.online = false;
  w.at(16); ownerHolds(e);
  w.at(20); server.act('d-ram', { items: Object.assign({}, TYRE_BAD, { fuel: { ok: false, note: 'quarter tank' } }), status: 'awaiting' });
  w.at(21); await sup.decide('hold', 'not in this state');
  w.at(25); await backOnline(e, order); w.at(26); await sup.tick();
  say('a hold in the words of this person\'s earlier one, on a check sent again since, is refused and told: the earlier one is not taken for it',
    sup.told.length === 1 && !!sup.refusal() && (await sup.row()).status === 'awaiting' && (await sup.differs()).length === 0);
}

/* ---- the person at the bus ------------------------------------------------------------------------------------- */
async function atTheBus(src, opts) {
  const w = world(), server = gateServer(w, opts);
  const dev = await device(w, server, 'd-ram', src);
  await dev.DB.put('gatechecks', Object.assign(clone(START), { items: {} }));
  return { w, server, dev };
}
// The sending landed and its answer was lost; the office has decided since. The phone must say what the office said.
async function sentStory(src, say, order, verdict, road) {
  const e = await atTheBus(src, { sentAgain: true }), { w, server, dev } = e;
  await dev.tick();
  w.at(10); await dev.fill({ items: AC_BAD, status: 'awaiting' });
  dev.loseAnswer = true; await dev.tick(); dev.online = false;
  w.at(15); server.act('u-own', { status: verdict, decision: { reason: 'AC is fine for one trip' } });
  w.at(20); await backOnline(e, order, road); w.at(21); await dev.tick();
  const row = await dev.row();
  say('a sending whose answer was lost, decided since: the person at the bus sees the office\'s answer, not "waiting"', row.status === verdict
    && !!row.decision && row.decision.reason === 'AC is fine for one trip' && (await dev.differs()).length === 0);
  say('...and is told of no refusal, with nothing left owed', dev.told.length === 0 && !dev.refusal() && !dev.listed());
}
// The same, the answer lost and the sending seen on a pull, and held by the office before the next push.
async function sentThenSeenStory(src, say) {
  const e = await atTheBus(src), { w, server, dev } = e;
  await dev.tick();
  w.at(10); await dev.fill({ items: AC_BAD, status: 'awaiting' });
  dev.loseAnswer = true; await dev.tick();
  w.at(13); await dev.pullFirst(); dev.online = false;            // later than a failed push makes it wait
  if (server.row().status !== 'awaiting' || (await dev.differs()).length) throw new Error('the sending did not land, or the pull did not show it');
  w.at(15); server.act('u-own', { status: 'held', decision: { reason: 'get the AC looked at' } });
  w.at(20); await backOnline(e, 'the push first'); w.at(21); await dev.tick();
  say('a sending that landed and came back with a pull is not sent again: the person at the bus sees the hold, and is told of no refusal', (await dev.row()).status === 'held'
    && (await dev.differs()).length === 0 && dev.told.length === 0 && !dev.refusal() && !dev.listed());
}
/* The sending landed, its answer lost, and the odometer was put right on the phone after it. The office approved. The
 * step is the server's to say; the reading is still this phone's to send. */
async function stepLandedNoteDidNotStory(src, say) {
  const e = await atTheBus(src), { w, server, dev } = e;
  await dev.tick();
  w.at(10); await dev.fill({ items: AC_BAD, status: 'awaiting', km: 184320 });
  dev.loseAnswer = true; await dev.tick(); dev.online = false;
  w.at(12); await dev.fill({ km: 184520 });
  w.at(15); server.act('u-own', { status: 'approved', decision: { reason: 'AC is fine for one trip' } });
  w.at(20); await backOnline(e, 'the pull first'); w.at(21); await dev.tick();
  const row = server.row();
  say('a reading saved after a sending that landed still goes, on the check as the office answered it', row.status === 'approved' && row.km === 184520
    && (await dev.differs()).length === 0 && !dev.listed() && !dev.refusal() && dev.told.length === 0);
}
/* The step is still this phone's to send, the arriving copy being where it was taken: the same person wrote a note on
 * the check from their other phone, before or after this one sent it or let the bus go with no signal. */
async function stepKeptStory(src, say, order, clock, step) {
  const e = await atTheBus(src), { w, server, dev } = e;
  await dev.tick(); dev.online = false;
  const items = step === 'released' ? ALL_OK : AC_BAD;
  const take = () => dev.fill({ items, status: step, km: 184320 });
  if (clock === 'before') { w.at(8); await take(); }
  w.at(10); server.act('d-ram', { notes: 'spare wheel short' });
  if (clock === 'after') { w.at(12); await take(); }
  w.at(20); await backOnline(e, order);
  const row = server.row();
  say('a step taken on a check still where it was goes out, with the answers and the km beside it, and the other phone\'s note stays', server.pushes.length === 2
    && row.status === step && same(row.items, items) && row.km === 184320 && row.notes === 'spare wheel short');
  w.at(21); await dev.tick();
  say('...and the phone ends as the server, nothing owed, nothing refused, nobody told', (await dev.differs()).length === 0 && !dev.listed() && !dev.refusal() && dev.told.length === 0);
}
// Held, put right in part and sent again with no signal; the same held copy comes down once more, the cursor rewound.
async function heldThenSentStory(src, say, order) {
  const e = await atTheBus(src), { w, server, dev } = e;
  await dev.tick();
  w.at(10); await dev.fill({ items: AC_BAD, status: 'awaiting' }); await dev.tick();
  w.at(12); server.act('u-own', { status: 'held', decision: { reason: 'get the AC looked at' } }); await dev.tick(); dev.online = false;
  const first = server.row().sentAt;
  w.at(14); await dev.fill({ items: TYRE_BAD, status: 'awaiting' });
  w.at(20); await backOnline(e, order); w.at(21); await dev.tick();
  const row = server.row();
  say('a held check sent again from this phone goes to the office, its new sending on both', row.status === 'awaiting' && row.sentAt > first && same(row.items, TYRE_BAD)
    && (await dev.differs()).length === 0 && !dev.listed() && !dev.refusal() && dev.told.length === 0);
}
/* The check was started on this phone and the answer to that was lost, so the copy that comes back is this phone's own
 * start. Its change has no copy to be compared with -- it started from nothing -- and it has not moved on: the sending
 * made meanwhile goes. */
async function startedHereStory(src, say, road) {
  const e = await atTheBus(src), { w, server, dev } = e;
  ROADS[road](dev);
  dev.loseAnswer = true; await dev.tick(); dev.online = false;
  if (server.row().status !== 'open' || !dev.listed()) throw new Error('the start did not land with its answer lost');
  w.at(8); await dev.fill({ items: AC_BAD, status: 'awaiting' });
  w.at(20); await backOnline(e, 'the pull first'); w.at(21); await dev.tick();
  say('a check started here, and sent before the answer to its start came back, still goes to the office', server.row().status === 'awaiting'
    && (await dev.differs()).length === 0 && !dev.listed() && !dev.refusal() && dev.told.length === 0);
}

/* ---- a snapshot an earlier build took (R fields alone): none of this applies --------------------------------- */
async function olderSnapshotStory(src, say, clock) {
  const e = await evening(src), { w, server, sup } = e;
  const age = () => { sup.idb.stores.outboxbase.rows.set(KEY, { key: KEY, store: 'gatechecks', id: 'g1', base: { items: clone(AC_BAD) }, at: w.now() }); };
  w.at(15); ownerHolds(e);
  if (clock === 'before') { w.at(19); await sup.decide(...ON_THE_OLD); age(); }
  w.at(20); sentWithTyre(e);
  if (clock === 'after') { w.at(21); await sup.decide(...ON_THE_OLD); age(); }
  server.push = () => { throw new Error('held back: this story is about the pull'); };
  w.at(25); sup.online = true; await sup.pullFirst().catch(() => {});
  say('a decision whose snapshot an earlier build took is treated as that build treats it: the stamps decide, the items alone are named, nobody is told',
    !sup.refusal() && sup.told.length === 0 && sup.listed() && (await sup.row()).status === (clock === 'before' ? 'awaiting' : 'approved'));
}

/* ---- the re-apply after a stale refusal: the same rule, from the same helper ---------------------------------
 * A server still refuses by stamp a record sent without `base` (a stamp its clock cannot hold: sayWhatChanged). `next`
 * answers for it, so each story is what the re-apply does with the copy that refusal carries. No pull brings the check
 * here: the cursor is past it, and the re-apply is the only way it comes back. */
async function reapplyStory(src, say, what) {
  const e = await evening(src), { w, server, sup } = e;
  const stale = () => {
    server.pull = () => ({ records: [], maxRev: server.revOf(), more: false, tableMax: server.revOf(), serverTime: w.now() });
    server.next = () => { server.next = null; return 'stale'; };
  };
  if (what === 'it was sent again') {
    w.at(15); ownerHolds(e);
    w.at(19); await sup.decide(...ON_THE_OLD);
    w.at(20); sentWithTyre(e);
    const stood = server.row(), heard = sup.applied;
    stale();
    w.at(25); sup.online = true; await sup.tick();
    say('the re-apply does not put the old approval on the new sending: the phone has the server\'s copy, at its own stamp', (await sup.differs()).length === 0);
    say('...the approval is refused in the words a pull uses, told once, its key still owed and no longer counted as being put right here', sup.refusal() === MOVED_ON
      && same(sup.told, [MOVED_ON]) && sup.listed() && sup.Sync.info().stale === 0);
    say('...the screens hear that the check on this phone changed', sup.applied === heard + 1);
    w.at(26); await sup.tick();
    say('...and nothing sends it again', server.pushes.length === 1 && same(server.row(), stood));
    w.at(30); await sup.decide('hold', 'change the rear left tyre first'); await sup.tick();
    const p = server.pushes[1] || {}, now = server.row();
    say('...while a new decision goes, on the copy that came with the refusal, and stands', p.base === stood.updatedAt && now.status === 'held' && now.decision.by === 'u-sup');
  }
  if (what === 'it is where it was') {
    w.at(19); await sup.decide(...ON_THE_OLD);
    stale();
    w.at(25); sup.online = true; await sup.tick();
    const row = await sup.row();
    say('the decision is put back on the server\'s copy and stays on its way, as before', row.status === 'approved' && row.decision.reason === ON_THE_OLD[1]
      && row.updatedAt > server.row().updatedAt && !sup.refusal() && sup.listed() && sup.told.length === 0);
    w.at(26); await sup.tick();
    say('...and lands', server.row().status === 'approved' && server.row().decision.by === 'u-sup' && !sup.listed());
  }
  if (what === 'this decision is already on it') {
    w.at(13); await sup.decide('hold', 'AC not cold'); sup.online = true; sup.loseAnswer = true; await sup.tick(); sup.online = false; sup.loseAnswer = false;
    w.at(20); sentWithTyre(e);
    stale();
    w.at(25); sup.online = true; await sup.tick();
    say('it stands: nobody is told, nothing is left to send, and the phone has the check as it now is',
      (await sup.differs()).length === 0 && sup.told.length === 0 && !sup.refusal() && !sup.listed() && sup.Sync.info().stale === 0);
  }
  if (what === 'a new decision is made as the copy lands') {
    w.at(13); await sup.decide('hold', 'AC not cold'); sup.online = true; sup.loseAnswer = true; await sup.tick(); sup.online = false; sup.loseAnswer = false;
    w.at(20); sentWithTyre(e);
    stale();
    const write = sup.DB.putRaw;
    sup.DB.putRaw = async (...a) => { sup.DB.putRaw = write; const r = await write.apply(sup.DB, a); await sup.decide('go', 'tyre changed at the gate'); return r; };
    w.at(25); sup.online = true; await sup.tick(); w.at(26); await sup.tick();
    const now = server.row();
    say('the new one is owed, and goes', now.status === 'approved' && now.decision.by === 'u-sup' && now.decision.reason === 'tyre changed at the gate'
      && !sup.listed() && !sup.refusal() && sup.told.length === 0);
  }
  if (what === 'the page closes as the copy lands') {
    w.at(15); ownerHolds(e);
    w.at(19); await sup.decide(...ON_THE_OLD);
    w.at(20); sentWithTyre(e);
    stale();
    const write = sup.DB.putRaw;
    sup.DB.putRaw = async (...a) => { await write.apply(sup.DB, a); await new Promise(() => {}); };
    w.at(25); sup.online = true; sup.Sync.tick().catch(() => {}); await settle(200);
    const next = await device(w, server, 'u-sup', src, sup);
    say('the next page still has the approval on the refused list', next.refusal() === MOVED_ON && next.listed() && (await next.row()).status === 'awaiting');
  }
}

/* ---- every story, against one build ---------------------------------------------------------------------------- */
const STORIES = [];
const story = (name, run) => STORIES.push({ name, run });
ORDERS.forEach((order) => {
  [['a page', 'decide again', 'retry'], ['a page whose write fails', 'discard', 'decided by the owner'], ['one at a time', 'retry', 'decide again']].forEach(([road, before, after]) => {
    story('sent again since, ' + order + ', decided before it, ' + road, (src, say) => sentAgainStory(src, say, order, 'before', road, before));
    story('sent again since, ' + order + ', decided after it, ' + road, (src, say) => sentAgainStory(src, say, order, 'after', road, after));
  });
  ['held by the owner', 'approved by the owner in the same words', 'released'].forEach((how) => CLOCKS.forEach((clock) =>
    story(how + ' since, ' + order + ', decided ' + clock + ' it', (src, say) => overtakenStory(src, say, order, clock, how))));
  story('held by the owner since, ' + order + ', a page whose base will not move', (src, say) => overtakenStory(src, say, order, 'before', 'held by the owner', 'a page whose base will not move'));
  ['it still stands', 'sent again', 'sent again, then approved by the owner'].forEach((since) => {
    story('landed, ' + since + ', ' + order, (src, say) => landedStory(src, say, order, since, false));
    if (order === 'the push first') story('landed, ' + since + ', ' + order + ', a server that knows a record sent again', (src, say) => landedStory(src, say, order, since, true));
  });
  story('the same words, ' + order, (src, say) => sameWordsStory(src, say, order));
  ['approved', 'held'].forEach((v) => story('at the bus, ' + v + ' since, ' + order, (src, say) => sentStory(src, say, order, v)));
  ['awaiting', 'released'].forEach((step) => CLOCKS.forEach((clock) =>
    story('at the bus, ' + step + ', ' + order + ', taken ' + clock + ' the note', (src, say) => stepKeptStory(src, say, order, clock, step))));
  story('at the bus, held then sent, ' + order, (src, say) => heldThenSentStory(src, say, order));
});
story('at the bus, approved since, a page whose base will not move', (src, say) => sentStory(src, say, 'the pull first', 'approved', 'a page whose base will not move'));
story('landed, seen, and sent again before the next push', landedThenSeenStory);
story('landed, and decided anew as the check comes back', decidedMeanwhileStory);
story('at the bus, sent, seen, and held before the next push', sentThenSeenStory);
story('at the bus, the step landed and the note did not', stepLandedNoteDidNotStory);
story('the tap during the pull', tapDuringPullStory);
story('the page closed', pageClosedStory);
['a page', 'a page whose base will not move', 'a start that could not be written down'].forEach((road) => story('at the bus, started here, ' + road, (src, say) => startedHereStory(src, say, road)));
CLOCKS.forEach((clock) => story('an earlier build\'s snapshot, decided ' + clock + ' it was sent again', (src, say) => olderSnapshotStory(src, say, clock)));
['it was sent again', 'it is where it was', 'this decision is already on it', 'a new decision is made as the copy lands', 'the page closes as the copy lands'].forEach((what) =>
  story('stale, and ' + what, (src, say) => reapplyStory(src, say, what)));

/* Told together, not one after another: each waits on its own timers. Resolves to [[line, true or false]]. A story that
 * could not be told is a red line of its own. */
function tell(src, name) {
  return Promise.all(STORIES.filter((s) => !name || s.name === name).map(async (s) => {
    const lines = [];
    try { await s.run(src, (line, ok) => lines.push([line + ' [' + s.name + ']', !!ok])); } catch (err) { lines.push(['the story could not be told [' + s.name + ']: ' + ((err && err.stack) || err), false]); }
    return lines;
  })).then((all) => [].concat(...all));
}

/* ---- each part of the rule broken once: [what, the file, the text and what it becomes (pairs), the story that must
 * go red]. A text that is not in the file exactly once, or a name no story has, proves nothing and fails. */
const MUTANTS = [
  ['a go or a hold is put back whatever the check has become', 'pa', [['    out.names = all.filter(function (f) { return GATE_STEPS.indexOf(f) < 0; });', '    out.names = all;']],
    'sent again since, the pull first, decided before it, a page'],
  ['a copy that has moved on is written only when its stamp is the later one', 'pa', [[' || (step && step.moved)) {', ') {']], 'sent again since, the pull first, decided after it, a page'],
  ['the sending is not compared', 'pa', [[' && sameVal(copy.sentAt, base.sentAt)', '']], 'sent again since, the pull first, decided before it, a page'],
  ['the status is not compared', 'pa', [['sameVal(copy.status, from) && ', '']], 'held by the owner since, the pull first, decided before it'],
  ['a decision left out is told to nobody', 'pa', [['    if (!out.landed) out.refused = GATE_MOVED;\n', '']], 'held by the owner since, the pull first, decided after it'],
  ['a decision that landed is told as refused', 'pa', [['    if (!out.landed) out.refused', '    out.landed = false; out.refused']], 'landed, sent again, the pull first'],
  ['only the decision a check carries now is looked at, not its past ones', 'pa', [['[copy.decision].concat(copy.pastDecisions)', '[copy.decision]']], 'landed, sent again, then approved by the owner, the pull first'],
  ['a hold given an earlier sending in the same words passes for this one', 'pa', [[' && (d.at || 0) >= (base.sentAt || 0)', '']], 'the same words, the pull first'],
  ['anybody\'s decision in the same words passes for this person\'s', 'pa', [['d.by === who && ', '']], 'approved by the owner in the same words since, the pull first, decided before it'],
  ['the server\'s copy, already in the row here, is judged as this person\'s own decision', 'pa', [[' && !made.some(function (d) { return sameVal(d, mine); })', '']],
    'at the bus, approved since, a page whose base will not move'],
  ['a check started on this phone counts as moved on', 'pa', [["base.status === undefined ? 'open' : base.status", 'base.status']], 'at the bus, started here, a start that could not be written down'],
  ['an earlier build\'s snapshot, which holds the items alone, is read as the whole check', 'pa', [["    if (base.status === undefined && all.indexOf('status') < 0) return out;\n", '']],
    'an earlier build\'s snapshot, decided after it was sent again'],
  ['a page of a pull lists no refusal', 'sync', [['      noteSteps(d);\n', '']], 'sent again since, the pull first, decided before it, a page'],
  ['a record written on its own lists none', 'sync', [['      onSteps(d);\n', '']], 'sent again since, the pull first, decided before it, one at a time'],
  ['a page of a pull is not handed whose change it is', 'sync', [[' by: madeBy,\n          touched: touched, bases: bases });', '\n          touched: touched, bases: bases });']],
    'sent again since, the pull first, decided before it, a page'],
  ['a record written on its own is not either', 'sync', [[' by: madeBy,\n          touched: touched || {}, bases: bases || {} });', '\n          touched: touched || {}, bases: bases || {} });']],
    'sent again since, the pull first, decided before it, one at a time'],
  ['nobody knows whose decision it was', 'sync', [['const madeBy = (key) => outboxBy[key] || tokenUser();', "const madeBy = () => '';"]], 'landed, sent again, the pull first'],
  ['a decision the server refused first is told again, in this build\'s words', 'sync', [['    if (quarantine[key]) return false;\n    quarantine[key] = { at', '    quarantine[key] = { at']],
    'sent again since, the push first, decided before it, a page'],
  ['a decision that stands stays on the refused list', 'sync', [['      (d.landed || []).forEach((key) => { if (quarantine[key]) { delete quarantine[key]; saveQuarantine(); } });\n', '']],
    'landed, it still stands, the push first'],
  ['a step the server already holds stays on the list to send', 'pa', [['    out.done = !out.refused && ', '    out.done = false && ']], 'landed, seen, and sent again before the next push'],
  ['...the sending of the person at the bus too', 'pa', [['    out.done = !out.refused && ', '    out.done = false && ']], 'at the bus, sent, seen, and held before the next push'],
  ['an answer the server has not got leaves the list with the step', 'pa', [['out.names.every(function (f) { return sameVal(local[f], copy[f]); })', 'true']], 'at the bus, the step landed and the note did not'],
  ['a decision made as the page lands leaves the list with the one before it', 'sync', [['spent.get(key) === (writeSeq.get(key) || 0) && ', '']], 'landed, and decided anew as the check comes back'],
  ['a refused key leaves the list to send', 'sync', [['(writeSeq.get(key) || 0) && !quarantine[key]) {', '(writeSeq.get(key) || 0)) {']], 'sent again since, the pull first, decided after it, a page whose write fails'],
  ['a pull lists the refusal after the server\'s copy is written', 'sync', [['      noteSteps(d);\n', ''], ['        d.winners.forEach(noteStored);\n', '        d.winners.forEach(noteStored);\n        noteSteps(d);\n']], 'the page closed'],
  ['the re-apply after a stale refusal puts every field back', 'sync', [['PullApply.gateSteps ? PullApply.gateSteps(store, srv.data, local, fields, was[id], madeBy(key)) : { names: fields };', '{ names: fields };']],
    'stale, and it was sent again'],
  ['the re-apply lists no refusal', 'sync', [['    if (step.refused) refuseStep(key, step.refused);\n', '']], 'stale, and it was sent again'],
  ['the re-apply lists it after the server\'s copy is written', 'sync', [['    if (step.refused) refuseStep(key, step.refused);\n', ''],
    ['    if (step.moved && cbApplied)', '    if (step.refused) refuseStep(key, step.refused);\n    if (step.moved && cbApplied)']], 'stale, and the page closes as the copy lands'],
  ['the re-apply keeps a step the server already holds on the list to send', 'sync', [['    if (step.done && seq === (writeSeq.get(key) || 0)) dropKey(key);', '']], 'stale, and this decision is already on it'],
  ['the re-apply drops a decision made as the copy lands', 'sync', [['step.done && seq === (writeSeq.get(key) || 0)', 'step.done']], 'stale, and a new decision is made as the copy lands'],
  ['the re-apply tells nobody', 'sync', [['if (again !== true) refusals.push(again); ', '']], 'stale, and it was sent again'],
  ['the re-apply does not say the check on this phone changed', 'sync', [['    if (step.moved && cbApplied) cbApplied(1);', '']], 'stale, and it was sent again'],
  ['the server\'s copy, with nothing of this phone\'s on it, is stamped as its change', 'sync', [['    if (step.names.length) merged.updatedAt', '    merged.updatedAt']], 'stale, and it was sent again'],
  ['a refused key stays counted as being put right here', 'sync', [['    if (staleRounds[key] !== undefined) { delete staleRounds[key]; saveStaleRounds(); }\n    saveQuarantine();\n    return true;', '    saveQuarantine();\n    return true;']],
    'stale, and it was sent again'],
];
async function mutant([what, file, swaps, name]) {
  const why = (w) => ['MUTANT ' + what + ': ' + w + ', so it proves nothing', false];
  if (!STORIES.some((s) => s.name === name)) return why('no story is named "' + name + '"');
  let text = REAL[file];
  for (const [from, to] of swaps) {
    if (text.split(from).length !== 2) return why('its text is not in ' + file + ' exactly once');
    text = text.replace(from, () => to);
  }
  return ['MUTANT must fail: ' + what, (await tell(Object.assign({}, REAL, { [file]: text }), name)).some(([, ok]) => !ok)];
}

(async () => {
  (await tell(REAL)).forEach(([line, ok]) => check(line, ok));
  (await Promise.all(MUTANTS.map(mutant))).forEach(([line, ok]) => check(line, ok));
  console.log(fails ? `\n${fails} FAILED` : '\nall ok');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
