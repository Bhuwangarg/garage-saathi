/* Garage Saathi v2 -- the sync engine alone, several devices against the real server, on a clock that moves only when a
 * check moves it. Not a check itself (no `test_` prefix, so scripts/run-tests.py does not run it); test_sync_sendings.js,
 * test_sync_tabs.js and test_sync_days.js are what use it.
 *
 * WHAT IS REAL. The server is sync_server.py of the tree, on loopback, answering HTTP. A device's page is v2/db.js,
 * v2/pullapply.js and v2/sync.js of the tree, in a window of their own, started as the app starts them (Sync.start): its
 * own timers send 600 ms after a save, ask every four seconds, give a request up after 15 or 25 s and wait after a
 * failure. v2_seam_kit.js runs the whole page, in real time; this one runs hours in a second, which is what the days
 * on a bad line are made of: an answer lost, a request that lands after the phone gave it up, a page closed in between.
 *
 * WHAT IS NOT. IndexedDB is in memory, one transaction after another, on the device's disk: a page can be closed (what
 * it had not committed is undone, as a browser does) and another opened on what it left, and two tabs share it. The
 * clock is the kit's: `world.run(ms)` moves it from one thing due to the next -- a timer, a request arriving, an answer
 * back -- and the server reads the same clock; a device's own is that and `skew`. Nothing is random but what a check
 * draws from its own seed, so a day runs the same way every time.
 *
 * A world is a server database of its own with nothing in it but its people. A device's line:
 *   up, down      how long a request and its answer take (ms, or a function asked each time)
 *   loseAnswer    that many pushes from now are taken by the server and their answers never come back
 *   neverArrives  that many pushes from now never reach the server
 *   online        false: nothing goes out
 *   onSend        asked with each push before it goes: what it returns, { status, body }, is the answer and the server
 *                 never sees it; what it throws is the line's fault
 *   onUpload      asked with each picture it sends: what it returns, { status, body }, is the answer. With none, no
 *                 picture ever gets there, and it waits on the phone
 * and what it has seen: `sent` [{ n, at, took, status, records, answer }], its pushes as the server had them, `n` their
 * order there; `pulled`, what it asked to pull; `told`, the reasons it was given for what was not accepted.
 *
 * Every login gets a session made on the throwaway server; no PIN is made, printed or needed. d.signIn(uid) is somebody
 * else signing in on the same page, on the copy of their own the device gives them.
 *
 * Env, for proving a check can fail and for comparing builds (P is the suite's prefix):
 *   P_PORT     the server's port (0: one the system picks)
 *   P_SERVER   another tree, for its sync_server.py P_CLIENT   another tree, for its v2/
 *   P_ONLY     a pattern: the cases to run          P_LOG=1    every push and its answer, as it happens */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const vm = require('vm');
const GUARD = require('./v2_proc_guard.js');

const PY = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
const START = Date.UTC(2026, 11, 22, 6, 0);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
/* Two values the same, whatever order their keys were written in, and no value the same as null. */
const canon = (v) => JSON.stringify(v === undefined ? null : v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.keys(x).sort().reduce((o, n) => { o[n] = x[n]; return o; }, {}) : x));
const same = (a, b) => canon(a) === canon(b);
const turn = () => new Promise((r) => setImmediate(r));
/* A small seeded generator (mulberry32): the same seed, the same day. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---- the server --------------------------------------------------------------------------------------------------
 * One database a world (X-Db), copied from one with only the people in it; its clock is the world's (X-Clock); X-As is
 * who asks. Three questions of the kit's own, /kit/new, /kit/row and /kit/push (records as somebody's device would send
 * them, without a device). */
