/* Tests for the insurance claim's front end: v2/ui/claims.js (the claim sheet, the insurer sheets, the shared rules),
 * its use by v2/screens/attention.js (the `claim` kind), and v2/ui/claims.css.
 * Run: node test_v2_claims.js
 *
 * At the repo ROOT, because scripts/run-tests.py discovers test_*.js there and does not recurse.
 *
 * Spec: docs/v2/plan/insurance-claim-mail-ui.md (section 13 binding), docs/v2/plan/insurance-claim-mail-ux.md
 * ("Answered on the owner's behalf"), docs/v2/plan/insurance-claim-mail-contract.md.
 *
 * The real files are loaded in a vm context, as index.html loads them, and the assertions are on what the module
 * returns. EVERY CHECK HAS A MUTANT BESIDE IT: the source is loaded again with the one line that check covers
 * broken, and the check is run against that copy and must fail. A check whose mutant passes is reported as a
 * failure here, because a check that cannot fail is decoration (CLAUDE.md).
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
// The claim's rules and writes (claimrules.js) and its sheets, as one text in index.html's order: a mutant breaks either.
const CLAIMS = read(V2('claimrules.js')) + '\n' + read(V2('ui', 'claims.js'));
const ATT = read(V2('screens', 'attention.js'));
const CSS = read(V2('ui', 'claims.css'));
const OVERLAY = read(V2('ui', 'overlay.js'));

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
}

/* A broken copy of a source must make the check fail. `find` must occur in the source exactly once, so a mutant that
 * silently stops matching (the code moved) is itself a failure, not a pass. */
function mutant(name, src, find, repl, check) {
  test(name + ' -- MUTANT must fail', () => {
    const n = src.split(find).length - 1;
    assert.strictEqual(n, 1, 'the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
    const broken = src.replace(find, repl);
    let failed = false;
    try { check(broken); } catch (e) { failed = true; }
    assert(failed, 'the check still passes with the source broken: ' + find + '  ->  ' + repl);
  });
}

// Arrays made inside the vm context have that context's prototype, so they are compared as JSON.
function same(a, b, msg) { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg); }

// Checks that wait on the sheet's promises run after the rest, in order, at the end of the file.
const QUEUED = [];
const testAsync = (name, fn) => QUEUED.push([name, fn]);
const mutantAsync = (name, src, find, repl, check) => QUEUED.push([name + ' -- MUTANT must fail', async () => {
  const n = src.split(find).length - 1;
  assert.strictEqual(n, 1, 'the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
  let failed = false;
  try { await check(src.replace(find, repl)); } catch (e) { failed = true; }
  assert(failed, 'the check still passes with the source broken: ' + find + '  ->  ' + repl);
}]);

const H = 3600000;
const NOW = Date.UTC(2026, 11, 5, 6, 0, 0);   // 5 Dec 2026, 11:30 IST

function sandbox(o) {
  o = o || {};
  const html = { lang: o.lang || 'en', setAttribute: function (k, v) { if (k === 'lang') html.lang = v; }, getAttribute: function () { return null; } };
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
    S: { user: { id: 'u1', role: o.role || 'owner', name: 'A' }, route: null, stack: [], cache: {} },
    Boot: { density: function () { return 'yard'; }, replica: function () { return { behind: 0, complete: true }; } },
    Sync: { info: function () { return { pending: 0, lastError: '', status: 'synced', lastSyncAt: 1 }; } },
    V2: { openSheet: function () { return { dialog: true }; }, toast: function () {} },
    DB: { all: function () { return Promise.resolve([]); }, get: function () { return Promise.resolve(null); },
          dirtySnapshot: function () { return new Set(); }, clearDirty: function () {}, pruneBefore: function () { return Promise.resolve(0); } }
  };
  sb.window = sb;
  return sb;
}

// The claim module alone, over the real icons and words (as index.html orders them).
function loadClaim(src, o) {
  const sb = sandbox(o);
  const ctx = vm.createContext(sb);
  for (const f of ['ui/icons.js', 'ui/words.js', 'ui/states.js']) vm.runInContext(read(V2(f)), ctx, { filename: V2(f) });
  sb.__before = sb.W.ids();
  vm.runInContext(src || CLAIMS, ctx, { filename: V2('ui', 'claims.js') });
  return sb;
}

// Attention with the claim module under it: the shell's order, as test_v2_attention.js loads it.
const ATT_SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/nav.js', 'fmt.js', 'caps.js', 'router.js', 'night.js',
                 'seats.js', 'cache.js', 'shell.js'];
function loadAttention(claimSrc, attSrc) {
  const sb = sandbox();
  const ctx = vm.createContext(sb);
  for (const f of ATT_SRC) vm.runInContext(read(V2(f)), ctx, { filename: V2(f) });
  vm.runInContext(claimSrc || CLAIMS, ctx, { filename: V2('ui', 'claims.js') });
  vm.runInContext(attSrc || ATT, ctx, { filename: V2('screens', 'attention.js') });
  sb.Policy = { STORE: 'policies' };      // Policies is not loaded here; the claim rows ask it which store the policies are in
  sb.Attention._reset();
  return sb;
}

/* ---------- fixtures ---------- */
const INS = { id: 'ins-a', name: 'New India', email: 'claims@newindia.example' };
const GARAGE = { key: 'garage', insurers: [INS], policyInsurer: { 'AB12/34': 'ins-a' } };
const BUS = { id: 'b1', regNo: 'MP09 AB 1234',
              docs: [{ id: 'p1', type: 'Insurance', number: 'ab 12 / 34', expiry: '2027-03-31', photo: 'data:image/jpeg;base64,PAPER' }] };
const DRIVER = { id: 'd1', name: 'Ramesh', docs: { license: { photo: 'data:image/jpeg;base64,LICFRONT', photoBack: 'data:image/jpeg;base64,LICBACK' } } };
const garageWith = (ins, link) => ({ key: 'garage', insurers: [ins], policyInsurer: link === false ? {} : { 'AB12/34': ins.id } });
const INC = { id: 'i1', type: 'accident', driverId: 'd1', busId: 'b1', at: NOW - 10 * H, note: 'Hit a pole', photo: 'data:image/jpeg;base64,DMG1' };

function ctxFor(o) {
  return Object.assign({ inc: INC, claim: null, bus: BUS, driver: DRIVER, garage: GARAGE, users: [], vals: { draft: {} },
                         preview: { mailSet: true, subject: 'S', body: 'B', stoppers: [], digest: '0123456789abcdef' }, pstate: 'ok', canSend: true, offline: false,
                         sending: false, result: null, uploading: 0, pendingKeys: {}, now: NOW }, o || {});
}

