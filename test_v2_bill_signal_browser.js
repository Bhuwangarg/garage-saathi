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
 *   1. offline, the receive sheet opened and a bill photographed: its tile on the sheet with "On this phone only", the
 *      sheet saying it is offline, no reading offered -- the audit's moment; the bill typed by hand and its supplier
 *      typed, the cursor left in that box; the signal back, the sheet open: "Read the bill" comes, "No signal" and
 *      "On this phone only" go, the photo stays, and the supplier's words and the cursor are where they were; the
 *      signal gone again: the offline line and the photo's words come back and the reading goes, the typing untouched.
 * "Read the bill" is never pressed: no reading is asked of anyone, and nothing is saved.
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
// The sheet's offline line: its one .st-warn that is not the bill's "entered already" line (drawn, hidden, with a bill typed by
// hand), so that it reads the same on d0b090b, where the line is the sheet's first child, and here, in its own box.
const WARN = '!!document.querySelector("dialog.ov-sheet[open] [data-sheet=\\"receive\\"] .st-warn:not([data-dup-bill])")';
const STATUS = '(window.Sync && Sync.info ? String(Sync.info().status) : "")';

const HELD = '!!document.querySelector("dialog.ov-sheet[open] [data-receive-photo] .photos-hint:not(.photos-refused)")';
const PHOTO = '!!document.querySelector("dialog.ov-sheet[open] [data-receive-photo] button.photo")';
const FIELD = 'document.querySelector(\'dialog.ov-sheet[open] [data-field="stBillSupplier"]\')';
// The supplier's box as it was typed into: the same element, its words, the cursor in it and where in it.
const KEPT = '(function(){ var f = window.__gsField, a = document.activeElement; return JSON.stringify({ same: !!f && f.isConnected && f === ' + FIELD + ','
  + ' value: f ? f.value : null, focused: !!f && a === f, caret: f ? f.selectionStart : null }); })()';
const TYPED = 'Sharma Auto';
/* Round 7 returned (the audit's note of 29 Nov): words drawn one to a line in a photo's tile ("On this phone only" above a
 * 56 px picture). Each text of two words or more that a tile draws (not one read only by a screen reader), its lines
 * counted; one to a line is a fault. */
const ONE_A_LINE = '(function(){ var out = []; Array.prototype.forEach.call(document.querySelectorAll("dialog.ov-sheet[open] .photo"), function (tile) {'
  + ' var w = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT, null), n; while ((n = w.nextNode())) { var p = n.parentElement;'
  + ' if (!p || p.closest(".sr-only")) continue; var words = n.nodeValue.trim().split(/\\s+/).filter(Boolean); if (words.length < 2) continue;'
  + ' var r = document.createRange(); r.selectNodeContents(n); var tops = [];'
  + ' Array.prototype.forEach.call(r.getClientRects(), function (q) { if (q.width > 0.5 && !tops.some(function (x) { return Math.abs(x - q.top) < 4; })) tops.push(q.top); });'
  + ' if (tops.length >= words.length) out.push({ text: n.nodeValue.trim(), lines: tops.length, tile: Math.round(tile.getBoundingClientRect().width) }); } });'
  + ' return JSON.stringify(out); })()';

check('1. point 7: a bill photographed while the device counts itself offline, and the bill typed by hand -- the sheet says so; the signal back, the open sheet offers "Read the bill" and drops "No signal" and "On this phone only", the words typed and the cursor untouched; the signal gone again, they come back', async () => {
  const t = await device('store');
  await signIn(t, 'store', 'u-store');
  await go(t, 'store');
  await t.signal(false);
  await t.waitFor(STATUS + ' === "offline"', 30000, 'the device counting itself offline');
  await t.pressFor('[data-act="stReceive"]', inSheet('[data-sheet="receive"]'), 'Receive stock');
  await t.waitFor(WARN, 8000, 'the sheet saying it is offline');
  await t.photo('document.querySelector(\'dialog.ov-sheet[open] input[name="bill"]\').closest("label")', K.pic(), 'Take photo');
  await t.waitFor(PHOTO, 8000, 'the photo on the sheet');
  await sleep(600);
  assert(!(await t.eval(READ)), 'offline, the sheet offers a reading it cannot make');
  assert(await t.eval(HELD), 'offline, the photo does not say it is on this phone only');
  // Round 7 returned: no words in the photo's tile one to a line, at a desk (56 px) and on a phone (72 px).
  for (const w of [0, 390]) {
    if (w) await t.viewport(w, 844);
    await sleep(400);
    const one = JSON.parse(await t.eval(ONE_A_LINE));
    assert(!one.length, 'words in the photo\'s tile one to a line' + (w ? ' at ' + w : ' at a desk') + ': ' + JSON.stringify(one));
  }
  await t.viewport();
  await sleep(400);
  // The bill typed by hand, the supplier's box typed into with real keys; the cursor stays in it from here on.
  await t.pressFor('dialog.ov-sheet[open] [data-act="stHandBill"]', '!!' + FIELD, 'Enter the bill by hand');
  await t.fill(FIELD, TYPED, 'the supplier');
  await t.eval('window.__gsField = ' + FIELD + '; true');
  let kept = JSON.parse(await t.eval(KEPT));
  assert(kept.same && kept.value === TYPED && kept.focused && kept.caret === TYPED.length, 'the supplier was not typed as the check expects: ' + JSON.stringify(kept));
  await t.signal(true);
  await t.waitFor(STATUS + ' !== "offline"', 40000, 'the device online again');
  await t.waitFor(READ, 10000, '"Read the bill" on the open sheet, once the signal is back');
  await t.waitFor('!' + HELD, 5000, 'the photo no longer saying it is on this phone only, once the signal is back');
  assert(!(await t.eval(WARN)), 'the signal is back and the sheet still says it is offline');
  assert(await t.eval(PHOTO), 'the photo went from the sheet');
  kept = JSON.parse(await t.eval(KEPT));
  assert(kept.same && kept.value === TYPED && kept.focused && kept.caret === TYPED.length, 'the signal coming back moved what was typed or the cursor: ' + JSON.stringify(kept));
  // And the other way, the sheet still open: the signal goes, the offline line and the photo's words come back and the
  // reading goes, the typing again untouched.
  await t.signal(false);
  await t.waitFor(STATUS + ' === "offline"', 30000, 'the device offline again');
  await t.waitFor(WARN + ' && !' + READ + ' && ' + HELD, 10000, 'the open sheet saying it is offline again, with no reading offered');
  kept = JSON.parse(await t.eval(KEPT));
  assert(kept.same && kept.value === TYPED && kept.focused && kept.caret === TYPED.length, 'the signal going moved what was typed or the cursor: ' + JSON.stringify(kept));
  await t.signal(true);
});

