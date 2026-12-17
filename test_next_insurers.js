/* Tests for slice 3 of Saathi Next insurance: Insurers (next/sheets/insurers.js), the Garage setup row (setup.js), busAdd {reg} and busPaper
 * insurance (busadmin.js), the incident's bus and photos (crew.js), and the Fleet insurance row and badge (screens/fleet.js).
 * Run: node test_next_insurers.js   (drives a real Chrome over next_cdp.js on a page it builds itself: no server, no port.
 *      INSURERS_NO_MUTANTS=1 skips the mutant pass at the foot.)
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 11.4, 2.3, 2.7 to 2.9, 4.12, 4.14, 4.15, 4.16, 5, 8.5, 8.7.
 *
 * WHAT IT HOLDS (the names are the ones in the output)
 *   insurers      add, change, remove with its question (none, one, many; Cancel writes nothing), the problems in the rule's order as the
 *                 hint, offline off with the reason, the office locked, a garage copy without its money fields refuses to save, a read
 *                 failure is "could not read" with a retry, a sync draws the list only when it changed and never the form
 *   every write   re-tests its capability at the moment of writing: a login that lost it writes nothing (insurer save, remove, add; incident)
 *   onOpen twice  on the same handle: one listener, one record
 *   busPaper      TRIPWIRE: with kind insurance it draws no file box and no Remove; it opens the policy for `insurance`, locks for the others
 *   fleet         the insurance row and the badge come from Insure.stateOf; none for off the road, not seen, or an unread store
 *   incident      the seat's bus picked, changed, none; six photos, marked as this phone's in the same write and queued after it; an accident
 *                 shows Prepare and writes no second incident; another kind closes
 *   words         every row of spec 8.5 and 8.7 that these files register, English and Hindi, whole text
 *
 * EVERY CHECK WAS SHOWN RED. MUTANTS at the foot breaks one line of one source (in memory; the files on disk are never touched), names the
 * check that must go red, and the run asserts that it does. A mutant whose `from` text is gone from the source is itself a failure. */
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
  'next/insurewords.js', 'next/screens/today.js', 'next/screens/fleet.js', 'next/sheets/busadmin.js', 'next/sheets/crew.js', 'next/sheets/setup.js', 'next/sheets/insurers.js'];
const STYLES = ['tokens.css', 'kit.css', 'frame.css', 'sheets/sheets.css', 'sheets/insurance.css', 'screens/floor.css', 'screens/owner.css'];
const IS = 'next/sheets/insurers.js', CR = 'next/sheets/crew.js', FL = 'next/screens/fleet.js', BA = 'next/sheets/busadmin.js', SU = 'next/sheets/setup.js';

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

/* the words the spec's tables give, read from the document itself: id -> [English, Hindi] */
function specWords() {
  const doc = read(path.join(ROOT, 'docs/v2/plan/insurance-tracker-next-ui.md'));
  const out = {};
  const a = doc.indexOf('### 8.5 '), b = doc.indexOf('### 8.6 ');
  const c = doc.indexOf('### 8.7 '), d = doc.indexOf('## 9. ');
  [doc.slice(a, b), doc.slice(c, d)].forEach((part) => {
    part.split('\n').forEach((line) => {
      let m = /^\| `([A-Za-z0-9_]+)`( new)? \| (.*) \| (.*) \|$/.exec(line);
      if (m) { out[m[1]] = [m[3], m[4]]; return; }
      m = /^\| [a-z/\.]+ \| `(adPl_[A-Za-z]+)` \| (.*) \| (.*) \|$/.exec(line);
      if (m) out[m[1]] = [m[2], m[3]];
    });
  });
  return out;
}

/* ===================================================================================================== the page */

