/* The diesel calendar's seams (docs/v2/plan/saathi-next-diesel-calendar-ui.md, section 2): what the calendar's pages are
 * built on, before there are any.
 * Run: node test_next_dieselcal_seams.js   (needs no browser; exits non-zero on any failure)
 *
 *   A1  ctx.write(store, obj, { early }): the early step runs once the record is on the device and before the re-read,
 *       and nothing that fails after it is handed back as a failed save (the form would be saved a second time)
 *   A2  NextJob.pickInto takes the words of its back row
 *   A3  NextToday.util.dateLine
 *   A4  the Fuel page's sums say which fill a trip ran from and when the trip to check ended, and are exported
 *   A5  validateFill: any past day, a first day, and a refusal that names the day of the reading it was weighed against
 *   A6  the fill sheets' locked, gone and not-sent states are exported
 *   K5  Kit.field passes min and max
 *   2.5 the slot fuelTop on the Fuel page, and the icon calendar
 * Pages (K1) and backAs (K2) need a real page: test_next_kitpages_browser.js.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = 'Asia/Kolkata';       // a day is the device's own: midnight is not midnight of UTC
const assert = require('assert');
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
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* the page's globals, as index.html loads them */
global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(V2, 'fmt.js'));
global.Odo = require(path.join(V2, 'odo.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' }, cache: {}, route: null };
const App = require(path.join(NEXT, 'app.js'));
global.App = App;
const T = require(path.join(NEXT, 'screens', 'today.js'));
global.NextToday = T;
const F = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextFleet = F;
const BA = require(path.join(NEXT, 'sheets', 'busadmin.js'));
const J = require(path.join(NEXT, 'screens', 'jobcard.js'));

const DAY = 86400000;
const NOW = new Date(2026, 11, 14, 14, 32).getTime();      // Monday, 14 December 2026
const at = (y, m, d) => new Date(y, m - 1, d, 12, 0).getTime();

/* ===== A1: ctx.write ======================================================================================== */

/* a device whose steps are written down in order; `fail` names the step that goes wrong, and `sync` how */
function device(fail, opts) {
  const log = [], o = opts || {};
  global.DB = {
    put(store, obj, own) {
      log.push('put ' + store + (own === undefined ? '' : ' own=' + own));
      if (fail === 'put') return Promise.reject(new Error('no room'));
      return Promise.resolve(o.nothing ? undefined : Object.assign({ saved: true }, obj));
    }
  };
  global.Cache = {
    load(stores) {
      log.push('load ' + stores.join(','));
      if (fail === 'load') return Promise.reject(new Error('the re-read failed'));
      if (fail === 'load-throws') throw new Error('the re-read threw');
      return new Promise((go) => setTimeout(() => { log.push('loaded'); go(); }, 5));
    }
  };
  global.Session = { redraw() { log.push('redraw'); if (fail === 'redraw') throw new Error('a screen did not draw'); } };
  return log;
}
async function quietly(fn) {
  const real = console.error, said = [];
  console.error = (...a) => { said.push(a.map(String).join(' ')); };
  try { await fn(); } finally { console.error = real; }
  return said;
}

test('A1 without options a write is as it was: put, re-read of that store, redraw, then the saved record', async () => {
  const log = device();
  const out = await App.context(false).write('fuel', { id: 'f1' });
  assert.deepStrictEqual(log, ['put fuel', 'load fuel', 'loaded', 'redraw']);
  assert.strictEqual(out.saved, true);
});

test('A1 the third argument is still DB.put\'s own when it is a name, and { own } beside early', async () => {
  let log = device();
  await App.context(false).write('parts', { id: 'p1' }, 'levelAt');
  assert.strictEqual(log[0], 'put parts own=levelAt');
  log = device();
  await App.context(false).write('parts', { id: 'p1' }, { own: 'levelAt', early: () => log.push('early') });
  assert.deepStrictEqual(log.slice(0, 3), ['put parts own=levelAt', 'early', 'load parts']);
});

test('A1 early runs with the saved record, after the put and before the re-read; the promise still ends after the redraw', async () => {
  const log = device();
  let got = null, done = false;
  const p = App.context(false).write('fuel', { id: 'f1' }, { early: (r) => { got = r; log.push('early ' + (done ? 'late' : 'first')); } }).then((r) => { done = true; return r; });
  const out = await p;
  assert.deepStrictEqual(log, ['put fuel', 'early first', 'load fuel', 'loaded', 'redraw']);
  assert.strictEqual(got.saved, true);
  assert.strictEqual(out, got);
});

