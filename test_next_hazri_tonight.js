/* The crew hazri on the screens that exist (slice HZ3): Tonight and the Inbox on the hazri night, the seat picker's
 * writes and its "Why?", and the Inbox's hazri row. Spec: docs/v2/plan/crew-hazri-ux.md 3.0, 3.3, 3.5 and 10, -ui.md 2.2,
 * 2.3 and 10, -contract.md 2, 4, 7 and 8. The question as it is drawn, and every tap for real, are in
 * test_next_hazri_tonight_browser.js; here the question's answer is handed in.
 * Run: node test_next_hazri_tonight.js   (plain node, no browser; exits non-zero on any failure)
 *
 * Broken once each, alone, and watched go red: fillSeat without emptySeat before it (T3); the running test dropped from
 * the question (C7); the Inbox row given a `was` (C16). */
'use strict';
const assert = require('assert');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
const toasts = [];
global.Kit.toast = (s) => { toasts.push(s); };
['fmt', 'seats', 'night'].forEach((n) => { global[{ fmt: 'fmt', seats: 'Seats', night: 'Night' }[n]] = require(path.join(ROOT, 'v2', n + '.js')); });
const Caps = global.Caps = require(path.join(ROOT, 'v2', 'caps.js'));

const sheets = {};
global.App = { screen() {}, defineSheet(n, fn) { sheets[n] = fn; }, slotRows: () => [], slotGroup: () => '' };
global.S = { cache: {}, user: null };

/* a fake local database, as test_next_floor.js has: put keeps the record and writes down the order */
const DBX = { stores: {}, puts: [] };
const copy = (x) => JSON.parse(JSON.stringify(x));
global.DB = {
  async get(store, id) { const r = (DBX.stores[store] || {})[id]; return r ? copy(r) : undefined; },
  async put(store, obj) { (DBX.stores[store] = DBX.stores[store] || {})[obj.id] = copy(obj); DBX.puts.push({ store, obj: copy(obj) }); return obj; },
  async all(store) { return Object.keys(DBX.stores[store] || {}).map((k) => copy(DBX.stores[store][k])); },
  markDirty() {}
};

const H = global.NextHazri = require(path.join(NEXT, 'sheets', 'hazri.js'));
const U = global.NextHazriUi = require(path.join(NEXT, 'sheets', 'hazriui.js'));
const Tonight = require(path.join(NEXT, 'screens', 'tonight.js'));
const Inbox = require(path.join(NEXT, 'screens', 'inbox.js'));

/* the question as the person answered it, and what it was asked with */
const asked = [];
let answer = null;
U.askWhy = (h, o) => { asked.push(o); return Promise.resolve(answer); };

const at = (date, h, m) => Date.parse(date + 'T00:00:00Z') + (h * 60 + (m || 0)) * 60000 - 19800000;
const D = '2026-12-26', AFTER = '2026-12-27';

const person = (id, name, busId, slot, role) => ({ id, name, busId, driverSlot: slot, crewRole: role || 'driver', status: 'active' });
function world() {
  return {
    buses: [{ id: 'b1', regNo: 'XX00 HZ 0001' }, { id: 'b2', regNo: 'XX00 HZ 0002' }],
    drivers: [person('d1', 'Test Holder', 'b1', 1), person('d2', 'Test Offlist', 'b2', 1),
      person('d3', 'Aaa Marked', null, null), person('d4', 'Zed Free', null, null), person('d5', 'Mid Leave', null, null)],
    nightlist: [{ id: 'nl-' + D, date: D, buses: { b1: { running: true } } }],
    gatechecks: [], users: [{ id: 'u1', name: 'Owner', role: 'owner' }], dutylog: [], hazri: []
  };
}
const mark = (id, crewId, m, date) => ({ id: 'hz-' + (date || D) + '-' + id, night: date || D, crewId, mark: m, over: [], via: 'night', madeAt: at(date || D, 20, 0) });

