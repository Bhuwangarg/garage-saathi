/* Garage Saathi v2 -- a data answer goes only to the person who asked for it (round 2c: the audit's order of 26 Nov
 * 2026, evidence/round2c-check/ORDER.md, item 1). Run: node test_v2_own_answers.js   Exits non-zero on any failure.
 *
 * WHAT THE AUDIT MEASURED, in a real Chrome (found/rx.js, run x4), on aa7c3ad and on round 2 as checked (1234fde): a
 * PC with the new app open in one tab and the old app opened after it in another, so that the old app's worker
 * (/sw.js) is in charge of both. The owner signs in to the new app for the first time on that PC: the old app's cache
 * (garage-saathi-v149) then holds every answer to his pulls -- one of them 1,993 records, 106 of them crew records with
 * a salary. He signs out and a mechanic signs in on the same tab, for the first time there: every one of his data
 * requests is answered from that cache, and his copy holds 114 crew records (111 with a salary), 304 job cards and 62
 * check-ins that are not his. On a clean device the server gives him 0, 61 and none. The old app's worker answers
 * every same-origin GET that is not under /v2/ from its cache BY ADDRESS, and keeps whatever it fetches; the first
 * pulls of a new copy are the same address for everybody.
 *
 * WHAT IS REQUIRED, and checked here:
 *   a. every GET the new app makes to its server is asked under /v2/data/ (which the old app's worker leaves alone,
 *      and this app's worker sends to the network); everything else it sends is a POST, which no worker keeps;
 *   b. the client's list of those answers is the server's (sync_server.py OWN_ANSWER_ROUTES): nothing it asks there
 *      is not found;
 *   c. what this app's pulls left in the old app's cache before this round (addresses that end `renew=1`) is removed
 *      ONCE per device, by the first install of a build of this round; nothing the old app asked for is touched, no
 *      cache is created, and the install is never failed or held up by it.
 * The server's half (the same answer under /v2/data/, never kept by a cache) is test_v2_own_answers.py; the paths in
 * a real Chrome, the audit's x4 among them, are test_v2_own_answers_browser.js.
 *
 * RED ON aa7c3ad: export it and point this at it --
 *     git archive aa7c3ad | tar -x -C /tmp/gs-aa7c3ad && V2OA_ROOT=/tmp/gs-aa7c3ad node test_v2_own_answers.js
 * The checks marked GUARD hold there too (rules this change must not break); every other one fails there.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(process.env.V2OA_ROOT || __dirname);
const ONLY = process.env.V2OA_ONLY || '';
const ORIGIN = 'https://device.example';
const SW_URL = ORIGIN + '/v2/sw.js';

let fails = 0;
let ran = 0;
const cases = [];
function check(name, fn) { cases.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const settle = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

/* Every path the new app's GETs are answered at (the server's list), as this tree's server writes it. */
function serverRoutes() {
  const m = /OWN_ANSWER_ROUTES = frozenset\(\(([\s\S]*?)\)\)/.exec(read('sync_server.py'));
  return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort() : [];
}
/* The paths v2/sync.js asks through ownAnswer(), up to the query. */
function clientRoutes() {
  return [...new Set([...read('v2/sync.js').matchAll(/ownAnswer\('(\/[^'?]*)/g)].map((x) => x[1]))].sort();
}

/* =====================================================================================================================
 * THE CLIENT: the real v2/db.js and v2/sync.js on a page of the hosted app (its server is its own origin)
 * ===================================================================================================================== */
function newIDB() {
  const stores = {};
  let version = 0;
  function txObj() {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    let pending = 0, settled = false;
    const sched = () => setTimeout(() => { if (pending || settled) return; settled = true; if (t.oncomplete) t.oncomplete(); }, 0);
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
    transaction: () => txObj(), close() {}, onversionchange: null,
  };
  return {
    open() {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      setTimeout(() => { req.result = db; if (!version) { version = 1; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } }); } if (req.onsuccess) req.onsuccess(); }, 0);
      return req;
    },
    databases: async () => [{ name: 'garage-saathi-v2', version: 29 }],
  };
}

