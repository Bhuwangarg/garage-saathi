/* Tests for bus timing in Saathi Next: next/screens/ontime.js ("On time"), the Fleet > Buses entry row, the ontime and
 * btTrip sheets, the desk place, and the read call in v2/sync.js.
 * Run: node test_next_ontime.js   (plain node, no browser; exits non-zero on any failure)
 * Spec: docs/v2/plan/bus-timing-ui.md (the signed-off UI), docs/v2/plan/bus-timing-ux.md, plan Task 8.
 *
 * What is claimed, and how:
 *   - the entry row is drawn for owner and supervisor only (App.slotRows on the real App, every role in App.HOMES);
 *   - a "missed" stop is drawn as "No GPS at stop" and never as late, an "unmeasured" one as "Not measured", never
 *     late; a dropping point is never "left early";
 *   - an unknown percentage ({ok:0, n:0}) is a dash, never 0; pct(0, 0) is null and pct(0, 5) is 0;
 *   - every word the file registers has English and Hindi, none has an emoji or an exclamation mark;
 *   - the bus correction ("Change", act btChange) is drawn only for a ctx holding busTiming;
 *   - rowsNow / rowsDay / rowsFix are pure and run here with no document;
 *   - the timer rule (UI 3.1): after a Now read settles exactly one timeout is pending; after close none is, and a read
 *     that settles after close arms nothing; no setInterval in the file;
 *   - the read goes through Sync.busRead under /v2/data/ (the old app's worker never keeps it), saves are POSTs;
 *   - picking a bus while the first copy of the records is arriving: no bus is "No buses in the app yet" only because the
 *     register has not come, and the list is drawn again under what is typed when it has;
 *   - index.html and next/sw.js load ontime.js / ontime.css, the desk lists the place behind busTiming.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.stack || e && e.message).split('\n').slice(0, 6).join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* ------------------------------------------------------------------ the page's globals, as index.html loads them */
assert.strictEqual(typeof document, 'undefined', 'this test runs with no document');
global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'], ['CrewRv', 'crewrv'], ['Caps', 'caps']]
  .forEach((p) => { global[p[0]] = require(path.join(V2, p[1] + '.js')); });
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
require(path.join(NEXT, 'sheets', 'busmap.js'));
const before = Object.keys(W.all());
const OT = require(path.join(NEXT, 'screens', 'ontime.js'));
const MINE = Object.keys(W.all()).filter((k) => before.indexOf(k) < 0);
const read = (p) => fs.readFileSync(p, 'utf8');
const SRC = read(path.join(NEXT, 'screens', 'ontime.js'));
const CSS = read(path.join(NEXT, 'screens', 'ontime.css'));
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
/* 21 Dec 2026, 21:40 IST = 16:10 UTC */
const NOW = Date.UTC(2026, 11, 21, 16, 10);
const ist = (date, hh, mm) => { const p = date.split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2], hh, mm) - 19800000; };
const TODAY = '2026-12-21', YDAY = '2026-12-20';

function stop(seq, name, sched, status, o) {
  return Object.assign({ seq, name, kind: 'boarding', sched, arrived: null, left: null, status, delayMin: null, expected: null }, o || {});
}
function trip(o) {
  return Object.assign({
    serviceId: 'S1', route: 'Jaipur - Varanasi', date: TODAY, depSched: ist(TODAY, 21, 30), reg: 'RJ14PA1023', regText: 'RJ14 PA 1023',
    source: 'gate', originName: 'Jaipur', state: 'ontime', delayMin: 0, lastPing: NOW - 2 * MIN, next: null, dep: null, arr: null,
    stopsOk: 0, stopsMeasured: 0, worst: null, stops: []
  }, o || {});
}

/* fake timers, a fake handle, a ctx */
function fakeTimers() {
  const q = []; let t = 0, id = 0;
  const real = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, setInterval: global.setInterval };
  const f = {
    intervals: 0,
    pending: () => q.length,
    advance(ms) { const end = t + ms; for (;;) { q.sort((a, b) => a.at - b.at || a.id - b.id); if (!q.length || q[0].at > end) break; const x = q.shift(); t = x.at; x.fn(); } t = end; },
    restore() { global.setTimeout = real.setTimeout; global.clearTimeout = real.clearTimeout; global.setInterval = real.setInterval; }
  };
  global.setTimeout = (fn, ms) => { const x = { fn, at: t + (ms || 0), id: ++id }; q.push(x); return x.id; };
  global.clearTimeout = (h) => { const i = q.findIndex((x) => x.id === h); if (i >= 0) q.splice(i, 1); };
  global.setInterval = () => { f.intervals++; return 0; };
  return f;
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function fakeEl() {
  return { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], isConnected: true, innerHTML: '' };
}
function handle() {
  const h = { el: fakeEl(), body: '', updates: 0, closed: false, update(html) { h.body = html; h.updates++; }, close() { h.closed = true; } };
  return h;
}
function ctxFor(role, o) {
  o = o || {};
  const opened = [];
  return {
    user: { id: 'u-' + role, role }, role, desk: !!o.desk,
    can: (c) => (o.can ? o.can(c) : Caps.can(role, c)),
    rows: (s) => (o.rows && o.rows[s]) || [],
    now: () => NOW, load: async () => {}, write: async () => {}, redraw: () => { opened.push(['redraw']); }, go: () => {},
    open: (n, a) => { opened.push([n, a]); return null; }, opened
  };
}
function fakeSync(answers) {
  const calls = [];
  global.Sync = {
    busRead: (which, date) => { calls.push(['read', which, date]); const a = answers[which]; return Promise.resolve(typeof a === 'function' ? a(date) : a); },
    busSave: (p, body) => { calls.push(['save', p, body]); const a = answers[p]; return Promise.resolve(typeof a === 'function' ? a(body) : a); }
  };
  return calls;
}

