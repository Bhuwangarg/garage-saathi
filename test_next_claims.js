/* Tests for slice 2 (Claims) of Saathi Next: next/sheets/claims.js (the claims list, one claim, its three small forms, the Money row)
 * and the one line next/screens/money.js gained for the claims store.
 * Run: node test_next_claims.js   (drives a real Chrome over next_cdp.js on a page it builds itself: no server, no port. CL_NO_MUTANTS=1
 *      skips the mutant pass below.)
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 11.3, 2.1, 2.3, 2.7, 3, 4.7 to 4.11, 5, 8.3, 8.4, 8.7, 9.
 *
 * WHAT IT HOLDS (spec 11.3; the names are the ones in the output):
 *   the draft     kept 500 ms after typing; closing 100 ms after a key asks nothing and the words are on the device; after a failed
 *                 keep the close asks
 *   Send          waits for a preview with a digest of the draft shown; a change after it blocks Send until the new one
 *   the answers   each row of 4.8's table, every code of 8.4. TRIPWIRE: "went, not saved" draws no Send, no Told, no Not claiming, and
 *                 survives closing and opening again
 *   a sync        while he types in "What happened": the same node, the same cursor (the real App._draw and App.onData). The stored
 *                 claim becoming "sent" while he types shows body B
 *   body B        a step opens its sheet, the hint order, reject and withdraw, settle off until paid, reopen rules
 *   the list      totals over open claims only, cashless out of received, "-" for nothing, the quiet badge from quietItems
 *   Money         the row is not drawn with no told claim, nor for the office; once one is told it is, for the owner and the supervisor.
 *                 TRIPWIRE: the claims store held back for good, and the total still draws
 *   and           2.7's read failure (retry, never "gone"), onOpen run twice, every write re-testing its capability, section 5's control
 *                 ids, the words against 8.3 / 8.4 / 8.7, and no rule, colour or document href in the file
 *
 * EVERY CHECK WAS SHOWN RED: MUTANTS at the foot breaks one line of one source (in memory) and names the check that must go red, as in
 * test_next_insurance.js. A mutant whose `from` text is no longer in the source is itself a failure. Every fixture is synthetic: no real
 * registration, person, phone, policy, insurer or address. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

if (process.platform === 'win32') { require('./v2_proc_guard.js').watchAfterMe = () => {}; }
const { launch } = require('./next_cdp.js');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const read = (p) => fs.readFileSync(p, 'utf8');

/* ===================================================================================================== sources */

/* in next/index.html's order; the v2 modules between the two seams, as index.html wraps W.register for them */
const SEAM_ON = "(function(){var real=W.register;W.register=function(t){var o={};Object.keys(t).forEach(function(id){var w=t[id];" +
  "if(w&&w.en&&typeof w.en==='object'){o[id]={en:w.en.other,hi:typeof w.hi==='string'?w.hi:(w.hi&&w.hi.other)||''};" +
  "o[id+'One']={en:w.en.one,hi:typeof w.hi==='string'?w.hi:(w.hi&&w.hi.one)||''};}else o[id]=w;});return real.call(W,o);};W.__v2Register=real;})();";
const SEAM_OFF = 'W.register = W.__v2Register; delete W.__v2Register;';
const SOURCES = [
  ['next/kit.js'], ['next/words.js'], ['next/insurewords.js'], ['next/icons.js'], ['next/app.js'], [SEAM_ON, true],
  ['v2/night.js'], ['v2/fmt.js'], ['v2/odo.js'], ['v2/cost.js'], ['v2/outside.js'], ['v2/seats.js'], ['v2/caps.js'], ['v2/claimrules.js'], ['v2/insure.js'],
  [SEAM_OFF, true], ['next/screens/today.js'], ['next/screens/money.js'], ['next/sheets/claims.js']
];
const STYLES = ['tokens.css', 'kit.css', 'frame.css', 'sheets/sheets.css', 'sheets/insurance.css', 'screens/floor.css', 'screens/owner.css'];
const CL = 'next/sheets/claims.js', MO = 'next/screens/money.js';
let SRC_CLAIMS = '';

function sourcesWith(mutant) {
  return SOURCES.map(([f, inline]) => {
    if (inline) return f;
    let s = read(path.join(ROOT, f)).replace(/\r\n/g, '\n');
    if (mutant && mutant.file === f) {
      if (s.indexOf(mutant.from) < 0) throw new Error('mutant "' + mutant.name + '": its `from` text is not in ' + f + ' any more');
      s = s.replace(mutant.from, () => mutant.to);
    }
    return s;
  });
}

/* ===================================================================================================== the page */

