/* What the suites of the joined app share: test_next_camera_browser.js, test_next_first_copy_browser.js,
 * test_next_labels_browser.js, test_next_login_line_browser.js, test_next_ontime_browser.js and
 * test_next_photo_line_browser.js. Not a check (no `test_` prefix).
 *
 * THE SERVER is a tree's own sync_server.py on a throwaway SQLite file, answering on one port, told on stdin what to be:
 *   server.build(sha)              the commit it is built from (what Vercel sets; read per request)
 *   server.rule(kind, path, n)     what it does to the requests whose path starts with `path`, the next n of them (all,
 *                                  without n), until server.clear():
 *                                    'fail 500'  answers that status          'cut'   closes the line, nothing done
 *                                    'hang'      never answers (till clear)   'mute'  does the work, and the answer is lost
 *                                    'late 4'    answers as it should, four seconds later
 *   server.asked()                 what was asked since the last time, as [method, path], and forgets it
 *   server.py(code)                runs Python inside the server (S is sync_server, out what comes back)
 *   server.rec(store, id)          a record as the server keeps it, or null
 * The paths a rule and asked() see are the server's own: a read made under /v2/data/ is seen without that part.
 *
 * NO PIN IS WRITTEN HERE OR PRINTED. The demo logins come with ENABLE_DEMO_SEED=1 and their published PINs (sync_server.py
 * SEED_USERS), refused by any other server; the roles that have none there get a login with a PIN drawn when the check
 * runs (server.addLogins), which reaches this process on the server's own pipe and is typed on the keypad. */
'use strict';
const { spawn } = require('child_process');
const GUARD = require('./v2_proc_guard.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* a commit id whose first seven characters say which build it is; the rest differs from run to run */
const sha = (c) => (c + Math.random().toString(16).slice(2) + '0'.repeat(40)).slice(0, 40);

const PHONE = { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 };
const DESK = { viewport: { width: 1366, height: 768 } };
const PINS = { 'u-owner': '1111', 'u-sup': '2222', 'u-store': '3333', 'u-m1': '0001', 'u-d1': '0010' };

const LAUNCHER = `
import io, json, os, sys, threading, time
${GUARD.PY_PARENT_WATCH}tree, app, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
sys.path.insert(0, tree)
os.chdir(tree)
import sync_server as S
from http.server import ThreadingHTTPServer
if app: S.APP_ROOT = app
S.db().close()
S.bootstrap()
ASKED, RULES, HELD = [], [], threading.Event()
def rule_for(path):
    for r in RULES:
        if path.startswith(r["path"]) and r["n"] != 0:
            if r["n"] > 0: r["n"] -= 1
            return r
    return None
class H(S.Handler):
    def _drop(self):
        self.close_connection = True
        try: self.connection.shutdown(2)
        except OSError: pass
    def _under_rule(self, serve):
        ASKED.append([self.command, self.path])
        r = rule_for(self.path)
        if not r: return serve(self)
        kind = r["kind"]
        if kind == "hang":
            HELD.wait(600)
            return self._drop()
        if kind == "cut": return self._drop()
        if kind.startswith("late "):
            time.sleep(float(kind.split()[1]))
            return serve(self)
        if kind == "mute":
            real, self.wfile = self.wfile, io.BytesIO()
            try: serve(self)
            finally:
                self.wfile = real
                self._drop()
            return
        n = int(self.headers.get("Content-Length") or 0)
        if n: self.rfile.read(n)
        b = b'{"error":"told to fail by the check"}'
        self.send_response(int(kind.split()[1]))
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)
    def do_GET(self): return self._under_rule(S.Handler.do_GET)
    def do_POST(self): return self._under_rule(S.Handler.do_POST)
    def log_message(self, *a): pass
class Srv(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
    allow_reuse_address = True
srv = Srv(("127.0.0.1", port), H)
def orders():
    global HELD
    for line in sys.stdin:
        o = json.loads(line)
        out = {"done": o["do"]}
        try:
            if o["do"] == "build": os.environ["VERCEL_GIT_COMMIT_SHA"] = o["sha"]
            elif o["do"] == "rule": RULES.append({"kind": o["kind"], "path": o["path"], "n": o["n"]})
            elif o["do"] == "clear":
                del RULES[:]
                held, HELD = HELD, threading.Event()
                held.set()
            elif o["do"] == "asked":
                out["asked"] = ASKED[:]
                del ASKED[:]
            elif o["do"] == "py": exec(o["code"], {"S": S, "out": out, "json": json, "time": time})
        except Exception as e:
            out["err"] = "%s: %s" % (type(e).__name__, e)
        print(json.dumps(out), flush=True)
threading.Thread(target=orders, daemon=True).start()
print(json.dumps({"ready": True}), flush=True)
srv.serve_forever()
`;

/* Nothing here may reach a real database, and no key of this machine is of any use to a throwaway server. */
const NEVER = ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'VERCEL_GIT_COMMIT_SHA', 'SESSION_TTL_SEC',
  'ALLOWED_ORIGIN', 'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY', 'NEXT_AT_ROOT', 'DEMO_FLEET', 'FEATURE_FLAGS', 'BUS_REPORT_TO', 'GPS_INGEST_TOKEN', 'AI_CRON_TOKEN'];

