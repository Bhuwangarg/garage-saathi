/* Garage Saathi v2 -- the two halves together, without a browser: real devices against the real server. Not a check
 * itself (no `test_` prefix, so scripts/run-tests.py does not run it); test_seam_data*.js are what use it.
 *
 * WHAT IS REAL. The server is sync_server.py of the tree, on loopback, with a throwaway SQLite file, answering HTTP. A
 * device is the page itself: every script of next/index.html, in its order (v2/db.js, v2/sync.js, v2/pullapply.js,
 * v2/cache.js, next/session.js, next/app.js, the screens and the sheets), run in a window of its own, started and
 * signed in as next/session.js and next/signin.js do it: Session.start(), Sync.login(), Sync.setActor(),
 * Session.enter(). A `v2` page is the older app's data layer and one screen of it, on the same device.
 *
 * WHAT IS NOT. IndexedDB is in memory: databases by name, one transaction after another, every value a copy, as a
 * browser keeps them; it lives on the device, so a page can be closed and another build's opened on what it left.
 * There is no document: nothing is drawn, and a toast is written down instead of shown. The network is node's http,
 * which a case can take away (offline) or cut after the server has answered (cut): the server commits, the phone is
 * told the connection failed.
 *
 * Every login gets a random PIN on the throwaway server, handed over in a file that is deleted as it is read, and none
 * is ever printed.
 *
 * Env, for proving a check can fail and for comparing builds (P is the suite's prefix):
 *   P_PORT     the server's port (0: one the system picks)
 *   P_SERVER   another tree's sync_server.py        P_CLIENT   another tree's v2/ and next/
 *   P_ONLY     a pattern: the cases to run */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const vm = require('vm');
const GUARD = require('./v2_proc_guard.js');

const PY = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
/* Two values the same, whatever order their keys were written in. */
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.keys(x).sort().reduce((o, n) => { o[n] = x[n]; return o; }, {}) : x));
const same = (a, b) => canon(a === undefined ? '(none)' : a) === canon(b === undefined ? '(none)' : b);

/* ---- the server --------------------------------------------------------------------------------------------------
 * Asked over its own stdin for what a check has to see or set up: `sql` (read only), `change` (a statement run on its
 * database by hand, committed), `push` (S.push as a login of this server, the road every device's records take) and
 * `make` (a login the demo set does not have). */
const SERVER_PY = `
import json, os, secrets, sys, threading
root, port, pinfile, people = sys.argv[1], int(sys.argv[2]), sys.argv[3], json.loads(sys.argv[4])
${GUARD.PY_PARENT_WATCH}sys.path.insert(0, root)
os.chdir(root)
import sync_server as S
from http.server import ThreadingHTTPServer
S.db().close()
S.bootstrap()
def row(uid):
    c = S.db(); r = c.execute("SELECT id,name,role FROM users WHERE id=?", (uid,)).fetchone(); c.close(); return r
def new_pin(uid, role):
    while True:
        p = "%04d" % secrets.randbelow(10000)
        if len(set(p)) > 1 and not S.pin_refusal(uid, role, p):
            return p
def give(uid):
    p = new_pin(uid, row(uid)[2]); S.set_pin(uid, p); return p
def hand(pins):
    fd = os.open(pinfile, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(pins, f)
hand({uid: give(uid) for uid in people})
class H(S.Handler):
    def log_message(self, *a):
        pass
class Srv(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
srv = Srv(("127.0.0.1", port), H)
out = threading.Lock()
def say(o):
    with out:
        sys.stdout.write(json.dumps(o) + "\\n"); sys.stdout.flush()
def answer(q):
    if q["op"] == "sql":
        with S._lock:
            c = S.db(); r = [list(x) for x in c.execute(q["q"], q.get("args") or []).fetchall()]; c.close()
        return r
    if q["op"] == "change":
        with S._lock:
            c = S.db(); n = c.execute(q["q"], q.get("args") or []).rowcount; c.commit(); c.close()
        return n
    if q["op"] == "push":
        who = row(q["as"]) if q.get("as") else None
        return S.push(q["records"], {"id": who[0], "name": who[1], "role": who[2]} if who else None)
    if q["op"] == "make":
        u = S.create_user(q["name"], q["role"], new_pin("u-new", q["role"])); hand({u["id"]: give(u["id"])}); return u["id"]
    raise ValueError("no such question")
def listen():
    for line in sys.stdin:
        q = json.loads(line)
        try:
            say({"re": q["n"], "ok": answer(q)})
        except Exception as e:
            say({"re": q["n"], "err": "%s: %s" % (type(e).__name__, e)})
threading.Thread(target=listen, daemon=True).start()
say({"ready": srv.server_address[1]})
srv.serve_forever()
`;

