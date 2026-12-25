/* Tests for v2/pullapply.js — the second silent-loss path, and the first pass.
 * Run: node test_v2_pullapply.js
 *
 * At the repo root, not in v2/, because scripts/run-tests.py discovers test_*.js
 * at the root only and does not recurse. A test nobody runs is not a test.
 *
 * Three things are under test here, the first unrelated to the other two except by file:
 *
 *   1. A pulled record that wins over a local row whose key is STILL IN THE OUTBOX
 *      no longer throws that local edit away. v1 deleted the key and counted a
 *      conflict, so the user's change was gone and they were told only "N
 *      record(s) updated on another device". That was survivable while a stale
 *      push was silently dropped too; once the stale push became recoverable it
 *      was the last remaining way a v2 edit vanishes silently.
 *   2. FIRST_STORES was missing the two safety stores, so a re-synced device drew
 *      an empty Attention screen while the records that belong at the top of it
 *      were somewhere behind the full drain.
 *   3. ...and it carried two history stores no first screen draws, rbreviews and
 *      stockmoves: 7,000 of the owner's 20,193 first-pass records at fleet size,
 *      every one sent again by the drain behind it (the sweep's speed audit).
 *
 * The win rules themselves are NOT supposed to have changed, and the last block
 * below checks that against a transcription of the condition, the way
 * test_pullapply.js does for v1.
 */
const P = require('./v2/pullapply.js');

let fails = 0;
function check(name, cond) { console.log((cond ? '  ok  ' : ' FAIL ') + name); if (!cond) fails++; }

const NOW = Date.UTC(2026, 10, 2, 12);
const rec = (store, id, updatedAt, extra) => ({ store, id, rev: 1, data: Object.assign({ id, updatedAt }, extra || {}) });
const decide = (records, locals, opts) => P.decidePage(records, locals, Object.assign({ now: NOW }, opts || {}));
const owed = (key, touched) => ({ inOutbox: (k) => k === key, touched: touched || {} });
/* Conflicts are read through this rather than directly, so a module that reports
 * v1's bare key fails the check it should fail instead of throwing on the first
 * property access and taking the rest of the file with it. */
const cf = (d, i) => (d.conflicts[i] && typeof d.conflicts[i] === 'object' ? d.conflicts[i] : {});

/* ---- job 1: a pending edit is not discarded ----------------------------- */

// An R store with a named pending field (contract §4.4: `problem` is R on
// jobcards) and a server copy that does not carry it. The collision is real: one
// value, two authors, and no domain rule that decides between them.
let d = decide([rec('jobcards', 'j1', 200, { problem: 'brakes spongy' })],
               { 'jobcards|j1': { id: 'j1', updatedAt: 100, problem: 'horn not working' } },
               owed('jobcards|j1', { 'jobcards|j1': ['problem'] }));
check('a remote winner still wins', d.winners.length === 1);
check('…the local pending field survives into what gets written',
      d.winners[0].data.problem === 'horn not working');
check('…the rest of the server copy lands', d.winners[0].data.updatedAt === 200);
check('…and it is named with a reason, not counted as a number',
      d.conflicts.length === 1 && cf(d, 0).reason === 'stale-conflict');
check('…naming the field that collided',
      (cf(d, 0).fields || []).join(',') === 'problem' && cf(d, 0).key === 'jobcards|j1');

// The whole slice: the key must still be there afterwards. This is asserted
// through a stand-in for sync.js's apply loop, because the deletion that lost the
// edit lived in that loop and not in this module — the module's only lever on it
// is which bucket it reports the key in.
function applyPage(records, locals, outbox, touched) {
  const set = new Set(outbox);
  const stored = {};
  let txs = 0, merged = 0;
  const grouped = P.byStore(records);
  const conflicts = [];
  for (const store of Object.keys(grouped)) {
    const rows = grouped[store];
    const sub = {};
    for (const r of rows) sub[r.store + '|' + r.id] = locals[r.store + '|' + r.id] || null;
    const dec = P.decidePage(rows, sub, { now: NOW, inOutbox: (k) => set.has(k), touched: touched || {} });
    /* A key survives the outbox only if the module reported it as kept: in
     * `merges`, or in `conflicts` carrying a reason to surface it with. Anything
     * else is v1's loop, which was
     *     const noteConflict = (key) => { conflicts++; outbox.delete(key); };
     * and that deletion IS the silent loss — the pending edit went with it and the
     * user was told a number. A bare key with no reason is therefore modelled as
     * dropped, because that is all v1 ever reported and all sync.js could do with
     * it was count it. */
    const kept = new Set(dec.merges.filter((k) => typeof k === 'string'));
    merged += kept.size;
    for (const c of dec.conflicts) {
      if (c && typeof c === 'object' && c.key && c.reason) { kept.add(c.key); conflicts.push(c); }
      else conflicts.push({ key: c, reason: null });     // v1: counted, not named
    }
    for (const r of rows) {
      const key = r.store + '|' + r.id;
      if (set.has(key) && !kept.has(key)) set.delete(key);
    }
    if (dec.winners.length) {
      txs++;                                    // one bulkPutRaw per store
      for (const w of dec.winners) stored[w.store + '|' + w.id] = w.data;
    }
  }
  return { outbox: set, stored: stored, txs: txs, merges: merged, conflicts: conflicts };
}

let a = applyPage([rec('jobcards', 'j1', 200, { problem: 'brakes spongy' })],
                  { 'jobcards|j1': { id: 'j1', updatedAt: 100, problem: 'horn not working' } },
                  ['jobcards|j1'], { 'jobcards|j1': ['problem'] });
check('the key stays in the outbox, so the edit pushes again', a.outbox.has('jobcards|j1'));
check('…and the row the next push is built from still holds the local edit',
      a.stored['jobcards|j1'].problem === 'horn not working');

// An F store: every field is merged on the server by a domain rule, so there is
// nothing for this device to name and nothing to surface. It is a merge, and the
// key must still push.
a = applyPage([rec('routes', 'r1', 200)], { 'routes|r1': { id: 'r1', updatedAt: 100 } },
              ['routes|r1'], {});
check('a store with no R fields is a merge, not a conflict',
      a.merges === 1 && a.conflicts.length === 0);
check('…and its key stays in the outbox too', a.outbox.has('routes|r1'));

// A pending field the server already carries is not a collision: the push landed
// and came back. Telling somebody about that would be noise.
d = decide([rec('jobcards', 'j1', 200, { problem: 'same text' })],
           { 'jobcards|j1': { id: 'j1', updatedAt: 100, problem: 'same text' } },
           owed('jobcards|j1', { 'jobcards|j1': ['problem'] }));
check('a pending field the server already has is a merge',
      d.merges.length === 1 && d.conflicts.length === 0);

// Nothing owed: no bucket at all. This is the overwhelmingly common record.
d = decide([rec('jobcards', 'j1', 200)], { 'jobcards|j1': { id: 'j1', updatedAt: 100 } });
check('a record nobody was editing is neither a merge nor a conflict',
      d.merges.length === 0 && d.conflicts.length === 0 && d.winners.length === 1);

// A record that does not win raises nothing, owed or not: there is no pending
// edit at risk because nothing is being written over it.
d = decide([rec('jobcards', 'j1', 50)], { 'jobcards|j1': { id: 'j1', updatedAt: 100 } },
           owed('jobcards|j1', { 'jobcards|j1': ['problem'] }));
check('a record that does not win reports nothing',
      d.winners.length === 0 && d.merges.length === 0 && d.conflicts.length === 0);

// `touched` reporting [] means "cannot say" as much as "nothing" — no base
// recorded, or one too large to hold (v2/db.js BASE_MAX_BYTES). Both must not be
// guessed at, so they take the merge path and the server gets the second look.
d = decide([rec('gatechecks', 'g1', 200, { items: { a: 1 } })],
           { 'gatechecks|g1': { id: 'g1', updatedAt: 100, items: { a: 2 } } },
           owed('gatechecks|g1', { 'gatechecks|g1': [] }));
check('an unnameable base is a merge, not a guess',
      d.merges.length === 1 && d.conflicts.length === 0);

// Several pending fields at once, only one of which the server disagrees about.
d = decide([rec('jobcards', 'j1', 200, { problem: 'theirs', notes: 'mine', status: 'open' })],
           { 'jobcards|j1': { id: 'j1', updatedAt: 100, problem: 'mine', notes: 'mine', status: 'open' } },
           owed('jobcards|j1', { 'jobcards|j1': ['problem', 'notes', 'status'] }));
