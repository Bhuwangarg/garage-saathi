/* Tests for next/ slice N6: screens/counter.js (the store's Counter) and screens/me.js (the driver's and conductor's Me).
 * Run: node test_next_counter.js   (needs no browser; exits non-zero on any failure)
 *
 * What the slice cut (saathi-next-frontend-slices.md, N6) asks this file to hold:
 *   1. waiting at the counter is oldest first
 *   2. the issue sheet shows the book before and after, and writes the SAME records v2's store issue does
 *   3. the Me hero flips Check in -> time + Check out
 *   4. "Add fuel" is absent without `addFuel`
 * and the rest of what the slice has to get right and nothing else would notice:
 *   - v2 is the ORACLE for every write: v2/screens/store.js issueWrites / receiveWrites / countWrites are loaded here and
 *     the Counter's output is compared with theirs on the same input (ids, which are random, are set aside). The
 *     Counter re-implements those rules; this is what stops the two drifting.
 *   - an unknown stock figure is never "none left" (v2's three zeroes), and Order is drawn only for a real zero
 *   - a control is drawn only to a role that holds its cap, and every control a cap names is in the markup
 *   - what the part sheet offers a role is what the server takes from it, for all eight (next_server_roles.js)
 *   - while the first copy of the records is arriving, nothing here is called empty and no figure is worked out of half of it
 *   - every word the two files register has English and Hindi
 *
 * Each claim was broken once, alone, and watched go red; the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');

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
global.fmt = require(path.join(ROOT, 'v2', 'fmt.js'));
global.Seats = require(path.join(ROOT, 'v2', 'seats.js'));
const Caps = require(path.join(ROOT, 'v2', 'caps.js'));
global.Caps = Caps;
const first = require('./next_first_copy.js');
const V2Store = require(path.join(ROOT, 'v2', 'screens', 'store.js'));

/* A stub App records what the two files register. profile.js is loaded for real: Me calls Profile.state / checkIn. */
const reg = { screens: {}, sheets: {}, controls: {} };
global.App = {
  screen(id, def) { reg.screens[id] = def; },
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; }
};
global.Profile = require(path.join(NEXT, 'screens', 'profile.js'));
global.NextBillRead = require(path.join(NEXT, 'sheets', 'billread.js'));
const C = require(path.join(NEXT, 'screens', 'counter.js'));
const M = require(path.join(NEXT, 'screens', 'me.js'));

const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const MIN = 60000;
const at = (h, m, dayOffset) => new Date(2026, 11, 7 + (dayOffset || 0), h, m).getTime();

/* ------------------------------------------------------------------ fixtures */

const parts = [
  { id: 'p1', name: 'Clutch Plate', partNo: 'TRA-1005', category: 'Transmission', qty: 6, unit: 'pc', reorderLevel: 4, unitCost: 5200 },
  { id: 'p2', name: 'Coolant 5 L', partNo: 'LUB-0002', category: 'Lubricants', qty: 0, unit: 'L', reorderLevel: 0, unitCost: 210 },
  { id: 'p3', name: 'Brake Pad Set', partNo: 'BRA-1001', category: 'Brakes', qty: 3, unit: 'set', reorderLevel: 4, unitCost: 1800 },
  { id: 'p4', name: 'Never Counted Hose', partNo: '', category: 'Brakes', qty: 0, unit: 'pc', reorderLevel: 0, unitCost: 90 }
];
const ledger = [
  { id: 'l1', partId: 'p1', type: 'out', qty: 1, jobId: 'j0', at: NOW - 3 * 86400000 },
  { id: 'l2', partId: 'p2', type: 'out', qty: 2, jobId: 'j0', at: NOW - 4 * 86400000 },
  { id: 'l3', partId: 'p3', type: 'out', qty: 1, jobId: 'j9', at: NOW - 86400000 }
];
const buses = [{ id: 'b1', regNo: 'RJ14 PB 8117', model: 'Volvo 9600 Sleeper' }, { id: 'b2', regNo: 'XX00 RR 0102', model: 'Tata Starbus' }];
const users = [{ id: 'u-m1', name: 'Suresh' }, { id: 'u-m2', name: 'Imran' }];
const jobcards = [
  { id: 'j1', busId: 'b1', problem: 'Clutch slipping', status: 'open', createdAt: NOW - 86400000, partsUsed: [],
    partRequests: [
      { id: 'pr-2', partId: 'p1', partName: 'Clutch Plate', qty: 1, by: 'u-m1', at: NOW - 12 * MIN, status: 'open' },
      { id: 'pr-1', partId: 'p2', partName: 'Coolant 5 L', qty: 5, by: 'u-m2', at: NOW - 30 * MIN, status: 'open' },
      { id: 'pr-3', partId: 'p3', partName: 'Brake Pad Set', qty: 1, by: 'u-m1', at: NOW - 50 * MIN, status: 'fulfilled' }
    ] },
  { id: 'j2', busId: 'b2', problem: 'Wiper motor', status: 'open', createdAt: NOW - 5 * 86400000, partsUsed: [], partRequests: [] },
  { id: 'j3', busId: 'b2', problem: 'Deleted card', status: 'open', _deleted: true, partsUsed: [],
    partRequests: [{ id: 'pr-9', partId: 'p1', partName: 'Clutch Plate', qty: 1, by: 'u-m1', at: NOW - 90 * MIN, status: 'open' }] },
  { id: 'j4', busId: 'b2', problem: 'Closed', status: 'done', partsUsed: [],
    partRequests: [{ id: 'pr-8', partId: 'p3', partName: 'Brake Pad Set', qty: 1, by: 'u-m1', at: NOW - 80 * MIN, status: 'fulfilled' }] }
];
/* pr-3 is fulfilled with a ledger row against its card and part: finished, so it is not waiting. pr-8 is fulfilled with
   NO ledger row: a half-finished state, and the row says so by staying (v2 requestRows). */
ledger.push({ id: 'l4', partId: 'p3', type: 'out', qty: 1, jobId: 'j1', at: NOW - 40 * MIN });

const vendors = [{ id: 'v1', name: 'Sharma Auto Electricals' }, { id: 'v2', name: 'Balaji Spares' }];
const purchases = [
  { id: 'pur-1', supplier: 'Balaji Spares', vendorId: 'v2', billNo: '2231', amount: 4450, items: 'Clutch Plate x1', paymentStatus: 'pending', at: NOW - 3 * 86400000, billPhoto: '', lines: [{ partId: 'p1', qty: 1, cost: 4450 }] },
  { id: 'pur-2', supplier: 'Sharma Auto Electricals', vendorId: 'v1', billNo: '17', amount: 900, items: 'Pads', paymentStatus: 'paid', at: NOW - 9 * 86400000, billPhoto: '', lines: [] }
];
const audits = [
  { id: 'au1', at: NOW - 10 * 86400000, by: 'u-store', mode: 'full', lines: [
    { partId: 'p1', system: 6, counted: 6, variance: 0, value: 0 }, { partId: 'p2', system: 4, counted: 3, variance: -1, value: 210 }], shrinkValue: 210, foundValue: 0 }
];