function load(cache) {
  DBX.stores = {}; DBX.puts = []; toasts.length = 0; asked.length = 0;
  Object.keys(cache).forEach((s) => { DBX.stores[s] = {}; cache[s].forEach((r) => { DBX.stores[s][r.id] = copy(r); }); });
  return copy(cache);
}
function ctxOf(role, cache, now) {
  return {
    user: { id: 'u1', name: 'Test Seater', role }, role, can: (c) => Caps.can(role, c), now: () => now,
    rows: (s) => cache[s] || (cache[s] = []),
    async load(names) { for (const s of names) cache[s] = await global.DB.all(s); },
    redraw() {}, open() {},
    async write(store, obj, opts) { await global.DB.put(store, obj); if (opts && opts.early) opts.early(obj); return obj; }
  };
}
/* a sheet opened on a stand-in element: its taps are the handlers Kit.on left on it */
function openSheet(name, args, ctx) {
  const boxes = {};
  const el = {
    addEventListener() {}, contains: () => true,
    querySelector: (q) => boxes[q] || (boxes[q] = { value: '', innerHTML: '', addEventListener() {} })
  };
  const h = { el, closed: false, close() { this.closed = true; } };
  const spec = sheets[name](args, ctx);
  spec.onOpen(h);
  return { spec, h, boxes, tap: (act, a, extra) => el.__kitActs[act](Object.assign({ args: a }, extra)) };
}
const settle = () => new Promise((r) => setTimeout(r, 30));
const seatOf = (id) => { const d = DBX.stores.drivers[id]; return [d.busId || null, d.driverSlot || null]; };
const marksOf = (crewId) => Object.values(DBX.stores.hazri || {}).filter((r) => r.crewId === crewId);

/* ===== the night ============================================================================================ */

test('at 00:30 Tonight is still the evening: its date and its board', () => {
  const r = Tonight.rows(world(), at(AFTER, 0, 30));
  assert.strictEqual(r.date, D);
  assert.strictEqual(r.state, 'ready');
  assert.deepStrictEqual(r.map((x) => [x.busId, x.seats.d1.name]), [['b1', 'Test Holder']]);
  assert.strictEqual(Tonight.rows(world(), at(AFTER, 6, 0)).date, AFTER, 'and at 06:00 it is the next');
});

test('the list saved at 00:30 goes on the evening\'s record', async () => {
  const cache = load(world()), ctx = ctxOf('supervisor', cache, at(AFTER, 0, 30));
  const s = openSheet('nightList', {}, ctx);
  s.tap('flTick', 'b2');
  s.tap('flListSave', '', { getAttribute: () => null, setAttribute() {}, removeAttribute() {} });
  await settle();
  const lists = DBX.puts.filter((p) => p.store === 'nightlist');
  assert.deepStrictEqual(lists.map((p) => p.obj.id), ['nl-' + D]);
  assert.strictEqual(lists[0].obj.buses.b2.running, true);
});

test('a gate check keeps the calendar day as its date (contract 8)', () => {
  const p = Tonight.payload({ id: 'b1' }, { id: 'd1', busId: 'b1' }, '/uploads/x.jpg', { at: at(AFTER, 1, 0) });
  assert.strictEqual(p.date, AFTER);
});

test('tonight\'s check is the one of this night: the server\'s stamp, or until then the hour it was started', () => {
  const stamped = { id: 'g', busId: 'b1', startedAt: at(AFTER, 1, 0), date: AFTER, night: D, status: 'open' };
  assert.ok(Tonight.currentCheck([stamped], 'b1', at(AFTER, 5, 0)), 'at 05:00 it is tonight\'s');
  assert.strictEqual(Tonight.currentCheck([stamped], 'b1', at(AFTER, 21, 0)), null, 'the next evening it is not');
  const bare = { id: 'g2', busId: 'b1', startedAt: at(AFTER, 1, 0), date: AFTER, status: 'open' };
  assert.ok(Tonight.currentCheck([bare], 'b1', at(AFTER, 5, 0)), 'unstamped: by when it was started');
  assert.strictEqual(Tonight.currentCheck([bare], 'b1', at(AFTER, 21, 0)), null);
  const fast = Object.assign({}, bare, { startedAt: at(AFTER, 7, 0), night: D });
  assert.ok(Tonight.currentCheck([fast], 'b1', at(AFTER, 5, 0)), 'the stamp is over the phone\'s clock');
});

const realLang = global.W.lang;
test('one night, one name, in both languages (T6); without the hazri it is still named', () => {
  ['en', 'hi'].forEach((lang) => {
    global.W.lang = () => lang;
    assert.strictEqual(Tonight.dateLine(D), H.nightName(D), lang);
    delete global.NextHazri;
    try { assert.strictEqual(Tonight.dateLine(D), H.nightName(D), lang + ', Tonight\'s own'); }
    finally { global.NextHazri = H; }
  });
  global.W.lang = realLang;
});
/* ===== the seat picker ====================================================================================== */

test('the marked are offered last, and say why (T4)', () => {
  const c = world();
  c.hazri = [mark('a', 'd3', 'absent'), mark('b', 'd5', 'leave'), mark('c', 'd4', 'off')];
  const list = Tonight.freeList(c, at(D, 21, 0), 'b1', 'd1');
  assert.deepStrictEqual(list.map((p) => [p.name, p.mark]), [['Test Offlist', null], ['Zed Free', null], ['Aaa Marked', 'absent'], ['Mid Leave', 'leave']]);
  const cache = load(c), s = openSheet('seatPicker', { busId: 'b1', seat: 'd1' }, ctxOf('supervisor', cache, at(D, 21, 0)));
  assert.ok(s.spec.body.indexOf(W.t('hzFreeAbsent')) > 0 && s.spec.body.indexOf(W.t('hzFreeLeave')) > 0, 'the subs');
});