const PAGE = function () {
  var NOW = new Date(2026, 11, 17, 12, 0).getTime(), DAY = 86400000;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayStr(off) { var d = new Date(NOW + off * DAY); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var X = { stores: {}, unread: [], sync: null, puts: [], log: [], kicks: 0, opened: [], photoN: 0, failPut: false, failRead: false, hold: false, waiting: [], release: function () { X.hold = false; var w = X.waiting; X.waiting = []; w.forEach(function (f) { f(); }); } };
  window.X = X;
  window.S = { user: null, route: null, cache: {} };
  W.register({ rtBusGone: { en: 'This bus is no longer on the register', hi: 'यह बस अब रजिस्टर में नहीं है' } });
  window.NextJob = { shrink: function () { X.photoN++; return Promise.resolve('data:image/jpeg;base64,PHOTO' + X.photoN); } };
  function keyOf(store, o) { return store === 'meta' ? (o.key || o.id) : o.id; }
  function upsert(store, o) {
    var l = X.stores[store] = X.stores[store] || [], i;
    for (i = 0; i < l.length; i++) if (keyOf(store, l[i]) === keyOf(store, o)) { l[i] = JSON.parse(JSON.stringify(o)); return; }
    l.push(JSON.parse(JSON.stringify(o)));
  }
  window.DB = {
    all: function (s) { if (X.failRead) return Promise.reject(new Error('read failed')); return Promise.resolve((X.stores[s] || []).slice()); },
    get: function (s, id) { if (X.failRead) return Promise.reject(new Error('read failed')); var l = X.stores[s] || [], i; for (i = 0; i < l.length; i++) if (keyOf(s, l[i]) === id) return Promise.resolve(JSON.parse(JSON.stringify(l[i]))); return Promise.resolve(null); },
    put: function (s, o) { if (X.failPut) return Promise.reject(new Error('put failed')); X.log.push('put:' + s); X.puts.push({ store: s, obj: JSON.parse(JSON.stringify(o)) }); upsert(s, o); return Promise.resolve(o); },
    putMany: function () { return Promise.resolve(); }, gen: function () { return 1; }
  };
  window.Cache = {
    load: function (names) {
      function go() { names.forEach(function (n) { if (X.unread.indexOf(n) < 0) S.cache[n] = (X.stores[n] || []).slice(); }); }
      if (X.hold) return new Promise(function (res) { X.waiting.push(function () { go(); res(); }); });
      go(); return Promise.resolve();
    },
    unread: function () { return X.unread.slice(); }
  };
  window.Sync = {
    info: function () { return X.sync; }, now: function () { return NOW; }, kick: function () { X.kicks++; },
    pendingIds: function () { return []; }, refused: function () { return []; },
    markTaken: function (r, f, p) { X.log.push('taken'); r.__taken = (r.__taken || 0) + 1; },
    queuePhoto: function (s, id, f, p) { X.log.push('queued:' + s + ':' + f); }
  };
  function paper(number, off) { return { type: 'Insurance', number: number, expiry: Insure.msOf(dayStr(off)) }; }
  function bus(id, n, o) { var b = { id: id, regNo: 'ZZ01 TS 000' + n, model: 'Test Model', docs: [] }; for (var k in (o || {})) b[k] = o[k]; return b; }
  function rec(busId, number, off) { return { id: 'po-' + busId + '-' + dayStr(off), kind: 'policy', busId: busId, number: number, start: dayStr(off - 364), expiry: dayStr(off), premium: 5000, idv: 100000, cover: 'comp', pdf: [], how: 'add' }; }
  /* b1 expired, b2 soon (10 days), b3 insured and seated by d1, b4 off the road with an expired paper, b5 expired and not seen (not in the active list), b6 no policy */
  function fixture() {
    var buses = [bus('b1', 1, { docs: [paper('TESTPOL-B1', -400)] }), bus('b2', 2, { docs: [paper('TESTPOL-B2', 10)] }), bus('b3', 3, { docs: [paper('TESTPOL-B3', 200)] }),
      bus('b4', 4, { docs: [paper('TESTPOL-B4', -400)] }), bus('b5', 5, { docs: [paper('TESTPOL-B5', -400)] }), bus('b6', 6)];
    var policies = [rec('b1', 'TESTPOL-B1', -400), rec('b2', 'TESTPOL-B2', 10), rec('b3', 'TESTPOL-B3', 200), rec('b4', 'TESTPOL-B4', -400), rec('b5', 'TESTPOL-B5', -400),
      { id: 'off-b4', kind: 'off', busId: 'b4', on: true, reason: 'sold', by: 'u-own', at: NOW - DAY }];
    var act = { key: 'insActive', id: 'insActive', asOf: NOW, at: NOW, buses: ['b1', 'b2', 'b3', 'b4', 'b6'].map(function (id) { return { busId: id, reg: '' }; }) };
    var links = {}; links[ClaimRules.policyKey('TESTPOL-B3')] = 'ins-a'; links[ClaimRules.policyKey('TESTPOL-B2')] = 'ins-a';
    var garage = { id: 'garage', key: 'garage', biz: 'Test Garage', insurers: [
      { id: 'ins-b', name: 'Test Insurer Beta', email: '', cc: [], hours: null },
      { id: 'ins-a', name: 'Test Insurer Alpha', email: 'claims@alpha.example', cc: ['agent@alpha.example'], hours: 24 }], policyInsurer: links };
    var drivers = [{ id: 'd1', name: 'Test Driver One', crewRole: 'driver', status: 'active', busId: 'b3', driverSlot: 1 }, { id: 'd2', name: 'Test Driver Two', crewRole: 'driver', status: 'active' }];
    return { buses: buses, policies: policies, meta: [act, garage], drivers: drivers, incidents: [], users: [] };
  }
  var USERS = { office: { id: 'u-off', name: 'Test Office', role: 'office' }, owner: { id: 'u-own', name: 'Test Owner', role: 'owner' },
    supervisor: { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' }, driver: { id: 'u-drv', name: 'Test Driver', role: 'driver' } };
  App.defineSheet('policy', function (args) { X.opened.push(['policy', args]); return null; });
  App.defineSheet('claim', function (args) { X.opened.push(['claim', args]); return { name: 'claim', title: 'Test claim', detent: 'medium', body: '<p>claim</p>' }; });

  var H = window.H = {
    NOW: NOW, dayStr: dayStr,
    sleep: function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); },
    reset: function (role, mutate) {
      Array.prototype.slice.call(document.querySelectorAll('.k-sheet, .k-scrim, .k-dialog, .k-toast')).forEach(function (n) { n.parentNode && n.parentNode.removeChild(n); });
      while (Kit.sheet.top()) { Kit.sheet.close(); }
      document.body.innerHTML = ''; document.body.className = '';
      W.setLang('en');
      var f = fixture();
      if (mutate) mutate(f);
      X.stores = f; X.unread = []; X.puts = []; X.log = []; X.kicks = 0; X.opened = []; X.photoN = 0; X.failPut = false; X.failRead = false; X.hold = false; X.waiting = [];
      X.sync = { status: 'online', lastSyncAt: NOW - 1000 };
      S.user = USERS[role || 'owner']; S.route = null; S.cache = {};
      Insure._reset();
      Object.keys(f).forEach(function (n) { S.cache[n] = (f[n] || []).slice(); });
    },
    login: function (role) { S.user = USERS[role]; },
    ctx: function () { return App.context(false); },
    top: function () { return Kit.sheet.top(); },
    topEl: function () { var t = Kit.sheet.top(); return t ? t.el : null; },
    q: function (sel, el) { return (el || document).querySelector(sel); },
    qa: function (sel, el) { return Array.prototype.slice.call((el || document).querySelectorAll(sel)); },
    text: function (sel, el) { var n = (el || document).querySelector(sel); return n ? n.textContent : null; },
    open: function (name, args) { var h = App.sheet(name, args); return Promise.resolve(h).then(function (hh) { return H.sleep(150).then(function () { return hh; }); }); },
    input: function (el, v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); },
    key: function (el, key, init) { var ev = new KeyboardEvent('keydown', Object.assign({ key: key, bubbles: true, cancelable: true }, init || {})); el.dispatchEvent(ev); return ev.defaultPrevented; },
    toast: function () { var t = document.querySelector('.k-toast'); return t ? t.textContent : ''; },
    primary: function () { return H.q('.k-sheet-act .k-btn-primary', H.topEl()); },
    hint: function () { var n = H.q('.k-sheet-act .k-hint', H.topEl()); return n ? n.textContent.replace(/\u00a0/g, '').trim() : null; },
    garage: function () { return X.stores.meta.filter(function (m) { return m.key === 'garage'; })[0]; },
    insurerRows: function (el) { return H.qa('[data-act="inOpen"]', el || H.topEl()).map(function (r) { return { title: H.text('.k-row-title', r), sub: H.text('.k-row-sub', r), id: r.getAttribute('data-args') }; }); },
    fill: function (el, o) { Object.keys(o).forEach(function (id) { H.input(el.querySelector('#' + id), o[id]); }); },
    drawApp: function () { var app = document.getElementById('app'); if (!app) { app = document.createElement('div'); app.id = 'app'; document.body.appendChild(app); } App._draw({}); return H.sleep(250); },
    img: function (name) { var dt = new DataTransfer(); dt.items.add(new File(['x'], name || 'p.jpg', { type: 'image/jpeg' })); return dt.files; },
    closeAsk: function () { var d = H.q('.k-dialog [data-v="1"]'); if (d) d.click(); return H.sleep(450); }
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

/* ===================================================================================================== insurers */

const N_LIST = 'insurers: the list is by name; a row says address and hours, one without an address says so; none says none';
check(N_LIST, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('insurers', {});
    var out = { rows: H.insurerRows(), amber: !!H.q('.k-row-sub .k-tone-amber', H.topEl()), control: H.q('[data-act="inAdd"]', H.topEl()).getAttribute('data-control'),
      addLabel: H.text('[data-act="inAdd"]', H.topEl()), title: H.text('.k-sheet-title', H.topEl()) };
    H.reset('owner', function (f) { f.meta[1].insurers = []; });
    await H.open('insurers', {});
    out.empty = H.text('.k-empty', H.topEl());
    return out;
  });
  assert.deepStrictEqual(r.rows.map((x) => x.title), ['Test Insurer Alpha', 'Test Insurer Beta'], 'by name, not the order stored');
  assert.strictEqual(r.rows[0].sub, 'claims@alpha.example · 24 hours to tell them');
  assert.strictEqual(r.rows[1].sub, 'No claim email address');
  assert.ok(r.amber, 'the missing address is amber');
  assert.strictEqual(r.control, 'insurers-add');
  assert.strictEqual(r.addLabel, 'Add an insurer');
  assert.strictEqual(r.title, 'Insurers');
  assert.ok(/No insurers yet/.test(r.empty), r.empty);
});

const N_ADD = 'insurer: Add writes a new insurer with a minted id, links the policy it came from, says it once and closes';
check(N_ADD, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    var link = 'testpol-b1';
    await H.open('insurer', { id: null, linkNumber: link });
    var el = H.topEl(), out = { title: H.text('.k-sheet-title', el), hintAtOpen: H.hint(), disabledAtOpen: H.primary().getAttribute('aria-disabled'), noRemove: !H.q('[data-act="inRemove"]', el), noPolicies: !H.q('[data-ie-pol]', el),
      control: H.primary().getAttribute('data-control'), mail: H.q('#ie-mail', el).type, mode: H.q('#ie-mail', el).getAttribute('inputmode'), nameMax: H.q('#ie-name', el).getAttribute('maxlength'),
      ph: H.q('#ie-name', el).getAttribute('placeholder') };
    H.fill(el, { 'ie-name': 'Test Insurer Gamma', 'ie-mail': 'claims@gamma.example', 'ie-cc': 'a@gamma.example, b@gamma.example', 'ie-hours': '36' });
    out.enabled = H.primary().getAttribute('aria-disabled') !== 'true';
    H.primary().click(); H.primary().click();
    await H.sleep(500);
    var g = H.garage();
    out.insurers = g.insurers.map(function (i) { return i.name; });
    out.rec = g.insurers.filter(function (i) { return i.name === 'Test Insurer Gamma'; })[0];
    out.links = g.policyInsurer;
    out.puts = X.puts.filter(function (p) { return p.store === 'meta'; }).length;
    out.toast = H.toast(); out.closed = !H.top(); out.kicks = X.kicks; out.keptOthers = g.biz;
    return out;
  });
  assert.strictEqual(r.title, 'Add an insurer');
  assert.ok(/^Write the insurer's name\.$/.test(r.hintAtOpen), r.hintAtOpen);
  assert.strictEqual(r.disabledAtOpen, 'true');
  assert.ok(r.noRemove && r.noPolicies, 'a new one has no Remove and no policies');
  assert.strictEqual(r.control, 'insurer-save');
  assert.strictEqual(r.mail, 'email'); assert.strictEqual(r.mode, 'email'); assert.strictEqual(r.nameMax, '60');
  assert.strictEqual(r.ph, 'As it is written on the policy');
  assert.ok(r.enabled, 'a good form can be saved');
  assert.strictEqual(r.puts, 1, 'a second press is one write');
  assert.strictEqual(r.insurers.length, 3);
  assert.ok(/^ins-/.test(r.rec.id), 'minted id');
  assert.deepStrictEqual([r.rec.email, r.rec.cc, r.rec.hours], ['claims@gamma.example', ['a@gamma.example', 'b@gamma.example'], 36]);
  assert.strictEqual(r.links[Object.keys(r.links).filter((k) => r.links[k] === r.rec.id)[0] || 'none'], r.rec.id, 'the policy it came from is linked to it');
  assert.strictEqual(r.toast, 'Insurer saved');
  assert.ok(r.closed && r.kicks >= 1);
  assert.strictEqual(r.keptOthers, 'Test Garage', 'the rest of the garage row is as it was');
});

