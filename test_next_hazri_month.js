/* "Hazri for the month" (next/sheets/hazrimonth.js): the strip, the file, the Close footer in each state, the People row
 * and the words. Spec: docs/v2/plan/crew-hazri-ui.md sections 4.3 and 8, checks C2, C3, C14 and C17; slice HZ6 of
 * crew-hazri-frontend-slices.md. The month model is hazri.js's and is stood in for here; what needs a real page is
 * test_next_hazri_month_browser.js.
 * Run: node test_next_hazri_month.js   (plain node, no browser; exits non-zero on any failure) */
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
require(path.join(NEXT, 'screens', 'tonight.js'));        // the role words
require(path.join(NEXT, 'screens', 'fleet.js'));          // shNotRecorded
global.NextHazri = require(path.join(NEXT, 'sheets', 'hazri.js'));
global.NextHazriUi = require(path.join(NEXT, 'sheets', 'hazriui.js'));
require(path.join(NEXT, 'sheets', 'hazrinight.js'));       // "Nobody is on the hazri"
const M = require(path.join(NEXT, 'sheets', 'hazrimonth.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const online = (v) => Object.defineProperty(global, 'navigator', { value: { onLine: v }, configurable: true, writable: true });
const at = (s) => Date.parse(s + '+05:30');

const IDS = ('hzMonthTitle hzLateN hzLateSub hzTotals hzDownload hzDownloadSub hzDownloaded hzDrivers hzConductors hzName hzLD hzLO hzLL hzLA hzRowAria '
  + 'hzTotalsOne hzDownloadSubOne hzPeople hzPeopleOne hzNights hzNightsOne hzClose hzSettleFirst hzSettleFirstOne hzMonthNotEnded hzCloseQ hzCloseBody hzCloseOk hzNotNow hzClosing hzClosed adPl_hazriMonth').split(' ');

/* ---------------------------------------------------------------- a month as NextHazri.month gives it */
function person(crewId, name, role, marks, open) {
  const nights = [], totals = { duty: 0, off: 0, leave: 0, absent: 0 };
  marks.forEach((s, i) => {
    nights.push({ date: '2026-12-' + String(i + 1).padStart(2, '0'), s, open: (open || []).indexOf(i) >= 0 });
    if (totals[s] !== undefined) totals[s]++;
  });
  return { crewId, name, role, rec: null, reg: 'XX00 HZ 0001', leftOn: null, nights, totals };
}
const thirtyOne = (s) => Array.from({ length: 31 }, () => s);
function monthOf(more) {
  const marks = thirtyOne('duty');
  marks[1] = 'nr'; marks[2] = 'future'; marks[13] = 'absent';
  return Object.assign({
    ym: '2026-12', name: 'December 2026', n: 31, state: 'ok', first: '2026-01', current: false, ended: true, closed: null, open: [],
    people: [person('a', '=1+1', 'driver', marks, [3]), person('b', 'Test Bala', 'conductor', thirtyOne('off'))],
    totals: { duty: 3560, off: 966, leave: 254, absent: 228 }, late: [], nr: true
  }, more || {});
}

/* ---------------------------------------------------------------- C17 */
const layers = (css) => {
  assert(css.startsWith('background-image:linear-gradient(to right,'), css.slice(0, 60));
  return css.slice('background-image:'.length).split('),linear-gradient(').map((l) => l.match(/(var\(--[\w-]+\)|transparent) [\d.]+% (calc\([^)]*\)|[\d.]+%)|(var\(--[\w-]+\)|transparent) calc\([^)]*\) [\d.]+%/g));
};

test('C17: 31 nights give two layers of 62 stops, and an absent night 14 is red with a 1px gap after it', () => {
  const marks = thirtyOne('duty');
  marks[13] = 'absent';
  const css = M.stripStyle(marks), l = layers(css);
  assert.strictEqual(l.length, 2);
  assert.deepStrictEqual(l.map((x) => x.length), [62, 62]);
  assert.strictEqual(l[1][26], 'var(--red) 41.935% calc(45.161% - 1px)');
  assert.strictEqual(l[1][27], 'transparent calc(45.161% - 1px) 45.161%');
});

test('the strip: a night not recorded is a dash on the upper layer, a night to come is nothing, a to-settle night amber', () => {
  const l = layers(M.stripStyle(['nr', 'future', 'settle', 'off']));
  assert.strictEqual(l[0][0].split(' ')[0], 'var(--chevron)');
  assert.deepStrictEqual([0, 2, 4, 6].map((i) => l[1][i].split(' ')[0]), ['transparent', 'transparent', 'var(--amber)', 'var(--fill-hover)']);
});

