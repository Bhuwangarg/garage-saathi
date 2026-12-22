/* Tests for next/sheets/jobhistory.js (the sheet `jobHistory`) and the bus sheet's "See all {n}" (next/screens/fleet.js).
 * Run: node test_next_jobhistory.js   (needs no browser; exits non-zero on any failure)
 *
 * The gaps sweep (A3): the bus sheet's History stops at a bus's five newest job cards, and nothing leads to the rest,
 * though saathi-next-ui.md 7.4.2 promises "HISTORY (last 5 jobs; 'See all {n}' -> sheet)". The sheet's look is
 * saathi-next-parity-ui.md section 8, for one bus. What this file holds:
 *   1. the bus sheet keeps its five rows as they were, and adds "See all {n}" when the bus has more than five, to a login
 *      that holds job cards (viewJobs); with five or fewer, or without viewJobs, no such row is drawn
 *   2. the sheet lists every card of that bus the reader may see (NextJob.guard), newest first by createdAt, else enterAt,
 *      ties by id; a row says what was wrong, when it opened, who has it and where it stands; a tap opens the job card
 *   3. the search: the Yard's own haystack (yard.js exports it) and the card's number, every word typed found, the count
 *      "m of n match", the query kept per bus for the session, and typing in it is not typing in a form (the X and the
 *      desk ask "Discard this?" about a sheet typed in; a search is never that)
 *   4. the states: loading, could not load and Tap to try again, no jobs, nothing matches, one card, 200 rows then
 *      Show more, and the lock sheet without viewJobs; and while the first copy of the records is arriving a card that is
 *      not here is not called none, nor those that are here all of them
 *   5. every jh word has English and Hindi, and the sheet is loaded by index.html and kept by sw.js
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.NEXT_ROOT || __dirname;         // NEXT_ROOT=<folder> runs it against another copy of the app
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
const REGISTERED = {};
const realRegister = global.W.register;
global.W.register = function (o) { Object.keys(o).forEach((k) => { REGISTERED[k] = o[k]; }); return realRegister.call(global.W, o); };
/* the sh words are app.js's; the frame is not loaded here, so they are registered as it registers them */
realRegister.call(global.W, {
  shMore: { en: 'Show {0} more', hi: '{0} और दिखाएँ' },
  shUpdated: { en: 'Updated {0}', hi: '{0} अपडेट हुआ' },
  shNothing: { en: 'Nothing matches {0}', hi: '{0} से कुछ नहीं मिला' },
  shCouldNot: { en: 'Could not load {0}', hi: '{0} लोड नहीं हुआ' },
  shNoOpen: { en: 'You cannot open this', hi: 'आप इसे नहीं खोल सकते' },
  shAsk: { en: 'Ask the owner if you need it.', hi: 'ज़रूरत हो तो मालिक से पूछें।' }
});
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

const reg = { screens: {}, sheets: {}, controls: {}, slots: [] };
global.App = {
  screen(id, def) { reg.screens[id] = def; },
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; },
  slot(host, def) { reg.slots.push({ host, def }); }
};
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.NextInbox = require(path.join(NEXT, 'screens', 'inbox.js'));
global.NextMoney = require(path.join(NEXT, 'screens', 'money.js'));
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextYard = require(path.join(NEXT, 'screens', 'yard.js'));
global.NextJob = require(path.join(NEXT, 'screens', 'jobcard.js'));
let JH = null, JH_ERR = null;
try { JH = require(path.join(NEXT, 'sheets', 'jobhistory.js')); global.NextJobHistory = JH; } catch (e) { JH_ERR = e; }

const first = require('./next_first_copy.js');
const DAY = 86400000, MIN = 60000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();   // 7 December 2026, noon, the device's own day

/* ------------------------------------------------------------------ fixture */

const buses = [{ id: 'b1', regNo: 'RJ14 PA 8117' }, { id: 'b2', regNo: 'RJ14 PB 1386' }, { id: 'b3', regNo: 'RJ14 PC 2000' },
  { id: 'b4', regNo: 'RJ14 PD 4000' }, { id: 'b5', regNo: 'RJ14 PE 5000' }];
const users = [{ id: 'u-sup', name: 'Vajid', role: 'supervisor' }, { id: 'u-m1', name: 'Salim Khan', role: 'mechanic' },
  { id: 'u-m2', name: 'Imran', role: 'mechanic' }, { id: 'u-m3', name: 'Mukesh', role: 'mechanic' }];
