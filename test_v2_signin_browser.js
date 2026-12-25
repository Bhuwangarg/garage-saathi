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
 *   C1  the old app still served at /index.html, which is where every installed icon opens -- since 23 Nov 2026
 *       HELD by the owner: the old app stays there, in daily use, until this one can do what it does; the C1
 *       checks below hold that it does, and that the two apps can share a PC (see the C1 block).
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
 * starts, and those exist only in this process. Knobs: CHROME_BIN, PYTHON, V2E2E_PORT, V2E2E_ROOT, V2E2E_ONLY, V2E2E_LIVE_DB
 * (a substring of the check names to run).
 *
 * If no Chrome can be started the checks are reported NOT MEASURED and the suite exits 0 saying so, the stance
 * test_ui_overlay.js takes: a browser that never started has observed nothing, and a push hook that blocks on a
 * missing browser is a hook that gets bypassed. A server that will not start is a FAILURE: that is the code.
 */
'use strict';
process.env.TZ = process.env.TZ || 'UTC';
const { spawn, execFileSync } = require('child_process');
// Round 6b, the audit's list of 29 Nov, point 6: what this check starts does not outlive it (v2_proc_guard.js).
const GUARD = require('./v2_proc_guard.js');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(process.env.V2E2E_ROOT || __dirname);
// run-tests.py hands every port-binding suite a port of its own (V2E2E_PORT). Run on its own, the suite asks the OS
// for a free one: a fixed default once landed on another session's server, and the page that answered was not ours.
// Never 8766 either way -- a server there breaks the gate for other sessions.
let PORT = Number(process.env.V2E2E_PORT || 0);
const ONLY = process.env.V2E2E_ONLY || '';
// What /health must report and the screens must show. Seven hex-ish characters, like a real short commit id.
const COMMIT = ('e2e' + Math.random().toString(16).slice(2) + '00000000').slice(0, 40);
const SHORT = COMMIT.slice(0, 7);
const TTL_SEC = 12 * 3600;                 // the server's default session; nothing here changes it
const twoParts = (t) => String(t).split('.').slice(0, 2).join('.');   // a session's person and end: never its signature

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { throw new Error(msg); }
function assert(cond, msg) { if (!cond) fail(msg); }
function unmeasurable(why) { const e = new Error(why); e.unmeasurable = true; return e; }

/* =====================================================================================================
 * THE SERVER: sync_server.py from ROOT, on a temp database, with a small fleet pushed through its own push()
 * ===================================================================================================== */