const CACHE = { parts, ledger, jobcards, buses, users, vendors, purchases, audits, components: [], drivers: [], attendance: [], driverreports: [], meta: [] };

function ctxFor(role, over, cache) {
  const c = cache || CACHE;
  const writes = [];
  const ctx = Object.assign({
    user: { id: 'u-store', name: 'Suresh', role },
    role, can: (cap) => Caps.can(role, cap), now: () => NOW,
    rows: (s) => c[s] || [], load: () => Promise.resolve(), redraw() {}, go() {}, desk: false,
    write: (store, obj) => { writes.push({ store, obj }); return Promise.resolve(obj); },
    open() {}
  }, over || {});
  ctx.writes = writes;
  return ctx;
}
const has = (html, s) => html.indexOf(s) >= 0;
const control = (html, id) => has(html, 'data-control="' + id + '"');

/* ------------------------------------------------------------------ 1. waiting at the counter */

test('waiting at the counter: oldest first, finished and deleted requests gone, a half-finished one kept', () => {
  const rows = C.waiting(CACHE, NOW);
  assert.deepStrictEqual(rows.map((r) => r.id), ['pr-8', 'pr-1', 'pr-2'], 'oldest request first, whatever order the card holds them');
  assert.ok(!rows.some((r) => r.id === 'pr-3'), 'fulfilled with a ledger row against it is finished');
  assert.ok(!rows.some((r) => r.id === 'pr-9'), 'a deleted card asks for nothing');
  assert.strictEqual(rows.filter((r) => r.id === 'pr-8')[0].orphan, true, 'fulfilled with no ledger row says so');
  const r1 = rows.filter((r) => r.id === 'pr-1')[0];
  assert.strictEqual(r1.reg, 'RJ14 PB 8117');
  assert.strictEqual(r1.who, 'Imran');
  assert.strictEqual(r1.qty, 5);
});
test('a real zero is "none left"; a zero nobody ever counted is not (v2: unknown and zero never look alike)', () => {
  const none = C.waiting({ jobcards: [{ id: 'jx', busId: 'b1', status: 'open', partRequests: [
    { id: 'a', partId: 'p2', qty: 1, at: 1, status: 'open' }, { id: 'b', partId: 'p4', qty: 1, at: 2, status: 'open' }, { id: 'c', partId: 'p1', qty: 1, at: 3, status: 'open' }] }],
    parts, ledger, buses, users }, NOW);
  const by = {}; none.forEach((r) => { by[r.id] = r; });
  assert.strictEqual(by.a.none, true, 'p2 has a ledger row and 0 on the book');
  assert.strictEqual(by.b.none, false);
  assert.strictEqual(by.b.uncounted, true, 'p4 has no ledger row: never counted');
  assert.strictEqual(by.c.none, false);
});
test('the Counter draws the waiting rows oldest first, Order only for a real zero, and gates its controls by cap', () => {
  C._reset();
  const html = C.html(ctxFor('store'), { ready: true });
  const i1 = html.indexOf('data-args="pr-1"'), i2 = html.indexOf('data-args="pr-2"');
  assert.ok(i1 > 0 && i2 > i1, 'pr-1 (30 min) is above pr-2 (12 min)');
  assert.ok(has(html, 'Clutch Plate × 1') && has(html, '30 min') && has(html, '12 min'));
  assert.ok(has(html, 'RJ14 PB 8117 · Imran is waiting'));
  assert.ok(has(html, 'None left · order it') && has(html, '>Order<'), 'the real zero offers Order');
  assert.ok(has(html, '6 pc on the shelf') && has(html, '>Hand over<'));
  assert.ok(has(html, '3 left'), 'the heading counts what is waiting');
  ['counter-issue', 'counter-stockin', 'counter-count', 'counter-bills'].forEach((id) => assert.ok(control(html, id), id));
  const mech = C.html(ctxFor('mechanic'), { ready: true });
  ['counter-issue', 'counter-stockin', 'counter-bills'].forEach((id) => assert.ok(!control(mech, id), 'a role without the cap does not get ' + id));
});
test('after a hand-over the row says "Handed over" and is no longer a button, until it expires', () => {
  C._reset();
  const ctx = ctxFor('store');
  const row = C.waiting(CACHE, NOW).filter((r) => r.id === 'pr-2')[0];
  C._handed(row, NOW);
  const html = C.html(ctx, { ready: true });
  assert.ok(has(html, 'Handed over'));
  assert.ok(!has(html, 'data-args="pr-2"'), 'a handed-over row is not tappable');
  const later = C.html(Object.assign({}, ctx, { now: () => NOW + 3 * 60 * MIN }), { ready: true });
  assert.ok(!has(later, 'Handed over'), 'it goes at the next refresh');
});
test('nobody waiting is a row, not a blank; the search takes over the screen with parts first', () => {
  C._reset();
  const empty = C.html(ctxFor('store', {}, Object.assign({}, CACHE, { jobcards: [] })), { ready: true });
  assert.ok(has(empty, 'Nobody is waiting'));
  const hit = C.html(ctxFor('store'), { ready: true, query: 'clutch' });
  assert.ok(has(hit, 'Clutch Plate') && has(hit, 'data-act="ctPart"') && !has(hit, 'Waiting at the counter'));
  assert.deepStrictEqual(C.partHits(parts, 'tra-10', 10).map((p) => p.id), ['p1'], 'part number is searched too');
  assert.deepStrictEqual(C.partHits(parts, '', 10).length, 4);
});
test('the shelf: percent match from the newest count, and the line that names what does not match', () => {
  const s = C.shelf(audits);
  assert.strictEqual(s.ever, true);
  assert.strictEqual(s.pct, 50);
  assert.strictEqual(s.mismatches.length, 1);
  assert.strictEqual(C.shelf([]).ever, false);
  C._reset();
  const html = C.html(ctxFor('store'), { ready: true });
  assert.ok(has(html, '50% match') && has(html, '1 part does not match: Coolant 5 L.'));
  const none = C.html(ctxFor('store', {}, Object.assign({}, CACHE, { audits: [] })), { ready: true });
  assert.ok(has(none, 'No shelf has been counted yet.') && !has(none, '% match'));
});
test('low stock: only parts with a level at or under it, emptiest first (v2: no level is never low)', () => {
  assert.deepStrictEqual(C.low(parts).map((p) => p.id), ['p3'], 'p1 is 2 over a level of 4');
  const more = parts.concat([{ id: 'p5', name: 'Oil', qty: 1, reorderLevel: 40, unit: 'L' }, { id: 'p6', name: 'Zero level', qty: 0, reorderLevel: 0 }]);
  assert.deepStrictEqual(C.low(more).map((p) => p.id), ['p5', 'p3']);
});

