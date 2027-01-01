/* The crew hazri's night and Tonight's Hazri row (next/sheets/hazrinight.js): who gets the row and what it says, the
 * sheet for somebody who may not open it, the groups and each row's sub line, and the words. Spec:
 * docs/v2/plan/crew-hazri-ui.md 4.1, 5 and 14; checks C2 and C3; slice HZ4 of crew-hazri-frontend-slices.md. What needs
 * a real page (answering, the choosing sheets, 360px) is test_next_hazri_night_browser.js.
 * Run: node test_next_hazri_night.js   (plain node, no browser; exits non-zero on any failure) */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const path = require('path');

const NEXT = path.join(__dirname, 'next');
const V2 = path.join(__dirname, 'v2');
global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'], ['CrewRv', 'crewrv'], ['Caps', 'caps']]
  .forEach((p) => { global[p[0]] = require(path.join(V2, p[1] + '.js')); });
global.App = require(path.join(NEXT, 'app.js'));
global.S = { cache: {} };
require(path.join(NEXT, 'screens', 'tonight.js'));        // the seat words and the list's
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextHazri = require(path.join(NEXT, 'sheets', 'hazri.js'));
global.NextHazriUi = require(path.join(NEXT, 'sheets', 'hazriui.js'));
const N = require(path.join(NEXT, 'sheets', 'hazrinight.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

const at = (date, h, m) => Date.parse(date + 'T00:00:00Z') + (h * 60 + (m || 0)) * 60000 - 19800000;
const D = '2026-12-26';
const EVENING = at(D, 21, 30);

/* ===== the fleet ============================================================================================ */

const person = (id, name, busId, more) => Object.assign({ id, name, crewRole: 'driver', status: 'active', busId: busId || null }, more);
const con = (id, name, busId) => person(id, name, busId, { crewRole: 'conductor' });
const bus = (id, n) => ({ id, regNo: 'XX00 HZ 000' + n });
const entry = (night, crewId, mark, more) => Object.assign({ id: 'hz-' + night + '-' + crewId + '-' + mark, night, crewId, mark, busId: null, seat: null,
  over: [], via: 'night', madeAt: at(night, 18, 30), receivedAt: at(night, 18, 30), byName: 'Mohan' }, more);
const list = (night, ids) => {
  const buses = {};
  ids.forEach((id) => { buses[id] = { running: true, at: at(night, 17, 0) }; });
  return { id: 'nl-' + night, date: night, buses };
};

function fleet(o) {
  return Object.assign({
    users: [], hazri: [], gatechecks: [],
    buses: [bus('b1', 1), bus('b2', 2), bus('b3', 3)],
    drivers: [person('d1', 'Zubin Gate', 'b1', { driverSlot: 1 }), con('c1', 'Asha Gate', 'b1'),
      person('d2', 'Kiran Now', 'b2', { driverSlot: 1 }), person('d3', 'Bala Marked'), person('d4', 'Dev Leave'),
      person('d5', 'Esha Once'), person('d6', 'Farid Absent'), person('d7', 'Gita Off')],
    nightlist: [list(D, ['b1', 'b2'])]
  }, o);
}
const GATE = { id: 'gc-1', busId: 'b1', status: 'released', night: D, boardAt: at(D, 21, 5), startedAt: at(D, 21, 0),
  board: { d1: 'd1', d2: null, con: 'c1', over: [] } };
const MARKS = [
  entry(D, 'd3', 'duty', { busId: 'b2', seat: 'd2', madeAt: at(D, 20, 12), receivedAt: at(D, 20, 12) }),
  entry(D, 'd4', 'leave'), entry('2026-12-27', 'd4', 'leave'), entry('2026-12-28', 'd4', 'leave'), entry('2026-12-29', 'd4', 'leave'),
  entry(D, 'd5', 'leave'),
  entry(D, 'd6', 'absent', { madeAt: at(D, 20, 12), receivedAt: at(D, 20, 12) })
];

function ctxOf(role, now, cache) {
  global.S.cache = cache;
  return { can: (c) => Caps.can(role, c), now: () => now, rows: (s) => cache[s] || [], arriving: () => '', user: { id: 'u-x', name: 'Test' }, load: () => Promise.resolve() };
}
const sheet = (name, args, ctx) => App.registry().sheets[name](args, ctx);
const text = (html) => html.replace(/<[^>]+>/g, '|').replace(/&#39;/g, "'").replace(/\|+/g, '|');
const row = (ctx) => App.slotRows('tonightTop', ctx).join('');

/* ================================================================= C2: the Tonight row */

/* an ended night, stored, with one item nobody has answered */
const storedNight = (night) => ({ id: 'hn-' + night, night, at: at(night, 6), endAt: at(night, 6) + 86400000, listSet: true, list: ['b1'], entries: [],
  people: { d7: { mark: 'off', rests: 'none', item: 'over:d7' } }, buses: {}, busCounts: { noGate: 0, emptySeat: 0 },
  items: [{ id: 'over:d7', kind: 'over', crewId: 'd7', ref: { busId: 'b1', counted: 'end' },
    answers: [{ effects: [{ crewId: 'd7', mark: 'off' }] }, { effects: [{ crewId: 'd7', mark: 'duty', busId: 'b1', seat: 'extra' }] }] }] });
/* a third driver on a bus is tonight's item */
const overflow = () => { const f = fleet(); f.drivers.push(person('d8', 'Hari Extra', 'b1', { driverSlot: 2 }), person('d9', 'Ila Extra', 'b1')); return f; };

test('C2: the row is drawn for the crew manager and the supervisor, and not for the office or a driver', () => {
  ['crewmanager', 'supervisor'].forEach((role) => {
    const html = row(ctxOf(role, EVENING, fleet()));
    assert(/data-control="hazri-night"/.test(html), role + ' has no row');
    assert(text(html).indexOf('|Hazri|') >= 0 && text(html).indexOf('Nothing to settle') >= 0, role + ': ' + text(html));
    assert(!/to settle\|/.test(text(html).replace('Nothing to settle', '')), 'a figure on the right with nothing to settle');
    assert(/"date":"2026-12-26"|&quot;date&quot;:&quot;2026-12-26&quot;/.test(html), 'opens another night: ' + html);
  });
  ['office', 'driver'].forEach((role) => assert.strictEqual(row(ctxOf(role, EVENING, overflow())), '', role + ' has the row'));
});

test('the row with an item only tonight: Tonight so far, 1 to settle in amber, tonight', () => {
  const html = row(ctxOf('crewmanager', EVENING, overflow()));
  assert(text(html).indexOf('Tonight so far') >= 0 && text(html).indexOf('|1 to settle|') >= 0, text(html));
  assert(/k-tone-amber/.test(html));
  assert(html.indexOf('2026-12-26') >= 0);
});

test('the row with an earlier night open: the oldest is named and opened, and all are counted', () => {
  const f = overflow();
  f.hazri = [storedNight('2026-12-23'), storedNight('2026-12-24'), Object.assign(storedNight('2026-12-25'), { items: [], people: {} })];
  const html = row(ctxOf('supervisor', EVENING, f));
  assert(text(html).indexOf('Night of Wednesday, 23 December') >= 0, text(html));
  assert(text(html).indexOf('|3 to settle|') >= 0, text(html));
  assert(/date(&quot;|"):(&quot;|")2026-12-23/.test(html), html);
});

test('the row says nothing of the night while its stores are not read', () => {
  const f = fleet();
  delete f.hazri;
  const t = text(row(ctxOf('crewmanager', EVENING, f)));
  assert(t.indexOf('Hazri') >= 0 && t.indexOf('settle') < 0, t);
});

/* ================================================================= the sheet */

test('C2: opened by the office, the sheet is "You cannot open this" and nothing else', () => {
  ['hazriNight', 'hazriBus', 'hazriRan'].forEach((name) => {
    const spec = sheet(name, { date: D, busId: 'b1', itemId: 'x' }, ctxOf('office', EVENING, overflow()));
    assert(text(spec.body).indexOf(W.t('shNoOpen')) >= 0, name);
    assert(!/hz-bar|k-search|data-act|hz-item/.test(spec.body) && !spec.actions && !spec.onOpen, name + ' draws more: ' + spec.body);
  });
});

const groups = (body) => body.split('id="hz-n-groups">')[1].split('id="hz-n-foot"')[0];
const heads = (body) => (groups(body).match(/<h2 class="k-section-t">[^<]*/g) || []).map((h) => h.split('>')[1]);
const rowsOf = (body) => groups(body).split('data-act="hzPerson"').slice(1).map((r) => text('<x' + r.split('</button>')[0]).split('|').filter((s) => s.trim() && !/^[A-Z]{1,2}$/.test(s)));
const lineOf = (body, name) => rowsOf(body).filter((r) => r.indexOf(name) >= 0)[0].filter((s) => s !== name);

test('groups run On duty, Leave, Absent, Off, by name, with the sub line of what each mark rests on', () => {
  const body = sheet('hazriNight', { date: D }, ctxOf('crewmanager', EVENING, fleet({ gatechecks: [GATE], hazri: MARKS.slice() }))).body;
  assert.deepStrictEqual(heads(body), ['On duty · 4', 'Leave · 2', 'Absent · 1', 'Off · 1']);
  assert.deepStrictEqual(rowsOf(body).map((r) => r[0]), ['Asha Gate', 'Bala Marked', 'Kiran Now', 'Zubin Gate', 'Dev Leave', 'Esha Once', 'Farid Absent', 'Gita Off']);
  assert.deepStrictEqual(lineOf(body, 'Zubin Gate'), ['XX00 HZ 0001 · Driver 1 · board at the gate check, 21:05']);
  assert.deepStrictEqual(lineOf(body, 'Asha Gate'), ['XX00 HZ 0001 · Conductor · board at the gate check, 21:05']);
  assert.deepStrictEqual(lineOf(body, 'Kiran Now'), ['XX00 HZ 0002 · Driver 1 · board now']);
  assert.deepStrictEqual(lineOf(body, 'Bala Marked'), ['XX00 HZ 0002 · Driver 2 · marked by Mohan, 20:12']);
  assert.deepStrictEqual(lineOf(body, 'Dev Leave'), ['Marked by Mohan, 18:30 · until 29 Dec']);
  assert.deepStrictEqual(lineOf(body, 'Esha Once'), ['Marked by Mohan, 18:30']);
  assert.deepStrictEqual(lineOf(body, 'Farid Absent'), ['Marked by Mohan, 20:12']);
  assert.deepStrictEqual(lineOf(body, 'Gita Off'), []);
  assert(text(body).indexOf('4 on duty · 2 leave · 1 absent · 1 off') >= 0, 'the counts line');
  assert(body.indexOf('Ends at 06:00 on 27 Dec') >= 0, 'the state line');
  assert(body.indexOf('Hazri for December 2026') >= 0, 'the foot');
});

test('an ended night reads "board at 06:00", and says it has ended', () => {
  const body = sheet('hazriNight', { date: D }, ctxOf('crewmanager', at('2026-12-27', 9), fleet({ hazri: [storedNight('2026-12-25')] }))).body;
  assert.deepStrictEqual(lineOf(body, 'Kiran Now'), ['XX00 HZ 0002 · Driver 1 · board at 06:00']);
  assert(body.indexOf('Ended at 06:00 on 27 Dec. A change now needs a reason.') >= 0);
  assert(/data-args="1"[^>]*>/.test(body) && !/data-args="1"[^>]*aria-disabled/.test(body), 'Night after is held on an ended night');
});

test('singular words at one', () => {
  const f = fleet({ nightlist: [list(D, ['b1'])] });
  f.drivers = [person('d1', 'Zubin Gate', 'b1', { driverSlot: 1 }), person('d8', 'Hari Extra', 'b1', { driverSlot: 2 }), person('d9', 'Ila Extra', 'b1')];
  const body = sheet('hazriNight', { date: D }, ctxOf('crewmanager', EVENING, f)).body, t = text(body);
  assert(t.indexOf('|To settle · 1|') >= 0, t);
  assert(t.indexOf('|Off · 1|') >= 0, t);
  assert(t.indexOf('1 bus on the list had no gate check · 1 ran with an empty seat') >= 0, t);
  assert(/k-b-orange">To settle/.test(groups(body)), 'the person who is an item carries no badge');
});

test('tonight with no list set: the row that opens it, only for who may set it', () => {
  const unset = () => fleet({ nightlist: [] });
  assert(/data-act="hzList"/.test(sheet('hazriNight', { date: D }, ctxOf('crewmanager', EVENING, unset())).body));
  const no = Object.assign(ctxOf('crewmanager', EVENING, unset()), { can: (c) => c === 'hazri' });
  assert(!/hzList/.test(sheet('hazriNight', { date: D }, no).body));
});

/* a night that has not ended has no 06:00 to speak of: its card says what is so now, and asks what will happen */
test('a bus with nobody on it: a running night says "now" and "will not run", an ended one "at 06:00" and "did not run"', () => {
  const crewless = () => fleet({ nightlist: [list(D, ['b1', 'b2', 'b3'])], hazri: [storedNight('2026-12-25')] });
  const card = (now) => text(sheet('hazriNight', { date: D }, ctxOf('crewmanager', now, crewless())).body.split('data-item="empty:b3"')[1].split('</article>')[0]);
  const running = card(EVENING);
  assert(running.indexOf("On the night's list. Nobody is on its seats now, and it has had no gate check.") >= 0, running);
  assert(running.indexOf('|Counted for now: will not run|') >= 0 && running.indexOf('|It will not run|') >= 0, running);
  assert(!/06:00|did not|was on its/.test(running), running);
  const ended = card(at('2026-12-27', 9));
  assert(ended.indexOf("On the night's list. Nobody was on its seats at 06:00, and it had no gate check.") >= 0, ended);
  assert(ended.indexOf('|Counted for now: did not run|') >= 0 && ended.indexOf('|It did not run|') >= 0, ended);
});

/* ================================================================= C3: the words */

test('C3: the ids of these sheets, each with English and Hindi, no emoji or symbol and no exclamation mark', () => {
  const ids = ('hzNightBefore hzNightAfter hzIsTonight hzEnds hzEnded hzClosedOwner hzToSettleN hzSoFar hzNothing hzCounts hzNoGate hzNoGateOne hzEmptySeat hzEmptySeatOne hzGroupN hzSubGate hzSubEnd hzSubNow hzSubMarkedBus hzSubBy hzSubUntil hzUnsetSub hzMonthOf hzNobodyT hzNobodyS hzBusTitle hzNobody hzBusSave hzBusSaveOne hzChooseOne hzBusSaved hzRanSave hzRanSaveOne hzRanSaveNone').split(' ');
  assert.strictEqual(ids.length, 34);
  const all = ids.concat(['adPl_hazriNight', 'adPl_hazriBus', 'adPl_hazriRan']);
  assert.deepStrictEqual(Object.keys(N.WORDS).sort(), all.slice().sort());
  all.forEach((id) => {
    const w = W.all()[id];
    /* "On duty · 112" is its two parts and nothing else in either language */
    assert(w && w.en && (/[ऀ-ॿ]/.test(w.hi) || id === 'hzGroupN' && w.hi === w.en), id + ' lacks a language');
    assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(w.en + w.hi), id + ' has a symbol character');
    assert(!/!/.test(w.en + w.hi), id + ' has an exclamation mark');
  });
});

let failed = 0;
for (const t of tests) {
  try { t.fn(); console.log('  ok  ' + t.name); }
  catch (e) { failed++; console.log(' FAIL ' + t.name + '\n        ' + String((e && e.message) || e).split('\n').join('\n        ')); }
}
console.log(failed ? '\n' + failed + ' failed' : '\nall ok');
process.exit(failed ? 1 : 0);
