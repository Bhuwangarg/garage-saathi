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
 *   - the camera on a job card is given to no role whose photo the server refuses, all eight asked (next_server_roles.js)
 *   - while the first copy of the records is arriving, nothing here is called empty and nothing is counted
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
const first = require('./next_first_copy.js');

const reg = { screens: {}, sheets: {}, controls: {} };
global.App = {
  screen(id, def) { reg.screens[id] = def; },
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; }
};
global.S = { cache: {}, user: null };
/* a fake local database: put keeps the record, get returns it, all lists a store. Night.setRunning and the seat writes
   go through it, so what is written is what the test reads back. */
const DBX = { stores: {}, puts: [], dirty: {} };
global.DB = {
  async get(store, id) { const r = (DBX.stores[store] || {})[id]; return r ? JSON.parse(JSON.stringify(r)) : undefined; },
  async put(store, obj) { (DBX.stores[store] = DBX.stores[store] || {})[obj.id] = JSON.parse(JSON.stringify(obj)); DBX.puts.push({ store, obj: JSON.parse(JSON.stringify(obj)) }); return obj; },
  async all(store) { return Object.keys(DBX.stores[store] || {}).map((k) => JSON.parse(JSON.stringify(DBX.stores[store][k]))); },
  markDirty(store) { DBX.dirty[store] = true; }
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
/* A crew manager opens a bus's job card from Diesel, and was given the camera on it although no job card is his to write:
   the photo stayed on his phone, refused (review of 22 Dec). Who may write a card is asked of the server itself. A mechanic
   and the storekeeper may, and are still given no camera: docs/v2/plan/screens-work.md 3.10. */
test('a job card gives the camera to whoever may close it and to nobody the server would refuse, for all eight roles', async () => {
  const server = require('./next_server_roles.js')(['jobcards']);
  assert.strictEqual(server.roles.length, 8, 'eight roles: ' + server.roles);
  const on = (role) => ctxFor(role, null, null, role === 'mechanic' ? 'u-m1' : 'u-' + role);
  const camera = (role) => /data-photo="(before|after)Photos"/.test(reg.sheets.job({ id: 'j1' }, on(role)).body);
  const given = server.roles.filter(camera);
  assert.deepStrictEqual(given.filter((r) => !server.takes(r, ['jobcards'])), [], 'given a camera whose photo the server refuses');
  assert.deepStrictEqual(given, ['owner', 'supervisor'], 'the two who close a card');
  /* and a picture that comes back from a camera all the same is kept on the card for those two and nobody else */
  const was = { url: global.URL.createObjectURL, off: global.URL.revokeObjectURL, img: global.Image, doc: global.document, patch: global.DB.patch };
  const kept = [];
  try {
    global.URL.createObjectURL = () => 'blob:photo'; global.URL.revokeObjectURL = () => {};
    global.Image = function () { const i = this; i.width = i.height = 10; Object.defineProperty(i, 'src', { set() { setImmediate(() => i.onload()); } }); };
    global.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,eA==' }) };
    for (const role of server.roles) {
      const row = JSON.parse(JSON.stringify(jobcards[0])), listeners = {};
      global.DB.patch = async (store, id, fn) => { if (fn(row) === false) return null; kept.push(role); return row; };
      const el = { addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); }, contains: () => true, querySelector: () => null, appendChild() {} };
      reg.sheets.job({ id: 'j1' }, on(role)).onOpen({ el, update() {}, close() {} });
      const box = { files: [{}], value: 'x', getAttribute: (k) => (k === 'data-photo' ? 'afterPhotos' : null) };
      listeners.change.forEach((fn) => fn({ target: box }));
      for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r));
    }
  } finally {
    global.URL.createObjectURL = was.url; global.URL.revokeObjectURL = was.off; global.Image = was.img; global.document = was.doc;
    if (was.patch) global.DB.patch = was.patch; else delete global.DB.patch;
  }
  assert.deepStrictEqual(kept, ['owner', 'supervisor'], 'whose photo is put on the card');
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
  /* crew-hazri: the night decides, not the old 20-hour window, which carried a 01:00 check into the next evening. This
     file runs without hazri.js, so the night is the calendar day; the 06:00 boundary is in test_next_hazri_tonight.js. */
  const x = { id: 'x', busId: 'b9', date: '2026-12-06', startedAt: NOW - 21 * HR, status: 'open' };
  assert.strictEqual(Tonight.currentCheck([x], 'b9', NOW), null, 'started on the night before');
  assert.ok(Tonight.currentCheck([Object.assign({}, x, { night: TODAY_IST })], 'b9', NOW), 'the server\'s stamp says tonight');
  assert.strictEqual(Tonight.currentCheck([Object.assign({}, x, { startedAt: NOW, night: '2026-12-06' })], 'b9', NOW), null, 'and the stamp is over the phone\'s clock');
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

