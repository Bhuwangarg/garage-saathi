/* Tests for v2/ui/policy.js: "is this bus insured" (Policy.stateOf, the one rule), the shared policy form, the one save,
 * the two marks, the policy / renew / add / correct sheets, and what Policies, the walk and Attention read.
 * Frontend slice IN2. Run: node test_v2_policy.js
 *
 * At the repo ROOT, because scripts/run-tests.py discovers test_*.js there and does not recurse.
 *
 * Spec: docs/v2/plan/insurance-tracker-frontend-slices.md (2.2, the IN2 row of section 3),
 * docs/v2/plan/insurance-tracker-ui.md (2.2, 3.2, 3.3, 4, 5.1, 7, 9.1), docs/v2/plan/insurance-tracker-contract.md
 * (4.1, 5.2, 6.1, 8, 12.1).
 *
 * THE CLOCK IS ASIA/KOLKATA, set before anything reads a date and checked below. A day changes form in one place
 * (a record's 'YYYY-MM-DD', a paper's local-midnight ms) and at UTC+5:30 the obvious shortcut, toISOString(), names
 * the day before for every local midnight: only a run in India's zone can catch that.
 *
 * The real files are loaded in a vm context, in index.html's order. Sync is a recorder (no network here), but its
 * markTaken is the REAL one from v2/sync.js (B3), so the mark the written record carries is the one a page writes.
 * EVERY CHECK HAS A MUTANT BESIDE IT: the source loaded again with the line that check covers broken, and the check
 * must fail on that copy (CLAUDE.md: a check that cannot fail is decoration).
 */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
// The policy's rules and writes (insure.js) and its sheets, as one text in index.html's order: a mutant breaks either.
const POLICY = read(V2('insure.js')) + '\n' + read(V2('ui', 'policy.js'));
const CSS = read(V2('ui', 'insurance.css'));
const UI_SPEC = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-ui.md'));

let fails = 0;
const QUEUE = [];
const check = (name, fn) => QUEUE.push([name, fn]);
// Every anchor must be in the source exactly once, so a mutant whose code moved is a failure, not a quiet pass.
function mutate(src, pairs) {
  let out = src;
  for (const [find, repl] of pairs) {
    const n = out.split(find).length - 1;
    if (n !== 1) throw new Error('ANCHOR MOVED: the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
    out = out.replace(find, () => repl);
  }
  return out;
}
function mutant(name, src, pairs, fn) {
  if (typeof pairs[0] === 'string') pairs = [pairs];
  QUEUE.push([name + ' -- MUTANT must fail', async () => {
    const broken = mutate(src, pairs);
    let failed = false;
    try { await fn(broken); } catch (e) { failed = true; }
    assert(failed, 'the check still passes with the source broken: ' + pairs.map((p) => p[0] + '  ->  ' + p[1]).join(' ; '));
  }]);
}
// Objects made inside the vm context have that context's prototypes, so they are compared as JSON.
function same(a, b, msg) { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg); }
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/* ---------- the clock ---------- */
const pad = (n) => (n < 10 ? '0' : '') + n;
const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const NOW = new Date(2026, 11, 14, 10, 0, 0).getTime();        // 14 Dec 2026, 10:00 in Asia/Kolkata
const LATE = new Date(2026, 11, 14, 23, 50, 0).getTime();       // the same day, ten to midnight
const TODAY = '2026-12-14';
const plus = (n) => ymd(new Date(2026, 11, 14 + n).getTime());  // a local day n days from today
const localMs = (day) => new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)).getTime();   // round 9's paper expiry
const DAY = 86400000;

/* ---------- fixtures: made up, no real policy, person or insurer ---------- */
const HEX = '0123456789abcdef0123456789abcdef';
const PDF_URL = '/uploads/' + HEX + '.pdf';
const OLD_PDF = '/uploads/' + 'f'.repeat(32) + '.pdf';
const IMG_URL = '/uploads/' + HEX + '.jpg';
const PHOTO_URL = '/uploads/' + 'a'.repeat(32) + '.jpg';
const PDF_BYTES = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n% test fixture\n%%EOF\n').toString('base64');
const IMG_BYTES = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
const NUMBER = 'AB 12/34';
const USERS = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Vikram' }];
const GARAGE = { key: 'garage', insurers: [{ id: 'ins1', name: 'United India', email: '', cc: [], hours: null }], policyInsurer: { 'AB12/34': 'ins1' } };
const paperAt = (n, o) => Object.assign({ type: 'Insurance', number: NUMBER, expiry: localMs(plus(n)), photo: '' }, o || {});
const busWith = (paper, o) => Object.assign({ id: 'b1', regNo: 'MP09 AB 1234', docs: paper ? [paper] : [] }, o || {});
const rec = (day, o) => Object.assign({ id: 'po-b1-' + day, kind: 'policy', busId: 'b1', number: NUMBER, start: null, expiry: day, premium: 42000,
                                        idv: 1500000, cover: 'comp', pdf: [OLD_PDF], how: 'add', renews: null, correctedFrom: null }, o || {});
const HAND = { id: 'hand-b1', kind: 'hand', busId: 'b1', on: true, note: 'agent asked for quotes', by: 'u2', at: NOW - DAY };
// The device's rows for bus b1: its Insurance paper (with a photo) running out in n days, the record for that term.
function seedOf(o) {
  o = o || {};
  const n = o.n == null ? 10 : o.n;
  return { buses: [busWith(paperAt(n, { photo: PHOTO_URL }))], policies: [rec(plus(n))].concat(o.hand ? [HAND] : []),
           meta: [GARAGE], users: USERS };
}
const vals = (o) => Object.assign({ insurer: '', newInsurer: '', number: '', start: '', expiry: '', premium: '45,000', idv: '', cover: 'comp', doc: null }, o || {});
const insurance = (bus) => bus.docs.filter((d) => String(d.type).toLowerCase() === 'insurance');
const field = (html, k) => { const m = new RegExp('data-po-f="' + k + '"[^>]*?value="([^"]*)"').exec(html); return m ? m[1] : null; };

/* ---------- the real Sync.markTaken (B3), from v2/sync.js, loaded on its own: no network, no tick ---------- */
const REAL_SYNC = (() => {
  const ls = { getItem: () => null, setItem() {}, removeItem() {} };
  const sb = { console: { log() {}, info() {}, warn() {}, error() {} }, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String,
               Error, TypeError, URL, RegExp, setTimeout, clearTimeout, setInterval, clearInterval,
               location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' }, localStorage: ls,
               addEventListener() {}, fetch: () => Promise.reject(new Error('no network in this test')) };
  sb.window = sb; sb.self = sb;
  const ctx = vm.createContext(sb);
  vm.runInContext(read(V2('sync.js')), ctx, { filename: V2('sync.js') });
  return vm.runInContext('Sync', ctx);
})();

/* ---------- the device: an in-memory database that records every write ----------
 * putMany answers on a later turn, as a transaction does, and logs 'putMany' when called and 'putMany-done' when it
 * has landed: the order of markTaken, the write and queuePhoto is read off one event list. */
function fakeDB(h, seed) {
  const KEYS = { buses: 'id', policies: 'id', meta: 'key', users: 'id' };
  const stores = {};
  for (const s of Object.keys(KEYS)) stores[s] = new Map();
  const keyOf = (s, o) => o[KEYS[s]];
  for (const s of Object.keys(seed || {})) for (const r of seed[s]) stores[s].set(keyOf(s, r), clone(r));
  const live = (r) => !!r && !r._deleted;
  return {
    stores,
    row: (s, id) => clone(stores[s].get(id)),
    rows: (s) => [...stores[s].values()].map(clone),
    get(s, id) { const r = stores[s] && stores[s].get(id); return Promise.resolve(live(r) ? clone(r) : null); },
    all(s) { return Promise.resolve(stores[s] ? [...stores[s].values()].filter(live).map(clone) : []); },
    gen: () => h.gen,
    // db.js's putRaw: kept, and nothing on the list to send; it fails if another person's copy was opened since `gen`.
    putRaw(s, o, base, gen) {
      if (gen !== undefined && gen !== h.gen) return Promise.reject(new Error('another copy is open'));
      h.raws.push({ store: s, obj: clone(o), gen }); stores[s].set(keyOf(s, o), clone(o)); return Promise.resolve(o);
    },
    put(s, o) { h.events.push('put:' + s); h.puts.push({ store: s, obj: clone(o) }); stores[s].set(keyOf(s, o), clone(o)); return Promise.resolve(o); },
    putMany(entries) {
      h.events.push('putMany');
      h.putManys.push(clone(entries));
      return new Promise((res, rej) => setImmediate(() => {
        if (h.failPutMany) { h.events.push('putMany-failed'); rej(new Error('the disk is full')); return; }
        for (const e of entries) stores[e.store].set(keyOf(e.store, e.obj), clone(e.obj));
        h.events.push('putMany-done');
        res();
      }));
    },
    patch(s, id, fn) {
      const r = stores[s].get(id);
      if (!live(r)) return Promise.resolve(null);
      const c = clone(r);
      if (fn(c) !== false) { stores[s].set(id, clone(c)); h.events.push('patch:' + s); }
      return Promise.resolve(c);
    }
  };
}
// A sheet's dialog: its listeners kept, so a press on one of its controls can be heard as the dialog hears it (press).
function fakeDialog() {
  const ls = {};
  return { _ls: ls, querySelector: () => null, querySelectorAll: () => [],
           addEventListener(t, fn) { (ls[t] = ls[t] || []).push(fn); },
           removeEventListener(t, fn) { ls[t] = (ls[t] || []).filter((f) => f !== fn); } };
}
// A press on a sheet's control, given the control's attributes as drawn: the click its dialog's own listener gets.
function press(dlg, attrs) {
  const btn = { type: 'button', getAttribute: (k) => (k in attrs ? attrs[k] : null), hasAttribute: (k) => k in attrs,
                setAttribute() {}, removeAttribute() {}, closest: (sel) => (sel === '[data-po]' ? btn : null) };
  for (const fn of (dlg._ls.click || []).slice()) fn({ target: btn });
}
// Every <button> drawn with data-po="<act>", as a map of its attributes.
function buttonsOf(html, act) {
  const out = [], re = /<button\b[^>]*>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = {}, are = /([\w-]+)="([^"]*)"/g;
    let a;
    while ((a = are.exec(m[0]))) attrs[a[1]] = a[2];
    if (attrs['data-po'] === act) out.push(attrs);
  }
  return out;
}
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

const ORDER = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'fmt.js', 'odo.js', 'cost.js', 'seats.js', 'caps.js',
               'router.js', 'claimrules.js', 'ui/claims.js', 'screens/buses.js'];
const SOURCES = {};
for (const f of ORDER) SOURCES[f] = read(V2(f));

function load(o) {
  o = o || {};
  const h = { events: [], puts: [], putManys: [], uploads: [], queued: [], marks: [], sheets: [], toasts: [], refused: {}, shrinks: [],
              reads: 0, offline: !!o.offline, uploadErr: '', uploadAnswer: null, failPutMany: false,
              now: NOW, gen: 7, raws: [], loads: [], redraws: 0, asks: 0, active: o.active || null };
  const db = fakeDB(h, o.seed);
  const html = { lang: 'en', setAttribute() {}, getAttribute() { return null; } };
  function FileReader() { this.result = null; this.onload = null; this.onerror = null; }
  FileReader.prototype.readAsDataURL = function (file) {
    h.reads++;
    const me = this;
    setImmediate(() => { me.result = file.bytes || PDF_BYTES; if (me.onload) me.onload(); });
  };
  const sb = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html, title: '', body: null,
      addEventListener() {}, removeEventListener() {},
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ setAttribute() {}, style: {}, appendChild() {} }),
      head: { appendChild() {} }
    },
    getComputedStyle: () => ({ opacity: '0' }),
    addEventListener() {}, removeEventListener() {},
    setTimeout, clearTimeout,
    requestAnimationFrame: (fn) => setImmediate(fn),
    console: { warn() {}, error() {}, info() {}, log() {} },
    FileReader,
    S: { user: o.user || { id: 'u1', role: 'owner', name: 'Asha' }, route: null, stack: [], cache: { users: USERS } },
    Boot: { density: () => (o.density || 'yard'), replica: () => ({ behind: 0, complete: true }), redraw() { h.redraws++; } },
    Cache: { load: (names) => { h.loads.push(names.slice()); for (const n of names) sb.S.cache[n] = db.rows(n); return Promise.resolve({}); }, sig: () => '' },
    Sync: {
      info: () => ({ status: h.offline ? 'offline' : 'synced', pending: 0, lastError: '', lastSyncAt: NOW - 60000, lastRev: 1, tableMax: 1, notStored: 0 }),
      now: () => h.now,
      uploadPhoto(d) {
        h.events.push('upload'); h.uploads.push(d);
        return Promise.resolve(h.uploadAnswer ? h.uploadAnswer(d) : (/^data:application\/pdf/.test(d) ? PDF_URL : IMG_URL));
      },
      uploadError: () => h.uploadErr,
      markTaken(r, f, d) { h.events.push('markTaken'); h.marks.push([r.id, f]); return REAL_SYNC.markTaken(r, f, d); },
      queuePhoto(store, id, f, d) { h.events.push('queuePhoto'); h.queued.push([store, id, f, d]); return true; },
      photoRefused: (d) => h.refused[d] || '',
      kick() { h.events.push('kick'); }
    },
    V2: {
      openSheet(title, body, opts) { const dlg = fakeDialog(); h.sheets.push({ title, body, opts, dlg }); return dlg; },
      closeSheet() {},
      toast(text, opts) { h.toasts.push({ text, kind: opts && opts.kind }); },
      confirmDialog: () => Promise.resolve(true)
    },
    DB: db
  };
  // GET /insurance/active, as v2/sync.js answers it: { ok, body } | { offline } | { failed }. The route is the server's.
  if (o.active) sb.Sync.insuranceActive = () => { h.asks++; return Promise.resolve().then(() => h.active()); };
  sb.window = sb;
  const ctx = vm.createContext(sb);
  for (const f of ORDER) vm.runInContext(SOURCES[f], ctx, { filename: V2(f) });
  // photos.js puts its own shrinker on V2 (it needs a canvas): the recorder goes back over it, as a page's would run.
  sb.V2.shrinkPhoto = (file, side) => { h.shrinks.push(side); return Promise.resolve(IMG_BYTES); };
  vm.runInContext(o.src || POLICY, ctx, { filename: V2('ui', 'policy.js') });
  return { P: sb.Policy, h, db, sb };
}