test('a name picked for a held seat takes the holder off first; "did not come" marks him before (T3, C8)', async () => {
  const cache = load(world()), ctx = ctxOf('crewmanager', cache, at(D, 21, 0));
  const s = openSheet('seatPicker', { busId: 'b1', seat: 'd1' }, ctx);
  answer = 'absent';
  s.tap('flPick', 'd4');
  await settle();
  assert.deepStrictEqual(asked.map((o) => [o.name, o.newName, o.reg]), [['Test Holder', 'Zed Free', 'XX00 HZ 0001']]);
  const order = DBX.puts.filter((p) => p.store === 'drivers' || p.store === 'hazri').map((p) => (p.store === 'hazri' ? 'mark ' : '') + (p.obj.crewId || p.obj.id));
  assert.deepStrictEqual(order, ['mark d1', 'd1', 'd4']);
  assert.deepStrictEqual(seatOf('d1'), [null, null], 'on no seat: not Driver 2, not the overflow');
  assert.deepStrictEqual(seatOf('d4'), ['b1', 1]);
  assert.deepStrictEqual(marksOf('d1').map((r) => [r.mark, r.night, r.via]), [['absent', D, 'seat']]);
  assert.ok(s.h.closed);
  assert.deepStrictEqual(toasts, ['Zed Free is on XX00 HZ 0001. Test Holder: Absent tonight.']);
});

test('taken off: leave is marked for tonight; "only moving" marks nothing; Back writes nothing', async () => {
  for (const [why, marks, seat, said] of [
    ['leave', ['leave'], [null, null], ['Test Holder is off XX00 HZ 0001. Test Holder: Leave tonight.']],
    ['move', [], [null, null], ['Test Holder is off XX00 HZ 0001']],
    [null, [], ['b1', 1], []]]) {
    const cache = load(world()), s = openSheet('seatPicker', { busId: 'b1', seat: 'd1' }, ctxOf('supervisor', cache, at(D, 21, 0)));
    answer = why;
    s.tap('flOff', '');
    await settle();
    assert.deepStrictEqual([marksOf('d1').map((r) => r.mark), seatOf('d1'), toasts.slice()], [marks, seat, said], String(why));
    assert.strictEqual(s.h.closed, why !== null, String(why));
    if (why === null) { s.tap('flOff', ''); await settle(); assert.strictEqual(asked.length, 2, 'and the picker still answers a tap'); }
  }
});

test('not asked: a bus off the list, an empty seat, args.why, a reader without hazri; the holder still leaves first (C7)', async () => {
  answer = 'absent';
  const runs = [
    ['a bus not on tonight\'s list', true, { busId: 'b2', seat: 'd1' }, 'd2'],
    ['an empty seat', true, { busId: 'b1', seat: 'd2' }, null],
    ['from a person\'s night', true, { busId: 'b1', seat: 'd1', why: 'absent', page: true, backAs: 'the night' }, 'd1'],
    ['no hazri', false, { busId: 'b1', seat: 'd1' }, 'd1']];
  for (const [name, holdsHazri, args, leaves] of runs) {
    const cache = load(world()), ctx = ctxOf('supervisor', cache, at(D, 21, 0));
    if (!holdsHazri) ctx.can = (c) => c !== 'hazri' && Caps.can('supervisor', c);
    const t = openSheet('seatPicker', args, ctx);
    t.tap('flPick', 'd4');
    await settle();
    assert.strictEqual(asked.length, 0, name + ': asked');
    assert.strictEqual(Object.keys(DBX.stores.hazri).length, 0, name + ': a mark written');
    assert.deepStrictEqual(seatOf('d4')[0], args.busId, name);
    if (leaves) assert.deepStrictEqual(seatOf(leaves), [null, null], name + ': the holder stayed');
    assert.strictEqual(t.spec.page, !!args.page, name);
    assert.strictEqual(t.spec.backAs, args.backAs, name);
  }
});

