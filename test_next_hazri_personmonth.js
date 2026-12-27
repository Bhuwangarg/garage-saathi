/* A person's month of the crew hazri (next/sheets/hazripersonmonth.js), and the person sheet's two changes
 * (next/screens/fleet.js F1 and F2). Spec: docs/v2/plan/crew-hazri-ui.md sections 2.4, 4.4 and 9; checks C2, C15 and
 * C20; the slice is HZ7 of crew-hazri-frontend-slices.md. The taps and the drawn sheet are
 * test_next_hazri_personmonth_browser.js. Every name, number and registration is invented.
 * Run: node test_next_hazri_personmonth.js   (plain node, no browser; exits non-zero on any failure) */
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
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));          // fleet.js reads the cache and formats through it
require(path.join(NEXT, 'screens', 'tonight.js'));        // the seat words
require(path.join(NEXT, 'screens', 'fleet.js'));          // the person sheet and the role words
const H = require(path.join(NEXT, 'sheets', 'hazri.js'));
global.NextHazri = H;
global.NextHazriUi = require(path.join(NEXT, 'sheets', 'hazriui.js'));
const P = require(path.join(NEXT, 'sheets', 'hazripersonmonth.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const at = (s) => Date.parse(s + '+05:30');
const NOW = at('2026-12-26T21:00:00');

/* ===== the message ======================================================================================== */

const cells = (marks) => Array.from({ length: 31 }, (_, i) => {
  const day = i + 1, date = '2026-12-' + String(day).padStart(2, '0');
  return { date, s: Object.keys(marks).find((m) => marks[m].indexOf(day) >= 0) || 'duty', open: false };
});
const MONTH = { ym: '2026-12', closed: { byName: 'Bhuwan', at: at('2027-01-01T10:00:00') } };

test('the message of a closed December is UI 9.4\'s two blocks', () => {
  const person = { name: 'Test Ramesh', role: 'driver', nights: cells({ off: [3, 4, 10, 11, 17], leave: [24, 25, 26], absent: [14] }),
    totals: { duty: 20, off: 5, leave: 3, absent: 1 } };
  const want = [
    'महालक्ष्मी ट्रैवल्स: दिसंबर 2026 की हाज़िरी',
    'Test Ramesh, ड्राइवर',
    'ड्यूटी पर: 20 रातें',
    'खाली: 5 · छुट्टी: 3 · ग़ैरहाज़िर: 1',
    'खाली: 3, 4, 10, 11, 17 दिसंबर',
    'छुट्टी: 24, 25, 26 दिसंबर',
    'ग़ैरहाज़िर: 14 दिसंबर',
    'Bhuwan ने 1 जनवरी 2027 को बंद किया',
    '',
    'Mahalaxmi Travels: hazri for December 2026',
    'Test Ramesh, Driver',
    'On duty: 20 nights',
    'Off: 5 · Leave: 3 · Absent: 1',
    'Off: 3, 4, 10, 11, 17 December',
    'Leave: 24, 25, 26 December',
    'Absent: 14 December',
    'Closed on 1 January 2027 by Bhuwan'
  ].join('\n');
  ['en', 'hi'].forEach((lang) => { W.setLang(lang); assert.strictEqual(P.message(person, MONTH), want, 'sent from an app in ' + lang); });
  W.setLang('en');
});

test('a mark with no nights has no dates line, and a conductor is called one', () => {
  const person = { name: 'Test Suresh', role: 'conductor', nights: cells({ off: [2] }), totals: { duty: 30, off: 1, leave: 0, absent: 0 } };
  const lines = P.message(person, MONTH).split('\n');
  assert.ok(lines.indexOf('Off: 2 December') >= 0);
  assert.ok(!lines.some((l) => /^(Leave|Absent): \d+.*December/.test(l)));
  assert.ok(!lines.some((l) => /^(छुट्टी|ग़ैरहाज़िर): \d+.*दिसंबर/.test(l)));
  assert.ok(lines.indexOf('Test Suresh, Conductor') >= 0 && lines.indexOf('Test Suresh, कंडक्टर') >= 0);
});

/* ===== Send ================================================================================================ */

test('Send: each row of UI 9.1\'s table', () => {
  const me = { id: 'd1', name: 'Test Ramesh', phone: '+91 90000 00001', status: 'active' };
  const other = { id: 'd2', name: 'Test Suresh', phone: '9000000001', status: 'active' };
  const shut = { closed: MONTH.closed }, open = { closed: null };
  assert.deepStrictEqual(P.sendState(me, [me], shut), { why: '', last10: '9000000001' });
  assert.deepStrictEqual(P.sendState(me, [me], open), { why: W.t('hzSendWhy'), last10: null });
  assert.deepStrictEqual(P.sendState(me, [me, other], shut), { why: W.t('hzShared', ['Test Suresh']), last10: null });
  assert.deepStrictEqual(P.sendState({ id: 'd1' }, [me], shut), { why: W.t('hzNoNumber'), last10: null });
  /* a record that left holds no claim on the number */
  assert.strictEqual(P.sendState(me, [me, Object.assign({}, other, { status: 'left' })], shut).why, '');
});

/* ===== the person sheet ==================================================================================== */

const CREW = { id: 'd1', name: 'Test Ramesh', crewRole: 'driver', status: 'active', busId: 'b1', seat: 1 };
const GARAGE = { id: 'd2', name: 'Test Mohan', crewRole: 'driver', status: 'active', userId: 'u-mech' };
function fill() {
  S.cache = {
    drivers: [CREW, GARAGE], users: [{ id: 'u-mech', role: 'mechanic' }], buses: [{ id: 'b1', regNo: 'XX00 HZ 0001' }],
    nightlist: [], gatechecks: [],
    /* two stored nights of this month on duty, one off; tonight is proposed by the rules over the board */
    hazri: [['2026-12-24', 'duty'], ['2026-12-25', 'off'], ['2026-12-23', 'duty']].map((p) => ({
      id: 'hn-' + p[0], night: p[0], kind: 'night', endAt: at(p[0] + 'T23:00:00') + 7 * 3600000,
      people: { d1: { mark: p[1], busId: p[1] === 'duty' ? 'b1' : null, seat: p[1] === 'duty' ? 'd1' : null, rests: 'end' } }, items: [], buses: {}
    })),
    crewnotes: [], fuel: [], def: [], maintenance: [], breakdowns: [], challans: [], reviews: []
  };
}
const ctxAs = (role) => ({
  role, user: { id: 'u-x', role }, can: (cap) => Caps.can(role, cap), now: () => NOW, rows: (s) => S.cache[s] || [], desk: false,
  load: () => Promise.resolve(), arriving: () => '', redraw: () => {}
});
const sheetBody = (role, id) => App.registry().sheets.person({ id }, ctxAs(role)).body;
const entry = (role, d) => App.slotRows('personHazri', ctxAs(role), d);

test('C2, C20: the duty nights row is for a crew record and only with hazri, and says the month\'s On duty total', () => {
  fill();
  const total = H.personMonth(S.cache, 'd1', '2026-12', NOW).totals.duty;
  assert.ok(total >= 2, 'the fixture gives him duty nights: ' + total);
  ['owner', 'supervisor', 'crewmanager'].forEach((role) => {
    const rows = entry(role, CREW);
    assert.strictEqual(rows.length, 1, role);
    assert.ok(rows[0].indexOf('Duty nights in December') >= 0);
    assert.ok(new RegExp('>\\s*' + total + '\\s*<').test(rows[0]), 'the figure ' + total + ' in ' + rows[0]);
    assert.ok(rows[0].indexOf('data-control="hazri-person-month"') >= 0 && rows[0].indexOf('hazriPersonMonth') >= 0);
  });
  ['office', 'driver', 'mechanic', 'store'].forEach((role) => assert.strictEqual(entry(role, CREW).length, 0, role));
  assert.strictEqual(entry('owner', GARAGE).length, 0, 'a garage login is not on the hazri');
});

test('the row gives no figure while what it is counted from is not on the phone', () => {
  fill();
  delete S.cache.gatechecks;
  const rows = entry('owner', CREW);
  assert.strictEqual(rows.length, 1);
  assert.ok(!/>\s*\d+\s*</.test(rows[0]), rows[0]);
});

test('F1: the group stands between the last 90 days and Signing in, under Hazri', () => {
  fill();
  const body = sheetBody('owner', 'd1');
  const a = body.indexOf(W.t('n4FlPeriod90')), b = body.indexOf('>Hazri<'), c = body.indexOf('Duty nights in December'), d = body.indexOf(W.t('n4FlDocs'));
  assert.ok(a >= 0 && b > a && c > b && d > c, [a, b, c, d].join(' '));
  assert.ok(sheetBody('office', 'd1').indexOf('Duty nights') < 0 && sheetBody('office', 'd1').indexOf('>Hazri<') < 0);
});

test('C20, F2: a crew record has no Days in, a garage login does', () => {
  fill();
  assert.ok(sheetBody('owner', 'd1').indexOf('Days in') < 0, 'crew: no Days in');
  assert.ok(sheetBody('office', 'd1').indexOf('Days in') < 0, 'for nobody');
  assert.ok(sheetBody('owner', 'd2').indexOf('Days in') >= 0, 'garage login: Days in');
  assert.ok(sheetBody('owner', 'd2').indexOf('Duty nights') < 0);
});

test('F2: without NextHazri both records have Days in, and no hazri group', () => {
  fill();
  delete global.NextHazri;
  try {
    ['d1', 'd2'].forEach((id) => {
      const body = sheetBody('owner', id);
      assert.ok(body.indexOf('Days in') >= 0, id);
      assert.ok(body.indexOf('Duty nights') < 0, id);
    });
  } finally { global.NextHazri = H; }
});

test('the words have English and Hindi, with no emoji and no "!"', () => {
  const all = W.all();
  'hzNightsUnit hzEachNight hzNotEnded hzRunNr hzLeftOn hzSend hzSendWhy hzCopied hzMsgHead hzMsgDuty hzMsgOthers hzMsgDates hzDutyNights adPl_hazriPersonMonth'.split(' ').forEach((id) => {
    const w = all[id];
    assert.ok(w && w.en && w.hi, id);
    assert.ok(!/[!\p{Extended_Pictographic}]/u.test(w.en + w.hi), id);
  });
});

test('the sheet is registered behind hazri, and without it shows only that it cannot be opened', () => {
  assert.deepStrictEqual(App.controls().hazriPersonMonth, { hazri: { id: 'hazri-person-month', where: 'sheet:hazriPersonMonth' } });
  fill();
  const spec = App.registry().sheets.hazriPersonMonth({ crewId: 'd1' }, ctxAs('office'));
  assert.ok(spec.body.indexOf(W.t('shNoOpen')) >= 0 && !spec.actions);
});

let failed = 0;
tests.forEach((t) => {
  try { t.fn(); console.log('  ok  ' + t.name); }
  catch (e) { failed++; console.log('FAIL  ' + t.name + '\n      ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n      ')); }
});
console.log((tests.length - failed) + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
