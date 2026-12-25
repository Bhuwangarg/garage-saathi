/* The screens' side of the speed audit (sweep/speed-report.md, 17 Dec 2026): what each fix promises, held.
 * Run: node test_next_speed.js   (needs no browser; exits non-zero on any failure)
 *
 *   #2c  The Inbox and Today name a date through one Intl.DateTimeFormat per language and pattern, made the first
 *        time it is asked for and kept. toLocaleDateString builds a new formatter on every call, and the Inbox names
 *        a date on most of its rows each time its badge is counted: 1.4 s of the owner's first sync on the office PC
 *        (CPU profile, inbox.js dateName self time). An Inbox of hundreds of rows now makes none per row, and every
 *        date reads byte for byte as toLocaleDateString / toLocaleTimeString wrote it, in English and in Hindi.
 *   #2a  While a pull drains page after page, next/session.js re-reads the held stores and redraws at most once every
 *        3 s, not after every page (56 re-reads and 34 redraws for the owner's 53-page first sync). The first page
 *        of a pull is read at once, so a poll and the server's answer to a save on this device show as quickly as
 *        before; whatever is still owed is read the moment the pull ends; a save, and a sent photo, are never held.
 *   #4   People no longer holds the 40,000 GPS events in the screens' copy (S.cache), where every event a tracker wrote
 *        re-read all of them and redrew. It reads them itself, keeps per registration only the newest events that can
 *        still count (never more than 40 a bus), and lets the rows go. It looks again at most once a minute, and only
 *        while it is on screen or when it is opened again; a read that failed is tried once a minute with People closed
 *        too, until it reads, since nothing else would. Opened the first time, it draws its list when it used to:
 *        at once if the crew is in memory already, else once the crew and that read are back. The scores are the old
 *        ones exactly, on any day asked.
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
global.ClaimRules = require(path.join(V2, 'claimrules.js'));
global.Insure = require(path.join(V2, 'insure.js'));
global.InsureWords = require(path.join(NEXT, 'insurewords.js'));
global.S = { user: null, cache: {} };
const screens = {};
global.App = { screen(id, def) { screens[id] = def; }, defineSheet() {} };
const T = require(path.join(NEXT, 'screens', 'today.js'));
global.NextToday = T;
const I = require(path.join(NEXT, 'screens', 'inbox.js'));
global.NextInbox = I;
const F = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextFleet = F;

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
   part (the day of the count on each row), gate checks waiting (the time each was sent), papers and policies running out
   (the day the renewal was taken in hand on every second one), pending challans with dates, and accidents: of four, two whose
   insurer waits (the day and the hour), one told and quiet since, one a supervisor would not claim (a day each). */
function inboxCache(bills) {
  const buses = [], purchases = [], gatechecks = [], challans = [], parts = [], lines = [];
  const policies = [], incidents = [], claims = [];
  for (let i = 0; i < 40; i++) {
    const reg = 'RJ14 PA ' + (1000 + i);
    buses.push({ id: 'b' + i, regNo: reg, docs: [{ type: 'Fitness', number: 'F' + i, expiry: NOW + (i % 25) * DAY }, { type: 'Insurance', number: 'I' + i, expiry: NOW + (i % 25) * DAY }] });
    if (i % 2) policies.push({ id: 'hand-b' + i, kind: 'hand', busId: 'b' + i, on: true, by: 'u-own', at: NOW - i * DAY });
    incidents.push({ id: 'i' + i, type: 'accident', busId: 'b' + i, at: NOW - (i + 1) * HOUR });
    if (i % 4 === 1) claims.push({ id: 'cl-i' + i, incidentId: 'i' + i, toldOtherWayAt: NOW - (20 + i) * DAY, toldOtherWayBy: 'u-own' });
    if (i % 4 === 2) claims.push({ id: 'cl-i' + i, incidentId: 'i' + i, notClaimSuggest: { why: 'a scratch', by: 'u-own', at: NOW - i * HOUR } });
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
    policies, incidents, claims, claimnotes: [], meta: [{ id: 'garage', key: 'garage' }], users: [{ id: 'u-own', name: 'Owner' }]
  };
}

test('#2c: an Inbox of 300 old bills, 40 gate checks, 40 papers, 40 policies, 40 accidents, 40 challans and a short count makes no date formatter per row', () => {
  ['en', 'hi'].forEach((lang) => {
    W.setLang(lang);
    try {
      const cache = inboxCache(300);
      let ix = null;
      const made = formattersMadeBy(() => { ix = I.index(cache, 'owner', NOW, 'u-own', []); });
      const kinds = {};
      ix.rows.concat(ix.unranked).forEach((r) => { kinds[r.kind] = (kinds[r.kind] || 0) + 1; });
      assert.ok(kinds.oldBill === 300 && kinds.gateDecide === 40 && kinds.stock === 40 && kinds.busPaper > 20 && kinds.challan === 40 &&
        kinds.insurance === 40 && kinds.claim >= 20 && kinds.quietClaim === 10 && kinds.notClaim === 10,
        'the fixture must raise every kind that names a date, or this proves nothing: ' + JSON.stringify(kinds));
      /* three patterns (day and month, weekday, hour and minute): at most one each, the first time, in this language */
      assert.ok(made <= 3, lang + ': ' + made + ' date formatters made for ' + (ix.rows.length + ix.unranked.length) +
        ' rows; one per language and pattern is the whole cost (toLocaleDateString builds one on every call)');
      const again = formattersMadeBy(() => { I.index(inboxCache(600), 'owner', NOW, 'u-own', []); });
      assert.strictEqual(again, 0, lang + ': the second Inbox, twice the size, made ' + again + ' more');
    } finally { W.setLang('en'); }
  });
});

