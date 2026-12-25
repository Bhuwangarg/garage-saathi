/* Garage Saathi v2 -- round 2c in a REAL Chrome against the REAL server: a data answer goes only to the person who
 * asked for it, and the note that a new version waits is said once. Run:
 *     node test_v2_own_answers_browser.js            Exits non-zero on any failure.
 *
 * The audit's order of 26 Nov 2026 (evidence/round2c-check/ORDER.md):
 *  1. x4, as the audit ran it (found/rx.js): a PC with the new app open in tab 1, nobody signed in, and the old app
 *     opened after it in tab 2, so the old app's worker (/sw.js) is in charge of both. The owner signs in to the new
 *     app for the first time on that PC, signs out, and a mechanic signs in on the same tab for the first time. On
 *     aa7c3ad the old app's cache held every answer to the owner's pulls, and every one of the mechanic's data
 *     requests was answered from it: he held 114 crew records, 111 with a salary. Now he must hold exactly what a
 *     clean device gives him; no answer to a data request of the new app may come from a cache (the browser says
 *     where each answer came from); and the old app's cache must gain no address.
 *  2. What the new app's pulls left in the old app's cache before this round is removed once, by the first run of
 *     this build; nothing the old app asked for is touched; and the old app still opens with no signal from its own
 *     saved copy (p3).
 *  3. m1's sequence on the duty board -- three ticks, a click away, a tick, a click away, a tick, a click away --
 *     shows ONE note, "when you leave this screen"; and where both of the note's forms come up in one load (the
 *     cursor on a box with nothing ticked, then a tick), the first is taken off the screen as the second comes.
 * The rules one by one, and broken one at a time, are test_v2_own_answers.js, test_v2_own_answers.py and
 * test_v2_open_page.js; this file is the paths a person meets.
 *
 * RED ON aa7c3ad: git archive aa7c3ad | tar -x -C /tmp/gs-aa7c3ad && V2OAB_ROOT=/tmp/gs-aa7c3ad node test_v2_own_answers_browser.js
 * Every check here fails there.
 *
 * No PIN is written anywhere: the demo accounts it signs in are given random PINs as the server first starts. The
 * server listens on a port the system gives it (never 8766, never 8800-8919). Knobs: CHROME_BIN, PYTHON, V2OAB_PORT,
 * V2OAB_ROOT, V2OAB_ONLY (a substring of the check names). If no Chrome can be started the checks are reported NOT
 * MEASURED and the file exits 0 saying so, as test_v2_one_build_browser.js does. A server that will not start is a
 * FAILURE.
 */