const N_CHANGE = 'insurer: Change writes in place and keeps the order; Remove asks the whole question (none, one, many); Cancel writes nothing';
check(N_CHANGE, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('insurer', { id: 'ins-a' });
    var el = H.topEl();
    out.title = H.text('.k-sheet-title', el); out.name = H.q('#ie-name', el).value; out.cc = H.q('#ie-cc', el).value; out.hours = H.q('#ie-hours', el).value;
    out.pol = H.qa('[data-ie-pol] .k-row', el).map(function (r2) { return H.text('.k-row-title', r2) + '|' + H.text('.k-row-sub', r2); });
    out.polHead = H.text('[data-ie-pol] .k-section-t', el);
    H.input(H.q('#ie-hours', el), '30');
    H.primary().click(); await H.sleep(500);
    out.after = H.garage().insurers.map(function (i) { return i.id + ':' + i.hours; });
    /* remove with two policies */
    await H.open('insurer', { id: 'ins-a' });
    H.q('[data-act="inRemove"]', H.topEl()).click(); await H.sleep(300);
    out.askMany = H.q('.k-dialog-m, .k-dialog-t').textContent;
    out.dangerOk = !!H.q('.k-dlg-danger');
    H.q('.k-dialog [data-v="0"]').click(); await H.sleep(400);
    out.putsAfterCancel = X.puts.filter(function (p) { return p.store === 'meta'; }).length;
    H.q('[data-act="inRemove"]', H.topEl()).click(); await H.sleep(300);
    H.q('.k-dialog [data-v="1"]').click(); await H.sleep(600);
    out.left = H.garage().insurers.map(function (i) { return i.id; }); out.linksKept = Object.keys(H.garage().policyInsurer).length; out.toast = H.toast(); out.closed = !H.top();
    /* one policy */
    H.reset('owner', function (f) { var k = Object.keys(f.meta[1].policyInsurer)[0]; delete f.meta[1].policyInsurer[k]; });
    await H.open('insurer', { id: 'ins-a' });
    H.q('[data-act="inRemove"]', H.topEl()).click(); await H.sleep(300);
    out.askOne = H.q('.k-dialog-t').textContent;
    H.q('.k-dialog [data-v="0"]').click(); await H.sleep(300);
    /* none */
    H.reset('owner');
    await H.open('insurer', { id: 'ins-b' });
    H.q('[data-act="inRemove"]', H.topEl()).click(); await H.sleep(300);
    out.askNone = H.q('.k-dialog-t').textContent; out.noPolicyGroup = !H.q('[data-ie-pol]', H.topEl());
    return out;
  });
  assert.strictEqual(r.title, 'Test Insurer Alpha');
  assert.strictEqual(r.name, 'Test Insurer Alpha'); assert.strictEqual(r.cc, 'agent@alpha.example'); assert.strictEqual(r.hours, '24');
  assert.strictEqual(r.polHead, 'Policies with this insurer');
  assert.strictEqual(r.pol.length, 2);
  assert.ok(r.pol.every((x) => /\|ZZ01 TS 000[23]$/.test(x)), r.pol.join(' ; '));
  assert.deepStrictEqual(r.after, ['ins-b:null', 'ins-a:30'], 'the changed one is still second');
  assert.strictEqual(r.askMany, 'Remove Test Insurer Alpha? 2 policies point at it; their next claim will ask for an insurer again. Claims already sent keep what was sent.');
  assert.ok(r.dangerOk);
  assert.strictEqual(r.putsAfterCancel, 1, 'Cancel wrote nothing (only the change before it)');
  assert.deepStrictEqual(r.left, ['ins-b']);
  assert.strictEqual(r.linksKept, 2, 'the links are left as they are');
  assert.strictEqual(r.toast, 'Insurer removed'); assert.ok(r.closed);
  assert.strictEqual(r.askOne, 'Remove Test Insurer Alpha? 1 policy points at it; its next claim will ask for an insurer again. Claims already sent keep what was sent.');
  assert.strictEqual(r.askNone, 'Remove Test Insurer Beta?'); assert.ok(r.noPolicyGroup);
});

const N_PROB = 'insurer: Save\'s hint is the first problem, the whole sentence, in the rule\'s order; a press on it puts the cursor there';
check(N_PROB, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('insurer', { id: null });
    var el = H.topEl(), out = {};
    function state() { return { hint: H.hint(), off: H.primary().getAttribute('aria-disabled'), bad: H.qa('[aria-invalid="true"]', el).map(function (n) { return n.id; }) }; }
    out.noName = state();
    H.input(H.q('#ie-name', el), 'test insurer alpha'); out.same = state();
    H.input(H.q('#ie-name', el), 'Test Insurer Gamma');
    H.input(H.q('#ie-mail', el), 'not an address'); out.mail = state();
    H.input(H.q('#ie-mail', el), 'ok@gamma.example');
    H.input(H.q('#ie-cc', el), 'a@gamma.example, nope'); out.cc = state();
    H.input(H.q('#ie-cc', el), '');
    H.input(H.q('#ie-hours', el), '0'); out.hours = state();
    H.q('#ie-name', el).blur(); H.primary().click(); await H.sleep(100);
    out.focus = document.activeElement && document.activeElement.id;
    H.input(H.q('#ie-hours', el), '721'); out.hours721 = state().hint;
    H.input(H.q('#ie-hours', el), ''); out.ok = state();
    out.hoursHint = H.text('.k-foot', el);
    return out;
  });
  assert.strictEqual(r.noName.hint, 'Write the insurer\'s name.'); assert.deepStrictEqual(r.noName.bad, ['ie-name']); assert.strictEqual(r.noName.off, 'true');
  assert.strictEqual(r.same.hint, 'An insurer with this name is already in the list.');
  assert.strictEqual(r.mail.hint, 'This does not look like one email address: not an address'); assert.deepStrictEqual(r.mail.bad, ['ie-mail']);
  assert.strictEqual(r.cc.hint, 'This copy address does not look right: nope'); assert.deepStrictEqual(r.cc.bad, ['ie-cc']);
  assert.strictEqual(r.hours.hint, 'Write the hours as a whole number, 1 to 720.'); assert.deepStrictEqual(r.hours.bad, ['ie-hours']);
  assert.strictEqual(r.focus, 'ie-hours', 'the cursor goes to the field the reason is about');
  assert.strictEqual(r.hours721, 'Write the hours as a whole number, 1 to 720.');
  assert.strictEqual(r.ok.hint, ''); assert.strictEqual(r.ok.off, null); assert.deepStrictEqual(r.ok.bad, []);
  assert.strictEqual(r.hoursHint, 'The agent or broker. More than one: put a comma between them.');
});

const N_OFF = 'offline: Save, Remove and Add are off with "Needs a connection"; the list and the rows still open';
check(N_OFF, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner'); X.sync.status = 'offline';
    await H.open('insurers', {});
    var out = { rows: H.insurerRows().length, addOff: H.q('[data-act="inAdd"]', H.topEl()).getAttribute('aria-disabled'), addHint: H.hint() };
    var puts = X.puts.length;
    H.q('[data-act="inAdd"]', H.topEl()).click(); await H.sleep(150);
    out.addOpened = H.qa('.k-sheet').length;
    H.q('[data-act="inOpen"]', H.topEl()).click(); await H.sleep(300);
    var el = H.topEl();
    out.opened = H.text('.k-sheet-title', el);
    out.saveOff = H.primary().getAttribute('aria-disabled'); out.saveHint = H.hint();
    out.rmOff = H.q('[data-act="inRemove"]', el).getAttribute('aria-disabled'); out.rmWhy = H.q('[data-act="inRemove"]', el).getAttribute('data-why');
    H.q('[data-act="inRemove"]', el).click(); await H.sleep(250);
    out.noDialog = !H.q('.k-dialog'); out.toast = H.toast();
    out.writes = X.puts.length - puts;
    X.sync.status = 'online'; window.dispatchEvent(new Event('online')); await H.sleep(100);
    out.backOn = H.primary().getAttribute('aria-disabled') + '|' + H.q('[data-act="inRemove"]', el).getAttribute('aria-disabled');
    return out;
  });
  assert.strictEqual(r.rows, 2); assert.strictEqual(r.addOff, 'true'); assert.strictEqual(r.addHint, 'Needs a connection');
  assert.strictEqual(r.addOpened, 1, 'Add does not open the form offline');
  assert.strictEqual(r.opened, 'Test Insurer Alpha', 'a row opens offline: it can be read');
  assert.strictEqual(r.saveOff, 'true'); assert.strictEqual(r.saveHint, 'Needs a connection');
  assert.strictEqual(r.rmOff, 'true'); assert.strictEqual(r.rmWhy, 'Needs a connection');
  assert.ok(r.noDialog, 'Remove asks nothing offline'); assert.strictEqual(r.toast, 'Needs a connection'); assert.strictEqual(r.writes, 0);
  assert.strictEqual(r.backOn, 'null|null', 'a connection that comes back turns them on again');
});

const N_LOCK = 'insurers and insurer: the office gets the lock, no footer, no control (2.7)';
check(N_LOCK, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('office');
    await H.open('insurers', {}); out.list = { text: H.topEl().textContent, foot: !!H.q('.k-btn', H.topEl()), ctl: !!H.q('[data-control]', H.topEl()), rows: H.insurerRows().length };
    await H.open('insurer', { id: 'ins-a' }); out.one = { text: H.topEl().textContent, foot: !!H.q('.k-btn', H.topEl()), fields: H.qa('input', H.topEl()).length };
    return out;
  });
  [r.list, r.one].forEach((x) => { assert.ok(/You cannot open this/.test(x.text), x.text); assert.ok(!x.foot); });
  assert.ok(!r.list.ctl && r.list.rows === 0 && r.one.fields === 0);
});

