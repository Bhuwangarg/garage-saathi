/* Tests for next/ slice N5: screens/yard.js, jobcard.js, tonight.js, mywork.js (the floor) and screens/floor.css.
 * Run: node test_next_floor.js   (needs no browser; exits non-zero on any failure)
 *
 * What the slice cut (saathi-next-frontend-slices.md, N5) and the lead's brief ask this file to hold:
 *   1. the Yard's three segments, their order, and the age colour of a card
 *   2. the job card's footer and actions are each gated by their own cap (closeJob, verifyJob, deleteJob, moveJobBus,
 *      outsideJob, requestPart), and nobody signs off their own close
 *   3. Tonight's rows, ordering and chip counts, and the three different empties (no record is not "no buses")
 *   4. the mechanic's hero in its four states, and the own-cards rule
 *   5. "Need a part" is drawn to a mechanic by role, and to any other login only with `requestPart`
 * and the rest of what the slice has to get right and nothing else would notice:
 *   - the writes are v2's record shapes (the new card, the part request, a seat, a gate check, a decision); no field is
 *     invented on a shared record, a selfie is a hosted url never bytes
 *   - a control is drawn only to a role that holds its cap, and every control a cap names is in the markup
 *   - every word these files register has English and Hindi; floor.css has no hex or rgba() and uses only tokens
 *
 * Each claim was broken once, alone, and watched go red; the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');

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
/* every word id these four files register, to hold them to English and Hindi below */
const REGISTERED = {};
const realRegister = global.W.register;
global.W.register = function (o) { Object.keys(o).forEach((k) => { REGISTERED[k] = o[k]; }); return realRegister.call(global.W, o); };
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(ROOT, 'v2', 'fmt.js'));
global.Seats = require(path.join(ROOT, 'v2', 'seats.js'));
global.Outside = require(path.join(ROOT, 'v2', 'outside.js'));
global.Night = require(path.join(ROOT, 'v2', 'night.js'));
const Caps = require(path.join(ROOT, 'v2', 'caps.js'));
global.Caps = Caps;

const reg = { screens: {}, sheets: {}, controls: {} };
global.App = {
  screen(id, def) { reg.screens[id] = def; },
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; }
};
global.S = { cache: {}, user: null };
/* a fake local database: put keeps the record, get returns it, all lists a store. Night.setRunning and the seat writes
   go through it, so what is written is what the test reads back. */
const DBX = { stores: {}, puts: [] };
global.DB = {
  async get(store, id) { const r = (DBX.stores[store] || {})[id]; return r ? JSON.parse(JSON.stringify(r)) : undefined; },
  async put(store, obj) { (DBX.stores[store] = DBX.stores[store] || {})[obj.id] = JSON.parse(JSON.stringify(obj)); DBX.puts.push({ store, obj: JSON.parse(JSON.stringify(obj)) }); return obj; },
  async all(store) { return Object.keys(DBX.stores[store] || {}).map((k) => JSON.parse(JSON.stringify(DBX.stores[store][k]))); }
};

const Job = require(path.join(NEXT, 'screens', 'jobcard.js'));
global.NextJob = Job;
const Yard = require(path.join(NEXT, 'screens', 'yard.js'));
const Tonight = require(path.join(NEXT, 'screens', 'tonight.js'));
const My = require(path.join(NEXT, 'screens', 'mywork.js'));

/* The garage's clock is IST. 2026-12-07 20:30 IST = 15:00 UTC. */
const NOW = Date.UTC(2026, 11, 7, 15, 0);
const MIN = 60000, HR = 3600000, DAY = 86400000;
const TODAY_IST = '2026-12-07';

/* ------------------------------------------------------------------ fixtures */

