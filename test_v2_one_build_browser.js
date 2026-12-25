/* Garage Saathi v2 -- one build of the app on a device, whole, and every open page moved onto a new build together:
 * the paths in a REAL Chrome against the REAL server (round 2b of the 22 Nov 2026 audit). Run:
 *     node test_v2_one_build_browser.js            Exits non-zero on any failure.
 *
 * A deploy is the server answering with another build id while the device keeps everything it has: its storage,
 * its service worker and its caches (every *.localhost name is its own device). The server is sync_server.py from
 * the tree under test on a temp database; it is told, on its stdin, to serve another build ("a deploy"), to answer
 * one file 500 ("a file failing in the install"), and it is stopped for "no signal". The rules themselves, one by
 * one and broken one at a time, are test_v2_one_build.js; this file is the paths a person meets.
 *
 * RED ON ROUND 2: git archive 1234fde | tar -x -C /tmp/gs-1234fde && V2OB_ROOT=/tmp/gs-1234fde node test_v2_one_build_browser.js
 * Its worker never changes between deploys, so nothing below moves; the one check that holds there too (the app
 * opens with no signal) is marked GUARD.
 *
 * No PIN is written anywhere: the demo accounts are given random PINs as the server first starts. Knobs: CHROME_BIN,
 * PYTHON, V2OB_PORT, V2OB_ROOT, V2OB_ONLY (a substring of the check names), V2OB_ROUND2 (a tree of round 2's build
 * for the last check; by default `git archive 1234fde` of this repo).
 *
 * If no Chrome can be started the checks are reported NOT MEASURED and the suite exits 0 saying so, the stance
 * test_v2_signin_browser.js takes. A server that will not start is a FAILURE.
 *
 * TWO FILES (round 7's branch, the audit's point 10 of 29 Nov: no check file above about half of the suite's 300 s on
 * this Mac under the suite's own load; this one ran at 194 to 205 s). This file runs checks 1 to 4, and
 * test_v2_one_build_2_browser.js runs checks 5 to 12 from this same file, each with its own server, database and
 * Chrome, side by side in the suite. Every check sets up its own build and its own devices, so none depends on another.
 * The second file's knobs are V2OB2_PORT, V2OB2_ROOT, V2OB2_ONLY and V2OB2_ROUND2.
 */
'use strict';
process.env.TZ = process.env.TZ || 'UTC';
const { spawn, execFileSync } = require('child_process');
// Round 6b, the audit's list of 29 Nov, point 6: what this check starts does not outlive it (v2_proc_guard.js).
const GUARD = require('./v2_proc_guard.js');
/* Round 6b, the audit's list of 29 Nov, point 8: this file has a browser of its own, and its waits now say what the page
 * showed when one runs out -- the kit's own recorder and report (v2_browser_kit.js RECORDER, stateExpr). */