test('#2c: the list of every bus\'s policy, a day on each row, makes one formatter per language, and each day reads as toLocaleDateString wrote it', () => {
  const cache = inboxCache(0), read = (store) => cache[store] || [];
  ['en', 'hi'].forEach((lang) => {
    W.setLang(lang);
    try {
      let lines = [];
      const made = formattersMadeBy(() => { Insure.listOf(read, NOW).sections.forEach((s) => s.rows.forEach((e) => lines.push(InsureWords.state(e.st).line))); });
      /* two of the forty run out today and are said without a day */
      assert.ok(lines.length === 40 && lines.filter((l) => /202[67]/.test(l)).length === 38, 'forty rows, a day on each but two: ' + JSON.stringify(lines.slice(0, 3)));
      assert.ok(made <= 1, lang + ': ' + made + ' date formatters made for ' + lines.length + ' rows');
      values().filter((v) => typeof v === 'number' && Math.abs(v) < 8e15).forEach((v) => {
        assert.strictEqual(InsureWords.date(v), new Date(v).toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }), lang + ' date(' + v + ')');
      });
      ['', null, undefined, NaN, Infinity, 1e20].forEach((v) => assert.strictEqual(InsureWords.date(v), '', lang + ': no day, no words: ' + v));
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

/* ------------------------------------------------------------------ #2a: a drain reads the stores at most every 3 s */

/* session.js in a page of its own (as test_next_frame.js loads it), with a clock and timers the test moves by hand, a
   Sync whose callbacks the test calls as v2/sync.js would, and a Cache that counts its reads. A re-read of the held
   stores (load() with no names) hands back new arrays, as Cache.load does when a page changed them, so every refresh
   is one that redraws. */
function drainSession() {
  const fs = require('fs');
  const vm = require('vm');
  const clock = { t: 1765000000000, seq: 0, timers: [] };
  class FakeDate extends Date { static now() { return clock.t; } }
  const win = {
    Date: FakeDate, console,
    setTimeout(fn, ms) { const id = ++clock.seq; clock.timers.push({ id, at: clock.t + (ms || 0), fn }); return id; },
    clearTimeout(id) { clock.timers = clock.timers.filter((x) => x.id !== id); },
    addEventListener() {}
  };
  const sync = {
    status: 'synced', cb: null,
    start(o) { this.cb = o; },
    info() { return { status: this.status, authed: true, lastRev: 5, tableMax: 9 }; }
  };
  const reads = [];
  const cache = {
    load(names) {
      reads.push({ at: clock.t, names: names ? names.slice() : null });
      const S = win.__S;
      if (names) names.forEach((n) => { S.cache[n] = []; });
      else Object.keys(S.cache).forEach((n) => { S.cache[n] = S.cache[n].slice(); });
      return Promise.resolve(S.cache);
    },
    scopeTo() { return null; }, unread() { return []; }, prune() { return Promise.resolve(); }
  };
  win.Sync = sync; win.Cache = cache;
  win.PullApply = { FIRST_STORES: ['buses', 'jobcards'], replicaState: () => ({ behind: 4, complete: false }) };
  const ctx = vm.createContext(win);
  ctx.window = win;
  vm.runInContext(fs.readFileSync(path.join(NEXT, 'session.js'), 'utf8') + '\n;this.__S = S; this.__Session = Session;', ctx);
  const draws = [];
  const Session = win.__Session;
  Session.setHooks({ draw: (o) => draws.push({ at: clock.t, route: !!(o && o.route) }), askPin() {} });
  const settle = () => new Promise((r) => setImmediate(r));
  const env = {
    clock, sync, reads, draws, Session, S: win.__S,
    /* the re-reads of everything held (Cache.load with no names: Session.refresh), as against one store's read */
    rereads: () => reads.filter((r) => r.names === null).length,
    async advance(ms) {
      const end = clock.t + ms;
      for (;;) {
        const due = clock.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!due) break;
        clock.timers = clock.timers.filter((x) => x !== due);
        clock.t = due.at;
        due.fn();
        await settle();
      }
      clock.t = end;
      await settle();
    },
    async status(st) { sync.status = st; sync.cb.onStatus(st); await settle(); },
    lastPage: 0,
    async page() { env.lastPage = clock.t; sync.cb.onApplied(600); await settle(); },
    /* the re-reads that started at or after the last page was applied: the ones that read it */
    readSinceLastPage: () => reads.filter((r) => r.names === null && r.at >= env.lastPage),
    async signIn() {
      await Session.enter({ id: 'u-own', role: 'owner' });
      await env.advance(200);
      return env;
    }
  };
  return env;
}

test('#2a: a drain of 100 pages over 10 s re-reads the held stores at most once every 3 s, not once a page', async () => {
  const e = await drainSession().signIn();
  const r0 = e.rereads(), d0 = e.draws.length;
  await e.status('syncing');
  for (let i = 0; i < 100; i++) { await e.page(); await e.advance(100); }
  const during = e.rereads() - r0;
  /* the first page at once, then at 3, 6 and 9 s */
  assert.ok(during >= 2 && during <= 4, 'held stores re-read ' + during + ' times for 100 pages in 10 s; at most one every 3 s is the bound');
  const gaps = e.reads.filter((r) => r.names === null).slice(-during).map((r, i, a) => (i ? r.at - a[i - 1].at : 3000));
  assert.ok(gaps.every((g) => g >= 2999), 're-reads closer together than 3 s: ' + gaps);
  assert.ok(e.draws.length - d0 <= during + 1, (e.draws.length - d0) + ' redraws for ' + during + ' re-reads');
});

test('#2a: when the drain ends, the last pages are read at once and drawn, not up to 3 s later', async () => {
  const e = await drainSession().signIn();
  await e.status('syncing');
  for (let i = 0; i < 8; i++) { await e.advance(150); await e.page(); }
  await e.status('synced');                       // the tick's last page is in: the status leaves 'syncing'
  assert.strictEqual(e.readSinceLastPage().length, 1, 'the last page was not read when the drain ended');
  assert.strictEqual(e.readSinceLastPage()[0].at, e.lastPage, 'read later than the drain ended');
  const d0 = e.draws.length;
  await e.advance(130);
  assert.ok(e.draws.length > d0, 'the screen was not drawn from it');
  await e.advance(5000);
  assert.strictEqual(e.readSinceLastPage().length, 1, 'read again after the drain ended, with nothing new');
});

test('#2a: one page (a poll, or the server answering a save made here) is read at once, as before', async () => {
  const e = await drainSession().signIn();
  for (let k = 0; k < 3; k++) {                    // three polls in a row: the count starts again with each
    const before = e.rereads();
    await e.status('syncing');
    await e.page();
    assert.strictEqual(e.rereads() - before, 1, 'poll ' + (k + 1) + ': a single page waited for the drain timer');
    await e.status('synced');
    assert.strictEqual(e.rereads() - before, 1, 'poll ' + (k + 1) + ': read twice');
    await e.advance(4000);
  }
});

test('#2a: a drain that never says it ended still has its last page read within 3 s', async () => {
  const e = await drainSession().signIn();
  await e.status('syncing');
  await e.page();
  for (let i = 0; i < 4; i++) { await e.advance(400); await e.page(); }
  await e.advance(3000);
  const got = e.readSinceLastPage();
  assert.strictEqual(got.length, 1, 'the last page was read ' + got.length + ' times in the 3 s after it');
  assert.ok(got[0].at - e.lastPage <= 3000, 'read ' + (got[0].at - e.lastPage) + ' ms after the last page');
});

test("#2a: during a drain, a save's redraw and a sent photo's re-read are not held back", async () => {
  const e = await drainSession().signIn();
  await e.status('syncing');
  await e.page(); await e.advance(100); await e.page();
  await e.advance(300);                            // the first page's own redraw is drawn; the drain owes a read
  const d0 = e.draws.length;
  e.Session.redraw();                              // ctx.write after a save: Cache.load([store]) then Session.redraw()
  await e.advance(130);
  assert.ok(e.draws.length > d0, 'a redraw asked during a drain waited for it');
  const before = e.rereads();
  e.sync.cb.onPhotos('sent');                      // the card now holds the photo's link: read at once
  await e.advance(0);
  assert.strictEqual(e.rereads() - before, 1, 'a sent photo waited for the drain');
});

/* ------------------------------------------------------------------ #4: People keeps no GPS rows in the screens' copy */

/* The crew scores as fleet.js worked them out before the fix, copied here word for word (less the memo, which only
   decides when they are worked out): the oracle every score is held to. */
const WAS = { SCORE_DAYS: 90, GPS_PEN_CAP: 40,
  INCIDENT: { scratch: 3, dent: 8, 'harsh-brake': 5, overspeed: 6, late: 2, cleanliness: 3, accident: 20, other: 4 },
  GPS_PEN: { overspeed: 4, harshbrake: 3, night: 5, idle: 1 } };
function wasScores(cache, now, rvBody) {
  const isNum = (v) => typeof v === 'number' && isFinite(v);
  const live = (r) => !!r && !r._deleted;
  const list = (v) => (Array.isArray(v) ? v : null);
  const normReg = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const CR = global.CrewRv, INCIDENT = WAS.INCIDENT, GPS_PEN = WAS.GPS_PEN;
  var crew = (list(cache.drivers) || []).filter(live), since = now - WAS.SCORE_DAYS * DAY, i, r;
  var inc = list(cache.incidents), att = list(cache.attendance), gps = list(cache.gpsevents);
  var incBy = {}, attBy = {}, gpsBy = {};
  if (inc) for (i = 0; i < inc.length; i++) { r = inc[i]; if (live(r) && r.driverId && isNum(r.at) && r.at >= since) (incBy[r.driverId] || (incBy[r.driverId] = [])).push(r); }
  if (att) for (i = 0; i < att.length; i++) {
    r = att[i];
    if (!live(r) || !r.userId || r.type !== 'in' || !isNum(r.at) || r.at < since) continue;
    var a = attBy[r.userId] || (attBy[r.userId] = { days: 0, late: 0 });
    a.days++; if (r.late) a.late++;
  }
  if (gps) for (i = 0; i < gps.length; i++) { r = gps[i]; if (live(r) && isNum(r.at) && r.at >= since) (gpsBy[normReg(r.reg)] || (gpsBy[normReg(r.reg)] = [])).push(r); }
  var regOf = {};
  (list(cache.buses) || []).forEach(function (b) { if (live(b)) regOf[b.id] = normReg(b.regNo); });
  var map = {};
  crew.forEach(function (d) {
    var parts = [], pen = 0, evs, j;
    var rp = rvBody && CR && CR.personOf ? CR.personOf(rvBody, d.id) : null;
    if (rp && isNum(rp.score)) parts.push({ id: 'rv', sub: rp.score });
    else parts.push({ id: 'rv', sub: null });
    var incs = incBy[d.id] || [];
    for (j = 0; j < incs.length; j++) pen += INCIDENT[incs[j].type] || INCIDENT.other;
    parts.push({ id: 'inc', sub: inc ? Math.max(0, 100 - pen) : null });
    var at = attBy[d.userId || ''];
    parts.push({ id: 'att', sub: at && at.days ? Math.round(100 * (1 - at.late / at.days)) : null });
    if (!gps) parts.push({ id: 'gps', sub: null });
    else if (d.crewRole === 'conductor' || !d.busId) parts.push({ id: 'gps', sub: 100 });
    else {
      evs = gpsBy[regOf[d.busId] || ''] || [];
      var gp = 0;
      for (j = 0; j < evs.length; j++) gp += GPS_PEN[evs[j].type] || 0;
      parts.push({ id: 'gps', sub: Math.max(0, 100 - Math.min(WAS.GPS_PEN_CAP, gp)) });
    }
    var sum = 0, known = 0;
    parts.forEach(function (p) { if (isNum(p.sub)) { sum += p.sub; known++; } });
    map[d.id] = { id: d.id, score: known ? Math.round(sum / known) : null, known: known, total: parts.length, incidents: incs.length, days: at ? at.days : null, parts: parts };
  });
  return map;
}

/* A seeded fleet: 16 buses (one with no registration, one deleted, registrations written several ways, two that carry
   only the edge events below), 42 crew (conductors, people with no bus or a bus that is gone, someone who left), and
   `n` GPS events over the last 120 days and the next two: every kind, kinds that carry no penalty, a kind named like a
   method of every object (which made the old sum text, and the part NaN), events at the very edge of the 90 days and
   on the same millisecond across the cap, events with no time, deleted ones, and ones whose registration no bus has. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gpsFleet(seed, n, now) {
  const R = rng(seed), pick = (a) => a[Math.floor(R() * a.length)];
  const buses = [];
  for (let i = 1; i <= 16; i++) buses.push({ id: 'b' + i, regNo: 'MH 12 AB ' + (1000 + i), updatedAt: now - i * DAY });
  buses[3].regNo = ''; buses[4]._deleted = true; buses[5].regNo = 'mh-12-ab-1006';
  const busy = buses.slice(0, 14);                       // b15 and b16 get only the edge events below: a busy bus hides them under the cap
  const spell = (b) => pick([b.regNo, String(b.regNo).toLowerCase(), String(b.regNo).replace(/\s+/g, '-'), String(b.regNo).replace(/\s+/g, '')]);
  const drivers = [];
  for (let i = 1; i <= 40; i++) {
    drivers.push({ id: 'd' + i, userId: 'u' + i, name: 'Crew ' + i, crewRole: i % 7 === 0 ? 'conductor' : 'driver',
      busId: i % 9 === 0 ? '' : i % 11 === 0 ? 'b-gone' : 'b' + (1 + (i % 14)), status: i === 13 ? 'left' : 'active', updatedAt: now - i * HOUR });
  }
  drivers.push({ id: 'd41', userId: 'u41', name: 'Crew 41', crewRole: 'driver', busId: 'b15', status: 'active', updatedAt: now },
    { id: 'd42', userId: 'u42', name: 'Crew 42', crewRole: 'driver', busId: 'b16', status: 'active', updatedAt: now });
  const incidents = [], attendance = [];
  for (let i = 0; i < 60; i++) incidents.push({ id: 'i' + i, driverId: 'd' + (1 + Math.floor(R() * 40)), type: pick(['scratch', 'dent', 'late', 'accident', 'odd']), at: now - Math.floor(R() * 120 * DAY), updatedAt: now });
  for (let i = 0; i < 200; i++) attendance.push({ id: 'a' + i, userId: 'u' + (1 + Math.floor(R() * 40)), type: 'in', late: R() < 0.3, at: now - Math.floor(R() * 100 * DAY), updatedAt: now });
  const kinds = ['overspeed', 'harshbrake', 'night', 'idle', 'overspeed', 'harshbrake', 'ping', 'OVERSPEED', undefined];
  const gpsevents = [];
  for (let i = 0; i < n; i++) {
    const b = pick(busy), at = now - Math.floor(R() * 120 * DAY) + 2 * DAY;
    gpsevents.push({ id: 'g' + i, reg: R() < 0.05 ? pick(['', null, 'XX 00 YY 0000']) : spell(b), type: pick(kinds), at: at, updatedAt: at });
  }
  // the edges: the first millisecond of the 90 days and the one before it, ties across the cap, no time, deleted, and
  // the method-named kind
  const edge = now - 90 * DAY;
  gpsevents.push({ id: 'ge1', reg: buses[14].regNo, type: 'night', at: edge, updatedAt: edge }, { id: 'ge2', reg: buses[14].regNo, type: 'night', at: edge - 1, updatedAt: edge },
    { id: 'ge9', reg: buses[14].regNo, type: 'overspeed', at: now - 10 * DAY, updatedAt: now });
  for (let i = 0; i < 9; i++) gpsevents.push({ id: 'gt' + i, reg: buses[15].regNo, type: 'night', at: now - 5 * DAY, updatedAt: now });
  gpsevents.push({ id: 'gt9', reg: buses[15].regNo, type: 'idle', at: now - 50 * DAY, updatedAt: now },
    { id: 'ge3', reg: buses[1].regNo, type: 'idle', at: now - DAY, updatedAt: now }, { id: 'ge4', reg: buses[1].regNo, type: 'night', at: now - DAY, updatedAt: now },
    { id: 'ge5', reg: buses[2].regNo, type: 'overspeed', at: '2026-12-01', updatedAt: now }, { id: 'ge6', reg: buses[2].regNo, type: 'overspeed', at: NaN, updatedAt: now },
    { id: 'ge7', reg: buses[2].regNo, type: 'overspeed', at: now - DAY, updatedAt: now, _deleted: true },
    { id: 'ge8', reg: buses[6].regNo, type: 'toString', at: now - 40 * DAY, updatedAt: now });
  return { buses, drivers, incidents, attendance, gpsevents };
}
/* Days the scores are asked for: the day the events were read, a minute and a day on, past the point where the oldest
   kept events leave the 90 days, past all of them, and before the read. */
const ASK_ON = [0, 60e3, HOUR, DAY, 10 * DAY, 30 * DAY, 45 * DAY, 60 * DAY, 89 * DAY, 90 * DAY, 91 * DAY, 125 * DAY, -DAY, -30 * DAY];

/* A device: v2/cache.js itself over a stand-in v2/db.js that holds the stores, counts every read, and marks a store
   dirty on each write as db.js does; Today's helpers and People loaded afresh (ensureLoaded remembers what it asked for
   the life of the page); People drawn on a fake element; a clock and timers the test moves by hand; and a document that
   says whether People is on screen. */
function gpsDevice(stores) {
  const Cache = require(path.join(V2, 'cache.js'));
  Cache._reset();
  ['today.js', 'fleet.js'].forEach((f) => { delete require.cache[require.resolve(path.join(NEXT, 'screens', f))]; });
  global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
  const F2 = global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
  const gen = new Map(), dirty = new Set(), reads = {};
  const mark = (n) => { dirty.add(n); gen.set(n, (gen.get(n) || 0) + 1); };
  Object.keys(stores).forEach(mark);                     // written by this page's own sync, as after a first sync
  let held = null, waiting = [];
  const db = {
    fail: null,
    hold(store) { held = store; },                       // reads of this store wait for release(): a slow office PC
    release() { held = null; waiting.splice(0).forEach((go) => go()); },
    name() { return 'gs-speed'; },
    dirtySnapshot() { const s = new Set(dirty); s.gen = new Map(gen); return s; },
    clearDirty(names, snap) { (names || new Set(dirty)).forEach((n) => { if (snap && snap.gen && (gen.get(n) || 0) !== (snap.gen.get(n) || 0)) return; dirty.delete(n); }); },
    all(store) {
      reads[store] = (reads[store] || 0) + 1;
      if (db.fail === store) return Promise.reject(new Error('read failed'));
      const rows = () => (stores[store] || []).filter((x) => x && !x._deleted).map((x) => Object.assign({}, x));
      if (held === store) return new Promise((res) => waiting.push(() => res(rows())));
      return Promise.resolve(rows());
    }
  };
  let clock = NOW, seq = 0, timers = [], redraws = 0;
  const saved = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, now: Date.now };
  global.setTimeout = (fn, ms) => { const t = { id: ++seq, at: clock + Math.max(0, ms || 0), fn }; timers.push(t); return t.id; };
  global.clearTimeout = (id) => { timers = timers.filter((t) => t.id !== id); };
  Date.now = () => clock;
  global.DB = db; global.Cache = Cache;
  S.user = { id: 'u-own', name: 'Owner', role: 'owner' };
  S.cache = {};
  const flush = () => new Promise((res) => setImmediate(res));
  let body = '';
  const e = {
    Cache, db, reads, F: F2, shown: true,
    redraws: () => redraws,
    body: () => body,                                    // what People drew last

    ctx: {
      user: S.user, role: 'owner', can: (cap) => Caps.can('owner', cap), now: () => clock, rows: (n) => S.cache[n] || [],
      load: (names) => Cache.load(names).then(() => undefined), write: () => Promise.resolve(),
      redraw: () => { redraws++; }, open() {}, go() {}, desk: true
    },
    /* People drawn, its loads left to land, and drawn again: what Session does when they ask for a redraw */
    async draw() {
      for (let i = 0; i < 2; i++) {
        const kids = {};
        const el = { innerHTML: '', addEventListener() {}, contains() { return true; },
          querySelector(sel) { return sel.charAt(0) === '#' ? { value: '', addEventListener() {} } : (sel === '[data-n4-body]' || sel === '[data-n4-list]' ? (kids[sel] || (kids[sel] = { innerHTML: '' })) : null); } };
        screens.people.render(el, e.ctx);
        body = kids['[data-n4-body]'] ? kids['[data-n4-body]'].innerHTML : '';
        await flush(); await flush();
      }
    },
    async refresh() { await Cache.load(); await flush(); },          // what Session does after a pull page lands
    write(store, rows) { mark(store); stores[store] = (stores[store] || []).concat(rows); mark(store); },
    async advance(ms) {
      const end = clock + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at || a.id - b.id);
        const t = timers[0];
        if (!t || t.at > end) break;
        timers.shift(); clock = t.at; t.fn(); await flush(); await flush();
      }
      clock = end; await flush();
    },
    scoresAt(at) { return F2.scores(S.cache, at, null); },
    done() {
      global.setTimeout = saved.setTimeout; global.clearTimeout = saved.clearTimeout; Date.now = saved.now;
      delete global.DB; delete global.Cache; delete global.document;
      global.NextToday = T; global.NextFleet = F;
      S.user = null; S.cache = {};
    }
  };
  global.document = { querySelector: (sel) => (sel === '[data-control="fleet-people"]' && e.shown ? {} : null) };
  return e;
}
function copyOf(fleet) { const o = {}; Object.keys(fleet).forEach((k) => { o[k] = fleet[k].map((r) => Object.assign({}, r)); }); return o; }