/* ================================================================== who sees it */

test('busTiming is held by owner and supervisor only', () => {
  Object.keys(App.HOMES).forEach((r) => assert.strictEqual(Caps.can(r, 'busTiming'), r === 'owner' || r === 'supervisor', r));
});

test('entry row in Fleet > Buses: owner and supervisor get it, first (order 5), and nobody else does', () => {
  delete global.Sync;
  Object.keys(App.HOMES).forEach((r) => {
    const rows = App.slotRows('busesTop', ctxFor(r));
    const has = rows.some((h) => h.indexOf('data-control="bt-open"') >= 0);
    assert.strictEqual(has, r === 'owner' || r === 'supervisor', r + (has ? ' gets' : ' does not get') + ' the row');
    if (has) {
      assert.ok(rows[0].indexOf(W.t('btTitle')) >= 0, r + ': the On time row is not first');
      assert.ok(/"sheet":"ontime"/.test(rows[0].replace(/&quot;/g, '"')), 'it opens the ontime sheet');
    }
  });
  /* the row is behind busTiming itself, not behind Fleet or the live map: an owner without it gets no row */
  const no = ctxFor('owner', { can: (c) => c !== 'busTiming' && Caps.can('owner', c) });
  assert.ok(!App.slotRows('busesTop', no).some((h) => h.indexOf('data-control="bt-open"') >= 0), 'drawn without busTiming');
});

test('the entry row says what is running, or yesterday, from its cache', () => {
  const r = OT.entryText({ now: { services: 3, trips: [trip({ state: 'late', delayMin: 12, depSched: NOW - HOUR }), trip({ serviceId: 'S2', depSched: NOW - HOUR })] }, status: 'ok' }, NOW);
  assert.strictEqual(r.sub, W.t('btEntryRunning', [2]));
  assert.deepStrictEqual(r.right, { text: W.t('btEntryLate', [1]), tone: 'red' });
  assert.strictEqual(r.seg, 'now');
  const ok = OT.entryText({ now: { services: 3, trips: [trip({ depSched: NOW - HOUR })] }, status: 'ok' }, NOW);
  assert.deepStrictEqual(ok.right, { text: W.t('btEntryAllOk'), tone: 'green' });
  const y = OT.entryText({ now: { services: 3, trips: [] }, yday: { headline: { dep: { ok: 41, n: 50 } } }, status: 'ok' }, NOW);
  assert.strictEqual(y.sub, W.t('btEntryYday')); assert.strictEqual(y.right, '82%'); assert.strictEqual(y.seg, 'day');
  const z = OT.entryText({ now: { services: 3, trips: [] }, yday: { headline: { dep: { ok: 0, n: 0 } } }, status: 'ok' }, NOW);
  assert.strictEqual(z.sub, W.t('btEntryNoneYday')); assert.strictEqual(z.right, '\u2014', 'nothing measured is a dash, never 0%');
  assert.strictEqual(OT.entryText({ status: 'offline' }, NOW).sub, W.t('shOffline'));
  assert.strictEqual(OT.entryText({ status: 'fail' }, NOW).sub, W.t('btEntryNoFig'));
  const none = OT.entryText({ status: null }, NOW);
  assert.ok(!none.sub && !none.right && none.seg === 'auto', 'not loaded: title only');
});

