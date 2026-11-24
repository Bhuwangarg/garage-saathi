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
// run-tests.py hands every port-binding suite a port of its own (V2E2E_PORT). Run on its own, the suite asks the OS
// for a free one: a fixed default once landed on another session's server, and the page that answered was not ours.
// Never 8766 either way -- a server there breaks the gate for other sessions.
let PORT = Number(process.env.V2E2E_PORT || 0);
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
# The demo staff has no crew manager, and the old-app clean-up treats that role differently.
while True:
    p = "%04d" % secrets.randbelow(10000)
    if len(set(p)) > 1 and not S.pin_refusal("", "crewmanager", p):
        break
crew = S.create_user("Kailash (Crew Manager)", "crewmanager", p)["id"]; pins[crew] = p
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
class Srv(ThreadingHTTPServer):
    # Python's default listen backlog is 5. Three fresh pages at once, each fetching 51 files while the service worker
    # precaches the same 51, overflow it, and a refused /roster leaves the sign-in screen on "no accounts" until a
    # reload (login.js asks once). The live server is Vercel's and has no such limit; this is the test server's.
    request_queue_size = 128
    daemon_threads = True
srv = Srv(("127.0.0.1", port), S.Handler)
# Which app the server answers "/" and /index.html with: "old" serves the old app (index.html, app.js ... still in
# the repo as the way back) as the live site did before stage 1, "new" serves this one. The one check that runs the
# REAL old app first, then this one on the same address, flips it. Test-only: it is a line on this process's stdin.
import threading
def control():
    for line in iter(sys.stdin.readline, ""):
        cmd = line.strip()
        if cmd in ("old", "new"):
            S.V2_AT_ROOT = cmd == "new"
            print(json.dumps({"served": cmd}), flush=True)
threading.Thread(target=control, daemon=True).start()
print(json.dumps({"ready": True, "port": srv.server_address[1], "pins": pins, "pushed": res.get("applied"), "refused": res.get("refused"),
                  "jobcards": stored, "near": near, "crew": crew,
                  # The server's own write rules, for the check that the app's copy of them has not drifted.
                  "writeRoles": {k: sorted(v) for k, v in S.WRITE_ROLES.items()}, "ingestOnly": sorted(S.SERVER_INGEST_ONLY),
                  "appendOnlyForStaff": sorted(S.APPEND_ONLY_FOR_STAFF), "managerRoles": sorted(S.MANAGER_ROLES),
                  # What the server sets aside when it asks "is this the copy I already hold?" (_same_except).
                  "meta": sorted(S._META), "replayStamped": {k: sorted(v) for k, v in S._REPLAY_STAMPED.items()}}), flush=True)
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

