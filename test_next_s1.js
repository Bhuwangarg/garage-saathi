/* Tests for slice S1 of saathi-next-gaps: next/sheets/busadmin.js (add a bus, papers, link GPS, log service, last seen,
 * correct a fill, pump and place on the fill form, "Log diesel").
 * Run: node test_next_s1.js   (plain node, no browser; exits non-zero on any failure)
 *
 * The sheets are glue; what they decide and write is a set of plain functions that take a ctx and return a promise, so the
 * claims below are made on those, against a fake IndexedDB that keeps a log of every put in order:
 *   - a new bus is written with v2's fields and ONLY those, a duplicate registration (a deleted bus included) writes nothing
 *   - a paper changed or removed re-reads the bus from IndexedDB, not the cache, and a removal marks the paper instead of dropping it
 *   - a service is written in the order photos listed -> card -> bus, the card is 'done' and never verified, and the bus
 *     odometer only moves up
 *   - a fill correction re-reads the fills, so a lower reading saved meanwhile still blocks, and it keeps the record's id
 *   - "last seen" is the newest matching event, "not matched" is not "no position", and the scan over a 40,000-event fixture is timed
 *   - every row/button is drawn only to a role that holds its capability, and the fill form says "cannot be changed" only to
 *     a login without editFuelFill
 *   - every ba word has English and Hindi, and the files carry no emoji, hex colour or inset shorthand
 *
 * Each claim was broken once, alone, and watched go red; the build report names which. */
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

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
['fmt', 'night', 'odo', 'cost', 'outside', 'seats', 'caps'].forEach((n) => { global[{ fmt: 'fmt', night: 'Night', odo: 'Odo', cost: 'Cost', outside: 'Outside', seats: 'Seats', caps: 'Caps' }[n]] = require(path.join(V2, n + '.js')); });
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
require(path.join(NEXT, 'screens', 'counter.js'));
const BA = require(path.join(NEXT, 'sheets', 'busadmin.js'));

const DAY = 86400000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();

/* ------------------------------------------------------------------ a fake IndexedDB and a ctx over it */

const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
function env(role, seed) {
  const db = {};
  const log = [];
  Object.keys(seed || {}).forEach((s) => { db[s] = new Map(); seed[s].forEach((r) => db[s].set(r.id, clone(r))); });
  const store = (s) => db[s] || (db[s] = new Map());
  global.DB = {
    get: async (s, id) => clone(store(s).get(id)),
    put: async (s, o) => { log.push(['put', s, o.id]); store(s).set(o.id, clone(o)); return o; },
    _rawAll: async (s) => [...store(s).values()].map(clone)
  };
  global.Sync = {
    markTaken: (rec, field) => { log.push(['mark', field]); return true; },
    queuePhoto: (s, id, field) => { log.push(['queue', s, field]); return true; },
    pendingIds: () => []
  };
  global.S.cache = {};
  Object.keys(db).forEach((s) => { global.S.cache[s] = [...db[s].values()].map(clone); });
  const ctx = {
    user: { id: 'u-' + role, role }, role, desk: false,
    can: (c) => Caps.can(role, c),
    rows: (s) => global.S.cache[s] || [],
    now: () => NOW,
    load: async (names) => { (names || []).forEach((n) => { global.S.cache[n] = [...store(n).values()].map(clone); }); },
    write: async (s, o) => { await global.DB.put(s, o); global.S.cache[s] = [...store(s).values()].map(clone); return o; },
    open: () => null, redraw: () => {}, go: () => {}
  };
  return { ctx, db, log, store };
}

const bus = (o) => Object.assign({ id: 'b1', regNo: 'RJ14 PA 1023', model: 'Volvo', odometer: 100000, odometerAt: NOW - DAY, docs: [], photos: [] }, o || {});

/* ------------------------------------------------------------------ words, files */

test('every ba word has English and Hindi, and no rendered string carries an emoji or symbol', () => {
  const all = W.all();
  const ids = Object.keys(all).filter((k) => /^ba[A-Z]/.test(k));
  assert(ids.length >= 80, 'only ' + ids.length + ' ba words are registered');
  ids.forEach((id) => {
    assert(all[id].en && all[id].hi, id + ' lacks English or Hindi');
    assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(all[id].en + all[id].hi), id + ' has a symbol character');
  });
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'busadmin.js'), 'utf8');
  assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(src), 'busadmin.js carries an emoji or symbol character');
  const css = fs.readFileSync(path.join(NEXT, 'sheets', 'busadmin.css'), 'utf8');
  assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch|color-mix|\binset\s*:/.test(css), 'busadmin.css has a hex colour, rgba(), oklch, color-mix or inset');
});

