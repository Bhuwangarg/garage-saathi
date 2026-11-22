/* Garage Saathi v2 -- what the owner said about signing in and seeing his data, checked in a REAL browser against
 * the REAL server. Run: node test_v2_signin_browser.js            Exits non-zero on any failure.
 *
 * WHY THIS FILE EXISTS. The audit of 22 Nov 2026 (garage-saathi-audit-2026-11-22/REPORT.md, section 4) found every
 * suite in this repo and the pre-push gate green on the commit that was live, with all of these present:
 *
 *   A1  a correct PIN, then up to five minutes of "No signal" and not one request for data;
 *   A2  an expired session drawn as "No signal" for ever, never as "sign in again";
 *   A4  the whole screen thrown away and rebuilt every four seconds, so a search box keeps one letter and a tick on
 *       the duty board lasts a second and a half;
 *   A5  zeros and "Nothing needs you" drawn while the data was still arriving;
 *   B1  a Language switch that flips to Hindi and straight back, and Hindi that reads "Open [jbOpenBtn]";
 *   C1  the old app still served at /index.html, which is where every installed icon opens.
 *
 * The gate never opens v2 in a browser and the node suites load each file into a hand-made page, so none of them
 * could see any of it. This file starts sync_server.py on a database of its own, drives v2/ in headless Chrome over
 * the DevTools protocol (node's built-in WebSocket -- the same minimal client test_ui_overlay.js uses), and asks
 * the questions in REPORT.md section 7 with the timings written there.
 *
 * Every *.localhost name is a separate device (its own storage, its own service worker), so each check below gets
 * a device that has never been used, as section 7 asks. Chrome resolves *.localhost to this machine by itself.
 *
 * IT CAN FAIL, AND THAT HAS BEEN WATCHED. Pointed at the commit that was live (7ba84a5), every check below is red:
 *     git archive 7ba84a5 | tar -x -C /tmp/gs-live && V2E2E_ROOT=/tmp/gs-live node test_v2_signin_browser.js
 *
 * No PIN is written anywhere. The server runs on a temp database, the demo accounts are given random PINs as it
 * starts, and those exist only in this process. Knobs: CHROME_BIN, PYTHON, V2E2E_PORT, V2E2E_ROOT, V2E2E_ONLY
 * (a substring of the check names to run).
 *
 * If no Chrome can be started the checks are reported NOT MEASURED and the suite exits 0 saying so, the stance
 * test_ui_overlay.js takes: a browser that never started has observed nothing, and a push hook that blocks on a
 * missing browser is a hook that gets bypassed. A server that will not start is a FAILURE: that is the code.
 */
'use strict';
process.env.TZ = process.env.TZ || 'UTC';
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(process.env.V2E2E_ROOT || __dirname);
// Not 8766 (a server there breaks the gate for other sessions), not the gate's 8800-8919, not run-tests.py's 9200+.
const PORT = Number(process.env.V2E2E_PORT || (8700 + (process.pid % 60)));
const ONLY = process.env.V2E2E_ONLY || '';
// What /health must report and the screens must show. Seven hex-ish characters, like a real short commit id.
const COMMIT = ('e2e' + Math.random().toString(16).slice(2) + '00000000').slice(0, 40);
const SHORT = COMMIT.slice(0, 7);
const TTL_SEC = 12 * 3600;                 // the server's default session; nothing here changes it

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { throw new Error(msg); }
function assert(cond, msg) { if (!cond) fail(msg); }
function unmeasurable(why) { const e = new Error(why); e.unmeasurable = true; return e; }

/* =====================================================================================================
 * THE SERVER: sync_server.py from ROOT, on a temp database, with a small fleet pushed through its own push()
 * ===================================================================================================== */
const LAUNCHER = `
import json, os, secrets, sys, time
root, port = sys.argv[1], int(sys.argv[2])
sys.path.insert(0, root)
os.chdir(root)
import sync_server as S
from http.server import ThreadingHTTPServer
S.db().close()
S.bootstrap()
def row(uid):
    c = S.db(); r = c.execute("SELECT id,name,role,salt FROM users WHERE id=?", (uid,)).fetchone(); c.close(); return r
pins = {}
for uid in ("u-owner", "u-sup", "u-store"):
    r = row(uid)
    while True:
        p = "%04d" % secrets.randbelow(10000)
        if len(set(p)) > 1 and not S.pin_refusal(uid, r[2], p):
            break
    S.set_pin(uid, p); pins[uid] = p
owner = row("u-owner")
actor = {"id": owner[0], "name": owner[1], "role": owner[2]}
now = int(time.time() * 1000)
recs = []
def rec(store, rid, data):
    d = dict(data); d["id"] = rid; d["updatedAt"] = now
    recs.append({"store": store, "id": rid, "data": d, "updatedAt": now})
for i in range(1, 13):
    rec("buses", "b-e2e-%02d" % i, {"regNo": "RJ14 PB %04d" % (1000 + i), "routeLabel": "Jaipur - Delhi"})
n = 0
for nm in ("Fuel filter", "Oil filter", "Air filter", "Brake pad", "Clutch plate",
           "Fan belt", "Wiper blade", "Head lamp", "Tail lamp", "Horn relay"):
    for k in range(1, 7):
        n += 1
        rec("parts", "p-e2e-%03d" % n, {"name": "%s %02d" % (nm, k), "partNo": "%s-%02d" % (nm[:2].upper(), k),
                                        "qty": 6, "unit": "pcs", "unitCost": 250, "reorderLevel": 2})
rec("purchases", "pu-e2e-1", {"vendorName": "Shree Auto Parts", "billNo": "B-101", "amount": 12500,
                              "paymentStatus": "pending", "at": now - 86400000})
rec("purchases", "pu-e2e-2", {"vendorName": "Jain Motors", "billNo": "B-102", "amount": 4300,
                              "paymentStatus": "pending", "at": now - 3 * 86400000})
for i in range(1, 4):
    rec("jobcards", "j-e2e-%d" % i, {"busId": "b-e2e-%02d" % i, "fault": "Brake noise %d" % i, "status": "open",
                                     "enterAt": now - i * 3600000, "priority": "normal"})
res = S.push(recs, actor)
c = S.db()
stored = {}
for r in c.execute("SELECT id, data FROM records WHERE store='jobcards'"):
    stored[r[0]] = json.loads(r[1])
c.close()
exp = int(time.time()) + 3600
near = "%s.%d.%s" % (owner[0], exp, S._token_sig(owner[0], exp, row("u-owner")[3]))
srv = ThreadingHTTPServer(("127.0.0.1", port), S.Handler)
print(json.dumps({"ready": True, "pins": pins, "pushed": res.get("applied"), "refused": res.get("refused"),
                  "jobcards": stored, "near": near}), flush=True)
srv.serve_forever()
`;