/* ------------------------------------------------------------------ 2. the issue sheet */

const card1 = jobcards[0], p1 = parts[0];

test('issue sheet: the confirm line shows the book before and after, and the hints come in order', () => {
  const st = { cardId: null, partId: null, qty: '' };
  assert.strictEqual(C.issueView(st, CACHE).hint, 'Choose a card first.');
  st.cardId = 'j1';
  assert.strictEqual(C.issueView(st, CACHE).hint, 'Choose a part.');
  st.partId = 'p1';
  assert.strictEqual(C.issueView(st, CACHE).hint, 'Type how many.');
  assert.strictEqual(C.issueView(st, CACHE).confirm, '', 'no confirmation until all three are set');
  st.qty = '1';
  const v = C.issueView(st, CACHE);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.confirm, 'Issue 1 pc Clutch Plate to RJ14 PB 8117, card j1. The book goes from 6 to 5.');
  st.qty = '0';
  assert.strictEqual(C.issueView(st, CACHE).hint, 'Type how many.');
  st.qty = '9';
  assert.ok(has(C.issueView(st, CACHE).confirm, 'from 6 to -3') || has(C.issueView(st, CACHE).confirm, 'from 6 to −3'), 'an issue is never blocked by the book: it says where it lands');
});
test('the issue sheet opened for a request carries that request\'s card and part, and the quantity is still typed', () => {
  const spec = reg.sheets.issue({ reqId: 'pr-2' }, ctxFor('store'));
  assert.ok(has(spec.body, 'RJ14 PB 8117') && has(spec.body, 'Clutch Plate') && has(spec.body, '6 pc on the shelf'));
  assert.strictEqual(spec.detent, 'large');
  assert.ok(has(spec.actions.join(''), 'data-control="issue-save"') && has(spec.actions.join(''), 'aria-disabled="true"'));
  const blank = reg.sheets.issue(undefined, ctxFor('store'));
  assert.ok(!has(blank.body, 'RJ14 PB 8117'), 'with no request nothing is pre-picked (d738a6e: a part charged to the wrong bus)');
});
test('issue writes the same three records v2 writes, in v2\'s shapes', () => {
  const who = { id: 'u-store' };
  [{ reqId: null }, { reqId: 'pr-2' }].forEach((o) => {
    V2Store._issue({ cardId: 'j1', partId: 'p1', reqId: o.reqId, reused: false });
    const want = V2Store.issueWrites(p1, card1, 2, false, who, NOW, 0);
    const got = C.issueWrites(p1, card1, 2, who, NOW, o.reqId);
    delete want.ledger.id; delete got.ledger.id;
    assert.deepStrictEqual(got.ledger, want.ledger);
    assert.deepStrictEqual(got.part, want.part);
    assert.deepStrictEqual(got.card, want.card);
    assert.strictEqual(got.book, want.book);
  });
  /* a card that already holds the part adds to its line instead of a second one */
  const held = Object.assign({}, card1, { partsUsed: [{ partId: 'p1', qty: 1, cost: 5200, reused: false }] });
  V2Store._issue({ reqId: null });
  const w = V2Store.issueWrites(p1, held, 1, false, who, NOW, 0), g = C.issueWrites(p1, held, 1, who, NOW, null);
  assert.deepStrictEqual(g.card, w.card);
  assert.strictEqual(g.card.partsUsed.length, 1);
  assert.strictEqual(g.card.partsUsed[0].qty, 2);
  V2Store._reset();
});
test('handing over writes the ledger row, then the book, then the card, in that order, and says where the book landed', async () => {
  C._reset();
  const ctx = ctxFor('store');
  const toasts = [];
  global.Kit = Object.assign({}, require(path.join(NEXT, 'kit.js')), { toast: (t) => toasts.push(t) });
  try {
    const done = await C.hand({ cardId: 'j1', partId: 'p1', qty: '1', reqId: 'pr-2' }, ctx);
    assert.strictEqual(done.ok, true);
    assert.deepStrictEqual(ctx.writes.map((w) => w.store), ['ledger', 'parts', 'jobcards']);
    assert.strictEqual(ctx.writes[1].obj.qty, 5);
    assert.deepStrictEqual(toasts, ['Handed over. The book now says 5.']);
    const over = await C.hand({ cardId: 'j1', partId: 'p2', qty: '3' }, ctxFor('store'));
    assert.ok(over.negative);
    assert.ok(has(toasts[1], 'The book now says') && has(toasts[1], 'Count this part.'));
    const failing = ctxFor('store', { write: () => Promise.reject(new Error('disk')) });
    const bad = await C.hand({ cardId: 'j1', partId: 'p1', qty: '1' }, failing);
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(toasts[2], 'Not issued. Nothing has left the book. Try again.');
  } finally { global.Kit = require(path.join(NEXT, 'kit.js')); }
});

/* ------------------------------------------------------------------ 3. stock arrived, counts, bills */

