/* Tests for next/sheets/breakdown.js: the sheet `breakdown`, the bus sheet's Breakdowns group and the words the Inbox uses.
 * Run: node test_next_breakdown.js   (needs no browser; exits non-zero on any failure). NEXTBD_ROOT=<a copy of the tree>
 * runs it against that copy. The same paths walked by a person, on a real server: test_next_supply_browser.js. The Inbox
 * row itself is held in test_next_owner.js.
 *
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 11. What this file holds:
 *   1. a breakdown saved is the old app's record with the time it was written, an empty odometer or hours is null, and
 *      nothing but `breakdowns` is written: the bus's own odometer never moves (C19)
 *   2. a breakdown already logged is saved by its changed fields alone, onto the record as it stands at that moment
 *   3. what cannot be saved is said under its box, and what was typed stays, also when the write fails; a save tried again
 *      is the same breakdown; a second tap while saving does nothing
 *   4. the job card made for it, or the open one it led to, is linked by its number after the sheet has closed (C3)
 *   5. the bus sheet's group: 90 days, 20 rows, the badge, "Not sent yet", and nothing called none while it is arriving
 *   6. only a login that may log one sees any of it (C22), odd records draw no NaN, and every bd word has Hindi (C17) */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = process.env.NEXTBD_ROOT || __dirname, NEXT = path.join(ROOT, 'next'), V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

/* ------------------------------------------------------------------ the page's globals, as index.html loads them */
global.W = require(path.join(NEXT, 'words.js'));
const REGISTERED = {}, realRegister = global.W.register;
global.W.register = function (o) { Object.keys(o).forEach((k) => { REGISTERED[k] = o[k]; }); return realRegister.call(global.W, o); };
/* the sh words are app.js's; the frame is not loaded here, so its own text is read for them */
(fs.readFileSync(path.join(NEXT, 'app.js'), 'utf8').match(/^\s*sh\w+: \{ en: .*\}/gm) || []).forEach((l) => realRegister.call(global.W, new Function('return {' + l + '}')()));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
['fmt', 'Night', 'Odo', 'Cost', 'Outside', 'Seats', 'Caps'].forEach((n) => { global[n] = require(path.join(V2, n.toLowerCase() + '.js')); });
global.S = { user: null, cache: {} };
const reg = { sheets: {}, controls: {} };
global.App = { screen() {}, defineSheet(n, fn, c) { reg.sheets[n] = fn; reg.controls[n] = c; }, slot() {} };
[['NextToday', 'screens/today'], ['NextInbox', 'screens/inbox'], ['NextMoney', 'screens/money'], ['NextFleet', 'screens/fleet'], ['NextYard', 'screens/yard'], ['NextJob', 'screens/jobcard'], ['NextBreakdown', 'sheets/breakdown']]
  .forEach(([g, f]) => { global[g] = require(path.join(NEXT, f + '.js')); });
const B = global.NextBreakdown, W = global.W;
const first = require('./next_first_copy.js');

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 7, 14, 20, 30).getTime();
const USERS = [{ id: 'u-sup', name: 'Test Supervisor' }, { id: 'u-o', name: 'Test Owner' }];
const BUSES = [{ id: 'b1', regNo: 'XX00 BD 0001', odometer: 412000 }];
const bd = (id, o) => Object.assign({ id, busId: 'b1', system: 'brakes', description: 'pedal went soft', at: NOW - 2 * DAY, place: '', odometer: null, downtimeHours: null, towed: false, jobId: null, reportedBy: 'u-sup' }, o);

/* ------------------------------------------------------------------ a stand-in for the page */
const toasts = [], asked = [];
let answer = true, online = true, painted = [];
Kit.toast = (s) => { toasts.push(s); };
Kit.dialog = (o) => { asked.push(o.title); return Promise.resolve(answer); };
Object.defineProperty(global, 'navigator', { configurable: true, value: { get onLine() { return online; } } });
global.document = { querySelectorAll: () => painted, documentElement: {} };
const text = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tick = (ms) => new Promise((go) => setTimeout(go, ms || 0));