/* A GO OR A HOLD IS ABOUT THE CHECK THE PERSON LOOKED AT (the amendment of 22 Dec): the sending this sheet last drew.
   The sheet paints from the screens' copy on a tap and not when a sync lands, so by the tap the check may have been held
   by somebody else, checked again and sent again with other items failing, and still be "waiting". */
const SENT = { first: NOW - 2 * HR, again: NOW - 10 * MIN };
const ALLOK = {}; Tonight.GATE_ITEMS.forEach((i) => { ALLOK[i.k] = { ok: true, photo: i.photo ? '/uploads/x.jpg' : '', note: '' }; });
const waiting = (over) => Object.assign({ id: 'gc-w', busId: 'b2', date: TODAY_IST, userId: 'u-sup', status: 'awaiting', sentAt: SENT.first, startedAt: NOW - 3 * HR,
  updatedAt: NOW - 2 * HR, items: Object.assign({}, ALLOK, { ac: { ok: false, note: 'not cold', photo: '' } }) }, over || {});
const waitingAgain = (over) => waiting(Object.assign({ sentAt: SENT.again, updatedAt: NOW - 10 * MIN, items: Object.assign({}, ALLOK, { tyres: { ok: false, note: 'rear left worn', photo: '' } }) }, over || {}));
/* the gate sheet as it lies on the page: its body, its footer, the reason box while the body holds one, and clicks through Kit.on */
function gateOn(was) {
  const cache = Object.assign({}, CACHE, { gatechecks: [was] });
  let click = null;
  const r = { closed: 0, brought: 0, html: '', cache };
  const scroller = { scrollTop: 0 }, act = { className: '', innerHTML: '', parentNode: { removeChild() { act.innerHTML = ''; } } };
  let box = null;
  const el = {
    isConnected: true, addEventListener: (type, fn) => { if (type === 'click') click = fn; }, contains: () => true,
    querySelector: (sel) => (sel === '.k-sheet-body' ? scroller : sel === '.k-sheet-act' ? act : sel === '#fl-g-reason' ? box : null)
  };
  r.handle = { el, close: () => { r.closed++; el.isConnected = false; }, update: (html) => {
    r.html = html;
    const m = /<textarea[^>]*id="fl-g-reason"[^>]*>([^<]*)<\/textarea>/.exec(html);
    box = m ? { value: m[1], scrollIntoView: () => { r.brought++; } } : null;
  } };
  /* v2/cache.js load(): a store is read again only when it is marked, and what another tab's pull wrote marks nothing here */
  DBX.dirty = {};
  r.ctx = ctxFor('owner', { load: (names) => { if (names.indexOf('gatechecks') >= 0 && DBX.dirty.gatechecks) cache.gatechecks = Object.values(DBX.stores.gatechecks); return Promise.resolve(); } }, cache, 'u-own');
  r.foot = () => act.innerHTML;
  r.box = () => box;
  r.scroller = scroller;
  /* a tap on the button the footer holds for this act (and choice); a footer without it is a tap that cannot be made */
  r.tap = (name, args) => {
    const m = new RegExp('<button[^>]*data-act="' + name + '"' + (args ? '[^>]*data-args="' + args + '"' : '') + '[^>]*>').exec(act.innerHTML);
    assert.ok(m, 'the footer has no ' + name + (args ? ' ' + args : '') + ': ' + act.innerHTML.replace(/<[^>]*>/g, '|'));
    const a = {}; m[0].replace(/([a-z-]+)="([^"]*)"/g, (x, k, v) => { a[k] = v; return x; });
    const b = { getAttribute: (k) => (k in a ? a[k] : null), setAttribute: (k, v) => { a[k] = String(v); }, removeAttribute: (k) => { delete a[k]; },
      closest: (sel) => (sel === '[data-act]' ? b : null), parentElement: null, nextElementSibling: null, classList: { add() {}, remove() {}, contains: () => false }, addEventListener() {}, removeEventListener() {} };
    click({ target: b });
    return b;
  };
  r.spec = reg.sheets.gate({ busId: 'b2' }, r.ctx);
  r.spec.onOpen(r.handle);
  return r;
}
async function withToasts(fn) {
  const was = Kit.toast, said = [];
  Kit.toast = (x) => { said.push(x); };
  try { await fn(said); } finally { Kit.toast = was; }
}
const inDb = (c) => { DBX.stores.gatechecks = { [c.id]: JSON.parse(JSON.stringify(c)) }; };
const settled = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
const ONE_TRIP = 'AC is fine for one trip';
const saysAgain = (r) => has(r.html, Kit.esc(W.t('gateSentAgain')));

