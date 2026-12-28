/* The crew hazri's model (next/sheets/hazri.js): the night, the rules against the server's vectors, the night and month
 * models, and what each action writes. Spec: docs/v2/plan/crew-hazri-{ux,ui,contract}.md.
 * Run: node test_next_hazri_model.js   (plain node, no browser, no device database; exits non-zero on any failure) */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const NEXT = path.join(__dirname, 'next');
global.W = require(path.join(NEXT, 'words.js'));
const Seats = require(path.join(__dirname, 'v2', 'seats.js'));
const H = require(path.join(NEXT, 'sheets', 'hazri.js'));
const R = H.rules;

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const plain = (x) => JSON.parse(JSON.stringify(x));
const same = (got, want, msg) => assert.deepStrictEqual(plain(got), plain(want), msg);

/* a wall-clock time in IST */
const at = (date, h, m) => Date.parse(date + 'T00:00:00Z') + (h * 60 + (m || 0)) * 60000 - 19800000;
const D = '2026-12-26', NEXT_D = '2026-12-27';
const EVENING = at(D, 21, 30);
const MORNING = at(NEXT_D, 10, 0);

/* ===== vectors: the backend's file, never skipped ============================================================ */

let V = null;
try { V = JSON.parse(fs.readFileSync(path.join(__dirname, 'hazri_vectors.json'), 'utf8')); } catch (e) { V = null; }

test('hazri_vectors.json is there, with every group', () => {
  assert.ok(V, 'hazri_vectors.json is absent or unreadable');
  ['nightOf', 'seats', 'propose', 'settle', 'kept'].forEach((g) => assert.ok(V[g] && V[g].length, g));
});

test('vectors: nightOf, kept', () => {
  V.nightOf.forEach((c) => assert.strictEqual(R.nightOf(c.ms), c.want, c.name));
  V.kept.forEach((c) => assert.strictEqual(R.kept(c.id, c.now, c.days), c.want, c.name));
});

test('vectors: the seat rule, here and in v2/seats.js', () => {
  V.seats.forEach((c) => {
    same(R.seatsOf(c.crew), c.want, c.name);
    const s = Seats.of(c.crew), got = {}, idOf = (d) => (d ? d.id : null);
    Object.keys(c.want).concat(c.crew.filter((d) => d.busId).map((d) => String(d.busId))).forEach((b) => {
      const x = s.bus(b);
      if (x.d1 || x.d2 || x.con || x.over.length) got[b] = { d1: idOf(x.d1), d2: idOf(x.d2), con: idOf(x.con), over: x.over.map(idOf) };
    });
    same(got, c.want, c.name + ' (v2/seats.js)');
  });
});

test('vectors: propose, and the same from rows in another order', () => {
  V.propose.forEach((c) => {
    const out = R.propose(plain(c.inp)), w = c.want;
    same({ counts: out.counts, busCounts: out.busCounts, listSet: out.listSet, list: out.list },
      { counts: w.counts, busCounts: w.busCounts, listSet: w.listSet, list: w.list }, c.name);
    same(out.items.map((i) => ({ id: i.id, answers: i.answers })), w.items.map((i) => ({ id: i.id, answers: i.answers })), c.name + ' items');
    same(out.people, w.people, c.name + ' people');
    const back = plain(c.inp);
    ['crew', 'buses', 'checks', 'entries'].forEach((k) => back[k].reverse());
    same(R.propose(back), out, c.name + ' reversed');
  });
});

test('vectors: settle', () => {
  V.settle.forEach((c) => {
    const out = R.settle(plain(c.stored), plain(c.entries), c.month, c.now);
    same({ people: out.people, open: out.open, afterClose: out.afterClose, items: out.items.map((i) => ({ id: i.id, settled: i.settled })) }, c.want, c.name);
  });
});

/* ===== the night ============================================================================================ */

test('the night runs 06:00 IST to 06:00 IST and is named by its evening', () => {
  assert.strictEqual(H.END_HOUR, 6);
  assert.strictEqual(R.NIGHT_END_HOUR, 6);
  assert.strictEqual(H.INBOX_HOUR, 9);
  [[1798245000000, '2026-12-26'], [1798299300000, '2026-12-26'], [1798311600000, '2026-12-26'], [1798313400000, '2026-12-26'],
    [1798331399999, '2026-12-26'], [1798331400000, '2026-12-27'], [1798763399999, '2026-12-31'], [1798763400000, '2027-01-01']]
    .forEach((p) => assert.strictEqual(H.nightOf(p[0]), p[1], new Date(p[0]).toISOString()));
  assert.strictEqual(H.nightOf(at(NEXT_D, 0, 30)), D);
  assert.strictEqual(H.nightOf(at(NEXT_D, 6, 0)), NEXT_D);
  same(H.nightBounds(D), { start: at(D, 6, 0), end: at(NEXT_D, 6, 0) });
  assert.strictEqual(H.monthOf('2026-12-31'), '2026-12');
});

test('the night is named as Tonight names a date, in both languages', () => {
  W.setLang('en');
  assert.strictEqual(H.nightName('2026-12-26'), 'Saturday, 26 December');
  W.setLang('hi');
  const d = new Date('2026-12-26T12:00:00Z');
  const want = d.toLocaleDateString('hi-IN', { weekday: 'long', timeZone: 'UTC' }) + ', 26 ' + d.toLocaleDateString('hi-IN', { month: 'long', timeZone: 'UTC' });
  assert.strictEqual(H.nightName('2026-12-26'), want);
  assert.ok(/[\u0900-\u097F]/.test(want));
  W.setLang('en');
  assert.deepStrictEqual(H.STORES, ['hazri', 'drivers', 'nightlist', 'gatechecks', 'buses', 'users']);
});

/* ===== a fleet of six buses ================================================================================= */

const crew = (id, name, busId, slot, more) => Object.assign({ id, name, crewRole: 'driver', busId: busId || '', driverSlot: slot || 0, status: 'active' }, more || {});
const cond = (id, name, busId, more) => crew(id, name, busId, 0, Object.assign({ crewRole: 'conductor' }, more || {}));
const bus = (id, n) => ({ id, regNo: 'XX00 HZ 000' + n, model: 'Test coach' });
const BUSES = [bus('b1', 1), bus('b2', 2), bus('b3', 3)];
const USERS = [{ id: 'u-mech', name: 'Test Mech', role: 'mechanic' }, { id: 'u-drv', name: 'Test Drv', role: 'driver' }];
const list = (date, ids) => ({ id: 'nl-' + date, date, buses: ids.reduce((o, b) => { o[b] = { running: true, at: at(date, 18, 0) }; return o; }, {}) });
const check = (id, busId, status, board, hh, date) => ({ id, busId, status, night: date || D, startedAt: at(date || D, hh), boardAt: at(date || D, hh),
  board: Object.assign({ d1: null, d2: null, con: null, over: [] }, board), selfie: '/uploads/' + id + '.jpg' });