test('the entry row keeps an answer 10 minutes, a failure too, a lost question 1 minute, and "no signal" not at all', async () => {
  const realNow = Date.now, nav = Object.getOwnPropertyDescriptor(global, 'navigator');
  let wall = NOW, online = false;
  Date.now = () => wall;
  Object.defineProperty(global, 'navigator', { configurable: true, get: () => ({ onLine: online }) });
  try {
    OT._resetEntry();
    const c = ctxFor('owner'), board = { ok: true, body: { services: 3, trips: [trip({ depSched: NOW - HOUR })] } };
    let now = board;
    const calls = fakeSync({ now: () => now });
    const drawn = async () => { const h = App.slotRows('busesTop', c)[0]; await flush(); return h; };
    await drawn();
    assert.strictEqual(calls.length, 0, 'the server was asked with no signal');
    assert.ok((await drawn()).indexOf(W.t('shOffline')) >= 0, 'no signal is not said');
    online = true; now = { ok: false, kind: 'offline', status: 0 };
    await drawn(); assert.strictEqual(calls.length, 1, 'the first draw with a signal does not ask');
    wall += 59000; await drawn(); assert.strictEqual(calls.length, 1, 'a question the network lost is asked again within the minute');
    wall += 2000; now = { ok: false, kind: 'server', status: 500 };
    await drawn(); assert.strictEqual(calls.length, 2, 'a question the network lost is not asked again after a minute');
    assert.ok((await drawn()).indexOf(W.t('btEntryNoFig')) >= 0, 'a failure is not said');
    wall += 9 * MIN; await drawn(); assert.strictEqual(calls.length, 2, 'a failing server is asked again within ten minutes');
    /* the open sheet's own answer is the row's */
    now = board;
    const spec = OT.sheets.ontime({ seg: 'now' }, c), h = handle();
    spec.onOpen(h); await flush(); spec.onClose();
    assert.strictEqual(calls.length, 3);
    assert.ok((await drawn()).indexOf(W.t('btEntryRunning', [1])) >= 0, 'On time has the figures and the row on Fleet does not');
    wall += 9 * MIN; await drawn(); assert.strictEqual(calls.length, 3, 'an answer is asked for again within ten minutes');
    wall += 2 * MIN; await drawn(); assert.strictEqual(calls.length, 4, 'an answer is kept past ten minutes');
  } finally {
    Date.now = realNow; if (nav) Object.defineProperty(global, 'navigator', nav); else delete global.navigator;
    delete global.Sync; OT._resetEntry();
  }
});

test('the desk lists "On time" after Buses, behind busTiming, for owner and supervisor', () => {
  global.Desk = require(path.join(NEXT, 'desk.js'));
  const it = Desk.ITEMS.filter((x) => x.id === 'ontime')[0];
  assert.ok(it, 'no ontime place');
  assert.strictEqual(it.screen, 'ontime'); assert.deepStrictEqual(it.caps, ['busTiming']); assert.deepStrictEqual(it.roles, ['owner', 'supervisor']);
  const ids = Desk.ITEMS.map((x) => x.id);
  assert.strictEqual(ids.indexOf('ontime'), ids.indexOf('buses') + 1);
  assert.ok(App.registry().screens.ontime, 'App.screen("ontime") registered');
});

/* ================================================================== the pure helpers */

test('hm reads IST whatever the zone; pct is null for nothing measured and 0 only when n > 0', () => {
  assert.strictEqual(OT.hm(ist(TODAY, 21, 30)), '21:30');
  assert.strictEqual(OT.hm(ist(TODAY, 0, 5)), '00:05');
  assert.strictEqual(OT.pct(0, 0), null);
  assert.strictEqual(OT.pct(null, null), null);
  assert.strictEqual(OT.pct(undefined, undefined), null);
  assert.strictEqual(OT.pct(0, 5), 0);
  assert.strictEqual(OT.pct(41, 50), 82);
});

test('rowsNow: groups late / no bus or GPS / on time / not left, done trips dropped, late never under 6', () => {
  const json = { computedAt: NOW - 3 * MIN, services: 9, nextDep: null, trips: [
    trip({ serviceId: 'A', state: 'ontime' }),
    trip({ serviceId: 'B', state: 'late', delayMin: 5.6 }),
    trip({ serviceId: 'C', state: 'late', delayMin: 30 }),
    trip({ serviceId: 'D', state: 'nobus', reg: null, regText: null, source: null }),
    trip({ serviceId: 'E', state: 'silent' }),
    trip({ serviceId: 'F', state: 'before', depSched: NOW + 30 * MIN }),
    trip({ serviceId: 'G', state: 'done' }),
    trip({ serviceId: 'H', state: 'nogps', lastPing: null })
  ] };
  const m = OT.rowsNow(json, NOW);
  assert.strictEqual(m.kind, 'list');
  assert.deepStrictEqual(m.groups.map((g) => g.id), ['late', 'trouble', 'ok', 'before']);
  assert.deepStrictEqual(m.groups[0].rows.map((r) => r.serviceId), ['C', 'B']);
  assert.deepStrictEqual(m.groups[1].rows.map((r) => r.serviceId), ['E', 'H', 'D']);
  assert.strictEqual(m.groups[0].rows[1].right, W.t('btLateN', [6]));
  assert.strictEqual(m.groups[0].rows[0].tone, 'red');
  assert.ok(m.groups.every((g) => g.rows.every((r) => r.serviceId !== 'G')), 'a done trip is on Day, not Now');
  assert.deepStrictEqual(m.count, { trips: 7, late: 2 });
  const d = m.groups[1].rows.filter((r) => r.serviceId === 'D')[0];
  assert.strictEqual(d.subs[0], W.t('btNoBusKnown')); assert.strictEqual(d.subs.length, 1);
  const h = m.groups[1].rows.filter((r) => r.serviceId === 'H')[0];
  assert.ok(h.subs[1].indexOf(W.t('btNoGpsYet')) >= 0);
  assert.strictEqual(OT.rowsNow({ services: 0, trips: [] }, NOW).kind, 'notimetable');
  assert.strictEqual(OT.rowsNow({ services: 4, trips: [], nextDep: ist(TODAY, 22, 15) }, NOW).kind, 'none');
});

