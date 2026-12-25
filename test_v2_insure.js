/* Tests for v2/insure.js: the rules of a bus's insurance policy and its writes, as a data module. Saathi Next loads it
 * beside v2's other data modules and has none of v2/ui, so it is loaded here the same way: the data modules of
 * next/index.html (claimrules.js among them, which it asks for the paper in force and the insurers), this one, and NO
 * `document` at all. A rule that reached for the page would throw.
 * Run: node test_v2_insure.js
 *
 * At the repo ROOT, because scripts/run-tests.py discovers test_*.js there and does not recurse.
 *
 * Spec: docs/v2/plan/insurance-tracker-contract.md (4.1, 5.2, 6.1, 8), insurance-tracker-owner-answers.md.
 *
 * WHAT IS HELD WHERE. The rules' finer points, each with its mutant, are in test_v2_policy.js and test_v2_policies.js,
 * which run them through v2's sheets. This suite holds what those cannot: that every export works with nothing drawn and
 * nobody to draw it, that a refusal is a code and not a sentence, what each write puts on the device, that the paper is
 * written by the same rule as v2/screens/buses.js, and that no drawing creeps back in. The last check fails if an export
 * is called by nothing here.
 */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const SRC = read('v2', 'insure.js');
const DATA = ['db.js', 'sync.js', 'pullapply.js', 'night.js', 'fmt.js', 'odo.js', 'cost.js', 'outside.js', 'seats.js', 'crewrv.js',
              'caps.js', 'history.js', 'cache.js', 'claimrules.js'];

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
const DAY = 86400000;
const ms = (day) => new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)).getTime();   // round 9's paper expiry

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
  if (o.trap) for (const k of ['DB', 'Sync', 'Caps', 'Cache', 'ClaimRules', 'S']) Object.defineProperty(sb, k, { configurable: true, get() { throw new Error('read ' + k + ' at load'); } });
  vm.runInContext(o.src || SRC, ctx, { filename: 'insure.js' });
  if (o.trap) return sb;
  assert.strictEqual(typeof sb.document, 'undefined');
  const h = { sb: sb, writes: [], raws: [], log: [], kicks: 0, queue: [], asks: 0, loads: [], stores: {} };
  for (const s of Object.keys(o.rows || {})) h.stores[s] = new Map(o.rows[s].map((r) => [r.key || r.id, clone(r)]));
  const keep = (s, r) => (h.stores[s] = h.stores[s] || new Map()).set(r.key || r.id, clone(r));
  sb.S = { user: { id: 'u1', name: 'Asha', role: o.role || 'owner' }, cache: o.cache || {} };
  sb.DB = {
    get: (s, id) => Promise.resolve(h.stores[s] && h.stores[s].has(id) ? clone(h.stores[s].get(id)) : null),
    all: (s) => Promise.resolve(h.stores[s] ? [...h.stores[s].values()].map(clone) : []),
    gen: () => 1,
    put: (s, r) => { h.log.push('put'); h.writes.push([{ store: s, obj: clone(r) }]); keep(s, r); return Promise.resolve(r); },
    putRaw: (s, r) => { h.raws.push(clone(r)); keep(s, r); return Promise.resolve(r); },
    putMany: (list) => {
      if (h.failPut) return Promise.reject(new Error('the disk is full'));
      h.log.push('putMany'); h.writes.push(clone(list));
      for (const e of list) keep(e.store, e.obj);
      return Promise.resolve();
    }
  };
  sb.Sync = { info: () => ({ status: o.offline ? 'offline' : 'synced' }), now: () => NOW, kick: () => { h.kicks++; },
              markTaken: () => h.log.push('mark'), queuePhoto: (s, id, f, v) => { h.log.push('queue'); h.queue.push([s, id, f, v]); },
              photoRefused: (v) => (o.refused || ''), uploadPhoto: () => Promise.resolve(o.upload || ''), uploadError: () => o.uploadError || '',
              insuranceActive: () => { h.asks++; return Promise.resolve(o.answer || { offline: true }); } };
  sb.Cache = { load: (l) => { h.loads.push(l); return Promise.resolve({}); } };
  sb.FileReader = function () { this.readAsDataURL = (f) => { this.result = f.bytes; setImmediate(this.onload); }; };
  KEYS = Object.keys(sb.Insure);
  // Every export a check reaches for is written down, for the last one.
  h.I = new Proxy(sb.Insure, { get(t, k) { CALLED.add(k); return t[k]; } });
  h.written = (store) => { const l = h.writes[h.writes.length - 1].filter((e) => e.store === store).map((e) => e.obj); return l.length > 1 ? l : l[0]; };
  return h;
}

