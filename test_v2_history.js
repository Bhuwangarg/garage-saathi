/* Garage Saathi v2 -- round 5, the trail (v2/history.js): Back, reload and scroll on the tab's own history.
 * Run: node test_v2_history.js     Exits non-zero on any failure.
 *
 * The real v2/router.js and v2/history.js in a stub window whose `history` behaves as Chrome's does (measured 27 Nov,
 * evidence/round5/history-probe): pushState / replaceState / back, `state`, and a `popstate` that arrives a moment
 * after back() -- never during it -- carrying the state of the entry gone to; back() from the first entry leaves the
 * page (`left` counts it). A sheet and a question are stubs of the overlay's round-5 seam (V2.sheetOpen, askCloseSheet,
 * questionOpen, answerNo, onSheet). Each rule is broken once below (MUTANTS) and a check must go red.
 * The same in a real Chrome, with the browser's own Back: test_v2_back_browser.js.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
let PATCH = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SCREENS = { today: {}, jobs: {}, jobcard: { parent: 'jobs' }, buses: {}, duty: {}, people: {}, me: {} };

function page(opts) {
  opts = opts || {};
  const entries = [{ state: null, url: 'about:blank', foreign: true }, { state: null, url: '/' }];
  const h = { idx: 1, left: 0, pushes: 0, replaces: 0 };
  const listeners = {};
  const store = Object.assign({}, opts.store || {});
  const fire = (st) => setTimeout(() => (listeners.popstate || []).forEach((f) => f({ state: st })), 1);
  const history = {
    get state() { return entries[h.idx].state; },
    get length() { return entries.length; },
    pushState(st) { entries.splice(h.idx + 1); entries.push({ state: JSON.parse(JSON.stringify(st)), url: '/' }); h.idx++; h.pushes++; },
    replaceState(st) { entries[h.idx].state = JSON.parse(JSON.stringify(st)); h.replaces++; },
    back() {
      if (h.idx <= 0) return;
      h.idx--;
      if (entries[h.idx].foreign) { h.left++; return; }            // out of the app: no popstate in this page
      fire(entries[h.idx].state);
    },
    /* CHANGED ON PURPOSE, round 5 returned: the trail now undoes a Back it must not follow by moving FORWARD (it adds
     * nothing to the history; the audit's item 1), so the stub history moves forward and by more than one as well. */
    forward() { this.go(1); },
    go(d) {
      const to = h.idx + d;
      if (!d || to < 0 || to >= entries.length) return;
      h.idx = to;
      if (entries[to].foreign) { h.left++; return; }
      fire(entries[to].state);
    },
    scrollRestoration: 'auto',
  };
  const sheet = { open: false, asked: [], keep: false, closedBy: [] };
  const question = { open: false, no: 0 };
  let sheetHear = null;
  const V2 = {
    sheetOpen: () => sheet.open,
    // CHANGED ON PURPOSE, round 5 returned: the trail asks whether the sheet holds something before Back (v2/history.js
    // onPop); `keep` is that here, as before: something entered, and the person keeps entering.
    sheetHolds: () => sheet.open && sheet.keep,
    askCloseSheet: (how) => { sheet.asked.push(how); if (sheet.keep) return Promise.resolve(false); sheet.open = false; sheet.closedBy.push(how); if (sheetHear) sheetHear('close', how); return Promise.resolve(true); },
    questionOpen: () => question.open,
    answerNo: () => { question.open = false; question.no++; },
    onSheet: (fn) => { sheetHear = fn; },
  };
  const scrolls = [];
  const w = {
    Math, JSON, Promise, Object, Array, String, Number, Boolean, Error, Date, console,
    history, V2,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    _fire: (type) => (listeners[type] || []).forEach((f) => f({ type })),
    scrollTo: (x, y) => { scrolls.push(y); w.pageYOffset = y; }, pageYOffset: 0, document: { documentElement: { scrollTop: 0 } },
    Caps: { SCREENS, holds: () => true },
    S: { user: { id: 'u-sup', role: 'supervisor' } },
  };
  w.window = w; w.self = w;
  const touch = () => w._fire('mousedown');              // a press: what the trail counts as a touch
  const ctx = vm.createContext(w);
  vm.runInContext(read('v2/router.js'), ctx, { filename: 'v2/router.js' });
  vm.runInContext(PATCH['history.js'] || read('v2/history.js'), ctx, { filename: 'v2/history.js' });
  const R = ctx.Router, H = ctx.GsHistory;
  Object.keys(SCREENS).forEach((id) => R.register(id, { render: () => '' }));
  const p = { R, H, h, entries, store, sheet, question, scrolls, w,
    here: () => entries[h.idx].state,
    states: () => entries.slice(1, h.idx + 1).map((e) => e.state && (e.state.id || 'none') + (e.state.sheet ? '+sheet' : '')),
    back: async () => { history.back(); await sleep(15); },
    /* CHANGED ON PURPOSE, round 5 returned: a sheet opens from a press, and the press is now part of the rule -- an entry
     * is added only after a touch since the browser last moved the tab (the audit's item 1; test_v2_history_back.js). */
    openSheet: () => { touch(); sheet.open = true; if (sheetHear) sheetHear('open', null); },
    closeSheetByApp: async () => { sheet.open = false; if (sheetHear) sheetHear('close', 'app'); await sleep(15); },
    closeSheetByAppNow: () => { sheet.open = false; if (sheetHear) sheetHear('close', 'app'); },
    signIn: (uid, fresh) => { w.S.user = { id: uid, role: 'supervisor' }; H.signedIn(w.S.user, fresh); },
    fire: (type) => w._fire(type),
    touch,
  };
  return p;
}
// A page started and a person signed in from the door, landed on Today. CHANGED ON PURPOSE, round 5 returned: the sign-in
// is the PIN pad's presses, so the person has touched the page (an entry is added only after a touch).
function started(opts) {
  const p = page(opts);
  p.H.start();
  p.touch();
  p.signIn('u-sup', true);
  p.R.go('today');
  return p;
}