check('only the fields that actually collide are named',
      d.conflicts.length === 1 && (cf(d, 0).fields || []).join(',') === 'problem');
check('…and the collided field is still the local one',
      d.winners[0].data.problem === 'mine');

// A pending field the local row does not have at all. Absent is a value: putting
// an empty field back as `undefined` would store a key the record never had.
d = decide([rec('jobcards', 'j1', 200, { remark: 'theirs' })],
           { 'jobcards|j1': { id: 'j1', updatedAt: 100 } },
           owed('jobcards|j1', { 'jobcards|j1': ['remark'] }));
check('a field cleared locally is written back as absent, not as undefined',
      d.winners.length === 1 && !('remark' in d.winners[0].data));

/* ---- never write a redacted copy back ---------------------------------- */

// Unredaction is not an edit of this device's, and the local copy holds strictly
// less information. Putting its fields back would write a stripped value over a
// full one.
d = decide([rec('jobcards', 'j1', 100, { problem: 'full text' })],
           { 'jobcards|j1': { id: 'j1', updatedAt: 100, problem: null, _redacted: true } },
           owed('jobcards|j1', { 'jobcards|j1': ['problem'] }));
check('an unredaction is not overwritten by the redacted local field',
      d.winners.length === 1 && d.winners[0].data.problem === 'full text');
check('…and is a merge, so the key still pushes',
      d.merges.length === 1 && d.conflicts.length === 0);

/* ---- the module must not mutate what it was handed --------------------- */

const original = rec('jobcards', 'j1', 200, { problem: 'theirs' });
const before = JSON.stringify(original);
const locals = { 'jobcards|j1': { id: 'j1', updatedAt: 100, problem: 'mine' } };
const localsBefore = JSON.stringify(locals);
decide([original], locals, owed('jobcards|j1', { 'jobcards|j1': ['problem'] }));
check('re-applying a pending field does not mutate the pulled record',
      JSON.stringify(original) === before);
check('…nor the locals map', JSON.stringify(locals) === localsBefore);

/* ---- one transaction per store, counted rather than timed --------------- */

// Per-record IO has been shipped twice and undone twice (277ms a page against
// 54ms). Counting transactions is the only way to assert it that does not depend
// on how fast the machine running the test happens to be.
const mixed = [];
for (let i = 0; i < 50; i++) mixed.push(rec('jobcards', 'j' + i, 200));
for (let i = 0; i < 50; i++) mixed.push(rec('parts', 'p' + i, 200));
a = applyPage(mixed, {}, []);
check('a 100-record page over two stores is two transactions, not 100', a.txs === 2);

a = applyPage(mixed, {}, ['jobcards|j7'], { 'jobcards|j7': ['problem'] });
check('…and a pending edit in the page does not split the transaction', a.txs === 2);

/* ---- the win rules are unchanged --------------------------------------- */

// A brute-force cross-check against a transcription of the condition, over every
// combination of timestamp and redaction flag. This is the block that must go red
// if the pending-edit work changed WHICH copy wins, because that was never the
// question — the server copy still wins, it just no longer costs the local edit.
// CHANGED ON PURPOSE (server bug D3, 17 Dec 2026): a local stamp is believed up to
// five minutes ahead, the server's own allowance, where it was a day; the stamps
// below straddle both edges, so the old window and the new one each show here.
function oldRule(r, local, now) {
  const unredact = local && local._redacted && !r.data._redacted;
  const localTs = local ? (local.updatedAt || 0) : 0;
  const localAt = localTs > now + 300000 ? 0 : localTs;
  return !local || unredact || (r.data.updatedAt || 0) > localAt;
}
let mismatches = 0, cases = 0;
const stamps = [0, 1, 50, 100, NOW, NOW + 1000, NOW + 300000, NOW + 300001, NOW + 86400000, NOW + 86400001];
for (const rt of stamps) {
  for (const lt of stamps.concat([undefined])) {
    for (const rRed of [false, true]) {
      for (const lRed of [false, true]) {
        for (const haveLocal of [false, true]) {
          for (const pending of [false, true]) {
            cases++;
            const r = rec('jobcards', 'i', rt, rRed ? { _redacted: true } : null);
            const local = haveLocal ? Object.assign({ id: 'i' }, lt === undefined ? {} : { updatedAt: lt }, lRed ? { _redacted: true } : {}) : null;
            const opts = pending ? owed('jobcards|i', { 'jobcards|i': ['problem'] }) : {};
            const mine = P.decidePage([r], { 'jobcards|i': local }, Object.assign({ now: NOW }, opts)).winners.length === 1;
            if (mine !== !!oldRule(r, local, NOW)) mismatches++;
          }
        }
      }
    }
  }
}
check(`the win rule is unchanged on all ${cases} combinations`, mismatches === 0);

// Spelt out separately, because these two are the ones a refactor gets wrong and
// the brute force above would only report as a count.
d = decide([rec('jobcards', 'j1', 100)], { 'jobcards|j1': { id: 'j1', updatedAt: 100 } });
check('equal timestamps still lose', d.winners.length === 0);
d = decide([rec('rbreviews', 'r1', 100)], { 'rbreviews|r1': { id: 'r1', updatedAt: 100, _redacted: true } });
check('un-redaction still wins at an equal timestamp', d.winners.length === 1);

/* ---- a PC whose clock runs fast (server bug D3, 17 Dec 2026) ---------------
 * A local stamp was believed up to a DAY ahead. A PC three hours fast -- a Windows 7
 * machine with a flat CMOS battery -- stamped its own save three hours ahead; the
 * server clamped the stamp it stored, the PC kept its own, and every later edit by
 * somebody else read as older than the PC's copy and was never applied there, until
 * its next save put the old values back. A local stamp more than the server's own
 * five minutes ahead is now read as no stamp at all, so the server's copy lands.
 * `now` is the server's clock as the device last measured it (v2/sync.js). */
const MIN = 60000;
d = decide([rec('jobcards', 'j1', NOW - MIN, { remark: 'pads replaced - verify' })],
           { 'jobcards|j1': { id: 'j1', updatedAt: NOW + 180 * MIN, remark: 'check pads' } });
check('D3 an edit the server holds lands on a PC whose own copy is stamped three hours fast', d.winners.length === 1);
d = decide([rec('jobcards', 'j1', NOW - MIN)], { 'jobcards|j1': { id: 'j1', updatedAt: NOW + 5 * MIN + 1 } });
check('D3 …and on one stamped just past the server\'s five minutes', d.winners.length === 1);
d = decide([rec('jobcards', 'j1', NOW - MIN)], { 'jobcards|j1': { id: 'j1', updatedAt: NOW + 5 * MIN } });
check('D3 five minutes ahead is still believed, as the server believes it (> not >=)', d.winners.length === 0);
d = decide([rec('jobcards', 'j1', NOW - MIN)], { 'jobcards|j1': { id: 'j1', updatedAt: NOW + 4 * MIN } });
check('D3 a copy a few minutes ahead still outranks an older edit', d.winners.length === 0);
// A change still owed keeps its own fields on top of the copy that lands (keepPending), so believing the
// server here costs the pending edit nothing.
d = decide([rec('jobcards', 'j1', NOW - MIN, { remark: 'theirs', priority: 'normal' })],
           { 'jobcards|j1': { id: 'j1', updatedAt: NOW + 180 * MIN, remark: 'theirs', priority: 'high' } },
           Object.assign(owed('jobcards|j1', { 'jobcards|j1': ['priority'] }), { bases: { 'jobcards|j1': { priority: 'normal' } } }));
check('D3 a pending field on a fast-stamped copy is kept on top of the copy that lands',
      d.winners.length === 1 && d.winners[0].data.priority === 'high' && d.conflicts.length === 0);
// The server's own allowance, read from the server: the two numbers are one rule, and one of them moving alone
// is the bug coming back from the other side.
const SKEW = (/^MAX_FUTURE_SKEW_MS = ([\d *]+)$/m.exec(require('fs').readFileSync(require('path').join(__dirname, 'sync_server.py'), 'utf8')) || [])[1];
check('D3 the window is the server\'s MAX_FUTURE_SKEW_MS', !!SKEW && P.FUTURE_MS === SKEW.split('*').reduce((a, b) => a * Number(b), 1));

/* ---- no dialog, anywhere in this module -------------------------------- */