let SERVER = null;          // { proc, dir, info }
let PINS = {};
let SEED = {};

function startServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2e2e-'));
  const env = Object.assign({}, process.env, {
    DB_PATH: path.join(dir, 'sync.db'), UPLOADS_DIR: path.join(dir, 'uploads'),
    ENABLE_DEMO_SEED: '1', VERCEL_GIT_COMMIT_SHA: COMMIT, PORT: String(PORT),
  });
  // Never production, whatever this shell has in it. Every Python suite here does the same.
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC',
   'ALLOWED_ORIGIN', 'ANTHROPIC_API_KEY'].forEach((k) => { delete env[k]; });
  const py = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const proc = spawn(py, ['-c', LAUNCHER, ROOT, String(PORT)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const timer = setTimeout(() => reject(new Error('the server did not start in 60 s: ' + err.slice(-800))), 60000);
    proc.stdout.on('data', (d) => {
      out = (out + d).slice(-200000);
      const line = out.split('\n').find((l) => l.indexOf('{"ready"') === 0);
      if (line && !SERVER) { clearTimeout(timer); SERVER = { proc, dir, info: JSON.parse(line) }; resolve(SERVER); }
    });
    // Drained for the whole run: a request log nobody reads still fills a pipe, and a full pipe stops the server.
    proc.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
    proc.on('exit', (code) => { clearTimeout(timer); if (!SERVER) reject(new Error('the server exited (' + code + '): ' + err.slice(-800))); });
  });
}