const PAGE = function () {
  var NOW = new Date(2026, 11, 17, 12, 0).getTime(), DAY = 86400000, HOUR = 3600000;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayStr(off) { var d = new Date(NOW + off * DAY); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var X = window.X = { stores: {}, unread: [], sync: null, pending: {}, kicks: 0, puts: [], previews: [], sends: [], previewAnswer: null, previewHold: null,
                       sendAnswer: null, failPut: null, holdClaims: false, failRead: false };
  window.S = { user: null, route: null, cache: {} };
  window.NextJob = { shrink: function () { return Promise.resolve('data:image/jpeg;base64,AAAA'); } };
  function keyOf(store, o) { return store === 'meta' ? (o.key || o.id) : o.id; }
  function upsert(store, o) {
    var l = X.stores[store] = X.stores[store] || [], i;
    for (i = 0; i < l.length; i++) if (keyOf(store, l[i]) === keyOf(store, o)) { l[i] = JSON.parse(JSON.stringify(o)); return; }
    l.push(JSON.parse(JSON.stringify(o)));
  }
  function find(store, id) { var l = X.stores[store] || [], i; for (i = 0; i < l.length; i++) if (keyOf(store, l[i]) === id) return l[i]; return null; }
  window.DB = {
    all: function (s) { if (X.failRead) return Promise.reject(new Error('read failed')); return Promise.resolve(JSON.parse(JSON.stringify(X.stores[s] || []))); },
    get: function (s, id) { if (X.failRead) return Promise.reject(new Error('read failed')); var r = find(s, id); return Promise.resolve(r ? JSON.parse(JSON.stringify(r)) : null); },
    put: function (s, o) {
      if (X.failPut === s) return Promise.reject(new Error('disk full'));
      X.puts.push({ store: s, obj: JSON.parse(JSON.stringify(o)) }); upsert(s, o); return Promise.resolve(o);
    }
  };
  window.Cache = {
    load: function (names) {
      if (X.holdClaims && names.indexOf('claims') >= 0) return new Promise(function () {});
      names.forEach(function (n) { if (X.unread.indexOf(n) < 0) S.cache[n] = (X.stores[n] || []).slice(); });
      return Promise.resolve();
    },
    unread: function () { return X.failRead ? ['claims', 'incidents', 'buses', 'meta'] : X.unread.slice(); }
  };
  var pn = 0;
  window.Sync = {
    info: function () { return X.sync; }, now: function () { return NOW; }, kick: function () { X.kicks++; },
    pendingIds: function (s) { return X.pending[s] || []; }, markTaken: function () {}, queuePhoto: function () {},
    claimPreview: function (incId, draft) {
      X.previews.push({ incId: incId, draft: JSON.parse(JSON.stringify(draft)) });
      pn++; X.lastDigest = 'dg-' + pn;
      var res = X.previewAnswer ? X.previewAnswer(draft, pn)
        : { ok: true, digest: 'dg-' + pn, subject: 'Claim for ZZ01 TC 0001', body: 'Mail body ' + pn, mailSet: true, state: 'draft', stoppers: [] };
      return X.previewHold ? X.previewHold.then(function () { return res; }) : Promise.resolve(res);
    },
    claimSend: function (incId, draft, digest) {
      X.sends.push({ incId: incId, draft: JSON.parse(JSON.stringify(draft)), digest: digest });
      return Promise.resolve(typeof X.sendAnswer === 'function' ? X.sendAnswer() : X.sendAnswer);
    }
  };
  window.Session = { redraw: function () { if (X.onRedraw) X.onRedraw(); } };

  function bus(id, n, policy, off) {
    return { id: id, regNo: 'ZZ01 TC 000' + n, model: 'Test Model', company: 'Test Make', chassis: 'TESTCH' + n, engine: 'TESTEN' + n,
             docs: [{ type: 'Insurance', number: policy, expiry: dayStr(off), photo: '/uploads/tp' + n + '.jpg' }] };
  }
  function inc(id, busId, hoursAgo) { return { id: id, type: 'accident', busId: busId, driverId: 'd1', at: NOW - hoursAgo * HOUR, photos: ['/uploads/' + id + '.jpg'], note: '' }; }
  function fixture() {
    var garage = { id: 'garage', key: 'garage', insurers: [{ id: 'ins-c1', name: 'Test Insurer One', email: 'claims@insurer.example', cc: 'agent@insurer.example', hours: 48 }],
                   policyInsurer: { 'TESTPOL-C1': 'ins-c1', 'TESTPOL-C2': 'ins-c1' } };
    return {
      buses: [bus('b1', 1, 'TESTPOL-C1', 200), bus('b2', 2, 'TESTPOL-C2', 100)],
      incidents: [inc('i1', 'b1', 5), inc('i2', 'b2', 72), inc('i3', 'b2', 500), inc('i4', 'b1', 1000), inc('i5', 'b1', 100), inc('i6', 'b1', 30)],
      claims: [
        /* told, open, with amounts: claimed 50,000, approved 40,000, received 30,000 */
        { id: 'cl-i2', incidentId: 'i2', busId: 'b2', sentAt: NOW - 2 * DAY, sentBy: 'u-own', sentTo: ['claims@insurer.example'], sentSubject: 'Claim', sentBody: 'Body as sent', updatedAt: NOW - DAY,
          estimate: { amount: 50000, date: dayStr(-2) }, approved: { amount: 40000, date: dayStr(-1) }, paid: { how: 'us', amount: 30000, date: dayStr(-1), ref: 'TESTREF' } },
        /* told 20 days ago, nothing since: quiet, no amount */
        { id: 'cl-i3', incidentId: 'i3', busId: 'b2', sentAt: NOW - 20 * DAY, sentBy: 'u-own', updatedAt: NOW - 20 * DAY },
        /* told another way, cashless 12,000, claimed 15,000 */
        { id: 'cl-i5', incidentId: 'i5', busId: 'b1', toldOtherWayAt: NOW - 3 * DAY, toldOtherWayBy: 'u-own', toldHow: 'phone', updatedAt: NOW - DAY,
          estimate: { amount: 15000, date: dayStr(-3) }, paid: { how: 'cashless', garage: 'Test Garage', amount: 12000, date: dayStr(-1) } },
        /* closed, settled: out of every total */
        { id: 'cl-i4', incidentId: 'i4', busId: 'b1', sentAt: NOW - 40 * DAY, sentBy: 'u-own', updatedAt: NOW - 10 * DAY, estimate: { amount: 99999, date: dayStr(-39) },
          paid: { how: 'us', amount: 99999, date: dayStr(-11) }, closed: { how: 'settled', date: dayStr(-10), by: 'u-own', at: NOW - 10 * DAY } },
        /* marked not claimed */
        { id: 'cl-i6', incidentId: 'i6', busId: 'b1', updatedAt: NOW - HOUR, closed: { how: 'notclaimed', why: 'Too small to claim', date: dayStr(0), by: 'u-own', at: NOW - HOUR } }
      ],
      claimnotes: [], jobcards: [], ledger: [], policies: [],
      drivers: [{ id: 'd1', name: 'Test Driver', docs: { license: { number: 'TESTLIC1', expiry: '2028-01-01', photo: '/uploads/l1.jpg' } } }],
      users: [{ id: 'u-own', name: 'Test Owner', role: 'owner' }, { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' }],
      meta: [garage]
    };
  }
  var USERS = { office: { id: 'u-off', name: 'Test Office', role: 'office' }, owner: { id: 'u-own', name: 'Test Owner', role: 'owner' },
                supervisor: { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' }, driver: { id: 'u-drv', name: 'Test Drv', role: 'driver' } };

  var H = window.H = {
    NOW: NOW, DAY: DAY, dayStr: dayStr, fixture: fixture, USERS: USERS, find: find,
    sleep: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
    reset: function (role, mutate) {
      while (Kit.sheet.top()) { Kit.sheet.close(); }
      document.body.innerHTML = '';
      W.setLang('en');
      NextClaims._reset();
      var f = fixture();
      if (mutate) mutate(f);
      X.stores = f; X.unread = []; X.pending = {}; X.kicks = 0; X.puts = []; X.previews = []; X.sends = []; X.previewAnswer = null; X.previewHold = null;
      X.sendAnswer = null; X.failPut = null; X.holdClaims = false; X.failRead = false; X.onRedraw = null;
      X.sync = { status: 'online', lastSyncAt: NOW - 1000 };
      S.user = USERS[role || 'owner']; S.cache = {};
      Object.keys(f).forEach(function (n) { S.cache[n] = f[n].slice(); });
    },
    ctx: function () { return App.context(false); },
    topEl: function () { var t = Kit.sheet.top(); return t ? t.el : null; },
    q: function (sel, el) { return (el || document).querySelector(sel); },
    qa: function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); },
    text: function (sel, el) { var n = (el || document).querySelector(sel); return n ? n.textContent : null; },
    open: function (name, args, ms) { var h = App.sheet(name, args); return Promise.resolve(h).then(function (hh) { return H.sleep(ms || 250).then(function () { return hh; }); }); },
    claim: function (incId, ms) { return H.open('claim', { incidentId: incId }, ms || 450); },
    input: function (el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); },
    toast: function () { var t = document.querySelector('.k-toast'); return t ? t.textContent : ''; },
    dialog: function () { var d = document.querySelector('.k-dialog'); return d ? d.textContent : null; },
    send: function () { return H.q('[data-control="cl-send"]', H.topEl()); },
    sendOff: function () { var b = H.send(); return !b || b.getAttribute('aria-disabled') === 'true'; },
    stored: function (incId) { return find('claims', 'cl-' + incId); },
    closeAll: async function () {
      for (var i = 0; i < 4 && Kit.sheet.top(); i++) {
        Kit.sheet.close(); await H.sleep(380);
        var d = H.q('.k-dialog [data-v="1"]'); if (d) { d.click(); await H.sleep(380); }
      }
    }
  };
  return true;
};

/* ===================================================================================================== the runner */

const CHECKS = [];
function check(name, fn) { CHECKS.push({ name, fn }); }

async function runSuite(browser, mutant, only) {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent('<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body></body></html>');
  for (const css of STYLES) await page.addStyleTag({ content: read(path.join(NEXT, css)) });
  const srcs = sourcesWith(mutant);
  SRC_CLAIMS = srcs[SOURCES.findIndex((x) => x[0] === CL)];
  for (const s of srcs) await page.addScriptTag({ content: s });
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

/* ===================================================================================================== the checks */

/* ---- the claims list (4.7) ---- */
const LIST = 'claims list: totals over open claims only, cashless out of received, "-" for nothing, the quiet badge from quietItems';
check(LIST, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('claims', {}, 300);
    var el = H.topEl(), out = {};
    out.counts = H.qa('.in-count', el).map(function (n) { return [H.text('.in-count-l', n), H.text('.in-count-n', n)]; });
    out.foots = H.qa('.k-foot', el).map(function (n) { return n.textContent; });
    out.rows = H.qa('[data-control="cl-row"]', el).map(function (n) { return { id: n.getAttribute('data-args'), badge: (H.q('.k-badge', n) || {}).className || '' }; });
    out.quiet = ClaimRules.quietItems(function (s) { return S.cache[s] || []; }, H.NOW).map(function (q) { return q.incidentId; });
    out.cashlessWord = W.t('csCashless', { n: '12,000' });
    out.noAmountWord = InsureWords.say('csNoAmount', { n: 1 }, 1);
    await H.closeAll();
    /* nothing claimed, approved or received: a dash, never 0 */
    H.reset('owner', function (f) { f.claims = f.claims.filter(function (c) { return c.id === 'cl-i3'; }); });
    await H.open('claims', {}, 300);
    out.dashes = H.qa('.in-count-n', H.topEl()).map(function (n) { return n.textContent; });
    await H.closeAll();
    return out;
  });
  assert.deepStrictEqual(r.counts, [['Claimed', '\u20b965,000'], ['Approved', '\u20b940,000'], ['Received', '\u20b930,000']], 'open claims only; cashless not in received');
  assert.ok(r.foots.indexOf(r.cashlessWord) >= 0, 'the cashless line: ' + JSON.stringify(r.foots));
  assert.ok(r.foots.indexOf(r.noAmountWord) >= 0, 'the "no amount yet" line: ' + JSON.stringify(r.foots));
  assert.deepStrictEqual(r.dashes, ['-', '-', '-'], 'nothing written: a dash');
  assert.deepStrictEqual(r.quiet, ['i3']);
  const amber = r.rows.filter((x) => /amber/.test(x.badge)).map((x) => x.id);
  assert.deepStrictEqual(amber, ['i3'], 'the amber badge is the quiet claim\'s, from quietItems: ' + JSON.stringify(r.rows));
  assert.deepStrictEqual(r.rows.map((x) => x.id).sort(), ['i2', 'i3', 'i4', 'i5', 'i6'], 'open and closed rows');
});

