/* Tests for the claim after the insurer was told: "What has happened since" in v2/ui/claims.js (its steps, its
 * follow-ups, its close and reopen), "Not claiming this one" and the supervisor's suggestion of it
 * (insurance-tracker-owner-answers.md 6), and the rules Claims and Attention read
 * (stageOf, stageWords, quietItems, lastWritten, repairSoFar, notesOf, addNote). Frontend slice IN1.
 * Run: node test_v2_claim_since.js
 *
 * At the repo ROOT, because scripts/run-tests.py discovers test_*.js there and does not recurse.
 *
 * Spec: docs/v2/plan/insurance-tracker-frontend-slices.md (2.1, the IN1 row of section 3),
 * docs/v2/plan/insurance-tracker-ui.md (5.2, 6, 9.2), docs/v2/plan/insurance-tracker-contract.md (4.2, 4.3).
 *
 * The real files are loaded in a vm context, as index.html loads them, and the assertions are on what the module
 * returns and what it writes. EVERY CHECK HAS A MUTANT BESIDE IT: the source is loaded again with the one line that
 * check covers broken, and the check must fail on that copy (CLAUDE.md: a check that cannot fail is decoration).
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
const CSS = read(V2('ui', 'claims.css'));
const UI_SPEC = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-ui.md'));

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
}
// `find` must occur in the source exactly once, so a mutant that stops matching (the code moved) is a failure.
function mutant(name, src, find, repl, check) {
  test(name + ' -- MUTANT must fail', () => {
    const n = src.split(find).length - 1;
    assert.strictEqual(n, 1, 'the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
    let failed = false;
    try { check(src.replace(find, repl)); } catch (e) { failed = true; }
    assert(failed, 'the check still passes with the source broken: ' + find + '  ->  ' + repl);
  });
}
const QUEUED = [];
const testAsync = (name, fn) => QUEUED.push([name, fn]);
const mutantAsync = (name, src, find, repl, check) => QUEUED.push([name + ' -- MUTANT must fail', async () => {
  const n = src.split(find).length - 1;
  assert.strictEqual(n, 1, 'the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
  let failed = false;
  try { await check(src.replace(find, repl)); } catch (e) { failed = true; }
  assert(failed, 'the check still passes with the source broken: ' + find + '  ->  ' + repl);
}]);
// Arrays made inside the vm context have that context's prototype, so they are compared as JSON.
function same(a, b, msg) { assert.strictEqual(JSON.stringify(a), JSON.stringify(b), msg); }

const H = 3600000, DAY = 86400000;
const NOW = Date.UTC(2026, 11, 5, 6, 0, 0);   // 5 Dec 2026, 11:30 IST
const pad = (n) => (n < 10 ? '0' : '') + n;
const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const TODAY = ymd(NOW);
const ago = (days) => NOW - days * DAY;

function sandbox() {
  const html = { lang: 'en', setAttribute: function (k, v) { if (k === 'lang') html.lang = v; }, getAttribute: function () { return null; } };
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
    S: { user: { id: 'u1', role: 'owner', name: 'Asha' }, route: null, stack: [], cache: {} },
    Boot: { density: function () { return 'yard'; }, replica: function () { return { behind: 0, complete: true }; } },
    Sync: { info: function () { return { pending: 0, lastError: '', status: 'synced', lastSyncAt: 1 }; }, now: function () { return NOW; } },
    V2: { openSheet: function () { return { dialog: true }; }, toast: function () {} },
    DB: { all: function () { return Promise.resolve([]); }, get: function () { return Promise.resolve(null); } }
  };
  sb.window = sb;
  return sb;
}
// The claim module over the real icons, words, money format and cost basis, in index.html's order.
const BASE = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'fmt.js', 'cost.js'];
function loadInto(sb, src) {
  const ctx = vm.createContext(sb);
  for (const f of BASE) vm.runInContext(read(V2(f)), ctx, { filename: V2(f) });
  vm.runInContext(src || CLAIMS, ctx, { filename: V2('ui', 'claims.js') });
  return sb;
}
const loadClaim = (src) => loadInto(sandbox(), src);

/* ---------- fixtures ---------- */
const GARAGE = { key: 'garage', insurers: [], labourRate: 0 };
const BUS = { id: 'b1', regNo: 'MP09 AB 1234' };
const DRIVER = { id: 'd1', name: 'Ramesh' };
const USERS = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Vikram' }];
const INC = { id: 'i1', type: 'accident', driverId: 'd1', busId: 'b1', at: ago(10), note: 'Hit a pole' };
const TOLD = { id: 'cl-i1', incidentId: 'i1', driverId: 'd1', busId: 'b1', toldOtherWayAt: ago(9), toldOtherWayBy: 'u1', toldHow: 'phone',
               toldRef: '', updatedAt: ago(9) };
const told = (o) => Object.assign({}, TOLD, o || {});
const EST = { amount: 90000, date: ymd(ago(5)), by: 'u1', at: ago(5) };
const APPR = { amount: 70000, date: ymd(ago(3)), note: 'excess 1,000', by: 'u1', at: ago(3) };
const PAID = { how: 'us', amount: 65000, date: ymd(ago(1)), ref: 'UTR-77', by: 'u1', at: ago(1) };
// Job cards on the bus: one before the accident, two after (one placed by jobDate, one by the day it came in), one on
// another bus. Our repair cost so far is the two after: 4,000 + 2,500.
const part = (cost) => [{ partId: 'p1', qty: 1, cost: cost }];
const JOBCARDS = [
  { id: 'j0', busId: 'b1', jobDate: ymd(ago(12)), partsUsed: part(1000), labourHours: 0, externalCost: 0 },
  { id: 'j1', busId: 'b1', jobDate: ymd(ago(9)), partsUsed: part(4000), labourHours: 0, externalCost: 0 },
  { id: 'j2', busId: 'b1', enterAt: ago(2), partsUsed: part(2500), labourHours: 0, externalCost: 0 },
  { id: 'j3', busId: 'b9', jobDate: ymd(ago(2)), partsUsed: part(9999), labourHours: 0, externalCost: 0 }
];

function ctxFor(o) {
  return Object.assign({ inc: INC, claim: TOLD, bus: BUS, driver: DRIVER, garage: GARAGE, users: USERS, vals: { draft: {} },
                         preview: null, pstate: 'none', canSend: true, canNotClaim: true, canSuggest: true, offline: false, sending: false, result: null, uploading: 0,
                         pendingKeys: {}, now: NOW, notes: [], rows: null, form: null, fv: null, noteText: '', noteLook: '',
                         notesShown: 10, desk: false }, o || {});
}
// The since region runs to the end of a told claim's body (it is the last thing drawn).
const sinceOf = (html) => { const i = html.indexOf('data-pc-region="since"'); return i < 0 ? '' : html.slice(i); };
const between = (html, a, b) => { const i = html.indexOf(a); if (i < 0) return ''; const j = html.indexOf(b, i + a.length); return html.slice(i, j < 0 ? html.length : j); };

/* =====================================================================================================
 * 1. THE STAGE: worked out from the steps, never chosen
 * ===================================================================================================== */