function api(method, p, body, token) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : Buffer.from(JSON.stringify(body));
    const headers = { 'Content-Type': 'application/json' };
    if (data) headers['Content-Length'] = data.length;
    if (token) headers.Authorization = 'Bearer ' + token;
    const req = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, (res) => {
      let buf = '';
      res.on('data', (d) => { buf += d; });
      res.on('end', () => { let j = null; try { j = JSON.parse(buf); } catch (e) { j = null; } resolve({ status: res.statusCode, json: j, text: buf, headers: res.headers }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function tokenFor(uid) {
  const r = await api('POST', '/auth/login', { userId: uid, pin: PINS[uid] });
  assert(r.status === 200 && r.json && r.json.token, 'the test could not sign ' + uid + ' in over HTTP: ' + r.status);
  return r.json.token;
}

/* =====================================================================================================
 * A MINIMAL CHROME DEVTOOLS CLIENT (node's built-in WebSocket; no puppeteer), as in test_ui_overlay.js
 * ===================================================================================================== */
function chromePath() {
  const c = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'];
  return c.find((p) => p && fs.existsSync(p)) || null;
}
let browserPromise = null;
function browser() {
  if (!browserPromise) browserPromise = launchChrome().catch((e) => { throw unmeasurable('the browser never started, so nothing on the page was observed: ' + String((e && e.message) || e)); });
  return browserPromise;
}
async function launchChrome() {
  const exe = chromePath();
  if (!exe) throw new Error('no Chrome found (set CHROME_BIN)');
  if (typeof WebSocket !== 'function') throw new Error('this node has no built-in WebSocket (needs node 22+)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2e2e-chrome-'));
  const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--window-size=1366,768', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
const devices = [];
/* A device that has never been used: a new host name is new storage, a new worker, a new everything. */
async function device(tag) {
  const b = await browser();
  const name = tag + '-' + (++seq) + '-' + process.pid;
  const origin = 'http://' + name + '.localhost:' + PORT;
  const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
  const d = { origin, targetId, requests: [], responses: [] };
  d.send = (m, p) => b.send(m, p, sessionId);
  b.listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Network.requestWillBeSent') d.requests.push({ id: m.params.requestId, url: m.params.request.url, t: m.params.timestamp });
    else if (m.method === 'Network.responseReceived') d.responses.push({ id: m.params.requestId, url: m.params.response.url, status: m.params.response.status, t: m.params.timestamp });
    else if (m.method === 'Fetch.requestPaused' && d.onPaused) d.onPaused(m.params);
  });
  await d.send('Page.enable'); await d.send('Runtime.enable'); await d.send('Network.enable');
  d.eval = async (expr) => {
    const r = await d.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) fail('the page threw: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  d.waitFor = async (expr, ms, what) => {
    const end = Date.now() + ms;
    for (;;) {
      let v; try { v = await d.eval(expr); } catch (e) { v = undefined; }
      if (v) return v;
      if (Date.now() > end) fail('waited ' + ms + ' ms for ' + (what || expr));
      await sleep(100);
    }
  };
  d.goto = async (p) => {
    await d.send('Page.navigate', { url: origin + p });
    await d.waitFor('document.readyState === "complete" && location.href.indexOf(' + JSON.stringify(origin) + ') === 0 && !window.__left', 20000, 'the page at ' + p);
  };
  d.reload = async () => {
    await d.eval('window.__left = true');
    await d.send('Page.reload', {});
    await d.waitFor('document.readyState === "complete" && !window.__left', 20000, 'the reload');
  };
  d.key = async (ch) => {
    const digit = /^[0-9]$/.test(ch), space = ch === ' ';
    const code = space ? 'Space' : digit ? 'Digit' + ch : 'Key' + ch.toUpperCase();
    const vk = space ? 32 : ch.toUpperCase().charCodeAt(0);
    await d.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await d.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  d.net = (o) => d.send('Network.emulateNetworkConditions', Object.assign({ offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, o));
  d.close = () => b.send('Target.closeTarget', { targetId }).catch(() => {});
  devices.push(d);
  return d;
}

/* ---------- the app, as a person uses it -------------------------------------------------------- */

const roleRow = (role) => '!!document.querySelector(\'[data-act="role"][data-role="' + role + '"]\')';
const APP_TEXT = '((document.getElementById("app") || {}).innerText || "")';
// The owner's third tile, "Buses on road": "9 of 12" once the data is in, a dash or a skeleton before. By position,
// so the check reads the same in Hindi.
const ON_ROAD = '(function(){ var v = document.querySelectorAll("#screen .kpi .kpi-v")[2]; return v ? v.textContent : ""; })()';
const FILLED = '/\\d+\\D+\\d+/.test(' + ON_ROAD + ')';
const PIN_PAD = '!!document.querySelector(\'[data-k="1"]\')';
const REASON = '!!document.querySelector("[data-lg-reason]")';

async function typePin(d, pin) {
  await d.waitFor(PIN_PAD, 8000, 'the PIN pad');
  await d.send('Page.bringToFront');
  for (const ch of pin) await d.key(ch);
}

async function signIn(d, role, uid) {
  await d.waitFor(roleRow(role), 30000, 'the ' + role + ' row on the sign-in screen');
  await d.eval('document.querySelector(\'[data-act="role"][data-role="' + role + '"]\').click()');
  await d.waitFor('!!document.querySelector(\'[data-act="who"][data-who="' + uid + '"]\')', 8000, uid + ' on the name list');
  await d.eval('document.querySelector(\'[data-act="who"][data-who="' + uid + '"]\').click()');
  await typePin(d, PINS[uid]);
}

async function nav(d, id, titleRe) {
  await d.eval('document.querySelector(\'[data-nav="' + id + '"]\').click()');
  await d.waitFor(titleRe + '.test(document.title)', 8000, 'the ' + id + ' screen');
}

function freshPin(old) {
  for (;;) {
    const p = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    if (p !== old && new Set(p).size > 1) return p;
  }
}

/* =====================================================================================================
 * THE CHECKS
 * ===================================================================================================== */
const checks = [];
/* `o.group`: consecutive checks that name the same group run SIDE BY SIDE, each on its own device. Only checks
 * that are mostly waiting and measure no time against a threshold are grouped -- the timed ones (a pull within 1 s,
 * figures within 3 s) always run alone -- which takes about forty seconds off a suite every push runs. */
function check(name, fn, o) { checks.push({ name, fn, group: (o && o.group) || null }); }

/* ---- A1 --------------------------------------------------------------------------------------------- */
check('A1 a device left on the sign-in screen asks the server for nothing and carries no wait into the sign-in', async () => {
  const d = await device('a1quiet');
  await d.goto('/');
  await d.waitFor(roleRow('owner'), 20000, 'the sign-in screen');
  await sleep(12500);                       // three of the old four-second ticks, each one a 401 that doubled a wait
  const pulls = d.requests.filter((r) => /\/pull\?/.test(r.url)).length;
  assert(pulls === 0, pulls + ' /pull request(s) went out with nobody signed in');
  const pause = await d.eval('Number(localStorage.syncPauseUntil || 0) - Date.now()');
  assert(!(pause > 0), 'a wait of ' + pause + ' ms is waiting for whoever signs in next');
}, { group: 'quiet' });

check('A4 thirteen seconds on People touching nothing rebuilds nothing', async () => {
  const d = await device('a4idle');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'people', '/^People/');
  await d.waitFor('Sync.info().complete === true', 10000, 'a complete copy');
  await sleep(1500);
  await d.eval('(function(){ window.__rb = 0; var see = function(r){ r.forEach(function(x){ if (x.removedNodes.length) window.__rb++; }); };'
    + ' new MutationObserver(see).observe(document.getElementById("screen"), { childList: true });'
    + ' new MutationObserver(see).observe(document.getElementById("app"), { childList: true });'
    + ' window.__first = document.getElementById("screen").firstElementChild; return true; })()');
  await sleep(13000);
  const rb = await d.eval('window.__rb');
  assert(rb === 0, 'the screen was thrown away and rebuilt ' + rb + ' time(s) in 13 s with nothing touched');
  assert(await d.eval('!!document.getElementById("screen") && document.getElementById("screen").firstElementChild === window.__first'), 'the screen is not the one that was drawn 13 s ago');
}, { group: 'quiet' });

check('A5 a server that answers with an error is not "No signal": the network is up, and the screen keeps its data', async () => {
  const d = await device('a5err');
  await d.goto('/');
  // The supervisor, on Store: this check runs beside others that sign the owner in, and the server takes one
  // sign-in attempt per person at a time (its guard against guessing PINs in parallel).
  await signIn(d, 'supervisor', 'u-sup');
  await d.waitFor('/^Today/.test(document.title)', 8000, 'Today');
  await nav(d, 'store', '/^Store/');
  const ROWS = 'document.querySelectorAll("#screen [data-open-part]").length > 0';
  await d.waitFor(ROWS, 8000, 'the Store list');
  // From here every /pull is answered by "the server" with a 500, as a struggling function would.
  let answered = 0;
  d.onPaused = (p) => {
    answered++;
    d.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 500,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from('{"error":"internal error"}').toString('base64') }).catch(() => {});
  };
  await d.send('Fetch.enable', { patterns: [{ urlPattern: '*/pull?*', requestStage: 'Request' }] });
  const end = Date.now() + 10000;
  let saw = false;
  while (Date.now() < end) {
    if (await d.eval('/No signal/.test(' + APP_TEXT + ')')) saw = true;
    await sleep(200);
  }
  await d.send('Fetch.disable');
  d.onPaused = null;
  assert(answered >= 1, 'no /pull was made in 10 s, so the error was never seen and this check proved nothing');
  assert(!saw, '"No signal" was drawn while the network was up and the server was answering with an error');
  assert(await d.eval(ROWS), 'the Store list went away while the server was answering with an error');
}, { group: 'quiet' });

check('A1 after 12 s on the sign-in screen a correct PIN pulls within 1 s and fills the home figures within 3 s, never saying "No signal"', async () => {
  const d = await device('a1pin');
  await d.goto('/');
  await d.waitFor(roleRow('owner'), 20000, 'the sign-in screen');
  await sleep(12500);
  const t0 = Date.now();
  await signIn(d, 'owner', 'u-owner');
  let filled = null;
  let noSignal = false;
  while (Date.now() - t0 < 6000) {
    const s = await d.eval('({ text: ' + APP_TEXT + ', filled: ' + FILLED + ' })');
    if (/No signal/.test(s.text)) noSignal = true;
    if (s.filled) { filled = Date.now() - t0; break; }
    await sleep(100);
  }
  const login = d.responses.find((r) => /\/auth\/login$/.test(r.url) && r.status === 200);
  assert(login, 'the sign-in itself did not succeed');
  const pull = d.requests.find((r) => /\/pull\?/.test(r.url) && r.t >= login.t);
  assert(pull, 'no /pull at all in the 6 s after a correct PIN');
  const gap = Math.round((pull.t - login.t) * 1000);
  assert(gap <= 1000, 'the first /pull started ' + gap + ' ms after the sign-in answered (must be within 1000)');
  assert(filled !== null && filled <= 3000, filled === null ? 'the home figures were still empty 6 s after the PIN' : 'the home figures took ' + filled + ' ms (must be within 3000)');
  assert(!noSignal, '"No signal" was on screen during the sign-in, with the server answering');
});

check('A1 a wait left over from before the sign-in (an older build\'s back-off, a network blip) does not hold back the first pull', async () => {
  const d = await device('a1left');
  await d.goto('/');
  await d.waitFor(roleRow('owner'), 30000, 'the sign-in screen');
  // What a device brings with it: a stored back-off two minutes long, and the message the old build left.
  await d.eval('localStorage.setItem("syncPauseUntil", String(Date.now() + 120000)); localStorage.setItem("lastSyncError", "session expired — sign in again (pull 401)"); true');
  await d.reload();
  await d.waitFor(roleRow('owner'), 30000, 'the sign-in screen after the reload');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 6000, 'the home figures');
  const login = d.responses.find((r) => /\/auth\/login$/.test(r.url) && r.status === 200);
  const pull = login && d.requests.find((r) => /\/pull\?/.test(r.url) && r.t >= login.t);
  assert(pull, 'no /pull after the sign-in');
  const gap = Math.round((pull.t - login.t) * 1000);
  assert(gap <= 1000, 'the first /pull started ' + gap + ' ms after the sign-in answered (must be within 1000)');
});