/* ---- Money (3) ---- */
const MROW = 'Money: the row is not drawn with no told claim, nor for the office; once one is told it is, for the owner and the supervisor';
check(MROW, async (page) => {
  const r = await page.evaluate(async function () {
    function has() { return App.slotRows('moneyMore', H.ctx()).join('').indexOf(W.t('clRow')) >= 0; }
    var out = {};
    H.reset('owner', function (f) { f.claims = [{ id: 'cl-i1', incidentId: 'i1', note: 'a draft only', updatedAt: H.NOW }]; }); out.ownerDraft = has();
    H.reset('supervisor', function (f) { f.claims = []; }); out.supNone = has();
    H.reset('office'); out.office = has();
    H.reset('owner'); out.owner = has();
    H.reset('supervisor'); out.sup = has();
    out.sub = App.slotRows('moneyMore', H.ctx()).join('');
    out.subWord = InsureWords.say('csCountOpen', { n: 3 }, 3);
    return out;
  });
  assert.deepStrictEqual([r.ownerDraft, r.supNone, r.office], [false, false, false], 'not drawn: ' + JSON.stringify(r));
  assert.deepStrictEqual([r.owner, r.sup], [true, true], 'drawn once a claim is told');
  assert.ok(r.sub.indexOf(r.subWord) >= 0, 'its sub counts the open claims');
});

const MTOT = 'TRIPWIRE: the claims store held back for good, and the Money total still draws';
check(MTOT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    S.cache = {}; X.holdClaims = true;
    var host = document.createElement('div'); document.body.appendChild(host);
    var sc = App.registry().screens.money;
    function draw() { sc.render(host, H.ctx()); }
    X.onRedraw = draw;
    draw();
    await H.sleep(400);
    var tot = H.q('[data-control="money-total"]', host);
    return { total: !!(tot && H.q('.n4-nospend, .k-hero', tot)), skel: !!(tot && H.q('[class*="skel"]', tot)), html: (tot ? tot.innerHTML : host.innerHTML).slice(0, 300) };
  });
  assert.strictEqual(r.total, true, 'the total is drawn: ' + r.html);
  assert.strictEqual(r.skel, false, 'not still loading');
});

/* ---- the draft (4.8, 2.1) ---- */
const KEEP = 'the draft is kept 500 ms after typing, not before, and a sync is asked for';
check(KEEP, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var note = H.q('#cl-note', H.topEl()), k0 = X.kicks;
    note.focus(); H.input(note, 'Rear bumper hit at a signal');
    await H.sleep(300);
    var early = H.stored('i1');
    await H.sleep(400);
    var later = H.stored('i1');
    var out = { early: early ? early.note : null, later: later ? later.note : null, kicked: X.kicks > k0, sub: H.text('.k-row-sub', H.q('[data-cl-r="state"]', H.topEl())) };
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.early, null, 'not kept at 300 ms');
  assert.strictEqual(r.later, 'Rear bumper hit at a signal', 'kept by 700 ms');
  assert.strictEqual(r.kicked, true, 'ClaimRules.kick after the keep');
  assert.ok(/Kept/i.test(r.sub), 'the state says it was kept: ' + r.sub);
});

const CLOSE = 'closing 100 ms after a key asks nothing and the words are on the device; after a failed keep the close asks';
check(CLOSE, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var note = H.q('#cl-note', H.topEl());
    H.input(note, 'Hit while reversing');
    await H.sleep(100);
    var n0 = X.previews.length;
    H.q('.k-close', H.topEl()).click(); await H.sleep(50);
    var out = { asked: H.dialog() };
    await H.sleep(900);
    out.stored = (H.stored('i1') || {}).note || null;
    out.previewsAfter = X.previews.length - n0;
    out.open = !!Kit.sheet.top();
    await H.closeAll();
    /* a keep that fails: said, and the close asks */
    H.reset('owner');
    await H.claim('i1');
    X.failPut = 'claims';
    H.input(H.q('#cl-note', H.topEl()), 'Will not keep');
    await H.sleep(700);
    out.toast = H.toast();
    H.q('.k-close', H.topEl()).click(); await H.sleep(300);
    out.asked2 = H.dialog();
    await H.closeAll();
    out.notSaved = W.t('shNotSaved');
    return out;
  });
  assert.strictEqual(r.asked, null, 'closing asked: ' + r.asked);
  assert.strictEqual(r.open, false, 'the sheet closed');
  assert.strictEqual(r.stored, 'Hit while reversing', 'the words are on the device');
  assert.strictEqual(r.previewsAfter, 0, 'a closed claim asked for a preview');
  assert.ok(r.toast.indexOf(r.notSaved) >= 0, 'the failed keep is said: ' + r.toast);
  assert.ok(r.asked2, 'after a failed keep the close asks');
});

/* ---- Send (4.8) ---- */
const WAIT = 'Send waits for a preview with a digest of the draft shown; a change after it blocks Send until the new one';
check(WAIT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    var release; X.previewHold = new Promise(function (res) { release = res; });
    X.sendAnswer = { ok: false, code: 'server_error' };
    await H.claim('i1');
    var out = { offBefore: H.sendOff() };
    H.send().click(); await H.sleep(100);
    out.sentBefore = X.sends.length;
    X.previewHold = null; release(); await H.sleep(200);
    out.onAfter = !H.sendOff();
    H.input(H.q('#cl-note', H.topEl()), 'changed');
    out.offAfterChange = H.sendOff();
    H.send().click(); await H.sleep(50);
    out.sentWhileStale = X.sends.length;
    await H.sleep(1200);
    out.onAgain = !H.sendOff();
    H.send().click(); await H.sleep(200);
    out.digest = X.sends.length ? X.sends[X.sends.length - 1].digest : null;
    out.lastDigest = X.lastDigest;
    out.lastPreviewNote = X.previews.length ? X.previews[X.previews.length - 1].draft.note : null;
    out.draftNote = X.sends.length ? X.sends[0].draft.note : null;
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.offBefore, true, 'Send is off before a preview');
  assert.strictEqual(r.sentBefore, 0, 'a press before the preview sends nothing');
  assert.strictEqual(r.onAfter, true, 'on once the preview is here');
  assert.strictEqual(r.offAfterChange, true, 'a change blocks Send at once');
  assert.strictEqual(r.sentWhileStale, 0, 'nothing sent on a stale preview');
  assert.strictEqual(r.onAgain, true, 'on again with the new preview');
  assert.strictEqual(r.lastPreviewNote, 'changed', 'the new preview was asked for the draft as typed');
  assert.strictEqual(r.digest, r.lastDigest, 'Send carries the newest digest');
  assert.strictEqual(r.draftNote, 'changed', 'and the draft as typed');
});

