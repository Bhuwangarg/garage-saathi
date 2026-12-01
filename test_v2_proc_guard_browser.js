/* Garage Saathi v2 -- round 6b, the audit's list of 29 Nov 2026, point 6, "however that check ends": a headless Chrome a
 * check starts does not outlive the check.
 *
 * After round 8's suite run was cut off, three headless Chromes were left running with no parent beside the test
 * servers. The kit's own Chrome is started with the debugging pipe and ends when the pipe closes; the three that were
 * left were started WITHOUT it, by files with a launcher of their own (test_v2_signin_browser.js and two more:
 * v2_proc_guard.js names them), which now hand each to v2_proc_guard.js watchAfterMe. With no browser check of its own
 * and a node child killed outright (SIGKILL: no clean-up of its own), as another tool's time limit or a signal kills a
 * check:
 *   1. the kit's Chrome is gone within 5 s;
 *   2. a Chrome started as those files start theirs (no pipe), given watchAfterMe, is gone within 5 s;
 *   3. broken once: the same Chrome with no watcher is still running after 5 s (and this check then ends it).
 * Starts headless Chromes: run it through ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh.
 * Run: node test_v2_proc_guard_browser.js     Exits non-zero on any failure. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const HERE = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const CHROME = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } });

// A node child that starts a Chrome and reports its pid; killed outright; then: is that Chrome gone within 5 s?
async function outlives(code) {
  const child = spawn(process.execPath, ['-e', code], { cwd: HERE, stdio: ['ignore', 'pipe', 'pipe'] });
  const out = await new Promise((resolve) => {
    let o = '';
    const t = setTimeout(() => resolve(o), 60000);
    child.stdout.on('data', (d) => { o += d; if (/^(CHROME|NOCHROME) /m.test(o)) { clearTimeout(t); resolve(o); } });
    child.on('exit', () => { clearTimeout(t); resolve(o); });
  });
  const m = /^CHROME (\d+)/m.exec(out);
  if (!m) { child.kill('SIGKILL'); return 'no Chrome started: ' + JSON.stringify(out.slice(0, 300)); }
  const pid = Number(m[1]);
  await sleep(700);
  child.kill('SIGKILL');
  const end = Date.now() + 5000;
  while (alive(pid) && Date.now() < end) await sleep(200);
  const left = alive(pid);
  if (left) { try { process.kill(pid, 'SIGKILL'); } catch (e) { /* gone */ } }
  return left ? 'the Chrome (pid ' + pid + ') was still running 5 s after its check was killed' : null;
}
const kitChrome = () => outlives('const K = require(' + JSON.stringify(path.join(HERE, 'v2_browser_kit.js')) + ')({ prefix: "V2PG", tag: "pg", root: '
  + JSON.stringify(HERE) + ', fixture: "" }); K.chromePid().then(function (p) { console.log("CHROME " + p); setInterval(function () {}, 1000); },'
  + ' function (e) { console.log("NOCHROME " + String(e && e.message)); process.exit(3); });');
// Started as test_v2_signin_browser.js starts its Chrome: no pipe.
const barePipeless = (guard) => outlives('const fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");'
  + ' const GUARD = require(' + JSON.stringify(path.join(HERE, 'v2_proc_guard.js')) + ');'
  + ' const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gs-pg-chrome-"));'
  + ' const proc = spawn(' + JSON.stringify(CHROME) + ', ["--headless=new", "--remote-debugging-port=0", "--user-data-dir=" + dir, "--no-first-run",'
  + ' "--no-default-browser-check", "--disable-gpu", "about:blank"], { stdio: ["ignore", "ignore", "ignore"] });'
  + (guard ? ' GUARD.watchAfterMe(proc.pid, "--user-data-dir=" + dir);' : '')
  + ' setTimeout(function () { console.log("CHROME " + proc.pid); }, 1500); setInterval(function () {}, 1000);');

(async () => {
  let failed = 0;
  const say = (ok, name, why) => { console.log((ok ? '  ok  ' : ' FAIL ') + name + (ok ? '' : '\n        ' + why)); if (!ok) failed++; };
  console.log('A Chrome a check starts does not outlive the check');
  if (!CHROME) { console.log('NOT MEASURED  no Chrome found (set CHROME_BIN)'); process.exit(0); }
  let why = await kitChrome();
  say(!why, '1. the kit\'s Chrome (started with the debugging pipe): gone within 5 s of its check being killed', why);
  why = await barePipeless(true);
  say(!why, '2. a Chrome started without the pipe, given watchAfterMe: gone within 5 s of its check being killed', why);
  const red = await barePipeless(false);
  say(!!red, 'MUTANT must fail: the same Chrome with no watcher is still running', 'it went anyway, so 2 proves nothing');
  console.log(failed ? '\n' + failed + ' FAILED' : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