test('a GPS-guessed bus always says it is a guess', () => {
  const m = OT.rowsNow({ services: 1, trips: [trip({ source: 'gps' })] }, NOW);
  assert.ok(m.groups[0].rows[0].subs[0].indexOf(W.t('btSrcGps')) >= 0);
});

test('rowsDay: an unknown figure is a dash, never 0; left-out trips are their own group', () => {
  const json = { date: YDAY, computedAt: NOW, final: true, services: 4, headline: {
    dep: { ok: 0, n: 0 }, arr: { ok: 0, n: 3 }, stops: { ok: 7, n: 10 }, within15: { ok: 0, n: 0 },
    ran: 4, noBus: 1, noGps: 1, stopsNotMeasured: 2 }, trips: [
    trip({ serviceId: 'A', date: YDAY, state: 'done', worst: { name: 'Agra', delayMin: 9 }, stopsOk: 2, stopsMeasured: 3 }),
    trip({ serviceId: 'B', date: YDAY, state: 'done', worst: { name: 'Dausa', delayMin: 35 }, stopsOk: 1, stopsMeasured: 3 }),
    trip({ serviceId: 'C', date: YDAY, state: 'nobus', reg: null, regText: null, source: null }),
    trip({ serviceId: 'D', date: YDAY, state: 'nogps' })
  ] };
  const m = OT.rowsDay(json);
  assert.strictEqual(m.figs[0].value, null, 'dep {0,0} is null');
  assert.strictEqual(m.figs[0].of, W.t('btNoneMeasured'));
  assert.strictEqual(m.figs[1].value, 0, 'arr {0,3} is a real 0');
  assert.strictEqual(m.figs[3].value, null);
  const html = OT.figsHtml(m.figs);
  const tiles = html.split('class="k-tile"').slice(1);
  assert.ok(tiles[0].indexOf('\u2014') >= 0 && tiles[0].indexOf('0<span') < 0 && tiles[0].indexOf('%') < 0, 'tile 1 draws a dash and no %: ' + tiles[0]);
  assert.ok(/>0<span class="k-tile-unit">%/.test(tiles[1]), 'tile 2 draws 0%');
  assert.deepStrictEqual(m.groups.map((g) => g.id), ['trips', 'leftout']);
  assert.deepStrictEqual(m.groups[0].rows.map((r) => r.serviceId), ['B', 'A'], 'worst first');
  assert.deepStrictEqual(m.groups[1].rows.map((r) => r.serviceId), ['C', 'D'], 'no bus, then no GPS');
  assert.strictEqual(m.foot[0], W.t('btLeftOut', [4, 1, 1]));
});

test('rowsDay: a trip whose stops were all missed is not drawn late', () => {
  const t = trip({ date: YDAY, state: 'done', stopsOk: 0, stopsMeasured: 0, worst: null,
    stops: [stop(1, 'Jaipur', ist(YDAY, 21, 30), 'missed'), stop(2, 'Agra', ist(YDAY, 23, 30), 'missed')] });
  const m = OT.rowsDay({ date: YDAY, services: 1, final: true, headline: { dep: { ok: 0, n: 0 }, arr: { ok: 0, n: 0 }, stops: { ok: 0, n: 0 }, within15: { ok: 0, n: 0 }, ran: 1, noBus: 0, noGps: 0, stopsNotMeasured: 2 }, trips: [t] });
  const r = m.groups[0].rows[0];
  assert.notStrictEqual(r.tone, 'red'); assert.ok(r.right.indexOf(W.t('btLateN', ['']).trim()) < 0);
});

test('stops: missed is "No GPS at stop", unmeasured is "Not measured", neither ever late; a dropping point is never left early', () => {
  const t = trip({ stops: [
    stop(1, 'Jaipur', ist(TODAY, 21, 30), 'on_time', { left: ist(TODAY, 21, 33), delayMin: 3 }),
    stop(2, 'Dausa', ist(TODAY, 22, 40), 'late', { arrived: ist(TODAY, 22, 58), left: ist(TODAY, 23, 2), delayMin: 18 }),
    stop(3, 'Bharatpur', ist(TODAY, 23, 50), 'missed', { delayMin: 40 }),
    stop(4, 'Mathura', ist(TODAY, 23, 59), 'unmeasured', { delayMin: 40 }),
    stop(5, 'Agra', ist(TODAY, 1, 40) + DAY, 'early', { kind: 'dropping', delayMin: -7 }),
    stop(6, 'Etawah', ist(TODAY, 2, 40) + DAY, 'early', { delayMin: -6 }),
    stop(7, 'Kanpur', ist(TODAY, 4, 40) + DAY, 'pending', { delayMin: 12, expected: ist(TODAY, 4, 52) + DAY })
  ] });
  const rows = OT.stopRows(t);
  const by = {}; rows.forEach((r) => { by[r.title] = r; });
  assert.strictEqual(by.Bharatpur.right, W.t('btNoGpsAtStop')); assert.strictEqual(by.Bharatpur.tone, 'grey'); assert.strictEqual(by.Bharatpur.dot, 'grey');
  assert.strictEqual(by.Mathura.right, W.t('btNotMeasured')); assert.strictEqual(by.Mathura.tone, 'grey');
  assert.strictEqual(by.Dausa.right, W.t('btLateN', [18])); assert.strictEqual(by.Dausa.tone, 'red');
  assert.notStrictEqual(by.Agra.right, W.t('btLeftEarlyN', [7]), 'a dropping point is flagged early');
  assert.notStrictEqual(by.Agra.tone, 'red');
  assert.ok(by.Agra.sub.indexOf(W.t('btDropPt')) === 0);
  assert.strictEqual(by.Etawah.right, W.t('btLeftEarlyN', [6]));
  assert.strictEqual(by.Kanpur.right, W.t('btExpLate', [12])); assert.strictEqual(by.Kanpur.tone, 'amber');
  assert.strictEqual(by.Jaipur.sub, W.t('btDueAt', ['21:30']) + ' · ' + W.t('btLeftAt', ['21:33']), 'the origin shows due and left only');
  /* no bus: due time only, no right text */
  const nb = OT.stopRows(trip({ state: 'nobus', stops: t.stops }));
  assert.ok(nb.every((r) => !r.right), 'no bus: no result drawn');
});