/* the cache, the device's database under it (writes land in both, as DB.put and Cache.load do) and what a sheet is handed */
function world(role, stores, o) {
  o = o || {};
  const db = JSON.parse(JSON.stringify(stores)), w = { db, tried: [], writes: [], opened: [], fail: false, hold: null };
  global.S.user = { id: 'u-sup', role }; global.S.cache = Object.assign({}, stores);
  global.DB = { get: (s, id) => Promise.resolve(JSON.parse(JSON.stringify((db[s] || []).filter((r) => r.id === id)[0] || null))) };
  toasts.length = 0; asked.length = 0; painted = []; answer = true; online = true;
  w.ctx = Object.assign({
    user: global.S.user, role, can: (c) => global.Caps.can(role, c), now: () => NOW, rows: (n) => global.S.cache[n] || [], desk: false, redraw() {},
    load: () => Promise.resolve(), arriving: () => '',
    open(name, args) { w.opened.push({ name, args }); },
    write(s, r) {
      const go = () => {
        w.tried.push(r.id);
        if (w.fail) return Promise.reject(new Error('full'));
        w.writes.push([s, JSON.parse(JSON.stringify(r))]);
        db[s] = (db[s] || []).filter((x) => x.id !== r.id).concat([JSON.parse(JSON.stringify(r))]);
        global.S.cache[s] = db[s];
        return Promise.resolve(r);
      };
      return w.hold ? w.hold.then(go) : go();
    }
  }, o);
  return w;
}
/* A sheet opened as the host opens one. The element answers for the boxes its html has, with what they were drawn with. */
function open(w, args) {
  const spec = reg.sheets.breakdown(args, w.ctx), s = { spec, html: '', boxes: {}, input: [], isDirty: false, closed: false, foot: { className: '', innerHTML: '', parentNode: null } };
  const decode = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  function box(id) {
    if (s.boxes[id]) return s.boxes[id];
    const tag = new RegExp('<(\\w+)[^>]*\\bid="' + id + '"[^>]*>').exec(s.html);
    if (!tag) return null;
    const v = /\bvalue="([^"]*)"/.exec(tag[0]), ta = tag[1] === 'textarea' ? new RegExp('id="' + id + '"[^>]*>([^<]*)<').exec(s.html) : null;
    const at = {};
    const b = { id, value: decode(ta ? ta[1] : v ? v[1] : ''), checked: / checked/.test(tag[0]), hidden: / hidden/.test(tag[0]), textContent: '', setAttribute(k, x) { at[k] = x; }, removeAttribute(k) { delete at[k]; }, at, focus() { s.focused = id; }, querySelector: () => null };
    Object.defineProperty(b, 'innerHTML', { get: () => b.inner, set: (h) => { b.inner = h; s.parts = s.parts || {}; s.parts[id] = h; } });
    s.boxes[id] = b;
    return b;
  }
  s.box = box;
  const el = { addEventListener(t, f) { if (t === 'input') s.input.push(f); }, contains: () => true, appendChild() {}, focus() {}, scrollTop: 0,
    querySelector(q) { return q[0] === '#' ? box(q.slice(1)) : q === '.k-sheet-act' ? s.foot : { focus() {}, scrollTop: 0 }; } };
  s.el = el;
  s.html = spec.body;
  s.h = { el, update(h) { s.html = h; s.boxes = {}; s.parts = {}; }, dirty(on) { if (on !== undefined) s.isDirty = !!on; return s.isDirty; }, close() { s.closed = true; } };
  if (spec.onOpen) spec.onOpen(s.h);
  /* what a person sees: the body with its redrawn parts, and the foot */
  s.see = () => text(s.html.replace(/<div id="bd-top">[\s\S]*?(?=<p class="fl-lab-t")/, (m) => (s.parts && s.parts['bd-top'] !== undefined ? s.parts['bd-top'] : m)));
  s.type = (id, v) => { const b = box(id); if (typeof v === 'boolean') b.checked = v; else b.value = v; s.isDirty = true; s.input.forEach((f) => f({ target: b })); };
  s.tap = (act, a) => { el.__kitActs[act]({ args: a, getAttribute: () => null }, {}); return tick(5); };
  s.err = (id) => { const b = box(id); return b.hidden ? '' : b.textContent; };
  return s;
}

