/* Tests for slice OC4 of old-claims-in-app: the sheet `oldClaims` (next/sheets/oldclaims.js), its Garage setup row (next/sheets/setup.js)
 * and the capability `importOldClaims` (v2/caps.js).
 * Run: node test_next_oldclaims.js   (drives a real Chrome over next_cdp.js on a page it builds itself: no server, no port.
 *      OLDCLAIMS_NO_MUTANTS=1 skips the mutant pass at the foot.)
 * Spec: docs/v2/plan/old-claims-in-app-ui.md 2.1, 2.2, 3, 4, 5.1, 6, 7; contract 2.1, 2.2, 7.1; cut: old-claims-in-app-frontend-slices.md 0.1, 2.4, 5.
 *
 * WHAT IT HOLDS (the names are the ones in the output)
 *   nothing written   no DB write and no Sync.importOldClaims call through choose, each of the five refusals, and found
 *   refusals          5 MB, 2,000 claims, empty, unreadable and "not the tracker's" each draw their sh-err line
 *   found             an eight-record made-up file gives 4 / 1 / 3 / 1 and the right reason for each; a count's list is not in the DOM
 *                     until its details opens; a count of 0 is aria-disabled with no chevron; 250 rows draw 200 and "50 more not shown"
 *   the press         disabled with ocNothing at n = 0 (which wins) and ocNoNet offline; no confirm before it; on pointerdown the label
 *                     changes before any call; the bar is scaleX with no transition
 *   bringing          45 claims are 3 calls of 20, 20, 5; offline after the first batch fails the second and sends no third, Done shows 25
 *                     did-not-go with ocWhyNoNet; Done's counts are the SERVER's; Run it again sends only the ids that did not go
 *   who               the supervisor opening the sheet by name gets the lock and no footer, and no Garage setup row; the owner gets the
 *                     row (ocRowSub, then ocRowSubDone with the count) and it opens the sheet; Caps.PERMS.importOldClaims is ['owner']
 *   words             every row of spec 5.1 (ocFile is ocFileName here: cut 0.1.4), English and Hindi, whole text
 *
 * EVERY CHECK WAS SHOWN RED. MUTANTS at the foot breaks one line of one source (in memory; the files on disk are never touched), names the
 * check that must go red, and the run asserts that it does. A mutant whose `from` text is gone from the source is itself a failure.
 *
 * THE FILE FORMAT IS ASSUMED, as the contract's 9e and the UI's 8.3 say: JSON, a list of records (or { claims: [...] }), with the field
 * names of ClaimRules' TRACKER table. Every record below is made up: no real claim, Drive id, phone, name or registration. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

if (process.platform === 'win32') { require('./v2_proc_guard.js').watchAfterMe = () => {}; }
const { launch } = require('./next_cdp.js');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const read = (p) => fs.readFileSync(p, 'utf8');

const SOURCES = ['next/words.js', 'next/icons.js', 'next/kit.js', 'next/app.js', 'v2/fmt.js', 'v2/caps.js', 'v2/seats.js', 'v2/claimrules.js', 'v2/insure.js',
  'next/insurewords.js', 'next/sheets/importxl.js', 'next/sheets/oldclaims.js', 'next/sheets/setup.js'];
const STYLES = ['tokens.css', 'kit.css', 'frame.css', 'sheets/sheets.css', 'sheets/importxl.css', 'sheets/insurance.css', 'screens/owner.css'];
const OC = 'next/sheets/oldclaims.js', SU = 'next/sheets/setup.js';

function sourcesWith(mutant) {
  return SOURCES.map((f) => {
    let s = read(path.join(ROOT, f)).replace(/\r\n/g, '\n');
    if (mutant && mutant.file === f) {
      if (s.indexOf(mutant.from) < 0) throw new Error('mutant "' + mutant.name + '": its `from` text is not in ' + f + ' any more');
      s = s.replace(mutant.from, () => mutant.to);
    }
    return s;
  });
}

/* the words of spec 5.1, read from the document itself: id -> [English, Hindi]. The import's "File" row is ocFileName (cut 0.1.4). */
function specWords() {
  const doc = read(path.join(ROOT, 'docs/v2/plan/old-claims-in-app-ui.md'));
  const a = doc.indexOf('### 5.1 '), b = doc.indexOf('### 5.2 ');
  const out = {};
  doc.slice(a, b).split('\n').forEach((line) => {
    const m = /^\| `([A-Za-z0-9_]+)` \| (.*) \| (.*) \|$/.exec(line);
    if (m) out[m[1] === 'ocFile' ? 'ocFileName' : m[1]] = [m[2], m[3]];
  });
  return out;
}

/* ===================================================================================================== the page */

