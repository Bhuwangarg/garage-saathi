/* Garage Saathi v2 -- round 6b, the audit's list of 29 Nov 2026, point 7: "Read the bill" comes back with the signal.
 *
 * The audit's pre-push run on d0b090b (15:36) failed test_v2_daily_work_browser.js at "the store photographs a bill and
 * has it read": the photo's tile was on the receive sheet and "Read the bill" never came ("waited 8000 ms for something
 * on screen to press: Read the bill"). The sheet draws the tile and the button in one go, and the button only with the
 * signal (store.js receiveSheet: no button offline, by design -- the reading is the one part that needs the server).
 * So at the moment the photo went on, the device counted itself offline: a sync that got no answer (v2/sync.js counts a
 * failure with no HTTP status as "offline": a push or a pull past its time limit, 15 s and 25 s, or a connection the
 * busy server dropped; which, the run did not record -- inferred, not measured). And nothing drew the sheet again when
 * the signal came back: the frame redraws the screen behind a sheet, not the sheet. The person had no "Read the bill"
 * until they closed the sheet and opened it again. Now the sheet's offline line and its "Read the bill" follow the signal (store.js
 * followSignal).
 *
 * In a REAL Chrome against the REAL server, as the storekeeper, with the device's own sync answers refused for a while
 * (v2_browser_kit.js t.signal, as when the signal goes; uploads and the app's files go through):
 *   1. offline, the receive sheet opened and a bill photographed: its tile on the sheet, the sheet saying it is
 *      offline, no reading offered -- the audit's moment; the signal back, the sheet open: "Read the bill" comes and the
 *      offline line goes; the signal gone again, the sheet still open: the offline line comes back and the reading goes.
 * Nothing is pressed after the photo: no reading is asked of anyone.
 *
 * RED ON d0b090b: git -C <worktree> archive d0b090b | tar -x -C <dir>, then from the worktree
 * V2BSIG_ROOT=<dir> node test_v2_bill_signal_browser.js. Knobs: V2BSIG_PORT (asked of the OS unless said), V2BSIG_ROOT,
 * CHROME_BIN, PYTHON. No PIN is printed: the logins get random PINs when the server starts. Run it through
 * ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2BSIG', tag: 'bsig', root: __dirname, pinUsers: ['u-store'], fixture: '' });
const { check, device, signIn, go, sleep, assert, inSheet } = K;

const READ = '!!document.querySelector(\'dialog.ov-sheet[open] [data-act="stReadBill"]\')';
const WARN = '!!document.querySelector("dialog.ov-sheet[open] [data-sheet=\\"receive\\"] .st-warn")';
const STATUS = '(window.Sync && Sync.info ? String(Sync.info().status) : "")';

check('1. point 7: a bill photographed while the device counts itself offline -- no reading offered; the signal back, "Read the bill" comes and the offline line goes; the signal gone again, they swap back', async () => {
  const t = await device('store');
  await signIn(t, 'store', 'u-store');
  await go(t, 'store');
  await t.signal(false);
  await t.waitFor(STATUS + ' === "offline"', 30000, 'the device counting itself offline');
  await t.pressFor('[data-act="stReceive"]', inSheet('[data-sheet="receive"]'), 'Receive stock');
  await t.waitFor(WARN, 8000, 'the sheet saying it is offline');
  await t.photo('document.querySelector(\'dialog.ov-sheet[open] input[name="bill"]\').closest("label")', K.pic(), 'Take photo');
  await t.waitFor('!!document.querySelector("dialog.ov-sheet[open] [data-receive-photo] button.photo")', 8000, 'the photo on the sheet');
  await sleep(600);
  assert(!(await t.eval(READ)), 'offline, the sheet offers a reading it cannot make');
  await t.signal(true);
  await t.waitFor(STATUS + ' !== "offline"', 40000, 'the device online again');
  await t.waitFor(READ, 10000, '"Read the bill" on the open sheet, once the signal is back');
  assert(!(await t.eval(WARN)), 'the signal is back and the sheet still says it is offline');
  assert(await t.eval('!!document.querySelector("dialog.ov-sheet[open] [data-receive-photo] button.photo")'), 'the photo went from the sheet');
  // And the other way, the sheet still open: the signal goes, the offline line comes back and the reading goes.
  await t.signal(false);
  await t.waitFor(STATUS + ' === "offline"', 30000, 'the device offline again');
  await t.waitFor(WARN + ' && !' + READ, 10000, 'the open sheet saying it is offline again, with no reading offered');
  await t.signal(true);
});

K.run();
