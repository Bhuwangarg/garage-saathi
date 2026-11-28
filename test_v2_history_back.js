/* Garage Saathi v2 -- round 5 returned: Back pressed again and again, two Backs at once, a reload with a sheet open,
 * in v2/history.js (the audit's evidence/round5-check/RETURN-ORDER.md, items 1 to 3).
 * Run: node test_v2_history_back.js     Exits non-zero on any failure.
 *
 * The real v2/router.js and v2/history.js in a stub window whose `history` keeps CHROME'S RULE for the Back button,
 * as the audit measured it (drivers/realback-probe.js) and this round's probe did (evidence/round5/returned/probes/
 * twoback-probe.txt):
 *   - an entry pushed with no touch since the browser last moved the tab marks every entry of the page, and the
 *     Back button skips marked entries (out of the app, when nothing unmarked is behind);
 *   - a touch (a press, a key that is not Esc) unmarks them; the Back button's move takes the touch away;
 *   - history.back(), forward() and go() -- the page's own moves -- skip nothing, and add nothing;
 *   - two Backs at once are two popstates; a page's own move asked for in the first of them may be DROPPED (probe F0).
 * A sheet and a question are stubs of the overlay's round-5 seam; the sheet's exit takes 150 ms, in which it is
 * closed as far as Back is concerned (v2/ui/overlay.js sheetOpen). The same in a real Chrome with the browser's own
 * Back: test_v2_back_browser.js R1 to R3. Each rule is broken once below (MUTANTS) and a check must go red.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let PATCH = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

const SCREENS = { today: {}, jobs: {}, jobcard: { parent: 'jobs' }, buses: {}, money: {}, people: {}, me: {} };

function page(opts) {
  // Entry 0 is the page before the app (another site); entry 1 is the app's first.
  const entries = [{ state: null, foreign: true }, { state: null }];
  const h = { idx: 1, left: 0, refused: 0, pushes: 0, replaces: 0, active: false, marked: 0, inPop: 0, pushedInPop: 0, drop: 0, dropped: 0 };
  const listeners = {};
  const store = (opts && opts.store) || {};       // two tabs of one device share it (localStorage is the device's)
  const pops = [];
  const dispatch = (st) => {
    pops.push(st && (st.id || 'none') + (st.sheet ? '+sheet' : ''));
    h.inPop++;
    try { (listeners.popstate || []).forEach((f) => f({ state: clone(st) })); } finally { h.inPop--; }
  };
  const fire = (st) => setTimeout(() => dispatch(st), 1);
  // The page's own moves: no skipping, and (probe F0) dropped when the person's Back comes in the same instant.
  function move(d) {
    if (h.drop > 0) { h.drop--; h.dropped++; return; }
    const to = h.idx + d;
    if (to < 0 || to >= entries.length) return;                    // nothing there: no popstate
    h.idx = to;
    if (entries[to].foreign) { h.left++; return; }
    fire(entries[to].state);
  }
  const history = {
    get state() { return clone(entries[h.idx].state); },
    get length() { return entries.length; },
    pushState(st) {
      if (h.inPop) h.pushedInPop++;
      if (!h.active) { entries.forEach((e) => { if (!e.foreign) e.skip = true; }); h.marked++; }
      entries.splice(h.idx + 1); entries.push({ state: clone(st) }); h.idx++; h.pushes++;
    },
    replaceState(st) { entries[h.idx].state = clone(st); h.replaces++; },
    back() { move(-1); }, forward() { move(1); }, go(d) { move(d); },
    scrollRestoration: 'auto',
  };
  // THE BACK BUTTON: skips marked entries, and takes the page's touch away.
  function realBack() {
    h.active = false;
    let i = h.idx - 1;
    while (i >= 0 && entries[i].skip) i--;
    if (i < 0) { h.refused++; return 'refused'; }
    h.idx = i;
    if (entries[i].foreign) { h.left++; return 'left the app'; }
    fire(entries[i].state);
    return 'went back';
  }
  function realForward() {
    h.active = false;
    let i = h.idx + 1;
    while (i < entries.length && entries[i].skip) i++;
    if (i >= entries.length) return 'refused';
    h.idx = i; fire(entries[i].state); return 'went forward';
  }
  let hear = null;
  const sheet = { open: false, holds: false, closing: false, asked: [], closedBy: [] };
  const question = { open: false, no: 0, resolve: null };
  const shut = (how) => {
    sheet.closing = true;
    setTimeout(() => { sheet.open = false; sheet.closing = false; sheet.closedBy.push(how); if (hear) hear('close', how); }, 150);
  };
  const V2 = {
    sheetOpen: () => sheet.open && !sheet.closing,
    sheetHolds: () => sheet.open && !sheet.closing && sheet.holds,
    askCloseSheet: (how) => {
      sheet.asked.push(how);
      if (!sheet.open || sheet.closing) return Promise.resolve(true);
      if (sheet.holds) { question.open = true; return new Promise((r) => { question.resolve = (yes) => { question.open = false; if (yes) shut(how); r(!!yes); }; }); }
      shut(how);
      return Promise.resolve(true);
    },
    questionOpen: () => question.open,
    answerNo: () => { if (!question.open) return; question.no++; const r = question.resolve; question.resolve = null; if (r) r(false); else question.open = false; },
    onSheet: (fn) => { hear = fn; },
  };
  const w = {
    Math, JSON, Promise, Object, Array, String, Number, Boolean, Error, Date, console, isFinite,
    history, V2,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    scrollTo: (x, y) => { w.pageYOffset = y; }, pageYOffset: 0, document: { documentElement: { scrollTop: 0 } },
    Caps: { SCREENS, holds: () => true },
    S: { user: { id: 'u-sup', role: 'supervisor' } },
  };
  w.window = w; w.self = w;
  const ctx = vm.createContext(w);
  vm.runInContext(read('v2/router.js'), ctx, { filename: 'v2/router.js' });
  vm.runInContext(PATCH || read('v2/history.js'), ctx, { filename: 'v2/history.js' });
  const R = ctx.Router, H = ctx.GsHistory;
  Object.keys(SCREENS).forEach((id) => R.register(id, { render: () => '' }));
  const touch = () => {
    h.active = true;
    entries.forEach((e) => { e.skip = false; });
    (listeners.mousedown || []).forEach((f) => f({ type: 'mousedown' }));
  };
  const p = {
    R, H, h, entries, sheet, question, pops, w, store,
    here: () => entries[h.idx].state,
    states: () => entries.slice(1).map((e, i) => (i + 1 === h.idx ? '>' : '') + (e.state ? (e.state.id || 'none') + (e.state.sheet ? '+sheet' : '') : 'empty')),
    route: () => (R.current() || {}).id,
    touch,
    // A person's press that opens a screen, or a sheet.
    press: (id, params) => { touch(); R.go(id, params); },
    openSheet: (holds) => { touch(); sheet.open = true; sheet.holds = !!holds; sheet.closing = false; if (hear) hear('open', null); },
    openSheetUntouched: (holds) => { sheet.open = true; sheet.holds = !!holds; sheet.closing = false; if (hear) hear('open', null); },
    // The person presses "Close it" (a touch).
    closeIt: async () => { touch(); const r = question.resolve; question.resolve = null; if (r) r(true); await sleep(200); },
    back: async () => { const said = realBack(); await sleep(15); return said; },
    backTwiceAtOnce: async (dropOwn) => { if (dropOwn) h.drop = 1; const a = realBack(), b = realBack(); await sleep(260); h.drop = 0; return [a, b]; },
    forward: async () => { const said = realForward(); await sleep(15); return said; },
    signIn: (uid, fresh) => { w.S.user = { id: uid, role: 'supervisor' }; H.signedIn(w.S.user, fresh); },
    // A reload: the same tab, its entries and states kept, a new page run (no sheet, no question: they were the page's).
    reload: () => { sheet.open = false; sheet.closing = false; question.open = false; H._reset(); const at = H.start(); if (at) R.go(at.id, at.params); return at; },
  };
  return p;
}
// A page started and a person signed in at the PIN pad (a touch), landed on Today.
function started() {
  const p = page();
  p.H.start();
  p.touch();
  p.signIn('u-sup', true);
  p.R.go('today');
  return p;
}
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
const unmarked = (p) => assert.strictEqual(p.h.marked, 0, 'an entry was added with no touch, so the Back button now skips every entry of the app (' + p.h.marked + ' times); the trail: ' + JSON.stringify(p.states()));

test('B1 item 1: a sheet holding something, Back five times in a row with nothing touched: the sheet stays every time, the question comes and goes, nothing is added and the app is not left', async () => {
  const p = started();
  p.press('jobs');
  p.press('jobcard', { id: 'j7' });
  p.openSheet(true);
  const pushes = p.h.pushes;
  for (let i = 1; i <= 5; i++) {
    const said = await p.back();
    await sleep(15);
    assert(p.sheet.open && !p.sheet.closing, 'after Back ' + i + ' (' + said + ') the sheet closed');
    assert.strictEqual(p.question.open, i % 2 === 1, 'after Back ' + i + ' the question is ' + (p.question.open ? 'up' : 'not up'));
    assert.strictEqual(p.h.left, 0, 'Back ' + i + ' left the app');
    assert.strictEqual(p.here().sheet, true, 'after Back ' + i + ' the tab is not on the sheet\'s entry: ' + JSON.stringify(p.states()));
  }
  assert.strictEqual(p.h.pushes, pushes, 'Back added ' + (p.h.pushes - pushes) + ' entries');
  assert.strictEqual(p.h.pushedInPop, 0, 'an entry was pushed in answer to a Back');
  unmarked(p);
  // "Close it": the sheet closes, its entry comes off, and one more Back goes to the screen before the card.
  await p.closeIt();
  assert(!p.sheet.open, 'Close it did not close the sheet');
  assert.strictEqual(p.here().sheet, undefined, 'the closed sheet left its entry on top: ' + JSON.stringify(p.states()));
  assert.strictEqual(p.route(), 'jobcard');
  await p.back();
  assert.strictEqual(p.route(), 'jobs', 'one more Back after Close it went to ' + p.route() + ', not Jobs');
  unmarked(p);
});

test('B2 the same with Esc on the question between the Backs (Esc is not a touch): the sheet stays, nothing is added', async () => {
  const p = started();
  p.press('jobs');
  p.openSheet(true);
  await p.back();
  assert(p.question.open, 'Back did not ask');
  p.w.V2.answerNo();                                     // Esc on the question: answered No, nothing touched
  await p.back();
  assert(p.sheet.open && p.question.open, 'the second Back, after Esc, did not ask again over the open sheet');
  assert.strictEqual(p.h.left, 0, 'the app was left');
  unmarked(p);
});

/* The item-2 fault itself was in v2/ui/overlay.js (sheetOpen() true while the sheet's exit played), which the stub
 * above keeps as it is now; test_v2_back_browser.js R2, with the real overlay, is the check that went red on 93a75ff.
 * This one holds the trail's half: the second popstate goes to the router. */