const PAGE = function () {
  var X = { stores: {}, writes: [], calls: [], stub: null, online: true, synced: true, kicks: 0, hold: null };
  window.X = X;
  window.S = { user: null, route: null, cache: {} };
  /* claims.js registers this word and is not loaded here; the same text, so loading both is a no-op */
  W.register({ csRowT: { en: '{reg} · accident {date}', hi: '{reg} · दुर्घटना {date}' } });
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: function () { return X.online; } });
  window.Boot = { replica: function () { return { complete: X.synced }; } };
  function keyOf(store, o) { return store === 'meta' ? (o.key || o.id) : o.id; }
  function write(kind, s, o) { X.writes.push(kind + ':' + s); return Promise.resolve(o); }
  window.DB = {
    all: function (s) { return Promise.resolve((X.stores[s] || []).filter(function (r) { return !r._deleted; })); },
    _rawAll: function (s) { return Promise.resolve((X.stores[s] || []).slice()); },
    get: function (s, id) { var l = X.stores[s] || [], i; for (i = 0; i < l.length; i++) if (keyOf(s, l[i]) === id) return Promise.resolve(JSON.parse(JSON.stringify(l[i]))); return Promise.resolve(null); },
    put: function (s, o) { return write('put', s, o); },
    putMany: function (s, o) { return write('putMany', s, o); },
    bulkPut: function (s, o) { return write('bulkPut', s, o); },
    gen: function () { return 1; }
  };
  window.Cache = {
    load: function (names) { names.forEach(function (n) { S.cache[n] = (X.stores[n] || []).slice(); }); return Promise.resolve(); },
    unread: function () { return []; }
  };
  window.Sync = {
    info: function () { return { status: 'online', lastSyncAt: Date.now() }; }, now: function () { return Date.now(); }, kick: function () { X.kicks++; },
    pendingIds: function () { return []; }, refused: function () { return []; },
    importOldClaims: function (items) {
      X.calls.push(items.map(function (i) { return i.trackerId; }));
      var n = X.calls.length;
      var go = function () { return X.stub ? X.stub(items, n) : H.allAdded(items); };
      if (X.hold) return new Promise(function (res) { X.hold.push(function () { res(go()); }); });
      return Promise.resolve(go());
    }
  };
  var USERS = { owner: { id: 'u-own', name: 'Test Owner', role: 'owner' }, supervisor: { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' },
    office: { id: 'u-off', name: 'Test Office', role: 'office' } };
  App.defineSheet('claim', function () { return null; });

  /* the made-up tracker records. Dates are in 2025, so they are always before today. */
  function rec(id, o) {
    var r = { id: id, stage: 'docs', intimatedOn: '2025-03-10', accidentDate: '2025-03-01', vehicle: 'Test van ' + id, insurer: 'Test Insurer Alpha' };
    for (var k in (o || {})) r[k] = o[k];
    return r;
  }
  function eight() {
    return [
      rec('t-new-1', { stage: 'survey', vehicle: 'ZZ 01 TS 0001', claimNo: 'CN-100', fileLink: 'https://drive.google.com/file/d/AAAAAAAAAA1_test/view', folderLink: 'https://drive.google.com/drive/folders/BBBBBBBBBB1_test', accidentDate: '2025-03-01' }),
      rec('t-new-2', { intimatedOn: '', registeredOn: '2025-04-02', accidentDate: '2025-02-20', fileLink: 'https://drive.google.com/file/d/CCCCCCCCCC2_test', insurer: '' }),
      rec('t-old-here', { accidentDate: '2025-01-05' }),
      rec('t-settled', { stage: 'settled', accidentDate: '2025-01-04' }),
      rec('t-notold', { intimatedOn: '', accidentDate: '2025-01-03' }),
      rec('t-same', { stage: 'approved', claimNo: ' ab-123 ', accidentDate: '2025-01-02', vehicle: 'ZZ 01 TS 0001' }),
      'this is not a claim',
      rec('t-nolink', { stage: 'payment', vehicle: '', accidentDate: '', fileLink: 'https://example.com/file/abc', folderLink: '' })
    ];
  }
  function many(n, o) { var a = [], i; for (i = 0; i < n; i++) a.push(rec('m' + i, o)); return a; }
  function fixture() {
    return {
      buses: [{ id: 'b1', regNo: 'ZZ01 TS 0001', model: 'Test Model', docs: [] }],
      claims: [
        { id: 'cl-old-t-old-here', incidentId: 'old-t-old-here', _deleted: true, toldHow: 'before' },
        { id: 'cl-x1', incidentId: 'inc-x1', busId: 'b1', claimNo: 'AB-123', accidentAt: new Date(2025, 0, 15, 10, 0).getTime(), toldHow: 'phone' }
      ],
      meta: [{ key: 'garage', id: 'garage', biz: 'Test Garage', name: 'Test Garage', radiusM: 200, lateCutoff: '09:30', labourRate: 100 }],
      claimnotes: []
    };
  }
  var H = window.H = {
    eight: eight, many: many, rec: rec,
    sleep: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
    until: function (fn, ms) {
      var t0 = Date.now();
      return new Promise(function (res, rej) { (function poll() { var v; try { v = fn(); } catch (e) { v = false; } if (v) res(v); else if (Date.now() - t0 > (ms || 3000)) rej(new Error('timed out waiting: ' + fn)); else setTimeout(poll, 20); })(); });
    },
    allAdded: function (items) { return { ok: true, status: 200, at: 1, added: items.length, already: 0, refused: 0, results: items.map(function (i) { return { trackerId: i.trackerId, claimId: 'cl-old-' + i.trackerId, outcome: 'added' }; }) }; },
    reset: function (role, mutate) {
      Array.prototype.slice.call(document.querySelectorAll('.k-sheet, .k-scrim, .k-dialog, .k-toast')).forEach(function (n) { n.parentNode && n.parentNode.removeChild(n); });
      while (Kit.sheet.top()) { Kit.sheet.close(); }
      document.body.innerHTML = ''; document.body.className = '';
      W.setLang('en');
      var f = fixture();
      if (mutate) mutate(f);
      X.stores = f; X.writes = []; X.calls = []; X.stub = null; X.online = true; X.synced = true; X.kicks = 0; X.hold = null;
      S.user = USERS[role || 'owner']; S.route = null; S.cache = {};
      Object.keys(f).forEach(function (n) { S.cache[n] = (f[n] || []).slice(); });
    },
    top: function () { return Kit.sheet.top(); },
    topEl: function () { var t = Kit.sheet.top(); return t ? t.el : null; },
    q: function (sel, el) { return (el || H.topEl() || document).querySelector(sel); },
    qa: function (sel, el) { return Array.prototype.slice.call((el || H.topEl() || document).querySelectorAll(sel)); },
    text: function (sel, el) { var n = H.q(sel, el); return n ? n.textContent : null; },
    open: function (name, args) { return Promise.resolve(App.sheet(name, args || {})).then(function (hh) { return H.sleep(150).then(function () { return hh; }); }); },
    /* choose a file: its text, as the owner's browser would hand it over; resolves when found or a refusal is drawn */
    pick: function (text, name) {
      var inp = H.q('.ix-pick input[type="file"]'), dt = new DataTransfer();
      dt.items.add(new File([text], name || 'test-claims.json', { type: 'application/json' }));
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return H.until(function () { return H.q('.oc-counts') || H.q('.sh-err'); }).then(function () { return H.sleep(30); });
    },
    foundCounts: function () {
      var o = {};
      H.qa('.oc-counts > details').forEach(function (d) { o[d.getAttribute('data-oc')] = { n: Number(H.text('.k-row-r', d).replace(/,/g, '')), disabled: d.querySelector('summary').getAttribute('aria-disabled') === 'true', chev: !!d.querySelector('.k-chev') }; });
      return o;
    },
    open1: function (key) { var d = H.q('details[data-oc="' + key + '"]'); d.open = true; return H.sleep(60); },
    rows: function (key) { return H.qa('details[data-oc="' + key + '"] .oc-list .k-row').map(function (r) { return { title: H.text('.k-row-title', r), sub: H.qa('.k-row-sub span', r).map(function (s) { return s.textContent; }) }; }); },
    primary: function () { return H.q('.k-sheet-act .k-btn-primary'); },
    hint: function () { var n = H.q('.k-sheet-act .k-hint'); return n ? n.textContent.replace(/\u00a0/g, '').trim() : null; },
    bring: function () { H.primary().click(); return H.until(function () { return H.q('.oc-arrive'); }, 5000).then(function () { return H.sleep(30); }); },
    offline: function () { X.online = false; window.dispatchEvent(new Event('offline')); return H.sleep(80); },
    online: function () { X.online = true; window.dispatchEvent(new Event('online')); return H.sleep(80); }
  };
  return true;
};

const CHECKS = [];
function check(name, fn) { CHECKS.push({ name, fn }); }

async function runSuite(browser, mutant, only) {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent('<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body></body></html>');
  for (const css of STYLES) await page.addStyleTag({ content: read(path.join(NEXT, css)) });
  for (const s of sourcesWith(mutant)) await page.addScriptTag({ content: s });
  await page.evaluate('(' + PAGE.toString() + ')()');
  const out = [];
  for (const c of CHECKS) {
    if (only && c.name !== only) continue;
    try { await c.fn(page); out.push({ name: c.name, ok: true }); }
    catch (e) { out.push({ name: c.name, ok: false, msg: String(e && e.message).split('\n').slice(0, 6).join('\n        ') }); }
  }
  if (errors.length && !mutant) out.push({ name: 'no uncaught error in the page', ok: false, msg: errors.slice(0, 3).join(' | ') });
  return out;
}

/* ===================================================================================================== choose, refusals, found */

