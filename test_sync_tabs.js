/* One person's copy, open in two tabs, and a save that lands while a pull is being written.
 * Run: node test_sync_tabs.js         (no browser; exits non-zero on any failure)
 *
 * THE SEAM. The tabs of one person share the records on the device and the list of what waits to be sent, and each keeps
 * a list of its own in memory. A tab wrote its own over the shared one, so a change saved with no signal in a tab that
 * was then closed was on no list and never went; and a tab's pull asked its own list alone, so it wrote a colleague's
 * copy of a card over a change the other tab still had to send. Nothing was owed and nobody was told. A pull reads the
 * records of a page, decides, and writes: a save that landed in between was written over in the same way, in one tab.
 *
 *   1  a change saved in a tab that was closed goes out from the one left open, or at the next opening; but a card
 *      closed with a photo still to go waits for the tab that has the photo
 *   2  a pull in one tab leaves the other's pending change on the record: on a card, and on a store judged whole, where
 *      its person is told, as with one tab; what it leaves out for the push costs no pull of its own
 *   3  saved in one tab while the other's push of the record is out: both changes go, that tab closed or not
 *   4  a save that lands while a page of a pull is being written stays, and so does what the page brought
 *   5  on a good line a change goes out once, from its own tab; one the server refused is not sent again by the other
 *   6  somebody else signs in on the same page while an answer is missing: they carry nothing of the first one's, and
 *      the first one's change is still theirs when they are back
 *   7  a hold given in a tab that was closed, on a gate check sent again since: said once by the tab left open
 *
 * The devices are the sync engine's own files against the real server on a clock the checks move (sync_days_kit.js).
 *
 * Env: SYNCTABS_PORT (scripts/run-tests.py gives it one), SYNCTABS_SERVER and SYNCTABS_CLIENT (another tree, for its
 * server or its v2/), SYNCTABS_ONLY (a pattern of case names), SYNCTABS_LOG=1 (every push and its answer). */
'use strict';
const kit = require('./sync_days_kit.js');
const { same } = kit;
const K = kit({ prefix: 'SYNCTABS' });
const { check } = K;

const J = JSON.stringify;
const CARD = { busId: 'b1', problem: 'Clutch', priority: 'normal', status: 'in-progress', remark: '', notes: '', assignees: [{ userId: 'u-m1' }], assignedTo: 'u-m1',
  labourHours: 0, partRequests: [], beforePhotos: ['/uploads/b.jpg'], afterPhotos: ['/uploads/a.jpg'] };
const FIXTURE = [
  ['buses', 'b1', { regNo: 'XX00 SY 0001', company: 'Test Travels', model: 'Test Coach', odometer: 1000 }],
  ['jobcards', 'j1', CARD],
  ['jobcards', 'j2', Object.assign({}, CARD, { problem: 'Brakes' })],
  ['jobcards', 'j3', Object.assign({}, CARD, { problem: 'Lights', afterPhotos: [] })],
  ['parts', 'p1', { name: 'Clutch plate', partNo: 'SY-1', unit: 'pc', qty: 10, minQty: 2, unitCost: 500, rack: 'A1' }],
  ['drivers', 'c1', { name: 'Driver One', busId: 'b1', status: 'active' }],
];
const ITEMS = ['ac', 'blankets', 'cabin', 'charging', 'water', 'tyres', 'fuel', 'papers', 'safety', 'uniform'];
/* The supervisor with the app open twice, and the owner on another device, all up to date. */
async function garage() {
  const w = await K.world();
  await w.seed('u-own', FIXTURE);
  const one = await w.open('u-sup', { name: 'the first tab' }), own = await w.open('u-own');
  await w.run(5000);
  const two = await one.tab({ name: 'the second tab' });
  await w.run(9000);
  return [w, one, two, own];
}
async function holds(w, label, store, id, want) {
  const r = (await w.data(store, id)) || {};
  const bad = Object.keys(want).filter((f) => !same(r[f], want[f]));
  check(label, !bad.length, 'the server has ' + bad.map((f) => f + ' ' + J(r[f]) + ', not ' + J(want[f])).join('; '));
}
async function agreed(w, label, devs) {
  const bad = [];
  for (const d of devs) {
    if (d.waiting().length) bad.push(d.name + ' still owes ' + d.waiting());
    if (d.told.length || Object.keys(d.refused()).length) bad.push(d.name + ' was told ' + J(d.told) + ' ' + J(d.refused()));
    for (const [store, id] of FIXTURE) bad.push(...await K.differs(d, store, id));
  }
  check(label + ': one copy everywhere, nothing owed, nobody told of a refusal', !bad.length, bad.join('\n        '));
}
// The answer to the next push takes nine seconds; everything else is as quick as before.
const slowAnswer = (d) => { d.onSend = () => { d.onSend = null; d.down = 9000; d.onTaken = () => { d.onTaken = null; setImmediate(() => { d.down = 100; }); }; return null; }; };
const off = (...tabs) => tabs.forEach((d) => { d.online = false; });
const back = (...tabs) => tabs.forEach((d) => { d.online = true; d.fire('online'); });

