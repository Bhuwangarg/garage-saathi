/* Tests for Attention's two insurance-tracker kinds: `insurance` (a bus whose insurance needs somebody) and
 * `quietClaim` (a told claim on which nothing has been written). Slice IN6 of
 * docs/v2/plan/insurance-tracker-frontend-slices.md; spec insurance-tracker-ui.md section 5, UX 3 D (with its 60-day
 * amendment) and 3 G.
 * Run: node test_v2_insurance_attention.js
 *
 * Node, no browser, in the shape of test_v2_attention.js and test_v2_claims.js: the real v2/ui/claims.js,
 * v2/ui/policy.js and v2/screens/attention.js are loaded in a vm context in index.html's order, and every assertion is
 * on the index the screen builds or the markup it returns. The rules (which bus is insured, which claim is quiet) are
 * Policy's and Claim's, so this file does not test them again; it tests what Attention makes of them: the row, its
 * band, its tone, its words and where its press goes.
 *
 * THE ONE THING THIS FILE EXISTS TO HOLD is the count that cannot reach zero (rule 4 at the head of attention.js). On
 * the live shape of 14 Dec 2026 -- 273 buses, 30 with an Insurance paper lapsed months ago and no number, 243 with no
 * Insurance paper at all -- Attention must draw ONE row, "273 buses have no current insurance recorded", and no Safety
 * row. Thirty band-1 rows on day one, or 243 rows of anything, is the screen teaching the owner to scroll past red.
 * Each claim here has a mutant beside it that must turn it red. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
const ATT = read(V2('screens', 'attention.js'));
// The policy's rules and writes (insure.js) and its sheets, as one text in index.html's order: a mutant breaks either.
const POLICY = read(V2('insure.js')) + '\n' + read(V2('ui', 'policy.js'));

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
}

/* A broken copy of a source must make the check fail. `find` must occur in the source exactly once, so a mutant that
 * silently stops matching (the code moved) is itself a failure, not a pass. (test_v2_claims.js's helper.) */
function mutant(name, src, find, repl, check) {
  test(name + ' -- MUTANT must fail', () => {
    const n = src.split(find).length - 1;
    assert.strictEqual(n, 1, 'the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
    let failed = false;
    try { check(src.replace(find, repl)); } catch (e) { failed = true; }
    assert(failed, 'the check still passes with the source broken: ' + find + '  ->  ' + repl);
  });
}

// Arrays made inside the vm context have that context's prototype, so they are compared as JSON.
function same(a, b, msg) { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg); }

const DAY = 86400000, HOUR = 3600000;
const NOW = Date.UTC(2026, 11, 14, 6, 30, 0);   // 14 Dec 2026, 12:00 IST: the day the live shape was read

/* ---------- the sandbox: index.html's order, the claim and policy modules under the screen ---------- */
const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/nav.js', 'fmt.js', 'caps.js', 'router.js', 'night.js',
             'seats.js', 'cache.js', 'shell.js', 'claimrules.js', 'ui/claims.js', 'ui/policy.js', 'screens/attention.js'];

function load(o) {
  o = o || {};
  const html = { lang: 'en', setAttribute: function () {}, getAttribute: function () { return null; } };
  const sb = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html, title: '', body: null,
      addEventListener: function () {}, removeEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function () { return null; }, querySelectorAll: function () { return []; },
      createElement: function () { return { setAttribute: function () {}, style: {}, appendChild: function () {} }; },
      head: { appendChild: function () {} }
    },
    getComputedStyle: function () { return { opacity: '0' }; },
    addEventListener: function () {}, removeEventListener: function () {},
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    console: { warn: function () {}, error: function () {}, info: function () {}, log: function () {} },
    S: { user: { id: 'u-own', role: o.role || 'owner', name: 'Mohan' }, route: null, stack: [], cache: {} },
    Boot: { density: function () { return 'yard'; }, replica: function () { return { behind: 0, complete: true }; } },
    Sync: { info: function () { return { pending: 0, lastError: '', status: 'synced', lastSyncAt: 1 }; } },
    V2: { openSheet: function () { return { dialog: true }; }, toast: function () {} },
    DB: { all: function () { return Promise.resolve([]); }, get: function () { return Promise.resolve(null); },
          dirtySnapshot: function () { return new Set(); }, clearDirty: function () {}, pruneBefore: function () { return Promise.resolve(0); } }
  };
  sb.window = sb;
  const ctx = vm.createContext(sb);
  for (const f of SRC) {
    let src = read(V2(f));
    if (f === 'screens/attention.js' && o.att) src = o.att;
    if (f === 'ui/policy.js') src = o.policy || POLICY;
    vm.runInContext(src, ctx, { filename: V2(f) });
    /* Round 9's label for the Insurance paper, `bsPaperIns`, is registered by screens/buses.js, which the page loads
     * after attention.js and well before anything is drawn. Not loaded here (it is another slice's file), so its one
     * word stands in for it. */
    if (f === 'ui/policy.js') sb.W.register({ bsPaperIns: { en: 'Insurance', hi: '' } });
  }
  sb.Attention._reset();
  return sb;
}