test("#4: the crew scores match the old ones on a fleet with GPS events, read by People or held, on any day they are asked", async () => {
  const seen = new Set();
  for (const seed of [1, 2, 3]) {
    const fleet = gpsFleet(seed, 3000, NOW);
    // held: something else holds the rows (the bus sheet's Last seen does), and the scores are worked out from them
    const e0 = gpsDevice({});
    try {
      S.cache = copyOf(fleet);
      for (const d of ASK_ON) assert.deepStrictEqual(e0.F.scores(S.cache, NOW + d, null), wasScores(fleet, NOW + d, null), 'seed ' + seed + ', rows held, ' + (d / DAY) + ' days on');
    } finally { e0.done(); }
    // read: People reads the events itself
    const e = gpsDevice(copyOf(fleet));
    try {
      await e.draw();
      assert.ok(e.reads.gpsevents >= 1, 'People never read the GPS events');
      for (const d of ASK_ON) {
        const got = e.scoresAt(NOW + d);
        assert.deepStrictEqual(got, wasScores(fleet, NOW + d, null), 'seed ' + seed + ', read by People, ' + (d / DAY) + ' days on');
        Object.keys(got).forEach((id) => { const v = got[id].parts[3].sub; seen.add(v !== v ? 'NaN' : v === 100 ? '100' : v === 60 ? 'cap' : v === null ? 'null' : 'some'); });
      }
    } finally { e.done(); }
  }
  ['100', 'cap', 'some', 'NaN'].forEach((k) => assert.ok(seen.has(k), 'the fixture never gives a GPS part of ' + k + ': it proves less than it says'));
});

