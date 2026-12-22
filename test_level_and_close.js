/* A part's reorder level never moves its count, and a trip once closed stays closed, whatever a phone that has not heard
 * of the other's change sends.
 * Run: node test_level_and_close.js         (no browser; exits non-zero on any failure)
 *
 * THE SEAM. A part and a trip are sent whole and judged whole by their stamp. A storekeeper who sets a level on a phone
 * that has not heard of the morning's issues sends the count of before them along, and it was taken: the shelf went back
 * up, and the difference stood in the unexplained stock changes against whoever had set the level. A supervisor who
 * writes down expenses on a phone that has not heard that the trip was closed sends the trip as open, and it was opened
 * again. (docs/v2/plan/saathi-next-parity-ui.md 7.2, 13.3, checks C14 and C15; the rules are contract 4.4.)
 *
 *   1  a level set on an old copy: the level is taken, the count stays, nothing stands unexplained
 *   2  a level set where an issue still waits, or an issue made where a level does: both are taken
 *   3  an issue made on a copy from before somebody set a level: the level stays
 *   4  two levels: the later one stands, whichever comes last, and the other's person is told
 *   5  a level whose answer was lost goes again and changes nothing
 *   6  a phone whose clock was put back sets a level on a copy stamped later than its clock
 *   7  expenses written on a trip closed since: they are kept, the trip stays closed, by whom and when it was
 *   8  two people close one trip: the first close stands; and a trip made and closed with no signal has its name
 *   9  an issue or a delivery with no signal, and somebody else's level set before it is sent: both are taken, whichever
 *      reaches the server first, and with a level or without it the count comes to the same (review of 22 Dec, F1)
 *  10  random days of one storekeeper's counts and everybody's levels on a bad line: the shelf is what the stock lines say
 *
 * The devices are the sync engine's own files against the real server on a clock the checks move (sync_days_kit.js).
 *
 * Env: LEVELCLOSE_PORT (scripts/run-tests.py gives it one), LEVELCLOSE_SERVER and LEVELCLOSE_CLIENT (another tree, for
 * its server or its v2/), LEVELCLOSE_ONLY (a pattern of case names), LEVELCLOSE_LOG=1 (every push and its answer). */
'use strict';
const kit = require('./sync_days_kit.js');
const { same, rng } = kit;
const K = kit({ prefix: 'LEVELCLOSE' });
const { check } = K;