/* ---------- fixtures ---------- */
const reg = (i) => 'RJ14 PA ' + String(1000 + i);
const ins = (expiry, o) => Object.assign({ type: 'Insurance', number: '', expiry: expiry }, o || {});

/* The live shape (frontend slices IN3/IN6; UX 3 D's amendment): 273 buses. 30 carry an Insurance paper that ran out
 * 100 days and more ago with no policy number, typed into the old app and never renewed there; 243 have none. */
function liveShape() {
  const buses = [];
  for (let i = 0; i < 273; i++) {
    const docs = i < 30 ? [ins(NOW - (100 + i) * DAY), { type: 'Fitness', number: 'F-' + i, expiry: NOW + 300 * DAY }]
                        : [{ type: 'Permit', number: 'P-' + i, expiry: NOW + 200 * DAY }];
    buses.push({ id: 'bus' + i, regNo: reg(i), docs: docs });
  }
  return { buses: buses, policies: [], meta: [{ id: 'garage', key: 'garage', insurers: [], policyInsurer: {} }],
           users: [{ id: 'u-own', name: 'Mohan' }, { id: 'u-sup', name: 'Vajid' }] };
}

function rowsOf(index, kind) { return index.rows.concat(index.unranked).filter((r) => r.kind === kind); }
const me = (role) => ({ id: 'u-own', role: role });

/* =====================================================================================================
 * 1. THE KINDS, AS THE SPEC DECLARES THEM
 * ===================================================================================================== */

/* CHANGED ON PURPOSE, the owner's answer 7 (15 Dec 2026, insurance-tracker-owner-answers.md 6): a third kind after the
 * two, `notClaim`, on the owner's own capability. */
test('the insurance kinds are appended last, so every builder\'s KINDS[n] index holds, and are declared as UI 5 states', () => {
  const sb = load();
  const K = sb.Attention.KINDS;
  assert.strictEqual(K[12].key, 'claim', 'an earlier kind moved');
  const i = K[13], q = K[14], n = K[15];
  assert.strictEqual(K.length, 16, 'a kind after the three');
  same([i.key, i.cap, i.band, i.mark, i.tone], ['insurance', 'insurance', 4, 'shield', 'warn']);
  same([q.key, q.cap, q.band, q.mark, q.tone], ['quietClaim', 'logIncident', 3, 'doc', 'warn']);
  same([n.key, n.cap, n.band, n.mark, n.tone], ['notClaim', 'notClaim', 3, 'doc', 'warn']);
  same(n.stores.slice().sort(), ['buses', 'claims', 'drivers', 'incidents', 'users']);
  // The store names are the two modules' own, read from them (frontend slices 2.5): never spelled in attention.js.
  same(i.stores.slice().sort(), ['buses', 'meta', sb.Policy.STORE, 'users'].sort());
  same(q.stores.slice().sort(), ['buses', 'claims', sb.Claim.NOTE_STORE, 'drivers', 'incidents', 'users'].sort());
  // `policies` is also the screen's route id (Caps.SCREENS), which a press names; nothing else may spell it.
  const code = ATT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/\bto: 'policies',/g, '');
  assert(!/'policies'|"policies"/.test(code), 'attention.js spells the policy store\'s name instead of reading Policy.STORE');
  assert(!/'claimnotes'|"claimnotes"/.test(code), 'attention.js spells the note store\'s name instead of reading Claim.NOTE_STORE');
});

/* CHANGED ON PURPOSE, the owner's answer 3 (15 Dec 2026, insurance-tracker-owner-answers.md 2): the office keeps
 * policies too, so it reads the policy store for the insurance rows, and still no claim's follow-ups. */
test('the owner and supervisor fetch the two stores, the office the policies alone; a storekeeper, a crew manager and a mechanic neither', () => {
  const sb = load();
  for (const role of ['owner', 'supervisor']) {
    const st = sb.Attention.stores(me(role));
    assert(st.indexOf('policies') >= 0 && st.indexOf('claimnotes') >= 0, role + ': ' + st.join(','));
  }
  const of = sb.Attention.stores(me('office'));
  assert(of.indexOf('policies') >= 0 && of.indexOf('claimnotes') < 0 && of.indexOf('claims') < 0, 'office: ' + of.join(','));
  for (const role of ['store', 'crewmanager', 'mechanic', 'driver', 'conductor']) {
    const st = sb.Attention.stores(me(role));
    assert(st.indexOf('policies') < 0 && st.indexOf('claimnotes') < 0, role + ' fetches a policy or note store: ' + st.join(','));
  }
});