const KIT = require('./v2_browser_kit.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Which file runs this: 1 (this one, checks 1 to 4) or 2 (test_v2_one_build_2_browser.js, checks 5 to 12), and its knobs.
const PART = global.__V2OB_PART === 2 ? 2 : 1;
const P = PART === 2 ? 'V2OB2' : 'V2OB';
const ROOT = path.resolve(process.env[P + '_ROOT'] || __dirname);
const ONLY = process.env[P + '_ONLY'] || '';
let PORT = Number(process.env[P + '_PORT'] || 0);
const sha = (c) => (c + Math.random().toString(16).slice(2) + '0000000000000000000000000000000000000000').slice(0, 40);
const A = sha('aa');
const B = sha('bb');
const R2 = sha('cc');
const short = (s) => s.slice(0, 7);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { throw new Error(msg); }
function assert(cond, msg) { if (!cond) fail(msg); }
function unmeasurable(why) { const e = new Error(why); e.unmeasurable = true; return e; }

/* =====================================================================================================
 * THE SERVER: sync_server.py from a tree, on one temp database for the whole run, told what to do on stdin
 * ===================================================================================================== */
const LAUNCHER = `
import json, os, secrets, sys, threading
${GUARD.PY_PARENT_WATCH}root, port, pinfile = sys.argv[1], int(sys.argv[2]), sys.argv[3]
sys.path.insert(0, root)
os.chdir(root)
import sync_server as S
from http.server import ThreadingHTTPServer
S.db().close()
S.bootstrap()
if os.path.exists(pinfile):
    pins = json.load(open(pinfile))
else:
    pins = {}
    def row(uid):
        c = S.db(); r = c.execute("SELECT id,name,role FROM users WHERE id=?", (uid,)).fetchone(); c.close(); return r
    for uid in ("u-owner", "u-sup"):
        r = row(uid)
        while True:
            p = "%04d" % secrets.randbelow(10000)
            if len(set(p)) > 1 and not S.pin_refusal(uid, r[2], p):
                break
        S.set_pin(uid, p); pins[uid] = p
    json.dump(pins, open(pinfile, "w"))
FAIL = set()
class H(S.Handler):
    def do_GET(self):
        if self.path.split("?")[0] in FAIL:
            self.send_response(500); self.send_header("Content-Length", "0"); self.end_headers(); return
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
        if w[0] == "build": os.environ["VERCEL_GIT_COMMIT_SHA"] = w[1]
        elif w[0] == "fail": FAIL.add(w[1])
        elif w[0] == "heal": FAIL.clear()
        print(json.dumps({"done": line.strip()}), flush=True)
threading.Thread(target=orders, daemon=True).start()
print(json.dumps({"ready": True, "port": srv.server_address[1], "pins": pins}), flush=True)
srv.serve_forever()
`;

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2ob-'));
let SERVER = null;          // { proc, tree, out }
let PINS = {};

function startServer(tree, build) {
  const env = Object.assign({}, process.env, {
    DB_PATH: path.join(DATA, 'sync.db'), UPLOADS_DIR: path.join(DATA, 'uploads'),
    ENABLE_DEMO_SEED: '1', VERCEL_GIT_COMMIT_SHA: build,
  });
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC',
   'ALLOWED_ORIGIN', 'ANTHROPIC_API_KEY'].forEach((k) => { delete env[k]; });
  const py = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const proc = spawn(py, ['-c', LAUNCHER, tree, String(PORT), path.join(DATA, 'pins.json')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const s = { proc, tree, out: '', waiters: [] };
  return new Promise((resolve, reject) => {
    let err = '';
    const timer = setTimeout(() => reject(new Error('the server did not start in 60 s: ' + err.slice(-800))), 60000);
    proc.stdout.on('data', (d) => {
      s.out = (s.out + d).slice(-20000);
      const lines = s.out.split('\n');
      const ready = lines.find((l) => l.indexOf('{"ready"') === 0);
      if (ready && SERVER !== s) {
        clearTimeout(timer);
        const info = JSON.parse(ready);
        PORT = Number(info.port);
        PINS = info.pins;
        SERVER = s;
        resolve(s);
      }
      s.waiters = s.waiters.filter((w) => { if (s.out.indexOf('{"done": "' + w.line + '"}') >= 0) { w.res(); return false; } return true; });
    });
    proc.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    proc.on('exit', (code) => { clearTimeout(timer); if (SERVER !== s) reject(new Error('the server exited (' + code + '): ' + err.slice(-800))); });
  });
}
let orders = 0;
function order(what) {
  const s = SERVER;
  const line = what + ' ' + (++orders);       // numbered, so an earlier answer to the same order never stands in for this one
  return new Promise((res) => { s.waiters.push({ line, res }); s.proc.stdin.write(line + '\n'); });
}
const deploy = (build) => order('build ' + build);
async function stopServer() {
  if (!SERVER) return;
  const s = SERVER; SERVER = null;
  const gone = new Promise((r) => s.proc.once('exit', r));
  s.proc.kill();
  await gone;
}

/* =====================================================================================================
 * A MINIMAL CHROME DEVTOOLS CLIENT (node's built-in WebSocket), as in test_v2_signin_browser.js
 * ===================================================================================================== */
function chromePath() {
  const c = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return c.find((p) => p && fs.existsSync(p)) || null;
}
let browserPromise = null;
function browser() {
  if (!browserPromise) browserPromise = launchChrome().catch((e) => { throw unmeasurable('the browser never started: ' + String((e && e.message) || e)); });
  return browserPromise;
}
async function launchChrome() {
  const exe = chromePath();
  if (!exe) throw new Error('no Chrome found (set CHROME_BIN)');
  if (typeof WebSocket !== 'function') throw new Error('this node has no built-in WebSocket (needs node 22+)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2ob-chrome-'));
  const proc = spawn(exe, ['--headless=new', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--window-size=1366,768', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  GUARD.watchAfterMe(proc.pid, '--user-data-dir=' + dir);   // its Chrome has no debugging pipe
  const url = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start: ' + buf.slice(0, 300))), 20000);
    proc.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(timer); resolve(m[1]); } });
    proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    proc.on('exit', () => { clearTimeout(timer); reject(new Error('Chrome exited early: ' + buf.slice(0, 300))); });
  });
  proc.stderr.removeAllListeners('data'); proc.stderr.destroy();
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('could not open the DevTools socket')); });
  const b = { proc, ws, dir, id: 0, pending: new Map(), listeners: new Set() };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && b.pending.has(m.id)) { const { res, rej } = b.pending.get(m.id); b.pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else if (m.method) b.listeners.forEach((l) => l(m));
  };
  b.send = (method, params, sessionId) => new Promise((res, rej) => { const id = ++b.id; b.pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params: params || {}, sessionId })); });
  return b;
}
async function closeBrowser() {
  if (!browserPromise) return;
  const b = await browserPromise.catch(() => null);
  if (!b) return;
  try { b.ws.close(); } catch (e) { /* already closed */ }
  const gone = new Promise((res) => b.proc.once('exit', res));
  b.proc.kill();
  const t = setTimeout(() => b.proc.kill('SIGKILL'), 3000);
  await gone; clearTimeout(t);
  try { fs.rmSync(b.dir, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold a lock file */ }
}

let seq = 0;
const tabs = [];
/* A tab on a device. `device(tag)` is a new device (a new host name: its own storage, worker and caches); a second
 * tab on the same device is `tabOn(t.origin)`. */
async function tabOn(origin, tag) {
  const b = await browser();
  const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
  const t = { origin, tag, targetId, requests: [], navs: 0, errors: [] };
  t.send = (m, p) => b.send(m, p, sessionId);
  b.listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Network.requestWillBeSent') t.requests.push({ id: m.params.requestId, url: m.params.request.url, at: Date.now() });
    else if (m.method === 'Page.frameNavigated' && !m.params.frame.parentId) t.navs++;
    else if (m.method === 'Runtime.exceptionThrown') t.errors.push(((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text || '').split('\n')[0]);
  });
  await t.send('Page.enable'); await t.send('Runtime.enable'); await t.send('Network.enable');
  await t.send('Page.addScriptToEvaluateOnNewDocument', { source: KIT.RECORDER });
  // Each request's answer, for the report of a wait that runs out: how long the page waited for what it asked.
  b.listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Network.responseReceived') { const q = t.requests.filter((r) => r.id === m.params.requestId)[0]; if (q) { q.status = m.params.response.status; q.answered = Date.now(); } }
    else if (m.method === 'Network.loadingFailed') { const q = t.requests.filter((r) => r.id === m.params.requestId)[0]; if (q) { q.failed = m.params.errorText || 'failed'; q.answered = Date.now(); } }
  });
  t.eval = async (expr) => {
    const r = await t.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) fail('the page threw: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  t.waitFor = async (expr, ms, what) => {
    const since = Date.now(), end = since + ms;
    const load0 = await t.eval('window.__dw && window.__dw.load || null').catch(() => null);
    let no = 0, unasked = 0;
    for (;;) {
      let v; try { v = await t.eval(expr); } catch (e) { v = undefined; unasked++; }
      if (v) return v;
      if (v !== undefined) no++;
      if (Date.now() > end) fail('waited ' + ms + ' ms for ' + (what || expr) + '\n        asked ' + (no + unasked) + ' times: ' + no + ' answered no, '
        + unasked + ' could not be asked' + await t.report(since, load0));
      await sleep(150);
    }
  };
  /* What the page showed (the kit's report), and what this file's own checks turn on: the worker in charge of the page
   * and any new one installing or waiting, and the page's requests since 2 s before the wait began, each with how long
   * it waited for its answer (an answer not come is "open"). Read only, and only by a wait that ran out. */
  t.report = async (since, load0) => {
    const asked = Date.now();
    let got = null;
    try { got = await Promise.race([t.send('Runtime.evaluate', { expression: KIT.stateExpr(since), returnByValue: true }).then((r) => r.result && r.result.value), sleep(5000).then(() => '__busy__')]); } catch (e) { got = null; }
    let out;
    if (got === '__busy__') out = '\n        the page was asked what it showed and did not answer within ' + (Date.now() - asked) + ' ms: it was busy';
    else if (!got) out = '\n        the page could not be asked what it showed';
    else { const o = JSON.parse(got); o.sameLoad = load0 == null ? 'unknown (no mark when the wait began)' : o.load === load0; o.answeredIn = (Date.now() - asked) + ' ms'; out = '\n        what the page showed: ' + JSON.stringify(o); }
    let w = null;
    try {
      w = await Promise.race([t.send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: '(function(){ var sw = navigator.serviceWorker; if (!sw) return Promise.resolve("no service worker"); var c = sw.controller;'
        + ' return sw.getRegistration().then(function (r) { var one = function (x) { return x ? x.scriptURL.replace(location.origin, "") + " (" + x.state + ")" : null; };'
        + ' return JSON.stringify({ inCharge: c ? c.scriptURL.replace(location.origin, "") + " (" + c.state + ")" : null, installing: r && one(r.installing), waiting: r && one(r.waiting), active: r && one(r.active) }); }); })()' })
        .then((r) => r.result && r.result.value), sleep(3000).then(() => 'did not answer within 3 s')]);
    } catch (e) { w = 'could not be asked'; }
    const reqs = t.requests.filter((r) => r.at >= since - 2000).slice(-15).map((r) => (r.at - since) + ' ms ' + r.url.replace(origin, '')
      + (r.answered ? ' -> ' + (r.failed || r.status) + ' after ' + (r.answered - r.at) + ' ms' : ' -> open'));
    return out + '\n        the workers: ' + w + '\n        its requests since 2 s before the wait (last 15): ' + JSON.stringify(reqs)
      + '\n        reloads seen by this tab: ' + t.navs + '; page errors: ' + JSON.stringify(t.errors.slice(-3));
  };
  /* PROGRESS, for a precondition's wait (round 6b, the audit's list of 29 Nov, point 8): what a page on its way to
   * being ready changes -- it loads, an answer comes to one of its requests (the roster a new device asks for, a
   * file, a sign-in), its worker installs (the app's caches filling, the registration moving on) -- and nothing else:
   * a screen drawn again is not progress (the sign-in screen is drawn again every four seconds). */
  t.progress = async () => {
    const page = await t.eval('JSON.stringify([document.readyState, (window.__dw && window.__dw.load) || null])').catch(() => null);
    const worker = await t.eval(WORKER_PROGRESS).catch(() => null);
    return JSON.stringify([page, worker, t.requests.filter((r) => r.answered).length, t.navs]);
  };
  /* A PRECONDITION'S WAIT. These waits allow for a slow machine; they are not what the checks are about (signed in, on
   * a screen, the page loaded, a worker in charge). The owner's push of 29 Nov 16:20 was refused by one of them on a
   * Mac with its swap all but full ("waited 30000 ms for the owner row on the sign-in screen"), and the same file
   * failed once in sixteen runs under load at another ("the worker of build null to be in charge"). The wait now runs
   * out when NOTHING the page depends on has changed for its `ms` -- as long as it had, so a page that is stuck fails
   * as soon as before -- or at three times `ms` in all; and says which, with the page's report. The waits that ARE
   * what a check is about ("within 2 s", "moved onto build B") keep their one limit. */
  t.patient = async (expr, ms, what) => {
    const since = Date.now(), cap = since + 3 * ms;
    const load0 = await t.eval('window.__dw && window.__dw.load || null').catch(() => null);
    let sig = await t.progress(), moved = since, no = 0, unasked = 0;
    for (;;) {
      let v; try { v = await t.eval(expr); } catch (e) { v = undefined; unasked++; }
      if (v) return v;
      if (v !== undefined) no++;
      const now = Date.now(), s2 = await t.progress();
      if (s2 !== sig) { sig = s2; moved = now; }
      if (now - moved > ms || now > cap) {
        fail('waited ' + (now - since) + ' ms for ' + what + (now > cap ? ', three times its ' + ms + ' ms, the page still getting somewhere'
          : ': nothing it depends on changed for ' + (now - moved) + ' ms') + '\n        asked ' + (no + unasked) + ' times: ' + no + ' answered no, '
          + unasked + ' could not be asked' + await t.report(since, load0));
      }
      await sleep(400);
    }
  };
  t.goto = async (p) => {
    await t.send('Page.navigate', { url: origin + p });
    await t.patient('document.readyState === "complete" && location.href.indexOf(' + JSON.stringify(origin) + ') === 0 && !window.__left', 30000, 'the page at ' + p);
  };
  t.reload = async () => {
    await t.eval('window.__left = true');
    await t.send('Page.reload', {});
    await t.patient('document.readyState === "complete" && !window.__left', 30000, 'the reload');
  };
  t.key = async (ch) => {
    const digit = /^[0-9]$/.test(ch), space = ch === ' ';
    const code = space ? 'Space' : digit ? 'Digit' + ch : 'Key' + ch.toUpperCase();
    const vk = space ? 32 : ch.toUpperCase().charCodeAt(0);
    await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  /* A real click, as a person makes it: the mouse moved, pressed and released over the middle of the element (the
   * `i`th that matches). `el.click()` fires no pointerdown, and the page's "somebody touched me" clock would not see it. */
  t.press = async (sel, i) => {
    const at = await t.eval('(function(){ var e = document.querySelectorAll(' + JSON.stringify(sel) + ')[' + (i || 0) + ']; if (!e) return null;'
      + ' e.scrollIntoView({ block: "center" }); var r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
    if (!at) fail('nothing on the page to press: ' + sel + (i ? ' #' + i : ''));
    await t.send('Page.bringToFront');
    await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
    await t.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', buttons: 1, clickCount: 1 });
    await t.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at.x, y: at.y, button: 'left', buttons: 0, clickCount: 1 });
  };
  t.close = () => b.send('Target.closeTarget', { targetId }).catch(() => {});
  tabs.push(t);
  return t;
}
async function device(tag) {
  await browser();
  return tabOn('http://' + tag + '-' + (++seq) + '-' + process.pid + '.localhost:' + PORT, tag);
}

