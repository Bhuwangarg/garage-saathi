/* Garage Saathi v2 -- round 6b, the audit's list of 29 Nov 2026, point 6: a kit server never outlives its check, and a
 * held port says so in one line.
 *
 * What happened: round 8's suite run hit its time limit in eight browser files; the runner killed each file's node
 * process and nothing else, so each file's test server (and its Chrome) lived on with no parent. The servers held the
 * files' fixed ports (8965, 8966, 8972 ...), and every later suite run -- the audit's pre-push runs on d0b090b, and
 * this builder's own -- failed those files with "Address already in use" and a traceback that named no one.
 *
 * Held here, with no browser:
 *   1. a fixed port that something already holds: the kit refuses to start its server, in ONE line that names the
 *      holder's pid (here, this check's own listener) -- and starts no server;
 *   2. the kit's server, its node process killed outright (as the runner's time limit kills it), stops itself within
 *      a few seconds;
 *   3. the suite runner's kill_tree (scripts/run-tests.py), given a process that started a child, kills both.
 * Then each broken once, from a copy with one text changed: the port check left out (1 goes red), the server's watch on
 * its parent left out (2), kill_tree killing only the process it is given (3). Nothing is left running either way.
 * Run: node test_v2_kit_server.js     Exits non-zero on any failure. Light: no browser, no lock. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const HERE = __dirname;
const PY = fs.existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// A node child that loads `kit`, starts the server alone, and reports.
function kitChild(kit, port, after) {
  const code = 'process.env.V2KSRV_PORT = ' + JSON.stringify(String(port)) + ';'
    + 'const K = require(' + JSON.stringify(kit) + ')({ prefix: "V2KSRV", tag: "ksrv", root: ' + JSON.stringify(HERE) + ', fixture: "" });'
    + 'K.startServer().then(function () { console.log("SERVER " + K.serverPid()); ' + after + ' },'
    + ' function (e) { console.log("REFUSED " + String(e && e.message)); process.exit(1); });';
  return spawn(process.execPath, ['-e', code], { cwd: HERE, stdio: ['ignore', 'pipe', 'pipe'] });
}
function lines(child, ms) {
  return new Promise((resolve) => {
    let out = '';
    const done = () => resolve(out);
    const t = setTimeout(done, ms);
    child.stdout.on('data', (d) => { out += d; if (/^(SERVER|REFUSED) /m.test(out)) { clearTimeout(t); setTimeout(done, 200); } });
    child.on('exit', () => { clearTimeout(t); setTimeout(done, 50); });
  });
}

async function heldPort(kit) {
  const holder = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => holder.once('listening', r));
  const port = holder.address().port;
  const child = kitChild(kit, port, 'process.exit(0);');
  const out = await lines(child, 120000);
  holder.close();
  const m = /^SERVER (\d+)/m.exec(out);
  if (m) { try { process.kill(Number(m[1]), 'SIGKILL'); } catch (e) { /* gone */ } }
  const refused = out.split('\n').filter((l) => l.indexOf('REFUSED ') === 0);
  const ok = refused.length === 1 && out.trim().split('\n').length === 1
    && refused[0].indexOf('port ' + port + ' is already held by pid ' + process.pid + ' ') >= 0;
  return ok ? null : 'what the kit said: ' + JSON.stringify(out.trim().slice(0, 600));
}

async function outlives(kit) {
  const child = kitChild(kit, 0, 'setInterval(function () {}, 1000);');
  const out = await lines(child, 120000);
  const m = /^SERVER (\d+)/m.exec(out);
  if (!m) { child.kill('SIGKILL'); return 'the server did not start: ' + JSON.stringify(out.slice(0, 400)); }
  const pid = Number(m[1]);
  child.kill('SIGKILL');                                     // as the runner's time limit kills a suite: no clean-up
  const end = Date.now() + 6000;
  while (alive(pid) && Date.now() < end) await sleep(200);
  const left = alive(pid);
  if (left) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  return left ? 'the server (pid ' + pid + ') was still running 6 s after its node process was killed' : null;
}

