/* Tests for slice 1 (Insurance) of Saathi Next: next/screens/insurance.js (the list, NextInsurance) and next/sheets/insurance.js (the
 * walk, the policy, the form, in hand or not on the road, the document).
 * Run: node test_next_insurance.js   (drives a real Chrome over next_cdp.js on a page it builds itself: no server, no port. It
 *      needs the chrome the other next suites need. INS_NO_MUTANTS=1 skips the mutant pass below.)
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 11.2, 2.3, 2.4, 2.6, 4.1 to 4.6, 5.
 *
 * WHAT IT HOLDS (spec 11.2; the names are the ones in the output):
 *   number()      null before a pull, with an unread store, with no buses; expired plus none after. TRIPWIRE: a store marked unread
 *                 draws no 0 anywhere (screen, sheet, the Fleet row)
 *   the list      the sections in the spec's order, the sixth outside the counts; the unlisted group only for addBus
 *   the walk      only the four fields are carried; a bus filled meanwhile is passed over, with the name; skip twice; Enter saves from
 *                 each field, not while composing and not held down; Stop asks nothing after three saves, and asks in the walk's own
 *                 words after a number was typed
 *   the form      each reason as the hint, in Insure's order; the office never sees "A new insurer"; nothing from last year is filled in
 *   a sync        during the walk: the same form node, the cursor where it was, the list behind not drawn; on the list: the search box
 *                 is the same node, with what was typed
 *   the policy    each state's hero; a refused save as the office (two buttons) and as the owner (one, and "still shows what you
 *                 entered"); letting go is off offline, entering again is not
 *   section 5     every control id the spec gives these sheets is in the body they draw
 *   words, rules  every word id used is registered in English and Hindi; the 8.2 table is what is registered; no rule, colour, emoji
 *                 or document href is in the two files
 *
 * EVERY CHECK WAS SHOWN RED. At the foot of this file MUTANTS is a table: each row breaks one line of one source (in memory, the file
 * on disk is never touched), names the check that must go red, and the run asserts that it does. A mutant whose `from` text is no
 * longer in the source is itself a failure (the check it guarded would then be decoration). They run after the checks, in the same
 * Chrome, unless INS_NO_MUTANTS=1. Chrome is started the way test_next_s5.js does; on Windows the process guard (a /bin/sh
 * watcher) cannot start, so it is switched off there and the browser is closed by this file. */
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

const SOURCES = [
  ['next/words.js'], ['next/icons.js'], ['next/kit.js'], ['next/app.js'], ['v2/fmt.js'], ['v2/caps.js'], ['v2/seats.js'],
  ['v2/claimrules.js'], ['v2/insure.js'], ['next/insurewords.js'], ['next/screens/insurance.js'], ['next/sheets/insurance.js']
];
const STYLES = ['tokens.css', 'kit.css', 'frame.css', 'sheets/sheets.css', 'sheets/insurance.css', 'sheets/passes.css', 'screens/floor.css', 'screens/owner.css'];

function sourcesWith(mutant) {
  return SOURCES.map(([f]) => {
    let s = read(path.join(ROOT, f)).replace(/\r\n/g, '\n');
    if (mutant && mutant.file === f) {
      if (s.indexOf(mutant.from) < 0) throw new Error('mutant "' + mutant.name + '": its `from` text is not in ' + f + ' any more');
      s = s.replace(mutant.from, () => mutant.to);
    }
    return s;
  });
}

/* ===================================================================================================== the page */

/* Run in the page, once, after the sources: a device with a few synthetic buses (no real registration, person, policy or insurer) and the
   stand-ins for what the app has (DB, Sync, Cache, S). `H` is what each check drives it with. */
const PAGE = function () {
  var NOW = new Date(2026, 11, 17, 12, 0).getTime(), DAY = 86400000;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayStr(off) { var d = new Date(NOW + off * DAY); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var X = { stores: {}, unread: [], sync: null, pending: {}, refused: [], discarded: [], kicks: 0, saves: 0, putMany: 0, uploads: [] };
  window.X = X;
  window.S = { user: null, route: null, cache: {} };
  W.register({ rtBusGone: { en: 'This bus is no longer on the register', hi: 'यह बस अब रजिस्टर में नहीं है' } });
  window.NextJob = { shrink: function (file) { return Promise.resolve('data:image/jpeg;base64,AAAA'); } };
  function keyOf(store, o) { return store === 'meta' ? (o.key || o.id) : o.id; }
  function upsert(store, o) {
    var l = X.stores[store] = X.stores[store] || [], i;
    for (i = 0; i < l.length; i++) if (keyOf(store, l[i]) === keyOf(store, o)) { l[i] = JSON.parse(JSON.stringify(o)); return; }
    l.push(JSON.parse(JSON.stringify(o)));
  }
  window.DB = {
    all: function (s) { if (X.failRead) return Promise.reject(new Error('read failed')); return Promise.resolve((X.stores[s] || []).slice()); },
    get: function (s, id) { if (X.failRead) return Promise.reject(new Error('read failed')); var l = X.stores[s] || [], i; for (i = 0; i < l.length; i++) if (keyOf(s, l[i]) === id) return Promise.resolve(l[i]); return Promise.resolve(null); },
    put: function (s, o) { upsert(s, o); return Promise.resolve(o); },
    putMany: function (entries) { X.putMany++; entries.forEach(function (e) { upsert(e.store, e.obj); }); return Promise.resolve(); },
    putRaw: function (s, o) { upsert(s, o); return Promise.resolve(); }, gen: function () { return 1; }
  };
  window.Cache = {
    load: function (names) { names.forEach(function (n) { if (X.unread.indexOf(n) < 0) S.cache[n] = (X.stores[n] || []).slice(); }); return Promise.resolve(); },
    unread: function () { return X.failRead ? ['buses', 'policies', 'meta'] : X.unread.slice(); }
  };
  window.Sync = {
    info: function () { return X.sync; }, now: function () { return NOW; }, kick: function () { X.kicks++; },
    pendingIds: function (s) { return X.pending[s] || []; }, refused: function () { return X.refused.slice(); },
    discard: function (k) { X.discarded.push(k); X.refused = X.refused.filter(function (r) { return r.key !== k; }); return Promise.resolve(true); },
    photoRefused: function () { return ''; }, uploadError: function () { return ''; }, markTaken: function () {}, queuePhoto: function () {},
    uploadPhoto: function (d) { X.uploads.push(d); return Promise.resolve('/uploads/t-' + X.uploads.length + '.jpg'); },
    insuranceActive: function () { return Promise.resolve({ offline: true }); }
  };

  function bus(id, n, o) {
    var b = { id: id, regNo: 'ZZ01 TA 000' + n, model: 'Test Model', company: 'Test Make', docs: [] };
    for (var k in (o || {})) b[k] = o[k];
    return b;
  }
  function paper(number, off) { return { type: 'Insurance', number: number, expiry: Insure.msOf(dayStr(off)) }; }
  function rec(busId, number, off, more) {
    var r = { id: 'po-' + busId + '-' + dayStr(off), kind: 'policy', busId: busId, number: number, start: dayStr(off - 364), expiry: dayStr(off), premium: 5000, idv: 100000, cover: 'comp', pdf: [], how: 'add' };
    for (var k in (more || {})) r[k] = more[k];
    return r;
  }

  /* the fixture: b1 expired, b2 none, b3 soon (10 days), b4 insured, b5 off the road, b6 and b7 none, b8 not seen in 30 days.
     The walk visits b1, b2, b6, b7 (expired first, then none, each by registration). One bus is running and not in the list. */
  function fixture() {
    var buses = [bus('b1', 1, { docs: [paper('TESTPOL-B1', -400)], docsFolderId: 'TESTFOLDER1' }), bus('b2', 2), bus('b3', 3, { docs: [paper('TESTPOL-B3', 10)] }),
      bus('b4', 4, { docs: [paper('TESTPOL-B4', 200)] }), bus('b5', 5), bus('b6', 6), bus('b7', 7), bus('b8', 8)];
    var policies = [rec('b1', 'TESTPOL-B1', -400), rec('b3', 'TESTPOL-B3', 10, { enteredBy: 'u-oth', enteredAt: NOW - 3600000 }),
      rec('b4', 'TESTPOL-B4', 200, { pdf: ['/uploads/t4.pdf'] }),
      { id: 'off-b5', kind: 'off', busId: 'b5', on: true, reason: 'sold', by: 'u-oth', at: NOW - 86400000 }];
    var act = { key: 'insActive', id: 'insActive', asOf: NOW, at: NOW, buses: ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'].map(function (id) { return { busId: id, reg: '' }; }).concat([{ busId: null, reg: 'ZZ01 TA 0099' }]) };
    var garage = { id: 'garage', key: 'garage', insurers: [{ id: 'ins-t1', name: 'Test Insurer One', email: '', cc: '', hours: '' }, { id: 'ins-t2', name: 'Test Insurer Two', email: '', cc: '', hours: '' }], policyInsurer: {} };
    var users = [{ id: 'u-off', name: 'Test Office', role: 'office' }, { id: 'u-own', name: 'Test Owner', role: 'owner' }, { id: 'u-oth', name: 'Test Other', role: 'office' }];
    return { buses: buses, policies: policies, meta: [act, garage], users: users, drivers: [] };
  }
  var USERS = { office: { id: 'u-off', name: 'Test Office', role: 'office' }, owner: { id: 'u-own', name: 'Test Owner', role: 'owner' }, supervisor: { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' } };

  var H = window.H = {
    NOW: NOW, dayStr: dayStr, fixture: fixture, rec: rec, paper: paper, bus: bus,
    sleep: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
    /* a clean device: role, language, the fixture, everything read (mutate(f) may change the fixture first) */
    reset: function (role, mutate) {
      var all = Array.prototype.slice.call(document.querySelectorAll('.k-sheet, .k-scrim, .k-dialog, .k-toast, .t-host'));
      all.forEach(function (n) { n.parentNode && n.parentNode.removeChild(n); });
      while (Kit.sheet.top()) { Kit.sheet.close(); }
      document.body.innerHTML = '';
      document.body.className = '';
      W.setLang('en');
      var f = fixture();
      if (mutate) mutate(f);
      X.failRead = false; X.stores = f; X.unread = []; X.pending = {}; X.refused = []; X.discarded = []; X.kicks = 0; X.putMany = 0; X.uploads = [];
      X.sync = { status: 'online', lastSyncAt: NOW - 1000, lastRev: 1, tableMax: 1 };
      S.user = USERS[role || 'office']; S.route = null; S.cache = {};
      Insure._reset();
      ['buses', 'policies', 'meta', 'users', 'drivers'].forEach(function (n) { S.cache[n] = (X.stores[n] || []).slice(); });
      return role;
    },
    ctx: function () { return App.context(false); },
    top: function () { return Kit.sheet.top(); },
    topEl: function () { var t = Kit.sheet.top(); return t ? t.el : null; },
    q: function (sel, el) { return (el || document).querySelector(sel); },
    qa: function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); },
    text: function (sel, el) { var n = (el || document).querySelector(sel); return n ? n.textContent : null; },
    open: function (name, args) { var h = App.sheet(name, args); return Promise.resolve(h).then(function (hh) { return H.sleep(120).then(function () { return hh; }); }); },
    input: function (el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); },
    change: function (el, v) { if (v !== undefined) el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); },
    key: function (el, key, init) {
      var ev = new KeyboardEvent('keydown', Object.assign({ key: key, bubbles: true, cancelable: true }, init || {}));
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    },
    toast: function () { var t = document.querySelector('.k-toast'); return t ? t.textContent : ''; },
    dialog: function () { var d = document.querySelector('.k-dialog'); return d ? d.textContent : null; },
    /* every number the list draws: counts and rows */
    primary: function () { return H.q('.k-sheet-act .k-btn-primary', H.topEl()); },
    hint: function () { return H.text('.k-sheet-act .k-hint', H.topEl()).replace(/\u00a0/g, '').trim(); },
    fill: function (el, o) {
      Object.keys(o).forEach(function (id) { var n = el.querySelector('#' + id); if (n) H.input(n, o[id]); });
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
  SRC_SCREEN = srcs[SOURCES.findIndex((x) => x[0] === 'next/screens/insurance.js')];
  SRC_SHEETS = srcs[SOURCES.findIndex((x) => x[0] === 'next/sheets/insurance.js')];
  for (const s of srcs) await page.addScriptTag({ content: s });
  await page.evaluate('(' + PAGE.toString() + ')()');
  await page.evaluate('(' + WALK_HELPERS.toString() + ')()');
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

/* ---- number() (2.4) ---- */
check('number(): null before a pull, with an unread store, with no buses; expired plus none after', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    var ctx = H.ctx(), out = {};
    out.after = NextInsurance.number(ctx);                                        /* b1 expired + b2, b6, b7 none */
    X.sync = { status: 'online', lastSyncAt: 0 };
    out.noPull = NextInsurance.number(ctx);
    X.sync = { status: 'online', lastSyncAt: H.NOW - 5 };
    X.unread = ['policies'];
    out.unread = NextInsurance.number(ctx);
    X.unread = [];
    delete S.cache.meta;
    out.metaNotRead = NextInsurance.number(ctx);
    H.reset('office', function (f) { f.buses = []; });
    out.noBuses = NextInsurance.number(H.ctx());
    H.reset('office', function (f) { f.buses.forEach(function (b) { b.docs = [{ type: 'Insurance', number: 'TESTPOL-' + b.id, expiry: Insure.msOf(H.dayStr(300)) }]; }); });
    out.zero = NextInsurance.number(H.ctx());                                     /* buses, all insured: a real 0 */
    return out;
  });
  assert.strictEqual(r.after, 4, 'expired plus none over the fixture');
  assert.strictEqual(r.noPull, null, 'no sync has landed yet');
  assert.strictEqual(r.unread, null, 'a store that could not be read');
  assert.strictEqual(r.metaNotRead, null, 'a store not read yet');
  assert.strictEqual(r.noBuses, null, 'no bus at all is not "0 to renew"');
  assert.strictEqual(r.zero, 0, 'a list with buses in it and every one insured is a true 0');
});

