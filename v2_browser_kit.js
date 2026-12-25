/* Garage Saathi v2 -- the kit the round-5 real-browser checks share: the REAL server (sync_server.py from the tree, on a
 * temp database, with a fleet pushed through its own push()), a REAL Chrome over the DevTools protocol, and input as a
 * person makes it. Not a check itself (no `test_` prefix, so scripts/run-tests.py does not run it).
 *
 * Taken from test_v2_daily_work_browser.js (round 3), whose helpers it repeats (that file now uses this kit: one go(),
 * one press), with what round 5 adds:
 *   t.back(gaps)   the browser's own Back: chrome.tabs.goBack(), the Back button's call, pressed from a test
 *                  extension's page (round 5 returned; DevTools' history jump, used before, skips nothing and so could
 *                  not see the audit's items 1 to 3). `gaps` presses it again that many ms later.
 *   t.at()         waits for its target to be drawn (8 s unless said) and writes the wait down; go() presses again
 *                  when a press moved nothing. Both are counted at the end of the run (the audit's item 5).
 *   t.wheel(dy)    a mouse-wheel turn over the page (a person scrolling)
 *   t.throttle(n)  the CPU slowed n times (Emulation.setCPUThrottlingRate), for an office PC
 *   typeTogether() one key at a time into several tabs, so ten letters one every 2 s in each box take 20 s in all
 *
 * EVERY TOUCH IS REAL INPUT: Input.dispatchMouseEvent and Input.dispatchKeyEvent, a select chosen by typing its first
 * letters, each photo through the page's own file chooser. The page is only READ from script.
 *
 * No PIN is written anywhere: the accounts a check signs in are given random PINs when the server first starts, read
 * from a file in the temp folder when they are typed, and never printed. The server listens on the port the suite gives
 * it (<PREFIX>_PORT; never 8766, never 8800-8919) or one the system picks. */