/* ---------- fixtures: made up, no real policy, person or insurer ---------- */
const LINK = '/uploads/' + 'a'.repeat(32) + '.pdf';
const GARAGE = { key: 'garage', insurers: [{ id: 'ins1', name: 'United India', email: '' }], policyInsurer: { 'AB12/34': 'ins1' } };
const USERS = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Vikram' }];
const bus = (id, reg, day, o) => ({ id: id, regNo: reg, docs: day === undefined ? [] : [Object.assign({ type: 'Insurance', number: 'AB 12/34', expiry: day && ms(day), photo: '' }, o || {})] });
const rec = (day, o) => Object.assign({ id: 'po-b1-' + day, kind: 'policy', busId: 'b1', number: 'AB 12/34', start: null, expiry: day, premium: 42000, idv: 1500000,
                                        cover: 'comp', pdf: [LINK], how: 'add', renews: null, correctedFrom: null }, o || {});
const B1 = bus('b1', 'MP09 AB 1234', '2026-12-24');
const FLEET = [B1, bus('b2', 'MP09 AB 0002', '2026-12-01'), bus('b3', 'MP09 AB 0003'), bus('b4', 'MP09 AB 0004', '2027-06-01'), bus('b5', 'MP09 AB 0005', '2026-07-01')];
const OFF = { id: 'off-b4', kind: 'off', busId: 'b4', on: true, reason: 'sold', by: 'u2', at: 5 };
const HAND = { id: 'hand-b1', kind: 'hand', busId: 'b1', on: true, note: 'quotes asked', by: 'u2', at: 6 };
const seed = (o) => Object.assign({ buses: [B1], policies: [rec('2026-12-24')], meta: [GARAGE], users: USERS }, o || {});
const reader = (r) => (s) => r[s] || [];
const vals = (o) => Object.assign({ insurer: '', newInsurer: '', number: 'AB 12/34', start: '', expiry: '2027-12-24', premium: '45,000', idv: '', cover: 'comp', doc: null }, o || {});

/* ====================================================================== *
 * 1. loading
 * ====================================================================== */
check('1.1 it loads with no page and reads no neighbour as it does: definitions, and one name', () => {
  const sb = load({ trap: true });
  assert.strictEqual(typeof sb.Insure.stateOf, 'function');
  assert.strictEqual(sb.Policy, undefined);
});
check('1.2 both modules come through require(), as Saathi Next\'s suites take them', () => {
  const I = require('./v2/insure.js'), C = require('./v2/claimrules.js');
  same([typeof I.save, typeof C.saveStep, typeof global.Insure], ['function', 'function', 'undefined']);
  global.ClaimRules = C;
  try { same(I.stateOf(B1, [], NOW, GARAGE, null).state, 'soon'); } finally { delete global.ClaimRules; }
});
check('1.3 without claimrules.js it says so, and a save is refused and writes nothing', async () => {
  const h = load({ rows: seed() });
  h.sb.ClaimRules = undefined;
  assert.throws(() => h.I.stateOf(B1, [], NOW, null, null), /claimrules\.js/);
  same([await h.I.save({ mode: 'add', busId: 'b1', vals: vals() }), h.writes], [{ ok: false, reason: { code: 'notSaved' } }, []]);
});

/* ====================================================================== *
 * 2. days, registrations, ids, amounts
 * ====================================================================== */
const dayCheck = (src) => {
  const I = load({ src }).I;
  same([I.dayOf(ms('2026-12-14')), I.dayOf('2026-12-14T00:00'), I.dayOf('2026-02-30'), I.dayOf(null)], ['2026-12-14', '2026-12-14', null, null]);
  same([I.msOf('2026-12-14'), I.msOf('x'), I.isDay('2026-02-30'), I.isDay('2028-02-29')], [ms('2026-12-14'), null, false, true]);
  same([I.daysBetween('2026-12-14', '2027-01-01'), I.addDays('2026-12-31', 1)], [18, '2027-01-01']);
};
check('2.1 a paper\'s midnight and a record\'s day are one day, in India\'s zone', dayCheck);
mutant('2.1a the day read through toISOString', "if (num(v)) { var d = new Date(v); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }",
  'if (num(v)) return new Date(v).toISOString().slice(0, 10);', dayCheck);