const N_REFUSE = 'refusals: the five each draw their line, back to choose, and nothing is written or sent';
check(N_REFUSE, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    var out = { title: H.text('.k-sheet-title'), footerAtChoose: H.qa('.k-sheet-act .k-btn').length, whatRows: H.qa('.k-group .k-row .sh-wrap').map(function (n) { return n.textContent; }),
      accept: H.q('.ix-pick input').getAttribute('accept'), pickLabel: H.text('.ix-pick span'), dirtyAtChoose: H.top().dirty() };
    var files = {
      big: 'x'.repeat(5 * 1024 * 1024 + 1),
      many: JSON.stringify(H.many(2001)),
      empty: '[]',
      bad: 'this is { not json',
      notClaims: JSON.stringify({ hello: 'world' })
    };
    out.lines = {};
    for (var k in files) {
      await H.pick(files[k]);
      out.lines[k] = { err: H.text('.sh-err'), alert: H.q('.sh-err').getAttribute('role'), pick: !!H.q('.ix-pick input'), footer: H.qa('.k-sheet-act .k-btn').length };
    }
    out.writes = X.writes.slice(); out.calls = X.calls.slice();
    return out;
  });
  assert.strictEqual(r.title, 'Bring in old claims');
  assert.deepStrictEqual(r.whatRows, ["Brings the open claims in the tracker's claims file into Saathi.", 'Settled, closed and rejected claims stay in the tracker.',
    'A claim already in Saathi is never changed. Running it twice is safe.', 'Supervisors will see these claims and their Drive links.']);
  assert.strictEqual(r.accept, '.json,application/json');
  assert.strictEqual(r.pickLabel, 'Choose the claims file');
  assert.strictEqual(r.footerAtChoose, 0, 'no footer at choose');
  assert.strictEqual(r.dirtyAtChoose, false, 'closing at choose asks nothing');
  assert.strictEqual(r.lines.big.err, 'This file is too big. The most is 5 MB.');
  assert.ok(/^This file has 2,001 claims\. The most at once is 2,000\.$|^This file has 2001 claims\. The most at once is 2,000\.$/.test(r.lines.many.err), r.lines.many.err);
  assert.strictEqual(r.lines.empty.err, 'This file has no claims in it.');
  assert.strictEqual(r.lines.bad.err, 'Could not read this file. Get the claims file from the tracker again and choose it.');
  assert.strictEqual(r.lines.notClaims.err, 'This is not a claims file from the insurance tracker.');
  Object.keys(r.lines).forEach((k) => { assert.strictEqual(r.lines[k].alert, 'alert', k); assert.ok(r.lines[k].pick, k + ': the file button is back'); assert.strictEqual(r.lines[k].footer, 0, k); });
  assert.deepStrictEqual(r.writes, [], 'nothing written'); assert.deepStrictEqual(r.calls, [], 'nothing sent');
});

const N_FOUND = 'found: an eight-record file counts 4 / 1 / 3 / 1 with the right reason each, and nothing is written or sent';
check(N_FOUND, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.eight()), 'tracker-test.json');
    var out = { counts: H.foundCounts(), listsAtFound: H.qa('.oc-list').length, fileRow: H.text('.k-group .k-row .sh-wrap'), inFile: H.qa('.k-group')[0].textContent,
      dirty: H.top().dirty(), noSynced: !H.q('.sh-fact'), writesAtFound: X.writes.slice(), callsAtFound: X.calls.slice(), err: H.q('#oc-err').hidden };
    /* the same through the module's own functions: the items and their reasons */
    var recs = H.eight();
    var plan = NextOldClaims.count(recs, X.stores.claims, X.stores.buses);
    out.plan = { inFile: plan.inFile, toBring: plan.toBring.length, already: plan.already.length, leftOut: plan.leftOut.length, linksOff: plan.linksOff.length };
    out.leftWhy = plan.leftOut.map(function (i) { return [i.trackerId, i.why, i.whyVals && i.whyVals.stage]; });
    out.linkWhy = plan.linksOff.map(function (i) { return [i.trackerId, i.why]; });
    out.stageWord = InsureWords.trackerStage('settled');
    for (var k in out.counts) { if (out.counts[k].n > 0) await H.open1(k); }
    out.listsAfter = H.qa('.oc-list').length;
    out.toBring = H.rows('toBring'); out.already = H.rows('already'); out.leftOut = H.rows('leftOut'); out.linksOff = H.rows('linksOff');
    out.focus = document.activeElement && document.activeElement.tagName;
    out.writesEnd = X.writes.slice(); out.callsEnd = X.calls.slice();
    return out;
  });
  assert.deepStrictEqual([r.counts.toBring.n, r.counts.already.n, r.counts.leftOut.n, r.counts.linksOff.n], [4, 1, 3, 1]);
  assert.deepStrictEqual(r.plan, { inFile: 8, toBring: 4, already: 1, leftOut: 3, linksOff: 1 });
  assert.strictEqual(r.fileRow, 'tracker-test.json');
  assert.ok(/Claims in the file\s*8/.test(r.inFile), r.inFile);
  assert.strictEqual(r.listsAtFound, 0, 'no list is in the DOM at found');
  assert.strictEqual(r.dirty, true, 'closing with a file read asks');
  assert.ok(r.noSynced, 'a synced device has no ocNotSynced line');
  assert.strictEqual(r.err, true);
  assert.deepStrictEqual(r.leftWhy.map((x) => x[0]).sort(), ['', 't-same', 't-settled']);
  const why = {}; r.leftWhy.forEach((x) => { why[x[0] || 'none'] = x[1]; });
  assert.deepStrictEqual(why, { 't-settled': 'ocWhyNotOpen', 't-same': 'ocWhySameNo', none: 'ocWhyNotRecord' });
  assert.strictEqual(r.leftWhy.filter((x) => x[0] === 't-settled')[0][2], r.stageWord, 'the stage in the tracker\'s words');
  assert.deepStrictEqual(r.linkWhy, [['t-nolink', 'ocLinkFileOff']]);
  assert.strictEqual(r.listsAfter, 4, 'a list is built for each count that was opened');
  /* to bring: newest accident day first (1 Mar, 20 Feb), the one with no day last */
  assert.deepStrictEqual(r.toBring.map((x) => x.title), ['ZZ01 TS 0001 · accident 1 Mar 2025', 'Test van t-new-2 · accident 20 Feb 2025', 'Test van t-notold · accident 3 Jan 2025', 'Vehicle not stated · accident day not known']);
  assert.deepStrictEqual(r.toBring.map((x) => x.sub[0]), ['No. CN-100 · Test Insurer Alpha', 'No claim number', 'No claim number · Test Insurer Alpha', 'No claim number · Test Insurer Alpha']);
  assert.strictEqual(r.already.length, 1); assert.strictEqual(r.already[0].title, 'Test van t-old-here · accident 5 Jan 2025');
  const subs = r.leftOut.map((x) => x.sub[0]);
  assert.ok(subs.indexOf('Not open: settled.') >= 0, subs.join(' | '));
  assert.ok(subs.every((x) => x !== 'No date for when the insurer was told.'), 'a record with no told day is not left out (it comes in)');
  assert.ok(subs.some((s) => /^Claim number ab-123 is already on the claim for ZZ01 TS 0001, accident 15 Jan 2025\.$/.test(s)), subs.join(' | '));
  assert.ok(subs.indexOf('Not a claim record.') >= 0);
  assert.ok(r.leftOut.some((x) => x.title === 'Record 7 in the file'), 'a record that is not one is named by its place: ' + r.leftOut.map((x) => x.title).join(' | '));
  assert.deepStrictEqual(r.linksOff.map((x) => x.sub[0]), ['The claim file link is not a Google Drive link. The claim comes in without it.']);
  assert.deepStrictEqual(r.writesAtFound, []); assert.deepStrictEqual(r.callsAtFound, []);
  assert.deepStrictEqual(r.writesEnd, []); assert.deepStrictEqual(r.callsEnd, []);
});