const users = [
  { id: 'u-sup', name: 'Vajid', role: 'supervisor' },
  { id: 'u-m1', name: 'Suresh', role: 'mechanic' },
  { id: 'u-m2', name: 'Imran', role: 'mechanic' },
  { id: 'u-m3', name: 'Mukesh', role: 'mechanic' },
  { id: 'u-cm', name: 'Bhuwan', role: 'crewmanager' }
];
const buses = [
  { id: 'b1', regNo: 'XX00 RR 0102', model: 'Tata Starbus' }, { id: 'b2', regNo: 'RJ14 PA 4161', model: 'Volvo 9600' },
  { id: 'b3', regNo: 'UP78 CT 7433', model: 'BharatBenz 1624' }, { id: 'b4', regNo: 'AR06 A 2257', model: 'Volvo 9600' },
  { id: 'b5', regNo: 'MH12 DE 3094', model: 'Tata Starbus' }, { id: 'b6', regNo: 'RJ14 PB 3312', model: 'Volvo 9600' }
];
const jobcards = [
  { id: 'j1', busId: 'b1', problem: 'clutch slipping', status: 'open', priority: 'high', enterAt: NOW - 2 * DAY - 2 * HR, createdAt: NOW - 2 * DAY - 2 * HR,
    assignees: [{ userId: 'u-m1', task: '' }], assignedTo: 'u-m1', startAt: null, partRequests: [], partsUsed: [], beforePhotos: [], afterPhotos: [] },
  { id: 'j2', busId: 'b2', problem: 'radiator leak', status: 'in-progress', enterAt: NOW - 9 * DAY, startAt: NOW - 8 * DAY,
    assignees: [{ userId: 'u-m2', task: '' }], assignedTo: 'u-m2', partRequests: [], partsUsed: [], beforePhotos: [], afterPhotos: [] },
  { id: 'j3', busId: 'b3', problem: 'brakes', status: 'open', enterAt: NOW - 20 * HR, assignees: [{ userId: 'u-m1', task: '' }, { userId: 'u-m2', task: '' }],
    partRequests: [{ id: 'pr1', partId: 'p1', status: 'requested', qty: 1 }], partsUsed: [], beforePhotos: [], afterPhotos: [] },
  { id: 'j4', busId: 'b4', problem: 'gearbox', status: 'in-progress', outside: true, outsideCity: 'Kanpur', externalVendor: 'Sharma Auto', enterAt: NOW - 16 * DAY,
    assignees: [], partRequests: [], partsUsed: [], beforePhotos: [], afterPhotos: [] },
  { id: 'j5', busId: 'b5', problem: 'wiper motor', status: 'done', enterAt: NOW - 3 * DAY, closedAt: NOW - 1 * HR, closedBy: 'u-sup',
    assignees: [{ userId: 'u-m1', task: '' }], partRequests: [], partsUsed: [], beforePhotos: [], afterPhotos: [] },
  { id: 'j6', busId: 'b6', problem: 'headlamp', status: 'verified', enterAt: NOW - 4 * DAY, closedAt: NOW - DAY - 2 * HR, verifiedAt: NOW - DAY - 1 * HR, closedBy: 'u-sup', verifiedBy: 'u-own',
    assignees: [{ userId: 'u-m1', task: '' }], partRequests: [], partsUsed: [], beforePhotos: [], afterPhotos: [] },
  { id: 'j7', busId: 'b1', problem: 'deleted card', status: 'open', _deleted: true, enterAt: NOW - DAY, assignees: [], partRequests: [] },
  { id: 'j8', busId: 'b6', problem: 'verified today', status: 'verified', enterAt: NOW - 2 * DAY, closedAt: NOW - 3 * HR, verifiedAt: NOW - 2 * HR, closedBy: 'u-sup', verifiedBy: 'u-own',
    assignees: [], partRequests: [], partsUsed: [], beforePhotos: [], afterPhotos: [] }
];
const drivers = [
  { id: 'd1', name: 'Brijesh', busId: 'b2', driverSlot: 1, crewRole: 'driver', status: 'active' },
  { id: 'd2', name: 'Salim', busId: 'b2', crewRole: 'conductor', status: 'active' },
  { id: 'd3', name: 'Ramlal', busId: 'b3', driverSlot: 1, crewRole: 'driver', status: 'active' },
  { id: 'd4', name: 'Mahesh', busId: null, crewRole: 'driver', status: 'active' },
  { id: 'd5', name: 'Pappu', busId: null, crewRole: 'conductor', status: 'active' },
  { id: 'd6', name: 'Gone', busId: 'b3', driverSlot: 2, crewRole: 'driver', status: 'left' },
  { id: 'd7', name: 'Harish', busId: 'b4', driverSlot: 1, crewRole: 'driver', status: 'active' },
  { id: 'd8', name: 'Latif', busId: 'b4', crewRole: 'conductor', status: 'active' },
  { id: 'd9', name: 'Irfan', busId: null, crewRole: 'driver', status: 'archived' }
];
const nightlist = [{ id: 'nl-' + TODAY_IST, date: TODAY_IST, buses: { b2: { running: true }, b3: { running: true }, b4: { running: true }, b5: { running: false } } }];
const gatechecks = [
  { id: 'gc1', busId: 'b4', date: TODAY_IST, startedAt: NOW - 2 * HR, status: 'released', userId: 'u-sup', items: {} },
  { id: 'gc-old', busId: 'b3', date: '2026-12-05', startedAt: NOW - 2 * DAY, status: 'released', userId: 'u-sup', items: {} }
];
const CACHE = { jobcards, buses, users, drivers, nightlist, gatechecks, dutylog: [], attendance: [], parts: [] };

function ctxFor(role, over, cache, uid) {
  const c = cache || CACHE;
  const u = users.filter((x) => x.id === (uid || ('u-' + role)))[0] || { id: uid || 'u-' + role, name: 'Someone', role };
  const writes = [];
  const ctx = Object.assign({
    user: { id: u.id, name: u.name, role },
    role, can: (cap) => Caps.can(role, cap), now: () => NOW,
    rows: (s) => c[s] || [], load: () => Promise.resolve(), redraw() {}, go() {}, desk: false,
    write: (store, obj) => { writes.push({ store, obj }); return Promise.resolve(obj); },
    open() {}
  }, over || {});
  ctx.writes = writes;
  return ctx;
}
function fakeEl() {
  const input = { value: '', addEventListener() {}, focus() {} };
  return { innerHTML: '', querySelector() { return input; }, addEventListener() {}, contains() { return true; } };
}
function draw(id, ctx, cache) {
  global.S.cache = cache || CACHE; global.S.user = ctx.user;
  const el = fakeEl();
  reg.screens[id].render(el, ctx);
  return el.innerHTML;
}
const has = (html, s) => html.indexOf(s) >= 0;
const control = (html, id) => has(html, 'data-control="' + id + '"');

/* ------------------------------------------------------------------ 1. the Yard */