/* =====================================================================================================
 * 2. THE INSURANCE ROWS (UI 5.1)
 * ===================================================================================================== */

/* THE LIVE SHAPE. One row, and no Safety row. */
const liveCheck = (o) => {
  const sb = load(o);
  const got = sb.Attention.index(liveShape(), me('owner'), NOW);
  const rows = rowsOf(got, 'insurance');
  assert.strictEqual(rows.length, 1, 'the live shape draws ' + rows.length + ' insurance rows, not one');
  const r = rows[0];
  assert.strictEqual(r.t, '273 buses have no current insurance recorded');
  assert.strictEqual(r.sub, '243 with none at all, 30 lapsed more than 60 days ago. Fill them in, or mark the ones not on the road.');
  assert.strictEqual(r.band, 4, 'the counted row is Papers');
  assert.strictEqual(r.tone, 'warn');
  assert.strictEqual(r.basis, 0, 'basis 0, so it heads Papers');
  assert.strictEqual(r.id, 'insurance:none', 'the counted row\'s id is fixed, whatever the count');
  assert.strictEqual(r.to, 'policies');
  same(r.params, { walk: 1 }, 'the counted row opens Fill in policies');
  assert(/<span>273<\/span> <span class="figure-u">buses<\/span>/.test(r.act), 'the figure is the count of buses: ' + r.act);
  assert.strictEqual(got.counts.safety, 0, 'a lapse months old reached Safety');
  assert.strictEqual(got.rows.filter((x) => x.band === 1).length, 0);
  // Drawn, it is one row with the shield, under Papers.
  const html = sb.Attention.render(got, 'all');
  assert.strictEqual(html.split('class="v2row v2row-why').length - 1, rows.length + rowsOf(got, 'busPaper').length,
    'the drawn rows are not the indexed ones');
  assert(/273 buses have no current insurance recorded/.test(html));
};
test('the live shape (30 lapsed months ago, 243 none) is ONE row, "273 buses have no current insurance recorded", and no Safety row', () => liveCheck());
// The 60-day split dropped (every lapse band 1): 30 Safety rows on day one.
mutant('the 60-day split', POLICY,
       "if (st.days === null || st.days <= SAFETY_DAYS) kind = 'expired';\n        else { b++; continue; }",
       "kind = 'expired';", (src) => liveCheck({ policy: src }));
// A row per bus with no insurance at all: 243 rows.
mutant('a row per uninsured bus', POLICY,
       "if (st.state === 'none') { a++; continue; }",
       "if (st.state === 'none') { out.push({ kind: 'soon', busId: bus.id, reg: regOf(bus), days: 30, inHand: null }); continue; }",
       (src) => liveCheck({ policy: src }));

function one(docs, extra) {
  const d = liveShape();
  d.buses = [{ id: 'bx', regNo: 'RJ14 PX 0001', docs: docs }];
  if (extra) Object.keys(extra).forEach((k) => { d[k] = extra[k]; });
  return d;
}
function insRow(sb, data, role) {
  const rows = rowsOf(sb.Attention.index(data, me(role || 'owner'), NOW), 'insurance');
  return rows;
}