const N_ASKS = 'the tab\'s number before Insurance was ever opened (the office starts on People): its stores are asked for once, and it is there';
check(N_ASKS, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    delete S.cache.policies; delete S.cache.meta;
    var was = Cache.load, asked = [], count = App.registry().screens.insurance.count, out = {};
    Cache.load = function (n) { asked.push(n.slice().sort().join()); return H.sleep(20).then(function () { return was(n); }); };
    out.first = count(H.ctx()); count(H.ctx());
    await H.sleep(120);
    out.then = count(H.ctx()); count(H.ctx());
    out.asked = asked.slice();
    S.cache = { buses: S.cache.buses };                                          /* somebody else signs in: a new copy in memory */
    count(H.ctx()); await H.sleep(120);
    out.again = asked.length;
    Cache.load = was;
    return out;
  });
  assert.strictEqual(r.first, 0, 'no number yet');
  assert.strictEqual(r.then, 4, 'the number, without the page having been opened');
  assert.deepStrictEqual(r.asked, ['meta,policies'], 'asked once, for what was missing');
  assert.strictEqual(r.again, 2, 'and once more for the next person\'s copy');
});

check('TRIPWIRE: a store marked unread draws no 0 anywhere (the screen, the sheet, the Fleet row)', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    X.unread = ['policies']; delete S.cache.policies;
    var host = document.createElement('div'); document.body.appendChild(host);
    NextInsurance.body(host, H.ctx(), 'screen');
    var out = { counts: H.qa('.in-count-n', host).map(function (n) { return n.textContent; }), buttons: H.qa('button.in-count', host).length,
                text: host.textContent, rows: H.qa('.k-row', host).length, error: !!H.q('[data-act="inRetry"]', host) };
    X.unread = []; S.cache.policies = X.stores.policies.slice();
    var host2 = document.createElement('div'); document.body.appendChild(host2);
    X.unread = ['buses']; delete S.cache.buses;
    var info = NextInsurance.body(host2, H.ctx(), 'sheet');
    out.sheetN = info.n; out.sheetCounts = H.qa('.in-count-n', host2).map(function (n) { return n.textContent; });
    /* the Fleet row */
    var rows = App.slotRows('busesTop', H.ctx());
    out.fleetRow = rows.join('');
    return out;
  });
  assert.ok(r.error, 'could-not-read is drawn as the retry row');
  assert.ok(r.counts.every((n) => n === '-'), 'counts are "-": ' + JSON.stringify(r.counts));
  assert.strictEqual(r.buttons, 0, 'nothing to jump to');
  assert.strictEqual(r.rows, 1, 'no bus row, only the retry row');
  assert.strictEqual(r.sheetN, null, 'the sheet says no count of buses');
  assert.ok(r.sheetCounts.every((n) => n === '-'), 'sheet counts: ' + JSON.stringify(r.sheetCounts));
  assert.ok(/Insurance/.test(r.fleetRow) && !/k-row-r/.test(r.fleetRow), 'the Fleet row has no number: ' + r.fleetRow);
});

/* ---- the list: sections, the unlisted group ---- */
check('the list: sections in the spec\'s order, the sixth outside the counts, "Fill in" counts the walk', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    var host = document.createElement('div'); document.body.appendChild(host);
    NextInsurance.body(host, H.ctx(), 'screen');
    return {
      order: H.qa('[id^="in-s-"]', host).map(function (n) { return n.id; }), counts: H.qa('.in-count-n', host).map(function (n) { return n.textContent; }),
      labels: H.qa('.in-count-l', host).map(function (n) { return n.textContent; }), heads: H.qa('.k-section-t', host).map(function (n) { return n.textContent; }),
      fill: H.text('[data-act="inFill"]', host), fillControl: H.q('[data-act="inFill"]', host).getAttribute('data-control'),
      jumps: H.qa('button.in-count', host).map(function (n) { return n.getAttribute('data-args'); }), spans: H.qa('span.in-count', host).length,
      aria: H.qa('button.in-count', host).map(function (n) { return n.getAttribute('aria-label'); }),
      notSeenRow: H.text('#in-s-notseen .k-row-title', host), insuredRows: H.qa('#in-s-insured .k-row-title', host).map(function (n) { return n.textContent; }),
      soonBadge: H.text('#in-s-soon .k-badge', host), noteChecked: /could not check/i.test(host.textContent), title: H.text('.k-title', host), sub: H.text('.k-sub', host)
    };
  });
  assert.deepStrictEqual(r.order, ['in-s-expired', 'in-s-none', 'in-s-soon', 'in-s-insured', 'in-s-offroad', 'in-s-notseen']);
  assert.deepStrictEqual(r.counts, ['1', '3', '1', '1', '1'], 'expired, none, soon, insured, off the road; the not-seen bus is in none of them');
  assert.deepStrictEqual(r.labels, ['Expired', 'None', 'Soon', 'Insured', 'Off road']);
  assert.ok(r.heads.indexOf('Not seen in 30 days (1)') === r.heads.length - 1, 'the sixth is last: ' + r.heads.join(' | '));
  assert.strictEqual(r.notSeenRow, 'ZZ01 TA 0008');
  assert.strictEqual(r.fill, 'Fill in policies (4 buses)');
  assert.strictEqual(r.fillControl, 'ins-fill');
  assert.deepStrictEqual(r.jumps, ['expired', 'none', 'soon', 'insured', 'offroad'], 'a count with something in it jumps to its section');
  assert.ok(/Expired 1/.test(r.aria[0]), 'aria-label is the label and the number');
  assert.strictEqual(r.soonBadge, '10 days', 'a soon row has its days as a badge');
  assert.ok(!r.noteChecked, 'the active answer is held, so no "could not check" line');
  assert.strictEqual(r.title, 'Insurance');
  assert.strictEqual(r.sub, '8 buses');
});

