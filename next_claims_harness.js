/* The shared part of the claims suites: test_next_claims.js, test_next_claims_signin.js, test_next_claims_steps.js and
 * test_next_claims_guards.js. It is not a suite (its name does not start with test_, so scripts/run-tests.py does not pick it up).
 * It holds the sources the page loads (in next/index.html's order), the synthetic page (PAGE: fixtures, stubs, H), the runner and the
 * mutant pass. A suite calls check(name, fn) for each of its checks, builds its MUTANTS table, and ends with main(MUTANTS).
 *
 * WHY IT IS SPLIT. One file held every check and every mutant and took about 341 s alone on this PC; scripts/run-tests.py ends any suite at
 * 300 s. The checks were divided between four files, each with its own mutants. Nothing else changed: every check, every mutant, and the
 * rule that a mutant whose `from` text is no longer in the source is itself a failure all run as before. CL_NO_MUTANTS=1 still skips
 * the mutant pass. */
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
const src = () => SRC_CLAIMS;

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
  /* An old claim as the server's import writes it (old-claims-in-app-contract.md 2.1), every value made up. `o` overrides: busId, vehicle,
     claimNo, insurer, office, policyNo, driver, mode, workshop, stage, docs, lastMailOn, fileId, folderId, claimed, look (the note's look-again
     day), grievance, text, noBefore (a damaged record). Returns { claim, note }; H.addOld puts both into a fixture. Every stamp is the import's
     one time, so the claim reads as not picked up. */
  function oldClaim(tid, o) {
    o = o || {};
    function pick(k, d) { return Object.prototype.hasOwnProperty.call(o, k) ? o[k] : d; }
    var at = NOW - 6 * HOUR, told = NOW - 400 * DAY;
    var claim = { id: 'cl-old-' + tid, incidentId: 'old-' + tid, toldOtherWayAt: told, toldHow: 'before', toldOtherWayBy: null, updatedAt: at,
                  accidentAt: pick('accidentAt', NOW - 420 * DAY), before: {
                    trackerId: tid, vehicle: pick('vehicle', 'ZZ99 OLD 000' + tid.length), insurer: pick('insurer', 'Test Insurer Old'), office: pick('office', 'Test Office Town'),
                    policyNo: pick('policyNo', 'OLDPOL-' + tid), driver: pick('driver', 'Test Old Driver'), mode: pick('mode', ['od']), workshop: pick('workshop', 'Test Workshop'),
                    stage: pick('stage', 'survey'), docsPending: pick('docs', ['Test document one', 'Test document two']), lastMailOn: pick('lastMailOn', dayStr(-30)),
                    fileId: pick('fileId', 'TestFileId_' + tid + '_abcdef'), folderId: pick('folderId', 'TestFolderId_' + tid + '_abcdef'), by: 'u-imp', at: at } };
    if (o.busId) claim.busId = o.busId;
    if (o.claimNo) { claim.claimNo = o.claimNo; claim.claimNoBy = 'u-imp'; claim.claimNoAt = at; }
    if (o.claimed !== undefined) claim.estimate = { amount: o.claimed, date: dayStr(-400), by: 'u-imp', at: at };
    if (o.noBefore) delete claim.before;
    var note = { id: 'cn-old-' + tid, claimId: claim.id, incidentId: claim.incidentId, text: pick('text', 'Test next action ' + tid), lookAgain: pick('look', null), from: 'before', by: 'u-imp', at: at };
    if (o.grievance) note.grievance = o.grievance;
    return { claim: claim, note: note };
  }
  function addOld(f, tid, o) {
    var r = oldClaim(tid, o);
    f.claims.push(r.claim); if (!(o && o.noNote)) f.claimnotes.push(r.note);
    if (!f.users.some(function (u) { return u.id === 'u-imp'; })) f.users.push({ id: 'u-imp', name: 'Test Importer', role: 'owner' });
    return r;
  }
  var USERS = { office: { id: 'u-off', name: 'Test Office', role: 'office' }, owner: { id: 'u-own', name: 'Test Owner', role: 'owner' },
                supervisor: { id: 'u-sup', name: 'Test Supervisor', role: 'supervisor' }, driver: { id: 'u-drv', name: 'Test Drv', role: 'driver' } };

  var H = window.H = {
    NOW: NOW, DAY: DAY, dayStr: dayStr, fixture: fixture, oldClaim: oldClaim, addOld: addOld, USERS: USERS, find: find,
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

async function main(MUTANTS) {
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

module.exports = { assert, path, ROOT, NEXT, read, CL, MO, check, main, src };