const stageCheck = (src) => {
  const C = loadClaim(src).Claim;
  assert.strictEqual(C.stageOf(TOLD, NOW), 'told', 'told, nothing since');
  assert.strictEqual(C.stageOf(told({ claimNo: 'CLM-9' }), NOW), 'number', 'the claim number in');
  assert.strictEqual(C.stageOf(told({ claimNo: 'CLM-9', survey: { name: 'Mr Rao', phone: '', date: ymd(ago(1)) } }), NOW), 'surveyed');
  assert.strictEqual(C.stageOf(told({ claimNo: 'CLM-9', survey: { name: 'Mr Rao', phone: '', date: ymd(NOW + 2 * DAY) } }), NOW), 'number',
                     'a survey dated after today is planned, not done');
  assert.strictEqual(C.stageOf(told({ estimate: EST }), NOW), 'estimate');
  assert.strictEqual(C.stageOf(told({ estimate: EST, approved: APPR }), NOW), 'approved');
  assert.strictEqual(C.stageOf(told({ paid: PAID }), NOW), 'paid', 'the furthest step filled, whatever is missing before it');
  assert.strictEqual(C.stageOf(told({ paid: { how: 'cashless', garage: 'Om Motors', amount: null, date: TODAY } }), NOW), 'paid',
                     'cashless with no amount is paid');
  assert.strictEqual(C.stageOf(told({ estimate: { amount: null, date: TODAY } }), NOW), 'told', 'a step with no amount is not filled');
  // The words: the stage, or the closing.
  same(C.stageWords(TOLD, NOW), { text: 'Told', tone: 'neutral' }, '"Told" alone is pcStateToldShort');
  same(C.stageWords(told({ estimate: EST, approved: APPR }), NOW), { text: 'Approved', tone: 'ok' });
  assert.strictEqual(C.stageWords(told({ paid: PAID, closed: { how: 'rejected', date: TODAY, why: 'x' } }), NOW).tone, 'bad',
                     'closed: the closing, not the stage');
  assert(/^Rejected /.test(C.stageWords(told({ paid: PAID, closed: { how: 'rejected', date: TODAY, why: 'x' } }), NOW).text));
  // On the sheet: the stage badge, and no picker anywhere in the region, even with the Paid form open.
  const html = C.bodyHtml(ctxFor({ claim: told({ estimate: EST, approved: APPR }), form: 'paid', fv: { how: 'us', amount: '', date: TODAY } }));
  assert(/data-pc-stage>[\s\S]*?Approved<\/span>/.test(html), 'the state line carries the stage badge');
  const since = sinceOf(html);
  assert(since && /What has happened since/.test(since), 'a told claim has "What has happened since"');
  assert(!/<select/i.test(since), 'the stage is not chosen: no <select> in the region');
  assert.strictEqual((since.match(/data-pc-step="/g) || []).length, 4, 'four steps: survey, estimate, approved, paid');
};
test('1.1 the stage is the furthest step filled; nothing in the region is a <select>', () => stageCheck());
mutant('1.1a stageOf always "told"', CLAIMS, "  function stageOf(cl, now) {\n    if (stepFilled(cl, 'paid')) return 'paid';",
       "  function stageOf(cl, now) {\n    return 'told';\n    if (stepFilled(cl, 'paid')) return 'paid';", stageCheck);
mutant('1.1b a picker in the region', CLAIMS, "out += '<fieldset class=\"pc-pay\">",
       "out += '<select data-pc-sf=\"how\"></select><fieldset class=\"pc-pay\">", stageCheck);
mutant('1.1c a planned survey counted as done', CLAIMS, "if (sv && dayStr(sv.date) && sv.date <= today(now)) return 'surveyed';",
       "if (sv && dayStr(sv.date)) return 'surveyed';", stageCheck);

/* =====================================================================================================
 * 2. FOLLOW-UPS: append only, each its own record
 * ===================================================================================================== */

const NOTE_A = { id: 'cn-aaaaaa', claimId: 'cl-i1', incidentId: 'i1', text: 'Called the surveyor', lookAgain: null, by: 'u1', at: ago(3) };
const NOTE_B = { id: 'cn-bbbbbb', claimId: 'cl-i1', incidentId: 'i1', text: 'Called the surveyor', lookAgain: ymd(NOW + 2 * DAY), by: 'u2', at: ago(1) };
const NOTE_X = { id: 'cn-xxxxxx', claimId: 'cl-i9', incidentId: 'i9', text: 'Another claim', lookAgain: null, by: 'u1', at: ago(1) };

const notesCheck = (src) => {
  const C = loadClaim(src).Claim;
  const mine = C.notesOf('i1', [NOTE_A, NOTE_X, NOTE_B]);
  same(mine.map((n) => n.id), ['cn-bbbbbb', 'cn-aaaaaa'], 'two notes with the same words are both kept, newest first, this claim\'s only');
  const html = C.bodyHtml(ctxFor({ notes: mine }));
  const list = between(html, 'data-pc-notes>', 'data-pc-region="close"');
  assert.strictEqual((list.match(/data-pc-note-row=/g) || []).length, 2, 'both drawn');
  assert.strictEqual((list.match(/Called the surveyor/g) || []).length, 2, 'each with its words');
  assert(/Vikram, /.test(list) && /look again/.test(list), 'who wrote it, when, and its look-again day');
  assert(!/<button|data-pc="|<input|<textarea/.test(list), 'a follow-up has no control of any kind: no Edit, no Delete');
  assert(!/\bEdit\b|\bDelete\b|\bRemove\b/.test(list), 'and no words for one');
  // The box, open claim only.
  assert(/data-pc-note="text"[^>]*>/.test(html) && /maxlength="500"/.test(between(html, 'data-pc-region="notes"', 'data-pc-notes')), 'the box takes 500');
  assert(/data-pc="pcFollowAdd" aria-disabled="true"/.test(html), 'Add is off while the box is empty');
  const closed = C.bodyHtml(ctxFor({ claim: told({ paid: PAID, closed: { how: 'settled', date: TODAY, why: '' } }), notes: mine }));
  assert(!/data-pc-note="text"/.test(closed), 'a closed claim keeps its notes and loses the box');
  assert.strictEqual((closed.match(/data-pc-note-row=/g) || []).length, 2);
};
test('2.1 follow-ups: same words, different ids, both kept; no Edit or Delete on any', () => notesCheck());
mutant('2.1a a follow-up gets an Edit control', CLAIMS,
       "'</span></div><div class=\"sub\">' + esc(sub) + '</div></div></div>';",
       "'</span></div><div class=\"sub\">' + esc(sub) + '</div></div><div class=\"act\"><button type=\"button\" class=\"btn btn-quiet\" data-pc=\"pcNoteEdit\">Edit</button></div></div>';",
       notesCheck);
mutant('2.1b notes with the same words folded into one', CLAIMS, "if (n && !n._deleted && n.claimId === want) out.push(n);",
       "if (n && !n._deleted && n.claimId === want && !out.some(function (x) { return x.text === n.text; })) out.push(n);", notesCheck);

const addNoteCheck = async (src) => {
  const sb = loadClaim(src);
  const puts = [];
  let refuse = 1;
  sb.DB = { put: (s, r) => { puts.push({ s: s, r: JSON.parse(JSON.stringify(r)) }); return refuse-- > 0 ? Promise.reject(new Error('disk')) : Promise.resolve(); } };
  const C = sb.Claim;
  let threw = false;
  await C.addNote('i1', '  Called the surveyor  ', TODAY).catch(() => { threw = true; });
  assert(threw, 'a refused write is a failure');
  const n = await C.addNote('i1', 'Called the surveyor', TODAY);
  assert.strictEqual(puts.length, 2);
  assert.strictEqual(puts[0].r.id, puts[1].r.id, 'the press again after a failure is the same note: its id is reused');
  assert.strictEqual(puts[1].s, 'claimnotes', 'written to the claimnotes store');
  assert(/^cn-[A-Za-z0-9_-]{6,64}$/.test(n.id), 'the id is cn- and 6 to 64 of [A-Za-z0-9_-] (contract 4.2): ' + n.id);
  same(Object.keys(puts[1].r).sort(), ['claimId', 'id', 'incidentId', 'lookAgain', 'text'], 'no by, no at: the server stamps them');
  same([puts[1].r.claimId, puts[1].r.incidentId, puts[1].r.text, puts[1].r.lookAgain], ['cl-i1', 'i1', 'Called the surveyor', TODAY]);
  const n2 = await C.addNote('i1', 'Called the surveyor', '');
  assert.notStrictEqual(n2.id, n.id, 'the next note, even with the same words, is a new record');
  assert.strictEqual(n2.lookAgain, null, 'no look-again day is null');
};
testAsync('2.2 addNote: one put to claimnotes, id reused on retry, new after success, no who or when', () => addNoteCheck());
mutantAsync('2.2a the id kept after the note was written', CLAIMS, "then(function () { delete noteIds[incidentId]; return rec; });",
            "then(function () { return rec; });", addNoteCheck);
mutantAsync('2.2b the client stamps its own time', CLAIMS, "text: t, lookAgain: dayStr(lookAgain) };",
            "text: t, lookAgain: dayStr(lookAgain), at: Date.now() };", addNoteCheck);

/* =====================================================================================================
 * 3. QUIET CLAIMS (UI 5.2), and the last-written rule under them
 * ===================================================================================================== */

const reader = (claims, notes) => (s) => ({ claims: claims, claimnotes: notes || [], incidents: [INC], buses: [BUS], drivers: [DRIVER], users: USERS })[s] || [];
const quietCheck = (src) => {
  const C = loadClaim(src).Claim;
  assert.strictEqual(C.QUIET_DAYS, 14);
  let q = C.quietItems(reader([told({ toldOtherWayAt: ago(14) })]), NOW);
  assert.strictEqual(q.length, 1, 'nothing written for 14 days: a row');
  same([q[0].incidentId, q[0].reg, q[0].driver, q[0].days, q[0].look, q[0].lastBy, q[0].stageText],
       ['i1', 'MP09 AB 1234', 'Ramesh', 14, false, 'Asha', 'Told'], 'the row names the accident, its writer by name, and its stage');
  assert.strictEqual(C.quietItems(reader([told({ toldOtherWayAt: ago(13) })]), NOW).length, 0, '13 days: no row');
  // A follow-up is something written.
  assert.strictEqual(C.quietItems(reader([told({ toldOtherWayAt: ago(30) })], [Object.assign({}, NOTE_A, { at: ago(2) })]), NOW).length, 0,
                     'a note two days ago: not quiet');
  // The look-again day.
  const look = { id: 'cn-lookaa', claimId: 'cl-i1', incidentId: 'i1', text: 'Ask for the survey report', lookAgain: TODAY, by: 'u1', at: ago(5) };
  q = C.quietItems(reader([told({ toldOtherWayAt: ago(6) })], [look]), NOW);
  assert.strictEqual(q.length, 1, 'on the look-again day: a row');
  same([q[0].look, q[0].note], [true, 'Ask for the survey report'], 'saying why, in the note\'s words');
  assert.strictEqual(C.quietItems(reader([told({ toldOtherWayAt: ago(6) })], [Object.assign({}, look, { lookAgain: ymd(NOW + DAY) })]), NOW).length, 0,
                     'the day before it: no row');
  // Closed: never, however long and whatever is due.
  const closed = told({ toldOtherWayAt: ago(40), closed: { how: 'withdrawn', date: ymd(ago(30)), why: 'below the excess' } });
  assert.strictEqual(C.quietItems(reader([closed], [look]), NOW).length, 0, 'a closed claim is never quiet');
  assert.strictEqual(C.quietItems(reader([{ id: 'cl-i1', incidentId: 'i1', updatedAt: ago(40) }]), NOW).length, 0, 'a draft is not a claim to chase');
};
test('3.1 quiet: a row at 14 days and none at 13, one on the look-again day, none for a closed claim', () => quietCheck());
mutant('3.1a a closed claim counted', CLAIMS, "if (!cl || !cl.id || !isOpen(cl)) continue;",
       "if (!cl || !cl.id || !(cl.sentAt || cl.toldOtherWayAt)) continue;", quietCheck);
mutant('3.1b quiet from day 15', CLAIMS, "if (!due && days < QUIET_DAYS) continue;", "if (!due && days <= QUIET_DAYS) continue;", quietCheck);
mutant('3.1c the look-again day ignored', CLAIMS, "if (!look || look > day || !(lw.at < dayStart(look))) continue;", "continue;", quietCheck);

const lastCheck = (src) => {
  const C = loadClaim(src).Claim;
  const cl = told({ toldOtherWayAt: ago(20), claimNoAt: ago(15), claimNoBy: 'u1', estimate: EST,
                    closeLog: [{ how: 'withdrawn', closedAt: ago(8), at: ago(7), by: 'u2' }] });
  same(C.lastWritten(cl, []), { at: ago(5), by: 'u1' }, 'the latest stamp of all: the estimate\'s');
  same(C.lastWritten(told({ toldOtherWayAt: ago(20), closeLog: [{ how: 'reopened', at: ago(7), by: 'u2' }] }), []), { at: ago(7), by: 'u2' }, 'a closeLog entry counts');
  same(C.lastWritten(cl, [Object.assign({}, NOTE_A, { at: ago(2), by: 'u2' }), NOTE_X]), { at: ago(2), by: 'u2' }, 'a follow-up counts; another claim\'s does not');
  same(C.lastWritten(cl, [{ id: 'cn-local1', claimId: 'cl-i1', text: 'x', updatedAt: ago(1) }]), { at: ago(1), by: null },
       'a note not yet stamped counts its own time');
  same(C.lastWritten(told({ toldOtherWayAt: ago(20), updatedAt: ago(1), survey: { name: 'Mr Rao', phone: '', date: null } }), []), { at: ago(1), by: null },
       'a step not yet stamped counts the record\'s time');
  same(C.amountsOf(told({ estimate: EST, approved: APPR, paid: PAID })), { claimed: 90000, approved: 70000, received: 65000, cashless: null });
  same(C.amountsOf(told({ paid: { how: 'cashless', garage: 'Om', amount: 40000, date: TODAY } })), { claimed: null, approved: null, received: null, cashless: 40000 });
};
test('3.2 last written is the latest stamp, follow-ups and closings included; amounts are each step\'s', () => lastCheck());
mutant('3.2a follow-ups not counted', CLAIMS, "if (num(n.at)) see(n.at, n.by); else see(n.updatedAt, null);", "", lastCheck);

/* =====================================================================================================
 * 4. THE SHEET: Settled waits for Paid; a closed claim reads; our repair cost stays beside the estimate
 * ===================================================================================================== */

const settleCheck = (src) => {
  const C = loadClaim(src).Claim;
  let html = C.bodyHtml(ctxFor({ claim: told({ estimate: EST, approved: APPR }) }));
  assert(/data-pc="pcSettle" aria-disabled="true"/.test(html), 'Settled is aria-disabled until Paid is written');
  assert(/Write what was paid first\./.test(html), 'with its reason said');
  assert(/data-pc="pcReject"/.test(html) && /data-pc="pcWithdraw"/.test(html), 'Rejected and Withdrawn are there');
  html = C.bodyHtml(ctxFor({ claim: told({ estimate: EST, approved: APPR, paid: PAID }) }));
  assert(/data-pc="pcSettle">/.test(html), 'Paid written: Settled can be pressed');
  assert(!/Write what was paid first/.test(html));
  assert(/Received ₹5,000 less than approved\./.test(html), 'received under approved is said, as information');
  assert(/₹65,000 received [^<]* · ref UTR-77/.test(html), 'the paid row says what came in: ' + between(html, 'data-pc-step="paid"', '</div></div>'));
  html = C.bodyHtml(ctxFor({ claim: told({ paid: PAID, closed: { how: 'settled', date: TODAY, why: '' } }) }));
  assert(!/data-pc="pcSettle"|data-pc="pcStepWrite"/.test(html), 'closed: no close buttons and no Write or Change on a step');
  assert(/data-pc="pcReopen"/.test(html) && /Closed by Asha/.test(html), 'who closed it, and Reopen');
  assert(/data-pc-stage>[\s\S]*?Settled /.test(html), 'the badge is the closing');
};
test('4.1 Settled is aria-disabled until Paid; a closed claim reads, with Reopen', () => settleCheck());
mutant('4.1a Settled pressable before Paid', CLAIMS, "'<button type=\"button\" class=\"btn\" data-pc=\"pcSettle\"' + (paid ? '' : ' aria-disabled=\"true\"')",
       "'<button type=\"button\" class=\"btn\" data-pc=\"pcSettle\"' + ''", settleCheck);

const problemCheck = (src) => {
  const C = loadClaim(src).Claim;
  assert.strictEqual(C.stepProblem('survey', { name: '', phone: '', date: '' }, NOW), 'pcSurveyNeed', 'a survey needs a name or a date');
  assert.strictEqual(C.stepProblem('survey', { name: 'Mr Rao', phone: '', date: '' }, NOW), null, 'a name alone will do');
  assert.strictEqual(C.stepProblem('survey', { name: 'Mr Rao', phone: '98x', date: '' }, NOW), 'pcSurveyPhoneBad');
  assert.strictEqual(C.stepProblem('estimate', { amount: '', date: TODAY }, NOW), 'pcEstNeed');
  assert.strictEqual(C.stepProblem('estimate', { amount: '12.50', date: TODAY }, NOW), 'pcAmountBad', 'whole rupees');
  assert.strictEqual(C.stepProblem('estimate', { amount: '1,20,000', date: TODAY }, NOW), null, 'commas as typed are fine');
  assert.strictEqual(C.stepProblem('estimate', { amount: '100000001', date: TODAY }, NOW), 'pcAmountBad', 'past the server\'s ceiling');
  assert.strictEqual(C.stepProblem('paid', { how: 'cashless', garage: '', cashDate: TODAY }, NOW), 'pcPaidNeedGarage');
  assert.strictEqual(C.stepProblem('paid', { how: 'cashless', garage: 'Om', cashAmount: '', cashDate: TODAY }, NOW), null, 'cashless amount optional');
  assert.strictEqual(C.stepProblem('reject', { date: TODAY, why: ' ' }, NOW), 'pcNeedWhy');
};
test('4.2 a step\'s Save says the one thing missing, and refuses what the server would', () => problemCheck());
mutant('4.2a any amount taken', CLAIMS, "return /^\\d+$/.test(t) && Number(t) <= RUPEES_MAX ? Number(t) : null;", "return Number(t) || 0;", problemCheck);

/* ---------- the open sheet, pressed: a stub dialog whose listeners are captured ----------
 * The real open(), the real ACTS and writes run over a store held in memory. What the sheet would draw is read
 * back through Claim._ctx() and the module's own bodyHtml, since the stub dialog has no regions to repaint. */
const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }
function el(attrs) {
  const a = Object.assign({}, attrs);
  return { getAttribute: (k) => (k in a ? a[k] : null), setAttribute: (k, v) => { a[k] = String(v); }, removeAttribute: (k) => { delete a[k]; }, textContent: '' };
}
function sheet(src, o) {
  o = o || {};
  const sb = sandbox();
  const dialogs = [];
  const toasts = [], puts = [];
  sb.V2 = { openSheet: (title, body) => { const on = {}; const d = { title, body, on, boxes: {}, addEventListener: (t, fn) => { on[t] = fn; },
                                                                          querySelector: (sel) => d.boxes[sel] || null };
                                          dialogs.push(d); return d; },
            toast: (t) => toasts.push(t) };
  sb.Caps = { can: o.can || (() => true) };
  if (o.user) sb.S.user = o.user;
  const rows = { incidents: { i1: INC }, claims: {}, meta: { garage: GARAGE }, drivers: { d1: DRIVER },
                 claimnotes: {}, jobcards: {}, ledger: {} };
  if (o.claim) rows.claims[o.claim.id] = JSON.parse(JSON.stringify(o.claim));
  (o.jobcards || []).forEach((j) => { rows.jobcards[j.id] = j; });
  (o.notes || []).forEach((n) => { rows.claimnotes[n.id] = n; });
  sb.DB = { get: (s, id) => Promise.resolve((rows[s] || {})[id] || null),
            all: (s) => Promise.resolve(s === 'buses' ? [BUS] : (s === 'users' ? USERS : Object.values(rows[s] || {}))),
            put: (s, r) => { const c = JSON.parse(JSON.stringify(r)); puts.push({ s: s, r: c }); (rows[s] = rows[s] || {})[r.id] = c; return Promise.resolve(); } };
  sb.Sync = { info: () => ({ status: 'synced' }), now: () => NOW, kick: () => {},
              claimPreview: () => Promise.resolve({ ok: true, state: 'draft', mailSet: true, maySend: true, subject: 'S', body: 'B', stoppers: [],
                                                     warnings: [], attachments: [], digest: 'abcdef0123456789' }) };
  loadInto(sb, src);
  const C = sb.Claim;
  const top = () => dialogs[dialogs.length - 1];
  return {
    sb, C, toasts, puts, rows, dialogs,
    open: async () => { C.open('i1'); await settle(); },
    act: async (name, attrs) => {
      const e = el(Object.assign({ 'data-pc': name }, attrs || {}));
      top().on.click({ target: { closest: () => e }, preventDefault: () => {} });
      await settle();
      return e;
    },
    type: (attr, key, value) => top().on.input({ target: { getAttribute: (k) => (k === attr ? key : null), value: value, type: 'text' } }),
    html: () => C.bodyHtml(C._ctx()),
    ctx: () => C._ctx(),
    claimPuts: () => puts.filter((p) => p.s === 'claims').map((p) => p.r)
  };
}

const repairCheck = async (src) => {
  const s = sheet(src, { claim: told(), jobcards: JOBCARDS });
  await s.open();
  const html = s.html();
  assert(/Our repair cost so far: ₹6,500, from 2 job cards on MP09 AB 1234 since /.test(html),
         'our repair cost so far: the cards on this bus from the accident day on: ' + between(html, 'data-pc-repair', '</p>'));
  await s.act('pcStepWrite', { 'data-step': 'estimate' });
  assert.strictEqual(s.ctx().form, 'estimate', 'Write opens the estimate in place');
  assert.strictEqual(s.ctx().fv.amount, '', 'the amount we claimed starts empty: our repair cost is never put in it');
  assert(/data-pc-sf="amount" value=""/.test(s.html()), 'and is drawn empty');
  assert(/data-pc="pcStepSave"[^>]*aria-disabled="true"/.test(s.html()) && /Write the amount we claimed\./.test(s.html()), 'Save waits for it, saying so');
  await s.act('pcStepSave', { 'data-step': 'estimate' });
  assert.strictEqual(s.claimPuts().length, 0, 'an empty estimate is not written');
  s.type('data-pc-sf', 'amount', '90,000');
  await s.act('pcStepSave', { 'data-step': 'estimate' });
  const w = s.claimPuts();
  assert.strictEqual(w.length, 1, 'the estimate written once');
  same(w[0].estimate, { amount: 90000, date: TODAY }, 'the amount as typed, today\'s date, and no who or when');
  assert(!('closeLog' in w[0]) && !('closed' in w[0]), 'nothing of the close is written with a step');
  assert.strictEqual(s.ctx().form, null, 'the form closes');
  assert(s.toasts.indexOf('Saved') >= 0, 'with "Saved"');
  assert.strictEqual(s.C.stageOf(s.ctx().claim, NOW), 'estimate', 'and the stage moves on');
};
testAsync('4.3 "Our repair cost so far" is shown under the estimate and never written into estimate.amount', () => repairCheck());
mutantAsync('4.3a estimate.amount defaults to repairSoFar.total', CLAIMS,
            "    c.fv = formStart(key, c.sentClaim || c.claim, now());\n",
            "    c.fv = formStart(key, c.sentClaim || c.claim, now());\n    if (key === 'estimate' && !c.fv.amount) c.fv.amount = String((repairSoFar(c.sentClaim || c.claim, c.inc, { jobcards: c.rows.jobcards, ledger: c.rows.ledger, garage: c.garage }) || {}).total || '');\n",
            repairCheck);
mutantAsync('4.3b a card from before the accident counted', CLAIMS, "      if (day < since) continue;\n", "", repairCheck);

const closeFlowCheck = async (src) => {
  const log = [{ how: 'withdrawn', why: 'w', closedAt: ago(8), by: 'u2', at: ago(8) }, { how: 'reopened', by: 'u2', at: ago(7) }];
  const s = sheet(src, { claim: told({ estimate: EST, approved: APPR, closeLog: log }) });
  await s.open();
  await s.act('pcSettle', { 'aria-disabled': 'true' });
  assert.strictEqual(s.claimPuts().length, 0, 'Settled before Paid writes nothing');
  await s.act('pcSettle');
  assert.strictEqual(s.claimPuts().length, 0, 'nor from a button drawn before the claim was read again: the stored claim is not paid');
  await s.act('pcReject');
  assert.strictEqual(s.ctx().form, 'reject', 'Rejected opens its fields in place');
  await s.act('pcRejectSave');
  assert.strictEqual(s.claimPuts().length, 0, 'not without the insurer\'s reason');
  s.type('data-pc-sf', 'why', 'Driver had no valid licence');
  await s.act('pcRejectSave');
  let w = s.claimPuts();
  assert.strictEqual(w.length, 1);
  same(w[0].closed, { how: 'rejected', date: TODAY, why: 'Driver had no valid licence' }, 'closed as rejected, and no who or when in it');
  same(w[0].closeLog, log, 'the closeLog is the server\'s: sent back as it was, never added to');
  assert(s.toasts.indexOf('Claim closed') >= 0);
  assert(/data-pc="pcReopen"/.test(s.html()), 'the sheet now offers Reopen');
  await s.act('pcReopen');
  w = s.claimPuts();
  assert.strictEqual(w.length, 2);
  assert.strictEqual(w[1].closed, null, 'Reopen writes closed: null');
  same(w[1].closeLog, log, 'and leaves the closeLog to the server');
  assert(s.toasts.indexOf('Claim reopened') >= 0);
  assert(/data-pc="pcSettle"/.test(s.html()), 'open again: the close buttons are back');
};
testAsync('4.4 Rejected needs its reason; closing and reopening write `closed` only, never who, when or the closeLog', () => closeFlowCheck());
mutantAsync('4.4a the client stamps who closed it', CLAIMS,
            "var put = { how: how, date: dayStr(vals.date) || today(now()), why: text(vals.why).slice(0, WHY_MAX) };",
            "var put = { how: how, date: dayStr(vals.date) || today(now()), why: text(vals.why).slice(0, WHY_MAX), by: 'u1', at: now() };", closeFlowCheck);
mutantAsync('4.4b Settled written on a claim not paid', CLAIMS, "(how !== 'settled' || stepFilled(s, 'paid'))", "true", closeFlowCheck);

/* =====================================================================================================
 * 5. NOT CLAIMING (UI 6.6)
 * ===================================================================================================== */

const notClaimedCheck = (src) => {
  const C = loadClaim(src).Claim;
  const nc = { id: 'cl-i1', incidentId: 'i1', closed: { how: 'notclaimed', date: null, why: 'a scratch' }, updatedAt: NOW - H };
  assert.strictEqual(C.stateOf(nc), 'notclaimed');
  assert.strictEqual(C.isOpen(nc), false, 'not open');
  assert.strictEqual((C.isClosed(nc) || {}).how, 'notclaimed');
  const rs = C.rowState(INC, nc, GARAGE, [BUS], NOW);
  same([rs.state, rs.why], ['notclaimed', 'a scratch'], 'the row state says not claimed, and why');
  const recent = Object.assign({}, INC, { at: NOW - 10 * H });
  const read = (claims) => (s) => ({ incidents: [recent], claims: claims, buses: [BUS], drivers: [DRIVER], meta: [GARAGE] })[s] || [];
  assert.strictEqual(C.attentionItems(read([]), NOW).length, 1, 'an accident with no claim is on Attention');
  assert.strictEqual(C.attentionItems(read([nc]), NOW).length, 0, 'not claimed: it leaves Attention');
  const html = C.bodyHtml(ctxFor({ inc: recent, claim: nc }));
  assert(/<span class="badge">Not claimed<\/span>/.test(html), 'a plain "Not claimed" badge');
  assert(/Not claimed: a scratch\. Asha, /.test(html), 'who decided, and why');
  assert(!/data-pc="pcSend"/.test(html) && /data-pc="pcReopen"/.test(html), 'no Send; Reopen');
  const draft = C.bodyHtml(ctxFor({ inc: recent, claim: null, preview: { mailSet: true, subject: 'S', body: 'B', stoppers: [], digest: '0123456789abcdef' }, pstate: 'ok' }));
  assert(/data-pc="pcNotClaim"/.test(draft), 'a draft offers "Not claiming this one"');
  const t = C.failWords({ code: 'not_claimed', error: 'SERVER ENGLISH' });
  assert(/Not sent: Not claimed/.test(t) && !/SERVER ENGLISH/.test(t), 'a Send refused as not claimed is said in the sheet\'s own words: ' + t);
};
test('5.1 a not-claimed accident leaves Attention, has no Send, and a refused Send says why', () => notClaimedCheck());
mutant('5.1a "not claimed" read as a draft', CLAIMS, "(notClaimed(cl) ? 'notclaimed' : 'draft')", "'draft'", notClaimedCheck);
mutant('5.1b the not_claimed refusal in the server\'s words', CLAIMS, "case 'not_claimed': return say('pcFailOther', { words: say('pcClosedNot') });", "", notClaimedCheck);

const notClaimFlowCheck = async (src) => {
  const s = sheet(src);
  await s.open();
  await s.act('pcNotClaim');
  assert.strictEqual(s.dialogs.length, 2, '"Not claiming this one" opens its own small sheet');
  assert(/data-pc="pcNotClaimSave" aria-disabled="true"/.test(s.dialogs[1].body) && /Write why\./.test(s.dialogs[1].body), 'Record waits for why');
  await s.act('pcNotClaimSave');
  assert.strictEqual(s.claimPuts().length, 0, 'nothing written without why');
  s.dialogs[1].boxes['[data-pc-nc="why"]'] = { value: 'A scratch, cheaper to repair ourselves' };
  await s.act('pcNotClaimSave');
  const w = s.claimPuts();
  assert.strictEqual(w.length, 1, 'written once');
  same(w[0].closed, { how: 'notclaimed', date: null, why: 'A scratch, cheaper to repair ourselves' }, 'closed as not claimed, no who or when');
  assert(!('sentAt' in w[0]) && !('toldOtherWayAt' in w[0]), 'and nothing told');
  assert(s.toasts.indexOf('Recorded: not claiming') >= 0);
  assert.strictEqual(s.dialogs.length, 3, 'the claim sheet opens again');
  assert.strictEqual(s.C.stateOf(s.ctx().claim), 'notclaimed', 'on the not-claimed claim');
  await s.act('pcReopen');
  assert.strictEqual(s.claimPuts()[1].closed, null, 'Reopen: back to a draft');
  assert.strictEqual(s.C.stateOf(s.ctx().claim), 'draft');
};
testAsync('5.2 "Not claiming this one" writes closed as notclaimed with its reason, and Reopen undoes it', () => notClaimFlowCheck());
// A claim told the insurer meanwhile (another device, a pull) is not then closed as not claimed (contract 6.3).
const notClaimRaceCheck = async (src) => {
  const s = sheet(src);
  await s.open();
  await s.act('pcNotClaim');
  s.rows.claims['cl-i1'] = told();
  s.dialogs[1].boxes['[data-pc-nc="why"]'] = { value: 'A scratch' };
  await s.act('pcNotClaimSave');
  assert.strictEqual(s.claimPuts().length, 0, 'a claim told meanwhile is not closed as not claimed');
  assert.strictEqual(s.C.stateOf(s.ctx().claim), 'told', 'the claim sheet opens on it as it stands');
};
testAsync('5.3 a claim told meanwhile is not then recorded as not claimed', () => notClaimRaceCheck());
mutantAsync('5.3a written over a claim already told', CLAIMS,
            "      // Told or sent meanwhile, or already not claimed: nothing to write; the claim sheet shows what it is.\n      if (base && stateOf(base) !== 'draft') return base;\n",
            "", notClaimRaceCheck);

/* =====================================================================================================
 * 5b. SUGGESTED, NOT DECIDED (insurance-tracker-owner-answers.md 6): the supervisor suggests, only the owner marks
 * ===================================================================================================== */

// The capabilities this section turns on, as caps.js declares them, stubbed so each case names its own roles.
const ROLES = { logIncident: ['owner', 'supervisor'], sendClaim: ['owner', 'supervisor'], notClaim: ['owner'], suggestNotClaim: ['owner', 'supervisor'] };
const canDo = (role, cap) => (ROLES[cap] || []).indexOf(role) >= 0;
const OWNER = { id: 'u1', role: 'owner', name: 'Asha' }, SUP = { id: 'u2', role: 'supervisor', name: 'Vikram' };
const WHY = 'Cheaper to repair ourselves';
const suggested = (o) => Object.assign({ id: 'cl-i1', incidentId: 'i1', driverId: 'd1', busId: 'b1', updatedAt: NOW - H,
                                         notClaimSuggest: { why: WHY, by: 'u2', at: NOW - 3 * H } }, o || {});
// The sheet as `user` reads it: his capabilities in the context, and himself signed in.
function bodyAs(src, user, o) {
  const sb = loadClaim(src);
  sb.S.user = user;
  return sb.Claim.bodyHtml(ctxFor(Object.assign({ canNotClaim: canDo(user.role, 'notClaim'), canSuggest: canDo(user.role, 'suggestNotClaim') }, o || {})));
}
const times = (html, what) => html.split(what).length - 1;

const whoMarksCheck = (src) => {
  const sup = bodyAs(src, SUP, { claim: null });
  assert.strictEqual(times(sup, 'data-pc="pcNotClaim"'), 0, 'a supervisor is offered the owner\'s mark');
  assert(!/Not claiming this one|Mark not claiming/.test(sup), 'nor its words');
  assert(/data-pc="pcSuggest">Suggest not claiming<\/button>/.test(sup), 'he is offered "Suggest not claiming"');
  const own = bodyAs(src, OWNER, { claim: null });
  assert.strictEqual(times(own, 'data-pc="pcNotClaim"'), 1, 'the owner marks it');
  assert(!/data-pc="pcSuggest"/.test(own), 'and has nobody to suggest it to');
  // With a suggestion waiting the supervisor still has no way to mark it.
  const mine = bodyAs(src, SUP, { claim: suggested() });
  assert(!/data-pc="pcNotClaim"|data-pc="pcClaimIt"|Mark not claiming/.test(mine), 'a supervisor is offered the decision on his own suggestion');
  // Marked: the way back is the owner's too.
  const nc = suggested({ closed: { how: 'notclaimed', date: null, why: WHY, by: 'u1', at: NOW - H } });
  assert(!/data-pc="pcReopen"/.test(bodyAs(src, SUP, { claim: nc })), 'a supervisor is offered Reopen on what the owner marked');
  assert(/data-pc="pcReopen"/.test(bodyAs(src, OWNER, { claim: nc })), 'the owner takes it back');
  // A claim the insurer was told of, then closed, is still reopened by either: that is not "not claiming".
  const wd = told({ closed: { how: 'withdrawn', date: TODAY, why: 'x', by: 'u1', at: NOW - H } });
  assert(/data-pc="pcReopen"/.test(bodyAs(src, SUP, { claim: wd })), 'a withdrawn claim is still reopened by a supervisor');
};
test('5.4 only the owner is offered "not claiming" and its Reopen; a supervisor is offered "Suggest not claiming"', () => whoMarksCheck());
// TRIPWIRE (a): the mark shown to a supervisor, at the foot of the draft and on the suggestion itself.
mutant('5.4a "Not claiming this one" shown to a supervisor', CLAIMS, "(ctx.canNotClaim ? 'pcNotClaim' : (ctx.canSuggest", "(true ? 'pcNotClaim' : (ctx.canSuggest", whoMarksCheck);
mutant('5.4b "Mark not claiming" shown to a supervisor on his suggestion', CLAIMS, "var acts = ctx.canNotClaim ? b('pcNotClaim'", "var acts = true ? b('pcNotClaim'", whoMarksCheck);
mutant('5.4c Reopen on a not-claimed claim shown to a supervisor', CLAIMS, "(ctx.canNotClaim ? pcBtn('pcReopen', say('pcReopen'), 'btn-quiet') : '')", "pcBtn('pcReopen', say('pcReopen'), 'btn-quiet')", whoMarksCheck);

const panelCheck = (src) => {
  const own = bodyAs(src, OWNER, { claim: suggested() });
  assert(/Vikram suggests not claiming: Cheaper to repair ourselves/.test(own), 'the owner reads who suggests it, and why');
  assert(/data-pc="pcNotClaim">Mark not claiming<\/button>/.test(own) && /data-pc="pcClaimIt">Claim it<\/button>/.test(own), 'with both answers beside it');
  assert.strictEqual(times(own, 'data-pc="pcNotClaim"'), 1, 'the mark is offered once, not again at the foot');
  assert(/data-pc="pcSend"/.test(own), 'the claim can still be sent');
  assert(own.indexOf('data-pc-suggest') < own.indexOf('data-pc-region="stop"'), 'it is read before the rest of the sheet');
  const mine = bodyAs(src, SUP, { claim: suggested() });
  assert(/You suggested not claiming: Cheaper to repair ourselves/.test(mine), 'the supervisor reads his own back');
  assert(/data-pc="pcSuggestDrop">Withdraw the suggestion<\/button>/.test(mine), 'and can withdraw it');
  assert(!/data-pc="pcSuggest"/.test(mine), 'and is not asked to suggest it twice');
  // Written here and not stamped yet: no `by`, and it is still his.
  assert(/You suggested not claiming/.test(bodyAs(src, SUP, { claim: suggested({ notClaimSuggest: { why: WHY } }) })), 'before the stamp comes back too');
  const other = bodyAs(src, { id: 'u3', role: 'supervisor', name: 'Imran' }, { claim: suggested() });
  assert(/Vikram suggests not claiming/.test(other) && !/You suggested/.test(other), 'another supervisor reads whose it is');
  // Typed by a person, so drawn as text.
  assert(/&lt;b&gt;x/.test(bodyAs(src, OWNER, { claim: suggested({ notClaimSuggest: { why: '<b>x', by: 'u2', at: NOW } }) })), 'the reason is escaped');
  const busy = bodyAs(src, OWNER, { claim: suggested(), sending: true });
  assert(/data-pc="pcNotClaim" aria-disabled="true"/.test(busy) && /data-pc="pcClaimIt" aria-disabled="true"/.test(busy), 'neither can be pressed while the mail is going');
  assert(!/data-pc-suggest/.test(bodyAs(src, OWNER, { claim: suggested(), result: { kind: 'went', address: 'a@b.example' } })), 'a mail that went asks nothing');
};
test('5.5 a waiting suggestion: the owner reads who and why with both answers; the supervisor reads his own and can withdraw it', () => panelCheck());
mutant('5.5a the suggestion not drawn', CLAIMS, "      + '<div data-pc-region=\"suggest\">' + suggestHtml(ctx) + '</div>'\n", "", panelCheck);
mutant('5.5b the mark offered twice', CLAIMS, "var not = suggestOf(ctx.claim) ? null : (", "var not = (", panelCheck);

const suggestRuleCheck = (src) => {
  const C = loadClaim(src).Claim;
  const closed = { how: 'notclaimed', date: null, why: 'x', by: 'u1', at: NOW - H };
  assert(C.suggestOf(suggested()), 'waiting on a draft');
  assert.strictEqual(C.suggestOf(suggested({ closed: closed })), null, 'marked not claimed: answered');
  assert.strictEqual(C.suggestOf(suggested({ sentAt: NOW - H })), null, 'sent: answered');
  assert.strictEqual(C.suggestOf(suggested({ toldOtherWayAt: NOW - H })), null, 'told another way: answered');
  assert.strictEqual(C.suggestOf(suggested({ notClaimSuggest: null })), null, 'withdrawn');
  assert.strictEqual(C.suggestOf(suggested({ _deleted: true })), null, 'a deleted claim');
  assert.strictEqual(C.suggestOf(null), null);
  const inc = (n, o) => Object.assign({}, INC, { id: 'i' + n }, o || {});
  const cl = (n, at, o) => suggested(Object.assign({ id: 'cl-i' + n, incidentId: 'i' + n, notClaimSuggest: { why: 'why ' + n, by: 'u2', at: at } }, o || {}));
  const rows = { incidents: [inc(1), inc(2), inc(3), inc(4, { _deleted: true }), inc(5, { type: 'challan' }), inc(6, { busId: null })],
                 claims: [cl(1, NOW - H), cl(2, ago(3)), cl(3, ago(5), { sentAt: NOW }), cl(4, ago(6)), cl(5, ago(6)), cl(7, ago(6)),
                          Object.assign(cl(6, 0), { busId: null, notClaimSuggest: { why: 'why 6' }, updatedAt: ago(1) })],
                 buses: [BUS], drivers: [DRIVER], users: USERS };
  const got = C.suggestItems((s) => rows[s] || [], NOW);
  same(got.map((x) => x.incidentId), ['i2', 'i6', 'i1'], 'longest waiting first; none sent, none whose accident is gone or is not one');
  same([got[0].by, got[0].why, got[0].days, got[0].reg, got[0].at], ['Vikram', 'why 2', 3, 'MP09 AB 1234', ago(3)]);
  same([got[1].reg, got[1].driver, got[1].by, got[1].at], ['', 'Ramesh', 'Asha', ago(1)], 'not stamped yet: this device\'s own name and time');
};
test('5.6 suggestOf and suggestItems: waiting only on a draft, longest waiting first', () => suggestRuleCheck());
mutant('5.6a an answered suggestion still waiting', CLAIMS, "cl && !cl._deleted && stateOf(cl) === 'draft' ? cl.notClaimSuggest : null", "cl && !cl._deleted ? cl.notClaimSuggest : null", suggestRuleCheck);
mutant('5.6b a claim whose accident is gone', CLAIMS, "      if (!inc || inc.type !== 'accident') continue;\n      var f = resolve(inc, cl, null), bus = byBus[f.busId], drv",
       "      inc = inc || {};\n      var f = resolve(inc, cl, null), bus = byBus[f.busId], drv", suggestRuleCheck);

const suggestFlowCheck = async (src) => {
  const s = sheet(src, { user: SUP, can: canDo });
  await s.open();
  await s.act('pcNotClaim');
  assert.strictEqual(s.dialogs.length, 1, 'a supervisor\'s press on the owner\'s mark (a stale sheet) opens nothing');
  await s.act('pcSuggest');
  assert.strictEqual(s.dialogs.length, 2, '"Suggest not claiming" opens its small sheet');
  assert.strictEqual(s.dialogs[1].title, 'Suggest not claiming');
  assert(/The owner decides\./.test(s.dialogs[1].body) && /data-pc="pcSuggestSave" aria-disabled="true"/.test(s.dialogs[1].body)
         && /Write why\./.test(s.dialogs[1].body), 'it says who decides, and waits for why');
  await s.act('pcNotClaimSave');
  await s.act('pcSuggestSave');
  assert.strictEqual(s.claimPuts().length, 0, 'nothing written without why');
  s.dialogs[1].boxes['[data-pc-nc="why"]'] = { value: '  ' + WHY + ' ' };
  await s.act('pcSuggestSave');
  let w = s.claimPuts();
  assert.strictEqual(w.length, 1, 'written once');
  same(w[0].notClaimSuggest, { why: WHY }, 'the reason alone: who and when are the server\'s');
  assert(!('closed' in w[0]), 'and nothing is marked');
  assert(s.toasts.indexOf('Suggested to the owner') >= 0);
  assert.strictEqual(s.dialogs.length, 3, 'the claim sheet opens again');
  assert(/You suggested not claiming: Cheaper to repair ourselves/.test(s.html()), 'and says so');
  await s.act('pcClaimIt');
  assert.strictEqual(s.claimPuts().length, 1, 'the owner\'s answer is not his to press');
  await s.act('pcSuggestDrop');
  w = s.claimPuts();
  assert.strictEqual(w.length, 2);
  assert.strictEqual(w[1].notClaimSuggest, null, 'withdrawn');
  assert(s.toasts.indexOf('Suggestion withdrawn') >= 0);
  assert(/data-pc="pcSuggest"/.test(s.html()) && !/data-pc-suggest/.test(s.html()), 'he may suggest it again');
};
testAsync('5.7 a supervisor suggests with a reason and withdraws it; who and when are never written here', () => suggestFlowCheck());
mutantAsync('5.7a the client stamps who suggested it', CLAIMS, "rec.notClaimSuggest = { why: reason };", "rec.notClaimSuggest = { why: reason, by: (me() || {}).id, at: t };", suggestFlowCheck);
mutantAsync('5.7b the owner\'s sheet opens for anybody who presses', CLAIMS, "if (!c || !V || inFlight[c.incId] || !can(m.cap)) return;", "if (!c || !V || inFlight[c.incId]) return;", suggestFlowCheck);

const decideFlowCheck = async (src) => {
  const s = sheet(src, { claim: suggested(), user: OWNER, can: canDo });
  await s.open();
  await s.act('pcNotClaim');
  assert(/data-pc-nc="why"[^>]*>Cheaper to repair ourselves<\/textarea>/.test(s.dialogs[1].body), 'the suggested reason is in the box');
  assert(/data-pc="pcNotClaimSave">/.test(s.dialogs[1].body) && !/Write why\./.test(s.dialogs[1].body), 'so it can be recorded as it is');
  s.dialogs[1].boxes['[data-pc-nc="why"]'] = { value: WHY };
  await s.act('pcNotClaimSave');
  let w = s.claimPuts();
  same(w[0].closed, { how: 'notclaimed', date: null, why: WHY }, 'marked');
  same(w[0].notClaimSuggest, { why: WHY, by: 'u2', at: NOW - 3 * H }, 'the suggestion stays on the record');
  assert(!/data-pc-suggest/.test(s.html()), 'and is no longer waiting');
  await s.act('pcReopen');
  w = s.claimPuts();
  same([w[1].closed, w[1].notClaimSuggest], [null, null], 'reopened by the owner: the suggestion he has overruled does not come back');
  assert.strictEqual(s.C.stateOf(s.ctx().claim), 'draft');

  const c = sheet(src, { claim: suggested(), user: OWNER, can: canDo });
  await c.open();
  await c.act('pcClaimIt');
  w = c.claimPuts();
  assert.strictEqual(w.length, 1);
  assert.strictEqual(w[0].notClaimSuggest, null, '"Claim it" clears the suggestion');
  assert(!('closed' in w[0]) && !('sentAt' in w[0]), 'and marks and sends nothing by itself');
  assert(/data-pc="pcSend"/.test(c.html()) && !/data-pc-suggest/.test(c.html()) && /data-pc="pcNotClaim"/.test(c.html()), 'the draft as it is today, Send in its foot');

  // What the owner marked, a supervisor does not take back, even from a sheet drawn before.
  const r = sheet(src, { claim: suggested({ closed: { how: 'notclaimed', date: null, why: WHY, by: 'u1', at: NOW - H } }), user: SUP, can: canDo });
  await r.open();
  await r.act('pcReopen');
  assert.strictEqual(r.claimPuts().length, 0, 'a supervisor reopened a claim the owner marked not claiming');

  // Told meanwhile on another device: nothing is written over it.
  const t = sheet(src, { claim: suggested(), user: OWNER, can: canDo });
  await t.open();
  t.rows.claims['cl-i1'] = told({ notClaimSuggest: { why: WHY, by: 'u2', at: NOW - 3 * H } });
  await t.act('pcClaimIt');
  assert.strictEqual(t.claimPuts().length, 0, 'a claim told meanwhile is written over');
  assert.strictEqual(t.C.stateOf(t.ctx().claim), 'told', 'the sheet draws it as it stands');
};
testAsync('5.8 the owner marks it with the suggested reason, or claims it; only he takes the mark back', () => decideFlowCheck());
mutantAsync('5.8a a supervisor may reopen what the owner marked', CLAIMS, "(stateOf(cl) !== 'notclaimed' || can('notClaim'))", "true", decideFlowCheck);
mutantAsync('5.8b an overruled suggestion comes back on reopening', CLAIMS, "      if (stateOf(rec) === 'notclaimed' && rec.notClaimSuggest) rec.notClaimSuggest = null;\n", "", decideFlowCheck);
mutantAsync('5.8c "Claim it" leaves the suggestion waiting', CLAIMS, "function (rec) { rec.notClaimSuggest = null; }", "function (rec) { void rec; }", decideFlowCheck);

// Two supervisors at once: the first suggestion stands, with its own reason and name.
const suggestRaceCheck = async (src) => {
  const s = sheet(src, { user: { id: 'u3', role: 'supervisor', name: 'Imran' }, can: canDo });
  await s.open();
  await s.act('pcSuggest');
  s.rows.claims['cl-i1'] = suggested();
  s.dialogs[1].boxes['[data-pc-nc="why"]'] = { value: 'Another reason' };
  await s.act('pcSuggestSave');
  assert.strictEqual(s.claimPuts().length, 0, 'a suggestion already waiting is written over');
  assert(/Vikram suggests not claiming: Cheaper/.test(s.html()), 'the sheet shows the one that stands');
};
testAsync('5.9 a suggestion that came in meanwhile is not written over', () => suggestRaceCheck());
mutantAsync('5.9a written over', CLAIMS, "      if (mode === 'suggest' && suggestOf(base)) return base;\n", "", suggestRaceCheck);

/* =====================================================================================================
 * 6. EXPORTS AND CSS
 * ===================================================================================================== */

const exportsCheck = (src) => {
  const C = loadClaim(src).Claim;
  assert.strictEqual(C.NOTE_STORE, 'claimnotes', 'the follow-ups store, by the contract\'s name');
  for (const f of ['stateOf', 'rowState', 'isOpen', 'isClosed', 'addNote', 'stageOf', 'stageWords', 'notesOf', 'lastWritten', 'amountsOf',
                   'repairSoFar', 'quietItems', 'writeGarage', 'suggestOf', 'suggestItems']) {
    assert.strictEqual(typeof C[f], 'function', 'Claim.' + f + ' is exported');
  }
};
test('6.1 the rules frontend slices 2.1 names are exported', () => exportsCheck());
mutant('6.1a the store misnamed', CLAIMS, "var NOTE_STORE = 'claimnotes';", "var NOTE_STORE = 'claimNotes';", exportsCheck);

const repairRuleCheck = (src) => {
  const C = loadClaim(src).Claim;
  const r = C.repairSoFar(TOLD, INC, { jobcards: JOBCARDS, ledger: [], garage: GARAGE });
  same([r.total, r.cards, r.since, r.complete], [6500, 2, ymd(ago(10)), true]);
  const none = C.repairSoFar(TOLD, INC, { jobcards: [JOBCARDS[0]], ledger: [], garage: GARAGE });
  same([none.total, none.cards, none.complete], [0, 0, true], 'no card since: nothing, and complete');
  const undated = C.repairSoFar(TOLD, INC, { jobcards: JOBCARDS.concat([{ id: 'j9', busId: 'b1', partsUsed: part(10) }]), ledger: [], garage: GARAGE });
  assert.strictEqual(undated.complete, false, 'a card that cannot be placed in time makes it not complete, not lower');
  assert.strictEqual(C.repairSoFar(TOLD, INC, { jobcards: null }).complete, false, 'job cards not read: not complete');
  assert.strictEqual(C.repairSoFar(told({ busId: null }), Object.assign({}, INC, { busId: null }), { jobcards: JOBCARDS }), null, 'no bus: no line');
};
test('6.2 repairSoFar: the bus\'s cards from the accident day on, not complete when one cannot be placed', () => repairRuleCheck());
mutant('6.2a an undated card dropped quietly', CLAIMS, "      if (day === null) { undated++; continue; }", "      if (day === null) continue;", repairRuleCheck);

const cssCheck = (css) => {
  const block = /```css\n(\/\* insurance-tracker-ui\.md section 9, appended to v2\/ui\/claims\.css[\s\S]*?)```/.exec(UI_SPEC);
  assert(block, 'the UI spec\'s section 9.2 block is found');
  const lines = block[1].split('\n').filter((l) => l.trim());
  for (const l of lines) assert(css.indexOf(l) >= 0, 'claims.css carries the spec\'s line verbatim: ' + l);
};
test('6.3 claims.css carries UI 9.2 verbatim', () => cssCheck(CSS));
mutant('6.3a a line of 9.2 missing', CSS, "[data-v2] .pc-close { display: flex; flex-wrap: wrap; gap: var(--s2); }\n", "", cssCheck);

(async () => {
  for (const [name, fn] of QUEUED) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
  }
  if (fails) { console.log('\n' + fails + ' claim-since check(s) failed'); process.exit(1); }
  console.log('\nall claim-since checks pass');
})();
