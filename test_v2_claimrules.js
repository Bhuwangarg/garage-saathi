/* Tests for v2/claimrules.js: the rules of an insurance claim and its writes, as a data module. Saathi Next loads it
 * beside v2's other data modules and has none of v2/ui, so it is loaded here the same way: the data modules of
 * next/index.html, this one, and NO `document` at all. A rule that reached for the page would throw.
 * Run: node test_v2_claimrules.js
 *
 * At the repo ROOT, because scripts/run-tests.py discovers test_*.js there and does not recurse.
 *
 * Spec: docs/v2/plan/insurance-claim-mail-contract.md, insurance-tracker-contract.md (4.2, 4.3, 6.3),
 * insurance-tracker-owner-answers.md (6).
 *
 * WHAT IS HELD WHERE. The rules' finer points, each with its mutant, are in test_v2_claims.js and
 * test_v2_claim_since.js, which run them through v2's sheets. This suite holds what those cannot: that every export
 * works with nothing drawn and nobody to draw it, that a refusal is a code and not a sentence, what each write puts
 * on the device, and that no drawing creeps back in. The last check fails if an export is called by nothing here.
 */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const SRC = read('v2', 'claimrules.js');
const DATA = ['db.js', 'sync.js', 'pullapply.js', 'night.js', 'fmt.js', 'odo.js', 'cost.js', 'outside.js', 'seats.js', 'crewrv.js',
              'caps.js', 'history.js', 'cache.js'];

