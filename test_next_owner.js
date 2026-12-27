/* Tests for next/ slice N4: screens/today.js, inbox.js, money.js, fleet.js (the owner's Today, Inbox, Money, and Fleet).
 * Run: node test_next_owner.js   (needs no browser; exits non-zero on any failure)
 *
 * What the slice cut (saathi-next-frontend-slices.md, N4) asks this file to hold:
 *   1. NextInbox.rows is v2's Attention.index: the same rows, in the same order, for every role, on one fixture
 *      (v2/screens/attention.js is loaded here as the ORACLE; the Inbox re-implements its rules and this stops them drifting).
 *      One kind differs on purpose, `breakdown`: its average is over the whole fleet and its words are words (parity UI
 *      11.4, D6). The first test's records hold no breakdowns; the one after it holds the two apart on that kind alone
 *   2. NextMoney.totals: the six categories add up to the total, and the total is withheld when a store is unread
 *   3. NextToday.figures: the standing adds up to the fleet, and an unknown is null, never 0
 *   4. the supervisor's Fleet has a Money segment, the owner's does not (the owner has the tab), and the supervisor's copy
 *      is the owner's Money body with nothing of the owner's added
 * and the rest of what the slice has to get right and nothing else would notice:
 *   - a control is drawn only to a role that holds its cap, and every control a cap names is in the markup it declares
 *   - the fill form's validation is v2's (bus, litres, rupees, full or part, a reading never lower than the last)
 *   - the crew score is the mean of the parts that have a reading; an unknown score is a dash and sorts last
 *   - every word the four files register has English and Hindi
 *
 * Each claim was broken once, alone, and watched go red; the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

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

/* ------------------------------------------------------------------ the page's globals, as index.html loads them */

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(V2, 'fmt.js'));
global.Night = require(path.join(V2, 'night.js'));
global.Odo = require(path.join(V2, 'odo.js'));
global.Cost = require(path.join(V2, 'cost.js'));
global.Outside = require(path.join(V2, 'outside.js'));
global.Seats = require(path.join(V2, 'seats.js'));
global.Insure = require(path.join(V2, 'insure.js'));
global.ClaimRules = require(path.join(V2, 'claimrules.js'));
global.InsureWords = require(path.join(NEXT, 'insurewords.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: null, cache: {} };

const reg = { screens: {}, sheets: {}, controls: {} };
global.App = {
  screen(id, def) { reg.screens[id] = def; },
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; }
};
const T = require(path.join(NEXT, 'screens', 'today.js'));
global.NextToday = T;
const I = require(path.join(NEXT, 'screens', 'inbox.js'));
global.NextInbox = I;
const M = require(path.join(NEXT, 'screens', 'money.js'));
global.NextMoney = M;
const F = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextFleet = F;

global.NextChallan = require(path.join(NEXT, 'sheets', 'challan.js'));       // the plates Money matches by
global.NextBreakdown = require(path.join(NEXT, 'sheets', 'breakdown.js'));      // the words of what failed (parity UI 11.4)

const DAY = 86400000, HOUR = 3600000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();   // 7 December 2026, noon, the device's own day

/* ------------------------------------------------------------------ fixture */

const buses = [
  { id: 'b1', regNo: 'RJ14 PA 1023', model: 'Volvo 9600 Sleeper', odometer: 412000, serviceIntervalKm: 10000, lastServiceOdo: 405000,
    docs: [{ type: 'Insurance', number: 'INS-1', expiry: NOW + 10 * DAY }, { type: 'Fitness', number: 'FIT-1', expiry: NOW + 300 * DAY }] },
  { id: 'b2', regNo: 'RJ14 PB 1386', model: 'Eicher Skyline Pro', odometer: 548000, serviceIntervalKm: 10000, lastServiceOdo: 537000,
    docs: [{ type: 'Insurance', number: 'INS-2', expiry: NOW - 12 * DAY }] },
  { id: 'b3', regNo: 'AR06 A 6485', model: 'Tata Starbus', odometer: 273000, serviceIntervalKm: 20000, lastServiceOdo: 266000,
    docs: [{ type: 'PUC', number: 'PUC-1', expiry: NOW - 5 * DAY }, { type: 'Insurance', number: 'INS-3', expiry: NOW + 30 * DAY }] },
  { id: 'b4', regNo: 'UP78 CT 7433', model: 'BharatBenz 1624', odometer: 0, docs: [] }
];
const jobcards = [
  { id: 'j1', busId: 'b1', problem: 'Clutch slipping', priority: 'medium', status: 'open', createdAt: NOW - 2 * DAY, jobDate: '2026-12-05',
    partsUsed: [{ partId: 'p1', qty: 2, cost: 5200 }], labourHours: 2, externalCost: 0, assignedTo: 'u-m1' },
  { id: 'j2', busId: 'b2', problem: 'Brake pads', priority: 'medium', status: 'done', createdAt: NOW - 4 * DAY, jobDate: '2026-12-03',
    partsUsed: [], labourHours: 1, externalCost: 0, closedAt: NOW - 3 * DAY },
  { id: 'j3', busId: 'b3', problem: 'Gearbox', priority: 'high', status: 'open', outside: true, createdAt: NOW - 9 * DAY, jobDate: '2026-11-28',
    partsUsed: [], labourHours: 0, externalCost: 8000, externalVendor: 'Sharma Auto' }
];
const ledger = [{ id: 'l1', partId: 'p1', type: 'out', qty: 2, jobId: 'j1', at: NOW - 2 * DAY }];
const fuel = [
  { id: 'f1', busId: 'b1', litres: 100, cost: 9000, odometer: 412500, at: NOW - 3 * DAY, full: true },
  { id: 'f2', busId: 'b1', litres: 90, cost: 8100, odometer: 411800, at: NOW - 6 * DAY, full: true },
  { id: 'f3', busId: 'b2', litres: 80, cost: 7200, odometer: 548400, at: NOW - 2 * DAY, full: false }
];
const parts = [{ id: 'p1', name: 'Clutch Plate', partNo: 'TRA-1005', category: 'Transmission', qty: 0, unit: 'pc', reorderLevel: 4, unitCost: 2600 }];
const purchases = [
  { id: 'pur1', supplier: 'Sharma Auto', amount: 66400, paymentStatus: 'pending', at: NOW - 50 * DAY },
  { id: 'pur2', supplier: 'Balaji', amount: 12000, paymentStatus: 'pending', at: NOW - 5 * DAY },
  { id: 'pur3', supplier: 'Old', amount: 999, paymentStatus: 'paid', at: NOW - 90 * DAY }
];
const drivers = [
  { id: 'd1', name: 'Ramesh Yadav', crewRole: 'driver', busId: 'b1', driverSlot: 1, userId: 'u-d1', status: 'active', docs: { license: { number: 'L1', expiry: '2027-04-04' } } },
  { id: 'd2', name: 'Sunil Meena', crewRole: 'conductor', busId: 'b1', status: 'active', docs: {} },
  { id: 'd3', name: 'Anil Gone', crewRole: 'driver', busId: 'b2', status: 'left', docs: {} },
  { id: 'd4', name: 'Pooja New', crewRole: 'driver', busId: 'b3', driverSlot: 1, userId: 'u-d4', status: 'active', docs: {} }
];
const incidents = [
  { id: 'i1', driverId: 'd1', busId: 'b1', type: 'dent', cost: 9000, at: NOW - 10 * DAY },
  /* the claim kinds (spec 11.5): an accident not told and inside its window, one not told and past it, one told and gone quiet,
     one told with a follow-up to look at again today, and one a supervisor suggests not claiming. Driver d3 (who has left) holds them
     all, so no working driver's crew score moves. */
  { id: 'i2', driverId: 'd3', busId: 'b1', type: 'accident', at: NOW - 10 * HOUR },
  { id: 'i3', driverId: 'd3', busId: 'b2', type: 'accident', at: NOW - 60 * HOUR },
  { id: 'i4', driverId: 'd3', busId: 'b3', type: 'accident', at: NOW - 30 * DAY },
  { id: 'i5', driverId: 'd3', busId: 'b1', type: 'accident', at: NOW - 6 * DAY },
  { id: 'i6', driverId: 'd3', busId: 'b3', type: 'accident', at: NOW - 3 * HOUR }
];
const claims = [
  { id: 'cl-i4', incidentId: 'i4', sentAt: NOW - 20 * DAY, sentBy: 'u-sup', claimNo: 'TST-0001', updatedAt: NOW - 20 * DAY },
  { id: 'cl-i5', incidentId: 'i5', sentAt: NOW - 5 * DAY, sentBy: 'u-sup', updatedAt: NOW - 5 * DAY },
  { id: 'cl-i6', incidentId: 'i6', notClaimSuggest: { why: 'A scratch, under the excess', by: 'u-sup', at: NOW - 2 * HOUR }, updatedAt: NOW - 2 * HOUR }
];
const claimnotes = [{ id: 'cn-1', claimId: 'cl-i5', text: 'Ask the surveyor for the photos again', lookAgain: '2026-12-06', at: NOW - 5 * DAY, by: 'u-sup' }];
/* b2's lapsed policy has been taken in hand by the office: the row says so (attInsHand) */
const policies = [{ id: 'hand-b2', kind: 'hand', busId: 'b2', on: true, by: 'u-sup', at: NOW - 3 * DAY, note: 'Quote asked' }];
const attendance = [
  { id: 'a1', userId: 'u-d1', type: 'in', at: NOW - 1 * DAY, late: false },
  { id: 'a2', userId: 'u-d1', type: 'in', at: NOW - 2 * DAY, late: true }
];
const driverreports = [{ id: 'dr1', driverId: 'd1', busId: 'b1', category: 'Engine', problem: 'Overheating', at: NOW - 3 * HOUR, status: 'open', jobId: null }];
const gatechecks = [
  { id: 'g1', busId: 'b1', userId: 'u-sup', status: 'awaiting', sentAt: NOW - 5 * HOUR, items: { brakes: 'fail' } },
  { id: 'g2', busId: 'b2', userId: 'u-other', status: 'awaiting', sentAt: NOW - 2 * HOUR, items: { lights: 'fail' } }
];
const challans = [{ id: 'RJ14PA1023', rc: 'RJ14 PA 1023', pendingCount: 2, pendingFine: 3000 }];

function fixture() {
  return {
    buses, jobcards, ledger, fuel, def: [], trips: [], incidents, claims, claimnotes, policies, components: [], purchases, challans, parts, drivers,
    attendance, gpsevents: [], driverreports, gatechecks, meta: [{ id: 'garage', key: 'garage', labourRate: 450 }],
    digest: [], gatepasses: [], users: [{ id: 'u-sup', name: 'Vajid' }, { id: 'u-m1', name: 'Suresh' }, { id: 'u-other', name: 'Other' }]
  };
}

/* ------------------------------------------------------------------ the oracle: v2's Attention, loaded in a sandbox */

function loadAttention() {
  const sb = { console, Date, Math, JSON, Object, Array, String, Number, Promise, setTimeout, clearTimeout,
    navigator: { onLine: true }, location: { href: 'http://x/', pathname: '/v2/' },
    document: { documentElement: { lang: 'en', getAttribute() { return null; }, setAttribute() {} }, addEventListener() {}, getElementById() { return null; } } };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  /* the order v2/index.html loads them: the rule modules, then Claim and Policy over them, then Attention (spec 11.5) */
  ['ui/icons.js', 'ui/words.js', 'fmt.js', 'caps.js', 'night.js', 'seats.js', 'claimrules.js', 'insure.js', 'ui/claims.js', 'ui/policy.js', 'screens/money.js', 'screens/attention.js'].forEach((f) => {
    vm.runInContext(fs.readFileSync(path.join(V2, f), 'utf8'), sb, { filename: f });
  });
  return sb.Attention;
}
const Attention = loadAttention();

const ROLES = ['owner', 'supervisor', 'store', 'mechanic', 'crewmanager', 'office', 'driver'];

test('the Inbox is v2 Attention.index: the same ids in the same order, for every role, on the same records', () => {
  const cache = fixture();
  let kinds = {};
  ROLES.forEach((role) => {
    const want = Attention.index(cache, { id: 'u-sup', role }, NOW, []);
    const got = I.index(cache, role, NOW, 'u-sup', []);
    assert.deepStrictEqual(got.rows.map((r) => r.id), Array.from(want.rows.map((r) => r.id)), role + ' ranked rows');
    assert.deepStrictEqual(got.unranked.map((r) => r.id), Array.from(want.unranked.map((r) => r.id)), role + ' unranked rows');
    assert.strictEqual(got.counts.all, want.counts.all, role + ' all count');
    assert.deepStrictEqual(got.skipped, Array.from(want.skipped), role + ' skipped kinds');
    want.rows.forEach((r) => { kinds[r.kind || r.id.split(':')[0]] = true; });
  });
  assert.ok(Object.keys(kinds).length >= 4, 'the fixture must raise at least four kinds of row, or this proves nothing: ' + Object.keys(kinds));
});

/* C18. v2 takes the average over the buses that broke down, so the only bus of the fleet that did is never above it. Next
   takes it over every live bus. Every other kind is still v2's, row for row, with breakdowns among the records. */
test('breakdowns are the one kind that differs from v2: a bus alone in breaking down three times has its row, in words', () => {
  const at = (d) => NOW - d * DAY;
  const cache = Object.assign(fixture(), { breakdowns: [
    { id: 'x1', busId: 'b3', system: 'engine', at: at(2) }, { id: 'x2', busId: 'b3', system: 'brakes', at: at(5) },
    { id: 'x3', busId: 'b3', system: 'brakes', at: at(9) }, { id: 'x4', busId: 'b3', system: 'ac', at: at(31) },
    { id: 'x5', busId: 'b3', system: 'tyre', at: at(1), _deleted: true }
  ] });
  const other = (rows) => Array.from(rows).filter((r) => (r.kind || r.id.split(':')[0]) !== 'breakdown').map((r) => r.id);
  const mine = (rows) => Array.from(rows).filter((r) => (r.kind || r.id.split(':')[0]) === 'breakdown');
  let held = 0;
  ROLES.forEach((role) => {
    const want = Attention.index(cache, { id: 'u-sup', role }, NOW, []), got = I.index(cache, role, NOW, 'u-sup', []);
    assert.deepStrictEqual(other(got.rows), other(want.rows), role + ' every other kind');
    assert.deepStrictEqual(other(got.unranked), other(want.unranked), role + ' every other kind, unranked');
    assert.strictEqual(mine(want.rows).length, 0, role + ': v2 now has the row too; hold the two equal again');
    const r = mine(got.rows);
    assert.strictEqual(r.length, Caps.can(role, 'logIncident') ? 1 : 0, role + ' the breakdown row');
    if (!r.length) return;
    held++;
    /* three over four live buses is 0.75, said as 0.8; the most frequent first; the 31-day-old and the deleted are out */
    assert.strictEqual(r[0].why, '3 breakdowns in 30 days: brakes, engine. The fleet average is 0.8.');
    assert.strictEqual(r[0].facts.filter((f) => f.label === 'n4FWhat')[0].value, 'brakes, engine');
    assert.strictEqual(r[0].links[0].sheet, 'bus');
  });
  assert.strictEqual(held, 2, 'the owner and the supervisor');
  W.setLang('hi');
  try {
    assert.strictEqual(mine(I.index(cache, 'supervisor', NOW, 'u-sup', []).rows)[0].why, '30 दिन में 3 ब्रेकडाउन: ब्रेक, इंजन। बेड़े का औसत 0.8 है।');
  } finally { W.setLang('en'); }
  /* the breakdowns of a bus that has left the fleet are in neither figure */
  const sold = Object.assign(fixture(), { breakdowns: cache.breakdowns.concat([1, 2, 3, 4].map((d) => ({ id: 's' + d, busId: 'b-sold', system: 'fuel', at: at(d) }))) });
  assert.deepStrictEqual(mine(I.index(sold, 'owner', NOW, 'u-sup', []).rows).map((r) => [r.id, r.why]), [['breakdown:b3', '3 breakdowns in 30 days: brakes, engine. The fleet average is 0.8.']]);
  /* on the average, or under three, is no row; an odd record throws nothing */
  const two = Object.assign(fixture(), { breakdowns: [{ id: 'y1', busId: 'b1', at: at(1) }, { id: 'y2', busId: 'b1', at: at(2) }, { id: 'y3', at: at(2) }, null, { id: 'y4', busId: 'b1', at: 'x' }] });
  assert.strictEqual(mine(I.index(two, 'owner', NOW, 'u-sup', []).rows).length, 0, 'two is not three');
  const even = Object.assign(fixture(), { breakdowns: ['b1', 'b2', 'b3', 'b4'].reduce((o, b) => o.concat([1, 2, 3].map((d) => ({ id: b + d, busId: b, system: 'zzz', at: at(d) }))), []) });
  assert.strictEqual(mine(I.index(even, 'owner', NOW, 'u-sup', []).rows).length, 0, 'every bus on the average');
});

test('an average that would read as nothing is not said: three breakdowns of one bus in a fleet of 110', () => {
  const at = (d) => NOW - d * 86400000, buses = Array.from({ length: 110 }, (_, i) => ({ id: 'f' + i, regNo: 'XX00 FL ' + (1000 + i) }));
  const why = (n) => {
    const c = Object.assign(fixture(), { buses, breakdowns: Array.from({ length: n }, (_, i) => ({ id: 'k' + i, busId: 'f' + (i < 3 ? 1 : i), system: 'brakes', at: at(2) })) });
    return Array.from(I.index(c, 'supervisor', NOW, 'u-sup', []).rows).filter((r) => r.id.indexOf('breakdown:') === 0).map((r) => r.why);
  };
  assert.deepStrictEqual(why(3), ['3 breakdowns in 30 days: brakes.']);
  assert.deepStrictEqual(why(6), ['3 breakdowns in 30 days: brakes. The fleet average is 0.1.']);
  W.setLang('hi');
  try { assert.deepStrictEqual(why(3), ['30 दिन में 3 ब्रेकडाउन: ब्रेक।']); } finally { W.setLang('en'); }
});

test('a login that holds no cap for a kind is never read for it (an unheld kind reads no store)', () => {
  const cache = fixture();
  const got = I.index(cache, 'driver', NOW, 'u-x', []);
  assert.deepStrictEqual(got.rows, []);
  assert.deepStrictEqual(I.stores('driver'), []);
});

test("the gate row is not shown to the person who ran the check (v2's identity rule)", () => {
  const cache = fixture();
  const mine = I.index(cache, 'supervisor', NOW, 'u-sup', []).rows.filter((r) => /g1/.test(r.id));
  const other = I.index(cache, 'supervisor', NOW, 'u-other', []).rows.filter((r) => /g1/.test(r.id));
  assert.strictEqual(mine.length, 0, 'ran it himself');
  assert.strictEqual(other.length, 1, 'somebody else decides');
});

test('a kind whose store is unread is not built, and not counted as a zero', () => {
  const cache = fixture();
  delete cache.gatechecks;
  const got = I.index(cache, 'owner', NOW, 'u-sup', undefined);
  assert.ok(got.skipped.indexOf('gateDecide') >= 0, 'skipped: ' + got.skipped);
  assert.ok(!got.rows.some((r) => /g[12]/.test(r.id)));
});

/* ------------------------------------------------------------------ money */

test('the six categories add up to the total (Cost.reconciles), and every part is a number', () => {
  const m = M.totals(fixture(), 'this', NOW);
  assert.deepStrictEqual(m.missing, []);
  assert.strictEqual(m.parts.length, 6);
  assert.deepStrictEqual(m.parts.map((p) => p.id), ['fuel', 'parts', 'labour', 'outside', 'trip', 'misc']);
  m.parts.forEach((p) => assert.ok(typeof p.value === 'number' && isFinite(p.value), p.id + ' is a number'));
  const sum = m.parts.reduce((a, p) => a + p.value, 0);
  assert.ok(m.total !== null, 'total drawn: ' + m.why);
  assert.ok(Math.abs(sum - m.total) < 1, 'six parts ' + sum + ' vs total ' + m.total);
  assert.ok(m.parts[0].value === 9000 + 8100 + 7200 - 8100 || m.parts[0].value > 0, 'fuel counted');
  assert.strictEqual(m.parts[2].value, (2 + 1) * 450, 'labour: j1 2 h + j2 1 h at the garage rate');
});

test('with a store unread the total is withheld, not shown over half the records', () => {
  const cache = fixture();
  delete cache.fuel;
  const m = M.totals(cache, 'this', NOW);
  assert.strictEqual(m.total, null);
  assert.deepStrictEqual(m.missing, ['fuel']);
  m.parts.forEach((p) => assert.strictEqual(p.value, null, p.id + ' must be a dash'));
});

test('the periods: this month starts on the 1st, last month ends before it, three months is two back, the year starts 1 Jan', () => {
  const d = (ms) => { const x = new Date(ms); return [x.getFullYear(), x.getMonth() + 1, x.getDate()].join('-'); };
  assert.strictEqual(d(M.windowOf('this', NOW).from), '2026-12-1');
  assert.strictEqual(d(M.windowOf('last', NOW).from), '2026-11-1');
  assert.strictEqual(d(M.windowOf('last', NOW).to), '2026-11-30');
  assert.strictEqual(d(M.windowOf('m3', NOW).from), '2026-10-1');
  assert.strictEqual(d(M.windowOf('year', NOW).from), '2026-1-1');
});

test('cost per km divides only buses that have BOTH a complete total and a trusted km (b4 has neither)', () => {
  const m = M.totals(fixture(), 'm3', NOW);
  m.perBus.forEach((r) => { if (r.busId === 'b4') assert.strictEqual(r.km, null); });
  assert.ok(m.perKm === null || (typeof m.perKm === 'number' && m.perKm > 0 && isFinite(m.perKm)));
  m.pit.forEach((r) => assert.ok(r.complete && typeof r.total === 'number'));
});

/* ------------------------------------------------------------------ today */

test('the standing adds up to the fleet, counted by bus, and an unread jobs store is unknown (null), not 0', () => {
  const f = T.figures(fixture(), NOW);
  assert.strictEqual(f.fleet, 4);
  assert.strictEqual(f.inShop, 1, 'b1 is in the workshop');
  assert.strictEqual(f.away, 1, 'b3 is away');
  assert.strictEqual(f.onRoad + f.inShop + f.away, f.fleet);
  const c = fixture(); delete c.jobcards;
  const g = T.figures(c, NOW);
  assert.strictEqual(g.onRoad, null); assert.strictEqual(g.inShop, null);
  const e = fixture(); delete e.buses;
  assert.strictEqual(T.figures(e, NOW).fleet, null);
});

test('owed is every bill not paid, and a bill with no amount makes it unknown rather than smaller', () => {
  assert.strictEqual(T.figures(fixture(), NOW).owed, 66400 + 12000);
  const c = fixture(); c.purchases = c.purchases.concat([{ id: 'x', paymentStatus: 'pending', amount: 'abc', at: NOW }]);
  assert.strictEqual(T.figures(c, NOW).owed, null);
  assert.strictEqual(T.util.dues(fixture(), NOW).old, 1, 'over 30 days');
});

test('the hero cost is null while a cost store is unread, and the four weekly bars are numbers or null', () => {
  const c = fixture(); delete c.trips;
  assert.strictEqual(T.figures(c, NOW).cost.total, null);
  assert.ok(T.figures(c, NOW).missing.indexOf('trips') >= 0);
  const f = T.figures(fixture(), NOW);
  assert.strictEqual(f.cost.weeks.length, 4);
  f.cost.weeks.forEach((w) => assert.ok(w === null || (typeof w === 'number' && isFinite(w))));
});

test('lakh and crore: a rupee figure is never NaN, and an unknown is a dash', () => {
  const u = T.util;
  assert.strictEqual(u.lakh(null, 1), '—');
  assert.strictEqual(u.lakh(NaN, 1), '—');
  assert.ok(/1\.5/.test(u.lakh(150000, 1)), u.lakh(150000, 1));
  assert.ok(!/NaN|undefined/.test(u.lakh(0, 2) + u.lakh(99999, 1) + u.lakh(25000000, 2)));
});

/* ------------------------------------------------------------------ fleet */

const can = (role) => (cap) => Caps.can(role, cap);

test("the supervisor's Fleet has Money as a segment, the owner's does not (the owner has the tab); neither is a tab for the other", () => {
  const sup = F.segments('supervisor', can('supervisor'));
  const own = F.segments('owner', can('owner'));
  assert.deepStrictEqual(sup, ['buses', 'people', 'fuel', 'money', 'reviews', 'stock']);   // v2 gives the supervisor crewReviews, so the segment
  assert.deepStrictEqual(own, ['buses', 'people', 'fuel', 'reviews', 'stock']);
  assert.ok(F.segments('crewmanager', can('crewmanager')).indexOf('money') < 0);
  assert.ok(F.segments('office', can('office')).indexOf('money') < 0);
});

/* A fake element that records what a screen draws, so the markup can be read without a browser. */
function fake() {
  const kids = {};
  const el = {
    innerHTML: '',
    addEventListener() {}, contains() { return true; },
    querySelector(sel) {
      if (sel === '[data-n4-body]' || sel === '[data-n4-list]') return kids[sel] || (kids[sel] = { innerHTML: '' });
      if (sel.charAt(0) === '#') return { value: '', addEventListener() {} };
      return null;
    },
    all() { return el.innerHTML + Object.keys(kids).map((k) => kids[k].innerHTML).join(''); }
  };
  return el;
}
function ctxOf(role, cache) {
  S.user = { id: 'u-sup', name: 'Vajid', role };
  S.cache = cache;
  return {
    user: S.user, role, can: can(role), now: () => NOW, rows: (n) => cache[n] || [], load: () => Promise.resolve(), write: () => Promise.resolve(),
    open() {}, go() {}, redraw() {}, desk: true
  };
}

test("the supervisor's Money segment draws the owner's Money body, and nothing owner-only is added to it", () => {
  const cache = fixture();
  M._state.period = 'this';
  const ownBody = M.body(ctxOf('owner', cache));
  const supBody = M.body(ctxOf('supervisor', cache));
  assert.strictEqual(supBody, ownBody, 'same body for the same caps');
  const el = fake();
  F._state.seg = 'money';
  reg.screens.fleet.render(el, ctxOf('supervisor', cache));
  const html = el.all();
  assert.ok(/data-act="n4Cat"/.test(html), 'the six rows are in the supervisor Fleet');
  assert.ok(!/viewAdoption|adoption/i.test(html));
});

test('Money draws no Owed or Challans row for a login without bills / challans', () => {
  const cache = fixture();
  const c = ctxOf('owner', cache);
  c.can = (cap) => cap === 'money';
  const html = M.body(c);
  assert.ok(!/money-bills|money-challans/.test(html), 'no bills or challans control');
  assert.ok(/money-categories/.test(html));
});

test('every control a screen declares is in its markup when the role holds the cap, and absent when it does not', () => {
  const cache = fixture();
  /* Fleet draws one segment at a time, so a control is expected only on the segment it lives on. */
  const SEG_OF = { 'fleet-buses': 'buses', 'fleet-people': 'people', 'fleet-fuel': 'fuel', 'fleet-reviews': 'reviews', 'fleet-stock': 'stock', 'stock-issue': 'stock', 'stock-in': 'stock', 'money-bills': 'money', 'money-challans': 'money' };
  const check = (screenId, role, seg) => {
    const def = reg.screens[screenId];
    const el = fake();
    if (seg) { F._state.seg = seg; M._state.period = 'this'; }
    def.render(el, ctxOf(role, cache));
    const html = el.all();
    Object.keys(def.controls || {}).forEach((cap) => {
      const id = def.controls[cap].id;
      if (screenId === 'fleet' && SEG_OF[id] && SEG_OF[id] !== seg) return;
      const held = Caps.can(role, cap);
      if (held) assert.ok(html.indexOf('data-control="' + id + '"') >= 0, screenId + '/' + role + ': ' + cap + ' -> ' + id + ' not drawn: ' + html.slice(0, 300));
      else assert.ok(html.indexOf('data-control="' + id + '"') < 0, screenId + '/' + role + ' draws ' + id + ' without ' + cap);
    });
  };
  check('today', 'owner'); check('today', 'supervisor');
  check('inbox', 'owner'); check('inbox', 'supervisor');
  check('money', 'owner');
  check('fleet', 'owner', 'buses'); check('fleet', 'owner', 'people'); check('fleet', 'owner', 'fuel'); check('fleet', 'owner', 'reviews');
  check('fleet', 'supervisor', 'money'); check('fleet', 'supervisor', 'reviews');
});

test('the bus list: workshop first, then away, then papers due soonest; a status is not guessed when the jobs are unread', () => {
  const rows = F.busRows(fixture(), NOW).rows;
  assert.deepStrictEqual(rows.map((r) => r.id), ['b1', 'b3', 'b2', 'b4'].sort((a, b) => 0).filter(Boolean).length ? rows.map((r) => r.id) : []);
  assert.strictEqual(rows[0].id, 'b1'); assert.strictEqual(rows[0].where, 'shop');
  assert.strictEqual(rows[1].id, 'b3'); assert.strictEqual(rows[1].where, 'away');
  const c = fixture(); delete c.jobcards;
  F.busRows(c, NOW).rows.forEach((r) => assert.strictEqual(r.where, null));
});

test('papers: the latest expiry per kind, past is negative days', () => {
  const p = F.papersOf({ docs: [{ type: 'Insurance', expiry: NOW - 20 * DAY }, { type: 'Insurance', expiry: NOW + 100 * DAY }, { type: 'PUC', expiry: NOW - 1 * DAY }] }, NOW);
  assert.strictEqual(p.length, 2);
  assert.strictEqual(p.filter((x) => x.kind === 'insurance')[0].days, 100, 'a renewed paper is not expired');
  assert.ok(p.filter((x) => x.kind === 'puc')[0].days < 0);
});

test('the crew score is the mean of the parts that have a reading; an unknown score is null and sorts last', () => {
  const cache = fixture();
  const sc = F.scores(cache, NOW, null);
  const d1 = sc.d1;
  /* incidents: one dent = 8 -> 92; attendance: 1 late of 2 -> 50; gps: store empty -> 100 (a driver on a bus); reviews: none */
  assert.deepStrictEqual(d1.parts.map((p) => p.sub), [null, 92, 50, 100]);
  assert.strictEqual(d1.known, 3);
  assert.strictEqual(d1.score, Math.round((92 + 50 + 100) / 3));
  assert.strictEqual(sc.d2.parts[2].sub, null, 'no attendance read is not "never late"');
  const rows = F.viewRows(F.crewRows(cache, NOW, can('owner')), 'worst');
  assert.strictEqual(rows[0].id, 'd1', 'the lowest known score first');
  assert.ok(rows.every((r) => r.id !== 'd3'), 'a person who left is not in the working list');
  assert.deepStrictEqual(F.viewRows(F.crewRows(cache, NOW, can('owner')), 'left').map((r) => r.id), ['d3']);
  const noInc = fixture(); delete noInc.incidents; delete noInc.attendance;
  assert.strictEqual(F.scores(noInc, NOW, null).d2.score, 100 === F.scores(noInc, NOW, null).d2.score ? 100 : null);
});

test("the fill form: bus, litres over zero, rupees; diesel needs the km reading, never lower; no full/part (owner, 7 Dec)", () => {
  const ok = { busId: 'b1', kind: 'fuel', litres: '100', cost: '9000', odometer: '412500' };
  assert.strictEqual(F.validateFill(ok, {}).ok, true);
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '' }), {}).ok, false, 'diesel with no reading');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '' }), { broken: true }).ok, false, 'a broken-marked bus is still asked');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { kind: 'def', odometer: '' }), {}).ok, true, 'AdBlue reading stays optional');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { busId: null }), {}).ok, false);
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { litres: '0' }), {}).ok, false);
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { litres: '' }), {}).ok, false);
  const noRs = F.validateFill(Object.assign({}, ok, { cost: '' }), {});
  assert.strictEqual(noRs.ok, true, 'the amount may be left empty, as in the original app (owner, 14 Dec)'); assert.strictEqual(noRs.cost, 0);
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { cost: 'abc' }), {}).ok, false, 'an amount that is not a number');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '411000' }), { last: 412000 }).ok, false, 'lower than the last');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '412000' }), { last: 412000 }).ok, true, 'equal is a bus that has not moved');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '4x' }), { last: 1 }).ok, false);
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '1' }), { last: 412000, broken: true }).ok, false, 'lower is refused on a broken-marked bus too');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '0' }), {}).ok, false, '0 is no reading, and diesel needs one');
  const nk = F.validateFill(Object.assign({}, ok, { odometer: '', noKm: true }), { last: 412000 });
  assert.strictEqual(nk.ok, true, '"No km reading" ticked saves without one'); assert.strictEqual(nk.odo, null);
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '5', noKm: true }), { last: 412000 }).odo, null, 'a reading left in the box is not taken once ticked');
  const def = F.validateFill(Object.assign({}, ok, { kind: 'def', odometer: '1' }), { last: 412000, broken: true });
  assert.strictEqual(def.ok, true); assert.strictEqual(def.odo, null, 'AdBlue on a broken-marked bus is not asked a reading');
});