/* =====================================================================================================
 * 0. THE CLOCK IS INDIA'S
 * ===================================================================================================== */
check('0. the run is in Asia/Kolkata (UTC+5:30), so a day read through UTC would be the day before', () => {
  assert.strictEqual(new Date(2026, 0, 1).getTimezoneOffset(), -330, 'TZ=Asia/Kolkata took effect');
  assert.strictEqual(new Date(localMs('2027-03-15')).toISOString().slice(0, 10), '2027-03-14', 'the trap this suite exists to catch');
});

/* =====================================================================================================
 * 1. THE STATE OF ONE BUS (contract 4.1.6, UI 2.2)
 * ===================================================================================================== */
const stateCheck = (src) => {
  const { P } = load({ src });
  const at = (n, recs, now) => P.stateOf(busWith(paperAt(n)), recs || [], now || NOW, GARAGE);
  same([at(-1).state, at(-1).days], ['expired', 1], 'a day past its run-out day: expired, 1 day');
  same([at(0).state, at(0).days, at(0).urgent], ['soon', 0, true], 'runs out today: soon, 0 days, urgent');
  same([at(15).state, at(15).urgent], ['soon', true], '15 days: urgent');
  same([at(16).state, at(16).urgent], ['soon', false], '16 days: soon, not urgent');
  same([at(45).state, at(45).days], ['soon', 45], '45 days: still soon');
  same([at(46).state, at(46).days], ['insured', 46], '46 days: insured');
  assert.strictEqual(at(0, [], LATE).days, 0, 'at 23:50 it is still today: days are calendar days');
  assert.strictEqual(at(-1, [], new Date(2026, 11, 14, 0, 5).getTime()).state, 'expired', 'five past midnight, yesterday\'s is past');
  const written = P.stateOf(busWith(paperAt(0, { expiry: TODAY })), [], NOW, GARAGE);
  same([written.state, written.days], ['soon', 0], 'a seeded paper\'s YYYY-MM-DD reads as that same local day');
  assert.strictEqual(P.stateOf(busWith(null), [], NOW, GARAGE).state, 'none', 'no paper: none');
  assert.strictEqual(P.stateOf(busWith(paperAt(100, { removedAt: NOW - 1000 })), [], NOW, GARAGE).state, 'none', 'a removed paper is not in force');
  assert.strictEqual(P.stateOf(busWith(paperAt(100, { type: 'INSURANCE' })), [], NOW, GARAGE).state, 'insured', 'the type is read case-blind');
  const two = busWith(paperAt(-30));
  two.docs.push(paperAt(200, { number: 'NEW 1' }));
  assert.strictEqual(P.stateOf(two, [], NOW, GARAGE).state, 'insured', 'the paper running out last is the one in force');
  const off = { id: 'off-b1', kind: 'off', busId: 'b1', on: true, reason: 'sold' };
  for (const n of [100, 10, -5]) assert.strictEqual(at(n, [off]).state, 'offroad', 'off the road whatever the paper (' + n + ' days)');
  assert.strictEqual(P.stateOf(busWith(null), [off], NOW, GARAGE).state, 'offroad', 'off the road with no paper');
  assert.strictEqual(at(-5, [Object.assign({}, off, { on: false })]).state, 'expired', 'a cleared mark is no mark');
  assert.strictEqual(at(-5, [Object.assign({}, off, { busId: 'b2', id: 'off-b2' })]).state, 'expired', 'another bus\'s mark is not this one\'s');
  assert.strictEqual(at(-5, [off]).detailsMissing, false, 'off the road: nothing is said missing');
};
check('1. stateOf: expired at -1, soon at 0..45 (urgent to 15), insured at 46, none with no paper, offroad whatever the paper', () => stateCheck());
mutant('1a SOON_DAYS 30', POLICY, ['var SOON_DAYS = 45;', 'var SOON_DAYS = 30;'], stateCheck);
mutant('1b URGENT_DAYS 14', POLICY, ['var URGENT_DAYS = 15;', 'var URGENT_DAYS = 14;'], stateCheck);
mutant('1c today counted as expired', POLICY, ["if (d < 0) { st.state = 'expired'; st.days = -d; }", "if (d <= 0) { st.state = 'expired'; st.days = -d; }"], stateCheck);
mutant('1d stateOf ignores the expiry', POLICY, ['var d = daysBetween(dayOf(now), pday);', 'var d = SOON_DAYS + 1;'], stateCheck);
mutant('1e a cleared off-road mark still counts', POLICY, ["if (off && off.on === true) {", "if (off) {"], stateCheck);
mutant('1f a paper\'s day read through UTC (toISOString)', POLICY,
  ["if (num(v)) { var d = new Date(v); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }",
   'if (num(v)) return new Date(v).toISOString().slice(0, 10);'], stateCheck);

/* =====================================================================================================
 * 2. DATES CHANGE FORM IN ONE PLACE; RENEW'S DATES (S9, UI 4.2)
 * ===================================================================================================== */
const dateCheck = (src) => {
  const { P } = load({ src });
  assert.strictEqual(P.idOf('b1', localMs('2027-03-15')), 'po-b1-2027-03-15', 'a paper\'s local midnight names its own day, not the day before');
  assert.strictEqual(P.idOf('b1', '2027-03-15'), 'po-b1-2027-03-15');
  assert.strictEqual(P.idOf('b1', null), null);
  same([P.offId('b1'), P.handId('b1')], ['off-b1', 'hand-b1']);
  same(P.renewDates('2026-03-15'), { start: '2026-03-16', expiry: '2027-03-15' }, '15 Mar 2026 -> 16 Mar 2026 to 15 Mar 2027');
  same(P.renewDates(localMs('2026-03-15')), { start: '2026-03-16', expiry: '2027-03-15' }, 'the same from a paper\'s ms');
  same(P.renewDates('2026-12-31'), { start: '2027-01-01', expiry: '2027-12-31' }, 'over the year end');
  same(P.renewDates('2027-02-28'), { start: '2027-03-01', expiry: '2028-02-29' }, 'into a leap year');
  same(P.renewDates('2028-02-28'), { start: '2028-02-29', expiry: '2029-02-28' }, 'a 29 Feb start runs to 28 Feb');
  assert.strictEqual(P.renewDates(null), null);
};
check('2. idOf names the local day; renewDates: the day after, to a year less a day', () => dateCheck());
mutant('2a a paper\'s day read through UTC', POLICY,
  ["if (num(v)) { var d = new Date(v); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }",
   'if (num(v)) return new Date(v).toISOString().slice(0, 10);'], dateCheck);
mutant('2b renewal runs a full year and a day', POLICY, ['Number(start.slice(8, 10)) - 1));', 'Number(start.slice(8, 10))));'], dateCheck);

/* =====================================================================================================
 * 3. WHICH RECORD (contract 4.1.6 step 3)
 * ===================================================================================================== */
const recordCheck = (src) => {
  const { P } = load({ src });
  const b = busWith(paperAt(30));
  const r = (n, o) => rec(plus(n), Object.assign({ number: 'ab 12/34' }, o || {}));
  let st = P.stateOf(b, [r(40), r(30, { premium: 41000 }), r(20)], NOW, GARAGE);
  same([st.record && st.record.premium, st.oldAppDates], [41000, false], 'the record with the paper\'s day wins, matched by number case- and space-blind');
  st = P.stateOf(b, [r(20), r(40, { premium: 43000 })], NOW, GARAGE);
  same([st.record && st.record.premium, st.oldAppDates, st.state, st.days], [43000, true, 'soon', 30],
       'no record on the paper\'s day: the latest, flagged; the paper\'s date still decides the state');
  st = P.stateOf(b, [r(30, { number: 'typed differently', numberKey: 'AB12/34' })], NOW, GARAGE);
  assert(st.record, 'the server\'s numberKey is the match when the record has one');
  st = P.stateOf(b, [r(30, { number: 'ZZ 9' }), r(30, { _deleted: true }), r(30, { busId: 'b2' }), r(30, { kind: 'hand' })], NOW, GARAGE);
  same([st.record, st.detailsMissing], [null, true], 'another number, a tombstone, another bus, another kind: no record');
};
check('3. the record: same number, the paper\'s day first, else the latest with oldAppDates', () => recordCheck());
mutant('3a oldAppDates never said', POLICY, ['else if (latest) { st.record = latest; st.oldAppDates = true; }', 'else if (latest) { st.record = latest; }'], recordCheck);
mutant('3b the exact day not preferred', POLICY, ['if (pday && terms[i].expiry === pday) { exact = terms[i]; break; }', ''], recordCheck);

/* =====================================================================================================
 * 4. DETAILS MISSING; A PAPER WITH NO RECORD IS NEVER "NONE"
 * ===================================================================================================== */
const missingCheck = (src) => {
  const { P } = load({ src });
  let st = P.stateOf(busWith(paperAt(30, { photo: PHOTO_URL })), [], NOW, GARAGE);
  same([st.state, st.detailsMissing, st.missing], ['soon', true, ['premium']], 'a paper alone (insurer linked, a photo): soon, Details missing, never none');
  st = P.stateOf(busWith(paperAt(-3)), [], NOW, { key: 'garage' });
  same([st.state, st.missing], ['expired', ['insurer', 'document', 'premium']], 'a bare expired paper: all three missing');
  st = P.stateOf(busWith(paperAt(30)), [rec(plus(30))], NOW, GARAGE);
  same([st.detailsMissing, st.insurer && st.insurer.name], [false, 'United India'], 'record with premium and PDF, insurer linked: complete');
  st = P.stateOf(busWith(paperAt(30)), [rec(plus(30))], NOW, { key: 'garage', insurers: GARAGE.insurers });
  same(st.missing, ['insurer'], 'no link: insurer missing (the link lives on the garage row, not the record)');
  st = P.stateOf(busWith(paperAt(30)), [rec(plus(30), { premium: null })], NOW, GARAGE);
  same(st.missing, ['premium']);
};
check('4. Details missing: no insurer link, no document or no premium; a paper with no record is that, never none', () => missingCheck());
mutant('4a a paper with no record not missing its premium', POLICY,
  ["if (!st.record || !num(st.record.premium)) st.missing.push('premium');", "if (st.record && !num(st.record.premium)) st.missing.push('premium');"], missingCheck);

const docStateCheck = (src) => {
  const { P, h } = load({ src });
  const b = busWith(paperAt(30, { photo: IMG_URL }));
  let st = P.stateOf(b, [rec(plus(30))], NOW, GARAGE);
  same([st.doc.type, st.doc.url, st.docState], ['pdf', OLD_PDF, 'sent'], 'the record\'s PDF before the paper\'s photo');
  st = P.stateOf(b, [rec(plus(30), { pdf: [PHOTO_URL] })], NOW, GARAGE);
  same([st.doc.type, st.doc.url, st.docState], ['image', PHOTO_URL, 'sent'], 'a picture on the record is a picture, and before the paper\'s');
  st = P.stateOf(b, [rec(plus(30), { pdf: [] })], NOW, GARAGE);
  same([st.doc.type, st.doc.url, st.docState], ['image', IMG_URL, 'sent'], 'else the paper\'s photo');
  const bytes = [rec(plus(30), { pdf: [PDF_BYTES] })];
  st = P.stateOf(busWith(paperAt(30)), bytes, NOW, GARAGE);
  same([st.docState, st.detailsMissing], ['sending', false], 'bytes still waiting: sending');
  assert(P.stateSentence(st).indexOf('Document still uploading') >= 0, 'and the row says so');
  h.refused[PDF_BYTES] = 'toobig';
  st = P.stateOf(busWith(paperAt(30)), bytes, NOW, GARAGE);
  same([st.docState, st.missing], ['big', ['document']], 'the server\'s 413 on a queued PDF: too large, and as good as no document');
  h.refused[PDF_BYTES] = 'refused';
  st = P.stateOf(busWith(paperAt(30)), bytes, NOW, GARAGE);
  same([st.docState, st.missing], ['failed', ['document']], 'refused otherwise: not sent');
};
check('4.2 the document: the record\'s, picture or PDF, else the paper\'s photo; sending, big (413) and failed told apart', () => docStateCheck());
mutant('4.2b everything on the record taken for a PDF', POLICY, ["return url ? { url: url, type: isPdf(url) ? 'pdf' : 'image' } : null;",
                                                                "return url ? { url: url, type: record && record.pdf && record.pdf[0] ? 'pdf' : 'image' } : null;"], docStateCheck);