test('seating a man marked Absent writes On duty by the seater, and the Absent stays (T5, C9)', async () => {
  const c = world(); c.hazri = [mark('a', 'd3', 'absent')];
  const cache = load(c), s = openSheet('seatPicker', { busId: 'b1', seat: 'd2' }, ctxOf('supervisor', cache, at(D, 21, 0)));
  s.tap('flPick', 'd3');
  await settle();
  const got = marksOf('d3').sort((a, b) => a.madeAt - b.madeAt);
  assert.deepStrictEqual(got.map((r) => r.mark), ['absent', 'duty']);
  assert.deepStrictEqual([got[1].busId, got[1].seat, got[1].via, got[1].over], ['b1', 'd2', 'seat', [got[0].id]]);
  assert.deepStrictEqual(toasts, ['Aaa Marked is on XX00 HZ 0001. Aaa Marked: On duty tonight.']);
});

test('a write that fails leaves the picker open on its list, and the mark already made stays', async () => {
  const cache = load(world()), ctx = ctxOf('supervisor', cache, at(D, 21, 0));
  const s = openSheet('seatPicker', { busId: 'b1', seat: 'd1' }, ctx);
  answer = 'absent';
  const put = global.DB.put;
  global.DB.put = (store, obj) => (store === 'drivers' ? Promise.reject(new Error('full')) : put(store, obj));
  try { s.tap('flOff', ''); await settle(); } finally { global.DB.put = put; }
  assert.deepStrictEqual([s.h.closed, toasts.slice(), marksOf('d1').length], [false, [W.t('flTSeatFail')], 1]);
  assert.ok(s.boxes['#fl-sp-body'].innerHTML.indexOf('data-act="flOff"') > 0, 'the list is drawn again');
});

/* ===== the Inbox ============================================================================================ */

/* The night of the 26th had no list and a crewed board: one item, the unset list. A mark of that night is how a phone
   knows the hazri had begun by then. */
function unsettled() {
  const c = world();
  c.nightlist = [];
  c.hazri = [mark('a', 'd4', 'off')];
  return c;
}
const hazri = (cache, role, now) => {
  const ix = Inbox.index(cache, role, now, 'u1', [], false);
  return ix.rows.concat(ix.unranked).filter((r) => r.kind === 'hazri');
};

test('the Inbox row comes at 09:00 the morning after, and cannot be put away', () => {
  assert.strictEqual(hazri(unsettled(), 'owner', at(AFTER, 8, 59)).length, 0, 'none at 08:59');
  const rows = hazri(unsettled(), 'supervisor', at(AFTER, 9, 0));
  assert.strictEqual(rows.length, 1);
  const r = rows[0], n = H.open(unsettled(), at(AFTER, 9, 0)).nights.filter((x) => x.ended);
  assert.deepStrictEqual([r.title, r.why, r.act.text, r.chip, r.band, r.was, r.ref],
    [n[0].n === 1 ? W.t('hzInboxOne') : W.t('hzInbox', [n[0].n]), W.t('hzNightOf', [H.nightName(D)]), W.t('n4IHours', [3]), 'waiting', 3, null, { date: D }]);
});

test('several nights: the total, the oldest named, and the row opens the night at it', () => {
  const c = unsettled();
  c.hazri.push(mark('b', 'd4', 'off', AFTER));
  const rows = hazri(c, 'owner', at('2026-12-28', 9, 0));
  const due = H.open(c, at('2026-12-28', 9, 0)).nights.filter((x) => x.ended);
  assert.strictEqual(due.length, 2);
  assert.deepStrictEqual([rows[0].title, rows[0].why], [W.t('hzInbox', [due[0].n + due[1].n]), W.t('hzInboxMany', [2, H.nightName(D)])]);
  const opened = [];
  Inbox.openItem({ open: (n, a) => opened.push([n, a]) }, rows[0]);
  assert.deepStrictEqual(opened, [['hazriNight', { date: D }]]);
});

test('gone once the item is answered (C16); no row for the office or a driver (C2)', () => {
  const c = unsettled(), now = at(AFTER, 9, 0);
  c.hazri.push({ id: 'hz-' + D + '-z', night: D, crewId: null, mark: null, over: [], item: 'unset', answer: 0, via: 'item', madeAt: now - 1000 });
  assert.strictEqual(hazri(c, 'owner', now).length, 0);
  ['office', 'driver'].forEach((role) => assert.strictEqual(hazri(unsettled(), role, now).length, 0, role));
});

test('the Inbox\'s empty seats are the evening\'s until 06:00', () => {
  const c = world();
  const seats = (now) => Inbox.index(c, 'supervisor', now, 'u1', [], false).rows.concat(Inbox.index(c, 'supervisor', now, 'u1', [], false).unranked).filter((r) => r.kind === 'seat').map((r) => r.id);
  assert.deepStrictEqual(seats(at(AFTER, 0, 30)), ['seat:b1']);
  assert.deepStrictEqual(seats(at(AFTER, 6, 0)), []);
});

(async () => {
  let fails = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String((e && e.message) || e).split('\n').join('\n        ')); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