const bandsCheck = (o) => {
  const sb = load(o);
  // Lapsed 10 days: Safety, crit, and the press goes to Renew over the register.
  let r = insRow(sb, one([ins(NOW - 10 * DAY, { number: 'POL-1' })]));
  assert.strictEqual(r.length, 1);
  same([r[0].band, r[0].tone], [1, 'crit'], 'a lapse of 10 days is band 1, crit');
  assert.strictEqual(r[0].id, 'insurance:bx');
  assert.strictEqual(r[0].t, 'RJ14 PX 0001 — Insurance', 'the per-bus title is the paper rows\' shape');
  assert.strictEqual(r[0].sub, 'Insurance expired 10 days ago. No newer policy is recorded.');
  assert.strictEqual(r[0].to, 'policies');
  same(r[0].params, { bus: 'bx', sheet: 'renew' }, 'a per-bus row opens Renew over the register');
  assert(/<span>10<\/span>/.test(r[0].act), 'the figure is the days past: ' + r[0].act);
  // Band 1's one basis is hours, so a lapse ranks against a held bus on the same footing.
  assert.strictEqual(r[0].basis, 10 * 24);
  // Lapsed 60 days: still Safety (the boundary is inclusive).
  r = insRow(sb, one([ins(NOW - 60 * DAY)]));
  same([r.length, r[0].band, r[0].id], [1, 1, 'insurance:bx'], 'a lapse of exactly 60 days is Safety');
  // Lapsed 61 days: folded into the counted row, worded with its own half alone.
  r = insRow(sb, one([ins(NOW - 61 * DAY)]));
  same([r.length, r[0].id, r[0].band], [1, 'insurance:none', 4], 'a lapse of 61 days is counted, not Safety');
  assert.strictEqual(r[0].t, '1 bus has no current insurance recorded');
  assert.strictEqual(r[0].sub, '1 lapsed more than 60 days ago.');
  // No paper at all: counted, its own half alone.
  r = insRow(sb, one([{ type: 'Fitness', expiry: NOW + 10 * DAY }]));
  same([r.length, r[0].id, r[0].sub], [1, 'insurance:none', '1 with none at all.']);
  // Running out: 30 days is Papers warn, 10 days Papers crit, 0 days "today".
  r = insRow(sb, one([ins(NOW + 30 * DAY)]));
  same([r[0].band, r[0].tone, r[0].basis, r[0].sub], [4, 'warn', 30, 'Insurance runs out in 30 days.']);
  r = insRow(sb, one([ins(NOW + 10 * DAY)]));
  same([r[0].band, r[0].tone, r[0].basis], [4, 'crit', 10], '10 days left is band 4, crit');
  r = insRow(sb, one([ins(NOW)]));
  same([r[0].band, r[0].tone, r[0].sub], [4, 'crit', 'Insurance runs out today.']);
  r = insRow(sb, one([ins(NOW + 1 * DAY)]));
  assert.strictEqual(r[0].sub, 'Insurance runs out in 1 day.');
  // The edges of the windows: 45 warns, 46 is insured and no row, 15 is urgent, 16 is not.
  same(insRow(sb, one([ins(NOW + 45 * DAY)])).map((x) => x.tone), ['warn']);
  same(insRow(sb, one([ins(NOW + 46 * DAY)])), [], 'a policy 46 days out is a row');
  same(insRow(sb, one([ins(NOW + 15 * DAY)])).map((x) => x.tone), ['crit']);
  same(insRow(sb, one([ins(NOW + 16 * DAY)])).map((x) => x.tone), ['warn']);
};
test('a lapse of 10 days is band 1 crit, 61 days is counted; 30 days left is band 4 warn and 10 days band 4 crit', () => bandsCheck());
mutant('a recent lapse left in Papers', ATT, 'band: lapsed ? 1 : 4,', 'band: 4,', (src) => bandsCheck({ att: src }));
mutant('urgent drawn as warn', ATT, "tone: lapsed || it.kind === 'urgent' ? 'crit' : 'warn',", "tone: lapsed ? 'crit' : 'warn',",
       (src) => bandsCheck({ att: src }));

/* In hand: the reason says so; the row, its band and its tone stay (UX 3 D: renewing is the only thing that clears it). */
const handCheck = (o) => {
  const sb = load(o);
  const hand = { id: 'hand-bx', kind: 'hand', busId: 'bx', on: true, note: 'agent called', by: 'u-sup', at: NOW - 3 * DAY };
  const r = insRow(sb, one([ins(NOW - 10 * DAY, { number: 'POL-1' })], { policies: [hand] }));
  assert.strictEqual(r.length, 1, 'an in-hand bus lost its row');
  same([r[0].band, r[0].tone], [1, 'crit'], 'in hand changed the band or the tone');
  assert(/^Insurance expired 10 days ago\. No newer policy is recorded\. In hand: Vajid, since .+\.$/.test(r[0].sub),
    'the reason does not say who has it in hand: ' + r[0].sub);
  const s = insRow(sb, one([ins(NOW + 20 * DAY)], { policies: [Object.assign({}, hand, { on: false })] }));
  assert(!/In hand/.test(s[0].sub), 'a cleared mark is still said: ' + s[0].sub);
};
test('an in-hand bus keeps its row, band and tone, and the reason says "In hand: {name}, since {date}"', () => handCheck());
mutant('in hand not said', ATT, "if (it.inHand) sub += ' ' +", 'if (false) sub += \' \' +', (src) => handCheck({ att: src }));