test('v2/ is not loaded: busadmin.js reads data modules only (no v2/screens, no v2/ui)', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'busadmin.js'), 'utf8');
  assert(!/v2\/screens|v2\/ui|require\(/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'busadmin.js requires or names a v2 screen');
});

/* ------------------------------------------------------------------ registration: sheets and who sees what */

test('the five sheets are defined and each declares the cap it closes', () => {
  const reg = App.registry(), ctl = App.controls();
  ['busAdd', 'busPaper', 'busGps', 'busService', 'fuelEdit'].forEach((n) => assert.strictEqual(typeof reg.sheets[n], 'function', n));
  assert(ctl.busAdd.addBus && ctl.busPaper.addBus && ctl.busGps.addBus, 'addBus');
  assert(ctl.busService.logService, 'logService');
  assert(ctl.busGps.liveMap, 'liveMap');
  assert(ctl.fuelEdit.editFuelFill, 'editFuelFill');
});

test('slot rows: each is drawn only to a role that holds its capability', () => {
  const b = bus();
  const rowsFor = (role, slot, rec) => { const e = env(role, { buses: [b] }); global.S.cache.gpsevents = []; return App.slotRows(slot, e.ctx, rec); };
  const text = (a) => a.join('');
  // busTop: owner and supervisor see all three; crew manager holds liveMap only; store, office, mechanic see none
  ['owner', 'supervisor'].forEach((r) => {
    const t = text(rowsFor(r, 'busTop', b));
    assert(/Not matched to a tracker/.test(t) && /Link GPS/.test(t) && /Log service/.test(t), r + ' busTop: ' + t);
  });
  const cm = text(rowsFor('crewmanager', 'busTop', b));
  assert(/Not matched to a tracker/.test(cm) && !/Link GPS|Log service/.test(cm), 'crewmanager: ' + cm);
  ['store', 'office', 'mechanic', 'driver'].forEach((r) => assert.strictEqual(rowsFor(r, 'busTop', b).length, 0, r + ' sees a busTop row'));
  // Last seen is not tappable; Link GPS and Log service open their sheets
  const ow = rowsFor('owner', 'busTop', b);
  assert(!/data-act/.test(ow[0]) && /data-act="slot"/.test(ow[1]) && /data-act="slot"/.test(ow[2]), 'last seen is an information row');
  // the + beside Buses' search
  ['owner', 'supervisor'].forEach((r) => assert(/sh-plus/.test(App.slotTool('busesTool', env(r, {}).ctx)), r + ' has no +'));
  ['store', 'office', 'mechanic', 'crewmanager'].forEach((r) => assert.strictEqual(App.slotTool('busesTool', env(r, {}).ctx), '', r + ' has a +'));
  // the fill sheet's Edit, and the Counter's Log diesel
  const fill = { kind: 'fuel', id: 'f1', rec: {} };
  ['owner', 'supervisor', 'crewmanager'].forEach((r) => assert(/Edit this fill/.test(text(rowsFor(r, 'fillActions', fill))), r + ' has no Edit this fill'));
  ['store', 'office', 'mechanic'].forEach((r) => assert.strictEqual(rowsFor(r, 'fillActions', fill).length, 0, r + ' can edit a fill'));
  ['store', 'owner', 'supervisor'].forEach((r) => assert(/Log diesel/.test(text(rowsFor(r, 'counterMore'))), r + ' has no Log diesel'));
  assert.strictEqual(rowsFor('mechanic', 'counterMore').length, 0, 'a mechanic has Log diesel');
});

test('Link GPS leaves once the bus matches a tracker; "no position" is not "not matched"', () => {
  const b = bus();
  const e = env('owner', { buses: [b] });
  global.S.cache.gpsevents = [{ id: 'g1', reg: 'RJ14PA1023', at: NOW - 3 * 3600000 }];
  const t = App.slotRows('busTop', e.ctx, b).join('');
  assert(/Last seen 3 h ago/.test(t) && !/Link GPS/.test(t), t);
  global.S.cache.gpsevents = [{ id: 'g2', reg: 'RJ14PA1023' }];
  assert(/No position recorded/.test(App.slotRows('busTop', e.ctx, b).join('')));
  global.S.cache.gpsevents = [{ id: 'g3', reg: 'RJ14PB9999', at: NOW }];
  assert(/Not matched to a tracker/.test(App.slotRows('busTop', e.ctx, b).join('')));
});

test('a sheet function checks its own capability: without it, a lock and no form', () => {
  const e = env('store', { buses: [bus()], fuel: [{ id: 'f1', busId: 'b1', litres: 10, cost: 900, odometer: 100100, at: NOW, full: true }] });
  [['busAdd', {}], ['busPaper', { busId: 'b1', kind: 'puc' }], ['busGps', { busId: 'b1' }], ['busService', { busId: 'b1' }], ['fuelEdit', { kind: 'fuel', id: 'f1' }]].forEach((p) => {
    const spec = BA.sheets[p[0]](p[1], e.ctx);
    assert(/You cannot open this/.test(spec.body) && !spec.actions, p[0] + ' drew a form for a store login');
  });
});