const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

test('H1 a sign-in from the door lands in place (no step), a nav move is a step, and the place left keeps how far down it was', async () => {
  const p = started();
  assert.deepStrictEqual(p.states(), ['today'], 'after the landing the trail is ' + JSON.stringify(p.states()));
  assert.strictEqual(p.here().n, 0, 'the first place is not n 0');
  p.w.pageYOffset = 640;
  p.R.go('jobs');
  assert.deepStrictEqual(p.states(), ['today', 'jobs'], 'a nav move added no step: ' + JSON.stringify(p.states()));
  assert.strictEqual(p.here().n, 1);
  assert.strictEqual(p.entries[1].state.y, 640, 'the place left did not keep its scroll: ' + JSON.stringify(p.entries[1].state));
});

test('H2 Back to a place of this sign-in goes there through the router, adds nothing, and scrolls back to where it was once drawn', async () => {
  const p = started();
  p.w.pageYOffset = 900;                                 // Today, scrolled down
  p.R.go('jobs');
  p.w.pageYOffset = 0;                                   // Jobs, at its top
  p.R.go('jobcard', { id: 'j7' });
  await p.back();
  assert.strictEqual(p.R.current().id, 'jobs', 'Back from the card went to ' + p.R.current().id);
  assert.strictEqual(p.h.pushes, 2, 'Back added an entry: ' + p.h.pushes + ' pushes');
  p.H.drawn();
  assert.strictEqual(p.w.pageYOffset, 0, 'Back to Jobs, left at its top, is at ' + p.w.pageYOffset);
  await p.back();
  assert.strictEqual(p.R.current().id, 'today', 'Back from Jobs went to ' + p.R.current().id);
  p.H.drawn();
  assert.strictEqual(p.w.pageYOffset, 900, 'Back to Today, left 900 px down, is at ' + p.w.pageYOffset);
  await p.back();
  assert.strictEqual(p.h.left, 1, 'Back from the first place did not leave the app');
});