const N_LAZY = 'found: a count of 0 cannot open (aria-disabled, no chevron, click prevented), and 250 rows draw 200 then "50 more not shown"';
check(N_LAZY, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(250, { stage: 'closed' })));
    var out = { counts: H.foundCounts() };
    var zero = H.q('details[data-oc="toBring"] summary'), ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    zero.dispatchEvent(ev);
    out.prevented = ev.defaultPrevented; await H.sleep(60);
    out.zeroOpen = H.q('details[data-oc="toBring"]').open;
    var live = H.q('details[data-oc="leftOut"] summary'), ev2 = new MouseEvent('click', { bubbles: true, cancelable: true });
    out.liveBefore = H.qa('.oc-list').length;
    live.dispatchEvent(ev2); out.livePrevented = ev2.defaultPrevented;
    await H.sleep(80);
    out.rows = H.qa('details[data-oc="leftOut"] .oc-list .k-row').length;
    out.cut = H.text('.oc-cut'); out.lists = H.qa('.oc-list').length;
    out.rowH = H.qa('details[data-oc="leftOut"] .oc-list .k-row')[0].getBoundingClientRect().height;
    live.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); await H.sleep(60);
    live.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); await H.sleep(60);
    out.listsAgain = H.qa('.oc-list').length;
    return out;
  });
  assert.deepStrictEqual([r.counts.toBring.n, r.counts.already.n, r.counts.leftOut.n, r.counts.linksOff.n], [0, 0, 250, 0]);
  ['toBring', 'already', 'linksOff'].forEach((k) => { assert.ok(r.counts[k].disabled, k + ' is aria-disabled'); assert.ok(!r.counts[k].chev, k + ' has no chevron'); });
  assert.ok(!r.counts.leftOut.disabled && r.counts.leftOut.chev);
  assert.ok(r.prevented, 'a click on a 0 count is prevented'); assert.strictEqual(r.zeroOpen, false);
  assert.strictEqual(r.liveBefore, 0, 'no list before the first open');
  assert.strictEqual(r.livePrevented, false);
  assert.strictEqual(r.rows, 200); assert.strictEqual(r.cut, '50 more not shown.');
  assert.strictEqual(r.lists, 1); assert.strictEqual(r.listsAgain, 1, 'opened a second time it is not built again');
});

/* ===================================================================================================== the press */

const N_PRESS = 'the press: disabled with ocNothing at n = 0 and ocNoNet offline (n = 0 wins), only the footer redraws, no confirm before it';
check(N_PRESS, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(250, { stage: 'closed' })));
    out.zero = { dis: H.primary().getAttribute('aria-disabled'), hint: H.hint(), label: H.text('.k-sheet-act .k-btn-primary'), control: H.primary().getAttribute('data-control') };
    await H.offline();
    out.zeroOffline = H.hint();
    await H.online();
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.eight()));
    await H.open1('leftOut');
    out.ok = { dis: H.primary().getAttribute('aria-disabled'), hint: H.hint(), label: H.text('.k-sheet-act .k-btn-primary'), control: H.primary().getAttribute('data-control') };
    out.dialogAtFound = !!document.querySelector('.k-dialog');
    await H.offline();
    out.off = { dis: H.primary().getAttribute('aria-disabled'), hint: H.hint(), listKept: !!H.q('.oc-list') };
    H.primary().click(); await H.sleep(100);
    out.offCalls = X.calls.length; out.offDialog = !!document.querySelector('.k-dialog'); out.offState = !!H.q('.oc-counts');
    await H.online();
    out.back = { dis: H.primary().getAttribute('aria-disabled'), hint: H.hint() };
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(1)));
    out.one = H.text('.k-sheet-act .k-btn-primary');
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(3)));
    out.three = H.text('.k-sheet-act .k-btn-primary');
    H.primary().click();
    await H.sleep(5);
    out.dialogAtPress = !!document.querySelector('.k-dialog');
    await H.until(function () { return H.q('.oc-arrive'); });
    out.dialogAtDone = !!document.querySelector('.k-dialog');
    return out;
  });
  assert.strictEqual(r.zero.dis, 'true'); assert.strictEqual(r.zero.hint, 'Nothing to bring in. Every claim in this file is already in Saathi or left out.');
  assert.strictEqual(r.zero.control, 'oc-bring');
  assert.strictEqual(r.zeroOffline, r.zero.hint, 'n = 0 wins over offline');
  assert.notStrictEqual(r.ok.dis, 'true'); assert.ok(!r.ok.hint, 'no hint when it can go'); assert.strictEqual(r.ok.label, 'Bring in 4 claims'); assert.strictEqual(r.ok.control, 'oc-bring');
  assert.strictEqual(r.dialogAtFound, false, 'no confirm before Bring in');
  assert.strictEqual(r.off.dis, 'true'); assert.strictEqual(r.off.hint, 'No connection. Bringing claims in needs a connection.'); assert.ok(r.off.listKept, 'only the footer redraws: an opened count stays open');
  assert.strictEqual(r.offCalls, 0); assert.strictEqual(r.offDialog, false); assert.ok(r.offState);
  assert.notStrictEqual(r.back.dis, 'true'); assert.ok(!r.back.hint);
  assert.strictEqual(r.one, 'Bring in 1 claim'); assert.strictEqual(r.three, 'Bring in 3 claims');
  assert.strictEqual(r.dialogAtPress, false, 'no confirm on the press'); assert.strictEqual(r.dialogAtDone, false, 'and none after');
});

const N_BAR = 'bringing: on pointerdown the label changes before any call; the bar is scaleX set inline with no transition; the footer cannot be pressed twice';
check(N_BAR, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(45)));
    var b = H.primary(), label = b.textContent;
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, isPrimary: true }));
    out.afterDown = { label: H.text('.k-sheet-act .k-btn-primary'), calls: X.calls.length };
    b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, isPrimary: true }));
    await H.sleep(650);
    out.restored = H.text('.k-sheet-act .k-btn-primary') === label;
    X.hold = [];
    b = H.primary();
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, isPrimary: true }));
    b.click();
    await H.sleep(60);
    out.bringing = { label: H.text('.k-sheet-act .k-btn-primary'), dis: H.primary().getAttribute('aria-disabled'), prog: H.text('#oc-prog'), calls: X.calls.length, dirty: H.top().dirty(),
      title: H.q('.k-sheet-act .k-btn-primary') && H.text('.k-sheet-act .k-btn-primary') };
    var bar = H.q('#oc-bar');
    out.bar = { inline: bar.getAttribute('style'), dur: getComputedStyle(bar).transitionDuration, prop: getComputedStyle(bar).transitionProperty, keep: H.text('.sh-fact') };
    H.primary().click(); await H.sleep(40);
    out.callsAfterSecond = X.calls.length;
    X.hold.shift()(); await H.sleep(80);
    out.after1 = { prog: H.text('#oc-prog'), bar: H.q('#oc-bar').getAttribute('style'), same: H.q('#oc-bar') === bar };
    while (X.hold.length) { X.hold.shift()(); await H.sleep(60); }
    await H.until(function () { return H.q('.oc-arrive'); });
    out.dirtyDone = H.top().dirty();
    return out;
  });
  assert.deepStrictEqual(r.afterDown, { label: 'Bringing in', calls: 0 }, 'the label changed on pointerdown, before any work');
  assert.ok(r.restored, 'a press that ends with no click puts the label back');
  assert.strictEqual(r.bringing.label, 'Bringing in'); assert.strictEqual(r.bringing.dis, 'true'); assert.strictEqual(r.bringing.prog, '0 of 45');
  assert.strictEqual(r.bringing.calls, 1); assert.strictEqual(r.bringing.dirty, true);
  assert.ok(/^transform: scaleX\(0\)$|^transform: scaleX\(0\.000\)$/.test(r.bar.inline), r.bar.inline);
  assert.ok(!/transition/.test(r.bar.inline) && /^0s(, 0s)*$/.test(r.bar.dur), 'no transition: ' + r.bar.inline + ' / ' + r.bar.dur);
  assert.strictEqual(r.bar.keep, 'Keep this open until it finishes.');
  assert.strictEqual(r.callsAfterSecond, 1, 'a second press does nothing');
  assert.strictEqual(r.after1.prog, '20 of 45'); assert.ok(/^transform: scaleX\(0\.444\);?$/.test(r.after1.bar), r.after1.bar);
  assert.ok(r.after1.same, 'after each batch only the line and the bar change');
  assert.strictEqual(r.dirtyDone, false, 'closing on Done asks nothing');
});