let fails = 0;
const QUEUE = [];
const check = (name, fn) => QUEUE.push([name, fn]);
// Only a failed assertion counts as caught: a mutant that dies of a stray error has not been caught by its check.
function mutant(name, find, repl, fn) {
  QUEUE.push([name + ' -- MUTANT must fail', async () => {
    const n = SRC.split(find).length - 1;
    assert.strictEqual(n, 1, 'ANCHOR MOVED: the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
    let failed = false;
    try { await fn(SRC.replace(find, () => repl)); } catch (e) { failed = e instanceof assert.AssertionError; }
    assert(failed, 'the check does not go red with the source broken: ' + find + '  ->  ' + repl);
  }]);
}
// Objects made inside the vm context have that context's prototypes, so they are compared as JSON.
const same = (a, b, msg) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

const NOW = new Date(2026, 11, 14, 10, 0, 0).getTime();   // 14 Dec 2026, 10:00 in Asia/Kolkata
const H = 3600000, DAY = 24 * H;
const at = (day, h) => new Date(2026, 11, day, h || 0).getTime();

/* ---------- the module, with the rest of the data layer and no page ---------- */
const CALLED = new Set();
let KEYS = [];
function load(o) {
  o = o || {};
  const ls = { getItem: () => null, setItem() {}, removeItem() {} };
  const sb = { console: { log() {}, info() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, URL,
               location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost', href: 'http://localhost/next/' },
               localStorage: ls, sessionStorage: ls, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {},
               fetch: () => Promise.reject(new Error('no network in this test')), W: { register() {} } };
  sb.window = sb; sb.self = sb;
  const ctx = vm.createContext(sb);
  for (const f of DATA) vm.runInContext(read('v2', f), ctx, { filename: f });
  // o.trap: every neighbour it could reach for throws while it loads, so a read at load is an error here.
  if (o.trap) for (const k of ['DB', 'Sync', 'Caps', 'Cost', 'S']) Object.defineProperty(sb, k, { configurable: true, get() { throw new Error('read ' + k + ' at load'); } });
  vm.runInContext(o.src || SRC, ctx, { filename: 'claimrules.js' });
  if (o.trap) return sb;
  assert.strictEqual(typeof sb.document, 'undefined');
  const h = { puts: [], kicks: 0, marks: [], queue: [], stores: {} };
  for (const s of Object.keys(o.rows || {})) h.stores[s] = new Map(o.rows[s].map((r) => [r.key || r.id, clone(r)]));
  sb.S = { user: { id: 'u1', name: 'Asha', role: o.role || 'owner' }, cache: {} };
  sb.DB = {
    get: (s, id) => Promise.resolve(h.stores[s] && h.stores[s].has(id) ? clone(h.stores[s].get(id)) : null),
    all: (s) => (o.unread === s ? Promise.reject(new Error('cannot read')) : Promise.resolve(h.stores[s] ? [...h.stores[s].values()].map(clone) : [])),
    put: (s, r) => {
      if (h.failPut) return Promise.reject(new Error('the disk is full'));
      h.puts.push({ store: s, obj: clone(r) });
      (h.stores[s] = h.stores[s] || new Map()).set(r.key || r.id, clone(r));
      return Promise.resolve(r);
    }
  };
  sb.Sync = { info: () => ({ status: o.offline ? 'offline' : 'synced', lastSyncAt: o.synced || null }), now: () => NOW, kick: () => { h.kicks++; },
              ownPhoto: (s, r, f, v) => v === 'data:mine', markTaken: (r, f, v) => h.marks.push([r.id, f, v]),
              queuePhoto: (s, id, f, v) => h.queue.push([s, id, f, v]) };
  KEYS = Object.keys(sb.ClaimRules);
  // Every export a check reaches for is written down, for the last one.
  h.C = new Proxy(sb.ClaimRules, { get(t, k) { CALLED.add(k); return t[k]; } });
  h.last = () => h.puts[h.puts.length - 1].obj;
  return h;
}

/* ---------- fixtures: made up, no real policy, person or insurer ---------- */
const INS = { id: 'ins-a', name: 'New India', email: 'claims@newindia.example', hours: 24 };
const GARAGE = { key: 'garage', insurers: [INS, { id: 'ins-b', name: 'Other', email: '' }], policyInsurer: { 'AB12/34': 'ins-a', 'ZZ9': 'gone' } };
const PAPER = { type: 'Insurance', number: 'AB 12/34', expiry: at(31), photo: '/uploads/paper.jpg' };
const BUS = { id: 'b1', regNo: 'MP09 AB 1234',
              docs: [{ type: 'insurance', number: 'OLD', expiry: at(1) }, PAPER, { type: 'Insurance', number: 'NEW', expiry: at(40), removedAt: 5 }] };
const INC = { id: 'i1', type: 'accident', busId: 'b1', driverId: 'd1', at: at(13, 10), note: ' hit a pole ', photo: 'p1', photos: ['p1', 'p2'] };
const DRIVER = { id: 'd1', name: 'Ramesh', docs: { license: { photo: 'f', photoBack: 'k' } } };
const USERS = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Vikram' }];
const SENT = { id: 'cl-i1', incidentId: 'i1', driverId: 'd1', busId: 'b1', sentAt: at(2, 9), sentBy: 'u2' };
const rows = (o) => Object.assign({ incidents: [INC], claims: [], buses: [BUS], drivers: [DRIVER], users: USERS, meta: [GARAGE], claimnotes: [] }, o || {});
const reader = (r) => (s) => r[s] || [];
const ctxOf = (o) => Object.assign({ inc: INC, claim: null, bus: BUS, garage: GARAGE, vals: {}, uploading: 0, now: NOW, canSend: true, offline: false,
                                     sending: false, preview: { digest: 'd', mailSet: true, stoppers: [] }, pstate: 'ok', stale: false }, o || {});

/* ====================================================================== *
 * 1. loading
 * ====================================================================== */
check('1.1 it loads with no page and reads no neighbour as it does: definitions, and one name', () => {
  const sb = load({ trap: true });
  assert.strictEqual(typeof sb.ClaimRules.stateOf, 'function');
  assert.strictEqual(sb.Claim, undefined);
});
check('1.2 with no data layer at all it still answers: nobody signed in, nothing read, a write refused', async () => {
  const sb = {};
  sb.window = sb;
  vm.runInContext(SRC, vm.createContext(sb));
  const C = sb.ClaimRules;
  same([C.me(), C.can('sendClaim'), C.offline()], [null, false, false]);
  same([await C.get('claims', 'x'), await C.all('claims')], [null, []]);
  C.kick();
  assert(Math.abs(C.now() - Date.now()) < 5000);
  let why = '';
  try { await C.addNote('i1', 'said so'); } catch (e) { why = e.message; }
  assert.strictEqual(why, 'no database');
});

/* ====================================================================== *
 * 2. ids, days, amounts
 * ====================================================================== */
check('2.1 ids, the policy key, an address, rupees, copies', () => {
  const C = load().C;
  same([C.claimIdOf('i1'), C.policyKey(' ab 12 / 34 '), C.policyKey(null)], ['cl-i1', 'AB12/34', '']);
  same(['a@b.example', 'a@b', 'a b@c.example', '', null].map((x) => C.isAddress(x)), [true, false, false, false, false]);
  same(['45,000', ' 12 ', '₹ 5', '', '1.5', '100000001'].map((x) => C.rupeesOf(x)), [45000, 12, 5, null, null, null]);
  same(C.ccList(' a@b.example ; ,c@d.example'), ['a@b.example', 'c@d.example']);
  const id = C.mintInsurerId();
  assert(/^ins-[a-z0-9]+$/.test(id) && id !== C.mintInsurerId());
});
check('2.2 days are local days, whichever form they come in', () => {
  const C = load().C;
  same([C.ymd(at(14)), C.hhmm(at(14, 9)), C.today(NOW), C.paperDay(at(14)), C.paperDay('2026-12-14'), C.paperDay('soon')],
       ['2026-12-14', '09:00', '2026-12-14', '2026-12-14', '2026-12-14', null]);
  same([C.fromBoxes('2026-12-14', '09:00'), C.fromBoxes('2026-12-14', ''), C.dayStr('2026-12-14'), C.dayStr('14/12')], [at(14, 9), null, '2026-12-14', null]);
  same([C.dayMs(5), C.dayMs('2026-12-14'), C.dayMs('x')], [5, Date.UTC(2026, 11, 14), null]);
});
check('2.3 the constants: limits, steps, ways to close, ways to tell, stop codes', () => {
  const C = load().C;
  same([C.NOTE_STORE, C.QUIET_DAYS, C.DEFAULT_HOURS, C.FUTURE_MS], ['claimnotes', 14, 48, 300000]);
  same([C.STEPS, C.CLOSE_HOW, C.TOLD_HOW],
       [['survey', 'estimate', 'approved', 'paid'], ['settled', 'rejected', 'withdrawn', 'notclaimed'], ['phone', 'portal', 'agent']]);
  same(C.STOP_CODES, ['no_bus', 'no_paper', 'no_policy_number', 'no_insurers', 'no_insurer', 'no_address', 'accident_in_future', 'too_many_photos']);
  same([C.MAX.damage, C.MAX.claimNo, C.MAX.follow, C.MAX.why], [12, 60, 500, 300]);
});

/* ====================================================================== *
 * 3. the records a claim is read beside
 * ====================================================================== */
const paperCheck = (src) => {
  const C = load({ src }).C;
  same(C.paperInForce(BUS).number, 'AB 12/34', 'the one that runs out last, a removed one skipped');
  same(C.paperInForce({ docs: [] }), null);
};
check('3.1 the paper in force', paperCheck);
mutant('3.1a a removed paper read as the one in force', "if (!d || typeof d !== 'object' || d.removedAt) continue;", "if (!d || typeof d !== 'object') continue;", paperCheck);
check('3.2 damage photos once each, the licence, the insurers and their links', () => {
  const C = load().C;
  same(C.incidentPhotos(INC), ['p1', 'p2']);
  same([C.licenceOf(DRIVER).photo, C.licenceOf(null)], ['f', {}]);
  same(C.insurersOf({ insurers: [INS, null, { name: 'no id' }] }).length, 1);
  same([C.insurerFor(GARAGE, 'ab12 /34').id, C.insurerFor(GARAGE, 'ZZ9'), C.insurerFor(GARAGE, '')], ['ins-a', null, null]);
  same(C.policiesOf(GARAGE, 'ins-a'), ['AB12/34']);
  same([C.windowHours(INS), C.windowHours(null), C.windowHours({ hours: 0 })], [24, 48, 48]);
  same([C.userName('u1', []), C.userName('u2', USERS), C.userName('u9', USERS), C.userName(null, USERS)], ['Asha', 'Vikram', 'u9', '']);
});

/* ====================================================================== *
 * 4. where a claim stands
 * ====================================================================== */
const stateCheck = (src) => {
  const C = load({ src }).C, shut = { how: 'notclaimed', why: 'small' };
  same([null, {}, SENT, { toldOtherWayAt: 1 }, { closed: shut }, { sentAt: 1, closed: shut }].map((c) => C.stateOf(c)), ['draft', 'draft', 'sent', 'told', 'notclaimed', 'sent']);
  same([C.isTold(SENT), C.isTold({}), C.isOpen(SENT), C.isOpen({ sentAt: 1, closed: { how: 'settled' } }), C.isClosed({ closed: { how: 'other' } })], [true, false, true, false, null]);
  same([C.suggestOf({ notClaimSuggest: { why: 'small' } }), C.suggestOf({ notClaimSuggest: { why: ' ' } }), C.suggestOf({ sentAt: 1, notClaimSuggest: { why: 'small' } })],
       [{ why: 'small' }, null, null]);
};
check('4.1 draft, sent, told, not claimed; open and closed; a suggestion waiting', stateCheck);
mutant('4.1a a sent claim with a "not claimed" close read as not claimed', "return cl && cl.sentAt ? 'sent' :", "return cl && cl.sentAt && !notClaimed(cl) ? 'sent' :", stateCheck);
const stageCheck = (src) => {
  const C = load({ src }).C, s = (o) => C.stageOf(Object.assign({ sentAt: 1 }, o), NOW);
  same([s({}), s({ claimNo: 'C1' }), s({ survey: { date: '2026-12-15' } }), s({ survey: { date: '2026-12-14' } }), s({ estimate: { amount: 1 } }), s({ approved: { amount: 1 } }),
        s({ paid: { how: 'cashless', garage: 'G' } })], ['told', 'number', 'told', 'surveyed', 'estimate', 'approved', 'paid']);
  same(C.stageInfo({ sentAt: 1, approved: { amount: 5 } }, NOW), { code: 'approved', closed: false, date: null, at: null, tone: 'ok' });
  same(C.stageInfo({ sentAt: 1, closed: { how: 'rejected', date: '2026-12-10', at: 7 } }, NOW), { code: 'rejected', closed: true, date: '2026-12-10', at: 7, tone: 'bad' });
};
check('4.2 the stage is worked out, and answers as a code with its values', stageCheck);
mutant('4.2a a survey planned for tomorrow read as done', 'if (sv && dayStr(sv.date) && sv.date <= today(now))', 'if (sv && dayStr(sv.date))', stageCheck);
check('4.3 steps and amounts', () => {
  const C = load().C, cl = { estimate: { amount: 10 }, approved: { amount: 8 }, paid: { how: 'cashless', garage: 'G', amount: 7 }, survey: 'x' };
  same([C.stepOf(cl, 'survey'), C.stepFilled(cl, 'estimate'), C.stepFilled(cl, 'survey')], [null, true, false]);
  same(C.amountsOf(cl), { claimed: 10, approved: 8, received: null, cashless: 7 });
});
check('4.4 follow-ups newest first, and when anything was last written', () => {
  const C = load().C;
  const notes = [{ id: 'a', claimId: 'cl-i1', at: 5 }, { id: 'b', claimId: 'cl-i1', updatedAt: 9 }, { id: 'c', claimId: 'cl-x', at: 99 }, { id: 'd', claimId: 'cl-i1', at: 50, _deleted: true }];
  same(C.notesOf('i1', notes).map((n) => n.id), ['b', 'a']);
  same([C.noteAt({ at: 5, updatedAt: 9 }), C.noteAt({})], [5, 0]);
  same(C.lastWritten({ id: 'cl-i1', sentAt: 3, sentBy: 'u2' }, notes), { at: 9, by: null });
  same(C.lastWritten({ sentAt: 3, sentBy: 'u2', closeLog: [{ at: 4, by: 'u1' }] }, []), { at: 4, by: 'u1' });
  same(C.lastWritten(null, []), null);
});
check('4.5 the repair cost so far: this bus\'s cards from the accident\'s day, by the real Cost; unread is said', () => {
  const C = load().C, from = (jobcards) => C.repairSoFar(null, INC, { jobcards: jobcards, ledger: [], garage: GARAGE });
  const none = from([{ id: 'j0', busId: 'b1', jobDate: '2026-12-01' }, { id: 'j1', busId: 'b2', jobDate: '2026-12-13' }]);
  same([none.cards, none.total, none.since], [0, 0, '2026-12-13']);
  same(from([{ id: 'j2', busId: 'b1', jobDate: '2026-12-13' }]).cards, 1);
  same([from(null).total, from(null).complete], [null, false]);
  same(C.repairSoFar(null, { at: 1 }, {}), null);
});
const hoursCheck = (src) => {
  const C = load({ src }).C;
  same([C.hours(NOW - 10 * H, 24, NOW), C.hours(NOW - 23.5 * H, 24, NOW), C.hours(NOW - 25.2 * H, 24, NOW), C.hours(null, 24, NOW)].map((x) => x && [x.late, x.under, x.n]),
       [[false, false, 14], [false, true, 0], [true, false, 2], null]);
};
check('4.6 hours left and late', hoursCheck);
mutant('4.6a the last half hour read as late', 'if (left >= 0) return { late: false, under: true', 'if (left > 0.9) return { late: false, under: true', hoursCheck);
check('4.7 the draft over the claim over the defaults; a row\'s state; who closed it', () => {
  const C = load().C, f = C.resolve(INC, { place: 'Dewas', note: '' }, { place: 'Indore' });
  same([f.busId, f.accidentAt, f.place, f.note], ['b1', INC.at, 'Indore', '']);
  same(C.resolve(INC, null, null).note, 'hit a pole');
  same(C.rowState(INC, SENT, GARAGE, [BUS], NOW), { state: 'sent', at: SENT.sentAt });
  same(C.rowState(INC, { closed: { how: 'notclaimed', why: 'small', at: 4 } }, GARAGE, [BUS], NOW), { state: 'notclaimed', at: 4, why: 'small' });
  const draft = C.rowState(INC, null, GARAGE, [BUS], NOW);
  same([draft.state, draft.h.late, draft.h.under], ['draft', false, true], 'the insurer\'s own 24 hours, all but run out');
  same([C.closerName({ by: 'u2' }, { users: USERS }), C.closerName({}, {}), C.closerAt({ at: 3 }, null), C.closerAt({}, { updatedAt: 8 })], ['Vikram', 'Asha', 3, 8]);
  same([C.suggesterName({ by: 'u2' }, USERS), C.suggesterName({}, USERS)], ['Vikram', 'Asha']);
});

/* ====================================================================== *
 * 5. the lists
 * ====================================================================== */
check('5.1 accidents nobody has told the insurer of: data only, with the insurer\'s own window', () => {
  const C = load().C, r = rows({ incidents: [INC, Object.assign({}, INC, { id: 'i2', type: 'fine' })] });
  same(C.attentionItems(reader(r), NOW).map((x) => [x.incidentId, x.reg, x.driver, x.insurer, x.window, x.h.late]), [['i1', 'MP09 AB 1234', 'Ramesh', 'New India', 24, false]]);
  same(C.attentionItems(reader(rows({ claims: [SENT] })), NOW), []);
});
const quietCheck = (src) => {
  const C = load({ src }).C, note = { id: 'n', claimId: 'cl-i1', at: at(10), by: 'u1', text: 'ask again', lookAgain: '2026-12-14' };
  const from = (sentAt, notes) => C.quietItems(reader(rows({ claims: [Object.assign({}, SENT, { sentAt: sentAt })], claimnotes: notes || [] })), NOW);
  same(from(NOW - 13 * DAY), [], '13 days is not quiet yet');
  const q = from(NOW - 14 * DAY);
  same(q.map((x) => [x.days, x.look, x.lastBy, x.stage.code]), [[14, false, 'Vikram', 'told']]);
  assert(!('stageText' in q[0]), 'a sentence in a data module');
  same(from(SENT.sentAt, [note]).map((x) => [x.look, x.note]), [[true, 'ask again']]);
};
check('5.2 quiet claims, and one asked to be looked at again today', quietCheck);
mutant('5.2a thirteen days read as quiet', 'if (!due && days < QUIET_DAYS) continue;', 'if (!due && days < QUIET_DAYS - 1) continue;', quietCheck);
check('5.3 suggestions waiting, longest first, and none whose accident is gone', () => {
  const C = load().C, s = (id, t) => ({ id: 'cl-' + id, incidentId: id, notClaimSuggest: { why: 'small', by: 'u2', at: t } });
  const r = rows({ incidents: [INC, Object.assign({}, INC, { id: 'i2' })], claims: [s('i1', at(12)), s('i2', at(10)), s('gone', at(1))] });
  same(C.suggestItems(reader(r), NOW).map((x) => [x.incidentId, x.by, x.days, x.why]), [['i2', 'Vikram', 4, 'small'], ['i1', 'Vikram', 2, 'small']]);
});

/* ====================================================================== *
 * 6. the mail: what is in it, what stops it, what its button says
 * ====================================================================== */
check('6.1 the attachments, in the mail\'s order, as ticked', () => {
  const C = load().C;
  same(C.attachmentsFor(INC, { photos: ['c1'], attach: { 'inc:1': false, licFront: true } }, PAPER, C.licenceOf(DRIVER)).map((a) => [a.key, a.ticked]),
       [['inc:0', true], ['inc:1', false], ['cl:0', true], ['paper', true], ['licFront', true], ['licBack', false]]);
});
const docCheck = (src) => {
  const C = load({ src }).C, bare = Object.assign({}, BUS, { docs: [Object.assign({}, PAPER, { photo: undefined })] });
  const day = C.paperDay(PAPER.expiry), t = (o) => Object.assign({ id: 'po-b1-' + day, kind: 'policy', busId: 'b1', number: 'ab-12-34', numberKey: C.policyKey(PAPER.number), expiry: day, pdf: ['/uploads/now.pdf'] }, o);
  same(C.documentOf(BUS, [t({ expiry: '2099-01-01', pdf: ['/uploads/later.pdf'] }), t()]), '/uploads/now.pdf');       // the paper's own day first
  same(C.documentOf(BUS, [t({ expiry: '2001-01-01', pdf: ['/uploads/old.pdf'] }), t({ expiry: '2002-01-01' })]), '/uploads/now.pdf');   // else the latest
  same([C.documentOf(BUS, [t({ busId: 'b2' })]), C.documentOf(BUS, [t({ numberKey: 'OTHER' })]), C.documentOf(BUS, [t({ kind: 'off' })]), C.documentOf(BUS, [t({ _deleted: true })]), C.documentOf(BUS, null)],
       ['/uploads/paper.jpg', '/uploads/paper.jpg', '/uploads/paper.jpg', '/uploads/paper.jpg', '/uploads/paper.jpg']);
  same([C.documentOf(bare, [t({ pdf: ['data:application/pdf;base64,JVBE'] })]), C.documentOf(bare, [t({ pdf: [] })]), C.documentOf(null, [t()])], [null, null, null]);
  const item = (doc) => C.attachmentsFor(INC, {}, PAPER, {}, doc).filter((a) => a.key === 'paper').map((a) => [a.held, a.ticked, a.src, a.pdf])[0];
  same([item('/uploads/now.pdf'), item(null), item(undefined)], [[true, true, '/uploads/now.pdf', true], [false, false, null, false], [true, true, '/uploads/paper.jpg', false]]);
};
check('6.1b the Insurance paper is the policy in force\'s document, hosted, of this bus; else an old photo on the paper', docCheck);
mutant('6.1c another bus\'s policy', " || r.busId !== bus.id) continue;", ") continue;", docCheck);
mutant('6.1d a document still on this device called held', "if (url && url.slice(0, 5) !== 'data:') return url;", 'if (url) return url;', docCheck);
/* 6.1e the policy an accident falls under. The cases are the server's too (test_claim_mail.py), in one file: what this device shows
 * before a mail goes is what the server puts in it. */
const TERMS = JSON.parse(read('test_claim_terms.json'));
const termCheck = (src) => {
  const C = load({ src }).C;
  TERMS.forEach((t) => {
    const bus = { id: 'b1', docs: clone(t.docs) }, p = C.policyOn(bus, clone(t.policies), t.day);
    same(p && { number: p.number, expiry: p.expiry, begins: p.begins, doc: C.documentOf(bus, clone(t.policies), t.day) }, t.want, t.what);
  });
};
check('6.1e the policy in force on the day of the accident, not the one that runs out last', termCheck);
mutant('6.1f a term that had not begun counts', "if (r.expiry < day || (s && s > day)) continue;", 'if (r.expiry < day) continue;', termCheck);
mutant('6.1g of terms with no first day, the last to end', '!open || r.expiry < open.expiry', '!open || r.expiry > open.expiry', termCheck);
mutant('6.1h the day it begins is not said', "if (starts) out.begins = starts;", '', termCheck);
const twoCheck = (src) => {
  const C = load({ src }).C, day = (n) => '2026-12-' + n, doc = (n) => ['/uploads/' + n + '.pdf'];
  const bus = Object.assign({}, BUS, { docs: [{ type: 'Insurance', number: 'N2', expiry: '2027-12-20' }] });
  const recs = [{ id: 'po-b1-2026-12-20', kind: 'policy', busId: 'b1', number: 'N1', start: '2025-12-21', expiry: day(20), pdf: doc('n1') },
                { id: 'po-b1-2027-12-20', kind: 'policy', busId: 'b1', number: 'N2', start: day(21), expiry: '2027-12-20', pdf: doc('n2') }];
  const garage = { key: 'garage', insurers: [INS, { id: 'ins-b', name: 'Other', email: 'c@other.example', hours: 72 }], policyInsurer: { N1: INS.id, N2: 'ins-b' } };
  const c = (o) => ctxOf(Object.assign({ bus, garage, policies: recs }, o));
  same([C.paperOf(c({})).number, C.insurerOf(c({})).name, C.docOf(c({})), C.sendState(c({})).code, C.expiredOf(c({})), C.whyNot(c({}))], ['N1', INS.name, '/uploads/n1.pdf', 'ready', null, null]);
  same(C.stoppersFor({ fields: C.fieldsOf(c({})), bus, garage: Object.assign({}, garage, { policyInsurer: { N2: 'ins-b' } }), policies: recs, now: NOW }).map((s) => [s.code, s.policy]), [['no_insurer', 'N1']]);
  const late = c({ policies: recs.slice(1) });
  same([C.sendState(late), C.expiredOf(late), C.whyNot(late)],
       [{ code: 'notBegun', insurer: 'Other', address: 'c@other.example', start: day(21) }, { start: day(21), date: '2026-12-13' }, null]);
  same(C.attentionItems(reader(rows({ buses: [bus], policies: recs, meta: [garage], claims: [] })), NOW).map((x) => [x.insurer, x.window]), [[INS.name, 24]]);
};
check('6.1i its number, its insurer, his hours and what Send says are that policy\'s', twoCheck);
mutant('6.1j the claim list goes by the paper that runs out last', "policyOn(bus, terms[bus.id], dayOfAccident(f))", 'paperInForce(bus)', twoCheck);
mutant('6.1k what stops it goes by the paper that runs out last', 'policyOn(bus, o.policies, dayOfAccident(o.fields))', 'paperInForce(bus)', twoCheck);
check('6.2 what stops Send, each a code with its values', () => {
  const C = load().C, f = C.resolve(INC, null, null);
  const st = (o) => C.stoppersFor(Object.assign({ fields: f, bus: BUS, garage: GARAGE, uploading: 0, now: NOW }, o)).map((s) => s.code);
  same([st({}), st({ bus: null }), st({ garage: {} }), st({ uploading: 2 }), st({ bus: { id: 'b1', docs: [] } }), st({ tooMany: true }),
        st({ fields: Object.assign({}, f, { accidentAt: NOW + DAY }) })],
       [[], ['no_bus'], ['no_insurers'], ['uploading'], ['no_paper'], ['too_many_photos'], ['accident_in_future']]);
});
const whyCheck = (src) => {
  const C = load({ src }).C, w = (o) => C.whyNot(ctxOf(o));
  const other = { key: 'garage', insurers: GARAGE.insurers, policyInsurer: { 'AB12/34': 'ins-b' } };
  same(w({}), null);
  same([w({ canSend: false }), w({ offline: true }), w({ preview: { mailSet: false, digest: 'd' } }), w({ garage: { insurers: [INS] } }), w({ garage: other }), w({ bus: null }),
        w({ pstate: 'failed' }), w({ stale: true })],
       [{ code: 'noPermission' }, { code: 'offline' }, { code: 'mailNotSet' }, { code: 'noInsurer' }, { code: 'noAddress', insurer: 'Other' }, { code: 'stopped', stop: { code: 'no_bus' } },
        { code: 'noPreview', again: true }, { code: 'checking', again: false }]);
};
check('6.3 why Send cannot be pressed: the first reason, a code and no words', whyCheck);
mutant('6.3a Send on a draft that moved since its preview', '&& text(p.digest) && !ctx.stale);', '&& text(p.digest));', whyCheck);
check('6.4 what the Send button has to say, and a policy that had run out', () => {
  const C = load().C, old = Object.assign({}, BUS, { docs: [Object.assign({}, PAPER, { expiry: at(5) })] });
  same([C.sendState(ctxOf({ sending: true })), C.sendState(ctxOf({ bus: null })), C.sendState(ctxOf({})), C.sendState(ctxOf({ bus: old }))],
       [{ code: 'sending', insurer: 'New India' }, { code: 'noInsurer' }, { code: 'ready', insurer: 'New India', address: INS.email },
        { code: 'expired', insurer: 'New India', address: INS.email, expiry: '2026-12-05' }]);
  same([C.expiredOf(ctxOf({})), C.expiredOf(ctxOf({ bus: old }))], [null, { expiry: '2026-12-05', date: '2026-12-13' }]);
});
check('6.5 the sheet\'s reads over its ctx, and a server behind this device', () => {
  const C = load().C, c = ctxOf({ vals: { draft: { place: 'Indore' } } });
  same([C.fieldsOf(c).place, C.paperOf(c).number, C.insurerOf(c).id, C.stoppersOf(c)], ['Indore', 'AB 12/34', 'ins-a', []]);
  same([C.serverBehind(c, { stoppers: [{ code: 'no_insurer' }] }), C.serverBehind(c, { stoppers: [{ code: 'too_many_photos' }] }), C.serverBehind(c, null)], [true, false, false]);
  same(C.draftOf({ draft: { place: 'Indore' }, claim: { note: 'n', sentAt: 1 } }), { place: 'Indore', note: 'n' });
  same(C.busOf({ inc: INC, claim: null, draft: {}, buses: [BUS] }).id, 'b1');
});

/* ====================================================================== *
 * 7. what cannot be saved, and why
 * ====================================================================== */
check('7.1 an insurer: the first refusal and its field, and nothing in words', () => {
  const C = load().C, p = (v) => C.insurerProblem(Object.assign({ name: 'X', email: '', cc: '', hours: '' }, v), [INS], null);
  same([p({}), p({ name: ' ' }), p({ name: 'new india' }), p({ email: 'x' }), p({ cc: 'a@b.example, y' }), p({ hours: '900' })],
       [null, { code: 'noName', field: 'name' }, { code: 'sameName', field: 'name' }, { code: 'badMail', field: 'email', arg: 'x' },
        { code: 'badCopy', field: 'cc', arg: 'y' }, { code: 'badHours', field: 'hours' }]);
  same(C.insurerRecord({ id: 'ins-a' }, { name: ' X ', email: ' a@b.example', cc: 'c@d.example', hours: '24' }),
       { id: 'ins-a', name: 'X', email: 'a@b.example', cc: ['c@d.example'], hours: 24 });
});
check('7.2 a step, a close and "told another way"', () => {
  const C = load().C, day = '2026-12-14', p = (k, v) => C.stepProblem(k, v, NOW);
  same([p('survey', {}), p('survey', { name: 'S', phone: 'ask him' }), p('estimate', { date: day }), p('approved', { date: day }), p('paid', { date: day }),
        p('estimate', { amount: 'x', date: day }), p('estimate', { amount: '5' }), p('paid', { how: 'cashless' }), p('reject', { date: day }), p('withdraw', {}),
        p('estimate', { amount: '5', date: day }), p('settle', {})],
       ['needSurvey', 'badPhone', 'needEstimate', 'needApproved', 'needPaid', 'badAmount', 'needDate', 'needGarage', 'needWhy', 'needWhy', null, null]);
  same([C.toldProblem({ how: 'post', at: NOW }), C.toldProblem({ how: 'phone', at: null }), C.toldProblem({ how: 'phone', at: NOW + H }), C.toldProblem({ how: 'agent', at: NOW })],
       ['needHow', 'badTime', 'badTime', null]);
  same([C.formStart('estimate', { estimate: { amount: 5 } }, NOW), C.formStart('paid', null, NOW).how, C.formStart('withdraw', null, NOW)],
       [{ amount: '5', date: day }, 'us', { why: '' }]);
});
check('7.3 only the owner takes a "not claimed" back', () => {
  const shut = { closed: { how: 'notclaimed' } }, boss = load().C, sup = load({ role: 'supervisor' }).C;
  same([boss.mayReopen(shut), sup.mayReopen(shut), sup.mayReopen({ sentAt: 1, closed: { how: 'settled' } }), boss.mayReopen(SENT)], [true, false, true, false]);
});

/* ====================================================================== *
 * 8. what the sheet loads, and the page's own state
 * ====================================================================== */
check('8.1 one claim\'s rows; a sent claim outlives its accident', async () => {
  const a = await load({ rows: rows() }).C.load('i1');
  same([a.inc.id, a.claim, a.garage.key, a.buses.length, a.users.length], ['i1', null, 'garage', 1, 2]);
  const b = await load({ rows: rows({ incidents: [], claims: [SENT] }) }).C.load('i1');
  same(b.inc, { id: 'i1', driverId: 'd1', busId: 'b1' });
});
check('8.2 "since" is read for a told claim only, and a store that cannot be read is null, never none', async () => {
  const note = { id: 'n', claimId: 'cl-i1', at: 1 };
  const h = load({ rows: rows({ claimnotes: [note] }), unread: 'jobcards' });
  same(await h.C.sinceRows({ incId: 'i1', inc: INC, claim: null }), null);
  same(await h.C.sinceRows({ incId: 'i1', inc: INC, claim: SENT }), { notes: [note], rows: { jobcards: null, ledger: [] } });
});
check('8.3 ticked photos still in this phone\'s queue', () => {
  const C = load().C, c = (attach) => ({ incId: 'i1', inc: INC, claim: { id: 'cl-i1', photos: ['data:mine', 'data:other'], attach: attach }, draft: {} });
  same([C.uploadingOf(c({})), C.uploadingOf(c({ 'cl:0': false }))], [{ n: 1, keys: { 'cl:0': true } }, { n: 0, keys: { 'cl:0': true } }]);
});
check('8.4 who is signed in, what they may do, the connection, the clock', async () => {
  const h = load({ role: 'supervisor', offline: true, rows: rows() }), C = h.C;
  same([C.me().id, C.can('sendClaim'), C.can('notClaim'), C.offline(), C.now()], ['u1', true, false, true, NOW]);
  same([(await C.get('buses', 'b1')).id, (await C.all('users')).length], ['b1', 2]);
  C.kick();
  assert.strictEqual(h.kicks, 1);
});

/* ====================================================================== *
 * 9. the writes
 * ====================================================================== */
const draftCheck = async (src) => {
  const h = load({ src, rows: rows() }), c = { incId: 'i1', inc: INC, draft: { place: 'Indore' } };
  const r = await h.C.keepDraft(c);
  same(h.puts, [{ store: 'claims', obj: { id: 'cl-i1', incidentId: 'i1', driverId: 'd1', place: 'Indore', updatedAt: NOW, createdAt: NOW, _createdBy: 'u1' } }]);
  same(r.place, 'Indore');
  assert.strictEqual(h.kicks, 0, 'the caller asks for the sync turn');
  same(await h.C.keepDraft({ incId: 'i1', inc: INC, draft: {} }), null);
  const s = load({ src, rows: rows({ claims: [SENT] }) });
  same([await s.C.keepDraft(c), s.puts], [null, []], 'nothing is written over a sent claim');
};
check('9.1 a draft kept, and never over a sent claim', draftCheck);
mutant('9.1a a draft written over a sent claim', "if (base && stateOf(base) !== 'draft') return null;          // sent", 'if (false) return null;          // sent', draftCheck);
check('9.2 a photo is marked as this phone\'s, and queued', () => {
  const h = load();
  h.C.queuePhoto({ id: 'cl-i1' }, 'data:x');
  same([h.marks, h.queue], [[['cl-i1', 'photos', 'data:x']], [['claims', 'cl-i1', 'photos', 'data:x']]]);
});
check('9.3 the claim number and a step, on a told claim only; a step carries no who or when', async () => {
  const h = load({ rows: rows({ claims: [SENT] }) });
  await h.C.saveClaimNo('i1', ' C/77 ', null);
  same([h.last().claimNo, h.last().claimNoBy, h.last().claimNoAt], ['C/77', 'u1', NOW]);
  const r = await h.C.saveStep('i1', 'estimate', { amount: '45,000', date: '2026-12-14' });
  same([r.wrote, h.last().estimate], [true, { amount: 45000, date: '2026-12-14' }]);
  const d = load({ rows: rows({ claims: [{ id: 'cl-i1', incidentId: 'i1' }] }) });
  let refused = 0;
  try { await d.C.saveClaimNo('i1', 'x', null); } catch (e) { refused++; }
  try { await d.C.saveStep('i1', 'estimate', { amount: '5', date: '2026-12-14' }); } catch (e) { refused++; }
  same([refused, d.puts], [2, []]);
});
const closeCheck = async (src) => {
  const h = load({ src, rows: rows({ claims: [SENT] }) });
  same([(await h.C.closeClaim('i1', 'settled', {})).wrote, h.puts], [false, []], 'Settled waits for Paid');
  await h.C.closeClaim('i1', 'rejected', { date: '2026-12-12', why: ' late ' });
  same(h.last().closed, { how: 'rejected', date: '2026-12-12', why: 'late' });
  await h.C.reopenClaim('i1');
  same(h.last().closed, null);
};
check('9.4 closed and reopened', closeCheck);
mutant('9.4a Settled before it was paid', "(how !== 'settled' || stepFilled(s, 'paid'))", 'true', closeCheck);
check('9.5 a follow-up is one record however often it is pressed', async () => {
  const h = load({ rows: rows() }), id = h.C.noteIdFor('i1');
  let refused = 0;
  h.failPut = true;
  try { await h.C.addNote('i1', 'called', '2026-12-20'); } catch (e) { refused++; }
  h.failPut = false;
  same(await h.C.addNote('i1', ' called ', '2026-12-20'), { id: id, claimId: 'cl-i1', incidentId: 'i1', text: 'called', lookAgain: '2026-12-20' });
  same([h.puts.length, h.puts[0].store], [1, 'claimnotes']);
  const next = h.C.noteIdFor('i1');
  assert.notStrictEqual(next, id, 'the next note is another one');
  h.C._reset();
  assert.notStrictEqual(h.C.noteIdFor('i1'), next);
  try { await h.C.addNote('i1', ' ', null); } catch (e) { refused++; }
  assert.strictEqual(refused, 2);
});
const suggestCheck = async (src) => {
  const h = load({ src, rows: rows() });
  same((await h.C.saveNotClaim('i1', 'suggest', ' small ')).wrote, true);
  same([h.last().notClaimSuggest, 'closed' in h.last(), h.last().busId], [{ why: 'small' }, false, 'b1']);
  same((await h.C.saveNotClaim('i1', 'suggest', 'mine')).wrote, false, 'the first suggestion stands');
  await h.C.clearSuggest('i1');
  same(h.last().notClaimSuggest, null);
  await h.C.saveNotClaim('i1', 'mark', 'small');
  same(h.last().closed, { how: 'notclaimed', date: null, why: 'small' });
  same((await h.C.saveNotClaim('i1', 'mark', 'again')).wrote, false);
};
check('9.6 suggested, withdrawn, marked not claimed', suggestCheck);
mutant('9.6a one suggestion written over another', "if (mode === 'suggest' && suggestOf(base)) return base;", '', suggestCheck);
check('9.7 told the insurer another way, with the bus on it', async () => {
  const h = load({ rows: rows() });
  await h.C.saveTold('i1', { how: 'phone', ref: ' R1 ', at: NOW });
  same([h.last().toldOtherWayAt, h.last().toldHow, h.last().toldRef, h.last().toldOtherWayBy, h.last().busId], [NOW, 'phone', 'R1', 'u1', 'b1']);
  const s = load({ rows: rows({ claims: [SENT] }) });
  same([(await s.C.saveTold('i1', { how: 'phone', ref: '', at: NOW })).sentAt, s.puts], [SENT.sentAt, []]);
});
const garageCheck = async (src) => {
  const h = load({ src, rows: rows({ meta: [Object.assign({ rate: 5 }, GARAGE)] }) });
  await h.C.linkPolicy(' new 1 ', 'ins-b');
  same([h.last().policyInsurer.NEW1, h.last().policyInsurer['AB12/34'], h.last().rate], ['ins-b', 'ins-a', 5]);
  await h.C.saveInsurer({ id: 'ins-a', name: 'New India 2' }, null);
  same(h.last().insurers.map((x) => x.name), ['New India 2', 'Other'], 'in its place');
  await h.C.saveInsurer({ id: 'ins-c', name: 'Third' }, 'T9');
  same([h.last().insurers.length, h.last().policyInsurer.T9], [3, 'ins-c']);
  await h.C.removeInsurer('ins-c');
  same([h.last().insurers.length, h.last().policyInsurer.T9], [2, 'ins-c']);
  await h.C.writeGarage((g) => { g.x = 1; });
  same([h.last().x, h.last().key], [1, 'garage']);
  const cut = load({ src, rows: rows({ meta: [Object.assign({ _redacted: true }, GARAGE)] }) });
  let refused = false;
  try { await cut.C.linkPolicy('N', 'ins-a'); } catch (e) { refused = true; }
  same([refused, cut.puts], [true, []], 'a copy without its money fields was written back');
};
check('9.8 the insurers and the links: the garage row whole, and never from a cut copy', garageCheck);
mutant('9.8a the garage row written back from a cut copy', "if (g0 && g0._redacted) throw new Error('a copy without its money fields');", '', garageCheck);
// Whoever has just signed in has no garage row until the first copy is here: a new one would have gone to the server with one insurer in it, in place of the list.
const firstCopyCheck = async (src) => {
  const coming = load({ src, rows: rows({ meta: [] }) });
  let refused = 0;
  for (const go of [() => coming.C.saveInsurer({ id: 'ins-c', name: 'Third' }, 'T9'), () => coming.C.linkPolicy('N', 'ins-a')]) { try { await go(); } catch (e) { refused++; } }
  same([refused, coming.puts], [2, []], 'a garage row was made on a device whose own had not come yet');
  const whole = load({ src, rows: rows({ meta: [] }), synced: NOW });
  await whole.C.saveInsurer({ id: 'ins-c', name: 'Third' }, null);
  same([whole.last().key, whole.last().insurers.map((x) => x.name)], ['garage', ['Third']], 'a garage that has none yet can have its first');
};
check('9.9 no insurer is saved on a garage row that has not come yet', firstCopyCheck);
mutant('9.9a a garage row made while the first copy is arriving', "if (!g0 && firstCopyComing()) throw new Error('the settings have not arrived yet');", '', firstCopyCheck);

/* ====================================================================== *
 * 10. nothing in it draws, and nothing in it is left unheld
 * ====================================================================== */
/* Comments out, then what drawing is made of: HTML, the page, a tag, a class, a word to show. A CSS class is any name
 * with a hyphen in either app's stylesheets, or one of the shared components: a class of one plain word (`on`, `bad`)
 * is also an answer's code, so it is not looked for. 'document' in quotes is stateOf's code for a missing one. The same
 * check is in test_v2_insure.js. */
const CSS_NAMES = (() => {
  const out = new Set(['badge', 'btn', 'card', 'row', 'chip', 'panel', 'sheet']);
  for (const d of [['v2', 'ui'], ['next']]) {
    for (const f of fs.readdirSync(path.join(ROOT, ...d)).filter((x) => x.endsWith('.css'))) {
      for (const m of read(...d, f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-zA-Z]\w*-[\w-]*)/g)) out.add(m[1]);
    }
  }
  return out;
})();
function drawsIn(src) {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1'), out = [];
  if (/innerHTML|outerHTML|insertAdjacentHTML/.test(code)) out.push('innerHTML');
  if (/\bdocument\b/.test(code.replace(/'document'/g, ''))) out.push('document');
  if (/<\/?[a-z]/i.test(code)) out.push('a tag');
  if (/\bclass\s*=|\bclassName\b|\bclassList\b/.test(code)) out.push('class=');
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)) {
    for (const t of (m[1] || m[2] || '').split(/\s+/)) if (CSS_NAMES.has(t)) out.push('the CSS class ' + t);
  }
  if (/[\u0900-\u097F]|\bW\.register\b|\bsay\(/.test(code)) out.push('words');
  return out;
}
/* 9.10, added at the assembly of old-claims-in-app: v2/claimrules.js gained sixteen exports for old claims (contract 7.3) and
 * 10.3 went red, because their checks (test_v2_oldclaims_rules.js, test_v2_oldclaim_rules.js) are elsewhere. This holds what
 * this suite is for: each of them answers here, beside Next's data modules, with no page. The finer cases stay in those two. */