const SERVER_PY = `
import json, os, shutil, sys
root, port, work, people = os.path.abspath(sys.argv[1]), int(sys.argv[2]), os.path.abspath(sys.argv[3]), json.loads(sys.argv[4])
${GUARD.PY_PARENT_WATCH}sys.path.insert(0, root)
os.chdir(work)
import sync_server as S
from http.server import HTTPServer
from urllib.parse import parse_qs, urlparse
CLOCK = [int(sys.argv[5])]
S.now_ms = lambda: CLOCK[0]
S.bootstrap()
c = S.db()
for uid, role in people:
    c.execute("INSERT OR REPLACE INTO users(id,name,role,salt,pin_hash) VALUES (?,?,?,?,?)", (uid, uid, role, "kit-" + uid, "x"))
c.commit(); c.close()
BLANK, ROLE = S.DB, dict(people)
SESSION = {u: S._make_token(u, "kit-" + u) for u in ROLE}
class H(S.Handler):
    def log_message(self, *a):
        pass
    def parse_request(self):
        ok = S.Handler.parse_request(self)
        if ok:
            name, clock, who = self.headers.get("X-Db"), self.headers.get("X-Clock"), self.headers.get("X-As")
            S.DB = os.path.join(work, name + ".db") if name else BLANK
            if clock:
                CLOCK[0] = int(clock)
            if who:
                self.headers["Authorization"] = "Bearer " + SESSION[who]
        return ok
    def do_GET(self):
        if self.path == "/kit/new":
            shutil.copyfile(BLANK, S.DB)
            return self._send(200, {"ok": True})
        if self.path == "/kit/gone":
            for end in ("", "-wal", "-shm"):
                if S.DB != BLANK and os.path.exists(S.DB + end):
                    os.unlink(S.DB + end)
            return self._send(200, {"ok": True})
        if self.path.startswith("/kit/row?"):
            q = parse_qs(urlparse(self.path).query)
            c = S.db()
            row = c.execute("SELECT data,updatedAt,rev FROM records WHERE store=? AND id=?", (q["store"][0], q["id"][0])).fetchone()
            c.close()
            return self._send(200, {"data": json.loads(row[0]), "updatedAt": row[1], "rev": row[2]} if row else {})
        return S.Handler.do_GET(self)
    def do_POST(self):
        if self.path == "/kit/push":
            b = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
            return self._send(200, S.push(b["records"], {"id": b["as"], "role": ROLE[b["as"]], "name": b["as"]}))
        return S.Handler.do_POST(self)
srv = HTTPServer(("127.0.0.1", port), H)
sys.stdout.write(json.dumps({"ready": srv.server_address[1]}) + "\\n"); sys.stdout.flush()
srv.serve_forever()
`;

/* ---- IndexedDB, on a disk ------------------------------------------------------------------------------------------
 * `disk.dbs` is { name: { version, stores: { name: { keyPath, rows } }, line } }. A database runs one transaction after
 * another, whichever tab each is from; a page that is closed has its running one undone and its waiting ones dropped. */
