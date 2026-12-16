/* Tests for Saathi Next slice C4: the person page's insurance-claim row (next/screens/fleet.js, UI section 6).
 * Run: node test_next_person_claim.js   (plain node; exits non-zero on any failure)
 *
 * Held here: the row is under Incidents, for the newest untold accident of that person only; red when the window has
 * passed, amber before; absent without the logIncident capability, with no accident, with a told/sent claim, or where
 * NextClaim is not loaded; a tap opens `claim` with that incident's id. */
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

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(V2, 'fmt.js'));
global.Night = require(path.join(V2, 'night.js'));
global.Odo = require(path.join(V2, 'odo.js'));
global.Cost = require(path.join(V2, 'cost.js'));
global.Outside = require(path.join(V2, 'outside.js'));
global.Seats = require(path.join(V2, 'seats.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: null, cache: {} };
const reg = { sheets: {} };
global.App = { screen() {}, defineSheet(n, fn) { reg.sheets[n] = fn; } };
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.Claim = require(path.join(V2, 'ui', 'claims.js'));
global.NextClaim = require(path.join(NEXT, 'sheets', 'claim.js'));
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));

const HOUR = 3600000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();

function fixture(incidents, claims) {
  return {
    buses: [{ id: 'b1', regNo: 'RJ14 PA 1023', docs: [] }],
    drivers: [{ id: 'd1', name: 'Ramesh Yadav', crewRole: 'driver', busId: 'b1', driverSlot: 1, userId: 'u-d1', status: 'active', docs: {} },
              { id: 'd2', name: 'Sunil Meena', crewRole: 'driver', status: 'active', docs: {} }],
    incidents, claims: claims || [], attendance: [], gpsevents: [], meta: [{ id: 'garage', key: 'garage' }], users: []
  };
}
const acc = (id, driverId, hoursAgo, extra) => Object.assign({ id, driverId, busId: 'b1', type: 'accident', at: NOW - hoursAgo * HOUR }, extra || {});

function open(cache, caps, id) {
  S.cache = cache; S.user = { id: 'u-x', role: 'owner' };
  const opened = [];
  const ctx = { user: S.user, can: (c) => caps.indexOf(c) >= 0, now: () => NOW, rows: (n) => cache[n] || [],
    load: () => Promise.resolve(), write: () => Promise.resolve(), open: (n, a) => opened.push([n, a]), go() {}, redraw() {} };
  const spec = reg.sheets.person({ id: id || 'd1' }, ctx);
  return { body: spec.body, opened, spec };
}
// The row's own markup: from its data-act to the end of the row button
function rowOf(body) { const i = body.indexOf('data-act="n4Claim"'); return i < 0 ? null : body.slice(Math.max(0, body.lastIndexOf('<', i)), i + 600); }

test('an untold accident draws the row after Incidents, amber while the window is open, with its hours', () => {
  const { body } = open(fixture([acc('i1', 'd1', 5)]), ['logIncident']);
  const r = rowOf(body);
  assert.ok(r, 'the row is there');
  assert.ok(body.indexOf('Incidents') < body.indexOf('n4Claim'), 'after Incidents');
  assert.ok(/Insurance claim/.test(r) && /Not told/.test(r), r);
  assert.ok(/k-t-amber/.test(r) && !/k-t-red/.test(r), 'amber');
});

test('past the insurer window the icon is red', () => {
  const { body } = open(fixture([acc('i1', 'd1', 24 * 10)]), ['logIncident']);
  const r = rowOf(body);
  assert.ok(r && /k-t-red/.test(r) && !/k-t-amber/.test(r), r);
});

test('only the newest untold accident of the person is offered, and a tap opens claim with its id', () => {
  const cache = fixture([acc('old', 'd1', 30), acc('new', 'd1', 5), acc('other', 'd2', 1)]);
  const { body, opened, spec } = open(cache, ['logIncident']);
  assert.strictEqual(body.split('data-act="n4Claim"').length - 1, 1, 'one row');
  assert.ok(/data-args="new"/.test(rowOf(body)), 'the newest');
  let click = null;
  const el = { addEventListener(t, f) { if (t === 'click') click = f; }, contains: () => true };
  spec.onOpen({ el });
  const btn = { getAttribute: (k) => k === 'data-act' ? 'n4Claim' : (k === 'data-args' ? 'new' : null) };
  click({ target: { closest: () => btn } });
  assert.deepStrictEqual(opened, [['claim', { incidentId: 'new' }]]);
});

