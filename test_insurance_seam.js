/* Two and three people on one bus's insurance at once, each on a phone of their own, and one of them without signal.
 * Run: node test_insurance_seam.js     (no browser; exits non-zero on any failure)
 *
 * THE SEAM. One save of the tracker is up to four records: the bus with its Insurance paper, the policy, the garage's row
 * (which insurer it is with) and, when a last day is put right, the policy it was before. Three kinds of login make it,
 * and the office does so on copies the server cut down. v2/insure.js writes them, v2/db.js keeps what each was made
 * on, v2/sync.js sends them and says what they changed, sync_server.py puts them together with what others wrote
 * meanwhile, and the pull brings that to everybody. Each half has suites of its own; what is held here is that nothing
 * anybody typed is lost between them without a word (insurance-tracker-contract.md 5.2 and 5.3, v2-contract.md 4.7).
 *
 * All of it on v2_seam_kit.js: real pages, the real server, real uploads. Every case but the first uses buses of its own.
 * What each was before 23 Dec 2026 is in its text; all of them are red on the tree of that morning.
 *
 * Env: INSSEAM_PORT (scripts/run-tests.py gives it one), INSSEAM_SERVER and INSSEAM_CLIENT (another tree's server or
 * pages: how a break is shown to go red), INSSEAM_ONLY (a pattern of case names). */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const vm = require('vm');
const kit = require('./v2_seam_kit.js');
const { sleep, clone } = kit;

const K = kit({ prefix: 'INSSEAM', people: ['u-owner', 'u-sup'], env: { RL_SYNC_PER_MIN: '100000', RL_LOGIN_PER_MIN: '1000' } });
const { check } = K;

const DAY = 86400000, two = (n) => String(n).padStart(2, '0');
const asDay = (v) => { const t = new Date(v); return t.getFullYear() + '-' + two(t.getMonth() + 1) + '-' + two(t.getDate()); };
const day = (n) => asDay(Date.now() + n * DAY);
const ms = (d) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))).getTime();
const NOW_ON = day(30), LATER = day(31), LAST = day(-400);       // the policy in force, its last day put right, one of last year

const paper = (number, expiry) => Object.assign({ type: 'Insurance', expiry: ms(expiry) }, number ? { number } : {});
let nth = 0;
const bus = (id, docs, more) => ({ store: 'buses', id, at: Date.now() - 3600000, data: Object.assign({ regNo: 'XX00 IN ' + String(++nth).padStart(4, '0'), model: 'Test Coach', odometer: 118000, odometerAt: Date.now() - DAY, docs, photos: [] }, more) });
const policy = (id, number, expiry, more) => ({ store: 'policies', id: 'po-' + id + '-' + expiry, at: Date.now() - 3600000, data: Object.assign({ kind: 'policy', busId: id, number,
  start: day(-330), expiry, premium: 40000, idv: 900000, cover: 'comp', pdf: [], how: 'add', renews: null, correctedFrom: null }, more) });
const pdf = (text) => 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n' + text + '\n%%EOF').toString('base64');
const notPdf = (text) => 'data:application/pdf;base64,' + Buffer.from('<html>' + text + '</html>').toString('base64');
const inHand = (data) => ({ data, url: '', type: 'pdf', state: 'local' });        // a document chosen on a phone, not sent yet

