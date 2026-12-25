/* Tests for next/sheets/challan.js (a bus's challans in its sheet, and the owner's "Check now") and the place
 * next/screens/fleet.js gives it. Run: node test_next_challan.js   (needs no browser; asks sync_server.py's norm_reg in a
 * Python of its own for one check)
 * Spec: docs/v2/plan/saathi-next-follow-up-ui.md section 4. The server's half is test_challan_check.py. Nothing here
 * goes anywhere near the challan service.
 *
 * What must not happen: a credit spent without a yes, or twice for one answer; a bus that was never checked, or whose
 * check did not run, read as having no challans. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { fresh(); await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const HOUR = 3600000;

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
Kit.setClock(() => NOW);
global.Caps = require(path.join(ROOT, 'v2', 'caps.js'));
['fmt', 'night', 'odo', 'cost', 'outside', 'seats', 'insure', 'claimrules'].forEach((n, i) => {
  global[['fmt', 'Night', 'Odo', 'Cost', 'Outside', 'Seats', 'Insure', 'ClaimRules'][i]] = require(path.join(ROOT, 'v2', n + '.js'));
});
global.InsureWords = require(path.join(NEXT, 'insurewords.js'));
global.S = { user: null, cache: {} };
const sheets = {};
global.App = { screen() {}, slot() {}, defineSheet(n, fn) { sheets[n] = fn; } };
['today', 'inbox', 'money', 'fleet'].forEach((s) => { global['Next' + s[0].toUpperCase() + s.slice(1)] = require(path.join(NEXT, 'screens', s + '.js')); });
const C = require(path.join(NEXT, 'sheets', 'challan.js'));
global.NextChallan = C;
Object.defineProperty(global, 'navigator', { value: { onLine: true }, writable: true, configurable: true });

let dialogs, say, toasts, calls, answer, kicked;
function fresh() {
  C._reset();
  W.setLang('en');
  navigator.onLine = true;
  dialogs = []; toasts = []; calls = []; kicked = 0;
  say = true;                                    // what the owner taps on the question
  answer = () => ({ ok: false, kind: 'server', status: 0 });
  global.S.cache = { challans: [], buses: [bus, bus2] };
}
Kit.dialog = (o) => { dialogs.push(o); return say && say.then ? say : Promise.resolve(say); };
Kit.toast = (t) => toasts.push(t);
global.Sync = { challanCheck(rc, again) { calls.push([rc, again]); return Promise.resolve(answer()); }, kick() { kicked++; } };

const bus = { id: 'b1', regNo: 'XX00 RR 0101', model: 'Volvo' };
const bus2 = { id: 'b2', regNo: 'XX00 RR 0102', model: 'Tata' };
const result = (hoursAgo, more) => Object.assign({ rc: 'XX00RR0101', fetchedAt: NOW - hoursAgo * HOUR, updatedAt: NOW - hoursAgo * HOUR,
  pendingCount: 2, pendingFine: 3000, total: 5, providerUnavailable: false }, more);
const ctxOf = (role, extra) => Object.assign({ user: { id: 'u', role }, role, now: () => NOW, can: (c) => Caps.can(role, c), redraw() {}, open() {}, rows: (s) => global.S.cache[s] || [] }, extra);
const text = (h) => String(h).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const drawn = (role, b) => text(C.group(ctxOf(role || 'owner'), b || bus));
const tick = () => new Promise((r) => setImmediate(r));

/* the bus sheet's group as it is opened: its rows, and a tap on "Check now" */
function open(role, b) {
  const ctx = ctxOf(role || 'owner');
  let click = null;
  const el = { addEventListener: (t, f) => { if (t === 'click') click = f; }, contains: () => true };
  const h = { el };
  C.wire(h, ctx, b || bus);
  const s = {
    html: () => C.group(ctx, b || bus),
    text: () => text(s.html()),
    tappable: () => /data-act="ccCheck"/.test(s.html()),
    async tap(args) {
      const m = /data-act="ccCheck" data-args="([^"]*)"/.exec(s.html());
      const a = args !== undefined ? args : (m ? m[1] : null);
      const bt = { getAttribute: (k) => (k === 'data-act' ? 'ccCheck' : k === 'data-args' ? a : null), closest: () => bt, parentElement: null };
      click({ target: bt });
      await tick(); await tick();
    }
  };
  return s;
}