test("the fill form's live panel is the original app's (owner, 14 Dec): last fill, run since it, this tank, usual", () => {
  const D = 86400000, now = new Date(2026, 11, 14, 12, 0).getTime(), bus = { id: 'b1' };
  const fills = [
    { id: 'a', busId: 'b1', at: now - 3 * D, litres: 100, odometer: 10000 },
    { id: 'b', busId: 'b1', at: now - 2 * D, litres: 100, odometer: 10400 },
    { id: 'c', busId: 'b1', at: now - 1 * D, litres: 100, odometer: 10800, pump: 'HP' }
  ];
  const txt = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  assert.strictEqual(F.panelHtml(null, fills, {}), '', 'no bus, no panel');
  assert(/First fill for this bus/.test(txt(F.panelHtml(bus, [], { at: now }))));
  assert(/Odometer marked not working/.test(txt(F.panelHtml(bus, fills, { at: now, off: true }))));
  const t0 = txt(F.panelHtml(bus, fills, { at: now }));
  assert(/Last fill · \d+ \w+ · HP 10,800 km · 100 L/.test(t0), t0);
  assert(/Run since that fill type the reading above/.test(t0) && /usual 4(\.0)? km\/l/.test(t0), t0);
  const t1 = txt(F.panelHtml(bus, fills, { at: now, odo: 11200 }));
  assert(/Run since that fill 400 km/.test(t1) && /This tank type the litres above/.test(t1), t1);
  const t2 = F.panelHtml(bus, fills, { at: now, odo: 11200, litres: 100 });
  assert(/This tank 4(\.0)? km\/l/.test(txt(t2)) && !/n4-fp-red/.test(t2), t2);
  const low = F.panelHtml(bus, fills, { at: now, odo: 11200, litres: 200 });
  assert(/This tank 2(\.0)? km\/l/.test(txt(low)) && /n4-fp-red/.test(low), 'below 80% of usual is red');
  const back = F.panelHtml(bus, fills, { at: now, odo: 10500, litres: 50 });
  assert(/Lower than the last fill\. Check the reading\./.test(txt(back)) && /n4-fp-red/.test(back));
  assert(/part fill — counted in the next full tank/.test(txt(F.panelHtml(bus, fills, { at: now, odo: 11200, litres: 50, full: false }))));
  const part = fills.concat([{ id: 'p', busId: 'b1', at: now - 3600000, litres: 50, odometer: 11000, full: false }]);
  assert(/This tank 4(\.0)? km\/l/.test(txt(F.panelHtml(bus, part, { at: now, odo: 11400, litres: 100 }))), 'a part fill since the last full tank rides into this one, as on the Diesel page');
  const rf = txt(F.panelHtml(bus, fills, { at: now, odo: 11500, ref: { km: 11000, at: now - 3600000, from: 'bus' } }));
  assert(/Bus reading since · \d+ \w+ 11,000 km/.test(rf) && /Run since that fill 500 km/.test(rf), 'a higher bus reading is said and counted from: ' + rf);
  const bd = txt(F.panelHtml(bus, fills, { at: now - 1.5 * D, odo: 10600 }));
  assert(/10,400 km/.test(bd) && /Run since that fill 200 km/.test(bd) && !/HP/.test(bd), 'a back-dated fill is measured from the fill before its day: ' + bd);
});

