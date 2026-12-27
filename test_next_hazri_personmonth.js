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
    'खाली: 5 · अवकाश: 3 · ग़ैरहाज़िर: 1',
    'खाली: 3, 4, 10, 11, 17 दिसंबर',
    'अवकाश: 24, 25, 26 दिसंबर',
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
  assert.ok(!lines.some((l) => /^(अवकाश|ग़ैरहाज़िर): \d+.*दिसंबर/.test(l)));
  assert.ok(lines.indexOf('Test Suresh, Conductor') >= 0 && lines.indexOf('Test Suresh, कंडक्टर') >= 0);
});

test('one duty night is "1 night" in both languages, in the message and on the tile', () => {
  const nights = cells({}).map((c, i) => Object.assign(c, { s: i ? 'off' : 'duty' }));
  const person = { name: 'Test Suresh', role: 'driver', nights, totals: { duty: 1, off: 30, leave: 0, absent: 0 } };
  const lines = P.message(person, MONTH).split('\n');
  assert.ok(lines.indexOf('On duty: 1 night') >= 0 && lines.indexOf('ड्यूटी पर: 1 रात') >= 0, lines.join(' | '));
  const was = H.personMonth;
  H.personMonth = (c, id, ym, now, facts) => { Object.assign(facts || {}, { ym: '2026-12', n: 31, state: 'ok', first: '2026-01', closed: null }); return Object.assign({ leftOn: null }, person); };
  try {
    fill();
    const body = App.registry().sheets.hazriPersonMonth({ crewId: 'd1', ym: '2026-12' }, ctxAs('owner')).body;
    assert.ok(/>night</.test(body) && !/>nights</.test(body), body.slice(body.indexOf('hz-tiles'), body.indexOf('hz-tiles') + 300));
  } finally { H.personMonth = was; }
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
  'hzNightsUnit hzNightUnit hzMsgDutyOne hzEachNight hzNotEnded hzRunNr hzLeftOn hzSend hzSendWhy hzCopied hzMsgHead hzMsgDuty hzMsgOthers hzMsgDates hzDutyNights adPl_hazriPersonMonth'.split(' ').forEach((id) => {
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

/* ===== what his month asks for once, or no longer at all (the speed work of 27 Dec, UI 15's B3) ============== */

/* d1's nights stored from `first` to 25 Dec, On duty and Off in turn; tonight (26 Dec) is proposed. With `closed`, November
   is closed. */
function fillFrom(first, closed) {
  fill();
  const nights = [];
  for (let d = Date.parse(first + 'T00:00:00Z'); d <= Date.parse('2026-12-25T00:00:00Z'); d += 86400000) nights.push(new Date(d).toISOString().slice(0, 10));
  S.cache.hazri = nights.map((night, i) => ({
    id: 'hn-' + night, night, kind: 'night', endAt: at(night + 'T23:00:00') + 7 * 3600000, items: [], buses: {}, entries: [],
    list: ['b1'], listSet: true, busCounts: { noGate: 0, emptySeat: 0 },
    people: { d1: i % 3 ? { mark: 'duty', busId: 'b1', seat: 'd1', rests: 'end' } : { mark: 'off', rests: 'none' } }
  }));
  if (closed) S.cache.hazri.push({ id: 'hm-2026-11', month: '2026-11', closedByName: 'Test Bhuwan', closedAt: at('2026-12-01T10:00:00') });
}
const pmBody = (ym) => App.registry().sheets.hazriPersonMonth({ crewId: 'd1', ym }, ctxAs('owner')).body;
const named = (date, lang, o) => new Date(date + 'T12:00:00Z').toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', Object.assign({ timeZone: 'UTC' }, o));

test('his month names each night, the month and the duty nights row as the browser does, in each language in turn', () => {
  /* The names are kept, one per language: a weekday's by its weekday (23 Nov is a Monday, 23 Dec a Wednesday), and a
     language switched to and back gives its own names, not the other's. */
  fillFrom('2026-11-20');
  try {
    ['en', 'hi', 'en', 'hi'].forEach((lang) => {
      W.setLang(lang);
      ['2026-11', '2026-12'].forEach((ym) => {
        const body = pmBody(ym);
        const rows = [...body.matchAll(/data-act="hzNight" data-args="(\d{4}-\d\d-\d\d)"><span class="k-row-main"><span class="k-row-title">([^<]*)</g)];
        assert.ok(rows.length >= 6, lang + ' ' + ym + ': ' + rows.length + ' nights drawn');
        rows.forEach(([, date, title]) => assert.strictEqual(title, named(date, lang, { weekday: 'short' }) + ', ' + NextHazriUi.dayShort(date), lang + ' ' + date));
        assert.ok(body.indexOf('<h3 class="hz-bn">' + named(ym + '-15', lang, { month: 'long', year: 'numeric' }) + '</h3>') >= 0, lang + ' ' + ym + ': the month\'s title');
      });
      const row = entry('owner', CREW)[0];
      assert.ok(row.indexOf(W.t('hzDutyNights', [named('2026-12-15', lang, { month: 'long' })])) >= 0, lang + ': ' + row);
    });
  } finally { W.setLang('en'); }
});

test('his month says of the month itself what month() says, in each state, without month() being asked', () => {
  const FACTS = ['ym', 'name', 'n', 'state', 'first', 'current', 'ended', 'closed'];
  const seen = new Set();
  const same = (ym, what) => {
    const facts = {}, row = H.personMonth(S.cache, 'd1', ym, NOW, facts), m = H.month(S.cache, ym, NOW), want = {};
    FACTS.forEach((k) => { want[k] = m[k]; });
    assert.deepStrictEqual(facts, want, what + ' ' + ym);
    assert.deepStrictEqual(row, H.personMonth(S.cache, 'd1', ym, NOW), what + ' ' + ym + ': his row is the same with it as without');
    seen.add(m.state + (m.closed ? ' closed' : ''));
  };
  fillFrom('2026-11-20', true);
  ['2026-10', '2026-11', '2026-12', '2027-01'].forEach((ym) => same(ym, 'stored from 20 Nov'));
  delete S.cache.gatechecks;
  same('2026-12', 'a store not read yet');
  ['ok', 'ok closed', 'before', 'loading'].forEach((s) => assert.ok(seen.has(s), 'a month ' + s + ' was compared: ' + [...seen].join(', ')));
  /* the sheet asks month() for nothing */
  fillFrom('2026-11-20', true);
  const was = H.month;
  H.month = () => { throw new Error('month() asked'); };
  try { ['2026-10', '2026-11', '2026-12'].forEach((ym) => pmBody(ym)); } finally { H.month = was; }
});

test('the arrow to the month before says the first night exactly where night() would say it is before it', () => {
  /* The sheet asks night() only when the first night is in this month or later: before that, the month before's last
     night cannot be "before". Here it is compared with asking every time. */
  let said = 0, unsaid = 0;
  ['2026-12-01', '2026-12-23', '2026-11-30', '2026-11-20', '2026-11-01'].forEach((first) => {
    fillFrom(first);
    ['2026-10', '2026-11', '2026-12', '2027-01'].forEach((ym) => {
      const p = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 0)).toISOString().slice(0, 10);
      const want = H.month(S.cache, ym, NOW).state !== 'loading' && H.night(S.cache, p, NOW).state === 'before';
      const got = /data-act="hzBefore"[^>]*data-why="/.test(pmBody(ym));
      assert.strictEqual(got, want, 'first night ' + first + ', ' + ym);
      if (want) said++; else unsaid++;
    });
  });
  assert.ok(said >= 5 && unsaid >= 5, said + ' said, ' + unsaid + ' not');
});

/* ===== what is kept between draws (the speed work of 27 Dec, round 2: UI 15's B3 and B8) ===================== */

/* d1 from fillFrom, with a Leave by hand from 29 Nov to 2 Dec (its entries stored with those nights), an item on 12 Dec,
   a hand mark tonight, and a close record on October, which is before the hazri began. */
function fillKept() {
  fillFrom('2026-11-20', true);
  const leave = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'];
  S.cache.hazri.forEach((r) => {
    if (leave.indexOf(r.night) >= 0) {
      const e = { id: 'hz-' + r.night + '-d1', night: r.night, crewId: 'd1', mark: 'leave', reason: 'Test leave', over: [],
        madeAt: at(r.night + 'T20:00:00'), receivedAt: at(r.night + 'T20:00:01') };
      S.cache.hazri.push(e);
      r.entries = [e.id];
      r.people = { d1: { mark: 'leave', rests: 'mark', entryId: e.id } };
    }
    if (r.night === '2026-12-12') {
      r.people = { d1: { mark: 'off', rests: 'none', item: 'over:d1' } };
      r.items = [{ id: 'over:d1', kind: 'over', crewId: 'd1', ref: { busId: 'b1' }, answers: [
        { effects: [{ crewId: 'd1', mark: 'off' }] }, { effects: [{ crewId: 'd1', mark: 'duty', busId: 'b1', seat: 'extra' }] }] }];
    }
  });
  S.cache.hazri.push({ id: 'hz-2026-12-26-d1', night: '2026-12-26', crewId: 'd1', mark: 'absent', reason: 'Test absent', over: [],
    madeAt: at('2026-12-26T20:00:00'), receivedAt: at('2026-12-26T20:00:01') });
  S.cache.hazri.push({ id: 'hm-2026-10', month: '2026-10', closedByName: 'Test Bhuwan', closedAt: at('2026-11-01T10:00:00') });
}

test('his month asked again is his month as it is now: each record it is read from changed where it stands, the language, and what was handed out', () => {
  fillKept();
  const rec = (id) => S.cache.hazri.filter((r) => r.id === id)[0];
  /* afresh: month() builds every row from the nights, which it keeps by their own records */
  const fresh = (ym) => H.month(S.cache, ym, NOW).people.filter((p) => p.crewId === 'd1')[0];
  const his = (ym) => { const facts = {}; return { row: H.personMonth(S.cache, 'd1', ym, NOW, facts), facts }; };
  const cell = (ym, day) => his(ym).row.nights[day - 1];
  const check = (what) => ['2026-11', '2026-12'].forEach((ym) => assert.deepStrictEqual(his(ym).row, fresh(ym), what + ' ' + ym));
  const rows = S.cache.hazri;

  check('as stored');
  assert.deepStrictEqual([cell('2026-11', 29).until, cell('2026-12', 12).open, cell('2026-12', 26).mark, his('2026-11').facts.closed.byName,
    his('2026-10').facts.state, his('2026-10').facts.closed.byName], ['2026-12-02', true, 'absent', 'Test Bhuwan', 'before', 'Test Bhuwan']);

  rec('hn-2026-12-10').people = { d1: { mark: 'absent', rests: 'none' } };
  assert.strictEqual(cell('2026-12', 10).s, 'absent', 'a stored night\'s marks replaced on its record');
  rec('hn-2026-12-12').items = [];
  assert.strictEqual(cell('2026-12', 12).open, false, 'a stored night\'s items taken out');
  rec('hz-2026-12-26-d1').mark = 'off';
  assert.strictEqual(cell('2026-12', 26).mark, 'off', 'tonight\'s hand mark changed in its record');
  /* read through from November: 2 Dec is no night of November's */
  rec('hz-2026-12-02-d1').mark = 'clear';
  assert.strictEqual(cell('2026-11', 29).until, '2026-12-01', 'the Leave\'s last night taken back, in the month after');
  rec('hm-2026-11').closedByName = 'Test Other';
  assert.strictEqual(his('2026-11').facts.closed.byName, 'Test Other', 'the close changed in its record');
  /* a month before the hazri began reads no night, only its close */
  rec('hm-2026-10').closedByName = 'Test Other';
  assert.strictEqual(his('2026-10').facts.closed.byName, 'Test Other', 'the close of a month with no night read');
  check('after each change');
  assert.strictEqual(rows, S.cache.hazri, 'the same rows array throughout');

  try {
    W.setLang('hi');
    assert.ok(/[\u0900-\u097F]/.test(his('2026-12').facts.name), 'the month\'s name in Hindi: ' + his('2026-12').facts.name);
    W.setLang('en');
    assert.strictEqual(his('2026-12').facts.name, 'December 2026');
  } finally { W.setLang('en'); }

  const a = his('2026-12'), want = JSON.stringify(a);
  a.row.nights[0].s = 'changed'; a.row.nights.pop(); a.row.totals.duty = -1; a.facts.closed = 'changed';
  const b = his('2026-11');
  b.facts.closed.byName = 'changed';
  assert.strictEqual(JSON.stringify(his('2026-12')), want, 'what was handed out is the caller\'s own');
  assert.strictEqual(his('2026-11').facts.closed.byName, 'Test Other');
});

test('a night\'s title is the kit\'s day, with its year when the app\'s clock is in another year, and it follows the clock', () => {
  /* The kit adds the year by its clock, which the app sets to ctx.now (app.js). December is drawn in December, then from
     January, then in December again. */
  fillFrom('2026-11-20');
  const titles = (now) => {
    Kit.setClock(() => now);
    const body = App.registry().sheets.hazriPersonMonth({ crewId: 'd1', ym: '2026-12' }, Object.assign(ctxAs('owner'), { now: () => now })).body;
    return [...body.matchAll(/data-act="hzNight" data-args="(\d{4}-\d\d-\d\d)"><span class="k-row-main"><span class="k-row-title">([^<]*)</g)];
  };
  const JAN = at('2027-01-05T21:00:00');
  try {
    [NOW, JAN, NOW, JAN].forEach((now) => {
      const rows = titles(now);
      assert.ok(rows.length >= 20, rows.length + ' nights');
      rows.forEach(([, date, title]) => assert.strictEqual(title, named(date, 'en', { weekday: 'short' }) + ', ' + Kit.day(Date.parse(date + 'T12:00:00+05:30')),
        new Date(now).toISOString() + ' ' + date));
      assert.strictEqual(rows[0][2].indexOf('2026') >= 0, now === JAN, 'the year said from January only: ' + rows[0][2]);
    });
  } finally { Kit.setClock(null); }
});

test('the duty nights row is for the month of tonight\'s night, which turns at its end, and back', () => {
  /* The night of 31 Dec ends at 06:00 on 1 Jan: until then the row is December's. */
  fill();
  const rowAt = (s) => App.slotRows('personHazri', Object.assign(ctxAs('owner'), { now: () => at(s) }), CREW)[0];
  [['2027-01-01T05:59:59', 'December', '2026-12'], ['2027-01-01T06:00:00', 'January', '2027-01'], ['2027-01-01T05:59:59', 'December', '2026-12'],
    ['2026-12-01T05:59:59', 'November', '2026-11'], ['2027-01-01T06:00:00', 'January', '2027-01'], ['2026-12-31T06:00:00', 'December', '2026-12']].forEach(([s, word, ym]) => {
    const row = rowAt(s);
    assert.ok(row.indexOf(W.t('hzDutyNights', [word])) >= 0, s + ': ' + row);
    assert.ok(row.indexOf(ym) >= 0 && row.indexOf('&quot;ym&quot;:&quot;' + ym + '&quot;') >= 0, s + ': ' + ym + ' in ' + row);
  });
});

let failed = 0;
tests.forEach((t) => {
  try { t.fn(); console.log('  ok  ' + t.name); }
  catch (e) { failed++; console.log('FAIL  ' + t.name + '\n      ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n      ')); }
});
console.log((tests.length - failed) + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
