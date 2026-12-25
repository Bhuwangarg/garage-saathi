/* Two people, one record, one of them with no signal: what each change is worth once both devices have synced.
 * Run: node test_seam_data.js     (no browser; exits non-zero on any failure)
 *
 * THE SEAM. v2/db.js says what a device changed and from which copy (`touched` and `base`), v2/sync.js sends it with
 * the record, sync_server.py puts back what the device did not change, judges the rest and stamps it, and
 * v2/pullapply.js lets that answer onto the phone (docs/v2/plan/v2-contract.md sections 4.4 and 4.7). Each half has its
 * own suite against a stand-in for the other: test_v2_stale.js and test_v2_pullapply.js against a server that answers
 * as told, test_push_base.py and test_push_base_fields.py against a body written by hand. Here the real pages of
 * Saathi Next, each person signed in on a device of their own, talk to the real server (v2_seam_kit.js), and every
 * change is made by the app's own function where it has one to call.
 *
 * After each case the record is compared field by field on every device with what the server sends that person, and so
 * is what waits to go, what was put aside, and what anybody was told.
 *
 *   1  a mechanic's note and four labour hours offline, a part asked for meanwhile: all three land
 *   2  labour hours alone offline, the card closed meanwhile: both land (and the larger hours stand)
 *   3  a mechanic's note offline on a card closed meanwhile: the close stays, the note lands -- pushed first, pulled
 *      first, from a phone whose clock was put back while it had no signal, and from one shut and started in 2009
 *   4  a reading put right by the owner, down: it holds on every device, twice in a row, and against an older copy of
 *      the record sent later; a mechanic's lower one does not
 *   5  a part issued offline on a card moved to another mechanic meanwhile: the move stays, the part lands, and the
 *      mechanic taken off it sees it leave My work, a note of his own on it or not, written before the move or after
 *   6  a desk's remark on an old copy of a card closed and signed off since: both stay
 *   7  a crew manager's phone number on an old copy of a driver marked left since: still left, their login still off
 *   9  a diesel fill put right in either app's own form, by taking something off it (Filled to full, "Odometer not
 *      working", the pump, Where, the reading): off it stays, on that device, on another, and after the next
 *      correction, of something else, in either app
 *  10  the diesel calendar, one fill and two people: a day given to it by one and a bus by the other, from an older
 *      copy, both land; a removal from an older copy takes nobody's correction with it, nor does the Put back; and the
 *      phone of whoever did it says that they did
 *
 * Env: SEAMDATA_PORT (scripts/run-tests.py gives it one), SEAMDATA_SERVER and SEAMDATA_CLIENT (another tree's server or
 * pages: how a break is shown to go red, and how the build before is compared), SEAMDATA_ONLY (a pattern of case names). */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_seam_kit.js');
const { same } = kit;

const K = kit({ prefix: 'SEAMDATA', people: ['u-owner', 'u-sup', 'u-store', 'u-m1', 'u-m2', 'u-d1'],
  // Everybody's requests come from one process in seconds; the limit on them is test_ratelimit's subject.
  env: { RL_SYNC_PER_MIN: '100000' }, before });
const { check, everywhere, quietly } = K;

const HOUR = 3600000, T = Date.now() - 6 * HOUR;
const PH = (n) => '/uploads/' + String(n).padStart(32, '0') + '.jpg';
/* A card as the garage has it when a bus is being worked on: photographed before and after, one mechanic on it. */
const card = (id, more) => ({ store: 'jobcards', id, at: T + HOUR, data: Object.assign({ busId: 'b-sd-1', problem: 'Clutch slipping', priority: 'medium',
  status: 'in-progress', assignees: [{ userId: 'u-m1', task: '' }], assignedTo: 'u-m1', partRequests: [], partsUsed: [], labourHours: 0,
  beforePhotos: [PH(1), PH(2)], afterPhotos: [PH(3), PH(4)], remark: '', notes: '', createdBy: 'u-sup', createdAt: T }, more) });
/* A fill saved at the pump: a full tank, where it was, and no reading or one. */
const fill = (id, more) => ({ store: 'fuel', id, at: T + HOUR, data: Object.assign({ busId: 'b-sd-1', at: T + HOUR, loggedAt: T + HOUR, by: 'u-sup', litres: 120, cost: 11040,
  pump: 'Test Pump Old', place: '26.91240, 75.78730', lat: 26.9124, lng: 75.7873 }, more) });
