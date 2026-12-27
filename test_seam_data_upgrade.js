/* The day this build reaches a phone that still owes the server something, and the day an earlier one is put back.
 * Run: node test_seam_data_upgrade.js     (no browser; exits non-zero on any failure)
 *
 * THE SEAM. Two builds meet on one device. What the build before left there -- its database, its list of what is still
 * to go, what the server turned down, the snapshots it kept of what a change started from, its session -- is what
 * v2/db.js and v2/sync.js of this one start from, and if this one is taken back it is the other way round. And the two
 * halves do not change over in one moment: a page stays open on the old build with the new server behind it, or on
 * this one with the old server. The device here is made by a build from before the field-by-field rules itself (fc2a0e4,
 * live until 22 Dec 2026, and still what a phone left in a drawer since then runs): its own pages, run on
 * v2_seam_kit.js, save the changes and are shut, and this build is opened on what they left.
 *
 * WHICH BUILD IS PUT BACK is another one. This build gives the device's database a higher number, and a browser does not
 * open a database by a lower number than it has: a build that insists on its own opens nothing. Since 3ecd89e a build
 * opens what is there whatever its number (v2/db.js openNamed), so that is the build put back here (cases 8 and 9), and
 * nothing older can be.
 *
 * Seventeen changes people make with no signal, each on five records, one for each way it can travel:
 *   live    made on the build before, sent by it to its own server: what the change is worth there, and the measure of
 *           the other four
 *   up      made on the build before, still waiting when this build opens on the device
 *   stays   made on the build before, sent by the page that made it, left open, to this build's server
 *   back    made on this build, still waiting when the earlier one is put back, page and server
 *   open    made on this build, sent by the page that made it, left open, to the server of the one put back
 * The server must end with the same record whichever way it came, and people must be told the same. That holds for what
 * the build before loses, too: a change it saved cannot say what it started from (contract 4.7, "What it does not
 * fix"), so its note still opens a card closed meanwhile.
 *
 * THREE THINGS END OTHERWISE, all by the contract (4.4 `drivers`, 4.7).
 *   A phone number put right of a driver marked left meanwhile. The build before took it and brought the driver back, on
 * his bus, his login on. Sent by that build to this one's server it is turned down: he stays left, the crew manager is
 * told that it did not go, and it has to be typed again. Made on this build it says what it changed: the number lands and
 * he stays left, on the server put back too.
 *   A part issued on a copy from before the card was given to another mechanic. The build before turned the copy down and
 * told the storekeeper; made on this build the part lands and the card stays with the mechanic it was given to.
 *   A note on a card closed meanwhile. Made on the build before it opens the card again; made on this one the note lands
 * and the card stays closed.
 *
 * Env: SEAMUP_PORT (scripts/run-tests.py gives it one), SEAMUP_OLD and SEAMUP_BACK (trees of the build before and of the
 * one put back; without them, git's own copies, and where git has none every check is reported NOT MEASURED),
 * SEAMUP_SERVER and SEAMUP_CLIENT (another tree in the place of this build's halves: how a break is shown to go red).
 * Each case goes on from the one before it. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const kit = require('./v2_seam_kit.js');
const { same, sleep } = kit;

/* The tree of a build: the one named in the environment, or git's own copy of the commit. */
function tree(env, commit) {
  if (process.env[env]) return process.env[env];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-seam-before-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  try {
    const tar = execFileSync('git', ['archive', commit], { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
  } catch (e) {
    console.log('NOT MEASURED  every check: the build ' + commit + ' could not be exported here: set ' + env + ' to a tree of it');
    process.exit(0);
  }
  return dir;
}
const OLD = tree('SEAMUP_OLD', 'fc2a0e4'), BACK = tree('SEAMUP_BACK', '3ecd89e');

const K = kit({ prefix: 'SEAMUP', first: OLD, people: ['u-owner', 'u-sup', 'u-store', 'u-m1'], env: { RL_SYNC_PER_MIN: '100000' }, before });
const { check } = K;

const HOUR = 3600000, DAY = 24 * HOUR, T = Date.now() - 6 * HOUR;
const PH = (n) => '/uploads/' + String(n).padStart(32, '0') + '.jpg';
const card = (id, more) => ({ store: 'jobcards', id, at: T + HOUR, data: Object.assign({ busId: 'b-su-1', problem: 'Clutch slipping', priority: 'medium',
  status: 'in-progress', assignees: [{ userId: 'u-m1', task: '' }], assignedTo: 'u-m1', partRequests: [], partsUsed: [], labourHours: 0,
  beforePhotos: [PH(1), PH(2)], afterPhotos: [PH(3), PH(4)], remark: '', notes: '', createdBy: 'u-sup', createdAt: T }, more) });
const bus = (id, n, more) => ({ store: 'buses', id, at: T, data: Object.assign({ regNo: 'XX00 SU ' + String(n).padStart(4, '0'), model: 'Test Coach', company: 'Test Travels', odometer: 118000, odometerAt: T, docs: [], photos: [] }, more) });
const part = (id, n) => ({ store: 'parts', id, at: T, data: { name: 'Clutch plate ' + n, partNo: 'SU-' + n, unit: 'pc', qty: 10, minQty: 2, unitCost: 500 } });
const driver = (id, n, more) => ({ store: 'drivers', id, at: T, data: Object.assign({ name: 'Test Driver ' + n, phone: '90000000' + String(n).padStart(2, '0'), altPhone: '', role: 'driver', status: 'active',
  busId: null, driverSlot: null, joinedAt: T - 90 * DAY, address: 'Test Lane ' + n }, more) });
/* A picture as a phone's camera leaves it on the card before it has been sent: bytes, one of its own for each way. */
const picture = (w) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from('JFIF\0' + 'test picture '.repeat(30) + w), Buffer.from([0xff, 0xd9])]).toString('base64');

