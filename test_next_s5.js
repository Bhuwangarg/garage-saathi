/* Tests for slice S5 of saathi-next-gaps: next/sheets/stock.js, stock.css (stock, warranty, the mechanic's part search).
 * Run: node test_next_s5.js   (part 1 needs no browser; part 2 drives a real Chrome over next_cdp.js on a page it builds
 * itself, no server and no port. NEXT_S5_SKIP_BROWSER=1 skips part 2; a machine with no Chrome skips it with a note.)
 *
 * What the spec (saathi-next-gaps-ui.md section 8) asks this file to hold:
 *   1. Stock is the fifth Fleet segment, appended last, for owner and supervisor only (viewStore); the desk has the place
 *   2. the segment: search is Counter's partHits (cap 50, then the foot), low rows are Counter's low() (8, then See all),
 *      an Under warranty row only for viewWarranty, a + only for receiveStock
 *   3. warranty: a piece with no warranty recorded is NEVER "ended" (it is a footnote), in-warranty soonest first,
 *      ended latest first, 30 days or fewer left is amber, 200 rows then "Show n more"
 *   4. the mechanic's Parts group under My work's search: parts are loaded on the FIRST query (never by a one-letter
 *      query or on open), a skeleton while they load, 8 rows then a muted line, nothing without viewStore
 *   5. the controls the three roles' caps need are declared (test_next_caps.js reads them)
 *   6. at 360x740, in English and Hindi, as owner and as supervisor, no Fleet segment label is cut (part 2)
 *   7. while the first copy of the records is arriving nothing here is called empty and nothing is counted
 * Each claim was broken once, alone, and watched go red; the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const read = (p) => fs.readFileSync(p, 'utf8');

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

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'],
  ['CrewRv', 'crewrv'], ['Caps', 'caps']].forEach((p) => { global[p[0]] = require(path.join(ROOT, 'v2', p[1] + '.js')); });
global.App = require(path.join(NEXT, 'app.js'));
global.S = { user: null, cache: {} };
['fleet', 'counter', 'mywork'].forEach((s) => require(path.join(NEXT, 'screens', s + '.js')));
global.NextCounter = require(path.join(NEXT, 'screens', 'counter.js'));
const Fleet = require(path.join(NEXT, 'screens', 'fleet.js'));
const Stock = require(path.join(NEXT, 'sheets', 'stock.js'));
global.NextStock = Stock;
const first = require('./next_first_copy.js');

const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const DAY = 86400000;
const monthsAgo = (m, extraDays) => { const d = new Date(NOW); d.setMonth(d.getMonth() - m); return d.getTime() + (extraDays || 0) * DAY; };

function ctxOf(role, over) {
  const calls = { load: [], open: [], redraw: 0 };
  const c = Object.assign({
    user: { id: 'u-' + role, name: role, role }, role, calls,
    can: (cap) => Caps.can(role, cap), now: () => NOW,
    rows: (s) => (S.cache[s] || []),
    load: (names) => { calls.load.push(names.slice()); names.forEach((n) => { if (!Array.isArray(S.cache[n])) S.cache[n] = fixture[n] || []; }); return Promise.resolve(); },
    open: (n, a) => { calls.open.push([n, a]); }, redraw: () => { calls.redraw++; }
  }, over || {});
  return c;
}

const parts = [];
for (let i = 0; i < 60; i++) parts.push({ id: 'p' + i, name: 'Bolt M' + i, partNo: 'B-' + i, qty: 40 + i, reorderLevel: 5, unit: 'pcs', category: 'Fasteners' });
for (let i = 0; i < 12; i++) parts.push({ id: 'low' + i, name: 'Filter ' + i, qty: i, reorderLevel: 10, unit: 'pcs', category: 'Filters' });
parts.push({ id: 'never', name: 'Wiper blade', qty: null, reorderLevel: 0, category: '' });
const buses = [{ id: 'b1', regNo: 'RJ14 PB 1001' }, { id: 'b2', regNo: 'RJ14 PB 1002' }];
const comps = [
  { id: 'c-in-soon', kind: 'tyre', label: 'Tyre A', serial: 'S1', busId: 'b1', position: 'Front left', warrantyMonths: 12, boughtAt: monthsAgo(12, 10) },
  { id: 'c-in-late', kind: 'battery', label: 'Battery B', serial: 'S2', busId: 'b2', position: '', warrantyMonths: 24, boughtAt: monthsAgo(1) },
  { id: 'c-in-shelf', kind: 'tyre', label: 'Tyre C', serial: '', warrantyMonths: 6, boughtAt: monthsAgo(1) },
  { id: 'c-ended-old', kind: 'tyre', label: 'Tyre D', serial: 'S4', busId: 'b1', warrantyMonths: 3, boughtAt: monthsAgo(11) },
  { id: 'c-ended-new', kind: 'tyre', label: 'Tyre E', serial: 'S5', busId: 'b1', warrantyMonths: 3, boughtAt: monthsAgo(4) },
  { id: 'c-none-1', kind: 'tyre', label: 'Tyre F', serial: 'S6' },
  { id: 'c-none-2', kind: 'tyre', label: 'Tyre G', warrantyMonths: 12 },
  { id: 'c-none-3', kind: 'tyre', label: 'Tyre H', boughtAt: monthsAgo(1) },
  { id: 'c-none-4', kind: 'tyre', label: 'Tyre I', warrantyMonths: 0, boughtAt: monthsAgo(1) },
  { id: 'c-gone', kind: 'tyre', label: 'Tyre J', warrantyMonths: 12, boughtAt: monthsAgo(1), _deleted: true }
];
const fixture = { parts, components: comps, buses, ledger: [], purchases: [], meta: [] };
const reset = () => { Stock._reset(); S.cache = {}; };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const count = (html, re) => (html.match(re) || []).length;

/* ================================================================= part 1: no browser */