test("#4: People keeps none of the 40,000 GPS events in the screens' copy, and its scores are the same as if it did", async () => {
  const fleet = gpsFleet(7, 40000, NOW);
  const e = gpsDevice(copyOf(fleet));
  try {
    await e.draw();
    // assert.ok, not strictEqual: node 22 diffs the two values even under a message, and 40,000 rows diffed run out of memory
    assert.ok(S.cache.gpsevents === undefined, 'People left ' + (S.cache.gpsevents || []).length + ' GPS rows in S.cache');
    assert.ok(Array.isArray(S.cache.drivers), 'the crew itself was not read');
    assert.deepStrictEqual(e.scoresAt(NOW), wasScores(fleet, NOW, null));
    assert.deepStrictEqual(e.scoresAt(NOW + 60 * DAY), wasScores(fleet, NOW + 60 * DAY, null));
  } finally { e.done(); }
});

test('#4: People opened with no crew in memory draws its list once its GPS read is back too, never a score without its GPS part', async () => {
  const fleet = gpsFleet(3, 3000, NOW);
  const e = gpsDevice(copyOf(fleet));
  try {
    e.db.hold('gpsevents');                              // the crew comes back at once, the 3,000 events later
    await e.draw();
    assert.ok(Array.isArray(S.cache.drivers), 'the crew itself was not read');
    assert.ok(/k-sk/.test(e.body()) && !/n4-pill/.test(e.body()), 'People drew its list before its first GPS read was back');
    const r0 = e.redraws();
    e.db.release();
    await e.advance(0);
    assert.ok(e.redraws() > r0, 'People was not drawn again when its first GPS read came back');
    await e.draw();
    assert.ok(!/k-sk/.test(e.body()) && /n4-pill/.test(e.body()), 'People still waits after its GPS read came back');
    assert.deepStrictEqual(e.scoresAt(NOW), wasScores(fleet, NOW, null));
  } finally { e.done(); }
});