// Contract §4.0: a confirmation people have been trained to dismiss is worse than
// none, because it launders data loss into consent. There is nothing a person can
// usefully be asked about a clock, so this module must hold no affordance for
// asking. Guarding an absence, so a future builder cannot add one quietly.
const src = require('fs').readFileSync(require('path').join(__dirname, 'v2', 'pullapply.js'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
check('the module holds no confirm/overwrite/keep-mine affordance',
      !/confirm|window\.confirm|overwrite|keepMine|keep_mine|prompt\s*\(/i.test(src));

/* ---- job 2: the first pass and the two safety stores ------------------- */

check('the first pass carries the departure checks Attention leads with',
      P.FIRST_STORES.indexOf('gatechecks') >= 0);
check('…and the "something is wrong with my bus" reports beside them',
      P.FIRST_STORES.indexOf('driverreports') >= 0);
check('…and the coaching log, which is a driver\'s whole Me screen',
      P.FIRST_STORES.indexOf('crewnotes') >= 0);

// Left out on a stated reason, not by oversight: append-only, a 365-day window,
// and its only consumer is "who was on bus X on date Y", which nobody asks on
// arrival. Adding it would slow the first screen to serve that query.
check('dutylog is NOT in the first pass', P.FIRST_STORES.indexOf('dutylog') < 0);

check('the first-screen list still holds no duplicates',
      new Set(P.FIRST_STORES).size === P.FIRST_STORES.length);
check('…and still does not carry the telemetry it exists to get ahead of',
      P.FIRST_STORES.indexOf('gpsevents') < 0 && P.FIRST_STORES.indexOf('gpslive') < 0);
check('…and is still short enough to be one or two pages',
      P.FIRST_STORES.length <= 20);

/* The check that actually proves the point. The list passing proves only that
 * somebody typed three names; what matters is that a first-pass drain DELIVERS
 * the awaiting gate check and the open driver report before the full drain has
 * run at all. Modelled on a server that answers `store=` with only those stores,
 * which is what contract §2.1 says /pull does. */
function fakeServer(rows) {
  return function (opts) {
    const only = opts && opts.only;
    const out = rows.filter((r) => !only || only.indexOf(r.store) >= 0);
    return { records: out.slice(0, 2000) };
  };
}
// A fleet-shaped table: the two records Attention needs sit late in rev order,
// behind the log rows, which is exactly why they used to arrive last.
const table = [];
for (let i = 0; i < 4000; i++) table.push({ store: 'gpsevents', id: 'g' + i, rev: i + 1, data: { id: 'g' + i, updatedAt: 1 } });
table.push({ store: 'gatechecks', id: 'gc-1', rev: 9001, data: { id: 'gc-1', updatedAt: 1, status: 'awaiting' } });
table.push({ store: 'driverreports', id: 'dr-1', rev: 9002, data: { id: 'dr-1', updatedAt: 1, status: 'open' } });
table.push({ store: 'crewnotes', id: 'cn-1', rev: 9003, data: { id: 'cn-1', updatedAt: 1 } });

const server = fakeServer(table);
const plan = P.drainPlan(0, 0);
check('a fresh device runs the first pass before anything else', plan[0] === 'first');

const firstPass = server({ only: P.FIRST_STORES });
const got = new Set(firstPass.records.map((r) => r.store + '|' + r.id));
check('the first pass delivers the awaiting gate check', got.has('gatechecks|gc-1'));
check('…and the open driver report', got.has('driverreports|dr-1'));
check('…and the coaching note', got.has('crewnotes|cn-1'));
// The point of the pass: it arrives WITHOUT the full drain having run. The full
// drain's first page is 2000 records of log rows and does not reach rev 9001.
const fullFirstPage = server({}).records;
check('…while the full drain has not reached them yet',
      fullFirstPage.length === 2000 && !fullFirstPage.some((r) => r.store === 'gatechecks'));
check('…and the first pass is far smaller than the drain it got ahead of',
      firstPass.records.length < fullFirstPage.length);

/* ---- job 3: the pass carries what a first screen draws, not history (the sweep's speed audit, cause #3) --------
 * The pass was written as "one or two pages". On the owner's first sync at fleet size it was 11 pages and 20,193
 * records, every one of which the full drain behind it sends again, and 7,000 of them were two history stores that no
 * first screen draws: `rbreviews` (4,000) and `stockmoves` (3,000). Who reads each store is read here out of the
 * screens themselves, not restated, so a screen that starts drawing one of them on arrival turns a check red. */
const FS = require('fs'), PATH = require('path');
const codeOf = (f) => FS.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
function scriptsIn(dir) {
  const out = [];
  for (const e of FS.readdirSync(dir, { withFileTypes: true })) {
    const f = PATH.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'vendor') out.push(...scriptsIn(f)); } else if (/\.js$/.test(e.name)) out.push(f);
  }
  return out;
}
const readersOf = (store, dirs) => [].concat(...dirs.map((d) => scriptsIn(PATH.join(__dirname, d))))
  .filter((f) => new RegExp('[\'"]' + store + '[\'"]|\\.' + store + '\\b').test(codeOf(f)))
  .map((f) => PATH.relative(__dirname, f).split(PATH.sep).join('/')).sort();
global.W = global.W || { register: function () {}, t: function (k) { return k; } };   // the Inbox's word table, unused here
const stockKinds = require('./next/screens/inbox.js').KINDS.concat(require('./v2/screens/attention.js').KINDS)
  .filter((k) => k.stores.indexOf('stockmoves') >= 0);

check('rbreviews is NOT in the first pass (4,000 rows at fleet size)', P.FIRST_STORES.indexOf('rbreviews') < 0);
check('…because nothing in Saathi Next reads it (its Reviews tab asks the server); v2\'s Reviews and Today read it when they mount',
      readersOf('rbreviews', ['next']).length === 0);
check('stockmoves is NOT in the first pass (3,000 rows at fleet size)', P.FIRST_STORES.indexOf('stockmoves') < 0);
check('…because its only readers, the Inbox\'s and Attention\'s stock rows, also need the counts in audits, which the pass does not carry',
      JSON.stringify(readersOf('stockmoves', ['next', 'v2/screens'])) === '["next/screens/inbox.js","v2/screens/attention.js"]'
      && stockKinds.length === 2 && stockKinds.every((k) => k.stores.indexOf('audits') >= 0) && P.FIRST_STORES.indexOf('audits') < 0);
// Kept, though it is the biggest of the three for the owner and the supervisor (6,000 rows their homes do not draw):
// everyone else is sent only their own rows, and a pass that differed by role is a bigger change than this one.
check('attendance stays in the first pass: My work and Me draw whether this person has checked in, and Me offers Check in until it is read',
      P.FIRST_STORES.indexOf('attendance') >= 0
      && ['next/screens/me.js', 'next/screens/mywork.js'].every((f) => readersOf('attendance', ['next/screens']).indexOf(f) >= 0));

/* ---- round 3, returned a fourth time: a field carried forward is not a collision -------------------------------
 * A close held on this phone while its photos wait is not pushed, so the next pull meets a card this phone still owes.
 * The other phone only asked for a part: the server's `status` is still the value this phone started from. That is
 * not a collision, and "stale-conflict (status)" was said for it. A field collides only when the server's copy is
 * neither this phone's value nor the base this phone started from (opts.bases, DB.touchedMany's base). */
function checkBases(P2, say) {
  const ok = [];
  const run = (serverStatus, opts) => {
    const key = 'jobcards|j1';
    const local = { id: 'j1', status: 'done', partRequests: [], updatedAt: NOW - 1000 };
    const r = rec('jobcards', 'j1', NOW - 10, { status: serverStatus, partRequests: [{ id: 'pr-o1' }] });
    return P2.decidePage([r], { [key]: local }, Object.assign({ now: NOW }, owed(key, { [key]: ['status'] }), opts || {}));
  };
  const B = { bases: { 'jobcards|j1': { status: 'open' } } };
  const carried = run('open', B);
  ok.push(['R4a the server carried the status forward (still the base): a merge, no collision, this phone\'s close put back on top',
    carried.conflicts.length === 0 && carried.merges.indexOf('jobcards|j1') >= 0 && carried.winners[0].data.status === 'done'
    && carried.winners[0].data.partRequests.length === 1]);
  const other = run('in-progress', B);
  ok.push(['R4b the other phone set the status to something else: still a collision, named, and this phone\'s value still on top',
    other.conflicts.length === 1 && JSON.stringify(cf(other, 0).fields) === '["status"]' && other.winners[0].data.status === 'done']);
  const same = run('done', B);
  ok.push(['R4c the other phone set the same value: no collision', same.conflicts.length === 0]);
  const blind = run('open', {});
  ok.push(['R4d with no base handed in, as before: the server\'s copy not ours is a collision', blind.conflicts.length === 1]);
  const absent = (function () {
    const key = 'jobcards|j1';
    const local = { id: 'j1', remark: 'mine', updatedAt: NOW - 1000 };
    const r = rec('jobcards', 'j1', NOW - 10, {});
    return P2.decidePage([r], { [key]: local }, Object.assign({ now: NOW }, owed(key, { [key]: ['remark'] }), { bases: { [key]: {} } }));
  })();
  ok.push(['R4e a field that had no value when this phone started, still without one on the server: no collision', absent.conflicts.length === 0]);
  if (say) ok.forEach(([n, c]) => check(n, c));
  return ok.filter(([, c]) => !c).length;
}
checkBases(P, true);
// Each half of the rule broken once (a check that cannot fail is decoration).
const SRC_PA = require('fs').readFileSync(require('path').join(__dirname, 'v2', 'pullapply.js'), 'utf8');
// CHANGED ON PURPOSE (D2, third revision): the rule now asks first whether the field may collide at all (rFields
// below) and compares the base through opts.sameBase; each half is broken as before.
const RULE = '      if (mayCollide && !sameVal(local[f], r.data[f]) && !(known && sameBase(base[f], r.data[f]))) collided.push(f);';
function paFrom(src) { const box = { module: { exports: {} } }; require('vm').runInNewContext(src, box); return box.module.exports; }
for (const [what, to] of [['a field carried forward collides again (the base ignored)', '      if (mayCollide && !sameVal(local[f], r.data[f])) collided.push(f);'],
                          ['a field set to something else by the other phone is let go', '      if (false) collided.push(f);']]) {
  check('R4 MUTANT must fail: ' + what, SRC_PA.indexOf(RULE) >= 0 && checkBases(paFrom(SRC_PA.replace(RULE, to)), false) > 0);
}

/* ---- D2, third revision (19 Dec 2026): every field a change named is put back; only an R field is told -----------
 * DB.touchedMany now names every top-level field a pending change altered, not the R fields alone: the key kept here
 * pushes the row as it stands, so a field the pull left at the server's value goes home as this device's change and
 * the change is gone (labour hours saved offline, lost under a pull this way). Each is put back. Only the R fields
 * (opts.rFields) may collide: every other has a domain rule the server applies -- the larger labour hours -- and two
 * authors of one is nothing to tell a person. And a field the snapshot holds as a hash (too big to hold, v2/db.js) is
 * compared through opts.sameBase, which is the only thing that can read one. */
const R_OF = { jobcards: ['problem', 'priority', 'remark', 'notes', 'status'], gatechecks: ['items'] };
// A stand-in for DB.sameBase: a base held as { h, n } matches a value whose JSON has that length and "hash".
const HASHED = (v) => ({ h: JSON.stringify(v).split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 1000003, 7), n: JSON.stringify(v).length });
const sameBaseStub = (b, v) => (b && typeof b === 'object' && typeof b.h === 'number' && typeof b.n === 'number' && Object.keys(b).length === 2
  ? v !== undefined && HASHED(v).h === b.h && HASHED(v).n === b.n : JSON.stringify(b === undefined ? null : b) === JSON.stringify(v === undefined ? null : v));