check('2.2 the next term starts the day after and runs a year', () => {
  const I = load().I;
  same([I.renewDates('2026-03-15'), I.renewDates('2028-02-28'), I.renewDates(null)], [{ start: '2026-03-16', expiry: '2027-03-15' }, { start: '2028-02-29', expiry: '2029-02-28' }, null]);
});
check('2.3 registrations, ids, rupees, sizes, the constants', () => {
  const I = load().I;
  same([I.canonReg('mp-9 ab 12'), I.canonReg('spare bus'), I.regOf({ id: 'b1' }), I.regOf(B1)], ['MP09AB0012', '', 'b1', 'MP09 AB 1234']);
  same([I.idOf('b1', ms('2026-12-14')), I.idOf('b1', null), I.offId('b1'), I.handId('b1')], ['po-b1-2026-12-14', null, 'off-b1', 'hand-b1']);
  same([I.rupees('45,000'), I.rupees(''), I.rupees(' '), I.rupees('0')], [45000, null, null, 0]);
  assert(isNaN(I.rupees('4.5')) && isNaN(I.rupees('100000001')));
  same([I.mbOf(3250000), I.mbOf(null)], ['3.3', '0.0']);
  same([I.SOON_DAYS, I.URGENT_DAYS, I.SAFETY_DAYS, I.DOC_MAX_MB, I.STORE, I.NOT_KNOWN, I.NEW_INSURER], [45, 15, 60, 3, 'policies', '_nk', '_new']);
  same([I.MAX, I.OFF_REASONS], [{ number: 60, mark: 120, rupees: 100000000 }, ['sold', 'scrapped', 'duplicate', 'notours', 'other']]);
});

/* ====================================================================== *
 * 3. where a bus's policy stands
 * ====================================================================== */
const stateCheck = (src) => {
  const I = load({ src }).I, st = (b, r, act) => I.stateOf(b, r || [], NOW, GARAGE, act || null);
  same(FLEET.map((b) => [st(b).state, st(b).days, st(b).urgent]), [['soon', 10, true], ['expired', 13, false], ['none', null, false], ['insured', 169, false], ['expired', 166, false]]);
  same([st(bus('b6', 'MP09 AB 0006', '2026-12-14')).state, st(bus('b6', 'MP09 AB 0006', '2026-12-13')).state], ['soon', 'expired'], 'the day it runs out is a day it holds');
  const s = st(B1, [rec('2026-12-24'), HAND]);
  same([s.record.id, s.insurer, s.inHand, s.docState, s.missing, s.detailsMissing], ['po-b1-2026-12-24', { id: 'ins1', name: 'United India' }, { by: 'u2', at: 6, note: 'quotes asked' }, 'sent', [], false]);
  same(st(B1).missing, ['document', 'premium']);
  same([st(B1, [rec('2026-11-01')]).oldAppDates, st(FLEET[3], [OFF]).state, st(FLEET[3], [OFF]).offroad.reason], [true, 'offroad', 'sold']);
  same([st(B1, [], { ids: {}, regs: {} }).notSeen, st(B1, [], { ids: { b1: true }, regs: {} }).notSeen], [true, false]);
};
check('3.1 the state, its days, the record, what is missing, off the road, not seen', stateCheck);
mutant('3.1a a policy that runs out today read as expired', "if (d < 0) { st.state = 'expired'; st.days = -d; }", "if (d <= 0) { st.state = 'expired'; st.days = -d; }", stateCheck);
mutant('3.1b every parked bus counted as in service', "function inService(bus, act) { return !act ||", 'function inService(bus, act) { return true ||', stateCheck);
const meta = (buses, o) => [GARAGE, Object.assign({ key: 'insActive', asOf: 9, at: NOW, buses: buses }, o || {})];
const SEEN = [{ busId: 'b1' }, { busId: 'b2' }, { busId: 'b4' }, { busId: 'b5' }, { busId: null, reg: 'MP09 ZZ 1' }];
check('3.2 the register: the counts of buses in service, the sections, the registrations with no record', () => {
  const I = load().I, l = I.listOf(reader({ buses: FLEET, policies: [OFF], meta: meta(SEEN) }), NOW);
  same(l.counts, { expired: 2, none: 0, soon: 1, insured: 0, offroad: 1 });
  same(l.sections.map((s) => [s.key, s.rows.map((r) => r.bus.id)]), [['expired', ['b5', 'b2']], ['soon', ['b1']], ['offroad', ['b4']], ['notseen', ['b3']]]);
  same([l.notSeen, l.checked, l.unlisted], [1, true, ['MP09ZZ0001']]);
  same(I.listOf(reader({ buses: FLEET }), NOW).checked, false);
});
check('3.3 the walk, Attention\'s items as data, and the answer held', () => {
  const I = load({ cache: { meta: meta(SEEN) } }).I, r = { buses: FLEET, policies: [HAND], users: USERS };
  same(I.walkList(reader(r), NOW), ['b2', 'b5', 'b3']);
  same(I.attentionItems(reader(r), NOW), [{ kind: 'urgent', busId: 'b1', reg: 'MP09 AB 1234', days: 10, inHand: { name: 'Vikram', at: 6 } },
    { kind: 'expired', busId: 'b2', reg: 'MP09 AB 0002', days: 13, inHand: null }, { kind: 'none', count: 2, a: 1, b: 1 }]);
  same([Object.keys(I.active().ids), I.active(reader({ meta: meta([]) })), I.active(reader({}))], [['b1', 'b2', 'b4', 'b5'], null, null]);
});
check('3.4 earlier policies: papers and records, each once, newest first, a removed one marked', () => {
  const I = load().I, b = clone(B1);
  b.docs.push({ type: 'insurance', number: 'OLD', expiry: ms('2025-12-24'), removedAt: 4 }, { type: 'Permit', number: 'P', expiry: 1 });
  const recs = [rec('2026-12-24'), rec('2025-12-24', { id: 'po-b1-2025-12-24', number: 'OLD', start: '2024-12-25' }), rec('2024-12-24', { id: 'po-b1-2024-12-24' })];
  same(I.earlierOf(b, recs, I.stateOf(b, recs, NOW, GARAGE, null)).map((x) => [x.number, x.start, x.expiry, x.removed, x.doc.type]),
       [['OLD', '2024-12-25', '2025-12-24', true, 'pdf'], ['AB 12/34', null, '2024-12-24', false, 'pdf']]);
});