/* Which app the server answers "/" and /index.html with, as the deploy changes it: 'old' or 'new'. */
function serveApp(which) {
  return new Promise((resolve, reject) => {
    const want = '{"served": "' + which + '"}';
    let seen = '';
    const on = (d) => {
      seen = (seen + d).slice(-4000);
      if (seen.indexOf(want) >= 0) { clearTimeout(t); SERVER.proc.stdout.off('data', on); resolve(); }
    };
    const t = setTimeout(() => { SERVER.proc.stdout.off('data', on); reject(new Error('the server did not switch to the ' + which + ' app')); }, 5000);
    SERVER.proc.stdout.on('data', on);
    SERVER.proc.stdin.write(which + '\n');
  });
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
// Every 429 a device was answered with, by the device's tag: the server caps each person at RL_SYNC_PER_MIN.
const THROTTLED = [];
/* A device that has never been used: a new host name is new storage, a new worker, a new everything. */
async function device(tag) {
  const b = await browser();
  const name = tag + '-' + (++seq) + '-' + process.pid;
  const origin = 'http://' + name + '.localhost:' + PORT;
  const { targetId } = await b.send('Target.createTarget', { url: 'about:blank' });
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

/* REVIEW GAP 1 (STAGE-1-CHECK.md, 23 Nov 2026). Everybody but the owner, the supervisor and the crew manager may
 * sign in on the PIN this device keeps when the server cannot be reached. That sign-in has no session, so nothing
 * it saves is sent -- and since stage 1 nothing said so, and Today read "Updated just now". The server is made
 * unreachable for this device alone, by refusing its requests at the browser (the network itself stays up). */
const API = ['*/auth/*', '*/pull?*', '*/push*', '*/health*', '*/roster*'];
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
  let held = null;
  d.onPaused = (p) => { if (!held) held = p.requestId; else d.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {}); };
  await d.send('Fetch.enable', { patterns: [{ urlPattern: '*/pull?*', requestStage: 'Request' }] });
  const caught = Date.now() + 8000;
  while (!held && Date.now() < caught) await sleep(100);
  assert(held, 'no sync request was caught to hold across the sign-out, so this check would prove nothing');
  await d.eval('Boot.signOut(); true');
  await d.send('Fetch.fulfillRequest', { requestId: held, responseCode: 401,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
    body: Buffer.from('{"error":"unauthorized"}').toString('base64') });
  await sleep(500);
  await d.send('Fetch.disable');
  d.onPaused = null;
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
  await d.eval('Boot.signOut(); true');
  await serverDown(d, true);
  await signIn(d, 'store', 'u-store');                     // the server cannot be reached: the kept PIN lets them in
  await d.waitFor('/^Today/.test(document.title)', 15000, 'Today, signed in on the kept PIN');
  assert(await d.eval('Sync.info().authed === false'), 'the test meant a sign-in with no session, and got a session');
  // Saved with no session, through the app's own write path -- the call every screen's Save makes.
  const made = { id: 'vend-e2e-nosession', name: 'Vendor saved with no session', phone: '', city: 'Jaipur' };
  await d.eval('DB.put("vendors", ' + JSON.stringify(made) + ').then(function(){ return true; })');
  // The PIN is changed from another device while this one is cut off: the copy this phone keeps is now the old one.
  const pin2 = freshPin(PINS['u-store']);
  const r = await api('POST', '/auth/setpin', { userId: 'u-store', pin: pin2 }, await tokenFor('u-store'));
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
  const v1SignedIn = async (step) => {
    const end = Date.now() + 45000;
    let st = null;
    for (;;) {
      // The old app's `S` and `Sync` are script globals, not properties of window.
      st = await d.eval('JSON.stringify({ up: ' + V1_UP + ', me: !!(typeof S !== "undefined" && S.user && S.user.id === "u-owner"),'
        + ' authed: !!(typeof Sync !== "undefined" && Sync.info().authed), tried: !!window.__tried })').then(JSON.parse).catch(() => null);
      if (st && st.up && st.me && st.authed) return;
      if (st && st.up && !st.me && !st.tried) {
        await d.eval('(function(){ window.__tried = true; var u = (S.cache.users || []).find(function(x){ return x.id === "u-owner"; })'
          + ' || { id: "u-owner", name: "Owner", role: "owner" }; attemptLogin(u, ' + JSON.stringify(PINS['u-owner']) + ', function(){}); return true; })()').catch(() => {});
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
  // Exactly what the server holds: nothing unsent. Re-stamped later, and by somebody else, as the old app's copies
  // of the server's records are -- only the stamps the server sets on every write differ, and those are not content.
  const j1 = SEED.jobcards['j-e2e-1'];
  await d.eval(oldDb([Object.assign({}, j1, { updatedAt: j1.updatedAt + 60000, _by: 'u-sup', _byRole: 'supervisor' })]));
  assert(await d.eval(HAS_OLD_DB), 'the test could not make the old database');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  await d.waitFor('Promise.resolve(' + HAS_OLD_DB + ').then(function(x){ return !x; })', 25000, 'the old database to be deleted');
}, { group: 'olddb' });

/* Changed on purpose, 23 Nov 2026: it counted `unsent`, and it used the job card the next check now sends. A change the
 * server may not have that is NOT on the old app's "to send" list is not provably anybody's unsent work: the real old
 * app re-stamps records by itself without listing them (the real-old-app check, last), and on a device where an
 * earlier build of this app emptied that list, an old edit cannot be told apart from such a copy. So none of it is
 * sent, and the old database stays, with the reason written down: the clean-up counts it as `unlisted`. Work that IS
 * on the list is sent first (the next check). */
check('C1 ...and kept, with the reason written down, while it holds a change the server may not have that is not on the old app\'s list; none of it is sent', async () => {
  const d = await device('c1keep');
  await d.goto('/health');
  const j1 = Object.assign({}, SEED.jobcards['j-e2e-1'], { fault: 'changed in the old app, not on its list', updatedAt: SEED.jobcards['j-e2e-1'].updatedAt + 60000 });
  await d.eval(oldDb([j1]));
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  const note = await d.waitFor('(function(){ try { var n = JSON.parse(localStorage.getItem("v2OldAppCleanup") || "null"); return n && n.state === "kept" ? n : null; } catch (e) { return null; } })()', 25000, 'the clean-up to decide');
  assert(note.unlisted >= 1 && !!note.why, 'the clean-up kept the old database but counted ' + note.unlisted + ' change(s) off the old app\'s list, with the reason ' + JSON.stringify(note.why));
  assert(await d.eval(HAS_OLD_DB), 'the old database was deleted while it held a change the server may not have');
  const j = (await serverRecords(await tokenFor(READER)))['jobcards|j-e2e-1'];
  assert(!(j && j.data && j.data.fault === j1.fault), 'the old app\'s change that is not on its list was sent to the server');
}, { group: 'olddb' });

/* REVIEW GAP 2 (STAGE-1-CHECK.md). The old app and this one share one "to send" list but not their databases, and
 * this app drops an entry it cannot find in its own -- so work the old app saved and never sent was left in the old
 * database, unsent and unmentioned, and once /index.html is this app nobody can open the old one to send it. Four
 * records stand for what such a database holds: an EDIT the server has an older copy of, an entry the server never
 * had (both somebody's unsent work, on the old app's list: they must reach the server), a bundled-seed row written
 * with updatedAt 1 and a login record (neither is anybody's work, neither is on the list, and neither may be pushed).
 * What the REAL old app leaves behind is the check after the next. */
check('C1 work the old app saved and never sent reaches the server after the first sign-in, and only then is the old database deleted; its seed and logins are not sent', async () => {
  const d = await device('c1send');
  await d.goto('/health');
  const now = Date.now();
  const edit = Object.assign({}, SEED.jobcards['j-e2e-2'], { fault: 'changed in the old app, never sent', updatedAt: SEED.jobcards['j-e2e-2'].updatedAt + 60000 });
  const made = { id: 'vend-e2e-old', name: 'Vendor made in the old app', phone: '', city: 'Jaipur', updatedAt: now - 3600000 };
  const seed = { id: 'p-e2e-seed', name: 'Seed part from the bundle', qty: 1, updatedAt: 1 };
  const ghost = { id: 'u-e2e-ghost', name: 'Login only the old app knew', role: 'driver', updatedAt: now - 7200000 };
  await d.eval('(function(){ var put = ' + JSON.stringify({ jobcards: [edit], vendors: [made], parts: [seed], users: [ghost] }) + '; return new Promise(function(res, rej){'
    + ' var q = indexedDB.open("garage-saathi", 1);'
    + ' q.onupgradeneeded = function(){ ["jobcards", "vendors", "parts", "users", "gpsevents"].forEach(function(n){ q.result.createObjectStore(n, { keyPath: "id" }); }); };'
    + ' q.onsuccess = function(){ var db = q.result; var tx = db.transaction(Object.keys(put), "readwrite");'
    + '   Object.keys(put).forEach(function(n){ put[n].forEach(function(r){ tx.objectStore(n).put(r); }); });'
    + '   tx.oncomplete = function(){ db.close(); res(true); }; tx.onerror = function(){ rej(tx.error); }; };'
    + ' q.onerror = function(){ rej(q.error); }; }); })()');
  // As the old app left it: both entries on its "to send" list -- every save the old app makes puts one there --
  // and the seed row and the login not (the old app writes those without listing them).
  await d.eval('localStorage.setItem("outbox", JSON.stringify(["jobcards|j-e2e-2", "vendors|vend-e2e-old"])); true');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  const tok = await tokenFor(READER);
  // First, nothing this device sends gets through: the old database must outlast that, untouched.
  d.onPaused = (p) => { d.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionRefused' }).catch(() => {}); };
  await d.send('Fetch.enable', { patterns: [{ urlPattern: '*/push*', requestStage: 'Request' }] });
  await sleep(20000);
  assert(await d.eval(HAS_OLD_DB), 'the old database was deleted while its unsent work could not reach the server');
  await d.send('Fetch.disable');
  d.onPaused = null;
  const server = async () => {
    const r = await api('GET', '/pull?since=0&deviceId=e2e-check', null, tok);
    const recs = (r.json && r.json.records) || [];
    const find = (st, id) => recs.find((x) => x.store === st && x.id === id);
    const j = find('jobcards', 'j-e2e-2');
    return { edit: !!(j && j.data && j.data.fault === edit.fault), made: !!find('vendors', made.id),
             seed: !!find('parts', seed.id), ghost: !!find('users', ghost.id) };
  };
  let deletedFirst = false, both = false, gone = false;
  const end = Date.now() + 40000;
  while (Date.now() < end && !(both && gone)) {
    const srv = await server();
    both = srv.edit && srv.made;
    gone = !(await d.eval(HAS_OLD_DB));
    if (gone && !both) deletedFirst = true;
    assert(!srv.seed, 'the old app\'s bundled seed row was pushed to the server');
    assert(!srv.ghost, 'a login record only the old app knew was pushed to the server');
    await sleep(500);
  }
  assert(!deletedFirst, 'the old database was deleted before its unsent work was on the server');
  assert(both, 'the old app\'s unsent edit and new entry did not reach the server in 40 s');
  assert(gone, 'the old database was still there after its unsent work reached the server');
}, { group: 'olddb' });

/* An old database holding `put` ({ store: [records] }), the way the old app keys its stores (meta by `key`). */
function putOld(put) {
  return '(function(){ var put = ' + JSON.stringify(put) + '; return new Promise(function(res, rej){'
    + ' var q = indexedDB.open("garage-saathi", 1);'
    + ' q.onupgradeneeded = function(){ Object.keys(put).concat(["gpsevents"]).forEach(function(n){ q.result.createObjectStore(n, { keyPath: n === "meta" ? "key" : "id" }); }); };'
    + ' q.onsuccess = function(){ var db = q.result; var tx = db.transaction(Object.keys(put), "readwrite");'
    + '   Object.keys(put).forEach(function(n){ put[n].forEach(function(r){ tx.objectStore(n).put(r); }); });'
    + '   tx.oncomplete = function(){ db.close(); res(true); }; tx.onerror = function(){ rej(tx.error); }; };'
    + ' q.onerror = function(){ rej(q.error); }; }); })()';
}

/* Logins and settings are never sent from the old copy, whichever side is newer (STAGE-1-CHECK.md, "Still open 2"):
 * the server makes logins itself and holds the one settings row, this app keeps its own copies of logins stamped 1,
 * and a stale one pushed back resurrects a login or overwrites the settings. One that is on the old app's "to send"
 * list is somebody's change all the same, so it is named on Me and the old copy stays; one that is not on the list
 * is nobody's. */
check('C1 a login or a settings change in the old app is never sent, on its list or not; one on its list is named on Me and the old database stays', async () => {
  const d = await device('c1login');
  await d.goto('/health');
  const own = await tokenFor('u-owner');
  const before = await serverRecords(own);
  // Each one NEWER than the server's copy: the case where a date rule would send it.
  const newer = (k) => Math.max(Date.now() - 1000, Number((before[k] || {}).updatedAt || 0) + 1000);
  const listed = Object.assign({ role: 'store' }, (before['users|u-store'] || {}).data || {},
    { id: 'u-store', name: 'Store renamed in the old app', updatedAt: newer('users|u-store') });
  const unlisted = Object.assign({ role: 'supervisor' }, (before['users|u-sup'] || {}).data || {},
    { id: 'u-sup', name: 'Supervisor as the old app last had it', updatedAt: newer('users|u-sup') });
  const garage = Object.assign({}, (before['meta|garage'] || {}).data || {}, { key: 'garage', name: 'Garage named in the old app', updatedAt: newer('meta|garage') });
  await d.eval(putOld({ users: [listed, unlisted], meta: [garage] }));
  await d.eval('localStorage.setItem("outbox", JSON.stringify(["users|u-store", "meta|garage"])); true');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  const NOTE = 'JSON.parse(localStorage.getItem("v2OldAppCleanup") || "null")';
  let n = null;
  const end = Date.now() + 40000;
  while (Date.now() < end) { n = await d.eval(NOTE); if (n && n.state === 'kept') break; await sleep(500); }
  const after = await serverRecords(own);
  // Every sign-in stamps the person's own login record (lastLoginAt, updatedAt) -- and the checks beside this one sign
  // in as the supervisor to read the server. That is the server's own write, not the old copy's.
  const content = (x) => { if (!x || !x.data) return null; const o = Object.assign({}, x.data); delete o.lastLoginAt; delete o.updatedAt; return JSON.stringify(o); };
  ['users|u-store', 'users|u-sup', 'meta|garage'].forEach((k) => {
    assert(content(after[k]) === content(before[k]), k + ' was written to the server from the old app\'s copy: '
      + JSON.stringify(before[k] && before[k].data) + ' -> ' + JSON.stringify(after[k] && after[k].data));
  });
  const named = ((n && n.notSent) || []).map((x) => x.store + '|' + x.id).sort();
  assert(n && n.state === 'kept' && named.join() === 'meta|garage,users|u-store',
    'the clean-up note is ' + JSON.stringify(n) + ': it should keep the old copy and name the login and the settings on the old app\'s list, and only those');
  assert(await d.eval(HAS_OLD_DB), 'the old database was deleted while it held a login change that was never sent');
  await nav(d, 'me', '/^Me/');
  await d.waitFor('(function(){ var e = document.querySelector(\'[data-old-app="notsent"]\'); return !!e && /Store renamed in the old app/.test(e.textContent)'
    + ' && /Garage named in the old app/.test(e.textContent); })()', 6000, 'Me naming the login and the settings change that were not sent');
  /* The names are for the people the clean-up runs for. The note is the phone's, so the store person signing in on
   * it next must not be shown them -- and their sign-in, which the clean-up does not run for, must leave what the
   * owner's found as it was, for the next manager. */
  await d.eval('Boot.signOut(); true');
  await signIn(d, 'store', 'u-store');
  await d.waitFor('!!(Boot.S.user && Boot.S.user.role === "store")', 8000, 'the store person signed in');
  await sleep(10000);                       // past the clean-up's own delay, so it has run for the store person
  const kept = await d.eval(NOTE);
  assert(kept && Array.isArray(kept.notSent) && kept.notSent.length === 2,
    'after the store person\'s sign-in the note is ' + JSON.stringify(kept) + ': what the owner\'s sign-in found was not kept');
  await nav(d, 'me', '/^Me/');
  await sleep(1500);
  assert(!(await d.eval('!!document.querySelector(\'[data-old-app="notsent"]\')')), 'the store person\'s Me shows the names of the old app\'s records');
}, { group: 'olddb' });

/* Old-app work goes out under the person who made it. The old app's list names, for each entry, who was signed in
 * when it was saved (outboxBy), and the server stamps every record with the session that sent it (_by) -- the field
 * the stock audits read. Sent under whoever signs in first on a shared office PC, the store person's entry would read
 * as the owner's. So it waits for its maker's own sign-in on that device, and Me says whose. */
check('C1 old-app work goes out under the person who made it: it waits for their sign-in on that device, and Me says whose', async () => {
  const d = await device('c1who');
  await d.goto('/health');
  const roster = ((await api('GET', '/roster')).json || {}).users || [];
  const storeName = (roster.find((u) => u.id === 'u-store') || {}).name || '';
  assert(storeName, 'the server\'s roster has no store person');
  const made = { id: 'vend-e2e-store', name: 'Vendor the store person made in the old app', phone: '', city: 'Jaipur', updatedAt: Date.now() - 3600000 };
  await d.eval(putOld({ vendors: [made] }));
  await d.eval('localStorage.setItem("outbox", JSON.stringify(["vendors|vend-e2e-store"]));'
    + ' localStorage.setItem("outboxBy", JSON.stringify({ "vendors|vend-e2e-store": "u-store" })); true');
  await d.goto('/');
  await signIn(d, 'owner', 'u-owner');
  await d.waitFor(FILLED, 8000, 'the home figures');
  const rd = await tokenFor(READER);
  const NOTE = 'JSON.parse(localStorage.getItem("v2OldAppCleanup") || "null")';
  let n = null;
  const end = Date.now() + 40000;
  while (Date.now() < end) { n = await d.eval(NOTE); if (n && n.state === 'sending' && n.waiting > 0) break; await sleep(500); }
  await sleep(9000);                        // two more of the owner's ticks
  let srv = await serverRecords(rd);
  assert(!srv['vendors|vend-e2e-store'], 'the store person\'s entry was sent under the owner\'s sign-in, as ' + JSON.stringify(srv['vendors|vend-e2e-store'] && srv['vendors|vend-e2e-store'].data._by));
  assert(n && n.state === 'sending' && (n.waitingFor || []).indexOf(storeName) >= 0,
    'the clean-up note is ' + JSON.stringify(n) + ': it should be waiting for ' + storeName);
  assert(await d.eval(HAS_OLD_DB), 'the old database was deleted while its entry waited for the person who made it');
  await nav(d, 'me', '/^Me/');
  await d.waitFor('(function(){ var e = document.querySelector(\'[data-old-app="sending"]\'); return !!e && e.textContent.indexOf(' + JSON.stringify(storeName) + ') >= 0; })()',
    6000, 'Me saying whose sign-in sends it');
  // The store person signs in on this device: it goes, under their name.
  await d.eval('Boot.signOut(); true');
  await signIn(d, 'store', 'u-store');
  let v = null;
  const end2 = Date.now() + 30000;
  while (Date.now() < end2) { srv = await serverRecords(rd); v = srv['vendors|vend-e2e-store']; if (v) break; await sleep(500); }
  assert(v, 'the store person\'s entry did not reach the server within 30 s of their sign-in');
  assert(v.data._by === 'u-store', 'the entry reached the server under ' + v.data._by + ', not the store person who made it');
}, { group: 'olddb' });

/* The clean-up runs for the crew manager too, but the server lets that role write only some of the stores the old
 * app sent, and lets nobody but the owner and the supervisor change an entry in an append-only store. Old-app work
 * the server would refuse the person signed in must not be taken: refused inside a batch it stays queued on the
 * device for good ("not sent" on Me; on a shared PC the next person's screens sealed, audit A3), and this app's copy
 * would show an edit the server never took. The app carries its own copy of those rules, so this holds it to the
 * server's, both ways, for every manager role and every store the old app sent. */
check('C1 what a manager may send of the old app\'s work is exactly what sync_server.py lets that role write', async () => {
  const d = await device('c1rules');
  await d.goto('/');
  await d.waitFor('!!(window.Cache && Cache.OLD_APP_PUSHED && typeof Cache.oldAppMaySend === "function")', 10000, 'the app\'s rules for the old app\'s work');
  const roles = ['owner', 'supervisor', 'crewmanager'];
  const app = await d.eval('(function(){ var r = ' + JSON.stringify(roles) + ', out = {}; Cache.OLD_APP_PUSHED.forEach(function(s){'
    + ' r.forEach(function(role){ [false, true].forEach(function(edit){ out[role + "/" + s + (edit ? "/edit" : "/new")] = Cache.oldAppMaySend(role, s, edit); }); }); });'
    + ' return out; })()');
  const W = SEED.writeRoles, ingest = new Set(SEED.ingestOnly), appendOnly = new Set(SEED.appendOnlyForStaff), managers = new Set(SEED.managerRoles);
  const wrong = [];
  Object.keys(app).forEach((k) => {
    const [role, store, kind] = k.split('/');
    const writes = !ingest.has(store) && (role === 'owner' || !!(W[store] && W[store].indexOf(role) >= 0));
    const server = writes && !(kind === 'edit' && appendOnly.has(store) && !managers.has(role));
    if (app[k] !== server) wrong.push(k + ': app ' + app[k] + ', server ' + server);
  });
  assert(Object.keys(app).length >= 3 * 2 * 20, 'the app named only ' + Object.keys(app).length + ' role/store pairs, so this check proved little');
  assert(!wrong.length, 'the app and sync_server.py disagree on who may send what: ' + wrong.join('; '));
});

/* "Already on the server" is judged by content: the old app's copy of a record and this app's copy of the server's
 * differ in the fields the server stamps on every write (who wrote it, when), and those are not anybody's change.
 * The app carries its own list of them, so this holds it to the server's (_META, _REPLAY_STAMPED). */
check('C1 what the clean-up counts as the copy the server already holds is what sync_server.py counts as one', async () => {
  const d = await device('c1same');
  await d.goto('/');
  await d.waitFor('!!(window.Cache && Cache.OLD_APP_STAMPED && Cache.OLD_APP_STAMPED_BY_STORE)', 10000, 'the app\'s list of the fields the server stamps');
  const app = await d.eval('({ meta: Cache.OLD_APP_STAMPED.slice().sort(), byStore: Cache.OLD_APP_STAMPED_BY_STORE })');
  assert(JSON.stringify(app.meta) === JSON.stringify(SEED.meta), 'the app sets aside ' + app.meta.join(', ') + '; the server sets aside ' + SEED.meta.join(', '));
  const norm = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, (o[k] || []).slice().sort()]));
  assert(norm(app.byStore) === norm(SEED.replayStamped), 'per store, the app sets aside ' + norm(app.byStore) + '; the server ' + norm(SEED.replayStamped));
});