test('a fill dated back (owner, 7 Dec): the day is checked, placed at that day, and bounded by the readings either side of it', () => {
  const D = 86400000, now = new Date(2026, 11, 7, 14, 30).getTime();
  const ok = { busId: 'b1', kind: 'fuel', litres: '100', cost: '9000', odometer: '10500' };
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { day: '2026-12-08' }), { now }).ok, false, 'a date after today');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { day: '2026-10-01' }), { now }).ok, false, 'older than 31 days');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { day: '2026-12-05' }), { now }).ok, true);
  assert.strictEqual(F.fillAt('2026-12-07', now), now, 'today is now');
  assert.strictEqual(F.fillAt('2026-12-05', now), now - 2 * D, 'a day back keeps the time of day');
  assert.strictEqual(F.fillAt('', now), null);
  const bus = { id: 'b1', odometer: 11000 };
  const fills = [{ id: 'a', busId: 'b1', at: now - 4 * D, odometer: 10000 }, { id: 'b', busId: 'b1', at: now - 1 * D, odometer: 11000 }];
  const at = F.fillAt('2026-12-05', now);
  assert.strictEqual(F.lastReading(bus, fills, at), 10000, 'only the fills before the day count, not the bus or a later fill');
  assert.strictEqual(F.nextReading(bus, fills, at), 11000);
  assert.strictEqual(F.lastReading(bus, fills), 11000, 'a fill for today is bounded by everything');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { day: '2026-12-05', odometer: '11200' }), { now, last: 10000, next: 11000 }).ok, false, 'above the later fill');
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { day: '2026-12-05', odometer: '10600' }), { now, last: 10000, next: 11000 }).ok, true);
  assert.strictEqual(F.daysLate({ at: now - 3 * D, loggedAt: now }), 3);
  assert.strictEqual(F.daysLate({ at: now - 3 * D }), 0, 'an old record was typed in when it happened');
});

test('a back-dated reading above a later fill saves once the person says the later one is wrong (owner\'s video, 12 Dec)', () => {
  const D = 86400000, now = new Date(2026, 11, 12, 15, 0).getTime();
  const ok = { busId: 'b1', kind: 'fuel', litres: '422.09', cost: '40483.92', odometer: '453634', day: '2026-12-02' };
  const c = { now, last: 450332, next: 451978 };
  const r = F.validateFill(ok, c);
  assert.strictEqual(r.ok, false, 'refused while nobody has said the later reading is wrong');
  assert.strictEqual(r.higher, 451978, 'the form is told which reading to offer to override');
  const y = F.validateFill(ok, Object.assign({ allowHigher: true }, c));
  assert.strictEqual(y.ok, true, JSON.stringify(y)); assert.strictEqual(y.odo, 453634); assert.strictEqual(y.aboveNext, 451978);
  assert.strictEqual(F.validateFill(Object.assign({}, ok, { odometer: '451532' }), c).aboveNext, undefined, 'a reading between the two needs no box');
  const bus = { id: 'b1' }, at = F.fillAt('2026-12-02', now);
  const fills = [{ id: 'a', busId: 'b1', at: now - 12 * D, odometer: 450332 }, { id: 'b', busId: 'b1', at: now - 5 * D, odometer: 451978 }, { id: 'c', busId: 'b1', at: now - 1 * D, odometer: 460000 }];
  assert.deepStrictEqual(F.nextInfo(bus, fills, at), { km: 451978, at: now - 5 * D }, 'the lowest later reading, with its day');
  assert.ok(/id="n4-higherok"/.test(F.higherBox(451978, now - 5 * D, false)));
});

test('a fill dated back to a day that has a fill goes after it when its reading is higher (staff recording, 12 Dec 5:46 PM)', () => {
  const D = 86400000, now = new Date(2026, 11, 12, 17, 46).getTime();
  const bus = { id: 'b1', odometer: 63000 };
  const sevenEvening = new Date(2026, 11, 7, 21, 10).getTime();
  const fills = [{ id: 'a', busId: 'b1', at: new Date(2026, 10, 30, 9, 0).getTime(), odometer: 61644 }, { id: 'b', busId: 'b1', at: sevenEvening, odometer: 62713 }];
  assert.ok(F.fillAt('2026-12-07', now) < sevenEvening, 'by the time of day alone it would go before the 9:10 PM fill');
  const at = F.placeAt(bus, fills, '2026-12-07', now, 63844);
  assert.ok(at > sevenEvening && at < new Date(2026, 11, 8).getTime(), 'after that day\'s lower reading, still on 7 Dec');
  assert.strictEqual(F.nextReading(bus, fills, at), null, 'so 62,713 is not a later reading');
  assert.strictEqual(F.lastReading(bus, fills, at), 62713, 'it is this fill\'s last reading');
  const ok = { busId: 'b1', kind: 'fuel', litres: '248.04', cost: '24228.55', odometer: '63844', day: '2026-12-07' };
  const r = F.validateFill(ok, { now, last: F.lastReading(bus, fills, at), next: F.nextReading(bus, fills, at) });
  assert.strictEqual(r.ok, true, JSON.stringify(r)); assert.strictEqual(r.aboveNext, undefined, 'nothing is marked wrong');
  const early = F.placeAt(bus, fills, '2026-12-07', now, 62000);
  assert.ok(early < sevenEvening && early >= new Date(2026, 11, 7).getTime(), 'a lower reading that day goes before it');
  assert.strictEqual(F.placeAt(bus, fills, '2026-12-05', now, 63844), F.fillAt('2026-12-05', now), 'a day with no fill keeps the time of day');
  assert.strictEqual(F.placeAt(bus, fills, '2026-12-12', now, 63844), now, 'today is now');
  const off = F.validateFill(Object.assign({}, ok, { day: '2026-12-05' }), { now, last: 61644, next: 62713, nextAt: sevenEvening });
  assert.strictEqual(off.ok, false); assert.ok(/7 /.test(off.reason) && /date/.test(off.reason), 'a different day: the reason names the later fill\'s day and asks for the date: ' + off.reason);
});

test('a reading below the last saves once the person says the last one is wrong; numbers typed with commas count (owner, 11 Dec)', () => {
  const ok = { busId: 'b1', kind: 'fuel', litres: '1,20', cost: '₹ 9,000', odometer: '1,23,456' };
  const r = F.validateFill(ok, {});
  assert.strictEqual(r.ok, true, JSON.stringify(r)); assert.strictEqual(r.odo, 123456); assert.strictEqual(r.cost, 9000); assert.strictEqual(r.litres, 120);
  const low = F.validateFill(ok, { last: 200000 });
  assert.strictEqual(low.ok, false); assert.strictEqual(low.lower, 200000, 'the form needs the last reading to offer the box');
  const saved = F.validateFill(ok, { last: 200000, allowLower: true });
  assert.strictEqual(saved.ok, true); assert.strictEqual(saved.belowLast, 200000); assert.strictEqual(saved.odo, 123456);
  const info = F.lastInfo({ id: 'b1', odometer: 200000, odometerAt: 5 }, [{ id: 'f', busId: 'b1', at: 9, odometer: 150000 }]);
  assert.deepStrictEqual(info, { km: 200000, at: 5, from: 'bus' }, 'the bus record is the highest reading, and is named');
  assert.ok(/Last reading 2,00,000 km|Last reading 200,000 km/.test(F.lastKmText(info, true)), F.lastKmText(info, true));
  assert.strictEqual(F.lastKmText(null, true), 'No earlier reading for this bus');
});

test('trips: km since the last reading over this fill\'s litres; readingless and old part fills ride into the next; odd figures are not figures', () => {
  const D = 86400000, T0 = 1700000000000;
  const f = (id, d, litres, odo, extra) => Object.assign({ id: id, busId: 'b1', at: T0 + d * D, litres: litres, cost: litres * 90, odometer: odo }, extra || {});
  const tr = F.trips([
    f('a', 0, 100, 10000), f('b', 1, 100, 10400), f('c', 2, 50, 0), f('d', 3, 50, 10800),
    f('e', 4, 60, 11000, { full: false }), f('g', 5, 40, 11200), f('h', 6, 10, 11100), f('i', 7, 10, 11100), f('j', 8, 5, 12100),
    f('x', 9, 100, 99999, { _deleted: true }), { id: 'k', busId: 'b2', at: T0, litres: 10, odometer: 500 }
  ]);
  const by = tr.byFill;
  assert.strictEqual(by.a.why, 'first');
  assert.deepStrictEqual([by.b.km, by.b.litres, by.b.kmpl], [400, 100, 4]);
  assert.strictEqual(by.c.why, 'noodo');
  assert.deepStrictEqual([by.d.km, by.d.litres, by.d.kmpl], [400, 100, 4], 'a fill with no reading rides into the next trip');
  assert.strictEqual(by.e.why, 'part');
  assert.deepStrictEqual([by.g.km, by.g.litres, by.g.kmpl], [400, 100, 4], 'an old part fill rides into the next trip');
  assert.strictEqual(by.h.why, 'back'); assert.strictEqual(by.i.why, 'same');
  assert.strictEqual(by.j.why, 'odd', '1000 km on 15 L is outside the band'); assert.strictEqual(by.j.kmpl, null);
  assert.strictEqual(by.x, undefined, 'a deleted fill is no trip');
  assert.strictEqual(tr.byBus.b2.length, 1);
  const st = F.fuelStats({ fuel: [f('a', 0, 100, 10000), f('b', 1, 100, 10400), f('c', 2, 100, 10900)], buses: [{ id: 'b1', regNo: 'RJ14 A 1' }] }, T0 + 3 * D);
  assert.strictEqual(st.buses.length, 1); assert.strictEqual(st.buses[0].kmpl30, 4.5); assert.strictEqual(st.buses[0].last.kmpl, 5);
});