let seq = 0;
const mark = (crewId, m, hh, more) => {
  const date = (more && more.night) || D;
  return Object.assign({ id: 'hz-' + date + '-t' + (++seq + 1000), night: date, crewId, mark: m, busId: null, seat: null, over: [],
    madeAt: at(date, hh), receivedAt: at(date, hh) + 1000, byName: 'Test Mohan' }, more || {});
};

function fleet(o) {
  o = o || {};
  return {
    drivers: o.drivers || [crew('a', 'Test Arun', 'b1', 1), crew('b', 'Test Bala', 'b1', 2), cond('c', 'Test Chet', 'b1'), crew('d', 'Test Dev', 'b2', 1), crew('s', 'Test Sur')],
    buses: BUSES.slice(), users: USERS.slice(), nightlist: o.nightlist || [list(D, ['b1', 'b2'])], gatechecks: o.gatechecks || [], hazri: o.hazri || []
  };
}
/* the night as the server stores it when it ends */
function stored(cache, date, entries) {
  const out = R.propose({ night: date, ended: true, at: H.nightBounds(date).end, crew: cache.drivers, logins: { 'u-mech': 'mechanic' }, buses: cache.buses,
    list: cache.nightlist.filter((l) => l.date === date)[0] || null, checks: cache.gatechecks.filter((k) => k.night === date), entries: entries || [] });
  return Object.assign(out, { id: 'hn-' + date, storedAt: H.nightBounds(date).end + 60000, entries: (entries || []).map((e) => e.id) });
}
const person = (n, id) => n.people.filter((p) => p.crewId === id)[0];
const kinds = (n) => n.items.map((i) => i.kind);

/* ===== the rules of UX 3.1, each under its condition and only then ========================================== */

test('a clean night: seated on a listed bus is On duty, everyone else Off, nothing to settle', () => {
  const n = H.night(fleet(), D, EVENING);
  same(n.items, []);
  same(n.people.map((p) => [p.crewId, p.mark, p.seat, p.rests.by]), [['a', 'duty', 'd1', 'now'], ['b', 'duty', 'd2', 'now'], ['c', 'duty', 'con', 'now'], ['d', 'duty', 'd1', 'now'], ['s', 'off', null, 'nothing']]);
  same(n.counts, { all: 5, duty: 4, leave: 0, absent: 0, off: 1 });
  assert.strictEqual(n.state, 'ok'); assert.strictEqual(n.tonight, true); assert.strictEqual(n.ended, false); assert.strictEqual(n.wait, false);
  assert.strictEqual(n.list, 'set'); assert.strictEqual(n.endsAt, at(NEXT_D, 6, 0));
  assert.strictEqual(person(n, 'a').reg, 'XX00 HZ 0001');
  assert.strictEqual(person(n, 'a').rests.at, EVENING);
});

test('the gate check is the reading once the bus went through: its board, its time, its photograph', () => {
  const c = fleet({ gatechecks: [check('g1', 'b1', 'released', { d1: 's', con: 'c' }, 21)] });
  const n = H.night(c, D, EVENING);
  assert.strictEqual(person(n, 's').mark, 'duty');
  same(person(n, 's').rests, { by: 'gate', at: at(D, 21), who: null });
  same(person(n, 's').gate, { at: at(D, 21), photo: '/uploads/g1.jpg' });
  assert.strictEqual(person(n, 'a').mark, 'off');
});

test('an overflow man is an item, and is not seated', () => {
  const only = [list(D, ['b1'])];
  const c = fleet({ drivers: [crew('a', 'Test Arun', 'b1', 1), crew('b', 'Test Bala', 'b1', 2), crew('e', 'Test Esh', 'b1')], nightlist: only });
  const n = H.night(c, D, EVENING);
  assert.strictEqual(person(n, 'e').mark, 'off');
  assert.strictEqual(person(n, 'e').item, 'over:e');
  same(kinds(n), ['overflow']);
  same(n.items[0].facts, { role: 'driver', reg: 'XX00 HZ 0001' });
  same(n.items[0].answers, [{ mark: 'off' }, { mark: 'duty', busId: 'b1', reg: 'XX00 HZ 0001', seat: 'extra' }]);
  const two = fleet({ drivers: [crew('a', 'Test Arun', 'b1', 1), crew('b', 'Test Bala', 'b1', 2)], nightlist: only });
  same(H.night(two, D, EVENING).items, []);
});

test('taken off with no "Why?" and his seat given away: Off', () => {
  const c = fleet({ drivers: [crew('a', 'Test Arun'), crew('s', 'Test Sur', 'b1', 1)], nightlist: [list(D, ['b1'])] });
  const n = H.night(c, D, EVENING);
  assert.strictEqual(person(n, 'a').mark, 'off');
  assert.strictEqual(person(n, 's').mark, 'duty');
  same(n.items, []);
});

test('Absent, then seated again by the seater, is On duty; Absent while still seated is an item', () => {
  const absent = mark('a', 'absent', 19);
  const still = H.night(fleet({ hazri: [absent] }), D, EVENING);
  same(kinds(still), ['seated']);
  assert.strictEqual(person(still, 'a').mark, 'absent');
  same(still.items[0].answers, [{ mark: 'absent' }, { mark: 'duty', busId: 'b1', reg: 'XX00 HZ 0001', seat: 'd1' }]);
  /* the night still runs and no gate check read his bus: the board is the board now, read at no time */
  same(still.items[0].facts, { mark: 'absent', byName: 'Test Mohan', madeAt: at(D, 19), reg: 'XX00 HZ 0001', seat: 'd1', gate: false, readAt: null });
  /* ...so its item is the same a minute on: what the card says does not move with the clock (paths C6, 27 Dec) */
  same(H.night(fleet({ hazri: [absent] }), D, EVENING + 60000).items, still.items, 'a minute on');
  same(H.night(fleet({ hazri: [absent] }), D, MORNING).items[0].facts.readAt, at(NEXT_D, 6), 'ended: the board at the night\'s end');
  const again = H.night(fleet({ hazri: [absent, mark('a', 'duty', 20, { busId: 'b1', seat: 'd1', over: [absent.id] })] }), D, EVENING);
  assert.strictEqual(person(again, 'a').mark, 'duty');
  same(again.items, []);
  const answered = H.night(fleet({ hazri: [absent, mark('a', 'absent', 20, { over: [absent.id], item: 'seated:a', answer: 0 })] }), D, EVENING);
  same(answered.items, [], 'an answered item is gone tonight too');
});