/* ====================================================================== *
 * 4. the document
 * ====================================================================== */
check('4.1 which document, of what kind, and how far it has got', () => {
  const I = load().I, bytes = { url: 'data:application/pdf;base64,AA' };
  same([I.isPdf('a.PDF'), I.isPdf('application/pdf'), I.isPdf('x.jpg'), I.hostedUrl(LINK), I.hostedUrl('data:x')], [true, true, false, true, false]);
  same([I.docOf(rec('2026-12-24'), { photo: 'p.jpg' }), I.docOf(null, { photo: 'p.jpg' }), I.docOf(null, null)], [{ url: LINK, type: 'pdf' }, { url: 'p.jpg', type: 'image' }, null]);
  same([I.docStateOf(null), I.docStateOf({ url: LINK }), I.docStateOf(bytes, null), I.docStateOf(bytes, { _refusedHere: { pdf: ['x'] } })], ['none', 'sent', 'sending', 'failed']);
  same(load({ refused: 'toobig' }).I.docStateOf(bytes, null), 'big');
  same([I.usable({ state: 'sent', url: LINK }), I.usable({ state: 'big', data: 'x' }), I.usable(null)], [true, false, false]);
  same([I.canAttach({ record: {} }), I.canAttach({ paper: { number: '', expiry: 1 } }), I.canAttach({ paper: { number: 'A', expiry: 1 } })], [true, false, true]);
});
const takeCheck = async (src) => {
  const pdf = { name: 'p.pdf', type: 'application/pdf', size: 1000, bytes: 'data:application/pdf;base64,AA' }, seen = [];
  const a = await load({ src, upload: LINK }).I.takeDoc(pdf, { onState: (d) => seen.push(d.state) });
  same([seen, a.url, a.type], [['reading', 'sending', 'sent'], LINK, 'pdf']);
  same((await load({ src, offline: true }).I.takeDoc(pdf, {})).state, 'local');
  same((await load({ src, uploadError: 'toobig' }).I.takeDoc(pdf, {})).state, 'big', 'the server\'s own size refusal');
  const big = await load({ src, upload: LINK }).I.takeDoc(Object.assign({}, pdf, { size: 3000001 }), {});
  same([big.state, big.mb, big.data], ['big', '3.0', '']);
};
check('4.2 a PDF taken: read, sent or kept to wait, or refused for its size', takeCheck);
mutant('4.2a a PDF over the limit sent', 'if (pdf && doc.size > DOC_MAX_MB * MB) {', 'if (false) {', takeCheck);
check('4.3 a picture is made small by the function given, and with none it is unread', async () => {
  const I = load({ upload: '/uploads/x.jpg' }).I, asked = [];
  const p = await I.takeDoc({ name: 'p.jpg', type: 'image/jpeg', size: 9 }, { shrink: (f, side) => { asked.push(side); return Promise.resolve('data:image/jpeg;base64,AAAA'); } });
  same([asked, p.state, p.type], [[1400], 'sent', 'image']);
  same([(await I.takeDoc({ name: 'p.jpg', type: 'image/jpeg' }, {})).state, await I.takeDoc(null)], ['unread', null]);
});