/* ================================================================== 1. a new one */
test('the supervisor types what happened, picks what failed and saves: the old app\'s record, and only a breakdown is written (C19)', async () => {
  const w = world('supervisor', { breakdowns: [], jobcards: [], users: USERS, buses: BUSES });
  const s = open(w, { busId: 'b1' });
  assert.ok(s.see().indexOf('XX00 BD 0001') >= 0, 'which bus');
  assert.ok(/aria-disabled="true"/.test(s.foot.innerHTML) && text(s.foot.innerHTML).indexOf('Type what happened') >= 0, 'Save says what it needs');
  assert.strictEqual(s.box('bd-day').value, '2026-12-07');
  assert.strictEqual(s.box('bd-time').value, '14:20');
  await s.tap('bdSys', 'brakes');
  assert.strictEqual(s.isDirty, true, 'a chip is something typed');
  s.type('bd-what', '  pedal went soft near Shahpura ');
  s.type('bd-time', '09:05'); s.type('bd-place', 'NH48'); s.type('bd-odo', '4,12,345'); s.type('bd-hours', '6.5'); s.type('bd-towed', true);
  assert.ok(!/aria-disabled/.test(s.foot.innerHTML), 'Save can be tapped');
  await s.tap('bdSave');
  assert.strictEqual(w.writes.length, 1, 'one write: ' + JSON.stringify(w.writes));
  const [store, r] = w.writes[0];
  assert.strictEqual(store, 'breakdowns');
  assert.ok(/^bd-/.test(r.id));
  delete r.id;
  assert.deepStrictEqual(r, { busId: 'b1', system: 'brakes', description: 'pedal went soft near Shahpura', at: new Date(2026, 11, 7, 9, 5).getTime(), place: 'NH48',
    odometer: 412345, downtimeHours: 6.5, towed: true, jobId: null, reportedBy: 'u-sup', createdAt: NOW });
  assert.strictEqual(w.db.buses[0].odometer, 412000, 'the bus keeps its own reading');
  assert.deepStrictEqual(toasts, ['Breakdown saved']);
  /* the sheet stays, as the breakdown just logged */
  assert.strictEqual(s.isDirty, false);
  assert.strictEqual(s.closed, false);
  assert.ok(/Logged by Test Supervisor, /.test(s.see()) && s.see().indexOf('Make the job card for this') >= 0, s.see());
  assert.ok(text(s.foot.innerHTML).indexOf('Save the changes') >= 0 && text(s.foot.innerHTML).indexOf('Nothing has changed.') >= 0);
});

test('nothing chosen is Other, a blank odometer or hours is null, a chip tapped twice is off again', async () => {
  const w = world('owner', { breakdowns: [], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { busId: 'b1' });
  await s.tap('bdSys', 'engine'); await s.tap('bdSys', 'engine');
  assert.strictEqual(s.isDirty, false, 'as it began');
  s.type('bd-what', 'x');
  await s.tap('bdSave');
  const r = w.writes[0][1];
  assert.deepStrictEqual([r.system, r.odometer, r.downtimeHours, r.towed, r.place], ['other', null, null, false, '']);
});

test('with no signal it is saved on the phone and says so', async () => {
  const w = world('supervisor', { breakdowns: [], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { busId: 'b1' });
  online = false; s.type('bd-what', 'x'); await s.tap('bdSave');
  assert.deepStrictEqual(toasts, [W.t('shSavedPhone')]);
});

/* ================================================================== 2. one already logged */
test('a change to a breakdown writes the changed field alone, onto the record as it stands now', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1', { odometer: 0, downtimeHours: 0, v1field: 'kept' })], jobcards: [], users: USERS, buses: BUSES });
  const s = open(w, { id: 'x1' });
  assert.deepStrictEqual([s.box('bd-odo').value, s.box('bd-hours').value], ['', ''], "the old app's 0 is an empty box");
  /* somebody links a card and corrects the place on another phone while this is open */
  Object.assign(w.db.breakdowns[0], { jobId: 'j9', place: 'Kotputli' });
  s.type('bd-hours', '5');
  await s.tap('bdSave');
  assert.deepStrictEqual(w.writes, [['breakdowns', bd('x1', { odometer: 0, downtimeHours: 5, v1field: 'kept', jobId: 'j9', place: 'Kotputli' })]]);
  assert.deepStrictEqual(toasts, ['Changes saved']);
});
test('typed and typed back is nothing changed: Save waits and the X does not ask', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1')], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { id: 'x1' });
  s.type('bd-place', 'A');
  assert.strictEqual(s.isDirty, true);
  s.type('bd-place', '');
  assert.strictEqual(s.isDirty, false);
  assert.ok(text(s.foot.innerHTML).indexOf('Nothing has changed.') >= 0);
  s.type('bd-what', ' ');
  assert.ok(text(s.foot.innerHTML).indexOf('Type what happened') >= 0, 'and it cannot be emptied');
});