const crew = (u, task) => [{ userId: u, task: task || '' }];
const card = (id, busId, o) => Object.assign({ id, busId, problem: 'fault ' + id, status: 'open', assignees: [], partRequests: [] }, o);
function cards() {
  return [
    card('c1', 'b1', { problem: 'Horn weak', createdAt: NOW - DAY, enterAt: NOW - DAY, assignees: crew('u-m1', 'Electrical') }),
    card('c2', 'b1', { problem: 'Clutch plate slipping on the ghat section', status: 'in-progress', createdAt: NOW - 2 * DAY, startAt: NOW - 2 * DAY + MIN,
      assignees: crew('u-m2', 'Clutch') }),
    /* at an outside vendor: the vendor is who has it; the mechanic who took it there is still found by the search */
    card('c3', 'b1', { problem: 'Gearbox noise', status: 'in-progress', createdAt: NOW - 3 * DAY, outside: true, outsideCity: 'Kota',
      externalVendor: 'Sharma Auto', assignees: crew('u-m1', 'Gearbox') }),
    card('c4', 'b1', { problem: 'Brake pads', status: 'done', createdAt: NOW - 5 * DAY, closedAt: NOW - 4 * DAY, assignees: crew('u-m2') }),
    card('c5', 'b1', { problem: 'Oil change', status: 'verified', createdAt: NOW - 8 * DAY, closedAt: NOW - 7 * DAY, verifiedAt: NOW - 6 * DAY,
      assignees: crew('u-m3') }),
    /* no createdAt: the order and the day come from enterAt; no fault and nobody on it */
    card('c6', 'b1', { problem: '', enterAt: NOW - 9 * DAY }),
    /* two cards opened at the same moment: by id */
    card('t-b', 'b1', { createdAt: NOW - 10 * DAY }), card('t-a', 'b1', { createdAt: NOW - 10 * DAY }),
    /* last year: the day carries the year */
    card('c7', 'b1', { problem: 'Fan belt', status: 'verified', createdAt: new Date(2025, 10, 20, 10).getTime(),
      verifiedAt: new Date(2025, 10, 22, 10).getTime(), assignees: crew('u-m3') }),
    /* no time at all: last, and no day drawn */
    card('nt', 'b1', { problem: 'Mirror cracked' }),
    card('gone', 'b1', { createdAt: NOW, _deleted: true }),
    card('x1', 'b2', { createdAt: NOW - DAY }), card('x2', 'b2', { createdAt: NOW - 2 * DAY }), card('x3', 'b2', { createdAt: NOW - 3 * DAY }),
    card('x4', 'b2', { createdAt: NOW - 4 * DAY }), card('x5', 'b2', { createdAt: NOW - 5 * DAY }),
    card('one', 'b5', { problem: 'Wiper', createdAt: NOW - DAY })
  ].concat(Array.from({ length: 450 }, (_, i) => card('m' + String(i).padStart(3, '0'), 'b3', { problem: 'Many ' + i, createdAt: NOW - (i + 1) * MIN })));
}
const B1_ORDER = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 't-a', 't-b', 'c7', 'nt'];
function fixture() { return { buses, users, jobcards: cards(), drivers: [], fuel: [] }; }

const can = (role) => (cap) => Caps.can(role, cap);
function ctxOf(role, cache, uid) {
  const u = users.filter((x) => x.id === uid)[0] || { id: uid || 'u-sup', name: 'Vajid' };
  global.S.user = { id: u.id, name: u.name, role };
  global.S.cache = cache;
  const c = {
    user: global.S.user, role, can: can(role), now: () => NOW, rows: (n) => cache[n] || [], redraw() {}, desk: false,
    opened: [], loads: [],
    load(names) { c.loads.push(names); return Promise.resolve(); },
    open(name, args) { c.opened.push({ name, args }); }
  };
  return c;
}

/* A sheet opened as the host opens one: the spec, then onOpen on an element that holds the body. Kit.on is caught so a
   test can tap an act; the search box is an object whose `input` listeners a test can call. */