/* ====================================================================== *
 * 5. the form
 * ====================================================================== */
check('5.1 what it opens holding; a new term never opens with the old money', () => {
  const I = load().I, st = I.stateOf(B1, [rec('2026-12-24')], NOW, GARAGE, null);
  same(I.valuesFor('renew', st, GARAGE, true), { insurer: 'ins1', newInsurer: '', number: '', start: '2026-12-25', expiry: '2027-12-24', premium: '', idv: '', cover: 'comp', doc: null });
  same([I.valuesFor('correct', st, GARAGE, false).premium, I.valuesFor('correct', st, GARAGE, false).insurer, I.valuesFor('add', st).number], ['42000', '', '']);
});
check('5.2 why it cannot be saved: the first reason, as a code with its field', () => {
  const I = load().I, r = (v) => I.formReason(vals(v), { garage: GARAGE });
  same([r({ number: ' ' }), r({ expiry: '' }), r({ start: '2028-01-01' }), r({ insurer: '_new' }), r({ insurer: '_new', newInsurer: 'united india' }), r({ premium: '4.5' }), r({ idv: 'x' }), r({})],
       [{ code: 'needNumber', field: 'number' }, { code: 'needExpiry', field: 'expiry' }, { code: 'startAfter', field: 'start' }, { code: 'noName', field: 'newInsurer' },
        { code: 'sameName', field: 'newInsurer' }, { code: 'needRupees', field: 'premium' }, { code: 'needRupees', field: 'idv' }, null]);
});
check('5.3 what it warns of and does not stop', () => {
  const I = load().I, w = (v, c) => I.formWarnings(vals(v), Object.assign({ busId: 'b1', buses: [B1], now: NOW, mode: 'add' }, c || {}));
  same(w({}), []);
  same(w({}, { busId: 'b9' }), [{ code: 'sameNumber', vals: { reg: 'MP09 AB 1234' }, field: 'number' }]);
  same(w({}, { mode: 'renew', oldNumber: 'ab12/34' }).map((x) => x.code), ['sameAsOld']);
  same(w({ expiry: '2026-12-01' }).map((x) => x.code), ['past']);
  same(w({ start: '2027-12-20' }), [{ code: 'oddLength', vals: { n: 5 }, field: 'expiry' }]);
});
check('5.4 who may add an insurer; why a bus cannot be marked off the road', () => {
  const I = load().I;
  same([I.mayAddInsurer(), load({ role: 'office' }).I.mayAddInsurer()], [true, false]);
  same([I.offProblem(''), I.offProblem('other', ' '), I.offProblem('other', 'x'.repeat(121)), I.offProblem('other', 'fire'), I.offProblem('sold')], ['needReason', 'needWhy', 'needWhy', null, null]);
});

/* ====================================================================== *
 * 6. reads, and which buses are in service
 * ====================================================================== */