const CASES = [];

CASES.push(['1  a change saved in a tab that was closed goes out from the one left open', async () => {
  const [w, one, two, own] = await garage();
  off(one, two);
  await one.save('jobcards', 'j1', { priority: 'high' });
  await w.run(2000);
  await two.save('jobcards', 'j2', { priority: 'high' });
  await w.run(2000);
  check('both wait on the list, with whose each is', same(two.waiting().sort(), ['jobcards|j1', 'jobcards|j2']) && same(two.note('v2OutboxBy'), { 'jobcards|j1': 'u-sup', 'jobcards|j2': 'u-sup' }), J([two.waiting(), two.note('v2OutboxBy')]));
  one.close();
  back(two);
  await w.run(90000);
  await holds(w, 'the closed tab\'s change is there', 'jobcards', 'j1', { priority: 'high' });
  await holds(w, 'and the other\'s', 'jobcards', 'j2', { priority: 'high' });
  await agreed(w, 'then', [two, own]);
  await w.close();
}]);

CASES.push(['1b or at the next opening of the app, both closed', async () => {
  const [w, one, two, own] = await garage();
  off(one, two);
  await two.save('parts', 'p1', { minQty: 4 });
  await w.run(2000);
  await one.save('jobcards', 'j1', { remark: 'spare ordered' });
  await w.run(2000);
  one.close();
  const next = await two.again({ name: 'the next opening', online: true });
  await w.settle();
  await holds(w, 'the card\'s remark is there', 'jobcards', 'j1', { remark: 'spare ordered' });
  await holds(w, 'and the part\'s minimum', 'parts', 'p1', { minQty: 4 });
  await agreed(w, 'then', [next, own]);
  await w.close();
}]);

CASES.push(['1c a card closed with a photo still to go is not sent without it by the other tab', async () => {
  const [w, one, two] = await garage();
  const photo = 'data:image/jpeg;base64,AAAA';
  one.up = 1000;                                       // the uploads of these devices never get a link (sync_days_kit.js)
  one.Sync.queuePhoto('jobcards', 'j3', 'afterPhotos', photo);
  await one.save('jobcards', 'j3', (card) => { one.Sync.markTaken(card, 'afterPhotos', photo); return Object.assign(card, { status: 'done', afterPhotos: [photo] }); });
  await w.run(120000);
  check('it waits for its photo, and nobody is told that the card needs one', !two.sent.length && !one.told.length && J(one.waiting()) === '["jobcards|j3"]', J([two.sent.map((e) => e.answer), one.told, one.waiting()]));
  await w.close();
}]);