check('C1 old-app work the crew manager may not send stays untouched until the owner signs in on that device; what the crew manager may send goes at once', async () => {
  const d = await device('c1crew');
  await d.goto('/health');
  const now = Date.now();
  // A job-card edit (the crew manager may not write job cards) and a new fuel fill (they may).
  const edit = Object.assign({}, SEED.jobcards['j-e2e-3'], { fault: 'changed in the old app by somebody, never sent', updatedAt: SEED.jobcards['j-e2e-3'].updatedAt + 60000 });
  const fill = { id: 'fuel-e2e-old', busId: 'b-e2e-01', litres: 120, amount: 11400, at: now - 3600000, updatedAt: now - 3600000 };
  await d.eval('(function(){ var put = ' + JSON.stringify({ jobcards: [edit], fuel: [fill] }) + '; return new Promise(function(res, rej){'
    + ' var q = indexedDB.open("garage-saathi", 1);'
    + ' q.onupgradeneeded = function(){ Object.keys(put).forEach(function(n){ q.result.createObjectStore(n, { keyPath: "id" }); }); };'
    + ' q.onsuccess = function(){ var db = q.result; var tx = db.transaction(Object.keys(put), "readwrite");'
    + '   Object.keys(put).forEach(function(n){ put[n].forEach(function(r){ tx.objectStore(n).put(r); }); });'
    + '   tx.oncomplete = function(){ db.close(); res(true); }; tx.onerror = function(){ rej(tx.error); }; };'
    + ' q.onerror = function(){ rej(q.error); }; }); })()');
  // Both on the old app's "to send" list, as its saves put them there.
  await d.eval('localStorage.setItem("outbox", JSON.stringify(["jobcards|j-e2e-3", "fuel|fuel-e2e-old"])); true');
  await d.goto('/');
  await signIn(d, 'crewmanager', SEED.crew);
  await d.waitFor('Sync.info().authed === true && Sync.info().complete === true', 15000, 'a complete copy for the crew manager');
  const tok = await tokenFor(READER);
  const server = async () => {
    const r = await api('GET', '/pull?since=0&deviceId=e2e-check', null, tok);
    const recs = (r.json && r.json.records) || [];
    const j = recs.find((x) => x.store === 'jobcards' && x.id === 'j-e2e-3');
    return { edit: !!(j && j.data && j.data.fault === edit.fault), fill: recs.some((x) => x.store === 'fuel' && x.id === fill.id) };
  };
  const NOTE = 'JSON.parse(localStorage.getItem("v2OldAppCleanup") || "null")';
  let srv = null, n = null;
  const end = Date.now() + 40000;
  while (Date.now() < end) {
    srv = await server();
    n = await d.eval(NOTE);
    if (srv.fill && n && n.state === 'kept') break;
    await sleep(500);
  }
  assert(srv.fill, 'the fuel fill the crew manager may send did not reach the server in 40 s');
  assert(!srv.edit, 'the job-card edit reached the server under the crew manager, who may not write job cards');
  assert(await d.eval('Sync.isHeld("jobcards|j-e2e-3") === false'), 'the job-card edit the crew manager may not send was queued on this device, where the server refuses it');
  assert(await d.eval('DB.get("jobcards", "j-e2e-3").then(function(r){ return !!r && r.fault !== ' + JSON.stringify(edit.fault) + '; })'),
    'this app\'s copy of the job card took the old app\'s edit, which the server never accepted');
  assert(n && n.state === 'kept' && n.unsent === 1, 'the clean-up note is ' + JSON.stringify(n) + ', not "kept" for the one held-back record');
  assert(await d.eval(HAS_OLD_DB), 'the old database was deleted while it held work nobody had sent');
  await nav(d, 'me', '/^Me/');
  await d.waitFor('(function(){ var e = document.querySelector(\'[data-old-app="kept"]\'); return !!e && /owner or the supervisor/i.test(e.textContent); })()', 6000, 'Me saying who can send the held-back work');
  // The owner signs in on this device: now it goes, and only then is the old database deleted.
  await d.eval('Boot.signOut(); true');
  await signIn(d, 'owner', 'u-owner');
  let sent = false, gone = false, early = false;
  const end2 = Date.now() + 40000;
  while (Date.now() < end2 && !(sent && gone)) {
    sent = (await server()).edit;
    gone = !(await d.eval(HAS_OLD_DB));
    if (gone && !sent) early = true;
    await sleep(500);
  }
  assert(!early, 'the old database was deleted before the held-back edit was on the server');
  assert(sent, 'the held-back edit did not reach the server within 40 s of the owner signing in');
  assert(gone, 'the old database was still there after everything in it reached the server');
});