/* ===================================================================================================== bringing */

const N_BATCH = 'bringing: 45 claims are exactly 3 calls of 20, 20, 5 in order; Done says so, once, with the server\'s counts, and the device pulls';
check(N_BATCH, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    var recs = H.many(45);
    await H.pick(JSON.stringify(recs));
    await H.bring();
    var out = { sizes: X.calls.map(function (c) { return c.length; }), first: X.calls[0][0], ordered: [].concat.apply([], X.calls).join(',') === NextOldClaims.batches(NextOldClaims.count(recs, [], []).toBring).reduce(function (a, b) { return a.concat(b.map(function (i) { return i.trackerId; })); }, []).join(','),
      rows: H.qa('.oc-arrive .k-row').map(function (r) { return H.text('.k-row-title', r) + '|' + H.text('.k-row-r', r); }), notGone: !!H.q('details[data-oc="gone"]'),
      foot: H.qa('.sh-fact').map(function (n) { return n.textContent; }), buttons: H.qa('.k-sheet-act .k-btn').map(function (n) { return n.textContent; }), kicks: X.kicks, writes: X.writes.slice(),
      focus: document.activeElement && document.activeElement.className };
    var req = null;
    X.calls = []; X.stub = function (items) { req = items; return H.allAdded(items); };
    var m = NextOldClaims.requestOf(NextOldClaims.count(recs, [], []).toBring[0]);
    out.request = { trackerId: m.trackerId, stage: m.stage, toldOn: m.toldOn, accidentDay: m.accidentDay, keys: Object.keys(m).sort().join(',') };
    return out;
  });
  assert.deepStrictEqual(r.sizes, [20, 20, 5]);
  assert.ok(r.ordered, 'in the preview\'s order');
  assert.deepStrictEqual(r.rows, ['Brought in|45', 'Already in Saathi|0']);
  assert.strictEqual(r.notGone, false);
  assert.deepStrictEqual(r.foot, ['The claims are in Money, Insurance claims. Supervisors get them the next time their phone connects.']);
  assert.deepStrictEqual(r.buttons, ['Done']);
  assert.strictEqual(r.kicks, 1, 'the owner\'s own device pulls once');
  assert.deepStrictEqual(r.writes, [], 'the sheet writes nothing to this device: the claims arrive by the pull');
  assert.strictEqual(r.request.stage, 'docs'); assert.strictEqual(r.request.toldOn, '2025-03-10');
  assert.ok(/trackerId/.test(r.request.keys) && /fileId/.test(r.request.keys) && /nextAction/.test(r.request.keys), 'the contract\'s OldClaimIn: ' + r.request.keys);
});

const N_OFFLINE = 'bringing: offline after the first batch fails the second, no third is sent, Done shows 25 did-not-go with ocWhyNoNet and the 20 that went';
check(N_OFFLINE, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(45)));
    X.stub = function (items, n) { if (n === 2) { X.online = false; return { ok: false, code: 'no_answer', status: 0 }; } return H.allAdded(items); };
    await H.bring();
    var out = { sizes: X.calls.map(function (c) { return c.length; }), rows: H.qa('.oc-arrive .k-group > .k-row').map(function (r) { return H.text('.k-row-title', r) + '|' + H.text('.k-row-r', r); }),
      gone: H.text('details[data-oc="gone"] summary .k-row-title'), goneN: H.text('details[data-oc="gone"] summary .k-row-r'), listBefore: H.qa('.oc-list').length,
      foot: H.qa('.sh-fact').map(function (n) { return n.textContent; }), buttons: H.qa('.k-sheet-act .k-btn').map(function (n) { return n.textContent; }),
      runAgainDisabled: H.qa('.k-sheet-act .k-btn')[0].getAttribute('aria-disabled'), hint: H.hint(), kicks: X.kicks };
    await H.open1('gone');
    out.why = H.rows('gone').map(function (x) { return x.sub[0]; }).filter(function (s, i, a) { return a.indexOf(s) === i; });
    out.n = H.rows('gone').length;
    return out;
  });
  assert.deepStrictEqual(r.sizes, [20, 20], 'the third batch is never sent');
  assert.strictEqual(r.rows[0], 'Brought in|20'); assert.strictEqual(r.rows[1], 'Already in Saathi|0');
  assert.strictEqual(r.gone, 'Did not go'); assert.strictEqual(r.goneN, '25');
  assert.strictEqual(r.listBefore, 0, 'the did-not-go list is built when it opens');
  assert.strictEqual(r.n, 25); assert.deepStrictEqual(r.why, ['The connection dropped. Run it again.']);
  assert.ok(r.foot.indexOf('Running it again sends only the claims that did not go.') >= 0, r.foot.join(' | '));
  assert.deepStrictEqual(r.buttons, ['Run it again', 'Done']);
  assert.strictEqual(r.runAgainDisabled, 'true', 'offline: Run it again is disabled');
  assert.strictEqual(r.hint, 'No connection. Bringing claims in needs a connection.');
});

const N_SERVER = 'done: the counts are the server\'s (an "already" for one the device counted as to bring, a refusal in the server\'s own words)';
check(N_SERVER, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(5)));
    var counted = H.foundCounts();
    X.stub = function (items) {
      return { ok: true, status: 200, at: 1, results: items.map(function (i, k) {
        return k === 1 ? { trackerId: i.trackerId, claimId: 'cl-old-' + i.trackerId, outcome: 'already' }
          : k === 2 ? { trackerId: i.trackerId, claimId: null, outcome: 'refused', code: 'same_claim_no', reason: 'claim number TEST-1 is already on the claim for no bus, accident day not known' }
          : { trackerId: i.trackerId, claimId: 'cl-old-' + i.trackerId, outcome: 'added' };
      }) };
    };
    await H.bring();
    var out = { counted: counted.toBring.n, alreadyDevice: counted.already.n, rows: H.qa('.oc-arrive .k-group > .k-row').map(function (r) { return H.text('.k-row-title', r) + '|' + H.text('.k-row-r', r); }),
      gone: H.text('details[data-oc="gone"] summary .k-row-r') };
    await H.open1('gone');
    out.why = H.rows('gone');
    return out;
  });
  assert.strictEqual(r.counted, 5); assert.strictEqual(r.alreadyDevice, 0);
  assert.deepStrictEqual(r.rows, ['Brought in|3', 'Already in Saathi|1'], 'the server\'s numbers, not the preview\'s');
  assert.strictEqual(r.gone, '1');
  assert.strictEqual(r.why.length, 1); assert.strictEqual(r.why[0].sub[0], 'claim number TEST-1 is already on the claim for no bus, accident day not known');
});