/* ---------- what a check reads --------------------------------------------------------------------------------- */

const BUILD = 'document.documentElement.getAttribute("data-build")';
const isBuild = (b) => BUILD + ' === ' + JSON.stringify(short(b));
/* The worker in charge of the page: which script, and which build it says it serves (null: it does not say). */
const WORKER = '(function(){ var c = navigator.serviceWorker && navigator.serviceWorker.controller; if (!c) return Promise.resolve(null);'
  + ' return new Promise(function(res){ var ch = new MessageChannel(), done = false; var t = setTimeout(function(){ if (!done) { done = true; res({ script: c.scriptURL, build: null }); } }, 1500);'
  + ' ch.port1.onmessage = function(e){ if (done) return; done = true; clearTimeout(t); res({ script: c.scriptURL, build: e.data && e.data.build }); };'
  + ' c.postMessage({ type: "gs-build?" }, [ch.port2]); }); })()';
const V2_CACHES = 'caches.keys().then(function(k){ return k.filter(function(n){ return n.indexOf("garage-saathi-v2-") === 0; }); })';
// A worker on its way: the registration's three slots and how full each of the page's caches is.
const WORKER_PROGRESS = '(function(){ var sw = navigator.serviceWorker; if (!sw || !window.caches) return Promise.resolve(null); return sw.getRegistration().then(function (r) {'
  + ' var one = function (x) { return x ? x.scriptURL.replace(location.origin, "") + ":" + x.state : null; };'
  + ' return caches.keys().then(function (k) { return Promise.all(k.map(function (n) { return caches.open(n).then(function (c) { return c.keys().then(function (e) { return n + ":" + e.length; }); }); })); })'
  + ' .then(function (sizes) { return JSON.stringify([r && one(r.installing), r && one(r.waiting), r && one(r.active), sizes]); }); }).catch(function () { return null; }); })()';