/* each row of 4.8's answer table */
const ANSWERS = 'each row of 4.8\'s answer table: sent, already sent, no answer, changed, too large, told another way, deleted, any refusal';
check(ANSWERS, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function press(answer) {
      H.reset('owner');
      X.sendAnswer = answer;
      await H.claim('i1');
      H.input(H.q('#cl-note', H.topEl()), 'Bumper');
      await H.sleep(1100);
      H.send().click(); await H.sleep(400);
      var el = H.topEl();
      return { toast: H.toast(), hero: H.text('.k-hero-label', el), result: H.text('[data-cl-result]', el), gone: H.text('.k-empty-t', el),
               mailOpen: !!H.q('details.cl-more[open]', el), sendOn: !H.sendOff(), stored: H.stored('i1'), body: el ? el.textContent : '' };
    }
    var sentRec = { id: 'cl-i1', incidentId: 'i1', busId: 'b1', sentAt: H.NOW, sentBy: 'u-own', sentTo: ['claims@insurer.example'], sentSubject: 'S', sentBody: 'B', updatedAt: H.NOW };
    out.sent = await press({ ok: true, sent: true, claim: sentRec }); await H.closeAll();
    out.already = await press({ ok: true, sent: true, already: true, sentByName: 'Test Supervisor', sentAt: H.NOW - 60000 }); await H.closeAll();
    out.noanswer = await press({ ok: false, code: 'no_answer' }); await H.closeAll();
    out.changed = await press({ ok: false, code: 'preview_changed', preview: { ok: true, digest: 'dg-new', subject: 'New subject', body: 'New body', mailSet: true, state: 'draft', stoppers: [] } }); await H.closeAll();
    out.big = await press({ ok: false, code: 'too_large', limitMb: 20, items: [{ key: 'inc:0', kind: 'damage', n: 1 }] });
    out.bigRow = H.qa('[data-cl-r="att"] .k-row-sub', H.topEl()).map(function (n) { return n.textContent; }).join('|');
    await H.closeAll();
    out.told = await press({ ok: false, code: 'told_other_way' }); await H.closeAll();
    out.goneA = await press({ ok: false, code: 'incident_gone' }); await H.closeAll();
    out.refused = await press({ ok: false, code: 'smtp_auth' }); await H.closeAll();
    out.w = { sent: W.t('pcSentToast', { insurer: 'Test Insurer One' }), stateSent: W.t('pcStateSent'), already: W.t('pcAlreadySent', { name: 'Test Supervisor', time: InsureWords.time(H.NOW - 60000) }),
              noanswer: W.t('pcNoAnswer'), changed: W.t('pcChanged'), big: W.t('pcTooBig', { mb: 20, names: '' }).slice(0, 12), attBig: W.t('pcAttTooBig'),
              told: W.t('pcFailTold'), gone: W.t('pcGone'), auth: W.t('pcFailAuth') };
    return out;
  });
  const w = r.w;
  assert.ok(r.sent.toast.indexOf(w.sent) >= 0, 'sent: the toast: ' + r.sent.toast);
  assert.strictEqual(r.sent.hero, w.stateSent, 'sent: body B');
  assert.ok(!r.sent.stored || !r.sent.stored.sentAt, 'sent: nothing "sent" was written on the device');
  assert.ok(r.already.toast.indexOf(w.already) >= 0, 'already: ' + r.already.toast);
  assert.strictEqual(r.already.hero, w.stateSent, 'already: sent until the record is here');
  assert.ok((r.noanswer.result || '').indexOf(w.noanswer) >= 0 && r.noanswer.sendOn, 'no answer: said, Send again: ' + JSON.stringify(r.noanswer.result));
  assert.ok((r.changed.result || '').indexOf(w.changed) >= 0 && r.changed.mailOpen && /New body/.test(r.changed.body), 'changed: said, the new mail opened');
  assert.ok(r.big.body.indexOf(w.big) >= 0 && r.bigRow.indexOf(w.attBig) >= 0, 'too large: pcTooBig and the row: ' + r.bigRow);
  assert.ok(r.told.toast.indexOf(w.told) >= 0, 'told another way: ' + r.told.toast);
  assert.strictEqual(r.goneA.gone, w.gone, 'deleted: pcGone');
  assert.ok((r.refused.result || '').indexOf(w.auth) >= 0 && r.refused.stored && r.refused.stored.note === 'Bumper', 'a refusal: its sentence, the draft kept');
});

const CODES = 'every code of 8.4 says its own words (anything else: pcFailUnknown with the code)';
check(CODES, async (page) => {
  const spec = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'));
  const a = spec.indexOf('### 8.4'), b = spec.indexOf('### 8.5'), pairs = [];
  spec.slice(a, b).split('\n').forEach((l) => {
    if (!/^\|/.test(l)) return;
    const cells = l.split('|').slice(1, -1).map((x) => x.trim());
    for (let i = 0; i + 1 < cells.length; i += 2) {
      const code = /^`(\w+)`$/.exec(cells[i]), word = /^`(\w+)`/.exec(cells[i + 1]);
      if (code && word) pairs.push([code[1], word[1]]);
    }
  });
  assert.ok(pairs.length >= 21, 'the 8.4 rows were read: ' + pairs.length);
  const r = await page.evaluate(function (ps) {
    var bad = [];
    /* the whole sentence, placeholders filled, in both languages: many refusals begin with the same words */
    ['en', 'hi'].forEach(function (lang) {
      W.setLang(lang);
      var vals = { address: 'x@y.example', mb: 5, name: 'Test Owner', names: W.t('pcAttPaper'), field: W.t('pcWhat'), words: W.t('pcClosedNot') };
      ps.forEach(function (p) {
        var got = NextClaims.failWords({ code: p[0], address: 'x@y.example', limitMb: 5, byName: 'Test Owner', items: [{ key: 'paper' }], field: 'note' });
        var want = W.t(p[1], vals);
        if (got !== want) bad.push(lang + ' ' + p[0] + ' -> ' + got + ' (wanted ' + p[1] + ': ' + want + ')');
      });
    });
    W.setLang('en');
    ClaimRules.STOP_CODES.forEach(function (c) {
      var res = { code: c, reg: 'R', policy: 'P', insurer: 'I' }, g = NextClaims.failWords(res), sw = NextClaims.stopWords(res);
      if (!sw || g !== W.t('pcFailOther', { words: sw })) bad.push(c + ' -> ' + g);
    });
    return { bad: bad, unk: NextClaims.failWords({ code: 'weird_code' }), unkWant: W.t('pcFailUnknown', { code: 'weird_code' }),
             anon: NextClaims.failWords({ code: 'sending' }), anonWant: W.t('pcFailSendingAnon') };
  }, pairs);
  assert.deepStrictEqual(r.bad, []);
  assert.strictEqual(r.unk, r.unkWant);
  assert.strictEqual(r.anon, r.anonWant, 'sending with no name');
});

const WENT = 'TRIPWIRE: "went, not saved" draws no Send, no Told, no Not claiming, and survives closing and opening again';
check(WENT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    X.sendAnswer = { ok: false, code: 'sent_not_recorded', address: 'claims@insurer.example' };
    await H.claim('i1');
    await H.sleep(300);
    H.send().click(); await H.sleep(400);
    function look() {
      var el = H.topEl(), t = el.textContent || '';
      return { send: !!H.q('[data-control="cl-send"]', el), told: !!H.q('[data-control="cl-told"], [data-act="clTold"]', el), not: !!H.q('[data-act="clNot"], [data-act="clMarkNot"]', el),
               went: t.indexOf(W.t('pcStateWent')) >= 0, line: t.indexOf(W.t('pcWent', { address: 'claims@insurer.example' })) >= 0 };
    }
    var out = { first: look() };
    await H.closeAll();
    await H.claim('i1', 600);
    out.again = look();
    await H.closeAll();
    return out;
  });
  [['first', r.first], ['after closing and opening again', r.again]].forEach(([k, v]) => {
    assert.deepStrictEqual(v, { send: false, told: false, not: false, went: true, line: true }, k + ': ' + JSON.stringify(v));
  });
});

/* ---- signed out (8.4 unauthorized): the way to the PIN pad is drawn beside the words ---- */
const SIGNIN = 'signed out: "Sign in again" is drawn only for unauthorized; pressing it closes the claim, keeps the draft on the device and asks for a sync';
check(SIGNIN, async (page) => {
  const r = await page.evaluate(async function () {
    var out = { drawn: {} };
    async function refuse(code) {
      H.reset('owner');
      X.sendAnswer = { ok: false, code: code };
      await H.claim('i1');
      H.input(H.q('#cl-note', H.topEl()), 'Before the refusal');
      await H.sleep(1100);
      H.send().click(); await H.sleep(400);
      return H.q('[data-act="clSignIn"]', H.topEl());
    }
    var codes = ['smtp_auth', 'server_error', 'no_permission', 'rate_limited', 'unauthorized'], i;
    for (i = 0; i < codes.length; i++) { out.drawn[codes[i]] = !!(await refuse(codes[i])); await H.closeAll(); }
    /* nothing waiting to be kept: the press closes the sheet and kicks a sync */
    var b = await refuse('unauthorized');
    out.word = b ? b.textContent : null;
    await H.sleep(700);
    var k0 = X.kicks;
    b.click(); await H.sleep(500);
    out.closed = !Kit.sheet.top();
    out.kicked = X.kicks > k0;
    out.dialog = H.dialog();
    await H.closeAll();
    /* a change typed just before the press: on the device after it */
    b = await refuse('unauthorized');
    H.input(H.q('#cl-note', H.topEl()), 'Typed after the refusal');
    b = H.q('[data-act="clSignIn"]', H.topEl());
    b.click(); await H.sleep(700);
    out.stored = (H.stored('i1') || {}).note || null;
    out.closed2 = !Kit.sheet.top();
    await H.closeAll();
    out.want = W.t('pcSignIn');
    return out;
  });
  assert.deepStrictEqual(r.drawn, { smtp_auth: false, server_error: false, no_permission: false, rate_limited: false, unauthorized: true }, 'drawn only for unauthorized');
  assert.strictEqual(r.word, r.want, 'its words');
  assert.strictEqual(r.closed, true, 'the press closes the claim');
  assert.strictEqual(r.dialog, null, 'and asks nothing');
  assert.strictEqual(r.kicked, true, 'and asks for a sync, which meets the 401');
  assert.strictEqual(r.closed2, true);
  assert.strictEqual(r.stored, 'Typed after the refusal', 'the draft is on the device');
});