test('receive writes what v2 writes: the bill, each part up with a weighted price, one ledger row per line', () => {
  const who = { id: 'u-store' };
  const draft = { supplier: 'Balaji Spares', billNo: '2299', total: 2 * 5000 + 3 * 200, gstin: '', model: '', paid: 'pending',
    lines: [{ partId: 'p1', qty: '2', rate: '5000', unit: 'pc' }, { partId: 'p2', qty: '3', rate: '200', unit: 'L' }] };
  const want = V2Store.receiveWrites(draft, parts, vendors, who, NOW);
  const got = C.receiveWrites({ supplier: 'Balaji Spares', billNo: '2299', date: '', total: 10600, items: [
    { partId: 'p1', qty: 2, rate: 5000 }, { partId: 'p2', qty: 3, rate: 200 }] }, parts, vendors, who, NOW);
  const strip = (w) => ({ vendor: w.vendor, made: w.made, parts: w.parts, items: w.items,
    purchase: Object.assign({}, w.purchase, { id: 'X' }), ledger: w.ledger.map((l) => Object.assign({}, l, { id: 'X' })) });
  assert.deepStrictEqual(strip(got), strip(want));
  assert.strictEqual(got.parts.filter((p) => p.id === 'p1')[0].qty, 8);
  assert.strictEqual(got.parts.filter((p) => p.id === 'p1')[0].unitCost, Math.round((6 * 5200 + 2 * 5000) / 8));
  assert.strictEqual(got.purchase.amount, 10600);
  assert.strictEqual(got.purchase.paymentStatus, 'pending');
  const fresh = C.receiveWrites({ supplier: 'New Traders', billNo: '1', items: [{ partId: 'p1', qty: 1, rate: 10 }] }, parts, vendors, who, NOW);
  assert.ok(fresh.vendor && fresh.vendor.name === 'New Traders', 'a supplier not on the list is made once');
  const old = C.receiveWrites({ supplier: 'balaji spares ', billNo: '1', items: [{ partId: 'p1', qty: 1, rate: 10 }] }, parts, vendors, who, NOW);
  assert.strictEqual(old.vendor, null, 'an existing supplier is matched and never duplicated');
  assert.strictEqual(old.purchase.vendorId, 'v2');
});
test('a bill dated earlier is filed on that date; dated today it is stamped now', () => {
  const who = { id: 'u' };
  const today = C.receiveWrites({ supplier: 'S', date: '2026-12-07', items: [{ partId: 'p1', qty: 1, rate: 10 }] }, parts, vendors, who, NOW);
  assert.strictEqual(today.purchase.at, NOW);
  const old = C.receiveWrites({ supplier: 'S', date: '2026-12-01', items: [{ partId: 'p1', qty: 1, rate: 10 }] }, parts, vendors, who, NOW);
  assert.strictEqual(new Date(old.purchase.at).getDate(), 1);
  assert.strictEqual(old.ledger[0].at, NOW, 'the stock moved today whatever the bill says');
});
test('stock arrived: Save is disabled until there is a photo, a supplier, an item and a total, and the hint names the first one missing', () => {
  const st = C.newDraft(NOW);
  const hint = () => { const r = C.receiveReady(st); return r.ok ? 'ok' : r.hint; };
  assert.strictEqual(hint(), 'Take the photo of the bill.');
  st.photo = 'data:image/jpeg;base64,xx';
  assert.strictEqual(hint(), 'Choose the supplier.');
  st.supplier = 'Balaji Spares';
  assert.strictEqual(hint(), 'Add an item with its part and how many.');
  st.lines = [{ key: 'l1', text: 'Freight', qty: 1, rate: 600 }];
  assert.strictEqual(hint(), 'Add an item with its part and how many.', 'a line of no part is not an item');
  st.lines = []; st.items = [{ key: 'k1', partId: 'p1', qty: 1, rate: 0 }];
  assert.strictEqual(hint(), 'Type the bill total.');
  st.items[0].rate = 10;
  assert.strictEqual(hint(), 'ok', 'the total follows the items until one is typed');
  st.totalBy = 'own'; st.total = '';
  assert.strictEqual(hint(), 'Type the bill total.');
  ['0', '-5', 'ten', '1.2.3'].forEach((v) => { st.total = v; assert.strictEqual(hint(), 'Type the bill total.', v); });
  st.total = '1,250.50';
  assert.strictEqual(hint(), 'ok');
  st.items[0].qty = 0;
  assert.strictEqual(hint(), 'Add an item with its part and how many.', 'a line the reader could not count');
  st.items[0].qty = 1; st.supplier = ''; st.newSupplier = 'Someone New';
  assert.strictEqual(hint(), 'ok', 'a typed new supplier counts');
  const spec = reg.sheets.stockIn(undefined, ctxFor('store'));
  assert.ok(has(spec.body, 'Photograph the bill') && has(spec.body, 'Add an item'));
  assert.ok(has(spec.actions.join(''), 'data-control="stockin-save"') && has(spec.actions.join(''), 'aria-disabled="true"'));
});
test('count: v2\'s audit, corrected parts and one ledger row per correction, shortfall out and surplus in', () => {
  const who = { id: 'u-store' };
  const typed = { p1: '5', p3: '4', p2: '' };
  const want = V2Store.countWrites({ mode: 'full', scope: { kind: 'all', value: '' }, typed }, parts, who, NOW);
  const got = C.countWrites([{ id: 'p1', typed: '5' }, { id: 'p3', typed: '4' }, { id: 'p2', typed: '' }], parts, who, NOW, 'full');
  const strip = (w) => ({ audit: Object.assign({}, w.audit, { id: 'X' }), parts: w.parts, corrected: w.corrected,
    ledger: w.ledger.map((l) => Object.assign({}, l, { id: 'X' })) });
  assert.deepStrictEqual(strip(got), strip(want));
  assert.strictEqual(got.corrected, 2);
  assert.deepStrictEqual(got.ledger.map((l) => l.type), ['out', 'in']);
  assert.strictEqual(got.mismatches, 2);
  /* the line of a shelf count says what was counted: the server sets the book by it (small rules R6a) */
  assert.deepStrictEqual(got.ledger.map((l) => [l.partId, l.counted]), [['p1', 5], ['p3', 4]]);
});
/* The server works the price out from the line, and sets a count by its line (small rules R6a): what each line says, that
   none is saved without the others, and that a part's first stock is stamped no later than the part. */
test('a delivery and a count are each one write of all their records, the stock lines before the parts', async () => {
  C._reset();
  const who = { id: 'u-store' };
  const w = C.receiveWrites({ supplier: 'S', items: [{ partId: 'p1', qty: 2, rate: 5000 }, { partId: 'p2', qty: 3, rate: 0 }] }, parts, vendors, who, NOW);
  assert.deepStrictEqual(w.ledger.map((l) => l.rate), [5000, 0], 'what each cost is on its line, and so is that nobody typed it');
  const D = global.DB, toasts = [], calls = [];
  global.Kit = Object.assign({}, require(path.join(NEXT, 'kit.js')), { toast: (t) => toasts.push(t) });
  global.DB = { putMany: (entries) => { calls.push(entries.map((e) => e.store)); return Promise.resolve(); }, all: (s) => Promise.resolve(CACHE[s]) };
  try {
    const ctx = ctxFor('store');
    assert.strictEqual((await C.saveCount({ partId: 'p1', shelf: '', typed: { p1: '5' } }, ctx)).ok, true);
    const st = Object.assign(C.newDraft(NOW), { photo: 'x', newSupplier: 'Someone New', items: [{ key: 'k1', partId: 'p1', qty: 1, rate: 10 }] });
    st.newParts = [{ key: 'n1', name: 'Test Hose', unit: 'pc', level: '', partNo: '' }];
    st.items.push({ key: 'k2', newKey: 'n1', qty: 2, rate: 40 });
    assert.strictEqual((await C.saveReceive(st, ctx)).ok, true);
    assert.deepStrictEqual(calls, [['audits', 'ledger', 'parts'], ['ledger', 'ledger', 'vendors', 'purchases', 'parts', 'parts']]);
    assert.deepStrictEqual(ctx.writes, [], 'and nothing beside them');
    global.DB.putMany = () => Promise.reject(new Error('disk'));
    assert.strictEqual((await C.saveCount({ partId: 'p1', shelf: '', typed: { p1: '5' } }, ctx)).ok, false);
    assert.strictEqual(toasts[toasts.length - 1], W.t('ctCountFailed'));
  } finally { global.DB = D; global.Kit = require(path.join(NEXT, 'kit.js')); }
});
/* A date that is no date (a bill saved without one, or with text in it) reached W.t('kitMon' + NaN), an unregistered word,
   and the throw took the whole sheet with it (client sweep, L1). It draws no date instead, as Kit.ago does. */