check('the list: the "running, not in the bus list" group is for addBus only (the owner), not the office', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    ['owner', 'office'].forEach(function (role) {
      H.reset(role);
      var host = document.createElement('div'); document.body.appendChild(host);
      NextInsurance.body(host, H.ctx(), 'screen');
      out[role] = { has: /not in the bus list/.test(host.textContent), row: H.text('[data-act="inAddBus"] .k-row-title', host), add: H.text('[data-act="inAddBus"] .k-row-r', host) };
    });
    H.reset('owner', function (f) { f.meta[0].buses = f.meta[0].buses.filter(function (b) { return b.busId; }); });
    var h2 = document.createElement('div'); document.body.appendChild(h2);
    NextInsurance.body(h2, H.ctx(), 'screen');
    out.none = /not in the bus list/.test(h2.textContent);
    return out;
  });
  assert.strictEqual(r.owner.has, true, 'the owner may add a bus and is told of one that is running without a record');
  assert.strictEqual(r.owner.row, 'ZZ01TA0099');
  assert.strictEqual(r.owner.add, 'Add');
  assert.strictEqual(r.office.has, false, 'the office cannot add a bus: no group');
  assert.strictEqual(r.none, false, 'no registration unlisted, no group');
});

/* ---- the walk (4.2) ---- */
const WALK_HELPERS = function () {
  H.walkFill = function (n, extra) {
    var el = H.topEl(), o = { 'in-num': 'TESTPOL-N' + n, 'in-start': H.dayStr(-64), 'in-exp': H.dayStr(300) };
    for (var k in (extra || {})) o[k] = extra[k];
    H.fill(el, o);
  };
  H.walkSave = function () { H.primary().click(); return H.sleep(300); };
  H.reg = function () { return H.text('.in-bus-r', H.topEl()); };
  H.line = function () { return H.text('[data-in-line]', H.topEl()); };
  H.sub = function () { return H.text('.k-sheet-sub', H.topEl()); };
  H.pdf = function (name) { var dt = new DataTransfer(); dt.items.add(new File(['%PDF-1.4 test'], name || 't.pdf', { type: 'application/pdf' })); return dt.files; };
  return true;
};

check('walk: Save and next carries the insurer, cover, start and expiry, and never the number, premium, IDV or document', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    await H.open('insWalk', {}); await H.sleep(150);
    var el = H.topEl(), out = { first: H.reg(), sub0: H.sub(), ins0: H.q('#in-ins', el).value };
    H.change(H.q('#in-ins', el), 'ins-t2'); H.change(H.q('#in-cover', el), 'tp');
    H.walkFill(1, { 'in-prem': '4000', 'in-idv': '90000' });
    var f = H.q('#in-file', el); f.files = H.pdf('policy.pdf'); H.change(f);
    await H.sleep(200);
    out.docRow = H.text('[data-in-doc]', el);
    await H.walkSave();
    el = H.topEl();
    out.second = H.reg(); out.sub1 = H.sub(); out.line1 = H.line();
    out.carried = { ins: H.q('#in-ins', el).value, cover: H.q('#in-cover', el).value, start: H.q('#in-start', el).value, exp: H.q('#in-exp', el).value };
    out.own = { num: H.q('#in-num', el).value, prem: H.q('#in-prem', el).value, idv: H.q('#in-idv', el).value, file: !!H.q('#in-file', el) };
    out.hint = H.text('[data-in-below]', el);
    out.focus = document.activeElement && document.activeElement.id;
    out.saved = X.stores.policies.filter(function (p) { return p.busId === 'b1' && p.number === 'TESTPOL-N1'; })[0];
    out.dirty = Kit.sheet.top().dirty();
    return out;
  });
  assert.strictEqual(r.first, 'ZZ01 TA 0001');
  assert.strictEqual(r.sub0, 'Bus 1 of 4');
  assert.strictEqual(r.ins0, '_nk', 'the first bus starts with nothing carried');
  assert.ok(/policy\.pdf/.test(r.docRow), 'the chosen document is shown by name');
  assert.strictEqual(r.second, 'ZZ01 TA 0002', 'straight to the next bus');
  assert.strictEqual(r.sub1, 'Bus 2 of 4');
  assert.strictEqual(r.line1, 'Saved ZZ01 TA 0001.');
  assert.strictEqual(r.carried.ins, 'ins-t2', 'the insurer is carried');
  assert.strictEqual(r.carried.cover, 'tp', 'the cover is carried');
  assert.ok(r.carried.start && r.carried.exp, 'start and expiry are carried');
  assert.deepStrictEqual(r.own, { num: '', prem: '', idv: '', file: true }, 'the bus\'s own figures are never carried');
  assert.ok(/ZZ01 TA 0001/.test(r.hint), 'the carried hint says where from: ' + r.hint);
  assert.strictEqual(r.focus, 'in-num', 'an insurer was carried, so the cursor is in the number');
  assert.ok(r.saved && r.saved.pdf.length === 1 && r.saved.premium === 4000, 'written through Insure.save, with the document');
  assert.strictEqual(r.dirty, false, 'a fresh bus is clean');
});

check('walk: a bus filled meanwhile is passed over, and the status line says who and when (or that it was filled)', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    for (var pass = 0; pass < 2; pass++) {
      H.reset('office');
      await H.open('insWalk', {}); await H.sleep(150);
      var b2 = X.stores.buses.filter(function (b) { return b.id === 'b2'; })[0];
      b2.docs = [H.paper('TESTPOL-B2', 200)];
      X.stores.policies.push(H.rec('b2', 'TESTPOL-B2', 200, pass === 0 ? { enteredBy: 'u-oth', enteredAt: H.NOW - 7200000 } : {}));
      H.walkFill(1);
      await H.walkSave();
      out['reg' + pass] = H.reg(); out['line' + pass] = H.line(); out['sub' + pass] = H.sub();
      Kit.sheet.close(); await H.sleep(350);
    }
    return out;
  });
  assert.strictEqual(r.reg0, 'ZZ01 TA 0006', 'b2 was passed over');
  assert.ok(/ZZ01 TA 0002/.test(r.line0) && /Test Other/.test(r.line0), r.line0);
  assert.ok(/ZZ01 TA 0002/.test(r.line1) && !/Test Other/.test(r.line1), 'no name to give: ' + r.line1);
});

check('walk: Skip puts the bus at the end once, and a second Skip leaves it; the end says the tally and offers the skipped again', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    await H.open('insWalk', {}); await H.sleep(150);
    var regs = [];
    for (var i = 0; i < 8; i++) {
      regs.push(H.reg());
      H.q('[data-act="inSkip"]', H.topEl()).click(); await H.sleep(150);
    }
    var el = H.topEl();
    return { regs: regs, end: el.querySelector('.k-sheet-body').textContent, again: H.text('[data-act="inAgain"]', el), back: H.text('[data-act="inBack"]', el), writes: X.putMany };
  });
  assert.deepStrictEqual(r.regs, ['ZZ01 TA 0001', 'ZZ01 TA 0002', 'ZZ01 TA 0006', 'ZZ01 TA 0007', 'ZZ01 TA 0001', 'ZZ01 TA 0002', 'ZZ01 TA 0006', 'ZZ01 TA 0007'],
    'each bus once, then each again, then the end');
  assert.ok(/4 skipped/.test(r.end), r.end);
  assert.ok(/4/.test(r.again || ''), 'skipped again is offered: ' + r.again);
  assert.ok(r.back, 'back to the list is offered');
  assert.strictEqual(r.writes, 0, 'a skip writes nothing');
});

check('walk: Enter saves from the number, dates, premium and IDV boxes; not while composing, not held down', async (page) => {
  const r = await page.evaluate(async function () {
    var out = { saved: {} };
    var ids = ['in-num', 'in-start', 'in-exp', 'in-prem', 'in-idv'];
    for (var i = 0; i < ids.length; i++) {
      H.reset('office');
      await H.open('insWalk', {}); await H.sleep(150);
      H.walkFill(1);
      var n = H.q('#' + ids[i], H.topEl()); n.focus();
      var prevented = H.key(n, 'Enter');
      await H.sleep(300);
      out.saved[ids[i]] = { writes: X.putMany > 0, prevented: prevented, next: H.reg() };
      Kit.sheet.close(); await H.sleep(350);
    }
    H.reset('office');
    await H.open('insWalk', {}); await H.sleep(150);
    H.walkFill(1);
    var nn = H.q('#in-num', H.topEl()); nn.focus();
    out.composing = { prevented: H.key(nn, 'Enter', { isComposing: true }), writes: X.putMany };
    out.repeat = { prevented: H.key(nn, 'Enter', { repeat: true }), writes: X.putMany };
    await H.sleep(300);
    out.afterBoth = { writes: X.putMany, reg: H.reg() };
    var ins = H.q('#in-ins', H.topEl()); ins.focus();
    H.key(ins, 'Enter'); await H.sleep(200);
    out.select = X.putMany;
    return out;
  });
  Object.keys(r.saved).forEach((id) => {
    assert.strictEqual(r.saved[id].writes, true, 'Enter in ' + id + ' saved');
    assert.strictEqual(r.saved[id].prevented, true, 'Enter in ' + id + ' is taken');
    assert.strictEqual(r.saved[id].next, 'ZZ01 TA 0002');
  });
  assert.deepStrictEqual(r.composing, { prevented: false, writes: 0 }, 'composing: left to the keyboard, nothing saved');
  assert.deepStrictEqual(r.repeat, { prevented: true, writes: 0 }, 'held down: taken, and no save');
  assert.deepStrictEqual(r.afterBoth, { writes: 0, reg: 'ZZ01 TA 0001' });
  assert.strictEqual(r.select, 0, 'Enter in a select does not save');
});