const J = JSON.stringify;
const FIXTURE = [
  ['buses', 'b1', { regNo: 'XX00 SY 0001', company: 'Test Travels', model: 'Test Coach', odometer: 1000 }],
  ['parts', 'p1', { name: 'Clutch plate', partNo: 'SY-1', unit: 'pc', qty: 10, reorderLevel: 2, unitCost: 500 }],
  ['drivers', 'c1', { name: 'Driver One', busId: 'b1', status: 'active' }],
  ['trips', 't1', { busId: 'b1', driverId: 'c1', allowance: 5000, startedAt: 1766000000000, by: 'u-own', status: 'active',
    expenses: [{ id: 'e-1', cat: 'toll', mode: 'cash', amount: 300, at: 1766000100000, by: 'u-own' }] }],
];
/* The storekeeper and a supervisor in the yard, the owner in the office, all up to date. */
async function garage() {
  const w = await K.world();
  await w.seed('u-own', FIXTURE);
  const store = await w.open('u-store'), sup = await w.open('u-sup'), own = await w.open('u-own');
  await w.run(9000);
  return [w, store, sup, own];
}
const off = (d) => { d.online = false; };
/* As the counter does it: the stock line first, then the part with its new count. */
let lines = 0;
async function issue(d, n) {
  const p = await d.DB.get('parts', 'p1');
  await d.make('ledger', 'l-' + (++lines), { partId: 'p1', type: 'out', qty: n, reason: 'Job card issue', by: d.uid, at: d.Sync.now() });
  await d.DB.put('parts', Object.assign({}, p, { qty: p.qty - n }));
}
/* As Stock arrived does it: a line in, and the count and the price of the delivery on the part. */
async function arrival(d, n, price) {
  const p = await d.DB.get('parts', 'p1');
  await d.make('ledger', 'l-' + (++lines), { partId: 'p1', type: 'in', qty: n, reason: 'Stock received', by: d.uid, at: d.Sync.now() });
  await d.DB.put('parts', Object.assign({}, p, { qty: p.qty + n, unitCost: price }));
}
/* As the level step does it (next/screens/counter.js): the part read again, the level set, and the field that says when. */
async function level(d, n) {
  const p = await d.DB.get('parts', 'p1');
  await d.DB.put('parts', Object.assign({}, p, { reorderLevel: n }), 'levelAt');
}
async function part(w, label, qty, lvl) {
  const p = await w.data('parts', 'p1');
  check(label, p.qty === qty && p.reorderLevel === lvl, 'the server has count ' + p.qty + ', level ' + p.reorderLevel + '; not ' + qty + ' and ' + lvl);
}
async function unexplained(label, own) {
  const odd = (await own.DB.all('stockmoves')).filter((m) => m.justified === false);
  check(label, !odd.length, J(odd.map((m) => [m.by, m.from, m.to, m.partId])));
}
async function agreed(w, label, devs, what) {
  const bad = [];
  for (const d of devs) {
    if (d.waiting().length) bad.push(d.name + ' still owes ' + d.waiting());
    if (d.told.length || Object.keys(d.refused()).length) bad.push(d.name + ' was told ' + J(d.told) + ' ' + J(d.refused()));
    for (const [store, id] of what || [['parts', 'p1']]) bad.push(...await K.differs(d, store, id));
  }
  check(label + ', every phone has what the server has and nobody was told anything', !bad.length, bad.join('\n        '));
}
const spend = (id, amount, d) => ({ id, cat: 'food', mode: 'cash', amount, note: '', photo: '', at: d.Sync.now(), by: d.uid });
/* As the trip sheet does it: the trip read again, the lines put at its end; and its close. */
const spent = (d, ...more) => d.save('trips', 't1', (t) => Object.assign(t, { expenses: (t.expenses || []).concat(more) }));
const shut = (d) => d.save('trips', 't1', { status: 'closed', closedAt: d.Sync.now(), closedBy: d.uid });

const CASES = [];