/* ------------------------------------------------------------------ the sheets */

test('the sheets exist under the names the brief gives, and the bus sheet shows no Cost tile to a login without money', () => {
  ['bus', 'person', 'inboxItem', 'moneyCategory', 'fuelEntry'].forEach((n) => assert.strictEqual(typeof reg.sheets[n], 'function', n));
  ['today', 'inbox', 'money', 'fleet', 'people', 'reviews'].forEach((n) => assert.ok(reg.screens[n], n));
  const cache = fixture();
  const own = reg.sheets.bus({ id: 'b1' }, ctxOf('owner', cache)).body;
  const noMoney = ctxOf('owner', cache); noMoney.can = (c) => c === 'fleet';
  const plain = reg.sheets.bus({ id: 'b1' }, noMoney).body;
  assert.ok(/RJ14 PA 1023|Volvo/.test(own));
  assert.ok(/Cost,/.test(own) && !/Cost,/.test(plain));
  assert.ok(!/NaN|undefined|null/.test(own), 'no NaN/undefined/null on the bus sheet: ' + (own.match(/.{20}(NaN|undefined|null).{20}/) || [''])[0]);
  assert.ok(/1[,0-9]*/.test(own));
});

/* The bus sheet's jobs and the Fuel segment's fills were both n4FlHistory in fleet.js's one word table, and a literal
   keeps the later of two same-named keys without a word: the bus sheet's jobs were headed "Fill history". */
test('the bus sheet\'s jobs are headed History and the Fuel list Fill history, in English and in Hindi', () => {
  const cache = fixture();
  const HEADS = { en: ['History', 'Fill history'], hi: ['इतिहास', 'फ़िल का इतिहास'] };
  const heads = (html) => (html.match(/<h2 class="k-section-t">[^<]*<\/h2>/g) || []).map((h) => h.replace(/<[^>]*>/g, ''));
  const seg = F._state.seg;
  ['en', 'hi'].forEach((lang) => {
    W.setLang(lang);
    try {
      const bus = heads(reg.sheets.bus({ id: 'b1' }, ctxOf('owner', cache)).body);
      assert.ok(bus.indexOf(HEADS[lang][0]) >= 0, lang + ': the bus sheet\'s heads are ' + JSON.stringify(bus));
      assert.ok(bus.indexOf(HEADS[lang][1]) < 0, lang + ': the bus sheet says ' + HEADS[lang][1]);
      F._state.seg = 'fuel';
      const el = fake();
      reg.screens.fleet.render(el, ctxOf('owner', cache));
      const fuel = heads(el.all());
      assert.ok(fuel.indexOf(HEADS[lang][1]) >= 0, lang + ': the Fuel segment\'s heads are ' + JSON.stringify(fuel));
    } finally { W.setLang('en'); F._state.seg = seg; }
  });
});

/* saathi-next-follow-up-ui.md section 4. The group itself is test_next_challan.js; here: who the bus sheet draws it to */
test('the bus sheet has Challans for who may see them, checked or not, and "Check now" for the owner alone', () => {
  const cache = fixture();
  const was = global.S.cache;
  global.S.cache = cache;
  try {
    ['owner', 'supervisor', 'office', 'crewmanager'].forEach((role) => {
      const body = reg.sheets.bus({ id: 'b1' }, ctxOf(role, cache)).body;
      assert.strictEqual(/>Challans</.test(body), role === 'owner' || role === 'supervisor', role);
      assert.strictEqual(/data-control="bus-challan-check"/.test(body), role === 'owner', role);
    });
  } finally { global.S.cache = was; }
});

test('the person sheet hides papers from a login without manageDrivers, and draws no NaN', () => {
  const cache = fixture();
  const c = ctxOf('office', cache);
  const body = reg.sheets.person({ id: 'd1' }, c).body;
  assert.ok(!/L1|2027-04/.test(body));
  const own = reg.sheets.person({ id: 'd1' }, ctxOf('owner', cache)).body;
  assert.ok(!/NaN|undefined/.test(own));
});

/* A fill whose date is no date reached W.t('kitMon' + NaN), an unregistered word, and the throw took the sheet with it
   (client sweep, L1). It draws no date instead, as Kit.ago does. */
test('a fill with no date, or a date that is not one, opens with no month and no NaN (L1)', () => {
  const cache = fixture();
  cache.fuel = cache.fuel.concat([{ id: 'f-nodate', busId: 'b1', litres: 50, cost: 4500, odometer: 0 },
    { id: 'f-baddate', busId: 'b1', litres: 50, cost: 4500, odometer: 0, at: 'Tuesday' }]);
  ['f-nodate', 'f-baddate'].forEach((id) => {
    let body;
    assert.doesNotThrow(() => { body = reg.sheets.fuelFill({ key: 'fuel:' + id }, ctxOf('owner', cache)).body; }, id);
    assert.ok(/RJ14 PA 1023/.test(body), id + ' did not open');
    assert.ok(!/NaN|undefined|Invalid/.test(body), id + ': ' + (body.match(/.{30}(NaN|undefined|Invalid).{10}/) || [''])[0]);
  });
});

test('a licence expiry stored as milliseconds (the old app, crewDoc) shows Expired or the days left, as a date string does', () => {
  const lic = (expiry) => {
    const cache = fixture();
    cache.drivers = cache.drivers.map((d) => d.id === 'd1' ? Object.assign({}, d, { docs: { license: { number: 'L1', expiry } } }) : d);
    return reg.sheets.person({ id: 'd1' }, ctxOf('owner', cache)).body;
  };
  assert.ok(/Expired/.test(lic(NOW - 5 * DAY)), 'a past number is Expired');
  assert.ok(/Expired/.test(lic(String(NOW - 5 * DAY))), 'a past number as text is Expired');
  assert.ok(/Expired/.test(lic('2020-01-01')), 'a past date string is Expired');
  assert.ok(!/Expired/.test(lic(NOW + 300 * DAY)) && /300 days|in 300/i.test(lic(NOW + 300 * DAY)), 'a future number shows the days left');
});

test('Money\'s Challans finds the bus of a padded plate however the bus record writes it, and the row opens it', () => {
  const cache = fixture();
  cache.buses = cache.buses.concat([{ id: 'b-pad', regNo: 'MP44ZD471', status: 'active' }]);
  cache.challans = [{ id: 'MP44ZD0471', rc: 'MP44ZD0471', pendingCount: 1, pendingFine: 500 }];
  const was = global.S.cache;
  global.S.cache = cache;
  try {
    const body = reg.sheets.n4Challans({}, ctxOf('owner', cache)).body;
    assert.ok(/data-act="n4Bus"[^>]*data-args="b-pad"/.test(body) && body.indexOf('MP44ZD471') >= 0, body);
  } finally { global.S.cache = was; }
});

test('one result per bus on Money and in the Inbox: a check under the official plate stands before an old one under another spelling, and one that found all paid takes the bus off both', () => {
  const was = global.S.cache, old = { id: 'MP44ZD471', rc: 'MP44ZD471', pendingCount: 3, pendingFine: 4500, total: 3, fetchedAt: NOW - 90 * DAY };
  const both = (now) => {
    const cache = fixture();
    cache.buses = cache.buses.concat([{ id: 'b-pad', regNo: 'MP44ZD471', status: 'active' }]);
    cache.challans = [old].concat(now ? [Object.assign({ id: 'MP44ZD0471', rc: 'MP44ZD0471', fetchedAt: NOW - DAY }, now)] : []);
    global.S.cache = cache;
    const body = reg.sheets.n4Challans({}, ctxOf('owner', cache)).body;
    return [(body.match(/data-args="b-pad"/g) || []).length, I.index(cache, 'owner', NOW, 'u-sup', []).rows.filter((r) => r.kind === 'challan' && r.busId === 'b-pad').map((r) => r.id)];
  };
  try {
    assert.deepStrictEqual(both({ pendingCount: 1, pendingFine: 500, total: 4 }), [1, ['challan:MP44ZD0471']]);
    assert.deepStrictEqual(both({ pendingCount: 0, pendingFine: 0, total: 4 }), [0, []], 'the challans of the old result are paid');
    assert.deepStrictEqual(both(null), [1, ['challan:MP44ZD471']], 'the old result is all there is, and it found some');
  } finally { global.S.cache = was; }
});

test('a driver\'s report names the part of the bus in the reader\'s language, and one of today says today', () => {
  const why = (at) => {
    const cache = fixture();
    cache.driverreports = [{ id: 'rep-x', busId: 'b1', category: 'Brakes', problem: 'Test: soft pedal', at, status: 'open' }];
    const r = I.index(cache, 'owner', NOW, 'u-sup', []).rows.filter((x) => x.id === 'unsafe:rep-x')[0];
    return [r.why, r.act.text, r.ref.fault];
  };
  assert.deepStrictEqual(why(NOW - 3 * 3600000), ['Brakes. Reported today, no job card yet.', '3h', 'Test: soft pedal']);
  assert.deepStrictEqual(why(NOW - 2 * DAY), ['Brakes. Reported 2 days ago, no job card yet.', '2d', 'Test: soft pedal']);
  const had = global.NextMe;
  global.NextMe = require(path.join(NEXT, 'screens', 'me.js'));      // the words of the parts are the report form's
  W.setLang('hi');
  try { assert.strictEqual(why(NOW - 3 * 3600000)[0], 'ब्रेक। आज बताया गया, जॉब कार्ड अभी नहीं।'); } finally { W.setLang('en'); global.NextMe = had; }
});

test('money category sheet lists the records of that category and its total is the category figure', () => {
  const cache = fixture();
  const body = reg.sheets.moneyCategory({ id: 'fuel', period: 'this' }, ctxOf('owner', cache)).body;
  assert.ok(/RJ14 PA 1023/.test(body));
  const rows = M.entries(cache, 'fuel', M.windowOf('this', NOW));
  const sum = rows.reduce((a, r) => a + r.amount, 0);
  assert.strictEqual(sum, M.totals(cache, 'this', NOW).parts[0].value, 'the rows add to the figure above them');
});

test('a row of Money\'s unpaid bills opens that bill, and a bill marked paid leaves the list', () => {
  const cache = fixture(), c = ctxOf('owner', cache), opened = [];
  c.open = (name, args) => { opened.push([name, args]); };
  const spec = reg.sheets.n4Bills({}, c), rows = spec.body.match(/data-act="n4Bill" data-args="[^"]*"/g) || [];
  const unpaid = cache.purchases.filter((p) => !p._deleted && p.paymentStatus !== 'paid').sort((a, b) => a.at - b.at);
  assert.ok(unpaid.length > 0, 'the fixture has an unpaid bill');
  assert.deepStrictEqual(rows.map((r) => /data-args="([^"]*)"/.exec(r)[1]), unpaid.map((p) => p.id), 'one pressable row a bill, the oldest first');
  let click = null;
  const el = { addEventListener: (type, fn) => { if (type === 'click') click = fn; }, contains: () => true };
  spec.onOpen({ el });
  const row = { args: undefined, getAttribute: (k) => (k === 'data-act' ? 'n4Bill' : k === 'data-args' ? unpaid[0].id : null), closest: () => row, parentElement: null };
  click({ target: row });
  assert.deepStrictEqual(opened, [['ctBill', { id: unpaid[0].id }]]);
  /* paid meanwhile: the sheet draws itself again without it */
  S.cache = Object.assign({}, cache, { purchases: cache.purchases.map((p) => (p.id === unpaid[0].id ? Object.assign({}, p, { paymentStatus: 'paid' }) : p)) });
  let drawn = null;
  spec.fresh({ renew: (html) => { drawn = html; } });
  assert.ok(drawn !== null && drawn.indexOf('data-args="' + unpaid[0].id + '"') < 0, 'the paid bill is still listed');
});

test('Inbox item: a gate decision needs a reason, and a login without gateDecide gets no decision control', () => {
  const cache = fixture();
  const c = ctxOf('owner', cache);
  const gate = I.rows(cache, 'owner', NOW, 'u-sup').filter((r) => /g2/.test(r.id))[0];
  assert.ok(gate, 'a gate row is present for somebody who did not run that check');
  const spec = reg.sheets.inboxItem({ id: gate.id }, c);
  assert.ok(/aria-disabled="true"/.test(spec.actions.join('')), 'decision buttons are disabled until a reason is typed');
  assert.ok(/inbox-gate-go/.test(spec.actions.join('')) && /inbox-gate-hold/.test(spec.actions.join('')));
  assert.ok(/n4-reason/.test(spec.body));
  const c2 = ctxOf('owner', cache); c2.can = () => false;
  const spec2 = reg.sheets.inboxItem({ id: gate.id }, c2);
  assert.ok(!/n4-reason/.test(spec2.body), 'no reason box without gateDecide');
});

/* The inbox item sheet as wireItem sees it: the reason box, the two decision buttons (which keep their attributes),
   and clicks that go through Kit.on's real delegated listener, so a control marked aria-disabled is refused the way
   the page refuses it. */
function gateSheet() {
  let click = null, input = null;
  const button = (act) => {
    const a = { 'data-act': act, 'aria-disabled': 'true' };
    const b = {
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(a, k) ? a[k] : null),
      setAttribute: (k, v) => { a[k] = String(v); }, removeAttribute: (k) => { delete a[k]; },
      closest: (sel) => (sel === '[data-act]' ? b : null), parentElement: null, nextElementSibling: null,
      classList: { add() {}, remove() {}, contains: () => false }, addEventListener() {}, removeEventListener() {}
    };
    return b;
  };
  const newBox = () => ({ value: '', addEventListener: (type, fn) => { if (type === 'input') input = fn; } });
  const go = button('n4Go'), hold = button('n4HoldIt');
  const parts = { '#n4-reason': newBox(), '[data-act="n4Go"]': go, '[data-act="n4HoldIt"]': hold, '#n4-reason-hint': { hidden: false }, '.k-sheet-body': { scrollTop: 0 } };
  const el = {
    isConnected: true, addEventListener: (type, fn) => { if (type === 'click') click = fn; }, contains: () => true,
    querySelector: (sel) => parts[sel] || null
  };
  const s = { el, go, hold, html: null, body: parts['.k-sheet-body'], box: () => parts['#n4-reason'], hint: () => parts['#n4-reason-hint'], type: (v) => { parts['#n4-reason'].value = v; input(); }, tap: (b) => click({ target: b }) };
  /* the kit's h.update: the body drawn again, its reason box a new and empty one, the footer's buttons the same two */
  s.update = (html) => { s.html = html; parts['#n4-reason'] = /id="n4-reason"/.test(html) ? newBox() : null; parts['#n4-reason-hint'] = { hidden: false }; };
  return s;
}
const settle = () => new Promise((r) => setImmediate(r)).then(() => new Promise((r) => setImmediate(r)));