function openSheet(name, args, ctx) {
  const spec = reg.sheets[name](args, ctx);
  const acts = {}, input = { value: '', id: 'jh-q', on: [], addEventListener(t, fn) { if (t === 'input') this.on.push(fn); } };
  const out = { innerHTML: null };
  const el = {
    addEventListener() {},
    querySelector(sel) { return sel === '#jh-q' ? input : sel === '#jh-out' ? out : null; }
  };
  const realOn = Kit.on;
  Kit.on = (root, act, fn) => { acts[act] = fn; };
  try { if (spec.onOpen) spec.onOpen({ el, update(html) { out.innerHTML = html; }, close() {} }); } finally { Kit.on = realOn; }
  const shown = () => (out.innerHTML !== null ? out.innerHTML : spec.body);
  return {
    spec, acts, input, shown,
    type(text) {
      input.value = text;
      let stopped = 0;
      input.on.forEach((fn) => fn({ target: input, stopPropagation() { stopped++; } }));
      return stopped;
    },
    tap(act, a) { assert.ok(acts[act], 'nothing listens for ' + act); acts[act]({ args: a }); }
  };
}
const ids = (html) => { const out = [], re = /data-act="jhOpen" data-args="([^"]*)"/g; let m; while ((m = re.exec(html))) out.push(m[1]); return out; };
const count = (html) => { const m = /<p class="n4-count">([^<]*)<\/p>/.exec(html); return m ? m[1] : null; };
/* one row's parts, by card id */
function row(html, id) {
  const at = html.indexOf('data-args="' + id + '"');
  assert.ok(at >= 0, 'no row for ' + id);
  const end = html.indexOf('</button>', at);
  const r = html.slice(at, end);
  const grab = (re) => { const m = re.exec(r); return m ? m[1] : null; };
  return { title: grab(/<span class="k-row-title">([^<]*)</), sub: grab(/<span class="sh-wrap">([^<]*)</),
    badge: grab(/<span class="k-badge (k-b-\w+)">[^<]*</), badgeText: grab(/<span class="k-badge k-b-\w+">([^<]*)</), chevron: /k-chev/.test(r) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
function needSheet() { assert.ok(JH && reg.sheets.jobHistory, 'next/sheets/jobhistory.js does not define the sheet jobHistory' + (JH_ERR ? ' (' + JH_ERR.message.split('\n')[0] + ')' : '')); }

/* ------------------------------------------------------------------ 1. the bus sheet */

function history(body) {
  const m = /<h2 class="k-section-t">History<\/h2><\/div><div class="k-group">([\s\S]*?)<\/div><\/section>/.exec(body);
  assert.ok(m, 'no History group on the bus sheet');
  return m[1];
}
test('the bus sheet: five rows as before, then "See all {n}" to the sheet, for a bus with more than five', () => {
  const cache = fixture();
  const h = history(reg.sheets.bus({ id: 'b1' }, ctxOf('owner', cache)).body);
  const five = []; const re = /data-act="n4Job" data-args="([^"]*)"/g; let m;
  while ((m = re.exec(h))) five.push(m[1]);
  assert.deepStrictEqual(five, B1_ORDER.slice(0, 5), 'the five newest, as before');
  const all = /<button type="button" class="k-row k-row-tap" data-act="slot" data-args="([^"]*)" data-json="1" data-control="bus-jobs-all">[\s\S]*?<span class="k-row-title">([^<]*)<\/span>[\s\S]*?k-chev/.exec(h);
  assert.ok(all, 'no "See all" row (data-control="bus-jobs-all") after the five: ' + h.slice(-400));
  assert.deepStrictEqual(JSON.parse(all[1].replace(/&quot;/g, '"')), { sheet: 'jobHistory', args: { busId: 'b1' } });
  assert.strictEqual(all[2], 'See all 10', 'every live card of the bus, the deleted one and other buses\' not counted');
  assert.ok(h.lastIndexOf('data-control="bus-jobs-all"') > h.lastIndexOf('data-act="n4Job"'), 'See all is the last row');
});
test('the bus sheet: no "See all" with five cards or fewer; no History at all for a login without job cards (the owner\'s yes to Q6, 22 Dec)', () => {
  const cache = fixture();
  const five = history(reg.sheets.bus({ id: 'b2' }, ctxOf('owner', cache)).body);
  assert.strictEqual((five.match(/data-act="n4Job"/g) || []).length, 5);
  assert.ok(five.indexOf('bus-jobs-all') < 0, 'a bus with exactly five cards has nothing more to see');
  assert.ok(!Caps.can('crewmanager', 'viewJobs'), 'the fixture assumes the crew manager holds no job cards (v2/caps.js)');
  const cm = reg.sheets.bus({ id: 'b1' }, ctxOf('crewmanager', cache)).body;
  assert.ok(cm.indexOf('data-act="n4Job"') < 0 && cm.indexOf('bus-jobs-all') < 0, 'no job card and no way to one for a login that does not hold job cards');
  assert.throws(() => history(cm), /no History group/, 'and no empty group in their place');
});

/* ------------------------------------------------------------------ 2. the sheet */