mutant('4.2a a 413 shown as a plain failure', POLICY, ["return why === 'toobig' ? 'big' : (why ? 'failed' : 'sending');", "return why ? 'failed' : 'sending';"], docStateCheck);

/* =====================================================================================================
 * 5. A RECORD WHOSE PAPER DID NOT LAND CHANGES NO STATE (contract 5.2: fails closed)
 * ===================================================================================================== */
const noPaperCheck = (src) => {
  const { P } = load({ src });
  const lone = rec(plus(200), { number: 'NEW 1' });
  assert.strictEqual(P.stateOf(busWith(null), [lone], NOW, GARAGE).state, 'none', 'no paper: none, whatever the records say');
  const st = P.stateOf(busWith(paperAt(-3)), [lone], NOW, GARAGE);
  same([st.state, st.record], ['expired', null], 'the old paper still decides: expired, and the new record is not its record');
};
check('5. a po- record with no paper changes no state', () => noPaperCheck());
mutant('5a a record alone makes a bus insured', POLICY, ['if (!paper) return st;', "if (!paper) { if (terms.length) st.state = 'insured'; return st; }"], noPaperCheck);
mutant('5b a record of another number taken', POLICY, ['if (keyOf(terms[i]) !== key) continue;', ''], noPaperCheck);

/* =====================================================================================================
 * 6. THE FORM (UI 3.2, 3.3, 4.2)
 * ===================================================================================================== */
const renewFormCheck = (src) => {
  const { P } = load({ src });
  const b = busWith(paperAt(10));
  const st = P.stateOf(b, [rec(plus(10))], NOW, GARAGE);
  const html = P.formHtml({ mode: 'renew', bus: b, st, garage: GARAGE, online: true, now: NOW, buses: [b] });
  same([field(html, 'idv'), field(html, 'premium'), field(html, 'number')], ['', '', ''], 'Renew: IDV, premium and number empty');
  assert(html.indexOf('IDV falls every year') >= 0 && html.indexOf('15,00,000') >= 0, 'the old IDV is SAID beside the box');
  assert(html.indexOf('Last policy: ₹42,000') >= 0, 'and the old premium');
  const rd = P.renewDates(plus(10));
  same([field(html, 'start'), field(html, 'expiry')], [rd.start, rd.expiry], 'dates worked out from the old policy');
  assert(/<option value="ins1" selected>/.test(html), 'online, the insurer carried over');
  assert(/<option value="comp" selected>/.test(html), 'and the cover');
  assert(!/data-act=/.test(html), 'data-po, never data-act');
  const add = P.formHtml({ mode: 'add', bus: busWith(null), st: P.stateOf(busWith(null), [], NOW, GARAGE), garage: GARAGE, online: true, now: NOW });
  same([field(add, 'number'), field(add, 'expiry'), field(add, 'idv')], ['', '', ''], 'Add: empty');
  assert(/data-po="poSave" aria-disabled="true"/.test(add) && add.indexOf('Type the policy number.') >= 0, 'Save held, with its one reason');
};
check('6. Renew\'s form: IDV and premium never pre-filled, the old figures said; dates and insurer carried', () => renewFormCheck());
mutant('6a the IDV pre-filled on renew', POLICY, ["      v.expiry = rd ? rd.expiry : '';", "      v.expiry = rd ? rd.expiry : ''; v.idv = rec && num(rec.idv) ? String(rec.idv) : '';"], renewFormCheck);

const reasonCheck = (src) => {
  const { P } = load({ src });
  const ok = { insurer: 'ins1', newInsurer: '', number: 'NEW 77', start: plus(1), expiry: plus(365), premium: '1,20,000', idv: '', cover: 'comp' };
  const why = (o) => { const r = P.formReason(Object.assign({}, ok, o), { garage: GARAGE }); return r ? r.id + '/' + r.field : null; };
  assert.strictEqual(why({}), null, 'a whole policy (1,20,000 is whole rupees): Save can be pressed');
  assert.strictEqual(why({ number: '  ' }), 'poNeedNumber/number');
  assert.strictEqual(why({ expiry: '' }), 'poNeedExpiry/expiry');
  assert.strictEqual(why({ expiry: '2027-02-30' }), 'poNeedExpiry/expiry', 'a day that does not exist is no day');
  assert.strictEqual(why({ start: plus(400) }), 'poStartAfter/start');
  assert.strictEqual(why({ premium: '12000.50' }), 'poNeedRupees/premium');
  assert.strictEqual(why({ idv: '-5' }), 'poNeedRupees/idv');
  assert.strictEqual(why({ premium: '100000001' }), 'poNeedRupees/premium', 'over the server\'s ceiling');
  assert.strictEqual(why({ insurer: '_new', newInsurer: '' }), 'meInsNeedName/newInsurer');
  assert.strictEqual(why({ insurer: '_new', newInsurer: 'united  india' }), 'meInsSame/newInsurer');
  assert.strictEqual(why({ insurer: '_new', newInsurer: 'Shriram General' }), null);
  const warns = (o, ctx) => P.formWarnings(Object.assign({}, ok, o), Object.assign({ now: NOW, busId: 'b1' }, ctx || {}))
    .map((x) => x.id + (x.vals && x.vals.reg ? ':' + x.vals.reg : '') + (x.vals && x.vals.n ? ':' + x.vals.n : ''));
  same(warns({}), [], 'a year from tomorrow: nothing said');
  same(warns({ start: plus(-367), expiry: plus(-2) }), ['poPast'], 'already run out');
  same(warns({ expiry: plus(500) }), ['poOddLength:500'], 'that is 500 days of cover');
  same(warns({ expiry: plus(10) }), ['poOddLength:10']);
  const other = busWith(paperAt(30, { number: 'new77' }), { id: 'b2', regNo: 'MP09 ZZ 9' });
  same(warns({}, { buses: [busWith(paperAt(30)), other] }), ['poSameNumber:MP09 ZZ 9'], 'the number on another bus\'s paper in force');
  same(warns({}, { mode: 'renew', oldNumber: 'NEW77' }), ['poSameAsOld'], 'a renewal under the old number');
};
/* An empty box nobody has typed in is not an error (v2-foundation-ui.md 3.3: aria-invalid is the --bad border, for a
 * wrong value). The form opens with Save held and its one reason said, but no box drawn red; a box that holds a wrong
 * value is drawn red at once. What a box becomes after typing or a press of Save is the browser check's
 * (test_v2_insurance_browser.js, check 3). */
const invalidOnOpenCheck = (src) => {
  const { P } = load({ src });
  const inv = (html, k) => new RegExp('data-po-f="' + k + '"[^>]*aria-invalid="true"').test(html);
  const add = P.formHtml({ mode: 'add', bus: busWith(null), st: P.stateOf(busWith(null), [], NOW, GARAGE), garage: GARAGE, online: true, now: NOW });
  assert(add.indexOf('Type the policy number.') >= 0 && /data-po="poSave" aria-disabled="true"/.test(add), 'Save held, its reason said');
  assert(!/aria-invalid="true"/.test(add), 'an empty form opens with no box drawn red');
  const b = busWith(paperAt(10)), st = P.stateOf(b, [rec(plus(10))], NOW, GARAGE);
  const renew = P.formHtml({ mode: 'renew', bus: b, st, garage: GARAGE, online: true, now: NOW, buses: [b] });
  assert(!inv(renew, 'number'), 'Renew opens with its empty number not drawn red');
  const wrong = P.formHtml({ mode: 'add', bus: busWith(null), st: P.stateOf(busWith(null), [], NOW, GARAGE), garage: GARAGE, online: true, now: NOW,
    values: { insurer: 'ins1', newInsurer: '', number: 'NEW 77', start: plus(400), expiry: plus(10), premium: '', idv: '', cover: 'comp', doc: null } });
  assert(inv(wrong, 'start') && wrong.indexOf('It cannot start after it runs out.') >= 0, 'a start after the expiry, already there: drawn red');
};
check('6.4 the form opens with no empty box drawn red; a wrong value already there is', () => invalidOnOpenCheck());
mutant('6.4a an empty box drawn red on open', POLICY, ["function inv(reason, field, v) { return reason && reason.field === field && text(v[field]) ? ' aria-invalid=\"true\"' : ''; }",
  "function inv(reason, field, v) { return reason && reason.field === field ? ' aria-invalid=\"true\"' : ''; }"], invalidOnOpenCheck);

check('6.2 formReason: UI 3.3\'s five in order, the server\'s limits; formWarnings say and never stop', () => reasonCheck());
mutant('6.2a a decimal taken as rupees', POLICY, ['if (!/^\\d+$/.test(t)) return NaN;', 'if (!/^[\\d.]+$/.test(t)) return NaN;'], reasonCheck);
mutant('6.2b a long period not warned', POLICY, ['var ODD_SHORT = 28, ODD_LONG = 400;', 'var ODD_SHORT = 28, ODD_LONG = 600;'], reasonCheck);

check('6.3 formVals: a disabled insurer select is no choice', () => {
  const { P } = load({});
  const v = { insurer: 'ins1', number: ' NEW 77 ', start: '', expiry: plus(300), premium: '', idv: '', cover: 'tp', newInsurer: '' };
  const form = (disabled) => ({ getAttribute: () => '', _poDoc: null,
    querySelector: (sel) => { const m = /data-po-f="(\w+)"/.exec(sel); return m && m[1] in v ? { value: v[m[1]], disabled: m[1] === 'insurer' && disabled } : null; } });
  same([P.formVals(form(false)).insurer, P.formVals(form(false)).cover], ['ins1', 'tp']);
  assert.strictEqual(P.formVals(form(true)).insurer, '', 'offline, the select is disabled: nothing chosen');
});

/* =====================================================================================================
 * 7. OFFLINE: THE INSURER CANNOT BE CHOSEN, AND NOTHING WRITES THE GARAGE ROW (contract 5.2; UI 3.2)
 * ===================================================================================================== */
const offlineCheck = async (src) => {
  const { P, h, db } = load({ src, offline: true, seed: seedOf() });
  const b = db.row('buses', 'b1');
  const st = P.stateOf(b, db.rows('policies'), NOW, GARAGE);
  const html = P.formHtml({ mode: 'renew', bus: b, st, garage: GARAGE, online: false, now: NOW, buses: [b] });
  assert(/<select class="select" data-po-f="insurer" disabled>/.test(html), 'offline, the insurer select is disabled');
  assert(!/<option value="ins1" selected>/.test(html), 'and nothing is shown chosen in it');
  assert(html.indexOf('Choosing the insurer needs a connection') >= 0, 'the caption says why');
  const rd = P.renewDates(plus(10));
  const r = await P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: 'ins1', number: 'NEW 77', start: rd.start, expiry: rd.expiry }), now: NOW });
  same([r.ok, r.linked], [true, false], 'saved on the device, no link');
  assert.strictEqual(h.puts.filter((p) => p.store === 'meta').length, 0, 'offline, the garage row is not written');
  same(db.row('meta', 'garage').policyInsurer, GARAGE.policyInsurer, 'the link list as it was');
  const after = P.stateOf(db.row('buses', 'b1'), db.rows('policies'), NOW, db.row('meta', 'garage'));
  same([after.paper.number, after.detailsMissing, after.missing.indexOf('insurer') >= 0], ['NEW 77', true, true], 'so the new policy says Details missing');
};
check('7. offline: the insurer select disabled, the save writes no garage row, Details missing until chosen online', () => offlineCheck());
mutant('7a the link written offline', POLICY, ["if (!online || !choice || choice === INS_NK || !text(number)) return Promise.resolve(false);",
                                                "if (!choice || choice === INS_NK || !text(number)) return Promise.resolve(false);"], offlineCheck);