const N_REDACT = 'insurer: a garage copy without its money fields refuses to save; it says not saved, keeps what was typed, stays dirty';
check(N_REDACT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner', function (f) { f.meta[1]._redacted = true; });
    await H.open('insurer', { id: null });
    var el = H.topEl(), puts = X.puts.length;
    H.fill(el, { 'ie-name': 'Test Insurer Gamma', 'ie-mail': 'claims@gamma.example' });
    H.primary().click(); await H.sleep(400);
    var out = { toast: H.toast(), open: !!H.top(), name: H.q('#ie-name', el).value, writes: X.puts.length - puts, off: H.primary().getAttribute('aria-disabled'), label: H.text('.k-btn-primary', el),
      dirty: H.top().dirty() };
    H.q('.k-close', el.closest('.k-sheet') || el).click(); await H.sleep(500);
    out.asks = !!H.q('.k-dialog'); await H.closeAsk();
    return out;
  });
  assert.strictEqual(r.toast, 'Not saved. Try again.');
  assert.ok(r.open && r.name === 'Test Insurer Gamma'); assert.strictEqual(r.writes, 0);
  assert.strictEqual(r.off, null, 'the button is back'); assert.strictEqual(r.label, 'Save'); assert.ok(r.dirty && r.asks, 'still dirty: closing asks');
});

const N_CAP = 'every write re-tests its capability: a login that lost it writes nothing (insurer save, remove, add; incident)';
check(N_CAP, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('insurer', { id: 'ins-a' });
    var el = H.topEl(); H.input(H.q('#ie-hours', el), '31');
    H.login('driver');
    H.primary().click(); await H.sleep(300);
    out.save = { writes: X.puts.length, toast: H.toast(), btn: H.primary().getAttribute('aria-disabled') };
    H.q('[data-act="inRemove"]', el).click(); await H.sleep(250);
    H.q('.k-dialog [data-v="1"]') && H.q('.k-dialog [data-v="1"]').click(); await H.sleep(400);
    out.remove = { writes: X.puts.length, toast: H.toast() };
    H.login('owner'); H.top().close(); await H.closeAsk();
    await H.open('insurers', {}); H.login('driver');
    var n = H.qa('.k-sheet').length;
    H.q('[data-act="inAdd"]', H.topEl()).click(); await H.sleep(250);
    out.add = { sheets: H.qa('.k-sheet').length - n, toast: H.toast() };
    /* the incident */
    H.reset('owner');
    await H.open('incident', { crewId: 'd2' });
    var inc = H.topEl(); H.q('[data-act="crInc"][data-args="dent"]', inc).click();
    H.login('driver'); H.primary().click(); await H.sleep(300);
    out.incident = { writes: X.puts.filter(function (p) { return p.store === 'incidents'; }).length, toast: H.toast() };
    return out;
  });
  assert.strictEqual(r.save.writes, 0); assert.strictEqual(r.save.toast, 'You cannot open this');
  assert.strictEqual(r.remove.writes, 0);
  assert.strictEqual(r.add.sheets, 0); assert.strictEqual(r.add.toast, 'You cannot open this');
  assert.strictEqual(r.incident.writes, 0); assert.strictEqual(r.incident.toast, 'You cannot open this');
});

const N_RF = 'insurers: a device read that fails is "could not read" with a way to try again (never "gone"), and the retry reads again';
check(N_RF, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner'); X.failRead = true;
    await H.open('insurers', {});
    out.list = { text: H.topEl().textContent, retry: !!H.q('[data-act="inRetry"]', H.topEl()), foot: !!H.q('[data-act="inAdd"]', H.topEl()) };
    X.failRead = false; H.q('[data-act="inRetry"]', H.topEl()).click(); await H.sleep(400);
    out.after = H.insurerRows().length;
    H.reset('owner'); X.unread = ['meta'];
    await H.open('insurer', { id: 'ins-a' });
    out.one = { text: H.topEl().textContent, retry: !!H.q('[data-act="inRetry"]', H.topEl()) };
    X.unread = []; H.q('[data-act="inRetry"]', H.topEl()).click(); await H.sleep(400);
    out.oneAfter = H.q('#ie-name', H.topEl()) && H.q('#ie-name', H.topEl()).value;
    return out;
  });
  assert.ok(r.list.retry && /Could not load Insurers/.test(r.list.text) && !/gone|no longer/i.test(r.list.text), r.list.text);
  assert.ok(!r.list.foot, 'no Add over an unread record');
  assert.strictEqual(r.after, 2);
  assert.ok(r.one.retry && !/gone|no longer/i.test(r.one.text));
  assert.strictEqual(r.oneAfter, 'Test Insurer Alpha');
});

const N_SYNC = 'a sync: the list is drawn again only when it changed, the form never, and the cursor stays (real App._draw / App.onData)';
check(N_SYNC, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('insurers', {});
    var body = H.q('.k-sheet-body', H.topEl()), first = H.q('.k-group', body);
    var told = 0, off = App.onData(function () { told++; });
    await H.drawApp();
    out.sameNode = H.q('.k-group', body) === first; out.told = told;
    H.garage().insurers.push({ id: 'ins-c', name: 'Test Insurer Aardvark', email: 'x@aardvark.example', cc: [], hours: null });
    await H.drawApp();
    out.rows = H.insurerRows().map(function (x) { return x.title; });
    off();
    /* the form */
    H.q('[data-act="inOpen"]', H.topEl()).click(); await H.sleep(300);
    var el = H.topEl(), n = H.q('#ie-name', el), form = H.q('.in-form', el);
    n.focus(); n.value = 'Test Insurer Zeta'; n.setSelectionRange(2, 5);
    H.garage().insurers[0].name = 'Changed On A Server';
    await H.drawApp();
    out.form = { same: H.q('.in-form', el) === form, active: document.activeElement === n, value: n.value, sel: [n.selectionStart, n.selectionEnd] };
    return out;
  });
  assert.ok(r.sameNode, 'nothing changed: the list node is the same'); assert.ok(r.told >= 1);
  assert.deepStrictEqual(r.rows, ['Test Insurer Aardvark', 'Test Insurer Alpha', 'Test Insurer Beta'], 'a new insurer landed and is drawn');
  assert.deepStrictEqual(r.form, { same: true, active: true, value: 'Test Insurer Zeta', sel: [2, 5] });
});

const N_TWICE = 'onOpen run again on the same handle (the desk does): one listener each, so one click per Enter and one write; Enter not while composing, not held down';
check(N_TWICE, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {}, specs = [], open = Kit.sheet.open;
    Kit.sheet.open = function (s) { specs.push(s); return open.apply(Kit.sheet, arguments); };
    H.reset('owner');
    await H.open('insurer', { id: null });
    Kit.sheet.open = open;
    var el = H.topEl(), spec = specs[0];
    spec.onOpen(H.top()); spec.onOpen(H.top()); await H.sleep(400);   /* the same handle, twice more; it draws from the data now */
    H.fill(el, { 'ie-name': 'Test Insurer Gamma' });
    var clicks = 0; H.primary().addEventListener('click', function () { clicks++; });
    var nm = H.q('#ie-name', el), ev = function (o) { var e = new KeyboardEvent('keydown', Object.assign({ key: 'Enter', bubbles: true, cancelable: true }, o)); nm.dispatchEvent(e); return e.defaultPrevented; };
    out.composing = ev({ isComposing: true }); await H.sleep(100); out.clicksC = clicks;
    out.held = ev({ repeat: true }); await H.sleep(100); out.clicksH = clicks;
    out.enter = ev({}); await H.sleep(500); out.clicksE = clicks;
    out.n = H.garage().insurers.filter(function (i) { return i.name === 'Test Insurer Gamma'; }).length;
    return out;
  });
  assert.strictEqual(r.composing, false, 'Enter while composing is the keyboard\'s'); assert.strictEqual(r.clicksC, 0);
  assert.strictEqual(r.held, true, 'a held Enter is swallowed'); assert.strictEqual(r.clicksH, 0);
  assert.strictEqual(r.enter, true); assert.strictEqual(r.clicksE, 1, 'one Enter is one press, however often onOpen ran'); assert.strictEqual(r.n, 1);
});