/* A new worker on its way: installing, or installed and not in charge yet. While there is one, the worker in charge is
 * asked NOTHING. A question is an event to it, and Chrome swaps the two when the old one has none left: asked four times
 * a second, the old one was started again in the moment it was being stopped for the new one, and then kept its place
 * until it had been quiet for 30 s, which it never was (17 runs of 140, twenty at once; none of 80 since). A page of the
 * app asks once, as it opens. */
const COMING = 'navigator.serviceWorker.getRegistration().then(function(r){ return !!(r && (r.installing || r.waiting)); })';
const UPDATE = 'navigator.serviceWorker.getRegistration().then(function(r){ return r ? r.update().then(function(){ return true; }, function(){ return false; }) : false; })';
const roleRow = (role) => '!!document.querySelector(\'[data-act="role"][data-role="' + role + '"]\')';
const SIGNED_IN = (uid) => '!!(window.S && S.user && S.user.id === ' + JSON.stringify(uid) + ')';

async function controlledBy(t, build, ms) {
  const want = build ? short(build) : null;     // null: any worker of this app
  // As a precondition (no limit given): a patient wait (t.patient, point 8). A limit a check gives is its own, kept.
  if (!ms) {
    return t.patient(COMING + '.then(function (coming) { return coming ? null : ' + WORKER + '; }).then(function (w) { return !!w && /\\/v2\\/sw\\.js$/.test(w.script) && ('
      + JSON.stringify(want) + ' === null || w.build === ' + JSON.stringify(want) + ') ? w : null; })', 30000, 'the worker of build ' + want + ' to be in charge');
  }
  const end = Date.now() + ms;
  let last = null;
  for (;;) {
    if (!(await t.eval(COMING).catch(() => false))) last = await t.eval(WORKER).catch(() => null);
    if (last && /\/v2\/sw\.js$/.test(last.script) && (build === null ? true : last.build === want)) return last;
    if (Date.now() > end) fail('waited for the worker of build ' + want + ' to be in charge; it is ' + JSON.stringify(last));
    await sleep(250);
  }
}
async function signIn(t, role, uid) {
  // Each a precondition of the checks, not what they are about: patient waits (point 8).
  await t.patient(roleRow(role), 30000, 'the ' + role + ' row on the sign-in screen');
  await t.eval('document.querySelector(\'[data-act="role"][data-role="' + role + '"]\').click()');
  await t.patient('!!document.querySelector(\'[data-act="who"][data-who="' + uid + '"]\')', 8000, uid + ' on the name list');
  await t.eval('document.querySelector(\'[data-act="who"][data-who="' + uid + '"]\').click()');
  await t.patient('!!document.querySelector(\'[data-k="1"]\')', 8000, 'the PIN pad');
  await t.send('Page.bringToFront');
  for (const ch of PINS[uid]) await t.key(ch);
  await t.patient(SIGNED_IN(uid), 15000, uid + ' signed in');
}
async function nav(t, id, titleRe) {
  /* Waited for since 26 Nov: the frame draws the nav a moment after S.user is set, and pressing it before then threw
   * (seen twice that day, once under the whole suite's load). */
  await t.patient('!!document.querySelector(\'[data-nav="' + id + '"]\')', 15000, 'the ' + id + ' entry on the nav');
  await t.eval('document.querySelector(\'[data-nav="' + id + '"]\').click()');
  await t.patient(titleRe + '.test(document.title)', 8000, 'the ' + id + ' screen');
}
const sync = (t, since) => t.requests.slice(since).filter((r) => /\/(pull|push)(\?|$)/.test(r.url));

/* ===================================================================================================== */
const checks = [];
// Checks 1 to 4 here, 5 to 12 in the second file, in their order (point 10). `named` counts every check this file names.
let named = 0;
function check(name, fn) { named++; if (PART === 1 ? named <= 4 : named >= 5) checks.push({ name, fn }); }

check('a deploy moves an open page onto the new build when nobody is using it, back to the same screen, still signed in', async () => {
  await deploy(A);
  const t = await device('one');
  await t.goto('/');
  await controlledBy(t, A);
  await signIn(t, 'owner', 'u-owner');
  await nav(t, 'jobs', '/^Jobs/');
  await t.eval('window.__mark = 1');
  await deploy(B);
  assert(await t.eval(UPDATE), 'the update check did not run');
  await t.waitFor('!window.__mark && ' + isBuild(B), 45000, 'the page on build ' + short(B));
  await t.waitFor(SIGNED_IN('u-owner') + ' && S.route === "jobs"', 15000, 'the owner back on Jobs after the move');
  await controlledBy(t, B, 5000);
  const kept = await t.eval(V2_CACHES);
  assert(kept.length === 1 && kept[0] === 'garage-saathi-v2-' + short(B), 'the device keeps other builds of the app: ' + JSON.stringify(kept));
  assert(!t.errors.length, 'the page threw: ' + t.errors.slice(0, 2).join(' | '));
});

check('two tabs of one device both move onto the new build: the stale one is not left behind', async () => {
  await deploy(A);
  const t1 = await device('two');
  await t1.goto('/');
  await controlledBy(t1, A);
  const t2 = await tabOn(t1.origin, 'two-b');
  await t2.goto('/');
  await controlledBy(t2, A);
  await t1.eval('window.__mark = 1'); await t2.eval('window.__mark = 1');
  await deploy(B);
  assert(await t1.eval(UPDATE), 'the update check did not run');
  await t1.waitFor('!window.__mark && ' + isBuild(B), 30000, 'the first tab on the new build');
  await t2.waitFor('!window.__mark && ' + isBuild(B), 30000, 'the second tab on the new build');
});