const D = {}, everyone = () => [D.owner, D.sup, D.office];
const Insure = (d) => vm.runInContext('Insure', d.page.ctx), Claim = (d) => vm.runInContext('ClaimRules', d.page.ctx);
const allSync = async (n) => { for (let i = 0; i < (n || 2); i++) for (const d of everyone()) await d.sync(); };
const row = async (store, id) => (await K.row(store, id) || {}).data;
const term = (id, expiry) => row('policies', 'po-' + id + '-' + (expiry || NOW_ON));
/* The Insurance papers of a bus as the server holds them: "number last-day", the ones taken off marked. */
const papers = async (id) => ((await row('buses', id)).docs || []).filter((p) => p.type === 'Insurance').map((p) => (p.number || '-') + ' ' + asDay(p.expiry) + (p.removedAt ? ' (off)' : ''));
/* What a person reads of a bus on their own phone. */
async function reads(d, id) {
  const st = Insure(d).stateOf(await d.row('buses', id), (await d.DB.all('policies')).filter((p) => p.busId === id), Date.now(), await d.row('meta', 'garage'), null);
  return { number: st.paper && st.paper.number, till: st.paper && asDay(st.paper.expiry), premium: st.record && st.record.premium, docs: ((st.record || {}).pdf || []).length, doc: st.docState, refused: !!st.docRefused };
}
async function allRead(label, id, want) {
  const got = [];
  for (const d of everyone()) got.push(await reads(d, id));
  check(label, got.every((g) => Object.keys(want).every((k) => g[k] === want[k])), 'wanted ' + JSON.stringify(want) + ', read ' + JSON.stringify(got));
}
/* What the form hands over: what is in force on the bus as this phone has it, and what the person changed of it. */
async function typed(d, id, change) {
  const r = (await d.DB.all('policies')).find((p) => p.busId === id && p.kind === 'policy' && !p._deleted) || {}, now = await reads(d, id);
  return Object.assign({ insurer: '', newInsurer: '', number: now.number || '', start: r.start || day(-330), expiry: now.till || NOW_ON,
    premium: r.premium == null ? '' : String(r.premium), idv: r.idv == null ? '' : String(r.idv), cover: r.cover || 'comp', doc: null }, change);
}
async function correct(d, id, change) {
  await sleep(20);                                                                // two people never save in the same millisecond
  const r = await Insure(d).save({ mode: 'correct', busId: id, vals: await typed(d, id, change) });
  if (!r.ok) throw new Error('not saved: ' + JSON.stringify(r));
}
/* An upload that takes `t` ms before it leaves this phone. */
function slowly(d, t) { const go = d.fetch; d.fetch = async (page, url, req) => { if (/\/upload$/.test(url)) await sleep(t); return go(page, url, req); }; return () => { d.fetch = go; }; }
/* The phone's own ticks, as the app runs them, until `done` or a few seconds are over. */
async function ticks(d, done) { for (let i = 0; i < 120; i++) { await d.Sync.tick(); await d.quiet(); if (await done()) return true; await sleep(50); } return false; }

const garage = { store: 'meta', id: 'garage', data: { key: 'garage', id: undefined, biz: 'Test Travels', labourRate: 250,
  insurers: [{ id: 'i-a', name: 'Alpha', email: 'claims@alpha.example', cc: [], hours: 48 }, { id: 'i-b', name: 'Beta', email: '', cc: [], hours: 24 }], policyInsurer: { 'IN-4': 'i-a' } } };