function killTree(runner) {
  const py = 'import importlib.util, json, os, subprocess, sys, time\n'
    + 'spec = importlib.util.spec_from_file_location("rt", sys.argv[1]); rt = importlib.util.module_from_spec(spec); spec.loader.exec_module(rt)\n'
    + 'p = subprocess.Popen([sys.executable, "-c", "import subprocess, sys, time; subprocess.Popen([sys.executable, \'-c\', \'import time; time.sleep(60)\']); time.sleep(60)"])\n'
    + 'kids = []\n'
    + 'for _ in range(50):\n'
    + '    kids = [int(x) for x in subprocess.run(["pgrep", "-P", str(p.pid)], capture_output=True, text=True).stdout.split()]\n'
    + '    if kids: break\n'
    + '    time.sleep(0.1)\n'
    + 'rt.kill_tree(p.pid)\n'
    + 'p.wait(timeout=5)\n'
    + 'time.sleep(0.5)\n'
    + 'def up(k):\n'
    + '    try:\n        os.kill(k, 0); return True\n'
    + '    except ProcessLookupError:\n        return False\n'
    + 'left = [k for k in kids if up(k)]\n'
    + 'for k in left:\n    os.kill(k, 9)\n'
    + 'print(json.dumps({"kids": kids, "left": left}))\n';
  const r = spawnSync(PY, ['-c', py, runner], { cwd: HERE, encoding: 'utf8', timeout: 30000 });
  let o = null;
  try { o = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch (e) { o = null; }
  if (!o) return 'the tree could not be made or read: ' + JSON.stringify((r.stdout || '') + (r.stderr || '')).slice(0, 400);
  if (!o.kids.length) return 'the process made no child, so this proves nothing';
  return o.left.length ? 'kill_tree left its child running: ' + JSON.stringify(o) : null;
}

const KIT = path.join(HERE, 'v2_browser_kit.js'), RUNNER = path.join(HERE, 'scripts', 'run-tests.py');
function copyWith(file, old, now, name) {
  const src = fs.readFileSync(file, 'utf8');
  if (src.indexOf(old) < 0) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-kitsrv-'));
  const out = path.join(dir, name);
  fs.writeFileSync(out, src.replace(old, now));
  return out;
}

(async () => {
  let failed = 0;
  const say = (ok, name, why) => { console.log((ok ? '  ok  ' : ' FAIL ') + name + (ok ? '' : '\n        ' + why)); if (!ok) failed++; };
  console.log('A kit server never outlives its check, and a held port says so in one line');
  let why = await heldPort(KIT);
  say(!why, '1. a fixed port already held: the kit refuses in one line that names the holder, and starts no server', why);
  why = await outlives(KIT);
  say(!why, '2. the server stops itself when its node process is killed outright', why);
  why = killTree(RUNNER);
  say(!why, '3. the suite runner\'s kill_tree kills a process and the child it started', why);

  const BREAKS = [
    ['the port check left out', KIT, '    const held = heldBy(PORT);', '    const held = null;', 'v2_browser_kit.js', heldPort],
    ['the server\'s watch on its parent left out', KIT, 'threading.Thread(target=_watch, daemon=True).start()', 'pass', 'v2_browser_kit.js', outlives],
    ['kill_tree killing only the process it is given', RUNNER, '            todo.extend(kids.get(q, []))\n', '', 'run-tests.py', (f) => killTree(f)],
  ];
  for (const [what, file, old, now, name, fn] of BREAKS) {
    const copy = copyWith(file, old, now, name);
    if (!copy) { say(false, 'MUTANT ' + what, 'its text is not in ' + path.basename(file) + ', so it proves nothing'); continue; }
    const red = await fn(copy);
    say(!!red, 'MUTANT must fail: ' + what, 'it passed with the break in place');
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
  }
  console.log(failed ? '\n' + failed + ' FAILED' : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