function idbOf(disk, page) {
  const dbs = disk.dbs;
  function transaction(d, mode) {
    const line = d.line || (d.line = { running: null, waiting: [] });
    const t = { oncomplete: null, onerror: null, onabort: null, error: null, page };
    const held = [], undo = [];
    let pending = 0, started = false, over = false;
    const next = () => { line.running = null; const n = line.waiting.shift(); if (n) n.begin(); };
    const settle = () => setImmediate(() => {
      if (pending || over || !started) return;
      over = true;
      next();
      if (!page.dead && t.oncomplete) t.oncomplete();
    });
    const end = (name) => {
      if (over) return;
      over = true;
      undo.reverse().forEach((u) => u());
      if (started) next(); else line.waiting = line.waiting.filter((x) => x !== t);
      if (!page.dead && t[name]) t[name]();
    };
    const request = (fn, writes) => {
      if (writes && mode !== 'readwrite') throw new Error('ReadOnlyError: a write in a transaction opened to read');
      if (over) throw new Error('TransactionInactiveError: the transaction has finished');
      const r = { onsuccess: null, onerror: null, result: undefined, error: null, transaction: t };
      pending++; page.asked++;
      const run = () => setImmediate(() => {
        if (over) return;
        pending--;
        try { r.result = fn(); } catch (e) { r.error = t.error = e; if (r.onerror) r.onerror({ preventDefault() {}, target: r }); end('onerror'); return; }
        if (r.onsuccess) r.onsuccess({ target: r });
        settle();
      });
      if (started) run(); else held.push(run);
      return r;
    };
    t.begin = () => { if (page.dead) { over = true; next(); return; } line.running = t; started = true; held.splice(0).forEach((x) => x()); settle(); };
    t.abort = () => end('onabort');
    t.objectStore = (n) => {
      const s = d.stores[n];
      if (!s) throw new Error('NotFoundError: no object store ' + n);
      const was = (k) => { const had = s.rows.has(k), v = s.rows.get(k); undo.push(() => { if (had) s.rows.set(k, v); else s.rows.delete(k); }); };
      return {
        transaction: t,
        get: (k) => request(() => clone(s.rows.get(String(k)))),
        getAll: () => request(() => [...s.rows.keys()].sort().map((k) => clone(s.rows.get(k)))),
        put: (o) => { const kept = clone(o), k = String(kept[s.keyPath]); return request(() => { was(k); s.rows.set(k, kept); return k; }, true); },
        delete: (k) => request(() => { was(String(k)); s.rows.delete(String(k)); }, true),
        clear: () => request(() => { [...s.rows.keys()].forEach(was); s.rows.clear(); }, true),
      };
    };
    page.txs.push(t);
    if (line.running) line.waiting.push(t); else t.begin();
    return t;
  }
  return {
    open(name, v) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null };
      setImmediate(() => {
        if (page.dead) return;
        const d = dbs[name] || (dbs[name] = { version: 0, stores: {} });
        const c = {
          objectStoreNames: { contains: (n) => !!d.stores[n] },
          createObjectStore: (n, o) => { d.stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
          transaction: (n, mode) => transaction(d, mode || 'readonly'),
          close() {}, onversionchange: null,
        };
        req.result = c;
        if (v > d.version) { d.version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: c } }); }
        if (req.onsuccess) req.onsuccess({ target: req });
      });
      return req;
    },
    deleteDatabase(name) { const req = {}; setImmediate(() => { delete dbs[name]; if (req.onsuccess) req.onsuccess(); }); return req; },
    databases: async () => Object.keys(dbs).map((n) => ({ name: n, version: dbs[n].version })),
  };
}