const N_AGAIN = 'run it again: sends only the claims that did not go, through the same call, and Done adds them to what went';
check(N_AGAIN, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(45)));
    X.stub = function (items, n) { if (n === 2) { X.online = false; return { ok: false, code: 'no_answer', status: 0 }; } return H.allAdded(items); };
    await H.bring();
    var sent = [].concat(X.calls[0], X.calls[1], X.calls[2] || []);
    await H.open1('gone');
    var goneIds = H.rows('gone').length;
    var before = X.calls.length;
    await H.online();
    X.stub = null;
    var again = H.qa('.k-sheet-act .k-btn')[0];
    var out = { label: again.textContent, enabled: again.getAttribute('aria-disabled') !== 'true', noControl: again.getAttribute('data-control') };
    X.calls = [];
    again.click();
    await H.sleep(300);
    await H.until(function () { return H.q('.oc-arrive') && !H.q('details[data-oc="gone"]'); });
    var second = [].concat.apply([], X.calls);
    out.second = second.length; out.sizes = X.calls.map(function (c) { return c.length; });
    var all = H.many(45).map(function (x) { return x.id; });
    out.exact = second.join(',') === all.slice(20).join(',') || second.slice().sort().join(',') === NextOldClaims.count(H.many(45), [], []).toBring.map(function (i) { return i.trackerId; }).filter(function (id) { return sent.slice(0, 20).indexOf(id) < 0; }).sort().join(',');
    out.rows = H.qa('.oc-arrive .k-group > .k-row').map(function (r) { return H.text('.k-row-title', r) + '|' + H.text('.k-row-r', r); });
    out.buttons = H.qa('.k-sheet-act .k-btn').map(function (n) { return n.textContent; });
    out.goneIds = goneIds;
    return out;
  });
  assert.strictEqual(r.goneIds, 25);
  assert.strictEqual(r.label, 'Run it again'); assert.ok(r.enabled); assert.strictEqual(r.noControl, null);
  assert.strictEqual(r.second, 25, 'only the 25 that did not go'); assert.deepStrictEqual(r.sizes, [20, 5]);
  assert.ok(r.exact, 'and they are exactly those');
  assert.deepStrictEqual(r.rows, ['Brought in|45', 'Already in Saathi|0']);
  assert.deepStrictEqual(r.buttons, ['Done']);
});

const N_CLOSE = 'closing: choose asks nothing, found asks ocCloseQ, bringing asks ocStopQ in the same dialog, Done asks nothing';
check(N_CLOSE, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(45)));
    var x = H.q('.k-sheet-x, [data-act="sheetClose"], .k-sheet-close, [aria-label="Close"]');
    out.hasX = !!x;
    Kit.sheet.top().ask().then(function () {});
    await H.sleep(300);
    out.foundAsk = H.text('.k-dialog-t', document) + ' | ' + H.text('.k-dialog-m', document) + ' | ' + H.qa('.k-dialog .k-dlg-b', document).map(function (b) { return b.textContent; }).join('/');
    var cancel = H.q('.k-dialog [data-v="0"]', document); if (cancel) cancel.click(); await H.sleep(400);
    X.hold = [];
    H.primary().click(); await H.sleep(60);
    Kit.sheet.top().ask().then(function () {});
    await H.sleep(300);
    out.bringAsk = H.text('.k-dialog-t', document) + ' | ' + H.text('.k-dialog-m', document) + ' | ' + H.qa('.k-dialog .k-dlg-b', document).map(function (b) { return b.textContent; }).join('/');
    cancel = H.q('.k-dialog [data-v="0"]', document); if (cancel) cancel.click(); await H.sleep(400);
    while (X.hold.length) { X.hold.shift()(); await H.sleep(60); }
    await H.until(function () { return H.q('.oc-arrive'); });
    out.doneDirty = H.top().dirty();
    return out;
  });
  assert.ok(/^Close without bringing them in\? \| The file is read\. Nothing is brought in yet\./.test(r.foundAsk), r.foundAsk);
  assert.ok(/Close/.test(r.foundAsk) && /Keep it open/.test(r.foundAsk), r.foundAsk);
  assert.ok(/^Stop bringing them in\? \| \d+ are in\. The rest are not\. Run it again later to bring in the rest\./.test(r.bringAsk), r.bringAsk);
  assert.ok(/Stop/.test(r.bringAsk) && /Keep going/.test(r.bringAsk), r.bringAsk);
  assert.strictEqual(r.doneDirty, false);
});

/* ===================================================================================================== who */

const N_WHO = 'who: the supervisor opening the sheet by name gets the lock and no footer; only the owner has the Garage setup row, and it opens the sheet';
check(N_WHO, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('supervisor');
    await H.open('oldClaims');
    out.sup = { empty: H.text('.k-empty-t'), sub: H.text('.k-empty-s'), title: H.text('.k-sheet-title'), buttons: H.qa('.k-sheet-act .k-btn').length, pick: !!H.q('.ix-pick') };
    await H.open('garageSetup');
    await H.until(function () { return H.q('#gs-radius'); });
    out.supRow = !!H.q('[data-control="setup-old-claims"]');
    H.reset('office');
    await H.open('oldClaims');
    out.office = H.text('.k-empty-t');
    H.reset('owner');
    await H.open('garageSetup');
    await H.until(function () { return H.q('#gs-radius'); });
    var row = H.q('[data-control="setup-old-claims"]');
    out.row = { title: row && H.text('.k-row-title', row), sub: row && H.text('.k-row-sub', row), chev: !!(row && row.querySelector('.k-chev')), act: row && row.getAttribute('data-act'), icon: !!(row && row.querySelector('.k-tile-ic')) };
    out.writes = X.writes.slice();
    row.click();
    await H.until(function () { return H.text('.k-sheet-title') === 'Bring in old claims'; });
    out.opened = H.text('.k-sheet-title'); out.pick = !!H.q('.ix-pick');
    H.reset('owner', function (f) { f.claims.push({ id: 'cl-old-t-a', toldHow: 'before' }, { id: 'cl-old-t-b', toldHow: 'before' }, { id: 'cl-old-t-gone', _deleted: true }); });
    await H.open('garageSetup');
    await H.until(function () { return H.q('#gs-radius') && H.q('[data-control="setup-old-claims"] .k-row-sub') && /brought in/.test(H.text('[data-control="setup-old-claims"] .k-row-sub')); });
    out.sub2 = H.text('[data-control="setup-old-claims"] .k-row-sub');
    H.reset('owner', function (f) { f.claims.push({ id: 'cl-old-t-a', toldHow: 'before' }); });
    await H.open('garageSetup');
    await H.until(function () { return /brought in/.test(H.text('[data-control="setup-old-claims"] .k-row-sub') || ''); });
    out.sub1 = H.text('[data-control="setup-old-claims"] .k-row-sub');
    return out;
  });
  assert.strictEqual(r.sup.title, 'Bring in old claims');
  assert.ok(r.sup.empty && !r.sup.pick && r.sup.buttons === 0, JSON.stringify(r.sup));
  assert.ok(r.sup.empty === r.office, 'the office gets the same lock');
  assert.strictEqual(r.supRow, false, 'the supervisor\'s Garage setup has no old-claims row');
  assert.deepStrictEqual(r.row, { title: 'Bring in old claims', sub: 'Open claims from the insurance tracker', chev: true, act: 'gsOldClaims', icon: true });
  assert.deepStrictEqual(r.writes, []);
  assert.strictEqual(r.opened, 'Bring in old claims'); assert.ok(r.pick);
  assert.strictEqual(r.sub2, '2 brought in', 'the count of cl-old- claims on the device, a deleted one not counted');
  assert.strictEqual(r.sub1, '1 brought in');
});