const EXP = Math.floor(Date.now() / 1000) + 6 * 3600;
const tok = (uid) => uid + '.' + EXP + '.sig';

/* One signed-in tab of the new app; every request it makes is recorded with its method. */
function appTab(server) {
  const store = { v2Token: tok('u-owner'), v2SyncActor: 'u-owner' };
  const ls = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  const asked = [];
  const timers = new Set();
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body), clone: () => ({ json: async () => body }), headers: { get: () => null } });
  const sandbox = {
    console, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error, URL,
    indexedDB: newIDB(),
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); return clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; },
    clearInterval: (id) => { timers.delete(id); return clearInterval(id); },
    location: { hostname: 'device.example', protocol: 'https:', origin: ORIGIN },
    AbortController: undefined,
    PullApply: require(path.join(ROOT, 'v2/pullapply.js')),
    async fetch(url, opts) {
      const u = new URL(String(url));
      asked.push({ origin: u.origin, path: u.pathname, search: u.search, method: String((opts && opts.method) || 'GET').toUpperCase() });
      const own = server && server(u, opts && opts.body ? JSON.parse(opts.body) : null);
      if (own) return res(own[0], own[1]);
      if (/\/pull$/.test(u.pathname)) return res(200, { records: [], maxRev: 0, more: false, tableMax: 0 });
      if (/\/roster$/.test(u.pathname)) return res(200, { users: [] });
      if (/\/push$/.test(u.pathname)) return res(200, { ok: true, applied: 0, rejected: 0, refused: [], maxRev: 0 });
      return res(200, {});
    },
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.window.localStorage = ls;
  sandbox.window.addEventListener = () => {};
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('v2/db.js'), ctx, { filename: 'v2/db.js' });
  vm.runInContext(read('v2/sync.js'), ctx, { filename: 'v2/sync.js' });
  return {
    asked, Sync: vm.runInContext('Sync', ctx), DB: vm.runInContext('DB', ctx),
    stop: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); },
  };
}

check('every GET the new app makes to its server is asked under /v2/data/: its pulls, coaching, reviews, the three GPS reads, challans, the alerts\' key, health and the roster', async () => {
  const t = appTab();
  try {
    if (typeof t.Sync.settleOwn === 'function') await t.Sync.settleOwn();
    t.Sync.start({ onStatus() {} });
    await settle();
    await t.Sync.tick();
    await settle(20);
    t.Sync.warmUp();
    await t.Sync.roster();
    await t.Sync.challans('RJ14 PA 0101');
    await t.Sync.challanCheck('RJ14 PA 0101', 1766600000000);
    await t.Sync.mine('/my/coaching');
    await t.Sync.mine('/my/reviews');
    await t.Sync.alertKey();
    await t.Sync.myCoaching();
    await t.Sync.myReviews();
    await t.Sync.fleet();
    await t.Sync.latest('RJ14 PA 0101');
    await t.Sync.gps({ id: 'bus-1', odometer: 1200, regNo: 'RJ14 PA 0101' }).catch(() => null);
    await settle();
  } finally { t.stop(); }
  const gets = t.asked.filter((r) => r.method === 'GET');
  const plain = gets.filter((r) => r.path.indexOf('/v2/data/') !== 0);
  assert(!plain.length, 'GETs asked at a plain path, which the old app\'s worker answers from its cache by address: '
    + JSON.stringify([...new Set(plain.map((r) => r.path))]));
  assert(gets.every((r) => r.origin === ORIGIN), 'a GET went somewhere other than the page\'s own server: ' + JSON.stringify(gets.map((r) => r.origin)));
  const seen = [...new Set(gets.map((r) => r.path.replace(/^\/v2\/data/, '')))].sort();
  const want = ['/challans', '/gps', '/gps/fleet', '/gps/latest', '/health', '/my/coaching', '/my/reviews', '/pull', '/push/vapid', '/roster'];
  assert(JSON.stringify(seen) === JSON.stringify(want), 'the GETs asked are not the ten this app makes: ' + JSON.stringify(seen));
});