/* ---------------------------------------------------------------- C14 */
const OPTS = { now: at('2027-01-02T10:14:00'), by: 'Test Owner' };

test('C14: the file has the BOM, CRLF, three head lines, a line a person by name, the key line', () => {
  const out = M.csv(monthOf(), OPTS);
  assert.strictEqual(out.charCodeAt(0), 0xFEFF);
  assert(!/[^\r]\n/.test(out), 'a bare newline');
  const lines = out.slice(1).split('\r\n');
  assert.deepStrictEqual(lines.slice(0, 4), ['"Hazri","December 2026"', '"Not closed. It may still change."', '"Downloaded on 2 Jan 2027 at 10:14 by Test Owner"', '""']);
  assert(lines[4].startsWith('"Name","Role","1","2",') && lines[4].endsWith(',"31","On duty","Off","Leave","Absent"'), lines[4]);
  assert.strictEqual(lines.length, 9);
  assert(lines[5].startsWith('"\'=1+1","Driver",'), lines[5]);
  assert(lines[6].startsWith('"Test Bala","Conductor","O",'), lines[6]);
  assert(lines[6].endsWith(',"0","31","0","0"'), lines[6]);
  assert.strictEqual(lines[8], '"D = On duty, O = Off, L = Leave, A = Absent, ? = still to settle, - = not recorded, blank = not ended"');
  const cells = lines[5].split(',');
  assert.deepStrictEqual([cells[2], cells[3], cells[4], cells[5], cells[15]], ['"D"', '"-"', '""', '"D?"', '"A"']);
});

test('C14: closed says by whom, the file is English in a Hindi app, and no ten-digit run or bus is in it', () => {
  W.setLang('hi');
  try {
    const m = monthOf({ closed: { byName: 'Test Owner', at: at('2027-01-01T09:00:00') } });
    m.people.forEach((p) => { p.rec = { phone: '9000000001', aadhaar: '900000000002', salary: 9000000003 }; });
    const out = M.csv(m, OPTS);
    assert(out.indexOf('"Closed on 1 Jan 2027 by Test Owner"') > 0, out.slice(0, 120));
    assert(out.indexOf('"Test Bala","Conductor"') > 0);
    assert(!/\d{10}/.test(out), 'a ten-digit run');
    assert(out.indexOf('XX00') < 0, 'a bus in the file');
    assert(!/[\u0900-\u097F]/.test(out), 'Hindi in the file');
  } finally { W.setLang('en'); }
});

/* ---------------------------------------------------------------- the sheet on a stand-in handle */
function ctxFor(role, more) {
  return Object.assign({
    user: { id: 'u', name: 'Test Owner', role }, can: (cap) => Caps.can(role, cap), now: () => at('2026-12-26T20:00:00'),
    rows: () => [], arriving: () => '', load: () => Promise.resolve(), open: () => {}, redraw: () => {}
  }, more || {});
}
function draw(month, role, more) {
  const was = NextHazri.month;
  NextHazri.month = () => month;
  try {
    const spec = App.registry().sheets.hazriMonth({ ym: month.ym }, ctxFor(role || 'owner', more));
    const act = { innerHTML: '', style: {} };
    const out = { spec, act, body: '' };
    const h = { el: { querySelector: (s) => (s === '.k-sheet-act' ? act : null), addEventListener: () => {} }, renew: (html) => { out.body = html; } };
    if (spec.onOpen) spec.onOpen(h);
    return out;
  } finally { NextHazri.month = was; }
}
const footer = (month, role, more) => draw(month, role, more).act.innerHTML;
const off = (html) => /aria-disabled="true"/.test(html);