/* =====================================================================================================
 * 1. THE RULES
 * ===================================================================================================== */

const policyCheck = (src) => {
  const C = loadClaim(src).Claim;
  assert.strictEqual(C.policyKey(' ab 12 / 34 '), 'AB12/34', 'the policy key is trimmed, upper case, with no spaces (contract 4.3)');
};
test('1.1 a policy number is matched by its key: no spaces, upper case', () => policyCheck());
mutant('1.1', CLAIMS, ".replace(/\\s+/g, '').toUpperCase()", ".replace(/\\s+/g, '')", policyCheck);

const insurerForCheck = (src) => {
  const C = loadClaim(src).Claim;
  const g = { insurers: [INS, { id: 'ins-b', name: 'Other', email: 'x@y.example' }], policyInsurer: { 'AB12/34': 'ins-a', ZZ9: 'ins-b', QQ1: 'gone' } };
  assert.strictEqual((C.insurerFor(g, 'ab12/34') || {}).id, 'ins-a', 'the paper\'s number finds its insurer through the key');
  assert.strictEqual(C.insurerFor(g, 'QQ1'), null, 'a link to an insurer no longer listed is no link');
  assert.strictEqual(C.insurerFor(g, 'NOPE'), null, 'an unlinked number has no insurer');
};
test('1.2 the insurer of a policy is the one whose list holds its key, else none', () => insurerForCheck());
mutant('1.2', CLAIMS, "function policyKey(n) { return String(n == null ? '' : n).replace(/\\s+/g, '').toUpperCase(); }",
       "function policyKey(n) { return String(n == null ? '' : n); }", insurerForCheck);

const hoursCheck = (src) => {
  const C = loadClaim(src).Claim;
  const a = C.hours(NOW - 10 * H, 48, NOW);
  same([a.late, a.under, a.n], [false, false, 38], '10 hours into 48 is 38 left');
  const b = C.hours(NOW - 47.5 * H, 48, NOW);
  same([b.late, b.under, b.n], [false, true, 0], 'half an hour left is "less than an hour"');
  const c = C.hours(NOW - 49.2 * H, 48, NOW);
  same([c.late, c.n], [true, 2], '1.2 hours past is 2 hours late (rounded up)');
  const d = C.hours(NOW - 10.5 * H, 48, NOW);
  assert.strictEqual(d.n, 37, '37.5 hours left is 37 (rounded down)');
  assert.strictEqual(C.hoursWords(c), '2 hours late');
  assert.strictEqual(C.hoursWords(a), '38 hours left');
};
test('1.3 hours left round down, hours late round up, under an hour is its own words (UI 2.2)', () => hoursCheck());
mutant('1.3a', CLAIMS, "return { late: true, under: false, n: Math.ceil(-left), left: left };",
       "return { late: true, under: false, n: Math.floor(-left), left: left };", hoursCheck);
mutant('1.3b', CLAIMS, "if (left >= 0) return { late: false, under: true, n: 0, left: left };", "", hoursCheck);

const windowCheck = (src) => {
  const C = loadClaim(src).Claim;
  assert.strictEqual(C.windowHours({ hours: 24 }), 24, 'the insurer\'s own window');
  assert.strictEqual(C.windowHours({}), 48, 'none set is 48 hours');
  assert.strictEqual(C.windowHours(null), 48, 'no insurer is 48 hours');
};
test('1.4 the window is the insurer\'s hours, else 48', () => windowCheck());
mutant('1.4', CLAIMS, "return num(h) && h >= 1 && h <= 720 ? Math.floor(h) : DEFAULT_HOURS;", "return DEFAULT_HOURS;", windowCheck);

const stopCheck = (src) => {
  const C = loadClaim(src).Claim;
  const codes = (o) => C.stoppersFor(Object.assign({ fields: { busId: 'b1', accidentAt: NOW - H }, bus: BUS, garage: GARAGE, uploading: 0, now: NOW }, o))
    .map((s) => s.code);
  same(codes({}), [], 'a bus with a linked policy and an address stops nothing');
  same(codes({ fields: { busId: null }, bus: null, garage: {} }), ['no_bus', 'no_insurers'], 'no bus, then no insurers, in that order');
  same(codes({ bus: { id: 'b1', regNo: 'X', docs: [] } }), ['no_paper']);
  same(codes({ bus: { id: 'b1', regNo: 'X', docs: [{ type: 'insurance', number: ' ', expiry: '2027-01-01' }] } }), ['no_policy_number']);
  same(codes({ garage: garageWith({ id: 'z', name: 'Z', email: 'z@z.example' }, false) }), ['no_insurer']);
  same(codes({ garage: garageWith({ id: 'z', name: 'Z', email: '' }) }), ['no_address']);
  same(codes({ uploading: 2, fields: { busId: 'b1', accidentAt: NOW + 2 * H } }), ['uploading', 'accident_in_future']);
};
test('1.5 what stops Send, in the UI\'s order (2.1 part 2)', () => stopCheck());
mutant('1.5a', CLAIMS, "else if (policy && !ins) out.push({ code: 'no_insurer', policy: policy });", "", stopCheck);
mutant('1.5b', CLAIMS, "if (o.uploading > 0) out.push({ code: 'uploading', n: o.uploading });", "", stopCheck);

const insProblemCheck = (src) => {
  const C = loadClaim(src).Claim;
  const list = [INS];
  assert.strictEqual(C.insurerProblem({ name: '' }, list).word, 'meInsNeedName');
  assert.strictEqual(C.insurerProblem({ name: 'new  india' }, list).word, 'meInsSame', 'a name already there, spaces and case aside');
  assert.strictEqual(C.insurerProblem({ name: 'new india' }, list, 'ins-a'), null, 'its own name is not a clash');
  assert.strictEqual(C.insurerProblem({ name: 'B', email: 'not-an-address' }, list).word, 'meInsBadMail');
  assert.strictEqual(C.insurerProblem({ name: 'B', email: 'a@b.example', cc: 'c@d.example, nope' }, list).word, 'meInsBadCc');
  assert.strictEqual(C.insurerProblem({ name: 'B', hours: '0' }, list).word, 'meInsBadHours');
  assert.strictEqual(C.insurerProblem({ name: 'B', email: 'a@b.example', hours: '72' }, list), null);
};
test('1.6 the insurer sheet\'s refusals, first one first (UI 5.3)', () => insProblemCheck());
mutant('1.6', CLAIMS, "if (mail && !isAddress(mail)) return { code: 'badMail', field: 'email', arg: mail };", "", insProblemCheck);