CASES.push(['1  a level set on a copy from before the morning\'s issues', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  await issue(store, 4);
  await w.run(9000);
  await level(sup, 5);
  await w.settle();
  await part(w, 'the level is the supervisor\'s and the count the storekeeper\'s', 6, 5);
  await unexplained('no stock stands unexplained', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['1b the same with nobody else\'s change since: the level goes, and once', async () => {
  const [w, store, sup, own] = await garage();
  await level(sup, 5);
  await w.run(30000);
  await part(w, 'the level is there', 10, 5);
  check('it went once', sup.sent.length === 1, sup.sent.length);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['2  a level set where an issue still waits, on an old copy', async () => {
  const [w, store, sup, own] = await garage();
  off(store);
  await issue(store, 3);
  await w.run(5000);
  await level(store, 6);
  await w.settle();
  await part(w, 'both are taken', 7, 6);
  await unexplained('the issue is accounted for', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['2b an issue made where a level still waits', async () => {
  const [w, store, sup, own] = await garage();
  off(store);
  await level(store, 6);
  await w.run(5000);
  await issue(store, 3);
  await w.settle();
  await part(w, 'both are taken', 7, 6);
  await unexplained('the issue is accounted for', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['2c a level set while the save of an issue is still being written on the phone', async () => {
  const [w, store, sup, own] = await garage();
  const p = await store.DB.get('parts', 'p1');
  await store.make('ledger', 'l-now', { partId: 'p1', type: 'out', qty: 3, reason: 'Job card issue', by: 'u-store', at: store.Sync.now() });
  const one = store.DB.put('parts', Object.assign({}, p, { qty: 7 })), two = store.DB.put('parts', Object.assign({}, p, { qty: 7, reorderLevel: 6 }), 'levelAt');
  await one; await two;
  await w.settle();
  await part(w, 'both are taken', 7, 6);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['3  an issue made on a copy from before somebody set a level', async () => {
  const [w, store, sup, own] = await garage();
  off(store);
  await level(own, 8);
  await w.run(9000);
  await issue(store, 2);
  await w.settle();
  await part(w, 'the level stays and the issue is taken', 8, 8);
  await unexplained('the issue is accounted for', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['4  two levels, the earlier one sent last', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  await level(sup, 4);
  await w.run(9000);
  await level(own, 8);
  await w.run(9000);
  sup.online = true; sup.fire('online');
  await w.run(30000);
  await part(w, 'the later one stands', 10, 8);
  check('and whose level was not taken is told', sup.told.length === 1 && !!sup.refused()['parts|p1'], J([sup.told, sup.refused()]));
  await w.close();
}]);

CASES.push(['4b and the later one sent last', async () => {
  const [w, store, sup, own] = await garage();
  off(own);
  await w.run(1000);
  await level(sup, 4);
  await w.run(9000);
  await level(own, 8);
  await w.settle();
  await part(w, 'the later one stands', 10, 8);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['5  a level whose answer was lost, with an issue taken in between', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  await issue(store, 4);
  await w.run(9000);
  await level(sup, 5);
  sup.loseAnswer = 1; sup.online = true; sup.fire('online');
  await w.run(1500);
  await issue(store, 1);
  await w.settle();
  check('it went twice', sup.sent.length === 2, sup.sent.length);
  await part(w, 'the level is there once and both issues count', 5, 5);
  await unexplained('no stock stands unexplained', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['6  a phone whose clock was put back sets a level', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  sup.skew = -3 * 3600000;
  await issue(store, 4);
  await w.run(9000);
  await level(sup, 5);
  const p = await sup.row('parts', 'p1');
  check('the save is stamped just after the copy it is made on, and the level with it', p.levelAt === p.updatedAt && p.updatedAt > w.t - 60000, J([p.updatedAt, p.levelAt, w.t]));
  await w.settle();
  await part(w, 'the level is taken and the count stays', 6, 5);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['9  an issue with no signal, and the level set by somebody else before the signal is back', async () => {
  const [w, store, sup, own] = await garage();
  off(store);
  await issue(store, 4);
  await w.run(300000);
  await level(own, 8);
  await w.run(300000);
  await w.settle();
  await part(w, 'the four are gone from the shelf, and the level is the owner\'s', 6, 8);
  await unexplained('they are accounted for', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['9b the same of a delivery at a new price', async () => {
  const [w, store, sup, own] = await garage();
  off(store);
  await arrival(store, 10, 550);
  await w.run(60000);
  await level(own, 8);
  await w.run(60000);
  await w.settle();
  await part(w, 'the ten are on the shelf, and the level is the owner\'s', 20, 8);
  check('at the new price', (await w.data('parts', 'p1')).unitCost === 550, J(await w.data('parts', 'p1')));
  await unexplained('they are accounted for', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['9c both online: the issue saved first, on a slow line, and the level there before it', async () => {
  const [w, store, sup, own] = await garage();
  store.up = 1500;
  await issue(store, 4);
  await w.run(300);
  await level(own, 8);
  await w.settle();
  await part(w, 'both are taken', 6, 8);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['9d the issue there, its answer lost, and a level set before it is sent again', async () => {
  const [w, store, sup, own] = await garage();
  store.loseAnswer = 1;
  await issue(store, 4);
  await w.run(1500);
  store.online = false;
  await level(own, 8);
  await w.run(5000);
  await w.settle();
  check('it went twice', store.sent.length === 2, store.sent.length);
  await part(w, 'the four went once', 6, 8);
  await unexplained('no stock stands unexplained', own);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

CASES.push(['9e a level of the storekeeper\'s own beside the issue, later than the owner\'s that is there before it', async () => {
  const [w, store, sup, own] = await garage();
  off(store); off(own);
  await issue(store, 4);
  await w.run(60000);
  await level(own, 8);
  await w.run(60000);
  await level(store, 6);
  await w.run(60000);
  own.online = true; own.fire('online');
  await w.run(9000);
  await part(w, 'first the owner\'s is there, and nothing of the issue', 10, 8);
  await w.settle();
  await part(w, 'then the issue, and the later level', 6, 6);
  await agreed(w, 'then', [store, sup, own]);
  await w.close();
}]);

/* Two people issue the same part with no signal: only one of the two counts can stand, and which one is not for a level
 * to say. The same morning with the level and without it, and each way round. */
for (const first of ['store', 'sup']) CASES.push(['9f two issues of one part with no signal, ' + first + '\'s sent first: a level between them changes nothing', async () => {
  const came = [];
  for (const levelled of [false, true]) {
    const [w, store, sup, own] = await garage();
    off(store); off(sup);
    await issue(store, 4);
    await w.run(60000);
    await issue(sup, 1);
    await w.run(60000);
    if (levelled) await level(own, 8);
    await w.run(60000);
    for (const d of first === 'store' ? [store, sup] : [sup, store]) { d.online = true; d.fire('online'); await w.run(30000); }
    const p = await w.data('parts', 'p1');
    came.push({ count: p.qty, 'told the storekeeper': store.told.map((t) => t.reason || t), 'told the supervisor': sup.told.map((t) => t.reason || t),
      unexplained: (await own.DB.all('stockmoves')).filter((m) => m.justified === false).map((m) => [m.by, m.from, m.to]) });
    if (levelled) check('and the level is there', p.reorderLevel === 8, p.reorderLevel);
    await w.close();
  }
  check('the count, what each was told and what stands unexplained are the same', J(came[0]) === J(came[1]), 'without: ' + J(came[0]) + '\n        with:    ' + J(came[1]));
}]);

/* A storekeeper issues and receives, on a line that comes and goes, loses answers and holds requests back; three people
 * set levels meanwhile, on lines no better. One person counts, so the shelf has to be exactly what the stock lines say. */
CASES.push(['10 random days', async () => {
  const DAYS = Number(process.env.LEVELCLOSE_DAYS) || 8;
  for (let seed = 1; seed <= DAYS; seed++) {
    const [w, store, sup, own] = await garage();
    const r = rng(seed * 104729), pick = (l) => l[Math.floor(r() * l.length)];
    const second = await w.open('u-own', { name: 'the owner\'s other phone' });
    await w.run(5000);
    const devs = [store, sup, own, second], did = [];
    let count = 10, last = { at: 0, to: 2 };
    for (let step = 0; step < 40; step++) {
      const d = pick(devs), x = r();
      if (x < 0.22) { const n = 1 + Math.floor(r() * 3); if (count >= n) { await issue(store, n); count -= n; did.push('out ' + n); } }
      else if (x < 0.32) { const n = 5 + Math.floor(r() * 5); await arrival(store, n, 500 + step); count += n; did.push('in ' + n); }
      else if (x < 0.60) {
        const to = 1 + Math.floor(r() * 20);
        await level(d, to);
        const at = (await d.row('parts', 'p1')).levelAt;
        if (at >= last.at) last = { at, to };
        did.push(d.name + ' level ' + to);
      } else if (x < 0.75) { d.online = !d.online; if (d.online) d.fire('online'); did.push(d.name + (d.online ? ' on' : ' off')); }
      else if (x < 0.85) { d.loseAnswer = 1; did.push(d.name + ' loses an answer'); }
      else if (x < 0.92) { d.up = pick([100, 1500, 20000]); did.push(d.name + ' up ' + d.up); }
      else d.skew = pick([0, -600000, 120000]);
      await w.run(pick([200, 900, 4000, 30000, 200000]));
    }
    await w.settle();
    const p = await w.data('parts', 'p1');
    const sum = (await own.DB.all('ledger')).reduce((s, l) => s + (l.type === 'in' ? l.qty : -l.qty), 10);
    const odd = (await own.DB.all('stockmoves')).filter((m) => m.justified === false);
    const bad = [];
    if (p.qty !== count || sum !== count) bad.push('the shelf has ' + p.qty + ', the stock lines come to ' + sum + ', the storekeeper made it ' + count);
    if (p.reorderLevel !== last.to) bad.push('the level is ' + p.reorderLevel + ', the last one set was ' + last.to);
    if (odd.length) bad.push('unexplained ' + J(odd.map((m) => [m.by, m.from, m.to])));
    
    for (const e of devs) if (!Object.keys(e.refused()).length) bad.push(...await K.differs(e, 'parts', 'p1'));
    check('day ' + seed + ': the shelf is what the stock lines say (' + count + '), under the last level set (' + last.to + ')', !bad.length, bad.join('\n        ') + '\n        ' + did.join(', '));
    await w.close();
  }
}]);

CASES.push(['7  expenses written on a trip that was closed since', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  await spent(own, spend('e-2', 250, own));
  await w.run(9000);
  await shut(own);
  const at = (await own.DB.get('trips', 't1')).closedAt;
  await w.run(60000);
  await spent(sup, spend('e-3', 120, sup), spend('e-4', 80, sup));
  await w.settle();
  const t = await w.data('trips', 't1');
  check('the trip is still closed, when and by whom it was', t.status === 'closed' && t.closedAt === at && t.closedBy === 'u-own', J([t.status, t.closedAt, at, t.closedBy]));
  check('and every line is on it, in order, once', J(t.expenses.map((e) => [e.id, e.amount, e.by])) === J([['e-1', 300, 'u-own'], ['e-2', 250, 'u-own'], ['e-3', 120, 'u-sup'], ['e-4', 80, 'u-sup']]), J(t.expenses));
  await agreed(w, 'then', [sup, own], [['trips', 't1']]);
  await w.close();
}]);

CASES.push(['7b and their answer lost', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  await shut(own);
  await w.run(9000);
  await spent(sup, spend('e-3', 120, sup));
  sup.loseAnswer = 1; sup.online = true; sup.fire('online');
  await w.run(1500);
  await w.settle();
  const t = await w.data('trips', 't1');
  check('closed, and the line on it once', t.status === 'closed' && t.closedBy === 'u-own' && J(t.expenses.map((e) => e.id)) === '["e-1","e-3"]', J(t));
  await agreed(w, 'then', [sup, own], [['trips', 't1']]);
  await w.close();
}]);

CASES.push(['8  two people close one trip', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  await shut(own);
  const at = (await own.DB.get('trips', 't1')).closedAt;
  await w.run(60000);
  await shut(sup);
  await w.settle();
  const t = await w.data('trips', 't1');
  check('the first close stands', t.status === 'closed' && t.closedAt === at && t.closedBy === 'u-own', J([t.status, t.closedAt, at, t.closedBy]));
  await agreed(w, 'then', [sup, own], [['trips', 't1']]);
  await w.close();
}]);

CASES.push(['8b a trip made and closed with no signal', async () => {
  const [w, store, sup, own] = await garage();
  off(sup);
  await sup.make('trips', 't2', { busId: 'b1', driverId: 'c1', allowance: 1000, startedAt: sup.Sync.now(), by: 'u-sup', status: 'active', expenses: [] });
  await w.run(60000);
  await sup.save('trips', 't2', { status: 'closed', closedAt: sup.Sync.now() });
  await w.settle();
  const t = await w.data('trips', 't2');
  check('who closed it is on it, though the phone did not say', t.status === 'closed' && t.closedBy === 'u-sup', J(t));
  await agreed(w, 'then', [sup, own], [['trips', 't2']]);
  await w.close();
}]);

K.run(CASES);