test('the footer, for the owner, in each state', () => {
  online(true);
  let f = footer(monthOf());
  assert(/Close December 2026/.test(f) && !off(f) && /data-control="hazri-close"/.test(f), f);
  f = footer(monthOf({ open: [{ date: '2026-12-14', n: 2 }, { date: '2026-12-20', n: 1 }] }));
  assert(/Settle 3 items first/.test(f) && !off(f) && !/Close December/.test(f), f);
  assert(/Settle 1 item first/.test(footer(monthOf({ open: [{ date: '2026-12-14', n: 1 }] }))));
  f = footer(monthOf({ ended: false, current: true }));
  assert(/Close December 2026/.test(f) && off(f) && /data-why="The month ends at 06:00 on 1 Jan\."/.test(f), f);
  online(false);
  f = footer(monthOf());
  assert(off(f) && /data-why="Needs a connection"/.test(f), f);
  online(true);
  f = footer(monthOf(), 'owner', { arriving: () => 'Loading' });
  assert(off(f) && /data-why="Wait until everything has arrived\."/.test(f), f);
  const closed = draw(monthOf({ closed: { byName: 'Test Owner', at: at('2027-01-01T09:00:00') } }));
  assert.strictEqual(closed.act.innerHTML, '');
  assert(/hz-state-ok/.test(closed.body) && /Closed on 1 Jan 2027 by Test Owner/.test(closed.body), 'the state line');
});

test('C2: without hazriClose there is no footer, and no group of late marks', () => {
  online(true);
  const late = monthOf({ closed: { byName: 'Test Owner', at: 1 }, late: [{ id: 'late:x', crewId: 'a', name: 'Test Arun', date: '2026-12-14', mark: 'absent', byName: 'Mohan' }] });
  ['supervisor', 'crewmanager'].forEach((role) => {
    const d = draw(monthOf(), role);
    assert.strictEqual(d.spec.actions, undefined);
    assert.strictEqual(d.act.innerHTML, '');
    assert(!/Arrived after closing/.test(draw(late, role).body));
  });
  assert(/Arrived after closing · 1/.test(draw(late).body) && /Night of 14 Dec · Absent · Mohan/.test(draw(late).body));
  const office = draw(monthOf(), 'office');
  assert(/You cannot open this/.test(office.spec.body) && !office.spec.onOpen);
});

test('the body: --n, totals grouped, to settle, the rows and their totals, 200 and then more', () => {
  online(true);
  let b = draw(monthOf({ open: [{ date: '2026-12-13', n: 2 }] })).body;
  assert(/style="--n:31"/.test(b) && /data-control="hazri-month"/.test(b));
  assert(/3,560 duty nights · 254 leave · 228 absent · 966 off/.test(b), 'totals');
  assert(/Sunday, 13 December/.test(b), 'to settle');
  assert(/aria-label="Test Bala, Conductor: 0 on duty, 31 off, 0 leave, 0 absent"/.test(b));
  assert(/<b class="hz-z">0<\/b><b>31<\/b>/.test(b) && /<b class="hz-ab">1<\/b>/.test(b));
  assert(/Not recorded/.test(b) && !/Not recorded/.test(draw(monthOf({ nr: false })).body));
  const many = monthOf({ people: Array.from({ length: 205 }, (x, i) => person('p' + i, 'Test ' + i, 'driver', thirtyOne('duty'))) });
  b = draw(many).body;
  assert.strictEqual(b.split('class="hz-mrow"').length - 1, 200);
  assert(/Show 5 more/.test(b));
  b = draw(monthOf(), 'owner', { arriving: () => 'Loading' }).body;
  assert(/aria-disabled="true" data-why="Wait until everything has arrived\."[^>]*data-act="hzDl"/.test(b), 'Download is not held');
});

test('a month the phone does not hold is asked for with a signal, and said to be missing with none, never drawn empty', () => {
  const was = NextHazri.fetchMonth, asked = [];
  NextHazri.fetchMonth = (ctx, ym) => { asked.push(ym); return new Promise(() => {}); };
  try {
    const away = monthOf({ state: 'notHere', people: [] });
    let b = draw(away).body;
    assert.deepStrictEqual(asked, ['2026-12']);
    assert(/k-sk/.test(b) && !/hz-mrow|hzDl/.test(b), 'no skeleton while it is asked');
    online(false);
    b = draw(away).body;
    assert.strictEqual(asked.length, 1);
    assert(/December 2026 is not on this phone\./.test(b) && !/hz-mrow|hzDl/.test(b), b);
  } finally { NextHazri.fetchMonth = was; }
});