function oldClaimsCheck(src) {
  const C = load(src ? { src } : {}).C, cl = { id: 'cl-old-T-1', incidentId: 'old-T-1', claimNoAt: 100, estimate: { amount: 5, at: 100 }, before: { at: 100 } };
  const ID = 'ABCDEFGHIJKL';
  assert.strictEqual(C.OLD_PREFIX, 'cl-old-');
  assert(C.DRIVE_ID.test('A'.repeat(10)) && !C.DRIVE_ID.test('A'.repeat(9)), 'DRIVE_ID: 10 is an id, 9 is not');
  assert(C.isOld(cl) && !C.isOld(SENT), 'isOld');
  assert.strictEqual(C.oldIdOf(' T-1 '), 'cl-old-T-1');
  assert.strictEqual(C.oldIdOf('-T'), null);
  assert(C.driveIdOk(ID) && !C.driveIdOk('ABC/DEFGHIJ'), 'driveIdOk');
  assert.strictEqual(C.driveIdFrom('https://drive.google.com/file/d/' + ID + '/view'), ID);
  assert.strictEqual(C.driveIdFrom('https://mail.google.com/mail/u/0/#inbox/' + ID), null);
  assert.strictEqual(C.driveIdOf('https://drive.google.com/drive/folders/' + ID), ID);
  assert.strictEqual(C.driveLink(ID, 'file'), 'https://drive.google.com/file/d/' + ID + '/view');
  assert.strictEqual(C.driveLink('javascript:x', 'file'), null);
  assert(C.openStage('survey') && !C.openStage(' Settled '), 'openStage');
  assert.strictEqual(C.claimNoKey(' ab/1 '), 'AB/1');
  same(clone(C.oldRead('not json')), { ok: false, code: 'bad_file', n: 0 });
  same(clone(C.oldRead('[]')), { ok: false, code: 'empty', n: 0 });
  const rec = { id: 'T-1', stage: 'Survey', intimatedOn: '2026-03-01' };
  assert.strictEqual(C.oldRead(JSON.stringify([rec])).ok, true);
  const got = clone(C.oldIn(rec, 0));
  same([got.ok, got.item.trackerId, got.item.stage, got.item.toldOn], [true, 'T-1', 'survey', '2026-03-01']);
  same(clone(C.oldIn('a string', 3)), { ok: false, code: 'not_record', index: 3 });
  assert.strictEqual(C.oldJudge(got.item, { claims: [], buses: [], now: NOW }).outcome, 'bring');
  assert.strictEqual(C.oldJudge(got.item, { claims: [{ id: 'cl-old-T-1', _deleted: true }], buses: [], now: NOW }).outcome, 'already');
  const plan = C.oldPlan([rec, 'a string'], { claims: [], buses: [], now: NOW });
  same([plan.inFile.length, plan.toBring.length, plan.leftOut.length, plan.leftOut[0].code], [2, 1, 1, 'bad_record']);
  assert.strictEqual(C.pickedUp(cl, []), false, 'every stamp at before.at: not picked up');
  assert.strictEqual(C.pickedUp(cl, [{ id: 'cn-x', claimId: cl.id, text: 'rang them' }]), true, 'a note of ours picks it up');
  assert.strictEqual(C.pickedUp(SENT, []), false, 'an ordinary claim is never "picked up"');
  assert.strictEqual(C.oldToldKnown(Object.assign({}, cl, { before: Object.assign({}, cl.before, { toldOn: null }) })), false, 'an old claim brought in with no told day');
  assert.strictEqual(C.oldToldKnown(cl) && C.oldToldKnown(SENT), true, 'one with a told day, and an ordinary claim');
  assert.strictEqual(C.lookAgainOf(cl, [{ claimId: cl.id, lookAgain: '2026-12-20' }, { claimId: cl.id, lookAgain: '2026-12-25' }, { claimId: 'cl-i1', lookAgain: '2026-12-31' }]), '2026-12-25');
}
check('9.10 old claims, with no page: every old-claim export answers', () => oldClaimsCheck());
mutant('9.10 old claims: the import\'s own claim number picks a claim up', 'cl.claimNoAt > b.at', 'cl.claimNoAt >= b.at', (s) => oldClaimsCheck(s));

check('10.1 no innerHTML, document, tag, CSS class or word to show in it', () => same(drawsIn(SRC), []));
check('10.2 that check goes red on each of them', () => {
  assert(CSS_NAMES.size > 200 && CSS_NAMES.has('badge-bad'), 'the stylesheets were not read');
  for (const bad of ['el.innerHTML = x;', 'var d = document.body;', "var h = '<b>' + x;", "var c = 'badge badge-bad';", 'el.className = x;', "var w = 'खत्म';", 'W.register({});']) {
    assert(drawsIn(SRC + '\n' + bad).length, 'not seen: ' + bad);
  }
});
check('10.3 every export is used by a check above', () => {
  assert(KEYS.length > 60, 'the exports were not read');
  same(KEYS.filter((k) => !CALLED.has(k)), []);
});

(async () => {
  for (const [name, fn] of QUEUE) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  if (fails) { console.log('\n' + fails + ' claim rule check(s) failed'); process.exit(1); }
  console.log('\nall claim rule checks pass');
})();