CASES.push(['1d what is saved again in a tab after another sent the first change is on the list as before', async () => {
  const [w, one, two, own] = await garage();
  off(one);
  await one.save('jobcards', 'j1', { priority: 'high' });
  await w.run(60000);
  await holds(w, 'the other tab, on a good line, sent it for the one that had none', 'jobcards', 'j1', { priority: 'high' });
  await one.save('jobcards', 'j1', { remark: 'spare ordered' });
  await w.run(1000);
  one.close();
  await w.run(90000);
  await holds(w, 'and then its next change, that tab closed', 'jobcards', 'j1', { priority: 'high', remark: 'spare ordered' });
  await agreed(w, 'then', [two, own]);
  await w.close();
}]);

CASES.push(['1e a tab of the build before this one, open beside it, writes its own list over the other\'s: that change still goes', async () => {
  const [w, one, two, own] = await garage();
  two.close();
  off(one);
  await one.save('jobcards', 'j1', { priority: 'high' });
  one.write('v2Outbox', []); one.write('v2OutboxBy', {});
  await w.run(2000);
  back(one);
  await w.settle();
  await holds(w, 'the change is there', 'jobcards', 'j1', { priority: 'high' });
  await agreed(w, 'then', [one, own]);
  await w.close();
}]);

CASES.push(['2  a pull in one tab leaves the other\'s pending change on the card', async () => {
  const [w, one, two, own] = await garage();
  off(one);
  await one.save('jobcards', 'j1', { priority: 'high' });
  await w.run(2000);
  await own.save('jobcards', 'j1', { remark: 'spare ordered' });
  await w.run(9000);
  const row = await two.row('jobcards', 'j1');
  check('the second tab took the owner\'s remark, and the priority is still the one set here', row.remark === 'spare ordered' && row.priority === 'high', J([row.remark, row.priority]));
  back(one);
  await w.settle();
  await holds(w, 'both are on the server', 'jobcards', 'j1', { priority: 'high', remark: 'spare ordered' });
  await agreed(w, 'then', [one, two, own]);
  await w.close();
}]);

CASES.push(['2b and on a store judged whole, where the later save wins, its person is told', async () => {
  const [w, one, two, own] = await garage();
  off(one);
  await one.save('parts', 'p1', { minQty: 7 });
  await w.run(2000);
  await own.save('parts', 'p1', { rack: 'B2' });
  await w.run(9000);
  check('the second tab does not write over it', (await two.row('parts', 'p1')).minQty === 7, J((await two.row('parts', 'p1')).minQty));
  back(one);
  await w.settle();
  await holds(w, 'the later save stands', 'parts', 'p1', { minQty: 2, rack: 'B2' });
  check('and the change that did not go through is on the list of its person', one.told.length === 1 && Object.keys(one.refused()).join() === 'parts|p1', J([one.told, one.refused()]));
  await w.close();
}]);

CASES.push(['2c what came down while the change waited, and was left for its push, is not asked for again when that goes through', async () => {
  const [w, one, two, own] = await garage();
  one.onTaken = () => { one.onTaken = null; off(one); };
  await one.save('jobcards', 'j1', { remark: 'spare ordered' });
  await w.run(2000);
  await holds(w, 'the first tab\'s remark was taken, its answer lost', 'jobcards', 'j1', { remark: 'spare ordered' });
  await own.save('jobcards', 'j1', { notes: 'keep the old plate' });
  await w.run(1000);
  await one.save('jobcards', 'j1', { priority: 'high' });
  await one.save('jobcards', 'j1', { priority: 'normal' });
  one.close();
  const asked = () => two.pulled.filter((p) => /&store=/.test(p)).length, before = asked();
  await w.run(20000);
  check('the owner\'s note came down on the other tab, older than the last save here, and is left for the push', (await two.row('jobcards', 'j1')).notes === '' && two.waiting().length === 1, J([await two.row('jobcards', 'j1'), two.waiting()]));
  await w.run(60000);
  await holds(w, 'the push had nothing the server did not know', 'jobcards', 'j1', { remark: 'spare ordered', notes: 'keep the old plate', priority: 'normal' });
  await agreed(w, 'after it', [two, own]);
  check('no pull was made for it alone, before or after', asked() === before && !two.note('v2Refetch'), J([two.pulled.slice(before - asked()), two.note('v2Refetch')]));
  await w.close();
}]);