/* ------------------------------------------------------------------ last seen */

test('lastSeen: newest event wins, the plate matches by normalised registration, a deleted event is ignored', () => {
  const ev = [{ reg: 'RJ14 PA 1023', at: 100 }, { reg: 'RJ14PA1023', at: 300 }, { reg: 'rj14-pa-1023', at: 200 }, { reg: 'RJ14PA1023', at: 900, _deleted: true }, { reg: 'RJ14PB0001', at: 999 }];
  assert.deepStrictEqual(BA.lastSeen(ev, 'RJ14 PA 1023'), { matched: true, at: 300 });
  assert.deepStrictEqual(BA.lastSeen(ev, 'RJ14 PA 1024'), { matched: false, at: null });
  assert.deepStrictEqual(BA.lastSeen([{ reg: 'RJ14PA1023' }], 'RJ14 PA 1023'), { matched: true, at: null });
  assert.strictEqual(BA.lastSeen([{ reg: '', at: 5 }], '').matched, false, 'an empty plate matches nothing');
  assert.strictEqual(BA.normReg('RJ14PA811'), BA.normReg('RJ14 PA 0811'));
});

test('the last-seen scan over 40,000 events is timed (the number is printed, the bound is the spec\'s 16 ms)', () => {
  const regs = []; for (let i = 0; i < 90; i++) regs.push('RJ14 P' + String.fromCharCode(65 + (i % 26)) + ' ' + (1000 + i));
  const ev = []; for (let i = 0; i < 40000; i++) ev.push({ id: 'g' + i, reg: regs[i % 90], at: NOW - (i % 5000) * 60000, type: 'overspeed' });
  const runs = [];
  for (let k = 0; k < 15; k++) { const t0 = process.hrtime.bigint(); BA.lastSeen(ev, regs[k]); runs.push(Number(process.hrtime.bigint() - t0) / 1e6); }
  runs.sort((a, b) => a - b);
  console.log('        last-seen scan, 40,000 events x 90 plates, this machine: median ' + runs[7].toFixed(2) + ' ms, worst ' + runs[14].toFixed(2) + ' ms (node, not a Core 2 Duo)');
  assert(runs[7] < 16, 'median ' + runs[7].toFixed(1) + ' ms is over the 16 ms the spec allows; index gpsevents by normReg once per pull');
});

/* ------------------------------------------------------------------ F1: add a bus */

test('busRecord: v2\'s fields and only those; registration upper-cased with one space between runs; interval a number', () => {
  const r = BA.busRecord({ regNo: '  rj14   pb 8117 ', company: ' ABC ', model: '', chassis: 'x', engine: '', serviceIntervalKm: '10000', source: 'nope', odometer: 5 }, NOW);
  assert.deepStrictEqual(Object.keys(r).sort(), ['chassis', 'company', 'createdAt', 'docs', 'engine', 'id', 'model', 'photos', 'regNo', 'serviceIntervalKm', 'updatedAt']);
  assert.strictEqual(r.regNo, 'RJ14 PB 8117');
  assert(/^b-/.test(r.id) && r.serviceIntervalKm === 10000 && r.company === 'ABC' && Array.isArray(r.docs) && r.docs.length === 0);
  assert.strictEqual(BA.busRecord({ regNo: '   ' }, NOW), null);
});

test('doAddBus writes the bus; a duplicate (even a deleted bus, even spelled differently) writes nothing', async () => {
  const e = env('owner', { buses: [bus({ id: 'b9', regNo: 'RJ14 PB 8117', _deleted: true })] });
  const dup = await BA.doAddBus(e.ctx, { regNo: 'rj14pb8117' });
  assert(!dup.ok && dup.why === 'dup', JSON.stringify(dup));
  assert.deepStrictEqual(e.log, [], 'a duplicate wrote something');
  const ok = await BA.doAddBus(e.ctx, { regNo: 'RJ14 PB 9000', model: 'Volvo' });
  assert(ok.ok && ok.id);
  assert.deepStrictEqual(e.log, [['put', 'buses', ok.id]]);
  assert.strictEqual(e.store('buses').get(ok.id).model, 'Volvo');
});

/* ------------------------------------------------------------------ F1: papers */