test('a bus marked not on the road gives no row at all, and is not counted', () => {
  const sb = load();
  const off = { id: 'off-bx', kind: 'off', busId: 'bx', on: true, reason: 'sold' };
  same(insRow(sb, one([ins(NOW - 10 * DAY)], { policies: [off] })), [], 'an off-road bus with a recent lapse is a row');
  same(insRow(sb, one([], { policies: [off] })), [], 'an off-road bus with no paper is counted');
  const d = liveShape();
  d.policies = [Object.assign({}, off, { id: 'off-bus40', busId: 'bus40' }), Object.assign({}, off, { id: 'off-bus0', busId: 'bus0' })];
  const r = insRow(sb, d);
  same([r.length, r[0].t], [1, '271 buses have no current insurance recorded'], 'marking two buses off the road takes them out of the count');
});

/* busPaper skips Insurance (case-blind, as round 9): one row for one paper, on the insurance kind's window. */
const paperCheck = (o) => {
  const sb = load(o);
  const data = one([ins(NOW + 10 * DAY, { number: 'POL-1' }), { type: 'Fitness', number: 'F-1', expiry: NOW + 10 * DAY },
                    { type: ' INSURANCE ', number: 'POL-0', expiry: NOW - 300 * DAY }]);
  const got = sb.Attention.index(data, me('owner'), NOW);
  const papers = rowsOf(got, 'busPaper');
  same(papers.map((r) => r.id), ['busPaper:bx/Fitness'], 'busPaper draws an Insurance row, or lost the Fitness one');
  assert.strictEqual(papers[0].sub, 'Expires in 10 days.', 'the other papers keep their words');
  same(rowsOf(got, 'insurance').map((r) => r.id), ['insurance:bx'], 'the Insurance paper is the insurance kind\'s one row');
  // The other four papers keep the 30-day window: 40 days out is no row (Insurance at 40 would be).
  const later = sb.Attention.index(one([{ type: 'Permit', number: 'P', expiry: NOW + 40 * DAY }]), me('owner'), NOW);
  same(rowsOf(later, 'busPaper'), [], 'a Permit 40 days out became a row');
};
test('busPaper gives no Insurance row (any case) and a Fitness row as before; the other papers keep 30 days', () => paperCheck());
mutant('busPaper not skipping Insurance', ATT, 'if (!d || paperKind(d.type) === INSURANCE_PAPER) continue;', 'if (!d) continue;',
       (src) => paperCheck({ att: src }));

test('the counted row heads Papers: a paper 3 days out comes after it', () => {
  const sb = load();
  const d = liveShape();
  d.buses[40].docs.push({ type: 'Fitness', number: 'F', expiry: NOW + 3 * DAY });
  const papers = sb.Attention.index(d, me('owner'), NOW).rows.filter((r) => r.band === 4);
  assert.strictEqual(papers[0].id, 'insurance:none', 'the counted row does not head band 4: ' + papers.map((r) => r.id).join(', '));
});

test('a storekeeper, a crew manager and a mechanic get neither kind, and never read their stores', () => {
  const sb = load();
  const data = liveShape();
  data.claims = []; data.incidents = []; data.claimnotes = []; data.drivers = [];
  for (const role of ['store', 'crewmanager', 'mechanic']) {
    const bag = Object.assign({}, data);
    for (const name of ['policies', 'claimnotes', 'claims', 'meta']) {
      Object.defineProperty(bag, name, { get: function () { throw new Error(role + ' read ' + name); }, enumerable: true });
    }
    const got = sb.Attention.index(bag, me(role), NOW);
    same(rowsOf(got, 'insurance').concat(rowsOf(got, 'quietClaim')), [], role + ' sees an insurance or quiet-claim row');
  }
});

/* =====================================================================================================
 * 3. THE QUIET CLAIMS (UI 5.2)
 * ===================================================================================================== */

const INC = { id: 'i1', type: 'accident', driverId: 'd1', busId: 'bx', at: NOW - 30 * DAY };
const CLAIM = { id: 'cl-i1', incidentId: 'i1', toldOtherWayAt: NOW - 14 * DAY - HOUR, toldOtherWayBy: 'u-sup', claimNo: 'CLM-9' };
function claimData(o) {
  o = o || {};
  const d = one([ins(NOW + 200 * DAY)]);
  d.incidents = o.incidents || [INC];
  d.claims = o.claims || [CLAIM];
  d.claimnotes = o.notes || [];
  d.drivers = [{ id: 'd1', name: 'Ramesh' }];
  return d;
}
const quiet = (sb, d, role) => rowsOf(sb.Attention.index(d, me(role || 'owner'), NOW), 'quietClaim');