test('the yard: what stands in OUR yard, oldest first; a card away or closed is not in it', () => {
  const r = Yard.rows(CACHE, 'yard', NOW);
  assert.deepStrictEqual(r.map((x) => x.id), ['j2', 'j1', 'j3'], 'oldest enter time first; away (j4), closed (j5, j6, j8) and deleted (j7) are out');
});
test('away is where the bus IS (`outside`), with the days away and the place and vendor', () => {
  const r = Yard.rows(CACHE, 'away', NOW);
  assert.deepStrictEqual(r.map((x) => x.id), ['j4']);
  assert.strictEqual(r[0].days, 16);
  assert.strictEqual(r[0].tone, 'old', 'at 14 days or more the figure is red');
  assert.strictEqual(r[0].meta, 'Kanpur · Sharma Auto');
});
test('done today: closed or signed off on the garage\'s day (IST), newest first; yesterday\'s is not shown', () => {
  const r = Yard.rows(CACHE, 'done', NOW);
  assert.deepStrictEqual(r.map((x) => x.id), ['j5', 'j8'], 'j5 closed an hour ago is newer than j8 signed off two hours ago');
  assert.strictEqual(r.filter((x) => x.id === 'j5')[0].badge.text, 'Waiting for sign-off');
  assert.strictEqual(r.filter((x) => x.id === 'j8')[0].badge.text, 'Signed off');
  assert.ok(!r.some((x) => x.id === 'j6'), 'signed off yesterday');
});
test('a card closed at 00:30 IST belongs to the new day, not the device\'s (the day is the garage\'s)', () => {
  const justAfterMidnightIST = Date.UTC(2026, 11, 7, 19, 0) + 0;       // 00:30 IST on the 8th
  const cache = Object.assign({}, CACHE, { jobcards: [Object.assign({}, jobcards[4], { closedAt: Date.UTC(2026, 11, 7, 18, 40) })] });
  assert.strictEqual(Yard.rows(cache, 'done', justAfterMidnightIST).length, 1, 'closed 00:10 IST on the 8th, read at 00:30 IST on the 8th');
  assert.strictEqual(Yard.rows(cache, 'done', NOW).length, 0, 'the same close is tomorrow\'s from the 7th');
});
test('the age pill: fresh under two days, warm from two, red from four; "20 h" then "N days"', () => {
  const r = Yard.rows(CACHE, 'yard', NOW), by = {};
  r.forEach((x) => { by[x.id] = x; });
  assert.deepStrictEqual([by.j3.pill, by.j3.tone], ['20 h', 'fresh']);
  assert.deepStrictEqual([by.j1.pill, by.j1.tone], ['2 days', 'warn']);
  assert.deepStrictEqual([by.j2.pill, by.j2.tone], ['9 days', 'old']);
  assert.strictEqual(Job.ageTone(4 * DAY), 'old');
  assert.strictEqual(Job.ageTone(4 * DAY - 1), 'warn');
});
test('a card with no enter time sorts last and shows a dash, never "0 h"', () => {
  const cache = Object.assign({}, CACHE, { jobcards: [Object.assign({}, jobcards[0], { id: 'jn', enterAt: null, createdAt: null }), jobcards[1]] });
  const r = Yard.rows(cache, 'yard', NOW);
  assert.deepStrictEqual(r.map((x) => x.id), ['j2', 'jn']);
  assert.strictEqual(r[1].pill, '—');
});
test('the search covers bus (spaces ignored), fault and each mechanic; the chips filter, and count cards', () => {
  assert.deepStrictEqual(Yard.rows(CACHE, 'yard', NOW, { q: 'rj14pa4161' }).map((x) => x.id), ['j2']);
  assert.deepStrictEqual(Yard.rows(CACHE, 'yard', NOW, { q: 'imran' }).map((x) => x.id), ['j2', 'j3'], 'Imran is on j2 and, with Suresh, on j3');
  assert.deepStrictEqual(Yard.rows(CACHE, 'yard', NOW, { q: 'clutch' }).map((x) => x.id), ['j1']);
  assert.deepStrictEqual(Yard.rows(CACHE, 'yard', NOW, { filter: 'notStarted' }).map((x) => x.id), ['j1', 'j3']);
  assert.deepStrictEqual(Yard.rows(CACHE, 'yard', NOW, { filter: 'started' }).map((x) => x.id), ['j2']);
  assert.deepStrictEqual(Yard.rows(CACHE, 'yard', NOW, { filter: 'part' }).map((x) => x.id), ['j3']);
  const n = Yard.counts(CACHE, NOW);
  assert.deepStrictEqual([n.buses, n.cards, n.notStarted, n.started, n.part], [3, 3, 2, 1, 1]);
});
test('"buses standing" counts BUSES: two cards on one bus are one bus', () => {
  const cache = Object.assign({}, CACHE, { jobcards: [jobcards[0], Object.assign({}, jobcards[0], { id: 'jx' })] });
  const n = Yard.counts(cache, NOW);
  assert.deepStrictEqual([n.buses, n.cards], [1, 2]);
});
test('mechanics: every mechanic is listed with the cards standing in the yard they are on (a card away is not counted)', () => {
  const m = Yard.mechanics(CACHE);
  assert.deepStrictEqual(m.map((x) => [x.name, x.open]), [['Imran', 2], ['Suresh', 2], ['Mukesh', 0]]);
});
test('the Yard screen: New job card and the Away segment are drawn only to a role that holds their caps', () => {
  Yard.view.seg = 'yard'; Yard.view.q = ''; Yard.view.filter = null;
  const sup = draw('yard', ctxFor('supervisor', null, null, 'u-sup'));
  assert.ok(control(sup, 'yard-new') && control(sup, 'yard-seg-away'));
  assert.ok(has(sup, '3 buses in the workshop') && has(sup, 'XX00 RR 0102') && has(sup, 'fl-pill-warn'));
  const ownerNo = draw('yard', ctxFor('driver', null, null, 'u-m1'));
  assert.ok(!control(ownerNo, 'yard-new') && !control(ownerNo, 'yard-seg-away'), 'a role without addJob / outsideJob gets neither');
});

/* ------------------------------------------------------------------ 2. the job card */

const heldOnly = (caps) => (cap) => caps.indexOf(cap) >= 0;