/* ---- A2 --------------------------------------------------------------------------------------------- */
check('A2 an expired session found at start-up opens the PIN pad with a one-line reason, and the PIN brings the data back', async () => {
  const d = await device('a2boot');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await d.eval('(function(){ var p = localStorage.token.split("."); p[1] = String(Math.floor(Date.now() / 1000) - 60); localStorage.token = p.join("."); return true; })()');
  // Whether the app's own screens appear at ANY moment after the reload: the expired session must never open them,
  // not even for the second it takes the server to refuse it.
  await d.send('Page.addScriptToEvaluateOnNewDocument', { source: '(function(){ new MutationObserver(function(){ if (document.querySelector("nav.nav")) window.__navSeen = true; }).observe(document, { childList: true, subtree: true }); })();' });
  const sent = d.requests.length;
  await d.reload();
  await d.waitFor(PIN_PAD + ' && ' + REASON, 6000, 'the PIN pad with the reason it is there');
  await sleep(1500);
  assert(!(await d.eval('/No signal/.test(' + APP_TEXT + ')')), '"No signal" is drawn for an expired session');
  assert(!(await d.eval('!!window.__navSeen')), 'the expired session opened the app\'s screens before the sign-in asked for the PIN');
  const dead = d.requests.slice(sent).filter((r) => /\/(pull|push)\?|\/push$/.test(r.url)).length;
  assert(dead === 0, 'the expired session was still sent to the server ' + dead + ' time(s)');
  await typePin(d, PINS['u-owner']);
  await d.waitFor(FILLED, 4000, 'the home figures after the PIN');
});