const quietCheck = (o) => {
  const sb = load(o);
  let r = quiet(sb, claimData());
  assert.strictEqual(r.length, 1, 'a told claim with nothing for 14 days is not a row');
  same([r[0].band, r[0].tone, r[0].id], [3, 'warn', 'quietClaim:i1'], 'a quiet claim is band 3, Waiting');
  assert.strictEqual(r[0].to, 'claims');
  same(r[0].params, { claim: 'i1' }, 'the row opens Claims and then the claim');
  assert.strictEqual(r[0].t, 'Claim CLM-9, RJ14 PX 0001: nothing for 14 days');
  assert(/^Claim number in\. Last written .+ by Vajid\.$/.test(r[0].sub), 'the reason: ' + r[0].sub);
  assert(/<span>14<\/span>/.test(r[0].act), 'the figure is the days since: ' + r[0].act);
  // Band 3's one basis is hours since anything was written.
  assert.strictEqual(Math.round(r[0].basis), 14 * 24 + 1);
  // 13 days: no row. Closed: no row.
  same(quiet(sb, claimData({ claims: [Object.assign({}, CLAIM, { toldOtherWayAt: NOW - 13 * DAY })] })), [], '13 days is a row');
  same(quiet(sb, claimData({ claims: [Object.assign({}, CLAIM, { closed: { how: 'withdrawn', date: '2026-12-01', why: 'x' } })] })), [],
       'a closed claim is a row');
  // No claim number; no bus (the driver's name in its place).
  r = quiet(sb, claimData({ claims: [Object.assign({}, CLAIM, { claimNo: '' })] }));
  assert.strictEqual(r[0].t, 'Claim on RJ14 PX 0001: nothing for 14 days');
  r = quiet(sb, claimData({ claims: [Object.assign({}, CLAIM, { claimNo: '' })], incidents: [Object.assign({}, INC, { busId: null })] }));
  assert.strictEqual(r[0].t, 'Claim on Ramesh: nothing for 14 days');
};
test('a told claim with nothing for 14 days is band 3 and presses to claims with { claim }; 13 days and closed are not rows', () => quietCheck());
mutant('a quiet claim pressing somewhere else', ATT, "act: figureOf(num(it.days), 'attUnitD'),\n        to: 'claims',",
       "act: figureOf(num(it.days), 'attUnitD'),\n        to: 'people',", (src) => quietCheck({ att: src }));

const importCheck = (o) => {
  const sb = load(o);
  const n = new Date(NOW), p2 = (v) => (v < 10 ? '0' : '') + v;
  const today = n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate());
  const at = NOW - 3 * DAY;
  const old = { id: 'cl-old-x1', incidentId: 'old-x1', toldHow: 'before', toldOtherWayAt: at, toldOtherWayBy: null, claimNo: 'CLM-5', claimNoBy: 'u-own', claimNoAt: at,
                before: { trackerId: 'x1', vehicle: 'Test van', at: at, by: 'u-own' }, updatedAt: at };
  const note = { id: 'cn-old-x1', claimId: old.id, incidentId: 'old-x1', text: 'Chase the surveyor', lookAgain: today, from: 'before', by: 'u-own', at: at };
  const r = quiet(sb, claimData({ incidents: [], claims: [old], notes: [note] }));
  assert.strictEqual(r.length, 1, 'the look-again row of an untouched old claim');
  assert(!/ by /.test(r[0].sub) && r[0].sub.indexOf('Mohan') < 0, 'an import is not a writer, and not the reader either: ' + r[0].sub);
  assert(/Brought in from the old tracker/.test(r[0].sub), r[0].sub);
};
test('an untouched old claim\'s look-again row does not say anyone wrote last', () => importCheck());
mutant('the import named on a look-again row', ATT, 'let sub = it.byImport ?', 'let sub = false ?', (src) => importCheck({ att: src }));

const lookCheck = (o) => {
  const sb = load(o);
  const n = new Date(NOW), p2 = (v) => (v < 10 ? '0' : '') + v;
  const today = n.getFullYear() + '-' + p2(n.getMonth() + 1) + '-' + p2(n.getDate());   // the local day, as Claim counts it
  const long = 'Called the surveyor, he wants the FIR copy and the driver licence front and back before Thursday at the latest';
  const note = { id: 'cn-1', claimId: 'cl-i1', incidentId: 'i1', text: long, lookAgain: today, by: 'u-sup', at: NOW - 5 * DAY };
  const r = quiet(sb, claimData({ claims: [Object.assign({}, CLAIM, { toldOtherWayAt: NOW - 9 * DAY })], notes: [note] }));
  assert.strictEqual(r.length, 1, 'a follow-up whose look-again day has come is not a row');
  assert.strictEqual(r[0].band, 3, 'a look-again row is not escalated');
  assert.strictEqual(r[0].t, 'Claim CLM-9, RJ14 PX 0001: look again today');
  const m = / Note: (.*)$/.exec(r[0].sub);
  assert(m, 'the look-again reason does not carry the note: ' + r[0].sub);
  assert.strictEqual(m[1], long.slice(0, 80).replace(/\s+$/, ''), 'the note is not cut to 80 characters');
  assert.strictEqual(r[0].sub.indexOf('…'), -1, 'this screen never truncates with an ellipsis');
  // Written to since the look-again day began: gone.
  const since = Object.assign({}, note, { id: 'cn-2', text: 'done', lookAgain: null, at: NOW - HOUR });
  same(quiet(sb, claimData({ claims: [Object.assign({}, CLAIM, { toldOtherWayAt: NOW - 9 * DAY })], notes: [note, since] })), [],
       'a claim written to today is still a look-again row');
};
test('a follow-up\'s look-again day come is a band-3 row "look again today" with the note cut to 80 characters', () => lookCheck());