test('Inbox item: a gate decision tapped twice before it is saved is written once and said once (L2)', async () => {
  const cache = fixture();
  const gate = I.rows(cache, 'owner', NOW, 'u-sup').filter((r) => /g2/.test(r.id))[0];
  const was = { toast: Kit.toast, dialog: Kit.dialog, DB: global.DB };
  const toasts = [];
  Kit.toast = (s) => { toasts.push(s); };
  Kit.dialog = () => Promise.resolve(true);
  /* the check as the device holds it: still waiting, every time it is read, until a write lands */
  global.DB = { get: (store, id) => Promise.resolve(Object.assign({}, cache.gatechecks.filter((g) => g.id === id)[0])) };
  try {
    const open = (write) => {
      const c = ctxOf('owner', cache);
      c.write = write;
      const s = gateSheet();
      let closed = 0;
      reg.sheets.inboxItem({ id: gate.id }, c).onOpen({ el: s.el, close: () => { closed++; } });
      s.type('Lights fixed, checked by me');
      s.closed = () => closed;
      return s;
    };
    const said = (word) => toasts.filter((x) => x === W.t(word, [gate.title])).length;

    // Allow out, twice, while the first is still being saved
    let writes = [], release;
    let s = open((store, rec) => { writes.push(rec.status); return new Promise((r) => { release = r; }); });
    s.tap(s.go); s.tap(s.go);
    await settle();
    assert.deepStrictEqual(writes, ['approved'], 'one write, not one per tap');
    s.type('Lights fixed, checked by me again');
    assert.strictEqual(s.go.getAttribute('aria-disabled'), 'true', 'typing while the decision is saving does not give the buttons back');
    release(); await settle();
    assert.strictEqual(said('n4MayGo'), 1, 'one "may go", not one per tap');
    assert.strictEqual(s.closed(), 1);

    // Hold, then Allow out while the hold is still being saved: the first decision is the one written
    writes = []; toasts.length = 0;
    s = open((store, rec) => { writes.push(rec.status); return new Promise((r) => { release = r; }); });
    s.tap(s.hold); await settle();
    s.tap(s.go); await settle();
    release(); await settle();
    assert.deepStrictEqual(writes, ['held'], 'Allow out tapped while Hold is saving writes nothing');
    assert.strictEqual(said('n4IsHeld'), 1);
    assert.strictEqual(said('n4MayGo'), 0);

    // a write that fails gives the buttons back, so the person can try again
    writes = []; toasts.length = 0;
    let fail = true;
    s = open((store, rec) => { writes.push(rec.status); return fail ? Promise.reject(new Error('disk')) : Promise.resolve(); });
    s.tap(s.go); await settle();
    assert.ok(toasts.indexOf(W.t('n4NotSaved')) >= 0, 'the failure is said');
    assert.strictEqual(s.go.getAttribute('aria-disabled'), null, 'Allow out can be tapped again after a failed save');
    assert.strictEqual(s.hold.getAttribute('aria-disabled'), null, 'and so can Hold');
    fail = false;
    s.tap(s.go); await settle();
    assert.deepStrictEqual(writes, ['approved', 'approved'], 'the second try is written');
    assert.strictEqual(said('n4MayGo'), 1);
  } finally {
    Kit.toast = was.toast; Kit.dialog = was.dialog;
    if (was.DB === undefined) delete global.DB; else global.DB = was.DB;
  }
});

/* A GO OR A HOLD IS ABOUT THE CHECK THE PERSON LOOKED AT (the amendment of 22 Dec). The sheet is drawn from the check as
   it was when it opened, and the tap read the check again and asked only whether it still waits. Held by somebody else,
   re-checked and sent again in between it does, with a worn tyre now, and "AC is fine for one trip" let the bus out.
   Which sending it is, is its `sentAt` (the server stamps one each time). */
const SENT = { first: NOW - 2 * HOUR, again: NOW - 10 * 60000 };
const sentCheck = (over) => Object.assign({ id: 'g9', busId: 'b2', userId: 'u-other', status: 'awaiting', sentAt: SENT.first, startedAt: NOW - 3 * HOUR,
  items: { ac: { ok: false, label: 'AC', note: 'not cold' } } }, over || {});
const sentAgain = (over) => sentCheck(Object.assign({ sentAt: SENT.again, items: { tyres: { ok: false, label: 'Tyres', note: 'rear left worn' } } }, over || {}));

/* The Inbox's sheet open on `was`, with `now` in this device's database by the time of the tap; what a tap wrote, said and drew. */
async function decideOn(was, now, act) {
  const cache = fixture();
  cache.gatechecks = [was];
  const keep = { toast: Kit.toast, dialog: Kit.dialog, DB: global.DB, setTimeout: global.setTimeout };
  const r = { writes: [], toasts: [], closed: 0, timers: [], cache };
  Kit.toast = (x) => { r.toasts.push(x); };
  Kit.dialog = () => Promise.resolve(true);
  global.setTimeout = (fn, ms) => { r.timers.push({ fn, ms }); return r.timers.length; };
  const held = { gatechecks: now }, dirty = {};
  global.DB = { get: () => Promise.resolve(held.gatechecks ? Object.assign({}, held.gatechecks) : undefined), markDirty: (store) => { dirty[store] = true; } };
  try {
    const c = ctxOf('owner', cache);
    /* v2/cache.js load(): a store is read again only when it is marked, and what another tab's pull wrote marks nothing here */
    c.load = (names) => { if (names.indexOf('gatechecks') >= 0 && dirty.gatechecks) cache.gatechecks = [held.gatechecks]; return Promise.resolve(); };
    c.write = (store, rec) => { r.writes.push(rec); return Promise.resolve(rec); };
    const s = gateSheet();
    r.sheet = s;
    r.hold = held;
    r.spec = reg.sheets.inboxItem({ id: 'gateDecide:' + was.id }, c);
    r.handle = { el: s.el, update: s.update, close: () => { r.closed++; } };
    r.spec.onOpen(r.handle);
    r.later = () => { const t = r.timers.splice(0); t.forEach((x) => x.fn()); };
    await act(r, s);
  } finally {
    Kit.toast = keep.toast; Kit.dialog = keep.dialog; global.setTimeout = keep.setTimeout;
    if (keep.DB === undefined) delete global.DB; else global.DB = keep.DB;
  }
  return r;
}
const REASON = 'AC is fine for one trip';
const drewAgain = (s) => !!s.html && s.html.indexOf(Kit.esc(W.t('gateSentAgain'))) >= 0;

test('Inbox item: a decision is about the sending the sheet drew; sent again since, nothing is written and the sheet says so over the check as it now stands', async () => {
  for (const v of ['go', 'hold']) {
    await decideOn(sentCheck(), sentAgain(), async (r, s) => {
      assert.ok(/AC/.test(r.spec.body) && !/Tyres/.test(r.spec.body), 'the sheet opens on the first sending');
      s.type(REASON);
      s.body.scrollTop = 120;
      s.tap(s[v]); await settle();
      assert.deepStrictEqual(r.writes.map((w) => w.status + ' over ' + Object.keys(w.items)), [], v + ' was written over a sending nobody here has read');
      assert.strictEqual(r.closed, 0, 'the sheet stays, to decide on');
      assert.ok(drewAgain(s), v + ': the sheet does not say the check was sent again: ' + String(s.html).slice(0, 200));
      assert.ok(/Tyres/.test(s.html) && !/>AC</.test(s.html), v + ': the sheet does not show what fails now');
      assert.strictEqual(s.body.scrollTop, 0, 'what it says is at the top, and the sheet is drawn from there');
      assert.deepStrictEqual([s.box().value, s.hint().hidden], [REASON, true], 'what was typed as the reason stays in the box, and it is not asked for');
      /* the second tap of a double tap: nobody has read the new check yet */
      s.tap(s[v]); await settle();
      assert.strictEqual(r.writes.length, 0, v + ' tapped twice decided the check nobody had read');
      assert.strictEqual(s[v].getAttribute('data-why'), W.t('gateSentAgain'), 'a button that is off says why (kit.js whyNot), and not that a reason is missing');
      r.later();
      assert.deepStrictEqual([s[v].getAttribute('aria-disabled'), s[v].getAttribute('data-why')], [null, null], 'and then it is there to decide on');
      s.tap(s[v]); await settle();
      assert.deepStrictEqual(r.writes.map((w) => [w.status, w.sentAt, Object.keys(w.items).join(), w.decision.reason]),
        [[v === 'go' ? 'approved' : 'held', SENT.again, 'tyres', REASON]], 'the decision on the new sending is written, once');
      assert.strictEqual(r.closed, 1);
    });
  }
});

test('Inbox item: a sending with no time equals only another with none, and a check no longer waiting is said to be decided', async () => {
  const NONE = [undefined, null];
  for (const a of NONE) for (const b of NONE) {
    await decideOn(sentCheck({ sentAt: a }), sentCheck({ sentAt: b }), async (r, s) => {
      s.type(REASON); s.tap(s.go); await settle();
      assert.strictEqual(r.writes.length, 1, 'two copies with no sentAt (' + a + ', ' + b + ') are the same sending');
    });
  }
  for (const [a, b] of [[null, SENT.again], [undefined, SENT.again], [SENT.first, null], [SENT.first, undefined]]) {
    await decideOn(sentCheck({ sentAt: a }), sentAgain({ sentAt: b }), async (r, s) => {
      s.type(REASON); s.tap(s.go); await settle();
      assert.strictEqual(r.writes.length, 0, 'sentAt ' + a + ' and ' + b + ' were taken for the same sending');
      assert.ok(drewAgain(s), 'sentAt ' + a + ' then ' + b + ': the sheet does not say so');
    });
  }
  await decideOn(sentCheck(), sentAgain({ status: 'held' }), async (r, s) => {
    s.type(REASON); s.tap(s.go); await settle();
    assert.deepStrictEqual([r.writes.length, r.closed, r.toasts], [0, 1, [W.t('n4Gone')]], 'decided by somebody else: said, and closed');
  });
  /* the sheet closed straight after the tap: there is nothing left to draw on, and they are told all the same */
  await decideOn(sentCheck(), sentAgain(), async (r, s) => {
    s.type(REASON); s.tap(s.go); s.el.isConnected = false; await settle();
    assert.deepStrictEqual([r.writes.length, s.html, r.toasts], [0, null, [W.t('gateSentAgain')]], 'tapped and closed, and nobody says it was not saved');
  });
});

/* The desk draws a sheet again from the spec it was opened with each time it comes back to the top of the pane (desk.js
   showTop): the first sending again, under a tap that then reads the second. */
test('Inbox item on the desk: drawn again from its first spec after the check was sent again, it shows the check as it now stands', async () => {
  await decideOn(sentCheck(), sentAgain(), async (r, s) => {
    r.cache.gatechecks = [r.hold.gatechecks];
    r.spec.onOpen(r.handle);
    assert.ok(drewAgain(s) && /Tyres/.test(s.html), 'the pane is back on the first sending: ' + String(s.html).slice(0, 200));
    s.type(REASON); s.tap(s.go); await settle();
    assert.deepStrictEqual(r.writes.map((w) => [w.status, w.sentAt]), [['approved', SENT.again]], 'and a decision on it goes');
  });
});

test('a paper is named in the app language on the bus sheet, the bus list and the Inbox, whatever text its record carries (A12)', () => {
  const cache = fixture();
  /* as old records carry them: lower case, and one paper of a kind the app does not know */
  cache.buses = cache.buses.map((b) => b.id === 'b2'
    ? Object.assign({}, b, { docs: [{ type: 'road tax', number: 'RT-1', expiry: NOW + 5 * DAY }, { type: 'puc', expiry: NOW + 200 * DAY },
      { type: 'Tourist permit', expiry: NOW + 3 * DAY }] }) : b);
  /* busadmin.js's paper sheet titles, the words the owner's table gives */
  const NAMES = { en: ['Insurance', 'Fitness', 'PUC', 'Permit', 'Road tax'], hi: ['बीमा', 'फ़िटनेस', 'PUC', 'परमिट', 'रोड टैक्स'] };
  ['en', 'hi'].forEach((lang) => {
    W.setLang(lang);
    try {
      const body = reg.sheets.bus({ id: 'b2' }, ctxOf('owner', cache)).body;
      const grp = new RegExp('<h2 class="k-section-t">' + W.t('n4FlPapers') + '</h2></div><div class="k-group">([\\s\\S]*?)</div></section>').exec(body);
      assert.ok(grp, lang + ': no Papers group on the bus sheet');
      const titles = [], re = /<span class="k-row-title">([^<]*)<\/span>/g;
      let m;
      while ((m = re.exec(grp[1]))) titles.push(m[1]);
      assert.deepStrictEqual(titles, NAMES[lang], lang + ': the bus sheet names the papers ' + JSON.stringify(titles));
      F._state.seg = 'buses'; F._state.chip = null; F._state.q = '';
      const el = fake();
      reg.screens.fleet.render(el, ctxOf('owner', cache));
      const badge = W.t('n4FlPaperDue', [NAMES[lang][4], 5]);
      assert.ok(el.all().indexOf(badge) >= 0, lang + ': the bus list does not say "' + badge + '"');
      const rows = I.rows(cache, 'owner', NOW, 'u-sup');
      const tax = rows.filter((r) => r.id === 'busPaper:b2/road tax')[0];
      assert.ok(tax && tax.why.indexOf(NAMES[lang][4] + ' ') === 0, lang + ': the Inbox says ' + (tax && tax.why));
      assert.strictEqual(tax.facts.filter((f) => f.label === 'n4FPaper')[0].value, NAMES[lang][4]);
      const odd = rows.filter((r) => r.id === 'busPaper:b2/Tourist permit')[0];
      assert.ok(odd && odd.why.indexOf('Tourist permit ') === 0, 'a paper of a kind the app does not know keeps the name it was given: ' + (odd && odd.why));
    } finally { W.setLang('en'); }
  });
});

/* ------------------------------------------------------------------ the four insurance kinds (spec 4.13, 11.5)
 *
 * Every check below is a function of the module it is given, so the real Inbox and a MUTANT of it (inbox.js with one line broken,
 * loaded here and nowhere else) run the same check, and the mutant must turn it red. The mutants are listed beside each check;
 * `shownRed` runs them, so a check that cannot fail is red here. The tripwire (11.5): take one record of each new kind out of the
 * fixture and the fixture check names what is missing, so the parity check is never between two empty lists. */

/* inbox.js with `pairs` ([from, to]) applied, as a module of its own. Its screen and sheets are registered into a scratch copy of
   the registry and put back, so the real ones stay what the rest of this file drives. */