/* =====================================================================================================
 * 2. THE CLAIM SHEET
 * ===================================================================================================== */

const licCheck = (src) => {
  const C = loadClaim(src).Claim;
  const atts = C.attachmentsFor(INC, { attach: {}, photos: [] }, BUS.docs[0], DRIVER.docs.license);
  const by = {};
  atts.forEach((a) => { by[a.key] = a; });
  assert.strictEqual(by.licFront.ticked, false, 'the licence front is OFF by default (UX: answered on the owner\'s behalf)');
  assert.strictEqual(by.licBack.ticked, false, 'the licence back is OFF by default');
  assert.strictEqual(by['inc:0'].ticked, true, 'the damage photo is on by default');
  assert.strictEqual(by.paper.ticked, true, 'the insurance paper is on by default');
  const html = C.bodyHtml(ctxFor());
  assert(!/LICFRONT|LICBACK/.test(html), 'an unticked licence photo is not loaded: no <img> carries it');
  assert(/DMG1/.test(html), 'the damage photo is drawn');
  const on = C.bodyHtml(ctxFor({ vals: { draft: { attach: { licFront: true } } } }));
  assert(/LICFRONT/.test(on) && !/LICBACK/.test(on), 'ticking the front loads the front, and only it');
};
test('2.1 the licence is unticked and not loaded by default; damage and paper are ticked', () => licCheck());
mutant('2.1a', CLAIMS, "add('licFront', 'licFront', (lic || {}).photo, false);", "add('licFront', 'licFront', (lic || {}).photo, true);", licCheck);
mutant('2.1b', CLAIMS, "var pic = (lic && !a.ticked) || a.pdf ? draw('doc', MARK)", "var pic = a.pdf ? draw('doc', MARK)", licCheck);

const pdfCheck = (src) => {
  const C = loadClaim(src).Claim, R = C.policyKey(BUS.docs[0].number);
  const pol = { id: 'po-x', kind: 'policy', busId: BUS.id, number: BUS.docs[0].number, numberKey: R, expiry: '2099-01-01', pdf: ['/uploads/POLICYDOC.pdf'] };
  const html = C.bodyHtml(ctxFor({ policies: [pol] }));
  assert(!/<img[^>]*POLICYDOC/.test(html), 'a PDF is no picture: it is drawn as its mark');
  assert(/data-pc-tick="paper" checked/.test(html), 'and it goes unless it is unticked');
  assert(/<img[^>]*POLICYDOC\.jpg/.test(C.bodyHtml(ctxFor({ policies: [Object.assign({}, pol, { pdf: ['/uploads/POLICYDOC.jpg'] })] }))), 'a photo of it is drawn');
};
test('2.1c the Insurance paper is the policy\'s document, a PDF drawn as its mark', () => pdfCheck());
mutant('2.1d', CLAIMS, "Rules.docOf(ctx));", "undefined);", pdfCheck);

const orderCheck = (src) => {
  const C = loadClaim(src).Claim;
  const inc = Object.assign({}, INC, { photos: ['data:image/jpeg;base64,DMG1', 'data:image/jpeg;base64,DMG2'] });
  const atts = C.attachmentsFor(inc, { photos: ['data:image/jpeg;base64,CL1'] }, BUS.docs[0], DRIVER.docs.license);
  same(atts.map((a) => a.key), ['inc:0', 'inc:1', 'cl:0', 'paper', 'licFront', 'licBack'],
    'the incident\'s photo then its list (deduplicated), the claim\'s own, the paper, the licence: the mail\'s order');
};
test('2.2 the attachments are in the mail\'s order, the incident\'s photo not counted twice', () => orderCheck());
mutant('2.2', CLAIMS, "for (i = 0; i < cp.length; i++) { n++; add('cl:' + i, 'damage', cp[i], true, n); }", "", orderCheck);

const whyCheck = (src) => {
  const C = loadClaim(src).Claim;
  const w = (o) => { const r = C.whyNot(ctxFor(o)); return r && (r.word || r.text); };
  assert.strictEqual(w({ canSend: false, offline: true, preview: { mailSet: false } }), 'pcWhyPerm', 'permission is said first');
  assert.strictEqual(w({ offline: true, preview: { mailSet: false } }), 'pcWhyOffline', 'then the connection');
  assert.strictEqual(w({ preview: { mailSet: false, stoppers: [] }, garage: {} }), 'pcWhyNoMail', 'then the server\'s mail');
  assert.strictEqual(w({ garage: garageWith({ id: 'z', name: 'Z', email: 'z@z.example' }, false) }), 'pcWhyNoInsurer');
  assert.strictEqual(w({ garage: garageWith({ id: 'z', name: 'Z', email: '' }) }), 'pcWhyNoAddress');
  assert(/See above/.test(w({ bus: null })), 'any other stopper is its own words and "See above"');
  assert.strictEqual(w({ pstate: 'asking', preview: null }), 'pcWhyChecking', 'last, the preview still being asked');
  assert.strictEqual(w({}), null, 'nothing stops it: no reason');
};
test('2.3 why Send cannot be pressed: the first reason, in the spec\'s order (UI 2.6)', () => whyCheck());
mutant('2.3a', CLAIMS, "if (!ctx.canSend) return { code: 'noPermission' };", "", whyCheck);
mutant('2.3b', CLAIMS, "    if (!held) return { code: ctx.pstate === 'failed' ? 'noPreview' : 'checking', again: ctx.pstate === 'failed' };", "", whyCheck);