test('paperDocsSaved / paperDocsRemoved: a paper is added, kept, renewed under a new number, removed by marking', () => {
  const o = { key: 'puc', who: 'u1', now: 5 };
  let d = BA.paperDocsSaved([], Object.assign({ oldNumber: '', had: false, number: 'P1', expiry: 100, photo: '' }, o));
  assert.deepStrictEqual(d, [{ type: 'PUC', number: 'P1', expiry: 100, photo: '' }]);
  const kept = BA.paperDocsSaved(d, Object.assign({ oldNumber: 'P1', had: true, number: 'p1', expiry: 200, photo: 'u' }, o));
  assert.strictEqual(kept.length, 1); assert.strictEqual(kept[0].expiry, 200); assert.strictEqual(kept[0].photo, 'u');
  const renewed = BA.paperDocsSaved(kept, Object.assign({ oldNumber: 'p1', had: true, number: 'P2', expiry: 300, photo: '' }, o));
  assert.strictEqual(renewed.length, 2); assert(renewed[0].removedAt === 5 && renewed[0].ver === 1 && renewed[0].removedBy === 'u1', 'the old copy is marked, not dropped');
  const gone = BA.paperDocsRemoved(renewed, { key: 'puc', number: 'P2', who: 'u1', now: 9 });
  assert(gone[1].removedAt === 9 && gone.length === 2, 'a removal marks and keeps');
  assert.strictEqual(BA.paperDocsRemoved(gone, { key: 'puc', number: 'P2', who: 'u1', now: 9 }), null, 'nothing left to remove');
  assert.strictEqual(BA.paperInForce(gone, 'puc'), null, 'removed papers are not in force');
  // every other paper is written back as read
  const other = [{ type: 'Insurance', number: 'I1', expiry: 7, extra: 'kept' }];
  assert.deepStrictEqual(BA.paperDocsSaved(other, Object.assign({ oldNumber: '', had: false, number: 'P1', expiry: 100, photo: '' }, o))[0], other[0]);
});

test('doSavePaper and doRemovePaper re-read the bus from IndexedDB, not from the cache', async () => {
  const e = env('owner', { buses: [bus({ docs: [{ type: 'Insurance', number: 'I1', expiry: 1 }] })] });
  // another phone added a Fitness paper after this phone's cache was read: the cache does not have it, the database does
  const fresh = e.store('buses').get('b1'); fresh.docs.push({ type: 'Fitness', number: 'F1', expiry: 2 });
  await BA.doSavePaper(e.ctx, { busId: 'b1', key: 'puc', number: 'P1', expiry: 50, photo: '' });
  const docs = e.store('buses').get('b1').docs;
  assert.deepStrictEqual(docs.map((d) => d.type), ['Insurance', 'Fitness', 'PUC'], 'the paper another phone wrote was lost');
  await BA.doRemovePaper(e.ctx, { busId: 'b1', key: 'puc', number: 'P1' });
  assert(e.store('buses').get('b1').docs[2].removedAt, 'not marked');
});

/* ------------------------------------------------------------------ F1: link GPS (D9) */

test('doSaveGps rewrites regNo, refuses another bus\'s plate, and allows this bus\'s own', async () => {
  const e = env('owner', { buses: [bus(), bus({ id: 'b2', regNo: 'RJ14 PB 8117' })] });
  const dup = await BA.doSaveGps(e.ctx, { busId: 'b1', regNo: 'rj14pb8117' });
  assert(!dup.ok && dup.why === 'dup' && e.log.length === 0);
  const self = await BA.doSaveGps(e.ctx, { busId: 'b1', regNo: 'rj14pa1023' });
  assert(self.ok, 'a bus clashed with itself');
  assert.strictEqual(e.store('buses').get('b1').regNo, 'RJ14PA1023');
  assert.strictEqual(e.store('buses').get('b1').model, 'Volvo', 'the rest of the row is kept');
});

/* ------------------------------------------------------------------ F2: log service */

test('serviceNeed names the first thing missing, in the order the fields appear', () => {
  const b = bus(), st = { before: '', after: '', bill: '' };
  const f = (o) => Object.assign({ what: '', odo: '', vendor: '' }, o);
  assert.strictEqual(BA.serviceNeed(f({}), st, b), 'Write what was done');
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil' }), st, b), 'Type the reading');
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil', odo: 'abc' }), st, b), 'Type the reading');
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil', odo: '99000' }), st, b), 'The reading cannot be lower than 1,00,000 km');
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil', odo: '100500' }), st, b), 'Add the before photo');
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil', odo: '100500' }), { before: 'x', after: '', bill: '' }, b), 'Add the after photo');
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil', odo: '100500' }), { before: 'x', after: 'y', bill: '' }, b), null);
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil', odo: '100500', vendor: 'Raju Garage' }), { before: 'x', after: 'y', bill: '' }, b), "Add the vendor's bill");
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil', odo: '100500', vendor: 'Raju Garage' }), { bill: 'z' }, b), null, 'with a vendor the bill replaces the pair');
  // a broken odometer is never asked
  assert.strictEqual(BA.serviceNeed(f({ what: 'Oil' }), { before: 'x', after: 'y' }, bus({ odoBroken: true })), null);
});