test('#4: People opened with the crew in memory already draws its list at once, as it did, and puts the GPS part in when the read is back', async () => {
  const fleet = gpsFleet(3, 3000, NOW);
  const e = gpsDevice(copyOf(fleet));
  try {
    await e.Cache.load(['drivers', 'incidents', 'attendance', 'buses']);   // another screen read the crew first
    e.db.hold('gpsevents');
    await e.draw();
    assert.ok(!/k-sk/.test(e.body()) && /n4-pill/.test(e.body()), 'People held back a list it used to draw at once');
    assert.deepStrictEqual(e.scoresAt(NOW), wasScores(Object.assign({}, fleet, { gpsevents: undefined }), NOW, null), 'not the scores People drew before its events were read');
    const r0 = e.redraws();
    e.db.release();
    await e.advance(0);
    assert.ok(e.redraws() > r0, 'People was not drawn again when its GPS read came back');
    assert.ok(S.cache.gpsevents === undefined, 'the rows read stayed in S.cache');
    assert.deepStrictEqual(e.scoresAt(NOW), wasScores(fleet, NOW, null));
  } finally { e.done(); }
});

test('#4: GPS events written while People is open are not read again with every pull; People reads them at most once a minute', async () => {
  const fleet = gpsFleet(11, 3000, NOW);
  const all = copyOf(fleet);
  const e = gpsDevice(all);
  try {
    await e.advance(30e3);                               // opened half a minute in, so its next look falls in the minute of the last draws
    await e.draw();
    const first = e.reads.gpsevents;
    assert.strictEqual(first, 1, 'People read the GPS events ' + first + ' times when it opened');
    // a busy minute: the trackers write an event every 9 s, and Session re-reads the held stores after each pull
    const bus = fleet.buses[14];                        // a bus with few events, so each new one moves its driver's score
    for (let i = 1; i <= 6; i++) {
      await e.advance(9e3);
      e.write('gpsevents', [{ id: 'new' + i, reg: bus.regNo, type: 'night', at: Date.now(), updatedAt: Date.now() }]);
      await e.refresh();
      await e.draw();                                    // something else moved, and People was drawn again
    }
    assert.strictEqual(e.reads.gpsevents, first, 'the GPS events were read ' + (e.reads.gpsevents - first) + ' more times in a busy minute');
    const r0 = e.redraws();
    await e.advance(7e3);                                // a minute since People read them
    assert.strictEqual(e.reads.gpsevents, first + 1, 'People did not read the events again a minute later');
    assert.ok(e.redraws() > r0, 'People did not redraw with what it read');
    assert.ok(S.cache.gpsevents === undefined, 'the rows read again stayed in S.cache');
    assert.deepStrictEqual(e.scoresAt(Date.now()), wasScores(Object.assign({}, fleet, { gpsevents: all.gpsevents }), Date.now(), null), 'the new events are not in the scores (People was drawn earlier in this minute)');
    // nothing written for a minute: nothing read; written again: read at the next minute
    await e.advance(61e3);
    assert.strictEqual(e.reads.gpsevents, first + 1, 'People read the events again with nothing written');
    e.write('gpsevents', [{ id: 'again', reg: bus.regNo, type: 'idle', at: Date.now(), updatedAt: Date.now() }]);
    await e.advance(60e3);
    assert.strictEqual(e.reads.gpsevents, first + 2, 'People did not look again in its second minute');
    // People closed: its minute passes unread; opened again, it reads at once
    e.shown = false;
    e.write('gpsevents', [{ id: 'late', reg: bus.regNo, type: 'overspeed', at: Date.now(), updatedAt: Date.now() }]);
    await e.advance(180e3);
    assert.strictEqual(e.reads.gpsevents, first + 2, 'People read the events while it was not on screen');
    e.shown = true;
    await e.draw();
    assert.strictEqual(e.reads.gpsevents, first + 3, 'People opened again did not read what was written while it was closed');
    assert.deepStrictEqual(e.scoresAt(Date.now()), wasScores(Object.assign({}, fleet, { gpsevents: all.gpsevents }), Date.now(), null), 'what was written while People was closed is not in the scores');
  } finally { e.done(); }
});

