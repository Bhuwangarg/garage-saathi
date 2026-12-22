/* Tests for next/sheets/tripcash.js (the sheets `n4Trips`, `trip` and `tripGive`): its rules, words and markup.
 * Run: node test_next_tripcash.js   (needs no browser; exits non-zero on any failure)
 * What is pressed, saved and read back from a server is test_next_tripcash_browser.js.
 * docs/v2/plan/saathi-next-parity-ui.md section 13. What this file holds:
 *   1. C20: an open trip is listed whatever the period, the closed ones that started or were closed in it, whose head
 *      names it; order, search, 200 rows
 *   2. a row's words: the driver only when one is named, one expense in the singular, nothing spent said as that
 *   3. the trip: cash apart from card, what is left out of the cash only, over the allowance without a minus, a line
 *      entered after closing marked, who closed it as the record says
 *   4. writes: a line is added and none is changed; a trip this phone knows is closed is not written (D18, C15's half on
 *      the phone); closed once; two phones in one millisecond give no line the same id
 *   5. C22: the lock sheet for every role without `money`; the declared controls are drawn
 *   6. while the first copy is arriving nothing is called empty or gone; odd records throw nothing and draw no NaN
 *   7. every tc word has English and Hindi; the page and the worker name the file; no emoji, no colour of its own
 * NEXTTRIPCASH_ROOT: another tree to read tripcash.js from, for breaking it on purpose. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = process.env.NEXTTRIPCASH_ROOT || __dirname, NEXT = path.join(ROOT, 'next'), V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
const test = (name, fn) => QUEUE.push({ name, fn });

global.W = require(path.join(NEXT, 'words.js'));
const REGISTERED = {}, realRegister = global.W.register;
global.W.register = function (o) { Object.assign(REGISTERED, o); return realRegister.call(global.W, o); };
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'], ['Caps', 'caps']].forEach(([g, f]) => { global[g] = require(path.join(V2, f + '.js')); });
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));           // the sh words are its own
const reg = { sheets: {}, controls: {} };
global.App.defineSheet = (n, fn, c) => { reg.sheets[n] = fn; reg.controls[n] = c; };
global.App.screen = () => {};
global.App.slot = global.App.slot || (() => {});
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.NextMoney = require(path.join(NEXT, 'screens', 'money.js'));
require(path.join(NEXT, 'screens', 'fleet.js'));
require(path.join(NEXT, 'screens', 'counter.js'));
const TC = require(path.join(NEXT, 'sheets', 'tripcash.js'));
const first = require('./next_first_copy.js');

const HOUR = 3600000, DAY = 24 * HOUR;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const at = (mo, d, h, mi) => new Date(2026, mo - 1, d, h, mi || 0).getTime();

const buses = [1, 2, 3, 4, 5].map((n) => ({ id: 'b' + n, regNo: 'XX00 PA 000' + n, model: 'Test', company: n === 1 ? 'Test Travels' : '' })).concat([{ id: 'b9', regNo: 'XX00 PA 0009', _deleted: true }]);
const drivers = [{ id: 'd1', name: 'Driver One', busId: 'b1', seat: 'driver1' }, { id: 'd2', name: 'Another Driver' }, { id: 'd3', name: 'Left Driver', status: 'left' },
  { id: 'd4', name: 'A Conductor', crewRole: 'conductor' }, { id: 'd5' }];
const users = [{ id: 'u-owner', name: 'Owner One' }, { id: 'u-sup', name: 'Supervisor One' }];
const line = (id, cat, amount, o) => Object.assign({ id, cat, mode: 'cash', amount, note: '', photo: '', at: at(12, 7, 9, 5), by: 'u-sup' }, o);
const trip = (id, busId, o) => Object.assign({ id, busId, driverId: null, fromTo: '', allowance: 5000, startedAt: at(12, 7, 7, 40), closedAt: null, status: 'active', expenses: [], by: 'u-owner' }, o);
const trips = () => [
  trip('t-old', 'b1', { driverId: 'd1', startedAt: at(10, 3, 7, 40) }),                                                          // open since before the month
  trip('t-some', 'b2', { startedAt: at(12, 6, 14, 10), expenses: [line('1', 'diesel', 4200, { mode: 'card' }), line('2', 'toll', 1240), line('3', 'food', 300)] }),
  trip('t-one', 'b3', { expenses: [line('4', 'police', 200)] }),
  trip('t-zero', 'b4', { status: 'closed', startedAt: at(12, 2, 8), closedAt: at(12, 3, 9), closedBy: 'u-sup' }),
  trip('t-shut', 'b5', { status: 'closed', startedAt: at(12, 1, 8), closedAt: at(12, 7, 9), closedBy: 'u-owner', driverId: 'd2', expenses: [line('5', 'toll', 1240, { at: at(12, 7, 8) }), line('6', 'food', 2000, { at: at(12, 7, 10) })] }),
  trip('t-nov', 'b5', { status: 'closed', startedAt: at(11, 20, 8), closedAt: at(12, 2, 9) }),                                    // started in another period
  trip('t-oct', 'b5', { status: 'closed', startedAt: at(10, 2, 8), closedAt: at(10, 4, 9) }),
  trip('t-del', 'b1', { _deleted: true })
];
const cacheOf = (o) => Object.assign({ buses, drivers, users, trips: trips() }, o);
function ctxOf(role, cache, o) {
  S.user = { id: role === 'owner' ? 'u-owner' : 'u-sup', name: 'x', role };
  S.cache = cache;
  return Object.assign({ user: S.user, role, can: (c) => Caps.can(role, c), now: () => NOW, rows: (n) => cache[n] || [], load: () => Promise.resolve(), redraw() {}, open() {}, arriving: () => '' }, o);
}
const htmlOf = (s) => [s.title && s.title.html || s.title, s.sub || '', s.body, [].concat(s.actions || []).join('')].join(' | ');
const sheet = (name, args, role, cache, o) => reg.sheets[name](args || {}, ctxOf(role || 'owner', cache || cacheOf(), o));
const ids = (html) => { const out = [], re = /data-act="tcOpen" data-args="([^"]*)"/g; let m; while ((m = re.exec(html))) out.push(m[1]); return out; };
const rowText = (html, id) => { const a = html.indexOf('data-args="' + id + '"'); assert.ok(a >= 0, 'no row ' + id); return first.words(html.slice(html.lastIndexOf('<', a), html.indexOf('</button>', a))); };
const win = (p) => NextMoney.windowOf(p, NOW);
const withLang = (l, fn) => { const was = W.lang(); W.setLang(l); try { return fn(); } finally { W.setLang(was); } };

/* ---- 1. the list */
test('C20 an open trip is listed whatever the period, and first; the closed ones that started or were closed in it, last closed first', () => {
  assert.deepStrictEqual(ids(sheet('n4Trips', { period: 'this' }).body), ['t-one', 't-some', 't-old', 't-shut', 't-zero', 't-nov']);
  assert.deepStrictEqual(ids(sheet('n4Trips', { period: 'last' }).body), ['t-one', 't-some', 't-old', 't-nov']);
  assert.deepStrictEqual(ids(sheet('n4Trips', { period: 'year' }).body), ['t-one', 't-some', 't-old', 't-shut', 't-zero', 't-nov', 't-oct']);
});
test('the head of the closed ones names their period: with Money moved on to another, the open list says what it shows', () => {
  const heads = (p) => (sheet('n4Trips', { period: p }).body.match(/<h2 class="k-section-t">[^<]*/g) || []).map((h) => h.replace(/^[^>]*>/, ''));
  assert.deepStrictEqual(['this', 'last', 'm3', 'year'].map((p) => heads(p)[1]), ['Closed \u00b7 December', 'Closed \u00b7 November', 'Closed \u00b7 the last 3 months', 'Closed \u00b7 this year']);
  withLang('hi', () => assert.ok(/^बंद \u00b7 [\u0900-\u097f]+$/.test(heads('this')[1]), heads('this')[1]));
});
test('the search finds a bus with spaces in it or not, any case, every word; and says what it did not find', () => {
  const m = TC.listModel(cacheOf(), win('this')), find = (q) => TC.tripsHtml(m, q, 200, NOW, {}, '');
  ['0003', 'pa0003', 'PA 0003', 'xx00pa0003', '0003 pa', ' 0003 '].forEach((q) => assert.deepStrictEqual(ids(find(q)), ['t-one'], q));
  assert.deepStrictEqual(ids(find('0003 0004')), []);
  assert.strictEqual(first.words(find(' zz ')), 'Nothing matches zz');
});
test('200 rows over both groups, the open ones first, then Show more', () => {
  const many = Array.from({ length: 150 }, (_, i) => trip('o' + i, 'b1')).concat(Array.from({ length: 150 }, (_, i) => trip('c' + i, 'b1', { status: 'closed', closedAt: NOW - i })));
  const m = TC.listModel(cacheOf({ trips: many }), win('this')), a = TC.tripsHtml(m, '', 200, NOW, {}, ''), b = TC.tripsHtml(m, '', 400, NOW, {}, '');
  assert.strictEqual(ids(a).length, 200);
  assert.strictEqual(ids(a).filter((x) => x[0] === 'o').length, 150);
  assert.ok(/data-act="tcMore">Show 100 more</.test(a));
  assert.ok(ids(b).length === 300 && b.indexOf('tcMore') < 0);
});

