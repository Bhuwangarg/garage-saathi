/* The screens' side of the speed audit (sweep/speed-report.md, 17 Dec 2026): what each fix promises, held.
 * Run: node test_next_speed.js   (needs no browser; exits non-zero on any failure)
 *
 *   #2c  The Inbox and Today name a date through one Intl.DateTimeFormat per language and pattern, made the first
 *        time it is asked for and kept. toLocaleDateString builds a new formatter on every call, and the Inbox names
 *        a date on most of its rows each time its badge is counted: 1.4 s of the owner's first sync on the office PC
 *        (CPU profile, inbox.js dateName self time). An Inbox of hundreds of rows now makes none per row, and every
 *        date reads byte for byte as toLocaleDateString / toLocaleTimeString wrote it, in English and in Hindi.
 *
 * Each claim was broken once, alone, and watched go red; the commit that added it names how. */
'use strict';
const assert = require('assert');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* ------------------------------------------------------------------ the page's globals, as index.html loads them */

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(V2, 'fmt.js'));
global.Night = require(path.join(V2, 'night.js'));
global.Odo = require(path.join(V2, 'odo.js'));
global.Cost = require(path.join(V2, 'cost.js'));
global.Outside = require(path.join(V2, 'outside.js'));
global.Seats = require(path.join(V2, 'seats.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: null, cache: {} };
global.App = { screen() {}, defineSheet() {} };
const T = require(path.join(NEXT, 'screens', 'today.js'));
global.NextToday = T;
const I = require(path.join(NEXT, 'screens', 'inbox.js'));
global.NextInbox = I;

const DAY = 86400000, HOUR = 3600000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();   // 7 December 2026, noon, the device's own day

/* ------------------------------------------------------------------ #2c: one formatter per language and pattern */

/* What the Inbox and Today wrote before the fix, copied here word for word: the oracle every date is held to. */
const loc = () => (W.lang() === 'hi' ? 'hi-IN' : 'en-IN');
const was = {
  dateName(ms) {
    if (ms === null || ms === undefined) return '';
    try { return new Date(ms).toLocaleDateString(loc(), { day: 'numeric', month: 'long' }); } catch (e) { return String(ms); }
  },
  dayName(ms) {
    if (ms === null || ms === undefined) return '';
    try { return new Date(ms).toLocaleDateString(loc(), { weekday: 'long' }); } catch (e) { return was.dateName(ms); }
  },
  clock(ms) {
    try { return new Date(ms).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit' }); } catch (e) { return ''; }
  },
  dateLine(ms) {
    var d = new Date(ms), l = loc();
    var wd, mo;
    try { wd = d.toLocaleDateString(l, { weekday: 'long' }); mo = d.toLocaleDateString(l, { month: 'long' }); } catch (e) { return ''; }
    return wd + ', ' + d.getDate() + ' ' + mo;
  }
};

/* Every value a row can hand these: each month and weekday, both ends of a day, the leap day, a date string and an
   ISO time, and the ones that are no date at all (NaN, out of range, text, a boolean, an object) or are nothing. */
function values() {
  const out = [NOW, 0, -1, 1, Date.UTC(2024, 1, 29, 18, 30), new Date(2026, 0, 1, 0, 0).getTime(),
    new Date(2026, 11, 31, 23, 59).getTime(), '2026-03-01', '2026-12-31T23:59:00Z', NaN, Infinity, -Infinity, 1e20, -1e17,
    'garbage', '', true, false, {}, [], null, undefined];
  for (let k = 0; k < 14; k++) out.push(NOW - k * 29 * DAY - k * 37 * 60000);      // every month, every weekday, the minutes turning
  for (let h = 0; h < 24; h += 5) out.push(new Date(2026, 11, 7, h, h * 2).getTime());
  return out;
}

/* Counts every date formatter made while fn runs: an Intl.DateTimeFormat constructed, or a toLocale*String call on a
   date (which builds its own each time it is given options -- V8 keeps one only for the call with no arguments). */
function formattersMadeBy(fn) {
  const Real = Intl.DateTimeFormat;
  const P = Date.prototype;
  const orig = { d: P.toLocaleDateString, t: P.toLocaleTimeString, s: P.toLocaleString };
  let made = 0;
  function Counting(l, o) { made++; return new Real(l, o); }
  Counting.prototype = Real.prototype;
  Counting.supportedLocalesOf = Real.supportedLocalesOf;
  Intl.DateTimeFormat = Counting;
  P.toLocaleDateString = function () { made++; return orig.d.apply(this, arguments); };
  P.toLocaleTimeString = function () { made++; return orig.t.apply(this, arguments); };
  P.toLocaleString = function () { made++; return orig.s.apply(this, arguments); };
  try { fn(); } finally {
    Intl.DateTimeFormat = Real;
    P.toLocaleDateString = orig.d; P.toLocaleTimeString = orig.t; P.toLocaleString = orig.s;
  }
  return made;
}

/* The owner's Inbox with `bills` unpaid bills older than 30 days (two dates a row), a stock count short on every
   part (the day of the count on each row), gate checks waiting (the time each was sent), papers running out and
   pending challans with dates. */
function inboxCache(bills) {
  const buses = [], purchases = [], gatechecks = [], challans = [], parts = [], lines = [];
  for (let i = 0; i < 40; i++) {
    const reg = 'RJ14 PA ' + (1000 + i);
    buses.push({ id: 'b' + i, regNo: reg, docs: [{ type: 'Insurance', number: 'I' + i, expiry: NOW + (i % 25) * DAY }] });
    gatechecks.push({ id: 'g' + i, busId: 'b' + i, userId: 'u-sup', status: 'awaiting', sentAt: NOW - (i + 1) * 37 * 60000, items: { brakes: { ok: false, label: 'Brakes' } } });
    challans.push({ id: reg.replace(/ /g, ''), rc: reg, pendingCount: 1, pendingFine: 500, fetchedAt: NOW - DAY,
      challans: [{ status: 'Pending', date: '2026-' + String(1 + (i % 11)).padStart(2, '0') + '-1' + (i % 9) }] });
    parts.push({ id: 'p' + i, name: 'Part ' + i, unitCost: 100 + i });
    lines.push({ partId: 'p' + i, variance: -1 - (i % 3) });
  }
  for (let i = 0; i < bills; i++) purchases.push({ id: 'pur' + i, supplier: 'Vendor ' + (i % 17), amount: 1000 + i, paymentStatus: 'pending', at: NOW - (31 + i) * DAY - i * 61000 });
  return {
    buses, purchases, gatechecks, challans, parts, audits: [{ id: 'au1', at: NOW - 3 * DAY, lines }], stockmoves: [],
    breakdowns: [], driverreports: [], drivers: [], dutylog: [], gatepasses: [], jobcards: [], ledger: [], nightlist: [],
    users: [{ id: 'u-own', name: 'Owner' }]
  };
}

test('#2c: an Inbox of 300 old bills, 40 gate checks, 40 papers, 40 challans and a short count makes no date formatter per row', () => {
  ['en', 'hi'].forEach((lang) => {
    W.setLang(lang);
    try {
      const cache = inboxCache(300);
      let ix = null;
      const made = formattersMadeBy(() => { ix = I.index(cache, 'owner', NOW, 'u-own', []); });
      const kinds = {};
      ix.rows.concat(ix.unranked).forEach((r) => { kinds[r.kind] = (kinds[r.kind] || 0) + 1; });
      assert.ok(kinds.oldBill === 300 && kinds.gateDecide === 40 && kinds.stock === 40 && kinds.busPaper > 20 && kinds.challan === 40,
        'the fixture must raise every kind that names a date, or this proves nothing: ' + JSON.stringify(kinds));
      /* three patterns (day and month, weekday, hour and minute): at most one each, the first time, in this language */
      assert.ok(made <= 3, lang + ': ' + made + ' date formatters made for ' + (ix.rows.length + ix.unranked.length) +
        ' rows; one per language and pattern is the whole cost (toLocaleDateString builds one on every call)');
      const again = formattersMadeBy(() => { I.index(inboxCache(600), 'owner', NOW, 'u-own', []); });
      assert.strictEqual(again, 0, lang + ': the second Inbox, twice the size, made ' + again + ' more');
    } finally { W.setLang('en'); }
  });
});

test('#2c: every Inbox date reads byte for byte as toLocaleDateString / toLocaleTimeString wrote it, in English and Hindi', () => {
  ['en', 'hi', 'en', 'hi'].forEach((lang) => {        // twice round: a formatter kept for one language is never the other's
    W.setLang(lang);
    try {
      values().forEach((v) => {
        const show = typeof v === 'number' ? String(v) : JSON.stringify(v);
        assert.strictEqual(I.dateName(v), was.dateName(v), lang + ' dateName(' + show + ')');
        assert.strictEqual(I.dayName(v), was.dayName(v), lang + ' dayName(' + show + ')');
        assert.strictEqual(I.clock(v), was.clock(v), lang + ' clock(' + show + ')');
      });
    } finally { W.setLang('en'); }
  });
  W.setLang('hi');
  try { assert.ok(/[\u0900-\u097F]/.test(I.dateName(NOW)) && /[\u0900-\u097F]/.test(I.dayName(NOW)), 'Hindi dates are written in Hindi: ' + I.dateName(NOW)); }
  finally { W.setLang('en'); }
});

test("#2c: Today's date line reads byte for byte as before, in English and Hindi, and makes its two formatters once", () => {
  ['en', 'hi', 'en', 'hi'].forEach((lang) => {
    W.setLang(lang);
    try {
      values().forEach((v) => {
        if (v === null || v === undefined || typeof v === 'object') return;      // render() hands it ctx.now(), a number
        assert.strictEqual(T.dateLine(v), was.dateLine(v), lang + ' dateLine(' + String(v) + ')');
      });
      T.dateLine(NOW);
      assert.strictEqual(formattersMadeBy(() => { for (let k = 0; k < 50; k++) T.dateLine(NOW - k * DAY); }), 0,
        lang + ': a date line drawn again made a formatter again');
    } finally { W.setLang('en'); }
  });
});

runAll();