// CHANGED ON PURPOSE, round 5 returned (the name): the kept sheet's entry is gone forward to again, never pushed again.
test('H3 Back with a sheet open closes the sheet first and leaves the screen; with a sheet that stays the tab goes forward to its entry again', async () => {
  const p = started();
  p.R.go('jobs');
  p.R.go('jobcard', { id: 'j7' });
  p.openSheet();
  assert.deepStrictEqual(p.states(), ['today', 'jobs', 'jobcard', 'jobcard+sheet'], 'a sheet added no entry: ' + JSON.stringify(p.states()));
  await p.back();
  assert.deepStrictEqual(p.sheet.closedBy, ['back'], 'Back did not close the sheet: ' + JSON.stringify(p.sheet));
  assert.strictEqual(p.R.current().id, 'jobcard', 'Back with a sheet open moved the screen to ' + p.R.current().id);
  p.openSheet();
  p.sheet.keep = true;                                  // something entered, and the person keeps entering
  await p.back();
  assert(p.sheet.open, 'the kept sheet closed');
  assert.deepStrictEqual(p.states(), ['today', 'jobs', 'jobcard', 'jobcard+sheet'], 'the kept sheet lost its entry: ' + JSON.stringify(p.states()));
});

test('H4 a sheet the app closes takes its own entry off, and the Back that causes moves nothing', async () => {
  const p = started();
  p.R.go('jobs');
  p.openSheet();
  await p.closeSheetByApp();
  assert.deepStrictEqual(p.states(), ['today', 'jobs'], 'the closed sheet left an entry: ' + JSON.stringify(p.states()));
  assert.strictEqual(p.R.current().id, 'jobs', 'taking the sheet\'s entry off moved the screen to ' + p.R.current().id);
  await p.back();
  assert.strictEqual(p.R.current().id, 'today', 'one Back after a saved sheet did not go back a screen');
});

test('H4b a save that closes its sheet and opens another screen at once: the move is a step of its own, and Back comes back', async () => {
  const p = started();
  p.R.go('jobs');
  p.openSheet();                                         // the new-card sheet
  // The save: the app closes the sheet and opens the new card in the same breath.
  p.closeSheetByAppNow();
  p.R.go('jobcard', { id: 'j-new' });
  await sleep(30);
  assert.deepStrictEqual(p.states(), ['today', 'jobs', 'jobcard'], 'the trail after a save that opened the card: ' + JSON.stringify(p.states()));
  assert.strictEqual(p.R.current().id, 'jobcard');
  await p.back();
  assert.strictEqual(p.R.current().id, 'jobs', 'Back from the new card went to ' + p.R.current().id);
});

test('H14 a screen opened after the person scrolled the one before opens at its top', async () => {
  const p = started();
  p.H.drawn();
  p.R.go('jobs');
  p.H.drawn();                                           // the frame draws Jobs
  p.w.pageYOffset = 1600;                                // the person scrolled the list
  p.R.go('jobcard', { id: 'j9' });
  p.H.drawn();
  assert.strictEqual(p.w.pageYOffset, 0, 'the card opened at ' + p.w.pageYOffset);
});

test('H5 after a sign-out and another sign-in, Back reaches nothing of the first person: it walks past and leaves the app', async () => {
  const p = started();
  p.R.go('jobs');
  p.R.go('jobcard', { id: 'j7' });
  p.H.signedOut();
  p.signIn('u-owner', true);
  p.R.go('today');
  await p.back();
  await sleep(40);
  assert.strictEqual(p.R.current().id, 'today', 'Back stepped into the first person\'s ' + p.R.current().id);
  assert.strictEqual(p.h.left, 1, 'Back did not walk out of the app past the first person\'s entries (left ' + p.h.left + ')');
});

test('H6 a reload on a place of this sign-in comes back to it; on another sign-in\'s it starts at the door', async () => {
  const p = started();
  p.R.go('jobs');
  p.R.go('jobcard', { id: 'j7' });
  p.H._reset();
  const at = JSON.parse(JSON.stringify(p.H.start()));
  assert.deepStrictEqual(at && { id: at.id, params: at.params, userId: at.userId }, { id: 'jobcard', params: { id: 'j7' }, userId: 'u-sup' }, 'the reload came back to ' + JSON.stringify(at));
  p.store.v2SignMark = JSON.stringify({ user: 'u-sup', mark: 'another' });
  p.H._reset();
  assert.strictEqual(p.H.start(), null, 'a reload onto another sign-in\'s entry came back to it');
});