const WAYS = ['live', 'up', 'stays', 'back', 'open'], nth = (w) => WAYS.indexOf(w) + 1;
let desk = null;                               // somebody else, on a device that always has signal
const server = async (st, id) => (await K.row(st, id) || {}).data;

/* What the sheets of the app write (next/screens/jobcard.js closeNow, jVerify, jCrew, npSend and addPhoto; fleet.js
 * n4Save; profile.js pfSave; next/sheets/crew.js editSpec). */
const close = (d, id, hours) => d.edit(id, (c) => { c.labourHours = hours; c.status = 'done'; c.closedAt = Date.now(); c._closedHere = d.uid; });
const signOff = (d, id) => d.edit(id, (c) => { if (!d.NextJob.mayVerify(c, d.S.user, d.ctx().can)) return false; c.status = 'verified'; c.verifiedBy = d.uid; c.verifiedAt = Date.now(); });
const askPart = (d, id, partId, qty) => d.edit(id, (c) => { c.partRequests = (c.partRequests || []).concat([d.NextJob.requestRecord({ id: partId, name: 'Clutch plate' }, qty, '', d.S.user, Date.now())]); });
const hand = async (d, cardId, partId, qty) => {
  await d.read(['parts', 'ledger', 'jobcards', 'audits', 'purchases', 'vendors', 'components', 'buses', 'users', 'meta']);
  const r = await d.NextCounter.hand({ cardId, partId, qty: String(qty) }, d.ctx());
  if (!r.ok) throw new Error('not handed over: ' + JSON.stringify(r));
};
const phone = async (d, id, number) => {
  const c = await d.DB.get('drivers', id), none = { name: '', phone: '', relation: '' };
  await d.ctx().write('drivers', d.NextCrew.editPatch(c, { name: c.name, phone: number, altPhone: '', joined: null, dob: null, address: c.address, bloodGroup: '', salary: null,
    emg: [none, none, none], ref: [none, none] }, Date.now()));
};
const flow = async (p) => { const r = await p; if (!r || !r.ok) throw new Error('not saved: ' + JSON.stringify(r)); };

/* THE CHANGES: who makes each (`by`), on which records (`seed`), what somebody else does before it has gone (`then`),
 * what the server holds of it at the end (`look`), and what that is worth on the build before (`is`). */