/* ---- 2. a row */
test('a row says the driver only when one is named, one expense in the singular, and nothing spent as that', () => {
  const h = sheet('n4Trips', { period: 'this' }).body;
  assert.strictEqual(rowText(h, 't-old'), 'XX00 PA 0001 Driver One · Open since 3 Oct at 07:40, expenses not back ₹5,000 given');
  assert.strictEqual(rowText(h, 't-some'), 'XX00 PA 0002 Open since yesterday at 14:10, 3 expenses back so far ₹5,000 given');
  assert.strictEqual(rowText(h, 't-one'), 'XX00 PA 0003 Open since today at 07:40, 1 expense back so far ₹5,000 given');
  assert.strictEqual(rowText(h, 't-shut'), 'XX00 PA 0005 Another Driver · Closed today at 09:00 ₹3,240 spent');
  assert.strictEqual(rowText(h, 't-zero'), 'XX00 PA 0004 Closed, nothing spent');
  withLang('hi', () => assert.strictEqual(rowText(sheet('n4Trips', { period: 'this' }).body, 't-one'), 'XX00 PA 0003 आज 07:40 बजे से चालू, अब तक 1 खर्च वापस ₹5,000 दिए'));
});
test('a trip that has not been sent says so in its row, and no other', () => {
  global.Sync = { pendingIds: (s) => (s === 'trips' ? ['t-one'] : []), info: () => ({ lastSyncAt: NOW }) };
  try {
    const h = sheet('n4Trips', { period: 'this' }).body;
    assert.ok(/Not sent yet/.test(rowText(h, 't-one')) && !/Not sent yet/.test(rowText(h, 't-some')));
  } finally { delete global.Sync; }
});
test('a day more than a year back says its year; a time that is none says nothing', () => {
  assert.strictEqual(TC.when(new Date(2025, 9, 3, 7, 40).getTime(), NOW), '3 Oct 2025');
  [NaN, undefined, null, 'x', Infinity, 9e18].forEach((v) => assert.strictEqual(TC.when(v, NOW), '', String(v)));
});