K.run([
  ['0. three people sign in: the owner, a supervisor, the office', async () => {
    await K.seed([garage, bus('b1', [paper('IN-1', NOW_ON)]), policy('b1', 'IN-1', NOW_ON), bus('b2', [paper('IN-2', NOW_ON)]),
      bus('b3', [paper('IN-3', NOW_ON)]), policy('b3', 'IN-3', NOW_ON), bus('b4', [paper('IN-4', NOW_ON)]), policy('b4', 'IN-4', NOW_ON),
      bus('b5', [paper('IN-5', NOW_ON)]), bus('b6', [paper('', LAST), paper('', NOW_ON)]), bus('b7', [paper('', LAST), paper('', NOW_ON)]),
      bus('b8', [paper('IN-8', NOW_ON)]), policy('b8', 'IN-8', NOW_ON), bus('b9', [paper('IN-9', NOW_ON)], { crewPhone: '9000000099' }), policy('b9', 'IN-9', NOW_ON),
      bus('c1', [paper('IN-C1', NOW_ON)]), policy('c1', 'IN-C1', NOW_ON), bus('c2', [paper('IN-C2', NOW_ON)]), policy('c2', 'IN-C2', NOW_ON),
      bus('c3', [paper('IN-C3', NOW_ON)]), policy('c3', 'IN-C3', NOW_ON),
      ...['d1', 'd2', 'd3', 'd4'].flatMap((id) => [bus(id, [paper('IN-' + id, NOW_ON)]), policy(id, 'IN-' + id, NOW_ON)]),
      { store: 'incidents', id: 'inc-1', at: Date.now() - 3600000, data: { type: 'accident', busId: 'b5', at: Date.now() - 7200000, note: 'hit a gate', photos: [] } }]);
    const office = await K.makeUser('Test Office', 'office');
    for (const [k, uid] of [['owner', 'u-owner'], ['sup', 'u-sup'], ['office', office]]) { D[k] = K.device(k); await D[k].open(); await D[k].signIn(uid); }
    await allRead('each of them reads the policy', 'b1', { number: 'IN-1', till: NOW_ON, premium: 40000 });
  }],

  /* The policy was judged whole, and the server's own stamps on it read as a correction, so that the OLDER save won: the
   * premium came in with the number and the document of the morning, which were gone. */
  ['1. a premium typed with no signal, and meanwhile the number put right at the desk and the policy\'s document put on', async () => {
    D.sup.offline();
    await correct(D.sup, 'b1', { premium: '43000' });
    await correct(D.owner, 'b1', { number: 'IN-1A' });
    await D.owner.sync(); await D.office.sync();
    const url = await D.office.Sync.uploadPhoto(pdf('the policy of b1'));
    await Insure(D.office).attachDoc('b1', { url, type: 'pdf', state: 'sent' });
    await D.office.sync();
    D.sup.online(); await allSync();
    const t = await term('b1');
    check('the premium, the number and the document are all three there', t.premium === 43000 && t.number === 'IN-1A' && JSON.stringify(t.pdf) === JSON.stringify([url]), t);
    await allRead('and everybody reads them', 'b1', { number: 'IN-1A', premium: 43000, docs: 1 });
    await K.everywhere('the policy', everyone(), 'policies', 'po-b1-' + NOW_ON);
  }],

  /* A save writes the paper on the bus too, and wrote it anew where nothing of it had been typed: it counted as changed. */
  ['1b. a premium typed with no signal, and meanwhile the policy renewed under the same number', async () => {
    D.sup.offline();
    await correct(D.sup, 'c3', { premium: '44000' });
    await sleep(20);
    const r = await Insure(D.owner).save({ mode: 'renew', busId: 'c3', vals: { insurer: '', newInsurer: '', number: 'IN-C3', start: LATER, expiry: day(395), premium: '62000', idv: '900000', cover: 'comp', doc: null } });
    if (!r.ok) throw new Error('not saved: ' + JSON.stringify(r));
    await D.owner.sync(); await D.office.sync();
    D.sup.online(); await allSync();
    check('the bus stays renewed', JSON.stringify(await papers('c3')) === JSON.stringify(['IN-C3 ' + day(395)]), await papers('c3'));
    check('and the premium is on the policy it was typed for', (await term('c3')).premium === 44000 && (await term('c3', day(395))).premium === 62000, await term('c3'));
    await allRead('and everybody reads it', 'c3', { number: 'IN-C3', till: day(395), premium: 62000 });
    await K.everywhere('the bus', [D.owner, D.sup], 'buses', 'c3');
  }],

  /* A record made on this phone names every field it has, and the empty ones of one made for the document alone took the
   * typed ones off. */
  ['2. a document put on in the yard, on a policy the desk typed in meanwhile', async () => {
    D.office.offline();
    await correct(D.sup, 'b2', { premium: '52000', idv: '1100000' });
    await D.sup.sync();
    await sleep(20);
    await Insure(D.office).attachDoc('b2', inHand(pdf('the policy of b2')));
    D.office.online(); await ticks(D.office, async () => ((await term('b2')).pdf || []).length === 1); await allSync();
    const t = await term('b2');
    check('what was typed is there, and the document', t.premium === 52000 && t.idv === 1100000 && t.pdf.length === 1 && /\/uploads\/[0-9a-f]{32}\.pdf$/.test(t.pdf[0]), t);
    await allRead('and everybody reads them', 'b2', { premium: 52000, docs: 1 });
  }],

  /* A policy waits one turn of the sync (4 s) for its document and then goes without it: and said that it had none. */
  ['3. a better scan put in the place of the first one, on a slow line: there is always one to open', async () => {
    const first = await D.sup.Sync.uploadPhoto(pdf('the first scan of b3'));
    await Insure(D.sup).attachDoc('b3', { url: first, type: 'pdf', state: 'sent' }); await allSync();
    const line = slowly(D.office, 4600), held = [];
    await Insure(D.office).attachDoc('b3', inHand(pdf('a better scan of b3')));
    const look = async () => { const p = ((await term('b3')).pdf || [])[0]; if (held[held.length - 1] !== p) held.push(p); return p && p !== first; };
    const watch = setInterval(() => { look().catch(() => {}); }, 60);
    const came = await ticks(D.office, look);
    clearInterval(watch); line(); await allSync();
    check('the first one until the new one is there, and never none between', came && held.length === 2 && held[0] === first && !!held[1], held);
    await allRead('and everybody has the new one', 'b3', { docs: 1, premium: 40000 });
    K.quietly('after all this', everyone());
  }],
  /* A file the server does not take, sent in the place of a good one: the first was gone for everybody, and its author was
   * not told. */
  ['3b. and when the server does not take the new file', async () => {
    const good = (await term('b3')).pdf[0];
    await Insure(D.office).attachDoc('b3', inHand(notPdf('a page saved as .pdf')));
    const told = await ticks(D.office, async () => (await reads(D.office, 'b3')).refused);
    await allSync();
    check('the one before stays for everybody', JSON.stringify((await term('b3')).pdf) === JSON.stringify([good]), await term('b3'));
    check('its author reads that the new one was not sent, and still has the one before to open', told && (await reads(D.office, 'b3')).doc === 'sent' && !(await reads(D.owner, 'b3')).refused, await reads(D.office, 'b3'));
    const url = await D.sup.Sync.uploadPhoto(pdf('the third scan of b3'));
    await Insure(D.sup).attachDoc('b3', { url, type: 'pdf', state: 'sent' }); await allSync();
    check('a colleague\'s new document ends that', !(await reads(D.office, 'b3')).refused && JSON.stringify((await D.office.row('policies', 'po-b3-' + NOW_ON)).pdf) === JSON.stringify([url]), await reads(D.office, 'b3'));
  }],

  /* The garage's row was judged whole: the owner's day rate, or the insurer's address and the link typed meanwhile, whichever
   * was sent first. */
  ['4. the owner\'s settings with no signal, an insurer\'s address and a policy\'s insurer meanwhile', async () => {
    D.owner.offline();
    await D.owner.DB.patch('meta', 'garage', (g) => { g.labourRate = 750; });
    await sleep(20);
    await D.sup.DB.patch('meta', 'garage', (g) => { g.insurers = g.insurers.map((i) => (i.id === 'i-b' ? Object.assign({}, i, { email: 'claims@beta.example' }) : i)); });
    await correct(D.sup, 'b8', { insurer: 'i-b' }); await D.sup.sync();
    await D.office.sync();
    await sleep(20);
    await Insure(D.office).linkInsurer('IN-4', 'i-b'); await D.office.sync();
    D.owner.online(); await allSync();
    const g = await row('meta', 'garage');
    check('the setting, the address and both links are there', g.labourRate === 750 && g.insurers[1].email === 'claims@beta.example' && g.policyInsurer['IN-8'] === 'i-b' && g.policyInsurer['IN-4'] === 'i-b', g);
    await K.everywhere('the garage\'s settings', [D.owner, D.sup], 'meta', 'garage');
  }],

  /* A claim was judged whole: the estimate of 1,20,000 went back to the 95,000 of the copy the survey was written on. */
  ['5. a claim: the estimate put right and the claim number written at the desk, the surveyor written down with no signal', async () => {
    await Claim(D.owner).saveTold('inc-1', { at: Date.now() - 3600000, how: 'phone', ref: 'R1' });
    await Claim(D.owner).saveStep('inc-1', 'estimate', { amount: '95000', date: day(-1) }); await allSync();
    D.sup.offline();
    await sleep(20); await Claim(D.owner).saveStep('inc-1', 'estimate', { amount: '120000', date: day(0) });
    await Claim(D.owner).saveClaimNo('inc-1', 'CL-9'); await D.owner.sync();
    await sleep(20); await Claim(D.sup).saveStep('inc-1', 'survey', { name: 'Mr Sharma', date: day(-1), phone: '' });
    D.sup.online(); await allSync();
    const c = await row('claims', 'cl-inc-1');
    check('all three are there', (c.survey || {}).name === 'Mr Sharma' && (c.estimate || {}).amount === 120000 && c.claimNo === 'CL-9', c);
    await K.everywhere('the claim', [D.owner, D.sup], 'claims', 'cl-inc-1');
  }],

  /* Last year's paper has no number either, and it was the one that took the number typed for this year's. */
  ['6. two papers with no number on one bus: the number typed goes to the one in force', async () => {
    await correct(D.owner, 'b6', { number: 'REAL-6', premium: '20000' }); await D.owner.sync();
    await correct(D.office, 'b7', { number: 'REAL-7', premium: '21000' }); await allSync();
    check('typed by the owner', JSON.stringify((await papers('b6')).filter((p) => !/off/.test(p)).sort()) === JSON.stringify(['- ' + LAST, 'REAL-6 ' + NOW_ON].sort()), await papers('b6'));
    check('typed by the office, whose copy is cut', JSON.stringify((await papers('b7')).filter((p) => !/off/.test(p)).sort()) === JSON.stringify(['- ' + LAST, 'REAL-7 ' + NOW_ON].sort()), await papers('b7'));
    await allRead('and everybody reads it', 'b6', { number: 'REAL-6', till: NOW_ON, premium: 20000 });
    await allRead('and everybody reads it', 'b7', { number: 'REAL-7', till: NOW_ON, premium: 21000 });
    K.quietly('after all this', everyone());
  }],

  /* The server says on every copy it sends the office what the papers were (_insuranceSeen), and a save that only repeats
   * that changes nothing. A copy from before it said so sent the old last day as if it had been typed. */
  ['7. the office renews on a copy from before the tracker, after a supervisor put the old policy\'s last day right', async () => {
    await D.office.close();
    Object.keys(D.office.disk.dbs).forEach((n) => ['buses', 'meta'].forEach((s) => {
      const t = D.office.disk.dbs[n].stores[s];
      if (t) t.rows.forEach((r) => { delete r._insuranceSeen; });
    }));
    await D.office.open(); D.office.offline();
    check('the office\'s copy does not say it', !('_insuranceSeen' in await D.office.row('buses', 'b9')) && (await D.office.row('buses', 'b9'))._redacted === true, await D.office.row('buses', 'b9'));
    await correct(D.sup, 'b9', { expiry: LATER }); await D.sup.sync();
    await sleep(20);
    const r = await Insure(D.office).save({ mode: 'renew', busId: 'b9', vals: { insurer: '', newInsurer: '', number: 'NEW-9', start: LATER, expiry: day(395), premium: '61000', idv: '900000', cover: 'comp', doc: null } });
    if (!r.ok) throw new Error('not saved: ' + JSON.stringify(r));
    D.office.online(); await allSync();
    const p = await papers('b9');
    check('the last day put right stands, and the renewal is there', p.indexOf('IN-9 ' + LATER) >= 0 && p.indexOf('NEW-9 ' + day(395)) >= 0 && !p.some((x) => x === 'IN-9 ' + NOW_ON), p);
    await allRead('and everybody reads it', 'b9', { number: 'NEW-9', till: day(395), premium: 61000 });
  }],

  /* A pull goes past what its build has no store for, and never comes that way again. */
  ['8. a phone that was still on the version before when the policies were typed in has them after the update', async () => {
    const d = D.owner, had = [...(await d.DB.all('policies'))].length;
    await d.close();
    d.disk.ls.v2Stores = JSON.stringify(JSON.parse(d.disk.ls.v2Stores || '[]').filter((s) => s !== 'policies' && s !== 'claimnotes'));
    Object.keys(d.disk.dbs).forEach((n) => { const t = d.disk.dbs[n].stores.policies; if (t) t.rows.clear(); });
    await d.open();
    check('none are on it as it opens', !(await d.DB.all('policies')).length);
    await ticks(d, async () => (await d.DB.all('policies')).length >= had);
    check('and then all of them', had > 8 && (await d.DB.all('policies')).length === had, had + ' before, ' + (await d.DB.all('policies')).length + ' now');
    await K.everywhere('a policy typed meanwhile', everyone(), 'policies', 'po-b9-' + day(395));
    delete d.disk.ls.v2Stores;                                                    // and one from before there was a list
    await d.close();
    Object.keys(d.disk.dbs).forEach((n) => { const t = d.disk.dbs[n].stores.policies; if (t) t.rows.clear(); });
    await d.open(); await ticks(d, async () => (await d.DB.all('policies')).length >= had);
    check('the same on a phone that keeps no list of them yet', (await d.DB.all('policies')).length === had && JSON.parse(d.disk.ls.v2Stores || '[]').indexOf('policies') >= 0, (await d.DB.all('policies')).length);
  }],

  /* Putting a last day right makes a new record and retires the old one (4.1.3). What somebody else sent of the old one
   * brought it back: two policies for one term, each with half of what was typed. */
  ['9. a policy\'s last day is put right while somebody without signal changes the one from before it', async () => {
    D.sup.offline();
    await correct(D.sup, 'c1', { premium: '47000' });
    await correct(D.owner, 'c1', { expiry: LATER }); await D.owner.sync();
    D.sup.online(); await allSync();
    const live = (await K.rows('policies')).filter((p) => p.busId === 'c1' && !p._deleted).map((p) => p.id);
    check('one policy, the one with the day put right', JSON.stringify(live) === JSON.stringify(['po-c1-' + LATER]), live);
    check('and who typed the premium is told that it did not go', D.sup.owes().aside.some((a) => a[0] === 'policies|po-c1-' + NOW_ON) || D.sup.told.length > 0, D.sup.owes());
    await allRead('everybody reads the same', 'c1', { till: LATER });
    // The day was right after all: put back by the same way, and the one that was retired is the policy again.
    await correct(D.owner, 'c1', { expiry: NOW_ON }); await D.owner.sync(); await D.office.sync();
    const again = (await K.rows('policies')).filter((p) => p.busId === 'c1' && !p._deleted).map((p) => p.id);
    check('the day put back again: one policy, with its first day', JSON.stringify(again) === JSON.stringify(['po-c1-' + NOW_ON]), again);
  }],
  /* The form of the one who corrects may be open on a copy without the premium typed a minute before. */
  ['9b. a premium typed just before the last day is put right goes along with it', async () => {
    D.owner.offline();
    await correct(D.office, 'c2', { premium: '48000' }); await D.office.sync();
    await sleep(20);
    const was = await typed(D.owner, 'c2', { expiry: LATER, premium: '' });         // her copy had no premium to show
    const r = await Insure(D.owner).save({ mode: 'correct', busId: 'c2', vals: was });
    if (!r.ok) throw new Error('not saved: ' + JSON.stringify(r));
    D.owner.online(); await D.owner.sync(); await D.office.sync();
    const t = await term('c2', LATER);
    check('the policy with the new day has it', t && t.premium === 48000 && !t._deleted && (await term('c2'))._deleted === true, t);
  }],
  /* The office's save of a policy is two records, the bus and the policy, and with a document the policy goes in a push of its
   * own. Somebody had moved the same paper first: the bus was refused, and the policy of the other day stayed, on no bus. */
  ['9c. the office puts a last day right with no signal, or renews, after somebody at the desk has done it with another day', async () => {
    const OTHER = day(32), NEXT = day(395), again = day(396);
    const renew = (d, id, number, expiry) => Insure(d).save({ mode: 'renew', busId: id, vals: { insurer: '', newInsurer: '', number, start: LATER, expiry, premium: '61000', idv: '900000', cover: 'comp', doc: null } });
    D.office.offline();
    await correct(D.sup, 'd1', { expiry: LATER }); await correct(D.sup, 'd2', { expiry: LATER }); await renew(D.sup, 'd3', 'IN-d3', NEXT);
    await correct(D.sup, 'd4', { expiry: LATER }); await D.sup.sync();
    await sleep(20);
    await correct(D.office, 'd1', { expiry: OTHER });
    await correct(D.office, 'd2', { expiry: OTHER, number: 'IN-d2 B', doc: inHand(pdf('the policy of d2')) });
    await renew(D.office, 'd3', 'IN-d3', again);
    await renew(D.office, 'd4', 'NEW-d4', NEXT);                                    // a renewal under a number of its own is no other day of that paper
    D.office.online();
    await ticks(D.office, async () => !D.office.Sync.info().pending); await allSync();
    const live = async (id) => (await K.rows('policies')).filter((p) => p.busId === id && !p._deleted).map((p) => p.id.slice(-10)).sort();
    check('put right twice: the first one stands, on the bus and as its one policy', JSON.stringify([await papers('d1'), await live('d1')]) === JSON.stringify([['IN-d1 ' + LATER], [LATER]]), [await papers('d1'), await live('d1')]);
    check('the same with a new number and a document, which come after the bus', JSON.stringify([await papers('d2'), await live('d2')]) === JSON.stringify([['IN-d2 ' + LATER], [LATER]]), [await papers('d2'), await live('d2')]);
    check('renewed twice under one number: the first renewal, and the policy before it', JSON.stringify([await papers('d3'), await live('d3')]) === JSON.stringify([['IN-d3 ' + NEXT], [NOW_ON, NEXT].sort()]), [await papers('d3'), await live('d3')]);
    check('a renewal under its own number is taken', JSON.stringify([(await papers('d4')).sort(), await live('d4')]) === JSON.stringify([['IN-d4 ' + LATER, 'NEW-d4 ' + NEXT].sort(), [LATER, NEXT].sort()]), [await papers('d4'), await live('d4')]);
    const told = D.office.Sync.refused(), wanted = [['d1', OTHER], ['d2', OTHER], ['d3', again]].flatMap(([id, d]) => ['buses|' + id, 'policies|po-' + id + '-' + d]);
    check('and the office is told of the three, the bus and its policy, as of any change that somebody else had made first (next/insurewords.js makes one line of the two)',
      JSON.stringify(told.map((r) => r.key).sort()) === JSON.stringify(wanted.sort()) && told.every((r) => r.reason === 'stale-unresolved'), told);
    for (const r of told) await D.office.Sync.discard(r.key);
    await allSync();
    await allRead('let go of: everybody reads the first', 'd1', { till: LATER });
    await allRead('and of the renewal', 'd3', { till: NEXT, premium: 61000 });
    check('nothing of theirs is left on that phone', !(await D.office.DB.all('policies')).some((p) => !p._deleted && [OTHER, again].indexOf(p.id.slice(-10)) >= 0), (await D.office.DB.all('policies')).map((p) => p.id));
  }],
]);
