/* Test: the old claim (brought in from before Saathi, no incident) opens in /v2/ as any told claim (slice FE-OC6).
 * Run: node test_v2_old_claim.js   (at the repo ROOT, where scripts/run-tests.py finds it)
 * Spec: docs/v2/plan/old-claims-in-app-ux.md 4, old-claims-in-app-ui.md 8.2. Made-up fixtures only.
 * The check has a mutant beside it: the 'gone' line put back for every claim must turn it red.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const V2 = (...p) => path.join(__dirname, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
const CLAIMS = read(V2('claimrules.js')) + '\n' + read(V2('ui', 'claims.js'));
const DAY = 86400000;
const TOLD_AT = Date.now() - 3 * DAY;

let fails = 0;
const QUEUED = [];
const test = (name, fn) => QUEUED.push([name, fn]);
async function mutant(name, find, repl, check) {
  const n = CLAIMS.split(find).length - 1;
  assert.strictEqual(n, 1, 'mutant anchor is in the source ' + n + ' times: ' + find);
  let failed = false;
  try { await check(CLAIMS.replace(find, repl)); } catch (e) { failed = true; }
  assert(failed, 'the check still passes with the source broken: ' + name);
}

const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }

function sandbox(rows) {
  const html = { lang: 'en', setAttribute() {}, getAttribute() { return null; } };
  const sb = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: { documentElement: html, title: '', body: null, addEventListener() {}, removeEventListener() {},
                getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
                createElement: () => ({ setAttribute() {}, style: {}, appendChild() {} }), head: { appendChild() {} } },
    getComputedStyle: () => ({ opacity: '0' }),
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    console: { warn() {}, error() {}, info() {}, log() {} },
    S: { user: { id: 'u1', role: 'owner', name: 'A' }, route: null, stack: [], cache: {} },
    Boot: { density: () => 'yard', replica: () => ({ behind: 0, complete: true }) },
    Sync: { info: () => ({ pending: 0, lastError: '', status: 'synced', lastSyncAt: 1 }), now: () => Date.now(), kick() {} },
    V2: { openSheet: () => ({ addEventListener() {}, querySelector: () => null }), toast() {} },
    Caps: { can: () => true },
    DB: { get: (s, id) => Promise.resolve((rows[s] || {})[id] || null),
          all: (s) => Promise.resolve(Object.values(rows[s] || {})),
          dirtySnapshot: () => new Set(), clearDirty() {}, pruneBefore: () => Promise.resolve(0), put: () => Promise.resolve() },
  };
  sb.window = sb;
  return sb;
}
function load(src, rows, files) {
  const sb = sandbox(rows);
  const ctx = vm.createContext(sb);
  for (const f of ['ui/icons.js', 'ui/words.js', 'ui/states.js'].concat(files || [])) vm.runInContext(read(V2(f)), ctx, { filename: V2(f) });
  vm.runInContext(src, ctx, { filename: V2('ui', 'claims.js') });
  return sb;
}

const OLD = { id: 'cl-old-t1', incidentId: 'old-t1', toldHow: 'before', toldOtherWayAt: TOLD_AT, toldOtherWayBy: null,
              before: { insurer: 'Made Up Insurer' }, updatedAt: TOLD_AT };
const IMPORTER = 'Zorblax Importer';
const PLAIN = { id: 'cl-i1', incidentId: 'i1', toldHow: 'phone', toldOtherWayAt: TOLD_AT, toldOtherWayBy: 'u9', updatedAt: TOLD_AT };
const USERS = { u8: { id: 'u8', name: IMPORTER }, u9: { id: 'u9', name: 'Nandini Tester' } };

async function openCheck(src) {
  const sb = load(src, { claims: { 'cl-old-t1': OLD }, users: USERS });
  let threw = null;
  try { sb.Claim.open('old-t1'); await settle(); } catch (e) { threw = e; }
  assert(!threw, 'open threw: ' + (threw && threw.message));
  const ctx = sb.Claim._ctx();
  assert(ctx && !ctx.gone, 'an old told claim does not open as gone');
  const html = sb.Claim.bodyHtml(ctx);
  assert(!/data-pc-gone|class="[^"]*empty/.test(html) && /data-pc-region="since"/.test(html), 'the told body is drawn');
  const date = new Date(TOLD_AT).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  assert(html.indexOf('Told the insurer before Saathi, on ' + date + '.') >= 0, 'the told line is ocToldBefore with the date');
  assert(html.indexOf(IMPORTER) < 0, 'the importer is not named');
  assert(!/Told by/.test(html), 'not the ordinary told line');
  assert(!/pcSend|pc-claim-send|pe-claim-send|pcTold|pcNotClaim|pcNotClaiming/.test(html) && !/data-pc-form="(told|notclaim)"/.test(html),
         'no Send, Told another way or Not claiming control');
  assert(/data-pc-form="|data-act="pcStep|pcStep/.test(html) || /data-pc-region="steps">[^]*<button/.test(html), 'a step control is present');
}
test('old told claim opens as a told claim, no incident', () => openCheck(CLAIMS));
test('the Claims list draws a row for it and does not throw', async () => {
  const rows = { claims: { 'cl-old-t1': OLD }, users: USERS, buses: {}, incidents: {}, drivers: {} };
  const sb = load(CLAIMS, rows, ['fmt.js', 'cost.js', 'caps.js', 'router.js', 'screens/claims.js']);
  const cache = { claims: [OLD], incidents: [], buses: [], drivers: [], users: Object.values(USERS), claimnotes: [] };
  const html = sb.Claims.listHtml(sb.Claims.model({ route: 'claims', params: null, role: 'owner', density: 'yard', user: sb.S.user,
                                                     cache, offline: false, stale: false, replica: { behind: 0, complete: true } }));
  assert(/data-cs-open="old-t1"/.test(html), 'a row opens old-t1');
});
async function noDayCheck(src) {
  const nd = Object.assign({}, OLD, { before: { insurer: 'Made Up Insurer', toldOn: null } });
  const sb = load(src, { claims: { 'cl-old-t1': nd }, users: USERS });
  sb.Claim.open('old-t1'); await settle();
  const html = sb.Claim.bodyHtml(sb.Claim._ctx());
  assert(html.indexOf('Told the insurer before Saathi.') >= 0 && !/Saathi, on /.test(html), 'the told line has no day when the tracker had none');
}
test('an old claim with no told day says so without a day', () => noDayCheck(CLAIMS));
test('MUTANT: the import time drawn as the told day turns the no-day check red', () =>
  mutant('noday', "Rules.oldToldKnown(c) ? say('ocToldBefore'", "true ? say('ocToldBefore'", noDayCheck));
async function writerCheck(src) {
  const cl = Object.assign({}, OLD, { claimNo: 'TST-55', claimNoBy: 'u8', claimNoAt: TOLD_AT, before: { insurer: 'Made Up Insurer', at: TOLD_AT, by: 'u8' } });
  const note = { id: 'cn-old-t1', claimId: 'cl-old-t1', incidentId: 'old-t1', text: 'Chase the surveyor', from: 'before', by: 'u8', at: TOLD_AT };
  const sb = load(src, { claims: { 'cl-old-t1': cl }, claimnotes: { 'cn-old-t1': note }, users: USERS });
  sb.Claim.open('old-t1'); await settle();
  const html = sb.Claim.bodyHtml(sb.Claim._ctx());
  assert(html.indexOf('Chase the surveyor') >= 0 && html.indexOf('TST-55') >= 0, 'the note and the number are drawn');
  assert(html.indexOf(IMPORTER) < 0, 'the importer is named nowhere: ' + html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 600));
  assert(html.indexOf('From the old tracker, brought in') >= 0, 'the number and the note say where they came from');
}
test('an imported claim number and the tracker note name nobody as their writer', () => writerCheck(CLAIMS));
test('MUTANT: the importer named on the claim number turns the writer check red', () =>
  mutant('no', 'esc(claimNoFromImport(c) ?', 'esc(false ?', writerCheck));
test('MUTANT: the importer named on the tracker note turns the writer check red', () =>
  mutant('note', "if (n.from === 'before' && Rules.isOld(ctx.claim)) sub =", "if (false) sub =", writerCheck));
test('an ordinary told claim keeps its own told line', async () => {
  const sb = load(CLAIMS, { claims: { 'cl-i1': PLAIN }, incidents: { i1: { id: 'i1', type: 'accident', driverId: 'd1', busId: 'b1', at: TOLD_AT } },
                            users: USERS, drivers: { d1: { id: 'd1', name: 'Dee' } } });
  sb.Claim.open('i1'); await settle();
  const html = sb.Claim.bodyHtml(sb.Claim._ctx());
  assert(/Told by Nandini Tester/.test(html) && !/before Saathi/.test(html), 'pcToldBy unchanged');
});
test('MUTANT: gone for every claim without an incident turns the open check red', () =>
  mutant('gone', "var oldTold = !o.inc && Rules.isOld(o.claim) && stateOf(o.claim) === 'told';", "var oldTold = false; o.inc = null;", openCheck));
test('MUTANT: the ordinary told line for an old claim turns the open check red', () =>
  mutant('line', "var line = Rules.isOld(c) ?", "var line = false ?", openCheck));

(async () => {
  for (const [name, fn] of QUEUED) {
    try { await fn(); console.log('  ok  ' + name); } catch (e) { console.log(' FAIL ' + name + '\n        ' + e.message); fails++; }
  }
  console.log(fails ? fails + ' failed' : 'all passed');
  process.exit(fails ? 1 : 0);
})();