check('walk: Stop asks nothing after three saves; after a number is typed it asks, in the walk\'s own words', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    await H.open('insWalk', {}); await H.sleep(150);
    for (var i = 1; i <= 3; i++) { H.walkFill(i); await H.walkSave(); }
    var out = { reg: H.reg(), dirtyAfter3: Kit.sheet.top().dirty() };
    out.asked = await Promise.race([Kit.sheet.top().ask(), H.sleep(400).then(function () { return 'hung'; })]);
    out.dialogAfterAsk = H.dialog();
    H.input(H.q('#in-num', H.topEl()), 'TYPED');
    out.dirtyTyped = Kit.sheet.top().dirty();
    Kit.sheet.top().ask(); await H.sleep(100);
    out.dialog = H.dialog();
    H.input(H.q('#in-num', H.topEl()), '');
    out.cleanAgain = Kit.sheet.top().dirty();
    return out;
  });
  assert.strictEqual(r.reg, 'ZZ01 TA 0007');
  assert.strictEqual(r.dirtyAfter3, false, 'a drawn bus is clean');
  assert.strictEqual(r.asked, true, 'Stop after saves: no question');
  assert.strictEqual(r.dialogAfterAsk, null);
  assert.strictEqual(r.dirtyTyped, true);
  assert.ok(/ZZ01 TA 0007/.test(r.dialog), 'the question names the bus: ' + r.dialog);
  assert.strictEqual(r.cleanAgain, false, 'typing then clearing the number leaves it clean again (2.1)');
});

check('walk: marking a bus not on the road: the panel, the reason, then on to the next bus', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    await H.open('insWalk', {}); await H.sleep(150);
    var el = H.topEl();
    H.q('[data-act="inOffOpen"]', el).click(); await H.sleep(80);
    var out = { chips: H.qa('[data-act="inOff"]', el).length };
    out.saveDisabled = H.q('[data-act="inOffSave"]', el).getAttribute('aria-disabled');
    H.q('[data-act="inOff"][data-args="other"]', el).click(); await H.sleep(80);
    out.why = !!H.q('#in-off-why', el);
    out.saveDisabled2 = H.q('[data-act="inOffSave"]', el).getAttribute('aria-disabled');
    H.input(H.q('#in-off-why', el), 'a test reason');
    out.saveEnabled = H.q('[data-act="inOffSave"]', el).getAttribute('aria-disabled');
    H.q('[data-act="inOffSave"]', el).click(); await H.sleep(300);
    out.next = H.reg(); out.line = H.line();
    out.off = X.stores.policies.filter(function (p) { return p.kind === 'off' && p.busId === 'b1'; })[0];
    return out;
  });
  assert.strictEqual(r.chips, 5);
  assert.strictEqual(r.saveDisabled, 'true');
  assert.strictEqual(r.why, true);
  assert.strictEqual(r.saveDisabled2, 'true', 'other needs its words');
  assert.strictEqual(r.saveEnabled, null);
  assert.strictEqual(r.next, 'ZZ01 TA 0002');
  assert.ok(/ZZ01 TA 0001/.test(r.line), r.line);
  assert.ok(r.off && r.off.on === true && r.off.reason === 'other', JSON.stringify(r.off));
});

/* ---- the form (4.4) ---- */
check('form: each reason is the hint, the first one in Insure\'s order; a press on a disabled Save puts the cursor in the field', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('insForm', { busId: 'b2', mode: 'add' }); await H.sleep(100);
    var el = H.topEl(), out = { steps: [] };
    function snap(label) { out.steps.push({ label: label, hint: H.hint(), disabled: H.primary().getAttribute('aria-disabled') }); }
    snap('empty');
    H.primary().click(); await H.sleep(50);
    out.pressFocus = document.activeElement && document.activeElement.id;
    H.input(H.q('#in-num', el), 'TESTPOL-F1'); snap('number');
    H.input(H.q('#in-exp', el), H.dayStr(100)); snap('expiry');
    H.input(H.q('#in-prem', el), 'abc'); snap('bad premium');
    H.input(H.q('#in-prem', el), '4000'); snap('good');
    H.change(H.q('#in-ins', el), '_new'); snap('new insurer, no name');
    out.newField = !!H.q('#in-new', el);
    H.input(H.q('#in-new', el), 'test insurer one'); snap('same name as one in the list');
    H.input(H.q('#in-new', el), 'Test Insurer Three'); snap('new name');
    H.change(H.q('#in-ins', el), 'ins-t1'); out.newGone = !H.q('#in-new', el); snap('back to a listed insurer');
    return out;
  });
  const want = (n) => r.steps[n];
  assert.ok(want(0).disabled === 'true' && want(0).hint !== '', 'empty: disabled with a reason: ' + JSON.stringify(want(0)));
  assert.notStrictEqual(want(1).hint, want(0).hint, 'a number was typed: the next reason');
  assert.strictEqual(want(3).disabled, 'true', 'a bad premium is a reason');
  assert.strictEqual(want(4).disabled, null, 'good: enabled');
  assert.strictEqual(want(5).disabled, 'true', 'a new insurer with no name');
  assert.strictEqual(want(6).disabled, 'true', 'a name already in the list');
  assert.strictEqual(want(7).disabled, null);
  assert.strictEqual(want(8).disabled, null);
  assert.strictEqual(r.pressFocus, 'in-num', 'a press on a disabled Save puts the cursor in the field the reason is about');
  assert.strictEqual(r.newField, true);
  assert.strictEqual(r.newGone, true);
});

check('form: the office never sees "A new insurer"; the owner does; offline the insurer is disabled and says why', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    for (const role of ['office', 'owner']) {
      H.reset(role);
      await H.open('insForm', { busId: 'b2', mode: 'add' }); await H.sleep(100);
      out[role] = H.qa('#in-ins option', H.topEl()).map(function (o) { return o.value; });
      Kit.sheet.close(); await H.sleep(350);
    }
    H.reset('office'); X.sync.status = 'offline';
    await H.open('insForm', { busId: 'b2', mode: 'add' }); await H.sleep(100);
    out.offline = H.q('#in-ins', H.topEl()).disabled;
    return out;
  });
  assert.deepStrictEqual(r.office, ['_nk', 'ins-t1', 'ins-t2']);
  assert.strictEqual(r.owner[r.owner.length - 1], '_new', 'the owner is offered it, last');
  assert.strictEqual(r.offline, true);
});

check('form: Renew fills in nothing of last year\'s (number, premium, IDV); the old figures are only said', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    await H.open('insForm', { busId: 'b1', mode: 'renew' }); await H.sleep(100);
    var el = H.topEl(), out = {};
    out.values = { num: H.q('#in-num', el).value, prem: H.q('#in-prem', el).value, idv: H.q('#in-idv', el).value, start: H.q('#in-start', el).value, exp: H.q('#in-exp', el).value };
    out.text = el.textContent;
    out.focus = document.activeElement && document.activeElement.id;
    H.reset('office');
    await H.open('insForm', { busId: 'b2', mode: 'renew' }); await H.sleep(100);
    out.addTitle = H.text('.k-sheet-title', H.topEl());
    return out;
  });
  assert.strictEqual(r.values.num, '');
  assert.strictEqual(r.values.prem, '', 'last year\'s premium is not filled in');
  assert.strictEqual(r.values.idv, '', 'last year\'s IDV is not filled in');
  assert.ok(r.values.start && r.values.exp, 'dates are worked out from the old policy');
  assert.ok(/5,000/.test(r.text) && /1,00,000/.test(r.text), 'the old figures are said, as words');
  assert.strictEqual(r.focus, 'in-num');
  assert.ok(/ZZ01 TA 0002/.test(r.addTitle));
});

check('form: Save writes through Insure, says it once, closes; offline it says it is on the phone', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('office');
    await H.open('insForm', { busId: 'b2', mode: 'add' }); await H.sleep(100);
    var el = H.topEl();
    H.fill(el, { 'in-num': 'TESTPOL-S1', 'in-exp': H.dayStr(300), 'in-prem': '1234567' });
    H.change(H.q('#in-ins', el), 'ins-t1');
    H.q('#in-prem', el).focus(); H.q('#in-num', el).focus();
    out.formatted = H.q('#in-prem', el).value;
    H.primary().click(); await H.sleep(400);
    out.toast = H.toast(); out.open = !!Kit.sheet.top();
    out.rec = X.stores.policies.filter(function (p) { return p.busId === 'b2'; })[0];
    out.kicks = X.kicks;
    H.reset('office'); X.sync.status = 'offline';
    await H.open('insForm', { busId: 'b2', mode: 'add' }); await H.sleep(100);
    H.fill(H.topEl(), { 'in-num': 'TESTPOL-S2', 'in-exp': H.dayStr(300) });
    H.primary().click(); await H.sleep(400);
    out.offlineToast = H.toast();
    H.reset('office');
    await H.open('insForm', { busId: 'b2', mode: 'add' }); await H.sleep(100);
    H.fill(H.topEl(), { 'in-num': 'TESTPOL-S3', 'in-exp': H.dayStr(300) });
    H.change(H.q('#in-ins', H.topEl()), 'ins-t1');
    var put = DB.put;
    DB.put = function (s) { return s === 'meta' ? Promise.reject(new Error('the disk is full')) : put.apply(this, arguments); };
    H.primary().click(); await H.sleep(400);
    DB.put = put;
    out.lostToast = H.toast(); out.lostOpen = !!Kit.sheet.top();
    return out;
  });
  assert.strictEqual(r.formatted, '12,34,567', 'Indian commas after leaving the box');
  assert.ok(/ZZ01 TA 0002/.test(r.toast), r.toast);
  assert.strictEqual(r.open, false, 'closed after the save, no question');
  assert.ok(r.rec && r.rec.premium === 1234567 && r.rec.number === 'TESTPOL-S1', JSON.stringify(r.rec));
  assert.ok(r.kicks >= 1, 'a sync turn is asked for');
  assert.ok(/phone/i.test(r.offlineToast), r.offlineToast);
  assert.ok(/ZZ01 TA 0002: the policy is saved, its insurer is not/.test(r.lostToast) && !r.lostOpen, 'an insurer that could not be saved is said: ' + r.lostToast);
});

