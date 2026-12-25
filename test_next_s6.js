/* Tests for slice S6 of saathi-next-gaps: next/sheets/workshop.js, workshop.css, and Yard's exported body.
 * Run: node test_next_s6.js   (needs no browser; exits non-zero on any failure)
 *
 * What it holds (saathi-next-gaps-ui.md section 9, ux F13):
 *   1. the board's figures are v2 workload(): open and away are apart, sent back is the rework count, the days are the
 *      turnaround average over the 90 days, an unknown is null and draws as a dash, and no field blends them
 *   2. a mechanic's own score is built from his own cards and draws no other mechanic
 *   3. "New job card" is in the workshop's DOM only for addJob holders; the Yard body is the same one the Yard draws
 *   4. the scoreboard is not a mechanic's, whatever the cap says; the three slot entries have their caps and orders
 *   5. lists stop at 200 with "Show n more"; every word has English and Hindi; the css has no hex, rgba or long motion
 *   6. the sheets declare the caps they use, so test_next_caps.js can see them
 *   7. while the first copy of the records is arriving nothing is called empty, counted or scored */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

global.W = require(path.join(NEXT, 'words.js'));
const REGISTERED = {};
const realRegister = global.W.register;
global.W.register = function (o) { Object.keys(o).forEach((k) => { REGISTERED[k] = o[k]; }); return realRegister.call(global.W, o); };
/* the sh words are app.js's (S0); the frame is not loaded here, so they are registered as it registers them */
realRegister.call(global.W, {
  shMore: { en: 'Show {0} more', hi: '{0} और दिखाएँ' },
  shNoOpen: { en: 'You cannot open this', hi: 'आप इसे नहीं खोल सकते' },
  shAsk: { en: 'Ask the owner if you need it.', hi: 'ज़रूरत हो तो मालिक से पूछें।' }
});
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(ROOT, 'v2', 'fmt.js'));
global.Outside = require(path.join(ROOT, 'v2', 'outside.js'));
const Caps = require(path.join(ROOT, 'v2', 'caps.js'));
global.Caps = Caps;

const reg = { sheets: {}, controls: {}, slots: {} };
global.App = {
  screen() {},
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; },
  slot(n, e) { (reg.slots[n] = reg.slots[n] || []).push(e); },
  slotRows() { return []; }, slotGroup() { return ''; }, slotLink() { return null; }, slotOpen() { return () => {}; }
};
global.S = { cache: {}, user: null };
global.NextJob = require(path.join(NEXT, 'screens', 'jobcard.js'));
global.NextYard = require(path.join(NEXT, 'screens', 'yard.js'));
const WS = require(path.join(NEXT, 'sheets', 'workshop.js'));
const first = require('./next_first_copy.js');

const NOW = Date.UTC(2026, 11, 7, 15, 0);
const HR = 3600000, DAY = 86400000;
const card = (id, who, over) => Object.assign({
  id, busId: 'b1', problem: 'fault ' + id, status: 'open', enterAt: NOW - DAY, createdAt: NOW - DAY,
  assignees: who.map((u) => ({ userId: u, task: '' })), partRequests: [], partsUsed: [], beforePhotos: [], afterPhotos: []
}, over || {});
const users = [
  { id: 'u-sup', name: 'Vajid', role: 'supervisor' },
  { id: 'u-a', name: 'Suresh', role: 'mechanic' },
  { id: 'u-b', name: 'Imran', role: 'mechanic' },
  { id: 'u-c', name: 'Mukesh', role: 'mechanic' }
];
const buses = [{ id: 'b1', regNo: 'RJ14 PA 4161' }];
const jobcards = [
  card('o1', ['u-a']), card('o2', ['u-a', 'u-b']),
  card('w1', ['u-a'], { status: 'in-progress', outside: true, outsideCity: 'Kanpur' }),
  /* closed cards: out minus enter is 2 days; closed minus created is 4 days (no out/enter pair on c2) */
  card('c1', ['u-a'], { status: 'done', closedAt: NOW - 2 * DAY, enterAt: NOW - 10 * DAY, outAt: NOW - 8 * DAY, reworkCount: 2 }),
  card('c2', ['u-a'], { status: 'done', closedAt: NOW - 5 * DAY, enterAt: null, createdAt: NOW - 9 * DAY, reworkCount: 1 }),
  /* a closed card outside the 90 days: not in sent back or days */
  card('old', ['u-a'], { status: 'done', closedAt: NOW - 120 * DAY, enterAt: NOW - 130 * DAY, outAt: NOW - 100 * DAY, reworkCount: 7 }),
  /* a closed card with no times at all: unknown, outside the window, never a zero in an average */
  card('nt', ['u-b'], { status: 'done', closedAt: null, enterAt: null, createdAt: null, reworkCount: 3 }),
  card('gone', ['u-a'], { _deleted: true })
];
const CACHE = { jobcards, buses, users };