function checkWhole(P2, say) {
  const ok = [];
  const key = 'jobcards|j1';
  const run = (P3, serverExtra, local, touched, base, opts) => P3.decidePage([rec('jobcards', 'j1', NOW - 10, serverExtra)], { [key]: local },
    Object.assign({ now: NOW }, owed(key, { [key]: touched }), { bases: { [key]: base } }, opts || {}));
  // This phone set labour hours 4 and a note offline from a copy at 1; the other asked for a part and put the hours at 2.
  const mine = { id: 'j1', labourHours: 4, notes: 'pads done', partRequests: [], updatedAt: NOW - 1000 };
  const d1 = run(P2, { labourHours: 2, notes: '', partRequests: [{ id: 'pr1' }] }, mine, ['labourHours', 'notes'],
                 { labourHours: 1, notes: '', partRequests: [] }, { rFields: R_OF, sameBase: sameBaseStub });
  const w1 = (d1.winners[0] || {}).data || {};
  ok.push(['W1 a pending field outside R is put back on top of the copy that lands (labour hours 4, not the server\'s 2), the note too, and the server\'s part request lands beside them',
    w1.labourHours === 4 && w1.notes === 'pads done' && (w1.partRequests || []).length === 1]);
  ok.push(['W2 …and two authors of a field outside R are not told to anyone: no conflict, the key kept for the server to merge',
    d1.conflicts.length === 0 && d1.merges.indexOf(key) >= 0]);
  const d2 = run(P2, { labourHours: 2, notes: 'their note' }, mine, ['labourHours', 'notes'], { labourHours: 1, notes: '' }, { rFields: R_OF, sameBase: sameBaseStub });
  ok.push(['W3 an R field both phones set is still told, and only it is named', d2.conflicts.length === 1 && JSON.stringify(cf(d2, 0).fields) === '["notes"]']);
  const d3 = run(P2, { labourHours: 2 }, mine, ['labourHours'], { labourHours: 1 }, { sameBase: sameBaseStub });
  ok.push(['W4 without opts.rFields, as before: any field named may collide', d3.conflicts.length === 1]);
  // A gate check whose items are over the snapshot's limit: the base is a hash. The other phone did not touch them.
  const gk = 'gatechecks|g1';
  const big = [{ key: 'tyres', ok: false, photos: ['data:image/jpeg;base64,AAAA'] }];
  const theirs = [{ key: 'tyres', ok: true, photos: ['data:image/jpeg;base64,AAAA'] }];
  const g = (server, base) => P2.decidePage([rec('gatechecks', 'g1', NOW - 10, { items: server, status: 'awaiting' })],
    { [gk]: { id: 'g1', items: [{ key: 'tyres', ok: false, photos: [] }], updatedAt: NOW - 1000 } },
    Object.assign({ now: NOW }, owed(gk, { [gk]: ['items'] }), { bases: { [gk]: { items: base } } }, { rFields: R_OF, sameBase: sameBaseStub }));
  const g1 = g(big, HASHED(big));
  ok.push(['W5 a field held as a hash, carried forward untouched by the other phone, is no collision: compared by its hash',
    g1.conflicts.length === 0 && ((g1.winners[0] || {}).data || {}).items[0].photos.length === 0]);
  const g2 = g(theirs, HASHED(big));
  ok.push(['W6 …and one the other phone changed is one, named', g2.conflicts.length === 1 && JSON.stringify(cf(g2, 0).fields) === '["items"]']);
  // A field this phone took off goes off the copy that lands too.
  const d4 = run(P2, { labourHours: 2, startAt: 5 }, { id: 'j1', labourHours: 2, updatedAt: NOW - 1000 }, ['startAt'], { labourHours: 2, startAt: 5 },
                 { rFields: R_OF, sameBase: sameBaseStub });
  ok.push(['W7 a field this phone took off stays off the copy that lands', !('startAt' in ((d4.winners[0] || {}).data || { startAt: 1 }))]);
  if (say) ok.forEach(([n, c]) => check(n, c));
  return ok.filter(([, c]) => !c).length;
}
checkWhole(P, true);
for (const [what, from, to] of [
  ['every field named may collide again (opts.rFields ignored)', 'const mayCollide = (!rOnly || rOnly.indexOf(f) >= 0) && ', 'const mayCollide = '],
  ['a base held as a hash is compared as JSON (opts.sameBase ignored)', "    const sameBase = typeof o.sameBase === 'function' ? o.sameBase : sameVal;", '    const sameBase = sameVal;'],
  ['only R fields are put back', '      putBack(r.store, data, r.data, local, f, base);', '      if (rOnly && rOnly.indexOf(f) < 0) continue;\n      putBack(r.store, data, r.data, local, f, base);']]) {
  let broken;
  try { broken = checkWhole(paFrom(SRC_PA.replace(from, to)), false) > 0; } catch (e) { broken = true; }   // a throw is red too
  check('W MUTANT must fail: ' + what, SRC_PA.indexOf(from) >= 0 && broken);
}

/* ---- a gate check's go or hold is about the check that was looked at (contract 4.7, the amendment of 22 Dec) ----
 * What the module decides on its own; the stories, each on the real db.js and sync.js, are in test_v2_gate_steps.js.
 * `status` and `decision` go back on an arriving copy only where it is still at the status and the sentAt the change
 * started from. Where it is not, the copy is written whatever the stamps say, and a go or a hold left out is refused
 * unless the copy carries it. */