/* ---------------------------------------------------------------- the People row */
test('C2: the People row for the owner, the supervisor and the crew manager, and not for the office', () => {
  const was = NextHazri.open;
  NextHazri.open = () => ({ total: 5, nights: [{ date: '2026-11-30', n: 2 }, { date: '2026-12-24', n: 3 }] });
  try {
    ['owner', 'supervisor', 'crewmanager'].forEach((role) => {
      const row = App.slotRows('peopleTop', ctxFor(role)).filter((r) => r.indexOf('data-control="hazri-month"') >= 0);
      assert.strictEqual(row.length, 1, role);
      assert(/Hazri for the month/.test(row[0]) && /December 2026/.test(row[0]) && /k-tone-amber">3 to settle/.test(row[0]), row[0]);
      assert(/hazriMonth/.test(row[0]) && /2026-12/.test(row[0]));
    });
    assert(!App.slotRows('peopleTop', ctxFor('office')).some((r) => r.indexOf('hazri') >= 0));
  } finally { NextHazri.open = was; }
});

test('one person and one night are said in the singular', () => {
  online(true);
  const marks = thirtyOne('nr');
  marks[29] = 'duty'; marks[30] = 'off';
  const b = draw(monthOf({ people: [person('a', 'Test Arun', 'driver', marks)], totals: { duty: 1, off: 1, leave: 0, absent: 0 } })).body;
  assert(b.indexOf('1 duty night · 0 leave · 0 absent · 1 off') >= 0, b.slice(b.indexOf('hz-counts'), b.indexOf('hz-counts') + 120));
  assert(b.indexOf('December 2026 · 1 person<') >= 0 && b.indexOf('1 people') < 0, 'the file\'s line');
});

/* the dialog's sentence, as Close would ask it of the owner for this month */
function asked(month) {
  const was = Kit.dialog, now = NextHazri.month, on = {}, kitOn = Kit.on;
  let body = '';
  Kit.dialog = (o) => { body = o.body; return new Promise(() => {}); };
  Kit.on = (el, act, fn) => { on[act] = fn; };
  NextHazri.month = () => month;
  try {
    const spec = App.registry().sheets.hazriMonth({ ym: month.ym }, ctxFor('owner'));
    spec.onOpen({ el: { querySelector: () => null, addEventListener: () => {} }, renew: () => {} });
    on.hzClose();
  } finally { Kit.dialog = was; Kit.on = kitOn; NextHazri.month = now; }
  return body;
}
test('Close counts the nights the hazri recorded, not the calendar\'s, in the singular at one', () => {
  online(true);
  const two = thirtyOne('nr'), one = thirtyOne('nr');
  two[29] = 'duty'; two[30] = 'off'; one[30] = 'duty';
  assert(asked(monthOf({ people: [person('a', 'Test Arun', 'driver', two), person('b', 'Test Bala', 'driver', one)] }))
    .indexOf('2 people, 2 nights. After this, only you can change a mark in December 2026') === 0, asked(monthOf({ people: [person('a', 'Test Arun', 'driver', two)] })));
  assert(asked(monthOf({ people: [person('a', 'Test Arun', 'driver', one)] })).indexOf('1 person, 1 night. After this') === 0, asked(monthOf({ people: [person('a', 'Test Arun', 'driver', one)] })));
});

test('a month before the hazri began says the night it began, not a month', () => {
  online(true);
  const was = NextHazri.night;
  NextHazri.night = () => ({ first: '2026-12-25' });
  try {
    const b = draw(monthOf({ ym: '2026-11', state: 'before', first: '2026-12', people: [] })).body;
    assert(b.indexOf('The hazri began on the night of 25 December.') >= 0, b);
  } finally { NextHazri.night = was; }
});

test('a month with nobody on the hazri says so, and not that nothing matches', () => {
  online(true);
  const b = draw(monthOf({ people: [] })).body;
  assert(b.indexOf('Nobody is on the hazri') >= 0 && b.indexOf(W.t('shNothing', [''])) < 0, b);
});

/* ---------------------------------------------------------------- words */
test('C3: the 31 ids and the sheet label, English and Hindi, no emoji and no exclamation mark', () => {
  assert.strictEqual(IDS.length, 32);
  const all = W.all();
  IDS.forEach((id) => {
    assert(all[id] && all[id].en && all[id].hi, id);
    assert(/[\u0900-\u097F]/.test(all[id].hi), id + ' Hindi');
    assert(!/!|\p{Extended_Pictographic}/u.test(all[id].en + all[id].hi), id);
  });
});

let failed = 0;
tests.forEach((t) => {
  try { online(true); t.fn(); console.log('  ok  ' + t.name); }
  catch (e) { failed++; console.log(' FAIL ' + t.name + '\n      ' + String(e && e.message || e).split('\n').join('\n      ')); }
});
console.log(failed ? '\n' + failed + ' FAILED' : '\nall ' + tests.length + ' passed');
process.exit(failed ? 1 : 0);
