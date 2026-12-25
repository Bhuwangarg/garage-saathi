/* A change counts once, in the order it was made: what a phone sends again after an answer that never came.
 * Run: node test_sync_sendings.js     (no browser; exits non-zero on any failure)
 *
 * THE SEAM. A phone whose push gets no answer cannot tell whether the server took it, and its person goes on working.
 * What they do next is measured against the copy the change started from (v2/db.js, `touched`), and a value put back to
 * what that copy held is no difference at all: high, sent and taken, its answer lost, then normal again, went out as
 * "nothing changed", and the server kept high with nobody told (22 Dec; the build before the sweep sent the whole record
 * and kept the normal). Naming it all the same is not enough: if the first one never arrived, a value put back is no
 * change, and named it would undo what somebody else wrote there since. Only the server knows which. So every sending
 * has a number, the server keeps the last one it took from each page of the app on the record itself, and the phone
 * says beside each field which sending first carried the value it has now (contract 4.7, "Sent again").
 *
 *   1  put back after a lost answer: priority, the mechanics, the status, a driver's bus, a mark taken off
 *   2  the same with the app closed and opened in between, with everything downloaded again in between, somebody else's
 *      later change of the record with it, and on a record made on the phone
 *   3  put back when the first sending never arrived: what somebody else wrote there meanwhile stays; the same when it
 *      was put back to a value that had arrived
 *   4  a change of theirs somebody else has changed since is not brought back by sending it again, alone or beside
 *      another change, and the pull shows it at once; nor once it was answered
 *   5  a request that lands after the phone gave it up, behind a newer one, changes nothing; nor does one behind a value
 *      put back before anything had landed, on a store that says what it changed and on one judged by its stamp. Until
 *      then it is not forgotten: one that lands after a copy came down without it is undone by the next sending
 *   6  a reading typed wrong, taken, its answer lost, is put right by the owner; nobody is told that a note the server
 *      has was not accepted
 *   7  changed and changed back before anything went: the phone has the server's record after it, and takes what
 *      somebody else had written before that and sent later; so when the records had to go one by one, and what is saved
 *      while it is out is no change of a copy nobody had
 *   8  saved after the device's clock was put back: what nobody else has changed goes through, however it was saved, and
 *      so does the next save of it after an answer was lost, and one made after an answer that was long on its way
 *   9  a change the server refuses: what somebody else changed on the record is on the phone under it, also when their
 *      copy had come down while the change was still on its way, and was left for the push; a refused setting of the
 *      garage says which one it was; a part that was deleted stays so
 *  10  a bus's papers are one field and many things: two people who put two different ones right both keep what they
 *      typed, whoever is sent last, with an answer lost in between, and from a page of the version before; the same for
 *      a crew member's, which are a map by kind, also one too big to be kept by its words
 *
 * The devices are the sync engine's own files against the real server on a clock the checks move (sync_days_kit.js).
 *
 * Env: SYNCSEND_PORT (scripts/run-tests.py gives it one), SYNCSEND_SERVER and SYNCSEND_CLIENT (another tree, for its
 * server or its v2/), SYNCSEND_ONLY (a pattern of case names), SYNCSEND_LOG=1 (every push and its answer). */
'use strict';
const kit = require('./sync_days_kit.js');
const { same } = kit;
const K = kit({ prefix: 'SYNCSEND' });
const { check } = K;

const CARD = { busId: 'b1', problem: 'Clutch', priority: 'normal', status: 'in-progress', remark: '', notes: '', assignees: [{ userId: 'u-m1' }], assignedTo: 'u-m1',
  labourHours: 0, partRequests: [], beforePhotos: ['/uploads/b.jpg'], afterPhotos: ['/uploads/a.jpg'] };
const FIXTURE = [
  ['buses', 'b1', { regNo: 'XX00 SY 0001', company: 'Test Travels', model: 'Test Coach', odometer: 1000 }],
  ['buses', 'b2', { regNo: 'XX00 SY 0002', company: 'Test Travels', model: 'Test Coach', odometer: 2000 }],
  ['drivers', 'c1', { name: 'Driver One', userId: 'd-one', busId: 'b1', status: 'active' }],
  ['jobcards', 'j1', CARD],
  ['parts', 'p1', { name: 'Clutch plate', partNo: 'SY-1', unit: 'pc', qty: 10, minQty: 2, unitCost: 500, rack: 'A1' }],
];
/* A world with the fixture on it and these people's devices, up to date. */
async function garage(...people) {
  const w = await K.world();
  await w.seed('u-own', FIXTURE);
  const devs = [];
  for (const p of people) devs.push(await w.open(p));
  await w.run(9000);
  return [w].concat(devs);
}
const J = JSON.stringify;
const got = (v) => J(v === undefined ? '(none)' : v);
async function holds(w, label, store, id, want) {
  const r = (await w.data(store, id)) || {};
  const bad = Object.keys(want).filter((f) => !same(r[f], want[f]));
  check(label, !bad.length, 'the server has ' + bad.map((f) => f + ' ' + got(r[f]) + ', not ' + got(want[f])).join('; '));
}
/* Nothing waits, nobody was told of a refusal, and every device's copy is the server's. */
async function agreed(w, label, devs, store, id) {
  const bad = [];
  for (const d of devs) {
    if (d.waiting().length) bad.push(d.name + ' still owes ' + d.waiting());
    if (d.told.length || Object.keys(d.refused()).length) bad.push(d.name + ' was told ' + J(d.told) + ' ' + J(d.refused()));
    bad.push(...await K.differs(d, store, id));
  }
  check(label + ': one copy everywhere, nothing owed, nobody told of a refusal', !bad.length, bad.join('\n        '));
}
/* A save whose push the server takes, the line going dead before the answer: the phone stays offline after it. */
async function saveLost(w, d, store, id, change) {
  const before = d.sent.length;
  d.online = true;
  await (await d.DB.get(store, id) ? d.save(store, id, change) : d.make(store, id, change));
  d.onTaken = () => { d.onTaken = null; d.online = false; };
  d.fire('online');                                    // no waiting out an earlier failure
  await w.run(1500);
  if (d.sent.length !== before + 1 || d.online || !d.waiting().length) throw new Error('the push whose answer was to be lost did not go once');
}
/* ...and somebody else, on a good line, saves and sends. */
async function saveSent(w, d, store, id, change) {
  await d.save(store, id, change);
  await w.run(2000);
  if (d.waiting().length) throw new Error(d.name + ' did not send');
}