/* Changed on purpose 26 Nov (the audit's return order, point 2): a page that waits keeps syncing as the build it is,
 * unless the build in charge keeps records under other rules; this one is the same build's files under another
 * commit, so it must keep fetching. It used to be held to sending nothing. */
check('somebody typing in a sheet when the new build arrives keeps it: the page waits (nothing over the sheet), keeps syncing, and moves once they finish', async () => {
  await deploy(A);
  const t = await device('sheet');
  await t.goto('/');
  await controlledBy(t, A);
  await signIn(t, 'owner', 'u-owner');
  await nav(t, 'jobs', '/^Jobs/');
  await t.eval('document.querySelector(\'[data-act="jobNew"]\').click()');
  await t.waitFor('!!document.querySelector(\'dialog[open] textarea[data-field="problem"]\')', 8000, 'the new job card sheet');
  await t.eval('document.querySelector(\'dialog[open] textarea[data-field="problem"]\').focus()');
  for (const ch of 'brake noise rear') await t.key(ch);
  await t.eval('window.__mark = 1');
  await deploy(B);
  assert(await t.eval(UPDATE), 'the update check did not run');
  await t.waitFor('Boot._moveState().due === true', 30000, 'the page learning that build ' + short(B) + ' is in charge');
  const from = t.requests.length;
  await sleep(20000);
  const still = await t.eval('({ mark: window.__mark === 1, text: (document.querySelector(\'dialog[open] textarea[data-field="problem"]\') || {}).value || null,'
    + ' note: /new version of this app is ready/i.test(document.body.innerText) })');
  assert(still.mark, 'the page reloaded while somebody was typing in a sheet');
  assert(still.text === 'brake noise rear', 'what was typed is gone: ' + JSON.stringify(still.text));
  assert(!still.note, 'a note was put up over the open sheet, where its Save is');
  const pulls = sync(t, from).filter((r) => /\/pull\?/.test(r.url));
  assert(pulls.length >= 2 && !(await t.eval('!!(Sync.info() || {}).standing')), 'the waiting page stopped syncing: ' + pulls.length + ' pulls in 20 s');
  await t.eval('V2.closeSheet(); document.activeElement && document.activeElement.blur && document.activeElement.blur(); true');
  await t.waitFor('!window.__mark && ' + isBuild(B), 30000, 'the move once the sheet was closed');
  await t.waitFor(SIGNED_IN('u-owner') + ' && S.route === "jobs"', 15000, 'the owner back on Jobs');
});

/* The audit's m1, by mouse (return order of 26 Nov, points 1 and 2): ticks on the screen itself, outside any sheet,
 * hold the move until the person leaves the screen; the page goes on syncing meanwhile, and the note says what it
 * waits for. */
check('ticks on the duty board, made with the mouse, hold the move until the person leaves Duty; the page keeps syncing meanwhile and says it opens when they leave this screen', async () => {
  await deploy(A);
  const t = await device('duty');
  await t.goto('/');
  await controlledBy(t, A);
  await signIn(t, 'owner', 'u-owner');
  await t.waitFor('Sync.info().complete === true && !!document.querySelector(\'[data-nav="duty"]\')', 60000, 'the owner\'s copy, and Duty on the nav');
  // The demo server has no buses: three, through the app's own write path, sent before the board is opened.
  await t.eval('Promise.all(["RJ14 PA 0101", "RJ14 PA 0102", "RJ14 PA 0103"].map(function(r, i){ return DB.put("buses", { id: "bus-ob-" + i, regNo: r, routeLabel: "Jaipur - Delhi", status: "active" }); })).then(function(){ return true; })');
  await t.waitFor('Sync.info().pending === 0', 30000, 'the three buses sent');
  await nav(t, 'duty', '/^Duty/');
  await t.waitFor('document.querySelectorAll(".dt-tick:not(:checked)").length >= 3', 15000, 'tonight\'s list of buses to tick');
  for (let i = 0; i < 3; i++) await t.press('.dt-tick:not(:checked)');
  await t.press('h2.dt-h2');                                  // the heading: the cursor is on nothing now
  assert(await t.eval('document.querySelectorAll(".dt-tick:checked").length === 3 && document.activeElement === document.body'),
    'the three ticks by mouse, with the cursor on nothing, are not what the page shows');
  await t.eval('window.__mark = 1');
  await deploy(B);
  assert(await t.eval(UPDATE), 'the update check did not run');
  await t.waitFor('Boot._moveState().due === true', 30000, 'the page learning that build ' + short(B) + ' is in charge');
  // Said at once, and for a toast's own time: not left up over the Save bar stuck to the bottom of Duty (26 Nov).
  const said = await t.waitFor('(/new version of this app is ready[^\\n]*/i.exec(document.body.innerText) || [""])[0]', 5000, 'the note');
  const from = t.requests.length;
  await sleep(25000);
  const still = await t.eval('({ mark: window.__mark === 1, ticked: document.querySelectorAll(".dt-tick:checked").length,'
    + ' standing: !!(Sync.info() || {}).standing, note: (/new version of this app is ready[^\\n]*/i.exec(document.body.innerText) || [""])[0] })');
  assert(still.mark, 'the page reloaded with three ticks on the duty board, 25 s after the last touch (m1: 3 ticked -> 0)');
  assert(still.ticked === 3, 'the ticks are not there 25 s later: ' + still.ticked);
  const pulls = sync(t, from).filter((r) => /\/pull\?/.test(r.url));
  assert(!still.standing && pulls.length >= 3, 'the waiting page did not keep syncing: standing ' + still.standing + ', pulls ' + pulls.length);
  assert(/leave this screen/i.test(said), 'the note does not say it opens when they leave this screen: ' + JSON.stringify(said));
  assert(!still.note, 'the note is still up over the Save bar 25 s later: ' + JSON.stringify(still.note));
  await t.press('[data-nav="jobs"]');                         // the person leaves Duty
  await t.waitFor('!window.__mark && ' + isBuild(B), 30000, 'the move once the person had left Duty');
  await t.waitFor(SIGNED_IN('u-owner') + ' && S.route === "jobs"', 15000, 'the owner on Jobs after the move');
});