/* ---- a sync (2.3, 4.8) ---- */
const SYNC = 'a sync while he types in "What happened" (the real App._draw and App.onData): the same node, the same cursor, the value';
check(SYNC, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var el = H.topEl(), note = H.q('#cl-note', el);
    note.focus(); H.input(note, 'Hit by a truck');
    await H.sleep(700);
    note.setSelectionRange(3, 3);
    /* another login renames the driver and corrects the chassis: a pull lands, the frame draws and tells the sheets */
    X.stores.drivers[0].name = 'Test Driver Renamed';
    X.stores.buses[0].chassis = 'TESTCH9';
    var app = document.createElement('div'); app.id = 'app'; document.body.appendChild(app);
    var told = 0, off = App.onData(function () { told++; });
    App._draw({}); await H.sleep(400);
    off();
    var out = { told: told, same: H.q('#cl-note', el) === note, active: document.activeElement === note, value: note.value, sel: [note.selectionStart, note.selectionEnd],
                facts: (H.q('[data-cl-r="facts"]', el) || {}).textContent || '' };
    await H.closeAll();
    return out;
  });
  assert.ok(r.told >= 1, 'App.onData was told');
  assert.strictEqual(r.same, true, 'the same textarea node');
  assert.strictEqual(r.active, true, 'the cursor is still in it');
  assert.strictEqual(r.value, 'Hit by a truck');
  assert.deepStrictEqual(r.sel, [3, 3]);
  assert.ok(/Renamed/.test(r.facts) && /TESTCH9/.test(r.facts), 'the read-only facts follow the sync: ' + r.facts);
});

const TOB = 'the stored claim becoming "sent" while he types shows body B';
check(TOB, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var el = H.topEl(), note = H.q('#cl-note', el);
    note.focus(); H.input(note, 'Typing');
    await H.sleep(700);
    var rec = H.stored('i1');
    rec.sentAt = H.NOW; rec.sentBy = 'u-sup'; rec.sentTo = ['claims@insurer.example'];
    var app = document.createElement('div'); app.id = 'app'; document.body.appendChild(app);
    App._draw({}); await H.sleep(400);
    var out = { want: W.t('pcStateSent'), hero: H.text('.k-hero-label', H.topEl()), note: !!H.q('#cl-note', H.topEl()), send: !!H.q('[data-control="cl-send"]', H.topEl()) };
    await H.closeAll();
    return out;
  });
  assert.ok(r.hero && r.hero === r.want, 'body B: ' + JSON.stringify(r));
  assert.strictEqual(r.note, false, 'the draft is gone');
  assert.strictEqual(r.send, false, 'no Send');
});

/* ---- body B (4.8 B, 4.9) ---- */
const BODYB = 'body B: a step opens its sheet; the hint is the first reason in ClaimRules\' order; reject and withdraw close it';
check(BODYB, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.claim('i2');
    out.steps = H.qa('[data-cl-step]', H.topEl()).map(function (n) { return n.getAttribute('data-cl-step'); });
    H.q('[data-cl-step="survey"]', H.topEl()).click(); await H.sleep(600);
    out.title = H.text('.k-sheet-title', H.topEl()); out.titleWant = W.t('pcStepSurvey');
    out.saveCtl = !!H.q('[data-control="cl-step-save"]', H.topEl());
    H.input(H.q('#cs-name', H.topEl()), ''); H.input(H.q('#cs-date', H.topEl()), '');
    out.hint = H.text('.k-sheet-act .k-hint', H.topEl()).replace(/\u00a0/g, '').trim();
    out.hintWant = InsureWords.stepWhy(ClaimRules.stepProblem('survey', { name: '', phone: '', date: '' }, H.NOW));
    out.saveOff = H.q('[data-control="cl-step-save"]', H.topEl()).getAttribute('aria-disabled') === 'true';
    H.input(H.q('#cs-name', H.topEl()), 'Test Surveyor'); H.input(H.q('#cs-date', H.topEl()), H.dayStr(0));
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(700);
    out.survey = (H.stored('i2').survey || {}).name || null;
    await H.closeAll();
    H.reset('owner');
    await H.claim('i2');
    H.q('[data-act="clStep"][data-args="reject"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cs-why', H.topEl()), 'Not covered');
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(700);
    out.reject = H.stored('i2').closed;
    await H.closeAll();
    H.reset('owner');
    await H.claim('i3');
    H.q('[data-act="clStep"][data-args="withdraw"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cs-why', H.topEl()), 'Repaired ourselves');
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(700);
    out.withdraw = H.stored('i3').closed;
    await H.closeAll();
    return out;
  });
  assert.deepStrictEqual(r.steps, ['claimNo', 'survey', 'estimate', 'approved', 'paid'], 'five step rows');
  assert.strictEqual(r.title, r.titleWant, 'the step opens its sheet: ' + r.title);
  assert.strictEqual(r.saveCtl, true);
  assert.ok(r.hintWant && r.hint === r.hintWant, 'the hint is the first reason: "' + r.hint + '" / "' + r.hintWant + '"');
  assert.strictEqual(r.saveOff, true);
  assert.strictEqual(r.survey, 'Test Surveyor', 'the step was saved');
  assert.ok(r.reject && r.reject.how === 'rejected' && r.reject.why === 'Not covered', 'rejected: ' + JSON.stringify(r.reject));
  assert.ok(r.withdraw && r.withdraw.how === 'withdrawn', 'withdrawn: ' + JSON.stringify(r.withdraw));
});

const SETTLE = 'body B: settle is off until paid is written, then one press closes it; reopen follows ClaimRules.mayReopen';
check(SETTLE, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.claim('i3');
    var s = H.q('[data-act="clSettle"]', H.topEl());
    out.offUnpaid = s.getAttribute('aria-disabled') === 'true';
    s.click(); await H.sleep(300);
    out.closedUnpaid = !!H.stored('i3').closed;
    out.toast1 = H.toast();
    await H.closeAll();
    H.reset('owner');
    await H.claim('i2');
    s = H.q('[data-act="clSettle"]', H.topEl());
    out.onPaid = s.getAttribute('aria-disabled') !== 'true';
    s.click(); await H.sleep(500);
    out.settled = (H.stored('i2').closed || {}).how || null;
    out.toast2 = H.toast();
    await H.closeAll();
    H.reset('owner'); await H.claim('i4'); out.ownerSettled = !!H.q('[data-act="clReopen"]', H.topEl()); await H.closeAll();
    H.reset('owner'); await H.claim('i6'); out.ownerNot = !!H.q('[data-act="clReopen"]', H.topEl());
    if (out.ownerNot) { H.q('[data-act="clReopen"]', H.topEl()).click(); await H.sleep(500); }
    out.reopened = H.stored('i6').closed || null;
    await H.closeAll();
    H.reset('supervisor'); await H.claim('i6'); out.supNot = !!H.q('[data-act="clReopen"]', H.topEl()); await H.closeAll();
    out.w = { need: W.t('pcSettleNeedPaid'), closed: W.t('pcClosedToast') };
    return out;
  });
  assert.strictEqual(r.offUnpaid, true, 'off until paid');
  assert.strictEqual(r.closedUnpaid, false, 'a press does not close it');
  assert.ok(r.toast1.indexOf(r.w.need) >= 0, 'and says why: ' + r.toast1);
  assert.strictEqual(r.onPaid, true);
  assert.strictEqual(r.settled, 'settled');
  assert.ok(r.toast2.indexOf(r.w.closed) >= 0, 'toast: ' + r.toast2);
  assert.strictEqual(r.ownerSettled, true, 'the owner may reopen a settled claim');
  assert.strictEqual(r.ownerNot, true, 'the owner may reopen "not claimed"');
  assert.strictEqual(r.reopened, null, 'reopened: ' + JSON.stringify(r.reopened));
  assert.strictEqual(r.supNot, false, 'the supervisor may not');
});