/* Everything downloaded again and nothing sent: the line goes dead as the push behind the download starts. A copy saved
 * later than what waits here is taken on its way in, and `want` is what the phone shows then. */
async function downloadFirst(w, d, label, want) {
  await d.Sync.reset();
  d.onSend = () => { d.onSend = null; d.online = false; throw new TypeError('Failed to fetch'); };
  d.online = true; d.fire('online');
  await w.run(4000);
  const r = await d.row('jobcards', 'j1');
  check(label, !d.online && d.waiting().length === 1 && Object.keys(want).every((f) => same(r[f], want[f])), J([r, d.waiting()]));
}

const CASES = [];
const PUT_BACK = [
  ['a card\'s priority', 'jobcards', 'j1', { priority: 'high' }, { priority: 'normal' }],
  ['a card\'s mechanics', 'jobcards', 'j1', { assignees: [{ userId: 'u-m2' }], assignedTo: 'u-m2' }, { assignees: [{ userId: 'u-m1' }], assignedTo: 'u-m1' }],
  ['a card\'s status', 'jobcards', 'j1', { status: 'done', closedAt: 5 }, { status: 'in-progress', closedAt: undefined }],
  ['a driver\'s bus', 'drivers', 'c1', { busId: 'b2' }, { busId: 'b1' }],
  ['a mark put on a bus and taken off', 'buses', 'b1', { odoBroken: true }, { odoBroken: undefined }],
];
CASES.push(['1  a value put back after its answer was lost is kept', async () => {
  for (const [what, store, id, there, back] of PUT_BACK) {
    const [w, sup] = await garage('u-sup');
    await saveLost(w, sup, store, id, there);
    await holds(w, what + ': the first save landed', store, id, there);
    await sup.save(store, id, back);
    await w.settle();
    await holds(w, what + ', put back, is what the server has', store, id, back);
    await agreed(w, what, [sup], store, id);
    await w.close();
  }
}]);

CASES.push(['2a the same with the app closed before the next try', async () => {
  let [w, sup, own] = await garage('u-sup', 'u-own');
  await saveLost(w, sup, 'jobcards', 'j1', { priority: 'high' });
  await sup.save('jobcards', 'j1', { priority: 'normal' });
  sup = await sup.again();
  await w.settle();
  await holds(w, 'the priority put back is what the server has', 'jobcards', 'j1', { priority: 'normal' });
  await agreed(w, 'after a restart', [sup, own], 'jobcards', 'j1');
  await w.close();
}]);

CASES.push(['2b the same with everything downloaded again before the next try', async () => {
  const [w, sup] = await garage('u-sup');
  await saveLost(w, sup, 'jobcards', 'j1', { priority: 'high' });
  await sup.save('jobcards', 'j1', { priority: 'normal' });
  await sup.Sync.reset();                              // "Download everything again": the next round pulls before it sends
  await w.settle();
  await holds(w, 'the priority put back is what the server has', 'jobcards', 'j1', { priority: 'normal' });
  await agreed(w, 'after a full download', [sup], 'jobcards', 'j1');
  await w.close();
}]);

CASES.push(['2c a job card made on the phone: its first answers lost, a value put back', async () => {
  const [w, sup] = await garage('u-sup');
  await saveLost(w, sup, 'jobcards', 'j-made', Object.assign({}, CARD, { problem: 'Horn' }));
  await holds(w, 'the card landed', 'jobcards', 'j-made', { problem: 'Horn', priority: 'normal' });
  await saveLost(w, sup, 'jobcards', 'j-made', { priority: 'high' });
  await holds(w, 'so did the priority after it', 'jobcards', 'j-made', { priority: 'high' });
  await sup.save('jobcards', 'j-made', { priority: 'normal' });
  await w.settle();
  await holds(w, 'the priority put back is what the server has', 'jobcards', 'j-made', { priority: 'normal' });
  await agreed(w, 'the card made here', [sup], 'jobcards', 'j-made');
  await w.close();
}]);

CASES.push(['2d and when somebody else\'s later change of the card comes in before the next try', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  await saveLost(w, sup, 'jobcards', 'j1', { priority: 'high' });
  await sup.save('jobcards', 'j1', { priority: 'normal' });
  await w.run(1000);
  await saveSent(w, own, 'jobcards', 'j1', { remark: 'spare ordered' });
  await downloadFirst(w, sup, 'the phone shows their remark and the priority put back', { priority: 'normal', remark: 'spare ordered' });
  await w.settle();
  await holds(w, 'both are what the server has', 'jobcards', 'j1', { priority: 'normal', remark: 'spare ordered' });
  await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
  await w.close();
}]);