test('rowsFix: ranked rows, both empties, and the match block', () => {
  assert.strictEqual(OT.rowsFix({ from: '2026-12-07', to: YDAY, daysMeasured: 2, stops: [], legs: [], matches: [] }).kind, 'few');
  assert.strictEqual(OT.rowsFix({ from: '2026-12-07', to: YDAY, daysMeasured: 9, stops: [], legs: [], matches: [] }).kind, 'nothing');
  const m = OT.rowsFix({ from: '2026-12-07', to: YDAY, daysMeasured: 12,
    stops: [{ serviceId: 'S1', route: 'Jaipur - Varanasi', dep: '21:30', stop: 'Agra', sched: '02:40', lateDays: 9, days: 12, medianMin: 18.4, spreadMin: 4, action: 'retime', suggested: '03:00' }],
    legs: [{ serviceId: 'S1', route: 'Jaipur - Varanasi', dep: '21:30', from: 'Agra', to: 'Kanpur', days: 10, schedMin: 250, actualMin: 275, gapMin: 25 },
      { serviceId: 'S2', route: 'Jaipur - Udaipur', dep: '12:05', from: 'Ajmer', to: 'Udaipur', days: 6, schedMin: 270, actualMin: 265, gapMin: -5 }],
    matches: [{ rbId: 'rb1', itsId: 'S1', rbName: 'Jaipur - Varanasi', itsName: 'Jaipur - Varanasi', rbStart: '21:30', itsStart: '21:35' }] });
  assert.strictEqual(m.kind, 'list');
  assert.strictEqual(m.range, W.t('btFixRange', ['7 ' + W.t('kitMon11'), '20 ' + W.t('kitMon11')]));
  assert.strictEqual(m.stops[0].subs[1], W.t('btRetime', ['02:40', '03:00']));
  assert.strictEqual(m.legs[0].subs[1], W.t('btLegTimes', [W.t('btHm', [4, 10]), W.t('btHm', [4, 35])]));
  assert.strictEqual(m.legs[0].right, W.t('btGap', [25]));
  assert.strictEqual(m.legs.length, 1, 'a leg run faster than the timetable is drawn under "lose time" (as "+-5 min")');
  assert.strictEqual(m.matches[0].why, W.t('btMatchWhy', [5]));
});

/* ================================================================== the words */

test('every word the file registers has English and Hindi, and no emoji or exclamation mark', () => {
  assert.ok(MINE.length > 100, 'only ' + MINE.length + ' words registered');
  const all = W.all();
  const bad = MINE.filter((k) => !(k.indexOf('bt') === 0 || k === 'adPl_ontime' || k === 'adPl_btTrip'));
  assert.deepStrictEqual(bad, [], 'words outside the bt prefix: ' + bad.join(', '));
  MINE.forEach((k) => {
    assert.ok(all[k].en, k + ' has no English'); assert.ok(all[k].hi, k + ' has no Hindi');
    [all[k].en, all[k].hi].forEach((s) => {
      assert.ok(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u.test(s), k + ' has an emoji');
      assert.ok(s.indexOf('!') < 0, k + ' has an exclamation mark');
    });
  });
  ['btDow0', 'btDow6', 'adPl_ontime', 'adPl_btTrip', 'btSignInAgain', 'btNoGpsAtStop'].forEach((k) => assert.ok(MINE.indexOf(k) >= 0, k));
});

/* ================================================================== the sheets */

const DAYJSON = { date: YDAY, computedAt: NOW - 5 * MIN, final: true, services: 2, headline: { dep: { ok: 1, n: 2 }, arr: { ok: 1, n: 2 }, stops: { ok: 3, n: 4 }, within15: { ok: 2, n: 2 }, ran: 2, noBus: 0, noGps: 0, stopsNotMeasured: 0 },
  trips: [trip({ date: YDAY, state: 'done', source: 'gps', stops: [stop(1, 'Jaipur', ist(YDAY, 21, 30), 'on_time')] })] };
const NOWJSON = { computedAt: NOW - 3 * MIN, services: 2, nextDep: null, trips: [trip({ state: 'late', delayMin: 12, depSched: NOW - HOUR })] };