check('6.1 one bus\'s rows, a name, what may be done, the connection, the clock', async () => {
  const h = load({ role: 'office', offline: true, rows: seed({ policies: [rec('2026-12-24'), OFF], meta: meta(SEEN) }) }), d = await h.I.load('b1');
  same([d.bus.id, d.records.length, d.garage.key, d.users.length, d.buses.length, d.act.asOf], ['b1', 1, 'garage', 2, 1, 9]);
  same([h.I.nameOf('u2', USERS), h.I.nameOf('u1'), h.I.nameOf('u9', USERS), h.I.nameOf(null)], ['Vikram', 'Asha', 'u9', 'Asha']);
  same([h.I.can('insurance'), h.I.can('garageSetup'), h.I.offline(), h.I.now()], [true, false, true, NOW]);
});
const activeCheck = async (src) => {
  const answer = { ok: true, body: { asOf: 7, buses: [{ busId: 'b1' }] } };
  const h = load({ src, rows: seed(), answer: answer });
  same([await h.I.refreshActive(), h.asks, h.raws.map((r) => [r.key, r.asOf]), h.loads], [true, 1, [['insActive', 7]], [['meta']]]);
  same([await h.I.refreshActive(), h.asks, h.writes], [false, 1, []], 'once in ten minutes, and nothing on the list to send');
  h.I._reset();
  same([await h.I.refreshActive(), h.asks], [false, 1], 'the answer held is as good as an ask');
  const old = load({ src, rows: seed({ meta: meta([{ busId: 'b1' }], { at: NOW - 11 * 60000 }) }), answer: answer });
  same([await old.I.refreshActive(), old.raws.length, old.loads], [false, 1, []], 'the same buses: kept, and nothing to draw again');
  const no = load({ src, role: 'driver', rows: seed(), answer: answer }), off = load({ src, offline: true, rows: seed(), answer: answer });
  same([await no.I.refreshActive(), no.asks, await off.I.refreshActive(), off.asks], [false, 0, false, 0]);
};
check('6.2 asked of the server at most once in ten minutes, kept on this device only', activeCheck);
mutant('6.2a asked again while the answer held is fresh', 'if (row && num(row.at) && Math.abs(t - row.at) < ACTIVE_EVERY) return false;', '', activeCheck);

/* ====================================================================== *
 * 7. the writes
 * ====================================================================== */