test('the footer by state (ui.md 7.5.2): close needs closeJob and the photos; nobody signs off their own close', () => {
  const sup = { id: 'u-sup', role: 'supervisor' }, canSup = (c) => Caps.can('supervisor', c);
  const open = Object.assign({}, jobcards[0], { beforePhotos: ['a', 'b'], afterPhotos: ['c'] });
  let f = Job.footer(open, sup, canSup, []);
  assert.deepStrictEqual([f.kind, f.ready, f.missing.after], ['close', false, 1], 'one after photo short: the button is disabled and the hint says so');
  f = Job.footer(Object.assign({}, open, { afterPhotos: ['c', 'd'] }), sup, canSup, []);
  assert.deepStrictEqual([f.kind, f.ready], ['close', true]);
  assert.strictEqual(Job.footer(open, { id: 'u-m1', role: 'mechanic' }, (c) => Caps.can('mechanic', c), []).kind, 'none', 'a mechanic acts from the hero, the card has no footer');
  const done = Object.assign({}, jobcards[4]);
  assert.strictEqual(Job.footer(done, sup, canSup, []).kind, 'waiting', 'closed by me: waiting for somebody else');
  assert.strictEqual(Job.footer(done, { id: 'u-own', role: 'owner' }, (c) => Caps.can('owner', c), []).kind, 'verify', 'closed by someone else, I hold verifyJob');
  assert.strictEqual(Job.footer(Object.assign({}, done, { closedBy: null, _closedHere: 'u-own' }), { id: 'u-own', role: 'owner' }, (c) => Caps.can('owner', c), []).kind, 'waiting', 'the close this device made, not yet stamped by the server, is still mine');
  assert.strictEqual(Job.footer(Object.assign({}, done, { closedBy: 'u-x' }), { id: 'u-m1', role: 'mechanic' }, heldOnly([]), []).kind, 'none', 'no verifyJob, no button');
  assert.strictEqual(Job.footer(jobcards[7], sup, canSup, []).kind, 'out', 'signed off, not out: record the out time');
  assert.strictEqual(Job.footer(Object.assign({}, jobcards[7], { outAt: NOW }), sup, canSup, []).kind, 'none', 'out: no footer');
});
test('a card that is away closes on the vendor\'s bill (Outside.gateMet), not on four photos', () => {
  const away = Object.assign({}, jobcards[3]);
  const f = Job.footer(away, { id: 'u-sup', role: 'supervisor' }, (c) => Caps.can('supervisor', c), []);
  assert.strictEqual(f.kind, 'close');
  assert.strictEqual(f.ready, false, 'no bill and no reason');
  assert.strictEqual(f.missing, null);
});
test('the own-cards rule is one function: a mechanic reaches only the cards they are on', () => {
  const m = { id: 'u-m1', role: 'mechanic' };
  assert.strictEqual(Job.guard(jobcards[0], m), true);
  assert.strictEqual(Job.guard(jobcards[1], m), false, 'j2 is Imran\'s');
  assert.strictEqual(Job.guard(jobcards[1], { id: 'u-sup', role: 'supervisor' }), true, 'everyone else sees the board');
  assert.strictEqual(Job.guard(jobcards[0], null), false, 'deny by default');
  const legacy = { id: 'jl', assignedTo: 'u-m1', status: 'open' };
  assert.deepStrictEqual(Job.crew(legacy), [{ userId: 'u-m1', task: '' }], 'a card written before multi-mechanic jobs has a crew of one');
});
test('the card\'s action rows are drawn only to the cap that owns each (deleteJob, moveJobBus, outsideJob, requestPart)', () => {
  function body(role, caps, id) {
    const ctx = ctxFor(role, caps ? { can: heldOnly(caps) } : null, null, role === 'owner' ? 'u-own' : 'u-sup');
    const spec = reg.sheets.job({ id: id || 'j1' }, ctx);
    return typeof spec.body === 'string' ? spec.body : '';
  }
  const all = body('owner', null);
  ['job-delete', 'job-move', 'job-away', 'job-part'].forEach((c) => assert.ok(control(all, c), 'the owner holds everything, so ' + c + ' is there'));
  const none = body('driver', []);
  ['job-delete', 'job-move', 'job-away', 'job-part', 'job-edit'].forEach((c) => assert.ok(!control(none, c), 'with no caps, ' + c + ' is not drawn'));
  assert.ok(!control(body('supervisor', ['addJob', 'moveJobBus', 'outsideJob']), 'job-delete'), 'without deleteJob there is no delete');
  assert.ok(control(body('supervisor', ['deleteJob']), 'job-delete'));
  assert.ok(!control(body('supervisor', ['deleteJob', 'moveJobBus']), 'job-away'), 'without outsideJob there is no "send away"');
  assert.ok(!control(body('supervisor', ['outsideJob']), 'job-part'), 'without requestPart a part cannot be asked for');
});
test('the controls the card names are every cap it uses', () => {
  const c = reg.controls.job;
  ['addJob', 'closeJob', 'verifyJob', 'deleteJob', 'moveJobBus', 'outsideJob', 'requestPart'].forEach((cap) => assert.ok(c[cap] && c[cap].id, cap + ' has a control'));
});
test('the new card is the record v2/screens/jobs.js create() writes, and refuses without a bus and a fault', () => {
  assert.strictEqual(Job.newRecord({ busId: 'b1', problem: '  ' }, { id: 'u-sup' }, NOW), null);
  assert.strictEqual(Job.newRecord({ busId: '', problem: 'x' }, { id: 'u-sup' }, NOW), null);
  const r = Job.newRecord({ busId: 'b1', problem: ' clutch ', priority: 'high', crew: ['u-m1', 'u-m2'], odometer: '120345', photos: ['data:x'] }, { id: 'u-sup' }, NOW);
  assert.deepStrictEqual(Object.keys(r).sort(), ['afterPhotos', 'assignedTo', 'assignees', 'beforePhotos', 'busId', 'closedAt', 'closedBy', 'completeAt', 'coreReturns', 'createdAt', 'enterAt', 'externalCost', 'externalVendor', 'id', 'odometer', 'outAt', 'partRequests', 'partsUsed', 'priority', 'problem', 'reportedBy', 'startAt', 'status', 'updatedAt', 'verifiedAt', 'verifiedBy']);
  assert.strictEqual(r.problem, 'clutch');
  assert.strictEqual(r.status, 'open');
  assert.strictEqual(r.assignedTo, 'u-m1');
  assert.deepStrictEqual(r.assignees.map((a) => a.userId), ['u-m1', 'u-m2']);
  assert.strictEqual(r.odometer, 120345);
  assert.strictEqual(r.reportedBy, 'u-sup');
  assert.strictEqual(Job.newRecord({ busId: 'b1', problem: 'x', odoBroken: true, odometer: '9' }, null, NOW).odometer, null, 'odometer not working: no reading');
});
test('the part request is the old app\'s shape, with an id (the server unions requests BY ID)', () => {
  const r = Job.requestRecord({ id: 'p1', name: 'Clutch Plate' }, 2, ' the 12 mm one ', { id: 'u-sup' }, NOW);
  assert.deepStrictEqual([r.partId, r.partName, r.qty, r.status, r.by, r.at, r.note], ['p1', 'Clutch Plate', 2, 'requested', 'u-sup', NOW, 'the 12 mm one']);
  assert.ok(/^pr-/.test(r.id));
  assert.ok(!('note' in Job.requestRecord({ id: 'p1', name: 'x' }, 1, '  ', null, NOW)), 'no empty note is written');
});