/* Round 7's branch, the audit's point 9 of 29 Nov: A GAP SHORTER THAN THE APP'S OWN LOOK. The sheet is drawn from two
 * facts, the browser's navigator.onLine and Sync's status; the frame draws Store again only when Sync's status changes.
 * The audit's hand on e12ad68: the camera open, just after one of the app's looks the network cut (navigator.onLine
 * false too), the photo handed over at once, the network back 110 ms later -- the sheet stayed on "No signal" with no
 * "Read the bill" and "On this phone only" for good, Sync "synced" throughout. Here: the same, the gap kept short of
 * the app's next look, and what Sync said watched every 20 ms; a try in which Sync did say "offline", or the sheet was
 * not drawn offline, proves nothing and is made again on a fresh sheet, at most three. */
const LAST = '(window.Sync && Sync.info ? Number(Sync.info().lastSyncAt || 0) : 0)';
const WATCH = '(function(){ window.__gsSaid = []; var last = null; clearInterval(window.__gsWatch); window.__gsWatch = setInterval(function () {'
  + ' try { var s = String(Sync.info().status); if (s !== last) { window.__gsSaid.push(s); last = s; } } catch (e) {} }, 20); return true; })()';
const LABEL = 'document.querySelector(\'dialog.ov-sheet[open] input[name="bill"]\').closest("label")';

check('2. point 9: the network gone for less than one of the app\'s looks, a bill photographed in that gap, Sync never saying "offline" -- once it is back the open sheet offers "Read the bill" and drops "No signal" and "On this phone only" within a few seconds', async () => {
  const t = await device('gap');
  await signIn(t, 'store', 'u-store');
  await go(t, 'store');
  let proved = null;
  for (let tries = 1; tries <= 3 && !proved; tries++) {
    await t.pressFor('[data-act="stReceive"]', inSheet('[data-sheet="receive"]'), 'Receive stock');
    t.chooser = null;
    await t.pressEl(LABEL, 'Take photo');                       // the camera open, the chooser held
    const end = Date.now() + 8000;
    while (!t.chooser && Date.now() < end) await sleep(50);
    assert(t.chooser, 'pressing Take photo opened no file chooser');
    const chooser = t.chooser; t.chooser = null;
    const l0 = await t.eval(LAST);
    await t.waitFor(LAST + ' !== ' + l0, 10000, 'one of the app\'s looks');   // just after one: the next is ~4 s away
    await t.eval(WATCH);
    await t.offline(true);
    const cut = Date.now();
    await t.send('DOM.setFileInputFiles', { files: [K.pic()], backendNodeId: chooser.backendNodeId });
    // Drawn in the gap, or this try proves nothing: a photo slower than 2.5 s to draw is let through and made again.
    let drawn = true;
    try { await t.waitFor(PHOTO, 2500, 'the photo on the sheet, in the gap'); } catch (e) { drawn = false; }
    const inGap = JSON.parse(await t.eval('JSON.stringify({ warn: ' + WARN + ', read: ' + READ + ', held: ' + HELD + ' })'));
    await t.offline(false);
    const gap = Date.now() - cut;
    const said = await t.eval('JSON.stringify(window.__gsSaid)');
    const fair = drawn && inGap.warn && !inGap.read && inGap.held && gap < 3500 && !/offline/.test(said);
    if (!fair) {
      console.log('        try ' + tries + ' proves nothing (' + JSON.stringify({ inGap, gap, said: JSON.parse(said) }) + '): made again');
      await t.press('dialog.ov-sheet[open] .ov-close', 'Close the receive sheet');
      await sleep(400);
      // A sheet holding a photo asks first ("Close it" / "Keep entering"): what was entered is let go, nothing saved.
      if (await t.eval('!!document.querySelector("dialog.ov-confirm[open] .ov-yes")')) await t.press('dialog.ov-confirm[open] .ov-yes', 'Close it');
      await t.waitFor('!document.querySelector("dialog.ov-modal[open]")', 5000, 'the receive sheet closed');
      continue;
    }
    proved = { tries, gap };
  }
  assert(proved, 'three tries and none was a gap Sync did not see with the photo drawn offline: this check could not be made');
  await t.waitFor(READ + ' && !' + WARN + ' && !' + HELD, 6000, '"Read the bill" offered, and "No signal" and "On this phone only" gone, once the network is back (gap ' + proved.gap + ' ms)');
  const after = await t.eval('JSON.stringify(window.__gsSaid)');
  assert(!/offline/.test(after), 'Sync said "offline" after the gap, so the sheet may have followed Sync and not the network: ' + after);
  assert(await t.eval(PHOTO), 'the photo went from the sheet');
});

K.run();
