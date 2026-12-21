/* Saathi Next's service worker (next/sw.js) in a real Chrome against the real server: a warm open, the very next open
 * after a deploy (one that changes a file, and one that adds a file to the shell), and an open with no signal. The
 * rules one by one, each broken alone and watched go red, are test_next_sw.js; this file is the paths a person meets.
 *
 * Run: node test_next_sw_browser.js            (exits non-zero on any failure)
 * Env: NEXTSW_PORT  port for the server (default 8797; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTSW_ROOT  the tree under test, by default this one: its sync_server.py serves a copy of its next/, v2/ and
 *                   icons/, so a deploy can change a file without touching the tree
 *
 * A deploy is what Vercel does: the server answers with another commit (VERCEL_GIT_COMMIT_SHA, read per request, told
 * on the launcher's stdin) and a changed file -- next/kit.js says which build it is (window.__nextSwBuild). The device
 * keeps everything it has (one browser context: its worker and its caches). "No signal" is the server stopped.
 *
 * RED BEFORE THE CHANGE (17 Dec speed audit, #5a): NEXTSW_ROOT=<a tree of the commit before> node test_next_sw_browser.js
 * Its worker asked the network first for every file, through the browser's own cache, and the server's words for
 * that cache are max-age=0, stale-while-revalidate. Measured there (Chrome 158, 18-19 Dec): check 1 red, the warm open
 * asked the server for files of the shell 76 times in one run and 120 in another -- each file once or twice, the
 * worker's request and Chrome's own behind the page, past the worker, as the timing fell; check 2 red, the very next
 * open after a deploy ran the build before it (the browser's cache answered with the stale copy and fetched the new
 * one behind it, for the open after); check 3's "one build" red (its one cache is named for no build) and check 4 red;
 * check 5 red, the very next open after a deploy that adds a shell file ran the build before, the same way (and its
 * "keeps the build whole" red, there being no build kept). The open with no signal, no error on any page, and in
 * check 5 the deploy's own worker taking charge and the app opening with no signal with the new file, hold there too:
 * GUARDS, what the fast open must not give up. Each check was also watched go red with its own rule broken in
 * next/sw.js alone; the commits that added and changed this file name the breaks.
 * Against the first version of this change, which kept such a deploy with the list it had, check 5's "keeps the build
 * whole" was red (19 Dec: no build on the device held the new file) while its open with no signal still ran the new
 * file -- no cache of the worker held it, so the browser's own copy, left by the open before, is what answered. So
 * that part reads Cache Storage itself.
 *
 * No PIN is typed or written: nobody signs in. If no Chrome can be started the checks are reported NOT MEASURED and
 * the suite exits 0 saying so, the stance test_v2_signin_browser.js takes. A server that will not start is a FAILURE. */