/* ---- the kit ----------------------------------------------------------------------------------------------------- */
module.exports = function daysKit(o) {
  const P = o.prefix;
  const HERE = __dirname;
  const SERVER = path.resolve(process.env[P + '_SERVER'] || HERE);
  const CLIENT = path.resolve(process.env[P + '_CLIENT'] || HERE);
  const LOG = process.env[P + '_LOG'] === '1';
  const PEOPLE = o.people || [['u-own', 'owner'], ['u-sup', 'supervisor'], ['u-sup2', 'supervisor'], ['u-m1', 'mechanic'], ['u-m2', 'mechanic'],
    ['u-store', 'store'], ['u-crew', 'crewmanager'], ['d-one', 'driver'], ['d-two', 'driver']];
  const ROLE = Object.fromEntries(PEOPLE);
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-days-'));
  const agent = new http.Agent({ keepAlive: true, maxSockets: 4 });
  let port = Number(process.env[P + '_PORT'] || 0);
  let server = null, worlds = 0;

  function start() {
    const env = Object.assign({}, process.env, { DB_PATH: path.join(DATA, 'blank.db'), UPLOADS_DIR: path.join(DATA, 'uploads'), RATE_LIMIT_OFF: '1' });
    ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC', 'ENABLE_DEMO_SEED',
      'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY', 'GPS_INGEST_TOKEN'].forEach((k) => { delete env[k]; });
    fs.mkdirSync(env.UPLOADS_DIR, { recursive: true });
    const proc = spawn(PY, ['-c', SERVER_PY, SERVER, String(port), DATA, JSON.stringify(PEOPLE), String(START - 3600000)],
      { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '', err = '';
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error('the server did not start in 60 s: ' + err.slice(-800))), 60000);
      proc.stdout.on('data', (d) => {
        text += d;
        const m = /\{"ready": (\d+)\}/.exec(text);
        if (!m || server === proc) return;
        clearTimeout(late); port = Number(m[1]); server = proc; resolve();
      });
      proc.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
      proc.on('exit', (code) => { clearTimeout(late); if (server !== proc) reject(new Error('the server exited (' + code + '): ' + err.slice(-1500))); });
    });
  }
  async function stop() {
    if (server) { const s = server; server = null; const gone = new Promise((r) => s.once('exit', r)); s.kill(); await gone; }
    agent.destroy();
    fs.rmSync(DATA, { recursive: true, force: true });
  }

  /* A world: a server database, its clock, and the devices on it. */
  class World {
    constructor() { this.db = 'w' + (++worlds); this.t = START; this.due = []; this.ids = 0; this.pages = []; this.wire = 0; this.steps = 0; this.taken = 0; }
    async init() { await this.call('GET', '/kit/new'); return this; }
    after(ms, fn) { const e = { id: ++this.ids, at: this.t + Math.max(0, ms), fn }; this.due.push(e); return e.id; }
    cancel(id) { this.due = this.due.filter((e) => e.id !== id); }
    wait(ms) { return ms > 0 ? new Promise((r) => this.after(ms, r)) : Promise.resolve(); }
    /* Nothing on the wire and nothing newly asked of any disk, for a few turns: only the clock can move things on. */
    async quiet() {
      for (let still = 0, last = -1; still < 14;) {
        await turn();
        const n = this.pages.reduce((a, p) => a + p.asked, 0) + this.steps;
        if (this.wire || n !== last) { still = 0; last = n; } else still++;
      }
    }
    async run(ms) {
      const end = this.t + ms;
      for (;;) {
        await this.quiet();
        const e = this.due.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!e) break;
        this.cancel(e.id);
        this.t = Math.max(this.t, e.at); this.steps++;
        e.fn();
      }
      this.t = end;
    }
    call(method, url, as, body) {
      this.wire++;
      return new Promise((ok, no) => {
        const text = body === undefined ? null : JSON.stringify(body);
        const headers = { 'X-Db': this.db, 'X-Clock': String(Math.floor(this.t)), 'Content-Type': 'application/json' };
        if (as) headers['X-As'] = as;
        if (text !== null) headers['Content-Length'] = Buffer.byteLength(text);
        const rq = http.request({ host: '127.0.0.1', port, method, path: url, headers, agent }, (r) => {
          const got = [];
          r.on('data', (x) => got.push(x));
          r.on('end', () => { try { ok({ status: r.statusCode, body: JSON.parse(Buffer.concat(got).toString('utf8')) }); } catch (e) { no(e); } });
        });
        rq.on('error', no);
        if (text !== null) rq.write(text);
        rq.end();
      }).finally(() => { this.wire--; });
    }
    /* What the server holds for a record: { data, updatedAt, rev }, or null; its data alone. */
    async row(store, id) { const r = (await this.call('GET', '/kit/row?store=' + store + '&id=' + encodeURIComponent(id))).body; return r.data ? r : null; }
    async data(store, id) { const r = await this.row(store, id); return r ? r.data : null; }
    /* Records to start from, as somebody's device sent them: [store, id, data]. */
    async seed(as, list) {
      const a = (await this.call('POST', '/kit/push', null, { as, records: list.map(([store, id, data]) => ({ store, id, updatedAt: this.t, data: Object.assign({ id }, data) })) })).body;
      if (a.refused.length) throw new Error('the records to start from were refused: ' + JSON.stringify(a.refused).slice(0, 400));
    }
    /* Somebody at another desk, up to date and on a good line, changes these fields. */
    async act(as, store, id, change) {
      const row = await this.row(store, id), data = clone(row.data);
      Object.keys(change).forEach((f) => { if (change[f] === undefined) delete data[f]; else data[f] = clone(change[f]); });
      const a = (await this.call('POST', '/kit/push', null, { as, records: [{ store, id, data, updatedAt: this.t, base: row.updatedAt, touched: Object.keys(change) }] })).body;
      if (a.refused.length) throw new Error(as + ' was refused ' + JSON.stringify(change) + ': ' + a.refused[0].reason);
    }
    open(uid, opts) { return page(this, uid, opts || {}); }
    /* Every line good again, and everything sent and pulled. */
    async settle(devs) {
      const list = devs || this.pages.filter((p) => !p.dead);
      for (let i = 0; i < 40; i++) {
        list.forEach((d) => { d.online = true; d.loseAnswer = d.neverArrives = 0; d.up = d.down = 100; d.fire('online'); });
        await this.run(i ? 25000 : 13000);
        if (list.every((d) => !d.waiting().length && d.Sync.status === 'synced')) break;
      }
      await this.run(9000);                             // and a pull after the last push of anybody
    }
    async close() { this.pages.forEach((p) => p.close()); this.due = []; await this.call('GET', '/kit/gone'); }
  }

  const script = {};
  const read = (root, f) => script[root + f] || (script[root + f] = new vm.Script(fs.readFileSync(path.join(root, 'v2', f), 'utf8'), { filename: path.join(root, 'v2', f) }));

  /* A page of the app: one person, one tab, on `opts.disk` (a new device's when none is given). */
  async function page(w, uid, opts) {
    const disk = opts.disk || { dbs: {}, ls: { v2OwnState: JSON.stringify({ settled: true }), v2Token: uid + '.sig.x', v2SyncActor: uid, v2ReplicaFor: uid,
      v2SyncHeal_pullPaging_v1: '1', v2SyncBackfill_compdefvendtrip_v1: '1' } };
    const d = { w, uid, disk, name: opts.name || uid, client: path.resolve(opts.client || CLIENT), dead: false, asked: 0, txs: [], online: opts.online !== false,
      skew: opts.skew || 0, up: opts.up === undefined ? 100 : opts.up, down: opts.down === undefined ? 100 : opts.down, loseAnswer: 0, neverArrives: 0,
      sent: opts.sent || [], pulled: opts.pulled || [], told: opts.told || [], onSend: null, onTaken: null, onUpload: null };
    w.pages.push(d);
    const random = opts.random || rng(uid.length * 7919 + w.pages.length);
    const ms = (v) => (typeof v === 'function' ? v() : v);
    const gone = () => new TypeError('Failed to fetch');
    const never = () => new Promise(() => {});
    const answer = (a) => ({ ok: a.status >= 200 && a.status < 300, status: a.status, headers: { get: () => null },
      json: async () => clone(a.body), clone: () => answer(a) });
    async function request(url, op) {
      const p = String(url).replace(/^https?:\/\/[^/]+/, '');
      const push = p === '/push', pull = p.indexOf('/pull?') >= 0;
      if (d.dead) return never();
      if (!d.online) throw gone();
      if (p === '/auth/login') { const who = JSON.parse(op.body).userId; return answer({ status: 200, body: { ok: true, token: who + '.sig.x', user: { id: who, role: ROLE[who] } } }); }
      if (p === '/upload' && d.onUpload) { const a = await d.onUpload(JSON.parse(op.body)); if (a) return answer(a); }
      if (!push && !pull) return answer({ status: 200, body: {} });
      if (pull) d.pulled.push(p);
      const body = push ? JSON.parse(op.body) : undefined;
      const instead = push && d.onSend ? await d.onSend(body) : null;
      if (instead) return answer(instead);
      await w.wait(ms(d.up));
      if (push && d.neverArrives > 0) { d.neverArrives--; if (LOG) say('lost', uid, body.records); throw gone(); }
      const as = /^Bearer ([^.]+)\./.exec(op.headers.Authorization)[1];
      const a = await w.call(push ? 'POST' : 'GET', p, as, body);
      if (push) {
        const e = { n: ++w.taken, at: w.t, as, status: a.status, records: body.records, answer: a.body, took: [] };
        const no = new Set((a.body.refused || []).map((r) => r.store + '|' + r.id));
        if (a.status === 200) e.took = body.records.filter((r) => !no.has(r.store + '|' + r.id)).map((r) => r.store + '|' + r.id);
        d.sent.push(e);
        if (LOG) say('push', uid, body.records, a);
        if (d.onTaken) await d.onTaken(e);
      }
      const cut = push && d.loseAnswer > 0 && (d.loseAnswer--, true);
      await w.wait(ms(d.down));
      if (d.dead) return never();
      if (cut || !d.online) throw gone();
      return answer(a);
    }
    const listeners = {};
    const win = {
      console, JSON, Promise, Set, Map, WeakMap, Object, Array, Number, String, Error, TypeError, RegExp, Boolean, Symbol, URL, URLSearchParams, AbortController,
      TextEncoder, TextDecoder, structuredClone, encodeURIComponent, decodeURIComponent, isNaN, isFinite, parseInt, parseFloat, setImmediate, queueMicrotask, Uint32Array,
      Math: Object.assign(Object.create(null), Object.fromEntries(Object.getOwnPropertyNames(Math).map((n) => [n, Math[n]])), { random }),
      Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(w.t + d.skew); } static now() { return Math.floor(w.t + d.skew); } },
      crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(random() * 4294967296); return a; } },
      indexedDB: idbOf(disk, d),
      setTimeout: (fn, t) => { if (!(t > 0)) { setImmediate(() => { if (!d.dead) fn(); }); return 0; } return w.after(t, () => { if (!d.dead) fn(); }); },
      clearTimeout: (id) => { if (id) w.cancel(id); },
      setInterval: (fn, t) => { const h = { off: false }; const go = () => w.after(t, () => { if (d.dead || h.off) return; fn(); go(); }); go(); return h; },
      clearInterval: (h) => { if (h) h.off = true; },
      location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost', pathname: '/next/' },
      navigator: { onLine: true, userAgent: 'kit' },
      /* A request given up is given up on the phone alone: what is on its way still lands. */
      fetch: (url, op) => new Promise((ok, no) => {
        const s = op && op.signal;
        if (s) s.addEventListener('abort', () => no(Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' })));
        request(url, op).then(ok, no);
      }),
      addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); }, removeEventListener() {}, dispatchEvent() {},
      localStorage: {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(disk.ls, k) ? disk.ls[k] : null),
        setItem: (k, v) => { if (!d.dead) disk.ls[k] = String(v); }, removeItem: (k) => { if (!d.dead) delete disk.ls[k]; },
        key: (i) => Object.keys(disk.ls)[i] || null, get length() { return Object.keys(disk.ls).length; },
      },
    };
    win.window = win.self = win.globalThis = win;
    const ctx = vm.createContext(win);
    ['db.js', 'pullapply.js', 'sync.js'].forEach((f) => read(d.client, f).runInContext(ctx));
    d.DB = vm.runInContext('DB', ctx); d.Sync = vm.runInContext('Sync', ctx); d.PullApply = win.PullApply;
    d.fire = (n) => { (listeners[n] || []).slice().forEach((f) => f({})); };
    d.close = () => { if (d.dead) return; d.dead = true; d.txs.slice().forEach((t) => t.abort()); };
    /* The page closed and opened again on the same device; another tab beside it. */
    d.again = (more) => { d.close(); return page(w, uid, Object.assign({}, opts, { disk, client: d.client, skew: d.skew, online: d.online, up: d.up, down: d.down, sent: d.sent, pulled: d.pulled, told: d.told, random }, more)); };
    d.tab = (more) => page(w, uid, Object.assign({}, opts, { disk, client: d.client, skew: d.skew, online: d.online, up: d.up, down: d.down, sent: d.sent, pulled: d.pulled, told: d.told, random }, more));
    d.row = (store, id) => d.DB._rawGet(store, id);
    /* A save as a screen makes it: the record read, these fields changed (undefined: taken off), and put back. */
    d.save = async (store, id, change) => {
      const cur = await d.DB.get(store, id);
      if (!cur) throw new Error(uid + ' does not hold ' + store + '|' + id);
      const next = Object.assign({}, cur, typeof change === 'function' ? change(clone(cur)) : clone(change));
      if (typeof change !== 'function') Object.keys(change).forEach((f) => { if (change[f] === undefined) delete next[f]; });
      return d.DB.put(store, next);
    };
    d.make = (store, id, data) => d.DB.put(store, Object.assign({ id }, clone(data)));
    d.waiting = () => { const no = d.refused(); return JSON.parse(disk.ls[mine('v2Outbox')] || '[]').filter((k) => !no[k]); };
    d.refused = () => JSON.parse(disk.ls[mine('v2Quarantine')] || '{}');
    d.note = (k) => JSON.parse(disk.ls[mine(k)] || 'null');                   // what the device has written down for this person
    d.write = (k, v) => { disk.ls[mine(k)] = JSON.stringify(v); };
    const mine = (k) => { const c = JSON.parse(disk.ls.v2Copies || 'null'); return k + (c && c[d.uid] ? c[d.uid].ns : ''); };
    d.signIn = async (who) => { await d.Sync.login(who, ''); d.Sync.setActor(who); d.uid = who; };
    if (d.Sync.settleCopies) await d.Sync.settleCopies([]);
    d.Sync.start({ onRefused: (n, reasons) => { d.told.push(...clone(reasons)); } });
    return d;
  }
  function say(what, uid, records, a) {
    console.log('      ' + what + ' ' + uid + ' ' + records.map((r) => r.store + '|' + r.id + ' base ' + r.base + ' touched ' + JSON.stringify(r.touched)
      + (r.sending ? ' ' + JSON.stringify(r.sending) : '')).join('; ') + (a ? ' -> ' + a.status + ' ' + JSON.stringify(a.body).slice(0, 260) : ''));
  }

  /* What the server keeps for itself on a record, and whose write it is: no difference between a device's copy and it. */
  const STAMPS = ['_by', '_byRole', '_org', '_createdBy', '_createdRole', 'prevAssignees', 'wholeAt', 'updatedAt'];
  async function differs(d, store, id) {
    const a = (await d.row(store, id)) || {}, b = (await d.w.data(store, id)) || {};
    return Object.keys(Object.assign({}, a, b)).sort().filter((f) => STAMPS.indexOf(f) < 0 && !same(a[f], b[f]))
      .map((f) => f + ': ' + d.name + ' has ' + JSON.stringify(a[f]) + ', the server ' + JSON.stringify(b[f]));
  }

  let fails = 0;
  function check(name, cond, detail) {
    console.log((cond ? '  ok  ' : ' FAIL ') + name + (cond || detail === undefined ? '' : '\n        ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
    if (!cond) fails++;
    return !!cond;
  }
  /* Each case on its own world: one that throws is one failure, and the next still runs. */
  async function run(cases) {
    const only = process.env[P + '_ONLY'] ? new RegExp(process.env[P + '_ONLY']) : null;
    const t0 = Date.now();
    try {
      await start();
      for (const [name, fn] of cases) {
        if (only && !only.test(name)) continue;
        console.log('\n' + name);
        try { await fn(); } catch (e) { check('the case ran to its end', false, String((e && e.stack) || e).split('\n').slice(0, 5).join('\n        ')); }
      }
    } catch (e) {
      check('the suite started', false, String((e && e.stack) || e));
    } finally { await stop(); }
    console.log((fails ? '\n' + fails + ' FAILED' : '\nall ok') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(fails ? 1 : 0);
  }

  return { SERVER, CLIENT, world: () => new World().init(), check, differs, run };
};
Object.assign(module.exports, { clone, same, rng });