CASES.push(['3  put back when the first sending never arrived: nobody changed anything', async () => {
  for (const download of [false, true]) {
    const [w, sup, own] = await garage('u-sup', 'u-own');
    sup.neverArrives = 1;
    await sup.save('jobcards', 'j1', { priority: 'high' });
    await w.run(1500);
    check('the first sending went and never arrived', sup.neverArrives === 0 && sup.waiting().length === 1);
    sup.online = false;
    if (!download) await saveSent(w, own, 'jobcards', 'j1', { priority: 'urgent' });
    await sup.save('jobcards', 'j1', { priority: 'normal', remark: 'horn too' });
    if (download) {
      await w.run(1000);
      await saveSent(w, own, 'jobcards', 'j1', { priority: 'urgent' });
      await downloadFirst(w, sup, 'a full download shows the owner\'s priority and keeps the remark, before anything is sent', { priority: 'urgent', remark: 'horn too' });
    }
    await w.settle();
    await holds(w, 'the owner\'s priority stands, and the remark beside it lands', 'jobcards', 'j1', { priority: 'urgent', remark: 'horn too' });
    await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
    await w.close();
  }
}]);

CASES.push(['3b nor when one had arrived, the next did not, and it was put back to the one that had', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  await saveLost(w, sup, 'jobcards', 'j1', { priority: 'high' });
  sup.neverArrives = 2; sup.online = true;             // it is still out when the signal is said to be back, so it goes again at once
  await sup.save('jobcards', 'j1', { priority: 'urgent' });
  sup.fire('online');
  await w.run(1500);
  check('high was taken, and urgent went and never arrived', sup.neverArrives === 0 && (await w.data('jobcards', 'j1')).priority === 'high');
  sup.online = false;
  await saveSent(w, own, 'jobcards', 'j1', { remark: 'spare ordered' });
  await downloadFirst(w, sup, 'a copy with high on it leaves urgent on the phone: it is still to go', { priority: 'urgent', remark: 'spare ordered' });
  await sup.save('jobcards', 'j1', { priority: 'high' });
  await saveSent(w, own, 'jobcards', 'j1', { priority: 'low' });
  await w.settle();
  await holds(w, 'the owner\'s priority stands', 'jobcards', 'j1', { priority: 'low', remark: 'spare ordered' });
  await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
  await w.close();
}]);

CASES.push(['4a a change somebody else has changed since is not brought back by sending it again', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  await saveLost(w, sup, 'jobcards', 'j1', { priority: 'high' });
  await w.run(5000);
  await saveSent(w, own, 'jobcards', 'j1', { priority: 'urgent' });
  await w.settle();
  await holds(w, 'the owner\'s priority, the later one, stands', 'jobcards', 'j1', { priority: 'urgent' });
  await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
  await w.close();
}]);

CASES.push(['4b nor by sending it again beside a new change', async () => {
  for (const download of [false, true]) {
    const [w, sup, own] = await garage('u-sup', 'u-own');
    await saveLost(w, sup, 'jobcards', 'j1', { priority: 'high' });
    await w.run(5000);
    if (!download) await saveSent(w, own, 'jobcards', 'j1', { priority: 'urgent' });
    await sup.save('jobcards', 'j1', { remark: 'horn too' });
    if (download) {
      await w.run(1000);
      await saveSent(w, own, 'jobcards', 'j1', { priority: 'urgent' });
      await downloadFirst(w, sup, 'a full download shows the owner\'s priority and keeps the remark, before anything is sent', { priority: 'urgent', remark: 'horn too' });
    }
    await w.settle();
    await holds(w, 'the owner\'s priority stands, and the remark lands', 'jobcards', 'j1', { priority: 'urgent', remark: 'horn too' });
    await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
    await w.close();
  }
}]);

CASES.push(['4c nor a value put back and sent, its answer lost, that somebody has changed since', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  await saveLost(w, sup, 'jobcards', 'j1', { priority: 'high' });
  await saveLost(w, sup, 'jobcards', 'j1', { priority: 'normal' });
  await holds(w, 'the priority put back landed', 'jobcards', 'j1', { priority: 'normal' });
  await w.run(5000);
  await saveSent(w, own, 'jobcards', 'j1', { priority: 'urgent' });
  await w.settle();
  await holds(w, 'the owner\'s priority, the later one, stands', 'jobcards', 'j1', { priority: 'urgent' });
  await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
  await w.close();
}]);

CASES.push(['4d nor by the next sending, once it was answered while something else was being saved', async () => {
  for (const between of [false, true]) {
    const [w, sup, own] = await garage('u-sup', 'u-own');
    sup.down = 3000;
    await sup.save('jobcards', 'j1', { priority: 'high' });
    await w.run(1500);
    await sup.save('jobcards', 'j1', { remark: 'horn too' });
    sup.onSend = () => { sup.onSend = null; sup.online = false; throw new TypeError('Failed to fetch'); };
    await w.run(6000);
    sup.down = 100;
    check('the priority was answered, and the remark waits', !sup.online && sup.waiting().length === 1 && (await w.data('jobcards', 'j1')).priority === 'high');
    if (between) {                                     // another one, which never arrived, and back to the one that was answered
      sup.neverArrives = 2; sup.online = true;         // out when the signal is said to be back: it goes again at once
      await sup.save('jobcards', 'j1', { priority: 'urgent' });
      sup.fire('online');
      await w.run(1500);
      check('another priority went and never arrived', sup.neverArrives === 0);
      sup.online = false;
      await sup.save('jobcards', 'j1', { priority: 'high' });
    }
    await saveSent(w, own, 'jobcards', 'j1', { priority: 'low' });
    await w.settle();
    await holds(w, 'the owner\'s priority stands, and the remark lands', 'jobcards', 'j1', { priority: 'low', remark: 'horn too' });
    await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
    await w.close();
  }
}]);