const FIXTURE = [
  { store: 'buses', id: 'b-sd-1', at: T, data: { regNo: 'XX00 SD 0001', model: 'Test Coach', company: 'Test Travels', odometer: 118000, odometerAt: T, docs: [], photos: [] } },
  { store: 'buses', id: 'b-sd-2', at: T, data: { regNo: 'XX00 SD 0002', model: 'Test Coach', company: 'Test Travels', odometer: 1250000, odometerAt: T, docs: [], photos: [] } },
  { store: 'parts', id: 'p-sd-1', at: T, data: { name: 'Clutch plate', partNo: 'SD-1', unit: 'pc', qty: 10, minQty: 2, unitCost: 500 } },
  { store: 'drivers', id: 'c-sd-1', at: T, data: { name: 'Test Driver One', phone: '9000000001', altPhone: '', role: 'driver', status: 'active', userId: 'u-d1',
    busId: 'b-sd-1', driverSlot: 'driver1', joinedAt: T, address: 'Test Lane 1' } },
].concat(['f-sd-1', 'f-sd-2', 'f-sd-3', 'f-sd-4'].map((id) => fill(id, { full: true, noKm: true, odometer: 0 })),
  ['f-sd-5', 'f-sd-6'].map((id) => fill(id, { full: true, odometer: 118400 })),
  // for the calendar: the log starts long before, and each fill of its own bus-day
  [['f-sd-0', 60], ['f-sd-7', 20], ['f-sd-8', 19]].map(([id, days]) => { const f = fill(id, { full: true, odometer: 118000 - days * 100 }); f.data.at = f.data.loggedAt = T - days * 24 * HOUR; return f; }),
  ['1', '2', '2b', '3', '3b', '3c', '3d', '4', '4b', '5', '5b', '5c', '6'].map((n) => card('j-sd-' + n)));

let owner, sup, store, m1, m2, crew, desk, all;
async function before() {
  await K.seed(FIXTURE);
  const cm = await K.makeUser('Test Crew Manager', 'crewmanager'), dk = await K.makeUser('Test Desk', 'supervisor');
  [owner, sup, store, m1, m2, crew, desk] = all = ['owner', 'supervisor', 'store', 'mechanic one', 'mechanic two', 'crew manager', 'desk'].map((n) => K.device(n));
  const who = ['u-owner', 'u-sup', 'u-store', 'u-m1', 'u-m2', cm, dk];
  for (let i = 0; i < all.length; i++) { await all[i].open(); await all[i].signIn(who[i]); }
}
async function sync(...list) { for (const d of list) if (!await d.sync()) throw new Error(d.name + ' did not finish syncing: ' + JSON.stringify(d.owes())); }
const server = async (st, id) => (await K.row(st, id) || {}).data;
const last = (d, st, id) => d.sent(st, id).pop() || {};

/* What the sheets of the job card write, through NextJob.edit as they do (next/screens/jobcard.js: closeNow, jVerify,
 * jCrew, npSend). */
const close = (d, id, hours) => d.edit(id, (c) => { if (hours) c.labourHours = hours; c.status = 'done'; c.closedAt = Date.now(); c._closedHere = d.uid; });
const signOff = (d, id) => d.edit(id, (c) => { if (!d.NextJob.mayVerify(c, d.S.user, d.ctx().can)) return false; c.status = 'verified'; c.verifiedBy = d.uid; c.verifiedAt = Date.now(); });
const putOn = (d, id, uid) => d.edit(id, (c) => { c.assignees = [{ userId: uid, task: '' }]; c.assignedTo = uid; });
const askPart = (d, id, qty) => d.edit(id, (c) => { c.partRequests = (c.partRequests || []).concat([d.NextJob.requestRecord({ id: 'p-sd-1', name: 'Clutch plate' }, qty, '', d.S.user, Date.now())]); });
/* My work as the mechanic's own rows draw it: the card on top, and what is next. */
async function myWork(d) {
  const s = d.NextMyWork.state(await d.read(d.NextMyWork.STORES), d.uid, { now: Date.now() });
  return [s.hero].concat(s.next).filter(Boolean).map((c) => c.id);
}