const onlineLinkCheck = async (src) => {
  let t = load({ src, seed: seedOf() });
  const rd = t.P.renewDates(plus(10));
  let r = await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: 'ins1', number: 'NEW 77', start: rd.start, expiry: rd.expiry }), now: NOW });
  same([r.ok, r.linked], [true, true]);
  const metas = t.h.puts.filter((p) => p.store === 'meta');
  assert.strictEqual(metas.length, 1, 'online, ONE write of the garage row (Claim.writeGarage)');
  same(metas[0].obj.policyInsurer, { 'AB12/34': 'ins1', 'NEW77': 'ins1' }, 'the new number linked, the old link kept');
  assert(t.h.events.indexOf('put:meta') > t.h.events.indexOf('putMany-done'), 'after the policy\'s own write');
  assert(!('insurer' in t.h.putManys[0][1].obj), 'never a copy of the insurer on the record');
  t = load({ src, seed: seedOf() });
  await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: '_new', newInsurer: 'Shriram General', number: 'NEW 88', start: rd.start, expiry: rd.expiry }), now: NOW });
  const g = t.db.row('meta', 'garage');
  same([g.insurers.length, g.insurers[1].name, g.insurers[1].email], [2, 'Shriram General', ''], 'a new insurer added by name only');
  assert.strictEqual(g.policyInsurer.NEW88, g.insurers[1].id, 'and the number linked to it');
  t = load({ src, seed: seedOf() });
  await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: '_nk', number: 'NEW 99', start: rd.start, expiry: rd.expiry }), now: NOW });
  assert.strictEqual(t.h.puts.filter((p) => p.store === 'meta').length, 0, '"Not known yet" writes no link');
};
check('7.2 online: the link written once through writeGarage; a new insurer by name; Not known yet writes nothing', () => onlineLinkCheck());

/* =====================================================================================================
 * 8. A RENEWAL IS ONE WRITE: THE BUS, THE NEW TERM, IN HAND CLEARED; THE OLD PAPER STAYS (contract 5.2)
 * ===================================================================================================== */
const renewCheck = async (src) => {
  const { P, h, db } = load({ src, seed: seedOf({ hand: true }) });
  const rd = P.renewDates(plus(10));
  const r = await P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: 'ins1', number: 'NEW 77', start: rd.start, expiry: rd.expiry, premium: '45,000', idv: '14,00,000' }), now: NOW });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(h.putManys.length, 1, 'ONE DB.putMany');
  assert.strictEqual(h.puts.filter((p) => p.store === 'buses' || p.store === 'policies').length, 0, 'no second write of the bus or a record');
  const e = h.putManys[0];
  same(e.map((x) => x.store + ':' + x.obj.id), ['buses:b1', 'policies:po-b1-' + rd.expiry, 'policies:hand-b1'], 'the bus, the new term, in hand cleared');
  const nb = e[0].obj, nr = e[1].obj, hand = e[2].obj;
  const ins = insurance(nb);
  const old = ins.filter((d) => d.number === NUMBER)[0], neu = ins.filter((d) => d.number === 'NEW 77')[0];
  assert(ins.length === 2 && old && neu, 'the old paper and the new one');
  assert(!old.removedAt, 'the old paper is NOT marked removed: it is history');
  assert.strictEqual(old.photo, PHOTO_URL, 'and keeps its photo');
  assert.strictEqual(neu.expiry, localMs(rd.expiry), 'the new paper runs out at the local midnight of the record\'s day');
  assert.strictEqual(neu.photo, '', 'no document attached: none on the paper');
  same([nr.kind, nr.busId, nr.number, nr.start, nr.expiry, nr.premium, nr.idv, nr.cover, nr.how, nr.renews, nr.correctedFrom],
       ['policy', 'b1', 'NEW 77', rd.start, rd.expiry, 45000, 1400000, 'comp', 'renew', 'po-b1-' + plus(10), null], 'the record');
  same(nr.pdf, [], 'the old term\'s PDF is not carried to the new one');
  for (const k of ['numberKey', 'enteredBy', 'enteredAt', 'changedBy', 'changedAt']) assert(!(k in nr), 'never written from the device: ' + k);
  same([hand.kind, hand.on, hand.note, 'by' in hand, 'at' in hand], ['hand', false, 'agent asked for quotes', false, false], 'in hand cleared, its note kept, no by/at');
  const st = P.stateOf(db.row('buses', 'b1'), db.rows('policies'), NOW, db.row('meta', 'garage'));
  same([st.state, st.paper.number, st.record.id, st.inHand], ['insured', 'NEW 77', 'po-b1-' + rd.expiry, null], 'the bus reads insured on the new term');
  assert(h.events.lastIndexOf('kick') > h.events.indexOf('putMany-done'), 'a sync turn after the write');
};
check('8. renewal: one putMany of bus + new po- record + hand on:false; the old paper not removed', () => renewCheck());
mutant('8a the old paper marked removed on renew', POLICY,
  [["oldNumber: correcting ? text(st.paper.number) : ''", "oldNumber: st.paper ? text(st.paper.number) : ''"], ['had: correcting, number: number', 'had: !!st.paper, number: number']], renewCheck);
mutant('8b in hand left on', POLICY, ["if (mode !== 'correct' && hand && hand.on === true) {", 'if (false) {'], renewCheck);

check('8.2 a write that fails is said, and nothing after it runs', async () => {
  const { P, h } = load({ seed: seedOf() });
  h.failPutMany = true;
  const rd = P.renewDates(plus(10));
  const r = await P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: 'ins1', number: 'NEW 77', start: rd.start, expiry: rd.expiry, doc: { type: 'pdf', data: PDF_BYTES, state: 'local' } }), now: NOW });
  same([r.ok, r.reason && r.reason.id], [false, 'poNotSaved']);
  same([h.queued.length, h.puts.length], [0, 0], 'no queued bytes, no garage write');
  const bad = await P.save({ mode: 'renew', busId: 'b1', vals: vals({ number: '', expiry: rd.expiry }), now: NOW });
  same([bad.ok, bad.reason.id, h.putManys.length], [false, 'poNeedNumber', 1], 'what the form refuses is never written');
});

/* =====================================================================================================
 * 9. EVERY DOCUMENT GOES ON THE RECORD, A PICTURE AS A PDF DOES
 * CHANGED ON PURPOSE, insurance-tracker owner answers (3, 15 Dec 2026): a picture used to go on the bus's Insurance
 * paper, which every login is sent. Now no document is ever written there.
 * ===================================================================================================== */
const routeCheck = async (src) => {
  const live = (bus) => insurance(bus).filter((d) => !d.removedAt);
  let t = load({ src, seed: seedOf({ n: 30 }) });
  let r = await t.P.save({ mode: 'correct', busId: 'b1', vals: vals({ number: NUMBER, expiry: plus(30), premium: '42000', idv: '1500000',
                                                                       doc: { type: 'pdf', url: PDF_URL, state: 'sent', name: 'policy.pdf', size: 120000 } }), now: NOW });
  assert(r.ok);
  let e = t.h.putManys[0];
  same(live(e[0].obj).map((d) => d.photo), [PHOTO_URL], 'a PDF never goes on the paper\'s photo: the photo as it was');
  same(e[1].obj.pdf, [PDF_URL], 'it goes on the record');
  t = load({ src, seed: seedOf() });
  const rd = t.P.renewDates(plus(10));
  await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 77', start: rd.start, expiry: rd.expiry, doc: { type: 'pdf', url: PDF_URL, state: 'sent' } }), now: NOW });
  e = t.h.putManys[0];
  same([insurance(e[0].obj).filter((d) => d.number === 'NEW 77')[0].photo, e[1].obj.pdf], ['', [PDF_URL]], 'renewed with a PDF: the new paper has no photo');
  t = load({ src, seed: seedOf({ n: 30 }) });
  await t.P.save({ mode: 'correct', busId: 'b1', vals: vals({ number: NUMBER, expiry: plus(30), doc: { type: 'image', url: IMG_URL, state: 'sent' } }), now: NOW });
  e = t.h.putManys[0];
  same([live(e[0].obj).map((d) => d.photo), e[1].obj.pdf], [[PHOTO_URL], [IMG_URL]], 'a picture: on the record, the paper\'s photo as it was');
  t = load({ src, seed: seedOf() });
  await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 77', start: rd.start, expiry: rd.expiry, doc: { type: 'image', url: IMG_URL, state: 'sent' } }), now: NOW });
  e = t.h.putManys[0];
  same([insurance(e[0].obj).filter((d) => d.number === 'NEW 77')[0].photo, e[1].obj.pdf], ['', [IMG_URL]], 'renewed with a picture: the new paper has no photo');
  // A picture still uploading when Save is pressed: its bytes on the record, marked and queued, and nothing on the bus.
  t = load({ src, seed: seedOf() });
  await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 77', start: rd.start, expiry: rd.expiry,
                                                            doc: { type: 'image', data: IMG_BYTES, url: '', state: 'sending', pending: Promise.resolve(IMG_URL) } }), now: NOW });
  await settle();
  same([t.h.putManys[0][1].obj.pdf, t.h.queued.map((q) => q[0] + '.' + q[2]), t.h.events.filter((x) => /^(put|patch):buses/.test(x)).length], [[IMG_BYTES], ['policies.pdf'], 0],
       'a picture saved while it uploads waits in the queue, on the record');
  assert(JSON.stringify(t.db.row('buses', 'b1')).indexOf('data:') < 0 && JSON.stringify(t.db.row('buses', 'b1')).indexOf(IMG_URL) < 0, 'and is nowhere on the bus');
  t = load({ src, seed: seedOf({ n: 30 }) });
  await t.P.save({ mode: 'correct', busId: 'b1', vals: vals({ number: NUMBER, expiry: plus(30), doc: { type: 'pdf', data: PDF_BYTES, state: 'big', mb: '3.4' } }), now: NOW });
  same([t.h.putManys[0][1].obj.pdf, t.h.marks.length, t.h.queued.length], [[OLD_PDF], 0, 0], 'a document refused as too large is not saved');
};
check('9. a PDF or a picture saved -> record.pdf = [it], the paper\'s photo as it was', () => routeCheck());
mutant('9a a PDF written to paper.photo', POLICY, ['expiry: msOf(expiry), photo: kept, who: who', "expiry: msOf(expiry), photo: doc && doc.type === 'pdf' && doc.url ? doc.url : kept, who: who"], routeCheck);
mutant('9b a picture written to the Insurance paper', POLICY, ['expiry: msOf(expiry), photo: kept, who: who', "expiry: msOf(expiry), photo: doc && doc.type === 'image' && doc.url ? doc.url : kept, who: who"], routeCheck);
mutant('9d a picture left off the record', POLICY, ["      if (doc) {\n        rec.pdf = [doc.url || doc.data];", "      if (doc && doc.type === 'pdf') {\n        rec.pdf = [doc.url || doc.data];"], routeCheck);
mutant('9c a too-large document saved', POLICY, ["doc.state !== 'big' && ", ''], routeCheck);

/* The sheet's own attach control, pressed as a person presses it: a file chosen in the dialog. */
const attachCheck = async (src) => {
  const choose = async (t, file) => {
    const s = t.h.sheets[t.h.sheets.length - 1];
    const input = { type: 'file', files: [file], value: 'x', getAttribute: (k) => (k === 'name' ? 'poAttach' : null), hasAttribute: () => false, closest: () => null };
    for (const fn of (s.dlg._ls.change || []).slice()) fn({ type: 'change', target: input });
    await settle(); await settle();
  };
  const PIC = { name: 'p.jpg', type: 'image/jpeg', size: 900000 };
  let t = load({ src, seed: { buses: [busWith(paperAt(30))], policies: [rec(plus(30), { pdf: [] })], meta: [GARAGE], users: USERS } });
  await t.P.open('b1');
  assert(/name="poAttach"/.test(t.h.sheets[0].body), 'a policy with no document: Attach');
  await choose(t, PIC);
  same(t.h.putManys.map((m) => m.map((e) => e.store + ':' + e.obj.id)), [['policies:po-b1-' + plus(30)]], 'one write, the record, and the bus not written');
  same([t.db.row('policies', 'po-b1-' + plus(30)).pdf, t.db.row('buses', 'b1').docs[0].photo], [[IMG_URL], ''], 'the picture is the record\'s');
  // A paper with no record: one is made from it. Offline: the picture waits on it, marked and queued.
  t = load({ src, offline: true, seed: { buses: [busWith(paperAt(30))], policies: [], meta: [GARAGE], users: USERS } });
  await t.P.open('b1');
  await choose(t, PIC);
  const made = t.db.row('policies', 'po-b1-' + plus(30));
  same([made && made.pdf, made && made.number, t.h.marks, t.h.queued.map((q) => q[1])], [[IMG_BYTES], NUMBER, [['po-b1-' + plus(30), 'pdf']], ['po-b1-' + plus(30)]],
       'offline, on a record made from the paper, marked and queued');
  same(t.h.putManys[0].map((e) => e.store), ['policies'], 'and the bus not written');
  // The live papers have no number, and a record cannot be made without one: said, with no control that would fail.
  t = load({ src, seed: { buses: [busWith(paperAt(30, { number: '' }))], policies: [], meta: [GARAGE], users: USERS } });
  await t.P.open('b1');
  assert(!/name="poAttach"/.test(t.h.sheets[0].body) && t.h.sheets[0].body.indexOf('first fill in the number and the date') >= 0, 'no number: what to do first, and no Attach');
};
check('9.2 attached on the policy sheet: a picture goes on the record, made from the paper if need be; the bus is not written', () => attachCheck());
mutant('9.2a the attached picture put on the paper too', POLICY, ['return Promise.resolve(D.putMany([{ store: STORE, obj: rec }]))',
  'var b2 = copy(bus); b2.docs = copy(bus.docs); b2.docs[0] = copy(bus.docs[0]); b2.docs[0].photo = doc.url || doc.data; return Promise.resolve(D.putMany([{ store: STORE, obj: rec }, { store: \'buses\', obj: b2 }]))'], attachCheck);