CASES.push(['5  a request that lands behind a newer one changes nothing', async () => {
  for (const restart of [false, true]) {
    let [w, sup] = await garage('u-sup');
    sup.up = 40000;                                    // given up after fifteen seconds; it lands after forty
    await sup.save('jobcards', 'j1', { priority: 'high', remark: 'first' });
    await w.run(1000);
    sup.up = 100;
    await w.run(16000);
    if (restart) sup = await sup.again();
    await sup.save('jobcards', 'j1', { priority: 'normal', remark: 'second' });
    sup.fire('online');
    await w.run(9000);
    await holds(w, 'the newer sending landed first' + (restart ? ' (from the app opened again)' : ''), 'jobcards', 'j1', { priority: 'normal', remark: 'second' });
    const before = sup.sent.length;
    await w.run(30000);
    check('the one given up came after it', sup.sent.length > before && sup.sent.slice(before).some((e) => e.records.some((r) => r.data.remark === 'first')));
    await w.settle();
    await holds(w, 'and changed nothing' + (restart ? ' (from the app opened again)' : ''), 'jobcards', 'j1', { priority: 'normal', remark: 'second' });
    await agreed(w, 'after it', [sup], 'jobcards', 'j1');
    await w.close();
  }
}]);

CASES.push(['5b nor behind one that found the value put back where it had been', async () => {
  for (const restart of [false, true]) {
    let [w, sup] = await garage('u-sup');
    const from = await w.row('jobcards', 'j1');
    sup.up = 40000;
    await sup.save('jobcards', 'j1', { priority: 'high' });
    await w.run(1000);
    sup.up = 100;
    await w.run(16000);
    if (restart) sup = await sup.again();
    await sup.save('jobcards', 'j1', { priority: 'normal' });
    sup.fire('online');
    await w.run(9000);
    const then = await w.row('jobcards', 'j1');
    check('put back before anything had landed, it is the record as it stands: nothing is stored' + (restart ? ' (from the app opened again)' : ''),
      then.rev === from.rev && !sup.waiting().length, J([from.rev, then.rev, sup.waiting()]));
    const before = sup.sent.length;
    await w.run(30000);
    check('the one given up came after it', sup.sent.length > before && sup.sent.slice(before).some((e) => e.records.some((r) => r.data.priority === 'high')));
    await w.settle();
    await holds(w, 'and changed nothing' + (restart ? ' (from the app opened again)' : ''), 'jobcards', 'j1', { priority: 'normal' });
    await agreed(w, 'after it', [sup], 'jobcards', 'j1');
    await w.close();
  }
}]);

CASES.push(['5c and one that lands after a copy came down without it is still undone', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  sup.up = 40000;
  await sup.save('jobcards', 'j1', { priority: 'high' });
  await w.run(1000);
  sup.up = 100;
  await w.run(16000);
  sup.online = false;
  await sup.save('jobcards', 'j1', { priority: 'normal' });
  await w.run(1000);
  await saveSent(w, own, 'jobcards', 'j1', { remark: 'spare ordered' });
  await downloadFirst(w, sup, 'the copy that came down has the owner\'s remark, and not the high still on its way', { priority: 'normal', remark: 'spare ordered' });
  await w.run(25000);
  await holds(w, 'then it landed', 'jobcards', 'j1', { priority: 'high' });
  await w.settle();
  await holds(w, 'the priority put back is what the server has', 'jobcards', 'j1', { priority: 'normal', remark: 'spare ordered' });
  await agreed(w, 'both', [sup, own], 'jobcards', 'j1');
  await w.close();
}]);

/* A part goes as a whole record and is judged by its stamp alone: the later one stands, whichever comes first. */
CASES.push(['5d nor, on a store judged by the stamp, behind one that found the value put back where it had been', async () => {
  for (const restart of [false, true]) {
    let [w, own, sup] = await garage('u-own', 'u-sup');
    const from = await w.row('parts', 'p1');
    sup.online = false;
    await sup.save('parts', 'p1', { rack: 'B2' });     // made before all of it, and sent after
    own.up = 40000;
    await own.save('parts', 'p1', { minQty: 9 });
    await w.run(1000);
    own.up = 100;
    await w.run(16000);
    if (restart) own = await own.again();
    await own.save('parts', 'p1', { minQty: 2 });
    own.fire('online');
    await w.run(9000);
    check('put back before anything had landed, it is the record as it stands: nothing is stored' + (restart ? ' (from the app opened again)' : ''),
      same(await w.row('parts', 'p1'), from) && !own.waiting().length, J([await w.row('parts', 'p1'), own.waiting()]));
    const before = own.sent.length;
    await w.run(30000);
    check('the one given up came after it', own.sent.length > before && own.sent.slice(before).some((e) => e.records.some((r) => r.data.minQty === 9)));
    await w.settle();
    await holds(w, 'and changed nothing' + (restart ? ' (from the app opened again)' : '') + '; what somebody else had written before it is there', 'parts', 'p1', { minQty: 2, rack: 'B2' });
    await agreed(w, 'after it', [own, sup], 'parts', 'p1');
    await w.close();
  }
}]);