test('moved from a held bus to a released one: On duty once, on the released one', () => {
  const c = fleet({ drivers: [crew('a', 'Test Arun', 'b2', 1), crew('d', 'Test Dev', 'b1', 2)],
    gatechecks: [check('g1', 'b1', 'held', { d1: 'a' }, 20), check('g2', 'b2', 'released', { d1: 'a' }, 21)] });
  const n = H.night(c, D, EVENING);
  assert.strictEqual(person(n, 'a').busId, 'b2');
  same(kinds(n), ['held']);
  same(n.items[0].answers, [{ ran: true, names: ['Test Dev'] }, { ran: false, names: ['Test Dev'] }]);
  assert.strictEqual(n.items[0].title, 'XX00 HZ 0001');
  assert.strictEqual(n.items[0].facts.gateAt, at(D, 20));
  assert.strictEqual(person(n, 'd').item, 'held:b1');
});

test('two gate readings, an empty bus, an off-list bus: each its own item', () => {
  const two = H.night(fleet({ gatechecks: [check('g1', 'b1', 'released', { d1: 'a' }, 20), check('g2', 'b2', 'released', { d1: 'a' }, 21)] }), D, EVENING);
  assert.ok(kinds(two).indexOf('twoGates') >= 0);
  const t = two.items.filter((i) => i.kind === 'twoGates')[0];
  same(t.facts, { a: { reg: 'XX00 HZ 0001', seat: 'd1', gateAt: at(D, 20) }, b: { reg: 'XX00 HZ 0002', seat: 'd1', gateAt: at(D, 21) } });
  assert.strictEqual(t.answers[0].busId, 'b2');

  const empty = H.night(fleet({ nightlist: [list(D, ['b1', 'b2', 'b3'])] }), D, EVENING);
  same(kinds(empty), ['empty']);
  same(empty.items[0].answers, [{ ran: false }, { opens: 'hazriBus' }]);
  assert.strictEqual(empty.buses.noGate, 3);

  const off = H.night(fleet({ nightlist: [list(D, ['b1'])], gatechecks: [check('g3', 'b2', 'approved', { d1: 'd' }, 22)] }), D, EVENING);
  same(kinds(off), ['offList']);
  same(off.items[0].answers, [{ ran: true, names: ['Test Dev'] }, { ran: false }]);
});

test('two different marks are both kept, as one item with the later first; the same mark twice is none', () => {
  const c = fleet({ drivers: [crew('s', 'Test Sur')], nightlist: [list(D, [])], hazri: [mark('s', 'absent', 19, { byName: 'Test Bhanu' }), mark('s', 'leave', 20)] });
  const n = H.night(c, D, EVENING);
  same(kinds(n), ['twoMarks']);
  same(n.items[0].answers.map((a) => [a.mark, a.byName]), [['leave', 'Test Mohan'], ['absent', 'Test Bhanu']]);
  assert.strictEqual(person(n, 's').mark, 'leave');
  assert.strictEqual(H.markOf(c, 's', D), 'leave');
  assert.strictEqual(H.history(c, 's', D).length, 2);
  same(H.night(fleet({ drivers: [crew('s', 'Test Sur')], nightlist: [list(D, [])], hazri: [mark('s', 'off', 19), mark('s', 'off', 20)] }), D, EVENING).items, []);
});

test('a differing mark that arrives after the end is a `late` item and changes nothing', () => {
  const base = fleet(), late = mark('s', 'absent', 23, { late: true, receivedAt: at(NEXT_D, 8) });
  const n = H.night(fleet({ hazri: [stored(base, D), late] }), D, MORNING);
  same(kinds(n), ['late']);
  assert.strictEqual(n.items[0].id, 'late:' + late.id);
  same(n.items[0].answers[0], { mark: 'off', stored: true });
  assert.strictEqual(n.items[0].answers[1].mark, 'absent');
  assert.strictEqual(person(n, 's').mark, 'off');
  assert.strictEqual(n.stored, true); assert.strictEqual(n.wait, false); assert.strictEqual(n.ended, true);
  const agrees = mark('s', 'off', 23, { late: true, receivedAt: at(NEXT_D, 8) });
  same(H.night(fleet({ hazri: [stored(base, D), agrees] }), D, MORNING).items, []);
});

test('ownLate: taking a late mark one made oneself, or one that names no maker; never the keep, never the owner', () => {
  const base = fleet();
  const item = (more) => H.night(fleet({ hazri: [stored(base, D), mark('s', 'absent', 23, Object.assign({ late: true, receivedAt: at(NEXT_D, 8) }, more))] }), D, MORNING).items[0];
  const who = (role, id) => ({ role, user: { id } });
  const mine = item({ by: 'u-me' });
  assert.strictEqual(mine.by, 'u-me', 'the card carries the server\'s stamp');
  assert.strictEqual(H.ownLate(who('supervisor', 'u-me'), mine, 1), true);
  assert.strictEqual(H.ownLate(who('crewmanager', 'u-me'), mine, 1), true);
  assert.strictEqual(H.ownLate(who('supervisor', 'u-me'), mine, 0), false, 'keeping the stored mark');
  assert.strictEqual(H.ownLate(who('supervisor', 'u-other'), mine, 1), false, 'another\'s mark');
  assert.strictEqual(H.ownLate(who('owner', 'u-me'), mine, 1), false, 'the owner');
  assert.strictEqual(H.ownLate(who('supervisor', 'u-me'), item({}), 1), true, 'no by');
  assert.strictEqual(H.ownLate(who('supervisor', 'u-me'), { kind: 'twoMarks' }, 1), false, 'another kind');
});

test('a list never set is asked first, once the night has ended and not before', () => {
  const c = fleet({ nightlist: [], hazri: [mark('s', 'absent', 19), mark('s', 'leave', 20)] });
  same(kinds(H.night(c, D, EVENING)), ['twoMarks']);
  const n = H.night(c, D, MORNING);
  same(kinds(n), ['unset', 'twoMarks']);
  assert.strictEqual(n.items[0].facts.n, 2);
  assert.strictEqual(n.list, 'unset');
  assert.strictEqual(H.night(fleet({ nightlist: [list(D, [])] }), D, EVENING).list, 'none');
});