check('A2 a session the server refuses while the app is open: the PIN pad within two polls, then the same screen back with its data', async () => {
  const d = await device('a2live');
  await d.goto('/');
  await signIn(d, 'supervisor', 'u-sup');
  await d.waitFor('/^Today/.test(document.title)', 8000, 'Today');
  await nav(d, 'store', '/^Store/');
  const STORE_ROWS = '/^Store/.test(document.title) && document.querySelectorAll("#screen [data-open-part]").length > 0';
  await d.waitFor(STORE_ROWS, 8000, 'the Store list');
  // The PIN is changed from another device: every session issued under the old one is refused from now on.
  const pin2 = freshPin(PINS['u-sup']);
  const r = await api('POST', '/auth/setpin', { userId: 'u-sup', pin: pin2 }, await tokenFor('u-sup'));
  assert(r.status === 200, 'the test could not change the PIN: ' + r.status + ' ' + r.text.slice(0, 200));
  PINS['u-sup'] = pin2;
  await d.waitFor(PIN_PAD + ' && ' + REASON, 10000, 'the PIN pad with the reason it is there');
  await typePin(d, pin2);
  await d.waitFor(STORE_ROWS, 5000, 'the Store screen back, with its parts');
});

check('A2 a session in use is renewed by the server before it runs out', async () => {
  const d = await device('a2renew');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  const near = SEED.near;
  await d.eval('localStorage.token = ' + JSON.stringify(near) + '; true');
  await d.reload();
  const exp = await d.waitFor('(function(){ var t = localStorage.token || ""; if (!t || t === ' + JSON.stringify(near) + ') return 0; return Number(t.split(".")[1]) || 0; })()', 12000, 'a renewed session');
  assert(exp * 1000 > Date.now() + (TTL_SEC - 600) * 1000, 'the new session runs out at ' + new Date(exp * 1000).toISOString() + ', which is not a fresh one');
});

/* ---- A4 --------------------------------------------------------------------------------------------- */

check('A4 ten letters typed into the Store search over 11 s all land, in the same box, which never loses the cursor', async () => {
  const d = await device('a4search');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'store', '/^Store/');
  await d.waitFor('document.querySelectorAll("#screen [data-open-part]").length > 0 && !!document.querySelector(\'#screen input[data-field="stSearch"]\')', 8000, 'the Store list and its search box');
  await d.eval('(function(){ var i = document.querySelector(\'#screen input[data-field="stSearch"]\'); window.__in = i; i.focus(); return document.activeElement === i; })()');
  await d.send('Page.bringToFront');
  const word = 'oil filter';
  for (let k = 0; k < word.length; k++) {
    await d.key(word[k]);
    await sleep(1100);
    const st = await d.eval('({ inDoc: document.contains(window.__in), focused: document.activeElement === window.__in, value: window.__in.value })');
    assert(st.inDoc, 'after letter ' + (k + 1) + ' the search box had been thrown away and rebuilt (it held "' + st.value + '")');
    assert(st.focused, 'after letter ' + (k + 1) + ' the cursor had left the search box');
  }
  const value = await d.eval('window.__in.value');
  assert(value === word, 'the box holds "' + value + '" after typing "' + word + '"');
  // And the list under the box follows what was typed: six oil filters, nothing else.
  const names = await d.eval('Array.prototype.map.call(document.querySelectorAll("#screen [data-open-part]"), function(a){ return a.textContent; })');
  assert(names.length === 6 && names.every((n) => /Oil filter/.test(n)), 'the list under the box shows ' + names.length + ' row(s): ' + names.slice(0, 3).join(' | '));
}, { group: 'typing' });

check('A4 five buses ticked on the duty board over 10 s stay ticked, even when another device changes the data underneath', async () => {
  const d = await device('a4duty');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'duty', '/^Duty/');
  await d.waitFor('document.querySelectorAll(".dt-picklist .dt-tick").length >= 5', 8000, 'tonight\'s pick list');
  for (let k = 0; k < 5; k++) {
    await d.eval('(function(){ var b = document.querySelectorAll(".dt-picklist .dt-tick")[' + k + ']; if (!b.checked) b.click(); return b.checked; })()');
    if (k === 2) {
      // Somebody else adds a part. The pull that brings it redraws whatever needs redrawing; it must not take the ticks.
      const r = await api('POST', '/push', { deviceId: 'e2e-other', records: [{ store: 'parts', id: 'p-e2e-new', updatedAt: Date.now(), data: { id: 'p-e2e-new', name: 'Radiator hose 01', qty: 2, unit: 'pcs', updatedAt: Date.now() } }] }, await tokenFor('u-sup'));
      assert(r.status === 200, 'the other device could not save its part: ' + r.status);
    }
    await sleep(2000);
  }
  const ticked = await d.eval('Array.prototype.filter.call(document.querySelectorAll(".dt-picklist .dt-tick"), function(b){ return b.checked; }).length');
  assert(ticked === 5, ticked + ' of the 5 ticks are still there');
  assert(await d.eval('(S.cache.parts || []).some(function(p){ return p.id === "p-e2e-new"; })'), 'the other device\'s part never arrived, so this check did not test what it says');
}, { group: 'typing' });