/* ---- 3. the trip */
test('the trip: who and when, each line as it was entered, cash apart from card, and what is left of the cash alone', () => {
  const s = sheet('trip', { id: 't-some' }), w = first.words(s.body);
  assert.strictEqual(s.title, 'XX00 PA 0002');
  assert.ok(w.indexOf('Driver No driver named Given yesterday at 14:10 by Owner One Allowance ₹5,000') === 0, w);
  assert.ok(w.indexOf('Expenses Diesel on the road Card · Supervisor One · today at 09:05 ₹4,200 Toll in cash Cash · Supervisor One · today at 09:05 ₹1,240 Food') > 0, w);
  assert.ok(w.indexOf('Spent in cash ₹1,540 Spent on card ₹4,200 Left of the allowance From the cash expenses written down ₹3,460 Close this trip') > 0, w);
  assert.ok(/data-control="trip-close"/.test(s.body) && /data-control="trip-add"/.test(s.actions));
});
test('more cash than the allowance is said in words and red, without a minus', () => {
  const s = sheet('trip', { id: 't' }, 'owner', cacheOf({ trips: [trip('t', 'b1', { expenses: [line('1', 'toll', 5200)] })] }));
  assert.ok(/k-tone-red">₹200</.test(s.body) && /Spent beyond the allowance/.test(s.body) && !/[-\u2212]\s*₹|₹-/.test(s.body));
});
test('a closed trip: who closed it as the record says, the line entered after closing marked, and no way to change it', () => {
  const s = sheet('trip', { id: 't-shut' }), w = first.words(s.body);
  assert.ok(w.indexOf('Closed today at 09:00 by Owner One') > 0, w);
  assert.ok(w.indexOf('Cash · Supervisor One · today at 10:00 · entered after closing ₹2,000') > 0, w);
  assert.strictEqual(w.split('entered after closing').length, 2);
  assert.ok(/Closed trips cannot be changed here\.$/.test(w) && !s.actions && !/tcClose|tcAdd/.test(s.body));
  const old = first.words(sheet('trip', { id: 't-nov' }).body);
  assert.ok(old.indexOf('Closed 2 Dec at 09:00 Expenses') > 0, 'one closed before closedBy says when only: ' + old);
});
test('a trip that is not here says so', () => {
  const s = sheet('trip', { id: 'nope' });
  assert.ok(first.words(s.body) === 'This trip is no longer here.' && !s.actions);
});

/* ---- 4. the writes */
const row = (kind, amount, mode) => ({ k: 1, id: TC.lineId(NOW, 1), kind, mode: mode || 'cash', byHand: false, amount });
function store(rec, o) {
  const db = { puts: [], rec };
  global.DB = { get: () => Promise.resolve(db.rec ? JSON.parse(JSON.stringify(db.rec)) : null) };
  return { db, ctx: ctxOf('supervisor', cacheOf(), Object.assign({ write: (s, r) => { db.puts.push([s, JSON.parse(JSON.stringify(r))]); db.rec = r; return Promise.resolve(r); } }, o)) };
}
test('expenses are added after the lines that are there, each with an id of its own, and nothing else of the trip changes', async () => {
  const was = trips()[1], { db, ctx } = store(was);
  assert.strictEqual((await TC.addLines(ctx, 't-some', [row('food', '1,200'), row('', ''), row('fastag', '₹500', 'card')])).is, 'saved');
  assert.strictEqual(db.puts.length, 1);
  const now = db.puts[0][1], { expenses, ...rest } = now, { expenses: e0, ...rest0 } = was;
  assert.deepStrictEqual(rest, rest0);
  assert.deepStrictEqual(expenses.slice(0, 3), e0);
  assert.deepStrictEqual(expenses.slice(3).map(({ id, ...x }) => x), [
    { cat: 'food', mode: 'cash', amount: 1200, note: '', photo: '', at: NOW, by: 'u-sup' }, { cat: 'fastag', mode: 'card', amount: 500, note: '', photo: '', at: NOW, by: 'u-sup' }]);
});
test('D18, C15: a trip this phone knows is closed is not written; it says when it was closed', async () => {
  const { db, ctx } = store(trips()[4]);
  const r = await TC.addLines(ctx, 't-shut', [row('food', '10')]);
  assert.ok(r.is === 'closed' && r.trip.closedAt === at(12, 7, 9) && !db.puts.length);
  assert.strictEqual((await TC.closeTrip(ctx, 't-shut')).is, 'closed');
  assert.ok(!db.puts.length, 'closed again: nothing is written over who closed it');
});
test('closing writes the state, when and who, and leaves the lines', async () => {
  const was = trips()[1], { db, ctx } = store(was);
  assert.strictEqual((await TC.closeTrip(ctx, 't-some')).is, 'saved');
  assert.deepStrictEqual(db.puts, [['trips', Object.assign({}, was, { status: 'closed', closedAt: NOW, closedBy: 'u-sup' })]]);
});
test('a trip that has gone is not written, and a write that fails is told', async () => {
  const gone = store(null);
  assert.ok((await TC.addLines(gone.ctx, 'x', [row('food', '1')])).is === 'gone' && (await TC.closeTrip(gone.ctx, 'x')).is === 'gone' && !gone.db.puts.length);
  const bad = store(trips()[1], { write: () => Promise.reject(new Error('full')) });
  await assert.rejects(TC.addLines(bad.ctx, 't-some', [row('food', '1')]));
  await assert.rejects(TC.closeTrip(bad.ctx, 't-some'));
});
test('a save that was written but could not be read back, tapped again, adds no line twice', async () => {
  const { db, ctx } = store(trips()[1]), rows = [row('food', '7'), row('toll', '8')], write = ctx.write;
  ctx.write = (s, r) => write(s, r).then(() => { throw new Error('not read back'); });
  await assert.rejects(TC.addLines(ctx, 't-some', rows));
  ctx.write = write;
  await TC.addLines(ctx, 't-some', rows);
  assert.strictEqual(db.rec.expenses.length, 5);
});
test('two phones saving in one millisecond give no line the same id', () => {
  const all = [];
  for (let i = 0; i < 20; i++) all.push(TC.lineId(NOW, 1), TC.lineId(NOW, 2));
  assert.strictEqual(new Set(all).size, all.length);
});
test('ready when every row that has anything in it is whole, and one is', () => {
  const r = TC.rowsReady;
  assert.ok(!r([row('', '')]) && !r([row('food', '')]) && !r([row('', '5')]) && !r([row('food', '0')]) && !r([row('food', 'abc')]) && !r([row('food', '5'), row('toll', '')]));
  assert.ok(r([row('food', '5')]) && r([row('food', '5'), row('', ' ')]) && r([row('food', '1,250.50')]));
  assert.strictEqual(TC.amountOf('1,250.50'), 1250.5);
  assert.deepStrictEqual(TC.KINDS.filter((k) => k.mode === 'card').map((k) => k.id), ['diesel', 'fastag']);
});
test('an allowance: today is now, an earlier day its midday, a day that is none is now; and the record the old app reads', () => {
  assert.strictEqual(TC.startOf('2026-12-07', NOW), NOW);
  assert.strictEqual(TC.startOf('2026-11-30', NOW), at(11, 30, 12));
  ['', '0002-12-01', '2026-02-31', 'x', null].forEach((d) => assert.strictEqual(TC.startOf(d, NOW), NOW, String(d)));
  assert.deepStrictEqual(TC.newTrip({ id: 'trip-1', busId: 'b1', driverId: '', day: '2026-12-06', allowance: 5000 }, NOW, 'u-sup'),
    { id: 'trip-1', busId: 'b1', driverId: null, fromTo: '', allowance: 5000, startedAt: at(12, 6, 12), closedAt: null, status: 'active', expenses: [], by: 'u-sup' });
});
test('the finders: every bus on the register, and every driver who has not left; the open trip offered is the bus\'s newest', () => {
  assert.deepStrictEqual(TC.busItems(buses).map((b) => b.title + '/' + b.sub).slice(0, 2), ['XX00 PA 0001/Test · Test Travels', 'XX00 PA 0002/Test']);
  assert.strictEqual(TC.busItems(buses).length, 5);
  assert.deepStrictEqual(TC.driverItems(drivers, buses).map((d) => d.title + '/' + d.sub), ['Another Driver/Not on a bus', 'Driver One/On XX00 PA 0001', 'd5/Not on a bus']);
  const crowd = Array.from({ length: 70 }, (_, i) => ({ id: 'x' + i, title: 'N' + i, sub: '', key: 'n' + i }));
  assert.ok(/Showing the first 50\. Type more/.test(TC.findHtml(crowd, '', 50, '', '')));
  assert.strictEqual(TC.openTripOf([trip('a', 'b1', { startedAt: 5 }), trip('b', 'b1', { startedAt: 9 }), trip('c', 'b1', { startedAt: 99, status: 'closed' })], 'b1').id, 'b');
  const g = TC.giveHtml({ busId: 'b1', driverId: '', day: '', amount: '' }, cacheOf(), NOW);
  assert.ok(first.words(g).indexOf('This bus has a trip open since 3 Oct at 07:40. Open that trip') > 0 && /max="2026-12-07" value="2026-12-07"|value="2026-12-07"/.test(g) && / max="2026-12-07"/.test(g), g);
});

/* ---- 5. who */
const ROLES = ['owner', 'supervisor', 'crewmanager', 'store', 'mechanic', 'driver', 'office', 'conductor'];
test('C22 each of the three opened without `money` is the lock sheet, for every role, and nothing of a trip is in it', () => {
  const holders = ROLES.filter((r) => Caps.can(r, 'money'));
  assert.deepStrictEqual(holders, ['owner', 'supervisor'], 'who holds money (v2/caps.js); the server takes a trip from both');
  ROLES.forEach((r) => ['n4Trips', 'trip', 'tripGive'].forEach((n) => {
    const s = sheet(n, { id: 't-some' }, r), w = first.words(htmlOf(s)), locked = /You cannot open this Ask the owner if you need it\./.test(w);
    assert.strictEqual(locked, holders.indexOf(r) < 0, r + ' ' + n);
    if (locked) assert.ok(!s.actions && !s.onOpen && !/₹|PA 000/.test(w), r + ' ' + n + ': ' + w);
  }));
});
test('each sheet declares `money` on the control it draws', () => {
  [['n4Trips', 'money-trip-give'], ['trip', 'trip-add'], ['tripGive', 'tripgive-save']].forEach(([n, id]) => {
    assert.deepStrictEqual(reg.controls[n], { money: { id, where: 'sheet:' + n } });
    assert.ok(htmlOf(sheet(n, { id: 't-some' })).indexOf('data-control="' + id + '"') > 0, n);
  });
});

/* ---- 6. what may only not have come, and what is odd */
test('while the first copy is arriving no list is called empty, no trip gone, no figure given of the whole; when it is here it is', () => {
  const none = cacheOf({ trips: [], buses: [], drivers: [], users: [] });
  first.bothWays((o) => htmlOf(sheet('n4Trips', { period: 'this' }, 'owner', none, o)), { whole: () => [W.t('n4MNoTrips')] });
  first.bothWays((o) => htmlOf(sheet('trip', { id: 't-one' }, 'owner', none, o)), { whole: () => [W.t('tcGone')], silent: true });
  first.bothWays((o) => htmlOf(sheet('n4Trips', { period: 'this' }, 'owner', cacheOf(), o)), { drawn: () => ['XX00 PA 0003'] });
  const m = TC.listModel(cacheOf(), win('this'));
  assert.ok(/aria-busy/.test(TC.tripsHtml(m, 'zz', 200, NOW, {}, 'Loading')), 'a bus not found may be on its way');
});
test('odd records: no throw and no NaN, undefined or [object Object], in either language', () => {
  const odd = [undefined, null, '', 'x', {}, [], NaN, 0, -5], recs = [];
  odd.forEach((v, i) => ['startedAt', 'closedAt', 'allowance', 'expenses', 'busId', 'driverId', 'by', 'closedBy'].forEach((f) => {
    if (v && typeof v === 'object' && /Id$|by/i.test(f)) return;
    ['active', 'closed', undefined].forEach((st, j) => recs.push(trip('o' + i + f + j, 'b1', { status: st, [f]: v })));
  }));
  odd.forEach((v, i) => ['amount', 'at', 'mode', 'cat', 'by'].forEach((f) => { if (f !== 'by' || !v || typeof v !== 'object') recs.push(trip('l' + i + f, 'b9', { expenses: [null, 7, line('1', 'food', 5, { [f]: v })] })); }));
  const cache = cacheOf({ trips: recs.concat([null]), buses: buses.concat([null, { id: 'bx' }]), drivers: drivers.concat([null]) });
  ['en', 'hi'].forEach((l) => withLang(l, () => {
    const all = [htmlOf(sheet('n4Trips', { period: 'year' }, 'owner', cache))].concat(recs.map((r) => htmlOf(sheet('trip', { id: r.id }, 'owner', cache))),
      [TC.findHtml(TC.driverItems(cache.drivers, cache.buses), '', 50, '', ''), TC.findHtml(TC.busItems(cache.buses), '', 50, '', ''), TC.giveHtml({ busId: 'b1', driverId: 'zz', day: '', amount: '' }, cache, NOW)]);
    all.forEach((h) => assert.ok(!/NaN|undefined|Invalid|\[object|null/.test(first.words(h)), first.words(h)));
  }));
});
test('an allowance spent to the last paisa is not "beyond" it, and what is less than a rupee over is not said as ₹0 over', () => {
  const of = (allowance, sums) => { const t = trip('t', 'b1', { allowance, expenses: sums.map((v, i) => line(String(i), 'toll', v)) }); return [TC.sumsOf(t).left, first.words(TC.tripHtml(t, cacheOf(), NOW, '')).replace(/^.*(Spent on card)/, '$1')]; };
  const exact = [258.73, 398.93, 104.36, 99.98];
  assert.ok(exact.reduce((a, b) => a + b, 0) > 862, 'the sum a computer makes of them is not 862');
  assert.deepStrictEqual(of(862, exact), [0, 'Spent on card ₹0 Left of the allowance From the cash expenses written down ₹0 Close this trip']);
  assert.deepStrictEqual(of(862, [862.4]), [-0.4, 'Spent on card ₹0 Left of the allowance From the cash expenses written down ₹0 Close this trip']);
  assert.deepStrictEqual(of(862, [862.5]), [-0.5, 'Spent on card ₹0 Spent beyond the allowance From the cash expenses written down ₹1 Close this trip']);
});
test('an amount that is no number makes its sum unknown, never smaller', () => {
  const s = TC.sumsOf(trip('t', 'b1', { expenses: [line('1', 'food', 5), line('2', 'food', '5'), line('3', 'diesel', 9, { mode: 'card' })] }));
  assert.deepStrictEqual(s, { cash: null, card: 9, all: null, left: null });
  assert.strictEqual(TC.sumsOf(trip('t', 'b1', { expenses: 'none' })).all, null);
  assert.strictEqual(TC.sumsOf(trip('t', 'b1', { expenses: undefined })).all, 0);
});
test('Money lists a trip\'s expenses by what they were for, and a trip whose expenses are no list does not stop it', () => {
  const cache = cacheOf({ trips: trips().concat([trip('w', 'b1', { expenses: 'none' })]) });
  const e = NextMoney.entries(cache, 'trip', win('this'));
  assert.strictEqual(e.reduce((n, x) => n + x.amount, 0), 4200 + 1240 + 300 + 200 + 1240 + 2000);
});

/* ---- 7. the file */
test('every tc word has English and Hindi, with the same places to fill', () => {
  const tc = Object.keys(REGISTERED).filter((k) => /^tc/.test(k));
  assert.ok(tc.length >= 66, String(tc.length));
  tc.forEach((k) => {
    const w = REGISTERED[k], holes = (s) => (s.match(/\{\d\}/g) || []).sort().join();
    assert.ok(w.en && w.hi, k);
    assert.strictEqual(holes(w.en), holes(w.hi), k);
  });
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'tripcash.js'), 'utf8');
  tc.forEach((k) => assert.ok(src.split("'" + k + "'").length > 1 || new RegExp("word: '" + k + "'").test(src), 'nobody says ' + k));
});
test('the page and the worker name the file, after what it draws with; no emoji and no colour in it', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'tripcash.js'), 'utf8'), html = fs.readFileSync(path.join(NEXT, 'index.html'), 'utf8');
  ['screens/money.js', 'screens/counter.js', 'sheets/step.js'].forEach((f) => assert.ok(html.indexOf(f) > 0 && html.indexOf(f) < html.indexOf('sheets/tripcash.js'), f));
  assert.ok(fs.readFileSync(path.join(NEXT, 'sw.js'), 'utf8').indexOf('sheets/tripcash.js') > 0);
  assert.ok(!/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/u.test(src) && !/#[0-9a-f]{3,8}\b(?!-)/i.test(src.replace(/querySelector\w*\([^)]*\)/g, '')));
});

(async () => {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').slice(0, 12).join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