test('doSaveService: photos marked and queued first, then the card, then the bus; the card is done and unverified', async () => {
  const e = env('supervisor', { buses: [bus({ lastServiceOdo: 90000 })] });
  const card = await BA.doSaveService(e.ctx, { busId: 'b1', fields: { what: 'Oil and filter', parts: 'Oil 18 L', vendor: '', hours: '1.5', odo: 100500, date: '2026-12-06', before: 'data:image/jpeg;base64,AAA', after: 'data:image/jpeg;base64,BBB', bill: '' } });
  assert.deepStrictEqual(e.log.map((l) => l.join(':')), ['mark:beforePhotos', 'mark:afterPhotos', 'queue:jobcards:beforePhotos', 'queue:jobcards:afterPhotos', 'put:jobcards:' + card.id, 'put:buses:b1']);
  const c = e.store('jobcards').get(card.id);
  assert.strictEqual(c.status, 'done'); assert(c.verifiedBy === null && c.verifiedAt === null, 'a service must not close itself verified');
  assert.strictEqual(c.closedBy, 'u-supervisor'); assert.strictEqual(c._closedHere, 'u-supervisor');
  assert(/^Service — Oil and filter/.test(c.problem) && /Oil 18 L/.test(c.problem), c.problem);
  assert.strictEqual(c.labourHours, 1.5); assert.strictEqual(c.odometer, 100500); assert.strictEqual(c.beforePhotos.length, 1); assert.strictEqual(c.billPhotos.length, 0);
  const b = e.store('buses').get('b1');
  assert.strictEqual(b.lastServiceOdo, 100500); assert.strictEqual(b.odometer, 100500); assert.strictEqual(b.lastServiceDate, Date.parse('2026-12-06T00:00:00Z'));
});

test('doSaveService: an outside vendor puts the bill, not the pair, on the card; the bus odometer never goes down', async () => {
  const e = env('owner', { buses: [bus({ odometer: 120000 })] });
  const card = await BA.doSaveService(e.ctx, { busId: 'b1', fields: { what: 'Gearbox', vendor: 'Raju', odo: 110000, date: '', before: 'data:x', after: 'data:y', bill: 'data:z' } });
  const c = e.store('jobcards').get(card.id);
  assert(c.beforePhotos.length === 0 && c.afterPhotos.length === 0 && c.billPhotos.length === 1 && c.externalVendor === 'Raju');
  assert.strictEqual(e.store('buses').get('b1').odometer, 120000, 'the odometer moved down');
  assert.strictEqual(e.store('buses').get('b1').lastServiceOdo, 110000);
  // a blank reading leaves the odometer and lastServiceOdo alone
  const e2 = env('owner', { buses: [bus({ lastServiceOdo: 5 })] });
  await BA.doSaveService(e2.ctx, { busId: 'b1', fields: { what: 'x', vendor: '', odo: null, date: '', before: 'data:x', after: 'data:y' } });
  assert.strictEqual(e2.store('buses').get('b1').lastServiceOdo, 5); assert.strictEqual(e2.store('buses').get('b1').odometer, 100000);
});

test('checkReading re-reads the bus: lower than what is stored now blocks, far above asks once, a broken bus is never asked', async () => {
  const e = env('owner', { buses: [bus({ odometer: 100000, odometerAt: NOW })] });
  assert.deepStrictEqual(await BA.checkReading(e.ctx, 'b1', 100500), {});
  assert.deepStrictEqual(await BA.checkReading(e.ctx, 'b1', 99000), { low: 100000 });
  const far = await BA.checkReading(e.ctx, 'b1', 160000);
  assert(far.far && /Save it anyway/.test(Odo.farText(far.far)), JSON.stringify(far));
  assert.deepStrictEqual(await BA.checkReading(e.ctx, 'b1', null), {});
  const e2 = env('owner', { buses: [bus({ odoBroken: true })] });
  assert.deepStrictEqual(await BA.checkReading(e2.ctx, 'b1', 50), {});
});

/* ------------------------------------------------------------------ F4: pump, place, correction */

