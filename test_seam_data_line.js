/* A bad line: the server keeps a change and the answer never reaches the phone, which sends it again.
 * Run: node test_seam_data_line.js     (no browser; exits non-zero on any failure)
 *
 * THE SEAM. A phone cannot tell a push that never arrived from one whose answer was lost, so it keeps the change on its
 * list and sends it again (v2/sync.js push), and the server has to know it for the same write (sync_server.py push():
 * the replay check, contract 2.2 and 4.7). test_sent_again.py sends each body twice by hand; here the app itself does
 * (v2_seam_kit.js): the real pages of Saathi Next, each person on a device of their own, their answer cut off on its
 * way back after the server has committed. Then the line is good and busy: bus positions come in beside the people.
 *
 *   10a-f  a note, a close and a sign-off, a part issued, a diesel fill, a check-in, stock arrived: sent twice, applied
 *          once, nobody told that it was refused, no line of the ledger and no count of the shelf doubled
 *   10g    a job card made on the phone and worked on by others before it is sent again: what they did stays, and so
 *          does what its maker changed meanwhile
 *   10h    a record somebody else changed before it is sent again: their close, sign-off, issue or correction stays
 *   10i-k  a part's count goes by its stock lines (contract 4.4 `parts`): two phones with no signal each take two of the
 *          same ten; two are taken, the answer is lost and three more are taken; and one is sent again after a colleague
 *          took one too and gave the part another name. Every line is counted once, and nobody is told anything
 *   10l    two deliveries of that part from two phones with no signal, at two prices, from a supplier both typed as new:
 *          both prices are in what it costs, and both bills stand under one supplier, on every phone
 *   10m    parts handed out after a shelf count on a PC that starts an hour slow with no signal, and from a new part on the
 *          phone that received it two minutes fast, its clock put right since: none is lost
 *   11     forty trackers' positions posted while five people save and sync: every push lands, no pull misses a
 *          record, and the positions kept for bus timing (bt_pings) are the ones sent
 *
 * WHAT DOES NOT HOLD, and is not checked here. Under 10h the storekeeper is told that his fill was not accepted ("fuel
 * entries cannot be changed once recorded") although the server has it: the store does not say what a phone changed
 * (contract 4.4), so a record sent again over somebody else's cannot be told from a new change. Nothing is lost; the
 * build before this does the same. (A job card, a bus or a crew record says which sending it is: test_sync_sendings.js.
 * A part goes by its lines: 10i-l.)
 *
 * Env: SEAMLINE_PORT (scripts/run-tests.py gives it one), SEAMLINE_SERVER and SEAMLINE_CLIENT (another tree's server or
 * pages), SEAMLINE_ONLY (a pattern of case names). */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const crypto = require('crypto');
const kit = require('./v2_seam_kit.js');
const { same } = kit;

const GPS = crypto.randomBytes(24).toString('hex');            // the tracker company's token, this run's own
const K = kit({ prefix: 'SEAMLINE', people: ['u-owner', 'u-sup', 'u-store', 'u-m1'],
  env: { RL_SYNC_PER_MIN: '100000', GPS_INGEST_TOKEN: GPS }, before });
const { check, everywhere, quietly } = K;

const HOUR = 3600000, T = Date.now() - 6 * HOUR;
const PH = (n) => '/uploads/' + String(n).padStart(32, '0') + '.jpg';
const card = (id, more) => ({ store: 'jobcards', id, at: T + HOUR, data: Object.assign({ busId: 'b-sl-1', problem: 'Clutch slipping', priority: 'medium',
  status: 'in-progress', assignees: [{ userId: 'u-m1', task: '' }], assignedTo: 'u-m1', partRequests: [], partsUsed: [], labourHours: 0,
  beforePhotos: [PH(1), PH(2)], afterPhotos: [PH(3), PH(4)], remark: '', notes: '', createdBy: 'u-sup', createdAt: T }, more) });