test('item order: the unset list, then people by name, then buses by registration', () => {
  const c = fleet({ drivers: [crew('z', 'Test Aman'), crew('a', 'Test Zoya'), crew('d', 'Test Dev', 'b1', 1)],
    nightlist: [list(D, ['b3', 'b2', 'b1'])],
    hazri: [mark('a', 'off', 18), mark('a', 'absent', 19), mark('z', 'off', 18), mark('z', 'absent', 19)] });
  same(H.night(c, D, EVENING).items.map((i) => i.title), ['Test Aman', 'Test Zoya', 'XX00 HZ 0002', 'XX00 HZ 0003']);
});

/* ===== states, months ======================================================================================= */

test('an ended night without its stored record is a proposal that waits', () => {
  const n = H.night(fleet({ hazri: [stored(fleet(), '2026-12-25')] }), D, MORNING);
  assert.strictEqual(n.ended, true); assert.strictEqual(n.wait, true); assert.strictEqual(n.stored, false); assert.strictEqual(n.state, 'ok');
  assert.strictEqual(person(n, 'a').rests.by, 'end');
  assert.strictEqual(person(n, 'a').rests.at, at(NEXT_D, 6));
});

test('loading, before the first night, and older than the phone holds', () => {
  assert.strictEqual(H.night({ hazri: [] }, D, EVENING).state, 'loading');
  assert.strictEqual(H.night(fleet({ hazri: [mark('s', 'off', 19)] }), '2026-12-20', EVENING).state, 'before');
  assert.strictEqual(H.month(fleet({ hazri: [mark('s', 'off', 19)] }), '2026-11', EVENING).state, 'before');
  /* the oldest night held is at the far edge of what is sent: whether there was an earlier one is not known */
  const old = fleet({ hazri: [stored(fleet(), '2026-10-16')] });
  assert.strictEqual(H.night(old, '2026-10-01', EVENING).state, 'notHere');
  assert.strictEqual(H.month(old, '2026-09', EVENING).state, 'notHere');
});

/* 24 and 25 December stored, the 26th running: Arun on duty, an empty bus on the 25th, Sur absent tonight and on leave ahead */
function week() {
  const base = (d, ids) => fleet({ nightlist: [list(d, ids)] });
  const sur = mark('s', 'leave', 18, { night: '2026-12-25', until: '2026-12-26' });
  const joined = base('2026-12-24', ['b1']);
  joined.drivers = joined.drivers.filter((x) => x.id !== 'd');
  return fleet({ hazri: [stored(joined, '2026-12-24'), stored(base('2026-12-25', ['b1', 'b2', 'b3']), '2026-12-25', [sur]), sur,
    mark('s', 'leave', 19), mark('s', 'leave', 18, { night: NEXT_D })] });
}

test('the month: nights not recorded, stored, tonight and to come; totals; open nights', () => {
  const c = week(), m = H.month(c, '2026-12', EVENING);
  assert.strictEqual(m.state, 'ok'); assert.strictEqual(m.n, 31); assert.strictEqual(m.name, 'December 2026'); assert.strictEqual(m.current, true);
  assert.strictEqual(m.ended, false); assert.strictEqual(m.first, '2026-12'); assert.strictEqual(m.nr, true); assert.strictEqual(m.closed, null);
  const of = (id) => m.people.filter((p) => p.crewId === id)[0];
  assert.strictEqual(of('a').nights[22].s, 'nr', 'before the hazri began');
  assert.strictEqual(of('d').nights[23].s, 'nr', 'before he joined');
  assert.strictEqual(of('a').nights[23].s, 'duty');
  assert.strictEqual(of('a').nights[25].s, 'future', 'tonight');
  assert.strictEqual(of('a').nights[25].mark, 'duty');
  assert.strictEqual(of('a').nights[26].s, 'future');
  same(of('a').totals, { duty: 3, off: 0, leave: 0, absent: 0 });
  same(of('s').totals, { duty: 0, off: 1, leave: 2, absent: 0 });
  assert.strictEqual(of('s').nights[24].until, '2026-12-27');
  same(m.open, [{ date: '2026-12-25', n: 1 }]);
  assert.strictEqual(of('a').reg, 'XX00 HZ 0001');
  same(m.people.map((p) => p.name), ['Test Arun', 'Test Bala', 'Test Chet', 'Test Dev', 'Test Sur']);
  ['a', 'd', 's'].forEach((id) => same(H.personMonth(c, id, '2026-12', EVENING), of(id), id));
});

test('an open item counts under the mark counted for now', () => {
  const c = fleet({ drivers: [crew('a', 'Test Arun', 'b1', 1)], nightlist: [list(D, ['b1'])], hazri: [mark('a', 'absent', 19)] });
  const p = H.month(c, '2026-12', EVENING).people[0];
  assert.strictEqual(p.nights[25].open, true);
  same(p.totals, { duty: 0, off: 0, leave: 0, absent: 1 });
});

test('open(): oldest first, tonight included and not ended', () => {
  const c = week();
  c.hazri = c.hazri.concat([mark('a', 'absent', 19)]);
  same(H.open(c, EVENING), { total: 2, nights: [{ date: '2026-12-25', n: 1, ended: true, endedAt: at(D, 6) }, { date: D, n: 1, ended: false, endedAt: at(NEXT_D, 6) }] });
});

test('a closed month: who closed it, and a mark that came after waits for the owner', () => {
  const after = mark('s', 'absent', 23, { afterClose: true, receivedAt: at('2027-01-03', 9) });
  const hm = { id: 'hm-2026-12', month: '2026-12', closedAt: at('2027-01-02', 9), closedByName: 'Test Owner' };
  const c = fleet({ hazri: [stored(fleet(), D), after, hm] });
  const now = at('2027-01-03', 12);
  const n = H.night(c, D, now);
  same(n.closed, { byName: 'Test Owner', at: hm.closedAt });
  same(n.items, []);
  same(n.late.map((l) => [l.id, l.name, l.mark, l.stored]), [['late:' + after.id, 'Test Sur', 'absent', 'off']]);
  assert.strictEqual(H.month(c, '2026-12', now).late.length, 1);
});

/* ===== one function ========================================================================================= */

/* The stubs answer Absent for everybody, which the fixture's board never would: a mark that stays anything else was
 * worked out somewhere other than the function that was replaced. */
function everything() {
  const c = week();
  c.hazri = c.hazri.concat([mark('a', 'absent', 19)]);
  return { night: H.night(c, D, EVENING), month: H.month(c, '2026-12', EVENING),
    person: H.personMonth(c, 'b', '2026-12', EVENING), open: H.open(c, EVENING) };
}
const allAbsent = (people) => Object.keys(people).reduce((o, k) => { o[k] = { mark: 'absent', rests: 'none' }; return o; }, {});
const marksOf = (row) => row.nights.filter((x) => x.s !== 'nr' && (x.s !== 'future' || x.mark)).map((x) => x.mark || x.s);