test('parsePlace reads "lat, lng", a map link with @, q= and !3d!4d, in range only', () => {
  assert.deepStrictEqual(BA.parsePlace('26.9124, 75.7873'), { lat: 26.9124, lng: 75.7873 });
  assert.deepStrictEqual(BA.parsePlace('https://www.google.com/maps/@26.91,75.78,17z'), { lat: 26.91, lng: 75.78 });
  assert.deepStrictEqual(BA.parsePlace('https://maps.google.com/?q=26.91,75.78'), { lat: 26.91, lng: 75.78 });
  assert.deepStrictEqual(BA.parsePlace('x/data=!3d26.91!4d75.78'), { lat: 26.91, lng: 75.78 });
  assert.strictEqual(BA.parsePlace('95.0, 75.0'), null); assert.strictEqual(BA.parsePlace('HP pump'), null); assert.strictEqual(BA.parsePlace(''), null);
});

test('knownPumps: distinct, newest first, from the last 200 fills; applyFill writes pump, place, lat and lng as v2 does', () => {
  const fills = [{ pump: 'HP Ajmer Road', at: 1 }, { pump: 'hp  ajmer road', at: 3 }, { pump: 'IOC Sikar', at: 2 }, { at: 9 }, { pump: 'Gone', at: 10, _deleted: true }];
  assert.deepStrictEqual(BA.knownPumps(fills), ['hp ajmer road', 'IOC Sikar']);
  const r = BA.applyFill({ id: 'f' }, { pump: '  HP   pump ', place: '26.91, 75.78' }, false);
  assert.deepStrictEqual(r, { id: 'f', pump: 'HP pump', place: '26.91, 75.78', lat: 26.91, lng: 75.78 });
  const t = BA.applyFill({ id: 'f' }, { pump: '', place: 'near the bridge' }, false);
  assert.deepStrictEqual(t, { id: 'f', place: 'near the bridge' }, 'a place that is not a position is kept as text only');
  const cleared = BA.applyFill({ id: 'f', pump: 'A', place: 'p', lat: 1, lng: 2 }, { pump: '', place: '' }, true);
  assert.deepStrictEqual(cleared, { id: 'f' }, 'emptied on a correction: all three go');
});

const FILLS = [
  { id: 'f1', busId: 'b1', at: NOW - 3 * DAY, litres: 100, cost: 9000, odometer: 99000, full: true },
  { id: 'f2', busId: 'b1', at: NOW - 2 * DAY, litres: 80, cost: 7200, odometer: 99800, full: true, pump: 'HP', lat: 1, lng: 2, place: 'x' },
  { id: 'f3', busId: 'b1', at: NOW - 1 * DAY, litres: 90, cost: 8100, odometer: 100400, full: false }
];

test('doEditFill: keeps the id and untouched fields, rewrites the changed ones, validates like a new fill', async () => {
  const e = env('owner', { buses: [bus()], fuel: FILLS });
  const r = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f2', vals: { litres: '85.5', cost: '7700', odometer: '99900', full: 'part' }, extra: { pump: 'IOC', place: '' } });
  assert(r.ok, JSON.stringify(r));
  assert.deepStrictEqual(e.log, [['put', 'fuel', 'f2']]);
  const f = e.store('fuel').get('f2');
  assert.deepStrictEqual([f.id, f.busId, f.at, f.litres, f.cost, f.odometer, f.full, f.pump], ['f2', 'b1', NOW - 2 * DAY, 85.5, 7700, 99900, undefined, 'IOC'], 'no full/part any more (owner, 7 Dec)');
  assert(f.place === undefined && f.lat === undefined, 'place emptied: place, lat, lng go');
  assert.strictEqual(e.store('fuel').size, 3, 'a correction never adds or deletes a fill');
  const bad = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f2', vals: { litres: '', cost: '1', odometer: '', full: 'full' }, extra: {} });
  assert(!bad.ok && /litres/i.test(bad.reason), JSON.stringify(bad));
});

test('doEditFill re-reads: a lower reading saved meanwhile still blocks; a later fill\'s higher reading does not block a fix to an earlier one', async () => {
  const e = env('supervisor', { buses: [bus()], fuel: FILLS });
  // between opening the sheet and saving, another phone saved a fill at 99,900, earlier than f3 and later than f2's old reading
  e.store('fuel').set('f9', { id: 'f9', busId: 'b1', at: NOW - 2 * DAY + 3600000, litres: 10, cost: 900, odometer: 99900, full: true });
  const low = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f3', vals: { litres: '90', cost: '8100', odometer: '99850', full: 'part' }, extra: {} });
  assert(!low.ok && /lower than the last reading, 99,?900/.test(low.reason) || !low.ok && /99,900/.test(low.reason), JSON.stringify(low));
  assert.deepStrictEqual(e.log, [], 'a blocked correction wrote');
  const early = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f1', vals: { litres: '100', cost: '9000', odometer: '98900', full: 'full' }, extra: {} });
  assert(early.ok, 'fixing the earliest fill was refused: ' + JSON.stringify(early));
});