'use strict';
const { launch } = require('./next_cdp.js');
const { spawn } = require('child_process');
const GUARD = require('./v2_proc_guard.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTSW_ROOT || __dirname);
const PORT = Number(process.env.NEXTSW_PORT || 8797);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const sha = (c) => (c + Math.random().toString(16).slice(2) + '0000000000000000000000000000000000000000').slice(0, 40);
const A = sha('aa');
const B = sha('bb');
const C = sha('cc');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* What a page of this app asks for: SHELL and ALSO, read out of the worker under test as test_next_frame.js reads them. */
const SRC = fs.readFileSync(path.join(ROOT, 'next', 'sw.js'), 'utf8');
const quoted = (m) => (m ? (m[1].match(/'([^']+)'/g) || []).map((q) => q.slice(1, -1)) : []);
const KEPT = new Set(quoted(/const SHELL = \[([\s\S]*?)\];/.exec(SRC)).concat(quoted(/const ALSO = \[([\s\S]*?)\];/.exec(SRC)))
  .map((u) => new URL(u, ORIGIN + '/next/sw.js').pathname));
const isShellFile = (p) => p.indexOf('?') < 0 && KEPT.has(p);

/* ---------------------------------------------------------------- the server: the tree's sync_server.py, told on stdin */

const LAUNCHER = `
import json, os, sys, threading
${GUARD.PY_PARENT_WATCH}tree, app, port = sys.argv[1], sys.argv[2], int(sys.argv[3])
sys.path.insert(0, tree)
os.chdir(tree)
import sync_server as S
from http.server import ThreadingHTTPServer
S.APP_ROOT = app
S.db().close()
S.bootstrap()
LOG = []
class H(S.Handler):
    def do_GET(self):
        LOG.append(self.path)
        return S.Handler.do_GET(self)
    def log_message(self, *a):
        pass
class Srv(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
srv = Srv(("127.0.0.1", port), H)
def orders():
    for line in sys.stdin:
        w = line.split()
        if not w: continue
        out = {"done": line.strip()}
        if w[0] == "build": os.environ["VERCEL_GIT_COMMIT_SHA"] = w[1]
        elif w[0] == "env": os.environ[w[1]] = w[2]
        elif w[0] == "log":
            out["log"] = LOG[:]
            del LOG[:]
        print(json.dumps(out), flush=True)
threading.Thread(target=orders, daemon=True).start()
print(json.dumps({"ready": True}), flush=True)
srv.serve_forever()
`;

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'next-sw-'));
const APP = path.join(DATA, 'app');
['next', 'v2', 'icons'].forEach((d) => fs.cpSync(path.join(ROOT, d), path.join(APP, d), { recursive: true }));
const KIT = fs.readFileSync(path.join(ROOT, 'next', 'kit.js'), 'utf8');
/* The deploy's changed file: kit.js, saying which build it is. */
const ship = (name) => fs.writeFileSync(path.join(APP, 'next', 'kit.js'), KIT + '\n;self.__nextSwBuild = ' + JSON.stringify(name) + ';\n');
/* A deploy that adds a file to the shell, as a slice does: the file, its <script> in index.html, and its entry in
 * sw.js's SHELL (test_next_frame.js holds the two lists equal), so the deploy brings a worker of its own. */
const ADDED = 'sheets/swcheck.js';
function addShellFile(name) {
  const at = (f) => path.join(APP, 'next', f);
  fs.writeFileSync(at(ADDED), 'self.__nextSwAdded = ' + JSON.stringify(name) + ';\n');
  const html = fs.readFileSync(at('index.html'), 'utf8');
  const sw = fs.readFileSync(at('sw.js'), 'utf8');
  const tag = '<script src="desk.js"></script>';
  const entry = "  'desk.js',\n";
  if (html.split(tag).length !== 2 || sw.split(entry).length !== 2) throw new Error('index.html or sw.js is not as this check expects');
  fs.writeFileSync(at('index.html'), html.replace(tag, '<script src="' + ADDED + '"></script>\n' + tag));
  fs.writeFileSync(at('sw.js'), sw.replace(entry, "  '" + ADDED + "',\n" + entry));
}

let server = null;
function startServer(build, extra) {
  const env = Object.assign({}, process.env, {
    DB_PATH: path.join(DATA, 'g.db'), UPLOADS_DIR: path.join(DATA, 'uploads'), ENABLE_DEMO_SEED: '1', VERCEL_GIT_COMMIT_SHA: build
  }, extra || {});
  /* Nothing here may reach a real database. */
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC', 'ALLOWED_ORIGIN',
   'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY'].forEach((k) => { delete env[k]; });
  if (!extra || !extra.NEXT_AT_ROOT) delete env.NEXT_AT_ROOT;
  const py = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const proc = spawn(py, ['-c', LAUNCHER, ROOT, APP, String(PORT)], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const s = { proc, out: '', waiters: [] };
  return new Promise((resolve, reject) => {
    let err = '';
    const timer = setTimeout(() => reject(new Error('the server did not start in 60 s: ' + err.slice(-800))), 60000);
    proc.stdout.on('data', (d) => {
      s.out += d;
      if (!server && s.out.indexOf('{"ready": true}') >= 0) { clearTimeout(timer); server = s; resolve(s); }
      let i;
      while ((i = s.out.indexOf('\n')) >= 0) {
        const line = s.out.slice(0, i);
        s.out = s.out.slice(i + 1);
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
const served = async () => (await order('log')).log;
async function stopServer() {
  if (!server) return;
  const s = server;
  server = null;
  const gone = new Promise((r) => s.proc.once('exit', r));
  s.proc.kill();
  await gone;
}

/* ---------------------------------------------------------------- a device: a browser context of its own */

async function device(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  /* v2/sync.js defaults to port 8766 on a local host; the server is on NEXTSW_PORT (test_next_browser.js does the same). */
  await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ } }, ORIGIN);
  /* Each page counts the times another worker takes charge of it (a new worker activating and claiming its pages). */
  await ctx.addInitScript(() => {
    self.__nextSwTakeovers = 0;
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('controllerchange', () => { self.__nextSwTakeovers++; });
  });
  return ctx;
}
/* One open of the app in a new tab of the device: the page loaded, the sign-in drawn, and what it ran. */
async function open(ctx, at) {
  const page = await ctx.newPage();
  const log = { errors: [] };
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push('console: ' + m.text()); });
  // a page that does not load at all (no answer for it) is an open that failed, not a run that stops
  const failed = await page.goto(ORIGIN + at).then(() => null, (e) => (e && e.message) || String(e));
  if (failed) log.errors.push(failed);
  const drawn = !failed && await page.waitForSelector('.si', { timeout: 30000 }).then(() => true, () => false);
  const ran = await page.evaluate(() => ({ build: self.__nextSwBuild || null, added: self.__nextSwAdded || null,
    app: typeof Kit !== 'undefined' && typeof App !== 'undefined' }))
    .catch(() => ({ build: null, added: null, app: false }));
  return { page, log, drawn, build: ran.build, added: ran.added, app: ran.app };
}
/* The page's worker has taken charge (it does once its install has kept a build whole and it has activated). */
async function inCharge(page) {
  await page.waitForFunction(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller), null, { timeout: 60000 });
}