CASES.push(['6a a reading typed wrong, its answer lost, is put right by the owner', async () => {
  const [w, own, sup, desk] = await garage('u-own', 'u-sup', 'u-own');
  await saveLost(w, own, 'buses', 'b1', { odometer: 125000 });
  await own.save('buses', 'b1', { odometer: 12500 });
  await w.settle();
  await holds(w, 'the odometer is the one put right', 'buses', 'b1', { odometer: 12500 });
  await agreed(w, 'the bus', [own, sup], 'buses', 'b1');
  await saveLost(w, own, 'buses', 'b1', { odometer: 135000 });
  await w.run(5000);
  await saveSent(w, desk, 'buses', 'b1', { odometer: 14100, model: 'Test Coach 2' });   // seen at the owner's desk and corrected there: only an owner may (22 Dec)
  await own.save('buses', 'b1', { odometer: 13500 });
  await w.settle();
  await holds(w, 'but a reading corrected elsewhere since is not put down unseen', 'buses', 'b1', { odometer: 14100, model: 'Test Coach 2' });
  await agreed(w, 'the bus after both', [own, sup, desk], 'buses', 'b1');
  await w.close();
}]);

CASES.push(['6b nobody is told that a note the server has was not accepted', async () => {
  const [w, m1, sup] = await garage('u-m1', 'u-sup');
  await saveLost(w, m1, 'jobcards', 'j1', { notes: 'plate is worn' });
  await w.run(5000);
  await saveSent(w, sup, 'jobcards', 'j1', { assignees: [{ userId: 'u-m2' }], assignedTo: 'u-m2' });
  await w.settle();
  await holds(w, 'the note stands, and so does the move', 'jobcards', 'j1', { notes: 'plate is worn', assignedTo: 'u-m2' });
  check('the mechanic was told nothing of a refusal, and owes nothing', !m1.told.length && !m1.waiting().length && !Object.keys(m1.refused()).length, J([m1.told, m1.waiting(), m1.refused()]));
  await w.close();
}]);

CASES.push(['7  a change undone before it was sent leaves the phone on the server\'s record', async () => {
  for (const [what, store, id, there, back, theirs] of [
    ['a card\'s priority', 'jobcards', 'j1', { priority: 'high' }, { priority: 'normal' }, { remark: 'spare ordered' }],
    ['a part\'s minimum', 'parts', 'p1', { minQty: 9 }, { minQty: 2 }, { rack: 'B2' }],
  ]) {
    const [w, sup, own] = await garage('u-sup', 'u-own');
    const from = await w.row(store, id);
    sup.online = own.online = false;
    await own.save(store, id, theirs);                 // made first, and sent last
    await w.run(5000);
    await sup.save(store, id, there);
    await w.run(5000);
    await sup.save(store, id, back);
    sup.online = true; sup.fire('online');
    await w.run(3000);
    check(what + ', changed and changed back with no signal, went and was nothing new', sup.sent.length === 1 && !sup.waiting().length && same(await w.row(store, id), from));
    own.online = true; own.fire('online');
    await w.settle();
    await holds(w, what + ': what the owner had written before that is there', store, id, Object.assign({}, back, theirs));
    await agreed(w, what, [sup, own], store, id);
    await w.close();
  }
}]);

CASES.push(['7a the same when the batch was turned away whole, and each record went on its own', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  sup.online = own.online = false;
  await own.save('buses', 'b1', { company: 'Second Travels' });
  await w.run(5000);
  await sup.save('buses', 'b1', { model: 'Test Coach 2' });
  await sup.save('buses', 'b1', { model: 'Test Coach' });
  await sup.save('drivers', 'c1', { busId: 'b2' });
  let first = true;
  sup.onSend = () => { if (!first) return null; first = false; return { status: 413, body: { error: 'too large' } }; };
  sup.online = true; sup.fire('online');
  await w.run(3000);
  check('they went one by one', sup.sent.length === 2 && sup.sent.every((s) => s.records.length === 1) && !sup.waiting().length, J(sup.sent.map((s) => s.took)));
  own.online = true; own.fire('online');
  await w.settle();
  await holds(w, 'the owner\'s company is there, and the driver\'s new bus', 'buses', 'b1', { company: 'Second Travels', model: 'Test Coach' });
  await agreed(w, 'the bus', [sup, own], 'buses', 'b1');
  await agreed(w, 'the driver', [sup, own], 'drivers', 'c1');
  await w.close();
}]);

CASES.push(['7b and what is saved while that one is out is not taken for a change of a copy nobody had', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  sup.online = own.online = false;
  await own.save('buses', 'b1', { odometer: 1500 });   // read first, and sent last
  await w.run(5000);
  await sup.save('buses', 'b1', { model: 'Test Coach 2' });
  await sup.save('buses', 'b1', { model: 'Test Coach' });
  sup.down = 3000;
  sup.online = true; sup.fire('online');
  await w.run(1000);
  await sup.save('buses', 'b1', { odometer: 1200 });
  const saved = (await sup.row('buses', 'b1')).updatedAt;
  sup.onSend = () => { sup.onSend = null; sup.online = false; throw new TypeError('Failed to fetch'); };
  await w.run(9000);
  sup.down = 100;
  check('the first was answered, and a reading waits under the stamp of its own save', sup.sent.length === 1 && !sup.online && sup.waiting().length === 1
    && (await sup.row('buses', 'b1')).updatedAt === saved, J([sup.sent.length, sup.online, sup.waiting(), saved, (await sup.row('buses', 'b1')).updatedAt]));
  own.online = true; own.fire('online');
  await w.run(3000);
  await w.settle();
  await holds(w, 'the higher reading, which the supervisor had not seen, stands', 'buses', 'b1', { odometer: 1500, model: 'Test Coach' });
  await agreed(w, 'both', [sup, own], 'buses', 'b1');
  await w.close();
}]);

/* A clock put back since the last pull, or a PC with a flat battery that started with a wrong one: until the next pull a
 * save is stamped with it. The stores that say what they changed are not judged by the stamp; the others are. */