test('the sheet is jobHistory: declared for viewJobs, large, titled by the bus, no sub and no buttons, the search first', () => {
  needSheet();
  assert.deepStrictEqual(reg.controls.jobHistory, { viewJobs: { id: 'jobhistory-list', where: 'sheet:jobHistory' } });
  const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', fixture()));
  assert.strictEqual(s.spec.name, 'jobHistory');
  assert.strictEqual(s.spec.title, 'Job cards of RJ14 PA 8117');
  assert.strictEqual(s.spec.detent, 'large');
  assert.ok(s.spec.sub === undefined && !s.spec.actions, 'no sub line and no footer: it is not kept when the sheet opens as a third');
  assert.ok(/^<label class="k-search">[\s\S]*?id="jh-q"[\s\S]*?placeholder="Fault, mechanic or card number"/.test(s.spec.body), s.spec.body.slice(0, 300));
  assert.ok(/data-control="jobhistory-list"/.test(s.spec.body), 'the list region carries the declared control');
});
test('every card of the bus the reader may see, newest first by createdAt, else enterAt, ties by id; no time last', () => {
  needSheet();
  const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', fixture()));
  assert.deepStrictEqual(ids(s.shown()), B1_ORDER);
  assert.strictEqual(count(s.shown()), '10 job cards');
  assert.ok(/<div id="jh-list"><section class="k-groupw"><div class="k-group">/.test(s.shown()), 'the rows sit in #jh-list, one group');
  assert.ok(s.shown().indexOf('k-section-t') < 0, 'the group has no head');
});
test('a row: what was wrong, "{opened} · {who}", signed off and its day, and one badge for where the card stands', () => {
  needSheet();
  const html = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', fixture())).shown();
  const want = {
    c1: { title: 'Horn weak', sub: '6 Dec · Salim Khan', badge: 'k-b-grey', badgeText: 'In the yard', chevron: true },
    c2: { title: 'Clutch plate slipping on the ghat section', sub: '5 Dec · Imran', badge: 'k-b-grey', badgeText: 'In the yard', chevron: true },
    c3: { title: 'Gearbox noise', sub: '4 Dec · Sharma Auto', badge: 'k-b-orange', badgeText: 'Away', chevron: true },
    c4: { title: 'Brake pads', sub: '2 Dec · Imran', badge: 'k-b-blue', badgeText: 'Waiting for sign-off', chevron: true },
    c5: { title: 'Oil change', sub: '29 Nov · Mukesh · signed off 1 Dec', badge: 'k-b-green', badgeText: 'Signed off', chevron: true },
    c6: { title: 'No fault written', sub: '28 Nov · Nobody yet', badge: 'k-b-grey', badgeText: 'In the yard', chevron: true },
    c7: { title: 'Fan belt', sub: '20 Nov 2025 · Mukesh · signed off 22 Nov 2025', badge: 'k-b-green', badgeText: 'Signed off', chevron: true },
    nt: { title: 'Mirror cracked', sub: 'Nobody yet', badge: 'k-b-grey', badgeText: 'In the yard', chevron: true }
  };
  Object.keys(want).forEach((id) => assert.deepStrictEqual(row(html, id), want[id], id));
  assert.ok(!/NaN|undefined|Invalid/.test(html));
});
test('a row tapped opens that job card', () => {
  needSheet();
  const ctx = ctxOf('owner', fixture());
  const s = openSheet('jobHistory', { busId: 'b1' }, ctx);
  s.tap('jhOpen', 'c4');
  assert.deepStrictEqual(ctx.opened, [{ name: 'job', args: { id: 'c4' } }]);
});
test('a mechanic sees only the cards they are on (NextJob.guard, the own-cards rule)', () => {
  needSheet();
  const html = openSheet('jobHistory', { busId: 'b1' }, ctxOf('mechanic', fixture(), 'u-m1')).shown();
  assert.deepStrictEqual(ids(html), ['c1', 'c3']);
  assert.strictEqual(count(html), '2 job cards');
});

/* ------------------------------------------------------------------ 3. the search */