/* ------------------------------------------------------------------ 3. Tonight */

test('tonight: the buses that run, who sits where (the one seat rule), and a bus needs Driver 1 and the conductor', () => {
  const r = Tonight.rows(CACHE, NOW);
  assert.strictEqual(r.state, 'ready');
  assert.deepStrictEqual(r.map((x) => x.reg).sort(), ['AR06 A 2257', 'RJ14 PA 4161', 'UP78 CT 7433']);
  const by = {}; r.forEach((x) => { by[x.busId] = x; });
  assert.strictEqual(by.b2.seats.d1.name, 'Brijesh');
  assert.strictEqual(by.b2.seats.con.name, 'Salim');
  assert.strictEqual(by.b2.needs, false);
  assert.strictEqual(by.b3.seats.con, null, 'b3 has no conductor');
  assert.strictEqual(by.b3.seats.d2, null, 'a person who has LEFT sits nowhere, whatever their record says');
  assert.strictEqual(by.b3.needs, true);
  assert.strictEqual(by.b3.empty, 1);
  assert.ok(!by.b5, 'b5 is `running:false`: said not to run, not drawn');
});
test('tonight: empty seats first, then not checked, then by bus; the chips count and filter (b2 and b3 are both not checked)', () => {
  const r = Tonight.rows(CACHE, NOW);
  assert.deepStrictEqual(r.map((x) => x.busId), ['b3', 'b2', 'b4'], 'b3 needs somebody; b2 is staffed and not checked; b4 is staffed and through the gate');
  assert.deepStrictEqual(r.chips, { all: 3, empty: 1, notChecked: 2 });
  assert.deepStrictEqual(Tonight.rows(CACHE, NOW, { chip: 'empty' }).map((x) => x.busId), ['b3']);
  assert.deepStrictEqual(Tonight.rows(CACHE, NOW, { chip: 'notChecked' }).map((x) => x.busId), ['b3', 'b2']);
  assert.deepStrictEqual(Tonight.rows(CACHE, NOW, { q: 'brijesh' }).map((x) => x.busId), ['b2'], 'the search finds a person');
  assert.deepStrictEqual(Tonight.rows(CACHE, NOW, { q: 'up78ct' }).map((x) => x.busId), ['b3'], 'and a bus, spaces ignored');
});
test('tonight: the ring\'s figures (staffed, empty seats, drivers free, through the gate)', () => {
  const f = Tonight.rows(CACHE, NOW).figures;
  assert.deepStrictEqual([f.total, f.staffed, f.empty, f.through], [3, 2, 1, 1]);
  assert.strictEqual(f.free, 1, 'Mahesh sits on nothing; the driver who left and the archived one are nobody\'s to fill a seat');
});
test('tonight\'s gate state is TONIGHT\'s: last night\'s release does not read as done tonight', () => {
  const r = Tonight.rows(CACHE, NOW), by = {}; r.forEach((x) => { by[x.busId] = x; });
  assert.strictEqual(by.b3.gate, 'none', 'b3 was released on the 5th, not tonight');
  assert.strictEqual(by.b4.gate, 'released');
  const c = Tonight.currentCheck([{ id: 'x', busId: 'b9', date: '2026-12-06', startedAt: NOW - 19 * HR, status: 'open' }], 'b9', NOW);
  assert.ok(c, 'a check started 19 hours ago is still tonight\'s (the 20-hour window)');
  assert.strictEqual(Tonight.currentCheck([{ id: 'x', busId: 'b9', date: '2026-12-06', startedAt: NOW - 21 * HR, status: 'open' }], 'b9', NOW), null);
});
test('three different empties: not loaded, nobody has decided tonight, and no buses run', () => {
  assert.strictEqual(Tonight.rows({}, NOW).state, 'loading');
  assert.strictEqual(Tonight.rows(Object.assign({}, CACHE, { nightlist: [] }), NOW).state, 'unset', 'no record is NOT "no buses run tonight"');
  assert.strictEqual(Tonight.rows(Object.assign({}, CACHE, { nightlist: [{ id: 'nl-' + TODAY_IST, date: TODAY_IST, buses: { b2: { running: false } } }] }), NOW).state, 'none');
  const ctx = ctxFor('supervisor', null, null, 'u-sup');
  assert.ok(has(draw('tonight', ctx, Object.assign({}, CACHE, { nightlist: [] })), 'Tonight’s list is not set'));
  assert.ok(has(draw('tonight', ctx, Object.assign({}, CACHE, { nightlist: [{ id: 'nl-' + TODAY_IST, date: TODAY_IST, buses: {} }] })), 'No buses run tonight'));
});
test('the Tonight screen: Add fuel is the crew manager\'s; seats and the gate head are caps; the head is not a button without gateCheck', () => {
  const cm = draw('tonight', ctxFor('crewmanager', null, null, 'u-cm'));
  assert.ok(control(cm, 'tonight-fuel') && has(cm, 'Add fuel'), 'the crew manager carries Add fuel');
  /* owner, 7 Dec: the crew manager could not add fuel while tonight's list was unset, empty or loading */
  [Object.assign({}, CACHE, { nightlist: [] }), Object.assign({}, CACHE, { nightlist: [{ id: 'nl-' + TODAY_IST, date: TODAY_IST, buses: {} }] }), {}].forEach((c, i) => {
    const d = draw('tonight', ctxFor('crewmanager', null, null, 'u-cm'), c);
    assert.ok(control(d, 'tonight-fuel') && has(d, 'Add fuel'), 'Add fuel is there whatever the list says (case ' + i + ')');
  });
  assert.ok(control(cm, 'tonight-seats'), 'and holds assignDriver: the seats are buttons');
  assert.ok(!control(cm, 'tonight-gate'), 'the crew manager does not hold gateCheck: the bus head is not a button');
  assert.ok(has(cm, 'fl-gpill'), 'gate badges still show');
  const sup = draw('tonight', ctxFor('supervisor', null, null, 'u-sup'));
  assert.ok(control(sup, 'tonight-gate') && control(sup, 'tonight-seats'));
  assert.ok(!control(sup, 'tonight-fuel'), 'the supervisor adds fuel from Fleet, not here');
  const driver = draw('tonight', ctxFor('driver', null, null, 'u-m1'));
  assert.ok(!control(driver, 'tonight-gate') && !control(driver, 'tonight-seats') && !control(driver, 'tonight-fuel'));
  assert.ok(!has(driver, 'data-act="flSeat"'), 'without assignDriver a seat is not a button');
});
test('who is free for a seat: the right role, active, and on no bus that runs tonight (spec 7.5.5)', () => {
  assert.deepStrictEqual(Tonight.freeList(CACHE, NOW, 'b3', 'd2').map((p) => p.name), ['Mahesh']);
  assert.deepStrictEqual(Tonight.freeList(CACHE, NOW, 'b3', 'con').map((p) => p.name), ['Pappu']);
});
test('filling a seat writes v2\'s three records: the person, an appended duty-log row (no `by`), the bus\'s v1 field only for a role that may write a bus', async () => {
  DBX.stores = { drivers: {}, buses: {}, dutylog: {} }; DBX.puts = [];
  drivers.forEach((d) => { DBX.stores.drivers[d.id] = JSON.parse(JSON.stringify(d)); });
  buses.forEach((b) => { DBX.stores.buses[b.id] = JSON.parse(JSON.stringify(b)); });
  const sup = ctxFor('supervisor', null, null, 'u-sup'), cm = ctxFor('crewmanager', null, null, 'u-cm');
  assert.strictEqual(await Tonight.fillSeat(cm, 'b3', 'con', 'd5'), true);
  const stores = DBX.puts.map((p) => p.store);
  assert.deepStrictEqual(stores, ['drivers', 'dutylog'], 'the crew manager may not write a bus: it would come back refused every time');
  const person = DBX.puts[0].obj, log = DBX.puts[1].obj;
  assert.deepStrictEqual([person.busId, person.driverSlot], ['b3', null], 'the conductor has no slot');
  assert.strictEqual(log.reason, 'assign');
  assert.ok(!('by' in log), 'the server stamps who, a client\'s `by` would be refused');
  assert.deepStrictEqual([log.crewId, log.busId, log.regNo, log.role], ['d5', 'b3', 'UP78 CT 7433', 'conductor']);
  DBX.puts = [];
  assert.strictEqual(await Tonight.fillSeat(sup, 'b3', 'd2', 'd4'), true);
  assert.deepStrictEqual(DBX.puts.map((p) => p.store), ['drivers', 'dutylog'], 'Driver 2 has no field on `buses` and none is invented');
  assert.strictEqual(DBX.puts[0].obj.driverSlot, 2);
  DBX.puts = [];
  await Tonight.fillSeat(sup, 'b3', 'd1', 'd4');
  assert.strictEqual(DBX.puts[1].obj.reason, 'seat-taken', 'somebody was in Driver 1: it is a takeover, a different row in the history');
  assert.deepStrictEqual(DBX.puts.map((p) => p.store), ['drivers', 'dutylog', 'buses']);
  assert.strictEqual(DBX.puts[2].obj.driverCrew, 'Mahesh');
});
test('emptying a seat: the person\'s bus and slot to null, one log row with no bus', async () => {
  DBX.puts = [];
  assert.strictEqual(await Tonight.emptySeat(ctxFor('crewmanager', null, null, 'u-cm'), 'b2', 'con', 'd2'), true);
  assert.deepStrictEqual([DBX.puts[0].obj.busId, DBX.puts[0].obj.driverSlot], [null, null]);
  assert.deepStrictEqual([DBX.puts[1].obj.busId, DBX.puts[1].obj.reason], [null, 'seat-taken']);
});
test('the list sheet writes ONE Night.setRunning per bus whose state changed, and leaves the others\' entries as read', async () => {
  DBX.stores = { nightlist: { ['nl-' + TODAY_IST]: JSON.parse(JSON.stringify(nightlist[0])) } }; DBX.puts = [];
  await Night.setRunning(TODAY_IST, 'b1', true);
  await Night.setRunning(TODAY_IST, 'b2', false);
  const rec = DBX.stores.nightlist['nl-' + TODAY_IST];
  assert.deepStrictEqual(rec.buses.b1, { running: true }, 'the entry carries `running` and nothing else: no client `at`');
  assert.deepStrictEqual(rec.buses.b2, { running: false }, 'unticked is a real `false`, not an absence');
  assert.deepStrictEqual(rec.buses.b3, { running: true }, 'an untouched bus is copied through');
  assert.strictEqual(rec.date, TODAY_IST);
});

