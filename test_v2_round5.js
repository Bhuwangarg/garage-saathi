/* Garage Saathi v2 -- round 5, the rules behind items 1 and 6 that a browser cannot reach cheaply, one check each.
 * Run: node test_v2_round5.js     Exits non-zero on any failure.
 *
 *   D1-D5  the Duty board fills the seat that was pressed (audit D12, D20): the seat a button names; the seat sheet
 *          says who is on it and can empty it; its search looks through everybody, past the 200 rows drawn; emptying a
 *          seat writes the old app's shape; filling Driver 2 leaves Driver 1 and its bus field alone.
 *   J1-J2  Jobs: Completed is newest first and says how many more there are; the search looks through every card of
 *          the tab, not only the 200 drawn.
 * Each rule is broken once below (MUTANTS) and a check must go red. The same in a real Chrome, end to end:
 * test_v2_find_browser.js and test_v2_save_browser.js.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
let PATCH = {};

function fakeDB(seed) {
  const data = {};
  Object.keys(seed || {}).forEach((store) => { data[store] = {}; (seed[store] || []).forEach((r) => { data[store][r.id] = clone(r); }); });
  return {
    writes: [],
    async get(store, id) { const v = (data[store] || {})[id]; return v && !v._deleted ? clone(v) : null; },
    async all(store) { return Object.keys(data[store] || {}).map((k) => clone(data[store][k])); },
    async put(store, obj) { obj.updatedAt = Date.now(); (data[store] || (data[store] = {}))[obj.id] = clone(obj); this.writes.push({ store, obj: clone(obj) }); return obj; },
    _rows(store) { return Object.keys(data[store] || {}).map((k) => clone(data[store][k])); },
  };
}

function load(src, o) {
  o = o || {};
  const db = fakeDB(o.db);
  const toasts = [];
  const sandbox = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: { lang: 'en', getAttribute: () => null, setAttribute: () => {} },
      title: '', addEventListener() {}, removeEventListener() {}, getElementById: () => null,
      querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, setAttribute() {} }),
      head: { appendChild() {} }, body: null,
    },
    setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
    console: { warn() {}, error() {}, info() {}, log() {} },
    Date, Math, JSON, DB: db,
    S: o.user ? { user: o.user, cache: {} } : undefined,
    V2: { openSheet() { return {}; }, closeSheet() {}, toast(text, opts) { toasts.push({ text, kind: opts && opts.kind }); } },
    Cache: { load: () => Promise.resolve({}), sig: () => '' },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of src) vm.runInContext(PATCH[f] || read(V2(f)), ctx, { filename: V2(f) });
  return { win: sandbox, db, toasts };
}
/* CHANGED ON PURPOSE, round 6 (item 11; the audit's D11): the board reads who sits where from the one seat rule
 * (`seats.js`), so the sandbox loads it as index.html does. */
const DUTY_SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'fmt.js', 'caps.js', 'router.js', 'night.js', 'seats.js', 'screens/gate.js', 'screens/duty.js'];
const JOBS_SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'ui/picker.js', 'fmt.js', 'caps.js', 'router.js', 'outside.js',
                  'ui/passes.js', 'screens/jobcard.js', 'screens/jobs.js'];

const NOW = Date.now();
const today = new Date(NOW + 19800000).toISOString().slice(0, 10);
const BUSES = [{ id: 'b1', regNo: 'RJ14 PB 1001' }, { id: 'b2', regNo: 'RJ14 PB 1002' }];
function crew(n, role) {
  const out = [];
  for (let i = 1; i <= n; i++) out.push({ id: (role === 'conductor' ? 'c' : 'd') + i, name: (role === 'conductor' ? 'Hari Ram ' : 'Mohan Lal ') + String(i).padStart(3, '0'), crewRole: role || 'driver', status: 'active', busId: null, driverSlot: null });
  return out;
}
function dutyModel(drivers, dutylog, user) {
  return { route: 'duty', params: null, user: user || { id: 'u-crew', role: 'crewmanager' }, role: (user || {}).role || 'crewmanager',
    cache: { buses: BUSES, drivers, dutylog: dutylog || [], nightlist: [{ id: 'nl-' + today, date: today, buses: { b1: { running: true }, b2: { running: true } } }], gatechecks: [], users: [] },
    replica: { complete: true }, stale: false, offline: false };
}

const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