/* ---- IndexedDB ---------------------------------------------------------------------------------------------------
 * `dbs` is the device's disk: { name: { version, stores: { name: { keyPath, rows } } } }. A database runs one
 * transaction after another, which is what a browser does with two readwrite ones over one store; a transaction ends
 * when nothing asked of it is outstanding. */
function newIDB(dbs) {
  if (!dbs.__open) Object.defineProperty(dbs, '__open', { value: {}, enumerable: false });
  const open = dbs.__open;
  const later = (fn) => setImmediate(fn);
  function transaction(d) {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    const line = d.line || (d.line = { running: null, waiting: [] });
    const held = [];
    let pending = 0, started = false, over = false;
    const end = (name) => {
      if (over) return;
      over = true; line.running = null;
      const next = line.waiting.shift();
      if (next) next();
      if (t[name]) t[name]();
    };
    const settle = () => later(() => { if (started && !pending && !over) end('oncomplete'); });
    const begin = () => { line.running = t; started = true; held.splice(0).forEach((run) => run()); settle(); };
    const request = (fn) => {
      const r = { onsuccess: null, onerror: null, result: undefined, error: null, transaction: t };
      if (over) throw new Error('TransactionInactiveError: the transaction has finished');
      pending++;
      const run = () => later(() => {
        if (over) return;
        pending--;
        try { r.result = fn(); } catch (e) { r.error = e; if (r.onerror) r.onerror(); t.error = e; end('onerror'); return; }
        if (r.onsuccess) r.onsuccess();
        settle();
      });
      if (started) run(); else held.push(run);
      return r;
    };
    t.abort = () => end('onabort');
    t.objectStore = (n) => {
      const s = d.stores[n];
      if (!s) throw new Error('NotFoundError: no object store ' + n);
      return {
        transaction: t,
        get: (k) => request(() => clone(s.rows.get(String(k)))),
        getAll: () => request(() => [...s.rows.values()].map(clone)),
        put: (o) => { const kept = clone(o); return request(() => { s.rows.set(String(kept[s.keyPath]), kept); return kept[s.keyPath]; }); },
        delete: (k) => request(() => { s.rows.delete(String(k)); }),
        clear: () => request(() => { s.rows.clear(); }),
      };
    };
    if (line.running) line.waiting.push(begin); else begin();
    return t;
  }
  function connect(name) {
    const d = dbs[name];
    const c = {
      objectStoreNames: { contains: (n) => !!d.stores[n] },
      createObjectStore: (n, o) => { d.stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
      transaction: () => transaction(d),
      close() { open[name] = (open[name] || []).filter((x) => x !== c); },
      onversionchange: null,
    };
    (open[name] = open[name] || []).push(c);
    return c;
  }
  return {
    open(name, v) {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null, result: null, error: null };
      later(() => {
        const d = dbs[name] || (dbs[name] = { version: 0, stores: {} });
        if (v < d.version) {                    // what a browser answers a build older than the one that left the disk
          req.error = Object.assign(new Error('The requested version (' + v + ') is less than the existing version (' + d.version + ').'), { name: 'VersionError' });
          if (req.onerror) req.onerror();
          return;
        }
        const c = connect(name);
        req.result = c;
        if (v > d.version) { d.version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: c } }); }
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
    deleteDatabase(name) {
      const req = { onsuccess: null, onerror: null, onblocked: null };
      later(() => {
        (open[name] || []).slice().forEach((c) => { if (c.onversionchange) c.onversionchange({ newVersion: null }); });
        if ((open[name] || []).length) { if (req.onblocked) req.onblocked(); return; }
        delete dbs[name];
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
    databases: async () => Object.keys(dbs).map((n) => ({ name: n, version: dbs[n].version })),
  };
}

/* ---- the scripts of a page, compiled once per tree ---------------------------------------------------------------- */
const compiled = {};
function script(file) {
  return compiled[file] || (compiled[file] = new vm.Script(fs.readFileSync(file, 'utf8'), { filename: file }));
}
/* next/index.html's own list, its inline scripts in their places. */
const pages = {};
function nextPage(root) {
  if (pages[root]) return pages[root];
  const html = fs.readFileSync(path.join(root, 'next', 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const list = [], tag = /<script(?:\s+src="([^"]+)")?\s*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = tag.exec(html))) {
    if (m[1]) list.push(script(m[1][0] === '/' ? path.join(root, m[1]) : path.join(root, 'next', m[1])));
    else if (m[2].trim()) list.push(new vm.Script(m[2], { filename: 'next/index.html (inline)' }));
  }
  return (pages[root] = list);
}
/* The older app's data layer and its fuel screen, in v2/index.html's order. */
const V2_PAGE = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'db.js', 'sync.js', 'pullapply.js', 'night.js', 'fmt.js', 'odo.js',
  'cost.js', 'outside.js', 'seats.js', 'crewrv.js', 'caps.js', 'router.js', 'history.js', 'cache.js', 'screens/fuel.js'];

module.exports = function seamKit(o) {
  const P = o.prefix;
  const HERE = __dirname;
  const SERVER = path.resolve(process.env[P + '_SERVER'] || HERE);
  const CLIENT = path.resolve(process.env[P + '_CLIENT'] || HERE);
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-seam-'));
  const PINFILE = path.join(DATA, 'pins.json');
  const pins = {};
  let port = Number(process.env[P + '_PORT'] || 0);
  let server = null, asked = 0;
  const waiting = new Map();
  const devices = [];

  /* ---------- the server ---------- */
  function takePins() {
    Object.assign(pins, JSON.parse(fs.readFileSync(PINFILE, 'utf8')));
    fs.unlinkSync(PINFILE);
  }
  /* `root`: another tree's server on the same database and port, as a deploy or a rollback is. */
  function start(root, env) {
    const e = Object.assign({}, process.env, { DB_PATH: path.join(DATA, 'sync.db'), UPLOADS_DIR: path.join(DATA, 'uploads'), ENABLE_DEMO_SEED: '1' });
    ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC', 'ALLOWED_ORIGIN',
      'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY', 'GPS_INGEST_TOKEN'].forEach((k) => { delete e[k]; });
    Object.assign(e, o.env || {}, env || {});
    const first = !Object.keys(pins).length;
    const proc = spawn(PY, ['-c', SERVER_PY, path.resolve(root || SERVER), String(port), PINFILE, JSON.stringify(first ? o.people || [] : [])],
      { env: e, stdio: ['pipe', 'pipe', 'pipe'] });
    let text = '', err = '';
    return new Promise((resolve, reject) => {
      const late = setTimeout(() => reject(new Error('the server did not start in 60 s: ' + err.slice(-800))), 60000);
      proc.stdout.on('data', (d) => {
        text += d;
        const lines = text.split('\n');
        text = lines.pop();
        lines.forEach((l) => {
          if (l[0] !== '{') return;                      // the server's own prints
          let j; try { j = JSON.parse(l); } catch (x) { return; }
          if (j.ready) { clearTimeout(late); port = j.ready; server = proc; takePins(); resolve(); return; }
          const w = waiting.get(j.re);
          if (w) { waiting.delete(j.re); if (j.err) w.reject(new Error(j.err)); else w.resolve(j.ok); }
        });
      });
      proc.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
      proc.on('exit', (code) => { clearTimeout(late); if (server !== proc) reject(new Error('the server exited (' + code + '): ' + err.slice(-1500))); });
    });
  }
  async function stop() {
    if (!server) return;
    const s = server; server = null;
    const gone = new Promise((r) => s.once('exit', r));
    s.kill();
    await gone;
  }
  function ask(q) {
    const n = ++asked;
    return new Promise((resolve, reject) => {
      waiting.set(n, { resolve, reject });
      server.stdin.write(JSON.stringify(Object.assign({ n }, q)) + '\n');
    });
  }
  const sql = (q, args) => ask({ op: 'sql', q, args });
  const change = (q, args) => ask({ op: 'change', q, args });          // answers how many rows it changed
  /* What the server holds for a record: { data, updatedAt, rev }, or null. */
  async function row(store, id) {
    const r = (await sql('SELECT data, updatedAt, rev FROM records WHERE store=? AND id=?', [store, id]))[0];
    return r ? { data: JSON.parse(r[0]), updatedAt: r[1], rev: r[2] } : null;
  }
  const rows = async (store) => (await sql('SELECT data FROM records WHERE store=? ORDER BY id', [store])).map((r) => JSON.parse(r[0]));
  /* Records as a login's device would send them, through the server's own push(). */
  async function seed(list, as) {
    const now = Date.now();
    const recs = list.map((r) => ({ store: r.store, id: r.id, updatedAt: r.at || now, data: Object.assign({ id: r.id }, r.data, { updatedAt: r.at || now }) }));
    const res = await ask({ op: 'push', as: as || 'u-owner', records: recs });
    if (res.refused.length || res.applied !== recs.length) throw new Error('the records to start from were refused: ' + JSON.stringify(res.refused));
    return res;
  }
  async function makeUser(name, role) { const id = await ask({ op: 'make', name, role }); takePins(); return id; }

  /* One HTTP exchange with the server: { status, headers, text }. */
  function exchange(method, target, headers, body, signal) {
    return new Promise((resolve, reject) => {
      const h = Object.assign({}, headers || {});
      if (body != null) h['Content-Length'] = Buffer.byteLength(body);
      const req = http.request({ host: '127.0.0.1', port, method, path: target, headers: h }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
        res.on('error', () => reject(new TypeError('Failed to fetch')));
      });
      req.on('error', () => reject(new TypeError('Failed to fetch')));
      if (signal) signal.addEventListener('abort', () => { req.destroy(); const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
      if (body != null) req.write(body);
      req.end();
    });
  }

  /* ---------- a device ---------- */
  /* `opts`: root (the tree its page comes from), app ('next' or 'v2'), skew (its clock against the server's, ms). */
  function device(name, opts) {
    const d = { name, uid: null, page: null, skew: (opts && opts.skew) || 0,
      disk: { ls: {}, dbs: {} },
      net: { offline: false, cut: 0, dead: false, log: [], seq: 0 },
      told: [], toasts: [], errors: [] };
    devices.push(d);

    /* A page of `root`'s build on this device: its scripts, then the start the app gives itself. */
    d.open = async (o2) => {
      const at = Object.assign({ root: CLIENT, app: 'next' }, opts || {}, o2 || {});
      const page = d.page = { root: at.root, app: at.app, timers: new Set(), on: {}, closed: false };
      const ls = d.disk.ls;
      const storage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(ls, k) ? ls[k] : null),
        setItem: (k, v) => { if (!page.closed) ls[k] = String(v); },
        removeItem: (k) => { if (!page.closed) delete ls[k]; },
        key: (i) => Object.keys(ls)[i] || null,
        get length() { return Object.keys(ls).length; },
      };
      const timer = (set, clear) => [
        (fn, ms) => { const id = set((...a) => { if (!page.closed) fn(...a); }, ms); page.timers.add(id); return id; },
        (id) => { page.timers.delete(id); clear(id); },
      ];
      const [setT, clearT] = timer(setTimeout, clearTimeout), [setI, clearI] = timer(setInterval, clearInterval);
      const w = {
        console: { log() {}, info() {}, debug() {}, warn() {}, error: (...a) => d.errors.push(a.map((x) => String((x && x.stack) || x)).join(' ')) },
        setTimeout: setT, clearTimeout: clearT, setInterval: setI, clearInterval: clearI,
        localStorage: storage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        indexedDB: newIDB(d.disk.dbs),
        // as the live site is: one address for the pages and the data, and not this machine's own name
        location: { protocol: 'https:', hostname: 'yard.test', host: 'yard.test', origin: 'https://yard.test', href: 'https://yard.test/next/', pathname: '/next/', search: '', hash: '', reload() {} },
        navigator: { userAgent: 'seam', onLine: true, language: 'en' },
        AbortController, URL, URLSearchParams, TextEncoder, TextDecoder, btoa, atob,
        addEventListener: (ev, fn) => { (page.on[ev] = page.on[ev] || []).push(fn); },
        removeEventListener: (ev, fn) => { page.on[ev] = (page.on[ev] || []).filter((x) => x !== fn); },
        fetch: (url, req) => d.fetch(page, String(url), req || {}),
        __skew: () => d.skew,
      };
      w.window = w; w.self = w;
      const c = page.ctx = vm.createContext(w);
      vm.runInContext('(function () { var R = Date, skew = __skew; delete globalThis.__skew;'
        + ' globalThis.Date = class Date extends R { constructor() { if (arguments.length) super(...arguments); else super(R.now() + skew()); } static now() { return R.now() + skew(); } }; })();', c);
      if (at.app === 'next') nextPage(at.root).forEach((s) => s.runInContext(c));
      else V2_PAGE.forEach((f) => script(path.join(at.root, 'v2', f)).runInContext(c));
      const get = (n) => vm.runInContext('typeof ' + n + ' === "undefined" ? undefined : ' + n, c);
      ['DB', 'Sync', 'Cache', 'PullApply', 'S', 'App', 'Session', 'Kit', 'NextJob', 'NextMyWork', 'NextCounter', 'NextBusAdmin', 'NextFleet', 'NextCrew', 'NextTonight', 'NextPasses', 'Profile', 'Fuel', 'NextRoutes', 'NextDieselCal']
        .forEach((n) => { d[n] = get(n); });
      if (d.Kit) { d.Kit.toast = (x) => { d.toasts.push(typeof x === 'string' ? x : clone(x)); }; }
      /* What the app is told when the server turns a change down, written down before the app's own handler has it. */
      const go = d.Sync.start;
      d.Sync.start = (cb) => go(Object.assign({}, cb, {
        onRefused: (n, why) => { d.told.push({ n, why: clone(why) }); if (cb && cb.onRefused) cb.onRefused(n, why); },
      }));
      if (at.app === 'next') {
        await d.Session.start({ draw() {}, askPin() {} });
        d.uid = d.S.user ? d.S.user.id : null;
      } else {
        // v2/boot.js start() and enter(), as far as the data goes
        await d.Sync.settleOwn();
        await d.Sync.settleCopies(d.Cache.KEEP_THROUGH_REBUILD);
        d.S = vm.runInContext('window.S = window.S || { user: null, route: null, cache: {} }; window.S', c);
        const id = d.Sync.tokenUser(), u = id ? await d.DB.get('users', id) : null;
        if (u) await d.enterV2(u);
      }
      return d;
    };
    d.enterV2 = async (u) => {
      d.S.user = u; d.uid = u.id;
      await d.Cache.scopeTo(u.id);
      d.Sync.start({});
      await d.Cache.load(d.PullApply.FIRST_STORES);
    };

    /* The page is shut: nothing of it runs or writes again, and what it left on the device stays. */
    d.close = async () => {
      const p = d.page;
      if (!p) return;
      await d.quiet();
      p.closed = true;
      p.timers.forEach((id) => { clearTimeout(id); clearInterval(id); });
      p.timers.clear();
      Object.keys(d.disk.dbs).forEach((n) => { d.disk.dbs.__open[n] = []; });
      d.page = null;
    };
    /* Until nothing of the page is on the wire or in the database. */
    d.quiet = async () => {
      for (let i = 0; i < 400; i++) {
        const busy = d.net.wire > 0 || Object.keys(d.disk.dbs).some((n) => { const l = d.disk.dbs[n].line; return l && (l.running || l.waiting.length); });
        if (!busy) { await sleep(5); if (!(d.net.wire > 0)) return; }
        await sleep(5);
      }
    };

    d.fetch = async (page, url, req) => {
      const u = new URL(url, 'https://yard.test'), target = u.pathname + u.search;
      const e = { seq: ++d.net.seq, path: u.pathname, target, body: req.body != null ? String(req.body) : null, status: 0, reply: null, cut: false };
      d.net.log.push(e);
      if (d.net.offline) throw new TypeError('Failed to fetch');
      d.net.wire = (d.net.wire || 0) + 1;
      let r;
      try {
        r = await exchange(req.method || 'GET', target, req.headers, e.body, req.signal);
        if (d.net.hold && u.pathname === '/push') { const h = d.net.hold; d.net.hold = null; h.answered(); await h.letGo; }
      } finally { d.net.wire--; }
      if (page.closed) return new Promise(() => {});
      e.status = r.status;
      try { e.reply = JSON.parse(r.text); } catch (x) { e.reply = null; }
      /* The answer lost on the way back: the server has written, and the phone is told the connection failed. */
      if (d.net.cut > 0 && u.pathname === '/push') { d.net.cut--; e.cut = true; if (d.net.dead) { d.net.dead = false; d.net.offline = true; } throw new TypeError('Failed to fetch'); }
      if (/\/pull$/.test(u.pathname) && r.status === 200 && e.reply && !e.reply.more) d.net.pulled = e.seq;
      const answer = () => ({ ok: r.status >= 200 && r.status < 300, status: r.status, url,
        json: async () => JSON.parse(r.text), text: async () => r.text, clone: answer,
        headers: { get: (k) => { const v = r.headers[String(k).toLowerCase()]; return v == null ? null : String(v); } } });
      return answer();
    };

    /* The next push's answer kept on its way back: `answered` once the server has written and answered, and the page
     * has it only at release(). */
    d.slowAnswer = () => {
      const h = {};
      const answered = new Promise((r) => { h.answered = r; });
      let release;
      h.letGo = new Promise((r) => { release = r; });
      d.net.hold = h;
      return { answered, release: () => release() };
    };

    /* Signed in as next/signin.js signs in: the server says who it is, then the app is entered as them. */
    d.signIn = async (uid) => {
      const r = await d.Sync.login(uid, pins[uid], { timeoutMs: 20000 });
      if (!r || !r.user) throw new Error(name + ' could not sign in as ' + uid + ': ' + JSON.stringify(Object.assign({}, r, { token: undefined })));
      d.Sync.setActor(uid);
      if (d.page.app === 'next') await d.Session.enter(r.user); else await d.enterV2(r.user);
      d.uid = uid;
      await d.sync();
      return d;
    };
    /* The server's answer to this person's PIN, and nothing else done with it. */
    d.tryPin = (uid) => exchange('POST', '/auth/login', { 'Content-Type': 'application/json' }, JSON.stringify({ userId: uid, pin: pins[uid] }))
      .then((r) => r.status);

    const emit = (ev) => { (d.page.on[ev] || []).slice().forEach((f) => f({})); };
    d.offline = () => { d.net.offline = true; d.page.ctx.navigator.onLine = false; };
    d.online = () => { d.net.offline = false; d.page.ctx.navigator.onLine = true; emit('online'); };
    /* Ticks until a pull that was asked after everything sent has come back whole. True when nothing waits to go. */
    d.sync = async (o2) => {
      const from = d.net.seq, tries = (o2 && o2.tries) || 60;
      for (let i = 0; i < tries; i++) {
        await d.Sync.tick();
        await d.quiet();
        const push = d.net.log.filter((e) => e.path === '/push').pop();
        if (!d.owes().waiting && d.net.pulled > Math.max(from, push ? push.seq : 0) && d.Sync.info().complete) return true;
        await sleep(20);
      }
      return false;
    };

    /* What waits goes to the server, which writes it, and its answer is lost on the way back; `dead`: and the signal with
     * it, until online(). A sync asked while the phone's own round is under way answers at once and sends nothing
     * (v2/sync.js, busy), so it is asked until an answer was lost. Asked once, it now and then sent nothing on a busy
     * machine: the server had never heard of the change that the check said it had (GitHub, 25 Dec 2026, a route). */
    d.loseAnswer = async (dead) => {
      d.net.cut = 1; d.net.dead = !!dead;
      for (let i = 0; i < 60; i++) {
        await d.Sync.tick();
        await d.quiet();
        if (!d.net.cut) return;
        await sleep(20);
      }
      throw new Error(name + ' sent nothing whose answer could be lost: ' + JSON.stringify(d.owes()));
    };

    d.row = (store, id) => d.DB._rawGet(store, id).then((r) => (r == null ? null : clone(r)));
    d.pushes = () => d.net.log.filter((e) => e.path === '/push');
    /* Every sending of one record: { base, touched, data, updatedAt, answered, refused }. */
    d.sent = (store, id) => [].concat(...d.pushes().map((e) => JSON.parse(e.body).records.filter((r) => r.store === store && r.id === id)
      .map((r) => Object.assign({}, r, { answered: !!e.status && !e.cut,
        refused: ((e.reply && e.reply.refused) || []).filter((x) => x.store === store && x.id === id).map((x) => x.reason)[0] || null }))));
    /* What waits to go, what was put aside and why, and how often the app has been told of a refusal since it opened. A
     * record put aside stays on its author's list (v2/sync.js), so the engine counts it in both; here it is counted once. */
    d.owes = () => {
      const aside = d.Sync.refused().map((x) => [x.key, x.reason]);
      const listed = aside.filter((x) => { const n = x[0].indexOf('|'); return d.Sync.pendingIds(x[0].slice(0, n)).indexOf(x[0].slice(n + 1)) >= 0; }).length;
      return { waiting: d.Sync.info().pending - listed, aside, told: d.told.length };
    };
    d.clean = () => same(d.owes(), { waiting: 0, aside: [], told: 0 });

    /* This person's own ctx, and a save as the job sheet makes it (next/screens/jobcard.js edit). */
    d.ctx = () => d.App.context(false);
    d.edit = (id, fn) => d.NextJob.edit(d.ctx(), id, fn);
    /* The rows a screen draws from. */
    d.read = async (stores) => { await d.Cache.load(stores); return d.S.cache; };
    return d;
  }

  /* ---------- the comparison ---------- */
  /* The server's own marks on a record: whose write it is, who was on a job card before (kept for the pull that takes it
   * out of their My work), when a part was last sent whole, counted and made, and which parts of a shelf count were not
   * taken from it (_SERVER_ONLY in sync_server.py); no device reads these. Putting one on is no correction, so a device
   * that wrote last holds its copy as it sent it, the marks of the copy before included, until somebody writes the record
   * again. */
  const STAMPS = ['_by', '_byRole', '_org', '_createdBy', '_createdRole', 'prevAssignees', 'wholeAt', 'countedAt', 'madeAt', 'untaken'];
  /* The server's copy of a record as this person is sent it: their own pull, their session. */
  async function sentTo(d, store, id) {
    const r = await row(store, id);
    if (!r) return null;
    const token = d.disk.ls.v2Token;
    let since = r.rev - 1;
    for (let i = 0; i < 20; i++) {
      const p = JSON.parse((await exchange('GET', '/v2/data/pull?since=' + since + '&store=' + store + '&deviceId=seam', { Authorization: 'Bearer ' + token })).text);
      const hit = (p.records || []).find((x) => x.store === store && x.id === id);
      if (hit) return hit.data;
      if (!p.more) return null;
      since = p.maxRev;
    }
    return null;
  }
  /* Every field in which the device's copy is not the one the server sends this person: [] when they are one. */
  async function differs(d, store, id) {
    const mine = await d.row(store, id), theirs = await sentTo(d, store, id);
    if (!mine || !theirs) return mine === theirs ? [] : [['(the record)', mine ? 'held' : 'not held', theirs ? 'sent' : 'not sent']];
    const own = theirs._by === d.uid;
    return [...new Set(Object.keys(mine).concat(Object.keys(theirs)))].sort()
      .filter((k) => !(own && STAMPS.indexOf(k) >= 0) && !same(mine[k], theirs[k])).map((k) => [k, mine[k], theirs[k]]);
  }

  /* Everything the server sends this person from nothing, against everything their device holds: { counts: { store:
   * [sent, held] }, bad: [what differs] }. A store no device keeps (the server's own bookkeeping) is left out. */
  async function wholeCopy(d) {
    const sent = {}, token = d.disk.ls.v2Token;
    for (let since = 0, more = true; more;) {
      const p = JSON.parse((await exchange('GET', '/v2/data/pull?since=' + since + '&deviceId=seam', { Authorization: 'Bearer ' + token })).text);
      p.records.forEach((r) => { (sent[r.store] = sent[r.store] || new Map()).set(String(r.id), r.data); });
      more = !!p.more; since = p.maxRev;
    }
    const held = d.disk.dbs[d.DB.name()].stores, counts = {}, bad = [];
    const alive = (m) => [...(m || new Map())].filter((x) => x[1] && !x[1]._deleted);
    for (const st of Object.keys(sent)) {
      if (!held[st]) continue;
      const theirs = new Map(alive(sent[st])), mine = new Map(alive(held[st].rows));
      counts[st] = [theirs.size, mine.size];
      theirs.forEach((v, id) => {
        const own = v._by === d.uid, m = mine.get(id);
        if (!m) { bad.push(st + '|' + id + ' never came'); return; }
        const f = [...new Set(Object.keys(v).concat(Object.keys(m)))].filter((k) => !(own && STAMPS.indexOf(k) >= 0) && !same(v[k], m[k]));
        if (f.length) bad.push(st + '|' + id + ' ' + JSON.stringify(f.map((k) => [k, m[k], v[k]])).slice(0, 200));
      });
      mine.forEach((v, id) => { if (!theirs.has(id)) bad.push(st + '|' + id + ' is held and not sent'); });
    }
    return { counts, bad };
  }

  /* ---------- the checks ---------- */
  let fails = 0;
  function check(name, cond, detail) {
    console.log((cond ? '  ok  ' : ' FAIL ') + name + (cond || detail === undefined ? '' : '\n        ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))));
    if (!cond) fails++;
    return !!cond;
  }
  /* The record is one and the same on every device named and on the server, field by field. */
  async function everywhere(label, devs, store, id) {
    const bad = [];
    for (const d of devs) { const x = await differs(d, store, id); if (x.length) bad.push(d.name + ' [field, held, server]: ' + JSON.stringify(x).slice(0, 700)); }
    check(label + ': the same record, field by field, on ' + devs.map((d) => d.name).join(', ') + ' and the server', !bad.length, bad.join('\n        '));
  }
  /* Nothing waits, nothing was put aside, and nobody was told that a change did not go. */
  function quietly(label, devs) {
    const bad = devs.filter((d) => !d.clean()).map((d) => d.name + ' ' + JSON.stringify(d.owes()));
    check(label + ': nothing waiting, nothing put aside, nobody told of a refusal (' + devs.map((d) => d.name).join(', ') + ')', !bad.length, bad.join('\n        '));
  }
  /* Each case on its own: one that throws is one failure, and the next still runs. */
  async function run(cases) {
    const only = process.env[P + '_ONLY'] ? new RegExp(process.env[P + '_ONLY']) : null;
    const t0 = Date.now();
    try {
      await start(o.first || SERVER);              // `first`: another tree's server, the one that was running before this one
      if (o.before) await o.before();
      for (const [name, fn] of cases) {
        if (only && !only.test(name)) continue;
        console.log('\n' + name);
        try { await fn(); } catch (e) { check('the case ran to its end', false, String((e && e.stack) || e).split('\n').slice(0, 5).join('\n        ')); }
      }
      const errs = [].concat(...devices.map((d) => d.errors.map((x) => d.name + ': ' + x.slice(0, 300))));
      check('no page wrote an error to its console', !errs.length, errs.slice(0, 5).join('\n        '));
    } catch (e) {
      check('the suite started', false, String((e && e.stack) || e));
    } finally {
      for (const d of devices) { try { await d.close(); } catch (e) { /* the server goes next */ } }
      await stop();
      fs.rmSync(DATA, { recursive: true, force: true });
    }
    console.log((fails ? '\n' + fails + ' FAILED' : '\nall ok') + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    process.exit(fails ? 1 : 0);
  }

  return { SERVER, CLIENT, start, stop, sql, change, row, rows, seed, makeUser, device, devices, exchange, sentTo, differs, wholeCopy, check, everywhere, quietly, run,
    port: () => port };
};
Object.assign(module.exports, { sleep, clone, same });