/* the gate check */

test('the ten items: a pass without the photo it needs is not answered; a problem without a note is not either', () => {
  assert.strictEqual(Tonight.GATE_ITEMS.length, 10);
  assert.deepStrictEqual(Tonight.GATE_ITEMS.filter((i) => i.photo).map((i) => i.k), ['ac', 'blankets', 'cabin']);
  const pass = {}; Tonight.GATE_ITEMS.forEach((i) => { pass[i.k] = { ok: true, photo: i.photo ? 'https://x/p.jpg' : '' }; });
  assert.strictEqual(Tonight.outcome(pass).verdict, 'pass');
  const noPhoto = JSON.parse(JSON.stringify(pass)); noPhoto.ac.photo = '';
  assert.deepStrictEqual([Tonight.outcome(noPhoto).verdict, Tonight.outcome(noPhoto).answered], ['incomplete', 9]);
  const failNoNote = JSON.parse(JSON.stringify(pass)); failNoNote.water = { ok: false, note: '  ' };
  assert.strictEqual(Tonight.outcome(failNoNote).verdict, 'incomplete');
  const fail = JSON.parse(JSON.stringify(pass)); fail.water = { ok: false, note: 'two bottles short' };
  assert.deepStrictEqual([Tonight.outcome(fail).verdict, Tonight.outcome(fail).failed], ['fail', ['water']]);
  assert.strictEqual(Tonight.outcome({}).verdict, 'incomplete');
});
test('the gate check is created as v2 creates it: a hosted selfie, a driver crewed to THIS bus, no userId, no decision', () => {
  const bus = buses[1], crew = drivers[0];
  const p = Tonight.payload(bus, crew, 'https://x/selfie.jpg', { at: NOW, onDutyBoard: true });
  assert.deepStrictEqual(Object.keys(p).sort(), ['busId', 'date', 'driverId', 'driverName', 'faceVerified', 'id', 'items', 'lat', 'lng', 'onDutyBoard', 'regNo', 'selfie', 'startedAt', 'status']);
  assert.deepStrictEqual([p.status, p.date, p.regNo, p.driverId, p.faceVerified], ['open', TODAY_IST, 'RJ14 PA 4161', 'd1', false]);
  assert.ok(!('userId' in p) && !('decision' in p), 'only the token knows who ran it');
  assert.strictEqual(Tonight.payload(bus, crew, 'data:image/jpeg;base64,AAAA', {}), null, 'bytes in a record can never be patched out');
  assert.strictEqual(Tonight.payload(bus, crew, '', {}), null, 'no photo, no check');
  assert.strictEqual(Tonight.payload(buses[2], crew, 'https://x/s.jpg', {}), null, 'the driver is not crewed to that bus: the server refuses it');
});
test('go or hold: every other field as read, the status and the reason; the sheet opens for the runner and for a decider', () => {
  const c = { id: 'gc9', busId: 'b2', status: 'awaiting', userId: 'u-sup', items: { ac: { ok: false, note: 'warm' } }, startedAt: 5 };
  const d = Tonight.decisionOf(c, 'go', 'fixed at Mathura');
  assert.deepStrictEqual([d.status, d.decision.reason, d.busId, d.startedAt, d.userId], ['approved', 'fixed at Mathura', 'b2', 5, 'u-sup']);
  assert.strictEqual(Tonight.decisionOf(c, 'hold', 'x').status, 'held');
  const awaiting = Object.assign({}, CACHE, { gatechecks: [Object.assign({}, c, { date: TODAY_IST, startedAt: NOW - HR, updatedAt: NOW - 30 * MIN })] });
  const mine = reg.sheets.gate({ busId: 'b2' }, ctxFor('supervisor', null, awaiting, 'u-sup'));
  const theirs = reg.sheets.gate({ busId: 'b2' }, ctxFor('owner', null, awaiting, 'u-own'));
  assert.ok(mine && theirs, 'the sheet opens');
  assert.ok(reg.controls.gate.gateDecide && reg.controls.gate.gateCheck, 'both caps have a control');
});