/* ---- told another way, not claiming (4.10, 4.11) ---- */
const SMALL = 'told another way and not claiming: written through ClaimRules, the owner marks, the supervisor suggests';
check(SMALL, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.claim('i1');
    H.q('[data-control="cl-told"]', H.topEl()).click(); await H.sleep(600);
    out.toldOff = H.q('[data-control="cl-told-save"]', H.topEl()).getAttribute('aria-disabled') === 'true';
    H.q('[data-act="clHow"][data-args="phone"]', H.topEl()).click();
    H.input(H.q('#ct-ref', H.topEl()), 'TESTREF-9');
    H.q('[data-control="cl-told-save"]', H.topEl()).click(); await H.sleep(900);
    var t = H.stored('i1') || {};
    out.told = { how: t.toldHow, ref: t.toldRef, at: typeof t.toldOtherWayAt === 'number' };
    out.toldToast = H.toast();
    out.heroAfter = H.text('.k-hero-label', H.topEl());
    await H.closeAll();
    H.reset('owner');
    await H.claim('i1');
    H.q('[data-act="clNot"]', H.topEl()).click(); await H.sleep(600);
    out.markCtl = !!H.q('[data-control="cl-not-mark"]', H.topEl());
    H.input(H.q('#cn-why', H.topEl()), 'Too small');
    H.q('[data-control="cl-not-mark"]', H.topEl()).click(); await H.sleep(700);
    out.mark = (H.stored('i1') || {}).closed || null;
    await H.closeAll();
    H.reset('supervisor');
    await H.claim('i1');
    H.q('[data-act="clNot"]', H.topEl()).click(); await H.sleep(600);
    out.suggestCtl = !!H.q('[data-control="cl-not-suggest"]', H.topEl());
    H.input(H.q('#cn-why', H.topEl()), 'Driver paid');
    H.q('[data-control="cl-not-suggest"]', H.topEl()).click(); await H.sleep(700);
    var sg = H.stored('i1') || {};
    out.suggest = { s: sg.notClaimSuggest ? sg.notClaimSuggest.why : null, closed: !!sg.closed };
    await H.closeAll();
    out.w = { told: W.t('pcToldSaved'), hero: W.t('pcStateTold') };
    return out;
  });
  assert.strictEqual(r.toldOff, true, 'Save is off until "how" is chosen');
  assert.deepStrictEqual(r.told, { how: 'phone', ref: 'TESTREF-9', at: true });
  assert.ok(r.toldToast.indexOf(r.w.told) >= 0, r.toldToast);
  assert.strictEqual(r.heroAfter, r.w.hero, 'the claim is drawn again as told');
  assert.strictEqual(r.markCtl, true);
  assert.ok(r.mark && r.mark.how === 'notclaimed' && r.mark.why === 'Too small', 'marked: ' + JSON.stringify(r.mark));
  assert.strictEqual(r.suggestCtl, true);
  assert.deepStrictEqual(r.suggest, { s: 'Driver paid', closed: false }, 'suggested, not closed');
});

/* ---- 2.7, 2.3, section 5 ---- */
const RF = 'a device read that fails, or a store Cache could not read, is "could not read" with a way to try again (never "gone"), in the list, the claim and a step';
check(RF, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function one(name, args, key, cacheOnly) {
      H.reset('owner');
      if (cacheOnly) X.unread = ['claims']; else X.failRead = true;
      await H.open(name, args, 450);
      var el = H.topEl();
      out[key] = { err: (el.textContent || '').indexOf(W.t('csReadFail')) >= 0, retry: !!H.q('[data-act="clRetry"]', el), gone: (el.textContent || '').indexOf(W.t('pcGone')) >= 0 };
      X.failRead = false; X.unread = [];
      var b = H.q('[data-act="clRetry"]', el);
      if (b) { b.click(); await H.sleep(450); }
      out[key].after = (H.topEl().textContent || '').indexOf(W.t('csReadFail')) < 0;
      await H.closeAll();
    }
    await one('claims', {}, 'list');
    await one('claim', { incidentId: 'i1' }, 'claim');
    await one('claimStep', { incidentId: 'i2', step: 'estimate' }, 'step');
    await one('claim', { incidentId: 'i1' }, 'claimUnread', true);
    await one('claimStep', { incidentId: 'i2', step: 'estimate' }, 'stepUnread', true);
    return out;
  });
  ['list', 'claim', 'step', 'claimUnread', 'stepUnread'].forEach((k) => assert.deepStrictEqual(r[k], { err: true, retry: true, gone: false, after: true }, k + ': ' + JSON.stringify(r[k])));
});

const TWICE = 'onOpen run a second time on the same handle: one keep per change, one photo per choice (listeners do not stack)';
check(TWICE, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    var h = await H.claim('i1');
    var spec2 = App.registry().sheets.claim({ incidentId: 'i1' }, H.ctx());
    spec2.onOpen(h); await H.sleep(500);
    X.puts = [];
    H.input(H.q('#cl-note', H.topEl()), 'Once');
    await H.sleep(900);
    var n = X.puts.filter(function (p) { return p.store === 'claims'; }).length;
    var inp = H.q('#cl-photo', H.topEl()), dt = new DataTransfer();
    dt.items.add(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
    inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
    await H.sleep(600);
    var photos = ((H.stored('i1') || {}).photos || []).length;
    await H.closeAll();
    return { puts: n, photos: photos };
  });
  assert.strictEqual(r.puts, 1, 'claims written ' + r.puts + ' times for one change');
  assert.strictEqual(r.photos, 1, 'one photo chosen, ' + r.photos + ' kept');
});

/* 2.1 and 9: no confirm after a save. A real choice fires `input` and then `change` (Chrome); the older checks sent only `change`. */
const SAVED = 'a photo added, or the insurer chosen, is saved and not typed: after `input` then `change`, closing asks nothing';
check(SAVED, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function closeAsk() {
      var res = { dirty: Kit.sheet.top().dirty() };
      H.q('.k-close', H.topEl()).click(); await H.sleep(350);
      res.asked = !!document.querySelector('.k-dialog');
      res.open = !!Kit.sheet.top();
      await H.closeAll();
      return res;
    }
    H.reset('owner');
    var h = await H.claim('i1');
    var inp = H.q('#cl-photo', H.topEl()), dt = new DataTransfer();
    dt.items.add(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
    inp.files = dt.files;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    await H.sleep(700);
    out.photoKept = ((H.stored('i1') || {}).photos || []).length;
    out.photo = await closeAsk();
    H.reset('owner', function (f) { f.meta[0].policyInsurer = {}; });
    await H.claim('i1');
    var sel = H.q('#cl-ins', H.topEl());
    out.hasSelect = !!sel;
    if (sel) {
      sel.value = 'ins-c1';
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await H.sleep(700);
      out.linked = H.q('#cl-ins', H.topEl()) === null;
      out.insurer = await closeAsk();
    }
    return out;
  });
  assert.strictEqual(r.photoKept, 1, 'the photo was kept on the device: ' + r.photoKept);
  assert.strictEqual(r.hasSelect, true, 'the insurer select is drawn for a policy with no insurer');
  assert.strictEqual(r.linked, true, 'the choice was saved: the select is gone');
  assert.deepStrictEqual(r.photo, { dirty: false, asked: false, open: false }, 'photo: ' + JSON.stringify(r.photo));
  assert.deepStrictEqual(r.insurer, { dirty: false, asked: false, open: false }, 'insurer: ' + JSON.stringify(r.insurer));
});

