/* The new app keeps its own sync state, and the old app's is the old app's.
 * Run: node test_v2_own_state.js   (no browser; exits non-zero on any failure)
 *
 * WHY (the owner's hold, 23 Nov 2026). The old app stays in daily use at /index.html until the new one can do what
 * it does (audit D1-D3), so both run on the same office PCs, in turn. They keep their records in separate databases
 * but kept their sync state under the SAME names in the browser: one "to send" list, one cursor, one session, one
 * back-off. So on a PC that used both, each app dropped or sent the other's unsent work and walked the other's cursor
 * past records it never fetched (STAGE-1-FIXES.md, decision 1). The rule now:
 *
 *   - the new app reads and writes sync state only under names of its own, and never writes a name the old app's
 *     sync engine uses (they are read out of the old app's own sync.js below, so a name it gains is covered too);
 *   - the first time this build opens on a device it takes, ONCE, what of the shared state is its own: every key on
 *     the shared list whose record its own database holds (exactly what it would have sent from that list before),
 *     the photos it queued itself, the session only when it is for the person its copy was fetched for, the cursor
 *     where it stood -- and nothing of the old app's is moved, emptied or sent;
 *   - the records the old app's sync walked the shared cursor past are fetched again, once, in the background, one
 *     page a tick, without the screens going back to "loading".
 *
 * What is under test is the real v2/db.js and v2/sync.js, loaded the way a page loads them, against a fake server and
 * an in-memory IndexedDB (the fakes of test_v2_pull_scope.js).
 */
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

/* The old app's sync names, from the old app's own engine. */
const V1_NAMES = (() => {
  const src = fs.readFileSync(path.join(ROOT, 'sync.js'), 'utf8');
  const set = new Set();
  let m;
  const re = /\bls\.(?:getItem|setItem|removeItem)\(\s*'([^']+)'/g;
  while ((m = re.exec(src))) set.add(m[1]);
  const v = /const V = '([^']+)'/g;
  while ((m = v.exec(src))) set.add(m[1]);
  return [...set].sort();
})();

/* ---- an IndexedDB, as test_v2_pull_scope.js has it, plus indexedDB.databases() --------------------------------- */
function newIDB(databases) {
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
  const idb = {
    open(name, v) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      setTimeout(() => {
        req.result = db;
        if (v > version) { version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } }); }
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    },
  };
  if (databases !== null) idb.databases = databases || (async () => [{ name: 'garage-saathi', version: 29 }, { name: 'garage-saathi-v2', version: 29 }]);
  return { stores, idb };
}

/* ---- the page ---------------------------------------------------------------------------------------------------
 * `store` is the browser's localStorage; pass the same object again to load the page a second time on one device.
 * The fake server keeps rows [{ store, id, rev, data }] and pages them by rev, `page` to a page. */