test('the search: the Yard\'s haystack and the card number, every word typed, and the count says m of n', () => {
  needSheet();
  const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', fixture()));
  const cases = [['salim', ['c1', 'c3'], '2 of 10 match'], ['KOTA', ['c3'], '1 of 10 match'], ['ghat clutch', ['c2'], '1 of 10 match'],
    ['c7', ['c7'], '1 of 10 match'], ['gearbox', ['c3'], '1 of 10 match'], ['pa 8117', B1_ORDER, '10 of 10 match'], ['   ', B1_ORDER, '10 job cards']];
  cases.forEach((c) => {
    s.type(c[0]);
    assert.deepStrictEqual(ids(s.shown()), c[1], '"' + c[0] + '"');
    assert.strictEqual(count(s.shown()), c[2], '"' + c[0] + '"');
  });
  s.type('clutch horn');
  assert.deepStrictEqual(ids(s.shown()), [], 'every word must be found in one card');
  assert.strictEqual(count(s.shown()), '0 of 10 match');
  assert.ok(s.shown().indexOf('<p class="k-foot">Nothing matches clutch horn</p>') >= 0, s.shown());
  assert.ok(s.shown().indexOf('id="jh-list"') < 0, 'nothing matches stands in place of the list');
  s.type('');
});
test('the search: a Hindi letter with its dot is one letter, typed as one sign or as two', () => {
  needSheet();
  const cache = fixture();
  cache.jobcards = [card('h1', 'b1', { problem: 'गा\u0921\u093C\u0940 बंद' }), card('h2', 'b1', { problem: 'गा\u095C\u0940 गरम' })];
  const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', cache));
  ['गा\u095C\u0940', 'गा\u0921\u093C\u0940'].forEach((q) => { s.type(q); assert.deepStrictEqual(ids(s.shown()).sort(), ['h1', 'h2'], q); });
  s.type('');
});
test('the search uses the Yard\'s own haystack (yard.js exports it), so the two searches cannot drift', () => {
  needSheet();
  assert.strictEqual(typeof NextYard.haystack, 'function', 'yard.js does not export haystack');
  const real = NextYard.haystack;
  NextYard.haystack = () => 'zzz';
  try {
    const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', fixture()));
    s.type('zzz');
    assert.strictEqual(ids(s.shown()).length, 10, 'what the Yard calls a card\'s text is what this search reads');
  } finally { NextYard.haystack = real; }
});
test('typing in the search is not typing in a form: its input stops at the box, so no "Discard this?"', () => {
  needSheet();
  const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', fixture()));
  assert.strictEqual(s.type('brake'), s.input.on.length, 'each input listener on the search box stops the event');
  assert.ok(s.input.on.length >= 1, 'the search box has its own listener');
});
test('the search is kept per bus for the session: the sheet opened again, or drawn again on the desk, shows it', () => {
  needSheet();
  const cache = fixture();
  const a = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', cache));
  a.type('imran');
  const b = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', cache));
  assert.strictEqual(b.input.value, 'imran', 'the box holds the search');
  assert.deepStrictEqual(ids(b.shown()), ['c2', 'c4']);
  assert.strictEqual(count(b.shown()), '2 of 10 match');
  const other = openSheet('jobHistory', { busId: 'b2' }, ctxOf('owner', cache));
  assert.strictEqual(other.input.value, '', 'another bus has its own');
  b.type('');
});

/* ------------------------------------------------------------------ 4. the states */