test('one function: night, month, personMonth and open all go through NextHazri.propose', () => {
  const was = everything(), keep = H.propose;
  assert.strictEqual(was.open.nights.filter((n) => n.date === D).length, 1);
  H.propose = (cache) => ({ people: allAbsent(cache.drivers.reduce((o, d) => { o[d.id] = d; return o; }, {})), items: [], buses: {}, list: [], listSet: true,
    busCounts: { noGate: 0, emptySeat: 0 } });
  let now;
  try { now = everything(); } finally { H.propose = keep; }
  same(now.night.people.map((p) => p.mark), ['absent', 'absent', 'absent', 'absent', 'absent']);
  now.month.people.forEach((p) => assert.strictEqual(p.nights[25].mark, 'absent', 'month(), ' + p.crewId));
  assert.strictEqual(now.person.nights[25].mark, 'absent', 'personMonth()');
  same(now.open.nights.map((n) => n.date), ['2026-12-25'], 'open()');
});

test('one function: and through NextHazri.rules.settle, ended nights and tonight', () => {
  const keep = R.settle;
  R.settle = (stored) => ({ people: allAbsent(stored.people), items: [], open: 0, afterClose: [], counts: {} });
  let now;
  try { now = everything(); } finally { R.settle = keep; }
  assert.ok(now.night.people.every((p) => p.mark === 'absent'), 'night()');
  now.month.people.concat([now.person]).forEach((p) => assert.ok(marksOf(p).length && marksOf(p).every((m) => m === 'absent'), p.crewId + ' ' + marksOf(p)));
  same(now.open, { total: 0, nights: [] });
});

/* ===== what the model keeps between calls ==================================================================== */

/* hazri.js keeps each night as the models read it, and each month's nights, for as long as nothing they were read from
 * can have changed (the speed work of 27 Dec: a month of 164 people was settled again at every draw). Each part of what
 * says "changed" is made to happen here on rows the model has already read, and read back at once. */
test('what is kept is dropped as soon as what it was read from changes: a mark written here, a store pushed onto or read again, the night turning, the rules replaced', async () => {
  const c = fleet(), YM = '2026-12', i = 25;
  const cell = (m, id) => m.people.filter((p) => p.crewId === id)[0].nights[i];
  const read = (now) => ({ night: H.night(c, D, now || EVENING), month: H.month(c, YM, now || EVENING),
    his: H.personMonth(c, 'a', YM, now || EVENING), open: H.open(c, now || EVENING) });
  let r = read();
  same([person(r.night, 'a').mark, cell(r.month, 'a').mark, cell(r.month, 'a').open, r.his.nights[i].mark, r.open.total], ['duty', 'duty', false, 'duty', 0]);
  read();

  /* a mark made on this phone: pushed onto the same rows array, and read before anything reads the store again */
  await H.write(ctxFor(c), { crewId: 'a', date: D, mark: 'absent', via: 'seat' });
  r = read();
  same([person(r.night, 'a').mark, kinds(r.night), cell(r.month, 'a').mark, cell(r.month, 'a').open, r.month.open, r.his.nights[i].mark, r.his.nights[i].open, r.open.total],
    ['absent', ['seated'], 'absent', true, [{ date: D, n: 1 }], 'absent', true, 1], 'the mark written here');

  /* another store pushed onto in place: a gate check on b2 with Sur on its board */
  c.gatechecks.push(check('g1', 'b2', 'released', { d1: 's' }, 21));
  r = read();
  same([person(r.night, 's').mark, person(r.night, 's').rests.by, person(r.night, 'd').mark, cell(r.month, 's').mark], ['duty', 'gate', 'off', 'duty'], 'the gate check');

  /* a store read again: a new array as long as the last, one record in it changed (Bala has left) */
  c.drivers = c.drivers.map((x) => (x.id === 'b' ? Object.assign({}, x, { status: 'left' }) : x));
  r = read();
  assert.ok(!person(r.night, 'b') && !r.month.people.some((p) => p.crewId === 'b'), 'Bala has left');
  /* and one pushed onto the same array */
  c.drivers.push(crew('n', 'Test Nand'));
  r = read();
  assert.ok(r.month.people.some((p) => p.crewId === 'n'), 'the new driver is in the month');
  assert.strictEqual(person(r.night, 'n').mark, 'off');

  /* the same rows the next morning: a night whose list was never set asks for it once it has ended */
  const u = fleet({ nightlist: [], hazri: [mark('s', 'off', 19)] });
  same(kinds(H.night(u, D, EVENING)), []);
  H.month(u, YM, EVENING); H.open(u, EVENING);
  same(kinds(H.night(u, D, MORNING)), ['unset'], 'the night turned');
  same(H.open(u, MORNING).nights.map((n) => [n.date, n.n]), [[D, 1]]);
  /* and has ended, and waits for its stored record */
  r = read(MORNING);
  same([r.night.ended, r.night.wait, cell(r.month, 'a').s, cell(r.month, 'a').mark], [true, true, 'absent', undefined], 'the night turned');
  /* and the stored record arriving */
  c.hazri.push(stored(c, D, c.hazri.filter((e) => e.night === D)));
  r = read(MORNING);
  same([r.night.stored, r.night.wait, person(r.night, 'a').mark], [true, false, 'absent'], 'the stored night');

  /* the rules replaced on the same rows (the "one function" checks stub them) */
  const keep = H.propose;
  H.propose = (cache) => ({ people: allAbsent(cache.drivers.reduce((o, d) => { o[d.id] = d; return o; }, {})), items: [], buses: {}, list: [], listSet: true,
    busCounts: { noGate: 0, emptySeat: 0 } });
  let stubbed;
  try { stubbed = H.night(c, NEXT_D, MORNING); } finally { H.propose = keep; }
  assert.ok(stubbed.people.every((p) => p.mark === 'absent'), 'the replaced propose was read');
  assert.ok(H.night(c, NEXT_D, MORNING).people.some((p) => p.mark === 'duty'), 'and the real one again');
});

