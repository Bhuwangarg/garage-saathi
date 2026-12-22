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
 *
 * The devices are the sync engine's own files against the real server on a clock the checks move (sync_days_kit.js).
 *
 * Env: LEVELCLOSE_PORT (scripts/run-tests.py gives it one), LEVELCLOSE_SERVER and LEVELCLOSE_CLIENT (another tree, for
 * its server or its v2/), LEVELCLOSE_ONLY (a pattern of case names), LEVELCLOSE_LOG=1 (every push and its answer). */
'use strict';
const kit = require('./sync_days_kit.js');
const { same } = kit;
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