/* o: { tree, app, port, dir, build, env }. `dir` holds the database, so a server started again on it has what the one before had.
   It counts nobody's requests (RATE_LIMIT_OFF). One login may ask 120 times a minute; a phone asks 15 times by itself and
   twice with each save. A suite signs one login in on five pages at once, and that came to 119 in one minute (measured).
   With the limit reached every page of the login is told to wait for the rest of the minute, and a check that waits 20
   seconds gives up before that: so the press suite failed on GitHub (25 Dec 2026), and so it fails when the minute is used
   up on purpose. The limit has a suite of its own, test_ratelimit.py. */
class Server {
  constructor(o) { this.o = o; this.proc = null; this.waiting = []; }
  async start(over) {
    Object.assign(this.o, over || {});
    const o = this.o;
    const env = Object.assign({}, process.env);
    NEVER.forEach((k) => { delete env[k]; });
    Object.assign(env, { DB_PATH: path.join(o.dir, 'g.db'), UPLOADS_DIR: path.join(o.dir, 'uploads'), ENABLE_DEMO_SEED: '1', RATE_LIMIT_OFF: '1', PYTHONDONTWRITEBYTECODE: '1' },
      o.build ? { VERCEL_GIT_COMMIT_SHA: o.build } : {}, o.env || {});
    const proc = this.proc = spawn('python3', ['-c', LAUNCHER, o.tree, o.app || '', String(o.port)], { cwd: o.tree, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '', buf = '';
    proc.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    proc.stdin.on('error', () => { /* it was stopped with an order on its way */ });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the server did not start: ' + err.slice(-600))), 60000);
      proc.on('exit', (c) => { clearTimeout(timer); reject(new Error('the server ended (' + c + '): ' + err.slice(-600))); });
      proc.stdout.on('data', (d) => {
        buf += d;
        for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
          const line = buf.slice(0, i);
          if (line.startsWith('{"ready"')) { clearTimeout(timer); resolve(); }
          else if (line.startsWith('{"done"')) { const w = this.waiting.shift(); if (w) w(JSON.parse(line)); }
        }
      });
    });
    return this;
  }
  order(o) {
    return new Promise((resolve, reject) => {
      this.waiting.push((r) => (r.err ? reject(new Error('the server, asked to ' + o.do + ': ' + r.err)) : resolve(r)));
      this.proc.stdin.write(JSON.stringify(o) + '\n');
    });
  }
  build(s) { return this.order({ do: 'build', sha: s }); }
  rule(kind, p, n) { return this.order({ do: 'rule', kind, path: p, n: n === undefined ? -1 : n }); }
  clear() { return this.order({ do: 'clear' }); }
  async asked() { return (await this.order({ do: 'asked' })).asked; }
  py(code) { return this.order({ do: 'py', code }); }
  async rec(store, id) {
    const r = await this.py('c = S.db(); r = c.execute("SELECT data FROM records WHERE store=? AND id=?", (' + JSON.stringify(store) + ', ' + JSON.stringify(id) + ')).fetchone(); c.close(); out["rec"] = json.loads(r[0]) if r else None');
    return r.rec;
  }
  /* A login for each role the demo seed has none for: { role: [id, pin] }. The PIN is never shown. */
  async addLogins(roles) {
    return (await this.py(`
import secrets
out["logins"] = {}
for role in ${JSON.stringify(roles)}:
    while True:
        pin = "%04d" % secrets.randbelow(10000)
        if len(set(pin)) > 1 and not S.pin_refusal("", role, pin): break
    out["logins"][role] = [S.create_user("Seam " + role, role, pin)["id"], pin]
`)).logins;
  }
  async stop() {
    const p = this.proc;
    this.proc = null; this.waiting = [];
    if (!p || p.exitCode !== null || p.signalCode !== null) return;
    p.removeAllListeners('exit');
    const gone = new Promise((r) => p.once('exit', r));
    p.kill('SIGKILL');
    await gone;
  }
}