function checkSteps(P2, say) {
  const ok = [];
  const key = 'gatechecks|g1', T = NOW - 60 * MIN;                       // T: the sending the office looked at
  const BASE = { id: 'g1', status: 'awaiting', sentAt: T, items: { ac: 0 }, notes: '' };
  const GO = Object.assign({}, BASE, { status: 'approved', decision: { reason: 'one trip' }, updatedAt: NOW - MIN });
  const pull = (server, local, touched, opts) => P2.decidePage([rec('gatechecks', 'g1', NOW - 10 * MIN, server)], { [key]: local },
    Object.assign({ now: NOW, by: () => 'u-sup' }, owed(key, { [key]: touched }), { bases: { [key]: BASE } }, { rFields: R_OF }, opts || {}));
  const steps = (server, local, base) => P2.gateSteps('gatechecks', Object.assign({}, BASE, server), local || GO, ['decision', 'status'], base || BASE, 'u-sup');
  const mine = (d) => ({ decision: Object.assign({ by: 'u-sup', byRole: 'supervisor', at: T + MIN, verdict: 'go', reason: 'one trip' }, d || {}) });

  const put = P2.decidePage([rec('gatechecks', 'g1', NOW, Object.assign({}, BASE, { notes: 'theirs' }))], { [key]: GO },
    Object.assign({ now: NOW, by: () => 'u-sup' }, owed(key, { [key]: ['decision', 'status'] }), { bases: { [key]: BASE } }, { rFields: R_OF }));
  ok.push(['G1 a copy still at the status and sentAt the decision was made on takes it, on top of what else changed', put.winners.length === 1
    && put.winners[0].data.status === 'approved' && put.winners[0].data.notes === 'theirs' && !put.refused.length && !put.landed.length]);
  const skipped = pull(Object.assign({}, BASE, { notes: 'theirs' }), GO, ['decision', 'status']);
  ok.push(['G2 ...and with the earlier stamp it is not written at all, as any pending record', !skipped.winners.length && !skipped.refused.length]);
  const moved = pull(Object.assign({}, BASE, { sentAt: T + 5 * MIN, items: { tyres: 0 } }), GO, ['decision', 'status']);
  ok.push(['G3 one sent again since is written though its stamp is the earlier, without the decision, which is refused word for word', moved.winners.length === 1
    && moved.winners[0].data.status === 'awaiting' && !('decision' in moved.winners[0].data)
    && JSON.stringify(moved.refused) === JSON.stringify([{ key, store: 'gatechecks', id: 'g1', reason: 'this check changed after you decided: look at it again, then decide' }])]);
  ok.push(['G4 ...its key kept, as any merge\'s, and nobody told of a collision', moved.merges.indexOf(key) >= 0 && !moved.conflicts.length]);
  const old = pull(Object.assign({}, BASE, { sentAt: T + 5 * MIN }), GO, ['decision', 'status'], { by: undefined });
  ok.push(['G5 a sync.js that hands in no opts.by is served as before: it could tell nobody of the refusal', !old.winners.length && !old.refused.length && !old.landed.length]);
  const none = pull(Object.assign({}, BASE, { status: 'held' }), Object.assign({}, BASE, { updatedAt: NOW - MIN }), []);
  ok.push(['G6 a check with nothing of this phone\'s on it takes a copy that has moved on whatever the stamps, and nothing is refused: not a hold it only shows either', none.winners.length === 1
    && none.winners[0].data.status === 'held' && !none.refused.length
    && !P2.gateSteps('gatechecks', Object.assign({}, BASE, { sentAt: T + 5 * MIN }), Object.assign({}, BASE, { status: 'held', decision: { by: 'u-own', reason: 'no' } }), [], BASE, 'u-sup').refused]);
  const free = P2.decidePage([rec('gatechecks', 'g1', NOW - 10 * MIN, Object.assign({}, BASE, { status: 'held' }))], { [key]: GO },
    { now: NOW, by: () => 'u-sup', touched: { [key]: ['status'] }, bases: { [key]: BASE } });
  ok.push(['G7 one this phone owes nothing on is judged by its stamp alone', !free.winners.length]);

  const S0 = Object.assign({}, BASE); delete S0.sentAt;
  ok.push(['G8 no sentAt is the same as no sentAt, and as null, and as no time at all', !P2.gateSteps('gatechecks', S0, GO, ['status'], S0, '').moved
    && !P2.gateSteps('gatechecks', Object.assign({}, S0, { sentAt: null }), GO, ['status'], S0, '').moved
    && P2.gateSteps('gatechecks', BASE, GO, ['status'], S0, '').moved && P2.gateSteps('gatechecks', S0, GO, ['status'], BASE, '').moved]);
  const card = P2.gateSteps('jobcards', { status: 'verified' }, { status: 'approved', decision: { reason: 'x' } }, ['status', 'decision'], { status: 'done' }, 'u-sup');
  ok.push(['G9 a status anywhere else is a field like any other', !card.moved && !card.refused && card.names.length === 2]);
  const filler = P2.gateSteps('gatechecks', Object.assign({}, BASE, { status: 'approved' }, mine()), Object.assign({}, BASE, { items: { ac: 1 } }), ['items', 'status'],
    Object.assign({}, BASE, { status: 'open', sentAt: undefined }), 'd-ram');
  ok.push(['G10 the sending or the release of the person at the bus is left out the same way and is no refusal; their answers stay named', filler.moved
    && !filler.refused && !filler.landed && filler.names.join() === 'items']);

  const landed = (r) => r.landed && !r.refused, refused = (r) => !r.landed && !!r.refused;
  ok.push(['G11 the same decision by the same person on the arriving copy stands, now or among its past ones', landed(steps(Object.assign({ status: 'approved' }, mine())))
    && landed(steps({ sentAt: T + 5 * MIN, status: 'held', decision: { by: 'u-own', at: T + 6 * MIN, verdict: 'hold', reason: 'no' }, pastDecisions: [mine().decision] }))]);
  ok.push(['G12 the other verdict in the same words is not it', refused(steps(Object.assign({ status: 'held' }, mine({ verdict: 'hold' }))))]);
  ok.push(['G13 nor the same verdict in other words: what this person wrote here is not on the record', refused(steps(Object.assign({ status: 'approved' }, mine({ reason: 'two trips' }))))]);
  ok.push(['G14 nor one given before the sending they looked at', refused(steps(Object.assign({ status: 'approved' }, mine({ at: T - 1 }))))]);
  ok.push(['G15 nor somebody else\'s', refused(steps(Object.assign({ status: 'approved' }, mine({ by: 'u-own' }))))]);
  const note = (server) => P2.gateSteps('gatechecks', Object.assign({}, BASE, { status: 'approved' }, server), Object.assign({}, BASE, { notes: 'spare short' }),
    ['notes', 'status'], Object.assign({}, BASE, { status: 'open' }), 'd-ram').done;
  ok.push(['G16 a step left out, with the copy holding every other thing this device changed, leaves nothing to send; a refused one, or a note the copy lacks, does',
    steps(Object.assign({ status: 'approved' }, mine())).done && !steps({ sentAt: T + 5 * MIN }).done && note({ notes: 'spare short' }) && !note({})
    && JSON.stringify(pull(Object.assign({}, BASE, { status: 'approved' }, mine()), GO, ['decision', 'status']).done) === JSON.stringify([key])]);
  const cut = Object.assign({}, BASE, { status: 'approved' }, mine({ by: 'u-own' }));
  const again = P2.gateSteps('gatechecks', cut, cut, ['decision', 'status'], BASE, 'u-sup');
  ok.push(['G17 a row that is the server\'s copy already, its base not moved yet, is neither refused nor a decision that stands', again.moved && !again.refused && !again.landed]);
  if (say) ok.forEach(([n, c]) => check(n, c));
  return ok.filter(([, c]) => !c).length;
}
if (typeof P.gateSteps === 'function') checkSteps(P, true); else check('G v2/pullapply.js says what of a gate check may be put back (gateSteps)', false);
for (const [what, from, to] of [
  ['the verdict is not compared', ' && d.verdict === verdict', ''],
  ['the words are not compared', ' && d.reason === mine.reason', ''],
  ['when it was given is not compared', ' && (d.at || 0) >= (base.sentAt || 0)', ''],
  ['who gave it is not compared', 'd.by === who && ', ''],
  ['every store\'s status is a step', "if (store !== 'gatechecks' || !copy || !local || !base) return out;", 'if (!copy || !local || !base) return out;'],
  ['a step left out is always a go or a hold', '    if (verdict && out.names.length < all.length', '    if (out.names.length < all.length'],
  ['a check with nothing named on it is still somebody\'s decision', '    if (verdict && out.names.length < all.length && ', '    if (verdict && '],
  ['the row here being the server\'s own copy is not seen', ' && !made.some(function (d) { return sameVal(d, mine); })', ''],
  ['a refused decision has nothing left to send', '    out.done = !out.refused && ', '    out.done = '],
  ['a field the copy does not hold is taken for sent', 'out.names.every(function (f) { return sameVal(local[f], copy[f]); })', 'true'],
  ['a missing sentAt is not the same as null', 'sameVal(copy.sentAt, base.sentAt)', 'copy.sentAt === base.sentAt'],
  ['a decision left out with no opts.by, so with nobody told', 'const step = owed && by ? ', 'const step = owed ? '],
  ['a check nobody owes is written against its stamp', 'const step = owed && by ? ', 'const step = by ? ']]) {
  let broken;
  try { broken = checkSteps(paFrom(SRC_PA.replace(from, to)), false) > 0; } catch (e) { broken = true; }
  check('G MUTANT must fail: ' + what, SRC_PA.split(from).length === 2 && broken);
}