function load(store, o) {
  o = o || {};
  const idb = newIDB(o.databases);
  const writes = [];
  const ls = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { writes.push(String(k)); store[k] = String(v); },
    removeItem: (k) => { writes.push(String(k)); delete store[k]; },
  };
  const timers = new Set();
  const server = { rows: o.rows || [], page: o.page || 600, pulls: [], pushes: [], answer: null };
  const res = (status, body) => ({
    ok: status >= 200 && status < 300, status,
    json: async () => body,
    clone: () => ({ json: async () => body }),
    headers: { get: () => null },
  });
  const who = (opts) => String((opts && opts.headers && opts.headers.Authorization) || '').replace(/^Bearer /, '').split('.')[0];
  const sandbox = {
    console, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error, URL,
    indexedDB: idb.idb,
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; },
    clearTimeout: (id) => { timers.delete(id); return clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; },
    clearInterval: (id) => { timers.delete(id); return clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    AbortController: undefined,
    PullApply: require('./v2/pullapply.js'),
    async fetch(url, opts) {
      const u = String(url);
      if (server.answer) { const a = server.answer(u, opts); if (a) return res(a.status, a.body); }
      if (u.indexOf('/pull') >= 0) {
        const since = Number((/[?&]since=(\d+)/.exec(u) || [])[1] || 0);
        const only = /[?&]store=([^&]+)/.exec(u), defer = /[?&]defer=([^&]+)/.exec(u);
        const inStores = only ? decodeURIComponent(only[1]).split(',') : null;
        const outStores = defer ? decodeURIComponent(defer[1]).split(',') : [];
        server.pulls.push({ since, who: who(opts), only: !!only, stores: inStores ? inStores.join(',') : '', defer: decodeURIComponent((/[?&]defer=([^&]*)/.exec(u) || [])[1] || '') });
        const all = server.rows.filter((r) => r.rev > since && (!inStores || inStores.indexOf(r.store) >= 0)
          && outStores.indexOf(r.store) < 0).sort((a, b) => a.rev - b.rev);
        const page = all.slice(0, server.page);
        const tableMax = server.rows.reduce((m, r) => Math.max(m, r.rev), 0);
        return res(200, { records: page.map((r) => ({ store: r.store, id: r.id, rev: r.rev, data: clone(r.data), updatedAt: r.data.updatedAt })),
          maxRev: page.length ? page[page.length - 1].rev : Math.max(since, tableMax), more: all.length > page.length, tableMax });
      }
      if (u.indexOf('/push') >= 0) {
        const b = JSON.parse(opts.body);
        server.pushes.push({ who: who(opts), records: b.records });
        return res(200, { ok: true, applied: b.records.length, rejected: 0, refused: [], maxRev: 0 });
      }
      if (u.indexOf('/upload') >= 0) return res(200, { url: 'https://photos.example/p.jpg' });
      if (u.indexOf('/auth/login') >= 0) {
        const b = JSON.parse(opts.body);
        return res(200, { token: b.userId + '.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig',
          user: { id: b.userId, name: b.userId, role: 'owner' } });
      }
      return res(200, { ok: true });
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
    server, store, writes, sandbox,
    DB: vm.runInContext('DB', ctx),
    Sync: vm.runInContext('Sync', ctx),
    stopTimers: () => { timers.forEach((id) => { clearTimeout(id); clearInterval(id); }); timers.clear(); },
  };
}
/* Boot.start() runs this before anything else; a build without it is judged on what it does without it. */
const settleOwn = async (h) => { if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn(); };
const settle = async (n = 80) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
async function until(cond, what) {
  for (let i = 0; i < 600; i++) { if (await cond()) return true; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error('timed out waiting for ' + what);
}
const EXP = Math.floor(Date.now() / 1000) + 6 * 3600;
const tok = (uid) => uid + '.' + EXP + '.sig';
const T0 = Date.now() - 86400000;
const card = (id, extra) => Object.assign({ id, busId: 'b1', problem: 'Brake noise', status: 'open', updatedAt: T0 }, extra || {});
const vendor = (id, at, name) => ({ id, name: name || ('Vendor ' + id), updatedAt: at || T0 });
const sharedOf = (s) => { const o = {}; V1_NAMES.forEach((k) => { if (Object.prototype.hasOwnProperty.call(s, k)) o[k] = s[k]; }); return JSON.stringify(o); };
const v1Writes = (h) => h.writes.filter((k) => V1_NAMES.indexOf(k) >= 0);
const parse = (s, k, d) => { try { const v = JSON.parse(s[k]); return v == null ? d : v; } catch (e) { return d; } };

/* State as the old app leaves it on a PC where this app never ran: its list, its photo, its session, its cursor, its
 * back-off, its one-time jobs done. */
function oldAppState() {
  return {
    token: tok('u-owner'), syncActor: 'u-owner',
    outbox: JSON.stringify(['vendors|v-old', 'jobcards|j-old']),
    outboxBy: JSON.stringify({ 'vendors|v-old': 'u-owner', 'jobcards|j-old': 'u-owner' }),
    quarantine: JSON.stringify({ 'jobcards|j-old': { at: 1, status: 403, reason: 'refused' } }),
    photoQueue: JSON.stringify({ 'jobcards|j-old|photos': 'data:image/png;base64,T0xE' }),
    lastRev: '50', lastRevDeferred: '50', tableMax: '50', pullScope: 'full:v2',
    pullSkips: JSON.stringify({ 'parts|p-bad': { tries: 1, rev: 7 } }),
    syncPauseUntil: String(Date.now() + 120000), lastSyncAt: String(Date.now() - 60000),
    lastSyncError: 'pull 500', lastSyncErrorAt: String(Date.now() - 60000),
    clockOffset: '1234', featureFlags: JSON.stringify(['flagA']), deviceId: 'dev-shared',
    syncHeal_pullPaging_v1: '1', syncBackfill_compdefvendtrip_v1: '1',
  };
}

(async () => {
  check('the old app\'s sync names were read out of its own engine', V1_NAMES.length >= 20 && V1_NAMES.indexOf('outbox') >= 0
    && V1_NAMES.indexOf('token') >= 0 && V1_NAMES.indexOf('lastRev') >= 0 && V1_NAMES.indexOf('syncHeal_pullPaging_v1') >= 0,
  'found ' + JSON.stringify(V1_NAMES));

  /* 1. A PC where only the old app ever ran. */
  {
    const s = oldAppState();
    const before = sharedOf(s);
    const h = load(s);
    await settleOwn(h);
    h.Sync.start({});
    await settle(200);
    check('1. a PC that only ran the old app: nothing of the old app\'s sync state is changed', sharedOf(s) === before,
      'before ' + before + '\n        after  ' + sharedOf(s));
    check('...nothing of it is written at all', !v1Writes(h).length, 'wrote ' + JSON.stringify(v1Writes(h)));
    check('...its "to send" list is not this app\'s: none of it is on this app\'s list', parse(s, 'v2Outbox', []).length === 0
      && Object.keys(parse(s, 'v2Quarantine', {})).length === 0 && Object.keys(parse(s, 'v2PhotoQueue', {})).length === 0,
    'this app took ' + s.v2Outbox + ' / ' + s.v2Quarantine + ' / ' + s.v2PhotoQueue);
    check('...its session is not this app\'s: nobody is signed in here, and nothing is asked of the server',
      !s.v2Token && !s.v2SyncActor && h.Sync.info().authed === false && h.server.pulls.length === 0 && h.server.pushes.length === 0,
      'v2Token ' + s.v2Token + ', authed ' + h.Sync.info().authed + ', pulls ' + h.server.pulls.length + ', pushes ' + h.server.pushes.length);
    check('...its cursor and its back-off are not this app\'s: this app starts from nothing',
      h.Sync.info().lastRev === 0 && !s.v2LastRev && !s.v2SyncPauseUntil && h.Sync.info().lastSyncAt === null && !s.v2Reread,
      JSON.stringify({ lastRev: h.Sync.info().lastRev, v2LastRev: s.v2LastRev, pause: s.v2SyncPauseUntil, at: h.Sync.info().lastSyncAt, reread: s.v2Reread }));
    check('...what is the same for both on one device carries over: the device id, the clock, the flags, the one-time jobs done',
      s.v2DeviceId === 'dev-shared' && h.Sync.info().deviceId === 'dev-shared' && s.v2ClockOffset === '1234'
      && s.v2FeatureFlags === JSON.stringify(['flagA']) && h.Sync.flagOn('flagA') && s.v2SyncHeal_pullPaging_v1 === '1'
      && s.v2SyncBackfill_compdefvendtrip_v1 === '1',
    JSON.stringify({ id: s.v2DeviceId, clock: s.v2ClockOffset, flags: s.v2FeatureFlags, heal: s.v2SyncHeal_pullPaging_v1 }));
    // Somebody signs in on this app on that PC, and it syncs: the old app's work is still the old app's to send.
    h.server.rows = [{ store: 'vendors', id: 'v-srv', rev: 60, data: vendor('v-srv') }];
    const r = await h.Sync.login('u-owner', '0000');
    await until(() => h.Sync.info().lastRev === 60 && h.Sync.info().status === 'synced', 'this app\'s first sync');
    await settle(100);
    const sentIds = [].concat.apply([], h.server.pushes.map((p) => p.records.map((x) => x.store + '|' + x.id)));
    check('...and once somebody signs in here and it syncs, the old app\'s list, photo, session and cursor are still exactly as it left them, '
      + 'and none of its work went out from here', !!r.user && sharedOf(s) === before && !v1Writes(h).length
      && sentIds.indexOf('vendors|v-old') < 0 && sentIds.indexOf('jobcards|j-old') < 0,
    JSON.stringify({ signedIn: !!r.user, sent: sentIds, wrote: v1Writes(h) }) + '\n        after ' + sharedOf(s));
    h.stopTimers();
  }

  /* 2. A PC where only this app ran (the live one, at "/", which kept its state under the shared names). */
  {
    const s = {
      v2ReplicaFor: 'u-owner', token: tok('u-owner'), syncActor: 'u-owner',
      outbox: JSON.stringify(['jobcards|j-mine']), outboxBy: JSON.stringify({ 'jobcards|j-mine': 'u-owner' }),
      photoQueue: JSON.stringify({ 'jobcards|j-mine|billPhotos': 'data:image/png;base64,TUlORQ' }),
      lastRev: '50', lastRevDeferred: '50', tableMax: '50', pullScope: 'full:v2', clockOffset: '0',
      syncHeal_pullPaging_v1: '1', syncBackfill_compdefvendtrip_v1: '1',
      v2ReadAgain: '1',                        // what every copy reads again once is case 8's; here, the hand-over's own rule
    };
    const before = sharedOf(s);
    const h = load(s, { databases: async () => [{ name: 'garage-saathi-v2', version: 29 }],
      rows: [{ store: 'jobcards', id: 'j-mine', rev: 10, data: card('j-mine') }] });
    await h.DB.putRaw('jobcards', card('j-mine', { problem: 'Brake noise, pads changed', billPhotos: ['data:image/png;base64,TUlORQ'], updatedAt: T0 + 5000 }));
    await settleOwn(h);
    check('2. a PC that only ran this app: its session carries over, for the person its copy was fetched for',
      s.v2Token === tok('u-owner') && s.v2SyncActor === 'u-owner' && h.Sync.info().authed === true,
      JSON.stringify({ token: s.v2Token, actor: s.v2SyncActor }));
    check('...its unsent change and the photo it queued are on its own list', JSON.stringify(parse(s, 'v2Outbox', [])) === '["jobcards|j-mine"]'
      && parse(s, 'v2OutboxBy', {})['jobcards|j-mine'] === 'u-owner' && !!parse(s, 'v2PhotoQueue', {})['jobcards|j-mine|billPhotos'],
    JSON.stringify({ outbox: s.v2Outbox, by: s.v2OutboxBy, photos: s.v2PhotoQueue }));
    check('...its cursor stands where it stood, so nothing on screen goes back to loading', h.Sync.info().lastRev === 50
      && h.Sync.info().tableMax === 50 && h.Sync.info().complete === true, JSON.stringify(h.Sync.info()));
    h.Sync.start({});
    await until(() => h.server.pushes.length >= 1 && h.Sync.info().pending === 0, 'the push');
    await settle(200);
    const sent = h.server.pushes.map((p) => p.who + ':' + p.records.map((r) => r.store + '|' + r.id).join(','));
    check('...and it is sent, under the person who made it', h.server.pushes.some((p) => p.who === 'u-owner' && p.records.some((r) => r.id === 'j-mine'
      && /pads changed/.test(r.data.problem))), 'pushes ' + JSON.stringify(sent));
    check('...the shared names are left exactly as they were, though this app ran on them', sharedOf(s) === before && !v1Writes(h).length,
      'wrote ' + JSON.stringify(v1Writes(h)) + '\n        after ' + sharedOf(s));
    /* The stores this build has and the one that filled this copy did not are read from their beginning, each by its own name (8). */
    check('...and where the old app never ran there is nothing to fetch again: no second read from the start',
      !h.server.pulls.some((p) => p.since === 0 && !p.only) && !s.v2Reread, 'pulls ' + JSON.stringify(h.server.pulls) + ', v2Reread ' + s.v2Reread);
    h.stopTimers();

    /* 4. Once per device. This app's own list has moved on since; opened again, nothing is copied over it. */
    const h2 = load(s, { databases: async () => [{ name: 'garage-saathi-v2', version: 29 }] });
    s.v2Outbox = JSON.stringify(['vendors|v-later']);
    s.outbox = JSON.stringify(['jobcards|j-mine', 'vendors|v-from-old-app-since']);   // the old app saved again meanwhile
    h2.stopTimers();
    const h3 = load(s, { databases: async () => [{ name: 'garage-saathi-v2', version: 29 }] });
    await h3.DB.putRaw('vendors', vendor('v-later', T0 + 9000));
    await settleOwn(h3);
    check('4. the hand-over happens once: opened again, this app\'s own list is its own, and the old app\'s later work is not taken',
      JSON.stringify(parse(s, 'v2Outbox', [])) === '["vendors|v-later"]' && h3.Sync.info().pending === 1,
      'v2Outbox ' + s.v2Outbox + ', pending ' + h3.Sync.info().pending);
    h3.stopTimers();
  }

  /* 3. A PC where both ran: the old app signed in last, as somebody else; both lists in the one shared list. */
  {
    const s = {
      v2ReplicaFor: 'u-sup', token: tok('u-owner'), syncActor: 'u-owner',
      outbox: JSON.stringify(['jobcards|j-mine', 'vendors|v-old', 'jobcards|j-other']),
      outboxBy: JSON.stringify({ 'jobcards|j-mine': 'u-sup', 'vendors|v-old': 'u-owner', 'jobcards|j-other': 'u-owner' }),
      quarantine: JSON.stringify({ 'vendors|v-old': { at: 1, status: 403, reason: 'refused' } }),
      photoQueue: JSON.stringify({ 'jobcards|j-mine|billPhotos': 'data:image/png;base64,TUlORQ',
        'jobcards|j-other|photos': 'data:image/png;base64,T1RIRVI' }),
      lastRev: '50', lastRevDeferred: '50', tableMax: '50', pullScope: 'full:v2', clockOffset: '0',
      syncHeal_pullPaging_v1: '1', syncBackfill_compdefvendtrip_v1: '1',
    };
    const before = sharedOf(s);
    const h = load(s);
    await h.DB.putRaw('jobcards', card('j-mine', { billPhotos: ['data:image/png;base64,TUlORQ'], updatedAt: T0 + 5000 }));
    await h.DB.putRaw('jobcards', card('j-other', { photos: ['https://photos.example/already.jpg'] }));
    await settleOwn(h);
    check('3. a PC that ran both: the old app\'s sign-in, of somebody else, is not this app\'s session',
      !s.v2Token && !s.v2SyncActor && h.Sync.info().authed === false, JSON.stringify({ token: s.v2Token, actor: s.v2SyncActor }));
    const mine = parse(s, 'v2Outbox', []).slice().sort();
    check('...of the one shared list, this app takes what it would have sent from it: the keys whose record its own copy holds',
      JSON.stringify(mine) === JSON.stringify(['jobcards|j-mine', 'jobcards|j-other']) && !parse(s, 'v2Quarantine', {})['vendors|v-old'],
      'v2Outbox ' + s.v2Outbox + ', v2Quarantine ' + s.v2Quarantine);
    check('...and of the photos, only the one it queued itself (its own copy carries it)',
      JSON.stringify(Object.keys(parse(s, 'v2PhotoQueue', {}))) === '["jobcards|j-mine|billPhotos"]', 'v2PhotoQueue ' + s.v2PhotoQueue);
    check('...and leaves the old app\'s list, photos, session and cursor exactly as they were', sharedOf(s) === before && !v1Writes(h).length,
      'wrote ' + JSON.stringify(v1Writes(h)));
    h.stopTimers();
  }

  /* 5. Everything this engine does in a working day, and not one write to a name of the old app's. */
  {
    const s = {};
    const h = load(s, { rows: [{ store: 'vendors', id: 'v1', rev: 3, data: vendor('v1') }] });
    await settleOwn(h);
    h.Sync.start({});
    const r = await h.Sync.login('u-owner', '0000');
    await until(() => h.Sync.info().lastRev === 3, 'the first sync');
    h.Sync.setActor('u-owner');
    await h.DB.put('vendors', vendor('v2', Date.now(), 'Saved here'));
    await until(() => h.server.pushes.length >= 1, 'the push');
    // A 500 (the server's trouble), then a sign-in that clears it, then a 429 (the server asks for a pause).
    h.server.answer = (u) => (u.indexOf('/pull') >= 0 ? { status: 500, body: {} } : null);
    await until(async () => { await h.Sync.tick(); return s.syncFailKind === 'error'; }, 'the 500 to be recorded');
    const errored = !!s.v2LastSyncError;
    h.server.answer = null;
    await h.Sync.login('u-owner', '0000');
    await until(() => !s.syncFailKind && h.Sync.info().status === 'synced', 'the sign-in to clear the failure');
    h.server.answer = (u) => (u.indexOf('/pull') >= 0 ? { status: 429, body: { retryAfterSec: 5 } } : null);
    await until(async () => { await h.Sync.tick(); return s.syncFailKind === 'throttled'; }, 'the 429 to be recorded');
    const paused = Number(s.v2SyncPauseUntil || 0) > Date.now();
    h.server.answer = null;
    h.Sync.setUrl('https://sync.example');
    h.Sync.setUrl('');
    await h.Sync.reset(); await settle(40);
    h.Sync.queuePhoto('vendors', 'v2', 'photo', 'data:image/png;base64,UA');
    h.Sync.logout();
    h.Sync.setActor('');
    await settle(40);
    check('5. a working day -- sign in, sync, save, a 429, a 500, a server address set and cleared, a re-read, a photo, sign out -- '
      + 'writes no name of the old app\'s', !!r.user && paused && errored && !v1Writes(h).length && !!h.writes.length,
    JSON.stringify({ signedIn: !!r.user, paused, errored, oldNamesWritten: v1Writes(h), written: [...new Set(h.writes)] }));
    h.stopTimers();
  }

  /* 6. The records the old app's sync walked the shared cursor past: fetched again, once, behind the screens. */
  {
    const s = {
      v2ReplicaFor: 'u-owner', token: tok('u-owner'), syncActor: 'u-owner', outbox: '[]',
      lastRev: '30', lastRevDeferred: '30', tableMax: '30', pullScope: 'full:v2', clockOffset: '0',
      syncHeal_pullPaging_v1: '1', syncBackfill_compdefvendtrip_v1: '1',
    };
    const rows = [
      { store: 'vendors', id: 'v5', rev: 5, data: vendor('v5', T0 + 5, 'Fetched by the old app only') },
      { store: 'vendors', id: 'v20', rev: 20, data: vendor('v20', T0 + 20, 'Renamed, fetched by the old app only') },
      { store: 'vendors', id: 'v35', rev: 35, data: vendor('v35', T0 + 35, 'New since') },
    ];
    const h = load(s, { rows, page: 1 });
    await h.DB.putRaw('vendors', vendor('v20', T0 + 1, 'Old name'));
    await settleOwn(h);
    // Somebody saves a record on another device between this tick's own pull and its re-read page: the page then
    // carries a newer table end than this app's own cursor has reached.
    let arrived = false;
    h.server.answer = (u) => {
      const since = Number((/[?&]since=(\d+)/.exec(u) || [])[1]);
      if (!arrived && u.indexOf('/pull') >= 0 && since < 30) {
        arrived = true;
        h.server.rows.push({ store: 'vendors', id: 'v40', rev: 40, data: vendor('v40', T0 + 40, 'Saved elsewhere meanwhile') });
      }
      return null;
    };
    const plan = [];
    const filling = [];
    for (let i = 0; i < 6; i++) {
      const n = h.server.pulls.length;
      await h.Sync.tick();
      await settle(20);
      plan.push(h.server.pulls.slice(n).map((p) => p.since));
      const i2 = h.Sync.info();
      filling.push(!(i2.tableMax > 0 && i2.lastRev >= i2.tableMax));
    }
    const v5 = await h.DB._rawGet('vendors', 'v5');
    const v20 = await h.DB._rawGet('vendors', 'v20');
    check('6. what the shared cursor walked past is fetched again: a record this copy never had, and a newer copy of one it had',
      !!v5 && !!v20 && v20.name === 'Renamed, fetched by the old app only', JSON.stringify({ v5: !!v5, v20: v20 && v20.name }));
    const reread = plan.map((p) => p.filter((x) => x < 30));
    check('...one page a tick, from the start up to where the cursor stood, and then no more',
      JSON.stringify(reread) === JSON.stringify([[0], [5], [20], [], [], []]) && !s.v2Reread,
      'the pulls of each tick, by `since`: ' + JSON.stringify(plan) + ', v2Reread ' + s.v2Reread);
    check('...while this app\'s own cursor never went back, so no screen went back to "loading" -- not even when a record was saved '
      + 'elsewhere between a tick\'s own pull and its re-read page', arrived && filling.every((f) => !f) && h.Sync.info().lastRev === 40
      && !!(await h.DB._rawGet('vendors', 'v40')),
    'filling by tick ' + JSON.stringify(filling) + ', lastRev ' + h.Sync.info().lastRev + ', the record saved meanwhile arrived ' + arrived);
    h.stopTimers();
  }

  /* 7. A rewind of the cursor fetches everything anyway, so it ends the re-read. */
  {
    const s = { v2ReplicaFor: 'u-owner', token: tok('u-owner'), lastRev: '30', lastRevDeferred: '30', tableMax: '30', outbox: '[]',
      syncHeal_pullPaging_v1: '1', syncBackfill_compdefvendtrip_v1: '1' };
    // Records behind the cursor and a page of one, so the re-read cannot simply run out by itself here.
    const h = load(s, { rows: [5, 10, 20].map((n) => ({ store: 'vendors', id: 'v' + n, rev: n, data: vendor('v' + n, T0 + n) })), page: 1 });
    await settleOwn(h);
    const had = !!s.v2Reread && !!h.Sync.info().reread;
    const refetch = h.Sync.reset();             // the rewind itself is immediate; the refetch it starts follows
    const ended = !s.v2Reread && !h.Sync.info().reread;
    await refetch;
    await settle(40);
    check('7. a re-read is set up on a device whose cursor the old app shared, and a rewind of the cursor ends it at once',
      had && ended && !s.v2Reread, 'set up ' + had + ', ended by the rewind ' + ended + ', after the refetch ' + s.v2Reread);
    h.stopTimers();
    // A sign-in that widens what this device may read rewinds the cursor as well, and ends it the same way.
    const s2 = Object.assign({}, s, { pullScope: 'redacted:v2' });
    delete s2.v2Reread; delete s2.v2OwnState;
    Object.keys(s2).filter((k) => /^v2(?!ReplicaFor)/.test(k)).forEach((k) => delete s2[k]);
    const h2 = load(s2, { rows: [5, 10, 20].map((n) => ({ store: 'vendors', id: 'v' + n, rev: n, data: vendor('v' + n, T0 + n) })), page: 1 });
    await settleOwn(h2);
    const had2 = !!s2.v2Reread;
    const r2 = await h2.Sync.login('u-owner', '0000');
    await settle(40);
    check('...and so does a sign-in that widens what this device may read', !!r2.user && had2 && !s2.v2Reread && !h2.Sync.info().reread,
      'set up ' + had2 + ', after the sign-in ' + s2.v2Reread);
    h2.stopTimers();
  }

  /* 8. ONCE FOR EACH PERSON'S COPY, what an earlier build left wrong on it is read again: a record its server's pull had
   * passed over, and one this device kept its own copy of because its clock ran ahead. */
  {
    const s = { v2OwnState: '{"settled":true}', v2ReplicaFor: 'u-owner', v2Token: tok('u-owner'), v2SyncActor: 'u-owner', v2Outbox: '[]',
      v2LastRev: '30', v2LastRevDeferred: '30', v2TableMax: '30', v2PullScope: 'full:v2', v2ClockOffset: '0',
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1' };
    const rows = [
      { store: 'vendors', id: 'v5', rev: 5, data: vendor('v5', T0 + 5, 'Passed over') },
      { store: 'vendors', id: 'v20', rev: 20, data: vendor('v20', T0 + 20, 'Renamed by the office') },
    ];
    const days = [];
    for (const day of ['the first opening', 'the next']) {
      const h = load(s, { rows, page: 1 });
      if (!days.length) await h.DB.putRaw('vendors', vendor('v20', T0 + 600000, 'Old name, stamped ten minutes ahead'));
      h.Sync.start({});
      let fell = false;
      for (let i = 0; i < 5; i++) { await h.Sync.tick(); await settle(20); fell = fell || !h.Sync.info().complete; }
      const v20 = await h.DB._rawGet('vendors', 'v20');
      days.push({ again: h.server.pulls.filter((p) => p.since < 30), v5: !!(await h.DB._rawGet('vendors', 'v5')), v20: v20 && v20.name, fell, lastRev: h.Sync.info().lastRev, left: s.v2Reread });
      h.stopTimers();
    }
    const [one, two] = days;
    check('8. a copy an earlier build left wrong: both records are right at the first opening of this one', one.v5 && one.v20 === 'Renamed by the office', JSON.stringify(one));
    check('...a page a tick, without the GPS events, and nothing on the screen went back to "loading"',
      JSON.stringify(one.again.filter((p) => !p.only).map((p) => [p.since, p.defer])) === '[[0,"gpsevents"],[5,"gpsevents"]]' && !one.fell && one.lastRev === 30 && !one.left, JSON.stringify(one));
    /* This copy keeps no list of the stores it was filled with: it was filled before insurance, by a build that went past these two, and hazri. */
    check('...the three stores new since that build are each read once from their beginning, and no other',
      JSON.stringify(one.again.filter((p) => p.only).map((p) => [p.stores, p.since]).sort()) === '[["claimnotes",0],["hazri",0],["policies",0]]'
        && ['policies', 'claimnotes', 'hazri'].every((n) => parse(s, 'v2Stores', []).indexOf(n) >= 0), JSON.stringify({ again: one.again, stores: s.v2Stores }));
    check('...and never again', two.again.length === 0, JSON.stringify(two.again));
  }

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log(' FAIL the harness itself: ' + (e && e.stack || e)); process.exit(1); });