test('a bill with no date, or a date that is not one, is listed and opens, with no month and no NaN (L1)', () => {
  const cache = Object.assign({}, CACHE, { purchases: purchases.concat([
    { id: 'pur-nodate', supplier: 'No Date Traders', billNo: '9', amount: 100, items: 'x', paymentStatus: 'pending', lines: [] },
    { id: 'pur-baddate', supplier: 'Bad Date Traders', billNo: '10', amount: 100, items: 'x', paymentStatus: 'pending', at: 'yesterday', lines: [] }]) });
  let list;
  assert.doesNotThrow(() => { list = reg.sheets.bills(undefined, ctxFor('store', null, cache)).body; }, 'the bills sheet');
  assert.ok(has(list, 'No Date Traders') && has(list, 'Bad Date Traders') && !/NaN|undefined|Invalid/.test(list), 'the list: ' + (list.match(/.{30}(NaN|undefined|Invalid).{10}/) || [''])[0]);
  ['pur-nodate', 'pur-baddate'].forEach((id) => {
    let b;
    assert.doesNotThrow(() => { b = reg.sheets.ctBill({ id }, ctxFor('store', null, cache)).body; }, id);
    assert.ok(!/NaN|undefined|Invalid/.test(b), id + ': ' + (b.match(/.{30}(NaN|undefined|Invalid).{10}/) || [''])[0]);
  });
});
test('bills: newest first, found by supplier, item or bill number, with Unpaid / Paid', () => {
  const rows = C.billRows(purchases, parts, '');
  assert.deepStrictEqual(rows.map((b) => b.id), ['pur-1', 'pur-2']);
  assert.deepStrictEqual(C.billRows(purchases, parts, 'balaji').map((b) => b.id), ['pur-1']);
  assert.deepStrictEqual(C.billRows(purchases, parts, '17').map((b) => b.id), ['pur-2']);
  assert.deepStrictEqual(C.billRows(purchases, parts, 'clutch').map((b) => b.id), ['pur-1'], 'the names of the parts on the lines are searched');
  const spec = reg.sheets.bills(undefined, ctxFor('store'));
  assert.ok(has(spec.body, 'Balaji Spares') && has(spec.body, 'Unpaid') && has(spec.body, 'Paid') && has(spec.body, 'Bill 2231'));
  assert.ok(has(spec.body, '₹4,450'));
});
test('a bill\'s payment row is headed Payment, paid or not, and the badge says which', () => {
  ['pur-1', 'pur-2'].forEach((id) => {
    const body = reg.sheets.ctBill({ id }, ctxFor('store')).body, word = purchases.filter((p) => p.id === id)[0].paymentStatus === 'paid' ? 'Paid' : 'Unpaid';
    assert.ok(new RegExp('>Payment<[\\s\\S]*k-badge[^>]*>' + word + '<').test(body), id + ': ' + body.slice(-300));
    assert.strictEqual(body.split('>' + word + '<').length, 2, id + ': the word once');
  });
});
test('the part sheet: the four figures, the history, Count this part, and Issue only with issuePart', () => {
  const spec = reg.sheets.part({ id: 'p1' }, ctxFor('store'));
  assert.strictEqual(spec.title, 'Clutch Plate');
  assert.strictEqual(spec.detent, 'large');
  ['On the shelf', 'Reorder at', 'Issued this month', 'Last price', 'Count this part'].forEach((s) => assert.ok(has(spec.body, s), s));
  assert.ok(has(spec.body, '₹4,450'), 'last price is the newest bill line');
  assert.ok(has(spec.actions.join(''), 'data-control="part-issue"'));
  const mech = reg.sheets.part({ id: 'p1' }, ctxFor('mechanic'));
  assert.ok(!has((mech.actions || []).join(''), 'part-issue'));
  const zero = reg.sheets.part({ id: 'p2' }, ctxFor('store'));
  assert.ok(has(zero.body, 'ct-red'), 'a real zero is red');
});
/* A mechanic finds a part from My work and was offered "Count this part": his phone then said what he had typed, and the
   server refused all three records it had made (review of 22 Dec). What each act writes stands beside it, and who may is
   asked of the server itself. The pieces' row comes through a slot, so the real App and its file stand in for it here. */
test('the part sheet offers a role only what the server takes from it: the count, the issue and the pieces, for all eight roles', () => {
  const WRITES = { ctCountThis: ['audits', 'parts', 'ledger'], ctIssueThis: ['ledger', 'parts', 'jobcards'], pieces: ['components', 'gatepasses'] };
  const server = require('./next_server_roles.js')(['audits', 'parts', 'ledger', 'jobcards', 'components', 'gatepasses']);
  assert.strictEqual(server.roles.length, 8, 'eight roles: ' + server.roles);
  const stub = global.App;
  try {
    global.App = require(path.join(NEXT, 'app.js'));
    require(path.join(NEXT, 'sheets', 'passes.js'));
    server.roles.forEach((role) => {
      const spec = reg.sheets.part({ id: 'p1' }, ctxFor(role)), markup = spec.body + (spec.actions || []).join('');
      const offered = Object.keys(WRITES).filter((act) => has(markup, act === 'pieces' ? '&quot;sheet&quot;:&quot;pieces&quot;' : 'data-act="' + act + '"'));
      assert.deepStrictEqual(offered, Object.keys(WRITES).filter((act) => server.takes(role, WRITES[act])), role + ': what the sheet offers is not what the server takes');
    });
  } finally { global.App = stub; }
});

/* ------------------------------------------------------------------ 4. Me */

const crew = { id: 'd-1', name: 'Ramlal', crewRole: 'driver', userId: 'u-d1', busId: 'b1', driverSlot: 2, status: 'active' };
const MECACHE = Object.assign({}, CACHE, { drivers: [crew], attendance: [], driverreports: [] });
const dctx = (over, cache) => ctxFor('driver', Object.assign({ user: { id: 'u-d1', name: 'Ramlal', role: 'driver' } }, over || {}), cache || MECACHE);

