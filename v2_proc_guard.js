/* Garage Saathi v2 -- round 6b, the audit's list of 29 Nov 2026, point 6: what a browser check starts does not outlive
 * the check, however the check ends (the suite's time limit, another tool's, a signal). Not a check (no `test_` prefix).
 *
 * Round 8's suite run hit the suite's time limit in eight browser files and the runner killed each file's node process
 * alone: five test servers and three headless Chromes lived on with no parent, the servers holding fixed ports, and
 * every later run failed with "Address already in use". The runner now kills a timed-out suite with everything it
 * started (scripts/run-tests.py kill_tree); these two cover every other way a check ends, for every file that starts a
 * server or a Chrome of its own (v2_browser_kit.js, test_v2_signin_browser.js, test_v2_own_answers_browser.js,
 * test_v2_one_build_browser.js, test_ui_overlay.js -- check 4 of test_v2_kit_server.js holds that list):
 *
 *   PY_PARENT_WATCH   Python, put at the top of a test server's launcher: the server exits within a second of the node
 *                     process that started it going away.
 *   watchAfterMe      for a Chrome started WITHOUT the debugging pipe (the kit's, started with it, ends when the pipe
 *                     closes): a watcher outside this process, which outlives it, ends that Chrome within a second of
 *                     this process ending -- and only that Chrome: it acts only on a process whose command still holds
 *                     `mark` (its own profile folder), so a number reused by another process is never touched. */
'use strict';
const { spawn } = require('child_process');

const PY_PARENT_WATCH = [
  'import os as _gs_os, threading as _gs_threading, time as _gs_time',
  '_gs_parent = _gs_os.getppid()',
  'def _gs_watch():',
  '    while True:',
  '        _gs_time.sleep(1)',
  '        if _gs_os.getppid() != _gs_parent:',
  '            _gs_os._exit(0)',
  '_gs_threading.Thread(target=_gs_watch, daemon=True).start()',
  '',
].join('\n');

function watchAfterMe(pid, mark) {
  try {
    spawn('/bin/sh', ['-c', 'while kill -0 "$1" 2>/dev/null; do sleep 1; done; ps -o command= -p "$2" 2>/dev/null | grep -qF -- "$3" && kill -9 "$2" 2>/dev/null; exit 0',
      'gs-watch', String(process.pid), String(pid), String(mark)], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch (e) { return false; }                // no watcher: the suite runner's own clean-up still applies
}

module.exports = { PY_PARENT_WATCH, watchAfterMe };