for (const closed of [true, false]) CASES.push(['3' + (closed ? '  saved in one tab while the other\'s push is out, and closed' : 'b the same, the tab stays open, and the owner changes the card in between'), async () => {
  const [w, one, two, own] = await garage();
  one.down = 3000;
  await one.save('jobcards', 'j1', { priority: 'high' });
  await w.run(1500);
  off(two);
  await two.save('jobcards', 'j1', { remark: 'by the door' });
  await w.run(5000);
  one.down = 100;
  if (closed) two.close();
  else {
    check('it waits on the list', J(two.waiting()) === '["jobcards|j1"]', J(two.waiting()));
    off(one);
    await own.save('jobcards', 'j1', { notes: 'keep the old plate', priority: 'urgent' });
    await w.run(5000);
    back(one, two);
  }
  await w.run(90000);
  await holds(w, 'every change is there', 'jobcards', 'j1', Object.assign({ remark: 'by the door' }, closed ? { priority: 'high' } : { priority: 'urgent', notes: 'keep the old plate' }));
  await agreed(w, 'then', closed ? [one, own] : [one, two, own]);
  await w.close();
}]);

CASES.push(['3c the same, and that tab has pulled the owner\'s remark before the first one\'s answer is here', async () => {
  const [w, one, two, own] = await garage();
  slowAnswer(one);
  await one.save('jobcards', 'j1', { priority: 'high' });
  await w.run(1500);
  two.up = 2000; two.neverArrives = 1;
  two.Sync.tick();
  await w.run(500);
  await two.save('jobcards', 'j1', { notes: 'by the door' });      // its pull is on the way, and the owner's save is the later one
  await w.run(200);
  await own.save('jobcards', 'j1', { remark: 'spare ordered' });
  await w.run(2500);
  two.up = 100;
  const row = await two.row('jobcards', 'j1');
  check('the second tab holds all three', row.priority === 'high' && row.remark === 'spare ordered' && row.notes === 'by the door', J([row.priority, row.remark, row.notes]));
  await own.save('jobcards', 'j1', { remark: 'spare is here' });
  await w.run(90000);
  await holds(w, 'the owner\'s second remark stands: nobody changed it here', 'jobcards', 'j1', { priority: 'high', remark: 'spare is here', notes: 'by the door' });
  await agreed(w, 'then', [one, two, own]);
  await w.close();
}]);

CASES.push(['4  a save that lands while a page of a pull is being written stays', async () => {
  for (const [what, there, store, id, mine, theirs, whole] of [
    ['on a card', false, 'jobcards', 'j1', { priority: 'high' }, { remark: 'spare ordered' }, false],
    ['on a card, in the other tab', true, 'jobcards', 'j1', { priority: 'high' }, { remark: 'spare ordered' }, false],
    ['on a store judged whole', false, 'parts', 'p1', { minQty: 7 }, { rack: 'B2' }, true],
  ]) {
    const [w, one, two, own] = await garage();
    two.close();
    await own.save(store, id, theirs);
    const write = one.DB.bulkPutRaw, saver = there ? await one.tab({ name: 'the other tab', online: false }) : one;
    let landed = 0;
    one.DB.bulkPutRaw = async function (...a) { if (a[0] === store && !landed++) await saver.save(store, id, mine); return write.apply(this, a); };
    await w.run(9000);
    check(what + ': the save landed between the page\'s read and its write', landed >= 1);
    await w.settle();
    // A store judged whole has one winner, the later save, and that was made on a copy without the other.
    await holds(w, what + ': it is there' + (whole ? '' : ', and so is what the page brought'), store, id, whole ? mine : Object.assign({}, mine, theirs));
    await agreed(w, what, there ? [one, saver, own] : [one, own]);
    await w.close();
  }
}]);