const CLOCK_BACK = -3 * 3600e3;
CASES.push(['8  saved after the device\'s clock was put back, what nobody else has changed goes through', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  const part = FIXTURE[4][2], ids = ['w1', 'w2', 'w3', 'w4', 'w5'];
  for (const id of ids) await own.make('parts', id, part);
  await w.run(9000);
  sup.online = false;
  sup.skew = CLOCK_BACK;
  await w.run(1000);
  const as = async (id, change) => Object.assign(await sup.DB.get('parts', id), change);
  await sup.DB.put('parts', await as('w1', { minQty: 7 }));
  await sup.DB.patch('parts', 'w2', (p) => { p.minQty = 7; });
  await sup.DB.putMany([{ store: 'parts', obj: await as('w3', { minQty: 7 }) }]);
  await sup.DB.bulkPut('parts', [await as('w4', { minQty: 7 })]);
  await sup.DB.softDel('parts', 'w5');
  await sup.save('jobcards', 'j1', { priority: 'high' });
  sup.online = true; sup.fire('online');
  await w.settle();
  for (const [id, how] of [['w1', 'saved'], ['w2', 'changed where it lies'], ['w3', 'saved with others'], ['w4', 'imported']]) await holds(w, 'a part ' + how, 'parts', id, { minQty: 7 });
  await holds(w, 'one deleted', 'parts', 'w5', { _deleted: true });
  await holds(w, 'a job card', 'jobcards', 'j1', { priority: 'high' });
  for (const id of ids) await agreed(w, id, [sup, own], 'parts', id);
  await w.close();
}]);

for (const opened of [false, true]) CASES.push(['8' + (opened ? 'b and with the app closed and opened in between' : 'a nor is the next save refused when the first was taken and its answer lost'), async () => {
  let [w, sup, own] = await garage('u-sup', 'u-own');
  sup.skew = CLOCK_BACK;
  await saveLost(w, sup, 'parts', 'p1', { minQty: 7 });
  if (opened) sup = await sup.again();
  await sup.save('parts', 'p1', { minQty: 8 });
  await w.run(1000);
  await w.settle();
  await holds(w, 'the second minimum is there', 'parts', 'p1', { minQty: 8 });
  await agreed(w, 'then', [sup, own], 'parts', 'p1');
  await w.close();
}]);

CASES.push(['8c nor by the time an answer was on its way, which is not taken for the clock\'s', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  sup.down = 15000;
  sup.fire('online');
  await w.run(13000);                                  // the answer to a poll is nearly back
  await sup.save('parts', 'p1', { minQty: 7 });
  sup.down = 100; sup.loseAnswer = 1;
  for (let i = 0; i < 100 && !sup.sent.length; i++) await w.run(100);
  await w.run(200);
  await sup.save('parts', 'p1', { minQty: 8 });
  await w.settle();
  await holds(w, 'a part saved again two seconds after the first save', 'parts', 'p1', { minQty: 8 });
  await agreed(w, 'then', [sup, own], 'parts', 'p1');
  sup.down = 5000;
  sup.fire('online');
  await w.run(1000);
  sup.skew = 3 * 3600e3;                               // put on three hours while an answer is on its way
  await w.run(5000);
  const off = async (id) => { await sup.make('parts', id, FIXTURE[4][2]); return (await sup.row('parts', id)).updatedAt - w.t; };
  const on = await off('p2');
  check('a clock changed meanwhile is still told from a slow line', Math.abs(on) < 30000, on);
  sup.down = 100;
  sup.skew = -3 * 3600e3;
  await w.run(9000);
  const behind = await off('p3');
  check('and so is one put back, by the next poll', Math.abs(behind) < 30000, behind);
  await w.close();
}]);

/* A copy that comes down while a change of the record waits, saved before that change, is left for the push to meet; the
 * pull does not come that way twice. */
const NOTE = 'you are not on this job';
for (const [n, how] of [['', 'though that came down before the answer'], ['a', 'and with the app closed before the answer'], ['b', 'and from a store that will not read many at once']]) {
  CASES.push(['9' + (n || ' ') + ' a change the server refuses is on top of what somebody else had changed, ' + how, async () => {
    let [w, m1, sup] = await garage('u-m1', 'u-sup');
    await saveSent(w, sup, 'jobcards', 'j1', { assignees: [{ userId: 'u-m2' }], assignedTo: 'u-m2', priority: 'high' });
    const many = m1.DB.bulkRawGet;
    if (n === 'b') m1.DB.bulkRawGet = function (s, ...a) { return s === 'jobcards' ? Promise.reject(new Error('DataError')) : many.call(this, s, ...a); };
    m1.down = 3000;                                    // the round of asking under way brings the move, and the mechanic writes meanwhile
    m1.fire('online');
    await w.run(1000);
    await m1.save('jobcards', 'j1', { mechNote: 'heard a noise' });
    await w.run(2200);
    m1.DB.bulkRawGet = many;
    const row = await m1.row('jobcards', 'j1');
    check('the round came back, and the card waits as the mechanic left it', m1.waiting().length === 1 && !m1.told.length && row.priority === 'normal' && row.mechNote === 'heard a noise', J([m1.waiting(), m1.told, row]));
    if (n === 'a') m1 = await m1.again();
    m1.down = 100;
    await w.run(20000);
    check('it was refused, and the mechanic was told why', J(m1.told) === J([NOTE]) && Object.keys(m1.refused()).join() === 'jobcards|j1', J([m1.told, m1.refused()]));
    const now = await K.differs(m1, 'jobcards', 'j1');
    check('the phone has the move and the new priority, the note on top', J(now) === J(['mechNote: u-m1 has "heard a noise", the server undefined']), now.join('\n        '));
    await m1.Sync.discard('jobcards|j1');
    await w.settle();
    const after = await K.differs(m1, 'jobcards', 'j1');
    check('thrown away, one copy everywhere', !after.length && !m1.waiting().length && !Object.keys(m1.refused()).length && !m1.note('v2Refetch'), after.join(', '));
    await w.close();
  }]);
}