const N_ONOPEN = 'onOpen run again on the same list handle: one onData subscription and one click listener';
check(N_ONOPEN, async (page) => {
  const r = await page.evaluate(async function () {
    var specs = [], open = Kit.sheet.open;
    Kit.sheet.open = function (s) { specs.push(s); return open.apply(Kit.sheet, arguments); };
    H.reset('owner');
    await H.open('insurers', {});
    Kit.sheet.open = open;
    var o = H.top(), spec = specs[0];
    spec.onOpen(o); spec.onOpen(o); await H.sleep(300);
    var reads = 0, get = DB.get; DB.get = function () { reads++; return get.apply(DB, arguments); };
    H.garage().insurers.push({ id: 'ins-c', name: 'Test Insurer Aardvark', email: '', cc: [], hours: null });
    await H.drawApp();
    DB.get = get;
    var swaps = 0, sw = App.swap; App.swap = function () { swaps++; return sw.apply(App, arguments); };
    H.q('[data-act="inOpen"]', o.el).click(); await H.sleep(300);
    App.swap = sw;
    return { reads: reads, swaps: swaps };
  });
  assert.strictEqual(r.reads, 1, 'one subscription: one read per sync');
  assert.strictEqual(r.swaps, 1, 'one click listener: one open');
});

/* ===================================================================================================== words */

const N_WORDS = 'words: every row of spec 8.5 and 8.7 these files register is registered as written, English and Hindi';
check(N_WORDS, async (page) => {
  const want = specWords();
  const ids = Object.keys(want).filter((id) => /^(meIns|peInc|pcAccidentSaved|pcPrepare|pcNotNow|crIncPhotoN|adPl_insurer)/.test(id));
  assert.ok(ids.length >= 32, 'the spec rows were found: ' + ids.length);
  const got = await page.evaluate(function (ids2) { var a = W.all(), o = {}; ids2.forEach(function (i) { o[i] = a[i] ? [a[i].en, a[i].hi] : null; }); return o; }, ids);
  ids.forEach((id) => {
    assert.ok(got[id], id + ' is not registered');
    assert.strictEqual(got[id][0], want[id][0], id + ' English');
    assert.strictEqual(got[id][1], want[id][1], id + ' Hindi');
  });
});

const N_STATIC = 'the new code states no rule and carries no colour, emoji or document href (spec 9)';
check(N_STATIC, async (page) => {
  const src = await page.evaluate(function () {
    var o = {};
    Array.prototype.slice.call(document.scripts).forEach(function (sc) {
      ['NextInsurers', 'NextSetup', 'NextFleet'].forEach(function (n) { if (sc.text.indexOf('var ' + n + ' =') === 0 || sc.text.indexOf('\nvar ' + n + ' =') >= 0) o[n] = sc.text; });
    });
    return o;
  });
  ['NextInsurers', 'NextSetup'].forEach((n) => {
    const s = src[n];
    assert.ok(s, n + ' source found');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(s.replace(/&#\d+;/g, '')), n + ': a colour');
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(s), n + ': an emoji');
    assert.ok(!/href=/.test(s), n + ': an href');
    if (n === 'NextInsurers') assert.ok(!/\b(45|14|48)\b/.test(s.slice(s.indexOf('var SHOW')).replace(/\/\*[\s\S]*?\*\//g, '')), n + ': a rule number');
  });
  const fl = src.NextFleet;
  const fn = fl.slice(fl.indexOf('function insuranceDue'), fl.indexOf('function urgentPaper'));
  assert.ok(fn.length > 100 && !/\bSOON\b|DAY\b|Date\b/.test(fn), 'fleet: insurance is judged by Insure.stateOf, no date sum');
});

/* ===================================================================================================== bus sheet */

const N_PAPER = 'busPaper with insurance opens the policy for `insurance` and locks for the others. TRIPWIRE: no file box and no Remove in what it draws';
check(N_PAPER, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    ['owner', 'office'].forEach(function () {});
    H.reset('owner');
    var h = App.sheet('busPaper', { busId: 'b1', kind: 'insurance' }); await H.sleep(200);
    out.owner = { returned: h, opened: JSON.stringify(X.opened), sheets: H.qa('.k-sheet').length, files: H.qa('input[type=file]').length, remove: H.qa('[data-act="baRemove"]').length, dates: H.qa('#ba-pp-exp').length };
    H.reset('driver'); X.opened = [];
    var h2 = App.sheet('busPaper', { busId: 'b1', kind: 'insurance' }); await H.sleep(200);
    out.driver = { opened: X.opened.length, text: H.topEl() ? H.topEl().textContent : '', files: H.qa('input[type=file]').length, remove: H.qa('[data-act="baRemove"]').length, dates: H.qa('#ba-pp-exp').length };
    H.reset('owner'); X.opened = [];
    App.sheet('busPaper', { busId: 'b1', kind: 'puc' }); await H.sleep(200);
    out.puc = { opened: X.opened.length, files: H.qa('input[type=file]').length, dates: H.qa('#ba-pp-exp').length };
    return out;
  });
  assert.strictEqual(r.owner.returned, null);
  assert.strictEqual(r.owner.opened, JSON.stringify([['policy', { busId: 'b1' }]]));
  assert.strictEqual(r.owner.sheets, 0); assert.strictEqual(r.owner.files, 0, 'no file box'); assert.strictEqual(r.owner.remove, 0, 'no Remove'); assert.strictEqual(r.owner.dates, 0);
  assert.strictEqual(r.driver.opened, 0); assert.ok(/You cannot open this/.test(r.driver.text), r.driver.text);
  assert.strictEqual(r.driver.files, 0); assert.strictEqual(r.driver.remove, 0); assert.strictEqual(r.driver.dates, 0);
  assert.strictEqual(r.puc.opened, 0, 'the other four are untouched'); assert.strictEqual(r.puc.files, 1); assert.strictEqual(r.puc.dates, 1);
});

const N_BUSADD = 'busAdd takes { reg }: the field starts with it, the sheet is dirty only once he types';
check(N_BUSADD, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('busAdd', { reg: 'ZZ01TS0099' });
    var el = H.topEl(), out = { v: H.q('#ba-reg', el).value, dirty: H.top().dirty(), off: H.primary().getAttribute('aria-disabled') };
    H.input(H.q('#ba-reg', el), 'ZZ01TS0098'); out.dirtyAfter = H.top().dirty();
    H.top().close(); await H.closeAsk();
    await H.open('busAdd', {}); out.plain = H.q('#ba-reg', H.topEl()).value;
    return out;
  });
  assert.strictEqual(r.v, 'ZZ01TS0099'); assert.strictEqual(r.dirty, false); assert.strictEqual(r.dirtyAfter, true); assert.strictEqual(r.plain, '');
  assert.notStrictEqual(r.off, 'true', 'a good registration can be saved as it stands');
});

const N_SETUP = 'garageSetup: one row "Insurers", its sub the number of insurers, opens insurers';
check(N_SETUP, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('garageSetup', {}); await H.sleep(250);
    var row = H.q('[data-act="gsInsurers"]', H.topEl()), out = { title: H.text('.k-row-title', row), sub: H.text('.k-row-sub', row), chev: !!H.q('.k-chev', row),
      beforeSave: H.q('[data-act="gsInsurers"]', H.topEl()).compareDocumentPosition(H.q('.k-sheet-act', H.topEl())) };
    row.click(); await H.sleep(500);
    out.top = H.text('.k-sheet-title', H.topEl()); out.rows = H.insurerRows().length;
    return out;
  });
  assert.strictEqual(r.title, 'Insurers'); assert.strictEqual(r.sub, '2'); assert.ok(r.chev);
  assert.strictEqual(r.top, 'Insurers'); assert.strictEqual(r.rows, 2);
});

/* ===================================================================================================== fleet */

const N_FLEET = 'fleet: the insurance row and the badge come from Insure.stateOf; none when off the road, not seen, unread, or without the capability';
check(N_FLEET, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    var ctx = H.ctx(), ins = NextFleet.insuranceStates(ctx, S.cache), m = NextFleet.busRows(S.cache, H.NOW, ins);
    out.due = {}; m.rows.forEach(function (x) { out.due[x.reg.slice(-1)] = x.due ? x.due.label + ':' + x.due.days : null; });
    var html = NextFleet.busListHtml(m);
    out.badges = H.qa('.k-badge', (function () { var d = document.createElement('div'); d.innerHTML = html; return d; })()).map(function (b) { return b.textContent; });
    out.first = m.rows[0].reg.slice(-1);
    /* unread */
    X.unread = ['policies']; var u = NextFleet.insuranceStates(ctx, S.cache); out.unread = u;
    var m2 = NextFleet.busRows(S.cache, H.NOW, u); out.unreadDue = m2.rows.filter(function (x) { return x.due; }).length;
    X.unread = [];
    out.driverStates = NextFleet.insuranceStates({ can: function () { return false; }, now: function () { return H.NOW; } }, S.cache);
    /* the bus sheet */
    H.reset('owner');
    await H.open('bus', { id: 'b2' });
    var row = H.qa('.k-row', H.topEl()).filter(function (r2) { return H.text('.k-row-title', r2) === 'Insurance'; })[0];
    out.row = { sub: H.text('.k-row-sub', row), dot: !!H.q('.k-dot-s', row), act: row.getAttribute('data-act'), args: row.getAttribute('data-args'), chev: !!H.q('.k-chev', row) };
    row.click(); await H.sleep(250);
    out.opened = JSON.stringify(X.opened);
    H.reset('owner');
    await H.open('bus', { id: 'b4' });
    var row4 = H.qa('.k-row', H.topEl()).filter(function (r2) { return H.text('.k-row-title', r2) === 'Insurance'; })[0];
    out.off = H.text('.k-row-sub', row4);
    H.reset('owner');
    await H.open('bus', { id: 'b1' });
    var all = H.qa('.k-row-title', H.topEl()).map(function (n) { return n.textContent; });
    out.papers = all.filter(function (x) { return ['Insurance', 'Fitness', 'Puc', 'Permit', 'Road tax'].indexOf(x) >= 0; });
    return out;
  });
  assert.deepStrictEqual(r.due, { 1: 'Insurance:-400', 2: 'Insurance:10', 3: null, 4: null, 5: null, 6: null }, 'expired and soon badge; insured, off the road, not seen and none do not: ' + JSON.stringify(r.due));
  assert.strictEqual(r.badges.length, 2);
  assert.strictEqual(r.unread, null); assert.strictEqual(r.unreadDue, 0, 'an unread store gives no badge');
  assert.strictEqual(r.driverStates, null, 'without the capability, no judgement');
  assert.ok(/^Expires/.test(r.row.sub) || /10 days/.test(r.row.sub), r.row.sub);
  assert.ok(r.row.dot && r.row.chev); assert.strictEqual(r.row.act, 'slot');
  assert.deepStrictEqual(JSON.parse(r.opened)[0], ['policy', { busId: 'b2' }], 'it opens the policy');
  assert.ok(/road|Not on the road/i.test(r.off), r.off);
  assert.strictEqual(r.papers.length, 5, 'all five rows still draw');
});