const N_CAPS = 'caps: importOldClaims is the owner\'s alone, is retired from v2 with its citation, and the sheet declares oc-bring for it';
check(N_CAPS, async (page) => {
  const Caps = require(path.join(ROOT, 'v2', 'caps.js'));
  assert.deepStrictEqual(Caps.PERMS.importOldClaims, ['owner']);
  assert.deepStrictEqual(Caps.RETIRED.importOldClaims, ['owner']);
  ['supervisor', 'office', 'store', 'mechanic', 'driver', 'conductor', 'crewmanager'].forEach((role) => assert.strictEqual(Caps.can(role, 'importOldClaims'), false, role));
  assert.strictEqual(Caps.can('owner', 'importOldClaims'), true);
  const src = read(path.join(ROOT, 'v2/caps.js'));
  assert.ok(/v2-ux\.md §5\.2[\s\S]{0,300}old-claims-in-app-ui\.md 2\.1/.test(src), 'RETIRED cites both documents');
  const r = await page.evaluate(function () { return JSON.stringify(App.controls().oldClaims) + '|' + typeof App.registry().sheets.oldClaims; });
  assert.strictEqual(r, JSON.stringify({ importOldClaims: { id: 'oc-bring', where: 'sheet:oldClaims' } }) + '|function');
  assert.ok(/App\.swap\(h, 'oldClaims'/.test(read(path.join(NEXT, 'sheets/setup.js'))), 'the way in');
});

/* ===================================================================================================== words */

const N_WORDS = 'words: every row of spec 5.1, English and Hindi, whole text; ocFile is not registered here; no emoji';
check(N_WORDS, async (page) => {
  const spec = specWords();
  const reg = await page.evaluate(function () { var a = W.all(), o = {}; Object.keys(a).forEach(function (k) { if (/^oc/.test(k) || k === 'adPl_oldClaims') o[k] = [a[k].en, a[k].hi]; }); return o; });
  const ids = Object.keys(spec);
  assert.ok(ids.length >= 60, 'the spec table was read: ' + ids.length);
  const mine = ids.filter((id) => !/^ocSt|^ocMode/.test(id));
  mine.forEach((id) => { assert.ok(reg[id], id + ' is registered'); assert.deepStrictEqual(reg[id], spec[id], id); });
  assert.strictEqual(reg.ocFile, undefined, 'ocFile is claims.js\'s ("Claim file")');
  assert.deepStrictEqual(reg.ocFileName, ['File', 'फ़ाइल']);
  Object.keys(reg).forEach((id) => { assert.ok(reg[id][1], id + ' has Hindi'); assert.ok(!/[\u{1F000}-\u{1FFFF}\u2600-\u27BF]/u.test(reg[id][0] + reg[id][1]), id + ' has no emoji'); });
  const src = read(path.join(NEXT, 'sheets/oldclaims.js'));
  assert.ok(!/ocSt[A-Z]|ocMode[A-Z]/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'the tracker\'s code words are InsureWords\'');
});

const N_ABSENT = 'found: a field the reader knows that no record names is a plain line on Found, and the press is not blocked';
check(N_ABSENT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    /* three records with the tracker's names for some fields and none for the links, the claim number or the due day */
    await H.pick(JSON.stringify(H.many(3)));
    var out = { lines: H.qa('.oc-absent').map(function (n) { return [n.getAttribute('data-oc-absent'), n.textContent]; }), label: H.text('.k-sheet-act .k-btn-primary'), dis: H.primary().getAttribute('aria-disabled') };
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.eight()));
    out.eight = H.qa('.oc-absent').map(function (n) { return n.getAttribute('data-oc-absent'); });
    return out;
  });
  assert.deepStrictEqual(r.lines.map((x) => x[0]), ['file', 'folder', 'claimNo', 'due']);
  assert.strictEqual(r.lines[0][1], 'No record in this file has a Drive file link (fileLink). Check the file before bringing it in.');
  assert.strictEqual(r.lines[2][1], 'No record in this file has a claim number (claimNo). Check the file before bringing it in.');
  assert.strictEqual(r.label, 'Bring in 3 claims'); assert.notStrictEqual(r.dis, 'true', 'it does not block the press');
  assert.deepStrictEqual(r.eight, ['due'], 'a field one record names is not a line');
});

const N_BADFIELD = 'found: a real record with one malformed field is left out in a sentence that names the field, not "Not a claim record."';
check(N_BADFIELD, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify([H.rec('b-amt', { amountClaimed: '125000' }), H.rec('b-day', { accidentDate: 'the twenty-eighth' }), H.rec('b-ok'), H.rec('b-tl', { intimatedOn: '2099-01-01' }), H.rec('b-al', { accidentDate: '2099-01-01' }), 'not a record']));
    await H.open1('leftOut');
    return H.rows('leftOut').map(function (x) { return x.sub[0]; });
  });
  assert.deepStrictEqual(r.slice().sort(), ['Accident date is not a date.', 'Amount claimed is not a number.', 'Not a claim record.', 'The accident day is after today.', 'The day the insurer was told is after today.']);
});

const N_TOLDBAD = 'found: a told value the reader cannot read is left out naming the field, a blank one comes in, and a file whose told days are all in timeline gets no warning';
check(N_TOLDBAD, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    var recs = [H.rec('d-slash', { intimatedOn: '01/03/2025' }), H.rec('d-blank', { intimatedOn: '' }), H.rec('d-tl', { intimatedOn: undefined, timeline: [{ d: '2025-03-02', t: 'x' }] })];
    await H.pick(JSON.stringify(recs));
    await H.open1('leftOut');
    var out = { left: H.rows('leftOut').map(function (x) { return x.sub[0]; }), n: H.foundCounts().toBring.n, told: H.q('[data-oc-absent="told"]') ? 1 : 0 };
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify([H.rec('e1', { intimatedOn: undefined, timeline: [{ d: '2025-03-02' }] })]));
    out.tlOnly = H.q('[data-oc-absent="told"]') ? 1 : 0;
    return out;
  });
  assert.deepStrictEqual(r.left, ['Date the insurer was told is not a date.']);
  assert.strictEqual(r.n, 2, 'the blank one and the timeline one come in');
  assert.strictEqual(r.tlOnly, 0, 'a told day only in timeline is not "absent"');
});