const CAPS = 'every act that writes tests its capability again: a login without it writes nothing and sends nothing';
check(CAPS, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    function drop() { S.user = H.USERS.driver; }
    H.reset('owner'); await H.claim('i1'); await H.sleep(300);
    drop();
    H.input(H.q('#cl-note', H.topEl()), 'No right');
    await H.sleep(800);
    out.keep = !!H.stored('i1');
    out.toast = H.toast();
    await H.closeAll();
    H.reset('owner'); await H.claim('i1'); await H.sleep(300);
    X.sendAnswer = { ok: true, sent: true };
    var b = H.send(); drop(); b.click(); await H.sleep(300);
    out.sends = X.sends.length;
    await H.closeAll();
    H.reset('owner'); await H.claim('i2');
    H.q('[data-cl-step="claimNo"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cs-no', H.topEl()), 'TESTCLAIM-1'); drop();
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(500);
    out.claimNo = H.stored('i2').claimNo || null;
    await H.closeAll();
    H.reset('owner'); await H.claim('i2');
    var st = H.q('[data-act="clSettle"]', H.topEl()); drop(); st.click(); await H.sleep(400);
    out.settle = !!H.stored('i2').closed;
    await H.closeAll();
    H.reset('owner'); await H.claim('i1');
    H.q('[data-act="clNot"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cn-why', H.topEl()), 'x'); drop();
    H.q('[data-control="cl-not-mark"]', H.topEl()).click(); await H.sleep(500);
    out.not = !!(H.stored('i1') || {}).closed;
    await H.closeAll();
    out.noOpen = W.t('shNoOpen');
    return out;
  });
  assert.strictEqual(r.keep, false, 'a draft was kept');
  assert.ok(r.toast.indexOf(r.noOpen) >= 0, 'and it said so: ' + r.toast);
  assert.strictEqual(r.sends, 0, 'a claim was sent');
  assert.strictEqual(r.claimNo, null, 'a claim number was written');
  assert.strictEqual(r.settle, false, 'a claim was settled');
  assert.strictEqual(r.not, false, 'a claim was marked not claimed');
});

const CTL = 'every control id section 5 gives these sheets is in the body the sheet draws, and is declared to App';
check(CTL, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function one(key, name, args, ctl, role) {
      H.reset(role || 'owner'); await H.open(name, args, 450);
      out[key] = !!H.q('[data-control="' + ctl + '"]', H.topEl());
      await H.closeAll();
    }
    await one('row', 'claims', {}, 'cl-row');
    await one('send', 'claim', { incidentId: 'i1' }, 'cl-send');
    await one('told', 'claim', { incidentId: 'i1' }, 'cl-told');
    await one('step', 'claimStep', { incidentId: 'i2', step: 'estimate' }, 'cl-step-save');
    await one('toldSave', 'claimTold', { incidentId: 'i1' }, 'cl-told-save');
    await one('mark', 'claimNot', { incidentId: 'i1' }, 'cl-not-mark');
    await one('suggest', 'claimNot', { incidentId: 'i1' }, 'cl-not-suggest', 'supervisor');
    out.declared = JSON.stringify(App.controls());
    return out;
  });
  ['row', 'send', 'told', 'step', 'toldSave', 'mark', 'suggest'].forEach((k) => assert.strictEqual(r[k], true, k + ': its control id is not in the body'));
  ['cl-row', 'cl-send', 'cl-told', 'cl-step-save', 'cl-told-save', 'cl-not-mark', 'cl-not-suggest'].forEach((id) => assert.ok(r.declared.indexOf('"' + id + '"') >= 0, id + ' is declared'));
});

/* ---- words, and the rules not restated ---- */
const WORDS = 'words: every row of the spec\'s 8.3 and the claims rows of 8.7 are registered, English and Hindi, as written';
check(WORDS, async (page) => {
  const spec = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'));
  const a = spec.indexOf('### 8.3'), b = spec.indexOf('### 8.4'), c = spec.indexOf('### 8.7');
  const rows = [];
  spec.slice(a, b).split('\n').forEach((l) => { const m = /^\| `(\w+)`( new)? \| (.*) \| (.*) \|$/.exec(l); if (m) rows.push([m[1], m[3], m[4]]); });
  spec.slice(c).split('\n').forEach((l) => { const m = /^\| sheets\/claims\.js \| `(\w+)` \| (.*) \| (.*) \|$/.exec(l); if (m) rows.push([m[1], m[2], m[3]]); });
  assert.ok(rows.length > 150, 'the spec rows were read: ' + rows.length);
  const r = await page.evaluate(function (rs) {
    var all = W.all(), lack = [], wrongEn = [], wrongHi = [];
    rs.forEach(function (x) {
      var w = all[x[0]];
      if (!w) { lack.push(x[0]); return; }
      if (w.en !== x[1]) wrongEn.push(x[0] + ': ' + w.en);
      if (w.hi !== x[2]) wrongHi.push(x[0]);
    });
    return { lack: lack, wrongEn: wrongEn, wrongHi: wrongHi };
  }, rows);
  assert.deepStrictEqual(r.lack, [], 'in the spec and not registered');
  assert.deepStrictEqual(r.wrongEn, [], 'English differs from the spec row');
  assert.deepStrictEqual(r.wrongHi, [], 'Hindi differs from the spec row');
});