const EDITS = [
  { name: 'a note', by: 'mechanic', seed: (w) => [card('j-note-' + w)],
    make: (d, w) => d.edit('j-note-' + w, (c) => { c.notes = 'clutch plate worn'; }),
    look: (w) => server('jobcards', 'j-note-' + w), is: (c) => c.notes === 'clutch plate worn' && c.status === 'in-progress' },
  { name: 'four labour hours, a part asked for meanwhile', by: 'mechanic', seed: (w) => [card('j-hours-' + w)],
    make: (d, w) => d.edit('j-hours-' + w, (c) => { c.labourHours = 4; }),
    then: (w) => askPart(desk, 'j-hours-' + w, 'p-su-' + w, 1),
    look: (w) => server('jobcards', 'j-hours-' + w), is: (c) => c.labourHours === 4 && c.partRequests.length === 1 },
  { name: 'a note, the card closed meanwhile', by: 'mechanic', seed: (w) => [card('j-shut-' + w)],
    make: (d, w) => d.edit('j-shut-' + w, (c) => { c.notes = 'needs a second look'; }),
    then: (w) => close(desk, 'j-shut-' + w, 2),
    look: (w) => server('jobcards', 'j-shut-' + w), is: (c) => c.notes === 'needs a second look' && c.status === 'in-progress' && c.closedBy === desk.uid },
  { name: 'a photo', by: 'mechanic', seed: (w) => [card('j-photo-' + w)],
    make: async (d, w) => {
      const id = 'j-photo-' + w, p = picture(w);
      await d.DB.patch('jobcards', id, (row) => { row.afterPhotos = (row.afterPhotos || []).concat([p]); d.Sync.markTaken(row, 'afterPhotos', p); return true; });
      d.Sync.queuePhoto('jobcards', id, 'afterPhotos', p);
    },
    look: (w) => server('jobcards', 'j-photo-' + w), is: (c) => c.afterPhotos.length === 3 && c.afterPhotos.every((p) => /\/uploads\//.test(p)) && !c._unsent },
  { name: 'a check-in', by: 'mechanic', seed: () => [],
    make: (d, w) => d.ctx().write('attendance', d.Profile.record({ id: 'a-su-' + w, userId: d.uid, kind: 'in', at: Date.now(), selfie: PH(9), pos: null, garage: null })),
    look: (w) => server('attendance', 'a-su-' + w), is: (a) => a.userId === 'u-m1' && a.type === 'in' },
  { name: 'a part issued', by: 'storekeeper', seed: (w) => [card('j-issue-' + w), part('p-su-' + w, nth(w))],
    make: (d, w) => hand(d, 'j-issue-' + w, 'p-su-' + w, 2),
    look: (w) => stock(w, 'j-issue-' + w, 'p-su-' + w), is: (s) => s.card.partsUsed.length === 1 && s.card.partsUsed[0].qty === 2 && s.part.qty === 8 && s.ledger.length === 1 && s.moves.length === 1 },
  { name: 'a part issued, the card given to another mechanic meanwhile', by: 'storekeeper', seed: (w) => [card('j-moved-' + w), part('p-sv-' + w, nth(w) + 10)],
    make: (d, w) => hand(d, 'j-moved-' + w, 'p-sv-' + w, 3),
    then: (w) => desk.edit('j-moved-' + w, (c) => { c.assignees = [{ userId: 'u-m2', task: '' }]; c.assignedTo = 'u-m2'; }),
    look: (w) => stock(w, 'j-moved-' + w, 'p-sv-' + w), is: (s) => s.card.assignedTo === 'u-m2' && s.card.partsUsed.length === 0 && s.part.qty === 7 && s.ledger.length === 1 },
  { name: 'a diesel fill', by: 'storekeeper', seed: () => [],
    make: (d, w) => d.ctx().write('fuel', { id: 'f-new-' + w, busId: 'b-su-1', at: Date.now(), loggedAt: Date.now(), by: d.uid, litres: 120, cost: 11040, odometer: 118500 + nth(w), full: true, pump: 'Test Pump' }),
    look: async (w) => Object.assign(await server('fuel', 'f-new-' + w), { odometer: (await server('fuel', 'f-new-' + w)).odometer - nth(w) }), is: (f) => f.litres === 120 && f.odometer === 118500 && f.full === true },
  { name: 'a close', by: 'supervisor', seed: (w) => [card('j-close-' + w)],
    make: (d, w) => close(d, 'j-close-' + w, 3),
    look: (w) => server('jobcards', 'j-close-' + w), is: (c) => c.status === 'done' && c.closedBy === 'u-sup' && c.labourHours === 3 },
  { name: 'a job card made', by: 'supervisor', seed: () => [],
    make: (d, w) => d.ctx().write('jobcards', Object.assign(d.NextJob.newRecord({ busId: 'b-su-1', problem: 'Horn', crew: ['u-m1'] }, d.S.user, Date.now()), { id: 'j-made-' + w })),
    look: (w) => server('jobcards', 'j-made-' + w), is: (c) => c.problem === 'Horn' && c.assignedTo === 'u-m1' && c.status === 'open' },
  { name: 'a fill\'s litres put right', by: 'supervisor', seed: (w) => [{ store: 'fuel', id: 'f-old-' + w, at: T + HOUR, data: { busId: 'b-su-1', at: T + HOUR, loggedAt: T + HOUR, by: 'u-sup', litres: 120, cost: 11040, odometer: 118100, full: true, pump: 'Test Pump' } }],
    make: async (d, w) => d.ctx().write('fuel', Object.assign(await d.DB.get('fuel', 'f-old-' + w), { litres: 130 })),
    look: (w) => server('fuel', 'f-old-' + w), is: (f) => f.litres === 130 && f.cost === 11040 },
  { name: 'a gate check begun', by: 'supervisor', gate: true, seed: (w) => [bus('b-gc-' + w, 20 + nth(w)), driver('c-gc-' + w, 20 + nth(w), { busId: 'b-gc-' + w, driverSlot: 'driver1' })],
    make: async (d, w) => {
      const g = d.NextTonight.payload(await d.DB.get('buses', 'b-gc-' + w), await d.DB.get('drivers', 'c-gc-' + w), PH(8), { at: Date.now(), id: 'gc-su-' + w, onDutyBoard: true });
      await d.ctx().write('gatechecks', g);
      await d.ctx().write('gatechecks', Object.assign(await d.DB.get('gatechecks', g.id), { items: { ac: { ok: true, photo: '', note: '' }, tyres: { ok: false, photo: '', note: 'rear left worn' } } }));
    },
    look: (w) => server('gatechecks', 'gc-su-' + w), is: (g) => g.status === 'open' && g.userId === 'u-sup' && g.items.ac.ok === true && g.items.tyres.note === 'rear left worn' },
  { name: 'a battery taken off its bus', by: 'supervisor', seed: (w) => [{ store: 'components', id: 'cmp-su-' + w, at: T, data: { kind: 'battery', label: 'Battery', serial: 'SU-B' + nth(w), partId: null, partExtId: '', busId: 'b-su-1',
      position: 'Battery 1', state: 'in-service', installedAt: T, installedOdo: 118000, lifeKm: 0, maxRefurb: 0, lifeMonths: 24, refurbCount: 0, cost: 9000, boughtAt: T, warrantyMonths: 12,
      history: [{ type: 'install', at: T, odo: 118000, busId: 'b-su-1', position: 'Battery 1', note: 'Fitted' }], createdAt: T } }],
    make: (d, w) => flow(d.NextPasses.removeFlow(d.ctx(), 'cmp-su-' + w)),
    look: (w) => server('components', 'cmp-su-' + w), is: (c) => c.state === 'removed' && c.busId === null && c.history.length === 2 },
  { name: 'a sign-off', by: 'owner', as: 'u-sup', seed: (w) => [card('j-sign-' + w, { status: 'done', labourHours: 2, closedAt: T + HOUR, closedBy: 'u-sup' })],
    make: (d, w) => signOff(d, 'j-sign-' + w),
    look: (w) => server('jobcards', 'j-sign-' + w), is: (c) => c.status === 'verified' && c.verifiedBy === 'u-owner' && c.verifiedAt > 0 },
  { name: 'a bus\'s company', by: 'owner', seed: (w) => [bus('b-co-' + w, 10 + nth(w))],
    make: async (d, w) => d.ctx().write('buses', Object.assign(await d.DB.get('buses', 'b-co-' + w), { company: 'Test Travels West' })),
    look: (w) => server('buses', 'b-co-' + w), is: (b) => b.company === 'Test Travels West' },
  { name: 'a crew phone number', by: 'crew manager', seed: (w) => [driver('c-ph-' + w, nth(w))],
    make: (d, w) => phone(d, 'c-ph-' + w, '9000000099'),
    look: (w) => server('drivers', 'c-ph-' + w), is: (c) => c.phone === '9000000099' && c.status === 'active' },
  { name: 'a crew phone number, the driver marked left meanwhile', by: 'crew manager', seed: (w) => [driver('c-left-' + w, 10 + nth(w), { busId: 'b-su-2', driverSlot: 'driver1' })],
    make: (d, w) => phone(d, 'c-left-' + w, '9000000098'),
    then: async (w) => desk.ctx().write('drivers', desk.NextCrew.leftPatch(await desk.DB.get('drivers', 'c-left-' + w), { reason: 'own', day: null, note: 'gone home', rehire: 'yes' }, Date.now())),
    look: (w) => server('drivers', 'c-left-' + w), is: (c) => c.phone === '9000000098' && c.status === 'active' && c.busId === 'b-su-2' },
];
/* The three places a part's issue is written, and the count move the server makes of it. */
async function stock(w, cardId, partId) {
  const of = (rows, f, v) => rows.filter((r) => r[f] === v);
  return { card: await server('jobcards', cardId), part: await server('parts', partId),
    ledger: of(await K.rows('ledger'), 'jobId', cardId).map((l) => Object.assign({}, l, { id: 0 })), moves: of(await K.rows('stockmoves'), 'partId', partId).map((m) => [m.was, m.now, m.justified]) };
}
/* The server's records of one way with what names the way and the minute taken out, so that two ways can be compared. */
function plain(w, v) {
  const text = (s) => s.split('-' + w).join('').replace(/^pr-[a-z0-9]+-[a-z0-9]+$/, 'pr').replace(/^http.*\/uploads\/.*$/, 'a photo sent').replace(/^(Clutch plate|Test Driver|Test Lane) \d+$/, '$1').replace(/^SU-B?\d+$/, 'SU').replace(/^XX00 SU \d+$/, 'XX00 SU');
  return JSON.parse(JSON.stringify(v), (k, x) => (k === 'updatedAt' ? undefined : typeof x === 'string' ? text(x) : Number.isInteger(x) && x > 1e12 ? 'a time' : x));
}

/* ---- the devices: five people, three of each, and somebody else's ---- */
const PEOPLE = { mechanic: 'u-m1', storekeeper: 'u-store', supervisor: 'u-sup', owner: 'u-owner', 'crew manager': '' };
const set = { A: {}, B: {}, C: {} };           // A runs the build before alone; B's pages are shut and opened again; C's stay open
const each = async (s, fn) => { for (const p of Object.keys(PEOPLE)) await fn(set[s][p], p); };
let pc = null, fast = null;
async function before() {
  PEOPLE['crew manager'] = await K.makeUser('Test Crew Manager', 'crewmanager');
  const dk = await K.makeUser('Test Desk', 'supervisor');
  for (const as of ['u-owner', 'u-sup']) await K.seed([].concat(...EDITS.filter((e) => (e.as || 'u-owner') === as).map((e) => [].concat(...WAYS.map((w) => e.seed(w))))), as);
  await K.seed([bus('b-su-1', 1), bus('b-su-2', 2), driver('c-pc', 40)].concat(['j-off-live', 'j-off-up', 'j-off-stays', 'j-off-back', 'j-off-open', 'j-twice', 'j-next', 'j-again', 'j-fast', 'j-fast2', 'j-fast3', 'j-fast4'].map((id) => card(id))));
  const at = async (d, uid) => { await d.open({ root: OLD }); await d.signIn(uid); return d; };
  await K.seed([bus('b-gc-early', 30), driver('c-gc-early', 30, { busId: 'b-gc-early', driverSlot: 'driver1' })]);
  await K.seed([{ store: 'gatechecks', id: 'gc-su-early', at: T, data: { busId: 'b-gc-early', regNo: 'XX00 SU 0030', driverId: 'c-gc-early', driverName: 'Test Driver 30', startedAt: T, date: 'early', selfie: PH(8), faceVerified: false,
    lat: null, lng: null, onDutyBoard: true, status: 'open', items: { ac: { ok: true, photo: '', note: '' } } } },
    { store: 'breakdowns', id: 'bd-su-early', at: T, data: { busId: 'b-su-1', system: 'ac', description: 'Not cooling', at: T, place: '', odometer: null, downtimeHours: null, towed: false, jobId: null, createdAt: T } },
    { store: 'vendors', id: 'v-su-early', at: T, data: { name: 'Test Spares', phone: '9000000077', gstin: '', city: '', notes: '', createdAt: T } },
    { store: 'purchases', id: 'pu-su-early', at: T, data: { supplier: 'Test Spares', vendorId: 'v-su-early', billNo: 'T-1', amount: 900, items: 'Belt x1', lines: [], billPhoto: '', paymentStatus: 'pending', paidAt: null, paidBy: null, at: T } }], 'u-sup');
  desk = await at(K.device('somebody else'), dk);
  for (const s of Object.keys(set)) for (const p of Object.keys(PEOPLE)) set[s][p] = await at(K.device(p + ' ' + s), PEOPLE[p]);
  pc = await at(K.device('the shared PC'), 'u-store');
  fast = await at(K.device('the fast PC', { skew: 3 * HOUR }), 'u-sup');
}
async function sync(...list) {
  for (const d of list) {
    let done = await d.sync();
    for (let i = 0; done && d.Sync.info().photosPending && i < 5; i++) done = await d.sync();
    if (!done || d.Sync.info().photosPending) throw new Error(d.name + ' did not finish syncing: ' + JSON.stringify(d.owes()));
  }
}
const online = async (d) => { d.online(); await sync(d); };
/* The server of `root` put in the place of the one running, on the same records, and the desk's page, which is always
 * there, on the build `page`. It has no signal meanwhile, so it does not stand back from a server it found down. */
async function deploy(root, page) {
  desk.offline();
  await K.stop(); await K.start(root);
  if (page) { await desk.close(); await desk.open({ root: page }); }
  desk.online();
}
/* A day with no signal: every change made on the devices of `s`. */
async function made(s, w) { for (const e of EDITS) await e.make(set[s][e.by], w); }
async function meanwhile(...ways) {
  await sleep(20);
  for (const e of EDITS) if (e.then) for (const w of ways) await e.then(w);
  await sync(desk);
}
/* A note on a card he has been taken off, sent and turned down: it stays on his device until he lets it go. */
async function turnedDown(d, id) {
  d.offline();
  await desk.edit(id, (c) => { c.assignees = [{ userId: 'u-m2', task: '' }]; c.assignedTo = 'u-m2'; });
  await sync(desk);
  await sleep(20);
  await d.edit(id, (c) => { c.notes = 'half done'; });
  await online(d);
}
/* The page shut, and the build in `root` opened on the device, with no signal. Answers what it had and what it has. */
async function reopen(d, root) {
  const had = { uid: d.uid, owes: d.owes(), rows: rows(d) };
  await d.close();
  await d.open({ root });
  d.offline();
  return { had, has: { uid: d.uid, owes: d.owes(), rows: rows(d) } };
}
/* Every record on the device, in every person's copy of it. */
const rows = (d) => [].concat(...Object.keys(d.disk.dbs).sort().map((n) => [].concat(...Object.keys(d.disk.dbs[n].stores).filter((s) => s !== 'outboxbase')
  .map((s) => [...d.disk.dbs[n].stores[s].rows.values()].map((r) => n + '|' + s + '|' + JSON.stringify(r))))));
const left = (x) => same(x.had, x.has) && !!x.had.uid;
/* What was put aside on a device, and why, without the way's own name. */
const aside = (d, w) => plain(w, d.owes().aside).sort();

const CLOSED = 'a note, the card closed meanwhile', LEFT = 'a crew phone number, the driver marked left meanwhile', MOVED = 'a part issued, the card given to another mechanic meanwhile', NOT_ON = 'you are not on this job';
const control = {}, heard = {};
/* Where two values part, the field named; a record inside one is looked into. */
const isRec = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const fields = (k, a, b) => (isRec(a) && isRec(b) ? [].concat(...[...new Set(Object.keys(a).concat(Object.keys(b)))].filter((x) => !same(a[x], b[x])).map((x) => fields(k + '.' + x, a[x], b[x]))) : [[k, a, b]]);
/* Everything of one way, against what the same change came to on the build before: what the server holds, and what each
 * person is told of it. `but`: the changes that end otherwise, looked at by themselves; `more`: what is told of them. */
/* This build's server stamps a gate check with the night it belongs to and the board it read then (crew-hazri-contract.md
 * §8). The build before's server stamps none of the four, so against its record they are set aside, and only they: the rest
 * of the check is compared as before. Against a control that has them, they are compared like any other field. */
const GATE_STAMPS = ['night', 'receivedAt', 'board', 'boardAt'];
const unstamped = (now, was) => {
  if (!isRec(now) || !isRec(was) || GATE_STAMPS.some((k) => k in was)) return now;
  const out = Object.assign({}, now);
  GATE_STAMPS.forEach((k) => { delete out[k]; });
  return out;
};
async function compare(s, w, but, more) {
  const off = [], told = [];
  for (const e of EDITS) {
    if (but.indexOf(e.name) >= 0) continue;
    const was = control[e.name], now = e.gate ? unstamped(plain(w, await e.look(w)), was) : plain(w, await e.look(w));
    const f = [...new Set(Object.keys(now).concat(Object.keys(was)))].filter((k) => !same(now[k], was[k]));
    if (f.length) off.push(e.name + ' [field, on the build before, here]: ' + JSON.stringify([].concat(...f.map((k) => fields(k, was[k], now[k])))).slice(0, 700));
  }
  check('all ' + (EDITS.length - but.length) + ' came to what they do on the build before, field by field', !off.length, off.join('\n        '));
  await each(s, (d, p) => { const x = more && more[p] ? more[p](heard[p]) : heard[p], y = aside(d, w); if (!same(x, y) || d.owes().waiting) told.push(p + ' ' + JSON.stringify({ before: x, here: d.owes() })); });
  check('everybody is told what they are told there, and nothing waits', !told.length, told.join('\n        '));
}

/* On this build's server a driver marked left stays left, whatever an older copy of him says, and the number is not taken:
 * the crew manager is told, and the device shows the record as the server has it. Typed again, it goes. */
const STAYS_LEFT = { 'crew manager': () => [['drivers|c-left', 'stale-unresolved']] };
async function stillLeft(d, w) {
  const id = 'c-left-' + w, gone = (r) => r.status === 'left' && r.leftNote === 'gone home' && r.busId === null;
  let r = await server('drivers', id);
  check('but the driver marked left stays left, and the number did not go', gone(r) && r.phone !== '9000000098', { status: r.status, leftNote: r.leftNote, busId: r.busId, phone: r.phone });
  await d.Sync.discard('drivers|' + id);
  await sync(d);
  await phone(d, id, '9000000098');
  await sync(d);
  r = await server('drivers', id);
  check('...and it goes when it is typed again, with him still left', gone(r) && r.phone === '9000000098' && !d.owes().aside.length, { status: r.status, phone: r.phone, owes: d.owes() });
  await K.everywhere('...and', [d], 'drivers', id);
}
/* What a change made on this build comes to on the server put back, where it is not what the build before made of it (the
 * header says which three): a card stays closed under the note, a driver stays left with his new phone number, and a part
 * lands on a card that stays with the mechanic it was given to. */
async function putRight(w) {
  const c = await server('drivers', 'c-left-' + w), k = await stock(w, 'j-moved-' + w, 'p-sv-' + w), n = await server('jobcards', 'j-shut-' + w);
  check('the note on the card closed meanwhile is there, and the card stays closed', n.notes === 'needs a second look' && n.status === 'done' && n.closedBy === desk.uid, { status: n.status, notes: n.notes, closedBy: n.closedBy });
  check('the phone number of the driver marked left meanwhile is there, and he stays left', c.phone === '9000000098' && c.status === 'left' && c.leftReason !== '', { status: c.status, phone: c.phone });
  check('of the part issued to a card moved meanwhile nothing is lost: on the card, off the shelf and in the ledger, once', k.card.partsUsed.length === 1 && k.card.partsUsed[0].qty === 3 && k.part.qty === 7 && k.ledger.length === 1 && k.moves.length === 1,
    { partsUsed: k.card.partsUsed, qty: k.part.qty, ledger: k.ledger.length, moves: k.moves });
  check('...and the card stays with the mechanic it was given to', k.card.assignedTo === 'u-m2' && same((k.card.assignees || []).map((a) => a.userId), ['u-m2']), { assignedTo: k.card.assignedTo, assignees: k.card.assignees });
}
/* What is still put aside from the days before, let go. */
const letGo = async (d) => { for (const x of d.owes().aside) await d.Sync.discard(x[0]); await sync(d); };
const last = (d, st, id) => d.sent(st, id).pop() || {};
const asLeft = (was) => check('everybody is still signed in, holds every record as it was, and has the same to send and the same put aside', Object.keys(was).every((p) => left(was[p])),
  Object.keys(was).filter((p) => !left(was[p])).map((p) => [p, was[p].had.uid, was[p].has.uid, was[p].had.owes, was[p].has.owes, was[p].had.rows.filter((r) => was[p].has.rows.indexOf(r) < 0).slice(0, 2), was[p].has.rows.filter((r) => was[p].had.rows.indexOf(r) < 0).slice(0, 2)]));
const again = {};

K.run([
  ['1. the build before, page and server: a day\'s changes made with no signal, and what they come to', async () => {
    await turnedDown(set.A.mechanic, 'j-off-live'); await turnedDown(set.B.mechanic, 'j-off-up'); await turnedDown(set.C.mechanic, 'j-off-stays');
    for (const s of Object.keys(set)) await each(s, (d) => d.offline());
    await made('A', 'live'); await made('B', 'up'); await made('C', 'stays');
    await set.B.mechanic.edit('j-twice', (c) => { c.labourHours = 4; });
    // one PC, two people: her fill waits in her copy while he is signed in, and then so does his change
    pc.offline();
    await EDITS.filter((e) => e.name === 'a diesel fill')[0].make(pc, 'pc');
    pc.net.offline = false;
    await pc.signIn(PEOPLE['crew manager']);
    pc.offline();
    await phone(pc, 'c-pc', '9000000097');
    // a PC three hours fast: one change sent, one waiting; and what the build before leaves wrong on it
    await fast.edit('j-fast', (c) => { c.remark = 'ask for the invoice'; });
    await fast.edit('j-fast3', (c) => { c.priority = 'high'; });
    await sync(fast);
    await desk.edit('j-fast3', (c) => { c.problem = 'Clutch and gearbox'; });
    await sync(desk, fast);
    check('what somebody changes after it on the PC\'s card does not show there', (await server('jobcards', 'j-fast3')).problem === 'Clutch and gearbox' && (await fast.row('jobcards', 'j-fast3')).problem === 'Clutch slipping');
    Object.keys(fast.disk.dbs).forEach((n) => { const s = fast.disk.dbs[n].stores.jobcards; if (s) s.rows.delete('j-fast4'); });     // as when its server's pull passed over one
    check('nor does a card that a pull passed over', !await fast.row('jobcards', 'j-fast4'));
    fast.offline();
    await fast.edit('j-fast2', (c) => { c.remark = 'ask for the invoice'; });
    await meanwhile('live', 'up', 'stays');
    await each('A', online);
    for (const e of EDITS) {
      const r = await e.look('live');
      control[e.name] = plain('live', r);
      check(e.name, e.is(r), r);
    }
    await each('A', (d, p) => { heard[p] = aside(d, 'live'); });
    check('told: the storekeeper, that the part did not get onto the card that was moved, and the mechanic, of the card he is not on; nobody else',
      same(heard, { mechanic: [['jobcards|j-off', NOT_ON]], storekeeper: [['jobcards|j-moved', 'stale-unresolved']], supervisor: [], owner: [], 'crew manager': [] }), heard);
  }],

  ['2. this build\'s server, and the pages of the build before still open', async () => {
    await deploy(K.SERVER);
    await each('C', online);
    await compare('C', 'stays', [LEFT], STAYS_LEFT);
    await stillLeft(set.C['crew manager'], 'stays');
  }],

  ['3. this build opened on the devices, with that day still to send', async () => {
    const was = {};
    await each('B', async (d, p) => { was[p] = await reopen(d, K.CLIENT); });
    asLeft(was);
    const m = set.B.mechanic;
    await m.edit('j-twice', (c) => { c.notes = 'gearbox out'; });
    await m.edit('j-next', (c) => { c.notes = 'needs a second look'; });
    const from = (await desk.row('jobcards', 'j-next')).updatedAt;
    await close(desk, 'j-next', 2);
    await sync(desk);
    await each('B', online);
    await compare('B', 'up', [LEFT], STAYS_LEFT);
    await stillLeft(set.B['crew manager'], 'up');
    const c = await server('jobcards', 'j-twice'), n = await server('jobcards', 'j-next'), s = last(m, 'jobcards', 'j-twice'), t = last(m, 'jobcards', 'j-next');
    check('a second change to a card whose first still waited: both are on it, sent without a word on the copy they started from', c.labourHours === 4 && c.notes === 'gearbox out' && s.base === undefined && s.touched === undefined,
      { labourHours: c.labourHours, notes: c.notes, base: s.base, touched: s.touched });
    check('a change to another card, made here: it says what it started from, and the close made meanwhile stays', n.status === 'done' && n.closedBy === desk.uid && n.notes === 'needs a second look' && t.base === from && same(t.touched, ['notes']),
      { status: n.status, closedBy: n.closedBy, notes: n.notes, held: from, base: t.base, touched: t.touched });
  }],

  ['4. and from then on every change says what it started from, on each store that says it', async () => {
    // records the build before had pulled, with a snapshot of its own beside each, and somebody has changed since; and
    // the card whose last change it made
    const say = [
      ['jobcards', 'j-note-live', 'mechanic', (d, id) => d.edit(id, (c) => { c.notes = 'release bearing too'; c.labourHours = 1; })],
      ['buses', 'b-co-live', 'owner', async (d, id) => d.ctx().write('buses', Object.assign(await d.DB.get('buses', id), { company: 'Test Travels East' }))],
      ['drivers', 'c-ph-live', 'crew manager', (d, id) => phone(d, id, '9000000096')],
      ['components', 'cmp-su-live', 'supervisor', (d, id) => flow(d.NextPasses.fitFlow(d.ctx(), { busId: 'b-su-2', pieceId: id, takenId: null, position: 'Battery 1', day: '' }))],
      ['gatechecks', 'gc-su-early', 'supervisor', async (d, id) => { const g = await d.DB.get('gatechecks', id); g.items.cabin = { ok: true, photo: '', note: '' }; await d.ctx().write('gatechecks', g); }],
      ['jobcards', 'j-note-up', 'mechanic', (d, id) => d.edit(id, (c) => { c.notes = 'release bearing too'; })],
      ['breakdowns', 'bd-su-early', 'supervisor', async (d, id) => d.ctx().write('breakdowns', Object.assign(await d.DB.get('breakdowns', id), { downtimeHours: 4 }))],
      ['vendors', 'v-su-early', 'storekeeper', async (d, id) => d.ctx().write('vendors', Object.assign(await d.DB.get('vendors', id), { phone: '9000000088' }))],
      ['purchases', 'pu-su-early', 'supervisor', async (d, id) => d.ctx().write('purchases', Object.assign(await d.DB.get('purchases', id), { paymentStatus: 'paid', paidAt: Date.now(), paidBy: d.uid }))],
    ];
    for (const [st, id, p, make] of say) {
      const d = set.B[p], a = await d.row(st, id);
      d.offline();
      await make(d, id);
      const b = await d.row(st, id), changed = [...new Set(Object.keys(a).concat(Object.keys(b)))].filter((k) => k[0] !== '_' && k !== 'updatedAt' && !same(a[k], b[k])).sort();
      await online(d);
      const s = last(d, st, id), r = await server(st, id);
      check(st + ', ' + id + ': the stamp of the copy it held, and ' + changed.join(', '), changed.length > 0 && s.base === a.updatedAt && same(s.touched, changed), { held: a.updatedAt, base: s.base, changed, touched: s.touched });
      check('...and the server has it', changed.every((k) => same(r[k], b[k])), changed.map((k) => [k, b[k], r[k]]));
      await K.everywhere('...and', [d], st, id);
    }
  }],

  ['5. what the server had turned down before this build came', async () => {
    const m = set.B.mechanic;
    check('his note is still on the card for him', (await m.row('jobcards', 'j-off-up')).notes === 'half done');
    check('he lets it go', await m.Sync.discard('jobcards|j-off-up') === true);
    await sync(m);
    await K.everywhere('...and then the card', [m], 'jobcards', 'j-off-up');
    check('nothing is left put aside', same(m.owes().aside, []), m.owes());
  }],

  ['6. one PC, two people, and something of each still to send', async () => {
    const x = await reopen(pc, K.CLIENT);
    check('he is signed in, as he was, and both copies are as they were', left(x) && x.has.uid === PEOPLE['crew manager'], [x.had.uid, x.has.uid, x.had.owes, x.has.owes]);
    await online(pc);
    check('his number has gone, and her fill has not: it is not his to send', (await server('drivers', 'c-pc')).phone === '9000000097' && !await server('fuel', 'f-new-pc'));
    await pc.signIn('u-store');
    const f = await server('fuel', 'f-new-pc');
    check('she signs in, and it goes', !!f && f.litres === 120 && f._by === 'u-store', f);
    K.quietly('the PC', [pc]);
  }],

  ['7. a PC whose clock is three hours fast', async () => {
    const x = await reopen(fast, K.CLIENT);
    check('as it was left', left(x), [x.had.owes, x.has.owes]);
    await online(fast);
    check('the change that waited is on the server', (await server('jobcards', 'j-fast2')).remark === 'ask for the invoice');
    check('what the build before did not show there shows now, and the card its pull had passed over is there', (await fast.row('jobcards', 'j-fast3')).problem === 'Clutch and gearbox' && !!await fast.row('jobcards', 'j-fast4'),
      [await fast.row('jobcards', 'j-fast3'), await fast.row('jobcards', 'j-fast4')]);
    await desk.edit('j-fast', (c) => { c.remark = 'invoice received'; });
    await sync(desk, fast);
    check('and what somebody else changes reaches the PC, over a copy the build before had stamped three hours ahead', (await fast.row('jobcards', 'j-fast')).remark === 'invoice received', (await fast.row('jobcards', 'j-fast')).remark);
    K.quietly('the PC', [fast]);
  }],

  ['8. a day of this build with no signal, and an earlier one put back', async () => {
    await desk.close(); await desk.open({ root: K.CLIENT });
    await each('B', letGo);
    await each('C', async (d) => { await letGo(d); await d.close(); await d.open({ root: K.CLIENT }); await sync(d); });
    await turnedDown(set.B.mechanic, 'j-off-back'); await turnedDown(set.C.mechanic, 'j-off-open');
    // a card made here, the answer to its first sending lost
    const sup = set.B.supervisor;
    await sup.ctx().write('jobcards', Object.assign(sup.NextJob.newRecord({ busId: 'b-su-1', problem: 'Wiper', crew: ['u-m1'] }, sup.S.user, Date.now()), { id: 'j-lost' }));
    await sup.loseAnswer();
    // and one changed here by a phone that will be shut through all of it
    const m = set.A.mechanic;
    await reopen(m, K.CLIENT);
    await online(m);
    again.from = (await m.row('jobcards', 'j-again')).updatedAt;
    m.offline();
    await m.edit('j-again', (c) => { c.labourHours = 4; });
    for (const s of ['B', 'C']) await each(s, (d) => d.offline());
    await made('B', 'back'); await made('C', 'open');
    await meanwhile('back', 'open');

    await deploy(BACK, BACK);
    await each('C', online);
    console.log('    pages of this build still open:');
    await compare('C', 'open', [CLOSED, LEFT, MOVED], { storekeeper: () => [] });
    await putRight('open');
    console.log('    the build put back opened on the devices:');
    const was = {};
    await each('B', async (d, p) => { was[p] = await reopen(d, BACK); });
    asLeft(was);
    await each('B', online);
    await compare('B', 'back', [CLOSED, LEFT, MOVED], { storekeeper: () => [] });
    await putRight('back');
    const lost = (await K.rows('jobcards')).filter((c) => c.problem === 'Wiper');
    check('the card whose answer was lost is there, once', lost.length === 1 && lost[0].id === 'j-lost' && lost[0].assignedTo === 'u-m1', lost);
  }],

  ['9. and this build put up again, over a change made on it and another made on the one put back', async () => {
    const m = set.A.mechanic;
    const x = await reopen(m, BACK);
    check('the change made here is on the build put back, and still to send', left(x) && x.has.owes.waiting === 1 && (await m.row('jobcards', 'j-again')).labourHours === 4, [x.had.owes, x.has.owes]);
    await m.edit('j-again', (c) => { c.notes = 'gearbox out'; });
    await deploy(K.SERVER, K.CLIENT);
    await close(desk, 'j-again', 2);
    await sync(desk);
    await reopen(m, K.CLIENT);
    await online(m);
    const r = await server('jobcards', 'j-again'), s = last(m, 'jobcards', 'j-again');
    check('both are on the card, and the close made meanwhile stays', r.labourHours === 4 && r.notes === 'gearbox out' && r.status === 'done' && r.closedBy === desk.uid, { labourHours: r.labourHours, notes: r.notes, status: r.status });
    check('...sent as one change to the copy the first was made on', s.base === again.from && same(s.touched, ['labourHours', 'notes']), { held: again.from, base: s.base, touched: s.touched });
    await sync(desk);
    await K.everywhere('...and', [m, desk], 'jobcards', 'j-again');
  }],
]);