test('the bus correction is drawn only for a ctx holding busTiming', async () => {
  fakeSync({ now: { ok: true, status: 200, body: NOWJSON }, day: { ok: true, status: 200, body: DAYJSON } });
  const owner = ctxFor('owner');
  const spec = App.registry().sheets.ontime({ seg: 'day' }, owner);
  const h = handle(); spec.onOpen(h); await flush();
  const view = OT._view();
  assert.ok(view && view.days[YDAY], 'the day was read');
  const tspec = App.registry().sheets.btTrip({ serviceId: 'S1', date: YDAY, from: 'day', view: view.id }, owner);
  assert.ok(/data-act="btChange"/.test(tspec.body), 'owner: no Change on the bus row');
  assert.ok(tspec.body.indexOf(W.t('btGuess')) >= 0, 'a GPS guess carries the Guess badge');
  const no = ctxFor('owner', { can: (c) => c !== 'busTiming' && Caps.can('owner', c) });
  const lspec = App.registry().sheets.btTrip({ serviceId: 'S1', date: YDAY, from: 'day', view: view.id }, no);
  assert.ok(!/btChange/.test(lspec.body), 'a ctx without busTiming still gets Change');
  const ospec = App.registry().sheets.ontime({ seg: 'day' }, no);
  assert.ok(ospec.body.indexOf(W.t('shNoOpen')) >= 0 && !/btSeg/.test(ospec.body), 'the ontime sheet is locked without busTiming');
  ['mechanic', 'driver', 'crewmanager', 'office', 'store'].forEach((r) => {
    const s = App.registry().sheets.btTrip({ serviceId: 'S1', date: YDAY, from: 'day', view: view.id }, ctxFor(r));
    assert.ok(!/btChange/.test(s.body), r + ' gets Change');
  });
  spec.onClose();
});

test('the timer rule: one pending after a Now read, none after close, a late read arms nothing, no setInterval', async () => {
  const ft = fakeTimers();
  try {
    let resolveLate;
    const calls = fakeSync({ now: { ok: true, status: 200, body: NOWJSON } });
    const spec = App.registry().sheets.ontime({ seg: 'now' }, ctxFor('supervisor'));
    const h = handle(); spec.onOpen(h); await flush();
    assert.strictEqual(ft.pending(), 1, 'one timeout pending after the read settled');
    assert.ok(h.body.indexOf(W.t('btLateN', [12])) >= 0, 'the late trip is drawn');
    ft.advance(120000); await flush();
    assert.strictEqual(calls.filter((c) => c[1] === 'now').length, 2, 'it re-read after 2 minutes');
    assert.strictEqual(ft.pending(), 1);
    spec.onClose();
    assert.strictEqual(ft.pending(), 0, 'a timer is still pending after close');
    ft.advance(600000); await flush();
    assert.strictEqual(calls.filter((c) => c[1] === 'now').length, 2, 'it read after close');
    /* a read that settles after close draws nothing and arms nothing */
    global.Sync.busRead = () => new Promise((r) => { resolveLate = r; });
    const spec2 = App.registry().sheets.ontime({ seg: 'now' }, ctxFor('owner'));
    const h2 = handle(); spec2.onOpen(h2); await flush();
    const n = h2.updates;
    spec2.onClose();
    resolveLate({ ok: true, status: 200, body: NOWJSON }); await flush();
    assert.strictEqual(ft.pending(), 0, 'a late read armed a timer');
    assert.strictEqual(h2.updates, n, 'a late read drew');
    assert.strictEqual(ft.intervals, 0);
    assert.ok(!/setInterval/.test(stripComments(SRC)), 'setInterval in ontime.js');
  } finally { ft.restore(); }
});

test('auto: nothing running opens Day on yesterday', async () => {
  const calls = fakeSync({ now: { ok: true, status: 200, body: { computedAt: NOW, services: 2, nextDep: null, trips: [] } }, day: { ok: true, status: 200, body: DAYJSON } });
  const spec = App.registry().sheets.ontime({ seg: 'auto' }, ctxFor('owner'));
  const h = handle(); spec.onOpen(h); await flush();
  assert.deepStrictEqual(calls.map((c) => c.slice(0, 3)), [['read', 'now', undefined], ['read', 'day', YDAY]]);
  assert.strictEqual(OT._view().seg, 'day');
  spec.onClose();
});

test('states: offline, refused 403 / 401, server error, no timetable are each drawn as the spec says', async () => {
  const cases = [
    [{ ok: false, kind: 'offline', status: 0 }, W.t('btOfflineSub')],
    [{ ok: false, kind: 'refused', status: 403 }, W.t('shAsk')],
    [{ ok: false, kind: 'refused', status: 401 }, W.t('btSignInAgain')],
    [{ ok: false, kind: 'server', status: 500 }, W.t('btLoadFail')],
    [{ ok: true, status: 200, body: { computedAt: NOW, services: 0, trips: [] } }, W.t('btNoTt')]
  ];
  for (const c of cases) {
    fakeSync({ now: c[0] });
    const spec = App.registry().sheets.ontime({ seg: 'now' }, ctxFor('owner'));
    const h = handle(); spec.onOpen(h); await flush();
    assert.ok(h.body.indexOf(Kit.esc(c[1])) >= 0, JSON.stringify(c[0]) + ' did not draw ' + c[1]);
    spec.onClose();
  }
});

