/* Tests for Saathi Next gaps slice S2: next/sheets/crew.js (crew records: add, edit, documents, left, archive, coaching note,
 * notes, incidents, names to confirm) and the reviewActions host in next/screens/fleet.js.
 * Run: node test_next_s2.js   (plain node, no browser; exits non-zero on any failure)
 *
 * What it holds that nothing else would notice:
 *   1. every control is behind its capability: the + and Names to confirm for manageDrivers only, the note row never on the
 *      reader's own record (rule 2), the incident row for logIncident only, the review buttons by cap and by a traced person
 *   2. salary is drawn only for a `money` holder and is not in the DOM otherwise; a sheet saved without it never writes it
 *   3. documents follow rule 1 (manageDrivers, or the person's own record); a sheet function checks its own cap first
 *   4. the writes: the record shapes v1 and the server read (crewnotes, incidents, rbalias, drivers + dutylog), the seat
 *      moves (a taken seat comes off its holder), archive and bring back (the login line, the open-work warning)
 *   5. the names queue is v2's: a person's answer leaves it, Claude's stays, only a sure suggestion pre-fills "Yes"
 *   6. offline: the three server-only sheets draw "Needs a connection" and nothing to tap
 *   7. every word has English and Hindi, and no emoji or symbol character is drawn
 * Where v2 is the oracle (aliasId, duplicates, editPatch) the real v2 module is loaded and compared. */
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
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.Seats = require(path.join(V2, 'seats.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
const C = require(path.join(NEXT, 'sheets', 'crew.js'));
require(path.join(NEXT, 'sheets', 'claim.js')); // registers clOffer into W
const NOW = Date.parse('2026-12-07T10:00:00');

/* a ctx as App.context hands one to a sheet, with the writes kept for the test to read */
function ctxFor(role, user, cache) {
  S.cache = cache || {};
  const writes = [];
  const c = {
    role, user: user || { id: 'u-' + role, role },
    can: (cap) => Caps.can(role, cap), now: () => NOW,
    rows: (s) => S.cache[s] || [], load: () => Promise.resolve(), redraw() {}, go() {}, open() {},
    write: (s, o) => { writes.push([s, JSON.parse(JSON.stringify(o))]); return Promise.resolve(o); }
  };
  c.writes = writes;
  return c;
}
const BASE = () => ({
  drivers: [
    { id: 'd1', name: 'Ramlal', crewRole: 'driver', phone: '98290 11111', busId: 'b1', driverSlot: 1, status: 'active', userId: 'u-d1', docs: {} },
    { id: 'd2', name: 'Shyam Lal', crewRole: 'driver', phone: '98290 22222', busId: 'b1', driverSlot: 2, status: 'active', userId: null, docs: {} },
    { id: 'c1', name: 'Geeta Devi', crewRole: 'conductor', phone: '98290 33333', busId: 'b1', status: 'active', docs: {} },
    { id: 'x1', name: 'Old Hand', crewRole: 'driver', phone: '98290 44444', busId: null, status: 'left', docs: {} },
    { id: 'x2', name: 'Parked', crewRole: 'driver', phone: '98290 55555', busId: 'b2', driverSlot: 1, status: 'archived', docs: {} }
  ],
  buses: [{ id: 'b1', regNo: 'RJ14 PB 8117' }, { id: 'b2', regNo: 'RJ14 PB 9001' }],
  coachai: [], rbassign: [], rbalias: [], rbaliasai: [], trips: [], jobcards: [], crewnotes: [], incidents: [], dutylog: []
});
const rowsHtml = (name, role, rec) => App.slotRows(name, ctxFor(role, null, BASE()), rec);
const titles = (rows) => rows.map((r) => (r.match(/k-row-title">([\s\S]*?)<\/span>/) || [])[1] || '');

/* ============================================================================================ the slots, by capability */

test('the + on People and Names to confirm are drawn for manageDrivers holders only', () => {
  ['owner', 'supervisor', 'crewmanager'].forEach((r) => {
    assert(/crewAdd/.test(App.slotTool('peopleTool', ctxFor(r, null, BASE()))), r + ' has no + on People');
  });
  ['office', 'store', 'mechanic', 'driver'].forEach((r) => {
    assert.strictEqual(App.slotTool('peopleTool', ctxFor(r, null, BASE())), '', r + ' must not see the +');
  });
});

test('Names to confirm shows the count, and not at 0', () => {
  const cache = BASE();
  assert.strictEqual(App.slotRows('peopleTop', ctxFor('crewmanager', null, cache)).length, 0, 'nothing to confirm yet it drew a row');
  cache.rbassign = [{ id: 'a1', obs: [{ vehicleNo: 'RJ14PB8117', driver1: 'Ramesh ji', driver2: '', cro: 'Geeta' }] }];
  const r = App.slotRows('peopleTop', ctxFor('crewmanager', null, cache));
  assert.strictEqual(r.length, 1);
  assert(/rvNames/.test(r[0]) && />2</.test(r[0]), 'count of 2 expected: ' + r[0]);
  assert.strictEqual(App.slotRows('peopleTop', ctxFor('office', null, cache)).length, 0, 'the office may not answer a name');
});

test('the note row is for crewNote holders, and never on the reader\'s own record (rule 2)', () => {
  const cache = BASE();
  const d1 = cache.drivers[0];
  assert.strictEqual(App.slotRows('personNotes', ctxFor('office', { id: 'u-o' }, cache), d1).length, 1);
  assert.strictEqual(App.slotRows('personNotes', ctxFor('crewmanager', { id: 'u-d1' }, cache), d1).length, 0, 'own record: no row');
  assert.strictEqual(App.slotRows('personNotes', ctxFor('driver', { id: 'u-z' }, cache), d1).length, 0, 'a driver holds no crewNote');
});

test('person actions: edit, left and archive for manageDrivers; incident for the owner and supervisor only; the office gets none', () => {
  const cache = BASE();
  const active = cache.drivers[1];
  const T = (role) => titles(App.slotRows('personActions', ctxFor(role, { id: 'u-' + role }, cache), active));
  assert.deepStrictEqual(T('supervisor').map((x) => x.replace(/<[^>]+>/g, '')), ['Log an incident', 'Edit details', 'Mark as left', 'Archive']);
  assert.deepStrictEqual(T('crewmanager').map((x) => x.replace(/<[^>]+>/g, '')), ['Edit details', 'Mark as left', 'Archive']);
  assert.deepStrictEqual(T('office'), []);
});

test('mark as left is absent once left, and Archive gives way to Bring back', () => {
  const cache = BASE();
  const T = (d) => titles(App.slotRows('personActions', ctxFor('owner', { id: 'u-owner' }, cache), d)).map((x) => x.replace(/<[^>]+>/g, ''));
  assert.deepStrictEqual(T(cache.drivers[3]), ['Log an incident', 'Edit details', 'Bring back']);
  assert.deepStrictEqual(T(cache.drivers[4]), ['Log an incident', 'Edit details', 'Mark as left', 'Bring back']);
});

test('the coaching row appears only with a draft this week, is "Waiting", and not on the reader\'s own record', () => {
  const cache = BASE();
  const d2 = cache.drivers[1];
  assert.strictEqual(App.slotRows('personActions', ctxFor('owner', null, cache), d2).filter((r) => /coachNote/.test(r)).length, 0);
  cache.coachai = [{ id: 'n1', crewId: 'd2', status: 'draft', week: '2026-12-01', en: { good: 'a', fix: 'b', tip: 'c' } },
    { id: 'n0', crewId: 'd2', status: 'sent', week: '2026-12-08', en: {} }];
  const rows = App.slotRows('personActions', ctxFor('owner', null, cache), d2).filter((r) => /coachNote/.test(r));
  assert.strictEqual(rows.length, 1);
  assert(/Waiting/.test(rows[0]) && /k-tone-amber/.test(rows[0]), rows[0]);
  const mine = App.slotRows('personActions', ctxFor('owner', { id: 'u-d2' }, Object.assign(BASE(), { coachai: cache.coachai, drivers: [Object.assign({}, d2, { userId: 'u-d2' })] })), Object.assign({}, d2, { userId: 'u-d2' }));
  assert.strictEqual(mine.filter((r) => /coachNote/.test(r)).length, 0, 'own record: no coaching row');
  assert.strictEqual(C.draftOf(cache.coachai, 'd2').id, 'n1', 'only a draft counts');
});

/* ===================================================================================== the review buttons (the host) */

test('review buttons: traced people only; one person opens straight, caps decide which', () => {
  const cache = BASE();
  const rv = { id: 'r1', crew: [{ crewId: 'd2' }] };
  const sup = C.reviewButtons(ctxFor('supervisor', null, cache), rv);
  assert(/crewNote/.test(sup) && /incident/.test(sup) && /cr-rv-a/.test(sup), sup);
  const off = C.reviewButtons(ctxFor('office', null, cache), rv);
  assert(/crewNote/.test(off) && !/incident/.test(off), 'the office writes notes, not incidents');
  const cm = C.reviewButtons(ctxFor('crewmanager', null, cache), rv);
  assert(/crewNote/.test(cm) && !/incident/.test(cm));
  assert.strictEqual(C.reviewButtons(ctxFor('supervisor', null, cache), { id: 'r2', crew: [] }), '', 'untraced: the row is absent');
  assert.strictEqual(C.reviewButtons(ctxFor('supervisor', null, cache), { id: 'r3' }), '');
  assert.strictEqual(C.reviewButtons(ctxFor('supervisor', null, cache), { id: 'r4', crew: [{ crewId: 'gone' }] }), '', 'a crew id not in the bank is nobody');
  assert.strictEqual(C.reviewButtons(ctxFor('store', null, cache), rv), '', 'a store login has neither cap');
  const two = C.reviewButtons(ctxFor('supervisor', null, cache), { id: 'r5', crew: [{ crewId: 'd1' }, { crewId: 'c1' }] });
  assert(/crewIds/.test(two.replace(/&quot;/g, '"')) && /"d1","c1"/.test(two.replace(/&quot;/g, '"')), 'two people are handed over for the picker: ' + two);
});

test('review buttons: the reader\'s own record gets no note button (rule 2)', () => {
  const cache = BASE();
  const html = C.reviewButtons(ctxFor('crewmanager', { id: 'u-d1' }, cache), { id: 'r1', crew: [{ crewId: 'd1' }] });
  assert(!/crewNote/.test(html), html);
});

test('fleet.js draws the reviewActions hook under the tags of each review card', () => {
  const src = fs.readFileSync(path.join(NEXT, 'screens', 'fleet.js'), 'utf8');
  assert(/NextCrew\.reviewButtons\(ctx, r\)/.test(src), 'the host call is missing');
  assert(src.indexOf('n4-rv-g') < src.indexOf('NextCrew.reviewButtons'), 'it must come after the tags');
});

/* ================================================================================================ sheets: cap first */

test('every sheet checks its own cap first: a role without it is shown the lock, never the form', () => {
  const cache = BASE();
  const lock = (spec) => /You cannot open this/.test(spec.body);
  const off = ctxFor('office', null, cache);
  ['crewAdd', 'crewEdit', 'crewLeft', 'coachNote', 'rvNames', 'incident'].forEach((n) => {
    assert(lock(C.specs[n]({ crewId: 'd2', kind: 'license' }, off)), n + ' opened for the office');
  });
  assert(lock(C.specs.crewDoc({ crewId: 'd2', kind: 'license' }, ctxFor('store', null, cache))), 'crewDoc opened for a store login');
  assert(lock(C.specs.crewNote({ crewId: 'd2' }, ctxFor('store', null, cache))));
  assert(!lock(C.specs.crewNote({ crewId: 'd2' }, off)), 'the office may write a note');
});

test('documents: manageDrivers, or one\'s own record (rule 1)', () => {
  const cache = BASE();
  const d1 = cache.drivers[0];
  assert(C.canDocs(ctxFor('crewmanager', null, cache), d1));
  assert(C.canDocs(ctxFor('driver', { id: 'u-d1' }, cache), d1), 'own record');
  assert(!C.canDocs(ctxFor('driver', { id: 'u-z' }, cache), d1), "another driver's papers");
  assert(!C.canDocs(ctxFor('office', null, cache), d1), 'the office holds no manageDrivers');
  const spec = C.specs.crewDoc({ crewId: 'd1', kind: 'license' }, ctxFor('driver', { id: 'u-d1' }, cache));
  assert(/cr-num/.test(spec.body) && /cr-exp/.test(spec.body), 'licence has a number and an expiry');
  const aad = C.specs.crewDoc({ crewId: 'd1', kind: 'aadhaar' }, ctxFor('driver', { id: 'u-d1' }, cache));
  assert(/cr-num/.test(aad.body) && !/cr-exp/.test(aad.body), 'Aadhaar has a number and no expiry');
  const ph = C.specs.crewDoc({ crewId: 'd1', kind: 'photo' }, ctxFor('driver', { id: 'u-d1' }, cache));
  assert(!/cr-num/.test(ph.body) && !/cr-exp/.test(ph.body), 'Photograph has neither');
  const pol = C.specs.crewDoc({ crewId: 'd1', kind: 'police' }, ctxFor('driver', { id: 'u-d1' }, cache));
  assert(!/cr-num/.test(pol.body) && /cr-exp/.test(pol.body), 'Police verification has an expiry only');
});

test('salary: in the DOM for a money holder, absent for the crew manager and the supervisor', () => {
  const cache = BASE();
  const has = (role) => /cr-sal/.test(C.specs.crewEdit({ crewId: 'd2' }, ctxFor(role, null, cache)).body);
  assert(Caps.can('owner', 'money') && !Caps.can('crewmanager', 'money'), 'the roles in this test are not what they were');
  assert(has('owner'), 'the owner holds money');
  assert(!has('crewmanager'), 'salary leaked to the crew manager');
  assert.strictEqual(Caps.can('supervisor', 'money'), has('supervisor'), 'the field follows the cap, whichever way it falls');
});

test('edit patch: salary untouched when not drawn, dates kept when untouched, and only the shown fields change', () => {
  const d = { id: 'd2', name: 'Shyam Lal', phone: '1', salaryMonthly: 18000, joinedAt: Date.parse('2024-03-05T00:00:00'), dob: Date.parse('1988-04-02T00:00:00'), docs: { license: { number: 'X' } }, userId: 'u9', busId: 'b1' };
  const v = { name: 'shyam  lal', phone: '98290 22222', altPhone: '', joined: '2024-03-05', dob: '1988-04-02', address: ' Kota ', bloodGroup: 'O+', salary: null,
    emg: [{ name: 'Mohan', phone: '99', relation: 'Brother' }], ref: [{ name: 'Seth', phone: '88' }] };
  const r = C.editPatch(d, v, NOW);
  assert.strictEqual(r.salaryMonthly, 18000, 'salary changed though the sheet did not draw it');
  assert.strictEqual(r.joinedAt, d.joinedAt); assert.strictEqual(r.dob, d.dob);
  assert.strictEqual(r.name, 'Shyam Lal'); assert.strictEqual(r.address, 'Kota');
  assert.strictEqual(r.emgName, 'Mohan'); assert.strictEqual(r.emgRelation, 'Brother'); assert.strictEqual(r.refPhone, '88');
  assert.deepStrictEqual(r.docs, d.docs); assert.strictEqual(r.userId, 'u9'); assert.strictEqual(r.busId, 'b1');
  assert.strictEqual(C.editPatch(d, Object.assign({}, v, { salary: '20,000' }), NOW).salaryMonthly, 20000);
  assert.strictEqual(C.editPatch(d, Object.assign({}, v, { dob: '' }), NOW).dob, null, 'a cleared date is null');
  /* the oracle: v2's own editPatch on the same record, for the fields both draw */
  const P = require(path.join(V2, 'screens', 'people.js'));
  const o = P.editPatch(d, { name: 'Shyam Lal', phone: v.phone, altPhone: '', joined: v.joined, dob: v.dob, address: 'Kota', bloodGroup: 'O+', salary: null,
    emgName: 'Mohan', emgPhone: '99', emgRelation: 'Brother', refName: 'Seth', refPhone: '88' });
  ['name', 'phone', 'altPhone', 'joinedAt', 'dob', 'address', 'bloodGroup', 'salaryMonthly', 'emgName', 'emgPhone', 'emgRelation', 'refName', 'refPhone'].forEach((k) => {
    assert.deepStrictEqual(r[k], o[k], 'differs from v2 on ' + k);
  });
});

test('the emergency-contact count is one until the server redacts the other fields (a field it does not list reaches every login)', () => {
  assert.deepStrictEqual(C.CONTACTS, { emg: 1, ref: 1 });
  const body = C.specs.crewEdit({ crewId: 'd2' }, ctxFor('owner', null, BASE())).body;
  assert.strictEqual((body.match(/id="cr-emgn\d"/g) || []).length, 1);
  const py = fs.readFileSync(path.join(ROOT, 'v2_perms.py'), 'utf8');
  assert(/"emgName", "emgPhone", "emgRelation", "refName", "refPhone"/.test(py) && !/emg2/.test(py), 'if v2_perms now redacts emg2*, raise CONTACTS to 3 and 2');
});

/* ============================================================================================================= add */

test('add form: hints come in field order, phone only when typed, licence only for a driver', () => {
  const f = (o) => Object.assign({ name: '', role: 'driver', phone: '', licence: '', aadhaar: '' }, o);
  assert.strictEqual(C.addHint(f({})), 'Type the name');
  assert.strictEqual(C.addHint(f({ name: 'Ram', phone: '98290' })), 'The phone number has 10 digits');
  assert.strictEqual(C.addHint(f({ name: 'Ram', phone: '98290 12345' })), 'Type the licence number');
  assert.strictEqual(C.addHint(f({ name: 'Ram', licence: 'RJ-14', aadhaar: '1234' })), 'The Aadhaar number has 12 digits');
  assert.strictEqual(C.addHint(f({ name: 'Ram', licence: 'RJ-14', aadhaar: '1234 5678 9012' })), '');
  assert.strictEqual(C.addHint(f({ name: 'Ram', role: 'conductor' })), '', 'a conductor needs no licence');
  assert.strictEqual(C.addHint(f({ name: 'Ram', licence: 'RJ-14', phone: '+91 98290 12345' })), '', '+91 is still ten digits');
});

test('add form body: licence group, Aadhaar maxlength 14, the bus row says Choose, the photo slot is the counter\'s', () => {
  const b = C.specs.crewAdd({}, ctxFor('crewmanager', null, BASE())).body;
  assert(/cr-lic/.test(b) && /cr-licexp/.test(b) && /autocapitalize="characters"/.test(b));
  assert(/maxlength="14"/.test(b) && /placeholder="98290 12345"/.test(b));
  assert(/data-act="crPickBus"/.test(b) && />Choose</.test(b));
  assert(/class="ct-slot"/.test(b) && /Photo of the person/.test(b));
  assert(/Emergency contact/.test(b) && /placeholder="Brother"/.test(b) && /Reference/.test(b));
  const spec = C.specs.crewAdd({}, ctxFor('crewmanager', null, BASE()));
  assert(/Add the person/.test(spec.actions[0]) && /aria-disabled="true"/.test(spec.actions[0]) && /Type the name/.test(spec.actions[0]), 'one primary, disabled, with its hint');
});

test('the new record: v1 shape, no seat yet, the licence and Aadhaar go into the document vault', () => {
  const r = C.joinerRecord({ name: 'ramesh  kumar', role: 'driver', phone: '98290 12345', licence: 'RJ-14-2020', licExpiry: '2028-01-31', aadhaar: '1234 5678 9012',
    photo: 'data:x', emgName: 'Mohan', emgPhone: '1', emgRelation: 'Brother', refName: 'Seth', refPhone: '2' }, 'u-cm', NOW);
  assert(/^crew-/.test(r.id)); assert.strictEqual(r.name, 'Ramesh Kumar'); assert.strictEqual(r.crewRole, 'driver');
  assert.strictEqual(r.busId, null); assert.strictEqual(r.driverSlot, null); assert.strictEqual(r.status, 'active');
  assert.strictEqual(r.docs.license.number, 'RJ-14-2020'); assert.strictEqual(r.docs.license.expiry, Date.parse('2028-01-31T00:00:00'));
  assert.strictEqual(r.docs.aadhaar.number, '123456789012'); assert.strictEqual(r.docs.aadhaar.by, 'u-cm');
  assert.strictEqual(r.salaryMonthly, 0, 'salary is not asked on add'); assert.strictEqual(r.photo, 'data:x');
  assert.strictEqual(r.emgRelation, 'Brother'); assert.strictEqual(r.refPhone, '2'); assert.strictEqual(r.userId, null);
  const c = C.joinerRecord({ name: 'Geeta', role: 'conductor', licence: 'ignored', phone: '' }, 'u', NOW);
  assert.strictEqual(c.crewRole, 'conductor'); assert.strictEqual(c.docs.license, undefined, 'a conductor has no licence'); assert.strictEqual(c.license, '');
});

test('duplicates: by phone (either number, +91 or not), by exact name, and every status; same as v2', () => {
  const all = BASE().drivers;
  const names = (f) => C.duplicates(all, f).map((d) => d.id).sort();
  assert.deepStrictEqual(names({ name: 'Someone', phone: '+91 98290 11111' }), ['d1']);
  assert.deepStrictEqual(names({ name: 'shyam  LAL', phone: '' }), ['d2'], 'name is folded');
  assert.deepStrictEqual(names({ name: 'Old Hand', phone: '' }), ['x1'], 'a left person is the likeliest match');
  assert.deepStrictEqual(names({ name: 'Parked', phone: '' }), ['x2'], 'and an archived one');
  assert.deepStrictEqual(names({ name: 'Nobody', phone: '12345' }), [], 'a short phone matches nothing');
  const P = require(path.join(V2, 'screens', 'people.js'));
  const m = { user: { id: 'u' }, cache: { drivers: all } };
  ['Ramlal', 'Nobody', 'Geeta Devi'].forEach((n) => {
    assert.deepStrictEqual(names({ name: n, phone: '98290 22222' }), P.duplicates(m, n, '98290 22222', '', '').map((x) => x.d.id).sort(), 'v2 differs for ' + n);
  });
});

/* ====================================================================================================== seats, archive */

test('a person added to a taken seat takes it: the holder comes off, then the new one goes on (two duty rows)', async () => {
  const ctx = ctxFor('owner', null, BASE());
  await C.unseatPerson(ctx, ctx.rows('drivers')[1]);
  const w = ctx.writes;
  assert.strictEqual(w[0][0], 'drivers'); assert.strictEqual(w[0][1].busId, null); assert.strictEqual(w[0][1].driverSlot, null);
  assert.strictEqual(w[1][0], 'dutylog'); assert.strictEqual(w[1][1].reason, 'seat-taken'); assert.strictEqual(w[1][1].busId, null);
  assert(!('by' in w[1][1]), 'the server stamps by from the token');
});

test('seating: the record, the duty row, and the bus field only for a login that may write a bus; driver 2 has no bus field', async () => {
  const cache = BASE(); cache.drivers.push({ id: 'n1', name: 'New Man', crewRole: 'driver', status: 'active', busId: null, docs: {} });
  const own = ctxFor('owner', null, cache);
  await C.seatPerson(own, 'b2', 'd1', 'n1');
  assert.deepStrictEqual(own.writes.map((x) => x[0]), ['drivers', 'dutylog', 'buses']);
  assert.strictEqual(own.writes[0][1].busId, 'b2'); assert.strictEqual(own.writes[0][1].driverSlot, 1);
  assert.strictEqual(own.writes[1][1].reason, 'assign'); assert.strictEqual(own.writes[1][1].regNo, 'RJ14 PB 9001');
  assert.strictEqual(own.writes[2][1].driverCrew, 'New Man');
  const cm = ctxFor('crewmanager', null, cache);
  await C.seatPerson(cm, 'b2', 'd2', 'n1');
  assert.deepStrictEqual(cm.writes.map((x) => x[0]), ['drivers', 'dutylog'], 'the crew manager may not write a bus');
  assert.strictEqual(cm.writes[0][1].driverSlot, 2);
  const con = ctxFor('owner', null, cache);
  await C.seatPerson(con, 'b2', 'con', 'c1');
  assert.strictEqual(con.writes[0][1].driverSlot, null); assert.strictEqual(con.writes[2][1].conductor, 'Geeta Devi');
});

test('archive: the question is built from the facts that apply; cancel writes nothing; yes writes status and the seat row', async () => {
  const d = { id: 'd1', name: 'Ramlal', userId: 'u-d1' };
  assert.strictEqual(C.archiveBody(d, { trips: 0, jobs: 0 }), 'Their login stops.');
  assert.strictEqual(C.archiveBody(d, { trips: 1, jobs: 0 }), 'Their login stops. 1 trip is still open.');
  assert.strictEqual(C.archiveBody(d, { trips: 2, jobs: 3 }), 'Their login stops. 2 trips are still open. 3 job cards are still on them.');
  assert.strictEqual(C.archiveBody(d, { trips: 0, jobs: 1 }), 'Their login stops. 1 job card is still on them.', 'there is a singular');
  assert.strictEqual(C.archiveBody({ id: 'z' }, { trips: 0, jobs: 0 }), '', 'no login, nothing open: no sentence');
  const cache = BASE();
  cache.trips = [{ id: 't1', driverId: 'd1', status: 'active' }, { id: 't2', driverId: 'd1', status: 'closed' }, { id: 't3', driverId: 'd2', status: 'active' }];
  cache.jobcards = [{ id: 'j1', status: 'open', assignees: [{ userId: 'u-d1' }] }, { id: 'j2', status: 'done', assignedTo: 'u-d1' }, { id: 'j3', status: 'in-progress', assignedTo: 'u-d1' }];
  assert.deepStrictEqual(C.openWork(cache.drivers[0], cache.trips, cache.jobcards), { trips: 1, jobs: 2 });
  let asked = null;
  Kit.dialog = (o) => { asked = o; return Promise.resolve(false); };
  let ctx = ctxFor('owner', null, cache);
  await C.archivePerson(ctx, cache.drivers[0]);
  assert.strictEqual(asked.title, 'Archive Ramlal?'); assert.strictEqual(asked.danger, true); assert.strictEqual(asked.ok, 'Archive');
  assert.strictEqual(asked.body, 'Their login stops. 1 trip is still open. 2 job cards are still on them.');
  assert.strictEqual(ctx.writes.length, 0, 'cancel wrote');
  Kit.dialog = (o) => { asked = o; return Promise.resolve(true); };
  ctx = ctxFor('owner', null, cache);
  await C.archivePerson(ctx, cache.drivers[0]);
  assert.strictEqual(ctx.writes[0][1].status, 'archived'); assert(ctx.writes[0][1].archivedAt, 'archivedAt');
  assert.strictEqual(ctx.writes[0][1].busId, 'b1', 'the bus stays on the record so bringing him back restores what he drove');
  assert.strictEqual(ctx.writes[1][0], 'dutylog'); assert.strictEqual(ctx.writes[1][1].reason, 'archived');
});

test('bring back: the login line, no seat stolen, a left person drops the exit fields', async () => {
  const cache = BASE();
  let asked = null;
  Kit.dialog = (o) => { asked = o; return Promise.resolve(true); };
  /* x2 was Driver 1 on b2 and b2 is empty: back in the seat */
  let ctx = ctxFor('owner', null, cache);
  await C.bringBack(ctx, cache.drivers[4]);
  assert.strictEqual(asked.title, 'Bring back Parked?'); assert.strictEqual(asked.body, 'Their login works again.'); assert(!asked.danger);
  assert.strictEqual(ctx.writes[0][1].status, 'active'); assert.strictEqual(ctx.writes[0][1].busId, 'b2');
  assert(ctx.writes.some((w) => w[0] === 'dutylog' && w[1].reason === 'assign'), 'the seat is written back');
  /* the seat has gone to someone else meanwhile */
  const taken = BASE(); taken.drivers[4].busId = 'b1'; taken.drivers[4].driverSlot = 1;
  ctx = ctxFor('owner', null, taken);
  await C.bringBack(ctx, taken.drivers[4]);
  assert.strictEqual(ctx.writes[0][1].status, 'active'); assert.strictEqual(ctx.writes[0][1].busId, null, 'he came back into somebody else\'s seat');
  assert.strictEqual(ctx.writes.length, 1);
  /* a person who left */
  const lft = Object.assign({}, cache.drivers[3], { leftAt: 5, leftReason: 'x', leftReasonKey: 'left', leftNote: 'n', rehire: 'maybe' });
  const b = C.backPatch(lft, NOW, false);
  assert.strictEqual(b.status, 'active'); assert.strictEqual(b.leftAt, null); assert.strictEqual(b.leftReasonKey, null); assert.strictEqual(b.rehire, null);
  Kit.dialog = () => Promise.resolve(false);
  ctx = ctxFor('owner', null, cache);
  await C.bringBack(ctx, cache.drivers[4]);
  assert.strictEqual(ctx.writes.length, 0, 'cancel wrote');
});

test('mark as left: v1 keys, English reason, the seat emptied, one duty row', () => {
  const d = { id: 'd2', name: 'Shyam Lal', crewRole: 'driver', busId: 'b1', driverSlot: 2, status: 'active' };
  const r = C.leftPatch(d, { reason: 'dismissed', day: '2026-12-01', note: 'No-show', rehire: 'no' }, NOW);
  assert.strictEqual(r.status, 'left'); assert.strictEqual(r.leftAt, Date.parse('2026-12-01T00:00:00'));
  assert.strictEqual(r.leftReasonKey, 'dismissed'); assert.strictEqual(r.leftReason, 'Dismissed - No-show'); assert.strictEqual(r.rehire, 'no');
  assert.strictEqual(r.busId, null); assert.strictEqual(r.driverSlot, null);
  assert.strictEqual(C.leftPatch(d, { reason: 'left', day: '', note: '', rehire: '' }, NOW).rehire, null, 'take-back is optional');
  assert.strictEqual(C.leftPatch(d, { reason: 'left', day: '', note: '', rehire: '' }, NOW).leftAt, NOW, 'no day: now');
  const log = C.leftLog(d, 'u-cm', NOW);
  assert.strictEqual(log.reason, 'left'); assert.strictEqual(log.busId, 'b1'); assert.strictEqual(log.by, 'u-cm'); assert(/^dl-/.test(log.id));
});

test('mark as left body: the four reasons as chips, today as the last day, the seat line only when seated, hint "Choose why"', () => {
  const cache = BASE();
  const seated = C.specs.crewLeft({ crewId: 'd2' }, ctxFor('crewmanager', null, cache));
  assert(/Left/.test(seated.body) && /Dismissed/.test(seated.body) && /Retired/.test(seated.body) && /Other/.test(seated.body));
  assert(/value="2026-12-07"/.test(seated.body), 'last day starts as today');
  assert(/Take back again/.test(seated.body) && /Maybe/.test(seated.body));
  assert(/Shyam Lal comes off RJ14 PB 8117 tonight\./.test(seated.body));
  assert(/Choose why/.test(seated.actions[0]) && /aria-disabled="true"/.test(seated.actions[0]));
  assert(!/comes off/.test(C.specs.crewLeft({ crewId: 'x1' }, ctxFor('crewmanager', null, cache)).body), 'nobody on a bus: no line');
});

/* =================================================================================================== docs, notes, incidents */

test('document entry: replaced whole, number and expiry only where the kind carries them, an old photo kept', () => {
  const prev = { photo: 'p1', photoBack: 'pb', number: 'OLD', expiry: 5 };
  const e = C.docEntry(prev, 'license', '', ' RJ14 2020 ', '2029-05-06', 'u1', NOW);
  assert.strictEqual(e.photo, 'p1'); assert.strictEqual(e.photoBack, 'pb'); assert.strictEqual(e.number, 'RJ14 2020');
  assert.strictEqual(e.expiry, Date.parse('2029-05-06')); assert.strictEqual(e.by, 'u1'); assert.strictEqual(e.at, NOW);
  assert.strictEqual(C.docEntry(null, 'license', 'new', 'N', '', 'u1', NOW).photo, 'new');
  assert.strictEqual(C.docEntry(prev, 'license', '', 'N', '', 'u1', NOW).expiry, 5, 'an untouched expiry is kept');
  const ph = C.docEntry(null, 'photo', 'data:y', 'ignored', '2030-01-01', 'u1', NOW);
  assert.strictEqual(ph.number, undefined); assert.strictEqual(ph.expiry, undefined);
  const aa = C.docEntry(null, 'aadhaar', '', '1234', '2030-01-01', 'u1', NOW);
  assert.strictEqual(aa.number, '1234'); assert.strictEqual(aa.expiry, undefined, 'Aadhaar has no expiry');
  const v2 = require(path.join(V2, 'screens', 'people.js'));
  assert.strictEqual(typeof v2.docEntry, 'function');
});

test('note record: v1 shape, append only (the sheet draws no edit or delete), one footnote', () => {
  const r = C.noteRecord('d2', 'warned', '  Late twice  ', 'u-o', 71, null, NOW);
  assert.deepStrictEqual(Object.keys(r).sort(), ['at', 'by', 'createdAt', 'crewId', 'id', 'kind', 'reviewsAt', 'scoreAt', 'starsAt', 'text', 'updatedAt']);
  assert(/^cn-/.test(r.id)); assert.strictEqual(r.text, 'Late twice'); assert.strictEqual(r.scoreAt, 71); assert.strictEqual(r.starsAt, null); assert.strictEqual(r.reviewsAt, 0);
  assert.strictEqual(C.noteRecord('d2', '', 'x', 'u', undefined, null, NOW).kind, 'talked'); assert.strictEqual(C.noteRecord('d2', 'talked', 'x', 'u', undefined, null, NOW).scoreAt, null);
  assert.strictEqual(C.noteRecord('d2', 'talked', 'x', 'u', null, 'rv9', NOW).reviewId, 'rv9', 'from a review the note remembers which');
  const spec = C.specs.crewNote({ crewId: 'd2' }, ctxFor('office', null, BASE()));
  assert(/Talked/.test(spec.body) && /Warned/.test(spec.body) && /Praised/.test(spec.body) && /What was said, in a line or two/.test(spec.body));
  assert(/A saved note cannot be changed\./.test(spec.body)); assert(!/data-act="crDel|crEditNote|Delete/.test(spec.body));
  assert(/Write what was said/.test(spec.actions[0]) && /Save the note/.test(spec.actions[0]));
});

test('crewNote on the reader\'s own record is the lock, even for a login that holds crewNote', () => {
  const cache = BASE();
  assert(/You cannot open this/.test(C.specs.crewNote({ crewId: 'd1' }, ctxFor('crewmanager', { id: 'u-d1' }, cache)).body));
});

test('incident record: whole rupees, v1 type keys, by from the reader; eight kinds as chips', () => {
  const r = C.incidentRecord('d2', 'harsh-brake', '₹ 1,250', ' Near miss ', 'u-o', NOW);
  assert.deepStrictEqual(Object.keys(r).sort(), ['at', 'by', 'cost', 'driverId', 'id', 'note', 'type']);
  assert(/^inc-/.test(r.id)); assert.strictEqual(r.cost, 1250); assert.strictEqual(r.note, 'Near miss'); assert.strictEqual(r.driverId, 'd2');
  assert.strictEqual(C.incidentRecord('d2', 'dent', '', '', 'u', NOW).cost, 0, 'cost is optional');
  const body = C.specs.incident({ crewId: 'd2' }, ctxFor('supervisor', null, BASE())).body;
  ['Scratch', 'Dent', 'Harsh braking', 'Overspeeding', 'Late trip', 'Cleanliness', 'Accident', 'Other'].forEach((k) => assert(body.indexOf('>' + k) >= 0, k));
  assert(/inputmode="numeric"/.test(body) && /sh-unit">₹</.test(body));
  const P = require(path.join(V2, 'screens', 'people.js'));
  assert.strictEqual(typeof P.scoreIndex, 'function');
  const src = fs.readFileSync(path.join(V2, 'screens', 'people.js'), 'utf8');
  ['scratch', 'dent', "'harsh-brake'", 'overspeed', 'late', 'cleanliness', 'accident', 'other'].forEach((k) => assert(src.indexOf(k) >= 0));
});

test('incident record: busId for a seated person on a live bus, no key for an unseated one', () => {
  const cache = BASE(), ctx = ctxFor('supervisor', null, cache);
  const seated = C.seatedBusId(ctx, cache.drivers[1]), none = C.seatedBusId(ctx, cache.drivers[3]);
  assert.strictEqual(seated, 'b1'); assert.strictEqual(none, '');
  assert.strictEqual(C.seatedBusId(ctx, { id: 'z', busId: 'gone' }), '', 'a bus that is not in the fleet is not a live bus');
  const a = C.incidentRecord('d2', 'accident', '', '', 'u', NOW, seated), b = C.incidentRecord('x1', 'accident', '', '', 'u', NOW, none);
  assert.strictEqual(a.busId, 'b1');
  assert(!('busId' in b), 'an unseated person must carry no busId key');
});

/* a stand-in for the sheet's element: the body and action slots, and the taps the kit would route */
function fakeSheet() {
  const slots = { '.k-sheet-body': { innerHTML: 'form' }, '.k-sheet-act': { innerHTML: 'save' } }, acts = {};
  const el = { querySelector: (q) => slots[q] || null, addEventListener() {}, contains: () => true, getAttribute: () => null };
  const real = Kit.on;
  Kit.on = (e, act, fn) => { acts[act] = fn; };
  return { el, slots, acts, closed: 0, close() { this.closed++; }, restore() { Kit.on = real; } };
}

/* 16 Dec review, finding 5: the Accident sheet stays open for the offer, so the refresh after the write found the
   incident sheet on top and drew nothing; the person page kept the old Incidents count and no claim row until reopened. */
test('after an Accident is logged, the person page under it is drawn again as the incident sheet goes: before the claim opens, and on Done or close', async () => {
  const realTop = Kit.sheet.top, realReg = App.registry;
  let drawn = 0;
  const person = { el: { getAttribute: (k) => (k === 'data-sheet' ? 'person' : null), querySelector: () => null }, body: 'old', update(html) { this.body = html; } };
  Kit.sheet.top = () => onTop;
  App.registry = () => ({ sheets: { person: () => ({ body: 'drawn ' + (++drawn), title: 'P' }) } });
  let onTop = null;
  async function logAccident(ctx) {
    const h = fakeSheet();
    h.el.dispatchEvent = () => {};
    h.el.getAttribute = (k) => (k === 'data-sheet' ? 'incident' : null);
    h.close = function () { this.closed++; onTop = person; };    // the kit takes it off the stack at once; onClose comes later
    onTop = h;
    const spec = C.specs.incident({ crewId: 'd2' }, ctx);
    try {
      spec.onOpen(h);
      h.acts.crInc({ args: 'accident' });
      h.acts.crSave({ querySelector: () => null });
      for (let i = 0; i < 8; i++) await Promise.resolve();
    } finally { h.restore(); }
    return { h, spec };
  }
  try {
    const opened = [];
    const ctx = ctxFor('supervisor', null, BASE()); ctx.open = (n, a) => opened.push([n, person.body]);
    const a = await logAccident(ctx);
    assert.strictEqual(ctx.writes.filter((w) => w[0] === 'incidents').length, 1, 'the accident was not written');
    assert.strictEqual(person.body, 'old', 'drawn while the offer still covers it');
    a.h.acts.crClaim();
    assert.deepStrictEqual(opened, [['claim', 'drawn 1']], 'the person page must be drawn before the claim opens over it');

    person.body = 'old'; drawn = 0;
    const b = await logAccident(ctx);
    b.h.acts.crDone();
    b.spec.onClose();                                           // the kit, 270 ms after Done, the close button, a swipe or Back
    assert.strictEqual(person.body, 'drawn 1', 'Done left the person page as it was');

    person.body = 'old'; drawn = 0; onTop = person;
    C.specs.incident({ crewId: 'd2' }, ctx).onClose();          // closed without saving: nothing to draw
    assert.strictEqual(person.body, 'old');
  } finally { Kit.sheet.top = realTop; App.registry = realReg; }
});

test('Accident save shows the claim offer and Done; other kinds close as before; the offer opens claim with the new id', () => {
  const opened = [];
  const ctx = ctxFor('supervisor', null, BASE()); ctx.open = (n, a) => opened.push([n, a]);
  const h = fakeSheet();
  try {
    const rec = C.incidentRecord('d2', 'accident', '', '', 'u', NOW, 'b1');
    assert.strictEqual(C.afterIncident(h, ctx, rec, 'd2'), true);
    assert.strictEqual(h.closed, 0, 'the sheet must stay open for the offer');
    assert(/Prepare the insurance claim/.test(h.slots['.k-sheet-body'].innerHTML), 'no offer drawn');
    assert(/>Done</.test(h.slots['.k-sheet-act'].innerHTML), 'no Done drawn');
    h.acts.crClaim();
    assert.strictEqual(h.closed, 1); assert.deepStrictEqual(opened, [['claim', { incidentId: rec.id }]]);
    const h2 = fakeSheet();
    ['dent', 'late', 'other'].forEach((k) => {
      assert.strictEqual(C.afterIncident(h2, ctx, C.incidentRecord('d2', k, '', '', 'u', NOW, 'b1'), 'd2'), false);
    });
    assert.strictEqual(h2.closed, 3, 'other kinds close straight away'); assert.strictEqual(h2.slots['.k-sheet-body'].innerHTML, 'form');
    h2.restore();
  } finally { h.restore(); }
});

/* ======================================================================================================== the names */

test('alias id is the server\'s rule (v2 reviews.js is the oracle)', () => {
  const R = require(path.join(V2, 'screens', 'reviews.js'));
  [['Ramesh ji', 'RJ14 PB 8117'], ['  Mohan   LAL ', 'rj14pb81'], ['A.B. Singh', 'RJ14PB0081']].forEach((p) => {
    assert.strictEqual(C.aliasId(p[0], p[1]), R.aliasId(p[0], p[1]));
  });
});

test('name queue: a person\'s answer leaves it, Claude\'s stays, a sure suggestion pre-fills Yes, others do not', () => {
  const drivers = BASE().drivers;
  const assign = [{ id: 'a', obs: [{ vehicleNo: 'RJ14PB8117', driver1: 'Ramesh ji', driver2: 'Shyamu', cro: 'Geeta' }, { vehicleNo: 'RJ14PB8117', driver1: 'Ramesh ji' }] }];
  const al = (name, by, status) => ({ id: C.aliasId(name, 'RJ14PB8117'), status: status || 'crew', crewId: 'd1', decidedBy: by });
  const ai = [{ id: C.aliasId('Ramesh ji', 'RJ14PB8117'), pick: 'd1', conf: 'high' }, { id: C.aliasId('Shyamu', 'RJ14PB8117'), pick: 'd2', conf: 'low' }];
  let q = C.nameQueue(assign, [], ai, drivers);
  assert.strictEqual(q.length, 3, 'one per typed name per bus, the repeat once');
  assert.strictEqual(q[0].typed, 'Ramesh ji'); assert.strictEqual(q[0].pick, 'd1'); assert.strictEqual(q[0].pickName, 'Ramlal');
  assert.strictEqual(q.filter((x) => x.typed === 'Shyamu')[0].pick, null, 'a low-confidence suggestion is not a Yes');
  assert.strictEqual(q.filter((x) => x.typed === 'Geeta')[0].role, 'conductor');
  q = C.nameQueue(assign, [al('Ramesh ji', 'u-owner')], ai, drivers);
  assert.strictEqual(q.length, 2, 'answered by a person: gone');
  q = C.nameQueue(assign, [al('Ramesh ji', 'claude')], ai, drivers);
  assert.strictEqual(q.length, 3, 'answered by Claude: stays, so it can be undone');
  const rec = C.aliasRecord(q[0], 'crew', 'd1', 'u-o', NOW);
  assert.deepStrictEqual(Object.keys(rec).sort(), ['crewId', 'decidedAt', 'decidedBy', 'id', 'name', 'regNo', 'role', 'status']);
  assert.strictEqual(C.aliasRecord(q[0], 'generic', 'd1', 'u-o', NOW).crewId, null, 'Not a person names nobody');
  const R = require(path.join(V2, 'screens', 'reviews.js'));
  const o = R.queueRows({ cache: { rbassign: assign, rbaliasai: ai } }, { alias: {} }, drivers);
  assert.deepStrictEqual(C.nameQueue(assign, [], ai, drivers).map((x) => x.id), o.map((x) => x.id), 'v2 orders the queue differently');
});

test('rvNames: a card per name, Yes first and full width, none without a suggestion; the card shows no PNR, seat or fare', () => {
  const cache = BASE();
  cache.rbassign = [{ id: 'a', obs: [{ vehicleNo: 'RJ14PB8117', driver1: 'Ramesh ji', driver2: 'Shyamu', pnr: 'PNR123', seat: 'L4', fare: 540 }] }];
  cache.rbaliasai = [{ id: C.aliasId('Ramesh ji', 'RJ14PB8117'), pick: 'd1', conf: 'high' }];
  const spec = C.specs.rvNames({}, ctxFor('crewmanager', null, cache));
  assert.strictEqual(spec.sub, '2 left');
  assert(/“Ramesh ji”/.test(spec.body) && /fl-ib fl-ib-pass cr-wide/.test(spec.body) && /Yes, Ramlal/.test(spec.body) && /Suggested: Ramlal · 0 reviews/.test(spec.body));
  assert.strictEqual((spec.body.match(/fl-ib-pass/g) || []).length, 1, 'no suggestion, no Yes');
  assert.strictEqual((spec.body.match(/Someone else/g) || []).length, 2); assert.strictEqual((spec.body.match(/Not a person/g) || []).length, 2);
  assert(/RJ14PB8117/.test(spec.body), 'per bus heading');
  assert(!/PNR123|L4|540/.test(spec.body), 'passenger journey details leaked');
  cache.rbassign = [];
  assert(/All names are confirmed/.test(C.specs.rvNames({}, ctxFor('crewmanager', null, cache)).body));
});

/* ======================================================================================================== offline */

test('offline: coaching note, documents and names draw "Needs a connection" and nothing to tap; the rest keep working', () => {
  const cache = BASE();
  cache.coachai = [{ id: 'n1', crewId: 'd2', status: 'draft', week: '2026-12-01', en: { good: 'Calm', fix: 'Late', tip: 'Rest' } }];
  cache.rbassign = [{ id: 'a', obs: [{ vehicleNo: 'RJ14PB8117', driver1: 'Ramesh ji' }] }];
  Object.defineProperty(global, 'navigator', { value: { onLine: false }, configurable: true, writable: true });
  try {
    ['coachNote:{"crewId":"d2"}', 'crewDoc:{"crewId":"d2","kind":"license"}', 'rvNames:{}'].forEach((s) => {
      const n = s.split(':')[0], spec = C.specs[n](JSON.parse(s.slice(n.length + 1)), ctxFor('owner', null, cache));
      assert(/Needs a connection/.test(spec.body), n + ' did not say so');
      assert(!/data-act=|ct-slot|fl-ib/.test(spec.body), n + ' draws something to tap offline');
    });
    assert.strictEqual(App.slotRows('peopleTop', ctxFor('owner', null, cache)).length, 0, 'Names to confirm is hidden offline');
    assert(/cr-name/.test(C.specs.crewAdd({}, ctxFor('owner', null, cache)).body), 'add works offline (local first)');
    assert(/cr-text/.test(C.specs.crewNote({ crewId: 'd2' }, ctxFor('owner', null, cache)).body), 'a note works offline');
  } finally { delete global.navigator; }
  assert(typeof navigator === 'undefined' || navigator.onLine !== false, 'the offline stub was not removed');
  const on = C.specs.coachNote({ crewId: 'd2' }, ctxFor('owner', null, cache));
  assert(/What went well/.test(on.body) && /Calm/.test(on.body) && /What to fix/.test(on.body) && /One tip/.test(on.body));
  assert(/Skip this week/.test(on.actions[0]) && /Approve and send/.test(on.actions[1]) && /k-btn-secondary/.test(on.actions[0]), 'secondary first, primary second');
  assert(/December|Dec/.test(on.sub) || /week of/.test(on.sub), on.sub);
  assert(!/<textarea|<input/.test(on.body), 'the coaching note is read-only (v2 has no edit on it)');
});

/* ============================================================================================ words, floor, wiring */

test('every word is registered with English and Hindi, under the cr prefix, and none draws a symbol character', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'crew.js'), 'utf8');
  const ids = Array.from(new Set((src.match(/\bcr[A-Z][A-Za-z0-9]*(?=: \{ en:)/g) || [])));
  assert(ids.length > 130, 'only ' + ids.length + ' words found');
  ids.forEach((id) => {
    const en = W.t(id), saved = W.lang();
    W.setLang('hi'); const hi = W.t(id); W.setLang(saved);
    assert(en && hi, id);
    if (hi === en) assert(/^[A-Za-z0-9₹ {}.,'·+-]+$/.test(en) || /^\{\d\}$/.test(en) || ['crPhoneHeld'].indexOf(id) >= 0, id + ' has no Hindi of its own: ' + en);
    assert(!/[☀-➿\u{1F300}-\u{1FAFF}]/u.test(en + hi), id + ' has a symbol character');
  });
  assert(!/[☀-➿\u{1F300}-\u{1FAFF}]/u.test(src), 'crew.js has an emoji or symbol in it');
  const used = Array.from(new Set((src.match(/\bt\('(cr[A-Za-z0-9]+)'/g) || []).map((m) => m.slice(3, -1))));
  used.forEach((id) => assert(ids.indexOf(id) >= 0, id + ' is used and not registered'));
});

test('the stylesheet obeys the floor: tokens only, no nesting, no inset, nothing over 300ms; the Hindi footer stacks', () => {
  const css = fs.readFileSync(path.join(NEXT, 'sheets', 'crew.css'), 'utf8');
  assert(!/#[0-9a-f]{3,8}\b|rgba?\(|oklch|color-mix|inset\s*:|@starting-style|\{[^}]*\{/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'a floor rule is broken');
  assert(/\.cr-rv-a \{ display: flex; flex-wrap: wrap; gap: 4px; margin: 6px -12px -8px; \}/.test(css), 'the review button row is the spec rule');
  assert(/:lang\(hi\) \.k-sheet\[data-sheet="coachNote"\] \.k-sheet-act \{ grid-template-columns: 1fr; \}/.test(css));
});

test('the sheets declare the controls that close manageDrivers, crewNote and logIncident', () => {
  const c = App.controls();
  assert.strictEqual(c.crewAdd.manageDrivers.id, 'crew-add'); assert.strictEqual(c.crewNote.crewNote.id, 'crew-note'); assert.strictEqual(c.incident.logIncident.id, 'crew-incident');
  const reg = App.registry().sheets;
  ['crewAdd', 'crewDup', 'crewEdit', 'crewDoc', 'crewLeft', 'crewArchive', 'crewBack', 'coachNote', 'crewNote', 'incident', 'rvNames'].forEach((n) => assert(reg[n], n + ' is not defined'));
  const open = fs.readFileSync(path.join(NEXT, 'screens', 'fleet.js'), 'utf8');
  ['crewDoc'].forEach((n) => assert(open.indexOf("'" + n + "'") >= 0, 'fleet.js no longer opens ' + n));
});

runAll();