/* ---- a sync landing ---- */
check('a sync during the walk: a real sync (App.onData) leaves the form node, the cursor and the list behind alone; the list is drawn once when the walk closes', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('office');
    var host = document.createElement('div'); document.body.appendChild(host);
    NextInsurance.body(host, H.ctx(), 'screen');
    var before = H.q('[data-r="secs"]', host).innerHTML;
    await H.open('insWalk', {}); await H.sleep(150);
    var form = H.q('.in-form', H.topEl()), num = H.q('#in-num', H.topEl());
    num.focus(); H.input(num, 'ABCD'); num.setSelectionRange(2, 2);
    /* another login fills b2 and a pull lands; the frame draws, then tells every sheet (App.onData) */
    var b2 = X.stores.buses.filter(function (b) { return b.id === 'b2'; })[0];
    b2.docs = [H.paper('TESTPOL-B2', 200)]; X.stores.policies.push(H.rec('b2', 'TESTPOL-B2', 200));
    await Cache.load(['buses', 'policies']);
    var app = document.createElement('div'); app.id = 'app'; document.body.appendChild(app);
    var told = 0, off = App.onData(function () { told++; });
    var drawn = App._draw({}); await H.sleep(200);
    NextInsurance.body(host, H.ctx(), 'screen');                       /* the list is asked to draw, as the frame would */
    off();
    var out = { told: told, same: H.q('.in-form', H.topEl()) === form, activeIsNum: document.activeElement === num, value: num.value, sel: [num.selectionStart, num.selectionEnd],
                listUntouched: H.q('[data-r="secs"]', host).innerHTML === before };
    Kit.sheet.top().close(); await H.sleep(500);
    var d = H.q('.k-dialog [data-v="1"]'); if (d) { d.click(); await H.sleep(500); }
    out.after = H.q('[data-r="secs"]', host).innerHTML !== before;
    return out;
  });
  assert.strictEqual(r.told, 1, 'the sheets were told once, by App.onData');
  assert.strictEqual(r.same, true, 'the same form node');
  assert.strictEqual(r.activeIsNum, true, 'the cursor is where it was');
  assert.strictEqual(r.value, 'ABCD');
  assert.deepStrictEqual(r.sel, [2, 2]);
  assert.strictEqual(r.listUntouched, true, 'the list behind the walk is not drawn');
  assert.strictEqual(r.after, true, 'drawn when the walk closes, with what the sync brought');
});

check('a sync on the list: the search box is the same node and keeps what was typed; the results follow it', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    var host = document.createElement('div'); document.body.appendChild(host);
    NextInsurance.body(host, H.ctx(), 'sheet');
    var q = H.q('.k-search-in', host);
    H.input(q, ' ta-0003 ');
    var out = { filtered: H.qa('[data-r="secs"] .k-row-title', host).map(function (n) { return n.textContent; }) };
    var b3 = X.stores.buses.filter(function (b) { return b.id === 'b3'; })[0];
    b3.docs = [H.paper('TESTPOL-B3', 300)];
    await Cache.load(['buses']);
    NextInsurance.body(host, H.ctx(), 'sheet');
    out.sameBox = H.q('.k-search-in', host) === q; out.value = q.value;
    out.rowsNow = H.qa('[data-r="secs"] .k-row-title', host).map(function (n) { return n.textContent; });
    out.headsNow = H.qa('[data-r="secs"] .k-section-t', host).map(function (n) { return n.textContent; });
    return out;
  });
  assert.deepStrictEqual(r.filtered, ['ZZ01 TA 0003'], 'spaces and dashes are ignored in the search');
  assert.strictEqual(r.sameBox, true);
  assert.strictEqual(r.value, ' ta-0003 ');
  assert.deepStrictEqual(r.rowsNow, ['ZZ01 TA 0003']);
  assert.ok(r.headsNow.length === 1 && /Insured/.test(r.headsNow[0]), 'b3 moved to insured: ' + r.headsNow);
});

/* ---- the policy (4.3) ---- */
check('policy: each state has its own hero and footer', async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    var out = {};
    for (const id of ['b1', 'b3', 'b4', 'b2', 'b5', 'b8']) {
      await H.open('policy', { busId: id }); await H.sleep(100);
      var el = H.topEl();
      out[id] = { label: H.text('.k-hero-label', el), value: H.text('.k-hero-value', el), sub: H.text('.k-hero-sub', el), foot: H.text('.k-sheet-act .k-btn-primary', el), text: el.textContent, rows: H.qa('.k-row-title', el).map(function (n) { return n.textContent; }) };
      Kit.sheet.close(); await H.sleep(350);
    }
    return out;
  });
  assert.ok(/Expired/.test(r.b1.label) && /400/.test(r.b1.sub) && r.b1.foot === 'Renew', JSON.stringify(r.b1));
  assert.ok(/10/.test(r.b3.sub) && r.b3.foot === 'Renew', JSON.stringify(r.b3));
  assert.ok(/200/.test(r.b4.sub), JSON.stringify(r.b4));
  assert.ok(/^Add/.test(r.b2.foot), 'no policy: Add. ' + JSON.stringify(r.b2));
  assert.ok(/Off road/i.test(r.b5.label) && /^Back on/.test(r.b5.foot), JSON.stringify(r.b5));
  assert.ok(/Not seen/.test(r.b8.text), 'not seen is said on top of the state');
  assert.ok(!/Correct a mistake/.test(r.b2.text), 'nothing to correct when there is no policy, and no row that says to use it');
  assert.ok(!/Attach/.test(r.b2.text) && /Attach/.test(r.b3.text), 'no policy: nothing to attach a document to');
  assert.ok(!/Mark in hand/.test(r.b5.text), 'off the road: no in-hand');
  assert.ok(/Open the policy/.test(r.b4.text), 'a bus with a document opens it');
});

check('policy: a new document the server did not take: said on this phone, beside the one before it, which still opens', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    for (const id of ['b4', 'b3']) {
      H.reset('office', function (f) { f.policies.forEach(function (p) { if (p.kind === 'policy' && p.busId === id) p._refusedHere = { pdf: ['1-2'] }; }); });
      for (const bus of ['b4', 'b3']) {
        await H.open('policy', { busId: bus }); await H.sleep(100);
        var el = H.topEl();
        out[id + ' ' + bus] = { open: H.qa('[data-act="inDocOpen"]', el).length, again: H.qa('.k-row-title.k-tone-red', el).map(function (n) { return n.textContent; }), pick: H.qa('#in-pfile', el).length };
        Kit.sheet.close(); await H.sleep(350);
      }
    }
    return out;
  });
  assert.deepStrictEqual(r['b4 b4'], { open: 1, again: ['Document not sent'], pick: 1 }, 'the bus it was put on');
  assert.deepStrictEqual(r['b3 b4'], { open: 1, again: [], pick: 0 }, 'another bus with a document: the document, and nothing else');
});

check('policy: a refused save as the office (two buttons) and the owner (one); letting go needs a connection, entering again does not', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    function btns() { return H.qa('.fl-ib', H.topEl()).map(function (b) { return b.textContent + (b.getAttribute('aria-disabled') === 'true' ? '(off)' : ''); }); }
    for (const role of ['office', 'owner']) {
      H.reset(role);
      X.refused = [{ key: 'buses|b1', reason: 'stale-unresolved', by: S.user.id }];
      await H.open('policy', { busId: 'b1' }); await H.sleep(100);
      out[role] = { btns: btns(), text: H.text('.fl-icard', H.topEl()) };
      Kit.sheet.close(); await H.sleep(350);
      X.sync.status = 'offline';
      await H.open('policy', { busId: 'b1' }); await H.sleep(100);
      out[role].offline = btns();
      if (role === 'office') {
        H.q('[data-act="inRefAgain"]', H.topEl()).click(); await H.sleep(300);
        out.again = Kit.sheet.top().el.getAttribute('data-sheet');
        Kit.sheet.close(); await H.sleep(350);
      }
      while (Kit.sheet.top()) { Kit.sheet.close(); await H.sleep(350); }
      X.sync.status = 'online';
    }
    H.reset('office');
    X.refused = [{ key: 'buses|b1', reason: 'stale-unresolved', by: 'u-off' }];
    await H.open('policy', { busId: 'b1' }); await H.sleep(100);
    H.q('[data-act="inRefLeave"]', H.topEl()).click(); await H.sleep(300);
    out.left = X.discarded.slice();
    return out;
  });
  assert.strictEqual(r.office.btns.length, 2, 'two buttons: ' + r.office.btns);
  assert.strictEqual(r.owner.btns.length, 1, 'one button: ' + r.owner.btns);
  assert.ok(/still shows what you entered/.test(r.owner.text), r.owner.text);
  assert.ok(r.office.offline.filter((b) => /\(off\)$/.test(b)).length === 1 && /^Leave/.test(r.office.offline.filter((b) => /\(off\)$/.test(b))[0]), 'offline: letting go is off, entering again is not: ' + r.office.offline);
  assert.strictEqual(r.again, 'insForm', 'Enter it again opens the form, offline too');
  assert.deepStrictEqual(r.left, ['buses|b1'], 'Sync.discard');
});