CASES.push(['4b and when the copy that came is stamped later than the save, the phone shows both at once', async () => {
  const [w, one, two, own] = await garage();
  two.close();
  own.skew = 120000;                                   // the owner's clock was put two minutes on since it last heard from the server
  await own.save('jobcards', 'j1', { remark: 'spare ordered' });
  const write = one.DB.bulkPutRaw;
  let landed = 0;
  one.DB.bulkPutRaw = async function (...a) { if (a[0] === 'jobcards' && !landed++) await one.save('jobcards', 'j1', { priority: 'high' }); return write.apply(this, a); };
  one.onSend = () => { off(one); return null; };       // no signal by the time it would be sent
  await w.run(9000);
  const row = await one.row('jobcards', 'j1');
  check('the save landed between the page\'s read and its write, and both are on the phone', landed >= 1 && row.priority === 'high' && row.remark === 'spare ordered', J([landed, row.priority, row.remark]));
  one.onSend = null;
  back(one);
  await w.settle();
  await holds(w, 'and on the server', 'jobcards', 'j1', { priority: 'high', remark: 'spare ordered' });
  await agreed(w, 'then', [one, own]);
  await w.close();
}]);

CASES.push(['5  on a good line a change goes out once, from its own tab', async () => {
  const [w, one, two, own] = await garage();
  for (let i = 0; i < 6; i++) {
    await one.save('jobcards', 'j1', { remark: 'note ' + i });
    await w.run(700 + i * 900);
    await two.save('jobcards', 'j2', { remark: 'note ' + i });
    await w.run(3100);
  }
  await w.run(60000);
  check('twelve saves, twelve sendings', one.sent.length === 12, one.sent.length);   // the tabs of a device share the list
  await agreed(w, 'then', [one, two, own]);
  await w.close();
}]);

CASES.push(['5b and one the server refused is not sent again by the other tab', async () => {
  const w = await K.world();
  await w.seed('u-own', FIXTURE);
  const one = await w.open('u-m1', { name: 'the first tab' });
  await w.run(5000);
  const two = await one.tab({ name: 'the second tab' });
  await w.run(9000);
  await one.save('jobcards', 'j1', { status: 'done' });
  await w.run(120000);
  check('sent once, refused once, told once', one.sent.length === 1 && one.told.length === 1 && Object.keys(two.refused()).length === 1, J([one.sent.length, one.told, two.refused()]));
  await w.close();
}]);

CASES.push(['5c nor what the other tab has sent since, nor after a minute with no signal', async () => {
  const [w, one, two, own] = await garage();
  two.close();
  off(one);
  await one.save('parts', 'p1', { minQty: 7 });
  await w.run(2000);
  const next = await one.tab({ name: 'a tab opened meanwhile' });
  await w.run(2000);
  back(one);
  await w.run(3000);
  await own.save('parts', 'p1', { rack: 'B2' });
  await w.run(3000);
  back(next);
  await w.run(60000);
  check('the tab opened meanwhile sends nothing, and nobody is told that the change did not go through', one.sent.length === 1 && !one.told.length, J([one.sent.map((e) => e.answer), one.told]));
  slowAnswer(one);
  await one.save('jobcards', 'j1', { priority: 'high' });
  await w.run(6000);
  off(one, next);
  await w.run(60000);
  slowAnswer(one);
  back(one, next);
  await w.run(60000);
  check('the tab a change was made in sends it again, the other does not', one.sent.length === 3, one.sent.length);
  await agreed(w, 'then', [one, next, own]);
  await w.close();
}]);

CASES.push(['5d nor what another person left on the list, under this one\'s name', async () => {
  const [w, one, two] = await garage();
  one.close();
  two.write('v2Outbox', ['parts|p1']); two.write('v2OutboxBy', { 'parts|p1': 'u-own' });
  await w.run(90000);
  check('it is held for them', !two.sent.length && J(two.waiting()) === '["parts|p1"]' && J(two.note('v2OutboxBy')) === '{"parts|p1":"u-own"}', J([two.sent.length, two.waiting(), two.note('v2OutboxBy')]));
  await w.close();
}]);