const FIXTURE = [
  { store: 'buses', id: 'b-sl-1', at: T, data: { regNo: 'XX00 SL 0001', model: 'Test Coach', company: 'Test Travels', odometer: 118000, odometerAt: T, docs: [], photos: [] } },
  { store: 'parts', id: 'p-sl-1', at: T, data: { name: 'Clutch plate', partNo: 'SL-1', unit: 'pc', qty: 10, minQty: 2, unitCost: 500 } },
  { store: 'parts', id: 'p-sl-2', at: T, data: { name: 'Oil filter', partNo: 'SL-2', unit: 'pc', qty: 4, minQty: 2, unitCost: 300 } },
  { store: 'parts', id: 'p-sl-3', at: T, data: { name: 'Fan belt', partNo: 'SL-3', unit: 'pc', qty: 6, minQty: 2, unitCost: 700 } },
  { store: 'vendors', id: 'vend-sl-1', at: T, data: { name: 'Test Supplier', category: '', isRepairVendor: false, phone: '' } },
].concat(['4', '5', '6', '7', '8'].map((n) => ({ store: 'parts', id: 'p-sl-' + n, at: T, data: { name: 'Belt ' + n, partNo: 'SL-' + n, unit: 'pc', qty: 10, minQty: 2, unitCost: 700 } })),
  ['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => card('j-sl-' + n)));

let owner, sup, store, store2, m1, all;
async function before() {
  await K.seed(FIXTURE);
  const s2 = await K.makeUser('Test Store Two', 'store');
  [owner, sup, store, store2, m1] = all = ['owner', 'supervisor', 'store', 'second store', 'mechanic'].map((n) => K.device(n));
  const who = ['u-owner', 'u-sup', 'u-store', s2, 'u-m1'];
  for (let i = 0; i < all.length; i++) { await all[i].open(); await all[i].signIn(who[i]); }
}
async function sync(...list) { for (const d of list) if (!await d.sync()) { const i = d.Sync.info(); throw new Error(d.name + ' did not finish syncing: ' + JSON.stringify([d.owes(), i.status, i.lastError])); } }
const server = async (st, id) => (await K.row(st, id) || {}).data;
const close = (d, id, hours) => d.edit(id, (c) => { c.labourHours = hours; c.status = 'done'; c.closedAt = Date.now(); c._closedHere = d.uid; });
const signOff = (d, id) => d.edit(id, (c) => { if (!d.NextJob.mayVerify(c, d.S.user, d.ctx().can)) return false; c.status = 'verified'; c.verifiedBy = d.uid; c.verifiedAt = Date.now(); });
const COUNTER = ['parts', 'ledger', 'jobcards', 'audits', 'purchases', 'vendors', 'components', 'buses', 'users', 'meta'];
const issue = async (d, cardId, partId, qty, reqId) => { await d.read(COUNTER); const r = await d.NextCounter.hand({ cardId, partId, qty: String(qty), reqId }, d.ctx()); if (!r.ok) throw new Error('not handed over'); };
/* Stock arrived, saved as its sheet saves it. */
const receive = async (d, items, more) => {
  await d.read(COUNTER);
  const r = await d.NextCounter.saveReceive(Object.assign(d.NextCounter.newDraft(Date.now()), { supplier: 'Test Supplier', billNo: 'SL-77', items }, more), d.ctx());
  if (!r.ok) throw new Error('the delivery was not saved');
  return r.writes;
};
/* A new fill and a check-in as their sheets write them (next/screens/fleet.js n4Save, next/screens/profile.js pfSave). */
const fillAt = async (d, id, more) => { const now = Date.now(); await d.ctx().write('fuel', Object.assign({ id, busId: 'b-sl-1', at: now, loggedAt: now, by: d.uid, litres: 120, cost: 11040, odometer: 118500, full: true, pump: 'Test Pump' }, more)); };
const checkIn = (d, id, at) => d.ctx().write('attendance', d.Profile.record({ id, userId: d.uid, kind: 'in', at: at || Date.now(), selfie: PH(9), pos: null, garage: null }));

/* `change` is made on `d` and goes; the server keeps it and its answer is cut off on the way back. `meanwhile` is what
 * somebody else does before the phone, its signal back, sends it again. Answers what went, and each record's row as the
 * first sending left it. */
async function lost(d, change, meanwhile) {
  await sync(d);
  await change();
  d.net.cut = 1; d.net.dead = true;       // and nothing gets through until its signal is back: on a slow machine it had sent again by the next line
  await d.Sync.tick(); await d.quiet();
  const first = d.pushes().filter((e) => e.cut).pop(), recs = JSON.parse(first.body).records.map((r) => [r.store, r.id]), was = {};
  for (const [st, id] of recs) was[id] = await K.row(st, id);
  check('the server has it, and the phone knows only that the line failed: ' + recs.length + ' waiting', first.cut && first.status === 200 && first.reply.applied === recs.length && same(d.owes(), { waiting: recs.length, aside: [], told: 0 }),
    { answer: first.reply && { applied: first.reply.applied, refused: first.reply.refused }, owes: d.owes() });
  if (meanwhile) { await kit.sleep(15); await meanwhile(); }
  d.online();
  await d.sync({ tries: 12 });
  return { recs, was };
}
/* Every record of it went twice, the same both times. A bill made here, whose store says what it changed, names all of
 * it the first time and, with nothing changed since, nothing the second (contract 4.7, "A record made on the phone"). */
function twice(d, recs) {
  const named = (a, b) => same(a.touched, b.touched) || (a.base === 0 && same(b.touched, []));
  check('...it went twice, the same both times', recs.every(([st, id]) => { const s = d.sent(st, id).slice(-2); return s.length === 2 && ['data', 'updatedAt', 'base'].every((k) => same(s[0][k], s[1][k])) && named(s[0], s[1]); }),
    recs.map(([st, id]) => [id, d.sent(st, id).map((x) => ({ at: x.updatedAt, base: x.base, touched: x.touched }))]));
}
/* Applied once: each row is still the one the first sending left, its stamp and its place in the table included. A close
 * and a sign-off (`stamped`) may be stored a second time under a later stamp, the same in every other field: the server
 * writes who and when into them as they land, so the second is not what is stored, byte for byte. */
async function once(d, sent, stamped) {
  twice(d, sent.recs);
  for (const [st, id] of sent.recs) {
    const r = await K.row(st, id), w = sent.was[id];
    const moved = [...new Set(Object.keys(w.data).concat(Object.keys(r.data)))].filter((k) => !same(w.data[k], r.data[k])).map((k) => [k, w.data[k], r.data[k]]);
    check('...and was applied once (' + st + ')', stamped ? !moved.filter((x) => x[0] !== 'updatedAt').length : !moved.length && r.rev === w.rev && r.updatedAt === w.updatedAt,
      { rev: [w.rev, r.rev], updatedAt: [w.updatedAt, r.updatedAt], moved });
  }
}
const moves = async (partId) => (await K.rows('stockmoves')).filter((m) => m.partId === partId).map((m) => [m.was, m.now, m.justified]).sort((a, b) => b[0] - a[0]);
const lines = async (partId) => (await K.rows('ledger')).filter((l) => l.partId === partId).map((l) => [l.type, l.qty]);

K.run([
  ['10a. a mechanic\'s note and hours', async () => {
    await once(m1, await lost(m1, () => m1.edit('j-sl-1', (c) => { c.notes = 'clutch plate worn'; c.labourHours = 2; })));
    await sync(sup);
    await everywhere('the card', [m1, sup], 'jobcards', 'j-sl-1');
    quietly('both', [m1, sup]);
  }],

  ['10b. a card closed, and signed off', async () => {
    await once(sup, await lost(sup, () => close(sup, 'j-sl-2', 3)), true);
    await sync(owner);
    await once(owner, await lost(owner, () => signOff(owner, 'j-sl-2')), true);
    await sync(sup, m1);
    const r = await server('jobcards', 'j-sl-2');
    check('closed by the supervisor and signed off by the owner', r.status === 'verified' && r.closedBy === 'u-sup' && r.verifiedBy === 'u-owner', { status: r.status, closedBy: r.closedBy, verifiedBy: r.verifiedBy });
    await everywhere('the card', [sup, owner, m1], 'jobcards', 'j-sl-2');
    quietly('all three', [sup, owner, m1]);
  }],

  ['10c. a part issued: the ledger, the shelf and the card in one sending', async () => {
    await once(store, await lost(store, () => issue(store, 'j-sl-3', 'p-sl-1', 3)));
    await sync(sup, m1);
    check('one line in the stock ledger, three fewer on the shelf, one count move', same(await lines('p-sl-1'), [['out', 3]]) && (await server('parts', 'p-sl-1')).qty === 7 && same(await moves('p-sl-1'), [[10, 7, true]]),
      { ledger: await lines('p-sl-1'), qty: (await server('parts', 'p-sl-1')).qty, moves: await moves('p-sl-1') });
    check('the part is on the card once', same((await server('jobcards', 'j-sl-3')).partsUsed, [{ partId: 'p-sl-1', qty: 3, cost: 1500, reused: false }]), (await server('jobcards', 'j-sl-3')).partsUsed);
    await everywhere('the card', [store, sup, m1], 'jobcards', 'j-sl-3');
    await everywhere('the part', [store, sup], 'parts', 'p-sl-1');
    quietly('all three', [store, sup, m1]);
  }],

  ['10d. a diesel fill, by the storekeeper and by the supervisor', async () => {
    await once(store, await lost(store, () => fillAt(store, 'f-sl-1')));
    await once(sup, await lost(sup, () => fillAt(sup, 'f-sl-2', { odometer: 118900 })));
    await sync(store, sup);
    for (const id of ['f-sl-1', 'f-sl-2']) await everywhere('the fill', [store, sup], 'fuel', id);
    quietly('both', [store, sup]);
  }],

  ['10e. a check-in, made now and made an hour ago with no signal', async () => {
    await once(m1, await lost(m1, () => checkIn(m1, 'a-sl-1')));
    await once(m1, await lost(m1, () => checkIn(m1, 'a-sl-2', Date.now() - HOUR)));
    await sync(sup);
    for (const id of ['a-sl-1', 'a-sl-2']) await everywhere('the check-in', [m1, sup], 'attendance', id);
    quietly('both', [m1, sup]);
  }],

  ['10f. stock arrived: the bill, the shelf and the ledger', async () => {
    await once(store, await lost(store, () => receive(store, [{ partId: 'p-sl-2', qty: 6, rate: 320 }])));
    await sync(sup);
    check('one line in the ledger, six more on the shelf, one count move', same(await lines('p-sl-2'), [['in', 6]]) && (await server('parts', 'p-sl-2')).qty === 10 && same(await moves('p-sl-2'), [[4, 10, true]]),
      { ledger: await lines('p-sl-2'), qty: (await server('parts', 'p-sl-2')).qty, moves: await moves('p-sl-2') });
    check('one bill', (await K.rows('purchases')).length === 1);
    await everywhere('the part', [store, sup], 'parts', 'p-sl-2');
    quietly('both', [store, sup]);
  }],

  ['10g. a job card made on the phone, and worked on by others before it is sent again', async () => {
    let j = null;
    await lost(sup, async () => {
      const rec = sup.NextJob.newRecord({ busId: 'b-sl-1', problem: 'Horn', crew: [] }, sup.S.user, Date.now());
      j = rec.id;
      await sup.ctx().write('jobcards', rec);
    }, async () => {
      await sync(owner);
      await owner.edit(j, (c) => { c.assignees = [{ userId: 'u-m1', task: '' }]; c.assignedTo = 'u-m1'; c.problem = 'Horn and wiper not working'; c.beforePhotos = [PH(1), PH(2)]; });
      await sync(owner, m1);
      await m1.edit(j, (c) => { c.notes = 'relay burnt'; c.labourHours = 1; });
      await sync(m1, owner);
      await owner.edit(j, (c) => { c.afterPhotos = [PH(3), PH(4)]; });
      await close(owner, j, 1);
      await sync(owner);
      await sup.edit(j, (c) => { c.priority = 'high'; });              // the supervisor's own change, before his phone sends it again
    });
    const r = await server('jobcards', j);
    check('the mechanic put on it, what the owner wrote and his close are still on it', r.assignedTo === 'u-m1' && r.assignees.length === 1 && r.problem === 'Horn and wiper not working' && r.status === 'done' && r.closedBy === 'u-owner' && r.closedAt > 0 && r.notes === 'relay burnt',
      { assignedTo: r.assignedTo, assignees: r.assignees, problem: r.problem, status: r.status, closedBy: r.closedBy, closedAt: r.closedAt, notes: r.notes });
    check('and so is what the supervisor changed since he first sent it', r.priority === 'high', r.priority);
    await sync(sup, m1, owner);
    await everywhere('the card', [sup, m1, owner], 'jobcards', j);
    quietly('all three', [sup, m1, owner]);
  }],

  ['10h. a change to a record, and somebody else\'s, before it is sent again', async () => {
    // a note, and the card closed by the supervisor
    await lost(m1, () => m1.edit('j-sl-4', (c) => { c.notes = 'clutch plate worn'; }), async () => { await sync(sup); await close(sup, 'j-sl-4', 3); await sync(sup); });
    let r = await server('jobcards', 'j-sl-4');
    check('a note: the close stays, and the note', r.status === 'done' && r.closedBy === 'u-sup' && r.notes === 'clutch plate worn' && r.labourHours === 3, { status: r.status, closedBy: r.closedBy, notes: r.notes, labourHours: r.labourHours });
    // the close, and the card signed off by the owner
    await lost(sup, () => close(sup, 'j-sl-5', 3), async () => { await sync(owner); await signOff(owner, 'j-sl-5'); await sync(owner); });
    r = await server('jobcards', 'j-sl-5');
    check('a close: the owner\'s sign-off stays', r.status === 'verified' && r.verifiedBy === 'u-owner' && r.closedBy === 'u-sup' && r.labourHours === 3, { status: r.status, verifiedBy: r.verifiedBy, closedBy: r.closedBy, labourHours: r.labourHours });
    // a part issued, and the same part issued to another card by the other storekeeper
    await lost(store, () => issue(store, 'j-sl-6', 'p-sl-3', 1), async () => { await sync(store2); await issue(store2, 'j-sl-7', 'p-sl-3', 2); await sync(store2); });
    check('a part: both issues are in the ledger and off the shelf, once each', same((await lines('p-sl-3')).sort(), [['out', 1], ['out', 2]]) && (await server('parts', 'p-sl-3')).qty === 3 && (await moves('p-sl-3')).length === 2,
      { ledger: await lines('p-sl-3'), qty: (await server('parts', 'p-sl-3')).qty, moves: await moves('p-sl-3') });
    quietly('both storekeepers', [store, store2]);
    // a fill, and its litres put right by the supervisor
    await lost(store, () => fillAt(store, 'f-sl-3', { odometer: 119300 }), async () => {
      await sync(sup);
      await sup.ctx().write('fuel', Object.assign(await sup.DB.get('fuel', 'f-sl-3'), { litres: 90 }));
      await sync(sup);
    });
    r = await server('fuel', 'f-sl-3');
    check('a fill: the supervisor\'s litres stay', r.litres === 90, r.litres);
    await store.Sync.discard('fuel|f-sl-3');
    store.told.length = 0;
    await sync(owner, sup, m1, store, store2);
    await everywhere('the first card', [m1, sup, owner], 'jobcards', 'j-sl-4');
    await everywhere('the second', [m1, sup, owner], 'jobcards', 'j-sl-5');
    await everywhere('the part', [store, store2, sup], 'parts', 'p-sl-3');
    await everywhere('the fill', [store, sup], 'fuel', 'f-sl-3');
    quietly('the mechanic, the supervisor and the owner', [m1, sup, owner]);
  }],

  ['10i. two storekeepers with no signal, each two of the same ten', async () => {
    await sync(store, store2);
    store.offline(); store2.offline();
    await issue(store, 'j-sl-6', 'p-sl-4', 2);
    await issue(store2, 'j-sl-7', 'p-sl-4', 2);
    check('each has eight on their phone', [store, store2].every((d) => d.S.cache.parts.find((p) => p.id === 'p-sl-4').qty === 8), 0);
    store.online(); store2.online();
    await sync(store); await sync(store2); await sync(store, sup);
    check('the shelf has six, and both issues are explained', (await server('parts', 'p-sl-4')).qty === 6 && same(await moves('p-sl-4'), [[10, 8, true], [8, 6, true]]), { qty: (await server('parts', 'p-sl-4')).qty, moves: await moves('p-sl-4') });
    await everywhere('the part', [store, store2, sup], 'parts', 'p-sl-4');
    quietly('both', [store, store2]);
  }],

  ['10j. two taken, the answer lost, and three more taken before it is sent again', async () => {
    await lost(store, () => issue(store, 'j-sl-6', 'p-sl-5', 2), () => issue(store, 'j-sl-7', 'p-sl-5', 3));
    await sync(sup);
    check('five are left, each issue counted once', (await server('parts', 'p-sl-5')).qty === 5 && same(await moves('p-sl-5'), [[10, 8, true], [8, 5, true]]) && same(await lines('p-sl-5'), [['out', 2], ['out', 3]]),
      { qty: (await server('parts', 'p-sl-5')).qty, moves: await moves('p-sl-5'), ledger: await lines('p-sl-5') });
    await everywhere('the part', [store, sup], 'parts', 'p-sl-5');
    quietly('the storekeeper', [store]);
  }],

  ['10k. two taken, the answer lost, and a colleague takes one and names the part anew before it is sent again (R6d)', async () => {
    await lost(store, () => issue(store, 'j-sl-6', 'p-sl-6', 2), async () => {
      await sync(store2);
      await issue(store2, 'j-sl-7', 'p-sl-6', 1);
      await store2.ctx().write('parts', Object.assign(await store2.DB.get('parts', 'p-sl-6'), { name: 'Belt, long' }));
      await sync(store2);
    });
    await sync(store2, sup);
    const p = await server('parts', 'p-sl-6');
    check('seven are left, and the new name stands', p.qty === 7 && p.name === 'Belt, long' && same(await moves('p-sl-6'), [[10, 8, true], [8, 7, true]]), { part: p, moves: await moves('p-sl-6') });
    await everywhere('the part', [store, store2, sup], 'parts', 'p-sl-6');
    quietly('both storekeepers', [store, store2]);
  }],

  ['10l. two storekeepers with no signal, each a delivery of the same part from one new supplier, at another price', async () => {
    await sync(store, store2);
    store.offline(); store2.offline();
    const bought = { supplier: '', newSupplier: 'Test Tyre House' };
    const a = await receive(store, [{ partId: 'p-sl-7', qty: 10, rate: 900 }], bought);
    const b = await receive(store2, [{ partId: 'p-sl-7', qty: 20, rate: 1000 }], Object.assign({}, bought, { newSupplier: 'Test tyre  house' }));
    store.online(); store2.online();
    await sync(store); await sync(store2); await sync(store, sup);
    /* ten at 700 and ten at 900 make twenty at 800; twenty more at 1000 make forty at 900 */
    const p = await server('parts', 'p-sl-7');
    check('both deliveries are on the shelf, and both prices in what one costs', p.qty === 40 && p.unitCost === 900, { qty: p.qty, unitCost: p.unitCost });
    const shops = (await K.rows('vendors')).filter((v) => /tyre/i.test(v.name) && !v._deleted), bills = await Promise.all([a, b].map((w) => server('purchases', w.purchase.id)));
    check('one supplier, and both bills are its own', shops.length === 1 && bills.every((x) => x.vendorId === shops[0].id), { shops, bills: bills.map((x) => x.vendorId) });
    await everywhere('the part', [store, store2, sup], 'parts', 'p-sl-7');
    for (const w of [a, b]) await everywhere('the bill', [store, store2, sup], 'purchases', w.purchase.id);
    for (const w of [a, b]) await everywhere('the supplier', [store, store2, sup], 'vendors', w.vendor.id);
    quietly('both storekeepers', [store, store2]);
  }],

  ['10m. handed out after a count, by a clock that is wrong', async () => {
    const count = async (d, partId, n) => {
      const c = await d.read(COUNTER), w = d.NextCounter.countWrites([{ id: partId, typed: String(n) }], c.parts, d.S.user, Date.now() + d.skew, 'full');
      const as = (st) => (obj) => ({ store: st, obj });
      await d.DB.putMany([{ store: 'audits', obj: w.audit }].concat(w.ledger.map(as('ledger')), w.parts.map(as('parts'))));
    };
    const left = async (what, partId, n) => {
      await sync(store, store2); await sync(store, store2, sup);
      const p = await server('parts', partId);
      check(what + ': ' + n + ' are left', p.qty === n, { qty: p.qty, ledger: await lines(partId) });
      await everywhere('the part', [store, store2, sup], 'parts', partId);
    };
    try {
      await sync(store, store2);
      await count(store, 'p-sl-8', 9);
      await sync(store);
      store.offline(); store.skew = -HOUR;
      await issue(store, 'j-sl-6', 'p-sl-8', 3);
      store.online();
      await left('counted at nine, then three from a PC an hour slow with no signal', 'p-sl-8', 6);
      store.skew = 0; await sync(store);

      store2.offline(); store2.skew = 120000;
      const w = await receive(store2, [{ newKey: 'n1', name: 'Test hose', qty: '10', rate: '100' }], { newParts: [{ key: 'n1', name: 'Test hose', unit: 'pc', level: '', partNo: '' }] });
      const hose = w.parts[0].id;
      store2.online(); await sync(store2);
      await issue(store2, 'j-sl-7', hose, 3);
      await left('ten of a new part received two minutes fast, then three once the clock is known', hose, 7);
      quietly('both storekeepers', [store, store2]);
    } finally { store.skew = 0; store2.skew = 0; store.online(); store2.online(); }
  }],

  ['11. bus positions coming in while five people work', async () => {
    /* Forty trackers, two hundred positions a batch, two batches at a time and some of them twice, as the tracker company
     * sends one again when it hears nothing (sync_server.py ingest_gps); beside them five people, each saving and syncing
     * over and over. The positions raise events of their own (speeding, hard braking, idling), which are records too and
     * take their places in the table between the people's. */
    const from = Math.floor((Date.now() - 4 * HOUR) / 1000) * 1000, sent = new Map(), answers = [];
    let round = 0, working = true;
    const batch = (n) => [].concat(...Array.from({ length: 40 }, (_, b) => [0, 1, 2, 3, 4].map((k) => {
      const reg = 'XX00 GP ' + String(b + 1).padStart(4, '0'), at = from + (n * 5 + k) * 15000, speed = (b + n) % 9 === 0 ? 92.5 : (b * 7 + n * 3 + k) % 60;
      const e = { vehicleReg: reg, deviceId: 'trk-' + b, lat: 26.9 + b / 100 + n / 10000, lng: 75.7 + b / 100 + k / 10000, speedKph: speed, ignition: true, odometerKm: 100000 + b * 1000 + n, timestamp: new Date(at).toISOString() };
      sent.set(reg.replace(/ /g, '') + '|' + at, [e.lat, e.lng, e.speedKph]);
      return e;
    })));
    const post = (events) => K.exchange('POST', '/gps/ingest', { 'Content-Type': 'application/json', Authorization: 'Bearer ' + GPS }, JSON.stringify({ events }))
      .then((r) => { answers.push([r.status, events.length, (JSON.parse(r.text) || {}).accepted]); });
    const tracker = async () => { while (working || round < 30) { const e = batch(round++); await post(e); if (round % 7 === 0) await post(e); } };
    const marks = all.map((d) => d.pushes().length), N = 10;
    const jobs = {
      mechanic: async (d, i) => { await d.edit('j-sl-8', (c) => { c.notes = 'step ' + i; c.labourHours = i; }); },
      supervisor: async (d, i) => { await d.ctx().write('jobcards', d.NextJob.newRecord({ busId: 'b-sl-1', problem: 'Check ' + i, crew: ['u-m1'] }, d.S.user, Date.now())); },
      owner: async (d, i) => { await d.edit('j-sl-3', (c) => { c.remark = 'seen ' + i; }); await d.ctx().write('buses', Object.assign(await d.DB.get('buses', 'b-sl-1'), { company: 'Test Travels ' + i })); },
      store: async (d, i) => { await fillAt(d, 'f-gp-' + i, { odometer: 120000 + i * 10 }); },
      'second store': async (d) => { await receive(d, [{ partId: 'p-sl-2', qty: 1, rate: 300 }]); },
    };
    const bills = (await K.rows('purchases')).length, shelf = (await server('parts', 'p-sl-2')).qty;
    const work = Promise.all(all.map(async (d) => { for (let i = 1; i <= N; i++) { await jobs[d.name](d, i); if (!await d.sync()) throw new Error(d.name + ' did not finish syncing in round ' + i); } }));
    const trackers = [tracker(), tracker()];
    try { await work; } finally { working = false; }
    await Promise.all(trackers);
    await sync(...all);
    const during = [].concat(...all.map((d, i) => d.pushes().slice(marks[i])));
    check('every push landed: ' + during.length + ' of them, nothing refused', during.every((e) => e.status === 200 && e.reply.ok && !e.reply.rejected && e.reply.applied === JSON.parse(e.body).records.length),
      during.filter((e) => !(e.status === 200 && e.reply && !e.reply.rejected)).slice(0, 3).map((e) => [e.status, e.reply]));
    const j = await server('jobcards', 'j-sl-8'), r = await server('jobcards', 'j-sl-3');
    check('...and what each of the five did is on the server', j.notes === 'step ' + N && j.labourHours === N && r.remark === 'seen ' + N && (await server('buses', 'b-sl-1')).company === 'Test Travels ' + N
      && (await K.rows('jobcards')).filter((c) => /^Check /.test(c.problem)).length === N && (await K.rows('fuel')).filter((f) => /^f-gp-/.test(f.id)).length === N
      && (await K.rows('purchases')).length === bills + N && (await server('parts', 'p-sl-2')).qty === shelf + N, { notes: j.notes, hours: j.labourHours, remark: r.remark });
    for (const d of all) {
      const w = await K.wholeCopy(d);
      check(d.name + ' missed nothing: as many records of every store as the server sends them, and the same (' + Object.keys(w.counts).map((s) => s + ' ' + w.counts[s][0]).join(', ') + ')', !w.bad.length, w.bad.length + ' differ: ' + w.bad.slice(0, 5).join('; '));
    }
    quietly('all five', all);
    check('every batch of positions was taken whole (' + answers.length + ')', answers.length > 30 && answers.every((a) => a[0] === 200 && a[1] === a[2]), answers.filter((a) => a[0] !== 200 || a[1] !== a[2]).slice(0, 3));
    const kept = await K.sql('SELECT reg, at, lat, lng, speed FROM bt_pings');
    check('the positions kept for bus timing are the ones sent, each once (' + sent.size + ')', kept.length === sent.size && kept.every((k) => same(sent.get(k[0] + '|' + k[1]), [k[2], k[3], k[4]])),
      { sent: sent.size, kept: kept.length, other: kept.filter((k) => !same(sent.get(k[0] + '|' + k[1]), [k[2], k[3], k[4]])).slice(0, 2) });
    check('speeding and hard braking were written down meanwhile', (await K.rows('gpsevents')).length > 40, (await K.rows('gpsevents')).length);
  }],
]);