test('the owner has both rows, the supervisor the result alone, everybody else neither', () => {
  global.S.cache.challans = [result(3)];
  assert.strictEqual(drawn('owner'), 'Challans 2 pending · ₹3,000 Checked 3 h ago Check now Uses 1 paid credit');
  assert.strictEqual(drawn('supervisor'), 'Challans 2 pending · ₹3,000 Checked 3 h ago');
  ['office', 'crewmanager', 'store', 'mechanic', 'driver', 'conductor'].forEach((r) => assert.strictEqual(drawn(r), '', r));
  assert.ok(/data-control="bus-challan-check"/.test(C.group(ctxOf('owner'), bus)));
});

test('a bus never checked says so, a checked one with nothing open says that, and neither is called the other', () => {
  assert.strictEqual(drawn('supervisor'), 'Challans Not known yet Never checked');
  global.S.cache.challans = [result(48, { pendingCount: 0, pendingFine: 0 })];
  assert.strictEqual(drawn('supervisor'), 'Challans No open challans Checked 5 Dec at 12:00');
});

test('an outage is not a result: it says that the service did not answer, and never hides the result before it', () => {
  const down = result(1, { providerUnavailable: true, pendingCount: 0, total: 0, creditsLeft: 7 });
  global.S.cache.challans = [down];
  assert.strictEqual(drawn('supervisor'), 'Challans Not known yet The service did not answer 1 h ago');
  global.S.cache.challans = [result(30), down];
  assert.strictEqual(drawn('supervisor'), 'Challans 2 pending · ₹3,000 Checked yesterday at 06:00');
});

test('the result is found under the official plate the server stores; an empty one under an old spelling proves nothing', () => {
  const short = { id: 'b3', regNo: 'MP44 ZD 471' };
  global.S.cache.challans = [result(2, { rc: 'MP44ZD0471' })];
  assert.ok(drawn('owner', short).includes('2 pending'), drawn('owner', short));
  global.S.cache.challans = [result(2, { rc: 'MP44ZD471', pendingCount: 0, total: 0 })];
  assert.ok(drawn('owner', short).includes('Never checked'), drawn('owner', short));
  global.S.cache.challans = [result(2, { rc: 'MP44ZD471' }), result(90, { rc: 'MP44ZD0471', pendingCount: 1, pendingFine: 500 })];
  assert.ok(drawn('owner', short).includes('1 pending'), 'the official one before the old: ' + drawn('owner', short));
  global.S.cache.challans = [result(2, { _deleted: true })];
  assert.ok(drawn('owner').includes('Never checked'));
});

test('the plate is written as the server writes it', () => {
  const plates = ['MP44ZD471', 'mp4 zd 71', 'XX00-RR-0102', 'RJ14123', '1217', 'MP44ZD0471'];
  const env = Object.assign({}, process.env, { DB_PATH: path.join(os.tmpdir(), 'next-challan-never-opened.db'), PYTHONDONTWRITEBYTECODE: '1' });
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'].forEach((k) => { delete env[k]; });
  const out = execFileSync('python3', ['-c', 'import json, sys, sync_server as S\nprint(json.dumps([S.norm_reg(p) for p in json.loads(sys.argv[1])]))', JSON.stringify(plates)], { cwd: ROOT, env, encoding: 'utf8' });
  assert.deepStrictEqual(plates.map(C.plate), JSON.parse(out.trim().split('\n').pop()));
});

test('the cost says what is left by the newest answer about any bus', () => {
  global.S.cache.challans = [result(50, { creditsLeft: 40 }), result(2, { rc: 'XX00RR0102', creditsLeft: 12 })];
  assert.ok(drawn('owner').includes('Uses 1 paid credit, 12 left'), drawn('owner'));
});

test('while the records are arriving, or not yet read: Loading, and no second row', () => {
  const coming = text(C.group(ctxOf('owner', { arriving: () => 'Loading' }), bus));
  assert.strictEqual(coming, 'Challans Loading');
  delete global.S.cache.challans;
  assert.strictEqual(text(C.group(ctxOf('owner', { load: () => new Promise(() => {}) }), bus)), 'Challans Loading');
});

test('the question: never checked, 25 hours and 23 hours ago; `again` is the result that was shown', async () => {
  say = false;
  await open().tap();
  assert.strictEqual(dialogs[0].title, 'Check XX00 RR 0101 now?');
  assert.strictEqual(dialogs[0].ok, 'Check, 1 credit');
  assert.strictEqual(dialogs[0].body, 'This costs 1 paid credit. Never checked.');
  global.S.cache.challans = [result(25)];
  await open().tap();
  assert.strictEqual(dialogs[1].body, 'This costs 1 paid credit. Checked yesterday at 11:00.');
  global.S.cache.challans = [result(23)];
  await open().tap();
  assert.strictEqual(dialogs[2].body, 'This bus was checked 23 h ago. Checking again costs 1 more credit.');
  assert.deepStrictEqual(calls, [], 'Cancel asks nothing');
  say = true;
  await open().tap();
  global.S.cache.challans = [];
  C._reset();
  await open().tap();
  assert.deepStrictEqual(calls, [['XX00 RR 0101', String(NOW - 23 * HOUR)], ['XX00 RR 0101', undefined]]);
});