test('Me hero: Check in; after a check-in the time and Check out; after a check-out Check in again', () => {
  const inHtml = M.html(dctx(), { ready: true });
  assert.ok(has(inHtml, 'data-act="meCheck"') && has(inHtml, 'data-kind="in"') && has(inHtml, '>Check in<'));
  assert.ok(has(inHtml, 'Takes a selfie and your location'));
  const rec = { id: 'a1', userId: 'u-d1', type: 'in', at: at(7, 58), late: false };
  const outHtml = M.html(dctx({}, Object.assign({}, MECACHE, { attendance: [rec] })), { ready: true });
  assert.ok(has(outHtml, 'data-kind="out"') && has(outHtml, '>Check out<') && has(outHtml, 'Checked in at 07:58'));
  assert.ok(!has(outHtml, 'data-kind="in"'));
  const back = M.html(dctx({}, Object.assign({}, MECACHE, { attendance: [rec, { id: 'a2', userId: 'u-d1', type: 'out', at: at(10, 0) }] })), { ready: true });
  assert.ok(has(back, 'data-kind="in"') && has(back, 'Checked out at 10:00'));
  const other = M.html(dctx({}, Object.assign({}, MECACHE, { attendance: [Object.assign({}, rec, { userId: 'someone-else' })] })), { ready: true });
  assert.ok(has(other, 'data-kind="in"'), 'another person\'s check-in is not mine');
});
test('Me: the check button calls Profile.checkIn / checkOut with the live ctx (the selfie sheet is shared, not copied)', async () => {
  const calls = [];
  const real = { in: global.Profile.checkIn, out: global.Profile.checkOut };
  global.Profile.checkIn = (c) => { calls.push('in'); return Promise.resolve({ ok: true }); };
  global.Profile.checkOut = (c) => { calls.push('out'); return Promise.resolve({ ok: true }); };
  try {
    await M.check('in', dctx());
    await M.check('out', dctx());
    assert.deepStrictEqual(calls, ['in', 'out']);
  } finally { global.Profile.checkIn = real.in; global.Profile.checkOut = real.out; }
});
test('"Add fuel" is absent without addFuel and present with it', () => {
  assert.strictEqual(Caps.can('driver', 'addFuel'), false, 'the table today: drivers do not hold it');
  const no = M.html(dctx(), { ready: true });
  assert.ok(!control(no, 'me-addfuel') && !has(no, 'Add fuel'));
  assert.ok(control(no, 'me-report') || has(no, 'Report a problem'));
  const yes = M.html(dctx({ can: (c) => c === 'addFuel' }), { ready: true });
  assert.ok(control(yes, 'me-addfuel') && has(yes, 'Add fuel'));
  assert.ok(reg.screens.me.controls.addFuel && reg.screens.me.controls.addFuel.id === 'me-addfuel');
});
test('Me: your bus tonight comes from the crew record and the seat rule, and says so when there is none', () => {
  const b = M.bus(MECACHE, { id: 'u-d1' });
  assert.strictEqual(b.reg, 'RJ14 PB 8117');
  assert.strictEqual(b.model, 'Volvo 9600 Sleeper');
  assert.strictEqual(b.seat, 'meSeat2');
  const html = M.html(dctx(), { ready: true });
  assert.ok(has(html, 'Your bus tonight') && has(html, 'RJ14 PB 8117') && has(html, 'Volvo 9600 Sleeper'));
  const left = Object.assign({}, crew, { status: 'left' });
  assert.strictEqual(M.bus(Object.assign({}, MECACHE, { drivers: [left] }), { id: 'u-d1' }), null, 'a crew record that left sits nowhere');
  const nobus = M.html(dctx({}, Object.assign({}, MECACHE, { drivers: [] })), { ready: true });
  assert.ok(has(nobus, 'No bus for you tonight'));
});
test('Me: attendance is the last seven days, mine only, with today open until I check in', () => {
  const rows = [
    { id: 'a1', userId: 'u-d1', type: 'in', at: at(8, 0, -1), late: false }, { id: 'a2', userId: 'u-d1', type: 'out', at: at(18, 0, -1) },
    { id: 'a3', userId: 'u-d1', type: 'in', at: at(9, 40, -3), late: true },
    { id: 'a4', userId: 'someone-else', type: 'in', at: at(8, 0, -2) }
  ];
  const w = M.week(rows, 'u-d1', NOW);
  assert.strictEqual(w.days.length, 7);
  assert.strictEqual(w.days[6].today, true);
  assert.strictEqual(w.days[6].state, 'open');
  assert.strictEqual(w.days[5].state, 'present');
  assert.strictEqual(w.days[4].state, 'none', 'someone else\'s check-in is not mine');
  assert.strictEqual(w.days[3].state, 'late');
  assert.strictEqual(w.present, 2);
  const today = M.week(rows.concat([{ id: 'a5', userId: 'u-d1', type: 'in', at: at(7, 58) }]), 'u-d1', NOW);
  assert.strictEqual(today.days[6].state, 'in');
  assert.strictEqual(today.present, 3);
  const html = M.html(dctx({}, Object.assign({}, MECACHE, { attendance: rows })), { ready: true });
  assert.ok(has(html, 'Your attendance') && has(html, '2 of 7 days'));
});
test('the report is the record v2 writes (driverreports), "Other" when no part was chosen, and not sent with nothing in it', () => {
  const rec = M.reportRecord({ id: 'dr-1', crew, user: { id: 'u-d1' }, area: '', text: ' brakes pull ', photo: '', at: NOW, busId: null });
  assert.deepStrictEqual(Object.keys(rec).sort(), ['at', 'busId', 'by', 'category', 'driverId', 'id', 'jobId', 'photo', 'problem', 'resolvedAt', 'status']);
  assert.deepStrictEqual({ driverId: rec.driverId, busId: rec.busId, category: rec.category, problem: rec.problem, status: rec.status, jobId: rec.jobId, by: rec.by },
    { driverId: 'd-1', busId: 'b1', category: 'Other', problem: 'brakes pull', status: 'open', jobId: null, by: 'u-d1' });
  assert.strictEqual(M.reportRecord({ id: 'x', crew, user: { id: 'u-d1' }, area: 'ac', text: 't', at: NOW }).category, 'AC', 'v2\'s stored value for AC');
  assert.strictEqual(M.reportRecord({ id: 'x', crew, user: { id: 'u-d1' }, area: 'brakes', text: 't', at: NOW }).category, 'Brakes');
  assert.strictEqual(M.reportRecord({ id: 'x', crew: null, user: { id: 'u-d1' }, area: 'tyres', text: 't', at: NOW, busId: 'b2' }).busId, 'b2', 'no crew record: the bus the person picked');
  assert.strictEqual(M.reportReady({ text: '', photo: '' }).ok, false);
  assert.strictEqual(M.reportReady({ text: '', photo: '' }).hint, 'Say what is wrong, or add a photo.');
  assert.strictEqual(M.reportReady({ text: '  ', photo: '' }).ok, false);
  assert.strictEqual(M.reportReady({ text: 'x', photo: '' }).ok, true);
  assert.strictEqual(M.reportReady({ text: '', photo: 'data:x' }).ok, true);
  const spec = reg.sheets.reportProblem(undefined, dctx());
  assert.ok(has(spec.body, 'Brakes') && has(spec.body, 'Gearbox') && has(spec.body, 'RJ14 PB 8117'));
  assert.ok(has(spec.actions.join(''), 'aria-disabled="true"'));
});
/* the tick (saathi-next-follow-up-ui.md section 5): the record carries `unsafe: true` or nothing, never false */
test('the report form: "not safe to drive" is off until tapped, and the record carries it only while it is on', async () => {
  for (const presses of [0, 1, 2]) {
    const sent = [], rows = { drivers: [crew] };
    const ctx = { user: { id: 'u-d1', role: 'driver' }, now: () => NOW, rows: (n) => rows[n] || [], write: (s, rec) => { sent.push([s, rec]); return Promise.resolve(); } };
    const spec = reg.sheets.reportProblem(undefined, ctx);
    assert.ok(/<textarea[\s\S]*aria-pressed="false" type="button" class="k-row[\s\S]*The bus is not safe to drive[\s\S]*The office is told at once/.test(spec.body), 'the row is under the words, off');
    const listen = {};
    let box = null;
    const el = { addEventListener: (t, f) => { listen[t] = f; }, contains: () => true,
      querySelector: (q) => (q === '#me-unsafe' ? { set outerHTML(v) { box = v; } } : null) };
    spec.onOpen({ el, close() {} });
    const press = (act) => {
      const b = { getAttribute: (a) => (a === 'data-act' ? act : null), closest: () => b, parentElement: null, nextElementSibling: null, classList: { add() {}, remove() {} } };
      listen.click({ target: b });
    };
    listen.input({ target: { id: 'me-what', value: 'no brakes' } });
    for (let i = 0; i < presses; i++) press('meUnsafe');
    if (presses) assert.ok(box.indexOf('aria-pressed="' + (presses === 1) + '"') >= 0, box);
    press('meSend');
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(sent.length, 1);
    assert.strictEqual(sent[0][0], 'driverreports');
    assert.strictEqual('unsafe' in sent[0][1], presses === 1, JSON.stringify(sent[0][1]));
    if (presses === 1) assert.strictEqual(sent[0][1].unsafe, true);
  }
});

test('my reports: mine only, newest first, with what became of each', () => {
  const rows = [
    { id: 'r1', by: 'u-d1', category: 'Engine', problem: 'Overheats', at: NOW - 86400000, status: 'open', jobId: null },
    { id: 'r2', driverId: 'd-1', category: 'Tyres', problem: 'Worn', at: NOW - 3600000, status: 'addressed', jobId: 'j1' },
    { id: 'r3', by: 'someone-else', category: 'AC', problem: 'Not mine', at: NOW, status: 'open' }
  ];
  const mine = M.reports({ driverreports: rows }, { id: 'u-d1' }, crew);
  assert.deepStrictEqual(mine.map((r) => r.id), ['r2', 'r1']);
  const html = M.html(dctx({}, Object.assign({}, MECACHE, { driverreports: rows })), { ready: true });
  assert.ok(has(html, 'My reports') && has(html, 'Job card made') && has(html, 'Sent') && !has(html, 'Not mine'));
  assert.ok(!has(M.html(dctx(), { ready: true }), 'My reports'), 'hidden when there are none');
});

/* ------------------------------------------------------------------ 5. words, controls, floor */

/* ------------------------------------------------------------------ the first copy of the records is still arriving */

const NONE = {};
Object.keys(CACHE).forEach((s) => { NONE[s] = []; });

test('the Counter while the first copy is arriving: not "Nobody is waiting", not "No shelf has been counted yet", no match worked out of half the counts', () => {
  C._reset();
  const draws = (cache, o) => (over) => C.html(ctxFor('store', over, cache), Object.assign({ ready: true }, o));
  first.bothWays(draws(NONE), { whole: () => [W.t('ctNobody'), W.t('ctNoCountYet')] });
  first.bothWays(draws(CACHE), {
    drawn: () => ['Clutch Plate × 1', 'Coolant 5 L × 5', 'Brake Pad Set'],
    whole: () => [W.t('ctLeft', [3]), W.t('ctMatch', [50])]
  });
  /* more than fit: the way to all of them is there, and how many there are is not said of half */
  const lots = Object.assign({}, CACHE, {
    parts: [1, 2, 3, 4, 5, 6].map((n) => ({ id: 'low' + n, name: 'Low part ' + n, qty: 1, reorderLevel: 5 })),
    jobcards: Array.from({ length: 21 }, (x, n) => ({ id: 'w' + n, busId: 'b1', status: 'in-progress', partRequests: [{ id: 'w' + n + 'r', partId: 'low1', qty: 1, status: 'requested', requestedAt: NOW - 60000 }] }))
  });
  first.bothWays(draws(lots), { drawn: () => ['Low part 5'], whole: () => [W.t('seeAll') + ' 21', W.t('seeAll') + ' 6'] });
  ['ctMoreWaiting', 'ctLow'].forEach((act) => assert.ok(has(draws(lots)({ arriving: () => 'Loading' }), 'data-act="' + act + '"'), act));
  /* the search field says how many parts there are to find: the whole number, or none */
  const box = (over) => /placeholder="([^"]*)"/.exec(draws(CACHE)(over))[1];
  assert.deepStrictEqual([box({ arriving: () => 'Loading' }), box({})], [W.t('ctSearchAny'), W.t('ctSearchN', [4])]);
  first.bothWays(draws(CACHE, { query: 'gearbox' }), { whole: () => [W.t('ctNoResults', ['gearbox'])], silent: true });
  first.bothWays(draws(CACHE, { query: 'clutch' }), { drawn: () => ['Clutch Plate'], quiet: true });
});
test('the part sheet and the bills while the first copy is arriving: no "Nothing has moved yet", no figure of a month half here, no "No supplier bills yet"', () => {
  const sheet = (name, args, cache) => (over) => { const s = reg.sheets[name](args, ctxFor('store', over, cache)); return s.title + ' ' + (s.sub || '') + ' ' + s.body; };
  first.bothWays(sheet('part', { id: 'p1' }, Object.assign({}, NONE, { parts })), { whole: () => [W.t('ctNoHistory'), W.t('ctIssuedMonth') + ' 0'], drawn: () => ['Clutch Plate'] });
  first.bothWays(sheet('part', { id: 'p1' }, CACHE), { whole: () => [W.t('ctIssuedMonth') + ' 1'], drawn: () => [W.t('ctHistory')], quiet: true });
  first.bothWays(sheet('bills', undefined, NONE), { whole: () => [W.t('ctNoBills')], silent: true });
  first.bothWays(sheet('bills', undefined, CACHE), { drawn: () => ['Balaji Spares', 'Sharma Auto Electricals'], quiet: true });
});
test('Me while the first copy is arriving: a driver is not told that he has no bus tonight, nor that he missed the week; he can check in', () => {
  const draws = (cache) => (over) => M.html(dctx(over, cache), { ready: true });
  first.bothWays(draws(NONE), { whole: () => [W.t('meNoBus'), W.t('meDaysOf', [0])] });
  const week = [{ id: 'a1', userId: 'u-d1', type: 'in', at: at(8, 0, -1) }];
  first.bothWays(draws(Object.assign({}, MECACHE, { attendance: week })), { drawn: () => ['RJ14 PB 8117', 'Volvo 9600 Sleeper'], whole: () => [W.t('meDaysOf', [1])] });
  const early = draws(NONE)({ arriving: () => 'Loading' });
  assert.ok(has(early, 'data-act="meCheck"'), 'nobody at a gate waits for a sync');
  [W.t('meBusTonight'), W.t('meAttendance')].forEach((head) => assert.ok(first.words(early).indexOf(head + ' Loading') >= 0, 'beside ' + head + ': ' + first.words(early)));
});