test('a bus correction: POST /bus/assign, the trip takes the answer, Back to the stops', async () => {
  const calls = fakeSync({ now: { ok: true, status: 200, body: JSON.parse(JSON.stringify(NOWJSON)) },
    '/bus/assign': { ok: true, status: 200, body: { ok: true, reg: 'RJ14PB1386', regText: 'RJ14 PB 1386', source: 'office' } } });
  const owner = ctxFor('owner', { rows: { buses: [{ id: 'b1', regNo: 'RJ14 PA 1023' }, { id: 'b2', regNo: 'RJ14 PB 1386' }, { id: 'b3', regNo: 'RJ14 PC 1', _deleted: true }] } });
  const spec = App.registry().sheets.ontime({ seg: 'now' }, owner);
  spec.onOpen(handle()); await flush();
  const view = OT._view();
  const tspec = App.registry().sheets.btTrip({ serviceId: 'S1', date: TODAY, from: 'now', view: view.id }, owner);
  const th = handle(); tspec.onOpen(th);
  await OT._trip().showPick();
  assert.ok(th.body.indexOf('RJ14 PB 1386') >= 0 && th.body.indexOf('RJ14 PC 1<') < 0, 'the register, without deleted buses');
  assert.ok(th.body.indexOf(W.t('btClearBus')) < th.body.indexOf('RJ14 PA 1023'), 'No bus is first');
  await OT._trip().pick('RJ14 PB 1386');
  const save = calls.filter((c) => c[0] === 'save')[0];
  assert.deepStrictEqual(save, ['save', '/bus/assign', { date: TODAY, serviceId: 'S1', reg: 'RJ14 PB 1386' }]);
  assert.strictEqual(view.now.trips[0].source, 'office');
  assert.ok(th.body.indexOf(W.t('btFromOffice')) >= 0, 'back on the stops view, set by the office');
  spec.onClose(); tspec.onClose();
});

test('picking a bus while the first copy is arriving: none is said to be there, the ones that have come are, and the list is drawn again when it is here', async () => {
  fakeSync({ now: { ok: true, status: 200, body: JSON.parse(JSON.stringify(NOWJSON)) } });
  let coming = true, again = null;
  const buses = [], owner = ctxFor('owner', { rows: { buses } });
  owner.arriving = (redraw) => { if (!coming) return ''; again = redraw; return 'Loading'; };
  const spec = App.registry().sheets.ontime({ seg: 'now' }, owner);
  spec.onOpen(handle()); await flush();
  const tspec = App.registry().sheets.btTrip({ serviceId: 'S1', date: TODAY, from: 'now', view: OT._view().id }, owner);
  const th = handle(), box = { innerHTML: '' };
  th.el.querySelector = (q) => (q === '.bt-pick' ? box : null);
  tspec.onOpen(th);
  await OT._trip().showPick();
  assert.ok(th.body.indexOf(W.t('btNoBuses')) < 0 && /aria-busy="true"/.test(th.body), 'the register has not come and there are said to be no buses');
  assert.ok(th.body.indexOf(W.t('btClearBus')) >= 0, 'No bus can be chosen all the same');
  buses.push({ id: 'b1', regNo: 'RJ14 PA 1023' }, { id: 'b2', regNo: 'RJ14 PB 1386' });
  await OT._trip().showPick();
  assert.ok(th.body.indexOf('RJ14 PB 1386') >= 0 && !/aria-busy="true"/.test(th.body), 'the buses that have come are not drawn');
  coming = false; buses.push({ id: 'b3', regNo: 'RJ14 PC 2000' });
  again();
  assert.ok(box.innerHTML.indexOf('RJ14 PC 2000') >= 0, 'the list is not drawn again when the copy is here: ' + box.innerHTML.slice(0, 200));
  buses.length = 0;
  again();
  assert.ok(box.innerHTML.indexOf(W.t('btNoBuses')) >= 0, 'a register with no buses in it is not said to have none');
  spec.onClose(); tspec.onClose();
});