test('a login without logIncident gets no quiet-claim row', () => {
  const sb = load();
  for (const role of ['store', 'crewmanager', 'mechanic', 'office', 'driver'])
    same(quiet(sb, claimData(), role), [], role + ' sees a quiet claim');
});

/* =====================================================================================================
 * 3b. A SUGGESTION WAITING FOR THE OWNER (insurance-tracker-owner-answers.md 6)
 * ===================================================================================================== */

const DRAFT = { id: 'cl-i1', incidentId: 'i1', updatedAt: NOW - 5 * HOUR, notClaimSuggest: { why: 'Cheaper to repair ourselves.', by: 'u-sup', at: NOW - 5 * HOUR } };
const draft = (o) => Object.assign({}, DRAFT, o || {});
const asked = (sb, d, role) => rowsOf(sb.Attention.index(d, me(role || 'owner'), NOW), 'notClaim');

const suggestCheck = (o) => {
  const sb = load(o);
  let r = asked(sb, claimData({ claims: [draft()] }));
  assert.strictEqual(r.length, 1, 'a suggestion waiting for the owner is not a row');
  same([r[0].band, r[0].tone, r[0].id], [3, 'warn', 'notClaim:i1'], 'band 3, Waiting');
  assert.strictEqual(r[0].t, 'Claim on RJ14 PX 0001: Vajid suggests not claiming');
  assert(/^Suggested .+\. Reason: Cheaper to repair ourselves\.$/.test(r[0].sub), 'the reason: ' + r[0].sub);
  assert.strictEqual(Math.round(r[0].basis), 5, 'ranked by the hours it has waited');
  assert.strictEqual(r[0].to, 'claims');
  same(r[0].params, { claim: 'i1' }, 'the row opens Claims and then the claim, where it is decided');
  // Beside the accident's own row, not in place of it: the insurer's hours run until somebody decides.
  const all = sb.Attention.index(claimData({ claims: [draft()] }), me('owner'), NOW);
  assert.strictEqual(rowsOf(all, 'claim').length, 1, 'the untold accident\'s own row went');
  assert.strictEqual(all.counts.waiting, all.rows.filter((x) => x.band === 3).length, 'and the Waiting count holds it');
  // No bus: the driver's name in its place.
  r = asked(sb, claimData({ claims: [draft()], incidents: [Object.assign({}, INC, { busId: null })] }));
  assert.strictEqual(r[0].t, 'Claim on Ramesh: Vajid suggests not claiming');
  // A long reason is drawn whole: this screen does not cut a reason.
  const long = 'x'.repeat(290);
  assert(asked(sb, claimData({ claims: [draft({ notClaimSuggest: { why: long, by: 'u-sup', at: NOW - HOUR } })] }))[0].sub.indexOf(long) > 0, 'the reason is cut');
  // Answered: gone.
  for (const over of [{ closed: { how: 'notclaimed', why: 'x', by: 'u-own', at: NOW } }, { sentAt: NOW - HOUR }, { toldOtherWayAt: NOW - HOUR }, { notClaimSuggest: null }])
    same(asked(sb, claimData({ claims: [draft(over)] })), [], 'an answered suggestion is still a row: ' + JSON.stringify(over));
};
test('a suggestion not to claim is a band-3 row for the owner with who and why, and goes once it is answered', () => suggestCheck());
// TRIPWIRE (b): the owner's row for a pending suggestion dropped.
mutant('the owner\'s row for a waiting suggestion dropped', ATT, 'const items = C.suggestItems(read, now) || EMPTY;', 'const items = EMPTY;', (src) => suggestCheck({ att: src }));

const suggestRoleCheck = (o) => {
  const sb = load(o);
  for (const role of ['supervisor', 'office', 'store', 'crewmanager', 'mechanic', 'driver'])
    same(asked(sb, claimData({ claims: [draft()] }), role), [], role + ' is asked to decide what only the owner may');
};
test('nobody but the owner gets that row, the supervisor who made the suggestion included', () => suggestRoleCheck());
mutant('the suggestion row on the supervisor\'s capability', ATT, "{ key: 'notClaim', cap: 'notClaim',", "{ key: 'notClaim', cap: 'suggestNotClaim',", (src) => suggestRoleCheck({ att: src }));