mutant('9.2b Attach drawn where no record can be made', POLICY, ["(canAttach(st) ? attachHtml('poDocAttach', 'poAttach')", "(true ? attachHtml('poDocAttach', 'poAttach')"], attachCheck);

/* One document at a time: correcting a policy whose document still waits offers nothing to attach over it. */
const waitsCheck = (src) => {
  const { P } = load({ src });
  const b = busWith(paperAt(30)), form = (pdf, o) => P.formHtml(Object.assign({ mode: 'correct', bus: b, st: P.stateOf(b, [rec(plus(30), { pdf })], NOW, GARAGE), garage: GARAGE, online: true, now: NOW, buses: [b] }, o));
  const waiting = form([IMG_BYTES]), there = form([IMG_URL]);
  assert(waiting.indexOf('Document still uploading') >= 0 && !/name="poDoc"/.test(waiting), 'still uploading: said, and no attach control');
  assert(/name="poDoc"/.test(there) && there.indexOf('Document still uploading') < 0, 'uploaded: it can be replaced');
};
check('9.3 correcting while the document is still uploading: it says so and offers no second one', () => waitsCheck());
mutant('9.3a a second document offered over one that waits', POLICY, ["var waits = mode === 'correct' && st.docState === 'sending' && !v.doc;", 'var waits = false;'], waitsCheck);

/* =====================================================================================================
 * 10. A CORRECTION THAT MOVES THE EXPIRY: A NEW RECORD, THEN A TOMBSTONE NAMING IT, IN ONE WRITE (decision 2)
 * ===================================================================================================== */
const correctCheck = async (src) => {
  const { P, h } = load({ src, seed: seedOf({ n: 30, hand: true }) });
  const oldId = 'po-b1-' + plus(30), newId = 'po-b1-' + plus(35);
  const r = await P.save({ mode: 'correct', busId: 'b1', vals: vals({ number: NUMBER, start: plus(-330), expiry: plus(35), premium: '42,000', idv: '15,00,000' }), now: NOW });
  assert(r.ok);
  assert.strictEqual(h.putManys.length, 1, 'the new record and the tombstone in ONE write');
  const e = h.putManys[0];
  same(e.map((x) => x.store + ':' + x.obj.id), ['buses:b1', 'policies:' + newId, 'policies:' + oldId],
       'the replacement before the tombstone; a correction leaves in hand alone');
  same([e[1].obj.correctedFrom, e[1].obj.how, e[1].obj.cover, e[1].obj.pdf], [oldId, 'correct', 'comp', [OLD_PDF]], 'the document carried when none is attached');
  same(e[2].obj, { id: oldId, kind: 'policy', busId: 'b1', _deleted: true, correctedTo: newId }, 'the tombstone names its replacement');
  same(insurance(e[0].obj).map((d) => [d.number, d.expiry, !!d.removedAt, d.photo]), [[NUMBER, localMs(plus(35)), false, PHOTO_URL]],
       'the paper corrected in place, its photo kept');
  const t2 = load({ src, seed: seedOf({ n: 30 }) });
  await t2.P.save({ mode: 'correct', busId: 'b1', vals: vals({ number: NUMBER, expiry: plus(30), premium: '43000' }), now: NOW });
  same(t2.h.putManys[0].map((x) => x.obj.id), ['b1', oldId], 'the same day: the same record, no tombstone');
  assert.strictEqual(t2.h.putManys[0][1].obj.premium, 43000);
  const t3 = load({ src, seed: seedOf({ n: 30 }) });
  await t3.P.save({ mode: 'correct', busId: 'b1', vals: vals({ number: 'AB 12/35', expiry: plus(30) }), now: NOW });
  const docs = insurance(t3.h.putManys[0][0].obj);
  same(docs.map((d) => [d.number, !!d.removedAt]), [[NUMBER, true], ['AB 12/35', false]], 'a typo in the number: round 9\'s changed number');
};
check('10. correction moving the expiry: new po- record then tombstone with correctedTo, one putMany', () => correctCheck());
mutant('10a the tombstone written first', POLICY, ['      if (tomb) entries.push({ store: STORE, obj: tomb });', '      if (tomb) entries.splice(1, 0, { store: STORE, obj: tomb });'], correctCheck);
mutant('10b no tombstone', POLICY, ['      if (tomb) entries.push({ store: STORE, obj: tomb });', ''], correctCheck);

/* =====================================================================================================
 * 11. THE PDF'S BYTES: MARKED IN THE WRITE, QUEUED ONLY AFTER IT (B3's seam; contract 8)
 * ===================================================================================================== */
const seamCheck = async (src) => {
  const { P, h } = load({ src, offline: true, seed: seedOf() });
  const rd = P.renewDates(plus(10));
  const id = 'po-b1-' + rd.expiry;
  const r = await P.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 77', start: rd.start, expiry: rd.expiry,
                                                                     doc: { type: 'pdf', data: PDF_BYTES, url: '', state: 'local', name: 'p.pdf', size: 60 } }), now: NOW });
  assert(r.ok);
  const at = (ev) => h.events.indexOf(ev);
  assert(at('markTaken') >= 0, 'Sync.markTaken is called for the bytes: ' + h.events.join(' '));
  assert(at('markTaken') < at('putMany'), 'markTaken BEFORE DB.putMany, so the write carries the mark: ' + h.events.join(' '));
  assert(at('putMany-done') >= 0 && at('putMany-done') < at('queuePhoto'), 'queued only after the write landed: ' + h.events.join(' '));
  same(h.marks, [[id, 'pdf']], 'on the po- record\'s pdf');
  const written = h.putManys[0][1].obj;
  same(written.pdf, [PDF_BYTES], 'the bytes on the record while they wait');
  assert(written._unsent && Array.isArray(written._unsent.pdf) && written._unsent.pdf.length === 1, 'MARKED as this phone\'s in the same write (the real markTaken)');
  same(h.queued, [['policies', id, 'pdf', PDF_BYTES]], 'then put on the waiting list');
  const t2 = load({ src, seed: seedOf() });
  await t2.P.save({ mode: 'renew', busId: 'b1', vals: vals({ number: 'NEW 77', start: rd.start, expiry: rd.expiry, doc: { type: 'pdf', url: PDF_URL, state: 'sent' } }), now: NOW });
  same([t2.h.marks.length, t2.h.queued.length], [0, 0], 'a link: nothing to mark or queue');
};
check('11. an offline PDF: markTaken on the record inside the same putMany, queuePhoto only after it', () => seamCheck());
mutant('11a markTaken skipped', POLICY, ["if (S && typeof S.markTaken === 'function') S.markTaken(rec, 'pdf', p);", ''], seamCheck);
mutant('11b markTaken after queuePhoto', POLICY,
  [['      var bytes = markBytes(rec);\n      entries.push({ store: STORE, obj: rec });',
    "      var bytes = rec.pdf[0] && String(rec.pdf[0]).slice(0, 5) === 'data:' ? rec.pdf[0] : null;\n      entries.push({ store: STORE, obj: rec });"],
   ['queueBytes(id, bytes);', 'queueBytes(id, bytes); markBytes(rec);']], seamCheck);
mutant('11c queued before the write', POLICY,
  [['queueBytes(id, bytes);', ''],
   ['      return Promise.resolve(D.putMany(entries)).then(function () {', '      queueBytes(id, bytes);\n      return Promise.resolve(D.putMany(entries)).then(function () {']], seamCheck);

/* =====================================================================================================
 * 12. THE DOCUMENT, CHOSEN (UI 3.2 part 6; contract 8, 12.1)
 * ===================================================================================================== */
const docCheck = async (src) => {
  const { P, h } = load({ src });
  const big = await P.takeDoc({ name: 'policy.pdf', type: 'application/pdf', size: 3100000 });
  same([big.state, big.mb, h.reads, h.uploads.length], ['big', '3.1', 0, 0], 'a 3.1 MB PDF refused on the device, never read, never sent');
  const ok = await P.takeDoc({ name: 'policy.pdf', type: 'application/pdf', size: 2900000 });
  same([ok.type, ok.state, ok.url, h.reads, h.shrinks.length], ['pdf', 'sent', PDF_URL, 1, 0], 'a 2.9 MB PDF read and sent as it is, never made smaller');
  h.uploadAnswer = () => null; h.uploadErr = 'toobig';
  const refused = await P.takeDoc({ name: 'p.pdf', type: 'application/pdf', size: 2000000 });
  same([refused.state, refused.mb], ['big', '2.0'], 'the server\'s 413 is final: too large');
  h.uploadErr = 'storage';
  const storage = await P.takeDoc({ name: 'p.pdf', type: 'application/pdf', size: 2000 });
  same([storage.state, storage.data.slice(0, 20)], ['local', 'data:application/pdf'], 'any other failure: the PDF waits for the queue');
  h.uploadAnswer = null; h.uploadErr = ''; h.offline = true;
  const n = h.uploads.length;
  const local = await P.takeDoc({ name: 'p.pdf', type: 'application/pdf', size: 2000 });
  same([local.state, h.uploads.length], ['local', n], 'offline: not tried, kept for the queue');
  const pic = await P.takeDoc({ name: 'p.jpg', type: 'image/jpeg', size: 6000000 });
  // CHANGED ON PURPOSE, insurance-tracker owner answers (3): its place is the record, where the queue reaches.
  same([pic.type, pic.state, pic.data, h.uploads.length], ['image', 'local', IMG_BYTES, n], 'offline, a picture is kept for the queue, as a PDF is');
  h.offline = false;
  const img = await P.takeDoc({ name: 'p.jpg', type: 'image/jpeg', size: 6000000 });
  same([img.type, img.state, img.url, h.shrinks[h.shrinks.length - 1]], ['image', 'sent', IMG_URL, 1400], 'a 6 MB picture is made small (1,400 px), not refused');
  same(P.DOC_MAX_MB, 3, 'contract 12.1: 3 MB');
};
check('12. takeDoc: a 3.1 MB PDF refused before reading; 413 final; a PDF never shrunk; a picture shrunk and sent', () => docCheck());
mutant('12c a picture offline not kept', POLICY, ["      doc.state = 'local';            // it waits in the queue (contract 8), a picture as a PDF does",
                                                  "      doc.state = doc.type === 'pdf' ? 'local' : 'failed';"], docCheck);
mutant('12a DOC_MAX_MB raised', POLICY, ['var DOC_MAX_MB = 3;', 'var DOC_MAX_MB = 4;'], docCheck);
mutant('12b a 413 treated as offline', POLICY, ["if (why === 'toobig') { doc.state = 'big'; doc.mb = mbOf(doc.size); }", "if (false) { doc.state = 'big'; }"], docCheck);

/* =====================================================================================================
 * 13. WHAT ATTENTION, THE WALK AND THE REGISTER READ (UI 2.1, 3, 5.1)
 * ===================================================================================================== */
function fleet() {
  const b = (id, reg, paper) => ({ id, regNo: reg, docs: paper ? [Object.assign(paper, { number: 'N-' + id })] : [] });
  return {
    buses: [b('b1', 'MP09 A 1', paperAt(-60)), b('b2', 'MP09 A 2', paperAt(-61)), b('b3', 'MP09 A 3', null), b('b4', 'MP09 A 4', paperAt(10)),
            b('b5', 'MP09 A 5', paperAt(30)), b('b6', 'MP09 A 6', paperAt(100)), b('b7', 'MP09 A 7', paperAt(-5)), b('b8', 'MP09 A 8', paperAt(-3)),
            { id: 'b9', regNo: 'MP09 A 9', docs: [], _deleted: true }],
    policies: [{ id: 'off-b7', kind: 'off', busId: 'b7', on: true, reason: 'scrapped' },
               { id: 'hand-b8', kind: 'hand', busId: 'b8', on: true, note: '', by: 'u2', at: NOW - 3600000 }],
    meta: [GARAGE], users: USERS
  };
}
const attentionCheck = (src) => {
  const { P } = load({ src });
  const f = fleet();
  same(P.attentionItems((s) => f[s] || [], NOW), [
    { kind: 'expired', busId: 'b1', reg: 'MP09 A 1', days: 60, inHand: null },
    { kind: 'urgent', busId: 'b4', reg: 'MP09 A 4', days: 10, inHand: null },
    { kind: 'soon', busId: 'b5', reg: 'MP09 A 5', days: 30, inHand: null },
    { kind: 'expired', busId: 'b8', reg: 'MP09 A 8', days: 3, inHand: { name: 'Vikram', at: NOW - 3600000 } },
    { kind: 'none', count: 2, a: 1, b: 1 }
  ], 'lapsed 60 days: its own row; 61 days and no policy at all: one counted row; off the road and insured: nothing');
};
check('13. attentionItems: expired up to SAFETY_DAYS on its own, 61 days counted with none, offroad out', () => attentionCheck());
mutant('13a SAFETY_DAYS dropped', POLICY, ['var SAFETY_DAYS = 60;', 'var SAFETY_DAYS = 100000;'], attentionCheck);
mutant('13b 60 days counted with none', POLICY, ['st.days <= SAFETY_DAYS', 'st.days < SAFETY_DAYS'], attentionCheck);