check('policy: in hand is written through Insure and shown; back on the road writes at once', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('policy', { busId: 'b1' }); await H.sleep(100);
    H.q('[data-act="inHandMark"]', H.topEl()).click(); await H.sleep(200);
    var m = Kit.sheet.top().el;
    out.markName = m.getAttribute('data-sheet'); out.disabled = H.primary().getAttribute('aria-disabled');
    H.input(H.q('#in-note', m), 'agent asked for quotes');
    H.primary().click(); await H.sleep(900);
    var app = document.createElement('div'); app.id = 'app'; document.body.appendChild(app);
    App._draw({}); await H.sleep(300);                    /* the frame draws, and the sheets are told */
    out.hand = X.stores.policies.filter(function (p) { return p.kind === 'hand' && p.busId === 'b1'; })[0];
    out.back = Kit.sheet.top() && Kit.sheet.top().el.getAttribute('data-sheet');
    out.noSecond = H.qa('.k-row-title', H.topEl()).map(function (n) { return n.textContent; }).indexOf('Mark in hand') < 0;
    H.reset('owner');
    await H.open('policy', { busId: 'b5' }); await H.sleep(100);
    H.primary().click(); await H.sleep(500);
    out.offRec = X.stores.policies.filter(function (p) { return p.kind === 'off' && p.busId === 'b5'; })[0];
    return out;
  });
  assert.strictEqual(r.markName, 'insMark');
  assert.strictEqual(r.disabled, null, 'in hand is never disabled: the note is optional');
  assert.ok(r.hand && r.hand.on === true && r.hand.note === 'agent asked for quotes', JSON.stringify(r.hand));
  assert.strictEqual(r.back, 'policy', 'closing the mark brings the policy back');
  assert.strictEqual(r.noSecond, true);
  assert.strictEqual(r.offRec.on, false, 'back on the road writes at once');
});

check('policyDoc: an image or a PDF in the viewer, never an href on its address', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('policyDoc', { busId: 'b4', policyId: 'po-b4-' + H.dayStr(200) }); await H.sleep(150);
    var el = H.topEl(), f = H.q('iframe.in-doc', el);
    out.pdf = f && { src: f.getAttribute('src'), ref: f.getAttribute('referrerpolicy'), control: f.getAttribute('data-control') };
    out.hrefs = H.qa('[href]', el).length;
    Kit.sheet.close(); await H.sleep(350);
    H.reset('owner', function (f2) { f2.policies.forEach(function (p) { if (p.busId === 'b4') p.pdf = ['/uploads/t4.jpg']; }); });
    await H.open('policyDoc', { busId: 'b4', policyId: 'po-b4-' + H.dayStr(200) }); await H.sleep(150);
    var img = H.q('img.in-doc.in-doc-img', H.topEl());
    out.img = img && { src: img.getAttribute('src'), ref: img.getAttribute('referrerpolicy') };
    return out;
  });
  assert.strictEqual(r.pdf.src, '/uploads/t4.pdf#toolbar=0&navpanes=0');
  assert.strictEqual(r.pdf.ref, 'no-referrer');
  assert.strictEqual(r.pdf.control, 'ins-doc');
  assert.strictEqual(r.hrefs, 0, 'no href on a document\'s address');
  assert.deepStrictEqual(r.img, { src: '/uploads/t4.jpg', ref: 'no-referrer' });
});

/* ---- section 5: the controls ---- */
check('every control id section 5 gives these sheets is in the body the sheet draws, and is declared to App', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('office');
    var host = document.createElement('div'); document.body.appendChild(host);
    NextInsurance.body(host, H.ctx(), 'screen'); out.screen = !!H.q('[data-control="ins-fill"]', host);
    H.reset('owner');
    async function sheet(key, name, args, ctl) {
      await H.open(name, args); await H.sleep(150);
      out[key] = !!H.q('[data-control="' + ctl + '"]', H.topEl());
      Kit.sheet.close(); await H.sleep(350);
    }
    await sheet('list', 'insuranceList', {}, 'ins-list-fill');
    await sheet('walk', 'insWalk', {}, 'ins-walk-save');
    await sheet('policy', 'policy', { busId: 'b1' }, 'ins-renew');
    await sheet('form', 'insForm', { busId: 'b1', mode: 'renew' }, 'ins-save');
    await sheet('mark', 'insMark', { busId: 'b1', what: 'hand' }, 'ins-mark-save');
    await sheet('markOff', 'insMark', { busId: 'b1', what: 'off' }, 'ins-mark-save');
    await sheet('doc', 'policyDoc', { busId: 'b4', policyId: 'po-b4-' + H.dayStr(200) }, 'ins-doc');
    out.declared = App.controls();
    out.slot = JSON.stringify(App.slotRows('busesTop', H.ctx()));
    return out;
  });
  ['screen', 'list', 'walk', 'policy', 'form', 'mark', 'markOff', 'doc'].forEach((k) => assert.strictEqual(r[k], true, k + ': its control id is not in the body'));
  const flat = JSON.stringify(r.declared);
  ['ins-fill', 'ins-list-fill', 'ins-walk-save', 'ins-renew', 'ins-save', 'ins-mark-save', 'ins-doc'].forEach((id) => assert.ok(flat.indexOf(id) >= 0, id + ' is declared'));
  assert.ok(/fleet-insurance/.test(r.slot) && /insuranceList/.test(r.slot), 'the Fleet row opens insuranceList: ' + r.slot);
});

/* ---- words and the rules not restated ---- */
/* the two sources as the page was given them (a mutant's, when one is in): the static checks read these, not the disk */
let SRC_SCREEN = '', SRC_SHEETS = '';
check('words: every row of the spec\'s 8.2 and 8.7 is registered, English and Hindi, as written (a missing, empty or different word is red)', async (page) => {
  const spec = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'));
  const a = spec.indexOf('### 8.2'), b = spec.indexOf('### 8.3'), c = spec.indexOf('### 8.7');
  const rows = [];
  spec.slice(a, b).split('\n').forEach((l) => { const m = /^\| `(\w+)`( new)? \| (.*) \| (.*) \|$/.exec(l); if (m) rows.push([m[1], m[3], m[4]]); });
  spec.slice(c).split('\n').forEach((l) => { const m = /^\| sheets\/insurance\.js \| `(\w+)` \| (.*) \| (.*) \|$/.exec(l); if (m) rows.push([m[1], m[2], m[3]]); });
  assert.ok(rows.length > 100, 'the spec rows were read: ' + rows.length);
  const r = await page.evaluate(function (rs) {
    var all = W.all(), lack = [], noHi = [], wrongEn = [], wrongHi = [];
    rs.forEach(function (x) {
      var w = all[x[0]];
      if (!w) { lack.push(x[0]); return; }
      if (!w.hi) noHi.push(x[0]);
      if (w.en !== x[1]) wrongEn.push(x[0]);
      if (w.hi !== x[2]) wrongHi.push(x[0]);
    });
    return { lack: lack, noHi: noHi, wrongEn: wrongEn, wrongHi: wrongHi };
  }, rows);
  assert.deepStrictEqual(r.lack, [], 'in the spec and not registered');
  assert.deepStrictEqual(r.noHi, [], 'no Hindi');
  assert.deepStrictEqual(r.wrongEn, [], 'English differs from the spec row');
  assert.deepStrictEqual(r.wrongHi, [], 'Hindi differs from the spec row');
});

check('words: every id the two files ask W.t for is registered with English and Hindi, and every id they name has Hindi', async (page) => {
  const asked = {}, named = {};
  [SRC_SCREEN, SRC_SHEETS].forEach((s) => {
    (s.match(/\bt\('(\w+)'/g) || []).forEach((m) => { asked[/'(\w+)'/.exec(m)[1]] = true; });
    (s.match(/'((?:po|in|sh|rt|adPl_)\w+)'/g) || []).forEach((m) => { named[/'(\w+)'/.exec(m)[1]] = true; });
  });
  const list = Object.keys(asked), maybe = Object.keys(named);
  assert.ok(list.length > 40, 'ids found: ' + list.length);
  const r = await page.evaluate(function (a) {
    var all = W.all(), lack = [], noHi = [];
    a.asked.forEach(function (id) { if (!all[id]) lack.push(id); else if (!all[id].hi) noHi.push(id); });
    a.named.forEach(function (id) { if (all[id] && !all[id].hi) noHi.push(id); });
    return { lack: lack, noHi: noHi };
  }, { asked: list, named: maybe });
  assert.deepStrictEqual(r.lack, [], 'asked for and not registered');
  assert.deepStrictEqual(r.noHi, [], 'registered without Hindi');
});

/* ---- 2.7: could not read the device ---- */
check('a device read that fails is "could not read" with a way to try again (never "the record is gone"), in the policy, the form, the document and the walk', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    function state() { var e = H.topEl(); return { retry: !!H.q('[data-act="inRetry"]', e), gone: /no longer on the register/.test(e.textContent) }; }
    async function one(key, name, args, ok) {
      H.reset('owner'); X.failRead = true;
      await H.open(name, args); await H.sleep(400);
      out[key] = state();
      X.failRead = false;
      var b = H.q('[data-act="inRetry"]', H.topEl());
      if (b) b.click();
      await H.sleep(500);
      out[key].after = ok();
      while (Kit.sheet.top()) { Kit.sheet.close(); await H.sleep(350); }
    }
    await one('policy', 'policy', { busId: 'b1' }, function () { return !!H.q('.k-hero', H.topEl()); });
    await one('form', 'insForm', { busId: 'b2', mode: 'add' }, function () { return !!H.q('#in-num', H.topEl()); });
    await one('doc', 'policyDoc', { busId: 'b4', policyId: 'po-b4-' + H.dayStr(200) }, function () { return !!H.q('iframe.in-doc', H.topEl()); });
    await one('walk', 'insWalk', {}, function () { return H.reg() === 'ZZ01 TA 0001'; });
    return out;
  });
  ['policy', 'form', 'doc', 'walk'].forEach((k) => {
    assert.strictEqual(r[k].retry, true, k + ': a retry act is drawn');
    assert.strictEqual(r[k].gone, false, k + ': not drawn as gone');
    assert.strictEqual(r[k].after, true, k + ': the retry reads again and draws what it read (the walk back at the bus it lost)');
  });
});