check('everything else the new app sends its server is a POST, which no worker keeps; and only v2/sync.js asks the server anything', async () => {
  const src = read('v2/sync.js');
  const bad = [];
  for (const m of src.matchAll(/\bfetch\(/g)) {
    const seg = src.slice(m.index, m.index + 600);
    const head = seg.split('\n').slice(0, 3).join('\n');
    if (/^fetch\(ownAnswer\(/.test(seg) || /method:\s*'POST'/.test(head)) continue;
    bad.push(src.slice(0, m.index).split('\n').length + ': ' + seg.split('\n')[0].trim().slice(0, 90));
  }
  assert(!bad.length, 'v2/sync.js asks its server something that is neither under /v2/data/ nor a POST:\n        ' + bad.join('\n        '));
  const others = [];
  const walk = (dir) => fs.readdirSync(path.join(ROOT, dir)).forEach((n) => {
    const rel = dir + '/' + n;
    if (fs.statSync(path.join(ROOT, rel)).isDirectory()) return walk(rel);
    if (!/\.js$/.test(n) || rel === 'v2/sync.js' || rel === 'v2/sw.js') return;
    if (/\bfetch\(|XMLHttpRequest|sendBeacon|EventSource/.test(read(rel))) others.push(rel);
  });
  walk('v2');
  assert(!others.length, 'other files of the new app ask the network themselves: ' + others.join(', '));
});

check('the client\'s list of answers is the server\'s: every path the new app asks under /v2/data/ is answered there, and the server answers no other', async () => {
  const s = serverRoutes();
  const c = clientRoutes();
  assert(s.length, 'sync_server.py has no list of the new app\'s own answers (OWN_ANSWER_ROUTES)');
  assert(JSON.stringify(s) === JSON.stringify(c), 'the two lists differ -- client ' + JSON.stringify(c) + ', server ' + JSON.stringify(s));
});

/* The calls the follow-up's pages make (saathi-next-follow-up-ui.md, F3 to F5): what each sends, and that each
 * answers as the bus questions do, { ok, status, body } or { ok: false, kind }. */
check('the follow-up\'s own calls send what their pages are promised: two reads of one\'s own, a challan check that names the result seen, and alerts on and off', async () => {
  const sent = [];
  let status = 200;
  const t = appTab((u, body) => {
    if (!/\/(my\/|challans|push\/(vapid|subscribe|unsubscribe))/.test(u.pathname)) return null;
    sent.push([u.pathname + u.search, body]);
    return [status, { n: sent.length }];
  });
  try {
    const sub = { endpoint: 'https://push.example/x', keys: { p256dh: 'k', auth: 'a' } };
    const first = await t.Sync.mine('/my/reviews');
    await t.Sync.mine('/my/coaching');
    await t.Sync.challanCheck('RJ14 PA 0101');
    await t.Sync.challanCheck('RJ14 PA 0101', 1766600000000);
    await t.Sync.alertKey();
    await t.Sync.alertsOn(sub, 'hi');
    await t.Sync.alertsOff(sub.endpoint);
    assert(first.ok === true && first.status === 200 && first.body.n === 1, 'an answer is not { ok, status, body }: ' + JSON.stringify(first));
    assert(JSON.stringify(sent) === JSON.stringify([
      ['/v2/data/my/reviews', null], ['/v2/data/my/coaching', null],
      ['/v2/data/challans?rc_no=RJ14%20PA%200101', null], ['/v2/data/challans?rc_no=RJ14%20PA%200101&again=1766600000000', null],
      ['/v2/data/push/vapid', null], ['/push/subscribe', { subscription: sub, lang: 'hi' }], ['/push/unsubscribe', { endpoint: sub.endpoint }],
    ]), 'what was sent: ' + JSON.stringify(sent));
    const none = await t.Sync.mine('/changelog');
    assert(none.ok === false && none.kind === 'bad' && sent.length === 7, 'mine() asked for something that is not one\'s own: ' + JSON.stringify(none));
    status = 402;
    const broke = await t.Sync.challanCheck('RJ14 PA 0101');
    assert(broke.ok === false && broke.kind === 'server' && broke.status === 402, 'no credits is not told apart: ' + JSON.stringify(broke));
    status = 400;
    const bad = await t.Sync.alertsOn(sub, 'en');
    assert(bad.ok === false && bad.kind === 'bad', 'a refused address is not kind bad: ' + JSON.stringify(bad));
  } finally { t.stop(); }
});

/* =====================================================================================================================
 * AN INBOX ROW PUT AWAY (F2) is a row of `meta` keyed `away:`: it has to travel as the garage row does.
 * ===================================================================================================================== */
const AWAY = 'away:busPaper:bus-1|permit';       // with a `|`, which the list of what is to be sent splits at first
const awayRow = (tap) => ({ key: AWAY, kind: 'busPaper', row: 'busPaper:bus-1|permit', state: 'away', tap, was: [0], at: Date.now(), by: 'u-owner', until: Date.now() + 7 * 86400000 });

check('a put-away row is saved, sent, answered, refused and pulled; the other rows of meta stay on the device', async () => {
  const pushed = [];
  let refuse = '', down = [];
  const t = appTab((u, body) => {
    if (u.pathname === '/push') {
      pushed.push(...body.records);
      const refused = refuse ? body.records.map((r) => ({ store: r.store, id: r.id, reason: refuse })) : [];
      return [200, { ok: true, applied: body.records.length - refused.length, refused, maxRev: 0 }];
    }
    if (/\/pull$/.test(u.pathname)) { const records = down; down = []; return [200, { records, maxRev: records.length ? 9 : 0, more: false, tableMax: records.length ? 9 : 0 }]; }
    return null;
  });
  const go = async () => { await t.Sync.tick(); await settle(20); };
  const owed = () => JSON.stringify(t.Sync.pendingIds('meta'));
  try {
    await t.Sync.settleOwn();
    t.Sync.start({ onStatus() {} });
    await settle();
    // saved
    await t.DB.put('meta', { key: 'seeded', value: true });
    await t.DB.put('meta', awayRow('t1'));
    assert(owed() === JSON.stringify([AWAY]), 'the list of what is to be sent: ' + owed());
    // sent and answered
    await go();
    const went = pushed.filter((r) => r.store === 'meta');
    assert(went.length === 1 && went[0].id === AWAY && went[0].data.tap === 't1' && went[0].data.key === AWAY, 'what was sent: ' + JSON.stringify(went));
    assert(went[0].base === 0, 'a row made on this phone does not say so (base): ' + JSON.stringify(went[0]));
    assert(owed() === '[]', 'taken by the server and still to send: ' + owed());
    // pulled
    const theirs = Object.assign(awayRow('t2'), { state: 'back', by: 'u-sup', updatedAt: Date.now() + 1000 });
    down = [{ store: 'meta', id: AWAY, data: theirs, rev: 9, updatedAt: theirs.updatedAt }];
    await go();
    const got = await t.DB.get('meta', AWAY);
    assert(got && got.state === 'back' && got.by === 'u-sup', 'the server\'s row did not land: ' + JSON.stringify(got));
    // refused
    refuse = 'a gate check or a driver\'s report cannot be put away';
    await t.DB.put('meta', Object.assign({}, got, { state: 'away', tap: 't3' }));
    await go();
    const no = t.Sync.refused();
    assert(no.length === 1 && no[0].store === 'meta' && no[0].id === AWAY && no[0].reason === refuse, 'what Profile is given: ' + JSON.stringify(no));
    // and thrown away by its author: off both lists, off the device until the server's row is read again
    assert(await t.Sync.discard(no[0].key) === true && !t.Sync.refused().length && owed() === '[]', 'it could not be let go: ' + owed());
  } finally { t.stop(); }
});

/* =====================================================================================================================
 * THE WORKER: the real v2/sw.js on a device (the harness of test_v2_open_page.js), with the old app's cache on it
 * ===================================================================================================================== */
function serverFor(build) {
  return {
    build,
    answer(pathname) {
      const rel = (pathname === '/' || pathname === '/v2' || pathname === '/v2/') ? 'v2/index.html' : pathname.replace(/^\//, '');
      const full = path.join(ROOT, rel);
      if (!rel || rel.indexOf('..') >= 0 || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        return { status: 404, headers: [['Content-Type', 'application/json']], body: '{"error":"not found"}' };
      }
      let body = fs.readFileSync(full, 'utf8');
      if (rel === 'v2/index.html' || rel === 'v2/sw.js') body = body.split('__GS_BUILD__').join(build);
      const headers = [['Content-Type', 'text/plain']];
      if (rel.indexOf('v2/') === 0) headers.push(['X-GS-Build', build]);
      return { status: 200, headers, body };
    },
  };
}
class FakeRequest {
  constructor(input, init) {
    init = init || {};
    const src = typeof input === 'string' ? null : input;
    this.url = new URL(src ? src.url : input, SW_URL).href;
    this.method = init.method || (src && src.method) || 'GET';
    this.mode = init.mode || (src && src.mode) || 'cors';
    this.cache = init.cache || (src && src.cache) || 'default';
    this.credentials = init.credentials || (src && src.credentials) || 'same-origin';
    this.headers = new Headers(init.headers || (src && src.headers) || {});
  }
}
class FakeChannel {
  constructor() {
    const a = { onmessage: null }, b = { onmessage: null };
    a.postMessage = (m) => setTimeout(() => { if (b.onmessage) b.onmessage({ data: m }); }, 0);
    b.postMessage = (m) => setTimeout(() => { if (a.onmessage) a.onmessage({ data: m }); }, 0);
    this.port1 = a; this.port2 = b;
  }
}
/* IndexedDB as a worker uses it. `mode`: 'ok' | 'throws' (open throws) | 'errors' (open fails) | 'hangs' (open never
 * answers) | 'writeFails' (a put aborts its transaction). */
function fakeIDB() {
  const I = { dbs: new Map(), mode: 'ok' };
  I.open = function (name) {
    if (I.mode === 'throws') throw new Error('IndexedDB is not available here');
    const rq = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
    const mode = I.mode;
    setTimeout(() => {
      if (mode === 'hangs') return;
      if (mode === 'errors') { rq.error = new Error('open failed'); if (rq.onerror) rq.onerror({}); return; }
      let fresh = false;
      if (!I.dbs.has(name)) { I.dbs.set(name, new Map()); fresh = true; }
      const stores = I.dbs.get(name);
      const db = {
        createObjectStore(s) { if (!stores.has(s)) stores.set(s, new Map()); return {}; },
        close() {},
        transaction(s) {
          const st = stores.get(s);
          if (!st) throw new Error('NotFoundError: no object store ' + s);
          const t = { oncomplete: null, onerror: null, onabort: null, error: null };
          t.objectStore = () => ({
            get(key) { const q = { result: undefined, onsuccess: null, onerror: null }; setTimeout(() => { q.result = clone(st.get(key)); if (q.onsuccess) q.onsuccess({}); }, 0); return q; },
            put(value, key) {
              setTimeout(() => {
                if (I.mode === 'writeFails') { t.error = new Error('QuotaExceededError'); if (t.onabort) t.onabort({}); else if (t.onerror) t.onerror({}); return; }
                st.set(key, clone(value));
                if (t.oncomplete) t.oncomplete({});
              }, 0);
              return {};
            },
          });
          return t;
        },
      };
      rq.result = db;
      if (fresh && rq.onupgradeneeded) rq.onupgradeneeded({});
      if (rq.onsuccess) rq.onsuccess({});
    }, 0);
    return rq;
  };
  I.fact = (key) => { const db = I.dbs.get('garage-saathi-v2-worker'); const st = db && db.get('facts'); return st ? st.get(key) : undefined; };
  return I;
}

function device(build) {
  const d = { server: serverFor(build), idb: fakeIDB(), creates: [], fetched: [] };
  d.fetch = async function (input) {
    const url = new URL(typeof input === 'string' ? input : input.url, SW_URL);
    d.fetched.push(url.pathname + url.search);
    if (url.origin !== ORIGIN) throw new TypeError('cross-origin, in a test');
    const a = d.server.answer(url.pathname);
    return new Response(a.body, { status: a.status, headers: a.headers });
  };
  const store = new Map();
  const keyOf = (req) => { const u = new URL(typeof req === 'string' ? req : req.url, SW_URL); u.hash = ''; return u.href; };
  function cacheObj(name) {
    const m = store.get(name);
    return {
      async match(req) { const k = keyOf(req); const e = m.get(k); return e ? new Response(e.body, { status: e.status, headers: e.headers }) : undefined; },
      async put(req, res) { const body = await res.text(); m.set(keyOf(req), { status: res.status, headers: [...res.headers.entries()], body }); },
      async delete(req) { return m.delete(keyOf(req)); },
      async keys() { return [...m.keys()].map((u) => new FakeRequest(u)); },
    };
  }
  d.caches = {
    _store: store,
    async open(name) { if (!store.has(name)) { store.set(name, new Map()); d.creates.push(name); } return cacheObj(name); },
    async has(name) { return store.has(name); },
    async delete(name) { return store.delete(name); },
    keys() {                                          // `keysMode`: 'ok' | 'rejects' | 'hangs' (the cache store not answering)
      if (d.keysMode === 'rejects') return Promise.reject(new Error('the cache store is not available'));
      if (d.keysMode === 'hangs') return new Promise(() => {});
      return Promise.resolve([...store.keys()]);
    },
    async match(req, opts) {
      const names = opts && opts.cacheName ? (store.has(opts.cacheName) ? [opts.cacheName] : []) : [...store.keys()];
      for (const n of names) { const r = await cacheObj(n).match(req); if (r) return r; }
      return undefined;
    },
  };
  /* A cache as the OLD app's worker left it: its own name, and entries with the bodies given. */
  d.oldCache = (name, entries) => { store.set(name, new Map(Object.keys(entries).map((p) => [new URL(p, ORIGIN).href, { status: 200, headers: [], body: entries[p] }]))); };
  d.listed = (name) => (store.has(name) ? [...store.get(name).entries()].map(([u, e]) => u.replace(ORIGIN, '') + ' ' + e.body).sort() : null);
  d.clientsApi = { async matchAll() { return []; }, async claim() {}, async get() { return null; } };
  return d;
}

function worker(d) {
  const src = read('v2/sw.js').split('__GS_BUILD__').join(d.server.build);
  const handlers = {};
  const ctx = {
    location: new URL(SW_URL), URL, Response, Headers, Promise, Set, Map, Error, TypeError, JSON, console, Object, Array,
    setTimeout, clearTimeout, MessageChannel: FakeChannel, Request: FakeRequest,
    caches: d.caches, clients: d.clientsApi, fetch: d.fetch, indexedDB: d.idb,
    registration: { update: async () => {} },
    skipWaiting: async () => {},
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'v2/sw.js (build ' + d.server.build + ')' });
  return { build: d.server.build, handlers };
}
async function lifecycle(wk, type) {
  const waits = [];
  const e = { waitUntil(p) { waits.push(Promise.resolve(p)); } };
  (wk.handlers[type] || []).forEach((h) => h(e));
  try { await Promise.all(waits); return true; } catch (err) { return err; }
}
async function install(d, build) {
  d.server = serverFor(build);
  const wk = worker(d);
  const t0 = Date.now();
  const ok = await lifecycle(wk, 'install');
  return { wk, ok, ms: Date.now() - t0 };
}
/* One fetch event: whether the worker answered it (respondWith), or let it go to the network. */
function answers(wk, url, init) {
  let responded = false;
  const e = { request: new FakeRequest(url, init), clientId: 'c1', resultingClientId: 'c2', respondWith() { responded = true; }, waitUntil() {} };
  (wk.handlers.fetch || []).forEach((h) => h(e));
  return responded;
}

/* What the old app's cache held on the audit's PC after the owner's first sign-in (x4), less the bodies: the old app's
 * own files and its own pulls, and the answers to this app's pulls, which end `renew=1`. */
const OLD = 'garage-saathi-v149';
const OLD_ENTRIES = {
  '/': '<!doctype html><title>old app</title>',
  '/index.html': '<!doctype html><title>old app</title>',
  '/app.js': 'var oldApp = 1;',
  '/sync.js': 'var oldSync = 1;',
  '/roster': '{"users":[]}',
  '/health': '{"ok":true}',
  '/my/coaching': '{"notes":[]}',
  '/pull?since=0&deviceId=dev-abc1234': '{"records":["the old app\'s own pull"]}',
  '/pull?since=0&deviceId=dev-abc1234&store=meta%2Cusers': '{"records":["the old app\'s own deferred pull"]}',
  '/pull?since=0&deviceId=dev-abc1234&store=meta%2Cusers%2Cbuses%2Cparts%2Cjobcards%2Cdrivers&renew=1': '{"records":["the owner\'s crew"]}',
  '/pull?since=489&deviceId=dev-abc1234&store=meta%2Cusers%2Cbuses%2Cparts%2Cjobcards%2Cdrivers&renew=1': '{"records":["106 crew with a salary"]}',
  '/pull?since=0&deviceId=dev-abc1234&defer=gpsevents&renew=1': '{"records":["the owner\'s first page"]}',
  '/pull?since=2605&deviceId=dev-abc1234&renew=1': '{"records":[]}',
};
const THIS_APPS = Object.keys(OLD_ENTRIES).filter((p) => /[?&]renew=1(&|$)/.test(p));

check('the first install of this round removes from the old app\'s cache the answers to this app\'s pulls (they end renew=1), and nothing else: its files and its own pulls stay byte for byte', async () => {
  const d = device('C');
  d.oldCache(OLD, OLD_ENTRIES);
  const before = d.listed(OLD);
  const { ok } = await install(d, 'C');
  assert(ok === true, 'the install failed: ' + (ok && ok.message));
  const after = d.listed(OLD);
  const gone = before.filter((x) => after.indexOf(x) < 0).map((x) => x.split(' ')[0]).sort();
  assert(JSON.stringify(gone) === JSON.stringify(THIS_APPS.slice().sort()),
    'what left the old app\'s cache is not exactly this app\'s pull answers -- removed ' + JSON.stringify(gone));
  assert(after.every((x) => before.indexOf(x) >= 0), 'something in the old app\'s cache was changed rather than kept: ' + JSON.stringify(after.filter((x) => before.indexOf(x) < 0)));
  const fact = d.idb.fact('oldCopySwept');
  assert(fact && fact.removed === THIS_APPS.length, 'the sweep was not recorded as done, with what it removed: ' + JSON.stringify(fact));
});

check('once per device: a later install leaves the old app\'s cache alone, even an answer of this app\'s put there since', async () => {
  const d = device('C');
  d.oldCache(OLD, OLD_ENTRIES);
  await install(d, 'C');
  assert(!d.listed(OLD).some((x) => THIS_APPS.indexOf(x.split(' ')[0]) >= 0), 'the first install removed nothing, so there is no "once" to check');
  // A page of the build before this one, still open under the old app's worker, pulls once more before it moves.
  const late = '/pull?since=2610&deviceId=dev-abc1234&renew=1';
  (await d.caches.open(OLD)).put(new FakeRequest(late), new Response('{"records":["after the sweep"]}'));
  await settle();
  const mid = d.listed(OLD);
  const { ok } = await install(d, 'D');
  assert(ok === true, 'the second install failed: ' + (ok && ok.message));
  assert(JSON.stringify(d.listed(OLD)) === JSON.stringify(mid), 'the second install touched the old app\'s cache again');
});

check('if the fact cannot be read the sweep runs again, removing only the same; and the install is never failed, nor held up more than a few seconds', async () => {
  for (const mode of ['throws', 'errors', 'hangs', 'writeFails']) {
    const d = device('C');
    d.oldCache(OLD, OLD_ENTRIES);
    d.idb.mode = mode;
    const { ok, ms } = await install(d, 'C');
    assert(ok === true, 'with IndexedDB that ' + mode + ' the install failed: ' + (ok && ok.message));
    assert(ms < 4500, 'with IndexedDB that ' + mode + ' the install took ' + ms + ' ms');
    const left = d.listed(OLD).map((x) => x.split(' ')[0]);
    assert(left.length === Object.keys(OLD_ENTRIES).length - THIS_APPS.length && !left.some((p) => THIS_APPS.indexOf(p) >= 0),
      'with IndexedDB that ' + mode + ' the sweep did not remove exactly this app\'s answers: left ' + JSON.stringify(left));
  }
});

check('GUARD a sweep that cannot finish -- the cache store failing, or not answering at all -- neither fails the install nor holds it up past its bound', async () => {
  for (const mode of ['rejects', 'hangs']) {
    const d = device('C');
    d.oldCache(OLD, OLD_ENTRIES);
    d.keysMode = mode;
    const r = await Promise.race([install(d, 'C'), sleep(6000).then(() => null)]);
    assert(r, 'with a cache store that ' + mode + ' the install did not finish in 6 s');
    assert(r.ok === true, 'with a cache store that ' + mode + ' the install failed: ' + (r.ok && r.ok.message));
  }
});

check('GUARD the sweep creates no cache and touches no other: on a device with no old app\'s cache, nothing named as the old app names its own appears', async () => {
  const d = device('C');
  d.oldCache('garage-saathi-v2-B', { '/v2/index.html': 'build B' });
  d.oldCache('someone-else', { '/pull?since=0&renew=1': 'not the old app\'s cache' });
  const { ok } = await install(d, 'C');
  assert(ok === true, 'the install failed: ' + (ok && ok.message));
  const names = await d.caches.keys();
  assert(!names.some((n) => /^garage-saathi-v\d+$/.test(n)), 'a cache named as the old app names its own was created: ' + JSON.stringify(names));
  assert(d.listed('someone-else').length === 1 && d.listed('garage-saathi-v2-B').length === 1, 'a cache that is not the old app\'s was touched');
});

check('the new app\'s worker sends its data requests to the network: never answered from its cache, a navigation to one included, and never kept', async () => {
  const d = device('C');
  const { wk } = await install(d, 'C');
  for (const p of ['/v2/data/pull?since=0&deviceId=dev-1&renew=1', '/v2/data/my/coaching', '/v2/data/gps/fleet', '/v2/data/roster', '/v2/data/health']) {
    assert(!answers(wk, ORIGIN + p), 'the worker answered ' + p + ' itself');
    assert(!answers(wk, ORIGIN + p, { mode: 'navigate' }), 'the worker answered a navigation to ' + p + ' itself (with the app\'s document)');
  }
  const kept = [...d.caches._store.values()].some((m) => [...m.keys()].some((u) => u.indexOf('/v2/data/') >= 0));
  assert(!kept, 'an answer under /v2/data/ is in a cache');
});

check('GUARD the old app\'s own addresses and every POST still go to the network from the new app\'s worker, as before', async () => {
  const d = device('C');
  const { wk } = await install(d, 'C');
  for (const p of ['/pull?since=0&deviceId=dev-1', '/my/coaching', '/gps?busId=b1', '/challans?rc_no=x']) {
    assert(!answers(wk, ORIGIN + p), 'the worker answered the old app\'s ' + p + ' itself');
  }
  assert(!answers(wk, ORIGIN + '/v2/data/pull?since=0', { method: 'POST' }), 'the worker answered a POST');
  assert(!answers(wk, ORIGIN + '/push', { method: 'POST' }), 'the worker answered a POST to /push');
});

/* =================================================================================================================== */
(async () => {
  for (const c of cases) {
    if (ONLY && c.name.indexOf(ONLY) < 0) continue;
    ran++;
    try { await c.fn(); console.log('  ok    ' + c.name); }
    catch (e) { fails++; console.log('  FAIL  ' + c.name + '\n        ' + e.message); }
  }
  console.log('\n' + (ran - fails) + ' passed, ' + fails + ' failed (' + ROOT + ')');
  process.exit(fails ? 1 : 0);
})();