/* ================================================================== 3. what cannot be saved */
test('each box that cannot be saved says why under it, all at once, and nothing is written', async () => {
  const w = world('supervisor', { breakdowns: [], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { busId: 'b1' });
  s.type('bd-what', 'x'); s.type('bd-time', '14:21'); s.type('bd-odo', '41.5'); s.type('bd-hours', '721');
  await s.tap('bdSave');
  assert.deepStrictEqual([s.err('bd-e-when'), s.err('bd-e-odo'), s.err('bd-e-hours')], ['That time is later than now.', 'Type the km as a whole number.', 'Type the hours as a number.']);
  assert.strictEqual(s.focused, 'bd-day');
  assert.strictEqual(w.writes.length, 0);
  assert.strictEqual(s.box('bd-odo').value, '41.5', 'what was typed stays');
  s.type('bd-time', '14:20'); s.type('bd-odo', '४१२'); s.type('bd-hours', '720');
  await s.tap('bdSave');
  assert.deepStrictEqual([w.writes[0][1].odometer, w.writes[0][1].downtimeHours], [412, 720], 'the minute it is now, Hindi digits and 720 hours are all right');
});
test('the numbers: what is read and what is refused', () => {
  const base = B.formOf(null, NOW), r = (k, v) => B.readForm(Object.assign({}, base, { what: 'x', [k]: v }), base, null, NOW);
  [['1', 1], [' 4 12 345 ', 412345], ['', null]].forEach(([v, n]) => assert.strictEqual(r('odo', v).set.odometer, n, v));
  ['0', '-5', '1e5', 'abc', '12km', '9'.repeat(12)].forEach((v) => assert.strictEqual(r('odo', v).bad.odo, 'bdBadOdo', v));
  [['0', 0], ['.5', 0.5], ['6.', 6], ['', null]].forEach(([v, n]) => assert.strictEqual(r('hours', v).set.downtimeHours, n, v));
  ['-1', '720.5', '6h', '1e2', '1.2.3', '.'].forEach((v) => assert.strictEqual(r('hours', v).bad.hours, 'bdBadHours', v));
  /* a box of the When group left empty, or a year half typed, keeps what it began with */
  assert.strictEqual(r('day', '').set.at, new Date(2026, 11, 7, 14, 20).getTime());
  assert.strictEqual(r('day', '0026-12-01').set.at, new Date(2026, 11, 7, 14, 20).getTime());
});
test('a write that fails says so, keeps what was typed, and the next try is the same breakdown; a second tap while saving does nothing', async () => {
  const w = world('supervisor', { breakdowns: [], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { busId: 'b1' });
  s.type('bd-what', 'clutch'); w.fail = true;
  await s.tap('bdSave');
  assert.deepStrictEqual(toasts, [W.t('shNotSaved')]);
  assert.strictEqual(s.box('bd-what').value, 'clutch');
  assert.strictEqual(s.isDirty, true);
  w.fail = false;
  let go; w.hold = new Promise((r) => { go = r; });
  s.tap('bdSave'); s.tap('bdSave'); await tick();
  assert.ok(/aria-disabled="true"/.test(s.foot.innerHTML) && text(s.foot.innerHTML).indexOf(W.t('shSaving')) >= 0, 'it says it is saving');
  s.type('bd-place', 'typed while saving');
  go(); await tick(5);
  assert.strictEqual(w.writes.length, 1);
  assert.strictEqual(s.box('bd-place').value, 'typed while saving', 'and what was typed meanwhile stays, unsaved');
  assert.strictEqual(s.isDirty, true);
  w.hold = null;
  await s.tap('bdSave');
  assert.strictEqual(w.tried.length, 3);
  assert.ok(w.tried.every((id) => id === w.tried[0]), 'the try that failed and the one that did not are one breakdown: ' + w.tried);
  assert.strictEqual(w.db.breakdowns.length, 1);
});
test('a breakdown that went while it was open says so, and what was typed stays', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1')], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { id: 'x1' });
  w.db.breakdowns[0]._deleted = true; s.type('bd-what', 'more words'); await s.tap('bdSave');
  assert.deepStrictEqual([toasts, w.writes.length, s.box('bd-what').value], [['This breakdown is no longer here.'], 0, 'more words']);
});

/* ================================================================== 4. its job card */
test('Make the job card for this: the new card is handed the bus, the words and High, and its number is written on the breakdown (C3)', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1')], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { id: 'x1' });
  await s.tap('bdMakeJob');
  assert.strictEqual(s.closed, true, 'it closes, and the form takes its place');
  await tick(320);
  assert.strictEqual(w.opened.length, 1);
  const o = w.opened[0];
  assert.deepStrictEqual([o.name, o.args.busId, o.args.problem, o.args.priority], ['newJob', 'b1', 'Brakes: pedal went soft', 'high']);
  /* the place was corrected meanwhile: it stays */
  w.db.breakdowns[0].place = 'Kotputli';
  painted = [{ getAttribute: () => 'b1', innerHTML: '' }];
  w.db.jobcards = [{ id: 'j1', busId: 'b1', problem: 'Brakes' }]; global.S.cache.jobcards = w.db.jobcards;
  o.args.onDone('j1'); await tick(5);
  assert.deepStrictEqual(w.writes, [['breakdowns', bd('x1', { place: 'Kotputli', jobId: 'j1' })]]);
  assert.ok(/Job card/.test(text(painted[0].innerHTML)) && !/No job card/.test(text(painted[0].innerHTML)), 'the bus sheet under it says so');
});
test('a card somebody else linked meanwhile stays; one that is gone is replaced; the same number is not written twice', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1', { jobId: 'j1' }), bd('x2', { jobId: 'j-gone' })], jobcards: [{ id: 'j1' }, { id: 'j-gone', _deleted: true }], users: USERS, buses: BUSES });
  await B.linkCard(w.ctx, 'x1', 'j2'); await B.linkCard(w.ctx, 'x1', 'j1'); await B.linkCard(w.ctx, 'nobody', 'j2');
  assert.strictEqual(w.writes.length, 0);
  await B.linkCard(w.ctx, 'x2', 'j2');
  assert.strictEqual(w.db.breakdowns.filter((b) => b.id === 'x2')[0].jobId, 'j2');
  w.fail = true; await B.linkCard(w.ctx, 'x2', 'j3'); assert.deepStrictEqual(toasts, [W.t('shNotSaved')], 'a link that could not be written says so');
});
test('typing that would be lost is asked about first', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1')], jobcards: [], users: USERS, buses: BUSES }), s = open(w, { id: 'x1' });
  s.type('bd-place', 'half typed'); answer = false;
  await s.tap('bdMakeJob');
  assert.deepStrictEqual([asked.length, s.closed], [1, false]);
});
test('with a card, the card is a row that opens it; with the number of a card that is gone, there is none', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1', { jobId: 'j1' }), bd('x2', { jobId: 'j-gone' })], jobcards: [{ id: 'j1', problem: 'Brake shoes' }], users: USERS, buses: BUSES });
  const s = open(w, { id: 'x1' });
  assert.ok(/Job card Brake shoes/.test(s.see()) && s.see().indexOf('Make the job card') < 0, s.see());
  await s.tap('bdJob', 'j1');
  assert.deepStrictEqual(w.opened[0], { name: 'job', args: { id: 'j1' } });
  assert.ok(open(w, { id: 'x2' }).see().indexOf('Make the job card for this') >= 0);
});
test('a breakdown logged on this bus in the last 12 hours is said, not refused, and opens in place', async () => {
  const w = world('supervisor', { breakdowns: [bd('x1', { at: NOW - 3 * DAY, createdAt: NOW - 2 * HOUR }), bd('x2', { at: NOW - HOUR, busId: 'b2' }), bd('x3', { at: NOW - 13 * HOUR })], jobcards: [], users: USERS, buses: BUSES });
  const s = open(w, { busId: 'b1' });
  assert.ok(s.see().indexOf('This bus has a breakdown logged ' + Kit.ago(NOW - 2 * HOUR, NOW) + ': Brakes.') >= 0, s.see());
  await s.tap('bdOpenRecent', 'x1');
  assert.strictEqual(s.box('bd-what').value, 'pedal went soft');
  assert.strictEqual(B.recentOf([bd('x3', { at: NOW - 13 * HOUR }), bd('x4', { at: NOW, _deleted: true })], 'b1', NOW), null);
});