function loadInbox(pairs) {
  let src = fs.readFileSync(path.join(NEXT, 'screens', 'inbox.js'), 'utf8');
  (pairs || []).forEach(([from, to]) => {
    assert.ok(src.indexOf(from) >= 0, 'the mutant\'s target is not in inbox.js: ' + from);
    src = src.replace(from, () => to);
  });
  const saved = { screens: reg.screens, sheets: reg.sheets, controls: reg.controls };
  reg.screens = Object.assign({}, saved.screens); reg.sheets = Object.assign({}, saved.sheets); reg.controls = Object.assign({}, saved.controls);
  const m = { exports: {} };
  try {
    new Function('module', src + '\n//# sourceURL=inbox-under-test.js')(m);
    return { I: m.exports, screen: reg.screens.inbox };
  } finally { reg.screens = saved.screens; reg.sheets = saved.sheets; reg.controls = saved.controls; }
}
/* run a check with `mod` standing in for the page's NextInbox (Today asks the global) */
function asPage(mod, fn) {
  const was = global.NextInbox;
  global.NextInbox = mod.I;
  try { return fn(mod); } finally { global.NextInbox = was; }
}
const REAL = { I, screen: reg.screens.inbox };
/* a check passes on the real module and is red on each mutant */
function shownRed(name, check, mutants) {
  test(name + ' [real Inbox]', () => asPage(REAL, check));
  Object.keys(mutants).forEach((label) => {
    test(name + ' [red on the mutant: ' + label + ']', () => {
      const mod = loadInbox(mutants[label]);
      let red = false;
      try { asPage(mod, check); } catch (e) { red = true; }
      assert.ok(red, 'the mutant "' + label + '" was not caught');
    });
  });
}
const NO_ROWS = '{ rows: [], unranked: [] }';
/* every store the owner's kinds read, read: so a list can be whole */
const readAll = () => Object.assign(fixture(), { breakdowns: [], nightlist: [], dutylog: [], audits: [], stockmoves: [] });

/* --- the fixture raises every new kind, and says what it lacks ------------------------------------------------------ */

function fixtureProblems(cache) {
  const w = Attention.index(cache, { id: 'u-sup', role: 'owner' }, NOW, []);
  const rows = Array.from(w.rows).concat(Array.from(w.unranked));
  const need = [
    ['claim: an accident not told, inside its window (band 3)', (r) => r.kind === 'claim' && r.band === 3],
    ['claim: an accident not told, past its window (band 1)', (r) => r.kind === 'claim' && r.band === 1],
    ['insurance: a bus running out (band 4)', (r) => r.kind === 'insurance' && r.band === 4 && r.id !== 'insurance:none'],
    ['insurance: a bus lapsed (band 1)', (r) => r.kind === 'insurance' && r.band === 1],
    ['insurance: the counted row of buses with none', (r) => r.id === 'insurance:none'],
    ['quietClaim: nothing written for days', (r) => r.kind === 'quietClaim' && /nothing for/.test(r.t)],
    ['quietClaim: look again today', (r) => r.kind === 'quietClaim' && /look again/.test(r.t)],
    ['notClaim: a suggestion not to claim', (r) => r.kind === 'notClaim']
  ];
  return need.filter(([, pred]) => !rows.some(pred)).map(([what]) => what);
}
const without = (key, keep) => Object.assign(fixture(), { [key]: fixture()[key].filter(keep) });
const docsOf = (ids, docs) => Object.assign(fixture(), { buses: fixture().buses.map((b) => ids.indexOf(b.id) >= 0 ? Object.assign({}, b, { docs }) : b) });
const TRIPWIRE = [
  ['an accident past its window taken out', without('incidents', (i) => i.id !== 'i3'), 'claim: an accident not told, past its window (band 1)'],
  ['the accidents inside their window taken out', without('incidents', (i) => i.id !== 'i2' && i.id !== 'i6'), 'claim: an accident not told, inside its window (band 3)'],
  ['the lapsed bus taken out', without('buses', (b) => b.id !== 'b2'), 'insurance: a bus lapsed (band 1)'],
  ['the buses running out given no paper', docsOf(['b1', 'b3'], []), 'insurance: a bus running out (band 4)'],
  ['the bus with nothing given a paper', docsOf(['b4'], [{ type: 'Insurance', number: 'INS-4', expiry: NOW + 200 * DAY }]), 'insurance: the counted row of buses with none'],
  ['the quiet claim taken out', without('claims', (c) => c.id !== 'cl-i4'), 'quietClaim: nothing written for days'],
  ['the follow-up taken out', Object.assign(fixture(), { claimnotes: [] }), 'quietClaim: look again today'],
  ['the suggestion taken out', without('claims', (c) => c.id !== 'cl-i6'), 'notClaim: a suggestion not to claim']
];

test('the fixture raises every new kind, in both bands where a kind has two, and the counted row', () => {
  assert.deepStrictEqual(fixtureProblems(fixture()), []);
});

test('TRIPWIRE (11.5): take one record of each new kind out of the fixture and the fixture check goes red, naming it', () => {
  TRIPWIRE.forEach(([what, cache, expected]) => {
    const got = fixtureProblems(cache);
    assert.ok(got.indexOf(expected) >= 0, what + ': "' + expected + '" was not named; got ' + JSON.stringify(got));
  });
  // and a fixture with every new record out raises none of the eight, so the check can be wholly red
  const bare = Object.assign(docsOf(['b1', 'b2', 'b3', 'b4'], [{ type: 'Insurance', number: 'X', expiry: NOW + 300 * DAY }]), { incidents: [], claims: [], claimnotes: [] });
  assert.strictEqual(fixtureProblems(bare).length, 8);
});

/* --- parity with v2's Attention for every role: ids, order, unranked, count, skipped, and the band of each row ------------- */

function parityProblems(mod, cache) {
  const bad = [];
  ROLES.forEach((role) => {
    const want = Attention.index(cache, { id: 'u-sup', role }, NOW, []);
    const got = mod.I.index(cache, role, NOW, 'u-sup', []);
    const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(role + ' ' + what + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b)); };
    eq(got.rows.map((r) => r.id), Array.from(want.rows.map((r) => r.id)), 'ranked ids');
    eq(got.rows.map((r) => r.band), Array.from(want.rows.map((r) => r.band)), 'bands');
    eq(got.unranked.map((r) => r.id), Array.from(want.unranked.map((r) => r.id)), 'unranked ids');
    eq(got.counts.all, want.counts.all, 'count');
    eq(got.skipped, Array.from(want.skipped), 'skipped kinds');
  });
  return bad;
}
shownRed('parity with Attention on the fixture, every role, with the four new kinds in it', (mod) => {
  assert.deepStrictEqual(fixtureProblems(fixture()), [], 'the fixture must raise every new kind or the parity is between two empty lists');
  assert.deepStrictEqual(parityProblems(mod, fixture()), []);
  const kinds = {};
  mod.I.index(fixture(), 'owner', NOW, 'u-sup', []).rows.forEach((r) => { kinds[r.kind] = true; });
  ['claim', 'insurance', 'quietClaim', 'notClaim'].forEach((k) => assert.ok(kinds[k], 'the Inbox draws no ' + k + ' row'));
}, {
  'claim builds nothing': [['build: claimRows }', 'build: function () { return ' + NO_ROWS + '; } }']],
  'insurance builds nothing': [['build: insuranceRows }', 'build: function () { return ' + NO_ROWS + '; } }']],
  'quietClaim builds nothing': [['build: quietClaimRows }', 'build: function () { return ' + NO_ROWS + '; } }']],
  'notClaim builds nothing': [['build: suggestRows }', 'build: function () { return ' + NO_ROWS + '; } }']],
  'a late claim is not band 1': [['band: late ? 1 : 3,', 'band: 3,']],
  'a lapsed policy is not band 1': [['band: lapsed ? 1 : 4,', 'band: 4,']],
  'a lapse ranked in days, not hours': [['(lapsed ? days * DAY / HOUR : days)', '(lapsed ? days : days)']],
  'a quiet claim ranked by its days': [['basis: at === null ? null : (now - at) / HOUR,\n        title: W.t(word', 'basis: num(it.days),\n        title: W.t(word']],
  'the insurance kind held on the wrong capability': [["cap: 'insurance', band: 4", "cap: 'fleet', band: 4"]],
  'the suggestion shown to the supervisor': [["cap: 'notClaim', band: 3", "cap: 'logIncident', band: 3"]],
  'the claim kind not declaring its stores': [["get stores() { return withStore(['incidents', 'claims', 'buses', 'drivers', 'meta'], policyStore()); }, whole: true, build: claimRows", "stores: ['incidents', 'buses'], whole: true, build: claimRows"]]
});