test('every word the two files register has English and Hindi', () => {
  const all = global.W.all();
  const mine = Object.keys(all).filter((id) => /^(ct|me)[A-Z]/.test(id));
  assert.ok(mine.length > 90, 'found ' + mine.length + ' words: the prefix match is wrong or the files registered too little');
  assert.deepStrictEqual(mine.filter((id) => !all[id].en || !all[id].hi), []);
});
test('every control a cap names is a real cap, and is in the markup for a role that holds it', () => {
  const store = ctxFor('store');
  const screen = reg.screens.counter;
  const view = C.html(store, { ready: true });
  Object.keys(screen.controls).forEach((cap) => {
    assert.ok(Caps.PERMS[cap], cap + ' is not a capability');
    assert.strictEqual(screen.controls[cap].where, 'screen');
    assert.ok(control(view, screen.controls[cap].id), cap + ' -> ' + screen.controls[cap].id + ' is not in the Counter');
  });
  const sheetsView = { issue: reg.sheets.issue(undefined, store), part: reg.sheets.part({ id: 'p1' }, store),
    stockIn: reg.sheets.stockIn(undefined, store), bills: reg.sheets.bills(undefined, store) };
  Object.keys(sheetsView).forEach((name) => {
    const ctl = reg.controls[name] || {};
    const spec = sheetsView[name], markup = spec.body + (spec.actions || []).join('');
    Object.keys(ctl).forEach((cap) => {
      assert.ok(Caps.PERMS[cap], cap + ' is not a capability');
      assert.strictEqual(ctl[cap].where, 'sheet:' + name);
      assert.ok(Caps.capsOf('store').indexOf(cap) >= 0, 'the store holds ' + cap);
      if (cap === 'manageComponents') return;      // drawn only when the part has pieces: see the next check
      assert.ok(has(markup, 'data-control="' + ctl[cap].id + '"'), name + ': ' + ctl[cap].id);
    });
  });
  assert.ok(reg.controls.part.manageComponents && reg.controls.part.issuePart, 'the part sheet declares its two caps');
});
test('the part sheet draws pieces only to manageComponents, and only the ones that belong to the part', () => {
  const tyre = { id: 'c1', kind: 'tyre', label: 'Tyre FL', serial: 'JK-1', busId: 'b1', position: 'FL', state: 'in-service' };
  const cache = Object.assign({}, CACHE, { parts: parts.concat([{ id: 'p9', name: 'Tyre 10.00-20', qty: 4, unit: 'pc', reorderLevel: 2 }]), components: [tyre] });
  const withCap = reg.sheets.part({ id: 'p9' }, ctxFor('store', {}, cache));
  assert.ok(has(withCap.body, 'data-control="part-pieces"') && has(withCap.body, 'JK-1'));
  const without = reg.sheets.part({ id: 'p9' }, ctxFor('mechanic', {}, cache));
  assert.ok(!has(without.body, 'JK-1'));
  assert.ok(!has(reg.sheets.part({ id: 'p1' }, ctxFor('store', {}, cache)).body, 'JK-1'), 'a clutch plate is not a tyre');
});
test('a bill marked paid is the bill as it stands after the answer, not as its page was drawn', async () => {
  const drawn = Object.assign({}, purchases[0]), was = { dialog: Kit.dialog, toast: Kit.toast, DB: global.DB };
  let stored, asked = '', said = '';
  const ctx = ctxFor('store', {});
  Kit.toast = (t) => { said = t; };
  /* the answer takes a while: what `meanwhile` does to the record is done before it comes */
  const pay = async (meanwhile, c) => {
    stored = Object.assign({}, purchases[0]); said = '';
    global.DB = { get: async (st, id) => (st === 'purchases' && stored && stored.id === id ? Object.assign({}, stored) : null) };
    Kit.dialog = async (o) => { asked = o.body; meanwhile(); return true; };
    (c || ctx).writes.length = 0;
    return C.markPaid(drawn, c || ctx);
  };
  try {
    let r = await pay(() => { stored.billPhoto = '/uploads/late.jpg'; stored.amount = 4400; });
    assert.ok(/Balaji Spares/.test(asked) && /4,450/.test(asked), asked);
    const o = ctx.writes[0].obj;
    assert.deepStrictEqual([r, ctx.writes.length, o.billPhoto, o.amount, o.paymentStatus, o.paidBy, o.paidAt, o.billNo], [{ ok: true }, 1, '/uploads/late.jpg', 4400, 'paid', 'u-store', NOW, '2231'], 'the photo and the amount that came while it was asked');
    r = await pay(() => { stored.paymentStatus = 'paid'; stored.paidBy = 'u-own'; });
    assert.deepStrictEqual([r.ok, ctx.writes.length], [true, 0], 'paid by somebody else meanwhile: their name stays');
    r = await pay(() => { stored._deleted = true; });
    assert.deepStrictEqual([r.ok, ctx.writes.length], [true, 0], 'deleted meanwhile: not brought back');
    r = await pay(() => {}, ctxFor('store', { write: () => Promise.reject(new Error('full')) }));
    assert.ok(!r.ok && said === W.t('ctPaidFailed'), JSON.stringify([r, said]));
  } finally { Kit.dialog = was.dialog; Kit.toast = was.toast; global.DB = was.DB; }
});
test('the stylesheet reads tokens only, and neither file uses an emoji or a fixed hue', () => {
  const css = fs.readFileSync(path.join(NEXT, 'screens', 'counter.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'hex literal');
  assert.ok(!/rgba?\(/.test(css), 'rgb literal');
  ['counter.js', 'me.js', 'counter.css'].forEach((f) => {
    const src = fs.readFileSync(path.join(NEXT, 'screens', f), 'utf8');
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src.replace(/[✓]/g, '')), f + ' has an emoji');
  });
});

runAll();