const saveCheck = async (src) => {
  const h = load({ src, rows: seed({ policies: [rec('2026-12-24'), HAND] }) });
  const r = await h.I.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 1', start: '2026-12-25', insurer: 'ins1' }) });
  same([r.ok, r.linked, r.record.id, r.record.renews, r.record.premium, r.paper.number], [true, true, 'po-b1-2027-12-24', 'po-b1-2026-12-24', 45000, 'NEW 1']);
  const one = h.writes[0];
  same(one.map((e) => [e.store, e.obj.id]), [['buses', 'b1'], ['policies', 'po-b1-2027-12-24'], ['policies', 'hand-b1']], 'one write: the bus, the record, the mark cleared');
  same(one[0].obj.docs.map((d) => [d.number, d.expiry, !!d.removedAt]), [['AB 12/34', ms('2026-12-24'), false], ['NEW 1', ms('2027-12-24'), false]]);
  same([one[2].obj.on, 'enteredBy' in one[1].obj, h.stores.meta.get('garage').policyInsurer.NEW1, h.kicks], [false, false, 'ins1', 1]);
};
check('7.1 Renew: one write, the old paper kept, the insurer linked, a sync turn asked for', saveCheck);
mutant('7.1a a renewal that does not say what it renews', "if (mode === 'renew') rec.renews = st.record ? st.record.id : null;", '', saveCheck);
const correctCheck = async (src) => {
  const h = load({ src, offline: true, rows: seed({ policies: [rec('2026-12-24', { enteredBy: 'u2', at: 3 })] }) });
  const r = await h.I.save({ mode: 'correct', busId: 'b1', vals: vals({ expiry: '2026-12-25', insurer: 'ins1' }) });
  same([r.ok, r.linked, r.record.correctedFrom, r.record.pdf], [true, false, 'po-b1-2026-12-24', [LINK]]);
  const p = h.written('policies');
  same([p.length, p[1]], [2, { id: 'po-b1-2026-12-24', kind: 'policy', busId: 'b1', _deleted: true, correctedTo: 'po-b1-2026-12-25' }]);
  same(['enteredBy' in p[0], 'at' in p[0]], [false, false], 'the server\'s stamps are never written from here');
};
check('7.2 Correct with another day: the new record, and the old one\'s tombstone with it', correctCheck);
mutant('7.2a the server\'s stamps carried on a correction', 'for (i = 0; i < SERVER_ONLY.length; i++) delete out[SERVER_ONLY[i]];', '', correctCheck);
check('7.3 a save that cannot be made: a code, nothing written', async () => {
  const h = load({ rows: seed() });
  same(await h.I.save({ mode: 'add', busId: 'b1', vals: vals({ number: '' }) }), { ok: false, reason: { code: 'needNumber', field: 'number' } });
  same(await h.I.save({ mode: 'add', busId: 'nobody', vals: vals() }), { ok: false, reason: { code: 'notSaved' } });
  h.failPut = true;
  same(await h.I.save({ mode: 'add', busId: 'b1', vals: vals() }), { ok: false, reason: { code: 'notSaved' } });
  same([h.writes, h.kicks], [[], 0]);
});
const bytesCheck = async (src) => {
  const h = load({ src, rows: seed({ policies: [] }) }), data = 'data:application/pdf;base64,AA';
  await h.I.save({ mode: 'add', busId: 'b1', vals: vals({ doc: { state: 'local', data: data, url: '' } }) });
  same([h.log, h.queue], [['mark', 'putMany', 'queue'], [['policies', 'po-b1-2027-12-24', 'pdf', data]]]);
};
check('7.4 a document still on this phone: marked, then written, then queued', bytesCheck);
mutant('7.4a bytes written with no mark', "if (S && typeof S.markTaken === 'function') S.markTaken(rec, 'pdf', p);", '', bytesCheck);
const officeCheck = async (src) => {
  const cut = { buses: [Object.assign({ _redacted: true }, clone(B1))], meta: [Object.assign({ _redacted: true }, GARAGE)] };
  const h = load({ src, role: 'office', rows: seed(cut) });
  same((await h.I.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 1', insurer: 'ins1' }) })).linked, true);
  const b = h.writes[0][0].obj, g = h.written('meta');
  same([b._redacted, b._insurancePart, g._redacted, g._insurancePart, g.policyInsurer.NEW1], [true, true, true, true, 'ins1']);
  const own = load({ src, rows: seed() });
  await own.I.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 1' }) });
  assert(!('_insurancePart' in own.writes[0][0].obj), 'a whole copy was marked as a part');
};
check('7.5 the office\'s cut copies go as the insurance part, and no other copy is marked so', officeCheck);
mutant('7.5a the office\'s copy sent unmarked', 'if (row._redacted === true) row._insurancePart = true;', '', officeCheck);
check('7.6 an insurer linked, and a new one added by name', async () => {
  const h = load({ rows: seed() });
  same([await h.I.linkInsurer('N 2', 'ins1'), h.stores.meta.get('garage').policyInsurer.N2], [true, 'ins1']);
  await h.I.save({ mode: 'add', busId: 'b1', vals: vals({ insurer: '_new', newInsurer: 'Third Co' }) });
  const g = h.stores.meta.get('garage');
  same([g.insurers.length, g.insurers[1].name, g.policyInsurer['AB12/34'] === g.insurers[1].id], [2, 'Third Co', true]);
});
const lostCheck = async (src) => {
  const said = async (o, v, full) => {
    const h = load(Object.assign({ src, rows: seed() }, o)), put = h.sb.DB.put;
    if (full) h.sb.DB.put = (s, r) => (s === 'meta' ? Promise.reject(new Error('the disk is full')) : put(s, r));
    const r = await h.I.save({ mode: 'renew', busId: 'b1', vals: vals(Object.assign({ number: 'NEW 1' }, v)) });
    return [r.ok, r.linked, r.insurerLost];
  };
  same(await said({}, { insurer: 'ins1' }), [true, true, false], 'saved with it');
  same(await said({}, { insurer: 'ins1' }, true), [true, false, true], 'the garage\'s row could not be written');
  same(await said({ offline: true }, { insurer: 'ins1' }), [true, false, true], 'the signal went between the choice and the save');
  same(await said({ offline: true }, { insurer: '' }), [true, false, false], 'none was chosen');
};
check('7.6b an insurer that was chosen and could not be saved with its policy is said to be so', lostCheck);
mutant('7.6c without a signal, a chosen insurer dropped without a word', 'if (!online || (choice === INS_NEW && !mayAddInsurer())) return Promise.resolve(false);', 'if (!online || (choice === INS_NEW && !mayAddInsurer())) return Promise.resolve(null);', lostCheck);
check('7.7 a document attached to the policy in force: the record, never the bus', async () => {
  const h = load({ rows: seed({ policies: [] }) });
  await h.I.attachDoc('b1', { url: LINK });
  same([h.writes.length, h.written('buses'), h.written('policies').id, h.written('policies').pdf, h.kicks], [1, undefined, 'po-b1-2026-12-24', [LINK], 1]);
});
check('7.8 the two marks: off the road and back, in hand and not', async () => {
  const h = load({ rows: seed() }), w = () => h.written('policies');
  await h.I.markOff('b1', 'other', ' fire ');
  same(w(), { id: 'off-b1', kind: 'off', busId: 'b1', on: true, reason: 'other', otherWhy: 'fire' });
  await h.I.backOn('b1');
  same([w().on, w().reason, w().otherWhy], [false, 'other', 'fire']);
  await h.I.markInHand('b1', ' asked ');
  same(w(), { id: 'hand-b1', kind: 'hand', busId: 'b1', on: true, note: 'asked' });
  await h.I.clearInHand('b1');
  same([w().on, w().note, h.kicks], [false, 'asked', 4]);
  let refused = false;
  try { await h.I.markOff('b1', ''); } catch (e) { refused = true; }
  assert(refused);
});

/* THE PAPER IS WRITTEN BY ONE RULE IN TWO FILES (insure.js says why). Every list of up to three papers made of two
 * numbers, two types, removed or not, with a counter or none, under every save: both files must write the same list. */
const parityCheck = (src) => {
  const h = load({ src });
  const ctx = { window: null, document: { addEventListener() {}, documentElement: { getAttribute: () => null } }, console: { warn() {}, error() {}, log() {}, info() {} },
                setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {}, navigator: { onLine: true }, localStorage: { getItem: () => null }, location: { href: 'http://localhost/v2/' } };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of [['ui', 'icons.js'], ['ui', 'words.js'], ['ui', 'states.js'], ['caps.js'], ['router.js'], ['screens', 'buses.js']]) vm.runInContext(read('v2', ...f), ctx, { filename: f.join('/') });
  assert.strictEqual(typeof ctx.Buses.paperDocsSaved, 'function');
  const kinds = [];
  for (const type of ['Insurance', 'permit']) for (const number of ['A 1', 'B2']) for (const gone of [0, 4]) for (const ver of [undefined, 2]) {
    const d = { type: type, number: number, expiry: 10, photo: 'old' };
    if (gone) { d.removedAt = gone; d.removedBy = 'u9'; }
    if (ver) d.ver = ver;
    kinds.push(d);
  }
  const lists = [[]];
  for (const a of kinds) { lists.push([a]); for (const b of kinds) { lists.push([a, b]); lists.push([a, b, kinds[0]]); } }
  let n = 0;
  for (const list of lists) for (const had of [true, false]) for (const oldNumber of ['A 1', 'b2']) for (const number of ['a 1', 'B2', 'C3']) {
    const o = { word: 'bsPaperIns', oldNumber: oldNumber, had: had, number: number, expiry: 20, photo: 'new', who: 'u1', now: 99 };
    const was = JSON.stringify(list);
    same(h.I.paperDocsSaved(clone(list), o), ctx.Buses.paperDocsSaved(clone(list), o), 'the two files write ' + JSON.stringify(o) + ' onto ' + was + ' differently');
    n++;
  }
  same(h.I.paperDocsSaved(undefined, { had: false, number: 'A', expiry: 1, photo: '' }), [{ type: 'Insurance', number: 'A', expiry: 1, photo: '' }]);
  assert(n > 5000, 'too few lists were tried: ' + n);
};
check('7.9 the Insurance paper is written as v2/screens/buses.js writes it, on every list tried', parityCheck);
mutant('7.9a a paper brought back with its counter as it was', 'if (docs[back].removedAt) next.ver = paperVer(docs[back]) + 1;', '', parityCheck);

/* ====================================================================== *
 * 8. nothing in it draws, and nothing in it is left unheld
 * ====================================================================== */
/* Comments out, then what drawing is made of: HTML, the page, a tag, a class, a word to show. A CSS class is any name
 * with a hyphen in either app's stylesheets, or one of the shared components: a class of one plain word (`on`, `big`)
 * is also an answer's code, so it is not looked for. 'document' in quotes is stateOf's code for a missing one. The same
 * check is in test_v2_claimrules.js. */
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
check('8.1 no innerHTML, document, tag, CSS class or word to show in it', () => same(drawsIn(SRC), []));
check('8.2 that check goes red on each of them', () => {
  assert(CSS_NAMES.size > 200 && CSS_NAMES.has('badge-bad'), 'the stylesheets were not read');
  for (const bad of ['el.innerHTML = x;', 'var d = document.body;', "var h = '<b>' + x;", "var c = 'badge badge-bad';", 'el.className = x;', "var w = 'खत्म';", 'W.register({});']) {
    assert(drawsIn(SRC + '\n' + bad).length, 'not seen: ' + bad);
  }
});
check('8.3 every export is used by a check above', () => {
  assert(KEYS.length > 45, 'the exports were not read');
  same(KEYS.filter((k) => !CALLED.has(k)), []);
});

(async () => {
  for (const [name, fn] of QUEUE) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  if (fails) { console.log('\n' + fails + ' policy rule check(s) failed'); process.exit(1); }
  console.log('\nall policy rule checks pass');
})();