const sendWordsCheck = (src) => {
  const C = loadClaim(src).Claim;
  assert.strictEqual(C.sendWords(ctxFor()), 'Send to New India (claims@newindia.example)', 'Send names the insurer and the address');
  const exp = C.sendWords(ctxFor({ inc: Object.assign({}, INC, { at: Date.UTC(2027, 4, 1, 6) }) }));
  assert(/^Policy ran out .*Send anyway to New India \(claims@newindia\.example\)$/.test(exp), 'an expired paper is said on the button itself: ' + exp);
  assert(/Sending to New India/.test(C.sendWords(ctxFor({ sending: true }))), 'while sending, the button says so');
  // Renewed ahead of time and the policy before it not written here: the one there is begins after the accident, and the button says that.
  const term = { id: 'po-y', kind: 'policy', busId: BUS.id, number: BUS.docs[0].number, start: '2026-12-31', expiry: loadClaim(src).ClaimRules.paperDay(BUS.docs[0].expiry) };
  const early = ctxFor({ policies: [term] });
  assert(/^Policy starts .*Send anyway to New India \(claims@newindia\.example\)$/.test(C.sendWords(early)), 'a policy that had not begun is said on the button itself: ' + C.sendWords(early));
  assert(/This policy starts on [^<]*, after the accident on /.test(C.bodyHtml(early)), 'and above it, with both days');
  const html = C.bodyHtml(ctxFor());
  assert(/data-pc="pcSend"(?![^>]*aria-disabled)/.test(html), 'Send is pressable when nothing stops it');
  assert(/data-pc="pcSend"[^>]*aria-disabled="true"/.test(C.bodyHtml(ctxFor({ offline: true }))), 'offline, Send is not pressable');
};
test('2.4 the Send button names the address, says an expired policy, and is off with a reason', () => sendWordsCheck());
mutant('2.4a', CLAIMS, "if (ex) return { code: 'expired', insurer: name, address: mail, expiry: ex.expiry };", "", sendWordsCheck);
mutant('2.4b', CLAIMS, "var off = ctx.sending || !!why;", "var off = ctx.sending;", sendWordsCheck);
mutant('2.4c', CLAIMS, "if (s.code === 'notBegun') return say('pcSendBegins', { start: dayWords(s.start), insurer: s.insurer, address: s.address });", "", sendWordsCheck);

const CODES = ['smtp_auth', 'smtp_no_tls', 'smtp_unreachable', 'smtp_address', 'too_large', 'mail_not_set', 'no_permission', 'no_bus',
               'no_insurer', 'no_address', 'uploading', 'accident_in_future', 'too_many_photos', 'claim_already_sent'];
const failCheck = (src) => {
  const C = loadClaim(src).Claim;
  const seen = {};
  for (const code of CODES) {
    const t = C.failWords({ code: code, error: 'server words', address: 'bad@x.example', insurer: 'Z', reg: 'R', n: 1, policy: 'P' });
    assert(/^Not sent/.test(t), code + ' says "Not sent": ' + t);
    seen[t] = (seen[t] || []).concat(code);
  }
  assert(/bad@x\.example/.test(C.failWords({ code: 'smtp_address', address: 'bad@x.example' })), 'the refused address is named');
  ['smtp_auth', 'smtp_no_tls', 'smtp_unreachable', 'too_large', 'mail_not_set', 'no_permission'].forEach((c) => {
    const t = C.failWords({ code: c });
    assert.strictEqual(seen[t].length, 1, c + ' has words of its own, not shared with ' + seen[t].join(', '));
  });
};
test('2.5 every refusal code is a "Not sent" block in its own words (contract 2.3)', () => failCheck());
mutant('2.5', CLAIMS, "case 'smtp_auth': return say('pcFailAuth');", "case 'smtp_auth': return say('pcFailReach');", failCheck);

/* Review finding 6: every refusal code in contract 2.3, and the client's own, has words of its own -- never the
 * catch-all, never the server's English after a Hindi start. */
const ALL_CODES = ['unauthorized', 'no_permission', 'bad_request', 'incident_not_on_server', 'incident_gone', 'not_an_accident',
                   'told_other_way', 'mail_not_set', 'no_bus', 'no_paper', 'no_policy_number', 'no_insurers', 'no_insurer',
                   'no_address', 'accident_in_future', 'too_many_photos', 'uploading', 'preview_changed', 'sending',
                   'photo_not_on_server', 'too_large', 'attachment_unreachable', 'smtp_auth', 'smtp_no_tls', 'smtp_unreachable',
                   'smtp_address', 'smtp_too_large', 'smtp_other', 'sent_not_recorded', 'rate_limited', 'server_error', 'no_answer'];
const RES = (code) => ({ code: code, error: 'SERVER ENGLISH', address: 'bad@x.example', byName: 'Ravi', limitMb: 20, insurer: 'Z',
                         reg: 'R', n: 1, policy: 'P', field: 'copy addresses', items: [{ key: 'cl:0', name: 'Damage photo 3' }] });
const ownWordsCheck = (src) => {
  const C = loadClaim(src).Claim;
  const fallback = C.failWords({ code: 'zz_not_a_code' });
  assert(/\(zz_not_a_code\)/.test(fallback), 'an unknown code is still named: ' + fallback);
  const seen = {};
  for (const code of ALL_CODES) {
    const t = C.failWords(RES(code));
    assert(t && t.indexOf('(' + code + ')') < 0, code + ' has words of its own, not the catch-all: ' + t);
    assert(!/SERVER ENGLISH/.test(t), code + ' does not draw the server\'s English: ' + t);
    assert(!seen[t], code + ' shares its words with ' + seen[t] + ': ' + t);
    seen[t] = code;
  }
  assert(/Ravi is sending/.test(C.failWords(RES('sending'))), '"sending" names who is sending (contract 2.3 byName)');
  assert(/Someone else is sending/.test(C.failWords({ code: 'sending' })), 'and says so when the server has no name');
  assert(/Damage photo 3/.test(C.failWords(RES('photo_not_on_server'))), 'an attachment is named in the sheet\'s words');
  assert(/\(Copy to\)/.test(C.failWords(RES('bad_request'))), 'a bad_request names its field in the sheet\'s words');
  assert(/20 MB/.test(C.failWords(RES('too_large'))), 'too_large says the limit');
  const out = C.bodyHtml(ctxFor({ result: { kind: 'fail', code: 'unauthorized', words: C.failWords(RES('unauthorized')) } }));
  assert(/Sign in again/.test(out) && /data-pc="pcSignIn"/.test(out), '"unauthorized" offers to sign in again');
  const hi = loadClaim(src, { lang: 'hi' });
  hi.document.documentElement.lang = 'hi';
  for (const code of ALL_CODES) {
    const t = hi.Claim.failWords(RES(code));
    const rest = t.replace(/bad@x\.example|Ravi|MB/g, '');
    assert(/[ऀ-ॿ]/.test(t) && !/[A-Za-z]{3,}/.test(rest), code + ' in Hindi is Hindi, with no English after it: ' + t);
  }
};
test('2.12 every refusal code has its own words, in Hindi too; "sending" names who; signed out offers sign-in (review finding 6)', () => ownWordsCheck());
const signInFlowCheck = async (src) => {
  const s = sheet(src, { send: () => ({ ok: false, code: 'unauthorized', error: 'unauthorized', status: 401 }) });
  const did = [];
  s.sb.V2.closeSheet = () => did.push('close');
  s.sb.Boot.signInAgain = () => did.push('pin');
  await s.open();
  await s.press();
  assert(/data-pc="pcSignIn"/.test(s.html()), 'a send refused for its session offers "Sign in again"');
  assert(!/unauthorized/.test(s.toasts.join(' ')), 'and the toast is the sheet\'s words, not the server\'s');
  s.act('pcSignIn');
  same(did, ['close', 'pin'], 'pressed, the sheet closes (its draft is kept) and the PIN pad is asked for');
};
testAsync('2.13 "Sign in again" closes the sheet and asks Boot for the PIN pad (review finding 6)', () => signInFlowCheck());
mutantAsync('2.13a', CLAIMS, "      if (B && typeof B.signInAgain === 'function') B.signInAgain();", "", signInFlowCheck);
mutant('2.12a', CLAIMS, "case 'smtp_no_tls': return say('pcFailNoTls');", "", ownWordsCheck);
mutant('2.12b', CLAIMS, "case 'sending': return text(res.byName) ? say('pcFailSending', { name: text(res.byName) }) : say('pcFailSendingAnon');",
       "case 'sending': return say('pcFailSendingAnon');", ownWordsCheck);