const listCheck = (src) => {
  const { P } = load({ src });
  const f = fleet();
  const rd = (s) => f[s] || [];
  same(P.walkList(rd, NOW), ['b1', 'b2', 'b8', 'b3'], 'the walk: expired by registration, then none; off the road and a deleted bus left out');
  const l = P.listOf(rd, NOW);
  same(l.counts, { expired: 3, none: 1, soon: 2, insured: 1, offroad: 1 });
  same(l.sections.map((s) => s.key + ':' + s.rows.map((x) => x.bus.id).join(',')),
       ['expired:b2,b1,b8', 'none:b3', 'soon:b4,b5', 'insured:b6', 'offroad:b7'], 'expired longest first; soon and insured nearest first');
};
check('13.2 walkList and listOf: the order the walk and the register read', () => listCheck());
mutant('13.2a the walk takes a bus off the road', POLICY,
  ["else if (all[i].st.state === 'none') none.push(all[i]);", "else if (all[i].st.state === 'none' || all[i].st.state === 'offroad') none.push(all[i]);"], listCheck);

/* =====================================================================================================
 * 14. THE ROW'S WORDS (UI 2.2)
 * ===================================================================================================== */
const sentenceCheck = (src) => {
  const { P } = load({ src });
  const bare = { key: 'garage', insurers: [] };
  let st = P.stateOf(busWith(paperAt(30)), [], NOW, bare);
  assert.strictEqual(P.stateSentence(st), 'Runs out 13 Jan 2027, in 30 days · Insurer not known · Details missing');
  st = P.stateOf(busWith(paperAt(-1)), [rec(plus(-1))], NOW, GARAGE);
  assert.strictEqual(P.stateSentence(st), 'Expired 13 Dec 2026, 1 day ago · United India');
  st = P.stateOf(busWith(paperAt(0)), [rec(plus(0)), HAND], NOW, GARAGE);
  assert.strictEqual(P.stateSentence(st), 'Runs out today · United India · In hand: Vikram, since 13 Dec 2026');
  assert(P.stateSentence(st, { html: true }).indexOf('<span class="po-hand">In hand: Vikram') >= 0, 'in html, the in-hand part in .po-hand');
  st = P.stateOf(busWith(paperAt(-5)), [{ id: 'off-b1', kind: 'off', busId: 'b1', on: true, reason: 'other', otherWhy: 'With the leasing firm' }], NOW, GARAGE);
  assert.strictEqual(P.stateSentence(st), 'Not on the road: With the leasing firm');
  assert(/badge-bad[^>]*>10 days</.test(P.badgeHtml(P.stateOf(busWith(paperAt(10)), [], NOW, GARAGE))), 'urgent: a bad badge with the days');
  assert(/badge-warn[^>]*>30 days</.test(P.badgeHtml(P.stateOf(busWith(paperAt(30)), [], NOW, GARAGE))), 'soon: a warn badge');
  assert(/badge-warn[^>]*>None</.test(P.badgeHtml(P.stateOf(busWith(null), [], NOW, GARAGE))), 'none: a warn badge');
};
check('14. stateSentence and badgeHtml: UI 2.2\'s words in its order', () => sentenceCheck());
mutant('14a urgent drawn as warn', POLICY, ["(st.urgent ? 'badge-bad' : 'badge-warn')", "'badge-warn'"], sentenceCheck);

/* =====================================================================================================
 * 15. THE SHEETS (UI 4)
 * ===================================================================================================== */
const sheetCheck = async (src) => {
  let t = load({ src, seed: seedOf({ n: 10 }) });
  await t.P.open('b1');
  assert.strictEqual(t.h.sheets.length, 1, 'the policy sheet');
  const s = t.h.sheets[0];
  assert.strictEqual(s.title, 'Insurance: MP09 AB 1234');
  assert(s.body.indexOf('data-sheet="policy" data-bus="b1"') >= 0);
  assert(s.body.indexOf('data-po="poRenew"') >= 0, 'a policy running out: Renew');
  assert(s.body.indexOf('United India') >= 0, 'the linked insurer');
  same(buttonsOf(s.body, 'poPdfOpen').map((a) => a['data-po-pdf']), [OLD_PDF], 'the PDF opens from a button, in the app (the integrator\'s ruling over UI 4.1)');
  assert(s.body.indexOf('data-po="poHandMark"') >= 0, 'running out: In hand can be marked');
  assert(s.body.indexOf('data-po="poCorrect"') >= 0 && s.body.indexOf('data-po="poOffBtn"') >= 0);
  assert(!/data-act=/.test(s.body), 'data-po, never data-act');
  await t.P.renew('b1');
  const rs = t.h.sheets[1];
  same([rs.title, rs.body.indexOf('data-sheet="renew"') >= 0, field(rs.body, 'idv')], ['Renew: MP09 AB 1234', true, ''], 'Renew replaces it, IDV empty');
  await t.P.correct('b1');
  const cs = t.h.sheets[2];
  same([cs.title, field(cs.body, 'number'), field(cs.body, 'expiry'), field(cs.body, 'idv')], ['Correct the policy: MP09 AB 1234', NUMBER, plus(10), '1500000'],
       'Correct opens on the policy in force');
  t = load({ src, seed: { buses: [busWith(null)], policies: [], meta: [GARAGE], users: USERS } });
  await t.P.open('b1');
  assert(t.h.sheets[0].body.indexOf('data-po="poAdd"') >= 0 && t.h.sheets[0].body.indexOf('data-po="poRenew"') < 0, 'none: Add, not Renew');
  t = load({ src, seed: { buses: [busWith(paperAt(-5))], policies: [{ id: 'off-b1', kind: 'off', busId: 'b1', on: true, reason: 'sold', by: 'u2', at: NOW - DAY }], meta: [GARAGE], users: USERS } });
  await t.P.open('b1');
  const ob = t.h.sheets[0].body;
  assert(ob.indexOf('data-po="poBackOn"') >= 0 && ob.indexOf('data-po="poRenew"') < 0 && ob.indexOf('data-po="poAdd"') < 0, 'off the road: Back on the road only');
  assert(ob.indexOf('Sold. Marked by Vikram') >= 0, 'who marked it, and why');
  t = load({ src, user: { id: 'u3', role: 'mechanic', name: 'M' }, seed: seedOf() });
  await t.P.open('b1'); await t.P.renew('b1'); await t.P.add('b1');
  assert.strictEqual(t.h.sheets.length, 0, 'a role without the insurance cap gets no policy sheet');
};
check('15. the sheets: policy (Renew / Add / Back on the road), Renew, Correct; none for a role without the cap', () => sheetCheck());
mutant('15a the cap not asked', POLICY,
  ["    if (!busId || !can('insurance')) return Promise.resolve(null);\n    var V = overlay();\n    if (!V || typeof V.openSheet !== 'function') return Promise.resolve(null);\n    return load(busId).then(function (d) {\n      if (!d.bus) return null;\n      var c = sheetCtx(d, busId, 'policy');",
   "    if (!busId) return Promise.resolve(null);\n    var V = overlay();\n    if (!V || typeof V.openSheet !== 'function') return Promise.resolve(null);\n    return load(busId).then(function (d) {\n      if (!d.bus) return null;\n      var c = sheetCtx(d, busId, 'policy');"],
  sheetCheck);

/* =====================================================================================================
 * 15.2 A PDF IS NEVER A LINK (photos.js rule 1, the integrator's ruling over UI 4.1)
 * An upload's address is the only thing that guards it, so it is never drawn as <a href>, never with a target that
 * opens a tab, never as a download, and never as text that can be copied. A PDF opens in a sheet of the app's own
 * overlay, in an <iframe> that sends no referrer, its words first.
 * ===================================================================================================== */