const ASKED = 'words: every id claims.js asks W.t or say for is registered with English and Hindi';
check(ASKED, async (page) => {
  const asked = {};
  (SRC_CLAIMS.match(/\b(?:t|say)\('(\w+)'/g) || []).forEach((m) => { asked[/'(\w+)'/.exec(m)[1]] = true; });
  const list = Object.keys(asked);
  assert.ok(list.length > 100, 'ids found: ' + list.length);
  const r = await page.evaluate(function (a) {
    var all = W.all(), lack = [], noHi = [];
    a.forEach(function (id) { if (!all[id]) lack.push(id); else if (!all[id].hi) noHi.push(id); });
    return { lack: lack, noHi: noHi };
  }, list);
  assert.deepStrictEqual(r.lack, [], 'asked for and not registered');
  assert.deepStrictEqual(r.noHi, [], 'registered without Hindi');
});

const STATIC = 'claims.js restates no rule and carries no colour, emoji, date sum or document href (spec 9); money.js only gained the line';
check(STATIC, async () => {
  const code = SRC_CLAIMS.split('\n').filter((l) => !/^\s*(\/\*|\*|\/\/)/.test(l) && !/^\s+\w+: \{ en: '/.test(l)).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/[ ;]\/\/[^\n]*/g, '').replace(/icon\('[\w-]+', \d+\)/g, 'icon()');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(code.replace(/&#\d+;/g, '')), 'a hex colour');
  assert.ok(!/rgba?\(|hsla?\(|oklch|color-mix/.test(code), 'a colour function');
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(code), 'an emoji');
  assert.ok(!/86400000|3600000|getTime\(|setDate\(|setHours\(/.test(code), 'a date sum');
  const nums = code.match(/[^\w.]\b(14|45|48|60)\b/g) || [];
  assert.deepStrictEqual(nums, [], 'a rule\'s number restated');
  const hrefs = code.match(/href="[^"']*/g) || [];
  assert.ok(hrefs.every((h) => /href="tel:/.test(h)), 'only a tel: href: ' + hrefs.join(', '));
  const money = read(path.join(ROOT, MO));
  assert.strictEqual((money.match(/'claims'/g) || []).length, 1, 'money.js names the claims store once');
});

/* ===================================================================================================== run */

async function main() {
  const browser = await launch();
  let fails = 0;
  try {
    const results = await runSuite(browser, null);
    results.forEach((x) => { if (x.ok) console.log('  ok  ' + x.name); else { fails++; console.log(' FAIL ' + x.name + '\n        ' + x.msg); } });
    if (!fails && process.env.CL_NO_MUTANTS !== '1') {
      for (const m of MUTANTS) {
        let res;
        try { res = await runSuite(browser, m, m.red); } catch (e) { fails++; console.log(' FAIL mutant "' + m.name + '": ' + e.message); continue; }
        const red = res.filter((x) => !x.ok).map((x) => x.name);
        if (red.indexOf(m.red) >= 0) console.log('  ok  mutant "' + m.name + '" turns "' + m.red.slice(0, 50) + '..." red');
        else { fails++; console.log(' FAIL mutant "' + m.name + '" did not turn "' + m.red + '" red (red: ' + (red.join(' | ') || 'none') + ')'); }
      }
    }
  } finally { await browser.close(); }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

const MUTANTS = [
  { name: 'a closed claim counts in the totals', file: CL, from: 'if (open) {\n        var lw', to: 'if (true) {\n        var lw', red: LIST },
  { name: 'cashless counts as received', file: CL, from: "add('received', a.received);", to: "add('received', a.received === null ? a.cashless : a.received);", red: LIST },
  { name: 'nothing is drawn as 0', file: CL, from: "esc(n === null ? '-' : money(n))", to: 'esc(money(n || 0))', red: LIST },
  { name: 'the quiet badge is not from quietItems', file: CL, from: "r.quiet ? 'amber' : 'grey'", to: "r.days > 0 ? 'amber' : 'grey'", red: LIST },
  { name: 'the Money row is drawn with no told claim', file: CL, from: " && (CR().isOpen(claims[i]) || CR().isClosed(claims[i]))) return W.t('clRow');", to: ") return W.t('clRow');", red: MROW },
  { name: 'the Money total waits for the claims store', file: MO, from: "u.ensureLoaded(ctx, names);\n    if (ctx.can('logIncident')) u.ensureLoaded(ctx, ['claims']);", to: "u.ensureLoaded(ctx, names.concat(['claims']));", red: MTOT },
  { name: 'the draft is kept at once', file: CL, from: 'var KEEP_MS = 500,', to: 'var KEEP_MS = 10,', red: KEEP },
  { name: 'a keep does not kick a sync', file: CL, from: 'if (rec) { c.claim = rec; c.keptAt = rec.updatedAt; C.kick(); }', to: 'if (rec) { c.claim = rec; c.keptAt = rec.updatedAt; }', red: KEEP },
  { name: 'closing drops a keep that is waiting', file: CL, from: 'if (c.t.keep) { clearTimeout(c.t.keep); c.t.keep = null; keepNow(c); }\n        c.closed = true;', to: 'c.closed = true;', red: CLOSE },
  { name: 'a failed keep leaves the sheet clean', file: CL, from: 'c.marking = true; markDirty(el); c.marking = false;', to: '', red: CLOSE },
  { name: 'Send does not wait for the newest preview', file: CL, from: 'stale: (c.pgen || 0) !== (c.gen || 0) };', to: 'stale: false };', red: WAIT },
  { name: 'a sent claim shows no body B until the record is here', file: CL, from: "if (r && r.kind === 'sent' && !(c.claim && CR().stateOf(c.claim) !== 'draft')) return r.claim ? 'told' : 'sending';", to: '', red: ANSWERS },
  { name: 'no answer is drawn as "went"', file: CL, from: "if (code === 'no_answer') results[incId] = { kind: 'noanswer' };", to: "if (code === 'no_answer') results[incId] = { kind: 'went', address: '' };", red: ANSWERS },
  { name: 'the changed mail is not opened', file: CL, from: 'c.mailOpen = true;', to: '', red: ANSWERS },
  { name: 'a refusal code says the unknown words', file: CL, from: "case 'smtp_auth': return W.t('pcFailAuth');", to: '', red: CODES },
  { name: 'two refusal codes say each other\'s words', file: CL, from: "case 'smtp_auth': return W.t('pcFailAuth');", to: "case 'smtp_auth': return W.t('pcFailReach');", red: CODES },
  { name: 'a stop code is not said as its stop', file: CL, from: "if (CR().STOP_CODES.indexOf(code) >= 0) return W.t('pcFailOther', { words: stopWords(res) });", to: '', red: CODES },
  { name: 'Told is drawn after it went', file: CL, from: "var K = Kt(), C = CR(), rows = [], busy = !!inFlight[c.incId];\n    if (went(c)) return '';", to: 'var K = Kt(), C = CR(), rows = [], busy = !!inFlight[c.incId];', red: WENT },
  { name: '"went" is forgotten on opening again', file: CL, from: 'c.closed = false; c.h = h; c.lastBody', to: 'c.closed = false; delete results[incId]; c.h = h; c.lastBody', red: WENT },
  { name: 'sign in is drawn for every refusal', file: CL, from: "if (r.code === 'unauthorized') line +=", to: 'if (true) line +=', red: SIGNIN },
  { name: 'sign in does not close the claim', file: CL, from: 'function () { h.close(); C.kick(); });', to: 'function () { C.kick(); });', red: SIGNIN },
  { name: 'sign in asks for no sync', file: CL, from: 'function () { h.close(); C.kick(); });', to: 'function () { h.close(); });', red: SIGNIN },
  { name: 'sign in drops the change waiting to be kept', file: CL, from: 'function () { h.close(); C.kick(); });', to: 'function () { clearTimeout(c.t.keep); c.t.keep = null; h.close(); C.kick(); });', red: SIGNIN },
  { name: 'a sync redraws "What happened"', file: CL, from: "paint(['state', 'suggest', 'stop', 'to', 'att', 'facts', 'mail', 'other', 'foot'], true);", to: "paint(['state', 'suggest', 'stop', 'to', 'what', 'att', 'facts', 'mail', 'other', 'foot'], true);", red: SYNC },
  { name: 'a sync redraws the whole draft', file: CL, from: "paint(['state', 'suggest', 'stop', 'to', 'att', 'facts', 'mail', 'other', 'foot'], true);", to: "c.lastBody = ''; drawAll();", red: SYNC },
  { name: 'a stored claim turned sent is drawn as a draft', file: CL, from: "if (c.kind !== 'draft' || kindOf(c) !== 'draft' || c.fail) { drawAll(); return; }", to: "if (c.kind !== 'draft' || c.fail) { drawAll(); return; }", red: TOB },
  { name: 'the step hint is never the rule\'s reason', file: CL, from: "setPrimary(el, p !== null, p ? IW().stepWhy(p) : '');", to: "setPrimary(el, p !== null, '');", red: BODYB },
  { name: 'reject closes as withdrawn', file: CL, from: "step === 'reject' ? 'rejected' : 'withdrawn'", to: "'withdrawn'", red: BODYB },
  { name: 'settle is on before paid', file: CL, from: "paid ? settle : offRow(settle, W.t('pcSettleNeedPaid'))", to: 'settle', red: SETTLE },
  { name: '"not claimed" can be reopened by anyone', file: CL, from: "if (canNow('notClaim') && C.mayReopen(cl))", to: 'if (true)', red: SETTLE },
  { name: 'told another way drops the reference', file: CL, from: "return { how: v.how, ref: val(el, 'ct-ref'),", to: "return { how: v.how, ref: '',", red: SMALL },
  { name: 'the supervisor marks instead of suggesting', file: CL, from: "var mode = ctx.can('notClaim') ? 'mark' : (ctx.can('suggestNotClaim') ? 'suggest' : null);", to: "var mode = 'mark';", red: SMALL },
  { name: 'the claim read failure is drawn as gone', file: CL, from: "if (unread(['claims', 'incidents', 'buses', 'meta'])) throw new Error('unread');", to: '', red: RF },
  { name: 'the read failure has no retry act', file: CL, from: "return Kt().error({ title: W.t('csReadFail'), act: 'clRetry' });", to: "return Kt().error({ title: W.t('csReadFail') });", red: RF },
  { name: 'the list read failure is drawn as an empty list', file: CL, from: "if (unread(['claims'])) { setSub(el, ' '); paint(failHtml()); return; }", to: '', red: RF },
  { name: 'listeners stack on a second onOpen', file: CL, from: 'if (!m[key]) {', to: 'if (true) {', red: TWICE },
  { name: 'the photo box counts as typing', file: CL, from: 'id="cl-photo" type="file" data-k-saved', to: 'id="cl-photo" type="file"', red: SAVED },
  { name: 'the insurer select counts as typing', file: CL, from: 'id="cl-ins" data-k-saved', to: 'id="cl-ins"', red: SAVED },
  { name: 'a write does not test the capability again', file: CL, from: "if (!ok) Kt().toast(W.t('shNoOpen'));\n    return ok;", to: 'return true;', red: CAPS },
  { name: 'a control id is not in the body', file: CL, from: "act: 'clSend', control: 'cl-send'", to: "act: 'clSend', control: 'cl-sendx'", red: CTL },
  { name: 'a Hindi word differs from the spec', file: CL, from: "adPl_claim: { en: 'One claim', hi: 'एक क्लेम' }", to: "adPl_claim: { en: 'One claim', hi: 'क्लेम' }", red: WORDS },
  { name: 'a word is asked for and not registered', file: CL, from: "W.t('pcStopTitle')", to: "W.t('pcStopTitleX')", red: ASKED },
  { name: 'a rule\'s number is restated', file: CL, from: 'var CLOSED_ROWS = 20,', to: 'var QUIET = 14, CLOSED_ROWS = 20,', red: STATIC }
];
main().catch((e) => { console.log(' FAIL ' + (e && e.stack || e)); process.exit(1); });