/* A person's device: one browser context, its worker, caches and database kept from open to open. */
async function device(browser, origin, size) {
  const ctx = await browser.newContext(size);
  await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* about:blank */ } }, origin);
  return ctx;
}
/* A page that keeps what went wrong on it: page.wrong holds each script error and console error, page.dialogs what the browser asked. */
async function pageOn(ctx) {
  const page = await ctx.newPage();
  page.wrong = []; page.dialogs = [];
  page.on('pageerror', (e) => page.wrong.push('threw: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') page.wrong.push(m.text()); });
  page.on('dialog', (d) => { page.dialogs.push(d.type()); d.dismiss().catch(() => {}); });
  return page;
}
/* A request that did not get through is the check's own doing; everything else said in the console is not. */
const threw = (page) => page.wrong.filter((t) => !/^Failed to load resource/.test(t));

async function signIn(page, uid, pin) {
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  await page.waitForSelector('.si [data-act="start"], .si [data-act="face"], .si-pad', { timeout: 30000 });
  if (await page.$('.si [data-act="start"]')) await page.click('.si [data-act="start"]');
  await page.waitForSelector(face + ', .si [data-act="all"]', { timeout: 30000 });
  if (!(await page.$(face))) await page.click('.si [data-act="all"]');
  await page.click(face);
  await page.waitForSelector('.si-pad', { timeout: 10000 });
  for (const d of (pin || PINS[uid])) await page.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await inside(page);
}
const inside = (page) => page.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
/* The first copy is whole: what the person may see is all on the device. */
const synced = (page, ms) => page.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling && r.complete; } catch (e) { return false; } }, null, { timeout: ms || 60000 });
/* Nothing of this device is waiting to be sent. */
const sent = (page, ms) => page.waitForFunction(() => Sync.info().pending === 0, null, { timeout: ms || 30000 }).then(() => true, () => false);

/* The words drawn at the last match of `sel`, one line per line; '' when nothing is there. */
const text = (page, sel) => page.evaluate((s) => { const a = document.querySelectorAll(s), e = a[a.length - 1]; return e ? e.innerText.replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim() : ''; }, sel);
/* The row under `scope` whose words hold `has`, marked so that it can be pressed: page.click(await row(...)). */
async function row(page, scope, has, ms) {
  const end = Date.now() + (ms || 8000);
  for (;;) {
    const hit = await page.evaluate((a) => {
      document.querySelectorAll('[data-t-row]').forEach((e) => e.removeAttribute('data-t-row'));
      const e = Array.from(document.querySelectorAll(a.scope + ' .k-row, ' + a.scope + ' .k-btn')).filter((x) => x.innerText.replace(/\s+/g, ' ').indexOf(a.has) >= 0)[0];
      if (!e) return false;
      /* by what it does, where that names it: a page drawn again before the press has lost the mark, and the press then
         waits for a row that never comes (test_next_login_line_browser.js L6, one run in three) */
      const of = (n) => '[' + n + '="' + e.getAttribute(n).replace(/["\\]/g, '\\$&') + '"]';
      const own = e.hasAttribute('data-act') ? ' ' + of('data-act') + (e.hasAttribute('data-args') ? of('data-args') : ':not([data-args])') : '';
      if (own && document.querySelectorAll(a.scope + own).length === 1) return own;
      e.setAttribute('data-t-row', ''); return ' [data-t-row]';
    }, { scope, has });
    if (hit) return scope + hit;
    if (Date.now() > end) throw new Error('no row under ' + scope + ' says "' + has + '"');
    await sleep(50);
  }
}
const toasts = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.k-toast')).map((t) => t.innerText).join(' | '));

/* Waits that run out are read as "no", so a check says what it saw instead of the run ending on the first. */
async function until(fn, ms) {
  const end = Date.now() + (ms || 8000);
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = false; }
    if (v || Date.now() > end) return v || false;
    await sleep(50);
  }
}