test('B3 item 2: a sheet with nothing in it, two Backs at once: the sheet closes, the screen goes back one with the tab\'s entry, and one more Back goes back one more', async () => {
  const p = started();
  p.press('jobs');
  p.press('jobcard', { id: 'j5' });
  p.openSheet(false);
  await p.backTwiceAtOnce();
  assert(!p.sheet.open, 'the sheet is still open');
  assert.strictEqual(p.route(), 'jobs', 'two Backs at once left the screen on ' + p.route());
  assert.strictEqual(p.here().id, 'jobs', 'the tab\'s entry is ' + JSON.stringify(p.here()) + ' while the screen is ' + p.route());
  await p.back();
  assert.strictEqual(p.route(), 'today', 'one more Back went to ' + p.route() + ', not Today');
  unmarked(p);
});

test('B4 a sheet holding something, two Backs at once and the page\'s own move forward dropped (probe F0): the sheet stays and the tab ends on its entry', async () => {
  const p = started();
  p.press('jobs');
  p.press('jobcard', { id: 'j5' });
  p.openSheet(true);
  await p.backTwiceAtOnce(true);
  await sleep(30);
  assert(p.sheet.open, 'the sheet closed');
  assert.strictEqual(p.h.left, 0, 'the app was left');
  unmarked(p);
  assert.strictEqual(p.here().sheet, true, 'the tab ended on ' + JSON.stringify(p.here()) + ', not the sheet\'s entry: ' + JSON.stringify(p.states()));
  assert(p.h.dropped === 1, 'the page asked for no move of its own to drop, so this check did not run the race it names');
});