/* ---- 2.3: the desk opens a sheet again on the same handle ---- */
check('onOpen run a second time on the same handle: one attach, one click per Enter (listeners do not stack)', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    var attach = 0, orig = Insure.attachDoc;
    Insure.attachDoc = function () { attach++; return orig.apply(this, arguments); };
    H.reset('owner');
    var h = await H.open('policy', { busId: 'b1' });
    var again = App.registry().sheets.policy.fn || App.registry().sheets.policy;
    var spec2 = (typeof again === 'function' ? again : again.fn)({ busId: 'b1' }, H.ctx());
    spec2.onOpen(h); await H.sleep(300);
    var el = H.topEl(), inp = H.q('#in-pfile', el);
    var dt = new DataTransfer(); dt.items.add(new File(['%PDF-1.4 test'], 'a.pdf', { type: 'application/pdf' }));
    inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
    await H.sleep(600);
    out.attach = attach;
    Insure.attachDoc = orig;
    while (Kit.sheet.top()) { Kit.sheet.close(); await H.sleep(350); }

    H.reset('owner');
    var h2 = await H.open('insForm', { busId: 'b2', mode: 'add' });
    var reg2 = App.registry().sheets.insForm;
    var sp = (typeof reg2 === 'function' ? reg2 : reg2.fn)({ busId: 'b2', mode: 'add' }, H.ctx());
    sp.onOpen(h2); await H.sleep(300);
    var e2 = H.topEl(); H.fill(e2, { 'in-num': 'TESTPOL-D1', 'in-exp': H.dayStr(300) });
    var clicks = 0; H.primary().addEventListener('click', function () { clicks++; }, true);
    var n = H.q('#in-num', e2); n.focus(); H.key(n, 'Enter');
    await H.sleep(400);
    out.clicks = clicks;
    out.saved = X.stores.policies.filter(function (p) { return p.busId === 'b2'; }).length;
    return out;
  });
  assert.strictEqual(r.attach, 1, 'a chosen document is attached once');
  assert.strictEqual(r.clicks, 1, 'Enter presses Save once');
  assert.strictEqual(r.saved, 1);
});

/* ---- 2.1 and 9: no confirm after a save. A real choice of a file fires `input` and then `change` (Chrome); the older checks sent only `change`. ---- */
const SAVED = 'a document attached on the policy is saved, not typed: after `input` then `change`, closing asks nothing (office and phone, document and photo)';
check(SAVED, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {}, mm = window.matchMedia;
    async function pick(id, coarse) {
      window.matchMedia = coarse ? function () { return { matches: true }; } : mm;
      H.reset('office'); await H.open('policy', { busId: 'b1' }); await H.sleep(200);
      var el = H.topEl(), inp = H.q('#' + id, el), dt = new DataTransfer();
      dt.items.add(new File(['%PDF-1.4 test'], 'a.pdf', { type: 'application/pdf' }));
      inp.files = dt.files;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      await H.sleep(600);
      var res = { dirty: Kit.sheet.top().dirty() };
      H.q('.k-close', H.topEl()).click(); await H.sleep(350);
      res.asked = !!document.querySelector('.k-dialog');
      res.open = !!Kit.sheet.top();
      while (document.querySelector('.k-dialog [data-v="1"]')) { document.querySelector('.k-dialog [data-v="1"]').click(); await H.sleep(350); }
      while (Kit.sheet.top()) { Kit.sheet.close(); await H.sleep(350); }
      return res;
    }
    out.file = await pick('in-pfile', false);
    out.photo = await pick('in-pphoto', true);
    window.matchMedia = mm;
    return out;
  });
  ['file', 'photo'].forEach(function (k) {
    assert.deepStrictEqual(r[k], { dirty: false, asked: false, open: false }, k + ': ' + JSON.stringify(r[k]));
  });
});

/* ---- section 5: every act that writes tests the capability again ---- */
check('every act that writes tests the insurance capability again: a login without it writes nothing', async (page) => {
  const r = await page.evaluate(async function () {
    var out = {}, W0 = function () { return X.putMany + X.stores.policies.length; };
    function stop() { S.user = { id: 'u-drv', name: 'Test Driver', role: 'driver' }; }
    async function closeAll() { while (Kit.sheet.top()) { Kit.sheet.close(); await H.sleep(350); } }
    var attach = 0, orig = Insure.attachDoc;
    Insure.attachDoc = function () { attach++; return orig.apply(this, arguments); };
    /* the form */
    H.reset('office'); await H.open('insForm', { busId: 'b2', mode: 'add' }); await H.sleep(100);
    H.fill(H.topEl(), { 'in-num': 'TESTPOL-C1', 'in-exp': H.dayStr(300) }); stop(); H.primary().click(); await H.sleep(300);
    out.form = { puts: X.putMany, recs: X.stores.policies.filter(function (p) { return p.busId === 'b2'; }).length, toast: H.toast() };
    await closeAll();
    /* in hand and off the road */
    H.reset('office'); await H.open('insMark', { busId: 'b1', what: 'hand' }); await H.sleep(100); stop(); H.primary().click(); await H.sleep(300);
    out.hand = X.stores.policies.filter(function (p) { return p.id === 'hand-b1'; }).length;
    await closeAll();
    H.reset('office'); await H.open('insMark', { busId: 'b1', what: 'off' }); await H.sleep(100);
    H.q('[data-act="inOff"][data-args="sold"]', H.topEl()).click(); stop(); H.primary().click(); await H.sleep(300);
    out.off = X.stores.policies.filter(function (p) { return p.id === 'off-b1'; }).length;
    await closeAll();
    /* back on the road */
    H.reset('office'); await H.open('policy', { busId: 'b5' }); await H.sleep(150); stop(); H.primary().click(); await H.sleep(300);
    out.backOn = X.stores.policies.filter(function (p) { return p.id === 'off-b5'; })[0].on;
    await closeAll();
    /* a document attached on the policy */
    H.reset('office'); await H.open('policy', { busId: 'b1' }); await H.sleep(150);
    var inp = H.q('#in-pfile', H.topEl()), dt = new DataTransfer(); dt.items.add(new File(['%PDF-1.4 test'], 'a.pdf', { type: 'application/pdf' }));
    stop(); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); await H.sleep(400);
    out.attach = attach; Insure.attachDoc = orig;
    await closeAll();
    /* the walk: save, and not on the road */
    H.reset('office'); await H.open('insWalk', {}); await H.sleep(150); H.walkFill(1); stop(); await H.walkSave();
    out.walkSave = { puts: X.putMany, reg: H.reg() };
    await closeAll();
    H.reset('office'); await H.open('insWalk', {}); await H.sleep(150);
    H.q('[data-act="inOffOpen"]', H.topEl()).click(); H.q('[data-act="inOff"][data-args="sold"]', H.topEl()).click(); stop();
    H.q('[data-act="inOffSave"]', H.topEl()).click(); await H.sleep(300);
    out.walkOff = X.stores.policies.filter(function (p) { return p.id === 'off-b1'; }).length;
    return out;
  });
  assert.deepStrictEqual([r.form.puts, r.form.recs], [0, 0], 'the form wrote');
  assert.ok(/cannot open/i.test(r.form.toast), 'and said so: ' + r.form.toast);
  assert.strictEqual(r.hand, 0, 'in hand wrote');
  assert.strictEqual(r.off, 0, 'not on the road wrote');
  assert.strictEqual(r.backOn, true, 'back on the road wrote');
  assert.strictEqual(r.attach, 0, 'a document was attached');
  assert.deepStrictEqual(r.walkSave, { puts: 0, reg: 'ZZ01 TA 0001' }, 'the walk saved');
  assert.strictEqual(r.walkOff, 0, 'the walk marked a bus off the road');
});