test('a double tap asks once and checks once, and the row cannot be tapped while it runs, also on opening it again', async () => {
  let yes, land;
  say = new Promise((r) => { yes = r; });
  answer = () => new Promise((r) => { land = r; });
  const s = open();
  await s.tap('');
  await s.tap('');
  assert.strictEqual(dialogs.length, 1);
  yes(true);
  await tick(); await tick();
  const again = open();
  assert.ok(again.text().includes('Check now Checking. It can take a minute.'), again.text());
  assert.ok(!again.tappable());
  say = true;
  await again.tap('');
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(dialogs.length, 1);
  assert.ok(open('owner', bus2).tappable(), 'another bus is not held up');
  land({ ok: true, status: 200, body: result(0) });
  await tick(); await tick();
  assert.ok(again.tappable());
});

test('done: the first row is the answer at once, the toast says so or that no credit was used, and a pull is asked for', async () => {
  answer = () => ({ ok: true, status: 200, body: result(0, { pendingCount: 0, pendingFine: 0, creditsLeft: 9 }) });
  const s = open();
  await s.tap();
  assert.ok(s.text().includes('No open challans Checked just now'), s.text());
  assert.ok(s.text().includes('9 left'));
  assert.deepStrictEqual(toasts, ['Checked']);
  assert.strictEqual(kicked, 1);
  answer = () => ({ ok: true, status: 200, body: result(2, { rc: 'XX00RR0102', held: true }) });
  const t = open('owner', bus2);
  await t.tap();
  assert.strictEqual(toasts[1], 'Already checked 2 h ago. No credit was used.');
});

test('each way it does not go through has its own sentence, the last result stays above it, and it can be tapped again', async () => {
  const cases = [
    [{ ok: false, kind: 'server', status: 402 }, 'No credits left. Nothing was checked.'],
    [{ ok: false, kind: 'server', status: 501 }, 'Not set up on the server'],
    [{ ok: false, kind: 'refused', status: 403 }, 'Only the owner can check'],
    [{ ok: false, kind: 'server', status: 502 }, 'The challan service is not working now. Try later.'],
    [{ ok: true, status: 200, body: { rc: 'XX00RR0101', providerUnavailable: true, pendingCount: 0, fetchedAt: NOW } }, 'The challan service is not working now. Try later.'],
    [{ ok: false, kind: 'server', status: 0 }, 'No answer. Press again in a minute. A check that went through is not paid twice.'],
    [{ ok: false, kind: 'offline', status: 0 }, 'Checking needs a signal']
  ];
  for (const [res, word] of cases) {
    C._reset();
    global.S.cache.challans = [result(30)];
    answer = () => res;
    const s = open();
    await s.tap();
    assert.ok(s.text().includes('2 pending · ₹3,000 Checked yesterday at 06:00 Check now ' + word), s.text());
    assert.ok(s.tappable());
  }
  assert.deepStrictEqual(toasts, []);
  /* a result that has come since puts the sentence away */
  global.S.cache.challans = [result(0)];
  assert.ok(!open().text().includes('needs a signal'));
});

test('no signal: said in the row, and no question', async () => {
  navigator.onLine = false;
  const s = open();
  assert.ok(s.text().includes('Check now Checking needs a signal'), s.text());
  await s.tap();
  assert.strictEqual(dialogs.length, 0);
  assert.strictEqual(calls.length, 0);
});

test('the bus sheet draws the group and hears its tap', async () => {
  global.S.cache = { buses: [bus], challans: [result(3)], jobcards: [], drivers: [], fuel: [], meta: [] };
  const spec = sheets.bus({ id: 'b1' }, ctxOf('owner'));
  assert.ok(/data-control="bus-challan-check"/.test(spec.body));
  let click = null;
  const listeners = { addEventListener: (t, f) => { if (t === 'click') click = f; }, contains: () => true, querySelector: () => null };
  say = false;
  spec.onOpen({ el: listeners });
  const bt = { getAttribute: (k) => (k === 'data-act' ? 'ccCheck' : null), closest: () => bt, parentElement: null };
  click({ target: bt });
  await tick();
  assert.strictEqual(dialogs.length, 1);
});

runAll();