/* ---- A5 --------------------------------------------------------------------------------------------- */
check('A5 while the first copy is still arriving the home screen draws loading, never a zero, never "Nothing needs you", never "No signal"', async () => {
  const d = await device('a5');
  await d.net({ latency: 900 });            // a slow line, so the arriving copy can be looked at
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor('/^Today/.test(document.title)', 20000, 'Today');
  let samples = 0;
  let bad = null;
  const end = Date.now() + 30000;
  while (Date.now() < end) {
    const s = await d.eval('({ complete: Boot.replica().complete === true, text: ' + APP_TEXT + ' })');
    if (s.complete) break;
    samples++;
    if (!bad && /Nothing needs you/.test(s.text)) bad = '"Nothing needs you right now" was drawn while the data was still arriving';
    if (!bad && /₹\s*0(?![\d,.])/.test(s.text)) bad = 'a ₹0 figure was drawn while the data was still arriving';
    if (!bad && /No signal/.test(s.text)) bad = '"No signal" was drawn with the network up';
    await sleep(100);
  }
  assert(samples > 0, 'the copy was complete before Today was first looked at, so this check proved nothing');
  assert(!bad, bad);
  await d.waitFor(FILLED, 30000, 'the figures once the copy is complete');
  await d.net({});
});

check('A5 "No signal" appears when the network is really down, and goes when it is back', async () => {
  const d = await device('a5net');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await d.net({ offline: true });
  await d.waitFor('/No signal/.test(' + APP_TEXT + ')', 15000, '"No signal" with the network down');
  await d.net({});
  await d.waitFor('!/No signal/.test(' + APP_TEXT + ')', 15000, '"No signal" to go once the network is back');
});


check('A4 a change from another device while somebody types in the Store search waits for them to finish, then shows', async () => {
  const d = await device('a4bg');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'store', '/^Store/');
  await d.waitFor('!!document.querySelector(\'#screen input[data-field="stSearch"]\')', 8000, 'the Store search box');
  await d.eval('(function(){ var i = document.querySelector(\'#screen input[data-field="stSearch"]\'); window.__in = i; i.focus(); return true; })()');
  await d.send('Page.bringToFront');
  for (const ch of 'radiator') await d.key(ch);
  // Another device adds a part that matches what is being typed.
  const r = await api('POST', '/push', { deviceId: 'e2e-other', records: [{ store: 'parts', id: 'p-e2e-rad', updatedAt: Date.now(), data: { id: 'p-e2e-rad', name: 'Radiator cap 01', qty: 3, unit: 'pcs', updatedAt: Date.now() } }] }, await tokenFor('u-sup'));
  assert(r.status === 200, 'the other device could not save its part: ' + r.status);
  await d.waitFor('(S.cache.parts || []).some(function(p){ return p.id === "p-e2e-rad"; })', 10000, 'the other device\'s part to arrive');
  await sleep(1500);
  const st = await d.eval('({ inDoc: document.contains(window.__in), focused: document.activeElement === window.__in, value: window.__in.value })');
  assert(st.inDoc && st.focused, 'the arriving data took the search box from under the cursor');
  assert(st.value === 'radiator', 'the box holds "' + st.value + '"');
  // When the person moves on, the screen catches up and the new part is in the list.
  await d.eval('window.__in.blur(); true');
  await d.waitFor('Array.prototype.some.call(document.querySelectorAll("#screen [data-open-part]"), function(a){ return /Radiator cap 01/.test(a.textContent); })', 5000, 'the new part in the list once the box was left');
});

/* ---- B1 --------------------------------------------------------------------------------------------- */
const FIRST_LANG = '(function(){ new MutationObserver(function(r, o){ var a = document.getElementById("app"); if (a && a.firstElementChild) { window.__firstLang = document.documentElement.lang; o.disconnect(); } }).observe(document, { childList: true, subtree: true }); })();';
const MARKS = '(' + APP_TEXT + '.match(/\\[[A-Za-z][A-Za-z0-9]+\\]/g) || []).concat(document.title.match(/\\[[A-Za-z][A-Za-z0-9]+\\]/g) || [])';

check('B1 one press of Language on Me is Hindi and stays Hindi, through a reload and from the first paint', async () => {
  const d = await device('b1me');
  await d.send('Page.addScriptToEvaluateOnNewDocument', { source: FIRST_LANG });
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'me', '/^Me/');
  await d.waitFor('!!document.querySelector(\'[data-act="meLang"]\')', 5000, 'the Language row on Me');
  await d.eval('document.querySelector(\'[data-act="meLang"]\').click()');
  await sleep(800);
  assert(await d.eval('document.documentElement.lang') === 'hi', 'one press on Language left the page in "' + (await d.eval('document.documentElement.lang')) + '"');
  await d.reload();
  await d.waitFor('!!window.__firstLang', 10000, 'the first paint after the reload');
  const first = await d.eval('window.__firstLang');
  assert(first === 'hi', 'after a reload the first paint was in "' + first + '"');
  await d.waitFor('document.documentElement.lang === "hi" && /\\d/.test(' + ON_ROAD + ')', 8000, 'Today, in Hindi, with its figures');
  // And back: the same row, one press, English, and it stays English.
  await nav(d, 'me', '/./');
  await d.waitFor('!!document.querySelector(\'[data-act="meLang"]\')', 5000, 'the Language row on Me');
  await d.eval('document.querySelector(\'[data-act="meLang"]\').click()');
  await sleep(800);
  assert(await d.eval('document.documentElement.lang') === 'en', 'a second press did not bring English back');
  await d.reload();
  await d.waitFor('!!window.__firstLang', 10000, 'the first paint after the reload');
  assert(await d.eval('window.__firstLang') === 'en', 'English did not survive a reload');
});