test('D1 the seat a button names is that seat: "d2" is Driver 2, not Driver 1 (audit D12)', () => {
  const { win } = load(DUTY_SRC);
  const k = win.Duty.slotKey;
  const got = ['d2', 'D2', 2, '2', 'd1', 1, 'con', 'conductor', null].map((x) => k(x));
  assert.deepStrictEqual(got, ['d2', 'd2', 'd2', 'd2', 'd1', 'd1', 'con', 'con', 'd1'], JSON.stringify(got));
});

test('D2 the Driver 2 sheet offers people for Driver 2, and a filled seat says who is on it and how to empty it (audit D20)', () => {
  const ravi = { id: 'ravi', name: 'Ravi Kumar', crewRole: 'driver', status: 'active', busId: 'b1', driverSlot: 2 };
  const drivers = crew(5).concat([ravi]);
  const log = [{ id: 'dl1', at: NOW - 86400000, crewId: 'ravi', crewName: 'Ravi Kumar', role: 'driver', busId: 'b1', regNo: 'RJ14 PB 1001', reason: 'assign' }];
  const { win } = load(DUTY_SRC);
  const html = win.Duty.seatSheet(dutyModel(drivers, log), 'b1', 'd2');
  const seats = html.match(/data-act="pick"[^>]*data-seat="([^"]+)"/g) || [];
  assert(seats.length >= 5 && seats.every((s) => /data-seat="d2"/.test(s)), 'the people offered are not for Driver 2: ' + seats.slice(0, 2).join(' | '));
  assert(/data-act="unseat"[^>]*data-seat="d2"[^>]*data-crew="ravi"/.test(html), 'the filled seat has no control to empty it');
  const empty = win.Duty.seatSheet(dutyModel(crew(5), []), 'b2', 'd2');
  assert(!/data-act="unseat"/.test(empty), 'an empty seat offers to empty it');
});

test('D3 the seat sheet\'s search looks through everybody who could take the seat, past the 200 rows drawn', () => {
  const people = crew(260).map((p) => ({ crewId: p.id, name: p.name, nights: 0, where: null }));
  const { win } = load(DUTY_SRC);
  const all = win.Duty.seatRows(people, 'b1', 'd1', '');
  assert(!/Mohan Lal 250/.test(all), 'the 250th person is drawn without a search, so this check proves nothing');
  const found = win.Duty.seatRows(people, 'b1', 'd1', 'Lal 250');
  assert(/Mohan Lal 250/.test(found) && !/Mohan Lal 001/.test(found), 'searching "Lal 250" did not find the 250th person: ' + found.slice(0, 160));
});

test('D4 emptying a seat writes the old app\'s shape: off every bus, a duty-log row with no bus, reason seat-taken; nobody else touched', async () => {
  const ravi = { id: 'ravi', name: 'Ravi Kumar', crewRole: 'driver', status: 'active', busId: 'b1', driverSlot: 1 };
  const mohan = { id: 'mohan', name: 'Mohan Lal', crewRole: 'driver', status: 'active', busId: 'b1', driverSlot: 2 };
  const busRow = { id: 'b1', regNo: 'RJ14 PB 1001', driverCrew: 'Ravi Kumar' };
  const { win, db } = load(DUTY_SRC, { db: { drivers: [ravi, mohan], buses: [busRow], dutylog: [] }, user: { id: 'u-crew', role: 'crewmanager' } });
  const ok = await win.Duty.unseat('b1', 'd2', 'mohan');
  assert(ok === true, 'the seat was not emptied');
  const d = db._rows('drivers').filter((r) => r.id === 'mohan')[0];
  assert(d.busId === null && d.driverSlot === null, 'Mohan is still on a seat: ' + JSON.stringify({ busId: d.busId, driverSlot: d.driverSlot }));
  const row = db._rows('dutylog')[0];
  assert(row && row.crewId === 'mohan' && row.busId === null && row.regNo === '' && row.reason === 'seat-taken' && row.role === 'driver', 'the duty-log row: ' + JSON.stringify(row));
  assert.deepStrictEqual(db.writes.map((w) => w.store + '|' + w.obj.id), ['drivers|mohan', 'dutylog|' + row.id], 'it wrote more than the two records');
  // The owner, who may write a bus, clears the bus's own field for the seat -- only when it names this person.
  const own = load(DUTY_SRC, { db: { drivers: [clone(ravi)], buses: [clone(busRow)], dutylog: [] }, user: { id: 'u-owner', role: 'owner' } });
  await own.win.Duty.unseat('b1', 'd1', 'ravi');
  assert.strictEqual(own.db._rows('buses')[0].driverCrew, '', 'the bus still names Ravi as its driver');
});