/* The month's browser check C5 takes the items out of a stored night in the page's own rows, and puts them back. */
test('a night\'s record changed where it stands, not replaced, is read again at once: a stored night\'s items, an entry\'s mark', () => {
  const c = week(), rec = c.hazri.filter((r) => r.id === 'hn-2026-12-25')[0];
  const sur = (m) => m.people.filter((p) => p.crewId === 's')[0].nights[25];
  let m = H.month(c, '2026-12', EVENING);
  same([m.open, H.open(c, EVENING).total, H.night(c, '2026-12-25', EVENING).items.length, sur(m).mark], [[{ date: '2026-12-25', n: 1 }], 1, 1, 'leave']);
  const items = rec.items;
  rec.items = [];
  m = H.month(c, '2026-12', EVENING);
  same([m.open, H.open(c, EVENING).total, H.night(c, '2026-12-25', EVENING).items.length], [[], 0, 0], 'the items taken out');
  rec.items = items;
  m = H.month(c, '2026-12', EVENING);
  same([m.open, H.open(c, EVENING).total, H.night(c, '2026-12-25', EVENING).items.length], [[{ date: '2026-12-25', n: 1 }], 1, 1], 'and put back');
  /* somebody on a stored night who is on no other: a row of his own in the month */
  const first = c.hazri.filter((r) => r.id === 'hn-2026-12-24')[0];
  first.people = Object.assign({ z: { mark: 'off', rests: 'none' } }, first.people);
  m = H.month(c, '2026-12', EVENING);
  same(m.people.filter((p) => p.crewId === 'z').map((p) => [p.nights[23].s, p.totals.off]), [['off', 1]], 'a person added to a stored night');
  /* tonight's hand mark for Sur, changed in its own record */
  const e = c.hazri.filter((r) => String(r.id).indexOf('hz-') === 0 && r.night === D && r.crewId === 's')[0];
  e.mark = 'absent';
  same([sur(H.month(c, '2026-12', EVENING)).mark, person(H.night(c, D, EVENING), 's').mark, H.personMonth(c, 's', '2026-12', EVENING).nights[25].mark],
    ['absent', 'absent', 'absent'], 'the entry changed');
});

test('a night\'s and a month\'s names, kept once worked out, follow a change of language', () => {
  const c = week();
  W.setLang('en');
  try {
    assert.strictEqual(H.month(c, '2026-12', EVENING).name, 'December 2026');
    assert.strictEqual(H.night(c, D, EVENING).name, 'Saturday, 26 December');
    W.setLang('hi');
    assert.ok(/[\u0900-\u097F]/.test(H.month(c, '2026-12', EVENING).name), 'the month in Hindi');
    assert.ok(/[\u0900-\u097F]/.test(H.night(c, D, EVENING).name), 'the night in Hindi');
    W.setLang('en');
    assert.strictEqual(H.month(c, '2026-12', EVENING).name, 'December 2026');
  } finally { W.setLang('en'); }
});

test('a model handed out is the caller\'s own: changing it changes nothing kept', () => {
  const c = week(), first = H.month(c, '2026-12', EVENING), want = plain(first);
  first.people.pop(); first.people[0].nights[23].s = 'changed'; first.open.length = 0; first.totals.duty = -1;
  same(H.month(c, '2026-12', EVENING), want);
  const n = H.night(c, D, EVENING), nw = plain(n);
  n.people.length = 0; n.items.length = 0;
  same(H.night(c, D, EVENING), nw);
  assert.notStrictEqual(H.personMonth(c, 'a', '2026-12', EVENING), H.personMonth(c, 'a', '2026-12', EVENING));
});

/* ===== the rest ============================================================================================= */

test('markOf is the latest hand mark; history is newest first with the stored mark last', () => {
  const one = mark('s', 'absent', 19), two = mark('s', 'leave', 20, { over: [one.id], reason: 'Test reason' });
  const clear = mark('s', 'clear', 21, { over: [two.id] });
  const c = fleet({ hazri: [stored(fleet(), D, [one, two]), two, one] });
  assert.strictEqual(H.markOf(c, 's', D), 'leave');
  assert.strictEqual(H.markOf(c, 'a', D), null, 'the board is not a hand mark');
  assert.strictEqual(H.markOf(fleet({ hazri: [one, two, clear] }), 's', D), null);
  const h = H.history(c, 's', D);
  same(h.map((x) => [x.mark, x.stored]), [['leave', false], ['absent', false], ['leave', true]]);
  same(h[0], { mark: 'leave', reason: 'Test reason', stored: false, byName: 'Test Mohan', madeAt: at(D, 20), receivedAt: at(D, 20) + 1000, replaced: false });
  const fast = mark('s', 'off', 22, { receivedAt: at(D, 22) });
  assert.strictEqual(H.history(fleet({ hazri: [fast] }), 's', D)[0].replaced, true);
});

test('a number is matched on its last ten digits, among active records', () => {
  const drivers = [crew('a', 'Test Arun', '', 0, { phone: '+91 90000 00001' }), crew('b', 'Test Bala', '', 0, { phone: '9000000001' }),
    crew('x', 'Test Gone', '', 0, { phone: '9000000001', status: 'left' }), crew('c', 'Test Chet', '', 0, { phone: '90000' })];
  same(H.ownNumber(drivers[0], drivers), { last10: '9000000001', shared: [{ crewId: 'b', name: 'Test Bala' }] });
  same(H.ownNumber(drivers[3], drivers), { last10: null, shared: [] });
});

test('on the hazri: not a garage login\'s own record; a login that does not exist takes nobody off', () => {
  assert.strictEqual(H.onHazri(crew('m', 'Test M', '', 0, { userId: 'u-mech' }), USERS), false);
  assert.strictEqual(H.onHazri(crew('m', 'Test M', '', 0, { userId: 'u-drv' }), USERS), true);
  assert.strictEqual(H.onHazri(crew('m', 'Test M', '', 0, { userId: 'u-nobody' }), USERS), true);
});

test('the lists a sheet picks from', () => {
  const c = fleet({ nightlist: [list(D, ['b2', 'b1'])], gatechecks: [check('g3', 'b3', 'released', {}, 22)] });
  same(H.busChoices(c, D, EVENING), [{ busId: 'b1', reg: 'XX00 HZ 0001' }, { busId: 'b2', reg: 'XX00 HZ 0002' }]);
  same(H.busChoices(c, D, MORNING).map((b) => b.busId), ['b1', 'b2', 'b3']);
  same(H.freeOn(c, D, EVENING, 'driver').map((p) => p.crewId), ['s']);
  same(H.freeOn(c, D, EVENING, 'conductor'), []);
  same(H.ranCandidates(c, D).map((b) => [b.busId, b.ticked]), [['b1', true], ['b2', true], ['b3', false]]);
});

test('a mark not yet sent is flagged on its person', () => {
  const m = mark('s', 'absent', 19);
  global.Sync = { pendingIds: (s) => (s === 'hazri' ? [m.id] : []) };
  try {
    const n = H.night(fleet({ hazri: [m] }), D, EVENING);
    assert.strictEqual(person(n, 's').unsent, true);
    assert.strictEqual(person(n, 'a').unsent, false);
  } finally { delete global.Sync; }
});