/* ---- a job sent back since this device changed it (contract 4.4, `jobcards`) ----
 * How often a copy says the job was sent back says of which repair its start, finish, closing and sign-off are. The two
 * devices and the real server are in test_sent_back.js. */
function checkBack(P2, say) {
  const ok = [], key = 'jobcards|j1', T = NOW - 60 * MIN;
  const BASE = { id: 'j1', status: 'open', startAt: null, closedAt: null, labourHours: 0, remark: '', afterPhotos: [] };
  const ENTRY = { id: 'rw-1', reason: 'still leaks', closedAt: T, by: 'u-own', after: 2 };
  const BACK = Object.assign({}, BASE, { reworks: [ENTRY], reworkCount: 1, remark: 'theirs', afterPhotos: ['/p/1', '/p/2'] });
  const DONE = Object.assign({}, BASE, { status: 'done', startAt: T + MIN, closedAt: T + 9 * MIN, labourHours: 4, updatedAt: NOW - MIN });
  const NAMES = ['closedAt', 'labourHours', 'startAt', 'status'];
  const pull = (server, local, touched) => P2.decidePage([rec('jobcards', 'j1', NOW - 10 * MIN, server)], { [key]: local },
    Object.assign({ now: NOW, by: () => 'u-sup' }, owed(key, { [key]: touched }), { bases: { [key]: BASE } }, { rFields: R_OF }));
  const steps = (server, local, touched, base) => P2.gateSteps('jobcards', server, local, touched, base, 'u-sup');

  const got = pull(BACK, DONE, NAMES), w = got.winners[0] && got.winners[0].data;
  ok.push(['J1 a closing made before this device heard is not put on it, nor its start, though it is stamped later', got.winners.length === 1
    && w.status === 'open' && w.closedAt === null && w.startAt === null && w.reworks.length === 1]);
  ok.push(['J2 ...the hours are, on top of what else changed, and stay to be sent', !!w && w.labourHours === 4 && w.remark === 'theirs' && got.merges.indexOf(key) >= 0 && !got.done.length]);
  ok.push(['J3 ...nobody is told of a collision or a refusal, and the steps are given up', !got.conflicts.length && !got.refused.length
    && !!got.left[key] && NAMES.filter((f) => got.left[key].indexOf(f) >= 0).join() === 'closedAt,startAt,status']);
  ok.push(['J4 with nothing but steps changed there is nothing left to send', JSON.stringify(pull(BACK, Object.assign({}, DONE, { labourHours: 0 }), ['closedAt', 'startAt', 'status']).done) === JSON.stringify([key])]);
  const knew = Object.assign({}, BACK, { status: 'done', closedAt: T + 20 * MIN });
  ok.push(['J5 one who knew closes the repair after it: put back as anything else', !steps(BACK, knew, ['closedAt', 'status'], BACK).moved
    && steps(BACK, knew, ['closedAt', 'status'], BACK).names.length === 2]);
  const mine = Object.assign({}, BASE, { reworks: [Object.assign({}, ENTRY, { id: 'rw-2', by: 'u-sup' })], reworkCount: 1 }), SENT = ['closedAt', 'reworkCount', 'reworks', 'status'];
  ok.push(['J6 a sending back of this device\'s own stands on a copy that has none', !steps(Object.assign({}, BASE, { status: 'done', closedAt: T }), mine, SENT, BASE).moved]);
  const twice = steps(Object.assign({}, BACK, { reworks: [ENTRY, ENTRY], reworkCount: 2 }), mine, SENT, BASE);
  ok.push(['J7 ...and not on one sent back again since', twice.moved && !twice.names.length]);
  ok.push(['J8 the first app counts and writes no entry: its count says the same, and an entry with no count does', steps(Object.assign({}, BASE, { reworkCount: 1 }), DONE, NAMES, BASE).moved
    && steps(Object.assign({}, BASE, { reworks: [ENTRY] }), DONE, NAMES, BASE).moved && !steps(Object.assign({}, BASE, { reworkCount: 1 }), knew, ['status'], BASE).moved]);
  ok.push(['J9 with no snapshot of what it started from the count still decides', steps(BACK, DONE, NAMES, undefined).moved]);
  if (say) ok.forEach(([n, c]) => check(n, c));
  return ok.filter(([, c]) => !c).length;
}
checkBack(P, true);
for (const [what, from, to] of [
  ['the count is not read', "store === 'jobcards' && copy && local && timesBack(copy) > timesBack(local)", 'false'],
  ['the same count is taken for a higher one', 'timesBack(copy) > timesBack(local)', 'timesBack(copy) >= timesBack(local)'],
  ['only the entries count', 'Math.max(Number(card.reworkCount) || 0, Array.isArray(card.reworks) ? card.reworks.length : 0)', '(card.reworks || []).length'],
  ['only the count counts', 'Math.max(Number(card.reworkCount) || 0, Array.isArray(card.reworks) ? card.reworks.length : 0)', '(Number(card.reworkCount) || 0)'],
  ['a start is no step', "'startAt', 'completeAt', 'outAt', 'reworks'", "'completeAt', 'outAt', 'reworks'"],
  ['a sending back goes back on one sent back again', "'outAt', 'reworks', 'reworkCount']", "'outAt']"],
  ['the copy is written by its stamp alone', "      out.moved = true;\n      out.left = JOB_STEPS;", '      out.left = JOB_STEPS;'],
  ['the steps are not given up', "      out.left = JOB_STEPS;\n", ''],
  ['what is left to send is not asked', "      out.names = all.filter(function (f) { return JOB_STEPS.indexOf(f) < 0; });\n      out.done = !out.names.some(function (f) { return !sameVal(local[f], copy[f]); });",
    "      out.names = all.filter(function (f) { return JOB_STEPS.indexOf(f) < 0; });"],
]) {
  let broken = false;
  try { broken = checkBack(paFrom(SRC_PA.split(from).join(to)), false) > 0; } catch (e) { broken = true; }
  check('J MUTANT must fail: ' + what, SRC_PA.split(from).length === 2 && broken);
}

/* ---- the office's policy save, still to be sent (insurance-tracker-owner-answers.md 2) --------------------------
 * The one pending `_redacted` copy that is not replaced by the server's: a bus, or the garage row, that Policy.save marked
 * `_insurancePart`. Its insurance part goes back on top of the copy that arrived, saying what it was made on
 * (`_insuranceSeen`) as this device had it. The wiring, through a real push and pull, is test_v2_insurance_db.js 8. */