/* ================================================================== 5. the bus sheet */
const group = (w, over) => B.busGroup(Object.assign({}, w.ctx, over), BUSES[0]);
test('the group: Log a breakdown first, then 90 days of them, newest first, with what is known of each', () => {
  const w = world('supervisor', { breakdowns: [bd('old', { at: NOW - 91 * DAY }), bd('x1', { at: NOW - 5 * DAY, place: 'NH48', downtimeHours: 6, towed: true, jobId: 'j1' }), bd('x2', { at: NOW - DAY, system: 'ac', description: '' }), bd('x3', { _deleted: true }), bd('x4', { busId: 'b2' })], jobcards: [{ id: 'j1' }], buses: BUSES });
  global.Sync = { pendingIds: () => ['x2'] };
  const h = group(w), t = text(h);
  delete global.Sync;
  assert.strictEqual(t, 'Breakdowns, last 90 days Log a breakdown AC ' + Kit.day(NOW - DAY) + ' · Not sent yet No job card Brakes: pedal went soft ' + Kit.day(NOW - 5 * DAY) + ' · NH48 · 6 h off the road · towed Job card');
  assert.ok(h.indexOf('<div data-bd-bus="b1">') === 0 && h.indexOf('data-control="bus-breakdown-log"') > 0);
});
test('more than twenty: twenty, then the rest in place', async () => {
  const w = world('supervisor', { breakdowns: Array.from({ length: 27 }, (_, i) => bd('m' + i, { at: NOW - (i + 1) * HOUR })), jobcards: [], buses: BUSES });
  assert.ok(/Show 7 more/.test(text(group(w))));
  assert.strictEqual((group(w).match(/No job card/g) || []).length, 20);
  const el = { addEventListener() {}, contains: () => true };
  painted = [{ getAttribute: () => 'b1', innerHTML: '' }];
  B.wireBus({ el }, w.ctx, BUSES[0]);
  el.__kitActs.bdMore({});
  assert.strictEqual((painted[0].innerHTML.match(/No job card/g) || []).length, 27);
});
test('none is said when the whole copy is here, and never of a list that could not be read', () => {
  const none = world('supervisor', { breakdowns: [], jobcards: [], buses: BUSES });
  first.bothWays((over) => group(none, over), { whole: () => [W.t('bdNone')] });
  const some = world('supervisor', { breakdowns: [bd('x1', { jobId: 'j-coming' })], jobcards: [], buses: BUSES });
  first.bothWays((over) => group(some, over), { whole: () => [W.t('bdNoJob')], drawn: () => ['pedal went soft'] });
  global.Cache = { unread: () => ['breakdowns'] };
  const t = text(group(world('supervisor', { breakdowns: [], jobcards: [], buses: BUSES })));
  delete global.Cache;
  assert.ok(t.indexOf('Could not load the breakdowns') >= 0 && t.indexOf(W.t('bdNone')) < 0, t);
});
test('a breakdown not found is not called gone while the copy is arriving, nor when the list could not be read', async () => {
  const w = world('supervisor', { breakdowns: [], jobcards: [], users: USERS, buses: BUSES });
  first.bothWays((over) => { Object.assign(w.ctx, over); return reg.sheets.breakdown({ id: 'x9' }, w.ctx).body; }, { whole: () => [W.t('bdGone')], silent: true });
  const s = open(w, { id: 'x9' });
  assert.ok(s.see().indexOf('This breakdown is no longer here.') >= 0);
  global.Cache = { unread: () => ['breakdowns'] };
  const f = open(w, { id: 'x9' });
  await tick(5);
  delete global.Cache;
  assert.ok(f.see().indexOf('Could not load the breakdowns') >= 0, f.see());
});