/* ===== writes: contract §4 ================================================================================== */

function ctxFor(cache, now) {
  const writes = [], calls = [];
  return {
    writes, calls, user: { id: 'u-test', name: 'Test Writer' }, now: () => now || EVENING, rows: (s) => cache[s] || [],
    /* early, and then never finished: a write that waited for the re-read would hang */
    write: (store, obj, opts) => { calls.push(1); writes.push([store, plain(obj)]); opts.early(obj); return new Promise(() => {}); },
    /* several in one transaction and one re-read (next/app.js): `calls` says how many records each call wrote */
    writeMany: (store, objs, opts) => { calls.push(objs.length); objs.forEach((o) => writes.push([store, plain(o)])); opts.early(objs); return new Promise(() => {}); }
  };
}
/* what each entry says, without the id and the time */
const said = (ctx) => ctx.writes.map((w) => { const o = plain(w[1]); delete o.id; delete o.madeAt; return o; });
function shape(ctx) {
  ctx.writes.forEach((w) => {
    assert.strictEqual(w[0], 'hazri');
    assert.ok(/^hz-\d{4}-\d{2}-\d{2}-[A-Za-z0-9_-]{4,64}$/.test(w[1].id), w[1].id);
    assert.strictEqual(w[1].id.slice(3, 13), w[1].night);
    ['receivedAt', 'by', 'late', 'at', 'byName'].forEach((k) => assert.ok(!(k in w[1]), k + ' is the server\'s'));
  });
  assert.strictEqual(new Set(ctx.writes.map((w) => w[1].id)).size, ctx.writes.length);
}

test('write: the contract\'s fields, resolved at early, over naming his heads even before the re-read', async () => {
  const before = mark('a', 'off', 18), ctx = ctxFor(fleet({ hazri: [before] }));
  const one = await H.write(ctx, { crewId: 'a', date: D, mark: 'absent', via: 'seat' });
  const two = await H.write(ctx, { crewId: 'a', date: D, mark: 'duty', busId: 'b1', seat: 'd1' });
  same(said(ctx), [{ night: D, crewId: 'a', mark: 'absent', busId: null, seat: null, over: [before.id], via: 'seat' },
    { night: D, crewId: 'a', mark: 'duty', busId: 'b1', seat: 'd1', over: [one.id], via: 'night' }]);
  assert.strictEqual(ctx.writes[0][1].madeAt, EVENING);
  assert.strictEqual(two.mark, 'duty');
  shape(ctx);
  assert.strictEqual(H.history({ hazri: ctx.rows('hazri') }, 'a', D)[0].byName, 'Test Writer', 'who made it, before the server says');
});

test('write after the end: the reason; with an item, the owner taking a late mark', async () => {
  const ctx = ctxFor(fleet(), MORNING);
  await H.write(ctx, { crewId: 's', date: D, mark: 'absent', reason: '  Test reason ', item: 'late:hz-x' });
  same(said(ctx), [{ night: D, crewId: 's', mark: 'absent', busId: null, seat: null, over: [], via: 'night', reason: 'Test reason', item: 'late:hz-x', answer: 1 }]);
});