/* ===================================================================================================== incident */

const N_BUS = 'incident: the seat\'s bus is picked, can be changed to another or to none, and is what is saved; no seat picks nothing';
check(N_BUS, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    function chips(el) { return H.qa('[data-crbus] .k-chip', el).map(function (c) { return c.textContent + (c.classList.contains('on') ? '*' : ''); }); }
    function save(el) { H.q('[data-act="crInc"][data-args="dent"]', el).click(); H.primary().click(); return H.sleep(500); }
    function saved() { var p = X.puts.filter(function (x) { return x.store === 'incidents'; }); return p.length ? p[p.length - 1].obj : null; }
    H.reset('owner');
    await H.open('incident', { crewId: 'd1' });
    var el = H.topEl();
    out.seat = chips(el); out.head = H.qa('.k-section-t', el).map(function (n) { return n.textContent; });
    await save(el); out.seatRec = saved() && saved().busId;
    H.reset('owner'); await H.open('incident', { crewId: 'd1' }); el = H.topEl();
    H.q('[data-act="crBus"][data-args="none"]', el).click(); out.none = chips(el);
    await save(el); out.noneRec = saved().busId; out.noneHas = 'busId' in saved();
    H.reset('owner'); await H.open('incident', { crewId: 'd1' }); el = H.topEl();
    H.q('[data-act="crBus"][data-args="pick"]', el).click(); await H.sleep(300);
    out.picker = H.qa('.k-picker-list .k-row-title').map(function (n) { return n.textContent; }).length; out.search = !!H.q('#k-picker-q');
    H.q('.k-picker-list [data-act="pick"][data-args="b2"]').click(); await H.sleep(400);
    out.picked = chips(el); await save(el); out.pickRec = saved().busId;
    H.reset('owner'); await H.open('incident', { crewId: 'd1' }); el = H.topEl();
    H.q('[data-act="crBus"][data-args="pick"]', el).click(); await H.sleep(300);
    H.q('.k-sheet:last-of-type .k-close, .k-close', H.top().el).click(); await H.sleep(500);
    out.cancelled = chips(el);
    H.reset('owner'); await H.open('incident', { crewId: 'd2' }); el = H.topEl();
    out.noSeat = chips(el); await save(el); out.noSeatRec = saved().busId; out.noSeatHas = 'busId' in saved();
    return out;
  });
  assert.deepStrictEqual(r.seat, ['ZZ01 TS 0003 (his seat)*', 'Not this bus', 'Type the bus number']);
  assert.deepStrictEqual(r.head.slice(0, 3), ['What happened', 'Bus', 'Note'].slice(0, 2).concat(r.head[2]), 'bus comes after the kind');
  assert.strictEqual(r.seatRec, 'b3');
  assert.deepStrictEqual(r.none, ['ZZ01 TS 0003 (his seat)', 'Not this bus*', 'Type the bus number']); assert.strictEqual(r.noneRec, null); assert.ok(r.noneHas);
  assert.ok(r.search && r.picker === 6, 'the bus list, searchable');
  assert.deepStrictEqual(r.picked, ['ZZ01 TS 0003 (his seat)', 'Not this bus', 'ZZ01 TS 0002*'], 'the chip carries the registration');
  assert.strictEqual(r.pickRec, 'b2');
  assert.strictEqual(r.cancelled[0], 'ZZ01 TS 0003 (his seat)*', 'a closed picker changes nothing');
  assert.deepStrictEqual(r.noSeat, ['Not this bus', 'Type the bus number'], 'no seat: nothing is picked');
  assert.strictEqual(r.noSeatRec, null); assert.ok(r.noSeatHas);
});

/* R3: below 1280 px the incident is opened from the person's sheet, so it is the SECOND sheet, and the bus picker is a third. The kit's rule
 * "a third replaces the second's body" made the picker draw over the incident and its pick close the incident, with what was typed. This
 * check was red before the fix: the incident was gone after the pick (top was the picker's list, then the person sheet) and the note empty. */
const N_THIRD = 'incident opened from another sheet (the phone layout, two deep): Find the bus asks in a third layer; the pick, and a closed picker, leave the incident open with the note, cost, kind and the same fields';
check(N_THIRD, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    function chips(el) { return H.qa('[data-crbus] .k-chip', el).map(function (c) { return c.textContent + (c.classList.contains('on') ? '*' : ''); }); }
    function saved() { var p = X.puts.filter(function (x) { return x.store === 'incidents'; }); return p.length ? p[p.length - 1].obj : null; }
    App.defineSheet('walkbase', function () { return { name: 'walkbase', title: 'Base person', detent: 'large', body: '<p>base</p>' }; });
    H.reset('owner');
    await H.open('walkbase', {});
    await H.open('incident', { crewId: 'd1' });
    var el = H.topEl();
    out.depthIn = Kit.sheet.depth(); out.sheetIn = el.getAttribute('data-sheet');
    H.q('[data-act="crInc"][data-args="accident"]', el).click();
    var note = H.q('#cr-inote', el), cost = H.q('#cr-cost', el);
    H.input(note, 'bus hit a wall near the gate'); H.input(cost, '4500');
    H.q('[data-act="crBus"][data-args="pick"]', el).click(); await H.sleep(300);
    out.depthPick = Kit.sheet.depth(); out.pickRows = H.qa('.k-picker-list .k-row-title').length;
    out.incidentUnderPicker = H.qa('[data-sheet="incident"]').length;
    H.q('.k-picker-list [data-act="pick"][data-args="b2"]').click(); await H.sleep(500);
    out.after = { depth: Kit.sheet.depth(), top: H.topEl() === el, sheet: H.topEl() && H.topEl().getAttribute('data-sheet'), chips: chips(el),
      note: H.q('#cr-inote', el) && H.q('#cr-inote', el).value, cost: H.q('#cr-cost', el) && H.q('#cr-cost', el).value,
      sameNote: H.q('#cr-inote', el) === note, kind: H.qa('[data-act="crInc"].on', el).map(function (b) { return b.textContent; }) };
    /* a picker closed with its own close button changes nothing and does not take the incident with it */
    var again = H.q('[data-act="crBus"][data-args="pick"]', el); if (again) again.click(); await H.sleep(300);
    H.q('.k-close', H.topEl()).click(); await H.sleep(500);
    out.closed = { depth: Kit.sheet.depth(), top: H.topEl() === el, chips: chips(el), note: H.q('#cr-inote', el) && H.q('#cr-inote', el).value };
    if (H.primary()) H.primary().click(); await H.sleep(500);
    out.rec = saved() && { busId: saved().busId, note: saved().note, type: saved().type };
    return out;
  });
  assert.strictEqual(r.depthIn, 2); assert.strictEqual(r.sheetIn, 'incident');
  assert.strictEqual(r.depthPick, 3, 'the picker is a third layer, not the incident\'s body');
  assert.strictEqual(r.pickRows, 6); assert.strictEqual(r.incidentUnderPicker, 1, 'the incident is still drawn under the picker');
  assert.deepStrictEqual(r.after.chips, ['ZZ01 TS 0003 (his seat)', 'Not this bus', 'ZZ01 TS 0002*'], 'the bus is chosen: ' + JSON.stringify(r.after));
  assert.strictEqual(r.after.depth, 2); assert.ok(r.after.top, 'the incident is the sheet on top'); assert.strictEqual(r.after.sheet, 'incident');
  assert.strictEqual(r.after.note, 'bus hit a wall near the gate', 'the typed note is kept'); assert.strictEqual(r.after.cost, '4500');
  assert.ok(r.after.sameNote, 'the same note field, not one drawn again'); assert.deepStrictEqual(r.after.kind, ['Accident']);
  assert.ok(r.closed.top && r.closed.depth === 2, 'a closed picker leaves the incident open: ' + JSON.stringify(r.closed));
  assert.deepStrictEqual(r.closed.chips, ['ZZ01 TS 0003 (his seat)', 'Not this bus', 'ZZ01 TS 0002*'], 'and the chosen bus');
  assert.strictEqual(r.closed.note, 'bus hit a wall near the gate');
  assert.deepStrictEqual(r.rec, { busId: 'b2', note: 'bus hit a wall near the gate', type: 'accident' }, 'what is saved');
});