let fails = 0;
const ok = (name) => console.log('  ok  ' + name);
const bad = (name, why) => { console.log(' FAIL ' + name + '\n        ' + why); fails++; };
function check(name, cond, why) { if (cond) ok(name); else bad(name, why || 'false'); }
const shellIn = (log) => log.filter(isShellFile);
const twice = (log) => shellIn(log).filter((p, i, a) => a.indexOf(p) !== i);

(async () => {
  let browser = null;
  try {
    browser = await launch();
  } catch (e) {
    console.log('NOT MEASURED: no Chrome could be started (' + ((e && e.message) || e) + '); nothing below was checked');
    process.exit(0);
  }
  try {
    ship('A');
    await startServer(A);
    const dev = await device(browser);
    const first = await open(dev, '/next/');
    await inCharge(first.page);
    check('the first open runs build A and its worker takes charge', first.build === 'A' && first.drawn && first.app,
      JSON.stringify({ build: first.build, drawn: first.drawn, app: first.app, errors: first.log.errors }));

    /* 1. A warm open of the build the device keeps. */
    await served();
    const warm = await open(dev, '/next/');
    const warmLog = await served();
    check('1. a warm open of the build the device keeps runs it and downloads no file of the shell',
      warm.build === 'A' && warm.drawn && shellIn(warmLog).length === 0,
      'ran ' + warm.build + ', drawn ' + warm.drawn + '; shell files downloaded: ' + shellIn(warmLog).length + ' ' + JSON.stringify(shellIn(warmLog).slice(0, 6)));
    check('1. ...asking the server one question: which build it is', warmLog.indexOf('/v2/seats.js?build') >= 0,
      'the server was asked: ' + JSON.stringify(warmLog));
    check('1. ...with no error on the page', warm.log.errors.length === 0, warm.log.errors.join('\n        '));

    /* 2. A deploy, and the very next open. */
    ship('B');
    await order('build ' + B);
    const next = await open(dev, '/next/');
    const nextLog = await served();
    check('2. the very next open after a deploy runs the deploy (no second reload)', next.build === 'B' && next.drawn,
      'ran ' + next.build + ', drawn ' + next.drawn + '; errors: ' + next.log.errors.join(' | '));
    check('2. ...downloading each of its files once', shellIn(nextLog).length > 0 && twice(nextLog).length === 0,
      'shell files: ' + shellIn(nextLog).length + '; twice: ' + JSON.stringify(twice(nextLog).slice(0, 6)));
    check('2. ...with no error on the page', next.log.errors.length === 0, next.log.errors.join('\n        '));
    const again = await open(dev, '/next/');
    const againLog = await served();
    check('2. ...and the open after it is warm again', again.build === 'B' && shellIn(againLog).length === 0,
      'ran ' + again.build + '; shell files downloaded: ' + shellIn(againLog).length);

    /* 3. No signal. At an address the browser's own cache has never held (the query): that cache keeps the page as the
       first open loaded it and answers it stale (stale-while-revalidate) with the server gone, so at /next/ an open
       with the worker's kept page broken still drew -- seen. The worker takes /next/?... as the page; only it can
       answer this. */
    await stopServer();
    const off = await open(dev, '/next/?nosignal');
    check('3. with no signal the app opens, from the build it ran last', off.build === 'B' && off.app && off.drawn,
      JSON.stringify({ build: off.build, app: off.app, drawn: off.drawn, errors: off.log.errors }));
    const kept = off.drawn ? await off.page.evaluate(() => caches.keys()) : 'not read: the app did not open';
    check('3. ...and the device keeps that one build of the app', JSON.stringify(kept) === JSON.stringify(['garage-saathi-next-build-' + B.slice(0, 7)]),
      'caches: ' + JSON.stringify(kept));
    await dev.close();

    /* 4. At "/", the day Saathi Next is the app there. */
    ship('A');
    await startServer(A, { NEXT_AT_ROOT: '1' });
    const root = await device(browser);
    const r1 = await open(root, '/');
    await inCharge(r1.page);
    await served();
    const r2 = await open(root, '/');
    const r2Log = await served();
    check('4. NEXT_AT_ROOT=1: a warm open of "/" runs the build kept and downloads no file of the shell',
      r2.build === 'A' && r2.drawn && shellIn(r2Log).length === 0,
      'ran ' + r2.build + ', drawn ' + r2.drawn + '; shell files downloaded: ' + JSON.stringify(shellIn(r2Log).slice(0, 6)) + '; asked: ' + JSON.stringify(r2Log.slice(0, 8)));
    await root.close();

    /* 5. A deploy that adds a file to the shell, as each new sheet does: it brings a worker of its own. The worker in
       charge must run it at the very next open, from the server, past the browser's copies of the build before (they
       are what the network-first worker ran); and it must not keep it with the files IT names (the new file left
       out), or the deploy's worker may find it kept and keep it as it is, and the app opens with no signal without
       the new file. */
    await stopServer();
    ship('A');
    await startServer(A);
    const shelf = await device(browser);
    const s1 = await open(shelf, '/next/');
    await inCharge(s1.page);
    ship('C');
    addShellFile('C');
    await order('build ' + C);
    const s2 = await open(shelf, '/next/');
    check('5. a deploy that adds a shell file: the very next open runs it, the new file with it', s2.build === 'C' && s2.added === 'C' && s2.drawn,
      JSON.stringify({ build: s2.build, added: s2.added, drawn: s2.drawn, errors: s2.log.errors }));
    const tookOver = await s2.page.waitForFunction(() => self.__nextSwTakeovers > 0, null, { timeout: 60000 }).then(() => true, () => false);
    check('5. ...the deploy\'s own worker takes charge', tookOver, 'no other worker took charge of the page in 60 s');
    /* ...having kept the build with the new file in it. Read from Cache Storage, not from an open with no signal alone:
       that open can be answered by the browser's own copy of the file, which the open before left there. */
    const keptIn = await s2.page.evaluate(async (f) => {
      for (const n of await caches.keys()) {
        if (n.indexOf('garage-saathi-next-build-') === 0 && await (await caches.open(n)).match('/next/' + f)) return n;
      }
      return null;
    }, ADDED).catch((e) => 'error: ' + e.message);
    check('5. ...and keeps the build whole, the new file with it', !!keptIn && keptIn.indexOf('error') !== 0,
      'no build kept on the device holds ' + ADDED + ' (' + keptIn + ')');
    await stopServer();
    const s3 = await open(shelf, '/next/?nosignal5');
    check('5. ...and with no signal the app opens with the new file', s3.build === 'C' && s3.added === 'C' && s3.drawn && s3.app,
      JSON.stringify({ build: s3.build, added: s3.added, drawn: s3.drawn, app: s3.app, errors: s3.log.errors }));
    await shelf.close();
  } catch (e) {
    bad('the run', (e && e.stack) || e);
  } finally {
    await browser.close().catch(() => {});
    await stopServer().catch(() => {});
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  }
  console.log(fails ? '\n' + fails + ' FAILED (' + ROOT + ')' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