test('B5 item 3: a reload with a sheet\'s entry on top comes back to the screen on the screen\'s OWN entry: one Back leaves it', async () => {
  const p = started();
  p.press('jobs');
  p.press('jobcard', { id: 'j7' });
  p.openSheet(false);
  const at = p.reload();
  await sleep(20);
  assert(at && at.id === 'jobcard', 'the reload came back to ' + JSON.stringify(at));
  assert(!p.here().sheet, 'after the reload the tab is still on the sheet\'s entry: ' + JSON.stringify(p.states()));
  await p.back();
  assert.strictEqual(p.route(), 'jobs', 'the first Back after the reload went to ' + p.route() + ', not Jobs');
});

test('B6 a move with no touch since the person\'s Back is written in place, not added: the Back button still finds every entry', async () => {
  const p = started();
  p.press('jobs');
  p.press('buses');
  await p.back();                                        // Jobs; the touch is gone
  p.R.go('people');                                      // a move nobody pressed for (a screen's own redirect, say)
  assert.strictEqual(p.h.pushedInPop, 0);
  unmarked(p);
  await p.back();
  assert.strictEqual(p.route(), 'today', 'Back from the move went to ' + p.route() + ', not the screen before Jobs');
  assert.strictEqual(p.h.left, 0, 'the app was left');
});