function checkOffice(P2, say) {
  const ok = [];
  const ins = (number, expiry, more) => Object.assign({ type: 'Insurance', number, expiry }, more || {});
  const fit = (number) => ({ type: 'Fitness', number, expiry: 9 });
  const run = (store, id, local, remote, opts) => {
    const key = store + '|' + id, idf = store === 'meta' ? { key: id } : { id };
    const l = local && Object.assign({ updatedAt: NOW - 1000 }, idf, local);
    const d2 = P2.decidePage([{ store, id, rev: 7, data: Object.assign({ updatedAt: NOW - 10 }, idf, remote) }], { [key]: l }, Object.assign({ now: NOW }, owed(key), opts || {}));
    return { d: d2, row: d2.winners[0] && d2.winners[0].data, kept: d2.merges.indexOf(key) >= 0 };
  };
  const MARKED = { _redacted: true, _insurancePart: true };
  const mine = { odometer: 1, docs: [ins('A', 5), ins('B', 6), fit('old')], _insuranceSeen: { A: 5 } };
  const theirs = { odometer: 2, docs: [ins('A', 5), fit('new')], _insuranceSeen: { A: 5, C: 1 } };
  const red = Object.assign({ _redacted: true }, theirs);
  const nums = (row) => row.docs.map((x) => x.number).join(' ');
  let x = run('buses', 'b1', Object.assign({}, mine, MARKED), red);
  ok.push(['P1 a marked bus still owed: its Insurance papers on top of the copy that arrived, the key kept', x.kept && x.d.conflicts.length === 0 && nums(x.row) === 'new A B' && x.row.odometer === 2 && x.row.updatedAt === NOW - 10]);
  ok.push(['P2 ...still marked and still _redacted, and _insuranceSeen is this device\'s', x.row._redacted === true && x.row._insurancePart === true && JSON.stringify(x.row._insuranceSeen) === '{"A":5}']);
  x = run('buses', 'b1', Object.assign({}, mine, MARKED), theirs);
  ok.push(['P3 ...and when the copy that arrived has nothing taken out, the guard is still on', nums(x.row) === 'new A B' && x.row._redacted === true && x.row._insurancePart === true]);
  x = run('buses', 'b1', mine, red);
  ok.push(['P4 a save made on a whole copy, when the one that arrived is cut: kept, and marked so that it goes', nums(x.row) === 'new A B' && x.row._insurancePart === true]);
  const bare = Object.assign({}, mine, MARKED); delete bare._insuranceSeen;
  x = run('buses', 'b1', bare, red);
  ok.push(['P5 a save that cannot say what it was made on is not given the arriving copy\'s word for it', nums(x.row) === 'new A B' && !('_insuranceSeen' in x.row)]);
  x = run('meta', 'garage', Object.assign({ policyInsurer: { A: 'i1', B: 'i2', D: 'i1' }, _insuranceSeen: { A: 'i1', D: 'i1' } }, MARKED), { _redacted: true, policyInsurer: { A: 'i9', C: 'i3', D: 'i1' }, _insuranceSeen: { A: 'i9', C: 'i3', D: 'i1' }, name: 'new' });
  ok.push(['P6 the garage row: the link made here, and everything else of the copy that arrived', x.kept && x.row.name === 'new' && JSON.stringify(x.row.policyInsurer) === '{"A":"i9","C":"i3","D":"i1","B":"i2"}' && JSON.stringify(x.row._insuranceSeen) === '{"A":"i1","D":"i1"}']);
  // Everything else as before: the server's copy, whole.
  const whole = (y, what) => ok.push(['P7 the server\'s copy whole, as before: ' + what, !!y.row && nums(y.row) === 'A new' && !('_insurancePart' in y.row) && JSON.stringify(y.row._insuranceSeen) === '{"A":5,"C":1}']);
  whole(run('buses', 'b1', Object.assign({}, mine, MARKED), red, { inOutbox: () => false }), 'the save has been sent');
  whole(run('buses', 'b1', Object.assign({}, mine, MARKED), red, { refused: () => true }), 'the server turned it down');
  whole(run('buses', 'b1', Object.assign({}, mine, { _redacted: true }), red), 'a _redacted copy nobody marked');
  whole(run('drivers', 'd1', Object.assign({}, mine, MARKED), red), 'the mark on another store');
  whole(run('meta', 'seeded', Object.assign({}, mine, MARKED), red), 'the mark on another row of meta');
  x = run('buses', 'b1', Object.assign({}, mine, MARKED, { updatedAt: NOW - 5 }), red);
  ok.push(['P8 a copy older than the save changes nothing', x.d.winners.length === 0 && x.d.merges.length === 0]);
  if (say) ok.forEach(([n, c]) => check(n, c));
  return ok.filter(([, c]) => !c).map(([n]) => n.slice(0, 2));
}
checkOffice(P, true);
for (const [what, from, to, red] of [
  ['the server\'s copy over the pending save', 'if (owed && !turnedDown(key) && insuranceSave(r.store, r.id, local)) {', 'if (false) {', 'P1'],
  ['_insuranceSeen from the copy that arrived', 'if (seen === undefined) delete data._insuranceSeen; else data._insuranceSeen = seen;', '', 'P2'],
  ['the guard taken off', 'if (local._redacted) data._redacted = true;', '', 'P3'],
  ['a cut copy left unmarked, so never sent', 'if (data._redacted) data._insurancePart = true;', '', 'P4'],
  ['a link nobody changed here put over the server\'s', 'if (!seen || mine[k] !== seen[k]) data.policyInsurer[k]', 'data.policyInsurer[k]', 'P6'],
  ['a save kept after it was sent', 'if (owed && !turnedDown(key) && insuranceSave', 'if (!turnedDown(key) && insuranceSave', 'P7'],
  ['a save kept after it was refused', 'if (owed && !turnedDown(key) && insuranceSave', 'if (owed && insuranceSave', 'P7'],
  ['a _redacted copy nobody marked kept', 'return row._redacted === true ? row._insurancePart === true : !!row._insuranceSeen;', 'return !!row._insuranceSeen;', 'P7'],
  ['the mark meaning something everywhere', "if (!row || (store !== 'buses' && !(store === 'meta' && id === 'garage'))) return false;", 'if (!row) return false;', 'P7'],
]) {
  const n = SRC_PA.split(from).length - 1;
  const said = n === 1 ? checkOffice(paFrom(SRC_PA.replace(from, () => to)), false) : [];
  check('P MUTANT must fail: ' + what, n === 1 && said.indexOf(red) >= 0);
}

/* ---- a bus's papers, still to be sent, from a login that may write the whole bus ---------------------------------
 * `docs` is one field and many papers. DB.touchedMany names it when one of them changed here, and says which beside it
 * (`_papers`): those go back, by the server's own rule for two copies of one paper, and every other paper is the
 * arriving one. Put back whole, this device's old copy of the others went over somebody's newer one, and then home. The
 * wiring -- what DB names, a real pull and push, the stale re-apply -- is test_v2_insurance_db.js 9. */