/* The checks: ok, FAIL with why, the count, and the run cut short said as a failure. */
function checks() {
  let fails = 0, n = 0;
  const check = (name, cond, why) => {
    n++;
    if (cond) console.log('  ok  ' + name);
    else { console.log(' FAIL ' + name + '\n        ' + (why === undefined ? 'false' : typeof why === 'string' ? why : JSON.stringify(why))); fails++; }
    return !!cond;
  };
  return { check, fails: () => fails, count: () => n };
}
async function run(launch, work) {
  const c = checks(), t0 = Date.now();
  let browser = null;
  try { browser = await launch(); } catch (e) {
    console.log('NOT MEASURED: no Chrome could be started (' + ((e && e.message) || e) + '); nothing below was checked');
    process.exit(0);
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'next-seam-')), servers = [];
  try { await work({ browser, dir, check: c.check, server: (o) => { const s = new Server(o); servers.push(s); return s; } }); }
  catch (e) { c.check('the run', false, (e && e.stack) || String(e)); }
  for (const s of servers) await s.stop().catch(() => {});
  await browser.close().catch(() => {});
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  console.log(c.fails() ? '\n' + c.fails() + ' FAILED' : '\nall ' + c.count() + ' ok, ' + Math.round((Date.now() - t0) / 1000) + ' s');
  process.exit(c.fails() ? 1 : 0);
}

/* A TIME THAT HOLDS ON A BUSY MACHINE. The plan's budgets (250 ms from the tap to the list) are for the office's PC, taken
 * as six times slower than the machine they were set on. Read off the clock they hold only on a machine with nothing else
 * to do: with eight suites at once GitHub's took 300 to 1,000 ms for what takes 60 to 200 alone (22 Dec 2026). So this
 * reads what the page's own thread worked (Chrome's ThreadTime), to which waiting for a turn adds nothing, and sets it
 * against one loop run on the same page in the same minute, for a processor that is slower or shared.
 *   line      the browser's own address (lineTo(profile folder))
 *   works     { name: function }: what is measured, each run in every round
 *   most      the budget: five rounds, and ten more while one of them is over it
 *   between   run before each round and not measured
 * Answers { ms: { name: on the office's PC }, slower: this processor against that one, all: what was read, outs } */
const LOOP_MS = 13;             // the loop on the machine the budgets were set on, quiet (12 to 14.5)
const lineTo = (dir) => { const at = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n'); return 'ws://127.0.0.1:' + at[0] + at[1]; };
async function costs(line, page, works, most, between) {
  const mark = 'measured ' + Math.random().toString(36).slice(2), was = await page.evaluate((n) => { const t = document.title; document.title = n; return t; }, mark);
  const ws = new WebSocket(line), waits = new Map(), names = Object.keys(works), all = { loop: [] }, outs = {};
  await new Promise((go, no) => { ws.onopen = go; ws.onerror = () => no(new Error('no second line to the browser')); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data), w = waits.get(m.id); if (w) { waits.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } };
  let n = 0;
  const send = (method, params, sessionId) => new Promise((go, no) => { waits.set(++n, [go, no]); ws.send(JSON.stringify({ id: n, method, params: params || {}, sessionId })); });
  names.forEach((k) => { all[k] = []; outs[k] = []; });
  const slower = () => Math.max(1, Math.min(...all.loop) / LOOP_MS), ms = (k) => Math.round(Math.min(...all[k]) * 6 / slower());
  try {
    const t = await until(async () => (await send('Target.getTargets')).targetInfos.filter((x) => x.type === 'page' && x.title === mark)[0], 5000);
    const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    await send('Performance.enable', {}, sessionId);
    const spent = async () => (await send('Performance.getMetrics', {}, sessionId)).metrics.filter((m) => m.name === 'ThreadTime')[0].value * 1000;
    const take = async (k, fn) => { const a = await spent(), out = await fn(); all[k].push(Math.round((await spent() - a) * 10) / 10); if (outs[k]) outs[k].push(out); };
    for (let i = 0; i < 15 && (i < 5 || names.some((k) => ms(k) > most)); i++) {
      if (between) await between(i);
      await take('loop', () => page.evaluate(() => { let x = 0; for (let j = 0; j < 1e7; j++) x += j % 7; return x; }));
      for (const k of names) await take(k, works[k]);
    }
  } finally { ws.close(); await page.evaluate((x) => { document.title = x; return true; }, was); }
  const at = {}; names.forEach((k) => { at[k] = ms(k); });
  return { ms: at, slower: Math.round(slower() * 100) / 100, all, outs };
}

module.exports = { Server, PHONE, DESK, PINS, sha, sleep, device, pageOn, threw, signIn, inside, synced, sent, text, row, toasts, until, lineTo, costs, run };