'use strict';
const { spawn, execFileSync } = require('child_process');
const GUARD = require('./v2_proc_guard.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fail(msg) { throw new Error(msg); }
function assert(cond, msg) { if (!cond) fail(msg); }
function unmeasurable(why) { const e = new Error(why); e.unmeasurable = true; return e; }

/* o: { prefix: 'V2FIND', tag: 'find', root, pinUsers: [...demo ids], fixture: python lines (see TEMPLATE) }
 * For a hand run on a fleet that already exists (the audit's): o.db, a database file to start from (copied, never
 * written), and o.pin(uid), where each sign-in's PIN is read when it is typed (never printed). */
/* After a failed check, before the next: Escape, at most twice, on each tab while a modal dialog is open there, and on
 * no other tab (round 6b, FAIL 5: see main() below). Outside kit() so that test_v2_kit_recover.js can hold it. */
async function recoverTabs(list) {
  for (const t of list) {
    for (let i = 0; i < 2; i++) {
      if (!(await t.eval('!!document.querySelector("dialog:modal")').catch(() => false))) break;
      await t.esc().catch(() => {});
    }
  }
}

/* Round 6b, the audit's list of 29 Nov (points 2 and 8): what a page records for a wait that runs out, and the question
 * that reads it back -- at module level, so that a check with a browser of its own (test_v2_one_build_browser.js) puts
 * the same recorder on its pages and prints the same report. The kit itself uses both as before. */
const RECORDER = '(function(){ if (window.__dw) return; window.__dw = { toasts: [], asks: [] }; var seen = new WeakSet();'
  + ' var look = function(){ var t = document.querySelectorAll("dialog.ov-toast"); for (var i = 0; i < t.length; i++) { if (seen.has(t[i])) continue;'
  + ' var x = (t[i].querySelector(".ov-toast-text") || t[i]).textContent || ""; if (!x.trim()) continue; seen.add(t[i]); window.__dw.toasts.push(x.replace(/\\s+/g, " ").trim()); }'
  + ' var c = document.querySelectorAll("dialog.ov-confirm"); for (var j = 0; j < c.length; j++) { if (seen.has(c[j])) continue; seen.add(c[j]); window.__dw.asks.push((c[j].textContent || "").replace(/\\s+/g, " ").trim().slice(0, 160)); } };'
  + ' var start = function(){ new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] }); };'
  + ' if (document.documentElement) start(); else document.addEventListener("DOMContentLoaded", start);'
  /* Round 6b (the audit's list of 29 Nov, point 2): what a timed-out wait reports about the page. Which load of
   * the page this is (a reload makes a new one); the page's long tasks (a busy page answers late, and that is not
   * the same failure as a page that answered with the wrong thing); and each time a part of the screen was drawn
   * again, with the route then. Read only by a wait that failed (t.state). */
  + ' window.__dw.load = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); window.__dw.long = []; window.__dw.draws = [];'
  + ' window.__dw.longIn = function (l) { l.forEach(function (e) { window.__dw.long.push([Math.round(performance.timeOrigin + e.startTime), Math.round(e.duration)]); if (window.__dw.long.length > 60) window.__dw.long.shift(); }); };'
  + ' try { window.__dw.lo = new PerformanceObserver(function (l) { window.__dw.longIn(l.getEntries()); }); window.__dw.lo.observe({ type: "longtask", buffered: true }); } catch (e) {}'
  + ' var drawn = function (ms) { var app = document.getElementById("app"); if (!app) return; for (var i = 0; i < ms.length; i++) { var m = ms[i], t = m.target;'
  + '   if (m.type !== "childList" || !m.addedNodes.length || !t || t.nodeType !== 1 || !(t === app || app.contains(t))) continue;'
  + '   var name = t === app ? "#app" : t.nodeName.toLowerCase() + (typeof t.className === "string" && t.className ? "." + t.className.split(/\\s+/)[0] : "");'
  + '   var data = ""; for (var k = 0; t.attributes && k < t.attributes.length; k++) if (/^data-/.test(t.attributes[k].name)) { data = "[" + t.attributes[k].name + "]"; break; }'
  + '   if (t !== app && !data && t.parentNode !== app) continue;'
  + '   var r = window.Router && Router.current ? Router.current() : null;'
  + '   window.__dw.draws.push([Date.now(), name + data, r ? r.id : null]); if (window.__dw.draws.length > 40) window.__dw.draws.shift(); } };'
  + ' var start2 = function () { new MutationObserver(drawn).observe(document.documentElement, { childList: true, subtree: true }); };'
  + ' if (document.documentElement) start2(); else document.addEventListener("DOMContentLoaded", start2);'
  /* Where the cursor went (a field let go of is when a waiting redraw lands), and the page's own moves: Back or a
   * hash, and the page being left. Each with the time and the route then. */
  + ' window.__dw.moves = []; var moved = function (what) { var r = window.Router && Router.current ? Router.current() : null;'
  + '   window.__dw.moves.push([Date.now(), what, r ? r.id : null]); if (window.__dw.moves.length > 40) window.__dw.moves.shift(); };'
  + ' var named = function (e) { return !e || !e.tagName ? String(e && e.nodeName || e) : e.tagName.toLowerCase() + (typeof e.className === "string" && e.className ? "." + e.className.split(/\\s+/)[0] : ""); };'
  + ' document.addEventListener("focusin", function (e) { moved("focus " + named(e.target)); }, true);'
  + ' document.addEventListener("focusout", function (e) { moved("let go " + named(e.target)); }, true);'
  + ' window.addEventListener("popstate", function () { moved("popstate " + location.pathname + location.hash); });'
  + ' window.addEventListener("hashchange", function () { moved("hash " + location.hash); });'
  + ' window.addEventListener("pagehide", function () { moved("pagehide"); }); })();';

function stateExpr(since) {
  return '(function(){ var r = window.Router && Router.current ? Router.current() : null; var app = document.getElementById("app") || document.body; var dw = window.__dw || {};'
  + ' var ae = document.activeElement, rows = {}; try { if (dw.lo && dw.longIn) dw.longIn(dw.lo.takeRecords()); } catch (e) {}'
  + ' ["[data-review]", "[data-person]", "[data-card]", "[data-pass]", ".v2row", ".skeleton"].forEach(function (s) { rows[s] = app && app.querySelectorAll ? app.querySelectorAll(s).length : 0; });'
  + ' return JSON.stringify({ href: location.href, load: dw.load || null, user: window.S && S.user ? S.user.id + " (" + S.user.role + ")" : null,'
  + '   route: r ? { id: r.id, params: r.params || null } : null, screen: String((app && app.innerText) || "").replace(/\\s+/g, " ").trim().slice(0, 200), rows: rows,'
  + '   dialogs: Array.prototype.map.call(document.querySelectorAll("dialog[open]"), function (d) { return String(d.className || ""); }),'
  + '   focus: ae && ae !== document.body ? ae.tagName.toLowerCase() + (ae.className ? "." + String(ae.className).split(" ")[0] : "") + (ae.getAttribute && ae.getAttribute("type") ? "[type=" + ae.getAttribute("type") + "]" : "")'
  + '     + (ae.value === undefined ? "" : ae.type === "search" ? " holding " + JSON.stringify(String(ae.value)) : " holding " + String(ae.value).length + " characters") : "body",'
  + '   visible: document.visibilityState, hasFocus: document.hasFocus(),'
  + '   sync: (function () { try { var i = window.Sync && Sync.info ? Sync.info() : null; return i ? String(i.status) + (i.authed ? "" : ", no session") : null; } catch (e) { return null; } })(),'
  + '   sheet: (function () { var d = document.querySelector("dialog.ov-sheet[open], dialog.ov-confirm[open]"); return d ? String(d.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 200) : null; })(),'
  + '   longTasks: (dw.long || []).filter(function (x) { return x[0] + x[1] >= ' + since + '; }).map(function (x) { return [x[0] - ' + since + ', x[1]]; }),'
  + '   draws: (dw.draws || []).filter(function (x) { return x[0] >= ' + (since - 2000) + '; }).map(function (x) { return [x[0] - ' + since + ', x[1], x[2]]; }),'
  + '   moves: (dw.moves || []).filter(function (x) { return x[0] >= ' + (since - 2000) + '; }).map(function (x) { return [x[0] - ' + since + ', x[1], x[2]]; }) }); })()';
}

module.exports = function kit(o) {
  const PREFIX = o.prefix;
  const ROOT = path.resolve(process.env[PREFIX + '_ROOT'] || o.root);
  const ONLY = process.env[PREFIX + '_ONLY'] || '';
  const KEEPGOING = !!process.env[PREFIX + '_KEEPGOING'];
  let PORT = Number(process.env[PREFIX + '_PORT'] || 0);
  const PY = process.env.PYTHON || (fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3');
  const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2' + o.tag + '-'));
  const DBFILE = path.join(DATA, 'sync.db');
  const PINFILE = path.join(DATA, 'pins.json');
  let SERVER = null;

  /* THE FIXTURE runs inside the server's own process, after bootstrap() and before the port opens. It has:
   *   rec(store, id, data, at=None)   a record to push (updatedAt = at or now)
   *   make_user(key, name, role)      a login the demo set does not have (crew manager, office); its id is in IDS[key]
   *   now                              ms
   * and sets nothing else. Every record goes through S.push as the owner, exactly as a device would send it. */
  const TEMPLATE = `
import json, os, secrets, sys, time
root, port, pinfile = sys.argv[1], int(sys.argv[2]), sys.argv[3]
# NEVER OUTLIVES ITS CHECK (round 6b, the audit's list of 29 Nov, point 6): a check killed at the suite's time limit
# left this server alive with no parent, holding its fixed port, and every later run's server was then refused
# ("Address already in use"). When the node process that started it is gone, so is the server, within a second.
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
IDS = {}
def make_user(key, name, role):
    u = S.create_user(name, role, new_pin("u-new", role))
    IDS[key] = u["id"]
    return u["id"]
now = int(time.time() * 1000)
recs = []
def rec(store, rid, data, at=None):
    d = dict(data); d["id"] = rid; d["updatedAt"] = at or now
    recs.append({"store": store, "id": rid, "data": d, "updatedAt": at or now})
${o.fixture}
pins = {}
for uid in ${JSON.stringify(o.pinUsers || [])} + list(IDS.values()):
    r = row(uid)
    p = new_pin(uid, r[2])
    S.set_pin(uid, p)
    pins[uid] = p
json.dump({"pins": pins, "ids": IDS}, open(pinfile, "w"))
owner = row("u-owner")
actor = {"id": owner[0], "name": owner[1], "role": owner[2]}
res = S.push(recs, actor) if recs else {"applied": 0, "refused": []}
${o.after || ''}
class H(S.Handler):
    def log_message(self, *a):
        pass
class Srv(ThreadingHTTPServer):
    request_queue_size = 128
    daemon_threads = True
srv = Srv(("127.0.0.1", port), H)
print(json.dumps({"ready": True, "port": srv.server_address[1], "pushed": res.get("applied"), "refused": res.get("refused")}), flush=True)
srv.serve_forever()
`;

  /* A FIXED PORT ALREADY HELD SAYS SO IN ONE LINE (round 6b, the audit's list of 29 Nov, point 6), naming what holds
   * it: before, the server's own traceback ended "Address already in use" and said nothing of whose. */
  function heldBy(port) {
    if (!(port > 0)) return null;
    let pid = '';
    try { pid = execFileSync('lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-t'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim().split('\n')[0]; }
    catch (e) { return null; }                  // lsof finds nothing listening (or is not there): the port is free
    if (!/^\d+$/.test(pid)) return null;
    const ask = (args) => { try { return execFileSync('ps', args, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return ''; } };
    let cwd = '';
    try { cwd = (execFileSync('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split('\n').find((l) => l[0] === 'n') || '').slice(1); }
    catch (e) { cwd = ''; }
    const ppid = ask(['-o', 'ppid=', '-p', pid]);
    return 'port ' + port + ' is already held by pid ' + pid + ' (' + path.basename(ask(['-o', 'comm=', '-p', pid]) || '?') + ', started '
      + (ask(['-o', 'lstart=', '-p', pid]) || '?') + (cwd ? ', its folder ' + cwd : '') + (ppid === '1' ? ', with no parent: left by a run that was cut off' : '') + ')';
  }

  function startServer() {
    const held = heldBy(PORT);
    if (held) return Promise.reject(new Error(held));
    if (o.db) fs.copyFileSync(o.db, DBFILE);
    const env = Object.assign({}, process.env, { DB_PATH: DBFILE, UPLOADS_DIR: path.join(DATA, 'uploads'), ENABLE_DEMO_SEED: '1',
      VERCEL_GIT_COMMIT_SHA: (o.tag + Math.random().toString(16).slice(2) + '0000000000000000000000000000000000000000').slice(0, 40) });
    ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC', 'ALLOWED_ORIGIN',
     'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY'].forEach((k) => { delete env[k]; });
    Object.assign(env, o.env || {});              // e.g. MAX_UPLOAD_MB as the live site has it
    const proc = spawn(PY, ['-c', TEMPLATE, ROOT, String(PORT), PINFILE], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    return new Promise((resolve, reject) => {
      let out = '', err = '';
      const timer = setTimeout(() => reject(new Error('the server did not start in 90 s: ' + err.slice(-800))), 90000);
      proc.stdout.on('data', (d) => {
        out += d;
        // Whole lines only: a long line (a fixture's refusals) arrives in more than one piece.
        const ready = out.split('\n').slice(0, -1).find((l) => l.indexOf('{"ready"') === 0);
        if (ready && !SERVER) {
          clearTimeout(timer);
          const info = JSON.parse(ready);
          PORT = Number(info.port);
          SERVER = { proc, info };
          resolve(SERVER);
        }
      });
      proc.stderr.on('data', (d) => { err = (err + d).slice(-20000); });
      proc.on('exit', (code) => { clearTimeout(timer); if (!SERVER) reject(new Error('the server exited (' + code + '): ' + err.slice(-800))); });
    });
  }
  async function stopServer() {
    if (!SERVER) return;
    const s = SERVER; SERVER = null;
    const gone = new Promise((r) => s.proc.once('exit', r));
    s.proc.kill();
    await gone;
  }
  const pinFile = () => JSON.parse(fs.readFileSync(PINFILE, 'utf8'));
  /* The PIN of a test account, read when it is typed and never printed. */
  const pinOf = (uid) => (o.pin ? o.pin(uid) : pinFile().pins[uid]);
  // The id of a login the fixture made (crew manager, office).
  const idOf = (key) => pinFile().ids[key];

  /* Read-only look at the server's database: what reached the server, record by record. */
  function sql(q, args) {
    const out = execFileSync(PY, ['-I', '-c', 'import sqlite3, json, sys\nc = sqlite3.connect("file:%s?mode=ro" % sys.argv[1], uri=True)\n'
      + 'print(json.dumps([list(r) for r in c.execute(sys.argv[2], json.loads(sys.argv[3]))]))', DBFILE, q, JSON.stringify(args || [])],
      { maxBuffer: 64 * 1024 * 1024 });
    return JSON.parse(out.toString());
  }
  const srvRec = (store, id) => { const r = sql('SELECT data FROM records WHERE store=? AND id=?', [store, id])[0]; return r ? JSON.parse(r[0]) : null; };
  const srvRows = (store) => sql('SELECT data FROM records WHERE store=?', [store]).map((r) => JSON.parse(r[0]));
  async function srvWait(what, fn, ms) {
    const end = Date.now() + (ms || 40000);
    let last;
    for (;;) {
      last = fn();
      if (last) return last;
      if (Date.now() > end) fail('waited ' + (ms || 40000) + ' ms for the server to hold ' + what);
      await sleep(500);
    }
  }

  /* ---------- Chrome over the DevTools protocol (node's built-in WebSocket) ---------- */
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
  /* THE BACK PRESSER (round 5 returned): a three-file extension written to the run's folder, loaded over the second,
   * pipe connection (Extensions.loadUnpacked is offered on the pipe alone), whose own page calls chrome.tabs.goBack():
   * the call the Back button and a phone's Back key make. It SKIPS entries a page added with no touch, which DevTools'
   * history jump (Page.navigateToHistoryEntry, this kit's Back before) and history.back() do not -- the audit's
   * realback-probe.js, the way its drivers/drv.js presses it. `debugger` is asked for only to find which of the
   * browser's tabs a DevTools target is (chrome.debugger.getTargets()); nothing is attached through it. */
  function backPresser() {
    const ext = path.join(DATA, 'back-presser');
    fs.mkdirSync(ext, { recursive: true });
    fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'test: the browser\'s own Back', version: '1',
      permissions: ['tabs', 'debugger'], background: { service_worker: 'sw.js' } }));
    fs.writeFileSync(path.join(ext, 'sw.js'), '// nothing: page.html calls chrome.tabs\n');
    fs.writeFileSync(path.join(ext, 'page.html'), '<!doctype html><meta charset="utf-8"><title>the Back presser</title>');
    return ext;
  }
  /* --blink-settings ... PointerType=4 (fine) / HoverType=2 (hover): headless Chrome on Linux reports no pointer at all
   * ("(pointer: none)"), so boot.js drew an office PC at 1366 as a phone (data-density "yard") and every desk check
   * failed on GitHub's runner and in a Linux container, while macOS's headless Chrome reports a mouse. The office's PCs
   * have one; this is the setting Playwright gives its own Chrome. */
  async function launchChrome() {
    const exe = chromePath();
    if (!exe) throw new Error('no Chrome found (set CHROME_BIN)');
    if (typeof WebSocket !== 'function') throw new Error('this node has no built-in WebSocket (needs node 22+)');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-v2' + o.tag + '-chrome-'));
    const proc = spawn(exe, ['--headless=new', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4', '--remote-debugging-port=0', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
      '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-gpu',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
      '--window-size=' + (o.window || '1366,900'), '--lang=en-IN', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
      // Chrome on Linux takes its language from the environment, not --lang: without this a date box reads mm-dd-yyyy
      // and a date typed day first, as at the office, is saved as another day.
      env: Object.assign({}, process.env, { LANGUAGE: 'en_IN', LANG: 'en_IN.UTF-8' }) });
    /* ...NOR DOES ITS CHROME (round 6b, the audit's list of 29 Nov, point 6: "however that check ends"): started with the
     * debugging pipe, it ends when the pipe closes, which is when this process ends however it ends -- measured, killed
     * outright, gone within 5 s (test_v2_proc_guard_browser.js). The Chromes left running after round 8's suite run was
     * cut off were started without the pipe, by three files of their own (v2_proc_guard.js names them). */
    // The pipe (fds 3 and 4, NUL-delimited JSON): used for one question, loading the Back presser.
    const pipeOut = proc.stdio[3], pipeIn = proc.stdio[4];
    let pbuf = Buffer.alloc(0), pid = 0;
    const pwait = new Map();
    pipeIn.on('data', (c) => {
      pbuf = Buffer.concat([pbuf, c]);
      let i;
      while ((i = pbuf.indexOf(0)) >= 0) {
        let m = null; try { m = JSON.parse(pbuf.slice(0, i).toString()); } catch (e) { m = null; }
        pbuf = pbuf.slice(i + 1);
        if (m && m.id && pwait.has(m.id)) { const w = pwait.get(m.id); pwait.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); }
      }
    });
    pipeIn.on('error', () => {}); pipeOut.on('error', () => {});
    const pipeSend = (method, params) => new Promise((res, rej) => { const i = ++pid; pwait.set(i, { res, rej }); pipeOut.write(JSON.stringify({ id: i, method, params: params || {} }) + '\0'); });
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
    b.ext = null;
    try {
      const ext = await Promise.race([pipeSend('Extensions.loadUnpacked', { path: backPresser() }), sleep(15000).then(() => { throw new Error('no answer in 15 s'); })]);
      const { targetId } = await b.send('Target.createTarget', { url: 'chrome-extension://' + ext.id + '/page.html' });
      const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
      await b.send('Runtime.enable', {}, sessionId);
      b.ext = async (expr) => {
        const r = await b.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
        if (r.exceptionDetails) fail('the Back presser threw: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
        return r.result.value;
      };
      await sleep(300);
    } catch (e) { b.extWhy = String((e && e.message) || e); }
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

  /* Every note the page shows and every question it asks, recorded by the page itself from its first script on, across
   * reloads: what a person would have seen, counted. Read only. */
  let seq = 0;
  const tabs = [];
  const RETRIES = [];       // presses made again because the one before had no effect
  const WAITS = [];         // presses that waited for their target to be drawn
  /* Every tab in a window of its own, so it is the shown tab of its window. Round 7's layout sweep, which drives several
   * devices at once, asked for this first: a tab behind another in one window draws no frames, and a frame wait stalls.
   * Now it is every check's, because a tab behind another is also a page nobody can see, and since the sweep's speed
   * audit (cause #7) such a page asks the server about once a minute (v2/sync.js, THE POLL). A device a check is using
   * is one somebody is looking at, and a check that waits seconds for another device's change to arrive on it waited
   * the minute and failed while the next device's tab, opened after it, stood in front. */
  async function tabOn(origin, tag) {
    const b = await browser();
    const { targetId } = await b.send('Target.createTarget', { url: 'about:blank', newWindow: true });
    const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
    const t = { origin, tag, targetId, errors: [], chooser: null };
    t.send = (m, p) => b.send(m, p, sessionId);
    b.listeners.add((m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.exceptionThrown') t.errors.push(((m.params.exceptionDetails.exception && m.params.exceptionDetails.exception.description) || m.params.exceptionDetails.text || '').split('\n')[0]);
      else if (m.method === 'Page.fileChooserOpened') t.chooser = m.params;
      else if (m.method === 'Page.javascriptDialogOpening') b.send('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => {});
      // t.dropUploads: an upload is reset on the way, as a weak signal does; every other request is let through.
      else if (m.method === 'Fetch.requestPaused') {
        const url = String(m.params.request && m.params.request.url || '');
        // ...and t.signal(false): the server's sync answers refused, as when the signal goes (round 6b, point 7).
        const drop = (t.dropping && /\/upload(\?|$)/.test(url)) || (t.cut && /\/(pull|push)(\?|$)/.test(url));
        b.send(drop ? 'Fetch.failRequest' : 'Fetch.continueRequest', drop ? { requestId: m.params.requestId, errorReason: 'ConnectionReset' } : { requestId: m.params.requestId }, sessionId).catch(() => {});
        if (drop) t.dropped = (t.dropped || 0) + 1;
      }
    });
    await t.send('Page.enable'); await t.send('Runtime.enable'); await t.send('DOM.enable');
    await t.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
    await t.send('Page.setInterceptFileChooserDialog', { enabled: true });
    t.eval = async (expr) => {
      const r = await t.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) fail('the page threw: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
      return r.result.value;
    };
    t.waitFor = async (expr, ms, what) => {
      const t0 = Date.now(), end = t0 + ms;
      const load0 = await t.eval('window.__dw ? window.__dw.load : null').catch(() => null);
      /* How the page answered while it was asked: a page that answered "not yet" every time is not a page that could
       * not be asked (a reload under way, a page that went away), and the failure says which. */
      let asked = 0, no = 0, errs = 0, lastErr = '';
      for (;;) {
        let v; asked++;
        try { v = await t.eval(expr); if (!v) no++; } catch (e) { v = undefined; errs++; lastErr = String(e && e.message || e).slice(0, 160); }
        if (v) return v;
        if (Date.now() > end) {
          fail('[' + tag + '] waited ' + ms + ' ms for ' + (what || expr) + '\n        asked ' + asked + ' times: ' + no + ' answered no, '
            + errs + ' could not be asked' + (errs ? ' (the last: ' + lastErr + ')' : '') + await t.state(t0, load0));
        }
        await sleep(150);
      }
    };
    /* WHAT THE PAGE SHOWED when a wait ran out (round 6b, the audit's list of 29 Nov, point 2): a file that fails once
     * in fourteen has to explain itself the one time it does. The address and whether it is the same load as when the
     * wait began; who is signed in; the route; the first 200 characters on the screen; the rows of the lists the
     * checks count; the open dialogs and what has the focus; whether the page is visible and focused; how long the page
     * took to answer this question (a page that does not answer within 5 s is said to be busy, not wrong); its long
     * tasks since the wait began; and each time a part of the screen was drawn again since 2 s before it. Read only. */
    t.state = async (since, load0) => {
      const asked = Date.now();
      const q = stateExpr(since);
      let got = null;
      try { got = await Promise.race([t.eval(q), sleep(5000).then(() => '__busy__')]); } catch (e) { got = null; }
      const took = Date.now() - asked;
      if (got === '__busy__') return '\n        the page was asked what it showed and did not answer within ' + took + ' ms: it was busy';
      if (!got) return '\n        the page could not be asked what it showed (' + took + ' ms)';
      const o = JSON.parse(got);
      o.sameLoad = load0 == null ? 'unknown (no mark when the wait began)' : o.load === load0;
      o.answeredIn = took + ' ms';
      return '\n        what the page showed: ' + JSON.stringify(o);
    };
    t.goto = async (p) => {
      await t.send('Page.navigate', { url: origin + p });
      await t.waitFor('document.readyState === "complete" && location.href.indexOf(' + JSON.stringify(origin) + ') === 0', 30000, 'the page at ' + p);
    };
    t.reload = async () => {
      await t.send('Page.reload', { ignoreCache: false });
      await sleep(500);
      await t.waitFor('document.readyState === "complete" && !!window.__dw', 30000, 'the page after a reload');
    };
    /* THE BROWSER'S OWN BACK: chrome.tabs.goBack() on this tab, from the Back presser's page -- the Back button's call,
     * which skips the entries a page added with no touch. `gaps` (ms) presses it again that long after the one
     * before, without waiting for the first to land: [0] is two Backs at once. Returns what the browser answered
     * ("went back", or its refusal when there is nothing behind that it would go to), one per press. */
    t.history = () => t.send('Page.getNavigationHistory');
    // `quick` (round 7's layout sweep, which waits for the route itself): no 700 ms pause after the press.
    t.back = async (gaps, quick) => {
      const b = await browser();
      if (!b.ext) fail('[' + tag + '] no Back presser in this Chrome (' + (b.extWhy || 'not loaded') + '): a Back check without the browser\'s own Back proves nothing');
      if (t.tabId == null) {
        t.tabId = await b.ext('(async function(){ var ts = await chrome.debugger.getTargets(); var x = ts.filter(function(e){ return e.id === ' + JSON.stringify(targetId) + '; })[0];'
          + ' return x && x.tabId != null ? x.tabId : null; })()');
        if (t.tabId == null) fail('[' + tag + '] the Back presser cannot find this tab among the browser\'s');
      }
      /* Each press is sent and not waited for, so the next can come while it lands; the gaps are timed here, not in
       * the extension's page, whose timers Chrome slows (measured: a 50 ms timer there fired after 850 ms). */
      const fire = (ns) => b.ext('(function(){ ' + ns.map((n) => 'chrome.tabs.goBack(' + t.tabId + ').then(function(){ window.__said.push("' + n + ': went back"); },'
        + ' function(e){ window.__said.push("' + n + ': refused: " + e.message); });').join(' ') + ' return true; })()');
      await b.ext('window.__said = []; true');
      const groups = [[1]];
      (gaps || []).forEach((g, i) => { if (g > 0) groups.push([i + 2]); else groups[groups.length - 1].push(i + 2); });
      for (let i = 0; i < groups.length; i++) {
        if (i) await sleep(gaps[groups[i][0] - 2]);
        await fire(groups[i]);
      }
      if (quick) return ['(not waited for)'];
      await sleep(700);
      const said = await b.ext('window.__said.slice().sort()');
      return said.length ? said : ['(no answer yet)'];
    };
    /* The middle of an element, after scrolling it into view: `expr` is a JS expression giving the element. A target
     * not drawn yet is waited for, `ms` at most (8 s unless said), and the wait is written down; after that the press
     * fails saying what it waited for. (The audit's item 5: after a reload the router said "jobs" before Jobs was on
     * screen, and a press that looked once failed at once.) */
    t.at = async (expr, what, ms) => {
      const limit = ms || 8000, t0 = Date.now();
      for (;;) {
        const at = await t.eval('(function(){ var e = (' + expr + '); if (!e) return null; e.scrollIntoView({ block: "center", behavior: "instant" });'
          + ' var r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return null; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()').catch(() => null);
        if (at) {
          const waited = Date.now() - t0;
          if (waited >= 300) WAITS.push('[' + tag + '] ' + (what || expr) + ': waited ' + (waited / 1000).toFixed(1) + ' s for it to be on screen');
          return at;
        }
        if (Date.now() - t0 > limit) fail('[' + tag + '] waited ' + limit + ' ms for something on screen to press: ' + (what || expr) + await t.state(t0, null));
        await sleep(150);
      }
    };
    t.pressAt = async (p) => {
      await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
      await t.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
      await t.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(120);
    };
    /* What a finger at the middle of the element would land on: '' for the element itself, else what is over it. */
    t.covered = (expr) => t.eval('(function(){ var e = (' + expr + '); if (!e) return "absent"; var r = e.getBoundingClientRect();'
      + ' var h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!h || h === e || e.contains(h) || (h.contains && h.contains(e) && h.tagName === "LABEL")) return "";'
      + ' return (h.tagName || "") + "." + String(h.className || "").split(" ")[0]; })()');
    /* A press as a person makes it. `opts.wait` false: press at once even if something is over it (a check that the
     * press lands is the caller's). Otherwise, as in round 3, wait for whatever sits over it to move, and say so. */
    /* AIMED WHERE IT IS WHEN IT IS PRESSED (round 7's branch, the audit's point 12 of 30 Nov). The element's middle once
     * it has stopped moving, and what a press THERE would land on ('' for the element itself): its box is read, then read
     * again two animation frames later, until two reads agree (1.5 s at most; then the last read, said in WAITS). Two
     * reads with no frame between them say nothing: a sheet stands where its slide begins until the first one is drawn.
     * Why: a sheet slides 48 px up over 250 ms as it opens (ui/components.css, .ov-sheet .ov-panel), and the hours
     * sheet's Close was aimed at as the sheet appeared and pressed up to 400 ms later under the suite's load (one run of
     * phone_photos in three): the press then landed below the button, on the sheet's own body or the dimmed page, and
     * closed nothing -- the button was drawn once and never replaced (measured: the audit folder's
     * evidence/round7/returned/aim/). The old cover check asked what was under the element's middle as it then was, not
     * under the point the press would use, so it could not see the button had moved. A person presses where the button
     * is when they press, so the check does the same; nothing is pressed twice. */
    t.aimed = (expr) => t.eval('(async function(){ var e = (' + expr + '); if (!e) return null;'
      + ' var box = function(){ var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? [r.left, r.top, r.width, r.height] : null; };'
      + ' var frames = function(){ return new Promise(function(ok){'
      + '   requestAnimationFrame(function(){ requestAnimationFrame(function(){ ok(true); }); }); setTimeout(function(){ ok(false); }, 1600); }); };'
      + ' var t0 = performance.now(), a = box(), b = null, moving = false, drawn = false;'
      + ' for (;;) { drawn = await frames(); b = box(); if (!b) return null;'
      + '   if (drawn && a && Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5 && Math.abs(a[2] - b[2]) < 0.5 && Math.abs(a[3] - b[3]) < 0.5) break;'
      + '   if (performance.now() - t0 > 1500) { moving = true; break; } a = b; }'
      + ' var x = b[0] + b[2] / 2, y = b[1] + b[3] / 2, h = document.elementFromPoint(x, y);'
      + ' var over = (!h || h === e || e.contains(h) || (h.contains && h.contains(e) && h.tagName === "LABEL")) ? "" : (h.tagName || "") + "." + String(h.className || "").split(" ")[0];'
      + ' return { x: x, y: y, over: over, moving: moving, ms: Math.round(performance.now() - t0) }; })()').catch(() => null);
    t.pressEl = async (expr, what, opts) => {
      await t.send('Page.bringToFront');
      let p = await t.at(expr, what);
      if (!opts || opts.wait !== false) {
        let a = await t.aimed(expr), waited = 0;
        while ((!a || a.over) && waited < 12000) { await sleep(250); waited += 250; await t.at(expr, what); a = await t.aimed(expr); }
        if (a && a.moving) WAITS.push('[' + tag + '] ' + (what || expr) + ': still moving after ' + (a.ms / 1000).toFixed(1) + ' s; pressed where it was last read');
        if (waited) WAITS.push('[' + tag + '] ' + (what || expr) + ': waited ' + (waited / 1000).toFixed(1) + ' s for ' + ((a && a.over) || 'something') + ' to move off it');
        if (a) p = { x: a.x, y: a.y };
      }
      await t.pressAt(p);
    };
    t.press = (sel, what, opts) => t.pressEl('document.querySelector(' + JSON.stringify(sel) + ')', what || sel, opts);
    /* A press whose effect is a sheet or a screen, pressed again (at most three times, each written down) when the
     * screen moved under the pointer between aiming and pressing. */
    t.pressFor = async (sel, okExpr, what, opts) => {
      for (let i = 1; i <= 3; i++) {
        await t.press(sel, what, opts);
        const end = Date.now() + 3000;
        while (Date.now() < end) { let ok = false; try { ok = await t.eval(okExpr); } catch (e) { ok = false; } if (ok) return i; await sleep(150); }
        RETRIES.push('[' + tag + '] ' + (what || sel) + ': press ' + i + ' had no effect');
      }
      fail('[' + tag + '] three presses on ' + (what || sel) + ' had no effect' + await t.state(Date.now() - 9500, null));
    };
    t.keyOf = (ch) => {
      const digit = /^[0-9]$/.test(ch), letter = /^[a-zA-Z]$/.test(ch);
      const code = digit ? 'Digit' + ch : letter ? 'Key' + ch.toUpperCase() : ch === ' ' ? 'Space' : ch === '-' ? 'Minus' : '';
      const vk = digit || letter ? ch.toUpperCase().charCodeAt(0) : ch === ' ' ? 32 : ch === '-' ? 189 : 0;
      return { key: ch, code, vk };
    };
    t.typeOne = async (ch) => {
      const k = t.keyOf(ch);
      await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k.key, code: k.code, text: ch, unmodifiedText: ch, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
      await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
    };
    /* Typed keys into whatever has the cursor. `gap` is the pause between two keys. */
    t.type = async (text, gap) => { for (const ch of String(text)) { await t.typeOne(ch); await sleep(gap == null ? 30 : gap); } };
    t.key = async (key, code, vk, mods) => {
      await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods || 0 });
      await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods || 0 });
      await sleep(80);
    };
    t.esc = () => t.key('Escape', 'Escape', 27);
    t.tab = () => t.key('Tab', 'Tab', 9);
    // Enter with its character: Chrome presses a focused button on the keypress that the text makes.
    t.enter = async () => {
      await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r', unmodifiedText: '\r', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
      await sleep(80);
    };
    t.down = () => t.key('ArrowDown', 'ArrowDown', 40);
    t.fill = async (expr, text, what) => { await t.pressEl(expr, what); await t.type(text); };
    /* A select, chosen as at an office PC: its label pressed, then the first letters of the option typed. */
    t.choose = async (selectExpr, letters, what) => {
      await t.pressEl('(function(){ var s = (' + selectExpr + '); var l = s && s.closest("label"); return l ? (l.querySelector(".num-l") || l) : s; })()', what);
      let focused = await t.eval('document.activeElement === (' + selectExpr + ')');
      /* On Linux Chrome a press on a <select> itself opens its pop-up list, and letters typed then go to the list and
       * never choose, even after the label's press (macOS focuses it closed, as an office PC's label press does). Off a
       * Mac the select is focused again as Tab would, closed, so the letters choose as they do at the office. */
      if (process.platform !== 'darwin') { await t.eval('(function(s){ s.blur(); s.focus(); })(' + selectExpr + ')'); focused = await t.eval('document.activeElement === (' + selectExpr + ')'); }
      if (!focused) await t.pressEl(selectExpr, what);
      await t.type(letters, 60);
      await sleep(150);
    };
    t.photo = async (labelExpr, file, what) => {
      t.chooser = null;
      await t.pressEl(labelExpr, what);
      const end = Date.now() + 8000;
      while (!t.chooser && Date.now() < end) await sleep(100);
      if (!t.chooser) fail('[' + tag + '] pressing ' + what + ' opened no file chooser');
      await t.send('DOM.setFileInputFiles', { files: [file], backendNodeId: t.chooser.backendNodeId });
      t.chooser = null;
    };
    /* No signal, and signal again: the browser's own offline (navigator.onLine false, every request failing). */
    t.offline = async (on) => {
      await t.send('Network.enable').catch(() => {});
      await t.send('Network.emulateNetworkConditions', { offline: !!on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    };
    /* A turn of the mouse wheel over the middle of the page: a person scrolling. */
    t.wheel = async (dy) => {
      const vp = await t.eval('({ w: innerWidth, h: innerHeight })');
      await t.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: vp.w / 2, y: vp.h / 2, deltaX: 0, deltaY: dy });
      await sleep(250);
    };
    t.throttle = (rate) => t.send('Emulation.setCPUThrottlingRate', { rate });
    /* Uploads dropped on the way (the connection reset) while every other request gets through, and let through again:
     * the weak signal of the audit's round-3 second return, road 2. Only the upload of a photo is touched. */
    t.dropUploads = async (on) => {
      t.dropping = !!on;
      if (on) await t.send('Fetch.enable', { patterns: [{ urlPattern: '*/upload*', requestStage: 'Request' }] });
      else await t.send('Fetch.disable').catch(() => {});
    };
    /* The signal, for this device only: t.signal(false) refuses the server's sync answers (/pull, /push), so the device
     * finds itself offline at its next sync as it would with no signal; t.signal(true) lets them through again
     * (round 6b, the audit's list of 29 Nov, point 7). Uploads and the page's own files are not touched. */
    t.signal = async (on) => {
      t.cut = !on;
      if (!on) await t.send('Fetch.enable', { patterns: [{ urlPattern: '*/pull*', requestStage: 'Request' }, { urlPattern: '*/push*', requestStage: 'Request' }] });
      else await t.send('Fetch.disable').catch(() => {});
    };
    /* The page at a phone's width for a while (and back with no argument): what a person at 390 x 844 sees. */
    t.viewport = async (w, h) => {
      if (!w) { await t.send('Emulation.clearDeviceMetricsOverride'); return; }
      await t.send('Emulation.setDeviceMetricsOverride', { width: w, height: h || 844, deviceScaleFactor: 1, mobile: w < 768 });
    };
    /* A press outside an open sheet: on the dimmed page above its panel. */
    t.pressOutside = async () => {
      const p = await t.eval('(function(){ var d = document.querySelector("dialog.ov-sheet[open]"); if (!d) return null; var r = d.querySelector(".ov-panel").getBoundingClientRect();'
        + ' if (r.top < 24) return null; return { x: Math.round(innerWidth / 2), y: Math.round(r.top / 2) }; })()');
      if (!p) fail('[' + tag + '] no open sheet with room above it to press outside');
      await t.pressAt(p);
    };
    t.notes = () => t.eval('window.__dw ? window.__dw.toasts.slice() : []');
    t.asks = () => t.eval('window.__dw ? window.__dw.asks.slice() : []');
    t.text = () => t.eval('(document.getElementById("app") || document.body).innerText');
    t.sheet = () => t.eval('(function(){ var d = document.querySelector("dialog.ov-sheet[open]"); return d ? d.innerText : null; })()');
    t.close = () => b.send('Target.closeTarget', { targetId }).catch(() => {});
    // Round 8: a permission (geolocation, say) granted to this device's own origin, at the browser, as a person's
    // "Allow" would; a page session cannot grant one.
    t.grant = (permissions) => b.send('Browser.grantPermissions', { origin: origin, permissions: permissions });
    tabs.push(t);
    return t;
  }
  /* A device: its own origin, so its own storage and sign-in. Two tabs of one device share both. */
  async function device(tag) {
    await browser();
    return tabOn('http://' + tag + '-' + (++seq) + '-' + process.pid + '.localhost:' + PORT, tag);
  }
  async function sameDevice(t, tag) { return tabOn(t.origin, tag || t.tag + '+'); }

  /* One key at a time into several tabs, each into the box it has the cursor in: `list` is [{ t, text }]. */
  async function typeTogether(list, gap) {
    const n = Math.max.apply(null, list.map((x) => String(x.text).length));
    for (let i = 0; i < n; i++) {
      const t0 = Date.now();
      for (const x of list) { const ch = String(x.text)[i]; if (ch === undefined) continue; await x.t.send('Page.bringToFront'); await x.t.typeOne(ch); if (x.after) await x.after(i); }
      const left = gap - (Date.now() - t0);
      if (left > 0) await sleep(left);
    }
  }

  /* ---------- a picture the size a phone camera gives ----------
   * 4000 x 3000 (12 megapixels), a soft gradient with grain, as a JPEG over `minBytes`, made by a canvas and written to
   * the run's folder: nothing kept in the repo. Its grain is what makes it big; drawn 900 px wide it averages away, as a
   * real photo's detail does not quite. Returns the file's path and size.
   * MADE IN A TAB OF ITS OWN, NOT ON THE APP'S PAGE (round 7's branch, the audit's point 13 of 30 Nov). Making one holds
   * its page's main thread for seconds (48 million values and a JPEG), and a v2 page that cannot answer its worker's
   * "which build?" within 1.5 s at the worker's first-ever activation on a device is reloaded (v2/sw.js moveWindows,
   * ASK_MS): the photo checks met that as "Inspected target navigated or closed" in the middle of their own steps when
   * the worker happened to activate while a picture was being made (measured: the audit folder's
   * evidence/round7/returned/p13/). So the canvas is a blank page's on the kit's server, a page that loads no app and
   * has no worker, and the app's page is left free to answer. `t` is kept for the callers; it is not used. */
  let bigN = 0, pictureTab = null;
  async function pictureSide() {
    if (!pictureTab) { pictureTab = await device('pictures'); await pictureTab.goto('/kit-pictures-not-the-app'); }
    return pictureTab;
  }
  async function bigPhoto(t, minBytes, size) {
    const pt = await pictureSide();
    const want = minBytes || 4.2 * 1024 * 1024;
    const W = (size && size.w) || 4000, Hh = (size && size.h) || 3000;
    for (const [grain, q] of [[70, 0.92], [110, 0.95], [160, 0.98]]) {
      const n = ++bigN;
      const len = await pt.eval('(function(){ var w = ' + W + ', h = ' + Hh + ', cv = document.createElement("canvas"); cv.width = w; cv.height = h; var g = cv.getContext("2d");'
        + ' var gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, "rgb(' + (50 + n * 7 % 60) + ',90,120)"); gr.addColorStop(1, "rgb(170,140,' + (80 + n * 11 % 70) + ')"); g.fillStyle = gr; g.fillRect(0, 0, w, h);'
        + ' var im = g.getImageData(0, 0, w, h), d = im.data, s = ' + (12345 + n * 7919) + ';'
        + ' for (var i = 0; i < d.length; i += 4) { s = (s * 1103515245 + 12345) & 0x7fffffff; var k = ((s >> 16) % ' + grain + ') - ' + (grain >> 1) + '; d[i] += k; d[i + 1] += k; d[i + 2] += k; }'
        + ' g.putImageData(im, 0, 0); window.__big = cv.toDataURL("image/jpeg", ' + q + '); return window.__big.length; })()');
      let b64 = '';
      for (let i = 0; i < len; i += 1000000) b64 += await pt.eval('window.__big.slice(' + i + ', ' + (i + 1000000) + ')');
      await pt.eval('window.__big = null; 0');
      const buf = Buffer.from(b64.slice(b64.indexOf(',') + 1), 'base64');
      if (buf.length >= want) {
        const file = path.join(DATA, 'phone-' + n + '.jpg');
        fs.writeFileSync(file, buf);
        return { file, bytes: buf.length };
      }
    }
    throw new Error('could not make a picture over ' + want + ' bytes');
  }
  /* The width and height a JPEG says it has (its start-of-frame marker). */
  function jpegSize(buf) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xFF) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
  }

  /* ---------- small real pictures, each one different ---------- */
  function png(file, s) {
    const w = 64, h = 64; const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) { raw[y * (w * 3 + 1)] = 0; for (let x = 0; x < w; x++) { const q = y * (w * 3 + 1) + 1 + x * 3; raw[q] = (x * 4 + s * 37) & 255; raw[q + 1] = (y * 4 + s * 53) & 255; raw[q + 2] = (s * 91) & 255; } }
    const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
    const crc = (buf) => { let c = 0xffffffff; for (const v of buf) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
    return file;
  }
  let picSeq = 0;
  const pic = () => png(path.join(DATA, 'photo-' + (++picSeq) + '.png'), picSeq);

  /* ---------- the app's own screens ---------- */
  const SIGNED_IN = (uid) => '!!(window.S && S.user && S.user.id === ' + JSON.stringify(uid) + ')';
  const SYNCED = '(function(){ var i = Sync.info(); return i.complete === true && i.status === "synced" && i.pending === 0; })()';
  async function signIn(t, role, uid, opts) {
    if (!opts || opts.goto !== false) await t.goto('/');
    await t.waitFor('!!document.querySelector(\'[data-act="role"][data-role="' + role + '"]\')', 60000, 'the ' + role + ' row on the sign-in screen');
    await t.press('[data-act="role"][data-role="' + role + '"]', 'the ' + role + ' row');
    await t.waitFor('!!document.querySelector(\'[data-act="who"][data-who="' + uid + '"]\')', 10000, uid + ' on the name list');
    await t.press('[data-act="who"][data-who="' + uid + '"]', uid + ' on the name list');
    await t.waitFor('!!document.querySelector(\'[data-k="1"]\')', 8000, 'the PIN pad');
    await t.send('Page.bringToFront');
    await t.type(pinOf(uid), 80);
    await t.waitFor(SIGNED_IN(uid), 20000, uid + ' signed in');
    await t.waitFor(SYNCED, 180000, uid + '\'s copy filled');
  }
  /* THE OLD APP, SIGNED IN THROUGH ITS OWN SCREENS AS A PERSON DOES IT: look, and press again (round 6b, the audit's
   * list of 29 Nov, point 3). The old app takes its page over with its own worker once and reloads, and it draws its
   * name list from the roster when that arrives; a press made just before either is lost, and a check that pressed
   * once and waited then failed one run in fourteen ("waited 15000 ms for the office on the old app's name list").
   * So: wait for the reload as before, then each step looks at what the screen shows -- signed in, the PIN pad, the
   * name, the role -- and presses what is there, up to three tries, each one written down. Every key is a press on
   * the old app's own pad; the PIN is read from the run's file as it is pressed and never printed. `opts.upTo: 'name'`
   * stops once the person is on the name list (a check of the list itself); `opts.pin` is where the PIN comes from
   * when it is not the run's file's (a PIN a check set), a function read as it is pressed, never printed either. */
  const OLD_READY = '(!!document.querySelector("[data-role]") || (typeof S !== "undefined" && S && S.user))';
  async function oldSignIn(t, role, uid, opts) {
    if (!opts || opts.goto !== false) await t.goto('/index.html');
    await t.waitFor(OLD_READY, 60000, 'the old app');
    await t.eval('Promise.race([navigator.serviceWorker ? navigator.serviceWorker.ready.then(function(){ return true; }) : Promise.resolve(true), new Promise(function(r){ setTimeout(function(){ r(false); }, 8000); })])').catch(() => {});
    await sleep(2500);
    await t.waitFor('document.readyState === "complete" && ' + OLD_READY, 60000, 'the old app, settled');
    const inNow = 'typeof S !== "undefined" && S && S.user && S.user.id === ' + JSON.stringify(uid);
    const roleSel = '[data-role="' + role + '"]', nameSel = '[data-login="' + uid + '"]';
    const look = '(function(){ if (' + inNow + ') return "in"; if (document.querySelector(\'[data-k="1"]\')) return "pad";'
      + ' if (document.querySelector(' + JSON.stringify(nameSel) + ')) return "name"; if (document.querySelector(' + JSON.stringify(roleSel) + ')) return "role";'
      + ' if (document.querySelector("[data-loginback]")) return "names of others"; return ""; })()';
    const until = async (want, ms) => {
      const end = Date.now() + ms;
      let st = '';
      for (;;) {
        st = await t.eval(look).catch(() => '');
        if (want.indexOf(st) >= 0 || Date.now() > end) return st;
        await sleep(200);
      }
    };
    const t0 = Date.now(), upTo = opts && opts.upTo, pin = (opts && opts.pin) || (() => pinOf(uid));
    let st = '';
    const loadNow = () => t.eval('window.__dw ? window.__dw.load : null').catch(() => null);
    const why = async (load0) => { const l = await loadNow(); return l && load0 && l !== load0 ? ' (the old app\'s page had loaded again since)' : ' (the same page)'; };
    for (let i = 1; i <= 3; i++) {
      const load0 = await loadNow();
      st = await until(['in', 'pad', 'name', 'role'], 20000);
      if (upTo === 'name') {
        if (st === 'role') { await t.press(roleSel, 'the old app\'s ' + role + ' row'); st = await until(['name'], 15000); }
        if (st === 'name') return i;
        RETRIES.push('[' + t.tag + '] the old app\'s name list, try ' + i + ': the screen showed "' + (st || 'neither the role nor the name') + '"' + await why(load0));
        continue;
      }
      if (st === 'in') return i;
      /* The old app draws its sign-in again from the start, the role list, as its own data arrives (below, at the pad).
       * It does so between a row being seen and pressed too: the names stood there, and the press found the roles
       * (GitHub, 25 Dec 2026). A row that went is no end of the check: this try is over, and the next one looks again. */
      const row = async (sel, what) => {
        try { await t.press(sel, what); return true; } catch (e) {
          const now = await t.eval(look).catch(() => '');
          if (now === st) throw e;                 // it still stands there and cannot be pressed: that is what the check is for
          RETRIES.push('[' + t.tag + '] the old app\'s sign-in, try ' + i + ': ' + what + ' went before it was pressed, the screen then showing "' + (now || 'none of the role, the name or the pad') + '"' + await why(load0));
          return false;
        }
      };
      if (st === 'role') { if (!await row(roleSel, 'the old app\'s ' + role + ' row')) continue; st = await until(['in', 'pad', 'name'], 15000); }
      if (st === 'name') { if (!await row(nameSel, uid + ' on the old app\'s name list')) continue; st = await until(['in', 'pad'], 8000); }
      if (st === 'pad') {
        /* The pad can go while it is typed in (round 6b, point 8's shape): on a busy Mac the old app drew its sign-in
         * screen again from the start, the role list, as its own data arrived (fit8 stress, 29 Nov: "Who are you?" on
         * screen when a key was looked for). The digits go with that pad, so this try ends and the next one looks
         * again, as a person starts again. */
        let gone = null;
        for (const ch of String(pin())) {
          try { await t.press('[data-k="' + ch + '"]', 'a key of the old app\'s PIN pad'); } catch (e) { gone = String(e && e.message || e).split('\n')[0]; break; }
          await sleep(90);
        }
        if (gone) {
          st = await t.eval(look).catch(() => '');
          RETRIES.push('[' + t.tag + '] the old app\'s sign-in, try ' + i + ': its PIN pad went while it was typed in, the screen then showing "' + (st || 'none of the role, the name or the pad') + '"' + await why(load0));
          if (st === 'in') return i;
          continue;
        }
        st = await until(['in'], 40000);
      }
      if (st === 'in') return i;
      RETRIES.push('[' + t.tag + '] the old app\'s sign-in, try ' + i + ': the screen showed "' + (st || 'none of the role, the name or the pad') + '"' + await why(load0));
      /* The role list grows as the names arrive, and a press made as it did opened the role above (GitHub, 25 Dec 2026:
       * the supervisor's row pressed, the storekeepers' names shown, three times over). Back, as a person goes. */
      if (st === 'names of others') await t.press('[data-loginback]', 'Back to the roles of the old app');
    }
    fail('[' + t.tag + '] three tries did not ' + (upTo === 'name' ? 'show ' + uid + ' on the old app\'s name list' : 'sign ' + uid + ' in to the old app') + '; the last showed "' + (st || 'none of the role, the name or the pad') + '"' + await t.state(t0, null));
  }

  /* A screen through the nav, or through More when it is there. THE ONE go() of every real-browser check (the audit's
   * item 5: test_v2_daily_work_browser.js had an older one of its own that did not wait for the nav). A press that
   * moved nothing -- the screen was redrawn under the pointer between aiming and pressing -- is made again, at most
   * three times, each one written down; the third that moves nothing fails, saying where the tab is. */
  async function go(t, id) {
    // The nav is drawn a moment after the sign-in settles: wait for it (the entry, or More), then decide which.
    const navNow = '(function(){ var e = document.querySelector(\'[data-nav="' + id + '"]\'); var m = document.querySelector(\'[data-nav="more"]\');'
      + ' var on = function(x){ if (!x) return false; var r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !x.closest("dialog"); };'
      + ' return on(e) ? "bar" : (on(m) ? "more" : ""); })()';
    const there = 'window.Router && Router.current() && Router.current().id === ' + JSON.stringify(id);
    const seen = () => t.eval('JSON.stringify({ route: window.Router && Router.current(), dialogs: Array.prototype.map.call(document.querySelectorAll("dialog[open]"), function(d){ return d.className; }), nav: Array.prototype.map.call(document.querySelectorAll("[data-nav]"), function(e){ return e.getAttribute("data-nav"); }) })').catch(() => '(the page did not answer)');
    for (let i = 1; i <= 3; i++) {
      let where = '';
      const end = Date.now() + 10000;
      while (!where && Date.now() < end) { where = await t.eval(navNow).catch(() => ''); if (!where) await sleep(200); }
      if (!where) fail('[' + t.tag + '] waited 10000 ms for the ' + id + ' entry or More on the nav: ' + await seen());
      if (where === 'bar') await t.press('[data-nav="' + id + '"]', 'the ' + id + ' entry on the nav');
      else {
        await t.pressFor('[data-nav="more"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-nav="' + id + '"]\')', 'More on the nav');
        await t.press('dialog.ov-sheet[open] [data-nav="' + id + '"]', id + ' under More');
      }
      const stop = Date.now() + 5000;
      let ok = false;
      while (!ok && Date.now() < stop) { ok = !!(await t.eval(there).catch(() => false)); if (!ok) await sleep(150); }
      if (ok) {
        // Under More, the sheet closes once a screen is chosen (round 5 returned): wait for it to have gone.
        if (where === 'more') await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 4000, 'the More sheet to close after ' + id + ' was chosen in it');
        await sleep(400);
        return i;
      }
      RETRIES.push('[' + t.tag + '] the ' + id + ' screen: press ' + i + ' moved nothing (' + await seen() + ')');
      if (await t.eval('!!document.querySelector("dialog.ov-sheet[open]")').catch(() => false)) { await t.esc(); await sleep(400); }
    }
    fail('[' + t.tag + '] three presses did not open the ' + id + ' screen: ' + await seen());
  }
  const onScreen = (t, s) => t.eval('(document.getElementById("app") || document.body).innerText.indexOf(' + JSON.stringify(s) + ') >= 0');
  async function sees(t, s, ms, what) { await t.waitFor('(document.getElementById("app") || document.body).innerText.indexOf(' + JSON.stringify(s) + ') >= 0', ms || 10000, what || JSON.stringify(s) + ' on the screen'); }
  const SHEET = 'document.querySelector("dialog.ov-sheet[open]")';
  const inSheet = (sel) => 'document.querySelector("dialog.ov-sheet[open] ' + sel.replace(/"/g, '\\"') + '")';
  /* A note that never came says what the page showed and did while it was waited for (round 7's branch, 29 Nov): the
   * page's report, as a wait's is (t.state: the open sheet's words, Sync, the page's long tasks, its redraws, and
   * whether it is the same load of the page). Once in round 7's suite (2e6273c, 17:43) the close of
   * test_v2_phone_photos_browser.js's check 2 was never said within 8 s and the notes were [], and nothing said why:
   * a press that missed, a page that was busy, a page loaded again, or a close that did not happen. Its limit is as
   * it was. */
  async function noteSaid(t, re, before, what) {
    const t0 = Date.now(), end = t0 + 8000;
    const load0 = await t.eval('window.__dw ? window.__dw.load : null').catch(() => null);
    let all;
    for (;;) {
      all = (await t.notes()).slice(before);
      const hits = all.filter((x) => re.test(x));
      if (hits.length) { await sleep(600); const again = (await t.notes()).slice(before).filter((x) => re.test(x)); assert(again.length === 1, '[' + t.tag + '] ' + what + ' was said ' + again.length + ' times: ' + JSON.stringify(again)); return; }
      if (Date.now() > end) fail('[' + t.tag + '] ' + what + ' was never said; the notes were ' + JSON.stringify(all) + await t.state(t0, load0));
      await sleep(150);
    }
  }
  async function noAsk(t, before, what) {
    const asks = (await t.asks()).slice(before);
    assert(!asks.some((a) => /changed this card/i.test(a)), '[' + t.tag + '] ' + what + ' asked "' + asks.join(' | ') + '"');
  }

  /* ---------- the run ---------- */
  const CHECKS = [];
  function check(name, fn) { CHECKS.push({ name, fn }); }
  async function main(opts) {
    opts = opts || {};
    try { await startServer(); } catch (e) { console.log('FAIL  the server did not start: ' + e.message); process.exitCode = 1; return; }
    if (SERVER.info.refused && SERVER.info.refused.length) console.log('note: the server refused ' + SERVER.info.refused.length + ' seed record(s): ' + JSON.stringify(SERVER.info.refused.slice(0, 3)));
    let failed = 0, ran = 0, broken = false;
    try { await browser(); } catch (e) {
      if (e && e.unmeasurable) { console.log('NOT MEASURED  every check: ' + e.message); await stopServer(); return; }
      throw e;
    }
    let done = false;
    for (const c of CHECKS) {
      if (done) break;
      if (ONLY && c.name.indexOf(ONLY) >= 0) done = true;
      if (broken && !KEEPGOING && !opts.independent) { console.log(' SKIP ' + c.name + '  (an earlier check it builds on failed)'); failed++; continue; }
      const t0 = Date.now();
      /* After a failure, what the failed check left open is closed before the next check: Escape, at most twice, on a
       * tab while a modal dialog (a sheet, a confirmation) is open there -- and on no other tab. Round 6b (the audit's
       * list of 29 Nov, FAIL 5): the two Escapes went to every tab, and on a tab whose search box had the cursor and no
       * dialog was open, Escape is Chrome's own "empty this search box". So after check 1 of
       * test_v2_round6b_return_browser.js failed, check 5 found Reviews' search emptied under it -- the whole list back
       * -- and waited for the one review "brake" finds. The old app's sheets are not dialogs and never closed on Escape,
       * so nothing that this closed before is left open now. */
      if (broken) await recoverTabs(tabs);
      try {
        await c.fn();
        ran++;
        console.log('  ok  ' + c.name + '  (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
      } catch (e) {
        if (e && e.unmeasurable) { console.log('NOT MEASURED  ' + c.name + ': ' + e.message); continue; }
        failed++;
        broken = true;
        console.log(' FAIL ' + c.name + '\n        ' + String((e && e.message) || e).split('\n').join('\n        '));
        for (const t of tabs) if (t.errors.length) console.log('        [' + t.tag + '] page errors: ' + JSON.stringify(t.errors.slice(-5)));
      }
    }
    for (const t of tabs) if (t.errors.length && !failed) { console.log(' FAIL the pages threw: [' + t.tag + '] ' + JSON.stringify(t.errors.slice(-5))); failed++; }
    await closeBrowser();
    await stopServer();
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* the server may still hold its database */ }
    // The count the audit's item 5 asks for: presses made again, and presses that waited for their target.
    console.log('presses repeated: ' + RETRIES.length + (RETRIES.length ? ' ' + JSON.stringify(RETRIES) : '')
      + '; presses that waited for their target: ' + WAITS.length + (WAITS.length ? ' ' + JSON.stringify(WAITS) : ''));
    console.log(failed ? '\n' + failed + ' FAILED' : '\nall ' + ran + ' checks passed');
    if (failed) process.exitCode = 1;
  }
  function run(opts) {
    main(opts).catch(async (e) => { console.log('FAIL  ' + (e && e.stack || e)); process.exitCode = 1; await closeBrowser().catch(() => {}); await stopServer().catch(() => {}); });
  }

  return { ROOT, DATA, sleep, fail, assert, unmeasurable, pinOf, idOf, sql, srvRec, srvRows, srvWait, device, sameDevice, typeTogether,
           oldSignIn, OLD_READY,
           pic, bigPhoto, jpegSize, signIn, go, onScreen, sees, SHEET, inSheet, noteSaid, noAsk, SIGNED_IN, SYNCED, RETRIES, WAITS, tabs, check, run,
           port: () => PORT,
           // The server alone, for test_v2_kit_server.js (round 6b, point 6): started, stopped, and its process.
           startServer, stopServer, serverPid: () => (SERVER ? SERVER.proc.pid : null),
           chromePid: async () => (await browser()).proc.pid, closeBrowser };
};
module.exports.recoverTabs = recoverTabs;
module.exports.RECORDER = RECORDER;
module.exports.stateExpr = stateExpr;