/* THE REAL OLD APP, THEN THIS ONE, ON ONE ADDRESS. The re-check of 23 Nov (STAGE-1-CHECK.md, "Still open 1" and
 * "Still open 2") ran the old app itself instead of a made-up old database, and the clean-up then sent 99 records
 * where 3 were anybody's work -- the old app's 89 bundled buses, which it re-stamps with the clock on its first start
 * without listing them, and a login -- and deleted an edit somebody had changed again since, with nothing said.
 * Made-up databases hold only what a test put in them, which is how 24 of 24 passed while that happened.
 *
 * So here the repo's own old app (index.html, app.js, sync.js: still in the repo as the way back) is served at
 * /index.html, as the live site served it before stage 1. The owner signs in on it and it syncs. Then the server is
 * out of reach for this PC and three entries are made the way the old app's screens make them, through its own
 * DB.put: an edit the server has not seen, an edit to a card somebody else then changes again from another device,
 * and a new vendor. Then the same address serves this app, as it will after the deploy, and the owner signs in. */
check('C1 the real old app\'s unsent work: what is on its list and newer reaches the server, an edit changed again since is named on Me and its copy kept, and nothing else of the old copy is sent', async () => {
  const own = await tokenFor('u-owner');
  const sup = await tokenFor('u-sup');
  const rd = await tokenFor(READER);
  const t0 = Date.now() - 3 * 3600000;
  const card = (id, problem) => ({ store: 'jobcards', id, updatedAt: t0,
    data: { id, busId: 'b-e2e-06', problem, status: 'open', enterAt: t0, priority: 'normal', updatedAt: t0 } });
  let r = await api('POST', '/push', { deviceId: 'e2e-real-setup', records: [card('j-e2e-r1', 'Gear box noise'), card('j-e2e-r2', 'AC not cooling')] }, own);
  assert(r.status === 200 && !((r.json && r.json.refused) || []).length, 'the test could not make its two job cards: ' + r.text.slice(0, 300));
  const d = await device('c1real');
  let cut = false;
  // The old app's worker would answer the next page load from its own cache; how that worker retires is the check
  // above's. Here the old app runs from the network, and which app the address serves is the server's switch.
  d.onPaused = (p) => {
    const u = p.request.url;
    const fail = /\/sw\.js(\?|$)/.test(u) || (cut && /\/(pull|push)(\?|$)/.test(u));
    d.send(fail ? 'Fetch.failRequest' : 'Fetch.continueRequest',
      fail ? { requestId: p.requestId, errorReason: 'ConnectionRefused' } : { requestId: p.requestId }).catch(() => {});
  };
  await d.send('Fetch.enable', { patterns: [{ urlPattern: '*/sw.js*' }, { urlPattern: '*/pull*' }, { urlPattern: '*/push*' }] });
  let oldAt = 0;
  await serveApp('old');
  try {
    await d.goto('/index.html');
    await d.waitFor('typeof bootDone !== "undefined" && bootDone === true && typeof attemptLogin === "function"', 90000, 'the old app to start');
    assert(!(await d.eval('document.documentElement.hasAttribute("data-v2")')), 'the server did not serve the old app at /index.html');
    await d.eval('(function(){ var u = (S.cache.users || []).find(function(x){ return x.id === "u-owner"; }) || { id: "u-owner", name: "Owner", role: "owner" };'
      + ' attemptLogin(u, ' + JSON.stringify(PINS['u-owner']) + ', function(){}); return true; })()');
    await d.waitFor('!!(S.user && S.user.id === "u-owner") && Sync.info().authed === true', 30000, 'the owner signed in on the old app');
    await d.waitFor('(function(){ var i = Sync.info(); return i.complete === true && i.pending === 0 && i.status === "synced"; })()', 120000, 'the old app to finish its sync');
    /* Opened again, as it is every morning. At every start the old app fills two service fields into each bus that
     * lacks them and saves it with the clock's date, before its sync is wired up, so the bus is not on its list
     * (app.js, the service-plan fill). On the first start that is its 89 bundled buses; on this one it reaches the
     * fleet's own buses, pulled from the server the first time. */
    await d.reload();
    await d.waitFor('typeof bootDone !== "undefined" && bootDone === true', 90000, 'the old app to start again');
    if (!(await d.eval('!!(S.user && S.user.id === "u-owner")'))) {
      await d.eval('(function(){ var u = (S.cache.users || []).find(function(x){ return x.id === "u-owner"; }) || { id: "u-owner", name: "Owner", role: "owner" };'
        + ' attemptLogin(u, ' + JSON.stringify(PINS['u-owner']) + ', function(){}); return true; })()');
    }
    await d.waitFor('!!(S.user && S.user.id === "u-owner") && Sync.info().authed === true', 30000, 'the owner signed in on the old app again');
    await d.waitFor('(function(){ var i = Sync.info(); return i.complete === true && i.pending === 0 && i.status === "synced"; })()', 60000, 'the old app to finish its sync again');
    const fleet = await serverRecords(rd);
    const fleetAt = {};
    Object.keys(fleet).filter((k) => k.indexOf('buses|b-e2e-') === 0).forEach((k) => { fleetAt[k.slice(6)] = fleet[k].updatedAt; });
    const restamped = await d.eval('DB.all("buses").then(function(a){ var at = ' + JSON.stringify(fleetAt) + ', o = JSON.parse(localStorage.getItem("outbox") || "[]");'
      + ' return a.filter(function(b){ return at[b.id] != null && b.updatedAt > at[b.id] && o.indexOf("buses|" + b.id) < 0; }).length; })');
    assert(restamped > 0, 'the old app re-stamped none of the fleet\'s own buses, so this check proves nothing about them');
    console.log('note: on its second start the old app re-stamped ' + restamped + ' of the fleet\'s ' + Object.keys(fleetAt).length + ' buses without listing them');
    await d.waitFor('Promise.all([DB.get("jobcards", "j-e2e-r1"), DB.get("jobcards", "j-e2e-r2")]).then(function(a){ return !!(a[0] && a[1]); })', 20000, 'the two job cards on the old app');
    // The server out of reach for this PC; three entries made through the old app's own save.
    cut = true;
    await d.eval('(async function(){'
      + ' var a = await DB.get("jobcards", "j-e2e-r1"); a.problem = "Gear box noise, and oil on the floor (old app)"; await DB.put("jobcards", a);'
      + ' var b = await DB.get("jobcards", "j-e2e-r2"); b.problem = "AC not cooling, gas refilled (old app)"; await DB.put("jobcards", b);'
      + ' await DB.put("vendors", { id: "vend-e2e-real", name: "Ganesh Tyres (old app)", phone: "", city: "Jaipur" });'
      + ' return true; })()');
    await d.waitFor('(function(){ var o = JSON.parse(localStorage.getItem("outbox") || "[]"); return ["jobcards|j-e2e-r1", "jobcards|j-e2e-r2", "vendors|vend-e2e-real"]'
      + '.every(function(k){ return o.indexOf(k) >= 0; }); })()', 10000, 'the three entries on the old app\'s "to send" list');
    oldAt = await d.eval('DB.get("jobcards", "j-e2e-r2").then(function(x){ return x.updatedAt; })');
    await d.goto('/health');                  // the old app's tab is closed
  } finally {
    await serveApp('new');
  }
  // Somebody changes j-e2e-r2 again from another device: the server's copy is now newer than the old app's edit.
  let srv = await serverRecords(rd);
  const later = Math.max(Date.now(), oldAt + 1000);
  r = await api('POST', '/push', { deviceId: 'e2e-real-sup', records: [{ store: 'jobcards', id: 'j-e2e-r2', updatedAt: later,
    data: Object.assign({}, srv['jobcards|j-e2e-r2'].data, { priority: 'high', startAt: later - 60000, updatedAt: later }) }] }, sup);
  assert(r.status === 200 && !((r.json && r.json.refused) || []).length, 'the supervisor\'s later change was refused: ' + r.text.slice(0, 300));
  const before = await serverRecords(rd);
  // This app at the same address, the server back in reach, and the owner signs in. With no cached copy of the old
  // page: pages are served "max-age=0, stale-while-revalidate=86400", so a browser that opened the old app within the
  // day runs it once more from its cache, server and all -- and the old app then sends its own list itself. That is
  // not the case this check is about; the PC whose old app never got to send is.
  d.onPaused = null;
  await d.send('Fetch.disable');
  await d.send('Network.setCacheDisabled', { cacheDisabled: true });
  await d.goto('/index.html');
  try {
    await d.waitFor(roleRow('owner'), 30000, 'this app\'s sign-in screen at /index.html');
  } catch (e) {
    const what = await d.eval('JSON.stringify({ v2: document.documentElement.hasAttribute("data-v2"), url: location.href, text: (document.body ? document.body.innerText : "").slice(0, 300) })').catch(() => '?');
    fail(e.message + '; the page: ' + what);
  }
  assert(await d.eval('document.documentElement.hasAttribute("data-v2")'), '/index.html did not serve this app after the switch');
  const STATE = '(function(){ var q = JSON.parse(localStorage.getItem("v2OldAppQueue") || "null");'
    + ' return { queue: q && q.keys, settled: q && q.settled, outbox: JSON.parse(localStorage.getItem("outbox") || "[]"),'
    + ' replicaFor: localStorage.getItem("v2ReplicaFor"), token: !!localStorage.getItem("token"), unread: (window.Cache && Cache.unread()) || null }; })()';
  const atLoad = await d.eval(STATE);
  await signIn(d, 'owner', 'u-owner');
  const atSignIn = await d.eval(STATE);
  const NOTE = 'JSON.parse(localStorage.getItem("v2OldAppCleanup") || "null")';
  let after = null, n = null;
  const why = async () => ' (note ' + JSON.stringify(n && Object.assign({}, n, { rescued: undefined })) + '; this device was answered 429 '
    + d.responses.filter((x) => x.status === 429).length + ' time(s), 401 ' + d.responses.filter((x) => x.status === 401).length
    + ' time(s); sync ' + JSON.stringify(await d.eval('(function(){ var i = Sync.info(); return { status: i.status, pending: i.pending,'
    + ' complete: i.complete, failKind: i.failKind, lastError: i.lastError, unread: Cache.unread() }; })()').catch(() => null))
    + '; at this app\'s first load ' + JSON.stringify(atLoad) + '; just after the sign-in ' + JSON.stringify(atSignIn)
    + '; replica for ' + JSON.stringify(await d.eval('localStorage.getItem("v2ReplicaFor")').catch(() => '?'))
    + '; console ' + JSON.stringify(d.console.filter((x) => /\[v2\]|cache:|rebuil/.test(x)).slice(-6)) + ')';
  try { await d.waitFor(FILLED, 20000, 'the home figures'); } catch (e) { fail(e.message + await why()); }
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    after = await serverRecords(rd);
    n = await d.eval(NOTE);
    const e1 = after['jobcards|j-e2e-r1'];
    if (after['vendors|vend-e2e-real'] && e1 && /oil on the floor/.test(e1.data.problem) && n && n.state === 'kept') break;
    await sleep(2000);
  }
  // What the server took from this PC once this app ran: the two entries on the old app's list that the server had
  // not seen, and nothing else. (The old app's own usage counter for the day may be on its list too.)
  // A sign-in stamps the person's own login record (lastLoginAt): that is the server's own write, not the old copy's.
  const content = (k, x) => {
    if (!x || !x.data) return null;
    const o = Object.assign({}, x.data);
    if (k.indexOf('users|') === 0) { delete o.lastLoginAt; delete o.updatedAt; }
    return JSON.stringify(o);
  };
  const changed = Object.keys(after).filter((k) => content(k, after[k]) !== content(k, before[k])).sort();
  const other = changed.filter((k) => k !== 'jobcards|j-e2e-r1' && k !== 'vendors|vend-e2e-real' && k.indexOf('usage|') !== 0);
  const fieldsOf = (k) => {
    const a = (before[k] && before[k].data) || {}, b = (after[k] && after[k].data) || {};
    return Object.keys(Object.assign({}, a, b)).filter((f) => JSON.stringify(a[f]) !== JSON.stringify(b[f]))
      .map((f) => f + ': ' + JSON.stringify(a[f]) + ' -> ' + JSON.stringify(b[f])).join('; ');
  };
  assert(!other.length, 'the server took ' + other.length + ' record(s) from the old copy that nobody entered: ' + other.slice(0, 8).join(', ')
    + ' (first: ' + fieldsOf(other[0] || '') + ')');
  const busesBefore = Object.keys(before).filter((k) => k.indexOf('buses|') === 0).length;
  const busesAfter = Object.keys(after).filter((k) => k.indexOf('buses|') === 0).length;
  assert(busesAfter === busesBefore, 'the server\'s fleet went from ' + busesBefore + ' buses to ' + busesAfter);
  assert(changed.indexOf('vendors|vend-e2e-real') >= 0, 'the new vendor made in the old app did not reach the server in 90 s' + await why());
  assert(changed.indexOf('jobcards|j-e2e-r1') >= 0 && /oil on the floor/.test(after['jobcards|j-e2e-r1'].data.problem),
    'the old app\'s edit the server had not seen did not reach it in 90 s');
  const r2 = after['jobcards|j-e2e-r2'].data;
  assert(r2.priority === 'high' && !/gas refilled/.test(r2.problem), 'the later change to j-e2e-r2 was overwritten by the old app\'s older edit');
  // The older edit is not on the server, so it must be named, and the only copy of it kept.
  const named = ((n && n.notSent) || []).map((x) => x.store + '|' + x.id);
  assert(n && n.state === 'kept' && named.indexOf('jobcards|j-e2e-r2') >= 0,
    'the clean-up note is ' + JSON.stringify(n && Object.assign({}, n, { rescued: undefined })) + ': it should keep the old copy and name j-e2e-r2');
  assert(await d.eval(HAS_OLD_DB), 'the old database was deleted while it held an edit that never reached the server');
  await nav(d, 'me', '/^Me/');
  await d.waitFor('(function(){ var e = document.querySelector(\'[data-old-app="notsent"]\'); return !!e && /gas refilled/.test(e.textContent); })()', 6000,
    'Me naming the job card whose old-app edit was not sent');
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
