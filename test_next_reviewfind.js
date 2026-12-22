/* Tests for next/sheets/reviewfind.js: the search over Reviews (next/screens/fleet.js draws it) and every review of one
 * person (the sheet `personReviews`, and the person sheet's "See all").
 * Run: node test_next_reviewfind.js   (needs no browser; exits non-zero on any failure)
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 9. What this file holds:
 *   1. C13: every word typed is found in one review, in its bus, crew, words or day; the day in both languages
 *   2. Reviews: the box only once there are reviews, the chips count the matches, 30 cards then 30 more, nothing matches
 *   3. one person's reviews: the same card with no buttons on it, newest first, the count, the states; the lock sheet
 *   4. the person sheet: three, then "See all {n}", with the n of the sheet it opens
 * The typing itself, and that the box keeps the cursor, are test_next_lookups_browser.js. */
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
/* the sh words and ctChoose are app.js's and counter.js's; neither is loaded here, so they are registered as those do */
realRegister.call(global.W, {
  shMore: { en: 'Show {0} more', hi: '{0} और दिखाएँ' },
  shUpdated: { en: 'Updated {0}', hi: '{0} अपडेट हुआ' },
  shNothing: { en: 'Nothing matches {0}', hi: '{0} से कुछ नहीं मिला' },
  shCouldNot: { en: 'Could not load {0}', hi: '{0} लोड नहीं हुआ' },
  shNoOpen: { en: 'You cannot open this', hi: 'आप इसे नहीं खोल सकते' },
  shAsk: { en: 'Ask the owner if you need it.', hi: 'ज़रूरत हो तो मालिक से पूछें।' },
  ctChoose: { en: 'Choose', hi: 'चुनिए' }
});
const DAY = 86400000, MIN = 60000, HOUR = 3600000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();   // 7 December 2026, noon, the device's own day