/* ------------------------------------------------------------------ 4. the mechanic's My work */

const mine = (id, over) => Object.assign({}, jobcards.filter((j) => j.id === id)[0], over || {});

test('my work: up next -- the high-priority card of mine first, and only the cards I am on', () => {
  const s = My.state(CACHE, 'u-m1', { now: NOW });
  assert.strictEqual(s.kind, 'upnext');
  assert.strictEqual(s.hero.id, 'j1', 'j1 is high priority, j3 is older but not urgent');
  assert.deepStrictEqual(s.next.map((c) => c.id), ['j3']);
  assert.ok(!s.next.some((c) => c.id === 'j2') && s.hero.id !== 'j2', 'Imran\'s card is not mine');
});
test('my work: working on -- a started card is the hero; two on it, and the others wait under Next', () => {
  const s = My.state(CACHE, 'u-m2', { now: NOW });
  assert.strictEqual(s.kind, 'working');
  assert.strictEqual(s.hero.id, 'j2');
  assert.deepStrictEqual(s.next.map((c) => c.id), ['j3']);
});
test('my work: finished -- the card I marked done stays the hero until I ask for the next, then it is Done today', () => {
  const marked = Object.assign({}, CACHE, { jobcards: jobcards.map((j) => j.id === 'j1' ? Object.assign({}, j, { startAt: NOW - 3 * HR, completeAt: NOW - 5 * MIN }) : j) });
  let s = My.state(marked, 'u-m1', { now: NOW, finished: 'j1' });
  assert.deepStrictEqual([s.kind, s.hero.id], ['finished', 'j1']);
  assert.strictEqual(s.hasNext, true, '"Show the next job" is offered when there is one');
  s = My.state(marked, 'u-m1', { now: NOW });
  assert.deepStrictEqual([s.kind, s.hero.id], ['upnext', 'j3'], 'asked for the next: it is j3');
  assert.ok(s.done.some((d) => d.card.id === 'j1' && d.signed === false), 'and j1 waits for the supervisor under Done today');
});
test('my work: nothing assigned -- and a card away for repair is not on a mechanic\'s list', () => {
  const s = My.state(CACHE, 'u-m3', { now: NOW });
  assert.deepStrictEqual([s.kind, s.hero, s.next.length, s.done.length], ['none', null, 0, 0]);
  const away = Object.assign({}, CACHE, { jobcards: [mine('j3', { outside: true })] });
  assert.strictEqual(My.state(away, 'u-m1', { now: NOW }).kind, 'none');
});
test('done today lists what is closed today (signed off or not) and what I finished, newest first', () => {
  const s = My.state(CACHE, 'u-m1', { now: NOW });
  assert.deepStrictEqual(s.done.map((d) => [d.card.id, d.signed]), [['j5', false]], 'j6 was signed off yesterday');
});
test('"Need a part" is drawn to a mechanic by role (as the job sheet does) and to others only with `requestPart`; the hero says "Asked the store" once a request is open', () => {
  const working = Object.assign({}, CACHE, { jobcards: jobcards.map((j) => j.id === 'j1' ? Object.assign({}, j, { startAt: NOW - HR }) : j) });
  const without = draw('mywork', ctxFor('mechanic', null, null, 'u-m1'), working);
  assert.ok(has(without, 'Working on') && has(without, 'data-act="flDone"'), 'the working hero has Done');
  /* A mechanic does not hold requestPart (v2/caps.js is not changed): v2 and the job sheet allow him by role, so My work
     must too. This test used to assert the opposite and so pinned the bug that hid the button from the one role it is for. */
  assert.ok(has(without, 'Need a part') && has(without, 'data-act="flPart"') && control(without, 'mywork-part'), 'a mechanic is offered Need a part by role');
  const noRole = draw('mywork', ctxFor('mechanic', { role: 'supervisor', can: heldOnly([]) }, null, 'u-m1'), working);
  assert.ok(!has(noRole, 'Need a part') && !control(noRole, 'mywork-part'), 'a non-mechanic without requestPart gets no button that can only fail');
  const withCap = draw('mywork', ctxFor('mechanic', { role: 'supervisor', can: heldOnly(['requestPart']) }, null, 'u-m1'), working);
  assert.ok(has(withCap, 'Need a part') && control(withCap, 'mywork-part'));
  const asked = Object.assign({}, CACHE, { jobcards: jobcards.map((j) => j.id === 'j3' ? Object.assign({}, j, { startAt: NOW - HR, assignees: [{ userId: 'u-m1', task: '' }] }) : j.id === 'j1' ? Object.assign({}, j, { status: 'done', closedAt: NOW }) : j) });
  assert.ok(has(draw('mywork', ctxFor('mechanic', { can: heldOnly(['requestPart']) }, null, 'u-m1'), asked), 'Asked the store'));
});
test('the four hero states are drawn: Up next with the big start button, Finished with its sentence, None with its empty', () => {
  My.view.finished = null; My.view.q = '';
  const up = draw('mywork', ctxFor('mechanic', null, null, 'u-m1'));
  assert.ok(has(up, 'Up next') && has(up, 'I have started') && has(up, 'High priority') && has(up, 'XX00 RR 0102'));
  assert.ok(has(up, 'Next (1)') && has(up, 'Done today (1)') && has(up, 'Signed off') === false && has(up, 'Waiting for sign-off'));
  const none = draw('mywork', ctxFor('mechanic', null, null, 'u-m3'));
  assert.ok(has(none, 'No job for you right now') && has(none, 'The supervisor will put your name on one.') && has(none, 'Nothing else for you') && has(none, 'Nothing finished today yet.'));
  const fin = Object.assign({}, CACHE, { jobcards: [mine('j1', { startAt: NOW - 3 * HR, completeAt: NOW - 5 * MIN })] });
  const f = draw('mywork', ctxFor('mechanic', null, null, 'u-m1'), fin);
  assert.ok(has(f, 'Finished') && has(f, 'The supervisor closes it.'));
  assert.ok(!has(f, 'Show the next job'), 'nothing else to show');
});
test('the mechanic\'s screen never draws another mechanic\'s card', () => {
  const html = draw('mywork', ctxFor('mechanic', null, null, 'u-m1'));
  assert.ok(!has(html, 'RJ14 PA 4161') && !has(html, 'radiator leak'), 'j2 is Imran\'s');
});