check('B1 the sign-in screen has the Language switch, and it holds through a reload', async () => {
  const d = await device('b1login');
  await d.send('Page.addScriptToEvaluateOnNewDocument', { source: FIRST_LANG });
  await d.goto('/');
  await d.waitFor(roleRow('owner'), 20000, 'the sign-in screen');
  assert(await d.eval('!!document.querySelector(\'[data-act="lang"]\')'), 'the sign-in screen has no Language switch');
  const before = await d.eval(APP_TEXT);
  await d.eval('document.querySelector(\'[data-act="lang"]\').click()');
  await d.waitFor('document.documentElement.lang === "hi"', 3000, 'Hindi after one press on the sign-in screen');
  await d.waitFor(APP_TEXT + ' !== ' + JSON.stringify(before), 3000, 'the sign-in screen to be drawn again in Hindi');
  await d.reload();
  await d.waitFor('!!window.__firstLang', 10000, 'the first paint after the reload');
  assert(await d.eval('window.__firstLang') === 'hi', 'the sign-in screen came back in English after a reload');
});

check('B1 in Hindi a word with no Hindi yet is plain English: no "[wordId]" on any screen of the owner\'s, nor in the tab title', async () => {
  const d = await device('b1marks');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await d.eval('localStorage.setItem("v2Lang", "hi"); document.documentElement.setAttribute("lang", "hi"); true');
  const seen = {};
  for (const id of ['today', 'jobs', 'store', 'people', 'duty', 'me']) {
    await d.eval('document.querySelector(\'[data-nav="' + id + '"]\') && document.querySelector(\'[data-nav="' + id + '"]\').click()');
    await sleep(900);
    const m = await d.eval(MARKS);
    if (m.length) seen[id] = m.slice(0, 4).join(' ') + (m.length > 4 ? ' (+' + (m.length - 4) + ')' : '');
  }
  assert(!Object.keys(seen).length, 'word ids on screen: ' + JSON.stringify(seen));
});

/* ---- C1 --------------------------------------------------------------------------------------------- */
check('C1 one app: /index.html is the new app, its page links a manifest that starts at "/", and the build is on the sign-in screen and on Me', async () => {
  const idx = await api('GET', '/index.html');
  assert(idx.status === 200 && /<html[^>]*\sdata-v2/.test(idx.text), '/index.html is not the new app (an installed icon opens it)');
  const home = await api('GET', '/');
  const m = /<link[^>]+rel="manifest"[^>]+href="([^"]+)"/.exec(home.text) || /<link[^>]+href="([^"]+)"[^>]+rel="manifest"/.exec(home.text);
  assert(m, 'the page at "/" links no manifest, so it cannot be installed as an app');
  const at = new URL(m[1], 'http://x/v2/').pathname;          // the page carries <base href="/v2/">
  const man = await api('GET', at);
  assert(man.status === 200 && man.json, 'the manifest at ' + at + ' did not load');
  const start = new URL(man.json.start_url, 'http://x' + at).pathname;
  assert(start === '/', 'the manifest starts the app at ' + start);
  const health = await api('GET', '/health');
  assert(health.json && health.json.commit === SHORT, '/health reports commit ' + (health.json && health.json.commit));
  const d = await device('c1build');
  await d.goto('/');
  await d.waitFor(roleRow('owner'), 20000, 'the sign-in screen');
  const onLogin = await d.eval('(function(){ var e = document.querySelector("[data-build-line]"); return e ? e.textContent : ""; })()');
  assert(onLogin.indexOf(SHORT) >= 0, 'the sign-in screen does not show the build (' + SHORT + '): "' + onLogin + '"');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'me', '/^Me/');
  const onMe = await d.waitFor('(function(){ var e = document.querySelector("#screen [data-build-line]"); return e ? e.textContent : ""; })()', 5000, 'the build line on Me');
  assert(onMe.indexOf(SHORT) >= 0, 'Me does not show the build (' + SHORT + '): "' + onMe + '"');
});

check('C1 the old app\'s worker retires: its cache goes, and a page load at /index.html opens the new app', async () => {
  const d = await device('c1sw');
  await d.goto('/health');
  // A device as the old app left it: its cache, holding the old page, and its worker in charge of "/".
  await d.eval('caches.open("garage-saathi-v149").then(function(c){ return c.put("/index.html", new Response("<html><body>old app</body></html>", { headers: { "Content-Type": "text/html" } })); }).then(function(){ return true; })');
  await d.eval('navigator.serviceWorker.register("/sw.js", { scope: "/" }).then(function(){ return true; })');
  await d.waitFor('navigator.serviceWorker.getRegistration("/").then(function(r){ return !!(r && r.active && r.active.state === "activated"); })', 20000, 'the worker at /sw.js to take charge');
  await d.waitFor('caches.keys().then(function(k){ return k.every(function(n){ return !/^garage-saathi-v\\d+$/.test(n); }); })', 10000, 'the old app\'s cache to be deleted');
  await d.goto('/index.html');
  assert(await d.eval('document.documentElement.hasAttribute("data-v2")'), 'a page load at /index.html still opened the old app');
});

function oldDb(records) {
  return '(function(){ var recs = ' + JSON.stringify(records) + '; return new Promise(function(res, rej){'
    + ' var q = indexedDB.open("garage-saathi", 1);'
    + ' q.onupgradeneeded = function(){ q.result.createObjectStore("jobcards", { keyPath: "id" }); q.result.createObjectStore("gpsevents", { keyPath: "id" }); };'
    + ' q.onsuccess = function(){ var db = q.result; var tx = db.transaction(["jobcards", "gpsevents"], "readwrite");'
    + '   recs.forEach(function(r){ tx.objectStore("jobcards").put(r); });'
    + '   tx.objectStore("gpsevents").put({ id: "g1", reg: "RJ14 PB 1001", at: Date.now() });'
    + '   tx.oncomplete = function(){ db.close(); res(true); }; tx.onerror = function(){ rej(tx.error); }; };'
    + ' q.onerror = function(){ rej(q.error); }; }); })()';
}
const HAS_OLD_DB = 'indexedDB.databases().then(function(l){ return l.some(function(x){ return x.name === "garage-saathi"; }); })';