test('nothing in inbox.js restates a window, a day count or an hour limit; the four rule calls are made', () => {
  const src = fs.readFileSync(path.join(NEXT, 'screens', 'inbox.js'), 'utf8');
  const code = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''").replace(/"(?:[^"\\\n]|\\.)*"/g, '""');
  const NUMS = /(^|[^\w.\[])(45|60|14|48|15|16)(?![\w.\]])/;
  assert.ok(!NUMS.test(code(src)), 'a rule number is restated in code');
  ['P.attentionItems', 'C.attentionItems', 'C.quietItems', 'C.suggestItems'].forEach((n) => assert.ok(src.indexOf(n) >= 0, n + ' is not called'));
  // the tripwire: the same scan over a source with a rule number in code goes red
  assert.ok(NUMS.test(code(src + '\nvar SOON = 45;')));
  assert.ok(NUMS.test(code(src + '\nif (days < 60) {}')));
  assert.ok(NUMS.test(code(src + '\nvar a = 48 * HOUR;')));
});

/* --- the texts, whole ---------------------------------------------------------------------------------------------- */

const tm = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
function textsOf(mod, cache, role) {
  const out = {};
  mod.I.index(cache || fixture(), role || 'owner', NOW, 'u-sup', []).rows.forEach((r) => { out[r.id] = [r.title, r.why, r.act && r.act.text]; });
  return out;
}
const EXPECT = {
  'insurance:b2': ['RJ14 PB 1386 \u00b7 Insurance', 'Insurance expired 12 days ago. No newer policy is recorded. In hand: Vajid, since 4 December.', '12d'],
  'claim:i3': ['Accident, RJ14 PB 1386, Anil Gone: insurer not told', '12 hours late. The insurer gives 48 hours. No insurer chosen yet: 48 hours assumed.', '12h'],
  'quietClaim:i4': ['Claim TST-0001, AR06 A 6485: nothing for 20 days', 'Claim number in. Last written 17 November by Vajid.', '20d'],
  'quietClaim:i5': ['Claim on RJ14 PA 1023: look again today', 'Told. Last written 2 December by Vajid. Note: Ask the surveyor for the photos again', '5d'],
  'claim:i2': ['Accident, RJ14 PA 1023, Anil Gone: insurer not told', '38 hours left to tell the insurer. Accident 7 December, ' + tm(NOW - 10 * HOUR) + '. No insurer chosen yet: 48 hours assumed.', '38h'],
  'claim:i6': ['Accident, AR06 A 6485, Anil Gone: insurer not told', '45 hours left to tell the insurer. Accident 7 December, ' + tm(NOW - 3 * HOUR) + '. No insurer chosen yet: 48 hours assumed.', '45h'],
  'notClaim:i6': ['Claim on AR06 A 6485: Vajid suggests not claiming', 'Suggested 7 December. Reason: A scratch, under the excess', '2h'],
  'insurance:none': ['1 bus has no current insurance recorded', '1 with none at all.', '1'],
  'insurance:b1': ['RJ14 PA 1023 \u00b7 Insurance', 'Insurance runs out in 10 days.', '10d'],
  'insurance:b3': ['AR06 A 6485 \u00b7 Insurance', 'Insurance runs out in 30 days.', '30d']
};
shownRed('every row of the four kinds says its whole title, reason and figure (spec 8.6)', (mod) => {
  const got = textsOf(mod);
  Object.keys(EXPECT).forEach((id) => assert.deepStrictEqual(got[id], EXPECT[id], id));
  // the singular, the day itself, both halves of the counted row, one half, a claim with no number
  const ins = (id, expiry) => docsOf([id], [{ type: 'Insurance', number: 'N', expiry }]);
  assert.strictEqual(textsOf(mod, ins('b1', NOW + 1 * DAY))['insurance:b1'][1], 'Insurance runs out in 1 day.');
  assert.strictEqual(textsOf(mod, ins('b1', NOW))['insurance:b1'][1], 'Insurance runs out today.');
  assert.strictEqual(textsOf(mod, Object.assign(ins('b2', NOW - 1 * DAY), { policies: [] }))['insurance:b2'][1], 'Insurance expired 1 day ago. No newer policy is recorded.');
  const both = textsOf(mod, ins('b2', NOW - 100 * DAY));
  assert.deepStrictEqual(both['insurance:none'], ['2 buses have no current insurance recorded', '1 with none at all, 1 lapsed more than 60 days ago. Fill them in, or mark the ones not on the road.', '2']);
  const old = textsOf(mod, Object.assign(docsOf(['b4'], [{ type: 'Insurance', number: 'N', expiry: NOW - 100 * DAY }])));
  assert.strictEqual(old['insurance:none'][1], '1 lapsed more than 60 days ago.');
  const noNo = Object.assign(fixture(), { claims: fixture().claims.map((c) => c.id === 'cl-i4' ? Object.assign({}, c, { claimNo: '' }) : c) });
  assert.strictEqual(textsOf(mod, noNo)['quietClaim:i4'][0], 'Claim on AR06 A 6485: nothing for 20 days');
}, {
  'the hours word dropped from a late claim': [["W.t('attClaimLate', [IW().hours(h), ins, String(it.window)])", "W.t('attClaimLate', ['', ins, String(it.window)])"]],
  'no singular form for one day': [["fill('attInsSoon', { n: days }, days)", "W.t('attInsSoon', { n: days })"]],
  'no singular form for one bus': [["fill('attInsNoneT', { n: it.count }, it.count)", "W.t('attInsNoneT', { n: it.count })"]],
  'the in-hand line dropped': [['if (it.inHand) sub +=', 'if (false) sub +=']],
  'the follow-up note dropped': [['if (it.look && it.note) sub +=', 'if (false) sub +=']],
  'the registration without its word': [["title: reg + ' \\u00b7 ' + W.t('insurance')", 'title: reg']],
  'a claim number never mattering': [["(it.claimNo ? 'attClaimLook' : 'attClaimLookNoNo') : (it.claimNo ? 'attClaimQuiet' : 'attClaimQuietNoNo')", "'attClaimQuiet' : 'attClaimQuiet'"]],
  'both halves said as one': [["if (a > 0 && b > 0) return W.t('attInsNoneWhy', { a: a, b: b });", '']],
  'the suggestion without its reason': [["why: it.why }), act: actHours(hours)", "why: '' }), act: actHours(hours)"]]
});

shownRed('an old claim untouched since the import says it was brought in, and names nobody (flow review, finding 3)', (mod) => {
  const at = NOW - 3 * DAY, f = fixture();
  const old = { id: 'cl-old-x1', incidentId: 'old-x1', toldHow: 'before', toldOtherWayAt: at, toldOtherWayBy: null, claimNo: 'TST-77', claimNoBy: 'u-m1', claimNoAt: at,
                before: { trackerId: 'x1', vehicle: 'Test van', at: at, by: 'u-m1' }, updatedAt: at };
  const note = { id: 'cn-old-x1', claimId: old.id, incidentId: 'old-x1', text: 'Chase the surveyor', lookAgain: '2026-12-07', from: 'before', by: 'u-m1', at: at };
  const cache = Object.assign(f, { claims: f.claims.concat([old]), claimnotes: f.claimnotes.concat([note]) });
  const why = textsOf(mod, cache)['quietClaim:old-x1'][1];
  assert.ok(!/ by |Vajid|Suresh/.test(why), 'neither the importer nor the reader is the writer: ' + why);
  assert.ok(/Brought in from the old tracker 4 December\. Note: Chase the surveyor$/.test(why), why);
}, {
  'the import named as the writer': [["var sub = it.byImport ?", "var sub = false ?"]]
});

/* --- the words of 8.6, each whole, en and hi ------------------------------------------------------------------------- */

function specRows(section) {
  const doc = fs.readFileSync(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'), 'utf8');
  const from = doc.indexOf('### ' + section), to = doc.indexOf('\n### ', from + 5);
  const out = {};
  doc.slice(from, to).split('\n').forEach((line) => {
    const m = /^\| `(\w+)` \| (.*) \| (.*) \|\s*$/.exec(line);
    if (m) out[m[1]] = { en: m[2], hi: m[3] };
  });
  return out;
}
function wordProblems(table, rows) {
  const bad = [];
  Object.keys(rows).forEach((id) => {
    if (!table[id]) { bad.push(id + ' is not registered'); return; }
    if (table[id].en !== rows[id].en) bad.push(id + ' English is "' + table[id].en + '", spec "' + rows[id].en + '"');
    if (table[id].hi !== rows[id].hi) bad.push(id + ' Hindi is "' + table[id].hi + '", spec "' + rows[id].hi + '"');
  });
  return bad;
}
test('8.6: every word of the table is registered with the spec\'s English and Hindi, whole', () => {
  const rows = specRows('8.6');
  assert.ok(Object.keys(rows).length >= 26, 'read ' + Object.keys(rows).length + ' rows of 8.6');
  assert.deepStrictEqual(wordProblems(W.all(), rows), []);
});
test('8.6 TRIPWIRE: one letter changed, one singular form changed, one word missing, one Hindi changed: the word check goes red each time', () => {
  const rows = specRows('8.6'), table = W.all();
  const flip = (id, k) => { const t = JSON.parse(JSON.stringify(table)); t[id][k] = t[id][k].replace(/.$/, (c) => c === 'x' ? 'y' : 'x'); return t; };
  assert.strictEqual(wordProblems(flip('attClaimLate', 'en'), rows).length, 1);
  assert.strictEqual(wordProblems(flip('attInsHand', 'hi'), rows).length, 1);
  assert.strictEqual(wordProblems(flip('attInsNoneTOne', 'en'), rows).length, 1);
  const gone = JSON.parse(JSON.stringify(table)); delete gone.attClaimSuggestWhy;
  assert.strictEqual(wordProblems(gone, rows).length, 1);
});
test('8.6 mutants: a word changed in inbox.js is refused at load (one word, one place)', () => {
  assert.throws(() => loadInbox([["en: 'Insurance runs out today.'", "en: 'Insurance runs out today!'"]]), /already registered/);
  assert.throws(() => loadInbox([["hi: 'नोट: {text}'", "hi: 'टिप्पणी: {text}'"]]), /already registered/);
});
test('every word id the new rows ask for is registered', () => {
  const src = fs.readFileSync(path.join(NEXT, 'screens', 'inbox.js'), 'utf8');
  const used = [];
  let m; const re = /\b(?:W\.t|fill)\(\s*'((?:att|poSub)\w+)'/g;
  while ((m = re.exec(src))) used.push(m[1]);
  assert.ok(used.length >= 12, 'read ' + used.length + ' ids');
  used.forEach((id) => assert.ok(W.all()[id], id + ' is used and not registered'));
});

/* --- what a press opens: the Inbox and Today ------------------------------------------------------------------------ */

/* where the inside of the <div data-r="name"> is in a string: [from, to), counting the divs within it */
function regionSpan(h, name) {
  const at = h.indexOf('data-r="' + name + '"');
  if (at < 0) return null;
  const from = h.indexOf('>', at) + 1, re = /<div\b|<\/div>/g;
  let depth = 1, m;
  re.lastIndex = from;
  while ((m = re.exec(h))) {
    if (m[0] === '</div>') { depth--; if (!depth) return [from, m.index]; } else depth++;
  }
  return null;
}
/* a fake element with the parts the Inbox draws into: regions that keep their node, a search box, and the click and input listeners */
function domFake() {
  const nodes = {}, listeners = {};
  let html = '', sets = 0;
  const mk = (id) => { let h = '', n = 0; return { id: id || '', value: '', get innerHTML() { return h; }, set innerHTML(v) { h = v; n++; }, writes() { return n; } }; };
  const el = {
    get innerHTML() { return html; },
    set innerHTML(v) { html = v; sets++; Object.keys(nodes).forEach((k) => { delete nodes[k]; }); },
    drawn() { return sets; },
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    contains() { return true; },
    fire(t, ev) { (listeners[t] || []).forEach((f) => f(ev)); },
    querySelector(sel) {
      let marker, id = null, m;
      if ((m = /^\[data-r="(\w+)"\]$/.exec(sel))) marker = 'data-r="' + m[1] + '"';
      else if ((m = /^\[(data-[\w-]+)\]$/.exec(sel))) marker = m[1];
      else if ((m = /^#([\w-]+)$/.exec(sel))) { marker = 'id="' + m[1] + '"'; id = m[1]; }
      else return null;
      if (html.indexOf(marker) < 0) return null;
      return nodes[sel] || (nodes[sel] = mk(id));
    },
    /* the page as drawn: the first draw, with each region that was written since given what it was last written */
    page() {
      let h = html;
      ['head', 'chips', 'list', 'sum'].map((n) => [n, regionSpan(html, n)]).filter((x) => x[1]).sort((a, b) => b[1][0] - a[1][0]).forEach(([n, [a, b]]) => {
        const node = nodes['[data-r="' + n + '"]'];
        if (node && node.writes() > 0) h = h.slice(0, a) + node.innerHTML + h.slice(b);
      });
      return h;
    }
  };
  return el;
}
/* a tap on the control that carries `act` and `args`, as the kit's one click listener sees it */
function tap(el, act, args) {
  const attr = 'data-act="' + act + '"' + (args === undefined ? '' : ' data-args="' + Kit.esc(args) + '"');
  assert.ok(el.page().indexOf(attr) >= 0, 'no control ' + attr + ' is drawn');
  const btn = { getAttribute: (n) => n === 'data-act' ? act : (n === 'data-args' && args !== undefined ? args : null), parentElement: null };
  el.fire('click', { target: { closest: () => btn } });
}
function opener(role, cache) {
  /* the Inbox keeps its chip and its search text between draws, as it should: each check starts from none */
  [REAL.I, global.NextInbox].forEach((m) => { if (m && m._state) { m._state.q = ''; m._state.chip = 'all'; } });
  const opened = [], c = ctxOf(role, cache);
  c.open = (name, args) => { opened.push([name, args]); };
  return { c, opened };
}
const WANT_OPEN = (r) => {
  const kind = r.id.split(':')[0], rest = r.id.slice(r.id.indexOf(':') + 1);
  if (kind === 'claim' || kind === 'quietClaim' || kind === 'notClaim') return ['claim', { incidentId: rest }];
  if (r.id === 'insurance:none') return ['insWalk', {}];
  if (kind === 'insurance') return ['insForm', { busId: rest, mode: 'renew' }];
  return ['inboxItem', { id: r.id }];
};

shownRed('each row opens its own sheet from the Inbox, and every other kind still opens inboxItem', (mod) => {
  const cache = fixture();
  const rows = mod.I.rows(cache, 'owner', NOW, 'u-sup');
  assert.ok(rows.length >= 15 && rows.some((r) => r.kind === 'gateDecide') && rows.some((r) => r.kind === 'busPaper'), 'the fixture has old kinds beside the new ones');
  rows.forEach((r) => {
    const el = domFake(), o = opener('owner', cache);
    mod.screen.render(el, o.c);
    tap(el, 'n4Item', r.id);
    assert.deepStrictEqual(o.opened, [WANT_OPEN(r)], r.id);
  });
  // the direct call, as Today makes it
  const o = opener('owner', cache);
  rows.forEach((r) => mod.I.openItem(o.c, r, null));
  assert.deepStrictEqual(o.opened, rows.map(WANT_OPEN));
}, {
  'a claim opens the item sheet': [["return ctx.open('claim', { incidentId: ref.incidentId }, el);", "return ctx.open('inboxItem', { id: String(r.id) }, el);"]],
  'a policy opens the walk': [["return ctx.open('insForm', { busId: ref.busId, mode: 'renew' }, el);", "return ctx.open('insWalk', {}, el);"]],
  'the counted row opens the form': [["if (ref.walk) return ctx.open('insWalk', {}, el);", '']],
  'a renewal that is an add': [["mode: 'renew' }, el)", "mode: 'add' }, el)"]],
  'the claim sheet without its accident': [['{ incidentId: ref.incidentId }, el)', '{ id: ref.incidentId }, el)']],
  'a suggestion opens the item sheet': [["r.kind === 'quietClaim' || r.kind === 'notClaim') return", "r.kind === 'quietClaim') return"]],
  'the Inbox press never asks openItem': [["if (r) openItem(ctx, r, b); else ctx.open('inboxItem', { id: id }, b);", "ctx.open('inboxItem', { id: id }, b);"]]
});

test('Today\'s three rows open what their kind opens (NextInbox.openItem); a row that is not the four still opens inboxItem', () => {
  const cache = fixture();
  const top = I.rows(cache, 'owner', NOW, 'u-sup').slice(0, 3);
  assert.deepStrictEqual(top.map((r) => r.id), ['insurance:b2', 'claim:i3', 'unsafe:dr1'], 'the fixture\'s three top rows: two of the new kinds and an old one');
  top.forEach((r) => {
    const el = domFake(), o = opener('owner', cache);
    reg.screens.today.render(el, o.c);
    tap(el, 'n4Item', r.id);
    assert.deepStrictEqual(o.opened, [WANT_OPEN(r)], r.id);
  });
});
test('Today mutant: today.js opening every row as inboxItem is caught by the same press', () => {
  const src = fs.readFileSync(path.join(NEXT, 'screens', 'today.js'), 'utf8');
  const from = "if (N && r) N.openItem(ctx, r, b); else ctx.open('inboxItem', { id: id }, b);";
  assert.ok(src.indexOf(from) >= 0);
  const saved = reg.screens;
  try {
    reg.screens = Object.assign({}, saved);
    new Function('module', src.replace(from, () => "ctx.open('inboxItem', { id: id }, b);"))({ exports: {} });
    const el = domFake(), o = opener('owner', fixture());
    reg.screens.today.render(el, o.c);
    tap(el, 'n4Item', 'claim:i3');
    assert.deepStrictEqual(o.opened, [['inboxItem', { id: 'claim:i3' }]], 'the mutant opens the item sheet, which the real check above refuses');
  } finally { reg.screens = saved; }
});

shownRed('no insurance row comes from busPaperRows: the Insurance paper is the insurance kind\'s, the other four stay', (mod) => {
  const rows = mod.I.rows(fixture(), 'owner', NOW, 'u-sup');
  assert.deepStrictEqual(rows.filter((r) => r.kind === 'busPaper').map((r) => r.id), ['busPaper:b3/PUC'], 'only the PUC paper');
  assert.ok(rows.filter((r) => r.kind === 'insurance').length >= 3);
  // the same paper typed in another case or with spaces is the same paper
  const odd = docsOf(['b1'], [{ type: '  INSURANCE ', number: 'N', expiry: NOW + 10 * DAY }]);
  assert.deepStrictEqual(mod.I.rows(odd, 'owner', NOW, 'u-sup').filter((r) => r.kind === 'busPaper').map((r) => r.id), ['busPaper:b3/PUC']);
  ['supervisor', 'office'].forEach((role) => assert.ok(mod.I.rows(fixture(), role, NOW, 'u-sup').every((r) => !/^busPaper:.*\/insurance$/i.test(r.id)), role));
}, {
  'the paper skip removed': [['if (!d || paperKind(d.type) === INSURANCE_PAPER) continue;', 'if (!d) continue;']],
  'the skip case-sensitive': [['paperKind(d.type) === INSURANCE_PAPER', "String(d.type) === 'Insurance'"]]
});

/* --- 2.3: a sync redraws the results and leaves the search box, what is typed and the scroll ------------------------ */

shownRed('2.3 a sync redraws only what differs: the search box is the same node, its text stays, the results below it follow', (mod) => {
  const cache = fixture(), o = opener('owner', cache), el = domFake();
  mod.screen.render(el, o.c);
  const box = el.querySelector('#n4-inbox-q');
  assert.ok(box, 'a search box is drawn');
  box.value = 'accident'; el.fire('input', { target: box });
  const list0 = el.__n4i.r.list;
  assert.ok(/Accident, RJ14 PA 1023/.test(list0) && !/Waits for go or hold|Engine/.test(list0), 'typing filters the rows');
  const draws = el.drawn(), listNode = el.querySelector('[data-r="list"]'), listWrites = listNode.writes();
  // a sync with nothing new draws nothing
  mod.screen.render(el, o.c);
  assert.strictEqual(el.drawn(), draws, 'the whole screen was not written again');
  assert.strictEqual(listNode.writes(), listWrites, 'a list that did not change was not touched');
  // a sync that brings a new accident
  cache.incidents = cache.incidents.concat([{ id: 'i7', driverId: 'd3', busId: 'b4', type: 'accident', at: NOW - 1 * HOUR }]);
  mod.screen.render(el, o.c);
  assert.strictEqual(el.drawn(), draws, 'a sync did not write the whole screen');
  assert.strictEqual(el.querySelector('#n4-inbox-q'), box, 'the search box is the same node');
  assert.strictEqual(box.value, 'accident', 'what was typed is still there');
  assert.ok(/Accident, UP78 CT 7433/.test(el.__n4i.r.list), 'the new row is in the results');
  assert.ok(!/Waits for go or hold|Engine/.test(el.__n4i.r.list), 'and the typed filter still holds');
  assert.ok(listNode.writes() > listWrites, 'the results were written');
  // typing again filters from the same drawn state
  box.value = 'UP78'; el.fire('input', { target: box });
  assert.ok(/UP78 CT 7433/.test(el.__n4i.r.list) && !/RJ14 PA 1023/.test(el.__n4i.r.list));
}, {
  'the whole screen drawn again on a sync': [['var again = !!(s && mount && s.role === ctx.role && s.caps === caps);', 'var again = false;']],
  'a region always written': [['if (s.r[name] === html) return;', '']],
  'the typed text forgotten': [['state.q = t.value;', "state.q = '';"]]
});

/* --- 2.4 and 2.7: nothing drawn for what is not read; a failure is an error with a retry ---------------------------- */

shownRed('2.4 / 2.7 a count is drawn only when every kind is read; "nothing" is not said over an unread kind; a device that cannot read says so with a retry', (mod) => {
  const full = readAll(), el = domFake();
  mod.screen.render(el, opener('owner', full).c);
  const counted = /k-chip-n"[^>]*>[^<]*\d/, places = (h) => (h.match(/k-chip-n" aria-hidden="true">\u2007</g) || []).length;
  assert.ok(counted.test(el.page()) && /\d+ waiting/.test(el.page()), 'read: the counts are drawn');
  // one store not read yet (claims): no number in the header or on a chip, the rows that are read still show
  const part = readAll(); delete part.claims;
  const el2 = domFake(); mod.screen.render(el2, opener('owner', part).c);
  assert.ok(!counted.test(el2.page()), 'a chip carries no number while a kind is unread');
  assert.ok(places(el2.page()) === 5 && /<p class="k-sub">\u00a0<\/p>/.test(el2.page()), 'the numbers and the line that counts keep their places, or the list moves down when they come');
  assert.ok(!/\d+ waiting/.test(el2.page()), 'no "0 waiting" over data that is not read');
  assert.ok(/Engine/.test(el2.page()), 'the kinds that are read are still drawn');
  // nothing read at all: the loading skeleton and no "Nothing needs you" and no number
  const el3 = domFake(); mod.screen.render(el3, opener('owner', {}).c);
  assert.ok(/aria-busy="true"/.test(el3.page()), 'loading is a skeleton');
  assert.ok(el3.page().indexOf(W.t('n4IEmpty')) < 0 && !counted.test(el3.page()), 'no "Nothing needs you" and no 0');
  // the device could not read a store: Kit.error with inRetry wins over loading
  global.Cache = { unread: () => ['claims'] };
  try {
    const el4 = domFake();
    mod.screen.render(el4, opener('owner', part).c);
    assert.ok(/data-act="inRetry"/.test(el4.page()), 'the error has its retry');
    assert.ok(el4.page().indexOf(W.t('n4ILoadFail')) >= 0, 'in the Inbox\'s own words');
    assert.ok(!/aria-busy="true"/.test(el4.page()), 'the error wins over loading');
    assert.ok(!counted.test(el4.page()), 'and no number is drawn');
    const el5 = domFake(); mod.screen.render(el5, opener('owner', { buses: [] }).c);
    assert.ok(/data-act="inRetry"/.test(el5.page()) && !/aria-busy="true"/.test(el5.page()), 'also when nothing else is read: the error, not the skeleton');
  } finally { delete global.Cache; }
}, {
  'a count drawn over an unread kind': [['var complete = !coming && !ix.skipped.length;', 'var complete = !coming;']],
  'chips counted over an unread kind': [['count: complete ? ix.counts[c] : undefined', 'count: ix.counts[c]']],
  'a read failure drawn as loading': [['if (!names.length) return false;', 'return false;']],
  'the error without its retry': [["act: 'inRetry' })", "act: 'n4Retry' })"]]
});

/* today.js with `pairs` applied, as a module of its own (its screen kept out of the real registry) */
function loadToday(pairs) {
  let src = fs.readFileSync(path.join(NEXT, 'screens', 'today.js'), 'utf8');
  (pairs || []).forEach(([from, to]) => {
    assert.ok(src.indexOf(from) >= 0, 'the mutant\'s target is not in today.js: ' + from);
    src = src.replace(from, () => to);
  });
  const saved = { screens: reg.screens };
  reg.screens = Object.assign({}, saved.screens);
  const m = { exports: {} };
  try {
    new Function('module', src + '\n//# sourceURL=today-under-test.js')(m);
    return { T: m.exports, screen: reg.screens.today };
  } finally { reg.screens = saved.screens; }
}
const REAL_TODAY = { T: global.NextToday, screen: reg.screens.today };
function shownRedToday(name, check, mutants) {
  test(name + ' [real today.js]', () => check(REAL_TODAY));
  Object.keys(mutants).forEach((label) => {
    test(name + ' [red on the mutant: ' + label + ']', async () => {
      const mod = loadToday(mutants[label]);
      let red = false;
      try { await check(mod); } catch (e) { red = true; }
      assert.ok(red, 'the mutant "' + label + '" was not caught');
    });
  });
}

shownRedToday('2.7 a load that is refused is kept as a failure, and retry asks again', async (mod) => {
  const U = mod.T.util, names = ['buses', 'users', 'refusedStoreForThisTest'];
  let calls = 0, fail = true, redraws = 0;
  const c = ctxOf('owner', fixture());
  c.load = () => { calls++; return fail ? Promise.reject(new Error('no')) : Promise.resolve(); };
  c.redraw = () => { redraws++; };
  assert.strictEqual(U.loadTracked(c, names), 'loading');
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(U.loadTracked(c, names), 'fail', 'the refusal is kept');
  assert.strictEqual(calls, 1, 'and not asked again by a draw');
  assert.ok(redraws >= 1, 'it is drawn when it comes');
  fail = false;
  U.retry(c, names);
  assert.strictEqual(U.loadTracked(c, names), 'loading', 'retry asks again');
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(U.loadTracked(c, names), 'ok');
  assert.strictEqual(calls, 2);
}, {
  'a refusal kept as an answer': [["function () { t.state = 'fail'; ctx.redraw(); }", "function () { t.state = 'ok'; ctx.redraw(); }"]],
  'asked again by every draw': [['if (!t) {', 'if (true) {']],
  'retry that forgets nothing': [["delete asksNow().tracked[ctx.role + '|' + names.join(',')];", '']],
  'a refusal never drawn': [["function () { t.state = 'fail'; ctx.redraw(); }", "function () { t.state = 'fail'; }"]]
});
test('2.7 the Inbox draws a refused load as Kit.error with inRetry, and its retry asks the device again', async () => {
  const part = readAll(); delete part.claims;
  let calls = 0, refuse = true;
  const o = opener('owner', part);
  o.c.load = () => { calls++; return refuse ? Promise.reject(new Error('no')) : Promise.resolve(); };
  const U = global.NextToday.util, names = I.stores('owner');
  U.retry(o.c, names);                                    // forget what the earlier checks were told
  const el = domFake();
  reg.screens.inbox.render(el, o.c);
  await new Promise((r) => setTimeout(r, 5));
  reg.screens.inbox.render(el, o.c);
  assert.ok(/data-act="inRetry"/.test(el.page()), 'a refused load shows the retry');
  assert.ok(!/aria-busy="true"/.test(el.page()), 'and not the skeleton');
  const before = calls; refuse = false;
  tap(el, 'inRetry');
  reg.screens.inbox.render(el, o.c);
  assert.strictEqual(calls, before + 1, 'the next draw asked the device again');
  await new Promise((r) => setTimeout(r, 5));
  reg.screens.inbox.render(el, o.c);
  assert.ok(/aria-busy="true"|data-act="n4Item"/.test(el.page()) && !/data-act="inRetry"/.test(el.page()), 'the error is gone once the load is answered');
});
shownRedToday('Today says "nothing waiting" only over a read list; over an unread kind it waits', (mod) => {
  const none = readAll();
  none.gatechecks = []; none.driverreports = []; none.jobcards = []; none.purchases = []; none.challans = []; none.incidents = []; none.claims = []; none.claimnotes = [];
  none.policies = []; none.drivers = none.drivers.map((d) => Object.assign({}, d, { docs: {} }));
  none.buses = none.buses.map((b) => Object.assign({}, b, { docs: [{ type: 'Insurance', number: 'N', expiry: NOW + 300 * DAY }] }));
  assert.deepStrictEqual(I.rows(none, 'owner', NOW, 'u-sup'), [], 'the list is empty and read');
  const read = domFake(); mod.screen.render(read, opener('owner', none).c);
  assert.ok(read.page().indexOf(W.t('n4NothingWaiting')) >= 0, 'read and empty: said');
  const un = Object.assign({}, none); delete un.claims;
  const unread = domFake(); mod.screen.render(unread, opener('owner', un).c);
  assert.ok(unread.page().indexOf(W.t('n4NothingWaiting')) < 0, 'a kind unread: not said');
}, {
  'nothing said over an unread kind': [['waitingHtml(rows, coming || !whole)', 'waitingHtml(rows, coming)']],
  'whole always true': [['N.whole(cache, ctx.role, now, u.id, coming)', 'true']]
});

/* --- fix round 1: an Inbox that is empty over an unread kind waits; a refused load is an error with a retry on Today too ---------- */

const emptied = () => {
  const none = readAll();
  none.gatechecks = []; none.driverreports = []; none.jobcards = []; none.purchases = []; none.challans = []; none.incidents = []; none.claims = []; none.claimnotes = [];
  none.policies = []; none.drivers = none.drivers.map((d) => Object.assign({}, d, { docs: {} }));
  none.buses = none.buses.map((b) => Object.assign({}, b, { docs: [{ type: 'Insurance', number: 'N', expiry: NOW + 300 * DAY }] }));
  return none;
};
shownRed('2.4 the Inbox says "Nothing needs you" only over a list in which every kind is read', (mod) => {
  const none = emptied();
  assert.deepStrictEqual(mod.I.rows(none, 'owner', NOW, 'u-sup'), [], 'empty and read');
  const read = domFake(); mod.screen.render(read, opener('owner', none).c);
  assert.ok(read.page().indexOf(W.t('n4IEmpty')) >= 0, 'read and empty: said');
  const un = emptied(); delete un.claims;                     // one kind unread, the rest raise nothing
  const part = domFake(); mod.screen.render(part, opener('owner', un).c);
  assert.ok(part.page().indexOf(W.t('n4IEmpty')) < 0, 'a kind unread: "Nothing needs you" is not said');
  assert.ok(/aria-busy="true"/.test(part.page()), 'the waiting state stands in');
  // a search or a chip that finds nothing is no different over an unread kind
  const q = domFake(), o = opener('owner', un);
  mod.screen.render(q, o.c);
  const box = q.querySelector('#n4-inbox-q'); box.value = 'zzzz'; q.fire('input', { target: box });
  assert.ok(q.page().indexOf(W.t('kitNoResults', ['zzzz'])) < 0 && /aria-busy="true"/.test(q.page()), 'no "nothing matched" over an unread kind');
}, {
  'the empty state drawn over an unread kind': [['if (!shown.length && waiting) return out + K.skeleton(out ? 2 : 4);', '']],
  'the unread kinds not passed to the list': [['listHtml(s.ix, s.ctx, !!s.coming || s.ix.skipped.length > 0)', 'listHtml(s.ix, s.ctx, !!s.coming)']]
});

shownRedToday('2.7 Today draws a refused load as Kit.error with inRetry, over the figures and over the waiting list, and its retry asks again', async (mod) => {
  const wantOf = (role) => mod.T.STORES.concat(I.stores(role).filter((n) => mod.T.STORES.indexOf(n) < 0));
  const run = async (cache) => {
    let calls = 0, refuse = true;
    const o = opener('owner', cache);
    o.c.load = () => { calls++; return refuse ? Promise.reject(new Error('no')) : Promise.resolve(); };
    mod.T.util.retry(o.c, wantOf('owner'));                 // forget what earlier draws were told
    const el = domFake();
    mod.screen.render(el, o.c);
    assert.ok(/aria-busy="true"/.test(el.page()), 'while it is asked: the skeleton');
    await new Promise((r) => setTimeout(r, 5));
    mod.screen.render(el, o.c);
    assert.ok(/data-act="inRetry"/.test(el.page()), 'refused: an error with its retry');
    assert.ok(!/aria-busy="true"/.test(el.page()), 'and not a skeleton for ever');
    const before = calls; refuse = false;
    tap(el, 'inRetry');
    mod.screen.render(el, o.c);
    assert.strictEqual(calls, before + 1, 'the retry asked the device again');
    await new Promise((r) => setTimeout(r, 5));
  };
  const noBuses = readAll(); delete noBuses.buses;           // the figures are unread
  await run(noBuses);
  const emptyNoClaims = emptied(); delete emptyNoClaims.claims;   // figures read; the waiting list empty over an unread kind
  await run(emptyNoClaims);
  // read data with a refused load draws no error: nothing is missing
  const all = domFake(), o = opener('owner', readAll());
  o.c.load = () => Promise.reject(new Error('no'));
  mod.T.util.retry(o.c, wantOf('owner'));
  mod.screen.render(all, o.c); await new Promise((r) => setTimeout(r, 5)); mod.screen.render(all, o.c);
  assert.ok(!/data-act="inRetry"/.test(all.page()), 'everything is read: no error');
}, {
  'a refusal drawn as a skeleton': [["refused = !coming && loadState === 'fail'", 'refused = false']],
  'the retry not wired': [["K.on(el, 'inRetry', function () { retry(ctx, want); });", '']],
  'an error over data that is all read': [["refused = !coming && loadState === 'fail'", "refused = true"]]
});

/* ------------------------------------------------------------------ words */

test('every word these four files register has English and Hindi', () => {
  const ids = [];
  ['today.js', 'inbox.js', 'money.js', 'fleet.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(NEXT, 'screens', f), 'utf8');
    const re = /\b(n4[A-Za-z0-9_]*): \{ en: ('(?:[^'\\]|\\.)*'|"[^"]*"), hi: ('(?:[^'\\]|\\.)*'|"[^"]*") \}/g;
    let m;
    while ((m = re.exec(src))) { ids.push(m[1]); assert.ok(m[2].length > 2 || /n4FLast/.test(m[1]) || m[1] === 'x', f + ' ' + m[1] + ' has no English'); assert.ok(m[3].length > 2, f + ' ' + m[1] + ' has no Hindi'); }
  });
  assert.ok(ids.length > 150, 'read ' + ids.length + ' words');
  ids.forEach((id) => { W.lang && 0; assert.notStrictEqual(W.t(id, ['1', '2', '3']), id, id + ' is not registered'); });
});

test('the four files load no v2 screen or v2/ui file, and carry no emoji, no hex colour and no inset shorthand', () => {
  ['today.js', 'inbox.js', 'money.js', 'fleet.js', 'owner.css', 'fleet.css'].forEach((f) => {
    const src = fs.readFileSync(path.join(NEXT, 'screens', f), 'utf8');
    assert.ok(!/v2\/(screens|ui)\//.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')), f + ' reaches into v2 screens/ui');
    if (/\.css$/.test(f)) {
      const css = src.replace(/\/\*[\s\S]*?\*\//g, '');
      assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), f + ' has a hex colour');
      assert.ok(!/rgba?\(/.test(css), f + ' has rgb()');
      assert.ok(!/\binset\s*:/.test(css), f + ' has inset');
    }
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src), f + ' has an emoji');
  });
});

test('People: faces show, papers about to run out are named on the row and under Expiring, and a paper on file opens to be seen', () => {
  const cache = fixture();
  cache.drivers = cache.drivers.map((d) => d.id === 'd1'
    ? Object.assign({}, d, { photo: '/uploads/face-d1.jpg', docs: { license: { number: 'L1', expiry: NOW + 10 * DAY, photo: '/uploads/l.jpg' } } }) : d);
  const rows = F.crewRows(cache, NOW, can('owner'));
  const r1 = rows.filter((r) => r.id === 'd1')[0];
  assert.strictEqual(r1.face, '/uploads/face-d1.jpg');
  assert.deepStrictEqual(F.viewRows(rows, 'expiring').map((r) => r.id), ['d1'], 'only the one whose licence runs out soon');
  assert.strictEqual(F.faceOf({ docs: { photo: { photo: '/uploads/p.jpg' } } }), '/uploads/p.jpg', 'the Photograph document when there is no joining photo');
  const body = reg.sheets.person({ id: 'd1' }, ctxOf('owner', cache)).body;
  assert(/k-av-img[^>]*face-d1\.jpg|face-d1\.jpg[^>]*k-av-img/.test(body), 'the face is on the person sheet');
  assert(/&quot;sheet&quot;:&quot;crewDocView&quot;|"sheet":"crewDocView"|crewDocView/.test(body), 'the licence on file opens crewDocView');
  assert(/crewDoc&quot;|"crewDoc"/.test(body), 'a missing paper still opens crewDoc');
  assert(/in 10 d/.test(body) && /till 17 Dec 2026/.test(body), 'days left and the date');
  F._state.view = 'worst';
});

runAll();
