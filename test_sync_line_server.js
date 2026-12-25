/* A push the app gave up on, and what the real server makes of its records when they go again in smaller ones.
 * Run: node test_sync_line_server.js     (no browser; exits non-zero on any failure)
 *
 * On a slow line the app gives a push up after its own time and sends the same records again, fewer at a time
 * (v2/sync.js sendRecords; test_sync_line.js has the line itself, on a fake clock). The server may have taken the first
 * one all the same: it was only the answer that did not come in time. And two of its rules look at more than one record:
 * a changed count of a part is accounted for by the stock lines stored in the SAME push (_log_stock_moves; the owner is
 * shown the others as stock nobody can explain), and an outside card closes on a pass that is there already
 * (_close_gate_met). So the real app does a morning's work with no signal, on three phones (v2_seam_kit.js), and the first
 * push of each is waited for in vain:
 *
 *   1  all three give it up after fifteen seconds, send a part of it, then the rest, and nothing waits any more;
 *   2  a storekeeper whose push the server had taken: every issue is there once, and nobody is told of a refusal;
 *   3  a storekeeper whose push never arrived: every change of a count is accounted for;
 *   4  a supervisor: incidents before their claims, passes before the outside cards that close on them.
 *
 * Env: SYNCLINE_PORT (scripts/run-tests.py gives it one), SYNCLINE_SERVER and SYNCLINE_CLIENT (another tree's server or
 * pages). */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_seam_kit.js');
const { same } = kit;

const K = kit({ prefix: 'SYNCLINE', people: ['u-sup', 'u-store'], env: { RL_SYNC_PER_MIN: '100000' }, before });
const { check, quietly } = K;

const HOUR = 3600000, T = Date.now() - 6 * HOUR;
const PH = (n) => '/uploads/' + String(n).padStart(32, '0') + '.jpg';
const N = [1, 2, 3, 4, 5, 6, 7, 8];
const card = (id, more) => ({ store: 'jobcards', id, at: T + HOUR, data: Object.assign({ busId: 'b-ln-1', problem: 'Clutch slipping', priority: 'medium',
  status: 'in-progress', assignees: [], partRequests: [], partsUsed: [], labourHours: 1, beforePhotos: [], afterPhotos: [], remark: '', notes: '',
  createdBy: 'u-sup', createdAt: T }, more) });
const part = (id) => ({ store: 'parts', id, at: T, data: { name: 'Fan belt ' + id, partNo: id, unit: 'pc', qty: 50, minQty: 2, unitCost: 100 } });
const FIXTURE = [{ store: 'buses', id: 'b-ln-1', at: T, data: { regNo: 'XX00 LN 0001', model: 'Test Coach', company: 'Test Travels', odometer: 118000, odometerAt: T, docs: [], photos: [] } },
  card('j-ln-a'), card('j-ln-b')]
  .concat(N.map((n) => part('p-ln-a' + n)), N.map((n) => part('p-ln-b' + n)), N.map((n) => card('j-ln-o' + n, { outside: true, externalVendor: 'Test Works' })));

let taken, lostOne, sup;
async function before() {
  await K.seed(FIXTURE);
  const second = await K.makeUser('Test Store Two', 'store');
  [taken, lostOne, sup] = ['the push that was taken', 'the push that never came', 'the supervisor'].map((n) => K.device(n));
  for (const [d, who] of [[taken, 'u-store'], [lostOne, second], [sup, 'u-sup']]) { await d.open(); await d.signIn(who); }
}

const COUNTER = ['parts', 'ledger', 'jobcards', 'audits', 'purchases', 'vendors', 'components', 'buses', 'users', 'meta'];
/* A part handed over at the counter: its stock line, its count, the card (next/screens/counter.js hand). Two saves of one
 * card in the same millisecond carry the same stamp, and what the screens read is told apart by it (v2/cache.js
 * storeSig); no hands are that quick, so neither is this. */
async function issue(d, cardId, partId) {
  await kit.sleep(2);
  await d.read(COUNTER);
  const r = await d.NextCounter.hand({ cardId, partId, qty: '1' }, d.ctx());
  if (!r.ok) throw new Error('nothing was issued: ' + JSON.stringify(r));
}
const write = (d, store, rec) => d.ctx().write(store, rec);

/* What happens to the next push of `d`: 'taken', the server does as it is asked and its answer never comes; 'lost', it
 * never hears of it. The app gives it up of its own accord. Answers what it held, and how long it was waited for. */
function next(d, how) {
  const go = d.fetch, seen = { keys: null, held: 0 };
  d.fetch = (page, url, req) => {
    if (!/\/push$/.test(url)) return go(page, url, req);
    d.fetch = go;
    const at = Date.now();
    seen.keys = JSON.parse(req.body).records.map((r) => r.store + '|' + r.id);
    const never = new Promise((ok, no) => req.signal.addEventListener('abort', () => {
      seen.held = Date.now() - at;
      no(Object.assign(new Error('signal is aborted without reason'), { name: 'AbortError' }));
    }));
    if (how === 'lost') return never;
    return go(page, url, Object.assign({}, req, { signal: undefined })).then((r) => { seen.status = r.status; return never; });
  };
  return seen;
}
/* The signal back, and the app at work until nothing waits. `first`, the push that is waited for in vain, has its whole
 * time: a signal that comes back once more while it is out would cut it to four seconds (test_sync_line.js L12). After it
 * the signal comes back each time, so that no wait after a failure is sat out here. */