test('A1 a put that hands nothing back gives early the record that was written', async () => {
  device(null, { nothing: true });
  const rec = { id: 'f1' };
  let got = null;
  assert.strictEqual(await App.context(false).write('fuel', rec, { early: (r) => { got = r; } }), rec);
  assert.strictEqual(got, rec);
});

test('A1 once early has run, a re-read that fails or throws, or a redraw that does, is logged and the save stands', async () => {
  for (const fail of ['load', 'load-throws', 'redraw']) {
    device(fail);
    let ran = 0, out = null;
    const said = await quietly(async () => { out = await App.context(false).write('fuel', { id: 'f1' }, { early: () => { ran++; } }); });
    assert.strictEqual(ran, 1, fail);
    assert.strictEqual(out && out.saved, true, fail + ': the saved record');
    assert.ok(said.length === 1 && /after a save/.test(said[0]), fail + ': logged once, ' + JSON.stringify(said));
  }
});

test('A1 an early step that throws does not make the save look failed, and the re-read still runs', async () => {
  const log = device();
  let out = null;
  const said = await quietly(async () => { out = await App.context(false).write('fuel', { id: 'f1' }, { early: () => { throw new Error('a form that would not close'); } }); });
  assert.strictEqual(out.saved, true);
  assert.deepStrictEqual(log, ['put fuel', 'load fuel', 'loaded', 'redraw']);
  assert.ok(said.length === 1, JSON.stringify(said));
});

test('A1 a record that was not saved runs no early step and is refused to the caller', async () => {
  device('put');
  let ran = 0;
  await assert.rejects(App.context(false).write('fuel', { id: 'f1' }, { early: () => { ran++; } }), /no room/);
  assert.strictEqual(ran, 0);
});

test('A1 without early a re-read that fails is still handed to the caller', async () => {
  device('load');
  await assert.rejects(App.context(false).write('fuel', { id: 'f1' }), /re-read failed/);
});

/* ===== A2, A3, K5 ============================================================================================ */

test('A2 pickInto\'s back row says "Back" unless it is told what to say', () => {
  const draw = (o) => {
    let html = '';
    const el = { querySelector: () => null, addEventListener: () => {} };
    J.pickInto({ el, update: (s) => { html = s; } }, Object.assign({ items: [], placeholder: 'Bus number', back: () => {}, pick: () => {} }, o));
    return /data-act="ipBack">[\s\S]*?<span>([^<]*)<\/span><\/button>/.exec(html)[1];
  };
  assert.strictEqual(draw({}), 'Back');
  assert.strictEqual(draw({ backLabel: 'Back to the fill' }), 'Back to the fill');
  assert.strictEqual(draw({ backLabel: '<b>' }), '&lt;b&gt;');
});

test('A3 NextToday.util.dateLine writes the weekday, the day and the month', () => {
  assert.strictEqual(T.util.dateLine(NOW), 'Monday, 14 December');
});

test('K5 Kit.field passes min and max to the input, and leaves them out when not given', () => {
  const h = Kit.field({ id: 'd', label: 'Date', type: 'date', min: '2026-06-01', max: '2026-12-14' });
  assert.ok(/<input[^>]* min="2026-06-01" max="2026-12-14"/.test(h), h);
  assert.ok(!/ min=| max=/.test(Kit.field({ id: 'd', label: 'Date', type: 'date' })));
  assert.ok(/ min="0"/.test(Kit.field({ id: 'n', label: 'N', min: 0 })), 'a zero is a minimum');
});

/* ===== A4: the sums ========================================================================================= */

const fill = (id, busId, day, litres, odometer, more) => Object.assign({ id, busId, at: at(2026, 12, day), litres, odometer, full: true }, more || {});

test('A4 every trip says which fill\'s reading it ran from', () => {
  const t = F.trips([
    fill('a', 'b1', 1, 100, 10000),
    fill('b', 'b1', 2, 50, 0, { noKm: true }),       // no reading: rides into the next
    fill('c', 'b1', 3, 100, 10600),
    fill('d', 'b1', 4, 20, 10600),                   // did not move
    fill('e', 'b1', 5, 100, 10300),                  // lower than on the 3rd
    fill('f', 'b1', 6, 100, 10700),
    fill('g', 'b2', 7, 100, 500)
  ]).byFill;
  assert.deepStrictEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => [k, t[k].prevId]),
    [['a', null], ['b', 'a'], ['c', 'a'], ['d', 'c'], ['e', 'c'], ['f', 'e'], ['g', null]]);
  assert.strictEqual(t.e.why, 'back');
});