test('go or hold in Tonight is about the sending the sheet last drew; sent again since, nothing is written and the sheet says so over the check as it now stands', async () => {
  for (const v of ['go', 'hold']) await withToasts(async (said) => {
    inDb(waiting());
    const r = gateOn(waiting());
    assert.ok(has(r.html, 'not cold') && !saysAgain(r), 'the sheet opens on the first sending');
    r.tap('gDecide', v);
    r.box().value = ONE_TRIP;
    r.scroller.scrollTop = 900;
    inDb(waitingAgain());
    r.tap('gDecideSave'); await settled();
    assert.deepStrictEqual(r.ctx.writes.map((w) => w.obj.status), [], v + ' was written over a sending nobody here has read');
    assert.strictEqual(r.closed, 0, 'the sheet stays, to decide on');
    assert.ok(saysAgain(r), v + ': the sheet does not say the check was sent again: ' + r.html.slice(0, 300));
    assert.ok(has(r.html, 'rear left worn') && !has(r.html, 'not cold'), v + ': the sheet does not show what fails now');
    assert.strictEqual(r.scroller.scrollTop, 0, 'what it says is at the top, and the sheet is drawn from there');
    /* a decision on the new sending starts from the two buttons, and goes */
    r.tap('gDecide', v);
    assert.ok(saysAgain(r), 'the sentence stays while the sheet is open');
    assert.strictEqual(r.box().value, ONE_TRIP, 'what was typed as the reason is still there');
    assert.strictEqual(r.brought, 1, 'the reason typed for the first sending is in the box, under ten items, and is not brought into view');
    /* emptied, it stays empty: what was typed before does not come back under "write the reason" */
    r.box().value = '';
    r.tap('gDecideSave'); await settled();
    assert.deepStrictEqual([r.ctx.writes.length, has(r.html, Kit.esc(W.t('flGReasonNeeded'))), r.box().value], [0, true, ''], 'an emptied reason came back');
    r.box().value = ONE_TRIP;
    r.tap('gDecideSave'); await settled();
    assert.deepStrictEqual(r.ctx.writes.map((w) => [w.obj.status, w.obj.sentAt, w.obj.items.tyres.ok, w.obj.decision.reason]),
      [[v === 'go' ? 'approved' : 'held', SENT.again, false, ONE_TRIP]], 'the decision on the new sending is written, once');
    assert.deepStrictEqual([r.closed, said], [1, [W.t(v === 'go' ? 'flGDecidedGo' : 'flGDecidedHold', ['RJ14 PA 4161'])]]);
  });
});
test('Tonight: a sync that brought the new sending under the open sheet is said at the first tap, before any reason is asked for', async () => {
  await withToasts(async () => {
    inDb(waitingAgain());
    const r = gateOn(waiting());
    r.cache.gatechecks = [waitingAgain()];                  // the pull landed; the sheet still shows the first sending
    assert.ok(has(r.html, 'not cold'));
    r.tap('gDecide', 'go');
    assert.ok(saysAgain(r) && has(r.html, 'rear left worn'), 'Allow out on the check as it was turned into Allow out on the check as it is, without a word: ' + r.html.slice(0, 200));
    assert.strictEqual(r.box(), null, 'and it asks for the reason of a decision nobody has made on this check');
    /* the desk draws the sheet again from its first spec when it comes back to the top of the pane (desk.js showTop) */
    const d = gateOn(waiting());
    d.cache.gatechecks = [waitingAgain()];
    d.spec.onOpen(d.handle);
    assert.ok(saysAgain(d), 'drawn again on the desk, it does not say so');
    /* another check of the same bus, started by somebody else, in the place of the one they read */
    const o = gateOn(waiting());
    o.cache.gatechecks = [waiting(), waitingAgain({ id: 'gc-w2', userId: 'u-mgr', startedAt: NOW - HR })];
    o.tap('gDecide', 'go');
    assert.ok(saysAgain(o) && has(o.html, 'rear left worn') && o.box() === null, 'a second check of this bus took the place of the one on the sheet, without a word');
    /* only to somebody who decides: the one who ran the check sent it again themselves */
    const own = gateOn(waiting({ userId: 'u-own' }));
    own.cache.gatechecks = [waitingAgain({ userId: 'u-own' })];
    own.scroller.scrollTop = 300;
    own.spec.onOpen(own.handle);
    assert.deepStrictEqual([saysAgain(own), own.scroller.scrollTop], [false, 300], 'the person who ran the check is told their own sending changed');
    /* and only while there is something to decide */
    r.cache.gatechecks = [waitingAgain({ status: 'approved', decision: { reason: 'one trip' } })];
    r.tap('gDecide', 'go');
    assert.ok(!saysAgain(r) && !/data-act="gDecide/.test(r.foot()), 'decided by somebody else since, and the sheet still says "then decide"');
  });
});
test('Tonight: a sending with no time equals only another with none; a check no longer waiting is said to be decided; a decision tapped twice is one', async () => {
  const NONE = [undefined, null];
  const pair = async (a, b, then) => withToasts(async (said) => {
    inDb(waiting({ sentAt: a }));
    const r = gateOn(waiting({ sentAt: a }));
    r.tap('gDecide', 'go');
    r.box().value = ONE_TRIP;
    inDb(b);
    r.tap('gDecideSave'); await settled();
    then(r, said);
  });
  for (const a of NONE) for (const b of NONE) await pair(a, waiting({ sentAt: b }), (r) => assert.strictEqual(r.ctx.writes.length, 1, 'two copies with no sentAt (' + a + ', ' + b + ') are the same sending'));
  for (const [a, b] of [[null, SENT.again], [undefined, SENT.again], [SENT.first, null], [SENT.first, undefined]]) {
    await pair(a, waitingAgain({ sentAt: b }), (r) => { assert.strictEqual(r.ctx.writes.length, 0, 'sentAt ' + a + ' and ' + b + ' were taken for the same sending'); assert.ok(saysAgain(r)); });
  }
  /* it closed without a word: the person who tapped Allow out had no way to know it was not their decision */
  await pair(SENT.first, waiting({ status: 'held', decision: { reason: 'fix the AC' } }), (r, said) => {
    assert.deepStrictEqual([r.ctx.writes.length, r.closed, said], [0, 1, [W.t('n4Gone')]], 'decided by somebody else: said in the Inbox\'s words, and closed');
  });
  /* the sheet closed straight after the tap: there is nothing left to draw on, and they are told all the same */
  await withToasts(async (said) => {
    inDb(waiting());
    const r = gateOn(waiting());
    r.tap('gDecide', 'go');
    r.box().value = ONE_TRIP;
    inDb(waitingAgain());
    r.tap('gDecideSave'); r.handle.close(); await settled();
    assert.deepStrictEqual([r.ctx.writes.length, saysAgain(r), said], [0, false, [W.t('gateSentAgain')]], 'tapped and closed, and nobody says it was not saved');
  });
  /* the second tap of a double tap finds the check decided -- by the first: it is not told so */
  await withToasts(async (said) => {
    inDb(waiting());
    const r = gateOn(waiting());
    r.ctx.write = (store, obj) => { r.ctx.writes.push({ store, obj }); inDb(obj); return Promise.resolve(obj); };
    r.tap('gDecide', 'hold');
    r.box().value = ONE_TRIP;
    r.tap('gDecideSave'); r.tap('gDecideSave'); await settled();
    assert.deepStrictEqual([r.ctx.writes.length, r.closed, said], [1, 1, [W.t('flGDecidedHold', ['RJ14 PA 4161'])]], 'tapped twice: ' + JSON.stringify(said));
    /* and one that could not be saved can be tapped again */
    inDb(waiting());
    const f = gateOn(waiting());
    let fail = true; said.length = 0;
    f.ctx.write = (store, obj) => { if (fail) return Promise.reject(new Error('disk')); f.ctx.writes.push({ store, obj }); return Promise.resolve(obj); };
    f.tap('gDecide', 'hold');
    f.box().value = ONE_TRIP;
    f.tap('gDecideSave'); await settled();
    assert.deepStrictEqual([f.closed, said], [0, [W.t('flGNotSaved')]]);
    fail = false;
    f.tap('gDecideSave'); await settled();
    assert.strictEqual(f.ctx.writes.length, 1, 'the second try is written');
  });
  delete DBX.stores.gatechecks;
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

/* ------------------------------------------------------------------ the first copy of the records is still arriving */

const NONE = { jobcards: [], buses: [], users: [], drivers: [], attendance: [], parts: [] };

test('my work while the first copy is arriving: a mechanic whose cards have not come is not told that there is no job for him, nor that he has not checked in', () => {
  const draws = (cache) => (over) => draw('mywork', ctxFor('mechanic', over, cache, 'u-m1'), cache);
  first.bothWays(draws(NONE), { whole: () => [W.t('flMNoneTitle'), W.t('flMNoneSub'), W.t('flMNothingElse'), W.t('flMNothingDone'), W.t('flMNext', [0]), W.t('flMDoneToday', [0]), W.t('flMEyeOut', ['Suresh'])] });
  /* the cards that have come are his: they are drawn, and what they are not yet is counted */
  const some = Object.assign({}, NONE, { jobcards: [mine('j1'), mine('j3'), mine('j5')], buses, users });
  first.bothWays(draws(some), {
    drawn: () => ['XX00 RR 0102', 'clutch slipping', 'UP78 CT 7433', 'MH12 DE 3094'],
    whole: () => [W.t('flMNext', [1]), W.t('flMDoneToday', [1]), W.t('flMEyeOut', ['Suresh'])]
  });
  /* what he looks for and is not among them may only not have come */
  My.view.q = 'zebra';
  try { first.bothWays(draws(some), { whole: () => [W.t('flMNoMatch')] }); } finally { My.view.q = ''; }
  /* more than fit: the way to all of them is there, and how many there are is not said of half */
  const lots = Object.assign({}, some, { jobcards: Array.from({ length: 12 }, (x, n) => mine('j1', { id: 'lots-' + n, startAt: null })) });
  first.bothWays(draws(lots), { whole: () => [W.t('flMSeeAll', [11])] });
  assert.ok(has(draws(lots)({ arriving: () => 'Loading' }), 'data-act="flSeeAll">See all<'));
  /* his check-in has come: it is said */
  global.Profile = { state: () => ({ checkedIn: true, at: NOW - 2 * HR }) };
  try { first.bothWays(draws(NONE), { drawn: () => [W.t('flMEyeIn', ['Suresh', '18:30'])], silent: true }); } finally { delete global.Profile; }
});
test('the Yard while the first copy is arriving: no "0 buses in the workshop", no "No buses standing", no open jobs counted for a mechanic', () => {
  const draws = (cache) => (over) => draw('yard', ctxFor('supervisor', over, cache, 'u-sup'), cache);
  first.bothWays(draws(NONE), { whole: () => [W.t('flYSub', [0]), W.t('flYEmptyYard'), W.t('flYChipNot') + ' 0', W.t('flYChipStarted') + ' 0', W.t('flYChipPart') + ' 0', W.t('flYNoMech')] });
  const some = Object.assign({}, NONE, { jobcards: jobcards.filter((c) => c.id === 'j1' || c.id === 'j3'), buses, users });
  first.bothWays(draws(some), {
    drawn: () => ['XX00 RR 0102', 'UP78 CT 7433', 'Suresh', 'Imran', 'Mukesh'],
    whole: () => [W.t('flYSub', [2]), W.t('flYChipNot') + ' 2', W.t('flYChipPart') + ' 1', W.t('flYOpenOne'), W.t('flYOpenN', [2]), W.t('flYOpenN', [0])]
  });
});
test('a mechanic\'s cards, and a job card opened from a link, while the first copy is arriving: neither "No open cards" nor "not on this device"', () => {
  const sheet = (name, args, cache, uid) => (over) => { const s = reg.sheets[name](args, ctxFor('supervisor', over, cache, uid || 'u-sup')); return s.title + ' ' + (s.sub || '') + ' ' + s.body; };
  const some = Object.assign({}, NONE, { jobcards: [jobcards[0]], users, buses });
  first.bothWays(sheet('yardMech', { id: 'u-m3' }, some), { whole: () => [W.t('flYMechNone')], drawn: () => ['Mukesh'] });
  first.bothWays(sheet('yardMech', { id: 'u-m1' }, some), { drawn: () => ['Suresh', 'XX00 RR 0102'] });
  first.bothWays(sheet('job', { id: 'j1' }, NONE), { whole: () => [W.t('flJNotFound')] });
});

/* ------------------------------------------------------------------ a poor repair goes back (follow-up UI section 1) */

/* the two sentences the job card borrows: inbox.js registers them, and is not loaded here */
realRegister.call(global.W, {
  n4NotSaved: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश करें।' },
  n4SavedPhone: { en: 'Saved on this phone. It will send when there is a signal.', hi: 'इस फ़ोन पर सेव हुआ। सिग्नल मिलने पर चला जाएगा।' }
});

const closedCard = (over) => Object.assign({}, jobcards[0], {
  status: 'verified', enterAt: NOW - 9 * DAY, createdAt: NOW - 9 * DAY, startAt: NOW - 8 * DAY, completeAt: NOW - 7 * DAY, outAt: NOW - 5 * DAY,
  closedAt: NOW - 6 * DAY, closedBy: 'u-sup', verifiedBy: 'u-own', verifiedAt: NOW - 6 * DAY + HR, labourHours: 3, _closedHere: 'u-sup',
  beforePhotos: ['b1', 'b2'], afterPhotos: ['a1', 'a2']
}, over || {});
const sentCard = (over) => { const c = closedCard(over); Job.sendBack(c, 'clutch still slips', { id: 'u-sup' }, NOW - DAY); return c; };
const withCard = (c) => Object.assign({}, CACHE, { jobcards: [c] });

/* the sheet jobRework as a press on its button finds it */
function reworkOn(card, typed, ctxOver) {
  DBX.stores = { jobcards: { [card.id]: JSON.parse(JSON.stringify(card)) } };
  let click = null;
  const box = { value: typed }, err = { hidden: true }, word = { textContent: '' }, attrs = { 'data-act': 'rwSave' }, r = { closed: 0, box, err };
  const b = { getAttribute: (k) => (k in attrs ? attrs[k] : null), setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: (k) => { delete attrs[k]; },
    closest: () => b, parentElement: null, querySelector: () => word };
  const el = { addEventListener: (type, fn) => { if (type === 'click') click = fn; }, contains: () => true, querySelector: (s) => (s === '#fl-rw' ? box : err) };
  r.ctx = ctxFor('supervisor', ctxOver, withCard(card), 'u-sup');
  r.spec = reg.sheets.jobRework({ id: card.id }, r.ctx);
  r.spec.onOpen({ el, close: () => { r.closed++; } });
  r.press = async () => { click({ target: b }); await settled(); };
  return r;
}

test('sent back: the card is open with its seven fields off and kept in the entry, counted once, and "not started"', () => {
  const c = sentCard();
  assert.deepStrictEqual([c.status, c.closedAt, c.closedBy, c.verifiedAt, c.verifiedBy, c.startAt, c.completeAt, c.outAt], ['open', null, null, null, null, null, null, null]);
  assert.ok(!('_closedHere' in c), 'the close this phone made is over too');
  assert.strictEqual(c.reworkCount, 1);
  const e = c.reworks[0];
  assert.ok(/^rw-/.test(e.id), e.id);
  assert.deepStrictEqual([e.reason, e.at, e.by, e.from, e.crew, e.after, e.labourHours], ['clutch still slips', NOW - DAY, 'u-sup', 'verified', ['u-m1'], 2, 3]);
  assert.deepStrictEqual([e.closedAt, e.closedBy, e.verifiedBy, e.startAt, e.completeAt, e.outAt], [NOW - 6 * DAY, 'u-sup', 'u-own', NOW - 8 * DAY, NOW - 7 * DAY, NOW - 5 * DAY]);
  assert.strictEqual(Job.stage(c).key, 'notStarted');
  assert.deepStrictEqual([c.beforePhotos, c.afterPhotos, c.labourHours], [['b1', 'b2'], ['a1', 'a2'], 3], 'the first repair keeps its photos and hours');
  assert.strictEqual(Job.sendBack(closedCard(), 'x'.repeat(199) + '\ud83d\ude00zz', { id: 'u' }, NOW).reworks[0].reason, 'x'.repeat(199) + '\ud83d\ude00', 'at most 200 characters, cut between characters');
});
test('closing again needs two after photos more than the card had when it was sent back', () => {
  const c = sentCard();
  assert.deepStrictEqual(Job.missingPhotos(c), { before: 0, after: 2 });
  assert.strictEqual(Job.gateReady(c), false, 'the old after photos close nothing');
  c.afterPhotos.push('a3');
  assert.strictEqual(Job.gateReady(c), false);
  assert.strictEqual(Job.footer(c, { id: 'u-sup' }, (cap) => Caps.can('supervisor', cap)).missing.after, 1);
  c.afterPhotos.push('a4');
  assert.strictEqual(Job.gateReady(c), true);
  /* a bus repaired outside closes on the bill it has */
  assert.strictEqual(Job.gateReady(sentCard({ outside: true, billPhotos: ['bill'], partsUsed: [] })), global.Outside.gateMet(sentCard({ outside: true, billPhotos: ['bill'], partsUsed: [] }), []));
});
test('a card sent back is no older in the queue than the day it was sent back, and says "Sent back" in the Yard and in My work, with who and why', () => {
  const c = sentCard(), cache = withCard(c);
  assert.strictEqual(Job.cardAt(c), NOW - DAY);
  assert.strictEqual(Yard.rows(cache, 'yard', NOW)[0].pill, '24 h');
  const yard = draw('yard', ctxFor('supervisor', null, cache, 'u-sup'), cache);
  assert.ok(has(yard, '>Sent back<'), 'the Yard\'s card has no badge');
  My.view.finished = null; My.view.q = '';
  const my = draw('mywork', ctxFor('mechanic', null, cache, 'u-m1'), cache);
  assert.ok(has(my, 'Up next') && has(my, 'I have started') && has(my, '>Sent back<') && has(my, 'Vajid: clutch still slips'), my);
  /* under "Next" the row says it too */
  const two = Object.assign({}, CACHE, { jobcards: [jobcards[0], Object.assign(sentCard(), { id: 'j9', priority: 'medium' })] });
  const rows = draw('mywork', ctxFor('mechanic', null, two, 'u-m1'), two);
  assert.ok(/fl-mrow-fault sh-wrap">Vajid: clutch still slips<[\s\S]*Sent back/.test(rows), 'the row under Next, the reason on as many lines as it takes');
  /* closed again, nothing says it on a list */
  const again = withCard(Object.assign(sentCard(), { status: 'done', closedAt: NOW - HR }));
  assert.ok(!has(draw('yard', ctxFor('supervisor', null, again, 'u-sup'), again), '>Sent back<'));
});
test('the card sheet: the row on a closed card for who may sign off; who sent it back while open, how often once closed; the hours held are said to be from before', () => {
  const body = (c, role, uid) => reg.sheets.job({ id: c.id }, ctxFor(role || 'supervisor', null, withCard(c), uid || 'u-sup')).body;
  assert.ok(control(body(closedCard()), 'job-rework') && control(body(closedCard({ status: 'done' }), 'owner', 'u-own'), 'job-rework'));
  assert.ok(!control(body(closedCard(), 'mechanic', 'u-m1'), 'job-rework'), 'a mechanic sends nothing back');
  const open = body(sentCard());
  assert.ok(!control(open, 'job-rework'), 'open already');
  assert.ok(has(open, 'fl-callout-warn') && has(open, 'Sent back by Vajid on 6 Dec: clutch still slips'), open.slice(0, 400));
  const closedAgain = Object.assign(sentCard(), { status: 'done', closedAt: NOW });
  assert.ok(has(body(closedAgain), 'Sent back once') && !has(body(closedAgain), 'fl-callout-warn'));
  assert.ok(has(body(Object.assign({}, closedAgain, { reworkCount: 3 })), 'Sent back 3 times'));
  assert.ok(has(reg.sheets.jobHours({ id: 'j1' }, ctxFor('supervisor', null, withCard(sentCard()), 'u-sup')).body, '3 hours are from before. Give the total.'));
  assert.ok(!has(reg.sheets.jobHours({ id: 'j1' }, ctxFor('supervisor', null, withCard(closedCard({ status: 'open' })), 'u-sup')).body, 'from before'));
});
test('Send back: nothing without a reason; then one write with the entry; open again meanwhile, or not saved, writes nothing and says so', async () => {
  const card = closedCard();
  /* the card sheet an earlier check opened is read again after a save; it has no page under it here to draw on */
  const draws = Kit.afterPress;
  Kit.afterPress = () => {};
  try {
  await withToasts(async (said) => {
    const r = reworkOn(card, '   ');
    assert.ok(has(r.spec.body, 'It opens again for Suresh and counts as sent back.'));
    await r.press();
    assert.deepStrictEqual([r.ctx.writes.length, r.err.hidden, r.closed, said], [0, false, 0, []]);
    r.box.value = ' clutch still slips ';
    await r.press();
    assert.deepStrictEqual(r.ctx.writes.map((w) => [w.store, w.obj.status, w.obj.reworkCount, w.obj.reworks.length, w.obj.reworks[0].reason]), [['jobcards', 'open', 1, 1, 'clutch still slips']]);
    assert.deepStrictEqual([r.closed, said], [1, [W.t('rwDone')]]);
  });
  await withToasts(async (said) => {
    const r = reworkOn(card, 'still wrong');
    DBX.stores.jobcards[card.id] = JSON.parse(JSON.stringify(sentCard()));          // another phone was first
    await r.press();
    assert.deepStrictEqual([r.ctx.writes.length, r.closed, said], [0, 1, [W.t('rwGone')]]);
  });
  await withToasts(async (said) => {
    const r = reworkOn(card, 'still wrong', { write: () => Promise.reject(new Error('full')) });
    await r.press();
    assert.deepStrictEqual([r.closed, r.box.value, said], [0, 'still wrong', [W.t('n4NotSaved')]]);
  });
  const nobody = reworkOn(closedCard({ assignees: [], assignedTo: null }), '');
  assert.ok(has(nobody.spec.body, 'It opens again. Nobody is on it yet.'));
  await settled();
  } finally { Kit.afterPress = draws; }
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
    /* crew-hazri-ui.md 14.1 names three words of the hazri that only tonight.js says (its seat picker); by name, not by prefix */
    assert.ok(/^(fl|hAgoShort|rw|n4)|^(hzMarkedTonight|hzFreeAbsent|hzFreeLeave)$/.test(id), id + ' is outside the slice\'s prefix');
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