test('doEditFill: AdBlue has no odometer, pump or place; diesel asks the reading even on a bus marked broken (owner, 7 Dec)', async () => {
  const e = env('owner', { buses: [bus({ odoBroken: true })], fuel: FILLS, def: [{ id: 'd1', busId: 'b1', at: NOW, litres: 5, cost: 400, odometer: 0 }] });
  const r = await BA.doEditFill(e.ctx, { kind: 'def', id: 'd1', vals: { litres: '6', cost: '450' }, extra: { pump: 'nope', place: 'nope' } });
  assert(r.ok, JSON.stringify(r));
  const d = e.store('def').get('d1');
  assert(d.litres === 6 && d.cost === 450 && d.pump === undefined && d.place === undefined && d.full === undefined, JSON.stringify(d));
  const low = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f2', vals: { litres: '80', cost: '7200', odometer: '1' }, extra: {} });
  assert(!low.ok, 'a lower reading on a broken-marked bus was taken: ' + JSON.stringify(low));
  const blank = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f2', vals: { litres: '80', cost: '7200', odometer: '' }, extra: {} });
  assert(!blank.ok && /km reading/i.test(blank.reason), 'a diesel fill saved with no reading: ' + JSON.stringify(blank));
  const k = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f2', vals: { litres: '80', cost: '7200', odometer: '99850' }, extra: {} });
  assert(k.ok && e.store('fuel').get('f2').odometer === 99850, 'the corrected reading was not written');
});

test('fuelEdit sheet: fixed bus not tappable, fields filled, no Diesel/AdBlue segment, no delete, one primary button', () => {
  const e = env('owner', { buses: [bus()], fuel: FILLS });
  const s = BA.sheets.fuelEdit({ kind: 'fuel', id: 'f2' }, e.ctx);
  assert(/RJ14 PA 1023/.test(s.body) && !/data-act="n4PickBus"/.test(s.body) && !/k-seg\b/.test(s.body) && !/data-act="n4Kind"/.test(s.body));
  assert(/id="n4-lit"[^>]*value="80"/.test(s.body) && /id="n4-amt"[^>]*value="7200"/.test(s.body) && /id="n4-odo"[^>]*value="99800"/.test(s.body));
  assert(/id="ba-pump"[^>]*value="HP"/.test(s.body) && /id="ba-place"[^>]*value="x"/.test(s.body));
  assert(!/delete|remove/i.test(s.body), 'a correction has no delete');
  assert.strictEqual(s.actions.length, 1); assert(/Save the change/.test(s.actions[0]));
  const d = BA.sheets.fuelEdit({ kind: 'def', id: 'nope' }, e.ctx);
  assert(!d.actions, 'a missing fill draws no form');
});

test('the new-fill form (fleet.js entrySpec): Pump and Where after the figures; "cannot be changed" only for a login without editFuelFill', () => {
  const spec = (role) => { const e = env(role, { buses: [bus()], fuel: FILLS }); return App.registry().sheets.fuelEntry({ busId: 'b1' }, e.ctx); };
  const st = spec('store').body, ow = spec('owner').body;
  assert(/id="ba-pump"/.test(st) && /list="ba-pumps"/.test(st) && /<datalist id="ba-pumps"><option value="HP">/.test(st) && /id="ba-place"/.test(st) && /Use my location/.test(st));
  assert(st.indexOf('id="n4-odo"') < st.indexOf('id="ba-pump"') && st.indexOf('id="ba-pump"') < st.indexOf('data-control="fuel-save"'), 'order');
  assert(/A saved fill cannot be changed/.test(st), 'the store is not told');
  assert(!/A saved fill cannot be changed/.test(ow), 'the owner is told a fill cannot be changed');
  const def = (() => { const e = env('store', { buses: [bus()], fuel: FILLS }); return App.registry().sheets.fuelEntry({ busId: 'b1', kind: 'def' }, e.ctx).body; })();
  assert(!/id="ba-pump"/.test(def), 'AdBlue has no pump or place');
});