/* Return order, point 3, and the audit's hand path "a page whose main thread is held for 4 s while the new worker
 * takes over". The worker of this round has activated on this device before, so a page that does not answer is one
 * of this round, busy: the worker leaves it, and it moves itself when it gets to the message -- no "updated while it
 * was open". Held here from the moment the update is asked for until 5 s after Chrome says that the new worker is active,
 * so that it takes over, asks, and gives up inside the hold; the check reads the worker's own record of when it took over
 * and says so if not. The hold is ended by a cookie, which a page whose main thread is held still reads. Ten seconds
 * and no more were too few where the install alone took them (25 Dec, beside other suites on GitHub). And the person
 * touches the page as the hold ends: it moves itself 15 s after the last touch, and where the install took that long
 * it did so at once, which read here as a reload by the worker (the same day, the same place). */
check('a page whose main thread is held when the new worker takes over is not reloaded by the worker: it moves itself, and says nothing about an update while it was open', async () => {
  await deploy(A);
  const t = await device('busy');
  await t.goto('/');
  await controlledBy(t, A);                                   // a worker of this round has activated here
  await signIn(t, 'owner', 'u-owner');
  await nav(t, 'jobs', '/^Jobs/');
  await t.eval('window.__mark = 1; true');
  await deploy(B);
  /* The registration first: its answer needs the main thread, so asked for inside the hold it would come after it. Then
   * the update asked for and the hold begun in one step. */
  const chrome = await browser(), was = new Set();
  let begun = false, active = false;
  const until = async (fn, ms) => { for (const end = Date.now() + ms; !fn() && Date.now() < end;) await sleep(100); return fn(); };
  const hears = (m) => {
    if (m.method !== 'ServiceWorker.workerVersionUpdated') return;
    m.params.versions.filter((v) => v.scriptURL.indexOf(t.origin + '/') === 0).forEach((v) => {
      if (!begun) was.add(v.versionId); else if (!was.has(v.versionId) && v.status === 'activated') active = true;
    });
  };
  chrome.listeners.add(hears);
  await t.send('ServiceWorker.enable');
  assert(await until(() => was.size > 0, 10000), 'Chrome does not name the worker that is there');
  begun = true;
  const hold = await t.eval('navigator.serviceWorker.getRegistration().then(function(r){ var from = Date.now(); r.update().catch(function(){});'
    + ' setTimeout(function(){ var e = Date.now() + 90000; while (Date.now() < e && document.cookie.indexOf("v2letgo=1") < 0) {} window.__held = { from: from, to: Date.now() }; window.dispatchEvent(new Event("pointerdown")); }, 0);'
    + ' return from; })');
  if (await until(() => active, 80000)) await sleep(5000);    // if not, the asserts below say so
  await t.send('Network.setCookie', { name: 'v2letgo', value: '1', url: t.origin });
  chrome.listeners.delete(hears);
  await t.send('ServiceWorker.disable');
  await t.waitFor('!!window.__held || !window.__mark', 40000, 'the hold to end');
  assert(await t.eval('window.__mark === 1'), 'the worker reloaded a page of this round that was busy when it took over');
  const held = await t.eval('window.__held || null');
  const took = await t.eval('new Promise(function(res){ var q = indexedDB.open("garage-saathi-v2-worker"); q.onerror = function(){ res(null); };'
    + ' q.onsuccess = function(){ try { var g = q.result.transaction("facts").objectStore("facts").get("activated"); g.onsuccess = function(){ res(g.result || null); q.result.close(); };'
    + ' g.onerror = function(){ res(null); }; } catch (e) { res(null); } }; })');
  assert(held && took && took.build === short(B), 'the new worker did not take over: ' + JSON.stringify({ held, took }));
  assert(took.at > held.from && took.at + 1500 < held.to, 'the new worker took over outside the hold, so this check proves nothing: ' + JSON.stringify({ hold, held, took }));
  assert(await t.eval('window.__mark === 1'), 'the page reloaded right after the hold');
  await t.waitFor('!window.__mark && ' + isBuild(B), 40000, 'the page moving itself onto build ' + short(B));
  await t.waitFor(SIGNED_IN('u-owner') + ' && S.route === "jobs"', 15000, 'the owner on Jobs after the move');
  const after = await t.eval('({ own: !!sessionStorage.getItem("v2Moved"), said: /updated to a new version while it was open/i.test(document.body.innerText) })');
  assert(after.own && !after.said, 'the page did not move itself: ' + JSON.stringify(after));
});

/* The audit's p6 (return order of 26 Nov, point 4): the owner in two tabs of one PC, tab 1 on People; he signs out in
 * tab 2 through Me and the sheet's own button, by mouse. Tab 1 must be on the sign-in screen within 2 s, holding none
 * of his records, and fetch nothing as him after; and when somebody else signs in on tab 2, tab 1 stays where it is.
 * Measured on round 2 and on the live build: tab 1 stayed the owner's, his crew on screen, pulling, for 35 s and more. */
check('the owner signs out in one tab: the other tab of the PC is on the sign-in screen within 2 s, holding none of his records, and fetches nothing as him after', async () => {
  await deploy(A);
  const t1 = await device('follow');
  await t1.goto('/');
  await controlledBy(t1, A);
  await signIn(t1, 'owner', 'u-owner');
  await t1.waitFor('Sync.info().complete === true', 60000, 'the owner\'s copy');
  // The demo server has no crew: a driver with a salary and a bus, through the app's own write path, and sent.
  await t1.eval('Promise.all([DB.put("drivers", { id: "d-ob-1", name: "Driver OB", salaryMonthly: 15000, status: "active" }),'
    + ' DB.put("buses", { id: "bus-ob-9", regNo: "RJ14 PA 0109", status: "active" })]).then(function(){ return true; })');
  await t1.waitFor('Sync.info().pending === 0', 30000, 'the driver and the bus sent');
  await nav(t1, 'people', '/^People/');
  await t1.eval('Cache.load(["users", "buses", "drivers", "jobcards"]).then(function(){ return true; })');
  const held = await t1.eval('Object.keys(S.cache || {}).filter(function(k){ return Array.isArray(S.cache[k]) && S.cache[k].length && k !== "users" && k !== "meta"; })');
  assert(held.length > 0, 'tab 1 holds no records before the sign-out, so this check would prove nothing');
  const t2 = await tabOn(t1.origin, 'follow-b');
  await t2.goto('/');
  await t2.waitFor(SIGNED_IN('u-owner'), 30000, 'the owner in the second tab');
  await nav(t2, 'me', '/^Me/');
  await t2.press('[data-act="meSignOut"]');
  await t2.waitFor('!!document.querySelector("dialog[open] .ov-yes")', 8000, 'the sign-out sheet');
  const from = t1.requests.length;
  const at = Date.now();
  await t2.press('dialog[open] .ov-yes');
  await t2.waitFor('!(window.S && S.user)', 8000, 'the owner signed out in tab 2');
  await t1.waitFor('!(window.S && S.user) && !!document.querySelector(\'[data-act="role"]\')', 8000, 'tab 1 on the sign-in screen');
  const took = Date.now() - at;
  assert(took <= 2000, 'tab 1 reached the sign-in screen ' + took + ' ms after the sign-out');
  // The sign-in screen reads its own two stores, the names and the garage's name (login.js STORES), as after any sign-out.
  const mem = await t1.eval('({ user: !!(window.S && S.user), crew: (S.cache.drivers || []).length, kept: Object.keys(S.cache || {}).filter(function(k){'
    + ' return Array.isArray(S.cache[k]) && S.cache[k].length && k !== "users" && k !== "meta"; }) })');
  assert(!mem.user && !mem.crew && !mem.kept.length, 'tab 1 still holds the owner or his records: ' + JSON.stringify(mem));
  await sleep(9000);
  const pulls = sync(t1, from).filter((r) => /\/(pull|push)(\?|$)/.test(r.url) && r.at > at + took);
  assert(!pulls.length, 'tab 1 fetched or sent after it left the owner: ' + pulls.slice(0, 3).map((r) => r.url).join(', '));
  // Somebody else signs in on tab 2. Tab 1 follows nobody into a session: it stays on the sign-in screen.
  await signIn(t2, 'supervisor', 'u-sup');
  await sleep(3000);
  assert(await t1.eval('!(window.S && S.user) && !!document.querySelector(\'[data-act="role"]\')'), 'tab 1 left the sign-in screen when the supervisor signed in on tab 2');
  assert(await t1.eval('localStorage.getItem("v2SyncActor") === "u-sup"'), 'the supervisor\'s sign-in on tab 2 is not the device\'s');
});