test('#4: a device that may not read the GPS events, or cannot, is not asked again on every draw, and the part is what it was', async () => {
  const fleet = gpsFleet(5, 500, NOW);
  // the copy's owner is not known: nothing is read, and the GPS part stays unknown, as it did
  let e = gpsDevice(copyOf(fleet));
  try {
    await e.Cache.scopeTo('u-own');                      // no Sync here to open a copy per person: sealed
    ['drivers', 'incidents', 'attendance', 'buses'].forEach((n) => { S.cache[n] = fleet[n]; });
    await e.draw(); await e.draw(); await e.draw();
    assert.ok(!(e.reads.gpsevents > 0), 'a sealed device read the GPS events');
    const sc = e.scoresAt(NOW);
    assert.ok(Object.keys(sc).length > 30, 'no crew to score');
    Object.keys(sc).forEach((id) => assert.strictEqual(sc[id].parts[3].sub, null, id + ': a GPS part with nothing read'));
    assert.ok(e.redraws() <= 2, e.redraws() + ' redraws asked for three draws of a sealed device');
  } finally { e.done(); }
  // the read fails: the store counts as read and empty (100 for a driver on a bus), as it did, and is tried again
  e = gpsDevice(copyOf(fleet));
  try {
    e.db.fail = 'gpsevents';
    await e.draw(); await e.draw(); await e.draw();
    assert.strictEqual(e.reads.gpsevents, 1, 'a failed read was tried again ' + (e.reads.gpsevents - 1) + ' times at once');
    assert.ok(!/k-sk/.test(e.body()), 'People waits for ever on a GPS read that failed');
    assert.deepStrictEqual(e.scoresAt(NOW), wasScores(Object.assign({}, fleet, { gpsevents: [] }), NOW, null));
    e.db.fail = null;
    await e.refresh();
    await e.advance(60e3);
    assert.strictEqual(e.reads.gpsevents, 2, 'a failed read was not tried again within a pull and a minute');
    assert.deepStrictEqual(e.scoresAt(Date.now()), wasScores(fleet, Date.now(), null));
  } finally { e.done(); }
  // the read itself throws (no database to ask): People draws its list with the part unknown, and asks again a minute on
  e = gpsDevice(copyOf(fleet));
  try {
    const load = e.ctx.load;
    let threw = 0;
    e.ctx.load = (names) => (names.indexOf('gpsevents') >= 0 && ++threw ? Promise.reject(new Error('no database')) : load(names));
    await e.draw(); await e.draw();
    assert.strictEqual(threw, 1, 'the GPS read was asked for ' + threw + ' times at once');
    assert.ok(!/k-sk/.test(e.body()) && /n4-pill/.test(e.body()), 'People waits for ever on a GPS read that threw');
    Object.values(e.scoresAt(NOW)).forEach((s) => assert.strictEqual(s.parts[3].sub, null, s.id + ': a GPS part with nothing read'));
    e.ctx.load = load;
    await e.advance(60e3);
    assert.ok(e.reads.gpsevents >= 1, 'a read that threw was not tried again a minute on');
    assert.deepStrictEqual(e.scoresAt(Date.now()), wasScores(fleet, Date.now(), null));
  } finally { e.done(); }
});