test('writeLeave: one entry a night; a shorter end clears the Leave that ran on', async () => {
  const c = fleet(), ctx = ctxFor(c);
  await H.writeLeave(ctx, 's', D, '2026-12-29');
  same(ctx.writes.map((w) => [w[1].night, w[1].mark, w[1].until, w[1].via]),
    ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'].map((d) => [d, 'leave', '2026-12-29', 'leave']));
  same(ctx.calls, [4], 'the four nights in one write: one transaction and one re-read (the-floor-1, the-floor-3)');
  shape(ctx);
  const made = ctx.writes.map((w) => w[1].id);
  ctx.writes.length = 0; ctx.calls.length = 0;
  await H.writeLeave(ctx, 's', D, '2026-12-27');
  same(ctx.writes.map((w) => [w[1].night, w[1].mark, w[1].over]), [['2026-12-26', 'leave', [made[0]]], ['2026-12-27', 'leave', [made[1]]],
    ['2026-12-28', 'clear', [made[2]]], ['2026-12-29', 'clear', [made[3]]]]);
  same(ctx.calls, [4], 'the shorter Leave and the clears after it, in one write');
  assert.strictEqual(H.markOf({ hazri: c.hazri }, 's', '2026-12-28'), null);
});

test('answer: each effect of the chosen answer, or one entry that changes nobody', async () => {
  const c = fleet({ drivers: [crew('a', 'Test Arun', 'b1', 1), crew('d', 'Test Dev', 'b2', 1), crew('e', 'Test Esh', 'b2', 2), crew('s', 'Test Sur')],
    nightlist: [list(D, ['b1', 'b2', 'b3'])], gatechecks: [check('g', 'b2', 'held', {}, 20)], hazri: [mark('a', 'absent', 19)] });
  const n = H.night(c, D, EVENING), item = (id) => n.items.filter((i) => i.id === id)[0];
  let ctx = ctxFor(c);
  await H.answer(ctx, item('held:b2'), 0);
  same(said(ctx).map((e) => [e.crewId, e.mark, e.busId, e.seat, e.item, e.answer, e.via]),
    [['d', 'duty', 'b2', 'd1', 'held:b2', 0, 'item'], ['e', 'duty', 'b2', 'd2', 'held:b2', 0, 'item']]);
  same(ctx.calls, [2], 'both effects in one write');
  shape(ctx);
  ctx = ctxFor(c); await H.answer(ctx, item('empty:b3'), 0);
  same(said(ctx), [{ night: D, crewId: null, mark: null, busId: null, seat: null, over: [], via: 'item', item: 'empty:b3', answer: 0 }]);
  ctx = ctxFor(c); await H.answer(ctx, item('empty:b3'), 1, { people: [{ crewId: 's', seat: 'd1' }] });
  same(said(ctx), [{ night: D, crewId: 's', mark: 'duty', busId: 'b3', seat: 'd1', over: [], via: 'bus', item: 'empty:b3', answer: 1 }]);
  ctx = ctxFor(c); await H.answer(ctx, item('seated:a'), 1);
  same(said(ctx).map((e) => [e.crewId, e.mark, e.busId, e.seat, e.item, e.answer]), [['a', 'duty', 'b1', 'd1', 'seated:a', 1]]);
  assert.strictEqual(ctx.writes[0][1].over.length, 1);
});

test('leaveAsStored writes that the owner left it', async () => {
  const ctx = ctxFor(fleet(), at('2027-01-03', 12));
  await H.leaveAsStored(ctx, { id: 'late:hz-x', crewId: 's', date: D });
  same(said(ctx), [{ night: D, crewId: 's', mark: null, busId: null, seat: null, over: [], via: 'item', item: 'late:hz-x', answer: 0 }]);
});

test('setRan: the answer in hazri, Off for those on a bus left unticked, and no night list touched', async () => {
  const c = fleet({ nightlist: [] });
  c.hazri = [stored(c, D)];
  const ctx = ctxFor(c, MORNING);
  await H.setRan(ctx, D, ['b1']);
  same(said(ctx), [{ night: D, crewId: null, mark: null, busId: null, seat: null, over: [], via: 'ran', item: 'unset', answer: 1, buses: ['b1'] },
    { night: D, crewId: 'd', mark: 'off', busId: null, seat: null, over: [], via: 'ran', item: 'unset', answer: 1 }]);
  same(ctx.calls, [2], 'the answer and its Off in one write');
  shape(ctx);
  same(c.nightlist, []);
  const n = H.night(Object.assign({}, c, { hazri: c.hazri.slice() }), D, MORNING);
  same(n.items, []);
  assert.strictEqual(person(n, 'd').mark, 'off');
});

test('markSeated: only over a hand Absent or Leave for tonight', async () => {
  const absent = mark('a', 'absent', 19), ctx = ctxFor(fleet({ hazri: [absent] }));
  assert.strictEqual(await H.markSeated(ctx, 's', 'b1', 'd1'), false);
  assert.strictEqual(ctx.writes.length, 0);
  assert.strictEqual(await H.markSeated(ctx, 'a', 'b1', 'd1'), true);
  same(said(ctx), [{ night: D, crewId: 'a', mark: 'duty', busId: 'b1', seat: 'd1', over: [absent.id], via: 'seat' }]);
});

test('close waits for the server: 200, items_open, offline, and no client call yet', async () => {
  const c = fleet(), ctx = ctxFor(c);
  same(await H.close(ctx, '2026-12'), { ok: false, why: 'offline' });
  const puts = [];
  global.DB = { putRaw: (s, o) => { puts.push([s, o.id]); return Promise.resolve(o); } };
  let reply;
  global.Sync = { hazriClose: (ym) => { assert.strictEqual(ym, '2026-12'); return Promise.resolve(reply); } };
  try {
    reply = { offline: true };
    same(await H.close(ctx, '2026-12'), { ok: false, why: 'offline' });
    reply = { failed: 409, body: { error: 'items_open', open: 2, nights: [{ date: D, n: 2 }] } };
    same(await H.close(ctx, '2026-12'), { ok: false, why: 'items_open', nights: [{ date: D, n: 2 }] });
    reply = { failed: 409, body: { error: 'not_ended' } };
    same(await H.close(ctx, '2026-12'), { ok: false, why: 'not_ended' });
    same(c.hazri, []);
    reply = { ok: true, body: { ok: true, record: { store: 'hazri', id: 'hm-2026-12', updatedAt: 5, data: { id: 'hm-2026-12', month: '2026-12', closedAt: 4, closedByName: 'Test Owner' } } } };
    same(await H.close(ctx, '2026-12'), { ok: true });
    same(puts, [['hazri', 'hm-2026-12']]);
    same(ctx.writes, [], 'the record is applied, never written to be sent');
    same(H.month(c, '2026-12', EVENING).closed, { byName: 'Test Owner', at: 4 });
  } finally { delete global.Sync; delete global.DB; }
});

/* last: it fills the module's memory of older months */
test('fetchMonth holds an older month in memory, and says false with no signal', async () => {
  const c = fleet({ hazri: [stored(fleet(), '2026-10-16')] }), ctx = ctxFor(c);
  assert.strictEqual(await H.fetchMonth(ctx, '2026-09'), false);
  global.Sync = { hazriMonth: () => Promise.resolve({ offline: true }) };
  try {
    assert.strictEqual(await H.fetchMonth(ctx, '2026-09'), false);
    const night = stored(fleet({ nightlist: [list('2026-09-30', ['b1'])] }), '2026-09-30');
    global.Sync = { hazriMonth: () => Promise.resolve({ ok: true, body: { month: '2026-09', firstNight: '2026-09-30', records: [{ store: 'hazri', id: night.id, data: night }] } }) };
    assert.strictEqual(H.night(c, '2026-09-30', EVENING).state, 'notHere');
    assert.strictEqual(await H.fetchMonth(ctx, '2026-09'), true);
    const n = H.night(c, '2026-09-30', EVENING);
    assert.strictEqual(n.state, 'ok'); assert.strictEqual(n.stored, true); assert.strictEqual(n.first, '2026-09-30');
    assert.strictEqual(H.night(c, '2026-09-29', EVENING).state, 'before');
    assert.strictEqual(H.month(c, '2026-09', EVENING).state, 'ok');
    same(c.hazri.map((r) => r.id), ['hn-2026-10-16'], 'held in memory, not in the rows');
  } finally { delete global.Sync; }
});

/* ===== no other file reads what a mark is made from ========================================================= */

const READS = /(?:rows|write|pendingIds|load)\(\s*\[?\s*['"]hazri['"]|cache\.hazri\b|cache\[['"]hazri['"]\]|gatechecks/;

test('no other next/sheets/hazri*.js names the hazri store or gatechecks', () => {
  assert.ok(READS.test("ctx.rows('hazri')") && READS.test('S.cache.hazri') && READS.test("'gatechecks'"), 'the search cannot fail');
  assert.ok(!READS.test("ctx.can('hazri')"), 'the capability is not the store');
  const files = fs.readdirSync(path.join(NEXT, 'sheets')).filter((f) => /^hazri.+\.js$/.test(f));
  assert.ok(files.length >= 5, files.join());
  same(files.filter((f) => READS.test(fs.readFileSync(path.join(NEXT, 'sheets', f), 'utf8'))), []);
});

(async () => {
  let fails = 0;
  for (const t of tests) {
    try {
      let timer;
      await Promise.race([Promise.resolve().then(t.fn), new Promise((_, no) => { timer = setTimeout(() => no(new Error('timed out')), 5000); })]);
      clearTimeout(timer);
      console.log('  ok  ' + t.name);
    } catch (e) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String(e && e.stack || e).split('\n').slice(0, 8).join('\n        ')); }
  }
  console.log(fails ? '\n' + fails + ' of ' + tests.length + ' failed' : '\nall ' + tests.length + ' ok');
  process.exit(fails ? 1 : 0);
})();