mutant('2.12c', CLAIMS, "      + (r.code === 'unauthorized' ? pcBtn('pcSignIn', say('pcSignIn'), '') : '') + '</div>';", "      + '</div>';", ownWordsCheck);
mutant('2.12d', CLAIMS, "case 'bad_request': fw = fieldWords(res.field);", "case 'bad_requestX': fw = fieldWords(res.field);", ownWordsCheck);
mutant('2.12e', CLAIMS, "&& m) return say('pcAttDamage', { n: Number(m[1]) });", "&& m) return text(it && it.name);", ownWordsCheck);
mutant('2.12f', CLAIMS, "pcFailBusy: { en: 'Not sent. The server is busy. Try again in a minute.', hi: 'नहीं भेजा। सर्वर व्यस्त है। एक मिनट बाद फिर कोशिश कीजिए।' },",
       "pcFailBusy: { en: 'Not sent. The server is busy. Try again in a minute.', hi: 'नहीं भेजा। The server is busy.' },", ownWordsCheck);

const sentCheck = (src) => {
  const C = loadClaim(src).Claim;
  const claim = { id: 'cl-i1', incidentId: 'i1', sentAt: NOW - H, sentBy: 'u1', sentByName: 'Owner', sentFrom: 'garage@x.example',
                  sentTo: ['claims@newindia.example'], sentCc: [], sentSubject: 'SERVER-SUBJECT', sentBody: 'SERVER-BODY',
                  sentAttached: ['Damage photo 1'], note: 'DRAFT-NOTE' };
  const html = C.bodyHtml(ctxFor({ claim: claim, preview: { mailSet: true, subject: 'PREVIEW-SUBJECT', body: 'PREVIEW-BODY' } }));
  assert(/SERVER-SUBJECT/.test(html) && /SERVER-BODY/.test(html), 'the sent sheet is drawn from the record\'s sent* fields');
  assert(!/PREVIEW-SUBJECT|PREVIEW-BODY/.test(html), 'and not from the preview');
  assert(!/data-pc="pcSend"/.test(html), 'a sent claim has no Send');
  assert(/data-pc-field="claimNo"/.test(html), 'it takes the claim number');
};
test('2.6 a sent claim is drawn from the server\'s sent* record: no Send, a claim number box', () => sentCheck());
mutant('2.6', CLAIMS, "function stateOf(cl) { return cl && cl.sentAt ? 'sent'", "function stateOf(cl) { return cl && cl.sentAtX ? 'sent'", sentCheck);

const toldCheck = (src) => {
  const C = loadClaim(src).Claim;
  const claim = { id: 'cl-i1', incidentId: 'i1', toldOtherWayAt: NOW - H, toldOtherWayBy: 'u1', toldHow: 'phone', toldRef: 'REF-77' };
  const html = C.bodyHtml(ctxFor({ claim: claim }));
  assert(/REF-77/.test(html), 'the told sheet names the insurer\'s reference');
  assert(!/data-pc="pcSend"/.test(html), 'a told claim has no Send');
  assert.strictEqual(C.rowState(INC, claim, GARAGE, [BUS], NOW).state, 'told');
};
test('2.7 "Told another way" is its own state with its reference, and no Send', () => toldCheck());
mutant('2.7', CLAIMS, "if (st === 'told') return toldHtml(ctx);", "", toldCheck);

const sheetMarksCheck = (src) => {
  const C = loadClaim(src).Claim;
  const html = C.bodyHtml(ctxFor());
  assert(/data-sheet="claim" data-kept/.test(html), 'the draft is kept as typed, so closing asks nothing (overlay.js [data-kept])');
  assert(/class="pe-claim-send"/.test(html), 'Send sits in the sticky foot');
  assert(!/data-act=/.test(html), 'no claim control is a screen\'s data-act');
};
test('2.8 the draft sheet is kept as typed, its Send in the sticky foot, its controls its own', () => sheetMarksCheck());
mutant('2.8', CLAIMS, "'<div class=\"v2form\" data-sheet=\"claim\" data-kept data-incident=\"'", "'<div class=\"v2form\" data-sheet=\"claim\" data-incident=\"'", sheetMarksCheck);

/* ---------- the open sheet, pressed: a stub dialog whose click and input listeners are captured ----------
 * The real open(), askPreview(), press() and answered() run; the server is two stubs. What the sheet would draw is
 * read back through Claim._ctx() and the module's own bodyHtml, since the stub dialog has no regions to repaint. */