/* Review, 19 Dec: People takes the events out of S.cache after its read, a failed one too, and the pulls re-read only
   what S.cache holds, so after People was left nothing tried them again. Cache counted them unread for good: the
   device stayed incomplete (Session.replica, Boot.replica) and the import said it had not finished loading. */
test('#4: a GPS read that failed is tried again once a minute after People is left, until it reads, and then not while People is closed', async () => {
  const fleet = gpsFleet(5, 500, NOW);
  const all = copyOf(fleet);
  const e = gpsDevice(all);
  try {
    e.db.fail = 'gpsevents';
    await e.draw(); await e.draw();
    assert.strictEqual(e.reads.gpsevents, 1, 'People read the GPS events ' + e.reads.gpsevents + ' times when it opened');
    assert.deepStrictEqual(e.Cache.unread(), ['gpsevents'], 'a failed read is not counted unread');
    e.shown = false;                                     // the person goes to another screen
    // the read keeps failing: tried once a minute, never once a pull, and still counted unread (it is)
    for (let i = 0; i < 6; i++) { await e.refresh(); await e.advance(30e3); }
    assert.strictEqual(e.reads.gpsevents, 4, 'a failed read was tried ' + (e.reads.gpsevents - 1) + ' times again in three minutes with People closed, not once a minute');
    assert.deepStrictEqual(e.Cache.unread(), ['gpsevents']);
    // the disk reads again: an event is written, a pull comes, and within the minute the events are read and let go
    e.db.fail = null;
    const bus = fleet.buses[14];
    e.write('gpsevents', [{ id: 'new0', reg: bus.regNo, type: 'night', at: Date.now(), updatedAt: Date.now() }]);
    await e.refresh();
    await e.advance(60e3);
    assert.strictEqual(e.reads.gpsevents, 5, 'the read that failed was not tried again a minute on, with People closed');
    assert.deepStrictEqual(e.Cache.unread(), [], 'the GPS events are still unread with the disk reading again: the device stays incomplete');
    assert.ok(S.cache.gpsevents === undefined, 'the rows read again stayed in S.cache');
    assert.deepStrictEqual(e.scoresAt(Date.now()), wasScores(Object.assign({}, fleet, { gpsevents: all.gpsevents }), Date.now(), null), 'the scores are not the events read');
    // read, People closed goes back to not reading: five minutes of events and pulls, no read
    for (let i = 1; i <= 10; i++) {
      e.write('gpsevents', [{ id: 'new' + i, reg: bus.regNo, type: 'overspeed', at: Date.now(), updatedAt: Date.now() }]);
      await e.refresh();
      await e.advance(30e3);
    }
    assert.strictEqual(e.reads.gpsevents, 5, 'People read the events ' + (e.reads.gpsevents - 5) + ' more times while it was closed, after a read that worked');
    e.shown = true;
    await e.draw();
    assert.strictEqual(e.reads.gpsevents, 6, 'People opened again did not read what was written while it was closed');
    assert.deepStrictEqual(e.scoresAt(Date.now()), wasScores(Object.assign({}, fleet, { gpsevents: all.gpsevents }), Date.now(), null));
  } finally { e.done(); }
});

runAll();