test('H7 a sheet does not survive a reload: its screen does', async () => {
  const p = started();
  p.R.go('jobcard', { id: 'j7' });
  p.openSheet();
  p.H._reset();
  const at = p.H.start();
  assert(at && at.id === 'jobcard', 'the reload came back to ' + JSON.stringify(at));
  assert(!p.here().sheet, 'the entry still says a sheet is open: ' + JSON.stringify(p.here()));
});

test('H8 a back control goes Back when there is a place behind, and otherwise to its parent in place, never out of the app', async () => {
  const p = started();
  p.R.go('jobcard', { id: 'j7' });
  p.H.up(() => p.R.back());
  await sleep(15);
  assert.strictEqual(p.R.current().id, 'today', 'the card\'s arrow did not go back to Today, where it was opened from: ' + p.R.current().id);
  const q = page();
  q.H.start(); q.touch(); q.signIn('u-sup', true);
  q.R.go('jobcard', { id: 'j7' });                       // the first place (a reload into the card, say)
  q.H.up(() => q.R.back());
  await sleep(15);
  assert.strictEqual(q.R.current().id, 'jobs', 'with nothing behind, the arrow went to ' + q.R.current().id);
  assert.strictEqual(q.h.left, 0, 'the arrow left the app');
  assert.deepStrictEqual(q.states(), ['jobs'], 'the arrow\'s fallback added a step: ' + JSON.stringify(q.states()));
});

test('H9 a move a screen marks in place (a tab inside it) rewrites the entry: Back leaves the screen', async () => {
  const p = started();
  p.R.go('duty', { tab: 'tonight' });
  p.H.inPlace(); p.R.go('duty', { tab: 'tonight', entry: 1 });
  p.H.inPlace(); p.R.go('duty', { tab: 'lookup' });
  assert.deepStrictEqual(p.states(), ['today', 'duty'], 'tabs inside one screen became steps: ' + JSON.stringify(p.states()));
  await p.back();
  assert.strictEqual(p.R.current().id, 'today', 'Back from Duty went to ' + JSON.stringify(p.R.current()));
});

test('H10 the same screen and record again is not a step', async () => {
  const p = started();
  p.R.go('jobs');
  p.R.go('jobs');
  p.R.go('jobs', null);
  assert.deepStrictEqual(p.states(), ['today', 'jobs'], JSON.stringify(p.states()));
});

test('H11 a move made while a sheet\'s entry is on top (More, then a screen) takes that entry\'s place, and the sheet\'s close then takes nothing off', async () => {
  const p = started();
  p.R.go('jobs');
  p.openSheet();                                         // More
  p.R.go('people');
  await p.closeSheetByApp();
  assert.deepStrictEqual(p.states(), ['today', 'jobs', 'people'], JSON.stringify(p.states()));
  assert.strictEqual(p.R.current().id, 'people');
  await p.back();
  assert.strictEqual(p.R.current().id, 'jobs', 'Back from a screen chosen under More went to ' + p.R.current().id);
});

// CHANGED ON PURPOSE, round 5 returned: "puts the entry back" was a push in answer to a Back (the audit's item 1); the
// tab now goes forward to the entry again. The trail it ends with is the same, which is what this checks.
test('H12 Back while a question is up answers it No and the tab goes forward to the sheet\'s entry again', async () => {
  const p = started();
  p.R.go('jobs');
  p.openSheet();
  p.question.open = true;
  await p.back();
  assert.strictEqual(p.question.no, 1, 'the question was not answered No');
  assert(p.sheet.open, 'the sheet under the question closed');
  assert.deepStrictEqual(p.states(), ['today', 'jobs', 'jobs+sheet'], JSON.stringify(p.states()));
});

test('H13 the PIN after a session ran out keeps the trail: the places before it are still Back\'s', async () => {
  const p = started();
  p.R.go('jobs');
  p.R.go('jobcard', { id: 'j7' });
  p.signIn('u-sup', false);                              // expire() -> the PIN pad -> the same person (resumeAt)
  p.R.go('jobcard', { id: 'j7' });
  await p.back();
  assert.strictEqual(p.R.current().id, 'jobs', 'after the PIN, Back went to ' + p.R.current().id);
});