const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }
function sheet(src, o) {
  o = o || {};
  const sb = sandbox();
  const on = {};
  const dlg = { addEventListener: (t, fn) => { on[t] = fn; }, querySelector: () => null };
  const toasts = [], sends = [], asks = [];
  sb.V2 = { openSheet: () => dlg, toast: (t) => toasts.push(t) };
  sb.Caps = { can: (role, cap) => cap === 'sendClaim' ? role === 'owner' || role === 'supervisor' : true };
  const rows = { incidents: { i1: INC }, claims: {}, meta: { garage: GARAGE }, drivers: { d1: DRIVER } };
  sb.DB = { get: (s, id) => Promise.resolve((rows[s] || {})[id] || null), all: (s) => Promise.resolve(s === 'buses' ? [BUS] : []),
            put: (s, r) => { (rows[s] = rows[s] || {})[r.id] = r; return Promise.resolve(); } };
  sb.Sync = { info: () => ({ status: 'synced' }), now: () => NOW, kick: () => {},
              claimPreview: (id, d) => { asks.push(d); return o.preview ? o.preview(asks.length, d) : Promise.resolve(PV()); },
              claimSend: (id, d, digest) => { sends.push({ d: d, digest: digest }); return Promise.resolve(o.send ? o.send(digest) : { ok: true, sent: true }); } };
  const ctx = vm.createContext(sb);
  for (const f of ['ui/icons.js', 'ui/words.js', 'ui/states.js']) vm.runInContext(read(V2(f)), ctx, { filename: V2(f) });
  vm.runInContext(src || CLAIMS, ctx, { filename: V2('ui', 'claims.js') });
  const C = sb.Claim;
  const act = (name) => on.click({ target: { closest: () => ({ getAttribute: () => name }) }, preventDefault: () => {} });
  return {
    sb, C, toasts, sends, asks, act,
    open: async () => { C.open('i1'); await settle(); },
    press: async () => { act('pcSend'); await settle(); },
    type: (field, value) => on.input({ target: { getAttribute: () => field, value: value } }),
    html: () => C.bodyHtml(C._ctx()),
    ctx: () => C._ctx()
  };
}
const PV = (o) => Object.assign({ ok: true, state: 'draft', mailSet: true, maySend: true, subject: 'S', body: 'B', stoppers: [], warnings: [],
                                  attachments: [], digest: 'abcdef0123456789' }, o || {});

/* Review finding 2: a mail that went and was not recorded is never "Not sent" and never sendable again. */
const wentWordsCheck = (src) => {
  const C = loadClaim(src).Claim;
  const t = C.failWords({ code: 'sent_not_recorded', address: 'claims@newindia.example', error: 'server words' });
  assert(/went to claims@newindia\.example/.test(t) && /Do not send again/.test(t), 'it says the mail went, and to whom: ' + t);
  assert(!/Not sent|server words/.test(t), 'never "Not sent", and not the server\'s English: ' + t);
  const html = C.bodyHtml(ctxFor({ result: { kind: 'went', address: 'claims@newindia.example' } }));
  assert(/data-pc-went/.test(html) && /went to claims@newindia\.example/.test(html), 'the sheet draws its own block');
  assert(!/data-pc="pcSend"/.test(html), 'there is no Send to press again');
  assert(!/data-pc="pcTold"/.test(html), 'nor "Told the insurer another way", which would record a falsehood');
  assert(!/Not sent/.test(html), 'nothing on the sheet reads "Not sent"');
  const sb = loadClaim(src, { lang: 'hi' });
  sb.document.documentElement.lang = 'hi';
  const hi = sb.Claim.bodyHtml(ctxFor({ result: { kind: 'went', address: 'claims@newindia.example' } }));
  assert(/मेल claims@newindia\.example पर चला गया/.test(hi), 'in Hindi too');
};
test('2.9 "went, not saved" is its own state: no Send, no Told, never "Not sent" (review finding 2)', () => wentWordsCheck());
mutant('2.9a', CLAIMS, "case 'sent_not_recorded': return say('pcWent', { address: res.address || '' });", "", wentWordsCheck);
mutant('2.9b', CLAIMS, "    if (ctx.result && ctx.result.kind === 'went') {\n      return '<div class=\"pe-claim-fail\" data-pc-went>",
       "    if (false) {\n      return '<div class=\"pe-claim-fail\" data-pc-went>", wentWordsCheck);
mutant('2.9c', CLAIMS, "    if (ctx.result && ctx.result.kind === 'went') {\n      return '<p class=\"pe-claim-state\"",
       "    if (false) {\n      return '<p class=\"pe-claim-state\"", wentWordsCheck);

const wentFlowCheck = async (src) => {
  const s = sheet(src, { send: () => ({ ok: false, code: 'sent_not_recorded', address: 'claims@newindia.example', sentAt: NOW, status: 500 }) });
  await s.open();
  await s.press();
  assert.strictEqual(s.sends.length, 1, 'the press asked the server once');
  assert.strictEqual((s.ctx().result || {}).kind, 'went', 'the answer is held as "went, not saved"');
  assert(!/data-pc="pcSend"/.test(s.html()) && !/Not sent/.test(s.html()), 'and drawn so: no Send, no "Not sent"');
  await s.press();
  assert.strictEqual(s.sends.length, 1, 'a second press sends nothing');
  const p = sheet(src, { preview: () => Promise.resolve(PV({ digest: '', wentNotRecorded: { to: 'claims@newindia.example', at: NOW } })) });
  await p.open();
  assert.strictEqual((p.ctx().result || {}).kind, 'went', 'a preview that says it went opens the sheet in that state');
  await p.press();
  assert.strictEqual(p.sends.length, 0, 'and Send is not there to press');
};
testAsync('2.10 a press answered "went, not saved", or a preview saying so, leaves nothing to press (review finding 2)', () => wentFlowCheck());
mutantAsync('2.10a', CLAIMS, "    else if (code === 'sent_not_recorded') {", "    else if (false) {", wentFlowCheck);
mutantAsync('2.10b', CLAIMS, "        if (res.wentNotRecorded) {", "        if (false) {", wentFlowCheck);
mutantAsync('2.10c', CLAIMS, "    if (C.result && C.result.kind === 'went') return;", "", wentFlowCheck);

/* Review finding 3: Send is off until the server's preview, with its digest, has come back for the draft as it is
 * now; what goes to the insurer is what the sender saw (UI 13.6). */