test('B7 a sheet opened with no touch since a Back has no entry of its own: Back with it open closes it and the screen and the tab\'s entry stay in step', async () => {
  const p = started();
  p.press('jobs');
  p.press('jobcard', { id: 'j7' });
  await p.back();                                        // Jobs
  p.openSheetUntouched(false);                           // opened by the app, nobody pressed
  unmarked(p);
  await p.back();
  await sleep(200);
  assert(!p.sheet.open, 'Back did not close the sheet');
  assert.strictEqual(p.route(), 'jobs', 'Back with the sheet open moved the screen to ' + p.route());
  assert.strictEqual(p.here().id, 'jobs', 'the tab\'s entry is ' + JSON.stringify(p.here()) + ' while the screen is Jobs');
  await p.back();
  assert.strictEqual(p.route(), 'today', 'the next Back went to ' + p.route());
});

test('B8 Forward onto a sheet\'s entry with the sheet closed goes back to the screen\'s own entry: the next Back goes back a screen', async () => {
  const p = started();
  p.press('jobs');
  p.openSheet(false);
  await p.back();                                        // closes the sheet; its entry is ahead
  await sleep(200);
  await p.forward();                                     // onto the closed sheet's entry
  await sleep(30);
  assert(!p.here().sheet, 'Forward left the tab on a closed sheet\'s entry: ' + JSON.stringify(p.states()));
  await p.back();
  assert.strictEqual(p.route(), 'today', 'Back after Forward went to ' + p.route() + ', not Today');
});

test('B9 a question over no sheet (a sign-out, say): Back answers it No and the tab goes forward again, adding nothing', async () => {
  const p = started();
  p.press('me');
  p.question.open = true;
  p.question.resolve = null;
  await p.back();
  await sleep(20);
  assert.strictEqual(p.question.no, 1, 'the question was not answered No');
  assert.strictEqual(p.route(), 'me', 'Back on the question moved the screen to ' + p.route());
  assert.strictEqual(p.here().id, 'me', 'the tab is on ' + JSON.stringify(p.here()) + ', not Me\'s entry');
  unmarked(p);
});

test('B10 a sign-out in one tab drops the DEVICE\'s mark: another tab of the device that reloads (it follows the device) does not come back to the screen it was on', async () => {
  const a = started();
  a.press('jobs');
  a.press('jobcard', { id: 'j7' });
  const b = page({ store: a.store });             // a second tab of the same device
  b.H.start(); b.touch(); b.signIn('u-sup', false); b.R.go('me');
  b.H.signedOut();                                // the person signs out there
  const at = a.reload();                          // and this tab follows the device: it reloads
  assert.strictEqual(at, null, 'after a sign-out in another tab, this tab came back to ' + JSON.stringify(at) + ': the same person signing in again here would be on the screen from before the sign-out, with its trail behind it');
});