global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(V2, 'fmt.js'));
global.Night = require(path.join(V2, 'night.js'));
global.Odo = require(path.join(V2, 'odo.js'));
global.Cost = require(path.join(V2, 'cost.js'));
global.Outside = require(path.join(V2, 'outside.js'));
global.Seats = require(path.join(V2, 'seats.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.Duty = require(path.join(ROOT, 'duty.js'));
global.S = { user: null, cache: {} };
const reg = { screens: {}, sheets: {}, controls: {}, slots: [] };
global.App = {
  screen(id, def) { reg.screens[id] = def; },
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; },
  slot(host, def) { reg.slots.push({ host, def }); }
};
['today', 'inbox', 'money', 'fleet', 'yard', 'jobcard', 'tonight'].forEach((f) => {
  global[{ today: 'NextToday', inbox: 'NextInbox', money: 'NextMoney', fleet: 'NextFleet', yard: 'NextYard', jobcard: 'NextJob', tonight: 'NextTonight' }[f]] = require(path.join(NEXT, 'screens', f + '.js'));
});
const first = require('./next_first_copy.js');
const can = (role) => (cap) => Caps.can(role, cap);
function ctxOf(role, cache, over) {
  global.S.user = { id: 'u-' + role, name: 'Vajid', role };
  global.S.cache = cache;
  const c = { user: global.S.user, role, can: can(role), now: () => NOW, rows: (n) => cache[n] || [], redraw() {}, desk: false, opened: [], loads: [],
    load(names) { c.loads.push(names); return Promise.resolve(); }, open(name, args) { c.opened.push({ name, args }); } };
  return Object.assign(c, over);
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const text = first.words;
const inHindi = (fn) => { W.setLang('hi'); try { return fn(); } finally { W.setLang('en'); } };
const BAD = /NaN|undefined|Invalid|\[object|>null</;
const RF = require(path.join(NEXT, 'sheets', 'reviewfind.js'));
global.NextReviewFind = RF;
const FL = global.NextFleet;

/* ------------------------------------------------------------------ fixture */

const drivers = [{ id: 'c1', name: 'Ramesh Kumar' }, { id: 'c2', name: 'सुरेश' }, { id: 'c3', name: 'Imran', crewRole: 'conductor' }, { id: 'c4', name: 'Nobody Yet' }];
const on = (...ids) => ids.map((id) => ({ crewId: id, role: 'driver', vias: [] }));
const rv = (id, stars, date, regNo, comment, crew) => ({ id, stars, date, regNo, busId: 'b-' + regNo, comment, crew: crew || [], tags: [] });
const REVIEWS = [
  rv('r1', 5, '2026-12-03', 'XX00 AB 0100', 'Very clean bus, polite driver', on('c1')),
  rv('r2', 1, '2026-12-08', 'XX00 AB 0200', 'Late by two hours', on('c1', 'c3')),
  rv('r3', 2, '2026-11-20', 'XX00 AB 0100', 'AC not working', []),
  rv('r4', 4, '2026-10-08', '', 'बस साफ़ थी', on('c2')),
  rv('r5', 5, '2026-09-01', 'XX00 AB 0200', '', on('c1')),
  rv('r6', 3, '2026-08-15', 'XX00 AB 0300', 'Driver spoke on the phone', on('c1'))
];
const byId = (id) => REVIEWS.filter((r) => r.id === id)[0];
const answer = (reviews) => ({ reviews, crew: { c1: { n90: 12, counted: 12, avg: 4.5, score: 80, ids: ['r1'] }, c2: { counted: 1, score: null, avg: null, ids: [] } } });
function server(reviews, state) {
  const st = { state: state || (reviews ? 'ready' : 'idle'), body: reviews ? answer(reviews) : null, at: NOW, asked: 0 };
  global.CrewRv = { _st: st, state: () => st, ensure: () => st, get() { st.asked++; return Promise.resolve(st.body); },
    personOf: (b, id) => (b.crew[id] ? Object.assign({ reviews: [] }, b.crew[id]) : { n90: 0, counted: 0, avg: null, score: null, reviews: [] }) };
  return st;
}
const NAMES = { c1: 'Ramesh Kumar', c2: 'सुरेश', c3: 'Imran' };
const finds = (q) => REVIEWS.filter((r) => RF.match(r, q, NAMES)).map((r) => r.id);

/* ------------------------------------------------------------------ 1. what a search finds */

test('C13: every word is in the review, in its bus, its crew, its words or its day', () => {
  const cases = [['', ['r1', 'r2', 'r3', 'r4', 'r5', 'r6']], ['clean', ['r1']], ['RAMESH', ['r1', 'r2', 'r5', 'r6']], ['ramesh late', ['r2']], ['ramesh ac', []],
    ['ab 0100', ['r1', 'r3']], ['ab0100 ac', ['r3']], ['xx00ab0200', ['r2', 'r5']], ['imran', ['r2']], ['सुरेश', ['r4']], ['साफ़', ['r4']], ['nowhere', []], ['late clean', []]];
  cases.forEach((c) => assert.deepStrictEqual(finds(c[0]), c[1], '"' + c[0] + '"'));
});
test('C13: the day as the card shows it, in either language whatever the app is in, and with the month in full', () => {
  const day = () => [['8 dec', ['r2']], ['8 दिस॰', ['r2']], ['8 दिस', ['r2']], ['8 december', ['r2']], ['december', ['r1', 'r2']], ['8 oct', ['r4']], ['20 nov', ['r3']]].forEach((c) => assert.deepStrictEqual(finds(c[0]), c[1], '"' + c[0] + '"'));
  day(); inHindi(day);
  assert.ok(RF.textOf(byId('r2'), NAMES).split('\n').indexOf(Kit.day(FL.reviewDay(byId('r2')).ms).toLowerCase()) >= 0, 'the day it finds is the day it draws');
});
test('a number beside a month is that day alone: not the 8 of a bus, nor the 18th or the 28th; four digits after it are its year, or the bus', () => {
  const R = [['a', '2026-12-08', '8063', 'Fine'], ['b', '2026-12-18', '8063', ''], ['c', '2026-12-21', '8063', 'Late on 8 Dec too'], ['d', '2026-12-28', '8063', 'Bad since 18 dec'],
    ['e', '2026-08-08', '8063', ''], ['f', '2025-12-08', '2026', '']].map((r) => rv(r[0], 3, r[1], 'XX00 PB ' + r[2], r[3], on('c1')));
  const f = (q) => R.filter((r) => RF.match(r, q, NAMES)).map((r) => r.id).join('');
  const all = () => [['8063 8 dec', 'ac'], ['8 dec 8063', 'ac'], ['8 dec', 'acf'], ['Dec 8', 'acf'], ['8dec', 'acf'], ['08 Dec.', 'acf'], ['8 decem', 'af'], ['8 दिस', 'af'], ['\u096E दिस॰', 'af'],
    ['8 dec 2026', 'acf'], ['21 dec 2026', 'c'], ['8 dec, 2025 ramesh', 'f'], ['dec 2025', 'f'], ['December 2026', 'abcdf'], ['2026', 'f'], ['8063', 'abcde'], ['8 aug', 'e'], ['18 dec', 'bd'], ['31 dec', ''], ['8', 'abcdef'],
    ['8 de', 'abcdf'], ['dec', 'abcdf']].forEach((c) => assert.strictEqual(f(c[0]), c[1], '"' + c[0] + '"'));
  all(); inHindi(all);
});
test('nothing is found across two parts of a review, nor in what a reader cannot see; a letter typed two ways is one letter', () => {
  assert.strictEqual(RF.match(rv('x', 5, '2026-12-03', 'AB1', 'red', on('c3')), 'redimran', NAMES), false);
  assert.strictEqual(RF.match(byId('r1'), 'r1', NAMES), false, 'its id is not on the card');
  assert.deepStrictEqual([RF.match(byId('r4'), 'सा\u095E', NAMES), RF.match(byId('r4'), 'साफ\u093C', NAMES)], [true, true]);
});
test('an odd review is searched and drawn like any other', () => {
  const odd = [{}, { id: 'a', stars: 'five', date: 'soon', comment: { a: 1 }, regNo: 12, crew: 'x' }, { crew: [null, {}, { crewId: 'gone' }], comment: 0 }];
  odd.forEach((r) => { RF.match(r, 'x', NAMES); RF.match(r, 'x', null); assert.ok(!BAD.test(FL.rvCard(r, NAMES, '', '')), FL.rvCard(r, NAMES, '', '')); });
  server(odd.concat([null, 5, 'x'], REVIEWS));
  assert.ok(!BAD.test(screen()));
  RF.match(null, 'x', NAMES);
});

/* ------------------------------------------------------------------ 2. Reviews */

const LIST = { innerHTML: null }, ACTS = {};      // what is under the box, and what a tap runs
function screen(q, which, over, cache) {
  const ctx = ctxOf('owner', cache || { drivers, buses: [] }, over);
  Object.assign(FL._state, { seg: 'reviews', rv: which || 'all', rvQ: q || '', rvShown: FL.RV_CAP });
  let html = null;
  const part = { set innerHTML(v) { if (html === null) html = v; }, get innerHTML() { return html; }, querySelector: () => null, addEventListener() {} };
  LIST.innerHTML = null;
  const el = { innerHTML: '', querySelector: (s) => (s === '[data-n4-body]' ? part : s === '#n4-rv-list' ? LIST : null), addEventListener() {} };
  const realOn = Kit.on; Kit.on = (root, act, fn) => { ACTS[act] = fn; };
  try { reg.screens.reviews.render(el, ctx); } finally { Kit.on = realOn; }
  return html;
}
const cards = (html) => html.split('class="n4-card n4-rv"').slice(1);
const chips = (html) => { const out = [], re = /data-act="n4Rv" data-args="(\w+)">[^<]*(?:<span class="k-chip-n">(\d+)<)?/g; let m; while ((m = re.exec(html))) out.push(m[1] + ':' + m[2]); return out.join(' '); };
test('Reviews: the box over the chips once there are reviews; before that there is nothing to search', () => {
  server(REVIEWS);
  const html = screen();
  assert.ok(/^<div data-control="fleet-reviews"><label class="k-search">[\s\S]*?id="n4-rvq"[\s\S]*?placeholder="Bus, name or words"[\s\S]*?<\/label><div id="n4-rv-list"><div class="n4-chiprow">/.test(html), html.slice(0, 500));
  assert.strictEqual(chips(html), 'all:6 low:2 untraced:1');
  assert.strictEqual(cards(html).length, 6);
  [['idle', 'k-sk'], ['offline', 'Needs a connection to read the reviews.'], ['failed', 'The reviews could not be read.']].forEach((c) => {
    server(null, c[0]);
    const h = screen('clean');
    assert.ok(h.indexOf(c[1]) > 0 && h.indexOf('n4-rvq') < 0, c[0]);
  });
});
test('Reviews: the chips count what the search found, and a chip and the search narrow together', () => {
  server(REVIEWS);
  assert.strictEqual(chips(screen('ab0100')), 'all:2 low:1 untraced:1');
  assert.strictEqual(cards(screen('ab0100', 'low')).length, 1);
  const none = screen('nowhere at all ');
  assert.strictEqual(chips(none), 'all:0 low:0 untraced:0');
  assert.ok(none.indexOf('<p class="k-foot">Nothing matches nowhere at all</p>') > 0 && !cards(none).length, none);
  const under = screen('polite', 'low');
  assert.ok(/No reviews under Low ratings\./.test(under) && !/Nothing matches/.test(under), 'found, only not under this chip');
});
test('Reviews: thirty cards, then thirty more', () => {
  server(Array.from({ length: 75 }, (_, i) => rv('m' + i, 5, '2026-12-01', 'XX00', 'text ' + i, on('c1'))));
  const html = screen();
  assert.strictEqual(cards(html).length, 30);
  assert.ok(/data-act="n4RvMore">Show 30 more</.test(html));
  ACTS.n4RvMore({});
  assert.strictEqual(cards(LIST.innerHTML).length, 60);
  assert.ok(/data-act="n4RvMore">Show 15 more</.test(LIST.innerHTML) && LIST.innerHTML.indexOf('n4-rvq') < 0, 'only what is under the box is drawn');
  ACTS.n4RvMore({});
  assert.deepStrictEqual([cards(LIST.innerHTML).length, /Show/.test(LIST.innerHTML)], [75, false]);
  ACTS.n4Rv({ args: 'low' });
  assert.ok(/No reviews under Low ratings/.test(LIST.innerHTML));
  ACTS.n4Rv({ args: 'all' });
  assert.strictEqual(cards(LIST.innerHTML).length, 30, 'a chip starts again at thirty');
});
test('Reviews: a name searched while the crew are still arriving is not called unknown', () => {
  server(REVIEWS);
  first.bothWays((over) => screen('nowhere', 'all', over), { whole: () => [W.t('shNothing', ['nowhere'])] });
  const html = screen('ramesh', 'all', { arriving: () => 'Loading' }, { drivers: [] });
  assert.ok(!/Nothing matches|k-chip-n/.test(html) && /Loading/.test(html) && /aria-busy/.test(html), html);
});

test('Reviews: the texts are made before the first letter, a few at a time, once per answer, and left when another answer is here', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => rv('m' + i, 5, '2026-12-01', 'XX00', 'text ' + i, on('c1')));
  const st = server(many(400)), cache = { drivers };
  screen('', 'all', {}, cache);
  const ix = FL.reviewIndex(st.body, drivers), made = (x) => x.all.filter((e) => e.hay !== null).length;
  assert.strictEqual(made(ix), 0, 'the screen first');
  await new Promise((r) => setTimeout(r, 330));
  assert.strictEqual(made(ix), 400);
  const old = answer(many(400));
  st.body = old; screen('', 'all', {}, cache);
  const was = FL.reviewIndex(old, drivers);
  st.body = answer(many(3)); screen('', 'all', {}, cache);
  await new Promise((r) => setTimeout(r, 250));
  assert.strictEqual(made(was), 0, 'the answer that is gone is not worked on');
});

/* ------------------------------------------------------------------ 3. the sheet of one person's reviews */

function open(args, ctx) {
  const spec = reg.sheets.personReviews(args, ctx), acts = {}, parts = { '#rf-top': { innerHTML: '' }, '#rf-out': { innerHTML: '' } };
  const box = { value: '', on: [], addEventListener(t, f) { this.on.push(f); } };
  const el = { querySelector: (s) => (s === '#rf-q' ? (/id="rf-q"/.test(parts['#rf-top'].innerHTML) ? box : null) : parts[s] || null) };
  const realOn = Kit.on; Kit.on = (root, act, fn) => { acts[act] = fn; };
  try { if (spec.onOpen) spec.onOpen({ el }); } finally { Kit.on = realOn; }
  return { spec, acts, box, top: () => parts['#rf-top'].innerHTML, out: () => parts['#rf-out'].innerHTML, type(v) { box.value = v; box.on.forEach((f) => f({})); } };
}
const days = (html) => cards(html).map((c) => /n4-rv-w">([^<]*)</.exec(c)[1]);
test('one person\'s reviews: the card of Reviews with no button on it, newest first, the count and the score line', () => {
  server(REVIEWS);
  assert.deepStrictEqual(reg.controls.personReviews, { crewReviews: { id: 'personreviews-list', where: 'sheet:personReviews' } });
  global.NextCrew = { reviewButtons: () => '<button data-act="x">Call</button>' };
  try {
    assert.ok(cards(screen())[0].indexOf('Call') > 0, 'the fixture: Reviews has buttons');
    const s = open({ id: 'c1' }, ctxOf('office', { drivers }));
    assert.deepStrictEqual([s.spec.name, s.spec.title, s.spec.detent, s.spec.actions], ['personReviews', 'Reviews of Ramesh Kumar', 'large', undefined]);
    assert.deepStrictEqual(days(s.out()), ['8 Dec', '3 Dec', '1 Sep', '15 Aug']);
    assert.ok(!/<button/.test(s.out()), s.out());
    assert.ok(/<p class="n4-count">4 reviews<\/p>/.test(s.out()));
    assert.ok(s.top().indexOf('<p class="k-foot">12 reviews counted · average 4.5</p>') === 0, s.top());
    assert.ok(/placeholder="Bus or words"/.test(s.top()));
    assert.ok(/Fewer than 10 reviews/.test(open({ id: 'c2' }, ctxOf('office', { drivers })).top()));
  } finally { delete global.NextCrew; }
});
test('one person\'s reviews: the search, one, none, thirty and thirty more', () => {
  server(REVIEWS);
  const s = open({ id: 'c1' }, ctxOf('office', { drivers })), top = s.top();
  s.type('phone');
  assert.ok(/<p class="n4-count">1 review<\/p>/.test(s.out()) && cards(s.out()).length === 1);
  s.type('nowhere');
  assert.ok(/<p class="n4-count">0 reviews<\/p><p class="k-foot">Nothing matches nowhere<\/p>$/.test(s.out()), s.out());
  assert.strictEqual(s.top(), top, 'the box is not drawn again');
  const none = open({ id: 'c4' }, ctxOf('office', { drivers }));
  assert.ok(/No reviews traced to this person yet/.test(none.out()) && none.top() === '');
  server(Array.from({ length: 65 }, (_, i) => rv('m' + i, 5, '2026-12-01', 'XX00', 'text ' + i, on('c1'))));
  const m = open({ id: 'c1' }, ctxOf('office', { drivers }));
  assert.deepStrictEqual([cards(m.out()).length, /Show (\d+) more/.exec(m.out())[1]], [30, '30']);
  m.acts.rfMore(); assert.deepStrictEqual([cards(m.out()).length, /Show (\d+) more/.exec(m.out())[1]], [60, '5']);
  m.acts.rfMore(); assert.deepStrictEqual([cards(m.out()).length, /Show/.test(m.out())], [65, false]);
});
test('one person\'s reviews with no answer held: asking, no connection, failed, and then the answer, box and all', async () => {
  let st = server(null, 'loading');
  const s = open({ id: 'c1' }, ctxOf('office', { drivers }));
  assert.ok(/k-sk/.test(s.out()) && /Asking the server/.test(s.out()) && s.top() === '' && st.asked === 1);
  st.state = 'ready'; st.body = answer(REVIEWS);
  await tick();
  assert.ok(cards(s.out()).length === 4 && /rf-q/.test(s.top()));
  for (const c of [['offline', 'Needs a connection to read the reviews.'], ['failed', 'The reviews could not be read.']]) {
    st = server(null, 'loading');
    const o = open({ id: 'c1' }, ctxOf('office', { drivers }));
    st.state = c[0];
    await tick();
    assert.ok(o.out().indexOf(c[1]) > 0, o.out());
  }
});
test('without crewReviews: the lock sheet, whatever path reached it; a person who is gone, or none named: no throw', () => {
  server(REVIEWS);
  const spec = reg.sheets.personReviews({ id: 'c1' }, ctxOf('mechanic', { drivers }));
  assert.ok(/You cannot open this/.test(spec.body) && !spec.onOpen && !/Ramesh/.test(spec.title + spec.body));
  [{ id: 'gone' }, {}, null, undefined].forEach((a) => { const s = open(a, ctxOf('office', { drivers })); assert.strictEqual(s.spec.title, 'Reviews'); assert.ok(!BAD.test(s.out())); });
  assert.strictEqual(inHindi(() => reg.sheets.personReviews({ id: 'c1' }, ctxOf('office', { drivers })).title), 'Ramesh Kumar के रिव्यू');
});

/* ------------------------------------------------------------------ 4. the person sheet */

test('the person sheet: the three newest, and "See all {n}" to the sheet that lists that many', () => {
  server(REVIEWS);
  const person = (id, role) => reg.sheets.person({ id }, ctxOf(role || 'owner', { drivers, buses: [], incidents: [], attendance: [], crewnotes: [] })).body;
  const h = person('c1');
  const m = /data-act="slot" data-args="([^"]*)" data-json="1" data-control="person-reviews-all">[\s\S]*?k-row-title">([^<]*)</.exec(h);
  assert.ok(m, h);
  assert.deepStrictEqual(JSON.parse(m[1].replace(/&quot;/g, '"')), { sheet: 'personReviews', args: { id: 'c1' } });
  assert.strictEqual(m[2], 'See all 4');
  assert.strictEqual((h.split('data-control="person-reviews"')[1].split('data-control="person-notes"')[0].match(/n4-stars/g) || []).length, 3);
  assert.ok(person('c2').indexOf('person-reviews-all') < 0, 'one review: nothing more to see');
  server(REVIEWS.filter((r) => r.id !== 'r6'));
  assert.ok(person('c1').indexOf('person-reviews-all') < 0, 'exactly three: nothing more to see');
});