const N_RELABEL = 'run it again: a press that fails inside 500 ms leaves Done\'s button as "Run it again", not the saved "Bring in n claims"';
check(N_RELABEL, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(5)));
    X.stub = function () { return { ok: false, status: 503, error: 'Try again in a minute.' }; };
    var b = H.primary();
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, isPrimary: true }));
    b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 7, isPrimary: true }));
    b.click();
    await H.until(function () { return H.q('.oc-arrive'); }, 5000);
    var out = { at: H.qa('.k-sheet-act .k-btn').map(function (n) { return n.textContent; }) };
    await H.sleep(800);
    out.later = H.qa('.k-sheet-act .k-btn').map(function (n) { return n.textContent; });
    /* a press dragged off at Done: pointerdown, pointercancel, no click. Nothing started, so the label comes back. */
    var again = H.qa('.k-sheet-act .k-btn')[0];
    again.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 8, isPrimary: true }));
    out.downAtDone = again.textContent;
    again.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 8, isPrimary: true }));
    await H.sleep(800);
    out.cancelDone = H.qa('.k-sheet-act .k-btn').map(function (n) { return n.textContent; });
    /* and the same at Found */
    H.reset('owner');
    await H.open('oldClaims');
    await H.pick(JSON.stringify(H.many(5)));
    var f = H.primary(), label = f.textContent;
    f.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9, isPrimary: true }));
    out.downAtFound = H.text('.k-sheet-act .k-btn-primary');
    f.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 9, isPrimary: true }));
    await H.sleep(800);
    out.cancelFound = [label, H.text('.k-sheet-act .k-btn-primary')];
    return out;
  });
  assert.deepStrictEqual(r.at, ['Run it again', 'Done']);
  assert.deepStrictEqual(r.later, ['Run it again', 'Done'], 'the label the press saved is not put on Done\'s button');
  assert.strictEqual(r.downAtDone, 'Bringing in');
  assert.deepStrictEqual(r.cancelDone, ['Run it again', 'Done'], 'a press dragged off at Done leaves no "Bringing in"');
  assert.strictEqual(r.downAtFound, 'Bringing in');
  assert.strictEqual(r.cancelFound[1], r.cancelFound[0], 'a press dragged off at Found gets its label back');
});

/* ===================================================================================================== runner */

async function main() {
  const browser = await launch();
  let fails = 0;
  try {
    const results = await runSuite(browser, null);
    results.forEach((r) => { if (r.ok) console.log('  ok  ' + r.name); else { fails++; console.log(' FAIL ' + r.name + '\n        ' + r.msg); } });
    if (!fails && process.env.OLDCLAIMS_NO_MUTANTS !== '1') {
      for (const m of MUTANTS) {
        const res = await runSuite(browser, m, m.red);
        const red = res.filter((r) => !r.ok).map((r) => r.name);
        if (red.indexOf(m.red) >= 0) console.log('  ok  mutant "' + m.name + '" turns "' + m.red.slice(0, 50) + '..." red');
        else { fails++; console.log(' FAIL mutant "' + m.name + '" did not turn "' + m.red + '" red (red: ' + (red.join(' | ') || 'none') + ')'); }
      }
    }
  } finally { await browser.close(); }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

const MUTANTS = [
  { name: 'a press dragged off at Done keeps "Bringing in"', file: OC, from: "&& s.textContent === W.t('ocBringing')) s.textContent = bringLabel;", to: "&& state === 'found') s.textContent = bringLabel;", red: N_RELABEL },
  { name: 'a day after today is "Not a claim record."', file: OC, from: "} else if (e.code === 'told_later') {", to: "} else if (false) {", red: N_BADFIELD },
  { name: 'every field is named, so no line is drawn', file: OC, from: "out.absent = (p.absent || []).map(", to: "out.absent = [].concat([]).map(", red: N_ABSENT },
  { name: 'the saved label goes back onto Done too', file: OC, from: "&& s.textContent === W.t('ocBringing')) s.textContent = bringLabel;", to: ") s.textContent = bringLabel;", red: N_RELABEL },
  { name: 'a malformed field is "Not a claim record." again', file: OC, from: "} else if (e.code === 'bad_record' && BAD_KIND[e.field]) {", to: "} else if (false) {", red: N_BADFIELD },
  { name: 'the batch is 21', file: OC, from: 'var BATCH = 20;', to: 'var BATCH = 21;', red: N_BATCH },
  { name: 'the lists are built at found', file: OC, from: "state = 'found'; draw(); markDirty();", to: "state = 'found'; draw(); markDirty(); Array.prototype.forEach.call(el.querySelectorAll('details[data-oc]'), function (d) { d.insertAdjacentHTML('beforeend', listHtml(plan[d.getAttribute('data-oc')], 'plain')); });", red: N_FOUND },
  { name: 'a count of 0 can open', file: OC, from: "(n > 0 ? '' : ' aria-disabled=\"true\"')", to: "''", red: N_LAZY },
  { name: 'a list is not cut at 200', file: OC, from: 'var LIST_MAX = 200;', to: 'var LIST_MAX = 250;', red: N_LAZY },
  { name: 'a file of 15 MB is read (the 5 MB limit is gone)', file: OC, from: 'var MAX_BYTES = 5 * 1024 * 1024;', to: 'var MAX_BYTES = 15 * 1024 * 1024;', red: N_REFUSE },
  { name: 'found writes a row', file: OC, from: 'plan = count(r.records, rows[0], rows[1]);', to: "plan = count(r.records, rows[0], rows[1]); D.put('claims', { id: 'x' });", red: N_FOUND },
  { name: 'offline outranks nothing-to-bring', file: OC, from: "hint: n === 0 ? W.t('ocNothing') : (offline() ? W.t('ocNoNet') : '') }", to: "hint: offline() ? W.t('ocNoNet') : (n === 0 ? W.t('ocNothing') : '') }", red: N_PRESS },
  { name: 'a confirm is asked before the press', file: OC, from: "if (root.App && root.App.count) root.App.count('oldClaims:bring');", to: "document.body.insertAdjacentHTML('beforeend', '<div class=\"k-dialog\"></div>');", red: N_PRESS },
  { name: 'the label waits for the work', file: OC, from: "if (s) { bringLabel = s.textContent; s.textContent = W.t('ocBringing'); }", to: 'if (s) { bringLabel = s.textContent; }', red: N_BAR },
  { name: 'the bar has a transition', file: OC, from: '<i id="oc-bar" style="transform: scaleX(', to: '<i id="oc-bar" style="transition: transform 1s; transform: scaleX(', red: N_BAR },
  { name: 'offline in the middle still sends the rest', file: OC, from: 'if (failed) { lose(job, noNet()); res.done += job.length; next(); return; }', to: 'if (false) { }', red: N_OFFLINE },
  { name: 'Done counts what the device sent, not the server\'s answer', file: OC, from: "else if (a.outcome === 'already') res.already++;", to: "else if (a.outcome === 'already') res.added++;", red: N_SERVER },
  { name: 'Run it again sends everything again', file: OC, from: "var items = state === 'found' ? plan.toBring : gone.map(function (g) { return g.it; });", to: 'var items = plan.toBring;', red: N_AGAIN },
  { name: 'closing while bringing asks the file question', file: OC, from: "cc.title = W.t('ocStopQ');", to: '', red: N_CLOSE },
  { name: 'the supervisor is not locked out of the sheet', file: OC, from: "if (!ctx.can('importOldClaims')) return lockedSpec();", to: '', red: N_WHO },
  { name: 'the supervisor gets the Garage setup row', file: SU, from: "if (!ctx || !W.all().ocRow || !ctx.can('importOldClaims')) return '';", to: "if (!ctx || !W.all().ocRow) return '';", red: N_WHO },
  { name: 'the row does not open the sheet', file: SU, from: "App.swap(h, 'oldClaims', {}, { el: b });", to: '', red: N_WHO },
  { name: 'the sheet does not declare its control', file: OC, from: "{ importOldClaims: { id: 'oc-bring', where: 'sheet:oldClaims' } }", to: '{}', red: N_CAPS },
  { name: 'a Hindi word differs from the spec', file: OC, from: "ocNoNet: { en: 'No connection. Bringing claims in needs a connection.', hi: 'कनेक्शन नहीं। क्लेम लाने के लिए कनेक्शन चाहिए।' }", to: "ocNoNet: { en: 'No connection. Bringing claims in needs a connection.', hi: 'कनेक्शन नहीं।' }", red: N_WORDS }
];
main();