const never = () => new Promise(() => {});
const previewFirstCheck = async (src) => {
  const wait = sheet(src, { preview: never });
  await wait.open();
  await wait.press();
  assert.strictEqual(wait.sends.length, 0, 'no preview yet: the press sends nothing');
  assert.strictEqual((wait.C.whyNot(wait.ctx()) || {}).word, 'pcWhyChecking', 'and Send says it is waiting for the server');
  const failed = sheet(src, { preview: () => Promise.resolve({ ok: false, code: 'rate_limited', status: 429 }) });
  await failed.open();
  await failed.press();
  assert.strictEqual(failed.sends.length, 0, 'a refused preview: the press sends nothing');
  const why = failed.C.whyNot(failed.ctx()) || {};
  assert.strictEqual(why.word, 'pcWhyNoPreview', 'and Send says the mail could not be shown');
  assert(/data-pc="pcAskAgain"/.test(failed.html()), 'with a way to ask again');
  const empty = sheet(src, { preview: () => Promise.resolve(PV({ digest: '' })) });
  await empty.open();
  await empty.press();
  assert.strictEqual(empty.sends.length, 0, 'a preview with no digest is not one Send can stand on');
  const ok = sheet(src, { preview: (n) => Promise.resolve(PV({ digest: 'digest-' + n })) });
  await ok.open();
  assert(/data-pc="pcSend"(?![^>]*aria-disabled)/.test(ok.html()), 'the preview came back: Send is pressable');
  ok.type('place', 'Near the toll');
  assert(/data-pc="pcSend"[^>]*aria-disabled="true"/.test(ok.html()), 'the draft changed: Send is off again until the new preview');
  await ok.press();
  assert.strictEqual(ok.sends.length, 0, 'a press on the old preview sends nothing');
  await new Promise((r) => setTimeout(r, 1000));          // kept after 500 ms, asked 300 ms later
  await settle();
  await ok.press();
  assert.strictEqual(ok.sends.length, 1, 'the new preview came back: the press sends');
  assert.strictEqual(ok.sends[0].digest, 'digest-2', 'with the digest of the preview for the draft as it is now');
  assert.strictEqual(ok.sends[0].d.place, 'Near the toll', 'and that draft');
};
testAsync('2.11 Send waits for the preview of the draft as it is now, and sends its digest (review finding 3)', () => previewFirstCheck());
mutantAsync('2.11a', CLAIMS, "    if (!held) return { code: ctx.pstate === 'failed' ? 'noPreview' : 'checking', again: ctx.pstate === 'failed' };", "", previewFirstCheck);
mutantAsync('2.11b', CLAIMS, "    var held = !!(p && ctx.pstate === 'ok' && text(p.digest) && !ctx.stale);", "    var held = !!(p && ctx.pstate === 'ok' && text(p.digest));", previewFirstCheck);
mutantAsync('2.11c', CLAIMS, "    var held = !!(p && ctx.pstate === 'ok' && text(p.digest) && !ctx.stale);", "    var held = !!(p && ctx.pstate === 'ok' && !ctx.stale);", previewFirstCheck);
mutantAsync('2.11d', CLAIMS, "    var c = cur;\n    edited(c);", "    var c = cur;", previewFirstCheck);

/* Review finding 7: overlay.js's close question skips fields inside [data-kept], and only those. The real overlay
 * needs a browser's <dialog> to open a sheet (test_ui_overlay.js, a browser test, cannot run here), so this takes
 * the real source of its "is something entered?" rule -- SKIP_TYPES, kept(), sheetPrint() and holds(), cut from
 * overlay.js as it stands -- and runs it over stub fields. A rule moved out of that span fails the cut, not quietly. */
function overlayRule(src) {
  const a = src.indexOf('  var SKIP_TYPES'), b = src.indexOf('  function holds(rec)');
  assert(a > 0 && b > a, 'overlay.js still holds SKIP_TYPES ... holds() in one span');
  const end = src.indexOf('\n', b);
  const sb = {};
  vm.createContext(sb);
  vm.runInContext(src.slice(a, end) + '\nthis.sheetPrint = sheetPrint; this.holds = holds;', sb, { filename: V2('ui', 'overlay.js') });
  return sb;
}
function field(o) {
  return { type: o.type || 'text', value: o.value || '', checked: !!o.checked, attrs: o.attrs || {},
           hasAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n); },
           getAttribute(n) { return this.hasAttribute(n) ? this.attrs[n] : null; },
           closest(sel) { return sel === '[data-kept]' && o.kept ? { kept: true } : null; } };
}
function dialog(fields, pickers) {
  return { querySelectorAll(sel) {
    if (sel === 'input, textarea, select') return fields;
    if (sel === '[data-picker]') return pickers || [];
    return [];
  } };
}
const keptCheck = (src) => {
  const O = overlayRule(src);
  const place = field({ value: 'NH 48', kept: true }), tick = field({ type: 'checkbox', checked: true, kept: true });
  const pick = field({ attrs: { 'data-picker': '', 'data-value': 'b1' }, kept: true });
  const claim = dialog([place, tick], [pick]);
  const rec = { dlg: claim, snap: O.sheetPrint(claim) };
  place.value = 'NH 48 near Shahpura'; tick.checked = false; pick.attrs['data-value'] = 'b2';
  assert.strictEqual(O.holds(rec), false, 'typing in the claim draft ([data-kept]) is not "something entered": closing asks nothing');
  const reading = field({ value: '' }), other = dialog([reading]);
  const rec2 = { dlg: other, snap: O.sheetPrint(other) };
  reading.value = '42010';
  assert.strictEqual(O.holds(rec2), true, 'another sheet with something typed still asks before it is closed');
  const bus = field({ attrs: { 'data-picker': '', 'data-value': '' } }), withPick = dialog([], [bus]);
  const rec3 = { dlg: withPick, snap: O.sheetPrint(withPick) };
  bus.attrs['data-value'] = 'b9';
  assert.strictEqual(O.holds(rec3), true, 'and a choice made in a picker outside [data-kept] still counts');
  const box = field({ value: '' }), mixed = dialog([field({ value: 'x', kept: true }), box]);
  const rec4 = { dlg: mixed, snap: O.sheetPrint(mixed) };
  box.value = 'CLM-1';
  assert.strictEqual(O.holds(rec4), true, 'a field outside [data-kept] on the same sheet still counts');
};
test('2.14 overlay.js: closing skips only fields inside [data-kept]; other sheets still ask (review finding 7)', () => keptCheck(OVERLAY));
mutant('2.14a', OVERLAY, "if (SKIP_TYPES.test(t) || e.hasAttribute('data-pk-q') || kept(e)) continue;",
       "if (SKIP_TYPES.test(t) || e.hasAttribute('data-pk-q')) continue;", keptCheck);
mutant('2.14b', OVERLAY, "for (i = 0; i < pk.length; i++) if (!kept(pk[i])) out.push(", "for (i = 0; i < pk.length; i++) out.push(", keptCheck);
mutant('2.14c', OVERLAY, "function kept(e) { return !!(e && typeof e.closest === 'function' && e.closest('[data-kept]')); }",
       "function kept(e) { return true; }", keptCheck);