test('without the logIncident capability the row is absent', () => {
  const { body } = open(fixture([acc('i1', 'd1', 5)]), ['manageDrivers']);
  assert.strictEqual(rowOf(body), null);
});

test('no accident, a non-accident incident, or a told claim: no row', () => {
  assert.strictEqual(rowOf(open(fixture([]), ['logIncident']).body), null, 'none');
  assert.strictEqual(rowOf(open(fixture([{ id: 'i9', driverId: 'd1', type: 'dent', at: NOW - HOUR }]), ['logIncident']).body), null, 'dent');
  const told = [{ id: Claim.claimIdOf('i1'), incidentId: 'i1', toldOtherWayAt: NOW - HOUR }];
  assert.strictEqual(rowOf(open(fixture([acc('i1', 'd1', 5)], told), ['logIncident']).body), null, 'told');
});

test('another person\'s accident does not show on this page', () => {
  assert.strictEqual(rowOf(open(fixture([acc('i1', 'd2', 5)]), ['logIncident'], 'd1').body), null);
});

/* 16 Dec review, finding 3: the Crew screen does not load `claims` or `meta`. Read before they were there, a sent claim
   showed "Not told, 18 hours left", and an accident past a 24-hour insurer's window showed amber with hours left. */
function insured(hoursAgo, claims) {
  const f = fixture([acc('i2', 'd1', hoursAgo)], claims);
  f.buses[0].docs = [{ type: 'Insurance', number: 'POL-9', expiry: '2027-12-01' }];
  f.meta = [{ key: 'garage', insurers: [{ id: 'ins1', name: 'Acme', email: 'c@acme.in', hours: 24 }], policyInsurer: {} }];
  f.meta[0].policyInsurer[Claim.policyKey('POL-9')] = 'ins1';
  return f;
}
// opens the page over a cache missing `drop`; the ctx's load puts the held stores back, as Cache.load does
async function openMissing(full, drop) {
  const cache = Object.assign({}, full); drop.forEach((k) => { delete cache[k]; });
  S.cache = cache; S.user = { id: 'u-x', role: 'owner' };
  const loads = [], el = { addEventListener() {}, contains: () => true, isConnected: true, getAttribute: (k) => k === 'data-sheet' ? 'person' : null };
  const h = { el, body: null, update(html) { h.body = html; } };
  const ctx = { user: S.user, can: (c) => c === 'logIncident', now: () => NOW, rows: (n) => S.cache[n] || [],
    load: (names) => { loads.push(names); names.forEach((n) => { if (full[n] !== undefined) S.cache[n] = full[n]; }); return Promise.resolve(); },
    write: () => Promise.resolve(), open() {}, go() {}, redraw() {} };
  const spec = reg.sheets.person({ id: 'd1' }, ctx);
  spec.onOpen(h);
  for (let i = 0; i < 6; i++) await Promise.resolve();
  return { first: spec.body, then: h.body, loads };
}

test('claims not loaded yet: no row for a sent claim, before or after the store arrives; onOpen asks for claims and meta', async () => {
  const sent = [{ id: Claim.claimIdOf('i2'), incidentId: 'i2', sentAt: NOW - 2 * HOUR, sentBy: 'u1' }];
  const r = await openMissing(insured(30, sent), ['claims']);
  assert.strictEqual(rowOf(r.first), null, 'a sent claim drawn as untold while claims was not loaded: ' + rowOf(r.first));
  assert.deepStrictEqual(r.loads, [['claims', 'meta']]);
  assert.ok(r.then, 'the page is drawn again once they are in');
  assert.strictEqual(rowOf(r.then), null, 'still no row: the claim was sent');
});

test('meta not loaded yet: no row on the default window; once it is in, the 24-hour insurer makes it red and late', async () => {
  const r = await openMissing(insured(30), ['meta']);
  assert.strictEqual(rowOf(r.first), null, 'a row drawn on the default 48-hour window: ' + rowOf(r.first));
  const row = rowOf(r.then || '');
  assert.ok(row && /k-t-red/.test(row) && /late/.test(row), 'after meta arrives the row is red and late: ' + row);
});

test('both loaded: the 24-hour insurer is late and red at once, and nothing is asked to load', async () => {
  const r = await openMissing(insured(30), []);
  assert.ok(/k-t-red/.test(rowOf(r.first)) && /late/.test(rowOf(r.first)), rowOf(r.first));
  assert.deepStrictEqual(r.loads, []);
});

runAll();