check('C1 the old app\'s database is deleted from a device once nothing in it is unsent', async () => {
  const d = await device('c1idb');
  await d.goto('/health');
  await d.eval(oldDb([SEED.jobcards['j-e2e-1']]));           // exactly what the server holds: nothing unsent
  assert(await d.eval(HAS_OLD_DB), 'the test could not make the old database');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await d.waitFor('Promise.resolve(' + HAS_OLD_DB + ').then(function(x){ return !x; })', 25000, 'the old database to be deleted');
}, { group: 'olddb' });

check('C1 ...and kept, with the reason written down, while it holds a change the server never got', async () => {
  const d = await device('c1keep');
  await d.goto('/health');
  const j2 = Object.assign({}, SEED.jobcards['j-e2e-2'], { fault: 'changed in the old app, never sent', updatedAt: SEED.jobcards['j-e2e-2'].updatedAt + 60000 });
  await d.eval(oldDb([j2]));
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  const note = await d.waitFor('(function(){ try { var n = JSON.parse(localStorage.getItem("v2OldAppCleanup") || "null"); return n && n.state === "kept" ? n : null; } catch (e) { return null; } })()', 25000, 'the clean-up to decide');
  assert(note.unsent >= 1, 'the clean-up kept the old database but counted ' + note.unsent + ' unsent change(s)');
  assert(await d.eval(HAS_OLD_DB), 'the old database was deleted while it held a change the server never got');
}, { group: 'olddb' });

/* =====================================================================================================
 * RUN
 * ===================================================================================================== */
async function main() {
  const started = Date.now();
  try { await startServer(); } catch (e) { console.log('FAIL  the server did not start: ' + e.message); process.exitCode = 1; return; }
  PINS = SERVER.info.pins;
  SEED = SERVER.info;
  if (SEED.refused && SEED.refused.length) console.log('note: the server refused ' + SEED.refused.length + ' seed record(s): ' + JSON.stringify(SEED.refused.slice(0, 3)));
  /* WARM-UP, not a check. Chrome and the server have both just started, and under run-tests.py this shares the
   * machine with seven other suites: the first page load of a run once took longer than a check allows. What a
   * check measures starts after this. A page that never draws its sign-in screen at all is still a FAIL. */
  try {
    const w = await device('warmup');
    await w.goto('/');
    await w.waitFor(roleRow('owner'), 90000, 'the sign-in screen on the first page load of the run');
    await w.close();
    devices.length = 0;
  } catch (e) {
    if (e && e.unmeasurable) { console.log('NOT MEASURED  every check: ' + e.message); return; }
    console.log('FAIL  the app never drew its sign-in screen: ' + String((e && e.message) || e));
    process.exitCode = 1;
    return;
  }
  let passed = 0, failed = 0, unmeasured = 0, downWhy = null;
  for (let i = 0; i < checks.length;) {
    const batch = [checks[i++]];
    while (batch[0].group && i < checks.length && checks[i].group === batch[0].group) batch.push(checks[i++]);
    const run = batch.filter((c) => !ONLY || c.name.indexOf(ONLY) >= 0);
    const results = await Promise.all(run.map(async (c) => {
      const t = Date.now();
      try { await c.fn(); return { c, ok: true, s: (Date.now() - t) / 1000 }; } catch (e) { return { c, e, s: (Date.now() - t) / 1000 }; }
    }));
    for (const r of results) {
      if (r.ok) { passed++; console.log('ok    ' + r.c.name + '  (' + r.s.toFixed(1) + ' s' + (run.length > 1 ? ', beside ' + (run.length - 1) + ' other' : '') + ')'); continue; }
      if (r.e && r.e.unmeasurable) { unmeasured++; downWhy = downWhy || r.e.message; console.log('NOT MEASURED  ' + r.c.name); continue; }
      failed++;
      console.log('FAIL  ' + r.c.name + '\n        ' + String((r.e && r.e.message) || r.e));
    }
    while (devices.length) await devices.pop().close();
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed' + (unmeasured ? ', ' + unmeasured + ' NOT MEASURED' : '') + ' in ' + ((Date.now() - started) / 1000).toFixed(0) + ' s, against ' + ROOT);
  if (unmeasured) console.log('NOT MEASURED means no browser ran, so nothing on the page was observed: ' + downWhy);
  if (failed) process.exitCode = 1;
}

/* Chrome and the server are this process's children and must not outlive it -- not on an interrupt, and not when
 * whoever reads the output stops reading (`| head` closes the pipe, the next console.log throws EPIPE, and without
 * this the run dies leaving a headless Chrome and a server holding a port). */
function killChildren() {
  try { if (SERVER) SERVER.proc.kill(); } catch (e) { /* already gone */ }
  browserPromise && browserPromise.then((b) => { try { b.proc.kill(); } catch (e) { /* already gone */ } }, () => {});
}
process.stdout.on('error', () => { killChildren(); process.exit(process.exitCode || 0); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { killChildren(); process.exit(130); });

main().catch((e) => { console.log('FAIL  ' + (e && e.stack || e)); process.exitCode = 1; }).finally(async () => {
  await closeBrowser();
  if (SERVER) {
    SERVER.proc.kill();
    try { fs.rmSync(SERVER.dir, { recursive: true, force: true }); } catch (e) { /* the server may still hold the file */ }
  }
});