const N_LATE = 'incident: opened before the buses are read, the seat chip comes when they arrive (chips only, no field touched); an Accident with no bus chosen is held, not saved as no bus';
check(N_LATE, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    function chips(el) { return H.qa('[data-crbus] .k-chip', el).map(function (c) { return c.textContent + (c.classList.contains('on') ? '*' : ''); }); }
    function saved() { var p = X.puts.filter(function (x) { return x.store === 'incidents'; }); return p.length ? p[p.length - 1].obj : null; }
    H.reset('owner');
    delete S.cache.buses; X.hold = true;
    await H.open('incident', { crewId: 'd1' });
    var el = H.topEl();
    out.before = chips(el);
    H.q('[data-act="crInc"][data-args="accident"]', el).click();
    var note = H.q('#cr-inote', el); note.focus(); note.value = 'typed before the buses came'; note.dispatchEvent(new Event('input', { bubbles: true })); note.setSelectionRange(3, 7);
    out.held = { hint: H.hint(), off: H.primary().getAttribute('aria-disabled') };
    H.primary().click(); await H.sleep(300); out.writesHeld = X.puts.filter(function (x) { return x.store === 'incidents'; }).length;
    X.release(); await H.sleep(300);
    out.after = chips(el);
    out.field = { same: H.q('#cr-inote', el) === note, active: document.activeElement === note, value: note.value, sel: [note.selectionStart, note.selectionEnd] };
    out.released = { hint: H.hint(), off: H.primary().getAttribute('aria-disabled') };
    H.primary().click(); await H.sleep(500);
    out.rec = saved() && saved().busId;
    /* the buses never come: "Not this bus" is his word and saves no bus */
    H.reset('owner'); delete S.cache.buses; X.hold = true;
    await H.open('incident', { crewId: 'd1' }); el = H.topEl();
    H.q('[data-act="crInc"][data-args="accident"]', el).click();
    H.q('[data-act="crBus"][data-args="none"]', el).click();
    out.chosenNone = { hint: H.hint(), off: H.primary().getAttribute('aria-disabled') };
    H.primary().click(); await H.sleep(500);
    out.noneRec = saved() ? saved().busId : 'unwritten';
    /* another kind needs no bus */
    H.reset('owner'); delete S.cache.buses; X.hold = true;
    await H.open('incident', { crewId: 'd1' }); el = H.topEl();
    H.q('[data-act="crInc"][data-args="dent"]', el).click();
    out.dent = { hint: H.hint(), off: H.primary().getAttribute('aria-disabled') };
    return out;
  });
  assert.deepStrictEqual(r.before, ['Not this bus', 'Type the bus number'], 'no seat chip while the buses are unread');
  assert.strictEqual(r.held.hint, 'Type the bus number'); assert.strictEqual(r.held.off, 'true');
  assert.strictEqual(r.writesHeld, 0, 'an Accident with no bus chosen is not written');
  assert.deepStrictEqual(r.after, ['ZZ01 TS 0003 (his seat)*', 'Not this bus', 'Type the bus number'], 'the seat chip comes when the buses do, lit');
  assert.deepStrictEqual(r.field, { same: true, active: true, value: 'typed before the buses came', sel: [3, 7] });
  assert.strictEqual(r.released.hint, ''); assert.strictEqual(r.released.off, 'false');
  assert.strictEqual(r.rec, 'b3');
  assert.strictEqual(r.chosenNone.hint, ''); assert.strictEqual(r.noneRec, null, 'saying "Not this bus" saves no bus');
  assert.strictEqual(r.dent.hint, '', 'another kind is not held for a bus');
});

const N_PHOTO = 'incident: up to six photos, marked as this phone\'s in the same write, queued after it; a tap removes one through a question';
check(N_PHOTO, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('incident', { crewId: 'd2' });
    var el = H.topEl();
    for (var i = 0; i < 7; i++) {
      var f = H.q('[data-cr-photo]', el);
      if (!f) break;
      f.files = H.img('p' + i + '.jpg'); f.dispatchEvent(new Event('change', { bubbles: true })); await H.sleep(60);
    }
    out.tiles = H.qa('.fl-thumb', el).length; out.add = !!H.q('.fl-add', el); out.dirty = H.top().dirty();
    out.labels = H.qa('[data-crphotos] [aria-label]', el).map(function (n) { return n.getAttribute('aria-label'); });
    H.q('[data-act="crPhotoDel"][data-args="0"]', el).click(); await H.sleep(300);
    out.ask = H.q('.k-dialog-t').textContent; H.q('.k-dialog [data-v="0"]').click(); await H.sleep(300);
    out.keptOnCancel = H.qa('.fl-thumb', el).length;
    H.q('[data-act="crPhotoDel"][data-args="0"]', el).click(); await H.sleep(300);
    H.q('.k-dialog [data-v="1"]').click(); await H.sleep(300);
    out.afterDel = H.qa('.fl-thumb', el).map(function (n) { return n.getAttribute('src'); });
    H.q('[data-act="crInc"][data-args="scratch"]', el).click();
    X.log = [];
    H.primary().click(); await H.sleep(500);
    var inc = X.puts.filter(function (p) { return p.store === 'incidents'; });
    out.writes = inc.length; out.photos = inc[0].obj.photos; out.log = X.log.slice(); out.toast = H.toast(); out.closed = !H.top();
    return out;
  });
  assert.strictEqual(r.tiles, 6); assert.ok(!r.add, 'the add tile goes at six'); assert.ok(r.dirty);
  assert.deepStrictEqual(r.labels.slice(0, 2), ['Photo 1 of 6', 'Photo 2 of 6']);
  assert.strictEqual(r.ask, 'Photo 1 of 6'); assert.strictEqual(r.keptOnCancel, 6);
  assert.strictEqual(r.afterDel.length, 5); assert.ok(r.afterDel.indexOf('data:image/jpeg;base64,PHOTO1') < 0, 'the one removed is gone');
  assert.strictEqual(r.writes, 1); assert.strictEqual(r.photos.length, 5);
  const taken = r.log.filter((x) => x === 'taken').length;
  assert.strictEqual(taken, 5);
  assert.ok(r.log.lastIndexOf('taken') < r.log.indexOf('put:incidents'), 'marked before and in the same write: ' + r.log.join(','));
  assert.ok(r.log.indexOf('put:incidents') < r.log.indexOf('queued:incidents:photos'), 'queued after: ' + r.log.join(','));
  assert.strictEqual(r.log.filter((x) => /^queued/.test(x)).length, 5);
  assert.strictEqual(r.toast, 'Incident logged'); assert.ok(r.closed);
});

const N_ACC = 'incident: an accident shows Prepare and no second incident is written; Not now closes; another kind closes with the old toast';
check(N_ACC, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.open('incident', { crewId: 'd1' });
    var el = H.topEl();
    H.q('[data-act="crInc"][data-args="accident"]', el).click(); H.primary().click(); await H.sleep(500);
    out.open = !!H.top(); out.text = H.text('.k-sheet-body', el); out.btns = H.qa('.k-sheet-act .k-btn', el).map(function (b) { return b.textContent + ':' + b.className.replace(/k-btn /, ''); });
    out.dirty = H.top().dirty(); out.toast = H.toast();
    var inc = function () { return X.puts.filter(function (p) { return p.store === 'incidents'; }); };
    out.writes = inc().length; out.type = inc()[0].obj.type; var id = inc()[0].obj.id;
    var notNow = H.q('[data-act="crNotNow"]', el), prep = H.q('[data-act="crPrepare"]', el);
    prep.click(); await H.sleep(900);
    out.opened = JSON.stringify(X.opened); out.id = id; out.after = inc().length; out.sheets = H.qa('.k-sheet').length; out.topTitle = H.text('.k-sheet-title', H.topEl());
    H.reset('owner');
    await H.open('incident', { crewId: 'd1' }); el = H.topEl();
    H.q('[data-act="crInc"][data-args="accident"]', el).click(); H.primary().click(); await H.sleep(500);
    H.q('[data-act="crNotNow"]', el).click(); await H.sleep(500);
    out.notNowClosed = !H.top() && !H.q('.k-dialog'); out.notNowOpened = X.opened.length;
    H.reset('owner');
    await H.open('incident', { crewId: 'd1' }); el = H.topEl();
    H.q('[data-act="crInc"][data-args="dent"]', el).click(); H.primary().click(); await H.sleep(500);
    out.dent = { closed: !H.top(), toast: H.toast(), prepare: X.opened.length };
    return out;
  });
  assert.ok(r.open); assert.strictEqual(r.text, 'Accident saved. The insurer has not been told yet.');
  assert.deepStrictEqual(r.btns, ['Not now:k-btn-secondary', 'Prepare the insurance claim:k-btn-primary']);
  assert.strictEqual(r.dirty, false, 'clean: nothing is asked'); assert.strictEqual(r.toast, '');
  assert.strictEqual(r.writes, 1); assert.strictEqual(r.type, 'accident');
  assert.strictEqual(r.opened, JSON.stringify([['claim', { incidentId: r.id }]]));
  assert.strictEqual(r.after, 1, 'no second incident'); assert.strictEqual(r.sheets, 1, 'swap: the incident sheet is gone, the claim is there'); assert.strictEqual(r.topTitle, 'Test claim');
  assert.ok(r.notNowClosed); assert.strictEqual(r.notNowOpened, 0);
  assert.ok(r.dent.closed); assert.strictEqual(r.dent.toast, 'Incident logged'); assert.strictEqual(r.dent.prepare, 0);
});