'use strict';
process.env.TZ = process.env.TZ || 'UTC';
const { spawn } = require('child_process');
// Round 6b, the audit's list of 29 Nov, point 6: what this check starts does not outlive it (v2_proc_guard.js).
const GUARD = require('./v2_proc_guard.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(process.env.V2OAB_ROOT || __dirname);
const ONLY = process.env.V2OAB_ONLY || '';
let PORT = Number(process.env.V2OAB_PORT || 0);
const sha = (c) => (c + Math.random().toString(16).slice(2) + '0000000000000000000000000000000000000000').slice(0, 40);
const A = sha('aa');
const B = sha('bb');
const short = (s) => s.slice(0, 7);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { throw new Error(msg); }
function assert(cond, msg) { if (!cond) fail(msg); }
function unmeasurable(why) { const e = new Error(why); e.unmeasurable = true; return e; }

/* =====================================================================================================
 * THE SERVER: sync_server.py from the tree, on one temp database for the whole run, told what to do on stdin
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
    for uid in ("u-owner", "u-m1"):
        r = row(uid)
        while True:
            p = "%04d" % secrets.randbelow(10000)
            if len(set(p)) > 1 and not S.pin_refusal(uid, r[2], p):
                break
        S.set_pin(uid, p); pins[uid] = p
    json.dump(pins, open(pinfile, "w"))
class H(S.Handler):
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
        print(json.dumps({"done": line.strip()}), flush=True)
threading.Thread(target=orders, daemon=True).start()
print(json.dumps({"ready": True, "port": srv.server_address[1]}), flush=True)
srv.serve_forever()
`;

const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2oab-'));
const PINFILE = path.join(DATA, 'pins.json');
let SERVER = null;

function startServer(tree, build) {
  const env = Object.assign({}, process.env, {
    DB_PATH: path.join(DATA, 'sync.db'), UPLOADS_DIR: path.join(DATA, 'uploads'),
    ENABLE_DEMO_SEED: '1', VERCEL_GIT_COMMIT_SHA: build,
  });
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC',
   'ALLOWED_ORIGIN', 'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY'].forEach((k) => { delete env[k]; });
  const py = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const proc = spawn(py, ['-c', LAUNCHER, tree, String(PORT), PINFILE], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  const s = { proc, tree, out: '', waiters: [] };
  return new Promise((resolve, reject) => {
    let err = '';
    const timer = setTimeout(() => reject(new Error('the server did not start in 60 s: ' + err.slice(-800))), 60000);
    proc.stdout.on('data', (d) => {
      s.out = (s.out + d).slice(-20000);
      const ready = s.out.split('\n').find((l) => l.indexOf('{"ready"') === 0);
      if (ready && SERVER !== s) {
        clearTimeout(timer);
        PORT = Number(JSON.parse(ready).port);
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
  const line = what + ' ' + (++orders);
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
/* The PIN of a demo account, read when it is typed and never printed. */
const pinOf = (uid) => JSON.parse(fs.readFileSync(PINFILE, 'utf8'))[uid];

/* =====================================================================================================
 * A MINIMAL CHROME DEVTOOLS CLIENT (node's built-in WebSocket), as in test_v2_one_build_browser.js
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2oab-chrome-'));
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
/* A tab on a device. Every request and every answer is recorded, with where the BROWSER says the answer came from. */
async function tabOn(origin, tag) {
  const b = await browser();
  const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
  const t = { origin, tag, targetId, requests: [], answers: [], navs: 0 };
  t.send = (m, p) => b.send(m, p, sessionId);
  b.listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Network.requestWillBeSent') t.requests.push({ url: m.params.request.url, method: m.params.request.method, at: Date.now() });
    else if (m.method === 'Network.responseReceived') {
      const r = m.params.response;
      const h = {}; Object.keys(r.headers || {}).forEach((k) => { h[k.toLowerCase()] = r.headers[k]; });
      t.answers.push({ url: r.url, status: r.status, at: Date.now(), worker: !!r.fromServiceWorker, source: r.serviceWorkerResponseSource || '',
        cacheName: r.cacheStorageCacheName || '', disk: !!r.fromDiskCache, prefetch: !!r.fromPrefetchCache, cacheControl: h['cache-control'] || '' });
    } else if (m.method === 'Page.frameNavigated' && !m.params.frame.parentId) t.navs++;
  });
  await t.send('Page.enable'); await t.send('Runtime.enable'); await t.send('Network.enable');
  t.eval = async (expr) => {
    const r = await t.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) fail('the page threw: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  t.waitFor = async (expr, ms, what) => {
    const end = Date.now() + ms;
    for (;;) {
      let v; try { v = await t.eval(expr); } catch (e) { v = undefined; }
      if (v) return v;
      if (Date.now() > end) fail('waited ' + ms + ' ms for ' + (what || expr));
      await sleep(150);
    }
  };
  t.goto = async (p) => {
    await t.send('Page.navigate', { url: origin + p });
    await t.waitFor('document.readyState === "complete" && location.href.indexOf(' + JSON.stringify(origin) + ') === 0 && !window.__left', 30000, 'the page at ' + p);
  };
  t.key = async (ch) => {
    const digit = /^[0-9]$/.test(ch);
    const code = digit ? 'Digit' + ch : 'Key' + ch.toUpperCase();
    const vk = ch.toUpperCase().charCodeAt(0);
    await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  /* A real click, as a person makes it: the mouse moved, pressed and released over the middle of the element. */
  t.press = async (sel, i) => {
    const at = await t.eval('(function(){ var e = document.querySelectorAll(' + JSON.stringify(sel) + ')[' + (i || 0) + ']; if (!e) return null;'
      + ' e.scrollIntoView({ block: "center", behavior: "instant" }); var r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()');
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
const WORKER = '(function(){ var c = navigator.serviceWorker && navigator.serviceWorker.controller; if (!c) return Promise.resolve(null);'
  + ' return new Promise(function(res){ var ch = new MessageChannel(), done = false; var t = setTimeout(function(){ if (!done) { done = true; res({ script: c.scriptURL, build: null }); } }, 1500);'
  + ' ch.port1.onmessage = function(e){ if (done) return; done = true; clearTimeout(t); res({ script: c.scriptURL, build: e.data && e.data.build }); };'
  + ' c.postMessage({ type: "gs-build?" }, [ch.port2]); }); })()';
/* A new worker on its way: installing, or installed and not in charge yet. While there is one, the worker in charge is
 * asked NOTHING. A question is an event to it, and Chrome swaps the two when the old one has none left: asked four times
 * a second, the old one was started again in the moment it was being stopped for the new one, and then kept its place
 * until it had been quiet for 30 s, which it never was (17 runs of 140, twenty at once; none of 80 since). A page of the
 * app asks once, as it opens. */
const COMING = 'navigator.serviceWorker.getRegistration().then(function(r){ return !!(r && (r.installing || r.waiting)); })';
const UPDATE = 'navigator.serviceWorker.getRegistration().then(function(r){ return r ? r.update().then(function(){ return true; }, function(){ return false; }) : false; })';
const roleRow = (role) => '!!document.querySelector(\'[data-act="role"][data-role="' + role + '"]\')';
const SIGNED_IN = (uid) => '!!(window.S && S.user && S.user.id === ' + JSON.stringify(uid) + ')';
const OLD_WORKER = '!!(navigator.serviceWorker && navigator.serviceWorker.controller && /\\/sw\\.js$/.test(navigator.serviceWorker.controller.scriptURL) && !/\\/v2\\//.test(navigator.serviceWorker.controller.scriptURL))';
/* Every entry in the caches named as the old app names its own: the address, and a digest of the bytes kept there. */
const OLD_CACHE = '(async function(){ var out = []; var names = (await caches.keys()).filter(function(n){ return /^garage-saathi-v\\d+$/.test(n); });'
  + ' for (var i = 0; i < names.length; i++) { var c = await caches.open(names[i]); var rs = await c.keys(); for (var j = 0; j < rs.length; j++) {'
  + ' var r = await c.match(rs[j]); var buf = r ? await r.clone().arrayBuffer() : new ArrayBuffer(0); var d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));'
  + ' var hex = Array.prototype.map.call(d.slice(0, 8), function(x){ return ("0" + x.toString(16)).slice(-2); }).join("");'
  + ' out.push(names[i] + " " + rs[j].url.replace(location.origin, "") + " " + buf.byteLength + " " + hex); } } return out.sort(); })()';
/* The records the open copy holds, store by store, by id -- not the two stores that are the device's own. */
const COPY = '(async function(){ var db = await new Promise(function(res, rej){ var q = indexedDB.open(DB.name()); q.onsuccess = function(){ res(q.result); }; q.onerror = function(){ rej(q.error); }; });'
  + ' var out = {}; var names = Array.prototype.slice.call(db.objectStoreNames).filter(function(n){ return n !== "meta" && n !== "outboxbase"; });'
  + ' for (var i = 0; i < names.length; i++) { out[names[i]] = await new Promise(function(res){ var g = db.transaction(names[i]).objectStore(names[i]).getAllKeys();'
  + ' g.onsuccess = function(){ res(g.result.map(String).sort()); }; g.onerror = function(){ res(null); }; }); }'
  + ' db.close(); return out; })()';
const DATA_PATH = /^\/(pull|my\/|gps|challans|health|roster)/;
/* Every note as the screen shows it: each time a note of the new version is mounted, and the most of them ever on
 * screen together (a note leaving is still on screen for its exit, as overlay.js's leave() keeps it). */
const WATCH_NOTES = '(function(){ window.__notes = []; window.__together = 0; var up = new WeakMap();'
  + ' var look = function(){ var all = Array.prototype.filter.call(document.querySelectorAll("dialog.ov-toast[open]"), function(e){ return /new version of this app is ready/i.test(e.textContent || ""); });'
  + ' window.__together = Math.max(window.__together, all.length);'
  + ' all.forEach(function(e){ var m = e.hasAttribute("data-mounted"); if (m && !up.get(e)) window.__notes.push((e.textContent || "").replace(/\\s+/g, " ").trim().slice(0, 140)); up.set(e, m); }); };'
  + ' new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "data-mounted"] }); return true; })()';
/* The owner on the duty board with `n` buses to tick, sent before the board is opened (the demo server has none). */
async function onDuty(t, n) {
  await t.goto('/');
  await controlledBy(t, A);
  await signIn(t, 'owner', 'u-owner');
  await t.waitFor('Sync.info().complete === true && !!document.querySelector(\'[data-nav="duty"]\')', 120000, 'the owner\'s copy, and Duty on the nav');
  await t.eval('Promise.all(' + JSON.stringify(Array.from({ length: n }, (x, i) => i + 1)) + '.map(function(i){ return DB.put("buses", { id: "bus-" + ' + JSON.stringify(t.tag) + ' + "-" + i, regNo: "RJ14 PB 01" + (10 + i), routeLabel: "Jaipur - Delhi", status: "active" }); })).then(function(){ return true; })');
  await t.waitFor('Sync.info().pending === 0', 30000, 'the buses sent');
  await nav(t, 'duty', '/^Duty/');
  await t.waitFor('document.querySelectorAll(".dt-tick:not(:checked)").length >= ' + n, 15000, 'tonight\'s list of buses to tick');
}

async function controlledBy(t, build, ms) {
  const want = build ? short(build) : null;
  const end = Date.now() + (ms || 30000);
  let last = null;
  for (;;) {
    if (!(await t.eval(COMING).catch(() => false))) last = await t.eval(WORKER).catch(() => null);
    if (last && /\/v2\/sw\.js$/.test(last.script) && (build === null ? true : last.build === want)) return last;
    if (Date.now() > end) fail('waited for the worker of build ' + want + ' to be in charge; it is ' + JSON.stringify(last));
    await sleep(250);
  }
}
async function signIn(t, role, uid) {
  await t.waitFor(roleRow(role), 30000, 'the ' + role + ' row on the sign-in screen');
  await t.eval('document.querySelector(\'[data-act="role"][data-role="' + role + '"]\').click()');
  await t.waitFor('!!document.querySelector(\'[data-act="who"][data-who="' + uid + '"]\')', 8000, uid + ' on the name list').catch(async (e) => {
    const list = await t.eval('Array.prototype.map.call(document.querySelectorAll(\'[data-act="who"]\'), function(e){ return e.getAttribute("data-who"); })').catch(() => '?');
    fail(e.message + ' -- the list has ' + JSON.stringify(list) + ', the screen says ' + JSON.stringify(await t.eval('document.body.innerText.slice(0, 200)').catch(() => '?')));
  });
  await t.eval('document.querySelector(\'[data-act="who"][data-who="' + uid + '"]\').click()');
  await t.waitFor('!!document.querySelector(\'[data-k="1"]\')', 8000, 'the PIN pad');
  await t.send('Page.bringToFront');
  for (const ch of pinOf(uid)) await t.key(ch);
  await t.waitFor(SIGNED_IN(uid), 15000, uid + ' signed in');
}
async function nav(t, id, titleRe) {
  await t.waitFor('!!document.querySelector(\'[data-nav="' + id + '"]\')', 15000, 'the ' + id + ' entry on the nav');
  await t.press('[data-nav="' + id + '"]');
  await t.waitFor(titleRe + '.test(document.title)', 8000, 'the ' + id + ' screen');
}
/* The open copy once it has stopped changing: nothing waiting to be sent, and the same records 3 s apart. */
async function settled(t) {
  const end = Date.now() + 60000;
  let last = null;
  for (;;) {
    await t.waitFor('Sync.info().complete === true && Sync.info().pending === 0', 60000, 'the copy fetched and nothing waiting to be sent');
    const now = JSON.stringify(await t.eval(COPY));
    if (now === last) return JSON.parse(now);
    if (Date.now() > end) fail('the copy on ' + t.tag + ' kept changing for 60 s');
    last = now;
    await sleep(3000);
  }
}
const pathOf = (u) => { try { return new URL(u).pathname; } catch (e) { return ''; } };
const diff = (a, b) => ({ gone: a.filter((x) => b.indexOf(x) < 0), added: b.filter((x) => a.indexOf(x) < 0) });

/* ===================================================================================================== */
const checks = [];
function check(name, fn) { checks.push({ name, fn }); }

check('both apps open on a PC, the old app opened last: the owner and then a mechanic sign in to the new app for the first time there; the mechanic holds exactly what a clean device gives him, no data answer comes from a cache, and the old app\'s cache gains nothing (the audit\'s x4)', async () => {
  await deploy(A);
  // Crew records the owner may see and a mechanic may not, written through the owner's app on another device and sent.
  const seed = await device('x4seed');
  await seed.goto('/');
  await signIn(seed, 'owner', 'u-owner');
  await seed.waitFor('Sync.info().complete === true', 120000, 'the owner\'s copy on the device that writes the crew');
  await seed.eval('Promise.all([1, 2, 3].map(function(i){ return DB.put("drivers", { id: "d-x4-" + i, name: "Driver X4 " + i, salaryMonthly: 15000 + i, phone: "90000000" + i + i, status: "active" }); })).then(function(){ return true; })');
  await seed.waitFor('Sync.info().pending === 0', 30000, 'the crew records sent');
  await seed.close();

  // The PC: the new app in tab 1, nobody signed in; the old app opened after it in tab 2, so its worker holds the address.
  const t1 = await device('x4pc');
  await t1.goto('/');
  await t1.waitFor(roleRow('owner'), 60000, 'the new app\'s sign-in screen');
  await controlledBy(t1, A);
  const t2 = await tabOn(t1.origin, 'x4old');
  await t2.goto('/index.html');
  await t2.waitFor(OLD_WORKER + ' && typeof attemptLogin === "function"', 30000, 'the old app, its own worker in charge');
  await t1.waitFor(OLD_WORKER, 30000, 'the old app\'s worker in charge of the new app\'s tab too');
  await sleep(3000);
  const before = await t1.eval(OLD_CACHE);
  assert(before.length > 0, 'the old app\'s cache is empty, so this check would prove nothing');
  const from = t1.answers.length;

  await signIn(t1, 'owner', 'u-owner');
  await t1.waitFor('Sync.info().complete === true', 120000, 'the owner\'s copy on the PC');
  await t1.waitFor('Cache.load(["drivers"]).then(function(){ return (S.cache.drivers || []).filter(function(r){ return r.salaryMonthly != null; }).length >= 3; })',
    60000, 'the 3 crew records with a salary in the owner\'s copy (without them this check would prove nothing)');
  await settled(t1);
  await nav(t1, 'me', '/^Me/');
  await t1.press('[data-act="meSignOut"]');
  await t1.waitFor('!!document.querySelector("dialog[open] .ov-yes")', 8000, 'the sign-out sheet');
  await t1.press('dialog[open] .ov-yes');
  await t1.waitFor('!(window.S && S.user) && !!document.querySelector(\'[data-act="role"]\')', 15000, 'the sign-in screen after the owner signed out');
  assert(await t1.eval(OLD_WORKER), 'the old app\'s worker is no longer in charge of tab 1, so the mechanic\'s sign-in would prove nothing');
  const mark = t1.answers.length;
  await signIn(t1, 'mechanic', 'u-m1');
  await t1.waitFor('Sync.info().complete === true', 120000, 'the mechanic\'s copy on the PC');
  const pc = await settled(t1);
  assert(await t1.eval(OLD_WORKER), 'the old app\'s worker was not in charge throughout');
  const after = await t1.eval(OLD_CACHE);

  // The same mechanic on a clean device: what the server gives him.
  const c = await device('x4clean');
  await c.goto('/');
  await signIn(c, 'mechanic', 'u-m1');
  await c.waitFor('Sync.info().complete === true', 120000, 'the mechanic\'s copy on a clean device');
  const clean = await settled(c);

  /* Everything found is said together, so that a run on a build without this round shows the whole of x4. */
  const problems = [];
  // a. Every answer to a data request of the new app came from the server: the browser says so of each.
  const plain = t1.requests.filter((r) => DATA_PATH.test(pathOf(r.url)));
  if (plain.length) problems.push('the new app asked data at a plain address, which the old app\'s worker answers from its cache: '
    + [...new Set(plain.map((r) => pathOf(r.url)))].join(', '));
  const data = t1.answers.slice(from).filter((r) => pathOf(r.url).indexOf('/v2/data/') === 0 || DATA_PATH.test(pathOf(r.url)));
  const mine = t1.answers.slice(mark).filter((r) => /^(\/v2\/data)?\/pull$/.test(pathOf(r.url)));
  if (mine.length < 2) problems.push('the mechanic\'s copy was fetched in ' + mine.length + ' pulls on the PC: too few to show where they came from');
  const cached = data.concat(c.answers.filter((r) => pathOf(r.url).indexOf('/v2/data/') === 0))
    .filter((r) => r.worker || r.source || r.cacheName || r.disk || r.prefetch || r.cacheControl !== 'no-store');
  if (cached.length) problems.push(cached.length + ' answers to the new app\'s data requests came from a cache, or may be kept by one, e.g. '
    + JSON.stringify(cached.slice(0, 3).map((r) => ({ path: pathOf(r.url), worker: r.worker, source: r.source, cache: r.cacheName, disk: r.disk, cacheControl: r.cacheControl }))));
  // b. The old app's cache gained no address, and nothing in it changed.
  const d = diff(before, after);
  if (d.gone.length || d.added.length) problems.push('the old app\'s cache changed while the new app was used: ' + d.added.length + ' added, ' + d.gone.length + ' gone, e.g. '
    + JSON.stringify(d.added.slice(0, 2).map((x) => x.split(' ').slice(0, 3).join(' '))));
  // The mechanic on the PC holds exactly what the server gives him on a clean device.
  const stores = [...new Set(Object.keys(pc).concat(Object.keys(clean)))].sort();
  const differ = stores.filter((s) => JSON.stringify(pc[s] || []) !== JSON.stringify(clean[s] || []))
    .map((s) => s + ': PC ' + (pc[s] || []).length + ', clean ' + (clean[s] || []).length);
  if (differ.length) problems.push('the mechanic on the PC does not hold what a clean device gives him -- ' + differ.join('; '));
  if ((pc.drivers || []).length) problems.push('the mechanic holds ' + (pc.drivers || []).length + ' crew records');
  assert(!problems.length, problems.join('\n        '));
});

check('what the new app\'s pulls left in the old app\'s cache before this round is removed, once, by the first run of this build; nothing the old app asked for is touched, and the old app still opens with no signal from its own saved copy', async () => {
  await deploy(A);
  const t = await device('sweep');
  await t.goto('/index.html');                    // the old app first, as on an office PC: its worker and its cache
  await t.waitFor(OLD_WORKER + ' && typeof attemptLogin === "function"', 30000, 'the old app, its own worker in charge');
  await sleep(1500);
  const oldName = await t.eval('caches.keys().then(function(k){ return k.filter(function(n){ return /^garage-saathi-v\\d+$/.test(n); })[0] || null; })');
  assert(oldName, 'the old app has no cache of its own here');
  /* What a page of the new app from before this round left there while the old app's worker held the address (x4):
   * the answers to its pulls, which end renew=1. Beside them, one of the old app's own pulls, which carries no renew. */
  const put = (addr, body) => t.eval('caches.open(' + JSON.stringify(oldName) + ').then(function(c){ return c.put(location.origin + ' + JSON.stringify(addr)
    + ', new Response(' + JSON.stringify(body) + ', { headers: { "Content-Type": "application/json" } })); }).then(function(){ return true; })');
  const left = ['/pull?since=0&deviceId=dev-sweep1&store=meta%2Cusers%2Cdrivers&renew=1', '/pull?since=489&deviceId=dev-sweep1&defer=gpsevents&renew=1'];
  for (const a of left) await put(a, '{"records":[{"store":"drivers","id":"d1","data":{"salaryMonthly":15000}}]}');
  await put('/pull?since=0&deviceId=dev-sweep1', '{"records":["the old app\'s own pull"]}');
  const before = await t.eval(OLD_CACHE);
  assert(left.every((a) => before.some((x) => x.indexOf(' ' + a + ' ') >= 0)), 'the leftovers were not put in the old app\'s cache');

  await t.goto('/');                              // the first run of this build on the device
  await controlledBy(t, A, 40000);
  await sleep(1500);
  const after = await t.eval(OLD_CACHE);
  const d = diff(before, after);
  const gone = d.gone.map((x) => x.split(' ')[1]).sort();
  assert(JSON.stringify(gone) === JSON.stringify(left.slice().sort()) && !d.added.length,
    'what left the old app\'s cache is not exactly the new app\'s leftovers: ' + JSON.stringify(d).slice(0, 600));
  const fact = await t.eval('new Promise(function(res){ var q = indexedDB.open("garage-saathi-v2-worker"); q.onerror = function(){ res(null); };'
    + ' q.onsuccess = function(){ try { var g = q.result.transaction("facts").objectStore("facts").get("oldCopySwept"); g.onsuccess = function(){ res(g.result || null); q.result.close(); };'
    + ' g.onerror = function(){ res(null); }; } catch (e) { res(null); } }; })');
  assert(fact && fact.removed === left.length, 'the sweep is not recorded as done: ' + JSON.stringify(fact));

  // Once: a later build's first run leaves the old app's cache alone, even an answer of the new app's put there since.
  const late = '/pull?since=2610&deviceId=dev-sweep1&renew=1';
  await put(late, '{"records":[]}');
  const mid = await t.eval(OLD_CACHE);
  await deploy(B);
  assert(await t.eval(UPDATE), 'the update check did not run');
  await controlledBy(t, B, 40000);
  await sleep(1500);
  const later = await t.eval(OLD_CACHE);
  assert(JSON.stringify(later) === JSON.stringify(mid), 'a later build touched the old app\'s cache again: ' + JSON.stringify(diff(mid, later)).slice(0, 400));

  // p3: the old app opens with no signal, from its own saved copy.
  await stopServer();
  try {
    await t.goto('/index.html');
    await t.waitFor('typeof attemptLogin === "function" && !document.documentElement.hasAttribute("data-v2")', 15000, 'the old app with no signal');
  } finally {
    await startServer(ROOT, B);
  }
});

check('the duty board, the audit\'s m1: three ticks, a click away, a tick, a click away, a tick, a click away -- one note, "when you leave this screen", never two on screen at once', async () => {
  await deploy(A);
  const t = await device('m1');
  await onDuty(t, 5);
  await t.eval(WATCH_NOTES);
  for (let i = 0; i < 3; i++) await t.press('.dt-tick:not(:checked)');
  assert(await t.eval('document.querySelectorAll(".dt-tick:checked").length === 3 && document.activeElement && document.activeElement.classList.contains("dt-tick")'),
    'three ticks by mouse, the cursor still on the last box, are not what the page shows');
  await t.eval('window.__mark = 1');
  await deploy(B);
  assert(await t.eval(UPDATE), 'the update check did not run');
  await t.waitFor('Boot._moveState().due === true', 30000, 'the page learning that build ' + short(B) + ' is in charge');
  await sleep(3000);
  for (let i = 0; i < 2; i++) {
    await t.press('h2.dt-h2');                    // a click away: the cursor on nothing
    await sleep(9000);
    await t.press('.dt-tick:not(:checked)');      // a tick: the cursor on a box
    await sleep(9000);
  }
  await t.press('h2.dt-h2');
  await sleep(9000);
  const seen = await t.eval('({ notes: window.__notes, together: window.__together, mark: window.__mark === 1, ticked: document.querySelectorAll(".dt-tick:checked").length })');
  assert(seen.mark && seen.ticked === 5, 'the page reloaded, or lost ticks, on the duty board: ' + JSON.stringify(seen));
  assert(seen.notes.length === 1, 'the note came up ' + seen.notes.length + ' times: ' + JSON.stringify(seen.notes));
  assert(/leave this screen/i.test(seen.notes[0]) && !/finish what you are entering/i.test(seen.notes[0]), 'the note does not say it opens when they leave this screen: ' + JSON.stringify(seen.notes[0]));
  assert(seen.together <= 1, seen.together + ' notes were on screen together');
  await t.press('[data-nav="jobs"]');             // the person leaves Duty
  await t.waitFor('!window.__mark && ' + isBuild(B), 30000, 'the move once the person had left Duty');
});

check('the cursor on a tick box with nothing ticked says "as soon as you finish"; the first tick makes it "when you leave this screen" -- the one note taken off the screen as the other comes, never two at once', async () => {
  await deploy(A);
  const t = await device('twonotes');
  await onDuty(t, 2);
  await t.eval(WATCH_NOTES);
  await t.eval('document.querySelector(".dt-tick:not(:checked)").focus(); true');
  assert(await t.eval('document.activeElement && document.activeElement.classList.contains("dt-tick") && document.querySelectorAll(".dt-tick:checked").length === 0'),
    'the cursor is not on a tick box with nothing ticked');
  await t.eval('window.__mark = 1');
  await deploy(B);
  assert(await t.eval(UPDATE), 'the update check did not run');
  await t.waitFor('Boot._moveState().due === true', 30000, 'the page learning that build ' + short(B) + ' is in charge');
  await t.waitFor('window.__notes.length === 1', 8000, 'the first note');
  await sleep(1500);                                // the first note is up for 7 s: the tick comes while it is
  await t.press('.dt-tick:not(:checked)');
  await sleep(9000);
  const seen = await t.eval('({ notes: window.__notes, together: window.__together, mark: window.__mark === 1, ticked: document.querySelectorAll(".dt-tick:checked").length })');
  assert(seen.mark && seen.ticked === 1, 'the page reloaded, or lost the tick: ' + JSON.stringify(seen));
  assert(seen.notes.length === 2 && /finish what you are entering/i.test(seen.notes[0]) && /leave this screen/i.test(seen.notes[1]),
    'the two notes are not "as soon as you finish" and then "when you leave this screen": ' + JSON.stringify(seen.notes));
  assert(seen.together <= 1, seen.together + ' notes were on screen together');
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