/* ------------------------------------------------------------------ words and wiring */

test('every word reviewfind.js registers has English and Hindi, under its own prefix; nothing newer than the floor is drawn', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'reviewfind.js'), 'utf8');
  const mine = Object.keys(REGISTERED).filter((k) => /^rf[A-Z]/.test(k));
  assert.strictEqual(mine.length, 5, mine.join(', '));
  mine.forEach((k) => assert.ok(REGISTERED[k].en && REGISTERED[k].hi && /[\u0900-\u097F]/.test(REGISTERED[k].hi), k));
  assert.ok(!/[\u2600-\u27BF\u{1F000}-\u{1FFFF}\uFE0F]/u.test(src), 'an emoji in reviewfind.js');
});
test('index.html loads it after what it draws through and before the desk; sw.js keeps it', () => {
  const html = fs.readFileSync(path.join(NEXT, 'index.html'), 'utf8'), sw = fs.readFileSync(path.join(NEXT, 'sw.js'), 'utf8');
  const at = (s) => html.indexOf('<script src="' + s + '"></script>');
  ['screens/fleet.js', 'screens/today.js'].forEach((f) => assert.ok(at(f) > 0 && at(f) < at('sheets/reviewfind.js'), f + ' loads after it'));
  assert.ok(at('sheets/reviewfind.js') < at('desk.js'));
  assert.ok(sw.indexOf("'sheets/reviewfind.js'") > 0, 'sw.js does not keep it offline');
});

runAll();