/* ===================================================================================================== runner */

async function main() {
  const browser = await launch();
  let fails = 0;
  try {
    const results = await runSuite(browser, null);
    results.forEach((r) => { if (r.ok) console.log('  ok  ' + r.name); else { fails++; console.log(' FAIL ' + r.name + '\n        ' + r.msg); } });
    if (!fails && process.env.INSURERS_NO_MUTANTS !== '1') {
      for (const m of MUTANTS) {
        const res = await runSuite(browser, m, m.red);
        const red = res.filter((r) => !r.ok).map((r) => r.name);
        if (red.indexOf(m.red) >= 0) console.log('  ok  mutant "' + m.name + '" turns "' + m.red.slice(0, 50) + '..." red');
        else { fails++; console.log(' FAIL mutant "' + m.name + '" did not turn "' + m.red + '" red (red: ' + (red.join(' | ') || 'none') + ')'); }
      }
      const checked = new Set(MUTANTS.map((m) => m.red));
      CHECKS.forEach((c) => { if (!checked.has(c.name)) { fails++; console.log(' FAIL check "' + c.name + '" has no mutant beside it'); } });
    }
  } finally { await browser.close(); }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

const MUTANTS = [
  { name: 'the list is not sorted by name', file: IS, from: 'function byName(a, b) { return nameOf(a).localeCompare(nameOf(b)); }', to: 'function byName(a, b) { return 0; }', red: N_LIST },
  { name: 'a new insurer is not linked to its policy', file: IS, from: "C().saveInsurer(rec, v.isNew ? link : '')", to: "C().saveInsurer(rec, '')", red: N_ADD },
  { name: 'the question for no policy is the many form', file: IS, from: "n ? IW().say('meInsRemoveAsk', { name: name, n: n }, n) : W.t('meInsRemoveAskNone', { name: name })", to: "IW().say('meInsRemoveAsk', { name: name, n: n }, n)", red: N_CHANGE },
  { name: 'Cancel on the remove question removes', file: IS, from: 'if (!yes || v.closed) return null;', to: 'if (v.closed) return null;', red: N_CHANGE },
  { name: 'a press on a disabled Save leaves the cursor', file: IS, from: 'if (p && !offline() && IDS[p.field]) focusId(el, IDS[p.field]);', to: '', red: N_PROB },
  { name: 'the hint is never the rule\'s reason', file: IS, from: "setPrimary(el, !!(p || off), off ? W.t('shOffline') : (p ? IW().insurerWhy(p) : ''));", to: "setPrimary(el, !!(p || off), off ? W.t('shOffline') : '');", red: N_PROB },
  { name: 'offline is never noticed', file: IS, from: 'function offline() { return !!C().offline(); }', to: 'function offline() { return false; }', red: N_OFF },
  { name: 'the office is not locked out of one insurer', file: IS, from: "if (!ctx.can('garageSetup')) return lockedSpec('insurer', true);", to: '', red: N_LOCK },
  { name: 'the office is not locked out of the list', file: IS, from: "if (!ctx.can('garageSetup')) return lockedSpec('insurers', false);", to: '', red: N_LOCK },
  { name: 'a refused save closes the sheet', file: IS, from: "setPrimary(el, false, '', W.t('meInsSave'));\n            K.toast(W.t('shNotSaved'));", to: 'h.close();', red: N_REDACT },
  { name: 'the insurer write does not re-test the capability', file: IS, from: 'ok = !!(root.App && root.App.context && root.App.context(false).can(\'garageSetup\'));', to: 'ok = true;', red: N_CAP },
  { name: 'the incident write does not re-test the capability', file: CR, from: 'ok = !!(root.App && root.App.context && root.App.context(false).can(cap));', to: 'ok = true;', red: N_CAP },
  { name: 'an unread meta is read as loaded', file: IS, from: "if (!D || typeof D.get !== 'function' || unreadNow(['meta'])) return", to: "if (!D || typeof D.get !== 'function') return", red: N_RF },
  { name: 'the list is replaced on every sync', file: IS, from: 'if (v.shown === html) return;', to: '', red: N_SYNC },
  { name: 'a listener stacks on every onOpen', file: IS, from: 'if (!m[key]) {\n      m[key] = { fn: null };', to: 'if (true) {\n      m[key] = { fn: null };', red: N_TWICE },
  { name: 'Enter held down presses again', file: IS, from: 'if (ev.repeat) return;', to: '', red: N_TWICE },
  { name: 'Enter while composing presses', file: IS, from: 'if (ev.isComposing || ev.keyCode === 229) return;', to: '', red: N_TWICE },
  { name: 'the onData subscription stacks', file: IS, from: 'if (v.off) { v.off(); v.off = null; }\n    v.off = root.App.onData(fn);', to: 'v.off = root.App.onData(fn);', red: N_ONOPEN },
  { name: 'a Hindi word differs from the spec', file: IS, from: "hi: 'अभी कोई बीमा कंपनी नहीं' }", to: "hi: 'कोई बीमा कंपनी नहीं' }", red: N_WORDS },
  { name: 'a colour in a component', file: IS, from: 'var SHOW = 10;', to: "var SHOW = 10; var COLOR = '#ff0000';", red: N_STATIC },
  { name: 'busPaper insurance falls through to the paper form', file: BA, from: "if (def && def.key === 'insurance') {", to: 'if (false) {', red: N_PAPER },
  { name: 'busAdd ignores the registration it is given', file: BA, from: "value: args && args.reg ? String(args.reg) : undefined", to: 'value: undefined', red: N_BUSADD },
  { name: 'the Insurers row does not open the list', file: SU, from: "App.swap(h, 'insurers', {}, { el: b });", to: '', red: N_SETUP },
  { name: 'an off-the-road bus is badged', file: FL, from: 'if (!st || st.offroad || st.notSeen) return null;', to: 'if (!st) return null;', red: N_FLEET },
  { name: 'the picker is drawn into the second sheet again (the kit\'s third-sheet rule)', file: 'next/kit.js', from: "if (stack.length >= 2 && spec.name !== 'picker') {", to: 'if (stack.length >= 2) {', red: N_THIRD },
  { name: 'an Accident is saved with no bus chosen', file: CR, from: "(type === 'accident' && !bus.on ? t('peIncFindBus') : '')", to: "''", red: N_LATE },
  { name: 'the seat chip never comes when the buses arrive', file: CR, from: "drawBus(); ws.check();\n        }, function", to: "ws.check();\n        }, function", red: N_LATE },
  { name: 'the buses are not asked for when the sheet opens', file: CR, from: "Promise.resolve(ctx.load(['buses'])).then(function () {\n          findSeat();", to: "Promise.resolve().then(function () {\n          findSeat();", red: N_LATE },
  { name: 'the seat\'s bus is not what is saved', file: CR, from: "id: seatBus ? String(seatBus.id) : null,", to: 'id: null,', red: N_BUS },
  { name: 'the photos are not marked as this phone\'s', file: CR, from: "if (rec.photos && S && typeof S.markTaken === 'function')", to: 'if (false)', red: N_PHOTO },
  { name: 'the photos are queued before the write', file: CR, from: "return ctx.write('incidents', rec).then(function () {\n            if (rec.photos && S && typeof S.queuePhoto", to: "if (rec.photos && S && typeof S.queuePhoto === 'function') rec.photos.forEach(function (p) { try { S.queuePhoto('incidents', rec.id, 'photos', p); } catch (e) {} });\n          return ctx.write('incidents', rec).then(function () {\n            if (false && rec.photos && S && typeof S.queuePhoto", red: N_PHOTO },
  { name: 'the accident body asks when closed', file: CR, from: 'h.clean();\n          h.update(Kt.empty', to: 'h.update(Kt.empty', red: N_ACC },
  { name: 'Prepare comes back to the incident', file: CR, from: "{ back: false, el: b }", to: '{ el: b }', red: N_ACC }
];
main();