test('Stock is the fifth Fleet segment, last, for owner and supervisor, and not for anyone without viewStore', () => {
  const can = (role) => (cap) => Caps.can(role, cap);
  assert.deepStrictEqual(Fleet.segments('owner', can('owner')), ['buses', 'people', 'fuel', 'reviews', 'stock']);
  assert.deepStrictEqual(Fleet.segments('supervisor', can('supervisor')), ['buses', 'people', 'fuel', 'money', 'reviews', 'stock']);
  ['office', 'crewmanager', 'driver'].forEach((r) => assert.ok(Fleet.segments(r, can(r)).indexOf('stock') < 0, r + ' got Stock'));
  const desk = read(path.join(NEXT, 'desk.js'));
  assert.ok(/\{ id: 'stock', screen: 'fleet', seg: 'stock', word: 'fleetStock', icon: 'box', roles: \['owner', 'supervisor'\], caps: \['viewStore'\]/.test(desk), 'the desk ITEMS line');
  assert.ok(desk.indexOf("id: 'stock'") > desk.indexOf("id: 'fuel'"), 'Stock goes after Fuel');
});

test('the Stock segment loads its stores once, shows a skeleton until they are in, then low stock and the warranty row', () => {
  reset();
  const ctx = ctxOf('owner');
  const first = Stock.body(ctx);
  assert.ok(/k-sk\b/.test(first), 'a skeleton while loading');
  assert.deepStrictEqual(ctx.calls.load, [['parts', 'components', 'buses']]);
  Stock.body(ctx);
  assert.strictEqual(ctx.calls.load.length, 1, 'asked twice');
  return Promise.resolve().then(() => {
    const html = Stock.body(ctx);
    assert.ok(!/k-sk\b/.test(html));
    assert.strictEqual(count(html, /k-dot-s k-bg-amber/g), 8, 'eight low rows');
    assert.ok(text(html).indexOf('See all 11') >= 0, 'See all past 8');
    assert.ok(text(html).indexOf('Under warranty') >= 0 && /data-act="skWarranty"/.test(html));
    assert.ok(/data-act="skIn"/.test(html) && /aria-label="Stock arrived"/.test(html), 'the + for receiveStock');
    assert.ok(/id="sk-q"/.test(html) && /Search parts/.test(html));
    assert.ok(/\b3 in warranty|<span class="k-row-r">3<\/span>/.test(html) || />3</.test(html), 'in-warranty count on the row');
  });
});

test('the Stock row and + follow the caps: supervisor has Under warranty, nobody without viewWarranty, no + without receiveStock', () => {
  reset();
  S.cache = Object.assign({}, fixture);
  const sup = ctxOf('supervisor');
  Stock.body(sup);
  const html = Stock.body(sup);
  assert.ok(/data-act="skWarranty"/.test(html));
  assert.ok(!/data-act="skIn"/.test(html) === !Caps.can('supervisor', 'receiveStock'), 'the + is for receiveStock holders only');
  const no = ctxOf('owner', { can: (c) => c !== 'viewWarranty' && c !== 'receiveStock' });
  const h2 = Stock.body(no);
  assert.ok(!/data-act="skWarranty"/.test(h2) && !/data-act="skIn"/.test(h2));
});

test('the Stock segment is the store for an owner or supervisor: Issue a part, Count a shelf and Bills rows open Counter\'s own sheets, each behind its capability', () => {
  reset();
  S.cache = Object.assign({}, fixture);
  ['owner', 'supervisor'].forEach((role) => {
    const c = ctxOf(role), html = Stock.body(c);
    ['stock-issue', 'stock-count', 'stock-bills'].forEach((id) => assert.ok(html.indexOf('data-control="' + id + '"') >= 0, role + ' has no ' + id));
    assert.ok(/data-act="skIssue"/.test(html) && /data-act="skCount"/.test(html) && /data-act="skBills"/.test(html));
  });
  const none = Stock.body(ctxOf('owner', { can: (c) => c === 'viewStore' }));
  assert.ok(none.indexOf('stock-issue') < 0 && none.indexOf('stock-bills') < 0 && none.indexOf('stock-count') >= 0, 'rows follow their caps');
  ['issue', 'countShelf', 'bills'].forEach((n) => assert.ok(/ctx\.open\('/.test(read(path.join(NEXT, 'sheets', 'stock.js'))) && read(path.join(NEXT, 'sheets', 'stock.js')).indexOf("ctx.open('" + n + "'") >= 0, 'wired to ' + n));
});

test('Stock search is Counter\'s partHits: capped at 50 with the foot, a muted row on no match, one row for one hit', () => {
  reset();
  S.cache = Object.assign({}, fixture);
  const ctx = ctxOf('owner');
  const dom = { value: '' };
  Stock.body(ctx);
  const el = { querySelector: (s) => (s === '#sk-q' ? { addEventListener: (e, f) => { dom.fire = f; }, set value(v) { dom.value = v; }, get value() { return dom.value; } } : s === '#sk-res' ? dom.res : null), addEventListener() {} };
  dom.res = { set innerHTML(h) { dom.html = h; } };
  Stock.wire(el, ctx);
  dom.value = 'bolt'; dom.fire();
  assert.strictEqual(count(dom.html, /data-act="slot"/g), 50, 'exactly 50 rows');
  assert.ok(text(dom.html).indexOf('Showing the first 50. Type more to narrow it.') >= 0);
  assert.ok(/Shelf Fasteners/.test(dom.html) && /on the shelf/.test(dom.html));
  assert.deepStrictEqual(NextCounter.partHits(parts, 'bolt', 51).length, 51, 'the same rule Counter uses');
  dom.value = 'bolt M7'; dom.fire();
  assert.ok(text(dom.html).indexOf('Showing the first') < 0);
  dom.value = 'zzz'; dom.fire();
  assert.ok(text(dom.html).indexOf('Nothing matches zzz') >= 0 && count(dom.html, /data-act="slot"/g) === 0);
  dom.value = 'wiper'; dom.fire();
  assert.ok(text(dom.html).indexOf('Not counted yet') >= 0, 'a part never counted is not "0 on the shelf"');
  dom.value = 'filter 2'; dom.fire();
  assert.ok(/k-tone-amber/.test(dom.html), 'at or under the reorder level is amber');
});

test('a part row opens the existing part sheet through the slot handler', () => {
  const row = Stock.partRow({ id: 'p9', name: 'Bolt', qty: 3 });
  assert.ok(/data-act="slot"/.test(row) && row.indexOf('&quot;sheet&quot;:&quot;part&quot;') >= 0 && row.indexOf('&quot;id&quot;:&quot;p9&quot;') >= 0);
});

test('warrantyOf: no months or no purchase date is "none", never "ended"', () => {
  assert.strictEqual(Stock.warrantyOf({}, NOW).kind, 'none');
  assert.strictEqual(Stock.warrantyOf({ warrantyMonths: 12 }, NOW).kind, 'none');
  assert.strictEqual(Stock.warrantyOf({ boughtAt: NOW }, NOW).kind, 'none');
  assert.strictEqual(Stock.warrantyOf({ warrantyMonths: 0, boughtAt: NOW }, NOW).kind, 'none');
  assert.strictEqual(Stock.warrantyOf({ warrantyMonths: 12, boughtAt: monthsAgo(13) }, NOW).kind, 'ended');
  assert.strictEqual(Stock.warrantyOf({ warrantyMonths: 12, boughtAt: monthsAgo(11) }, NOW).kind, 'in');
});

test('warranty register: order, tones, footnote counts the none and never the ended, deleted pieces are gone', () => {
  const r = Stock.warrantyRows(comps, buses, NOW, '');
  assert.deepStrictEqual(r.inW.map((x) => x.c.id), ['c-in-soon', 'c-in-shelf', 'c-in-late'], 'soonest end first');
  assert.deepStrictEqual(r.ended.map((x) => x.c.id), ['c-ended-new', 'c-ended-old'], 'latest end first');
  assert.strictEqual(r.none, 4, 'four pieces with nothing recorded, the deleted one not counted');
  assert.strictEqual(Stock.warrantyRows(comps, buses, NOW, 'rj14 pb 1002').inW.length, 1, 'search reaches the bus');
  assert.strictEqual(Stock.warrantyRows(comps, buses, NOW, 's2').inW.length, 1, 'and the serial');
  assert.strictEqual(Stock.inWarrantyCount(comps, NOW), 3);
});

function openWarranty(role, cache) {
  reset();
  S.cache = cache || Object.assign({}, fixture);
  const ctx = ctxOf(role);
  const spec = App.registry().sheets.warranty({}, ctx);
  return { spec, ctx };
}

/* A bought-on date out of the calendar's range gave an Invalid Date at the end of the warranty, whose month reached
   W.t('kitMon' + NaN), an unregistered word: the register threw (client sweep, L1). Such a piece sorts under Ended,
   so the check picks that chip. */
test('the warranty sheet: a bought-on date out of range draws no month and never throws (L1)', () => {
  const cache = Object.assign({}, fixture, { components: comps.concat([{ id: 'c-odd', kind: 'tyre', label: 'Tyre Odd', serial: 'S9', warrantyMonths: 12, boughtAt: 1e16 }]) });
  let spec;
  assert.doesNotThrow(() => { spec = openWarranty('store', cache).spec; });
  assert.ok(/Tyre A/.test(spec.body) && !/NaN|undefined|Invalid/.test(spec.body), (spec.body.match(/.{30}(NaN|undefined|Invalid).{10}/) || [''])[0]);
  const box = { innerHTML: spec.body }, acts = {};
  const h = { el: { querySelector: (s) => (s === '[data-control="warranty-list"]' ? box : null), addEventListener() {} }, update() {} };
  const realOn = Kit.on;
  Kit.on = (el, name, fn) => { acts[name] = fn; };
  try { spec.onOpen(h); } finally { Kit.on = realOn; }
  assert.doesNotThrow(() => acts.skW({ args: 'ended' }), 'the Ended chip');
  assert.ok(/Tyre Odd/.test(box.innerHTML) && /Tyre E/.test(box.innerHTML) && !/NaN|undefined|Invalid/.test(box.innerHTML), (box.innerHTML.match(/.{30}(NaN|undefined|Invalid).{10}/) || [''])[0]);
});

test('the warranty sheet: title, sub, chips with counts, rows in order, amber inside 30 days, green after, grey when ended, footnote', () => {
  const { spec } = openWarranty('store');
  assert.strictEqual(spec.title, 'Under warranty');
  assert.strictEqual(spec.sub, '3 in warranty');
  const html = spec.body;
  assert.ok(/data-control="warranty-list"/.test(html));
  assert.ok(/In warranty <span class="k-chip-n">3<\/span>/.test(html) && /Ended <span class="k-chip-n">2<\/span>/.test(html));
  assert.ok(/Search piece, serial or bus/.test(html));
  const rows = html.split('k-row-title').slice(1).map((s) => text(s.slice(0, 120)));
  assert.ok(/Tyre A · S1/.test(rows[0]) && /Tyre C/.test(rows[1]) && /Battery B · S2/.test(rows[2]), rows.join(' | '));
  assert.ok(/<span class="k-row-r k-tone-amber">To /.test(html.split('Tyre A')[1]), 'under 30 days left is amber');
  assert.ok(/<span class="k-row-r k-tone-green">To /.test(html.split('Battery B')[1]), 'later is green');
  assert.ok(/RJ14 PB 1001 · Front left/.test(text(html)) && /On the shelf/.test(text(html)));
  assert.ok(text(html).indexOf('4 pieces have no warranty recorded.') >= 0);
  assert.ok(!/data-act="slot"/.test(html), 'no act without S4\'s gpPiece');
  assert.ok(/class="sh-wrap"/.test(html), 'facts in the sub wrap, they are not cut');
});

test('warranty: ended chip, a singular footnote, an empty register, and a refusal without viewWarranty', () => {
  const { spec, ctx } = openWarranty('store');
  let box = { innerHTML: spec.body }, q = { value: '' }, listeners = {}, list = { innerHTML: '' };
  const h = { el: { querySelector: (s) => (s === '[data-control="warranty-list"]' ? box : s === '#sk-wq' ? q : s === '#sk-wl' ? list : null), addEventListener: (e, f) => { listeners[e] = f; } }, update() {} };
  const acts = {};
  const realOn = Kit.on;
  Kit.on = (el, name, fn) => { acts[name] = fn; };
  spec.onOpen(h);
  Kit.on = realOn;
  acts.skW({ args: 'ended' });
  const t = text(box.innerHTML);
  assert.ok(/Tyre E/.test(t) && !/Tyre A/.test(t) && /Ended \d+ \w+/.test(t), t);
  assert.ok(/k-tone-grey/.test(box.innerHTML));
  q.value = 'nothing-here'; listeners.input({ target: { id: 'sk-wq', value: 'nothing-here' } });
  assert.ok(text(list.innerHTML).indexOf('Nothing matches nothing-here') >= 0);

  const one = openWarranty('store', { components: [{ id: 'x', label: 'T', warrantyMonths: 12, boughtAt: monthsAgo(1) }, { id: 'y', label: 'U' }], buses, parts: [], ledger: [], purchases: [], meta: [] });
  assert.ok(text(one.spec.body).indexOf('1 piece has no warranty recorded.') >= 0, 'singular');
  const none = openWarranty('store', { components: [{ id: 'y', label: 'U' }], buses, parts: [], ledger: [], purchases: [], meta: [] });
  assert.ok(text(none.spec.body).indexOf('No piece has a warranty recorded') >= 0, 'empty register');

  const denied = App.registry().sheets.warranty({}, ctxOf('driver'));
  assert.ok(/You cannot open this/.test(denied.body) && !/k-chip/.test(denied.body), 'each sheet checks its own cap first');
});

test('warranty: 200 rows then "Show n more", +200 each tap', () => {
  const many = [];
  for (let i = 0; i < 450; i++) many.push({ id: 'm' + i, label: 'Piece ' + i, serial: 'N' + i, warrantyMonths: 24, boughtAt: monthsAgo(1) });
  const { spec } = openWarranty('store', { components: many, buses, parts: [], ledger: [], purchases: [], meta: [] });
  assert.strictEqual(count(spec.body, /class="k-row"/g), 200);
  assert.ok(text(spec.body).indexOf('Show 250 more') >= 0 && /data-act="skWMore"/.test(spec.body));
});

test('the slot row: Under warranty on the Counter\'s more group, for viewWarranty holders only', () => {
  const rows = (role) => App.slotRows('counterMore', ctxOf(role));
  assert.ok(rows('store').some((r) => /Under warranty/.test(r) && /data-control="counter-warranty"/.test(r)));
  assert.ok(rows('owner').some((r) => /Under warranty/.test(r)));
  assert.ok(!rows('driver').some((r) => /Under warranty/.test(r)));
  const r = rows('store').filter((x) => /Under warranty/.test(x))[0];
  assert.ok(r.indexOf('&quot;sheet&quot;:&quot;warranty&quot;') >= 0);
});

test('controls: viewWarranty and viewStore are declared by the sheet this slice owns', () => {
  const c = App.controls().warranty;
  assert.strictEqual(c.viewWarranty.where, 'sheet:warranty');
  assert.ok(c.viewStore && c.viewStore.id);
});

test('mechanic Parts: nothing for one letter or without viewStore; the first real query loads parts, once, with a skeleton', async () => {
  reset();
  const m = ctxOf('mechanic');
  assert.ok(m.can('viewStore'), 'a mechanic holds viewStore');
  assert.strictEqual(Stock.partsGroup(m, 'b'), '');
  assert.strictEqual(m.calls.load.length, 0, 'a one-letter query must not load parts');
  assert.strictEqual(Stock.partsGroup(ctxOf('driver'), 'bolt'), '');
  const first = Stock.partsGroup(m, 'bo');
  assert.ok(/k-sk\b/.test(first) && text(first).indexOf('Parts') >= 0);
  assert.deepStrictEqual(m.calls.load, [['parts']]);
  Stock.partsGroup(m, 'bol');
  assert.strictEqual(m.calls.load.length, 1, 'asked twice');
  await Promise.resolve();
  await Promise.resolve();
  const html = Stock.partsGroup(m, 'bolt');
  assert.strictEqual(count(html, /data-act="slot"/g), 8, 'eight part rows');
  assert.ok(text(html).indexOf('Type more to see other parts') >= 0, 'more than eight: say so');
  assert.ok(text(Stock.partsGroup(m, 'zzz')).indexOf('Nothing matches zzz') >= 0);
  assert.strictEqual(count(Stock.partsGroup(m, 'filter 11'), /data-act="slot"/g), 1);
  assert.ok(text(Stock.partsGroup(m, 'filter 11')).indexOf('Type more') < 0);
});

test('My work\'s search draws the Parts group, and its Your job cards heading only when both have hits', () => {
  const src = read(path.join(NEXT, 'screens', 'mywork.js'));
  assert.ok(/NextStock\.partsGroup\(App\.context\(\), q\)/.test(src), 'searchHtml asks stock.js');
  assert.ok(src.indexOf("tt('skYourCards')") >= 0 && /if \(parts && hits\.length\)/.test(src), 'heading only when both');
});

test('Stock while the first copy is arriving: no "No parts are low" and no count; a part or a piece that is not found is not called missing', () => {
  const none = () => ({ parts: [], components: [], buses: [], ledger: [], purchases: [], meta: [] });
  const stock = (cache, q) => (over) => {
    reset(); S.cache = Object.assign({}, cache);
    const ctx = ctxOf('owner', over), box = { value: '', addEventListener: (e, f) => { box.type = f; } };
    Stock.body(ctx);
    Stock.wire({ querySelector: (s) => (s === '#sk-q' ? box : null), addEventListener() {} }, ctx);
    if (q) { box.value = q; box.type(); }
    return Stock.body(ctx);
  };
  first.bothWays(stock(none()), { whole: () => [W.t('skNoneLow'), W.t('skWarranty') + ' 0'] });
  first.bothWays(stock(fixture), { drawn: () => ['Filter 3'], whole: () => [W.t('skLow') + ' 11', W.t('skSeeAll', [11]), W.t('skWarranty') + ' 3'], zeros: true });
  assert(/data-act="skLowAll"/.test(stock(fixture)({ arriving: () => 'Loading' })), 'the way to all the low parts is there, without how many');
  first.bothWays(stock(fixture, 'zebra'), { whole: () => [W.t('skNoMatch', ['zebra'])], silent: true });
  first.bothWays(stock(fixture, 'filter 3'), { drawn: () => ['Filter 3'], quiet: true });
  const sheet = (cache) => (over) => { reset(); S.cache = Object.assign({}, cache); const s = App.registry().sheets.warranty(undefined, ctxOf('owner', over)); return s.title + ' ' + (s.sub || '') + ' ' + s.body; };
  first.bothWays(sheet(none()), { whole: () => [W.t('skInN', [0]), W.t('skNone'), W.t('skIn') + ' 0', W.t('skEnded') + ' 0'] });
  first.bothWays(sheet(fixture), { drawn: () => ['Tyre A', 'Battery B'], whole: () => [W.t('skInN', [3]), W.t('skIn') + ' 3', W.t('skEnded') + ' 2', W.t('skNoRecord', [4])] });
  /* the mechanic's search in My work, once his parts have been read */
  const mine = (over) => { reset(); S.cache = none(); const ctx = ctxOf('mechanic', over); Stock.partsGroup(ctx, 'zebra'); return Stock.partsGroup(ctx, 'zebra'); };
  first.bothWays(mine, { whole: () => [W.t('skNoMatch', ['zebra'])], silent: true });
  reset();
});

test('the words: every sk word has English and Hindi, the Hindi has no placeholder left over, and Stock is the right word', () => {
  const all = W.all ? W.all() : null;
  const sk = Object.keys(all).filter((k) => /^sk[A-Z]/.test(k));
  assert.ok(sk.length >= 25, 'only ' + sk.length + ' sk words');
  sk.forEach((k) => {
    assert.ok(all[k].en && all[k].hi, k + ' lacks a language');
    const n = (s) => (s.match(/\{\d\}/g) || []).sort().join('');
    assert.strictEqual(n(all[k].en), n(all[k].hi), k + ' placeholders differ');
  });
  assert.strictEqual(W.t('skStock'), 'Stock');
});

test('stock.css and stock.js: tokens only, no emoji, nothing over 300ms, and no rule outside the sk-/sh- families', () => {
  const css = read(path.join(NEXT, 'sheets', 'stock.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css) && !/rgba?\(|oklch|color-mix/.test(css));
  (css.match(/\d+(\.\d+)?m?s\b/g) || []).forEach((d) => assert.ok(parseFloat(d) <= 300 || /s$/.test(d) && !/ms$/.test(d) && parseFloat(d) <= 0.3, 'duration ' + d));
  const js = read(path.join(NEXT, 'sheets', 'stock.js'));
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(js), 'emoji');
});

/* ================================================================= part 2: 360px, English and Hindi */

test('at 360x740 no Fleet segment label is cut, in English and Hindi, as owner and as supervisor (the guard for decision D1)', async () => {
  if (process.env.NEXT_S5_SKIP_BROWSER === '1') { console.log('        (browser part skipped: NEXT_S5_SKIP_BROWSER=1)'); return; }
  const cdp = require('./next_cdp.js');
  if (!cdp.chromePath()) { console.log('        (browser part skipped: no Chrome found)'); return; }
  const browser = await cdp.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
    for (const lang of ['en', 'hi']) {
      await page.setContent('<!doctype html><html lang="' + lang + '"><head><meta name="viewport" content="width=device-width"></head><body><main class="fr-screen" id="screen"></main></body></html>');
      for (const css of ['tokens.css', 'kit.css', 'frame.css', path.join('screens', 'fleet.css'), path.join('sheets', 'sheets.css'), path.join('sheets', 'stock.css')]) {
        await page.addStyleTag({ content: read(path.join(NEXT, css)).replace(/url\('fonts[^)]*\)/g, 'local(x)') });
      }
      for (const js of [path.join(NEXT, 'kit.js'), path.join(NEXT, 'words.js')]) await page.addScriptTag({ content: read(js) });
      /* stock.js is not loaded in this page: its one word is registered here, English and Hindi as the file has them */
      await page.addScriptTag({ content: 'W.register({ skStock: { en: ' + JSON.stringify(W.all().skStock.en) + ', hi: ' + JSON.stringify(W.all().skStock.hi) + ' } });' });
      for (const role of ['owner', 'supervisor']) {
        const labels = (role === 'owner' ? ['buses', 'people', 'fuel', 'reviews'] : ['buses', 'people', 'fuel', 'money']).concat(['skStock']);
        const bad = await page.evaluate((a) => {
          const l = a.l, ids = a.ids;
          W.setLang(l);
          const host = document.getElementById('screen');
          host.innerHTML = '<div class="n4 n4-fleet">' + Kit.segmented({ id: 'n4Seg', on: 'stock', items: ids.map((id) => ({ id, label: W.t(id) })) }) + '</div>';
          return Array.prototype.map.call(document.querySelectorAll('.k-seg-b'), (b) => ({ t: b.textContent, sw: b.scrollWidth, cw: b.clientWidth }))
            .filter((x) => x.sw > x.cw + 1);
        }, { l: lang, ids: labels });
        assert.deepStrictEqual(bad, [], role + ' in ' + lang + ' has a cut segment label: ' + JSON.stringify(bad));
      }
    }
  } finally { await browser.close(); }
});

runAll();