test("the new-fill form follows the original app (owner, 14 Dec): reading filled in, odometer and full-tank ticks, date last", () => {
  const e = env('owner', { buses: [bus(), bus({ id: 'b2', regNo: 'B2', odoBroken: true })], fuel: FILLS });
  const s = App.registry().sheets.fuelEntry({ busId: 'b1' }, e.ctx).body;
  assert(/id="n4-odo"[^>]*value="100400"/.test(s), 'the reading is filled in from the bus and its fills');
  assert(/Odometer now \(km\)/.test(s) && /Odometer not working on this bus/.test(s) && !/No km reading/.test(s));
  assert(/id="n4-full"[^>]*checked/.test(s) && /Filled to full \(needed for accurate km\/l\)/.test(s), 'full tank, on by default');
  const order = ['id="n4-lit"', 'id="n4-amt"', 'id="n4-odo"', 'id="n4-panelhost"', 'id="n4-nokm"', 'id="ba-pump"', 'id="n4-full"', 'id="n4-day"', 'data-control="fuel-save"'].map((k) => s.indexOf(k));
  assert(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), 'order ' + order);
  assert(!/n4-lowerok|n4-higherok/.test(s), 'no tick boxes for a lower reading: the second Save records it');
  const br = App.registry().sheets.fuelEntry({ busId: 'b2' }, e.ctx).body;
  assert(/id="n4-nokm"[^>]*checked/.test(br) && !/id="n4-odo"/.test(br), 'a bus marked broken comes ticked, no reading asked');
  const def = App.registry().sheets.fuelEntry({ busId: 'b1', kind: 'def' }, e.ctx).body;
  assert(!/id="n4-full"|id="n4-nokm"|n4-panelhost/.test(def), 'AdBlue keeps its own form');
});

test('fuelEdit keeps a part fill a part fill, and can put it right', async () => {
  const e = env('owner', { buses: [bus()], fuel: FILLS });
  assert(/id="n4-full"(?![^>]*checked)/.test(BA.sheets.fuelEdit({ kind: 'fuel', id: 'f3' }, e.ctx).body), 'f3 is a part fill: unticked');
  assert(/id="n4-full"[^>]*checked/.test(BA.sheets.fuelEdit({ kind: 'fuel', id: 'f2' }, e.ctx).body));
  let r = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f2', vals: { litres: '80', cost: '7200', odometer: '99800', full: false }, extra: {} });
  assert(r.ok && e.store('fuel').get('f2').full === false, 'unticked saves a part fill');
  r = await BA.doEditFill(e.ctx, { kind: 'fuel', id: 'f2', vals: { litres: '80', cost: '7200', odometer: '99800', full: true }, extra: {} });
  assert(r.ok && e.store('fuel').get('f2').full === undefined, 'ticked is a full tank again');
});

/* ------------------------------------------------------------------ the sheets draw */

test('busAdd draws Registration, then Details with Service every = 10000 km, one primary button with its hint', () => {
  const e = env('owner', { buses: [bus({ company: 'Mahalaxmi' }), bus({ id: 'b2', regNo: 'X', company: 'mahalaxmi' })] });
  const s = BA.sheets.busAdd({}, e.ctx);
  assert(/id="ba-reg"/.test(s.body) && /autocapitalize="characters"/.test(s.body) && /sh-stack/.test(s.body) && /placeholder="RJ14 PB 8117"/.test(s.body));
  assert(/id="ba-every"[^>]*value="10000"/.test(s.body) && />km</.test(s.body));
  assert(/<datalist id="ba-companies"><option value="Mahalaxmi"><\/datalist>/.test(s.body), 'distinct companies');
  assert.strictEqual(s.actions.length, 1); assert(/Add the bus/.test(s.actions[0]) && /Type the registration/.test(s.actions[0]) && /aria-disabled="true"/.test(s.actions[0]));
});

test('busPaper: the paper\'s name for title, the registration for sub; Remove only when the paper exists', () => {
  const e = env('owner', { buses: [bus({ docs: [{ type: 'PUC', number: 'P-1', expiry: NOW + 5 * DAY }] })] });
  const has = BA.sheets.busPaper({ busId: 'b1', kind: 'puc' }, e.ctx), none = BA.sheets.busPaper({ busId: 'b1', kind: 'fitness' }, e.ctx);
  assert.strictEqual(has.title, 'PUC'); assert.strictEqual(has.sub, 'RJ14 PA 1023'); assert.strictEqual(none.title, 'Fitness');
  assert(/Remove this paper/.test(has.body) && /value="P-1"/.test(has.body) && /type="date"/.test(has.body) && /value="2026-12-12"/.test(has.body));
  assert(!/Remove this paper/.test(none.body) && /Choose the expiry date/.test(none.actions[0]));
});

test('busService: Before/After pair, a broken odometer says so and asks no reading', () => {
  const e = env('owner', { buses: [bus(), bus({ id: 'b2', regNo: 'B2', odoBroken: true })] });
  const s = BA.sheets.busService({ busId: 'b1' }, e.ctx), b = BA.sheets.busService({ busId: 'b2' }, e.ctx);
  assert(/id="ba-sv-odo"/.test(s.body) && /fl-thumbs/.test(s.body) && /Before/.test(s.body) && /After/.test(s.body) && /value="2026-12-07"/.test(s.body));
  assert(!/id="ba-sv-odo"/.test(b.body) && /No reading is asked/.test(b.body));
  assert(/Write what was done/.test(s.actions[0]));
});

runAll();