test('200 rows, then "Show {n} more", 200 more a tap; the count gives the full number', () => {
  needSheet();
  const s = openSheet('jobHistory', { busId: 'b3' }, ctxOf('owner', fixture()));
  const more = (html) => { const m = /<button type="button" class="k-btn k-btn-plain n4-more" data-act="jhMore">([^<]*)<\/button>/.exec(html); return m ? m[1] : null; };
  assert.strictEqual(count(s.shown()), '450 job cards');
  assert.strictEqual(ids(s.shown()).length, 200);
  assert.strictEqual(more(s.shown()), 'Show 200 more');
  s.tap('jhMore');
  assert.strictEqual(ids(s.shown()).length, 400);
  assert.strictEqual(more(s.shown()), 'Show 50 more');
  s.tap('jhMore');
  assert.strictEqual(ids(s.shown()).length, 450);
  assert.strictEqual(more(s.shown()), null);
});
test('loading: five skeleton rows while job cards, users and buses load, then the list', async () => {
  needSheet();
  const cache = { buses, users: undefined, jobcards: undefined };
  const ctx = ctxOf('owner', cache);
  let done;
  ctx.load = (names) => { ctx.loads.push(names); return new Promise((r) => { done = r; }); };
  const s = openSheet('jobHistory', { busId: 'b1' }, ctx);
  assert.strictEqual((s.shown().match(/k-sk-row/g) || []).length, 5, 'Kit.skeleton(5): ' + s.shown());
  assert.deepStrictEqual(ctx.loads.map((l) => l.slice().sort()), [['buses', 'jobcards', 'users']]);
  cache.users = users; cache.jobcards = cards();
  done();
  await tick(); await tick();
  assert.deepStrictEqual(ids(s.shown()), B1_ORDER);
});
test('could not load: "Could not load the job cards", "Tap to try again", and a tap loads again', async () => {
  needSheet();
  const cache = { buses };
  const ctx = ctxOf('owner', cache);
  let fail = true;
  ctx.load = (names) => { ctx.loads.push(names); if (fail) return Promise.reject(new Error('offline')); cache.users = users; cache.jobcards = cards(); return Promise.resolve(); };
  const s = openSheet('jobHistory', { busId: 'b1' }, ctx);
  await tick(); await tick();
  assert.ok(/data-act="jhRetry"[\s\S]*Could not load the job cards[\s\S]*Tap to try again/.test(s.shown()), s.shown());
  fail = false;
  s.tap('jhRetry');
  await tick(); await tick();
  assert.strictEqual(ctx.loads.length, 2);
  assert.deepStrictEqual(ids(s.shown()), B1_ORDER);
});
test('no jobs, one card, and the foot that says when the phone last heard from the server', () => {
  needSheet();
  const cache = fixture();
  const none = openSheet('jobHistory', { busId: 'b4' }, ctxOf('owner', cache)).shown();
  assert.ok(/<div class="k-empty">[\s\S]*<h2 class="k-empty-t">No jobs yet<\/h2>/.test(none), none);
  assert.strictEqual(count(none), null, 'no count over an empty list');
  const one = openSheet('jobHistory', { busId: 'b5' }, ctxOf('owner', cache)).shown();
  assert.strictEqual(count(one), '1 job card');
  const real = NextToday.util.lastSyncAt;
  NextToday.util.lastSyncAt = () => NOW - 5 * MIN;
  try {
    const f = openSheet('jobHistory', { busId: 'b5' }, ctxOf('owner', cache)).shown();
    assert.ok(f.indexOf('<p class="k-foot">Updated 5 min ago</p>') >= 0, f);
    /* a new phone, its cards here and the last of the first sync still coming: no line, and it is drawn when that ends */
    NextToday.util.lastSyncAt = () => null;
    let ended = null;
    const s = openSheet('jobHistory', { busId: 'b5' }, Object.assign(ctxOf('owner', cache), { arriving: (fn, store) => { if (store !== 'gpsevents') return ''; ended = fn; return 'Loading'; } }));
    assert.deepStrictEqual([ids(s.shown()), count(s.shown()), s.shown().indexOf('k-foot')], [['one'], '1 job card', -1], s.shown());
    NextToday.util.lastSyncAt = () => NOW;
    ended();
    assert.ok(/<p class="k-foot">Updated [^<]+<\/p>$/.test(s.shown()), s.shown());
  } finally { NextToday.util.lastSyncAt = real; }
});
test('while the first copy is arriving: not "No jobs yet", no count, not "Nothing matches"; the cards that have come are drawn', () => {
  needSheet();
  const cache = fixture();
  const sheet = (busId, typed) => (over) => {
    const s = openSheet('jobHistory', { busId }, Object.assign(ctxOf('owner', cache), over));
    if (typed !== undefined) s.type(typed);
    return s.shown();
  };
  first.bothWays(sheet('b4'), { whole: () => [W.t('n4FlNoHistory')], silent: true });
  first.bothWays(sheet('b5'), { whole: () => [W.t('jhCountOne')], drawn: () => ['Wiper'] });
  first.bothWays(sheet('b1'), { whole: () => [W.t('jhCount', [10])], drawn: () => ['Horn weak', 'Mirror cracked'] });
  first.bothWays(sheet('b5', 'horn'), { whole: () => [W.t('jhCountOf', [0, 1]), W.t('shNothing', ['horn'])] });
  sheet('b5', '')({});                                    /* the search is kept for the session: put it back */
  /* what draws it again when the copy is here is the sheet's own: the search box is not touched */
  let coming = true, again = null;
  const ctx = Object.assign(ctxOf('owner', Object.assign(fixture(), { jobcards: [] })), { arriving: (redraw) => { if (!coming) return ''; again = redraw; return 'Loading'; } });
  const s = openSheet('jobHistory', { busId: 'b5' }, ctx);
  s.type('wip');
  assert.ok(/aria-busy="true"/.test(s.shown()) && typeof again === 'function', s.shown());
  coming = false; global.S.cache.jobcards = cards();
  again();
  assert.deepStrictEqual(ids(s.shown()), ['one']);
  s.type('');
});
test('without viewJobs the sheet is the lock sheet, whatever path reached it', () => {
  needSheet();
  const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('crewmanager', fixture()));
  assert.ok(/You cannot open this/.test(s.spec.body) && /Ask the owner if you need it\./.test(s.spec.body), s.spec.body);
  assert.ok(!/jh-q|Horn weak|data-act="jhOpen"/.test(s.shown()), 'nothing of the cards is drawn');
});