async function drain(d, first) {
  const from = d.pushes().length, end = Date.now() + 40000;
  d.online();
  while (d.owes().waiting && Date.now() < end) { await d.Sync.tick(); await d.quiet(); if (d.owes().waiting) { if (first.held) d.online(); await kit.sleep(20); } }
  return d.pushes().slice(from).map((e) => JSON.parse(e.body).records.map((r) => r.store + '|' + r.id));
}

const mine = (letter) => (r) => String(r.partId || r.id).indexOf('p-ln-' + letter) === 0;
const moves = async (letter) => (await K.rows('stockmoves')).filter(mine(letter));
const lines = async (letter) => (await K.rows('ledger')).filter(mine(letter));
const counts = async (letter) => (await K.rows('parts')).filter(mine(letter)).map((p) => p.qty);
const firsts = {}, went = {};

K.run([
  ['1. a morning\'s work with no signal on three phones, and the first push of each waited for in vain', async () => {
    for (const d of [taken, lostOne, sup]) d.offline();
    for (let round = 0; round < 3; round++) for (const n of N) { await issue(taken, 'j-ln-a', 'p-ln-a' + n); await issue(lostOne, 'j-ln-b', 'p-ln-b' + n); }
    for (const n of N) {
      const now = Date.now();
      await write(sup, 'incidents', { id: 'in-ln-' + n, busId: 'b-ln-1', at: now, note: 'Mirror broken at the stand', photos: [], by: 'u-sup' });
      await write(sup, 'claims', { id: 'cl-in-ln-' + n, incidentId: 'in-ln-' + n, at: now });
      await write(sup, 'gatepasses', { id: 'g-ln-' + n, no: 'GP-' + n, busId: 'b-ln-1', jobId: 'j-ln-o' + n, vendorName: 'Test Works', unitName: 'Gearbox', status: 'returned',
        issuedAt: now - HOUR, returnedAt: now, billPhoto: PH(n), cost: 900 });
      await sup.edit('j-ln-o' + n, (c) => { c.status = 'done'; c.closedAt = now; });
    }
    firsts.taken = next(taken, 'taken'); firsts.lost = next(lostOne, 'lost'); firsts.sup = next(sup, 'lost');
    [went.taken, went.lost, went.sup] = await Promise.all([drain(taken, firsts.taken), drain(lostOne, firsts.lost), drain(sup, firsts.sup)]);
    for (const [name, f, list] of [['the push that was taken', firsts.taken, went.taken.slice(1)], ['the push that never came', firsts.lost, went.lost], ['the supervisor\'s', firsts.sup, went.sup]]) {
      check(name + ' was given up on after fifteen seconds, with everything in it', f.held >= 14900 && f.held < 17000 && f.keys.length >= 32, { held: f.held, records: f.keys && f.keys.length });
      check('...and went again in smaller ones, the first of them no more than half', list.length >= 2 && list[0].length <= f.keys.length / 2, list.map((x) => x.length));
    }
    quietly('all three', [taken, lostOne, sup]);
  }],

  ['2. the server had taken it: every issue is there once, and nothing was called refused', async () => {
    check('it had: 24 stock lines, 8 parts and a card, in the push that was given up on', firsts.taken.status === 200 && firsts.taken.keys.length === 33, { status: firsts.taken.status, n: firsts.taken.keys.length });
    const l = await lines('a');
    check('24 stock lines, one for each issue', l.length === 24 && l.every((x) => x.type === 'out' && x.qty === 1), l.length);
    check('three fewer of each part', same(await counts('a'), N.map(() => 47)), await counts('a'));
    check('one move of each count, and it is accounted for', same((await moves('a')).map((m) => [m.was, m.now, m.justified]), N.map(() => [50, 47, true])), (await moves('a')).map((m) => [m.partId, m.was, m.now, m.justified]));
    const c = (await K.row('jobcards', 'j-ln-a')).data;
    check('each part on the card, three of it', same(c.partsUsed.map((p) => p.qty), N.map(() => 3)), c.partsUsed);
  }],

  ['3. it never came: what goes in smaller pushes is accounted for all the same', async () => {
    const l = await lines('b'), m = await moves('b');
    check('24 stock lines, and three fewer of each part', l.length === 24 && same(await counts('b'), N.map(() => 47)), { lines: l.length, counts: await counts('b') });
    check('every change of a count is accounted for', m.length >= 8 && m.every((x) => x.justified === true), m.map((x) => [x.partId, x.was, x.now, x.justified]));
  }],

  ['4. what has to be there first was there first', async () => {
    check('the incidents and their claims, the passes and the cards that close on them', sup.told.length === 0
      && (await K.rows('claims')).length === 8 && (await K.rows('gatepasses')).length === 8
      && (await Promise.all(N.map((n) => K.row('jobcards', 'j-ln-o' + n)))).every((r) => r.data.status === 'done'), sup.told);
  }],
]);