test('D5 filling Driver 2 writes Driver 2 and leaves Driver 1 and the bus\'s driver alone', async () => {
  const ravi = { id: 'ravi', name: 'Ravi Kumar', crewRole: 'driver', status: 'active', busId: 'b1', driverSlot: 1 };
  const mohan = { id: 'mohan', name: 'Mohan Lal', crewRole: 'driver', status: 'active', busId: null, driverSlot: null };
  const busRow = { id: 'b1', regNo: 'RJ14 PB 1001', driverCrew: 'Ravi Kumar' };
  const log = [{ id: 'dl1', at: NOW - 86400000, crewId: 'ravi', crewName: 'Ravi Kumar', role: 'driver', busId: 'b1', regNo: 'RJ14 PB 1001', reason: 'assign' }];
  const { win, db } = load(DUTY_SRC, { db: { drivers: [ravi, mohan], buses: [busRow], dutylog: log }, user: { id: 'u-owner', role: 'owner' } });
  assert(await win.Duty.seat('b1', 'd2', 'mohan'), 'the seat was not filled');
  const m = db._rows('drivers').filter((r) => r.id === 'mohan')[0], r = db._rows('drivers').filter((x) => x.id === 'ravi')[0];
  assert(m.busId === 'b1' && m.driverSlot === 2, 'Mohan is not Driver 2: ' + JSON.stringify({ busId: m.busId, driverSlot: m.driverSlot }));
  assert(r.busId === 'b1' && r.driverSlot === 1, 'Driver 1 changed: ' + JSON.stringify({ busId: r.busId, driverSlot: r.driverSlot }));
  assert.strictEqual(db._rows('buses')[0].driverCrew, 'Ravi Kumar', 'filling Driver 2 put a new name in the bus\'s driver field');
});

/* CHANGED ON PURPOSE, round 6 (item 11; the audit's D11): a person is seated by their crew record now, the one seat
 * rule every screen reads (v2/seats.js), not by their newest duty-log row; the board's answer here is the same, and a
 * person the log once put on the bus does not fill an empty seat (the break below). */
test('D6 after Driver 2 is emptied the board still has Driver 1: a person off the bus by their record sits nowhere, whatever the log once said', () => {
  const ravi = { id: 'ravi', name: 'Ravi Kumar', crewRole: 'driver', status: 'active', busId: 'b1', driverSlot: 1 };
  const mohan = { id: 'mohan', name: 'Mohan Lal', crewRole: 'driver', status: 'active', busId: null, driverSlot: null };
  const log = [
    { id: 'dl1', at: NOW - 3000, crewId: 'ravi', crewName: 'Ravi Kumar', role: 'driver', busId: 'b1', regNo: 'RJ14 PB 1001', reason: 'assign' },
    { id: 'dl2', at: NOW - 2000, crewId: 'mohan', crewName: 'Mohan Lal', role: 'driver', busId: 'b1', regNo: 'RJ14 PB 1001', reason: 'assign' },
    { id: 'dl3', at: NOW - 1000, crewId: 'mohan', crewName: 'Mohan Lal', role: 'driver', busId: null, regNo: '', reason: 'seat-taken' },
  ];
  const { win } = load(DUTY_SRC);
  const seats = win.Duty.model(dutyModel([ravi, mohan], log))._seatsFor('b1');
  assert(seats.d1 && seats.d1.crewId === 'ravi', 'Driver 1 is ' + JSON.stringify(seats.d1));
  assert(!seats.d2, 'Driver 2 is ' + JSON.stringify(seats.d2));
});

function jobsModel(cards) {
  return { route: 'jobs', params: null, user: { id: 'u-sup', role: 'supervisor' }, role: 'supervisor', density: 'yard',
    cache: { jobcards: cards, buses: BUSES, users: [{ id: 'u-m1', name: 'Mukesh', role: 'mechanic' }] }, replica: { complete: true }, stale: false, offline: false };
}
function closedCards(n) {
  const out = [];
  for (let k = 1; k <= n; k++) out.push({ id: 'jd' + String(k).padStart(3, '0'), busId: 'b1', problem: 'Fault ' + k, status: 'done', assignees: [],
    enterAt: NOW - k * 3600000 - 7200000, closedAt: NOW - k * 3600000, completeAt: NOW - k * 3600000 - 600000 });
  return out;
}