function checkPapers(P2, say) {
  const ok = [], say1 = (n, c) => ok.push([n, c]);
  const pap = (type, number, expiry, more) => Object.assign({ type, number, expiry }, more || {});
  const INS = (n, e, m) => pap('Insurance', n, e, m), FIT = (n, e, m) => pap('Fitness', n, e, m), PER = (n, e, m) => pap('Permit', n, e, m);
  const gone = (p, ver) => Object.assign({}, p, { ver, removedAt: 1, removedBy: 'u-x' });
  const run = (mine, theirs, changed, o) => {
    o = o || {};
    const store = o.store || 'buses', key = store + '|b1';
    const local = Object.assign({ id: 'b1', updatedAt: NOW - 1000, odometer: 1, docs: mine }, o.local || {});
    const r = { store, id: 'b1', rev: 7, data: Object.assign({ id: 'b1', updatedAt: NOW - 10, odometer: 2, docs: theirs }, o.remote || {}) };
    const was = JSON.stringify([r, local]);
    const names = ['docs'].concat(o.fields || []), base = Object.assign({ docs: [] }, o.base, changed ? { _papers: changed } : {});
    const d2 = P2.decidePage([r], { [key]: local }, Object.assign({ now: NOW, rFields: { buses: ['company'] } },
      owed(key, o.unnamed ? {} : { [key]: names }), o.unnamed ? {} : { bases: { [key]: base } }, o.opts || {}));
    return { d: d2, row: d2.winners[0].data, same: d2.winners[0] === r, kept: d2.merges.indexOf(key) >= 0, clean: JSON.stringify([r, local]) === was };
  };
  const list = (row) => JSON.stringify(row.docs);

  let x = run([INS('A', 5), FIT('F', 1), INS('B', 9)], [INS('A', 5), FIT('F', 2), PER('P', 3)], [['Insurance', 'B']]);
  say1('U1 a paper added here is put back, and every other paper is the arriving one, in its order', list(x.row) === JSON.stringify([INS('A', 5), FIT('F', 2), PER('P', 3), INS('B', 9)]) && x.row.odometer === 2);
  say1('U2 ...the key is kept, nothing is called a collision, and the row keeps the copy\'s stamp', x.kept && !x.d.conflicts.length && x.row.updatedAt === NOW - 10);
  say1('U3 ...and neither the pulled record nor the local one was changed', x.clean);
  x = run([FIT('F', 1)], [FIT('F', 2), PER('P', 3)], []);
  say1('U4 nothing of ours among the papers: the arriving list as it stands, its own stamp', list(x.row) === JSON.stringify([FIT('F', 2), PER('P', 3)]) && x.row.updatedAt === NOW - 10 && x.kept);
  x = run([FIT('F', 7), PER('P', 3)], [FIT('F', 2), PER('P', 4)], [['Fitness', 'F']]);
  say1('U5 a paper changed here, in the arriving one\'s place; one only old here is not', list(x.row) === JSON.stringify([FIT('F', 7), PER('P', 4)]));
  x = run([gone(FIT('F', 1), 1), PER('P', 6)], [FIT('F', 2), gone(PER('P', 3), 1)], [['Fitness', 'F'], ['Permit', 'P']]);
  say1('U6 two copies of one paper, one marked removed: the higher counter, whichever side it is on', list(x.row) === JSON.stringify([gone(FIT('F', 1), 1), gone(PER('P', 3), 1)]));
  x = run([FIT('F', 7)], [FIT('F', 2, { ver: 4 })], [['Fitness', 'F']]);
  say1('U7 ...neither removed: ours, keeping the higher counter, as the server does', list(x.row) === JSON.stringify([FIT('F', 7, { ver: 4 })]));
  x = run([FIT('F', 7), gone(PER('P', 6), 3), INS('B', 9)], [FIT('F', 2), PER('P', 3, { ver: 2 })], []);
  say1('U8 none of the papers named: what the copy lacks is kept, a later counter holds, and for the rest the arriving paper stands', list(x.row) === JSON.stringify([FIT('F', 2), gone(PER('P', 6), 3), INS('B', 9)]));
  x = run([pap('Permit', '', 1), pap('Permit', '', 5)], [pap('Permit', '', 1), pap('Permit', '', 2)], [['Permit', '']]);
  say1('U9 two papers under one type and number: as the server, ours for both, once', list(x.row) === JSON.stringify([pap('Permit', '', 1), pap('Permit', '', 5)]));
  x = run([{ type: 'Permit', expiry: 4 }], [{ type: 'Permit', number: null, expiry: 1 }], [['Permit', undefined]]);
  say1('U10 no number and a null number are one paper, as they are to the server', x.row.docs.length === 1 && x.row.docs[0].expiry === 4);
  x = run([INS('B', 9), null, 'x'], undefined, [['Insurance', 'B']], {});
  say1('U11 a copy that arrives with no list at all, and a list here with junk in it', list(x.row) === JSON.stringify([INS('B', 9)]));
  x = run([INS('B', 9)], [INS('A', 5)], [['Insurance', 'B']], { fields: ['company'], local: { company: 'mine' }, remote: { company: 'theirs' } });
  say1('U12 a field and a paper changed together: both back on top, and only the field is a collision', x.row.company === 'mine' && list(x.row) === JSON.stringify([INS('A', 5), INS('B', 9)]) && x.d.conflicts.length === 1 && JSON.stringify(cf(x.d, 0).fields) === '["company"]');
  x = run([FIT('F', 7), PER('P', 3)], [FIT('F', 2), PER('P', 4)], null);
  say1('U15 which of them changed cannot be told (a list held as a hash): this device\'s whole list, as any field', list(x.row) === JSON.stringify([FIT('F', 7), PER('P', 3)]));
  const asBefore = (o, what) => { const y = run([INS('B', 9)], [INS('A', 5)], [['Insurance', 'B']], o); say1('U13 the server\'s copy whole, as before: ' + what, list(y.row) === JSON.stringify([INS('A', 5)])); };
  asBefore({ opts: { inOutbox: () => false } }, 'the bus is not waiting');
  asBefore({ store: 'routes', unnamed: true }, 'another store with a list called docs');
  asBefore({ remote: { _deleted: true } }, 'the bus was deleted');
  asBefore({ local: { _deleted: true } }, 'the bus was deleted here');
  asBefore({ local: { _redacted: true } }, 'a copy with fields missing');
  asBefore({ local: { _insuranceSeen: {} }, opts: { refused: () => true } }, 'the office\'s save, which the server turned down');
  /* A crew member's papers: a map by kind, one of each. */
  const same = require('util').isDeepStrictEqual;
  const crew = (mine, theirs, changed) => { const y = run(mine, theirs, changed, { store: 'drivers' }); return y.clean ? y.row.docs : 'one of the two copies was changed'; };
  const L = (e) => ({ number: 'L', expiry: e });
  say1('U16 of a driver\'s papers the one changed here and one the copy lacks go back, and the others are the arriving ones',
    same(crew({ license: L(5), police: { expiry: 1 }, aadhaar: { number: '1' } }, { license: L(1), police: { expiry: 2 }, medical: { expiry: 3 } }, [['license', null], ['aadhaar', null]]),
      { license: L(5), police: { expiry: 2 }, medical: { expiry: 3 }, aadhaar: { number: '1' } }));
  say1('U17 none of them changed here: the arriving ones', same(crew({ license: L(1), police: { expiry: 1 } }, { license: L(1), police: { expiry: 2 } }, []), { license: L(1), police: { expiry: 2 } }));
  say1('U18 the first paper of a driver who had none, on a copy that has none', same(crew({ license: L(5) }, undefined, [['license', null]]), { license: L(5) }));
  say1('U19 which of them changed cannot be told: this device\'s own, as any field', same(crew({ license: L(1), police: { expiry: 1 } }, { license: L(1), police: { expiry: 2 } }, null), { license: L(1), police: { expiry: 1 } }));
  if (say) ok.forEach(([n, c]) => check(n, c));
  return ok.filter(([, c]) => !c).map(([n]) => n.split(' ')[0]);
}
checkPapers(P, true);
for (const [what, from, to, red] of [
  ['the arriving papers over the pending ones', 'if (kept) data.docs = kept;', '', 'U1'],
  ['the row made newer than the copy here', 'if (kept) data.docs = kept;', 'if (kept) { data.docs = kept; data.updatedAt++; }', 'U2'],
  ['the whole list put back, as any other field', "const changed = f === 'docs' && base ? base._papers : null;", 'const changed = null;', 'U5'],
  ['every paper of a driver put back, as any other field', "if (store === 'drivers' && Array.isArray(changed)) data.docs = crewPapers(copy.docs, local.docs, changed);\n    else if (Array.isArray(changed)", "if (store === 'buses' && Array.isArray(changed)", 'U16'],
  ['a driver\'s paper the copy lacks left out', "if (known.has(kind) || !out[kind]) out[kind]", "if (known.has(kind) && out[kind]) out[kind]", 'U18'],
  ['which of them changed, guessed at as none', 'if (Array.isArray(changed) ||', "if (f === 'docs' ||", 'U15'],
  ['every paper here taken for a change', 'const put = known.has(k) ? ours', 'const put = true ? ours', 'U1'],
  ['the counter not read', 'const win = a > b && (theirs.removedAt || ours.removedAt) ? theirs : ours;', 'const win = ours;', 'U6'],
  ['the higher counter always wins', 'const win = a > b && (theirs.removedAt || ours.removedAt) ? theirs : ours;', 'const win = a > b ? theirs : ours;', 'U7'],
  ['the counter lost', 'return paperVer(win) === Math.max(a, b) ? win : Object.assign({}, win, { ver: Math.max(a, b) });', 'return win;', 'U7'],
  ['a paper listed twice put back twice', 'if (answered.has(k)) return;', '', 'U9'],
  ['the office\'s save put back after a refusal', ' || local._insuranceSeen) return null;', ') return null;', 'U13'],
  ['a deleted bus given papers', 'arrived._deleted || local._deleted || ', '', 'U13'],
]) {
  const n = SRC_PA.split(from).length - 1;
  const said = n === 1 ? checkPapers(paFrom(SRC_PA.replace(from, () => to)), false) : [];
  check('U MUTANT must fail: ' + what, n === 1 && said.indexOf(red) >= 0);
}
// The rule is the server's, written twice. If it moves there, it must move here (unionPaper).
check('U14 sync_server.py\'s _union_papers still decides two copies of one paper this way',
  require('fs').readFileSync(require('path').join(__dirname, 'sync_server.py'), 'utf8')
    .indexOf('win = old if (vo != vn and (_paper_removed(old) or _paper_removed(el)) and vo > vn) else el') >= 0);

console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