CASES.push(['6  somebody else signs in on the same page while an answer is missing', async () => {
  const [w, one, two, own] = await garage();
  two.close();
  one.loseAnswer = 1;
  await one.save('jobcards', 'j1', { priority: 'high' });
  one.onTaken = () => { one.onTaken = null; one.online = false; };
  await w.run(2000);
  await holds(w, 'the first one\'s priority was taken, its answer lost', 'jobcards', 'j1', { priority: 'high' });
  one.online = true;
  await one.signIn('u-sup2');
  await w.run(9000);
  const before = one.sent.length;
  await one.save('jobcards', 'j1', { remark: 'checked' });
  await w.run(5000);
  const theirs = one.sent.slice(before);
  check('the second one sends their own change and nothing else', theirs.length === 1 && theirs[0].as === 'u-sup2' && J(theirs[0].records.map((r) => [r.id, r.touched, Object.keys(r.sending || {})])) === J([['j1', ['remark'], ['id']]]),
    J(theirs.map((e) => [e.as, e.records.map((r) => [r.id, r.touched, r.sending])])));
  await one.signIn('u-sup');
  await one.save('jobcards', 'j1', { priority: 'normal' });
  await w.settle();
  await holds(w, 'the first one\'s value put back is kept, and the second one\'s remark', 'jobcards', 'j1', { priority: 'normal', remark: 'checked' });
  await agreed(w, 'then', [one, own]);
  await w.close();
}]);

CASES.push(['7  a hold given in a tab that was closed, on a check sent again since', async () => {
  const w = await K.world();
  const items = (bad) => Object.assign({}, ...ITEMS.map((k) => ({ [k]: bad.indexOf(k) < 0 ? { ok: true, photo: '/uploads/i.jpg' } : { ok: false, note: 'worn' } })));
  await w.seed('u-own', FIXTURE);
  const bus = await w.open('u-sup2'), one = await w.open('u-sup', { name: 'the first tab' });
  await bus.make('gatechecks', 'g1', { busId: 'b1', regNo: 'XX00 SY 0001', driverId: 'c1', driverName: 'Driver One', date: '2026-12-18', selfie: '/uploads/s.jpg', startedAt: w.t, status: 'open', items: {} });
  await w.run(5000);
  await bus.save('gatechecks', 'g1', { items: items(['ac']), status: 'awaiting' });
  await w.run(9000);
  const two = await one.tab({ name: 'the second tab' });
  await w.run(9000);
  off(one);
  await one.save('gatechecks', 'g1', { status: 'held', decision: { reason: 'mend the AC' } });
  await w.run(1000);
  one.close();
  await w.act('u-own', 'gatechecks', 'g1', { status: 'held', decision: { reason: 'AC first' } });
  await w.run(9000);
  await bus.save('gatechecks', 'g1', { items: items(['tyres']), status: 'awaiting' });
  await w.run(60000);
  check('the tab left open says so, once', two.told.length === 1 && /this check changed after you decided/.test(two.told[0]) && Object.keys(two.refused()).join() === 'gatechecks|g1', J([two.told, two.refused()]));
  check('and shows the check as it now waits', (await two.row('gatechecks', 'g1')).status === 'awaiting');
  await two.Sync.discard('gatechecks|g1');
  check('thrown away, it is on no list', J([two.note('v2Outbox'), two.refused()]) === '[[],{}]', J([two.note('v2Outbox'), two.refused()]));
  await w.run(60000);
  check('and nobody sent it', two.sent.length === 0, two.sent.length);
  const apart = await K.differs(two, 'gatechecks', 'g1');
  check('one copy of the check', !apart.length, apart.join(', '));
  await w.close();
}]);

K.run(CASES);