test('A4 a row under "Readings to check" says when the trip it names ended', () => {
  const st = F.fuelStats({ fuel: [fill('a', 'b1', 1, 100, 10000), fill('b', 'b1', 9, 100, 9000)], buses: [{ id: 'b1', regNo: 'XX00 AB 0001' }] }, NOW);
  assert.strictEqual(st.check.length, 1);
  assert.strictEqual(st.check[0].at, at(2026, 12, 9));
});

test('A4 the Fuel page\'s own helpers are exported for the calendar', () => {
  assert.strictEqual(F.dayShort(NOW), '14 Dec');
  assert.strictEqual(F.loggedAt({ at: 5 }), 5);
  assert.strictEqual(F.loggedAt({ at: 5, loggedAt: 9 }), 9);
  assert.strictEqual(F.whoName({ users: [{ id: 'u1', name: 'Test Person' }] }, 'u1'), 'Test Person');
  assert.ok(/Test Person/.test(F.loggedText({ users: [{ id: 'u1', name: 'Test Person' }] }, { at: NOW - 2 * DAY, loggedAt: NOW, by: 'u1' }, NOW)));
  assert.strictEqual(F.tripWhy({ why: 'same' }), W.t('n4FlTripSame'));
  assert.strictEqual(F.kmplText(2.65), W.t('n4FlKmpl', [fmt.oneDecimal(2.65)]));
  assert.deepStrictEqual(F.tripsKmpl([{ km: 100, litres: 50, kmpl: 2, at: 10 }, { km: 9, litres: 9, kmpl: null, at: 11 }], 0), { km: 100, litres: 50, kmpl: 2 });
  assert.strictEqual(F.monthStart(NOW), new Date(2026, 11, 1).getTime());
  assert.deepStrictEqual([F.live({}), F.live({ _deleted: true }), F.live(null)], [true, false, false]);
});

/* ===== A5: validateFill ====================================================================================== */

const V = (more) => Object.assign({ busId: 'b1', kind: 'fuel', litres: '100', cost: '9000', odometer: '5000', day: '2026-12-10' }, more || {});

test('A5 with none of the three options the rules are the fill form\'s own', () => {
  assert.strictEqual(F.validateFill(V(), { now: NOW }).ok, true);
  assert.strictEqual(F.validateFill(V({ day: '2026-11-01' }), { now: NOW }).reason, W.t('n4FlDateOld'));
  assert.strictEqual(F.validateFill(V({ day: '2026-12-15' }), { now: NOW }).reason, W.t('n4FlDateFuture'));
  assert.strictEqual(F.validateFill(V({ day: 'soon' }), { now: NOW }).reason, W.t('n4FlDateFuture'));
  const low = F.validateFill(V(), { now: NOW, last: 6000 });
  assert.strictEqual(low.reason, W.t('n4FlOdoLower', ['6,000']));
  assert.strictEqual(low.lower, 6000);
  assert.strictEqual(low.again, undefined);
});

test('A5 anyPast lifts the 31 days, and nothing else', () => {
  assert.strictEqual(F.validateFill(V({ day: '2026-07-01' }), { now: NOW, anyPast: true }).ok, true);
  assert.strictEqual(F.validateFill(V({ day: '2026-12-15' }), { now: NOW, anyPast: true }).reason, W.t('n4FlDateFuture'));
});

test('A5 minDay refuses a day before it, in the words of the plan, and takes the day itself', () => {
  for (const minDay of ['2026-06-01', new Date(2026, 5, 1).getTime(), at(2026, 6, 1)]) {
    const c = { now: NOW, anyPast: true, minDay };
    assert.strictEqual(F.validateFill(V({ day: '2026-05-31' }), c).reason, 'Pick a date from 1 Jun 2026 on.', String(minDay));
    assert.strictEqual(F.validateFill(V({ day: '2026-06-01' }), c).ok, true, 'the first day itself, ' + minDay);
  }
});