/* ===================================================================================================== MUTANTS */
const MUTANTS = [
  /* CHANGED ON PURPOSE, round 5 returned: the breaks below follow v2/history.js's new text (entries carry their position;
   * Back is undone by moving forward; a popstate of the module's own is known by where it arrives). Each breaks the
   * same rule as before. */
  ['the first place is pushed, not written in place', "      write('replace', placeFor(snap, 0, 0));\n      want(0);\n      return;", "      write('push', placeFor(snap, 0, 0));\n      want(0);\n      return;", /^H1/],
  ['the place left keeps no scroll', '    left.y = scrollY();', '', /^H[12]/],
  ['Back makes a new entry', '    var before = here;\n    here = st;', '    var before = here;', /^H2/],
  ['a step keeps the scroll of the screen before', "    write('push', placeFor(snap, here.n + 1, next(here)));\n    want(0);", "    write('push', placeFor(snap, here.n + 1, next(here)));", /^H14/],
  ['a sheet adds no entry', "    write('push', st);\n    sheetAt = copy(st);", "    sheetAt = copy(st);", /^H3/],
  ['a kept sheet does not get its entry back', "        toward(sheetAt || before, st);\n        V.askCloseSheet('back');", "        V.askCloseSheet('back');", /^H3/],
  ['a sheet the app closes leaves its entry', "    own(p === null ? null : p - 1, here, -1);", '', /^H4/],
  ['the popstate a sheet\'s close causes is followed', "    if (mine(st)) { expect = null; here = st; settle(); return; }", '    if (false) { expect = null; here = st; settle(); return; }', /^H4b/],
  ['a move made while the sheet\'s entry goes off is written at once', "    if (expect) { queued = { id: snap.id, params: snap.params }; return; }", '', /^H4b/],
  ['another sign-in\'s entry is ours', '    return !!(st && st.gs2 === 1 && m && st.mark === m.mark && st.user === m.user && st.id);', '    return !!(st && st.gs2 === 1 && st.id);', /^H[56]/],
  ['Back stops at an entry it may not use', "    // Not ours: walk past it. From the first place of a sign-in this is what leaves the app.\n    try { hist().back(); } catch (err) { /* nothing behind */ }", '', /^H5/],
  ['a reload does not come back', "      return { userId: String(st.user), id: st.id, params: st.params == null ? null : copy(st.params) };", '      return null;', /^H[67]/],
  ['a sheet survives a reload', "      if (here.sheet) offSheet();", '      if (false) offSheet();', /^H7/],
  ['a back control always goes Back', "    if (here && ours(here) && !here.sheet && here.n > 0) {", '    if (here) {', /^H8/],
  ['a back control\'s fallback is a step', "    inPlaceNext = true;\n    var ok = typeof fallback === 'function' ? fallback() : false;", "    var ok = typeof fallback === 'function' ? fallback() : false;", /^H8/],
  ['in place is a step', '    if (here.sheet || inPlaceNext || !touched) {', '    if (here.sheet || !touched) {', /^H9/],
  ['the same screen again is a step', "    if (here && ours(here) && here.id === snap.id && same(here.params, snap.params)) { inPlaceNext = false; return; }", '', /^H10/],
  ['a question is not answered by Back', "    if (asked(V, 'questionOpen')) {", '    if (false) {', /^H12/],
  ['the PIN after a session ran out starts a new trail', "    if (fresh || !m || m.user !== String(user.id)) { makeMark(user.id); landing = true; }", '    makeMark(user.id); landing = true;', /^H13/],
];

let fails = 0;
async function runQueue(filter) {
  let red = 0;
  for (const t of QUEUE) {
    if (filter && !filter.test(t.name)) continue;
    try { await t.fn(); if (!filter) console.log('  ok  ' + t.name); } catch (e) {
      red++;
      if (!filter) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message || e)); }
      else if (process.env.V2H_WHY) console.log('        (red: ' + t.name.slice(0, 3) + String(e && e.message || e).slice(0, 200) + ')');
    }
  }
  return red;
}
async function main() {
  await runQueue(null);
  const real = read('v2/history.js');
  for (const [what, from, to, which] of MUTANTS) {
    if (real.indexOf(from) < 0) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in v2/history.js, so it proves nothing'); continue; }
    PATCH = { 'history.js': real.replace(from, to) };
    const red = await runQueue(which);
    PATCH = {};
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exitCode = fails ? 1 : 0;
}
main().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