function ctxFor(role, uid, cache) {
  const c = cache || CACHE;
  const u = users.filter((x) => x.id === uid)[0] || { id: uid || 'u-' + role, name: 'Someone', role };
  return {
    user: { id: u.id, name: u.name, role }, role, can: (cap) => Caps.can(role, cap), now: () => NOW,
    rows: (s) => c[s] || [], load: () => Promise.resolve(), redraw() {}, open() {}, desk: false
  };
}
function fakeEl() {
  const input = { value: '', addEventListener() {}, focus() {} };
  const body = { innerHTML: '', querySelector() { return input; }, addEventListener() {}, contains() { return true; } };
  return { body, el: { innerHTML: '', querySelector(sel) { return sel === '.k-sheet-body' ? body : input; }, addEventListener() {}, contains() { return true; } } };
}
/* open a sheet as the host would: spec, then onOpen with a handle; returns what was drawn */
function open(name, ctx, cache, args) {
  global.S.cache = cache || CACHE; global.S.user = ctx.user;
  const spec = reg.sheets[name](args || {}, ctx);
  const f = fakeEl();
  let updated = null;
  const h = { el: f.el, update(html) { updated = html; }, close() {} };
  if (spec.onOpen) spec.onOpen(h);
  return { spec, html: (spec.body || '') + f.body.innerHTML + (updated || ''), body: f.body };
}
const has = (html, s) => html.indexOf(s) >= 0;

/* ------------------------------------------------------------------ 1. the figures */

test('the board: open and away are apart, sent back is the rework count, days are the turnaround average', () => {
  const b = WS.board(CACHE, NOW), by = {};
  b.forEach((m) => { by[m.id] = m; });
  assert.deepStrictEqual([by['u-a'].open, by['u-a'].away], [2, 1], 'o1, o2 are open; w1 is away and is not counted as open');
  assert.strictEqual(by['u-a'].back, 3, 'c1 (2) and c2 (1); "old" is outside 90 days; the deleted card is nobody\'s');
  assert.strictEqual(by['u-a'].days, 3, 'c1 is 2 days (out - enter), c2 is 4 days (closed - created): mean 3.0');
});
test('an unknown is null, not 0: a mechanic with no known turnaround has no days, and a card with no time pulls no average', () => {
  const m = WS.board(CACHE, NOW).filter((x) => x.id === 'u-b')[0];
  assert.strictEqual(m.days, null);
  assert.strictEqual(m.back, 0, 'the card with no time at all is outside the window');
  assert.strictEqual(WS.daysText(null), '—');
  assert.strictEqual(WS.daysText(3), '3.0');
});
test('sorted by open, most first, then name; a mechanic with no card is still listed; nothing is blended', () => {
  const b = WS.board(CACHE, NOW);
  assert.deepStrictEqual(b.map((m) => m.name), ['Suresh', 'Imran', 'Mukesh']);
  assert.deepStrictEqual(Object.keys(b[0]).sort(), ['away', 'back', 'days', 'id', 'name', 'open'], 'no score, rank or total field');
});

test('sent back: the entries count for who was on the job then, also on a card he has left; what the first app counted beyond them, for who is on it now', () => {
  const entry = (crew, at) => ({ id: 'rw-' + at, crew, at });
  const left = Object.assign({}, CACHE, { jobcards: [
    card('r1', ['u-b'], { reworks: [entry(['u-a'], NOW - DAY), entry(['u-a'], NOW - 100 * DAY)], reworkCount: 2 }),
    card('r2', ['u-c'], { status: 'done', closedAt: NOW - DAY, reworks: [entry(['u-c'], NOW - 2 * DAY)], reworkCount: 3 })
  ] });
  const by = {};
  WS.board(left, NOW).forEach((m) => { by[m.id] = m; });
  assert.deepStrictEqual([by['u-a'].back, by['u-b'].back, by['u-c'].back], [1, 0, 3], 'u-a was on r1 (the old entry is outside 90 days); u-b took it over; u-c: one entry and two more from the first app');
  assert.strictEqual(WS.myFigures(left, { id: 'u-a', role: 'mechanic' }, NOW).back, 1, 'his own score counts the card he has left');
  assert.strictEqual(WS.myFigures(left, { id: 'u-a', role: 'mechanic' }, NOW).open, 0, 'and nothing else of it');
});