test('A5 lastAt names the day of the reading, and says what the first Save says', () => {
  const c = { now: NOW, last: 453634, lastAt: at(2026, 12, 2) };
  const r = F.validateFill(V(), c);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.lower, 453634);
  assert.strictEqual(r.reason, 'This is lower than the 2 Dec fill\'s reading, 4,53,634 km. If this fill came before 2 Dec, put that date above.');
  assert.strictEqual(r.again, 'Reading is lower than the 2 Dec fill\'s (4,53,634 km) — tap Save again to record it');
  const second = F.validateFill(V(), Object.assign({ allowLower: true }, c));
  assert.strictEqual(second.ok, true);
  assert.strictEqual(second.belowLast, 453634);
});

test('A5 the three sentences are registered in both languages by fleet.js', () => {
  const all = W.all();
  ['dcDateMin', 'dcOdoLowerOn', 'dcAgainLower', 'kitBackTo'].forEach((id) => assert.ok(all[id] && all[id].en && all[id].hi, id));
});

/* ===== A6 ==================================================================================================== */

test('A6 NextBusAdmin hands over its locked, gone and not-sent states', () => {
  const locked = BA.lockedSpec('Diesel calendar');
  assert.strictEqual(locked.title, 'Diesel calendar');
  assert.ok(locked.body.indexOf('You cannot open this') >= 0, locked.body);
  assert.ok(BA.goneSpec('X').body.indexOf(W.t('baGone')) >= 0);
  global.Sync = { pendingIds: (store) => (store === 'fuel' ? ['f1'] : []) };
  try {
    assert.ok(BA.pendingBadge('fuel', 'f1').indexOf(W.t('baUnsent')) >= 0);
    assert.strictEqual(BA.pendingBadge('fuel', 'f2'), '');
  } finally { delete global.Sync; }
});

/* ===== 2.5: the slot fuelTop, and the icon =================================================================== */

/* the Fuel page as the crew manager's Diesel tab draws it */
function fuelPage(cache, role) {
  S.cache = cache;
  const host = { innerHTML: '' };
  const el = { innerHTML: '', querySelector: (s) => (s === '[data-n4-body]' ? host : null), addEventListener: () => {}, contains: () => true };
  const ctx = { user: S.user, role, can: (c) => Caps.can(role, c), now: () => NOW, desk: false, load: () => Promise.resolve(), redraw: () => {}, arriving: () => '', open: () => {}, rows: (s) => cache[s] || [] };
  App.registry().screens.diesel.render(el, ctx);
  return host.innerHTML;
}
const stores = (fuel) => ({ fuel, def: [], buses: [{ id: 'b1', regNo: 'XX00 AB 0001' }], users: [], drivers: [], trips: [], jobcards: [] });
const groups = (html) => html.match(/<section class="k-groupw"[\s\S]*?<\/section>/g) || [];
const titles = (group) => (group.match(/k-row-title">[^<]*/g) || []).map((s) => s.slice(13));
const mine = () => App.slot('fuelTop', { cap: 'editFuelFill', sheet: 'dieselBus', title: 'Test calendar row', icon: 'calendar', order: 10, control: 'cal-bus' });

test('2.5 with nothing in the slot the Fuel page draws no group for it', () => {
  App._resetSlots();
  assert.ok(groups(fuelPage(stores([]), 'supervisor')).every((g) => titles(g).length > 0));
  assert.deepStrictEqual(titles(groups(fuelPage(stores([fill('a', 'b1', 10, 100, 5000)]), 'supervisor'))[0]), [W.t('n4FlLastLogged')]);
});

test('2.5 a row in fuelTop stands under "Last fill logged", and is a group of its own when there is no fill', () => {
  App._resetSlots();
  mine();
  const withFill = groups(fuelPage(stores([fill('a', 'b1', 10, 100, 5000)]), 'supervisor'));
  assert.deepStrictEqual(titles(withFill[0]), [W.t('n4FlLastLogged'), 'Test calendar row']);
  assert.ok(/data-act="slot"[^>]*data-control="cal-bus"/.test(withFill[0]), withFill[0]);
  const none = groups(fuelPage(stores([]), 'supervisor'));
  assert.deepStrictEqual(titles(none[0]), ['Test calendar row']);
});

test('2.5 the row is for holders of its capability', () => {
  App._resetSlots();
  mine();
  assert.ok(fuelPage(stores([]), 'store').indexOf('Test calendar row') < 0);
});

test('1.4 the icon calendar', () => {
  assert.ok(Icon.names().indexOf('calendar') >= 0);
  assert.ok(Icon('calendar', 17).indexOf('<rect x="3" y="4" width="18" height="18" rx="2"/>') >= 0);
});

runAll();