/* ================================================================== 6. who, odd records, words */
test('nothing of it for a login that may not log one, and the lock sheet when it is opened anyway (C22)', () => {
  ['store', 'mechanic', 'crewmanager', 'office', 'driver'].forEach((role) => {
    const w = world(role, { breakdowns: [bd('x1')], jobcards: [], users: USERS, buses: BUSES });
    assert.strictEqual(group(w), '', role);
    const s = reg.sheets.breakdown({ id: 'x1' }, w.ctx);
    assert.ok(text(s.body).indexOf(W.t('shNoOpen')) >= 0 && s.body.indexOf('pedal') < 0 && !s.onOpen, role);
  });
});
test('odd records draw and throw nothing odd', () => {
  const odd = [null, {}, bd('o1', { system: 'zzz', description: { a: 1 }, at: 'x', place: null }), bd('o2', { system: null, description: null, place: undefined, downtimeHours: 'abc', odometer: 'x', towed: 'yes', reportedBy: 'nobody', jobId: {} }), bd('o3', { at: NOW + DAY, downtimeHours: '4' }), { id: 'o4', busId: 'b1', at: NOW - 400 * DAY }];
  const w = world('owner', { breakdowns: odd, jobcards: [null, {}], users: [null], buses: [null].concat(BUSES) });
  const all = [group(w)].concat(['o1', 'o2', 'o3', 'o4'].map((id) => reg.sheets.breakdown({ id }, w.ctx).body), [reg.sheets.breakdown({ busId: 'zz' }, w.ctx).body, reg.sheets.breakdown(null, w.ctx).body, reg.sheets.breakdown({ busId: 'b1' }, w.ctx).body]);
  all.forEach((h, i) => assert.ok(!/NaN|undefined|\[object|Invalid|zzz/.test(h), i + ': ' + text(h)));
  assert.strictEqual(B.systemWord('zzz'), 'Other');
  assert.strictEqual(B.systemsText([{ system: 'ac' }, { system: 'engine' }, { system: 'ac' }, { system: 'zzz' }]), 'AC, engine, other');
});
test('every bd word has English and Hindi, and the page and the worker name the file (C17)', () => {
  const ids = Object.keys(REGISTERED).filter((k) => /^bd[A-Z]/.test(k));
  assert.ok(ids.length > 40, String(ids.length));
  ids.forEach((k) => { assert.ok(REGISTERED[k].en && /[\u0900-\u097f]/.test(REGISTERED[k].hi), k); });
  ['index.html', 'sw.js'].forEach((f) => assert.ok(fs.readFileSync(path.join(NEXT, f), 'utf8').indexOf('sheets/breakdown.js') > 0, f));
  assert.deepStrictEqual(reg.controls.breakdown, { logIncident: { id: 'breakdown-save', where: 'sheet:breakdown' } });
});

(async () => {
  for (const t of QUEUE) {
    W.setLang('en');
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String((e && e.stack) || e).split('\n').slice(0, 14).join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