const noLink = (html, where) => {
  assert(!/<a\b[^>]*\shref\s*=/i.test(html), where + ': no <a href> at all, let alone to an upload');
  assert(!/\starget\s*=\s*["']?_blank/i.test(html), where + ': nothing opens in a new tab');
  assert(!/<[^>]+\sdownload[\s=>]/i.test(html), where + ': no download attribute');
  assert(html.replace(/<[^>]*>/g, ' ').indexOf('/uploads/') < 0, where + ': the address is never shown as text');
};
const pdfCheck = async (src) => {
  const seed = seedOf({ n: 10 });
  seed.buses[0].docs.push(paperAt(-355, { number: 'OLD 1' }));
  seed.policies.push(rec(plus(-355), { number: 'OLD 1', pdf: [PDF_URL] }));
  const t = load({ src, seed });
  await t.P.open('b1');
  const sheet = t.h.sheets[0];
  noLink(sheet.body, 'the policy sheet');
  const opens = buttonsOf(sheet.body, 'poPdfOpen');
  same(opens.map((a) => a['data-po-pdf']), [OLD_PDF, PDF_URL], 'the PDF in force and the earlier one: each a button');
  assert(opens.every((a) => !('data-photo-src' in a)), 'not handed to the photo viewer, which would draw a PDF as an <img>');
  press(sheet.dlg, opens[0]);
  await settle();
  const v = t.h.sheets[1];
  assert(v, 'the button opens a sheet (V2.openSheet: overlay.js\'s close button, Esc and focus return, no new modal kind)');
  assert.strictEqual(v.title, 'Policy document: MP09 AB 1234', 'the sheet\'s title says what it is');
  noLink(v.body, 'the PDF sheet');
  const frame = /<iframe\b[^>]*>/.exec(v.body);
  assert(frame, 'the PDF in an <iframe> inside the sheet');
  assert(/\ssrc="\/uploads\/f{32}\.pdf#toolbar=0[^"]*"/.test(frame[0]), 'its src is the upload, asking the viewer for no toolbar: ' + frame[0]);
  assert(/\sreferrerpolicy="no-referrer"/.test(frame[0]), 'it sends no referrer: ' + frame[0]);
  assert(/\stitle="[^"]+"/.test(frame[0]), 'it is named for a screen reader');
  assert(!/\sautofocus/.test(frame[0]), 'focus is never put inside it, where Esc would go to the PDF viewer');
  const words = v.body.indexOf('Policy ' + NUMBER);
  assert(words >= 0 && words < v.body.indexOf('<iframe'), 'the words come before the document');
  assert(buttonsOf(v.body, 'poBackToPolicy').length === 1, 'and a way back to the policy');
  press(v.dlg, { 'data-po': 'poBackToPolicy' });
  await settle();
  assert.strictEqual((t.h.sheets[2] || {}).title, 'Insurance: MP09 AB 1234', 'Back to the policy reopens it');
  press(t.h.sheets[2].dlg, buttonsOf(t.h.sheets[2].body, 'poPdfOpen')[1]);
  await settle();
  assert(/<iframe\b[^>]*\ssrc="\/uploads\/0123456789abcdef0123456789abcdef\.pdf#/.test((t.h.sheets[3] || {}).body || ''), 'the earlier policy\'s PDF opens the same way');
  assert(/Policy OLD 1/.test(t.h.sheets[3].body), 'with its own words');
  const n = t.h.sheets.length;
  press(t.h.sheets[3].dlg, { 'data-po': 'poPdfOpen', 'data-po-pdf': 'javascript:alert(1)' });
  press(t.h.sheets[3].dlg, { 'data-po': 'poPdfOpen', 'data-po-pdf': PDF_BYTES });
  await settle();
  assert.strictEqual(t.h.sheets.length, n, 'only an upload\'s address is ever framed');
  noLink(t.P.docTile({ url: PDF_URL, type: 'pdf' }, { name: 'policy.pdf', size: 120000 }), 'docTile');
  const b = t.db.row('buses', 'b1'), st = t.P.stateOf(b, t.db.rows('policies'), NOW, GARAGE);
  noLink(t.P.formHtml({ mode: 'correct', bus: b, st, garage: GARAGE, online: true, now: NOW,
                        values: vals({ number: NUMBER, expiry: plus(10), doc: { type: 'pdf', url: PDF_URL, state: 'sent', name: 'policy.pdf', size: 1000 } }) }), 'the form');
};
check('15.2 a PDF is never a link: a button, then an in-app sheet with the PDF in a no-referrer iframe, words first', () => pdfCheck());
mutant('15.2a the PDF back as a link to a new tab', POLICY,
  ["      return '<button type=\"button\" class=\"btn btn-quiet\" data-po=\"poPdfOpen\" data-po-pdf=\"' + esc(doc.url) + '\" data-po-what=\"' + esc(what || '') + '\">'",
   "      return '<a class=\"btn btn-quiet\" href=\"' + esc(doc.url) + '\" target=\"_blank\" rel=\"noopener noreferrer\" data-po=\"poPdfOpen\" data-po-pdf=\"' + esc(doc.url) + '\">'"], pdfCheck);
mutant('15.2b the PDF handed to the photo viewer', POLICY, ['data-po="poPdfOpen" data-po-pdf=', 'data-photo-src='], pdfCheck);
mutant('15.2c the frame sends a referrer', POLICY, ['\'" referrerpolicy="no-referrer"></iframe>\'', '\'"></iframe>\''], pdfCheck);
mutant('15.2d the viewer\'s toolbar not asked away', POLICY, ["esc(String(url).split('#')[0] + PDF_VIEW)", 'esc(String(url))'], pdfCheck);
mutant('15.2e no words before the document', POLICY, ["(text(what) ? '<p class=\"pe-claim-fact\">'", "(false ? '<p class=\"pe-claim-fact\">'"], pdfCheck);
mutant('15.2f the address drawn as text', POLICY, ["'<p class=\"pe-claim-fact\">' + esc(text(what)) + '</p>'", "'<p class=\"pe-claim-fact\">' + esc(text(what) + ' ' + url) + '</p>'"], pdfCheck);
mutant('15.2g any address framed', POLICY, ['if (!c || !hostedUrl(url) || !isPdf(url) || !V', 'if (!c || !V'], pdfCheck);

/* =====================================================================================================
 * 16. THE TWO MARKS (contract 4.1.4, 4.1.5)
 * ===================================================================================================== */
const markCheck = async (src) => {
  const { P, h } = load({ src, seed: seedOf() });
  await P.markOff('b1', 'sold');
  same(h.puts[0], { store: 'policies', obj: { id: 'off-b1', kind: 'off', busId: 'b1', on: true, reason: 'sold', otherWhy: null } }, 'one record, no by/at');
  let refused = false;
  try { await P.markOff('b1', 'other', '  '); } catch (e) { refused = true; }
  assert(refused && h.puts.length === 1, '"Other" needs its why');
  refused = false;
  try { await P.markOff('b1', 'stolen'); } catch (e) { refused = true; }
  assert(refused && h.puts.length === 1, 'only the five reasons');
  await P.backOn('b1');
  same(h.puts[1].obj, { id: 'off-b1', kind: 'off', busId: 'b1', on: false, reason: 'sold', otherWhy: null }, 'back on the road keeps the reason; only on changes');
  await P.markInHand('b1', '  agent asked  ');
  same(h.puts[2].obj, { id: 'hand-b1', kind: 'hand', busId: 'b1', on: true, note: 'agent asked' });
  await P.clearInHand('b1');
  same(h.puts[3].obj, { id: 'hand-b1', kind: 'hand', busId: 'b1', on: false, note: 'agent asked' }, 'cleared, never deleted, its note kept');
  assert(P.offPanelHtml({ walk: true }).indexOf('data-po="poOffSaveNext" aria-disabled="true"') >= 0, 'the walk\'s panel: Mark and next, held until a reason');
};
check('16. markOff / backOn / markInHand / clearInHand: one record per bus each, cleared by on:false', () => markCheck());
mutant('16a back on the road forgets why', POLICY, ["rec.id = offId(busId); rec.kind = 'off'; rec.busId = busId; rec.on = false;",
                                                    "rec = { id: offId(busId), kind: 'off', busId: busId, on: false };"], markCheck);

/* =====================================================================================================
 * 17. THE STYLES: UI 9.1 VERBATIM, WITHIN THE CHROME 109 FLOOR
 * ===================================================================================================== */
/* CHANGED ON PURPOSE, the integrator (15 Dec 2026): the walk's bus card beside the form left 245 to 467 px of its column
 * blank at 1024 and 1366 (the layout sweep's `columns` rule), so it is a strip above the form now. */
const REPLACED = ['  [data-v2] .po-walk { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); align-items: start; }', '  [data-v2] .po-walk-top { grid-column: 1 / -1; }'];
const cssCheck = (css) => {
  const block = /```css\n(\/\* insurance-tracker-ui\.md section 9\. Tokens only\.[\s\S]*?)```/.exec(UI_SPEC);
  assert(block, 'the UI spec\'s section 9.1 block is found');
  for (const l of block[1].split('\n').filter((x) => x.trim() && REPLACED.indexOf(x) < 0)) assert(css.indexOf(l) >= 0, 'insurance.css carries the spec\'s line verbatim: ' + l);
  for (const l of REPLACED) assert(block[1].indexOf(l) >= 0 && css.indexOf(l) < 0, 'a line that was replaced is back, or is no longer in the spec: ' + l);
};
check('17. insurance.css carries UI 9.1 verbatim, but for the walk\'s two columns at a desk', () => cssCheck(CSS));
mutant('17b the walk back in two columns', CSS, ['  [data-v2] .po-who > p { margin: 0; }', '  [data-v2] .po-walk { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); align-items: start; }'], cssCheck);
mutant('17a a line of 9.1 missing', CSS, ['[data-v2] .po { padding: 0 var(--pad); }\n', ''], cssCheck);

const floorCheck = (css) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'policy-floor-'));
  const file = path.join(dir, 'insurance.css');
  try {
    fs.writeFileSync(file, css);
    const r = spawnSync('bash', [path.join(ROOT, 'scripts', 'check-css-floor.sh').replace(/\\/g, '/'), file.replace(/\\/g, '/')],
                        { encoding: 'utf8', env: Object.assign({}, process.env, { PYTHONUTF8: '1' }) });
    assert.strictEqual(r.status, 0, 'scripts/check-css-floor.sh on insurance.css: ' + r.stdout + r.stderr);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
check('17.2 scripts/check-css-floor.sh is clean on insurance.css', () => floorCheck(CSS));
mutant('17.2a a color-mix() in insurance.css', CSS, ['[data-v2] .po { padding: 0 var(--pad); }',
  '[data-v2] .po { padding: 0 var(--pad); }\n[data-v2] .po-x { color: color-mix(in srgb, var(--ink) 50%, white); }'], floorCheck);

/* =====================================================================================================
 * 18. ONLY BUSES IN SERVICE ARE COUNTED (owner answers 1)
 * In service: seen by GPS, redBus or a fuel fill in 30 days, as GET /insurance/active says. A bus that is not is in the
 * last section and in no count, no walk and no warning. With no answer ever, every bus is in service.
 * ===================================================================================================== */
const entry = (busId, reg) => ({ busId, reg, sources: ['fuel'], lastSeen: NOW - DAY });
const answer = (buses) => ({ asOf: NOW - 60000, days: 30, buses });
const held = (buses, o) => Object.assign({ key: 'insActive', at: NOW, updatedAt: NOW }, answer(buses), o || {});
// fleet() with an answer: b1 (lapsed 60 days) and b5 (runs out in 30) not seen; b3 running, named by registration only,
// as a bus added since the answer is; one registration running with no record at all.
const RUNNING = [entry('b2', 'MP09A0002'), entry('b4', 'MP09A0004'), entry('b6', 'MP09A0006'), entry('b8', 'MP09A0008'), entry(null, 'MP09A0003'), entry(null, 'RJ14PA0077')];

const activeCheck = (src) => {
  const { P } = load({ src });
  const f = fleet();
  f.meta = [GARAGE, held(RUNNING)];
  const rd = (s) => f[s] || [];
  const l = P.listOf(rd, NOW);
  same(l.counts, { expired: 2, none: 1, soon: 1, insured: 1, offroad: 1 }, 'counted: only what is in service, and a bus marked off the road');
  same(l.sections.map((s) => s.key + ':' + s.rows.map((x) => x.bus.id).join(',')),
       ['expired:b2,b8', 'none:b3', 'soon:b4', 'insured:b6', 'offroad:b7', 'notseen:b1,b5'], 'not seen in 30 days: the last section, by registration');
  same([l.notSeen, l.checked, l.unlisted], [2, true, ['RJ14PA0077']], 'its count, that it was checked, and what runs with no record');
  same(P.walkList(rd, NOW), ['b2', 'b8', 'b3'], 'the walk leaves the not seen out');
  same(P.attentionItems(rd, NOW).map((x) => x.kind + ':' + (x.busId || x.count)), ['urgent:b4', 'expired:b8', 'none:2'], 'and so does Attention');
  const st = P.stateOf(f.buses[0], [], NOW, GARAGE, P.active(rd));
  same([st.state, st.notSeen, st.days], ['expired', true, 60], 'its own state is still known');
  assert(/^<span class="badge">Not seen</.test(P.badgeHtml(st)), 'its badge says Not seen, in no warning\'s colour: ' + P.badgeHtml(st));
  // The server's form of a registration: read from the start, separators ignored, padded.
  const act = P.active((s) => (s === 'meta' ? [held([entry(null, 'RJ09PA0042'), entry('b2', 'MP09A0002')])] : []));
  const seen = (regNo, id) => !P.stateOf({ id: id || 'x', regNo, docs: [] }, [], NOW, GARAGE, act).notSeen;
  same(['RJ 9 PA 42', 'rj-09-pa-0042', 'RJ09PA0042 (Volvo)', 'RJ09PA00421', 'Bus RJ09PA0042'].map((r) => seen(r)), [true, true, true, false, false], 'one registration however it is written');
  same([seen('MP09 A 2', 'b2'), seen('MP 09 A 0002', 'b99')], [true, false], 'a second record of a bus that has one is not in service twice');
};
check('18. in service: counts, sections, the walk and Attention leave out a bus not seen in 30 days; a running one with no record is listed', () => activeCheck());
mutant('18a a bus not seen counted with the uninsured', POLICY, ['if (all[i].st.notSeen) { by.notseen.push(all[i]); continue; }', ''], activeCheck);
mutant('18b the walk takes a bus not seen', POLICY, ["      if (all[i].st.notSeen) continue;\n      if (all[i].st.state === 'expired') exp.push(all[i]);", "      if (all[i].st.state === 'expired') exp.push(all[i]);"], activeCheck);
mutant('18c Attention warns about a bus not seen', POLICY, ['if (st.notSeen) continue;                    // parked or gone: nothing to warn about', ''], activeCheck);
mutant('18d registrations not padded', POLICY, ["('0' + m[2]).slice(-2)", 'm[2]'], activeCheck);
mutant('18e a repeated record in service by its registration', POLICY, ['if (e && e.busId) { act.ids[e.busId] = true; n++; }', 'if (e && e.busId) { act.ids[e.busId] = true; act.regs[reg] = true; n++; }'], activeCheck);
mutant('18f not seen drawn as a warning', POLICY, ["if (st.notSeen) return '<span class=\"badge\">'", "if (st.notSeen) return '<span class=\"badge badge-warn\">'"], activeCheck);

const unknownCheck = (src) => {
  const { P } = load({ src });
  const none = fleet(), l0 = P.listOf((s) => none[s] || [], NOW), items0 = P.attentionItems((s) => none[s] || [], NOW);
  same([l0.checked, l0.notSeen, l0.unlisted, l0.counts], [false, 0, [], { expired: 3, none: 1, soon: 2, insured: 1, offroad: 1 }], 'no answer ever: not checked, every bus counted');
  // An answer naming no bus is a feed that has stopped, not a fleet that has.
  const empty = fleet(); empty.meta = [GARAGE, held([])];
  const l1 = P.listOf((s) => empty[s] || [], NOW);
  same([l1.checked, l1.counts], [false, l0.counts], 'an empty answer is no answer');
  same(P.attentionItems((s) => empty[s] || [], NOW), items0, 'and Attention warns about every bus');
};
check('18.2 before any answer, and on an empty one, every bus counts as in service and the list says it was not checked', () => unknownCheck());
mutant('18.2a no answer read as nothing running', POLICY, ['return !act || has(act.ids, bus && bus.id) || has(act.regs, canonReg(bus && bus.regNo));', 'return !!act && (has(act.ids, bus && bus.id) || has(act.regs, canonReg(bus && bus.regNo)));'], unknownCheck);
mutant('18.2b an empty answer taken as the fleet parked', POLICY, ['return n ? act : null;', 'return row ? act : null;'], unknownCheck);

const refreshCheck = async (src) => {
  const MIN = 60000, yes = () => ({ ok: true, body: answer([entry('b1', 'MP09AB1234')]) });
  let t = load({ src, seed: seedOf(), active: yes });
  same([await t.P.refreshActive(), t.h.asks], [true, 1], 'asked, and kept');
  const row = t.db.row('meta', 'insActive');
  same([row && row.at, row && row.buses.length, t.h.raws.map((r) => r.store + ':' + r.gen)], [NOW, 1, ['meta:7']], 'this device\'s own row in meta, written raw, in the copy that asked');
  assert(!t.h.puts.length && !t.h.putManys.length && !t.h.events.filter((e) => /^put/.test(e)).length, 'nothing put on the list to send');
  same([t.h.loads, t.h.redraws, Object.keys(t.P.active().ids)], [[['meta']], 1, ['b1']], 're-read, drawn once, and Policy.active() gives it');
  same([await t.P.refreshActive(), t.h.asks], [false, 1], 'again at once: not asked');
  t.h.now = NOW + 10 * MIN - 1000;
  same([await t.P.refreshActive(), t.h.asks], [false, 1], 'nor within ten minutes');
  t.h.now = NOW + 10 * MIN;
  same([await t.P.refreshActive(), t.h.asks, t.h.redraws, t.db.row('meta', 'insActive').at], [false, 2, 1, NOW + 10 * MIN], 'at ten minutes, asked; the same buses: the time kept, nothing drawn');
  t.h.now += 10 * MIN; t.h.active = () => ({ ok: true, body: answer([entry('b1', 'MP09AB1234'), entry('b2', 'MP09AB1235')]) });
  same([await t.P.refreshActive(), t.h.redraws], [true, 2], 'another answer is drawn');
  // Reopened a minute later: the row says when it was asked.
  t.P._reset(); t.h.now += MIN;
  same([await t.P.refreshActive(), t.h.asks], [false, 3], 'a reload does not ask again inside the ten minutes');

  // What fails leaves what was held.
  t = load({ src, seed: Object.assign(seedOf(), { meta: [GARAGE, held([entry('b1', 'MP09AB1234')], { at: NOW - 60 * MIN })] }), active: () => ({ failed: 500 }) });
  same([await t.P.refreshActive(), t.h.raws.length, t.db.row('meta', 'insActive').buses.length], [false, 0, 1], 'a refusal keeps the old answer');
  t.h.now += 10 * MIN; t.h.active = () => ({ ok: true, body: answer([]) });
  same([await t.P.refreshActive(), t.h.raws.length], [false, 0], 'so does an empty one');
  t.h.now += 10 * MIN; t.h.active = () => ({ offline: true });
  await t.P.refreshActive(); t.h.now += MIN; t.h.active = yes;
  await t.P.refreshActive();
  same([t.h.asks, t.h.raws.length], [4, 1], 'a try that never reached the server is repeated after a minute');

  // Who does not ask, and whose answer it is.
  t = load({ src, seed: seedOf(), active: yes, offline: true });
  same([await t.P.refreshActive(), t.h.asks], [false, 0], 'offline: not asked');
  for (const role of ['store', 'mechanic', 'driver', 'crewmanager']) {
    t = load({ src, seed: seedOf(), active: yes, user: { id: 'u9', role, name: 'X' } });
    same([await t.P.refreshActive(), t.h.asks], [false, 0], role + ': not asked');
  }
  t = load({ src, seed: seedOf(), active: yes, user: { id: 'u9', role: 'office', name: 'X' } });
  same([await t.P.refreshActive(), t.h.asks], [true, 1], 'the office asks');
  t = load({ src, seed: seedOf(), active: yes });
  t.h.active = () => { t.sb.S.user = { id: 'u2', role: 'owner', name: 'Vikram' }; return yes(); };
  same([await t.P.refreshActive(), t.h.raws.length], [false, 0], 'another person signed in meanwhile: not written into their copy');
};
check('18.3 refreshActive: at most once in ten minutes, by a holder with a connection; kept on this device, never sent; a failure keeps the last', () => refreshCheck());
mutant('18.3a asked every time', POLICY, ['var ACTIVE_EVERY = 600000;', 'var ACTIVE_EVERY = 0;'], refreshCheck);
mutant('18.3b put on the list to send', POLICY, ["D.putRaw('meta', {", "D.put('meta', {"], refreshCheck);
mutant('18.3c asked by anybody', POLICY, ["if (!can('insurance') || offline() || !S", 'if (offline() || !S'], refreshCheck);
mutant('18.3d drawn again for the same answer', POLICY, ['if (!changed) return false;', ''], refreshCheck);
mutant('18.3e kept for whoever is signed in now', POLICY, ['if (!act || (me() || {}).id !== u.id) return false;', 'if (!act) return false;'], refreshCheck);

/* =====================================================================================================
 * 19. THE OFFICE KEEPS POLICIES TOO (owner answers 2)
 * It writes the insurance part of a bus and of the garage row and nothing else of either: the server takes only that,
 * and the device offers only that.
 * ===================================================================================================== */
const OFFICE = { id: 'u5', role: 'office', name: 'Ritu' };
const officeFormCheck = async (src) => {
  const bus = busWith(paperAt(10)), sel = (user, garage) => {
    const { P } = load({ src, user });
    const html = P.formHtml({ mode: 'renew', bus, st: P.stateOf(bus, [], NOW, garage), garage, online: true, now: NOW, buses: [bus] });
    return (/<select class="select" data-po-f="insurer"[\s\S]*?<\/select>/.exec(html) || [''])[0].match(/value="[^"]*"/g).join(' ');
  };
  for (const role of ['owner', 'supervisor']) assert(sel({ id: 'u1', role, name: 'A' }, GARAGE).indexOf('"_new"') >= 0, role + ' adds an insurer');
  const of = sel(OFFICE, GARAGE);
  assert(of.indexOf('"ins1"') >= 0 && of.indexOf('"_nk"') >= 0 && of.indexOf('"_new"') < 0, 'the office chooses one and adds none: ' + of);
  // An empty list: nothing to choose, and the policy still saves and says what is missing.
  const bare = { key: 'garage', insurers: [], policyInsurer: {} };
  assert(sel(OFFICE, bare).indexOf('"_new"') < 0, 'an empty list is no reason to offer it');
  const t = load({ src, user: OFFICE, seed: { buses: [bus], policies: [], meta: [bare], users: USERS } });
  const rd = t.P.renewDates(plus(10));
  const r = await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: '_nk', number: 'NEW 77', start: rd.start, expiry: rd.expiry }), now: NOW });
  const st = t.P.stateOf(t.db.row('buses', 'b1'), t.db.rows('policies'), NOW, t.db.row('meta', 'garage'));
  same([r.ok, st.state, st.paper && st.paper.number, st.missing.indexOf('insurer') >= 0, t.P.stateSentence(st).indexOf('Details missing') >= 0], [true, 'insured', 'NEW 77', true, true], 'saved, Details missing');
  // However it came by the value, it adds none.
  const r2 = await t.P.save({ mode: 'correct', busId: 'b1', vals: vals({ insurer: '_new', newInsurer: 'Made Up', number: 'NEW 77', start: rd.start, expiry: rd.expiry }), now: NOW });
  same([r2.ok, r2.linked, t.db.row('meta', 'garage').insurers], [true, false, []], 'and writes no insurer');
};
check('19. the office picks from the insurers there are and adds none; with none the policy still saves and says Details missing', () => officeFormCheck());
mutant('19a the office offered a new insurer', POLICY, ["function mayAddInsurer() { return can('garageSetup'); }", "function mayAddInsurer() { return can('insurance'); }"], officeFormCheck);