/* A form as the app draws it, the box's id (Next) or data-field (v2) -> what is in it; a tick is true or false. */
function form(html) {
  const plain = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const out = {};
  html.replace(/<input\b([^>]*)>|<select\b([^>]*)>([\s\S]*?)<\/select>/g, (all, input, select, options) => {
    const a = input || select, at = (n) => { const x = new RegExp('(?:^|\\s)' + n + '="([^"]*)"').exec(a); return x ? plain(x[1]) : ''; };
    const on = select ? /<option value="([^"]*)" selected/.exec(options) : null;
    out[at('id') || at('data-field')] = select ? (on ? on[1] : '') : at('type') === 'checkbox' ? /\schecked(\s|$)/.test(a) : at('value');
  });
  return out;
}
/* "Edit this fill" as the person at the device does it, in the app open there: the form as that app draws it for the fill
 * the device holds, `change` typed into it, and its own Save (next/sheets/busadmin.js, v2/screens/fuel.js saveFill). */
async function correct(d, id, change) {
  if (d.page.app === 'next') {
    await d.read(['fuel', 'buses']);
    const f = form(d.NextBusAdmin.sheets.fuelEdit({ kind: 'fuel', id }, d.ctx()).body);
    const x = Object.assign({ litres: f['n4-lit'], cost: f['n4-amt'], odometer: f['n4-odo'] || '', noKm: f['n4-nokm'], full: f['n4-full'], pump: f['ba-pump'], place: f['ba-place'] }, change);
    const r = await d.NextBusAdmin.doEditFill(d.ctx(), { kind: 'fuel', id,
      vals: { litres: x.litres, cost: x.cost, odometer: x.noKm ? '' : x.odometer, noKm: x.noKm, full: x.full, day: x.day, busId: x.busId, allowLower: true, allowHigher: true },
      extra: { pump: x.pump, place: x.place } });
    if (!r.ok) throw new Error('Saathi Next would not save the correction: ' + r.reason);
    return;
  }
  const rec = await d.DB.get('fuel', id), bus = await d.DB.get('buses', rec.busId), F = d.Fuel;
  const html = F.fillSheet({ kind: 'fuel', edit: { bus, rec, store: 'fuel' }, fills: await d.DB.all('fuel') }), f = form(html);
  const x = Object.assign({ litres: f.litres, cost: f.cost, odometer: f.odometer, full: f.full === 'full', pump: f.pump, place: f.place }, change);
  const v = F.validateFill({ kind: 'fuel', busId: f.busId, litres: x.litres, cost: x.cost, odometer: x.odometer, full: x.full ? 'full' : 'part' }, { lastKm: Number((/data-last="(\d+)"/.exec(html) || [])[1]) || null, broken: false, edit: true });
  if (!v.ok) throw new Error('v2 would not save the correction: ' + v.reason);
  await F.writeFill({ kind: 'fuel', edit: await d.DB.get('fuel', id), vals: v, busId: f.busId, pump: x.pump, place: x.place, me: d.S.user, point: F.parseLatLng(x.place) || null });
}
/* The app shut on this device and that one opened: the same person, on what the other left. */
async function inApp(d, app) { if (d.page.app !== app) { await d.close(); await d.open({ app }); } }