CASES.push(['9c the same on a store judged by its stamp, from a phone that reads five seconds behind', async () => {
  const [w, sup, own] = await garage('u-sup', 'u-own');
  sup.down = 5000;
  sup.fire('online');
  await w.run(6000);
  while (sup.Sync.status !== 'synced') await w.run(100);
  await w.act('u-own', 'parts', 'p1', { rack: 'B2' });
  sup.fire('online');
  await w.run(500);
  sup.skew = -5000;                                    // put back since the last pull, by less than the time since: it cannot tell
  await sup.save('parts', 'p1', { minQty: 7 });        // while the round that brings the owner's rack is on its way back
  await w.run(5000);
  check('the round came back, and the part waits as it was left here', (await sup.row('parts', 'p1')).minQty === 7 && sup.waiting().length === 1, J([await sup.row('parts', 'p1'), sup.waiting()]));
  sup.down = 100;
  await w.run(30000);
  check('the owner\'s save stands, the later by its stamp, and the supervisor was told', J(sup.told) === '["stale-unresolved"]', J([sup.told, sup.refused(), await w.data('parts', 'p1')]));
  const now = await K.differs(sup, 'parts', 'p1');
  check('and the phone shows the owner\'s', !now.length, now.join(', '));
  await sup.Sync.discard('parts|p1');
  await w.settle();
  check('thrown away, one copy everywhere', !(await K.differs(sup, 'parts', 'p1')).length && !(await K.differs(own, 'parts', 'p1')).length && !sup.waiting().length);
  await w.close();
}]);

CASES.push(['9d and a copy with nothing new in it is not asked for again', async () => {
  const [w, sup] = await garage('u-sup');
  sup.online = false;
  await sup.save('jobcards', 'j1', { priority: 'high' });
  await sup.save('parts', 'p1', { minQty: 7 });
  await w.run(3000);
  let noted = 'nothing was sent';
  sup.onSend = () => { sup.onSend = null; noted = sup.note('v2Refetch'); return null; };
  await sup.Sync.reset();                              // everything is downloaded again before they go, the copies they were made on too
  sup.online = true; sup.fire('online');
  await w.settle();
  check('the ones the changes were made on came down again, and were not put down to be read once more', noted === null, J(noted));
  await holds(w, 'the changes went', 'jobcards', 'j1', { priority: 'high' });
  await holds(w, 'both', 'parts', 'p1', { minQty: 7 });
  await w.close();
}]);

/* The rates, the lists, the insurers: one row, so its key does not say which of them was not saved (next/insurewords.js). */
CASES.push(['9e a refused setting says which one it was', async () => {
  const [w, m1] = await garage('u-m1');
  await w.seed('u-own', [['meta', 'garage', { key: 'garage', dieselRate: 90, insurers: [] }]]);
  await w.run(65000);
  await m1.save('meta', 'garage', { dieselRate: 91 });
  await w.settle();
  const one = m1.refused()['meta|garage'], said = m1.Sync.refused().find((r) => r.key === 'meta|garage');
  check('the refusal names the setting this device had changed, and no value of it', !!one && J(one.fields) === '["dieselRate"]' && !!said && J(said.fields) === '["dieselRate"]', J([one, said]));
  await m1.save('parts', 'p1', { rack: 'Z9' });
  await w.settle();
  const part = m1.Sync.refused().find((r) => r.key === 'parts|p1');
  check('of any other record its key says enough', !!part && part.fields === null, J(m1.Sync.refused()));
  await w.close();
}]);

/* A part is judged by its stamp. One the office had deleted was back in stock with the next thing a phone saved about it. */
const PART_GONE = 'this part was deleted, so the change to it was not saved';
CASES.push(['9f a part that was deleted stays so when a phone that has not heard of it changes it', async () => {
  for (const later of [false, true]) {
    const when = later ? 'changed after it was deleted: ' : 'changed before it was deleted: ';
    const [w, sup, own] = await garage('u-sup', 'u-own');
    sup.online = false;
    if (later) await saveSent(w, own, 'parts', 'p1', { _deleted: true });
    await w.run(2000);
    await sup.save('parts', 'p1', { rack: 'B2' });
    await w.run(2000);
    if (!later) await saveSent(w, own, 'parts', 'p1', { _deleted: true });
    sup.online = true; sup.fire('online');
    await w.settle();
    await holds(w, when + 'it stays deleted, on its old shelf', 'parts', 'p1', { _deleted: true, rack: 'A1' });
    check(when + 'its person was told why', J(sup.told) === J([PART_GONE]) && Object.keys(sup.refused()).join() === 'parts|p1', J([sup.told, sup.refused()]));
    await sup.Sync.discard('parts|p1');
    await w.settle();
    const now = await K.differs(sup, 'parts', 'p1');
    check(when + 'the change dropped, the phone has no such part either', !now.length && !sup.waiting().length && !Object.keys(sup.refused()).length, now.join(', '));
    await w.close();
  }
}]);