/* ------------------------------------------------------------------ 2. my score */

test('my score: the mechanic\'s own three figures, and no other mechanic anywhere in it', () => {
  const o = open('myScore', ctxFor('mechanic', 'u-a'));
  assert.ok(has(o.html, 'Open now') && has(o.html, 'Sent back') && has(o.html, 'Days in the bay, on average'));
  assert.ok(has(o.html, '<span class="ws-fig">2</span>') && has(o.html, '<span class="ws-fig">3</span>') && has(o.html, '<span class="ws-fig">3.0</span>'));
  ['Imran', 'Mukesh', 'Suresh', 'Vajid'].forEach((n) => assert.ok(!has(o.html, n), 'must not name ' + n));
  const f = WS.myFigures(CACHE, { id: 'u-b', role: 'mechanic' }, NOW);
  assert.deepStrictEqual([f.open, f.days], [1, null], 'Imran: only o2; and his dash is a dash');
  assert.ok(has(open('myScore', ctxFor('mechanic', 'u-b')).html, '<span class="ws-fig">—</span>'));
});

/* ------------------------------------------------------------------ 3. the workshop */

test('workshop: "New job card" is in the DOM only for addJob holders; the body is the Yard\'s', () => {
  const sup = open('workshop', ctxFor('supervisor', 'u-sup'));
  assert.ok(has(sup.html, 'data-control="workshop-new"') && has(sup.html, 'New job card'));
  assert.ok(has(sup.html, 'fl-card') && has(sup.html, 'RJ14 PA 4161'), 'the yard\'s cards');
  assert.ok(has(sup.html, 'data-act="flSeg"'), 'the yard\'s own segmented control');
  const store = open('workshop', ctxFor('store', 'u-st'));
  assert.ok(!has(store.html, 'workshop-new') && !has(store.html, 'New job card'), 'store: not in the DOM at all');
  assert.ok(has(store.html, 'fl-card'));
  assert.strictEqual(sup.spec.sub, '2 open');
  assert.strictEqual(sup.spec.title, 'In the workshop');
});
test('Yard exports its body; the Yard screen is drawn by it', () => {
  assert.strictEqual(typeof NextYard.body, 'function');
});

/* ------------------------------------------------------------------ 4. who may see the board; the slots */