/* =====================================================================================================
 * 3. ATTENTION: late is band 1 (Safety), in the window is band 3 (Waiting)
 * ===================================================================================================== */

const attData = () => ({
  incidents: [INC, Object.assign({}, INC, { id: 'i2', at: NOW - 60 * H }), Object.assign({}, INC, { id: 'i3', type: 'warning' }),
              Object.assign({}, INC, { id: 'i4' })],
  claims: [{ id: 'cl-i4', incidentId: 'i4', sentAt: NOW - H }],
  buses: [BUS], drivers: [DRIVER], meta: [GARAGE], policies: []
});
const attCheck = (claimSrc, attSrc) => {
  const sb = loadAttention(claimSrc, attSrc);
  const idx = sb.Attention.index(attData(), { id: 'u1', role: 'owner' }, NOW);
  const rows = idx.rows.concat(idx.unranked).filter((r) => r.kind === 'claim');
  const by = {};
  rows.forEach((r) => { by[r.id] = r; });
  same(Object.keys(by).sort(), ['claim:i1', 'claim:i2'], 'one row per accident not yet told; a warning and a sent claim are none');
  assert.strictEqual(by['claim:i1'].band, 3, 'in the window: band 3, Waiting');
  assert.strictEqual(by['claim:i2'].band, 1, 'late: band 1, Safety');
  assert.strictEqual(by['claim:i2'].to, 'people');
  assert.strictEqual(by['claim:i2'].params.claim, 'i2', 'the row opens the claim sheet on the driver\'s page');
  const none = sb.Attention.index(attData(), { id: 'u1', role: 'driver' }, NOW);
  assert(!none.rows.concat(none.unranked).some((r) => r.kind === 'claim'), 'a reader without sendClaim sees no claim rows');
};
test('3.1 a late claim ranks in Safety, one in its window in Waiting; a sent one is gone', () => attCheck());
mutant('3.1a', ATT, "band: late ? 1 : 3,", "band: 3,", (b) => attCheck(null, b));
mutant('3.1b', ATT, "const band = o.band || kind.band;", "const band = kind.band;", (b) => attCheck(null, b));
mutant('3.1c', CLAIMS, "if (cl && !cl._deleted && stateOf(cl) !== 'draft') continue;", "", (b) => attCheck(b));

/* =====================================================================================================
 * 4. WORDS AND THE FLOOR
 * ===================================================================================================== */

const hindiCheck = (src) => {
  const sb = loadClaim(src);
  const mine = sb.W.ids().filter((id) => sb.__before.indexOf(id) < 0);
  assert(mine.length > 100, 'the claim module registers its words (' + mine.length + ')');
  const missing = mine.filter((id) => sb.W.pending().indexOf(id) >= 0);
  same(missing, [], 'every claim word ships with a Hindi draft');
  sb.document.documentElement.lang = 'hi';
  assert(/[ऀ-ॿ]/.test(sb.Claim.sendWords(ctxFor())), 'in Hindi the Send button is Hindi');
};
test('4.1 every word the claim registers has its Hindi draft', () => hindiCheck());
mutant('4.1', CLAIMS, "pcWhyChecking: { en: 'Checking the server...', hi: 'सर्वर देख रहे हैं...' },",
       "pcWhyChecking: { en: 'Checking the server...', hi: '' },", hindiCheck);

// The other screens' new words: each is registered with Hindi in its own table.
test('4.2 the new words in People, Attention and Buses carry Hindi drafts', () => {
  const want = {
    'people.js': ['peIncBus', 'peIncBusOther', 'peIncFindBus', 'peIncPhotos', 'pcAccidentSaved', 'pcPrepare', 'pcNotNow',
                  'peIncClaimLeft', 'peIncClaimSent', 'peIncClaimTold'],
    'attention.js': ['attClaimT', 'attClaimTNoBus', 'attClaimLeft', 'attClaimLate', 'attClaimNoIns'],
    'buses.js': ['bsCardClaims', 'bsClaimRow', 'bsClaimSent', 'bsClaimTold', 'bsClaimOpen', 'bsClaimBack']
  };
  for (const f of Object.keys(want)) {
    const src = read(V2('screens', f));
    for (const id of want[f]) {
      const m = new RegExp('\\b' + id + ':\\s*\\{[\\s\\S]*?hi:\\s*(\'[^\']*\'|"[^"]*"|\\{)').exec(src);
      assert(m, f + ' registers ' + id);
      assert(m[1] === '{' || /[ऀ-ॿ]/.test(m[1]), f + ': ' + id + ' has a Hindi draft');
    }
  }
});

const cssCheck = (css) => {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert(!/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(body), 'claims.css names no colour of its own: tokens only');
  assert(!/oklch|color-mix|@container|@layer/.test(body), 'nothing past the Chrome 109 floor (scripts/check-css-floor.sh is the full gate)');
  assert(/position:\s*sticky/.test(body), 'the Send foot is sticky');
};
test('4.3 claims.css uses tokens only and stays on the floor', () => cssCheck(CSS));
mutant('4.3', CSS, '.pe-claim-ok', '.pe-claim-zz { color: #ff0000; }\n.pe-claim-ok', cssCheck);

test('4.4 no emoji in anything the claim draws', () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
  for (const f of [V2('ui', 'claims.js'), V2('screens', 'people.js'), V2('screens', 'buses.js'), V2('screens', 'attention.js')]) {
    assert(!emoji.test(read(f)), path.basename(f) + ' has no emoji');
  }
});

/* =====================================================================================================
 * 5. THE PHOTOS QUEUE: a claim's and an incident's photos survive a reload
 * ===================================================================================================== */
test('5.1 the photo queue puts back an incident\'s and a claim\'s unsent photos after a reload', () => {
  const m = /const PHOTO_STORES = \[([^\]]*)\]/.exec(read(V2('sync.js')));
  assert(m, 'v2/sync.js keeps its photo stores in one list');
  assert(/'incidents'/.test(m[1]) && /'claims'/.test(m[1]), 'incidents and claims are on it: ' + m[1]);
});

(async () => {
  for (const [name, fn] of QUEUED) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
  }
  if (fails) { console.log('\n' + fails + ' claim check(s) failed'); process.exit(1); }
  console.log('\nall claim checks pass');
})();