const PAPERS = [{ type: 'Insurance', number: 'P-1', expiry: 1 }, { type: 'Fitness', number: 'F-1', expiry: 1 }, { type: 'Permit', number: 'R-1', expiry: 1 }];
/* `docs` as a page writes it: the list this device holds, with one paper's day changed, or one paper more. */
const dayOf = async (d, number, expiry) => ({ docs: (await d.row('buses', 'b1')).docs.map((p) => (p.number === number ? Object.assign({}, p, { expiry }) : p)) });
const moreOf = async (d, paper) => ({ docs: (await d.row('buses', 'b1')).docs.concat([paper]) });
const days = (row) => (row.docs || []).reduce((o, p) => { o[p.number] = p.expiry; return o; }, {});
async function papered(...people) {
  const all = await garage(...people);
  await all[0].seed('u-own', [['buses', 'b1', Object.assign({}, FIXTURE[0][2], { docs: PAPERS })]]);
  await all[0].run(9000);
  return all;
}
CASES.push(['10 two people put two different papers of one bus right, one of them with no signal: both stand', async () => {
  const [w, sup, own] = await papered('u-sup', 'u-own');
  sup.online = false;
  await sup.save('buses', 'b1', await dayOf(sup, 'P-1', 5));
  await sup.save('buses', 'b1', await moreOf(sup, { type: 'PUC', number: 'U-1', expiry: 9 }));
  await saveSent(w, own, 'buses', 'b1', await dayOf(own, 'F-1', 2));
  sup.online = true; sup.fire('online');
  await w.settle();
  const there = days(await w.data('buses', 'b1'));
  check('the insurance day and the paper added with no signal are on the server', there['P-1'] === 5 && there['U-1'] === 9, J(there));
  check('and the fitness day put right at the desk meanwhile is still there', there['F-1'] === 2 && there['R-1'] === 1, J(there));
  const said = sup.sent[sup.sent.length - 1].records.filter((r) => r.store === 'buses')[0] || {};
  check('the push said which papers it changed', same(said.papers, [['Insurance', 'P-1'], ['PUC', 'U-1']]), J(said.papers));
  await agreed(w, 'both papers', [sup, own], 'buses', 'b1');
  await w.close();
}]);
CASES.push(['10b the same with the answer lost, and the desk changing the paper that had gone', async () => {
  const [w, sup, own] = await papered('u-sup', 'u-own');
  await saveLost(w, sup, 'buses', 'b1', await dayOf(sup, 'P-1', 5));
  check('the first went, and its answer did not come', days(await w.data('buses', 'b1'))['P-1'] === 5 && sup.waiting().length === 1);
  await saveSent(w, own, 'buses', 'b1', await dayOf(own, 'P-1', 6));        // on the copy with 5 in it: seen, and changed
  await saveSent(w, own, 'buses', 'b1', await dayOf(own, 'F-1', 2));
  await w.settle();                                                          // the phone has its line back and sends the same again
  const there = days(await w.data('buses', 'b1'));
  check('what the desk put after it stands, and so does the other paper', there['P-1'] === 6 && there['F-1'] === 2, J(there));
  await agreed(w, 'sent again', [sup, own], 'buses', 'b1');
  await w.close();
}]);
CASES.push(['10c an odometer typed on an old copy says nothing of the papers', async () => {
  const [w, sup, own] = await papered('u-sup', 'u-own');
  sup.online = false;
  await sup.save('buses', 'b1', { odometer: 1500 });
  await saveSent(w, own, 'buses', 'b1', await dayOf(own, 'F-1', 2));
  sup.online = true; sup.fire('online');
  await w.settle();
  await holds(w, 'the odometer is there', 'buses', 'b1', { odometer: 1500 });
  check('and the paper put right meanwhile', days(await w.data('buses', 'b1'))['F-1'] === 2);
  await agreed(w, 'odometer and paper', [sup, own], 'buses', 'b1');
  await w.close();
}]);
/* A crew member's papers. `long` is what one of them says in many words: over the size a snapshot keeps as it is, so the
 * phone knows the papers it started from by their prints alone. */
for (const [what, long] of [['', ''], [', when they are too long to be kept word for word', 'as told on the phone '.repeat(600)]]) {
  CASES.push(['10d two people put two different papers of one driver right, one of them with no signal: both stand' + what, async () => {
    const [w, sup, own] = await garage('u-sup', 'u-own');
    const of = async (d) => (await d.DB.get('drivers', 'c1')).docs;
    await w.seed('u-own', [['drivers', 'c1', Object.assign({}, FIXTURE[2][2], { docs: { license: { number: 'L-1', expiry: 1, notes: long }, police: { expiry: 1 }, medical: { expiry: 1 } } })]]);
    await w.run(9000);
    sup.online = false;
    await sup.save('drivers', 'c1', { docs: Object.assign({}, await of(sup), { license: { number: 'L-1', expiry: 5, notes: long } }) });
    await sup.save('drivers', 'c1', { docs: Object.assign({}, await of(sup), { aadhaar: { photo: '/uploads/a.jpg' } }) });
    await saveSent(w, own, 'drivers', 'c1', { docs: Object.assign({}, await of(own), { police: { expiry: 2, photo: '/uploads/v.jpg' } }) });
    sup.online = true; sup.fire('online');
    await w.settle();
    const there = (await w.data('drivers', 'c1')).docs;
    check('the licence day and the paper added with no signal are on the server' + what, there.license.expiry === 5 && !!there.aadhaar, J(there).slice(0, 200));
    check('and the verification put right at the desk meanwhile is still there' + what, same(there.police, { expiry: 2, photo: '/uploads/v.jpg' }) && there.medical.expiry === 1, J(there).slice(-200));
    const said = sup.sent[sup.sent.length - 1].records.filter((r) => r.store === 'drivers')[0] || {};
    check('the push said which papers it changed' + what, same((said.papers || []).slice().sort(), [['aadhaar', null], ['license', null]]), J(said.papers));
    await agreed(w, 'both papers of the driver' + what, [sup, own], 'drivers', 'c1');
    await w.close();
  }]);
}

K.run(CASES);