K.run([
  ['1. a note and four labour hours offline, a part asked for meanwhile', async () => {
    const j = 'j-sd-1', from = (await m1.row('jobcards', j)).updatedAt;
    m1.offline();
    await m1.edit(j, (c) => { c.notes = 'clutch plate worn to the rivets'; c.labourHours = 4; });
    await askPart(store, j, 1);
    await sync(store);
    m1.online();
    await sync(m1, store, sup, owner);
    const r = await server('jobcards', j);
    check('the note, the hours and the part request are on the server', r.notes === 'clutch plate worn to the rivets' && r.labourHours === 4
      && r.partRequests.length === 1 && r.partRequests[0].partId === 'p-sd-1', { notes: r.notes, labourHours: r.labourHours, partRequests: r.partRequests });
    const s = last(m1, 'jobcards', j);
    check('the phone said which copy it changed and what: the stamp it held, and the two fields', s.base === from && same(s.touched, ['labourHours', 'notes']), { held: from, base: s.base, touched: s.touched });
    await everywhere('the card', [m1, store, sup, owner], 'jobcards', j);
    quietly('all four', [m1, store, sup, owner]);
  }],

  ['2. labour hours alone offline, the card closed meanwhile', async () => {
    m1.offline();
    await m1.edit('j-sd-2', (c) => { c.labourHours = 4; });
    await m1.edit('j-sd-2b', (c) => { c.labourHours = 1.5; });
    await close(sup, 'j-sd-2', 2);
    await close(sup, 'j-sd-2b', 2);
    await sync(sup);
    m1.online();
    await sync(m1, sup, owner);
    const a = await server('jobcards', 'j-sd-2'), b = await server('jobcards', 'j-sd-2b');
    check('closed by the supervisor, with the four hours', a.status === 'done' && a.closedBy === 'u-sup' && a.closedAt > 0 && a.labourHours === 4, { status: a.status, closedBy: a.closedBy, closedAt: a.closedAt, labourHours: a.labourHours });
    check('fewer hours than the close carried: closed, and the larger stand', b.status === 'done' && b.closedBy === 'u-sup' && b.labourHours === 2, { status: b.status, closedBy: b.closedBy, labourHours: b.labourHours });
    await everywhere('the first card', [m1, sup, owner], 'jobcards', 'j-sd-2');
    await everywhere('the second', [m1, sup, owner], 'jobcards', 'j-sd-2b');
    quietly('all three', [m1, sup, owner]);
  }],

  ['3. a note offline on a card closed meanwhile', async () => {
    m1.offline();
    await m1.edit('j-sd-3', (c) => { c.notes = 'needs a second look'; });
    await close(sup, 'j-sd-3', 2);
    await sync(sup);
    m1.online();
    await sync(m1, sup, owner);
    // the same from a phone that reads the server before it sends (a first sync, a re-read)
    m1.offline();
    await m1.edit('j-sd-3b', (c) => { c.notes = 'needs a second look'; });
    await m1.Sync.reset();
    await close(sup, 'j-sd-3b', 2);
    await sync(sup);
    const seq = m1.net.seq;
    m1.online();
    await sync(m1, sup, owner);
    const first = m1.net.log.filter((e) => e.seq > seq && e.status)[0];
    check('that phone read the server first', first && /\/pull$/.test(first.path), first && first.path);
    // and from one whose clock was put back while it had no signal: the note is stamped long before the close
    m1.offline();
    m1.skew = -10 * 60000;
    await m1.edit('j-sd-3c', (c) => { c.notes = 'needs a second look'; });
    await close(sup, 'j-sd-3c', 2);
    await sync(sup);
    m1.online();
    await sync(m1, sup, owner);
    m1.skew = 0;
    await sync(m1);
    // and from a machine shut with the note unsent, whose flat battery starts it in 2009
    m1.offline();
    await m1.edit('j-sd-3d', (c) => { c.notes = 'needs a second look'; });
    await close(sup, 'j-sd-3d', 2);
    await sync(sup);
    await m1.close();
    m1.skew = Date.UTC(2009, 0, 1) - Date.now();
    await m1.open();
    m1.online();
    await sync(m1, sup, owner);
    m1.skew = 0;
    await sync(m1);
    for (const [j, how] of [['j-sd-3', 'sent first'], ['j-sd-3b', 'read first'], ['j-sd-3c', 'a clock put back ten minutes'], ['j-sd-3d', 'started again in 2009']]) {
      const r = await server('jobcards', j);
      check(how + ': still closed by the supervisor, and the note is on the card', r.status === 'done' && r.closedBy === 'u-sup' && r.labourHours === 2 && r.notes === 'needs a second look',
        { status: r.status, closedBy: r.closedBy, labourHours: r.labourHours, notes: r.notes });
      await everywhere(how, [m1, sup, owner], 'jobcards', j);
    }
    quietly('all three', [m1, sup, owner]);
  }],

  ['4. the owner puts a reading right, down', async () => {
    const j = 'j-sd-4', b = 'b-sd-2';
    await m1.edit(j, (c) => { c.labourHours = 6; });
    await sync(m1, owner, sup);
    const old = { m1: await m1.row('jobcards', j), sup: await sup.row('buses', b) };
    // the phone and the supervisor keep the copies with the high readings from here on
    m1.offline(); sup.offline();
    await owner.edit(j, (c) => { c.labourHours = 2; });
    const bus = Object.assign(await owner.DB.get('buses', b), { odometer: 125000, odometerAt: Date.now(), updatedAt: Date.now() });
    await owner.ctx().write('buses', bus);
    await sync(owner, store);
    let r = await server('jobcards', j), v = await server('buses', b);
    check('two hours and 1,25,000 km on the server', r.labourHours === 2 && v.odometer === 125000, { labourHours: r.labourHours, odometer: v.odometer });
    check('and on the owner\'s own device after a pull', (await owner.row('jobcards', j)).labourHours === 2 && (await owner.row('buses', b)).odometer === 125000,
      { labourHours: (await owner.row('jobcards', j)).labourHours, odometer: (await owner.row('buses', b)).odometer });
    // the older copies come in now, each with a change of its own beside the high reading it still holds
    await m1.edit(j, (c) => { c.notes = 'gearbox out'; });
    await sup.ctx().write('buses', Object.assign(await sup.DB.get('buses', b), { company: 'Test Travels West', updatedAt: Date.now() }));
    m1.online(); sup.online();
    await sync(m1, sup, owner, store);
    r = await server('jobcards', j); v = await server('buses', b);
    check('an older copy sent later brings its own change and not the high reading (hours)', old.m1.labourHours === 6 && r.labourHours === 2 && r.notes === 'gearbox out', { labourHours: r.labourHours, notes: r.notes });
    check('...nor the high kilometres', old.sup.odometer === 1250000 && v.odometer === 125000 && v.company === 'Test Travels West', { odometer: v.odometer, company: v.company });
    // a mechanic's lower number, from the copy everybody has
    await m1.edit(j, (c) => { c.labourHours = 1; });
    await sync(m1, owner, sup, store);
    r = await server('jobcards', j);
    check('a mechanic\'s lower hours do not stand, and his phone shows the hours that do', r.labourHours === 2 && (await m1.row('jobcards', j)).labourHours === 2, { server: r.labourHours, phone: (await m1.row('jobcards', j)).labourHours });
    await everywhere('the card', [owner, sup, store, m1], 'jobcards', j);
    await everywhere('the bus', [owner, sup, store, m1], 'buses', b);
    quietly('all four', [owner, sup, store, m1]);
  }],

  ['4b. the owner puts a reading down, and down again before the answer to the first has come back', async () => {
    const j = 'j-sd-4b';
    await m1.edit(j, (c) => { c.labourHours = 9; });
    await sync(m1, owner);
    const slow = owner.slowAnswer();
    await owner.edit(j, (c) => { c.labourHours = 5; });
    const going = owner.Sync.tick();
    await slow.answered;                       // the server has the five hours; his phone does not know it yet
    await kit.sleep(30);
    await owner.edit(j, (c) => { c.labourHours = 3; });
    slow.release();
    await going;
    await sync(owner, m1, sup);
    const r = await server('jobcards', j);
    check('three hours, the last one typed', r.labourHours === 3, { labourHours: r.labourHours, sent: owner.sent('jobcards', j).map((x) => [x.data.labourHours, x.base, x.updatedAt, x.touched]) });
    await everywhere('the card', [owner, sup, m1], 'jobcards', j);
    quietly('all three', [owner, sup, m1]);
  }],

  ['5. a part issued offline on a card moved to another mechanic meanwhile', async () => {
    const j = 'j-sd-5';
    await askPart(sup, j, 2);
    await sync(sup, store, m1, m2);
    check('to start: the card is in the first mechanic\'s My work and not in the second\'s', (await myWork(m1)).indexOf(j) >= 0 && (await myWork(m2)).indexOf(j) < 0);
    const qty = (await server('parts', 'p-sd-1')).qty;
    store.offline();
    await store.read(['jobcards', 'parts', 'buses', 'ledger', 'users']);
    const req = (await store.row('jobcards', j)).partRequests[0].id;
    const done = await store.NextCounter.hand({ cardId: j, partId: 'p-sd-1', qty: '2', reqId: req }, store.ctx());
    check('the part was handed over on the storekeeper\'s phone', done.ok === true, done);
    await putOn(sup, j, 'u-m2');
    await sync(sup, m1, m2);
    check('moved: it has left the first mechanic\'s My work on his next pull', (await myWork(m1)).indexOf(j) < 0, await myWork(m1));
    check('...and is in the second\'s', (await myWork(m2)).indexOf(j) >= 0, await myWork(m2));
    store.online();
    await sync(store, sup, m1, m2, owner);
    const r = await server('jobcards', j);
    check('the move stands: the second mechanic is on the card, and he alone', same(r.assignees, [{ userId: 'u-m2', task: '' }]) && r.assignedTo === 'u-m2', { assignees: r.assignees, assignedTo: r.assignedTo });
    check('the part is on the card, and the request answered', same(r.partsUsed, [{ partId: 'p-sd-1', qty: 2, cost: 1000, reused: false }]) && r.partRequests.length === 1 && r.partRequests[0].status === 'fulfilled',
      { partsUsed: r.partsUsed, partRequests: r.partRequests });
    const out = (await K.rows('ledger')).filter((l) => l.jobId === j);
    check('one line in the stock ledger, and two fewer on the shelf', out.length === 1 && out[0].qty === 2 && (await server('parts', 'p-sd-1')).qty === qty - 2, { ledger: out, qty: (await server('parts', 'p-sd-1')).qty, was: qty });
    check('it is still in the second mechanic\'s My work, and still not in the first\'s', (await myWork(m2)).indexOf(j) >= 0 && (await myWork(m1)).indexOf(j) < 0, { two: await myWork(m2), one: await myWork(m1) });
    await everywhere('the card', [store, sup, owner, m1, m2], 'jobcards', j);
    await everywhere('the part', [store, sup, owner], 'parts', 'p-sd-1');
    quietly('all five', [store, sup, owner, m1, m2]);
  }],

  ['5b. the mechanic taken off a card with a note of his own waiting to go, written before the move and after it', async () => {
    for (const [j, when] of [['j-sd-5b', 'before'], ['j-sd-5c', 'after']]) {
      const note = () => m1.edit(j, (c) => { c.notes = 'half done'; });
      m1.offline();
      if (when === 'before') { await note(); await kit.sleep(20); }
      await putOn(sup, j, 'u-m2');
      await sync(sup, m2);
      if (when === 'after') { await kit.sleep(20); await note(); }
      m1.online();
      await sync(m1, m2, sup);
      const r = await server('jobcards', j);
      check('written ' + when + ' the move: the move stands', r.assignedTo === 'u-m2' && r.notes === '', { assignedTo: r.assignedTo, notes: r.notes });
      check('...the server says why his note did not go, and he is told in those words', same(m1.owes(), { waiting: 0, aside: [['jobcards|' + j, 'you are not on this job']], told: 1 }), m1.owes());
      check('...and the card has left his My work all the same', (await myWork(m1)).indexOf(j) < 0, await myWork(m1));
      check('...with his note still on it for him, until he lets it go', (await m1.row('jobcards', j)).notes === 'half done');
      await m1.Sync.discard('jobcards|' + j);
      m1.told.length = 0;
      await sync(m1);
      await everywhere('...and then the card', [m1, m2, sup], 'jobcards', j);
    }
    quietly('all three', [m1, m2, sup]);
  }],

  ['6. a desk\'s remark on an old copy of a card closed and signed off since', async () => {
    const j = 'j-sd-6';
    desk.offline();
    await desk.edit(j, (c) => { c.remark = 'charge to the insurer'; });
    await close(sup, j, 3);
    await sync(sup, owner);
    check('the owner signs it off', !!(await signOff(owner, j)));
    await sync(owner);
    const was = await server('jobcards', j);
    desk.online();
    await sync(desk, sup, owner, m1);
    const r = await server('jobcards', j), kept = ['status', 'closedBy', 'closedAt', 'verifiedBy', 'verifiedAt', 'labourHours'];
    check('signed off by the owner before the remark came', was.status === 'verified' && was.closedBy === 'u-sup' && was.verifiedBy === 'u-owner' && was.verifiedAt > 0, kept.map((f) => [f, was[f]]));
    check('the close and the sign-off are as they were', kept.every((f) => same(r[f], was[f])), kept.map((f) => [f, was[f], r[f]]));
    check('the remark is on the card', r.remark === 'charge to the insurer', r.remark);
    await everywhere('the card', [desk, sup, owner, m1], 'jobcards', j);
    quietly('all four', [desk, sup, owner, m1]);
  }],

  ['7. a phone number put right on an old copy of a driver marked left since', async () => {
    const c = 'c-sd-1';
    check('to start, the driver can sign in', await owner.tryPin('u-d1') === 200);
    crew.offline();
    const cur = await crew.DB.get('drivers', c), none = { name: '', phone: '', relation: '' };
    // what the crew manager's edit sheet hands over: the record as it was, one number typed (next/sheets/crew.js editSpec)
    await crew.ctx().write('drivers', crew.NextCrew.editPatch(cur, { name: cur.name, phone: '9000000099', altPhone: '', joined: null, dob: null, address: cur.address, bloodGroup: '', salary: null,
      emg: [none, none, none], ref: [none, none] }, Date.now()));
    const at = await sup.DB.get('drivers', c);
    await sup.ctx().write('drivers', sup.NextCrew.leftPatch(at, { reason: 'own', day: null, note: 'gone home', rehire: 'yes' }, Date.now()));
    await sync(sup);
    const was = await server('drivers', c);
    check('marked left by the supervisor, and the driver can no longer sign in', was.status === 'left' && await owner.tryPin('u-d1') !== 200, was.status);
    crew.online();
    await sync(crew, sup, owner);
    const r = await server('drivers', c), kept = ['status', 'leftAt', 'leftReasonKey', 'leftNote', 'leftReason', 'rehire', 'busId', 'driverSlot', 'userId'];
    check('still left, with everything the supervisor wrote', kept.every((f) => same(r[f], was[f])), kept.map((f) => [f, was[f], r[f]]));
    check('the new number is on the record', r.phone === '9000000099', r.phone);
    check('and his login is still off', await owner.tryPin('u-d1') !== 200);
    await everywhere('the crew record', [crew, sup, owner], 'drivers', c);
    quietly('all three', [crew, sup, owner]);
  }],

  ['9. something taken off a diesel fill, in either app, and the fill corrected again in either', async () => {
    const word = { next: 'Saathi Next', v2: 'v2' };
    const shown = (r) => ({ full: r.full, noKm: r.noKm, odometer: r.odometer, pump: r.pump, place: r.place, lat: r.lat, lng: r.lng, litres: r.litres, cost: r.cost });
    const off = (r) => r.full === false && !r.noKm && r.odometer === 119000 && !r.pump && !r.place && r.lat == null && r.lng == null;
    // taken off by the supervisor, then the litres put right on the crew manager's device, then the rupees back on his own
    for (const [id, first, second, third] of [['f-sd-1', 'next', 'v2', 'next'], ['f-sd-2', 'v2', 'next', 'v2'], ['f-sd-3', 'next', 'next', 'v2'], ['f-sd-4', 'v2', 'v2', 'next']]) {
      await inApp(sup, first); await inApp(crew, second);
      await sync(sup, crew);
      await correct(sup, id, { full: false, noKm: false, odometer: '119000', pump: '', place: '' });
      await sync(sup, crew);
      const a = await server('fuel', id);
      check(word[first] + ' takes off the full tank, "Odometer not working", the pump and Where: off on the server', off(a) && a.litres === 120, shown(a));
      await everywhere('...and', [sup, crew], 'fuel', id);
      await correct(crew, id, { litres: '130' });
      await sync(crew, sup);
      const b = await server('fuel', id);
      check('...still off after the litres are put right on another device, in ' + word[second], off(b) && b.litres === 130, shown(b));
      await inApp(sup, third);
      await correct(sup, id, { cost: '12000' });
      await sync(sup, crew);
      const c = await server('fuel', id);
      check('...and after the rupees are, on the first, in ' + word[third], off(c) && c.litres === 130 && c.cost === 12000, shown(c));
      await everywhere('...and', [sup, crew], 'fuel', id);
    }
    // the reading itself: the tick in Saathi Next, the box emptied in v2
    const none = (r) => r.odometer === 0 && r.full === true && r.pump === 'Test Pump Old';
    await inApp(sup, 'next'); await inApp(crew, 'v2');
    await correct(sup, 'f-sd-5', { noKm: true });
    await correct(crew, 'f-sd-6', { odometer: '' });
    await sync(sup, crew, sup);
    await correct(crew, 'f-sd-5', { litres: '130' });
    await correct(sup, 'f-sd-6', { noKm: true, litres: '130' });
    await sync(crew, sup, crew);
    await correct(sup, 'f-sd-5', { cost: '12000' });
    await correct(crew, 'f-sd-6', { cost: '12000' });
    await sync(sup, crew, sup);
    for (const id of ['f-sd-5', 'f-sd-6']) {
      const r = await server('fuel', id);
      check('a reading taken off, ' + (id === 'f-sd-5' ? 'with the tick in Saathi Next' : 'by emptying its box in v2') + ', does not come back with the next two corrections', none(r) && r.noKm === true && r.litres === 130 && r.cost === 12000, shown(r));
      await everywhere('...and', [sup, crew], 'fuel', id);
    }
    await inApp(crew, 'next');
    quietly('both', [sup, crew]);
  }],

  ['10. the diesel calendar: one fill, two people', async () => {
    const DAY = 24 * HOUR, ymd = (ms) => { const x = new Date(ms); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    const shown = (r) => ({ day: ymd(r.at), busId: r.busId, litres: r.litres, removed: r._deleted === true, by: r._by });
    const phone = (d, id) => d.DB._rawGet('fuel', id);
    await sync(sup, crew);
    // the crew manager gives it another day; the supervisor, who has not heard, another bus
    const was = await server('fuel', 'f-sd-7'), day = ymd(was.at - 4 * DAY);
    sup.offline();
    await correct(crew, 'f-sd-7', { day });
    await sync(crew);
    await correct(sup, 'f-sd-7', { busId: 'b-sd-2' });
    check('a fill given another bus keeps the moment it was made at', (await phone(sup, 'f-sd-7')).at === was.at, shown(await phone(sup, 'f-sd-7')));
    sup.online();
    await sync(sup, crew, sup);
    const a = await server('fuel', 'f-sd-7');
    check('its day from one person and its bus from the other: both are on the server', ymd(a.at) === day && a.busId === 'b-sd-2', shown(a));
    await everywhere('...and', [sup, crew], 'fuel', 'f-sd-7');
    // each phone names whoever wrote the fill last: its own person when they did, also once the change has gone
    check('the phone of whoever corrected it says so', (await phone(sup, 'f-sd-7'))._by === sup.uid && (await phone(crew, 'f-sd-7'))._by === sup.uid, [shown(await phone(sup, 'f-sd-7')), shown(await phone(crew, 'f-sd-7'))]);
    // the litres put right by the crew manager; the supervisor, who has not heard, removes the fill
    sup.offline();
    await correct(crew, 'f-sd-8', { litres: '131' });
    await sync(crew);
    const gone = await sup.NextBusAdmin.doRemoveFill(sup.ctx(), { id: 'f-sd-8' });
    check('removed on a phone with no signal, which says who removed it', gone.ok && gone.rec._by === sup.uid, gone);
    sup.online();
    await sync(sup, crew, sup);
    const b = await server('fuel', 'f-sd-8');
    check('a removal from an older copy leaves the correction as it was', b._deleted === true && b.litres === 131, shown(b));
    check('...and the phone of whoever removed it says so', (await phone(sup, 'f-sd-8'))._by === sup.uid, shown(await phone(sup, 'f-sd-8')));
    await crew.NextDieselCal.putBack(crew.ctx(), await phone(crew, 'f-sd-8'), () => {});
    await sync(crew, sup, crew);
    const c = await server('fuel', 'f-sd-8');
    check('put back: as it was corrected, and the phone of whoever put it back says so', c._deleted === false && c.litres === 131 && (await phone(crew, 'f-sd-8'))._by === crew.uid, [shown(c), shown(await phone(crew, 'f-sd-8'))]);
    await everywhere('...and', [sup, crew], 'fuel', 'f-sd-8');
    quietly('both', [sup, crew]);
  }],

  ['afterwards: every record of the day, on every device', async () => {
    await sync(...all);
    for (const d of all) {
      const bad = [];
      for (const st of ['jobcards', 'buses', 'parts', 'ledger', 'drivers', 'fuel']) for (const id of (await K.sql('SELECT id FROM records WHERE store=?', [st])).map((x) => x[0])) {
        const x = await K.differs(d, st, id);
        if (x.length) bad.push(st + '|' + id + ' ' + JSON.stringify(x).slice(0, 300));
      }
      check(d.name + ' holds what the server sends them: job cards, buses, parts, ledger, crew, diesel', !bad.length, bad.slice(0, 6).join('\n        '));
    }
    quietly('everybody', all);
  }],
]);