test('B11 round 6 returned twice: a count pressed again after Back is a NEW arrival, though it is made at the position the first one had; a tab pressed inside the list (in place) and Back to the list keep their arrival', async () => {
  const p = started();
  p.press('jobs', { list: 'standing' });               // the count, from Today
  const first = p.H.arrival();
  assert(first, 'the list has no arrival');
  p.H.inPlace(); p.press('jobs', { list: 'standing', filter: 'done' });   // a tab pressed inside it: in place
  assert.strictEqual(p.H.arrival(), first, 'a tab pressed inside the list made a new arrival: the count would be applied again over the person\'s tab');
  p.press('jobcard', { id: 'j7' });                    // a card from the list
  await p.back();
  assert.strictEqual(p.route(), 'jobs');
  assert.strictEqual(p.H.arrival(), first, 'Back to the list did not find its own arrival: it would be opened as the count again');
  await p.back();
  assert.strictEqual(p.route(), 'today');
  const pos = p.here().pos;
  p.press('jobs', { list: 'standing' });               // the same count, pressed again
  assert.strictEqual(p.here().pos, pos + 1, 'the new step is not where the first list was: this check no longer tests the case');
  assert.notStrictEqual(p.H.arrival(), first, 'the count pressed again after Back is the SAME arrival as the first (' + p.H.arrival() + '), so the list keeps the tab or search the person left there');
});

/* ===================================================================================================== MUTANTS */
const MUTANTS = [
  ['Back that keeps a sheet pushes its entry back (round 5 as the audit found it)',
   "        toward(sheetAt || before, st);\n        V.askCloseSheet('back');",
   "        if (before) write('push', before);\n        V.askCloseSheet('back');", /^B[12]/],
  ['Back on a question pushes the entry back', "      try { V.answerNo(); } catch (err) { /* answered */ }\n      toward(sheetAt || before, st);",
   "      try { V.answerNo(); } catch (err) { /* answered */ }\n      if (before) write('push', before);", /^B(1|2|9)/],
  ['a popstate is the module\'s own by counting, not by where it arrives', "    if (expect.pos === null) return true;", '    return true;', /^B4/],
  ['a reload rewrites the sheet\'s entry as the screen\'s', '      if (here.sheet) offSheet();', "      if (here.sheet) { delete here.sheet; write('replace', here); }", /^B5/],
  ['a step with no touch since a Back is added', '    if (here.sheet || inPlaceNext || !touched) {', '    if (here.sheet || inPlaceNext) {', /^B6/],
  ['a sheet opened with no touch since a Back gets an entry', '    if (!touched) { sheetAt = copy(here); bare = true; return; }', '', /^B7/],
  ['a sheet with no entry: Back is not undone', "      if (took && ours(took) && !took.sheet) toward(took, st);", '', /^B7/],
  ['Forward onto a closed sheet\'s entry stays there', '    if (ours(st) && st.sheet) { offSheet(); return; }', '', /^B8/],
  ['the person\'s Back keeps the touch', '    touched = false;\n    var V = overlay();', '    var V = overlay();', /^B6/],
  ['a sign-out keeps the device\'s mark (the audit\'s break 02)', '  function signedOut() {\n    dropMark();', '  function signedOut() {', /^B10/],
  ['a place is named by its sign-in and position again (round 6 returned twice)', '      if (here.key) return String(here.key);\n', '', /^B11/],
  ['a tab pressed in place makes a new place', '      var keep = inPlaceNext && !here.sheet ? here.key : null;', '      var keep = null;', /^B11/],
];

let fails = 0;
async function runQueue(filter) {
  let red = 0;
  for (const t of QUEUE) {
    if (filter && !filter.test(t.name)) continue;
    try { await t.fn(); if (!filter) console.log('  ok  ' + t.name); } catch (e) {
      red++;
      if (!filter) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String((e && e.message) || e)); }
      else if (process.env.V2HB_WHY) console.log('        (red: ' + t.name.slice(0, 3) + String((e && e.message) || e).slice(0, 200) + ')');
    }
  }
  return red;
}
(async () => {
  await runQueue(null);
  const real = read('v2/history.js');
  for (const [what, from, to, which] of MUTANTS) {
    if (real.indexOf(from) < 0) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in v2/history.js, so it proves nothing'); continue; }
    PATCH = real.replace(from, to);
    const red = await runQueue(which);
    PATCH = null;
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.log('FAIL ' + ((e && e.stack) || e)); process.exitCode = 1; });