check('the two files restate no rule and carry no colour, emoji or document href (spec 9)', async () => {
  [['screens/insurance.js', SRC_SCREEN], ['sheets/insurance.js', SRC_SHEETS]].forEach(([name, src]) => {
    const code = src.split('\n').filter((l) => !/^\s*(\/\*|\*|\/\/)/.test(l) && !/^\s+\w+: \{ en: '/.test(l)).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(code.replace(/&#\d+;/g, '')), name + ': a hex colour');
    assert.ok(!/rgba?\(|hsla?\(|oklch|color-mix/.test(code), name + ': a colour function');
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(code), name + ': an emoji');
    assert.ok(!/86400000|getTime\(|setDate\(/.test(code), name + ': a date sum');
  });
  assert.ok(!/href/.test(SRC_SCREEN), 'no href on the list');
  const hrefs = SRC_SHEETS.match(/href="/g) || [];
  assert.ok(hrefs.length <= 1, 'at most one href in the sheets (the Drive folder): ' + hrefs.length);
});

/* ===================================================================================================== run */

async function main() {
  const browser = await launch();
  let fails = 0;
  try {
    const results = await runSuite(browser, null);
    results.forEach((r) => { if (r.ok) console.log('  ok  ' + r.name); else { fails++; console.log(' FAIL ' + r.name + '\n        ' + r.msg); } });
    if (!fails && process.env.INS_NO_MUTANTS !== '1') {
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

const RF = 'a device read that fails is "could not read" with a way to try again (never "the record is gone"), in the policy, the form, the document and the walk';
const SC = 'next/screens/insurance.js', SH = 'next/sheets/insurance.js';
const MUTANTS = [
  { name: 'number() ignores whether a sync has landed', file: SC, from: 'if (!info || !info.lastSyncAt) return null;', to: 'if (!info) return null;', red: 'number(): null before a pull, with an unread store, with no buses; expired plus none after' },
  { name: 'the tab does not ask for its stores', file: SC, from: 'count: function (ctx) { askFor(ctx); return', to: 'count: function (ctx) { return', red: N_ASKS },
  { name: 'the tab asks for its stores at every draw', file: SC, from: 'if (askedFor === c || ', to: 'if (', red: N_ASKS },
  { name: 'number() draws 0 for no buses', file: SC, from: 'if (!liveBuses(c).length) return null;', to: '', red: 'number(): null before a pull, with an unread store, with no buses; expired plus none after' },
  { name: 'an unread store is read as loaded', file: SC, from: "if (un[STORES[i]]) return 'fail';", to: '', red: 'TRIPWIRE: a store marked unread draws no 0 anywhere (the screen, the sheet, the Fleet row)' },
  { name: 'the list is drawn behind the walk', file: SC, from: 'if (mount && walkOpen) {', to: 'if (false) {', red: 'a sync during the walk: a real sync (App.onData) leaves the form node, the cursor and the list behind alone; the list is drawn once when the walk closes' },
  { name: 'the search is not forgiving of spaces and dashes', file: SC, from: "replace(/[\\s\\-]+/g, '')", to: "replace(/x/g, '')", red: 'a sync on the list: the search box is the same node and keeps what was typed; the results follow it' },
  { name: 'the walk carries the number', file: SH, from: "return { insurer: trim(c.insurer), newInsurer: '', number: '',", to: "return { insurer: trim(c.insurer), newInsurer: '', number: 'CARRIED',", red: 'walk: Save and next carries the insurer, cover, start and expiry, and never the number, premium, IDV or document' },
  { name: 'Enter while composing saves', file: SH, from: 'if (ev.isComposing || ev.keyCode === 229) return;', to: '', red: 'walk: Enter saves from the number, dates, premium and IDV boxes; not while composing, not held down' },
  { name: 'Enter held down saves again', file: SH, from: 'if (ev.repeat) return;', to: '', red: 'walk: Enter saves from the number, dates, premium and IDV boxes; not while composing, not held down' },
  { name: 'the office is offered "A new insurer"', file: SH, from: 'if (Rr.mayAddInsurer()) opts.push', to: 'if (true) opts.push', red: 'form: the office never sees "A new insurer"; the owner does; offline the insurer is disabled and says why' },
  { name: 'a skip never leaves the bus', file: SH, from: 'if (w.again[id]) {', to: 'if (false) {', red: 'walk: Skip puts the bus at the end once, and a second Skip leaves it; the end says the tally and offers the skipped again' },
  { name: 'the walk is never clean again after a clear', file: SH, from: 'function afterInput() { if (!touched()) h.clean(); }', to: 'function afterInput() {}', red: 'walk: Stop asks nothing after three saves; after a number is typed it asks, in the walk\'s own words' },
  { name: 'the document viewer sends a referrer', file: SH, from: 'referrerpolicy="no-referrer" title="\' + esc(title)', to: 'title="\' + esc(title)', red: 'policyDoc: an image or a PDF in the viewer, never an href on its address' }
  ,{ name: 'the sections are drawn in another order', file: SC, from: 'list.sections.forEach(function (sec) {', to: 'list.sections.slice().reverse().forEach(function (sec) {', red: 'the list: sections in the spec\'s order, the sixth outside the counts, "Fill in" counts the walk' }
  ,{ name: 'the unlisted group is drawn for a login that cannot add a bus', file: SC, from: "if (!regs.length || !ctx.can('addBus')) return '';", to: "if (!regs.length) return '';", red: 'the list: the "running, not in the bus list" group is for addBus only (the owner), not the office' }
  ,{ name: 'a bus filled meanwhile is not passed over', file: SH, from: 'if (R().walkList(read, ctx.now()).indexOf(id) < 0) {', to: 'if (false) {', red: 'walk: a bus filled meanwhile is passed over, and the status line says who and when (or that it was filled)' }
  ,{ name: 'the off-road panel saves without a reason', file: SH, from: "return R().offProblem(w.off ? w.off.reason : '', why ? why.value : '');", to: 'return null;', red: 'walk: marking a bus not on the road: the panel, the reason, then on to the next bus' }
  ,{ name: 'the form hint is never the rule\'s reason', file: SH, from: 'if (!f.saving) setPrimary(el, !!reason, reason ? IW().formWhy(reason) : \'\');', to: "if (!f.saving) setPrimary(el, !!reason, '');", red: 'form: each reason is the hint, the first one in Insure\'s order; a press on a disabled Save puts the cursor in the field' }
  ,{ name: 'Renew fills in last year\'s premium', file: SH, from: 'vals: R().valuesFor(m, st, d.garage, online, null) });', to: "vals: Object.assign(R().valuesFor(m, st, d.garage, online, null), { premium: '5000' }) });", red: 'form: Renew fills in nothing of last year\'s (number, premium, IDV); the old figures are only said' }
  ,{ name: 'the form stays open after a save', file: SH, from: "        h.close();\n        ctx.redraw();\n      });\n    }, function () {\n      f.saving = false;", to: "        ctx.redraw();\n      });\n    }, function () {\n      f.saving = false;", red: 'form: Save writes through Insure, says it once, closes; offline it says it is on the phone' }
  ,{ name: 'a bus with no policy has a dead document row', file: SH, from: "if (Rr.canAttach(st) || (st.paper && st.state !== 'offroad')) out", to: 'out', red: 'policy: each state has its own hero and footer' }
  ,{ name: 'a document not taken is not said beside the one before it', file: SH, from: " || st.docRefused, open = '';", to: ", open = '';", red: 'policy: a new document the server did not take: said on this phone, beside the one before it, which still opens' }
  ,{ name: 'a document not taken hides the one before it', file: SH, from: 'if (!again) return open;', to: "if (!again) return open; open = '';", red: 'policy: a new document the server did not take: said on this phone, beside the one before it, which still opens' }
  ,{ name: 'an expired policy is drawn as none', file: SH, from: "h = { label: W.t('poBExpired'), value:", to: "h = { label: W.t('poBNone'), value:", red: 'policy: each state has its own hero and footer' }
  ,{ name: 'a refused save can be let go offline', file: SH, from: "b('inRefAgain', 'inRefAgain', false) + b('inRefLeave', 'inRefLeave', !online)", to: "b('inRefAgain', 'inRefAgain', false) + b('inRefLeave', 'inRefLeave', false)", red: 'policy: a refused save as the office (two buttons) and the owner (one); letting go needs a connection, entering again does not' }
  ,{ name: 'in hand drops the note', file: SH, from: "R().markInHand(busId, note ? note.value : '')", to: "R().markInHand(busId, '')", red: 'policy: in hand is written through Insure and shown; back on the road writes at once' }
  ,{ name: 'a control id is not in the body', file: SC, from: "control: frame === 'sheet' ? 'ins-list-fill' : 'ins-fill'", to: "control: frame === 'sheet' ? 'ins-list-fill' : 'ins-fillx'", red: 'every control id section 5 gives these sheets is in the body the sheet draws, and is declared to App' }
  ,{ name: 'a Hindi word differs from the spec', file: SH, from: "inBackList: { en: 'Back to Insurance', hi: 'बीमा पर वापस' }", to: "inBackList: { en: 'Back to Insurance', hi: 'वापस' }", red: 'words: every row of the spec\'s 8.2 and 8.7 is registered, English and Hindi, as written (a missing, empty or different word is red)' }
  ,{ name: 'a word is asked for and not registered', file: SH, from: "W.t('poStop')", to: "W.t('poStopX')", red: 'words: every id the two files ask W.t for is registered with English and Hindi, and every id they name has Hindi' }
  ,{ name: 'a landed sync redraws the walk\'s form', file: SH, from: "if (w.closed) return;\n          var rows = refusalRows(ctx), i;", to: "if (w.closed) return;\n          if (w.cur) h.update(walkBody(w.cur));\n          var rows = refusalRows(ctx), i;", red: 'a sync during the walk: a real sync (App.onData) leaves the form node, the cursor and the list behind alone; the list is drawn once when the walk closes' }
  ,{ name: 'a landed sync moves the cursor', file: SH, from: "if (w.closed) return;\n          var rows = refusalRows(ctx), i;", to: "if (w.closed) return;\n          var nn = el.querySelector('#in-num'); if (nn && nn.setSelectionRange) nn.setSelectionRange(0, 0);\n          var rows = refusalRows(ctx), i;", red: 'a sync during the walk: a real sync (App.onData) leaves the form node, the cursor and the list behind alone; the list is drawn once when the walk closes' }
  ,{ name: 'the policy read failure is drawn as gone', file: SH, from: "bad = d === 'fail' || unreadNow(),", to: "bad = d === 'fail',", red: RF }
  ,{ name: 'the form read failure is drawn as gone', file: SH, from: "if (d === 'fail' || unreadNow()) { h.update(failHtml()); setFoot", to: "if (d === 'fail') { h.update(failHtml()); setFoot", red: RF }
  ,{ name: 'the document read failure is drawn as gone', file: SH, from: 'if (unreadNow()) { h.update(failHtml()); return; }', to: '', red: RF }
  ,{ name: 'the document read failure has no retry act', file: SH, from: "return Kt().error({ title: W.t('poReadFail'), act: 'inRetry' });", to: "return Kt().error({ title: W.t('poReadFail') });", red: RF }
  ,{ name: 'the walk does not see the device read failure', file: SH, from: 'if (unreadNow()) return failStep(id, t);', to: '', red: RF }
  ,{ name: 'the walk loses the bus on a read failure', file: SH, from: 'w.queue.unshift(id);', to: '', red: RF }
  ,{ name: 'a colour is written into the list', file: SC, from: 'function norm(s) {', to: "var BAD = '#ff0000'; function norm(s) {", red: 'the two files restate no rule and carry no colour, emoji or document href (spec 9)' }
  ,{ name: 'listeners stack on a second onOpen', file: SH, from: 'if (!m[key]) {', to: 'if (true) {', red: 'onOpen run a second time on the same handle: one attach, one click per Enter (listeners do not stack)' }
  ,{ name: 'a write does not test the capability again', file: SH, from: "if (!ok) Kt().toast(W.t('shNoOpen'));\n    return ok;", to: 'return true;', red: 'every act that writes tests the insurance capability again: a login without it writes nothing' }
  ,{ name: 'the policy document box counts as typing', file: SH, from: 'id="in-pfile" type="file" data-k-saved', to: 'id="in-pfile" type="file"', red: SAVED }
  ,{ name: 'the policy photo box counts as typing', file: SH, from: 'id="in-pphoto" type="file" data-k-saved', to: 'id="in-pphoto" type="file"', red: SAVED }
];
main().catch((e) => { console.log(' FAIL ' + (e && e.stack || e)); process.exit(1); });