test('a bus set on a trip that had none, or none that reports: neither is said of it until it is measured again', async () => {
  for (const was of ['nobus', 'nogps']) {
    const t = () => trip(was === 'nobus' ? { state: 'nobus', reg: null, regText: null, source: null, lastPing: null, stops: [stop(0, 'Jaipur', ist(TODAY, 21, 30), 'pending')] }
      : { state: 'nogps', lastPing: null, stops: [stop(0, 'Jaipur', ist(TODAY, 21, 30), 'pending')] });
    const day = { date: TODAY, services: 3, computedAt: NOW, headline: { ran: 1, noBus: 1, noGps: 0 }, trips: [t()] };
    const answers = { now: { ok: true, body: { computedAt: NOW, services: 3, trips: [t()] } }, '/bus/assign': (b) => ({ ok: true, body: { ok: true, reg: b.reg ? 'RJ14PB2222' : null, regText: b.reg ? 'RJ14 PB 2222' : null, source: 'office' } }) };
    fakeSync(answers);
    const c = ctxFor('owner', { rows: { buses: [{ id: 'b1', regNo: 'RJ14 PB 2222' }] } });
    const spec = OT.sheets.ontime({ seg: 'now' }, c); spec.onOpen(handle()); await flush();
    const view = OT._view(), ts = OT.sheets.btTrip({ serviceId: 'S1', date: TODAY, from: 'now', view: view.id }, c), th = handle();
    ts.onOpen(th);
    await OT._trip().showPick(); await OT._trip().pick('RJ14 PB 2222'); await flush();
    const untrue = ['btNoBusFoot', 'btNoGpsFoot', 'btNoGpsYet', 'btNoGps', 'btNoBus', 'btNoBusKnown', 'btStopsFoot'].filter((k) => th.body.indexOf('>' + W.t(k) + '<') >= 0 || (k !== 'btNoBus' && k !== 'btNoGps' && th.body.indexOf(W.t(k)) >= 0));
    assert.deepStrictEqual(untrue, [], was + ': the trip still says ' + untrue.map((k) => W.t(k)).join(' | '));
    assert.ok(th.body.indexOf(W.t('btSaved')) >= 0, was + ': it does not say when it is measured');
    const nowRow = OT.rowsNow(view.now, NOW).groups[0].rows[0];
    assert.strictEqual(nowRow.right, '\u2014', was + ': its row on Now says ' + nowRow.right);
    assert.deepStrictEqual(nowRow.subs, ['RJ14 PB 2222 · ' + W.t('btSrcOffice'), W.t('btSaved')]);
    day.trips = view.now.trips;
    const g = OT.rowsDay(day).groups;
    assert.strictEqual(g.length, 1); assert.strictEqual(g[0].id, 'leftout', was + ': still out of the figures shown');
    assert.strictEqual(g[0].rows[0].right, '\u2014', was + ': its row on Day says ' + g[0].rows[0].right);
    assert.ok(g[0].rows[0].subs.indexOf(W.t('btSaved')) >= 0 && g[0].rows[0].subs.indexOf(W.t('btNoGpsWhy')) < 0);
    /* the same bus picked again confirms it and changes nothing; and no bus is no bus */
    await OT._trip().pick(null); await flush();
    assert.ok(th.body.indexOf(W.t('btNoBusFoot')) >= 0, was + ': cleared, it does not say it has no bus');
    ts.onClose(); spec.onClose();
  }
  /* a bus that sends nothing, confirmed: it still sends nothing */
  fakeSync({ now: { ok: true, body: { computedAt: NOW, services: 3, trips: [trip({ state: 'nogps', lastPing: null, source: 'gps' })] } }, '/bus/assign': { ok: true, body: { ok: true, reg: 'RJ14PA1023', regText: 'RJ14 PA 1023', source: 'office' } } });
  const c2 = ctxFor('owner', { rows: { buses: [{ id: 'b1', regNo: 'RJ14 PA 1023' }] } });
  const s2 = OT.sheets.ontime({ seg: 'now' }, c2); s2.onOpen(handle()); await flush();
  const t2 = OT.sheets.btTrip({ serviceId: 'S1', date: TODAY, from: 'now', view: OT._view().id }, c2), h2 = handle(); t2.onOpen(h2);
  await OT._trip().showPick(); await OT._trip().pick('RJ14 PA 1023'); await flush();
  assert.ok(h2.body.indexOf(W.t('btNoGpsFoot')) >= 0 && h2.body.indexOf(W.t('btFromOffice')) >= 0, 'the same bus confirmed lost its "sent no GPS"');
  t2.onClose(); s2.onClose();
});

/* ================================================================== the files */

test('v2/sync.js: the three reads are asked under /v2/data/, the two saves are POSTs', () => {
  const s = read(path.join(V2, 'sync.js'));
  ['/bus/now', '/bus/day', '/bus/fix'].forEach((p) => assert.ok(s.indexOf("fetch(ownAnswer('" + p) >= 0, p + ' not read through ownAnswer'));
  assert.ok(/async function busSave[\s\S]{0,600}method: 'POST'/.test(s), 'busSave is not a POST');
  assert.ok(/busRead,\s*busSave|busRead, busSave/.test(s), 'Sync does not export busRead and busSave');
  assert.ok(!/\bfetch\(|XMLHttpRequest/.test(stripComments(SRC)), 'ontime.js asks the network itself');
});

test('index.html and next/sw.js load ontime.js and ontime.css; the CSS is tokens only', () => {
  const idx = read(path.join(NEXT, 'index.html'));
  assert.ok(idx.indexOf('src="screens/ontime.js"') >= 0 && idx.indexOf('href="screens/ontime.css"') >= 0);
  const sw = read(path.join(NEXT, 'sw.js'));
  assert.ok(sw.indexOf("'screens/ontime.js'") >= 0 && sw.indexOf("'screens/ontime.css'") >= 0);
  const css = stripComments(CSS);
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css) && !/rgba?\(/.test(css) && !/oklch|color-mix/.test(css), 'a literal colour in ontime.css');
  assert.ok(/\.bt-dash\s*\{[^}]*var\(--text-4\)/.test(css));
});

runAll();