test('J1 Completed is newest first -- the card closed last on top -- and says how many more there are past the first 200', () => {
  const { win } = load(JOBS_SRC);
  win.Jobs.filter('done');
  win.Jobs.setQuery('');
  const cards = closedCards(230).reverse();                                // stored oldest first, as they were made
  const v = win.Jobs.model(jobsModel(cards));
  assert.strictEqual(v.rows[0].id, 'jd001', 'the first row is ' + v.rows[0].id + ', not the card closed last');
  assert.strictEqual(v.rows[199].id, 'jd200');
  assert(v.rows.length === 200 && v.capped === true && v.more === 30, JSON.stringify({ rows: v.rows.length, capped: v.capped, more: v.more }));
  win.Jobs.filter('open');
});

test('J2 the Jobs search looks through every card of the tab, not only the 200 drawn', () => {
  const { win } = load(JOBS_SRC);
  win.Jobs.filter('done');
  win.Jobs.setQuery('fault 230');
  const v = win.Jobs.model(jobsModel(closedCards(230)));
  win.Jobs.setQuery('');
  assert.deepStrictEqual(clone(v.rows.map((r) => r.id)), ['jd230'], 'the search found ' + JSON.stringify(v.rows.map((r) => r.id)));
});

/* ===================================================================================================== MUTANTS */
const MUTANTS = [
  ['screens/duty.js', 'the seat key only knows the number 2 again', "    return s === 'd2' || s === '2' ? 'd2' : 'd1';", "    return Number(slot) === 2 ? 'd2' : 'd1';", /^D1/],
  ['screens/duty.js', 'a filled seat cannot be emptied', '    if (now && now.crewId) {', '    if (false) {', /^D2/],
  ['screens/duty.js', 'the seat search looks through the rows drawn only', "    var people = q ? all.filter(", "    var people = q ? all.slice(0, CAP_ROWS).filter(", /^D3/],
  ['screens/duty.js', 'emptying a seat leaves the person on the bus', '      next.busId = null;\n      next.driverSlot = null;', '      next.driverSlot = null;', /^D4/],
  ['screens/duty.js', 'emptying a seat writes another reason', "        reason: 'seat-taken'\n        // no `by`: the server stamps it from the token (04 §4.4).\n      });\n      var S3", "        reason: 'unassign'\n        // no `by`: the server stamps it from the token (04 §4.4).\n      });\n      var S3", /^D4/],
  ['screens/duty.js', 'emptying a seat clears the bus field whoever it names', "        if (field && String(bus[field] || '') === String(person.name || '')) {", '        if (false) {', /^D4/],
  // CHANGED ON PURPOSE, round 6 (item 11): the log no longer seats anybody; this breaks that, an empty seat filled
  // from a row the duty log once wrote for the bus.
  ['screens/duty.js', 'an empty seat is filled from the duty log again', "        var p = s[k];\n        if (!p) return;\n", "        var p = s[k];\n        if (!p) { var r0 = null; Object.keys(since).forEach(function (kk) { var rr = since[kk]; if (String(rr.busId) === String(busId) && (rr.role === 'conductor') === (k === 'con')) r0 = rr; }); if (!r0) return; p = { id: r0.crewId, name: r0.crewName }; }\n", /^D6/],
  ['screens/jobs.js', 'Completed is oldest first again', "    picked.sort(which === 'done' ? byClosedNewest : byEnter);", '    picked.sort(byEnter);', /^J1/],
  ['screens/jobs.js', 'nothing says how many more there are', "      rows: out, total: total, open: open, capped: total > shown.length, more: Math.min(YARD_CAP, total - shown.length),", "      rows: out, total: total, open: open, capped: total > shown.length, more: 0,", /^J1/],
  ['screens/jobs.js', 'the search looks through the rows drawn only', "      if (q && cardText(mine[i], users, buses).indexOf(q) < 0) continue;", '', /^J2/],
];

let fails = 0;
async function runQueue(filter) {
  let red = 0;
  for (const t of QUEUE) {
    if (filter && !filter.test(t.name)) continue;
    try { await t.fn(); if (!filter) console.log('  ok  ' + t.name); } catch (e) {
      red++;
      if (!filter) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message || e)); }
      else if (process.env.V2R5_WHY) console.log('        (red: ' + t.name.slice(0, 3) + String(e && e.message || e).slice(0, 200) + ')');
    }
  }
  return red;
}
async function main() {
  await runQueue(null);
  for (const [file, what, from, to, which] of MUTANTS) {
    const real = read(V2(file));
    if (real.indexOf(from) < 0) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in ' + file + ', so it proves nothing'); continue; }
    PATCH = { [file]: real.replace(from, to) };
    const red = await runQueue(which);
    PATCH = {};
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exitCode = fails ? 1 : 0;
}
main().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