/* ------------------------------------------------------------------ 5. the rest */

test('every screen and sheet declares a control for each cap it draws', () => {
  assert.deepStrictEqual(Object.keys(reg.screens.yard.controls).sort(), ['addJob', 'outsideJob', 'viewJobs']);
  assert.deepStrictEqual(Object.keys(reg.screens.tonight.controls).sort(), ['addFuel', 'assignDriver', 'gateCheck']);
  assert.deepStrictEqual(Object.keys(reg.screens.mywork.controls), ['requestPart', 'viewJobs']);
  assert.ok(reg.controls.newJob.writeBusOdometer, 'the odometer-broken switch is writeBusOdometer\'s');
  assert.ok(reg.controls.seatPicker.assignDriver && reg.controls.nightList.assignDriver);
  Object.keys(reg.controls).forEach((n) => Object.keys(reg.controls[n]).forEach((cap) => {
    assert.ok(reg.controls[n][cap].id && reg.controls[n][cap].where, n + '.' + cap + ' names an id and where');
  }));
});
test('the screens and sheets the cut names are registered', () => {
  ['yard', 'tonight', 'mywork'].forEach((id) => assert.ok(reg.screens[id] && typeof reg.screens[id].render === 'function', 'screen ' + id));
  ['job', 'newJob', 'mechPicker', 'needPart', 'done', 'gate', 'seatPicker', 'nightList', 'yardMech'].forEach((n) => assert.ok(typeof reg.sheets[n] === 'function', 'sheet ' + n));
});
test('every word these files register has English and Hindi, and an id with this slice\'s prefix', () => {
  const ids = Object.keys(REGISTERED);
  assert.ok(ids.length > 250, 'the words were captured (' + ids.length + ')');
  ids.forEach((id) => {
    const w = REGISTERED[id];
    assert.ok(/^(fl|hAgoShort)/.test(id), id + ' is outside the slice\'s prefix');
    assert.ok(w.en && w.hi, id + ' has no ' + (w.en ? 'Hindi' : 'English'));
  });
});
test('floor.css: no hex or rgba(), only tokens that exist, and nothing the Chrome 109 floor forbids', () => {
  const css = fs.readFileSync(path.join(NEXT, 'screens', 'floor.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'a hex colour');
  assert.ok(!/rgba?\(/.test(css), 'an rgb() literal');
  assert.ok(!/(^|[\s;{])inset\s*:/.test(css), 'inset shorthand');
  assert.ok(!/oklch|color-mix/.test(css));
  const tokens = fs.readFileSync(path.join(NEXT, 'tokens.css'), 'utf8');
  const used = {}; css.replace(/var\((--[a-z0-9-]+)/g, (m, n) => { used[n] = 1; return m; });
  Object.keys(used).forEach((n) => assert.ok(tokens.indexOf(n + ':') >= 0, n + ' is not a token'));
  /* every fl- class the markup uses has a rule, so nothing is drawn unstyled */
  const missing = {};
  ['yard.js', 'jobcard.js', 'tonight.js', 'mywork.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(NEXT, 'screens', f), 'utf8');
    src.replace(/class="([^"]*)"/g, (m, cl) => { cl.split(/\s+/).forEach((c) => { if (/^fl-[a-z0-9-]+$/.test(c) && css.indexOf('.' + c) < 0) missing[c] = 1; }); return m; });
  });
  assert.deepStrictEqual(Object.keys(missing), [], 'classes with no rule');
});

runAll();