const LAUNCHER = `
import json, os, secrets, sys, time
${GUARD.PY_PARENT_WATCH}root, port = sys.argv[1], int(sys.argv[2])
sys.path.insert(0, root)
os.chdir(root)
import sync_server as S
from http.server import ThreadingHTTPServer
S.db().close()
S.bootstrap()
def row(uid):
    c = S.db(); r = c.execute("SELECT id,name,role,salt FROM users WHERE id=?", (uid,)).fetchone(); c.close(); return r
pins = {}
for uid in ("u-owner", "u-sup", "u-store", "u-m1"):
    r = row(uid)
    while True:
        p = "%04d" % secrets.randbelow(10000)
        if len(set(p)) > 1 and not S.pin_refusal(uid, r[2], p):
            break
    S.set_pin(uid, p); pins[uid] = p
# A crew manager (round 2, D17): the demo roster has none. Created with a random PIN, like the others.
while True:
    p = "%04d" % secrets.randbelow(10000)
    if len(set(p)) > 1 and not S.pin_refusal("u-none", "crewmanager", p):
        break
cm = S.create_user("Crew Manager e2e", "crewmanager", p)
pins[cm["id"]] = p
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
# Two crew for the duty board (round 2, D17): nobody on a bus yet.
rec("drivers", "c-e2e-1", {"name": "Kailash e2e", "crewRole": "conductor", "status": "active"})
rec("drivers", "c-e2e-2", {"name": "Mahesh e2e", "crewRole": "driver", "status": "active"})
# A conversation note: the server sends crew notes to the managers and the office, never to the storekeeper (F1).
rec("crewnotes", "n-e2e-1", {"crewId": "c-e2e-1", "text": "Spoke to Kailash e2e about the late gate", "at": now})
res = S.push(recs, actor)
c = S.db()
stored = {}
for r in c.execute("SELECT id, data FROM records WHERE store='jobcards'"):
    stored[r[0]] = json.loads(r[1])
c.close()
exp = int(time.time()) + 3600
near = "%s.%d.%s" % (owner[0], exp, S._token_sig(owner[0], exp, row("u-owner")[3]))
class Srv(ThreadingHTTPServer):
    # Python's default listen backlog is 5. Three fresh pages at once, each fetching 51 files while the service worker
    # precaches the same 51, overflow it, and a refused /roster leaves the sign-in screen on "no accounts" until a
    # reload (login.js asks once). The live server is Vercel's and has no such limit; this is the test server's.
    request_queue_size = 128
    daemon_threads = True
srv = Srv(("127.0.0.1", port), S.Handler)
print(json.dumps({"ready": True, "port": srv.server_address[1], "pins": pins, "pushed": res.get("applied"), "refused": res.get("refused"),
                  "jobcards": stored, "near": near, "cm": cm["id"]}), flush=True)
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
  const proc = spawn(py, ['-c', LAUNCHER, ROOT, String(PORT)], { env, stdio: ['pipe', 'pipe', 'pipe'] });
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

/* The old-app checks read the server as the supervisor while the device under test signs in as the owner. The server
 * allows each person RL_SYNC_PER_MIN (120) sync requests a minute; read with the owner's own session every half
 * second, the checks spent the owner's allowance, and the real-old-app check's own read came back 429 (2 runs in 5,
 * 23 Nov 2026) -- with its device throttled the same way in the runs before. */
const READER = 'u-sup';

/* Every record the server holds, as { "store|id": { data, updatedAt } }, read the way a device reads them. */
async function serverRecords(tok) {
  const out = {};
  let since = 0;
  for (let page = 0; page < 200; page++) {
    const r = await api('GET', '/pull?since=' + since + '&deviceId=e2e-check', null, tok);
    assert(r.status === 200 && r.json, 'the test could not read the server: ' + r.status);
    (r.json.records || []).forEach((x) => { out[x.store + '|' + x.id] = { data: x.data, updatedAt: x.updatedAt }; });
    const next = Number(r.json.maxRev || 0);
    if (!r.json.more || !(next > since)) break;
    since = next;
  }
  return out;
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
const devices = [];
// Every 429 a device was answered with, by the device's tag: the server caps each person at RL_SYNC_PER_MIN.
const THROTTLED = [];
/* A device that has never been used: a new host name is new storage, a new worker, a new everything. */
async function device(tag) {
  const b = await browser();
  const name = tag + '-' + (++seq) + '-' + process.pid;
  const origin = 'http://' + name + '.localhost:' + PORT;
  // A window of its own (v2_browser_kit.js tabOn says why): in a tab behind the next device's, this device would be a
  // page nobody can see, which asks the server about once a minute, and the checks run beside each other in pairs.
  const { targetId } = await b.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
  const d = { origin, targetId, requests: [], responses: [], console: [] };
  d.send = (m, p) => b.send(m, p, sessionId);
  b.listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Network.requestWillBeSent') d.requests.push({ id: m.params.requestId, url: m.params.request.url, t: m.params.timestamp });
    else if (m.method === 'Network.responseReceived') {
      d.responses.push({ id: m.params.requestId, url: m.params.response.url, status: m.params.response.status, t: m.params.timestamp });
      if (m.params.response.status === 429) THROTTLED.push(tag);
    }
    else if (m.method === 'Fetch.requestPaused' && d.onPaused) d.onPaused(m.params);
    else if (m.method === 'Runtime.consoleAPICalled') {
      d.console.push((m.params.args || []).map((a) => (a.value !== undefined ? String(a.value) : (a.description || ''))).join(' ').slice(0, 300));
    }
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

// Store opens on its Counter (the Store artboard); the parts, and their search box, are on the Catalogue tab.
async function catalogueTab(d) {
  await d.waitFor('!!document.querySelector(\'[data-tab="catalogue"]\')', 8000, 'the Catalogue tab');
  await d.eval('document.querySelector(\'[data-tab="catalogue"]\').click()');
  await d.waitFor('!!document.querySelector(\'[data-tab="catalogue"][aria-selected="true"]\')', 8000, 'the Catalogue tab pressed');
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
  const pause = await d.eval('Number(localStorage.v2SyncPauseUntil || 0) - Date.now()');
  assert(!(pause > 0), 'a wait of ' + pause + ' ms is waiting for whoever signs in next');
}, { group: 'quiet' });

/* The two apps keep their sign-in under the same name in the browser. On a PC that ran the old app, this app opened
 * on the old app's sign-in, could not show its person (this app had no copy of them yet), drew the sign-in screen --
 * and kept syncing under that sign-in behind it, nobody signed in on the screen. Seen by hand in the re-check of
 * 23 Nov (STAGE-1-CHECK.md): that is also when the old app's "to send" list was emptied. */
check('A1 a sign-in the old app left in this browser is not used behind the sign-in screen', async () => {
  const d = await device('a1left');
  await d.goto('/health');
  const tok = await tokenFor('u-owner');
  await d.eval('localStorage.setItem("token", ' + JSON.stringify(tok) + '); localStorage.setItem("syncActor", "u-owner"); true');
  await d.goto('/');
  await d.waitFor(roleRow('owner'), 20000, 'the sign-in screen');
  await sleep(9000);                        // two of the four-second ticks, and the start-up sync
  const sent = d.requests.filter((r) => /\/(pull|push)(\?|$)/.test(r.url)).length;
  assert(sent === 0, sent + ' /pull or /push request(s) went out from the sign-in screen, on the sign-in the old app left behind');
  assert(await d.eval('Sync.info().authed === false'), 'the old app\'s sign-in is still in use with nobody signed in on the screen');
}, { group: 'quiet' });

check('A4 thirteen seconds on People touching nothing rebuilds nothing', async () => {
  const d = await device('a4idle');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'people', '/^People/');
  await d.waitFor('Sync.info().complete === true', 10000, 'a complete copy');
  await sleep(1500);
  /* The audit's point 15 (30 Nov 2026): this failed once in six whole runs and was not seen in 36 with a probe, so a
   * rebuild it counts says what had changed by then, from the page itself: each of S.cache's stores that is another
   * array than at the start (its name, length before and after), any store new since, Sync.info()'s status, failKind,
   * lastRev, complete and behind, and the route -- with the same read of the start beside it. Nothing it counts or
   * asks is changed: the next sighting explains itself. */
  await d.eval('(function(){ window.__rb = 0; window.__rbWhy = [];'
    + ' var snap = {}; Object.keys(S.cache || {}).forEach(function(k){ snap[k] = S.cache[k]; });'
    + ' var len = function(a){ return Array.isArray(a) ? a.length : a === undefined ? "none" : typeof a; };'
    + ' var now = function(){ var i = {}, r = null; try { i = Sync.info(); } catch (e) { i = { status: "Sync.info() threw: " + e.message }; }'
    + '   try { r = Router.current(); } catch (e) { r = "Router.current() threw: " + e.message; }'
    + '   return { status: i.status, failKind: i.failKind, lastRev: i.lastRev, complete: i.complete, behind: i.behind, route: r }; };'
    + ' window.__rbStart = now();'
    + ' var see = function(r){ r.forEach(function(x){ if (!x.removedNodes.length) return; window.__rb++; if (window.__rbWhy.length >= 6) return;'
    + '   var c = S.cache || {}, w = now();'
    + '   w.atMs = Math.round(performance.now()); w.on = x.target.id; w.removed = x.removedNodes.length; w.added = x.addedNodes.length;'
    + '   w.storesChanged = Object.keys(snap).filter(function(k){ return c[k] !== snap[k]; }).map(function(k){ return k + " " + len(snap[k]) + ">" + len(c[k]); });'
    + '   w.newStores = Object.keys(c).filter(function(k){ return !(k in snap); }).map(function(k){ return k + " " + len(c[k]); });'
    + '   window.__rbWhy.push(w); }); };'
    + ' new MutationObserver(see).observe(document.getElementById("screen"), { childList: true });'
    + ' new MutationObserver(see).observe(document.getElementById("app"), { childList: true });'
    + ' window.__first = document.getElementById("screen").firstElementChild; return true; })()');
  await sleep(13000);
  const rb = await d.eval('window.__rb');
  const why = rb === 0 ? '' : '; what had changed when it was rebuilt (the first six times), with the start beside it: '
    + await d.eval('JSON.stringify({ start: window.__rbStart, rebuilt: window.__rbWhy })').catch((e) => 'not readable from the page (' + e.message + ')');
  assert(rb === 0, 'the screen was thrown away and rebuilt ' + rb + ' time(s) in 13 s with nothing touched' + why);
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
  // Store opens on its Counter (the Store artboard); the parts are on the Catalogue tab, pressed first.
  await catalogueTab(d);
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
  // What a device brings with it: a stored back-off two minutes long, and the message an older build left -- under
  // this app's own names, where this build keeps them (v2/sync.js, takeOwnState; the shared ones are never read).
  await d.eval('localStorage.setItem("v2SyncPauseUntil", String(Date.now() + 120000)); localStorage.setItem("v2LastSyncError", "session expired — sign in again (pull 401)"); true');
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
  // This app's session, under its own name since the hold (v2/sync.js, takeOwnState): `token` is the old app's.
  await d.eval('(function(){ var p = localStorage.v2Token.split("."); p[1] = String(Math.floor(Date.now() / 1000) - 60); localStorage.v2Token = p.join("."); return true; })()');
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
  // Store opens on its Counter (the Store artboard); the parts are on the Catalogue tab, pressed first.
  await catalogueTab(d);
  const STORE_ROWS = '/^Store/.test(document.title) && document.querySelectorAll("#screen [data-open-part]").length > 0';
  await d.waitFor(STORE_ROWS, 8000, 'the Store list');
  // The PIN is changed from another device: every session issued under the old one is refused from now on.
  const pin2 = freshPin(PINS['u-sup']);
  const r = await api('POST', '/auth/setpin', { userId: 'u-sup', pin: pin2, old: PINS['u-sup'] }, await tokenFor('u-sup'));   // their own: with the one in use (small rules, R2)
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
  // This app's session, under its own name since the hold (v2/sync.js, takeOwnState): `token` is the old app's.
  await d.eval('localStorage.v2Token = ' + JSON.stringify(near) + '; true');
  await d.reload();
  const exp = await d.waitFor('(function(){ var t = localStorage.v2Token || ""; if (!t || t === ' + JSON.stringify(near) + ') return 0; return Number(t.split(".")[1]) || 0; })()', 12000, 'a renewed session');
  assert(exp * 1000 > Date.now() + (TTL_SEC - 600) * 1000, 'the new session runs out at ' + new Date(exp * 1000).toISOString() + ', which is not a fresh one');
});

/* REVIEW GAP 1 (STAGE-1-CHECK.md, 23 Nov 2026). Everybody but the owner, the supervisor and the crew manager may
 * sign in on the PIN this device keeps when the server cannot be reached. That sign-in has no session, so nothing
 * it saves is sent -- and since stage 1 nothing said so, and Today read "Updated just now". The server is made
 * unreachable for this device alone, by refusing its requests at the browser (the network itself stays up). */
const API = ['*/auth/*', '*/pull?*', '*/push*', '*/health*', '*/roster*'];
// Whether this phone keeps a PIN for this person (the `creds` map both apps share, by design).
const KEEPS = (uid) => 'Object.prototype.hasOwnProperty.call(JSON.parse(localStorage.getItem("creds") || "{}"), ' + JSON.stringify(uid) + ')';
async function serverDown(d, on) {
  if (!on) { d.onPaused = null; await d.send('Fetch.disable'); return; }
  d.onPaused = (p) => { d.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionRefused' }).catch(() => {}); };
  await d.send('Fetch.enable', { patterns: API.map((u) => ({ urlPattern: u, requestStage: 'Request' })) });
}

check('A2 a sign-in on the PIN kept on this phone while the server is down says the entries stay on this phone, and gets a session within two polls of the server coming back', async () => {
  const d = await device('a2kept');
  await d.goto('/');
  await signIn(d, 'store', 'u-store');                     // online: the server checks the PIN and the phone keeps it
  await d.waitFor('/^Today/.test(document.title) && Sync.info().complete === true', 10000, 'Today with a complete copy');
  /* Sign out WHILE a sync is on the wire, and have it come back 401: the race found by hand on 23 Nov 2026. That
   * answer refused nobody -- nobody is signed in by then -- and must not be taken for a refused session, which is
   * what turned the sign-in below back into the silent one. */
  let held = null, carried = '';
  d.onPaused = (p) => {
    if (held) { d.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {}); return; }
    held = p.requestId;
    const h = (p.request && p.request.headers) || {};
    carried = String(h.Authorization || h.authorization || '').replace(/^Bearer /, '');   // the session it carries
  };
  await d.send('Fetch.enable', { patterns: [{ urlPattern: '*/pull?*', requestStage: 'Request' }] });
  const caught = Date.now() + 8000;
  while (!held && Date.now() < caught) await sleep(100);
  assert(held, 'no sync request was caught to hold across the sign-out, so this check would prove nothing');
  assert(carried.split('.').length === 3, 'the held request carries no session, so this check would prove nothing');
  await d.eval('Boot.signOut(); true');
  /* Since round 2 a sign-out the person chose also takes their kept PIN off the phone, as the old app's does, so his
   * next sign-in needs the server. He signs in again, and only THEN does the held request come back 401: it was sent
   * on the session before and refuses nobody's session now (v2/sync.js sessionDead). A new sign-in clears a refusal
   * on its own, so a 401 landing before it would prove nothing. */
  assert(!(await d.eval(KEEPS('u-store'))), 'the storekeeper\'s PIN is still kept on the phone after a sign-out he chose');
  /* The audit's point 14 (30 Nov 2026). A session is the person, the second it ends and a signature of the two
   * (sync_server.py _make_token: exp = int(time.time() + SESSION_TTL)), so his two sign-ins in one second are given
   * the same string: the held request then carries THIS session, the app is right to take its 401 for this one
   * (sessionDead compares the two strings), and the check failed now and then for that alone. So his second sign-in
   * lands in a later second than his first: the first one's end, less the session's length, is the second it was
   * issued in, and the clock passes it first. Then the two sessions must differ before the 401 is given. */
  const issued = Number(carried.split('.')[1]) - TTL_SEC;
  assert(Math.abs(Date.now() / 1000 - issued) < 300, 'the session the held request carries (' + twoParts(carried) + ') does not end '
    + TTL_SEC + ' s after a second of the last five minutes, so this check cannot tell the second it was issued in');
  const waited = Math.max(0, (issued + 1) * 1000 - Date.now());
  while (Date.now() < (issued + 1) * 1000) await sleep((issued + 1) * 1000 - Date.now());
  await signIn(d, 'store', 'u-store');
  await signedInAs(d, 'u-store');
  const again = await d.eval('localStorage.v2Token || ""');
  assert(again && again !== carried, 'his new session is ' + (again ? 'the same string as the one the held request carries (' + twoParts(again) + ')' : 'not on the phone')
    + ', so this check would prove nothing');
  console.log('        the held request carries ' + twoParts(carried) + ', his new session is ' + twoParts(again)
    + (waited ? ' (his second sign-in waited ' + waited + ' ms for the second to pass)' : ' (no wait: the second had passed)'));
  await d.send('Fetch.fulfillRequest', { requestId: held, responseCode: 401,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
    body: Buffer.from('{"error":"unauthorized"}').toString('base64') });
  await sleep(1500);
  await d.send('Fetch.disable');
  d.onPaused = null;
  assert(await d.eval('Sync.info().authed === true && !(' + PIN_PAD + ')'), 'the 401 answering the session before was taken for this one: his new session ended');
  /* Then his session ends without him choosing to sign out -- here it is gone from the phone, as when its twelve
   * hours ran out with the app closed -- so the PIN this phone keeps stays. And the server cannot be reached. */
  await d.eval('localStorage.removeItem("v2Token"); true');
  await d.reload();
  await serverDown(d, true);
  await signIn(d, 'store', 'u-store');                     // the server cannot be reached: the kept PIN lets them in
  await d.waitFor('/^Today/.test(document.title)', 15000, 'Today, signed in on the kept PIN');
  assert(await d.eval('Sync.info().authed === false'), 'the test meant a sign-in with no session, and got a session');
  await d.waitFor('!!document.querySelector(\'[data-off][data-kind="nosession"]\')', 6000, 'the frame saying the entries are only on this phone');
  await sleep(4500);
  const shown = await d.eval(APP_TEXT);
  assert(!/Updated just now/.test(shown), 'with no session the screen says "Updated just now"');
  assert(await d.eval('!!document.querySelector("[data-nosession]")'), 'Today does not say that what is entered stays on this phone');
  // The server comes back. Within two polls: a session, and data moving -- or the PIN pad.
  const before = d.responses.length;
  await serverDown(d, false);
  await d.waitFor('Sync.info().authed === true || !!document.querySelector(\'[data-k="1"]\')', 9000, 'a session (or the PIN pad) within two polls of the server coming back');
  if (await d.eval('Sync.info().authed === true')) {
    const end = Date.now() + 9000;
    let pulled = false;
    while (!pulled && Date.now() < end) { pulled = d.responses.slice(before).some((r) => /\/pull\?/.test(r.url) && r.status === 200); if (!pulled) await sleep(200); }
    assert(pulled, 'a session came back but no data moved');
    await d.waitFor('!document.querySelector(\'[data-off][data-kind="nosession"]\')', 6000, 'the "only on this phone" mark to go');
  }
});

/* The other way the server can answer that quiet sign-in: the PIN this phone keeps was changed while it was cut off.
 * Then the person is asked for the new PIN -- and what they saved in the meantime must still reach the server. */
check('A2 a PIN kept on this phone and changed on the server meanwhile: the PIN pad with the reason within two polls of the server coming back, and what was saved with no session reaches the server after the new PIN', async () => {
  const d = await device('a2keptnew');
  await d.goto('/');
  await signIn(d, 'store', 'u-store');                     // online: the server checks the PIN and the phone keeps it
  await d.waitFor('/^Today/.test(document.title) && Sync.info().complete === true', 10000, 'Today with a complete copy');
  // His session ends without him choosing to sign out (it is gone from the phone): the PIN this phone keeps stays.
  // A sign-out he chose would take it off (round 2), and then there would be no kept PIN to sign in on.
  await d.eval('localStorage.removeItem("v2Token"); true');
  await d.reload();
  await serverDown(d, true);
  await signIn(d, 'store', 'u-store');                     // the server cannot be reached: the kept PIN lets them in
  await d.waitFor('/^Today/.test(document.title)', 15000, 'Today, signed in on the kept PIN');
  assert(await d.eval('Sync.info().authed === false'), 'the test meant a sign-in with no session, and got a session');
  // Saved with no session, through the app's own write path -- the call every screen's Save makes.
  const made = { id: 'vend-e2e-nosession', name: 'Vendor saved with no session', phone: '', city: 'Jaipur' };
  await d.eval('DB.put("vendors", ' + JSON.stringify(made) + ').then(function(){ return true; })');
  // The PIN is changed from another device while this one is cut off: the copy this phone keeps is now the old one.
  const pin2 = freshPin(PINS['u-store']);
  const r = await api('POST', '/auth/setpin', { userId: 'u-store', pin: pin2, old: PINS['u-store'] }, await tokenFor('u-store'));   // their own: with the one in use
  assert(r.status === 200, 'the test could not change the PIN: ' + r.status + ' ' + r.text.slice(0, 200));
  PINS['u-store'] = pin2;
  await serverDown(d, false);
  await d.waitFor(PIN_PAD + ' && ' + REASON, 9000, 'the PIN pad with the reason, within two polls of the server coming back');
  await typePin(d, pin2);
  await d.waitFor('Sync.info().authed === true', 8000, 'a session on the new PIN');
  const tok = await tokenFor('u-owner');
  const end = Date.now() + 15000;
  let there = false;
  while (!there && Date.now() < end) {
    const q = await api('GET', '/pull?since=0&deviceId=e2e-check', null, tok);
    there = ((q.json && q.json.records) || []).some((x) => x.store === 'vendors' && x.id === made.id);
    if (!there) await sleep(500);
  }
  assert(there, 'what was saved with no session did not reach the server within 15 s of the new PIN');
});

/* Round 2, the audit session's addition of 24 Nov (at the owner's "you decide what is right"): a sign-out the person
 * chose takes their kept PIN off this phone, as the old app's own sign-out does. The cost, in the old app's words
 * too: the next sign-in on this phone needs the server. After it, the phone keeps the PIN again. */
check('A2 after a sign-out he chose, the storekeeper cannot sign in on this phone with no server, can with it, and the phone then keeps his PIN again', async () => {
  const d = await device('pinout');
  await d.goto('/');
  await signIn(d, 'store', 'u-store');
  await signedInAs(d, 'u-store');
  assert(await d.eval(KEEPS('u-store')), 'the phone did not keep the storekeeper\'s PIN at his sign-in with the server');
  await signOutHere(d);
  assert(!(await d.eval(KEEPS('u-store'))), 'the storekeeper\'s PIN is still kept on the phone after a sign-out he chose');
  await serverDown(d, true);
  await d.eval('document.querySelector(\'[data-act="role"][data-role="store"]\').click()');
  await d.waitFor('!!document.querySelector(\'[data-act="who"][data-who="u-store"]\')', 8000, 'u-store on the name list');
  await d.eval('document.querySelector(\'[data-act="who"][data-who="u-store"]\').click()');
  await typePin(d, PINS['u-store']);
  await d.waitFor('/keeps no PIN for you/.test(' + APP_TEXT + ')', 20000, 'the pad saying the server cannot be reached and no PIN is kept');
  assert(await d.eval('!(window.S && S.user)'), 'he was let in with no server and no PIN kept');
  await serverDown(d, false);
  await typePin(d, PINS['u-store']);
  await signedInAs(d, 'u-store');
  assert(await d.eval(KEEPS('u-store')), 'the phone did not keep his PIN again after his sign-in with the server');
});

/* The hold: `creds` is the old app's own map, shared on purpose. A sign-out chosen in this app must leave the old app
 * on the same PC as after its own sign-out -- that person's PIN gone -- and everybody else's way in with no server
 * untouched. Both PINs are kept by real sign-ins with the server; the old app is the repo's own, at /index.html. */
check('C1 held: a sign-out chosen in this app takes only that person\'s kept PIN off the PC: with no server the old app then refuses him, as after its own sign-out, and still lets the mechanic in', async () => {
  const d = await device('holdpin');
  await d.goto('/');
  await signIn(d, 'mechanic', 'u-m1');
  await signedInAs(d, 'u-m1');
  // The mechanic's session ends without him choosing to sign out (it is gone from the PC): his kept PIN stays.
  await d.eval('localStorage.removeItem("v2Token"); true');
  await d.reload();
  await signIn(d, 'store', 'u-store');
  await signedInAs(d, 'u-store');
  const KEPT = 'Object.keys(JSON.parse(localStorage.getItem("creds") || "{}")).sort().join(",")';
  const before = await d.eval(KEPT);
  assert(before === 'u-m1,u-store', 'the PC does not keep the two PINs this check starts from: ' + before);
  await signOutHere(d);
  const after = await d.eval(KEPT);
  assert(after === 'u-m1', 'after the storekeeper chose to sign out, the PC keeps: ' + after);
  await serverDown(d, true);
  await d.goto('/index.html');
  await d.waitFor('typeof bootDone !== "undefined" && bootDone === true && typeof attemptLogin === "function"', 90000, 'the old app to start at /index.html');
  assert(!(await d.eval('document.documentElement.hasAttribute("data-v2")')), '/index.html did not open the old app');
  // Its own sign-in, as its PIN pad calls it. Its `S` is a script global, not a property of window.
  const TRY = (uid, role) => '(async function(){ if (typeof S !== "undefined" && S.user) return "already " + S.user.id;'
    + ' var u = ((S.cache && S.cache.users) || []).find(function(x){ return x.id === ' + JSON.stringify(uid) + '; })'
    + ' || { id: ' + JSON.stringify(uid) + ', name: ' + JSON.stringify(uid) + ', role: ' + JSON.stringify(role) + ' };'
    + ' await attemptLogin(u, ' + JSON.stringify(PINS[uid]) + ', function(){});'
    + ' return (typeof S !== "undefined" && S.user) ? S.user.id : null; })()';
  /* Asked on a settled page, and asked again on the page that comes back if the old app's own reload cut the question
   * (round 6b, the audit's list of 29 Nov, point 3): its index.html reloads itself on `controllerchange` when its
   * worker takes "/" from this app's, which can land after `bootDone`. Static files are still served here (only the
   * server's answers are refused), so the old app's worker can take over at any moment of this check. A sign-in the
   * reload cut may come back signed in: on a second asking, "already" that person is that person let in. */
  const ask = async (uid, role) => {
    let last = null;
    for (let i = 0; i < 3; i++) {
      await d.waitFor('document.readyState === "complete" && typeof bootDone !== "undefined" && bootDone === true && typeof attemptLogin === "function"',
        60000, 'the old app settled, to ask its sign-in for ' + uid);
      let got;
      try { got = await d.eval(TRY(uid, role)); } catch (e) { last = e; await sleep(1500); continue; }
      return i > 0 && got === 'already ' + uid ? uid : got;
    }
    return fail('the old app\'s sign-in for ' + uid + ' was cut by its own reload three times: ' + (last && last.message));
  };
  const store = await ask('u-store', 'store');
  assert(store === null, 'with no server the old app let the storekeeper in after he signed out in this app: ' + store);
  const mech = await ask('u-m1', 'mechanic');
  assert(mech === 'u-m1', 'with no server the old app no longer lets the mechanic in: ' + mech);
});

/* A deploy reaches a PC file by file: the service worker refreshes each file on its own, so for an open or two this
 * build's sync.js can run with the live db.js (the audit session's hand check of 24 Nov: such an open recorded the
 * move without its privacy step, and left a person signed in then with an empty copy that said it was up to date).
 * Here db.js is served out of step for one open by answering its request with the live build's own file, out of git,
 * and the page goes round the worker so the answer is what it runs. */
check('C1 held, a deploy arriving file by file: an open with this build\'s sync.js and the live db.js records no move and no copy and reads nothing, saying to reload; the next whole open moves the PC and the supervisor\'s copy fills from the start', async () => {
  // The live build's own db.js: from V2E2E_LIVE_DB (a file) when given, else out of git.
  let live = null;
  try { live = process.env.V2E2E_LIVE_DB ? fs.readFileSync(process.env.V2E2E_LIVE_DB, 'utf8')
    : execFileSync('git', ['show', '0965f96:v2/db.js'], { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); }
  catch (e) { live = null; }
  if (!live || /copyContract/.test(live)) throw unmeasurable('the live db.js (0965f96) could not be read: set V2E2E_LIVE_DB or run in the repo');
  const d = await device('skew');
  await d.send('Network.setBypassServiceWorker', { bypass: true });
  d.onPaused = (p) => {
    if (/\/v2\/db\.js(\?|$)/.test(p.request.url)) {
      d.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/javascript; charset=utf-8' }],
        body: Buffer.from(live).toString('base64') }).catch(() => {});
    } else d.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
  };
  await d.send('Fetch.enable', { patterns: [{ urlPattern: '*/v2/db.js*', requestStage: 'Request' }] });
  await d.goto('/');
  assert(await d.eval('typeof DB.copyContract === "undefined" && typeof Sync.useCopy === "function"'), 'the open did not run this build\'s sync.js with the live db.js');
  await signIn(d, 'supervisor', 'u-sup');
  await d.waitFor('!!(window.S && S.user && S.user.id === "u-sup")', 10000, 'the supervisor signed in');
  await d.waitFor('!!document.querySelector("[data-unread]")', 10000, 'the notice that this device shows nothing');
  const said = await d.eval(APP_TEXT);
  /* CHANGED 26 Nov 2026, on purpose (round 2b): this asserted the seal's general sentence ("could not tell whose
   * records to open ... reload the page ... If it stays, tell the owner"). When the reason is files from two builds,
   * the notice now says an update is arriving and to close and open the app (the audit's round-2 check: staff could
   * ring the owner for what a close-and-open cures). The state checked below is unchanged. */
  assert(/part-way through an update/.test(said) && /close the app and open it again/i.test(said) && !/tell the owner/i.test(said),
    'the notice does not say an update is arriving and to close and open the app: ' + said.slice(0, 300));
  const during = await d.eval('({ moved: localStorage.getItem("v2CopiesMoved"), copies: localStorage.getItem("v2Copies"),'
    + ' his: Object.keys(localStorage).filter(function(k){ return /:u-sup$/.test(k); }), cards: S.cache.jobcards === undefined ? null : S.cache.jobcards.length })');
  assert(!during.moved && !during.copies && !during.his.length && during.cards === null,
    'an open out of step with db.js recorded something, or read something: ' + JSON.stringify(during));
  // The rest of this build arrives: the page opens again with every file of it.
  await d.send('Fetch.disable');
  d.onPaused = null;
  const from = d.requests.length;
  await d.reload();
  await d.waitFor('typeof DB.copyContract === "number" && !!localStorage.getItem("v2CopiesMoved")', 20000, 'the whole build, and the move');
  await signedInAs(d, 'u-sup');
  await d.waitFor('Sync.info().complete === true && Sync.info().status === "synced"', 20000, 'his copy filled');
  const after = await d.eval('Cache.load(["jobcards"]).then(function(){ return { db: DB.name(), cards: (S.cache.jobcards || []).length, unread: Cache.unread(), copies: localStorage.getItem("v2Copies") }; })');
  assert(after.cards >= 3 && !after.unread.length && /u-sup/.test(after.copies || ''), 'his copy did not fill: ' + JSON.stringify(after));
  const fromZero = d.requests.slice(from).some((r) => /\/pull\?since=0(&|$)/.test(r.url.replace(/^.*\/pull/, '/pull')));
  assert(fromZero, 'his copy was not read from the start');
});

/* ---- A4 --------------------------------------------------------------------------------------------- */

check('A4 ten letters typed into the Store search over 11 s all land, in the same box, which never loses the cursor', async () => {
  const d = await device('a4search');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await nav(d, 'store', '/^Store/');
  // Store opens on its Counter (the Store artboard); the parts are on the Catalogue tab, pressed first.
  await catalogueTab(d);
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
  await catalogueTab(d);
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
  /* CHANGED ON PURPOSE, round 5 (27 Nov 2026): a reload comes back to the screen it was on (round 5's order, item 5),
   * so the page reloaded on Me is Me again, in Hindi; Today with its figures, in Hindi, is one press of the nav away. */
  await d.waitFor('document.documentElement.lang === "hi" && !!window.Router && Router.current() && Router.current().id === "me"', 8000, 'Me again after the reload, in Hindi');
  await nav(d, 'today', '/./');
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

/* ---- C1, HELD --------------------------------------------------------------------------------------------------
 * The owner's decision of 23 Nov 2026 (STAGE-1-FIXES.md, decision 1): the old app is NOT retired yet. It can still do
 * things this one cannot (receive stock, close an ordinary job card with photos, add a part, vendor, tyre or battery:
 * audit D1-D3), so it stays at /index.html, where every icon installed in September opens, in daily use beside this
 * one -- on the same PCs, in turn. These checks replaced the stage-1 checks that asserted the switch-over (/index.html
 * serving this app, /sw.js retiring the old worker, this app clearing the old app's cache and database and sending its
 * unsent work); that behaviour is held, and is in git history (769ab4c) for the round that retires the old app. */

/* The old app's sync names, read out of its own engine (sync.js at the root), as test_v2_own_state.js reads them. */
const V1_SYNC_NAMES = (() => {
  const src = fs.readFileSync(path.join(ROOT, 'sync.js'), 'utf8');
  const set = new Set();
  let m;
  const re = /\bls\.(?:getItem|setItem|removeItem)\(\s*'([^']+)'/g;
  while ((m = re.exec(src))) set.add(m[1]);
  const v = /const V = '([^']+)'/g;
  while ((m = v.exec(src))) set.add(m[1]);
  return [...set];
})();
/* Every name a page of THIS app writes in localStorage, kept in the page as `__writes`. Installed before any script of
 * the page runs. The old app's own page (/index.html) is not watched: its names are its own. */
const WATCH_WRITES = '(function(){ if (location.pathname === "/index.html") return; var w = []; var P = Storage.prototype;'
  + ' var s = P.setItem, r = P.removeItem, c = P.clear;'
  + ' P.setItem = function(k){ if (this === window.localStorage) w.push(String(k)); return s.apply(this, arguments); };'
  + ' P.removeItem = function(k){ if (this === window.localStorage) w.push(String(k)); return r.apply(this, arguments); };'
  + ' P.clear = function(){ if (this === window.localStorage) w.push("*clear*"); return c.apply(this, arguments); };'
  + ' window.__writes = w; })();';

/* ---- A3 and D17 (round 2): the next person on the same device ----------------------------------------------------
 * REPORT.md A3: the device kept ONE copy of the data, rebuilt for whoever signed in, and a store still holding the
 * previous person's unsent or refused work was SEALED -- "Loading" for ever -- so one refused card on the office PC hid
 * the job cards from everybody else there. Every change of person also downloaded the whole table again. D17: the crew
 * manager's seat assignment left a refused bus record behind every time, which is one of the records that sealed it. */
// Signed in as this person, with a session: not merely the PIN typed (the sign-in's answer can still be on the wire).
const signedInAs = (d, uid) => d.waitFor('!!(window.S && S.user && S.user.id === ' + JSON.stringify(uid) + ') && Sync.info().authed === true', 10000, uid + ' signed in');
const signOutHere = async (d) => {
  await d.eval('Boot.signOut(), true');
  try { await d.waitFor(roleRow('owner'), 10000, 'the sign-in screen after signing out'); } catch (e) {
    fail(e.message + ': ' + JSON.stringify(await d.eval('({ text: ' + APP_TEXT + '.slice(0, 300), user: !!(window.S && S.user), users: S.cache && S.cache.users ? S.cache.users.length : null })')));
  }
};
check('A3 section 7 row 2: the owner leaves a refused card on the PC and signs out; the supervisor who signs in next sees his job cards within 3 s; the owner, back, finds his card still waiting for him', async () => {
  const d = await device('a3row2');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await signedInAs(d, 'u-owner');
  await d.waitFor(FILLED, 8000, 'the owner\'s home figures');
  await d.waitFor('Sync.info().complete === true', 15000, 'the owner\'s complete copy');
  // The owner closes j-e2e-1 without photos -- the server refuses that -- and notes something on j-e2e-2, in one go,
  // through the app's own data layer (the write a close makes).
  await d.eval('(async function(){ var a = await DB.get("jobcards", "j-e2e-1"); a.status = "done"; a.closedAt = Date.now(); await DB.put("jobcards", a);'
    + ' var b = await DB.get("jobcards", "j-e2e-2"); b.remark = "waiting for the part"; await DB.put("jobcards", b); return true; })()');
  await d.waitFor('Sync.info().quarantined === 1 && Sync.info().status === "synced"', 15000, 'the server\'s refusal of the card closed without photos');
  await signOutHere(d);
  await signIn(d, 'supervisor', 'u-sup');
  await d.waitFor('/^Today/.test(document.title) && !!(window.S && S.user && S.user.id === "u-sup")', 8000, 'the supervisor\'s Today');
  await nav(d, 'jobs', '/^Jobs/');
  const CARDS = '(function(){ var n = document.querySelectorAll("#screen [data-card]").length; return n >= 3 && Cache.unread().length === 0 ? n : 0; })()';
  try { await d.waitFor(CARDS, 12000, 'the supervisor\'s job cards on Jobs'); } catch (e) {
    const why = await d.eval('({ unread: Cache.unread(), rows: document.querySelectorAll("#screen [data-card]").length, text: ' + APP_TEXT + '.slice(0, 200) })');
    fail(e.message + ', with nothing on this device unread: ' + JSON.stringify(why));
  }
  // Measured on the page's own clock, from the sign-in's answer (the last /auth/login this page made) to the cards on
  // Jobs; the walk from Today to Jobs is inside it.
  const ms = await d.eval('(function(){ var e = performance.getEntriesByType("resource").filter(function(x){ return /\\/auth\\/login$/.test(x.name); }).pop(); return e ? Math.round(performance.now() - e.responseEnd) : -1; })()');
  assert(ms >= 0 && ms <= 3000, 'the supervisor\'s cards took ' + ms + ' ms from his sign-in to Jobs (must be within 3000)');
  assert(await d.eval('!/Loading/.test(' + APP_TEXT + ')'), 'Jobs still says Loading');
  const j1 = await d.eval('Cache.load(["jobcards"]).then(function(){ return (S.cache.jobcards || []).filter(function(c){ return c.id === "j-e2e-1"; })[0] || null; })');
  assert(j1 && j1.status === 'open', 'the supervisor sees the owner\'s refused change, not the server\'s card: ' + JSON.stringify(j1));
  await signOutHere(d);
  await signIn(d, 'owner', 'u-owner');
  await signedInAs(d, 'u-owner');
  await d.waitFor(FILLED, 8000, 'the owner\'s home figures, back');
  const back = await d.eval('DB.get("jobcards", "j-e2e-1").then(function(c){ var i = Sync.info(); return { status: c && c.status, quarantined: i.quarantined, reasons: i.reasons }; })');
  assert(back.status === 'done' && back.quarantined === 1 && back.reasons.some((r) => /before and after photos/.test(r)),
    'the owner\'s refused card is not waiting for him as he left it: ' + JSON.stringify(back));
});

check('A3 a person coming back to the same device carries on from their own copy: nothing is downloaded again', async () => {
  const d = await device('a3back');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await signedInAs(d, 'u-owner');
  await d.waitFor('Sync.info().complete === true', 15000, 'the owner\'s complete copy');
  await signOutHere(d);
  await signIn(d, 'supervisor', 'u-sup');
  await signedInAs(d, 'u-sup');
  await d.waitFor('Sync.info().complete === true && Sync.info().status === "synced"', 15000, 'the supervisor\'s complete copy');
  await signOutHere(d);
  const mark = d.requests.length;
  await signIn(d, 'owner', 'u-owner');
  await signedInAs(d, 'u-owner');
  await d.waitFor(FILLED, 8000, 'the owner\'s home figures, back');
  await sleep(6000);                         // the sign-in's own pull, and a tick or so after it
  const pulls = d.requests.slice(mark).filter((r) => /\/pull\?/.test(r.url));
  const whole = pulls.filter((r) => /[?&]since=0(&|$)/.test(r.url) && !/[?&]store=/.test(r.url));
  assert(pulls.length > 0, 'no pull at all after the owner came back');
  assert(whole.length === 0, 'the owner\'s copy was downloaded again from the start on his return: ' + whole.map((r) => r.url.replace(/^.*\/pull/, '/pull')).join(' '));
});

check('D17 the crew manager puts a conductor on a bus: the seat reaches the server and nothing is left refused on the device', async () => {
  const d = await device('d17');
  const cm = SEED.cm;
  assert(cm && PINS[cm], 'the test server has no crew manager');
  await d.goto('/');
  await signIn(d, 'crewmanager', cm);
  await signedInAs(d, cm);
  await d.waitFor('Sync.info().complete === true', 15000, 'the crew manager\'s complete copy');
  const ok = await d.eval('Duty.seat("b-e2e-04", "conductor", "c-e2e-1")');
  assert(ok === true, 'the duty board refused the seat');
  await d.waitFor('Sync.info().status === "synced" && (Sync.info().pending === 0 || Sync.info().quarantined > 0)', 15000, 'the seat to be sent');
  await sleep(1500);
  const i = await d.eval('({ pending: Sync.info().pending, quarantined: Sync.info().quarantined, reasons: Sync.info().reasons })');
  assert(i.quarantined === 0 && i.pending === 0, 'the server refused part of the crew manager\'s seat, and it stays on the device: ' + JSON.stringify(i));
  const srv = await serverRecords(await tokenFor(READER));
  const person = srv['drivers|c-e2e-1'];
  assert(person && person.data.busId === 'b-e2e-04', 'the conductor is not on the bus on the server: ' + JSON.stringify(person));
  const line = Object.keys(srv).filter((k) => k.indexOf('dutylog|') === 0).map((k) => srv[k].data).find((r) => r.crewId === 'c-e2e-1');
  assert(line && line.busId === 'b-e2e-04' && line._by === cm, 'the duty log line is not on the server under the crew manager: ' + JSON.stringify(line));
});

/* REV-AUTH F1, held through round 2's copy per person: nobody reads another person's copy through the app. A
 * signed-out page holds the sign-in names and nothing else (also after a reload), and the next person -- a role the
 * server never sends crew notes to -- has none of the last person's rows, in memory or on any screen of theirs. */
check('F1 after the owner signs out the page holds only the sign-in names, and the storekeeper who signs in next has none of the owner\'s rows, in memory or on screen', async () => {
  const d = await device('f1next');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await signedInAs(d, 'u-owner');
  await d.waitFor('Sync.info().complete === true', 15000, 'the owner\'s complete copy');
  const had = await d.eval('Cache.load(["crewnotes"]).then(function(){ return (S.cache.crewnotes || []).filter(function(n){ return n.id === "n-e2e-1"; }).length; })');
  assert(had === 1, 'the owner does not hold the crew note this check looks for: ' + had);
  await signOutHere(d);
  const ONLY_NAMES = 'Object.keys(S.cache).filter(function(k){ return k !== "users" && k !== "meta"; })';
  const held = await d.eval(ONLY_NAMES);
  assert(Array.isArray(held) && held.length === 0, 'the signed-out page holds more than the sign-in names: ' + JSON.stringify(held));
  await d.goto('/');                          // a reload, nobody signed in
  await d.waitFor(roleRow('owner'), 10000, 'the sign-in screen after a reload');
  const held2 = await d.eval(ONLY_NAMES);
  assert(Array.isArray(held2) && held2.length === 0, 'a page opened while nobody is signed in holds more than the sign-in names: ' + JSON.stringify(held2));
  await signIn(d, 'store', 'u-store');
  await signedInAs(d, 'u-store');
  await d.waitFor('Sync.info().complete === true && Sync.info().status === "synced"', 15000, 'the storekeeper\'s complete copy');
  // Every store the app knows, read whole into his memory, then looked through for the owner's note.
  const leak = await d.eval('Cache.load(Object.keys(STORES)).then(function(){ var out = []; Object.keys(S.cache).forEach(function(k){'
    + ' (Array.isArray(S.cache[k]) ? S.cache[k] : []).forEach(function(r){ if (r && (r.id === "n-e2e-1" || /late gate/.test(JSON.stringify(r)))) out.push(k + "|" + r.id); }); });'
    + ' return { out: out, stores: Object.keys(S.cache).length }; })');
  assert(leak && leak.stores > 30 && leak.out.length === 0, 'the owner\'s rows reached the storekeeper\'s memory: ' + JSON.stringify(leak));
  const screens = await d.eval('Caps.screensFor("store")');
  assert(Array.isArray(screens) && screens.length, 'the storekeeper holds no screen');
  const seen = [];
  for (const id of screens) {
    const went = await d.eval('Router.go(' + JSON.stringify(id) + ')');
    if (!went) continue;
    await sleep(400);
    if (await d.eval('/late gate/.test(' + APP_TEXT + ')')) seen.push(id);
  }
  assert(seen.length === 0, 'the owner\'s crew note is on the storekeeper\'s screen: ' + seen.join(', '));
});

/* Round 2's small list: every browser asks for /favicon.ico by itself, there was no such file, and each load of the
 * new app's page logged a 404. */
check('the browser\'s own /favicon.ico request is answered with the app\'s icon, not a 404', async () => {
  const r = await api('GET', '/favicon.ico');
  assert(r.status === 200 && /^image\//.test(String(r.headers['content-type'] || '')),
    '/favicon.ico answered ' + r.status + ' ' + (r.headers['content-type'] || ''));
});

check('C1 held: /index.html is still the old app and the icons installed from it still open it; this app\'s page claims neither, and shows its build on the sign-in screen and on Me', async () => {
  const idx = await api('GET', '/index.html');
  assert(idx.status === 200 && !/<html[^>]*\sdata-v2/.test(idx.text) && idx.text === fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'),
    '/index.html is not the old app\'s own page, and every icon installed in September opens it');
  const man = await api('GET', '/manifest.webmanifest');
  assert(man.status === 200 && man.json, 'the manifest did not load');
  const start = new URL(man.json.start_url, 'http://x/manifest.webmanifest').pathname;
  assert(start === '/index.html', 'the installed icons start at ' + start + ', not at the old app');
  const home = await api('GET', '/');
  assert(home.status === 200 && /<html[^>]*\sdata-v2/.test(home.text), '"/" is not this app');
  assert(!/rel=["']?manifest/.test(home.text), 'this app\'s page links a manifest: installing it from "/" would make it the old app\'s icon');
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
}, { group: 'held' });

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
// One record from a database, read without upgrading or creating it.
function readDb(name, store, id) {
  return 'new Promise(function(res){ var q = indexedDB.open(' + JSON.stringify(name) + '); q.onsuccess = function(){ var db = q.result;'
    + ' try { var g = db.transaction(' + JSON.stringify(store) + ').objectStore(' + JSON.stringify(store) + ').get(' + JSON.stringify(id) + ');'
    + ' g.onsuccess = function(){ db.close(); res(g.result || null); }; g.onerror = function(){ db.close(); res(null); }; }'
    + ' catch (e) { db.close(); res(null); } }; q.onerror = function(){ res(null); }; })';
}

check('C1 held: /sw.js is the old app\'s own worker, and this app, signed in and synced, deletes neither the old app\'s cache nor its database, and sends nothing of it', async () => {
  const sw = await api('GET', '/sw.js');
  assert(sw.status === 200 && sw.text === fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), '/sw.js is not the old app\'s own worker');
  const d = await device('c1keepold');
  await d.goto('/health');
  // A device as the old app left it: its shell cache, and its database holding a change the server does not have.
  await d.eval('caches.open("garage-saathi-v149").then(function(c){ return c.put("/index.html", new Response("<html><body>old app</body></html>", { headers: { "Content-Type": "text/html" } })); }).then(function(){ return true; })');
  const j1 = Object.assign({}, SEED.jobcards['j-e2e-1'], { fault: 'changed in the old app, not sent yet', updatedAt: SEED.jobcards['j-e2e-1'].updatedAt + 60000 });
  await d.eval(oldDb([j1]));
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await d.waitFor('(function(){ var i = Sync.info(); return i.complete === true && i.status === "synced"; })()', 20000, 'this app\'s sync');
  // The clean-up this replaced ran 8 s after the sign-in (PRUNE_DELAY_MS) and again until it was done.
  await sleep(15000);
  assert(await d.eval('caches.keys().then(function(k){ return k.indexOf("garage-saathi-v149") >= 0; })'), 'the old app\'s cache was deleted');
  assert(await d.eval(HAS_OLD_DB), 'the old app\'s database was deleted');
  const still = await d.eval(readDb('garage-saathi', 'jobcards', 'j-e2e-1'));
  assert(still && still.fault === j1.fault, 'the old app\'s copy was changed: ' + JSON.stringify(still && still.fault));
  const srv = (await serverRecords(await tokenFor(READER)))['jobcards|j-e2e-1'];
  assert(!(srv && srv.data && srv.data.fault === j1.fault), 'this app sent the old app\'s change; that is the old app\'s to send');
}, { group: 'held' });

/* THE HOLD, end to end. The repo's own old app and this one on ONE device, each signed in as the owner, as on an office
 * PC. Both make entries through their own save while the server is out of reach for this PC, somebody else changes
 * the data from another device meanwhile, and then each app opens in turn. Every entry must reach the server from the
 * app that made it, and each app must end with every record: the other's entries, and the records the other fetched
 * first. Before the hold, this app's first sync dropped the old app's unsent entries from the one "to send" list both
 * kept, and walked the one cursor past what it fetched, so the old app never fetched those records at all. */
check('C1 held: the old app and this one, used in turn on one PC, lose no unsent entry and miss no record; this app writes none of the old app\'s sync names', async () => {
  const rd = await tokenFor(READER);
  const sup = await tokenFor('u-sup');
  const own = await tokenFor('u-owner');
  const t0 = Date.now() - 3 * 3600000;
  const card = (id, problem, at) => ({ store: 'jobcards', id, updatedAt: at || t0,
    data: { id, busId: 'b-e2e-07', problem, status: 'open', enterAt: t0, priority: 'normal', updatedAt: at || t0 } });
  let r = await api('POST', '/push', { deviceId: 'e2e-hold-setup', records: [card('j-e2e-h1', 'Gear box noise'), card('j-e2e-h2', 'AC not cooling'), card('j-e2e-h3', 'Wiper slow')] }, own);
  assert(r.status === 200 && !((r.json && r.json.refused) || []).length, 'the test could not make its three job cards: ' + r.text.slice(0, 300));
  const d = await device('hold');
  let cut = false;
  // Both apps' workers run, as on a real PC: each registers for "/" and they take turns answering page loads from
  // their caches (measured 24 Nov: a page cannot keep a worker out by failing its script request, so this does not
  // try). The check above holds what this app does to the old app's worker and cache.
  d.onPaused = (p) => {
    const fail = cut && /\/(pull|push)(\?|$)/.test(p.request.url);
    d.send(fail ? 'Fetch.failRequest' : 'Fetch.continueRequest',
      fail ? { requestId: p.requestId, errorReason: 'ConnectionRefused' } : { requestId: p.requestId }).catch(() => {});
  };
  await d.send('Fetch.enable', { patterns: [{ urlPattern: '*/pull*' }, { urlPattern: '*/push*' }] });
  await d.send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH_WRITES });
  const written = new Set();
  const leave = async (to) => {
    if (await d.eval('Array.isArray(window.__writes)').catch(() => false)) (await d.eval('window.__writes.slice()')).forEach((k) => written.add(k));
    await d.goto(to);
  };
  /* The old app's page reloads itself once whenever its own worker takes "/" back from this app's (its index.html
   * reloads on `controllerchange`), so it is used only once its worker is in charge -- and its sign-in is tried again
   * on the page that comes back, as a person would. */
  const V1_UP = 'typeof bootDone !== "undefined" && bootDone === true && typeof attemptLogin === "function"'
    + ' && !!navigator.serviceWorker.controller && /\\/sw\\.js$/.test(navigator.serviceWorker.controller.scriptURL)'
    + ' && !/\\/v2\\//.test(navigator.serviceWorker.controller.scriptURL)';
  /* ...and asked again on the same page when, 15 s after it was asked, the owner is still not in: at most three times
   * on one page (round 6b, the audit's list of 29 Nov, point 3: look, and press again). It was asked once a page and
   * then waited, and in round 7's first full suite run it waited out its 45 s at step 6 with the old app up and holding
   * a session ("tried": true). The old app's sign-in waits up to 60 s on the server for the owner, who keeps no PIN on
   * the device, and nothing stops a second one. Each try is kept on the page (when it was asked, how long its answer
   * took, null while it is on its way, and what came of it), so a failure says whether a sign-in was still out. */
  const v1SignedIn = async (step) => {
    const end = Date.now() + 45000;
    let st = null;
    for (;;) {
      // The old app's `S` and `Sync` are script globals, not properties of window.
      st = await d.eval('JSON.stringify({ up: ' + V1_UP + ', me: !!(typeof S !== "undefined" && S.user && S.user.id === "u-owner"),'
        + ' authed: !!(typeof Sync !== "undefined" && Sync.info().authed),'
        + ' tries: (window.__tries || []).map(function (x) { return [Date.now() - x[0], x[1] == null ? null : x[1] - x[0], x[2]]; }) })').then(JSON.parse).catch(() => null);
      if (st && st.up && st.me && st.authed) return;
      const tries = (st && st.tries) || [];
      if (st && st.up && !st.me && (!tries.length || (tries.length < 3 && tries[tries.length - 1][0] > 15000))) {
        await d.eval('(function(){ var t = [Date.now(), null, "on its way"]; (window.__tries = window.__tries || []).push(t);'
          + ' var u = (S.cache.users || []).find(function(x){ return x.id === "u-owner"; }) || { id: "u-owner", name: "Owner", role: "owner" };'
          + ' Promise.resolve(attemptLogin(u, ' + JSON.stringify(PINS['u-owner']) + ', function(){})).then(function () { t[1] = Date.now();'
          + ' t[2] = (typeof S !== "undefined" && S.user && S.user.id === "u-owner") ? "in" : "answered, not in"; },'
          + ' function (e) { t[1] = Date.now(); t[2] = "threw: " + String(e && e.message || e).slice(0, 80); }); return true; })()').catch(() => {});
      }
      if (Date.now() > end) {
        fail('waited 45000 ms for the owner signed in on the old app (step ' + step + '): ' + JSON.stringify(st)
          + '; last answers ' + JSON.stringify(d.responses.slice(-12).map((x) => x.status + ' ' + x.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 60)))
          + '; console ' + JSON.stringify(d.console.slice(-8)));
      }
      await sleep(300);
    }
  };
  const SYNCED = '(function(){ var i = Sync.info(); return i.complete === true && i.pending === 0 && i.status === "synced"; })()';
  const has = (store, id, re) => 'DB.get(' + JSON.stringify(store) + ', ' + JSON.stringify(id) + ').then(function(x){ return !!x && '
    + (re ? re + '.test(String(x.problem || x.name || ""))' : 'true') + '; })';
  const SHARED_LIST = 'JSON.parse(localStorage.getItem("outbox") || "[]")';

  // 1. The old app, as every morning: the owner signs in on it, and it syncs.
  await d.goto('/index.html');
  await d.waitFor(V1_UP, 90000, 'the old app to start at /index.html');
  assert(!(await d.eval('document.documentElement.hasAttribute("data-v2")')), '/index.html did not open the old app');
  await v1SignedIn(1);
  await d.waitFor(SYNCED, 120000, 'the old app to finish its first sync');
  // 2. This app on the same PC: the owner signs in on it, and it syncs.
  await leave('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 20000, 'this app\'s home figures');
  await d.waitFor(SYNCED, 60000, 'this app to finish its first sync');
  // 3. The server out of reach for this PC. Each app saves two entries through its own save: an edit and a new vendor.
  cut = true;
  await leave('/index.html');
  await d.waitFor(V1_UP, 90000, 'the old app to start again');
  await v1SignedIn(3);
  await d.eval('(async function(){ var a = await DB.get("jobcards", "j-e2e-h1"); a.problem = "Gear box noise, oil on the floor (old app)"; await DB.put("jobcards", a);'
    + ' await DB.put("vendors", { id: "vend-e2e-h-old", name: "Ganesh Tyres (old app)", phone: "", city: "Jaipur" }); return true; })()');
  await d.waitFor('(function(){ var o = ' + SHARED_LIST + '; return o.indexOf("jobcards|j-e2e-h1") >= 0 && o.indexOf("vendors|vend-e2e-h-old") >= 0; })()', 10000,
    'the old app\'s two entries on its "to send" list');
  await leave('/');
  await d.waitFor('!!window.Sync && Sync.info().authed === true && !!document.querySelector("[data-nav]")', 30000, 'this app, still signed in');
  await d.eval('(async function(){ var a = await DB.get("jobcards", "j-e2e-h2"); a.problem = "AC not cooling, gas refilled (new app)"; await DB.put("jobcards", a);'
    + ' await DB.put("vendors", { id: "vend-e2e-h-new", name: "Shree Batteries (new app)", phone: "", city: "Jaipur" }); return true; })()');
  await d.waitFor('Sync.info().pending >= 2', 10000, 'this app\'s two entries on its own list');
  let list = await d.eval(SHARED_LIST);
  assert(list.indexOf('jobcards|j-e2e-h2') < 0 && list.indexOf('vendors|vend-e2e-h-new') < 0,
    'this app put its entries on the old app\'s "to send" list: ' + JSON.stringify(list));
  // 4. Meanwhile somebody changes the data from another device: a new vendor, and an edit.
  await leave('/health');
  const now = Date.now();
  r = await api('POST', '/push', { deviceId: 'e2e-hold-sup', records: [
    { store: 'vendors', id: 'vend-e2e-h-sup', updatedAt: now, data: { id: 'vend-e2e-h-sup', name: 'Jain Glass (supervisor)', phone: '', city: 'Jaipur', updatedAt: now } },
    card('j-e2e-h3', 'Wiper slow, motor replaced (supervisor)', now)] }, sup);
  assert(r.status === 200 && !((r.json && r.json.refused) || []).length, 'the supervisor\'s changes were refused: ' + r.text.slice(0, 300));
  // 5. The server back. This app opens first: it sends its own entries and fetches what changed.
  cut = false;
  await d.goto('/');
  await d.waitFor('!!window.Sync && Sync.info().authed === true', 30000, 'this app, signed in');
  await d.waitFor('Promise.all([' + has('vendors', 'vend-e2e-h-sup') + ', ' + has('jobcards', 'j-e2e-h3', '/motor replaced/') + ']).then(function(a){ return a[0] && a[1] && Sync.info().pending === 0; })',
    90000, 'this app to send its entries and fetch the supervisor\'s');
  list = await d.eval(SHARED_LIST);
  assert(list.indexOf('jobcards|j-e2e-h1') >= 0 && list.indexOf('vendors|vend-e2e-h-old') >= 0,
    'this app\'s sync took the old app\'s unsent entries off the old app\'s "to send" list: ' + JSON.stringify(list));
  // 6. The old app opens: it sends its own entries, and fetches everything since ITS last sync -- including what this
  //    app fetched first.
  await leave('/index.html');
  await d.waitFor(V1_UP, 90000, 'the old app to start a third time');
  await v1SignedIn(6);
  await d.waitFor('Promise.all([' + [has('vendors', 'vend-e2e-h-sup'), has('jobcards', 'j-e2e-h3', '/motor replaced/'),
    has('vendors', 'vend-e2e-h-new'), has('jobcards', 'j-e2e-h2', '/gas refilled/')].join(', ') + ']).then(function(a){ return a.every(Boolean) && Sync.info().pending === 0; })',
  120000, 'the old app to send its entries and fetch the supervisor\'s changes and this app\'s entries').catch(async (e) => {
    const got = await d.eval('Promise.all([' + [has('vendors', 'vend-e2e-h-sup'), has('jobcards', 'j-e2e-h3', '/motor replaced/'),
      has('vendors', 'vend-e2e-h-new'), has('jobcards', 'j-e2e-h2', '/gas refilled/')].join(', ') + ']).then(function(a){ return JSON.stringify({ sup: a[0], h3: a[1], newVendor: a[2], h2: a[3], pending: Sync.info().pending }); })').catch(() => '?');
    fail(e.message + ': the old app has ' + got);
  });
  // 7. This app once more: it fetches the old app's entries.
  await leave('/');
  await d.waitFor('!!window.Sync && Sync.info().authed === true', 30000, 'this app, signed in');
  await d.waitFor('Promise.all([' + has('vendors', 'vend-e2e-h-old') + ', ' + has('jobcards', 'j-e2e-h1', '/oil on the floor/') + ']).then(function(a){ return a[0] && a[1]; })',
    60000, 'this app to fetch the old app\'s entries');
  await leave('/health');
  // 8. The server has every entry, each as its app made it.
  const srv = await serverRecords(rd);
  const p = (k) => (srv[k] && srv[k].data) || {};
  assert(/oil on the floor/.test(p('jobcards|j-e2e-h1').problem) && p('vendors|vend-e2e-h-old').name, 'the old app\'s entries are not on the server');
  assert(/gas refilled/.test(p('jobcards|j-e2e-h2').problem) && p('vendors|vend-e2e-h-new').name, 'this app\'s entries are not on the server');
  assert(/motor replaced/.test(p('jobcards|j-e2e-h3').problem) && p('vendors|vend-e2e-h-sup').name, 'the supervisor\'s changes did not survive');
  // 9. And not once did this app write a name the old app's sync uses.
  const bad = [...written].filter((k) => V1_SYNC_NAMES.indexOf(k) >= 0 || k === '*clear*');
  assert(written.size > 5, 'the watch saw ' + written.size + ' write(s) by this app, so it proves nothing');
  assert(!bad.length, 'this app wrote the old app\'s sync names: ' + bad.join(', '));
});

/* THE FIRST OPEN OF THIS BUILD on a PC where the build before it ran: that build kept its sync state under the same
 * names as the old app. Made here the way that build left it -- this device's own state moved back under the shared
 * names -- with one entry of its own waiting to go, one of the old app's on the same list, and a record the shared
 * cursor walked past (taken out of this app's copy). This build must take its own session, entry and cursor, leave the
 * old app's entry on the old app's list, and fetch the missing record again behind the screens, without the home
 * screen ever going back to loading. What the last part can see is limited: this test server's whole table is one
 * page, so even a rewind of this app's own cursor would refill it before any screen showed it. test_v2_own_state.js
 * holds that rule (the cursor never goes back, one page a tick), and the hand test on the 100-bus copy measured what
 * a person sees there. */
check('C1 held: the first open of this build takes its own session, unsent entry and cursor from the shared names, leaves the old app\'s entry on the old app\'s list, and fetches again, behind the screens, a record the shared cursor walked past', async () => {
  const d = await device('handover');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await d.waitFor('(function(){ var i = Sync.info(); return i.complete === true && i.pending === 0 && i.status === "synced"; })()', 30000, 'the first sync');
  await d.goto('/health');                 // the app closed; what follows is done to its storage, as the earlier build left it
  const j2 = SEED.jobcards['j-e2e-2'];
  const mine = Object.assign({}, j2, { fault: 'saved on the earlier build, not sent yet', updatedAt: Date.now() });
  const oldOnly = { id: 'j-e2e-oldonly', busId: 'b-e2e-05', fault: 'saved in the old app, not sent yet', status: 'open', updatedAt: Date.now() };
  await d.eval(oldDb([oldOnly]));
  const before = await d.eval('(function(){'
    + ' var map = { v2Token: "token", v2SyncActor: "syncActor", v2Outbox: "outbox", v2OutboxBy: "outboxBy", v2Quarantine: "quarantine",'
    + '   v2PhotoQueue: "photoQueue", v2LastRev: "lastRev", v2LastRevDeferred: "lastRevDeferred", v2TableMax: "tableMax", v2PullScope: "pullScope",'
    + '   v2ClockOffset: "clockOffset", v2FeatureFlags: "featureFlags", v2DeviceId: "deviceId", v2SyncHeal_pullPaging_v1: "syncHeal_pullPaging_v1",'
    + '   v2SyncBackfill_compdefvendtrip_v1: "syncBackfill_compdefvendtrip_v1" };'
    + ' Object.keys(map).forEach(function(k){ var v = localStorage.getItem(k); if (v != null) localStorage.setItem(map[k], v); localStorage.removeItem(k); });'
    + ' ["v2OwnState", "v2Reread", "v2PullSkips", "v2LastSyncAt", "v2SyncPauseUntil", "v2LastSyncError", "v2LastSyncErrorAt"].forEach(function(k){ localStorage.removeItem(k); });'
    + ' var o = ["jobcards|j-e2e-2", "jobcards|j-e2e-oldonly"]; localStorage.setItem("outbox", JSON.stringify(o));'
    + ' localStorage.setItem("outboxBy", JSON.stringify({ "jobcards|j-e2e-2": "u-owner", "jobcards|j-e2e-oldonly": "u-owner" }));'
    + ' return { lastRev: Number(localStorage.getItem("lastRev")), replicaFor: localStorage.getItem("v2ReplicaFor") }; })()');
  assert(before.lastRev > 0 && before.replicaFor === 'u-owner', 'the test could not set the device up: ' + JSON.stringify(before));
  // The entry the earlier build saved, and the record its shared cursor walked past, in this app's own database.
  const write = (fn) => 'new Promise(function(res, rej){ var q = indexedDB.open("garage-saathi-v2"); q.onsuccess = function(){ var db = q.result;'
    + ' var tx = db.transaction(["jobcards", "parts"], "readwrite"); ' + fn + ' tx.oncomplete = function(){ db.close(); res(true); };'
    + ' tx.onerror = function(){ rej(tx.error); }; }; q.onerror = function(){ rej(q.error); }; })';
  await d.eval(write('tx.objectStore("jobcards").put(' + JSON.stringify(mine) + '); tx.objectStore("parts").delete("p-e2e-007");'));
  assert(!(await d.eval(readDb('garage-saathi-v2', 'parts', 'p-e2e-007'))), 'the test could not take the part out of this app\'s copy');
  const sharedBefore = await d.eval('JSON.stringify({ outbox: localStorage.getItem("outbox"), outboxBy: localStorage.getItem("outboxBy"), lastRev: localStorage.getItem("lastRev"), token: localStorage.getItem("token") })');
  // This build opens.
  await d.goto('/');
  await d.waitFor(FILLED, 15000, 'the home figures, with no sign-in asked for');
  assert(!(await d.eval(PIN_PAD)) && (await d.eval('Sync.info().authed === true')), 'the session the earlier build kept for this person did not carry over');
  // Sampled until the re-read is done and the entry has gone: the home screen keeps its figures the whole time.
  const end = Date.now() + 40000;
  let dropped = 0, samples = 0, state = null;
  while (Date.now() < end) {
    samples++;
    if (!(await d.eval(FILLED))) dropped++;
    state = await d.eval('Promise.all([' + readDb('garage-saathi-v2', 'parts', 'p-e2e-007') + ']).then(function(a){ var i = Sync.info();'
      + ' return { part: !!a[0], reread: i.reread, pending: i.pending, status: i.status }; })');
    if (state.part && !state.reread && state.pending === 0) break;
    await sleep(150);
  }
  assert(state && state.part, 'the record the shared cursor walked past was not fetched again in 40 s: ' + JSON.stringify(state));
  assert(dropped === 0, 'the home screen went back to loading in ' + dropped + ' of ' + samples + ' looks while the table was fetched again');
  const srv = await serverRecords(await tokenFor(READER));
  assert(srv['jobcards|j-e2e-2'] && srv['jobcards|j-e2e-2'].data.fault === mine.fault, 'the entry the earlier build saved did not reach the server');
  assert(!srv['jobcards|j-e2e-oldonly'], 'this app sent the old app\'s entry; that is the old app\'s to send');
  const sharedAfter = await d.eval('JSON.stringify({ outbox: localStorage.getItem("outbox"), outboxBy: localStorage.getItem("outboxBy"), lastRev: localStorage.getItem("lastRev"), token: localStorage.getItem("token") })');
  assert(sharedAfter === sharedBefore, 'the shared names were changed: before ' + sharedBefore + ', after ' + sharedAfter);
  const old = await d.eval(readDb('garage-saathi', 'jobcards', 'j-e2e-oldonly'));
  assert(old && old.fault === oldOnly.fault, 'the old app\'s database lost its entry');
});

/* =====================================================================================================
 * RUN
 * ===================================================================================================== */
async function main() {
  const started = Date.now();
  try { await startServer(); } catch (e) { console.log('FAIL  the server did not start: ' + e.message); process.exitCode = 1; return; }
  PINS = SERVER.info.pins;
  SEED = SERVER.info;
  PORT = Number(SERVER.info.port) || PORT;            // the port the server actually bound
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
  if (THROTTLED.length) {
    const by = {};
    THROTTLED.forEach((t) => { by[t] = (by[t] || 0) + 1; });
    console.log('note: the server answered 429 (too many requests) ' + THROTTLED.length + ' time(s): ' + JSON.stringify(by));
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