check('an install that fails leaves the build in charge whole, nothing of the new build is used, and the next try completes', async () => {
  await deploy(A);
  const t = await device('fail');
  await t.goto('/');
  await controlledBy(t, A);
  await t.eval('window.__mark = 1');
  await order('fail /v2/screens/me.js');
  await deploy(B);
  await t.eval(UPDATE);
  await sleep(4000);
  const w = await t.eval(WORKER);
  const reg = await t.eval('navigator.serviceWorker.getRegistration().then(function(r){ return { waiting: !!r.waiting, installing: !!r.installing }; })');
  const kept = await t.eval(V2_CACHES);
  assert(w && w.build === short(A), 'the worker in charge is not the one before: ' + JSON.stringify(w));
  assert(!reg.waiting && !reg.installing, 'a half-installed worker is waiting: ' + JSON.stringify(reg));
  assert(kept.length === 1 && kept[0] === 'garage-saathi-v2-' + short(A), 'something of the failed build was kept: ' + JSON.stringify(kept));
  assert(await t.eval('window.__mark === 1'), 'the page moved onto a build that failed to install');
  await t.reload();
  assert(await t.eval(isBuild(A)), 'after a failed install the app opened as ' + await t.eval(BUILD));
  await order('heal');
  await t.eval('window.__mark = 1');
  assert(await t.eval(UPDATE), 'the next update check did not run');
  await t.waitFor('!window.__mark && ' + isBuild(B), 30000, 'the next try completing and the page moving onto it');
});

/* Round 6b, the audit's list of 29 Nov, point 8: the patient wait (t.patient) is a rule of this file's own, so it is
 * held every way. A page that has stopped -- the sign-in screen, idle, waited on for something that will never come --
 * fails as soon as its limit passes with nothing it depends on changed; a page still getting somewhere -- answers
 * coming to requests it keeps making -- is waited for past its limit, until what it was waited for comes; and one that
 * keeps getting somewhere and never gets there fails at three times its limit (round 7's branch, point 11, q03). */
check('GUARD a precondition\'s wait fails a page that has stopped as soon as its limit passes, waits for one still getting somewhere, and fails one that never gets there at three times its limit', async () => {
  await deploy(A);
  const t = await device('patient');
  await t.goto('/');
  await controlledBy(t, A);
  await t.patient(roleRow('owner'), 30000, 'the owner row on the sign-in screen');
  await sleep(1500);                                          // the roster and the first paint settled
  let s0 = Date.now(), why = null;
  try { await t.patient('window.__never === 1', 5000, 'what never comes'); } catch (e) { why = String(e.message || e); }
  const took = Date.now() - s0;
  assert(why && /nothing it depends on changed/.test(why), 'a stopped page was not failed for having stopped: ' + JSON.stringify((why || '').slice(0, 300)));
  assert(took < 9000, 'a stopped page was waited on ' + took + ' ms, past its 5000 ms limit: the wait would hide a stuck page');
  // Still getting somewhere: a request answered every second; what it waits for comes after 8 s, past its 5 s limit.
  await t.eval('window.__tick = setInterval(function () { fetch("/health?patient=" + Date.now()).catch(function () {}); }, 1000);'
    + ' setTimeout(function () { window.__came = 1; clearInterval(window.__tick); }, 8000); true');
  s0 = Date.now();
  await t.patient('window.__came === 1', 5000, 'what comes after 8 s while the page keeps asking');
  const waited = Date.now() - s0;
  assert(waited > 6500, 'the wait did not wait past its limit (' + waited + ' ms), so this check proves nothing');
  /* Getting somewhere and never there (round 7's branch, the audit's point 11 of 29 Nov, its break q03: the cap taken
   * out, and nothing caught it). A request answered every second and nothing it waits for ever comes: failed at three
   * times its limit, saying so. With no cap it is waited on until the suite's own 300 s end the file with no word of
   * why; this check's own clock, 30 s, ends it first and says that. */
  await t.eval('window.__tick2 = setInterval(function () { fetch("/health?patient=" + Date.now()).catch(function () {}); }, 1000); true');
  s0 = Date.now();
  const capped = t.patient('window.__never2 === 1', 5000, 'what never comes while the page keeps asking')
    .then(() => 'it came', (e) => String((e && e.message) || e));
  why = await Promise.race([capped, sleep(30000).then(() => null)]);
  const ended = Date.now() - s0;
  await t.eval('clearInterval(window.__tick2); true').catch(() => {});
  assert(why !== null, 'a page that keeps asking was waited on ' + ended + ' ms, six times its 5000 ms, and the wait had not ended');
  assert(/three times its 5000 ms, the page still getting somewhere/.test(why),
    'the wait did not end saying it had reached three times its limit: ' + JSON.stringify(why.slice(0, 300)));
  assert(ended >= 14500 && ended < 24000, 'a page that keeps asking was failed after ' + ended + ' ms, not at three times its 5000 ms');
});

