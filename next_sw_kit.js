/* What the two real-browser suites of Saathi Next's service worker share (test_next_sw_browser.js,
 * test_next_sw_upgrade_browser.js): a server a deploy can happen on, and a device it reaches. Not a check (no `test_`
 * prefix). Taken out of test_next_sw_browser.js as it was, and given a tree for each start, and what 'hold' and 'edge' do.
 *
 * The server is a tree's own sync_server.py serving a copy of an app's next/, v2/ and icons/, so a deploy can change a
 * file without touching the tree. A deploy is what Vercel does: the server answers with another commit
 * (VERCEL_GIT_COMMIT_SHA, read per request) and other files. Told on the launcher's stdin:
 *   build <sha>    which commit it is        app <dir>    which files it serves        env <name> <value>
 *   hold <path>    that path is not answered until `free`     log    every path asked for since the last `log`
 *   lose <path>    the next one who asks for it gets no answer: the connection closes, as on a weak line
 *   edge           from now on Cache-Control goes to the browser as Vercel's edge sends it: the edge keeps s-maxage and
 *                  stale-while-revalidate for itself, and a browser that got them would answer with its own old copies
 * "No signal" is the server stopped.
 *
 * No PIN is typed or written: nobody signs in. */
'use strict';
const { spawn } = require('child_process');
const GUARD = require('./v2_proc_guard.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const LAUNCHER = `
import json, os, socket, sys, threading, time
${GUARD.PY_PARENT_WATCH}tree, app, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
sys.path.insert(0, tree)
os.chdir(tree)
import sync_server as S
from http.server import ThreadingHTTPServer
S.APP_ROOT = app
S.db().close()
S.bootstrap()
LOG = []
HELD = set()
LOST = []
EDGE = os.environ.get("AS_EDGE") == "1"
class H(S.Handler):
    def do_GET(self):
        LOG.append(self.path)
        while self.path in HELD: time.sleep(0.05)
        if self.path in LOST:
            LOST.remove(self.path)
            self.close_connection = True
            return self.connection.shutdown(socket.SHUT_RDWR)
        return S.Handler.do_GET(self)
    def send_header(self, k, v):
        if EDGE and k.lower() == "cache-control" and "s-maxage" in v: v = "public, max-age=0, must-revalidate"
        return S.Handler.send_header(self, k, v)
    def log_message(self, *a):
        pass
class Srv(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
srv = Srv(("127.0.0.1", port), H)
def say(o):
    # one whole line in one write
    sys.stdout.write(json.dumps(o) + "\\n")
    sys.stdout.flush()
def orders():
    global EDGE
    for line in sys.stdin:
        w = line.split()
        if not w: continue
        out = {"done": line.strip()}
        if w[0] == "build": os.environ["VERCEL_GIT_COMMIT_SHA"] = w[1]
        elif w[0] == "app": S.APP_ROOT = w[1]
        elif w[0] == "env": os.environ[w[1]] = w[2]
        elif w[0] == "hold": HELD.add(w[1])
        elif w[0] == "free": HELD.clear()
        elif w[0] == "lose": LOST.append(w[1])
        elif w[0] == "edge": EDGE = True
        elif w[0] == "log":
            out["log"] = LOG[:]
            del LOG[:]
        say(out)
threading.Thread(target=orders, daemon=True).start()
say({"ready": True})
srv.serve_forever()
`;

module.exports = function (port) {
  const ORIGIN = 'http://127.0.0.1:' + port;
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'next-sw-'));
  const sha = (c) => (c + Math.random().toString(16).slice(2) + '0000000000000000000000000000000000000000').slice(0, 40);

  /* A copy of a tree's app, for a deploy to change. */
  function copyApp(tree, name) {
    const app = path.join(DATA, name);
    ['next', 'v2', 'icons'].forEach((d) => fs.cpSync(path.join(tree, d), path.join(app, d), { recursive: true }));
    // and the files at the root that the shell names (/duty.js): a build with one of them missing is never kept
    (fs.readFileSync(path.join(tree, 'next', 'sw.js'), 'utf8').match(/'\/[\w-]+\.js'/g) || []).forEach((f) => fs.copyFileSync(path.join(tree, f.slice(2, -1)), path.join(app, f.slice(2, -1))));
    return app;
  }

  /* ---------------------------------------------------------------- the server */

  let server = null;
  function start(tree, app, build, extra) {
    const env = Object.assign({}, process.env, {
      DB_PATH: path.join(DATA, 'g.db'), UPLOADS_DIR: path.join(DATA, 'uploads'), ENABLE_DEMO_SEED: '1', VERCEL_GIT_COMMIT_SHA: build
    }, extra || {});
    /* Nothing here may reach a real database. */
    ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC', 'ALLOWED_ORIGIN',
     'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY'].forEach((k) => { delete env[k]; });
    if (!extra || !extra.NEXT_AT_ROOT) delete env.NEXT_AT_ROOT;
    const py = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
    const proc = spawn(py, ['-B', '-c', LAUNCHER, tree, app, String(port)], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    const s = { proc, out: '', waiters: [] };
    return new Promise((resolve, reject) => {
      let err = '';
      const timer = setTimeout(() => reject(new Error('the server did not start in 60 s: ' + err.slice(-800))), 60000);
      proc.stdout.on('data', (d) => {
        s.out += d;
        let i;
        /* Whole lines only, "ready" too: with PYTHONUNBUFFERED set, a print() is two writes, the text and then its line end. An order
         * sent between the two was answered on the same line as "ready", and its answer was never found. */
        while ((i = s.out.indexOf('\n')) >= 0) {
          const line = s.out.slice(0, i);
          s.out = s.out.slice(i + 1);
          if (line === '{"ready": true}') { clearTimeout(timer); server = s; resolve(s); }
          if (line.indexOf('{"done"') === 0) { const m = JSON.parse(line); const w = s.waiters.shift(); if (w) w(m); }
        }
      });
      proc.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
      proc.on('exit', (code) => { clearTimeout(timer); if (server !== s) reject(new Error('the server exited (' + code + '): ' + err.slice(-800))); });
    });
  }
  function order(what) {
    const s = server;
    return new Promise((res) => { s.waiters.push(res); s.proc.stdin.write(what + '\n'); });
  }
  /* Every path the server was asked for since the last call. */
  const asked = async () => (await order('log')).log;
  async function stop() {
    if (!server) return;
    const s = server;
    server = null;
    const gone = new Promise((r) => s.proc.once('exit', r));
    s.proc.kill();
    await gone;
  }

  /* ---------------------------------------------------------------- a device: a browser context of its own */

  async function device(browser, o) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 } }, o));
    /* v2/sync.js defaults to port 8766 on a local host; the server is on a port of its own (test_next_browser.js does the same). */
    await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ } }, ORIGIN);
    /* Each page counts the times another worker takes charge of it (a new worker activating and claiming its pages). */
    await ctx.addInitScript(() => {
      self.__nextSwTakeovers = 0;
      if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('controllerchange', () => { self.__nextSwTakeovers++; });
    });
    return ctx;
  }
  /* One open of the app in a new tab of the device: the page loaded, the sign-in drawn, and what `ran` reads in it. */
  async function open(ctx, at, ran) {
    const page = await ctx.newPage();
    const log = { errors: [] };
    page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') log.errors.push('console: ' + m.text()); });
    // a page that does not load at all (no answer for it) is an open that failed, not a run that stops
    const failed = await page.goto(ORIGIN + at).then(() => null, (e) => (e && e.message) || String(e));
    if (failed) log.errors.push(failed);
    const drawn = !failed && await page.waitForSelector('.si', { timeout: 30000 }).then(() => true, () => false);
    const app = !failed && await page.evaluate(() => typeof Kit !== 'undefined' && typeof App !== 'undefined').catch(() => false);
    return Object.assign({ page, log, drawn, app }, failed ? {} : await page.evaluate(ran).catch(() => ({})));
  }
  /* The page's worker has taken charge (it does once its install has kept a build whole and it has activated). */
  async function inCharge(page) {
    await page.waitForFunction(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller), null, { timeout: 60000 });
  }

  const K = { ORIGIN, DATA, sha, copyApp, start, order, asked, stop, device, open, inCharge, fails: 0 };
  K.bad = (name, why) => { console.log(' FAIL ' + name + '\n        ' + why); K.fails++; };
  K.check = (name, cond, why) => { if (cond) console.log('  ok  ' + name); else K.bad(name, why || 'false'); };
  return K;
};