test('mechBoard: rows for a supervisor, both layouts and the table row a key can reach; a mechanic is refused whatever the cap', () => {
  const o = open('mechBoard', ctxFor('supervisor', 'u-sup'));
  assert.ok(has(o.html, 'class="ws-table"') && has(o.html, '<tr data-act="wsMech" data-args="u-a" tabindex="0">'));
  assert.ok(has(o.html, '2 open · 1 away · 3 sent back') && has(o.html, '3.0 d in the bay'));
  assert.ok(has(o.html, '<th scope="col">Days in the bay</th>'));
  assert.ok(has(o.html, '—'), 'the unknown days read as a dash');
  assert.strictEqual(o.spec.sub, 'Last 90 days');
  const m = open('mechBoard', ctxFor('mechanic', 'u-a'));
  assert.ok(has(m.html, 'You cannot open this') && !has(m.html, 'Imran') && !has(m.html, 'ws-table'));
  const empty = open('mechBoard', ctxFor('supervisor', 'u-sup'), { jobcards: [], buses, users: [] });
  assert.ok(has(empty.html, 'No mechanics on the list'));
});
test('the slot entries: caps, orders, See all is the head link and is dropped for a mechanic', () => {
  const one = (n) => reg.slots[n].filter((e) => e.sheet)[0];
  assert.deepStrictEqual([one('yardMech').cap, one('yardMech').link, one('yardMech').sheet], ['viewScoreboard', true, 'mechBoard']);
  assert.deepStrictEqual([one('myworkFoot').cap, one('myworkFoot').order, one('myworkFoot').icon, one('myworkFoot').sheet], ['viewJobs', 10, 'trend', 'myScore']);
  assert.deepStrictEqual([one('counterMore').cap, one('counterMore').order, one('counterMore').icon, one('counterMore').sheet], ['viewJobs', 40, 'list', 'workshop']);
  assert.strictEqual(one('myworkFoot').title(), 'Your score');
  assert.strictEqual(one('counterMore').title(), 'Job cards');
  assert.strictEqual(one('yardMech').title({ role: 'supervisor' }), 'See all');
  assert.strictEqual(one('yardMech').title({ role: 'mechanic' }), null);
});
test('while the first copy is arriving: no "0 open", no scoreboard and no score of one\'s own out of half the cards; the cards that have come are drawn', () => {
  const none = { jobcards: [], buses: [], users: [] };
  const sheet = (name, role, uid, cache) => (over) => { const o = open(name, Object.assign(ctxFor(role, uid, cache), over), cache); return o.spec.title + ' ' + (o.spec.sub || '') + ' ' + o.html; };
  first.bothWays(sheet('workshop', 'supervisor', 'u-sup', none), { whole: () => [W.t('wsOpenN', [0]), W.t('flYEmptyYard')] });
  first.bothWays(sheet('workshop', 'supervisor', 'u-sup', CACHE), { drawn: () => ['RJ14 PA 4161', 'fault o1'], whole: () => [W.t('wsOpenN', [2])] });
  first.bothWays(sheet('mechBoard', 'supervisor', 'u-sup', none), { whole: () => [W.t('wsNoMech')], silent: true });
  first.bothWays(sheet('mechBoard', 'supervisor', 'u-sup', CACHE), { whole: () => [W.t('wsSub', [2, 1, 3])], silent: true });
  first.bothWays(sheet('myScore', 'mechanic', 'u-a', CACHE), { whole: () => [W.t('wsColOpen')], silent: true });
});
test('the sheets declare the caps they use (so the caps check can see them)', () => {
  assert.strictEqual(reg.controls.workshop.viewJobs.where, 'sheet:workshop');
  assert.strictEqual(reg.controls.mechBoard.viewScoreboard.where, 'sheet:mechBoard');
  Object.keys(reg.controls).forEach((n) => Object.keys(reg.controls[n]).forEach((cap) =>
    assert.ok(Object.prototype.hasOwnProperty.call(Caps.PERMS, cap), cap + ' is not a capability')));
});

/* ------------------------------------------------------------------ 5. caps on lists, words, css */

test('the board stops at 200 rows and offers "Show n more"', () => {
  const many = [];
  for (let i = 0; i < 250; i++) many.push({ id: 'm' + i, name: 'Mech ' + String(1000 + i), role: 'mechanic' });
  const o = open('mechBoard', ctxFor('supervisor', 'u-sup'), { jobcards: [], buses, users: many });
  assert.strictEqual(o.html.split('data-act="wsMech"').length - 1, 400, '200 phone rows and 200 table rows');
  assert.ok(has(o.html, 'Show 50 more'));
});
test('every word S6 registers has English and Hindi, and a count has its figure slot', () => {
  const ids = Object.keys(REGISTERED).filter((k) => /^ws/.test(k));
  assert.strictEqual(ids.length, 19);
  ids.forEach((k) => { assert.ok(REGISTERED[k].en && REGISTERED[k].hi, k + ' lacks a language'); });
  assert.strictEqual(W.t('wsSub', [1, 2, 3]), '1 open · 2 away · 3 sent back');
});
test('workshop.css: tokens only, no hex or rgba, motion nowhere over 300ms, and the table rules the spec gives', () => {
  const css = fs.readFileSync(path.join(NEXT, 'sheets', 'workshop.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css) && !/rgba?\(/.test(css) && !/oklch|color-mix/.test(css));
  assert.ok(!/transition|animation/.test(css), 'S6 draws no motion of its own');
  assert.ok(has(css, '.dk .ws-phone { display: none; } .dk .ws-desk { display: block; }'));
  assert.ok(has(css, 'tr[data-act]:hover td { background-color: var(--bg); }'));
});

runAll();