/* ------------------------------------------------------------------ 5. every bus */

const allCards = (cache, uid, role) => openSheet('jobHistory', {}, ctxOf(role || 'owner', cache, uid));
/* the order C12 asks for, worked out here from the fixture alone: newest createdAt (else enterAt) first, ties by id, no time last */
function orderOf(list) {
  const at = (c) => (typeof c.createdAt === 'number' ? c.createdAt : typeof c.enterAt === 'number' ? c.enterAt : -Infinity);
  return list.filter((c) => !c._deleted).sort((a, b) => (at(b) - at(a)) || (a.id < b.id ? -1 : 1)).map((c) => c.id);
}
test('C12: every job card lists the cards of every bus, newest first by when each was opened, whenever it was last touched; each row says its bus', () => {
  needSheet();
  const cache = fixture();
  /* the oldest cards were touched last: an order by updatedAt would put them on top */
  cache.jobcards = cache.jobcards.filter((c) => c.busId !== 'b3').map((c, i) => Object.assign(c, { updatedAt: NOW + i }));
  const s = allCards(cache), html = s.shown();
  assert.strictEqual(s.spec.title, 'Every job card');
  assert.ok(/placeholder="Bus, fault or mechanic"/.test(s.spec.body) || s.spec.body.indexOf('placeholder="' + Kit.esc(W.t('flYSearch')) + '"') > 0, s.spec.body.slice(0, 300));
  assert.deepStrictEqual(ids(html), orderOf(cache.jobcards));
  assert.strictEqual(count(html), '16 job cards');
  assert.strictEqual(row(html, 'c5').sub, 'RJ14 PA 8117 · 29 Nov · Mukesh · signed off 1 Dec');
  assert.strictEqual(row(html, 'x1').sub, 'RJ14 PB 1386 · 6 Dec · Nobody yet');
});
test('every bus: a search finds a card by its bus, 200 rows then more, the search is apart from any bus\'s, and Hindi has its title', () => {
  needSheet();
  const cache = fixture(), s = allCards(cache);
  assert.strictEqual(count(s.shown()), '466 job cards');
  assert.strictEqual(ids(s.shown()).length, 200);
  s.tap('jhMore');
  assert.strictEqual(ids(s.shown()).length, 400);
  s.type('pb1386');
  assert.deepStrictEqual(ids(s.shown()), ['x1', 'x2', 'x3', 'x4', 'x5']);
  assert.strictEqual(count(s.shown()), '5 of 466 match');
  assert.strictEqual(openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', cache)).input.value, '', 'one bus does not get every bus\'s search');
  assert.strictEqual(allCards(cache).input.value, 'pb1386', 'opened again, it is still there');
  s.type('');
  ['', null, undefined].forEach((v) => assert.strictEqual(openSheet('jobHistory', { busId: v }, ctxOf('owner', cache)).spec.title, 'Every job card', String(v)));
  W.setLang('hi');
  try { assert.strictEqual(allCards(cache).spec.title, 'सारे जॉब कार्ड'); } finally { W.setLang('en'); }
});
test('every bus: a mechanic sees only their own, a login without job cards gets the lock sheet and no row in the Yard', () => {
  needSheet();
  const cache = fixture();
  assert.deepStrictEqual(ids(allCards(cache, 'u-m1', 'mechanic').shown()), ['c1', 'c3']);
  assert.ok(/You cannot open this/.test(allCards(cache, 'u-c', 'crewmanager').spec.body));
});
test('the Yard\'s row: "Every job card" with how many the sheet will list, opening it with no bus; no number while the first copy arrives', () => {
  needSheet();
  const slot = reg.slots.filter((x) => x.host === 'yardDone')[0];
  assert.ok(slot, 'nothing registered for yardDone');
  const d = slot.def, cache = fixture(), ctx = ctxOf('owner', cache);
  assert.deepStrictEqual([d.cap, d.sheet, d.icon, d.order, d.control, d.args(ctx)], ['viewJobs', 'jobHistory', 'list', 10, 'yard-everyjob', {}]);
  assert.strictEqual(d.title(ctx), 'Every job card');
  assert.strictEqual(d.right(ctx), '466');
  cache.jobcards = Array.from({ length: 1234 }, (_, i) => card('k' + i, 'b1', { createdAt: NOW - i }));
  assert.strictEqual(d.right(ctxOf('owner', cache)), '1,234');
  assert.strictEqual(d.right(ctxOf('mechanic', fixture(), 'u-m1')), '2', 'a mechanic\'s own');
  assert.ok(!d.right(Object.assign(ctxOf('owner', cache), { arriving: () => 'Loading' })), 'no number of a copy that has not all come');
});
test('odd records: a day that is no date, a bus that is gone, a fault that is no text, a crew that is no list: drawn, and nothing drawn wrong', () => {
  needSheet();
  const cache = fixture();
  cache.jobcards = [
    card('o1', 'gone-bus', { problem: { en: 'x' }, createdAt: 'last week', assignees: 'nobody' }),
    card('o2', undefined, { problem: 42, createdAt: NaN, enterAt: null, externalVendor: { name: 'x' } }),
    card('o3', 'b1', { createdAt: 9e99, status: 'verified', verifiedAt: 'soon', assignees: [null, { userId: 'left' }] }),
    card('o4', 'b1', { createdAt: NOW - DAY, assignedTo: { id: 'u-m1' } }), null];
  const s = allCards(cache);
  assert.deepStrictEqual(ids(s.shown()).sort(), ['o1', 'o2', 'o3', 'o4']);
  s.type('42');
  s.type('');
  assert.ok(!/NaN|undefined|Invalid|\[object|>null/.test(s.shown()), s.shown());
});
test('three thousand cards: put in order once per open, and each card\'s text made once however many letters are typed', () => {
  needSheet();
  const cache = fixture();
  cache.jobcards = Array.from({ length: 3000 }, (_, i) => card('k' + i, 'b' + (1 + i % 5), { createdAt: NOW - i, assignees: crew('u-m1') }));
  const realHay = NextYard.haystack, realGuard = NextJob.guard; let hay = 0, guard = 0;
  NextYard.haystack = function () { hay++; return realHay.apply(this, arguments); };
  NextJob.guard = function () { guard++; return realGuard.apply(this, arguments); };
  try {
    const s = allCards(cache);
    'salim'.split('').forEach((_, i) => s.type('salim'.slice(0, i + 1)));
    assert.strictEqual(hay, 3000);
    assert.strictEqual(guard, 3000);
    s.type('');
  } finally { NextYard.haystack = realHay; NextJob.guard = realGuard; }
});

/* ------------------------------------------------------------------ 6. words and wiring */

test('in Hindi: the title, the count, the badges and the signed-off day are Hindi', () => {
  needSheet();
  W.setLang('hi');
  try {
    const s = openSheet('jobHistory', { busId: 'b1' }, ctxOf('owner', fixture()));
    assert.strictEqual(s.spec.title, 'RJ14 PA 8117 के जॉब कार्ड');
    assert.strictEqual(count(s.shown()), '10 जॉब कार्ड');
    const html = s.shown();
    assert.deepStrictEqual(['c1', 'c3', 'c4', 'c5'].map((id) => row(html, id).badgeText), ['यार्ड में', 'बाहर', 'जाँच बाकी', 'जाँचा गया']);
    assert.strictEqual(row(html, 'c5').sub, '29 नव॰ · Mukesh · 1 दिस॰ को जाँचा गया');
    s.type('salim');
    assert.strictEqual(count(s.shown()), '10 में से 2 मिले');
    s.type('');
  } finally { W.setLang('en'); }
});
test('every word jobhistory.js registers has English and Hindi, under its own prefix', () => {
  needSheet();
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'jobhistory.js'), 'utf8');
  const mine = Object.keys(REGISTERED).filter((k) => /^jh/.test(k));
  assert.ok(mine.length >= 8, 'jh words: ' + mine.join(', '));
  mine.forEach((k) => assert.ok(REGISTERED[k].en && REGISTERED[k].hi, k));
  assert.ok(!/[\u2600-\u27BF\u{1F000}-\u{1FFFF}\uFE0F]/u.test(src), 'an emoji in jobhistory.js');
});
test('index.html loads the sheet after the screens it draws through and before the desk; sw.js keeps it', () => {
  const html = fs.readFileSync(path.join(NEXT, 'index.html'), 'utf8'), sw = fs.readFileSync(path.join(NEXT, 'sw.js'), 'utf8');
  const at = (s) => html.indexOf('<script src="' + s + '"></script>');
  assert.ok(at('sheets/jobhistory.js') > 0, 'index.html does not load sheets/jobhistory.js');
  ['screens/fleet.js', 'screens/yard.js', 'screens/jobcard.js', 'sheets/adoption.js'].forEach((f) => assert.ok(at(f) < at('sheets/jobhistory.js'), f + ' loads after it'));
  assert.ok(at('sheets/jobhistory.js') < at('desk.js'));
  assert.ok(/'sheets\/jobhistory\.js',/.test(sw), 'sw.js does not keep sheets/jobhistory.js offline');
});

runAll();