check('GUARD with no signal the app opens, whole, from the build on the device', async () => {
  await deploy(B);
  const t = await device('nosignal');
  await t.goto('/');
  await controlledBy(t, null);
  const was = await t.eval(BUILD);
  await stopServer();
  try {
    await t.reload();
    await t.waitFor('(document.getElementById("app") || {}).innerText && document.getElementById("app").innerText.length > 20', 15000, 'the app drawn with no server');
    assert(await t.eval(BUILD) === was, 'with no signal the app opened as another build');
  } finally {
    await startServer(ROOT, B);
  }
});

check('the old app opens with no signal on a device where this app has been opened', async () => {
  await deploy(B);
  const t = await device('oldapp');
  await t.goto('/index.html');
  await t.patient('!!navigator.serviceWorker.controller && /\\/sw\\.js$/.test(navigator.serviceWorker.controller.scriptURL) && !/\\/v2\\//.test(navigator.serviceWorker.controller.scriptURL)', 30000, 'the old app\'s own worker in charge');
  await t.patient('typeof attemptLogin === "function" && document.readyState === "complete"', 30000, 'the old app ready');
  await sleep(1500);
  await t.goto('/');
  await controlledBy(t, null);
  await stopServer();
  try {
    await t.goto('/index.html');
    await t.waitFor('typeof attemptLogin === "function" && !document.documentElement.hasAttribute("data-v2")', 15000, 'the old app with no signal');
  } finally {
    await startServer(ROOT, B);
  }
});

check('the old app open in another tab while the new worker takes over: every page settles on its own app, nothing reloads in a loop', async () => {
  await deploy(A);
  const v2 = await device('both');
  await v2.goto('/');
  await controlledBy(v2, A);
  const v1 = await tabOn(v2.origin, 'both-old');
  await v1.goto('/index.html');
  await v1.patient('typeof attemptLogin === "function" && !!navigator.serviceWorker.controller && !/\\/v2\\//.test(navigator.serviceWorker.controller.scriptURL)', 30000, 'the old app\'s worker in charge');
  await deploy(B);
  const v2b = await tabOn(v2.origin, 'both-new');
  await v2b.goto('/');
  await v2.waitFor(isBuild(B), 40000, 'the open page of this app on the new build');
  await sleep(15000);
  const at1 = [v1.navs, v2.navs, v2b.navs];
  await sleep(15000);
  const at2 = [v1.navs, v2.navs, v2b.navs];
  assert(JSON.stringify(at1) === JSON.stringify(at2), 'pages still reloading after 15 s (old app, this app, new tab): ' + JSON.stringify(at1) + ' -> ' + JSON.stringify(at2));
  assert(v2.navs <= 3 && v2b.navs <= 3, 'this app\'s pages reloaded ' + v2.navs + ' and ' + v2b.navs + ' times');
  assert(await v1.eval('typeof attemptLogin === "function" && !document.documentElement.hasAttribute("data-v2")'), 'the old app\'s tab is not the old app');
  assert(await v2.eval(isBuild(B)) && await v2b.eval(isBuild(B)), 'a page of this app is not on the new build');
  assert(await v1.eval('caches.keys().then(function(k){ return k.some(function(n){ return /^garage-saathi-v\\d+$/.test(n); }); })'), 'the old app\'s cache is gone');
});

check('a page of round 2\'s build, which cannot be asked, is reloaded onto this build at once and says it was updated while it was open', async () => {
  let old = process.env[P + '_ROUND2'] || null;
  if (!old) {
    try {
      old = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2ob-r2-'));
      const tar = execFileSync('git', ['archive', '1234fde'], { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
      execFileSync('tar', ['-x', '-C', old], { input: tar });
    } catch (e) { throw unmeasurable('round 2\'s tree (1234fde) could not be exported: set ' + P + '_ROUND2'); }
  }
  await stopServer();
  await startServer(old, R2);
  let t;
  try {
    t = await device('round2');
    await t.goto('/');
    await controlledBy(t, null);
    await sleep(1000);
    await t.eval('window.__mark = 1');
  } finally {
    await stopServer();
    await startServer(ROOT, B);
  }
  await t.eval(UPDATE);
  await t.waitFor('!window.__mark && ' + isBuild(B), 30000, 'round 2\'s page reloaded onto this build');
  await t.waitFor('/updated to a new version while it was open/i.test(document.body.innerText)', 10000, 'the note that it was updated while it was open');
});

/* ===================================================================================================== */
async function main() {
  const started = Date.now();
  try { await startServer(ROOT, A); } catch (e) { console.log('FAIL  the server did not start: ' + e.message); process.exitCode = 1; return; }
  try {
    const w = await device('warmup');
    await w.goto('/');
    await w.waitFor(roleRow('owner'), 90000, 'the sign-in screen on the first page load of the run');
    await w.close();
  } catch (e) {
    if (e && e.unmeasurable) { console.log('NOT MEASURED  every check: ' + e.message); return; }
    console.log('FAIL  the app never drew its sign-in screen: ' + String((e && e.message) || e));
    process.exitCode = 1;
    return;
  }
  let passed = 0, failed = 0, unmeasured = 0;
  for (const c of checks) {
    if (ONLY && c.name.indexOf(ONLY) < 0) continue;
    const t0 = Date.now();
    try {
      if (!SERVER) await startServer(ROOT, A);
      await c.fn();
      passed++;
      console.log('ok    ' + c.name + '  (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    } catch (e) {
      if (e && e.unmeasurable) { unmeasured++; console.log('NOT MEASURED  ' + c.name + ': ' + e.message); }
      else { failed++; console.log('FAIL  ' + c.name + '\n        ' + String((e && e.message) || e)); }
    }
    while (tabs.length) await tabs.pop().close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (unmeasured ? ', ' + unmeasured + ' NOT MEASURED' : '') + ' in ' + ((Date.now() - started) / 1000).toFixed(0) + ' s, against ' + ROOT);
  if (failed) process.exitCode = 1;
}

function killChildren() {
  try { if (SERVER) SERVER.proc.kill(); } catch (e) { /* already gone */ }
  browserPromise && browserPromise.then((b) => { try { b.proc.kill(); } catch (e) { /* already gone */ } }, () => {});
}
process.stdout.on('error', () => { killChildren(); process.exit(process.exitCode || 0); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { killChildren(); process.exit(130); });

main().catch((e) => { console.log('FAIL  ' + (e && e.stack || e)); process.exitCode = 1; }).finally(async () => {
  await closeBrowser();
  await stopServer().catch(() => {});
  try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* the server may still hold the file */ }
});