/* Its copies come with fields taken out. What is written from them says so still, and carries the one mark sync.js lets
 * through (test_v2_insurance_db.js 6): only from this save, only on a copy that was cut. */
const officeSaveCheck = async (src) => {
  const cutBus = busWith(paperAt(10), { _redacted: true, model: 'Volvo' }), cutGarage = Object.assign({}, GARAGE, { _redacted: true, name: 'The garage' });
  const go = async (user, bus, garage) => {
    const t = load({ src, user, seed: { buses: [bus], policies: [rec(plus(10))], meta: [garage], users: USERS } });
    const rd = t.P.renewDates(plus(10));
    const r = await t.P.save({ mode: 'renew', busId: 'b1', vals: vals({ insurer: 'ins1', number: 'NEW 77', start: rd.start, expiry: rd.expiry }), now: NOW });
    assert(r.ok, 'the save went through');
    return { t, r, bus: t.h.putManys[0][0].obj, garage: t.h.puts.filter((p) => p.store === 'meta').map((p) => p.obj), others: t.h.putManys[0].slice(1).map((e) => e.obj) };
  };
  let x = await go(OFFICE, cutBus, cutGarage);
  same([x.bus._redacted, x.bus._insurancePart, x.bus.model, insurance(x.bus).length], [true, true, 'Volvo', 2], 'the bus: still says what it is, marked, its paper on it');
  same([x.r.linked, x.garage.length], [true, 1], 'the garage row written once');
  // A copy the server did not say it on: which insurer each policy had is written down before the first change (owner-answers.md), so
  // that a link somebody else puts right meanwhile is not put back.
  same(x.garage[0], Object.assign({}, cutGarage, { policyInsurer: { 'AB12/34': 'ins1', NEW77: 'ins1' }, _insurancePart: true, _insuranceSeen: { 'AB12/34': 'ins1' } }), 'the link, the mark, what it was made on, and nothing else changed');
  assert(x.others.every((o) => !('_insurancePart' in o)), 'no mark on the policy itself');
  x = await go(OFFICE, busWith(paperAt(10)), GARAGE);
  assert(!('_insurancePart' in x.bus) && x.garage.length === 1 && !('_insurancePart' in x.garage[0]), 'a copy that was never cut carries no mark');
  x = await go({ id: 'u1', role: 'owner', name: 'Asha' }, busWith(paperAt(10)), GARAGE);
  assert(!('_insurancePart' in x.bus) && x.garage.length === 1 && !('_insurancePart' in x.garage[0]), 'nor does the owner\'s');
};
check('19.2 the office\'s save on copies with fields taken out: the bus and the garage row keep _redacted and carry the mark; no other record does', () => officeSaveCheck());
mutant('19.2a the save not marked, so never sent', POLICY, ['if (row._redacted === true) row._insurancePart = true;', ''], officeSaveCheck);
mutant('19.2b _redacted taken off', POLICY, ['if (row._redacted === true) row._insurancePart = true;', 'if (row._redacted === true) { row._insurancePart = true; delete row._redacted; }'], officeSaveCheck);
mutant('19.2c every save marked', POLICY, ['if (row._redacted === true) row._insurancePart = true;', 'row._insurancePart = true;'], officeSaveCheck);
mutant('19.2d the cut garage row handed to the writer that refuses it', POLICY, ['if (g0 && g0._redacted === true) {', 'if (false) {'], officeSaveCheck);

/* Keeping policies opened the policy sheet to the office, and nothing else of a bus. */
const officeSheetCheck = async (src) => {
  const t = load({ src, user: OFFICE, seed: seedOf({ n: 10 }) });
  await t.P.open('b1'); await t.P.renew('b1');
  same(t.h.sheets.length, 2, 'the office opens the policy and Renew');
  const said = t.h.sheets.map((s) => s.body).join('').match(/data-po="[^"]*"/g).map((a) => a.slice(9, -1));
  const own = ['poPdfOpen', 'poRenew', 'poHandMark', 'poCorrect', 'poOffBtn', 'poRenewSave', 'poBackToPolicy'];
  same(said.filter((a, i) => own.indexOf(a) < 0 && said.indexOf(a) === i), [], 'every control on them is the policy\'s own');
  for (const cap of ['addBus', 'garageSetup']) assert.strictEqual(t.sb.Caps.can('office', cap), false, 'the office does not hold ' + cap);
  assert.strictEqual(t.sb.Caps.can('office', 'insurance'), true);
};
check('19.3 the office opens the policy sheet and Renew, and gets no other control over a bus', () => officeSheetCheck());
mutant('19.3a a control of the bus page on the policy sheet', POLICY, ["var back = '<button type=\"button\" class=\"btn btn-quiet\" data-po=\"poBackToPolicy\">'",
  "var back = '<button type=\"button\" class=\"btn\" data-po=\"bsEdit\">Edit the bus</button><button type=\"button\" class=\"btn btn-quiet\" data-po=\"poBackToPolicy\">'"], officeSheetCheck);
mutant('19.3b the sheet kept from the office', POLICY, ["    if (!busId || !can('insurance')) return Promise.resolve(null);\n    var V = overlay();\n    if (!V || typeof V.openSheet !== 'function') return Promise.resolve(null);\n    return load(busId).then(function (d) {\n      if (!d.bus) return null;\n      var c = sheetCtx(d, busId, 'policy');",
  "    if (!busId || !can('addBus')) return Promise.resolve(null);\n    var V = overlay();\n    if (!V || typeof V.openSheet !== 'function') return Promise.resolve(null);\n    return load(busId).then(function (d) {\n      if (!d.bus) return null;\n      var c = sheetCtx(d, busId, 'policy');"], officeSheetCheck);

(async () => {
  for (const [name, fn] of QUEUE) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  if (fails) { console.log('\n' + fails + ' policy check(s) failed'); process.exit(1); }
  console.log('\nall policy checks pass');
})();