/* =====================================================================================================
 * 3.9 ONLY BUSES IN SERVICE (insurance-tracker-owner-answers.md section 1)
 * Opening Attention asks which buses are in service, through Policy.refreshActive: what it asks of whom and how often is
 * Policy's rule (test_v2_policy.js 18). A bus not seen in 30 days is warned about nowhere.
 * ===================================================================================================== */

const openCheck = (o) => {
  for (const role of ['owner', 'supervisor', 'office', 'mechanic']) {
    const sb = load(Object.assign({ role: role }, o));
    let asks = 0;
    sb.DB.putRaw = () => Promise.resolve();
    sb.DB.get = (s, id) => { if (id === 'insActive') asks++; return Promise.resolve(null); };   // the first thing an ask that is allowed does
    sb.Attention.mount();
    const first = asks;
    sb.Attention.unmount(); sb.Attention.mount();
    same([first, asks], [0, 0], role + ': no way to ask, and nothing was asked');
    sb.Policy._reset();
    sb.Sync.insuranceActive = () => Promise.resolve({ offline: true });
    sb.Attention.unmount(); sb.Attention.mount();
    const once = asks;
    sb.Attention.unmount(); sb.Attention.mount();
    same([once, asks], role === 'mechanic' ? [0, 0] : [1, 1], role + ': asked as the list opens, and not again when it is opened again at once');
  }
};
test('opening Attention asks which buses are in service: for a holder of insurance, once in ten minutes', () => openCheck());
mutant('Attention never asks', ATT, "if (p && typeof p.refreshActive === 'function') p.refreshActive();", '', (src) => openCheck({ att: src }));
mutant('asked each time it opens', POLICY, 'var ACTIVE_EVERY = 600000;', 'var ACTIVE_EVERY = 0;', (src) => openCheck({ policy: src }));
mutant('asked for somebody who keeps no policies', POLICY, "if (!can('insurance') || offline() || !S", 'if (offline() || !S', (src) => openCheck({ policy: src }));

/* The live shape with 96 buses running (the count the owner's answer was measured on): the one row counts those. */
const runningCheck = (o) => {
  const sb = load(o);
  const d = liveShape();
  const run = d.buses.slice(0, 96).map((b) => ({ busId: b.id, reg: b.regNo.replace(/ /g, ''), sources: ['gps'], lastSeen: NOW - DAY }));
  d.meta.push({ key: 'insActive', asOf: NOW, days: 30, at: NOW, buses: run });
  const rows = rowsOf(sb.Attention.index(d, me('owner'), NOW), 'insurance');
  same(rows.length, 1, 'one row');
  assert.strictEqual(rows[0].t, '96 buses have no current insurance recorded', 'it counts the 96 in service, not 273');
};
test('the live shape with 96 buses in service: one row, of 96', () => runningCheck());
mutant('a parked bus warned about', POLICY, 'if (st.notSeen) continue;                    // parked or gone: nothing to warn about', '', (src) => runningCheck({ policy: src }));

/* =====================================================================================================
 * 4. WORDS
 * ===================================================================================================== */

test('every IN6 word is registered by attention.js with English and a Hindi draft', () => {
  const sb = load();
  const ids = ['attInsSoon', 'attInsToday', 'attInsExpired', 'attUnitBus', 'attInsHand', 'attInsNoneT', 'attInsNoneWhy',
               'attInsNoneA', 'attInsNoneB', 'attClaimQuiet', 'attClaimQuietNoNo', 'attClaimLook', 'attClaimLookNoNo',
               'attClaimQuietWhy', 'attClaimLookNote', 'attClaimSuggest', 'attClaimSuggestWhy'];
  for (const id of ids) {
    const m = new RegExp('\\n    ' + id + ':\\s*\\{[^\\n]*hi:\\s*(\'[^\']*\'|\\{[^}]*\\})[^\\n]*// NEW \\(draft\\)').exec(ATT);
    assert(m, 'attention.js does not register ' + id + ' with a Hindi draft marked NEW (draft)');
    assert(/[ऀ-ॿ]/.test(m[1]), id + ' has no Hindi');
    assert(String(sb.w(id, 2)).length > 0, id + ' has no English');
    assert.strictEqual(sb.W.pending().indexOf(id), -1, id + ' is pending');
  }
});

console.log(fails ? '\n  ' + fails + ' FAILED' : '\n  all ok');
process.exit(fails ? 1 : 0);
