/* Tests for a supplier's bill in "Stock arrived": what a reading may put in the form (next/sheets/billread.js), what the
 * form says and saves (next/screens/counter.js, the sheets stockIn and ctItem), and a part's reorder level.
 * Run: node test_next_billread.js   (needs no browser; exits non-zero on any failure)
 *
 * The storekeeper photographs the bill, the server reads it, and he checks every line before he saves. The spec is
 * docs/v2/plan/saathi-next-parity-ui.md 5, 6 and 7; the checks named C are its table's. What this file holds:
 *   1. an answer: the bill of bill_ai.py; 429, 503, no answer and an answer that is no bill are told apart, and one with
 *      odd things in it neither throws nor draws NaN, undefined or [object Object]
 *   2. C6: what he typed himself stands, field by field; what he did not is filled in
 *   3. C7: a line is matched by the part's number, exactly, else by its name, exactly: v2's matchPart is the oracle. A
 *      line of a part he has added by hand is left out
 *   4. a second reading takes the place of the first, and leaves what he has touched since
 *   5. C9: the bill's amount is its total, not the sum; its words hold every line; gstin and readByAi as v2 keeps them; a
 *      new part has its unit, its level and its number, and is one record with its first stock on it
 *   6. the save: the counts of the moment, one transaction in the order new part, supplier, bill, parts, stock lines; a
 *      failed one writes nothing and keeps the form
 *   7. the sentences under the total: the sum against the bill, a bill entered already, what the reader found
 *   8. C10: an exact name is the first in the finder, and nothing offers to make it again
 *   9. C14, the phone's half: a level save sends the part as it stands with the level, and says that this is what it is
 *      about; the tile is a button for exactly the roles the server takes a part from
 *  10. every state of the reading in both languages; while the first copy is arriving nothing is read or called new
 * Env: NEXTBILL_ROOT  the tree whose next/ is under test, by default this one.
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const assert = require('assert');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTBILL_ROOT || __dirname);
const NEXT = path.join(ROOT, 'next'), V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
/* a check that waits for ever ends the process with nothing left to do, and that would read as a pass */
let on = '';
process.on('exit', () => { if (on) { console.log(' FAIL ' + on + '\n        it never came to an end'); process.exitCode = 1; } });
async function runAll() {
  for (const t of QUEUE) {
    on = t.name;
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  on = '';
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

global.W = require(path.join(NEXT, 'words.js'));
const WORDS = {};
const register = global.W.register;
global.W.register = function (o) { Object.assign(WORDS, o); return register.call(global.W, o); };
global.Icon = require(path.join(NEXT, 'icons.js'));
const toasts = [];
global.Kit = Object.assign({}, require(path.join(NEXT, 'kit.js')), { toast: (t) => toasts.push(t) });
global.fmt = require(path.join(V2, 'fmt.js'));
global.Caps = require(path.join(V2, 'caps.js'));
const V2Store = require(path.join(V2, 'screens', 'store.js'));
const reg = { sheets: {}, controls: {} };
global.App = { screen() {}, slot() {}, defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; } };
const B = global.NextBillRead = require(path.join(NEXT, 'sheets', 'billread.js'));
const C = require(path.join(NEXT, 'screens', 'counter.js'));
/* these words are app.js's; the frame is not loaded here */
register.call(global.W, { shCouldNot: { en: 'Could not load {0}', hi: '{0} लोड नहीं हुआ' }, shSavedPhone: { en: 'Saved on this phone', hi: 'इस फ़ोन में दर्ज' } });

const first = require('./next_first_copy.js');
const DAY = 86400000, NOW = new Date(2026, 11, 7, 12, 0).getTime();
const same = (a, b, m) => assert.deepStrictEqual(a, b, m);

/* ------------------------------------------------------------------ fixture */

const PARTS = [
  { id: 'p0', name: 'Fan Belt', partNo: 'GONE-1', qty: 1, unit: 'pc', _deleted: true },
  { id: 'p1', name: 'Clutch Plate', partNo: 'CLU-1005', category: 'x', qty: 6, unit: 'pc', reorderLevel: 4, unitCost: 5200 },
  { id: 'p2', name: 'Coolant 5 L', partNo: '', qty: 0, unit: 'L', reorderLevel: 0, unitCost: 210 },
  { id: 'p3', name: 'Brake Pad Set', partNo: 'BRA-1001', qty: 3, unit: 'set', reorderLevel: 4, unitCost: 1800 },
  { id: 'p4', name: 'BRA-1001', partNo: '', qty: 3, unit: 'pc', unitCost: 5 }        // a part called what another is numbered
];
const VENDORS = [{ id: 'v1', name: 'Test Electricals', gstin: '08AAACT1234K1Z5' }, { id: 'v2', name: 'Test Spares' }];
const LINE = (name, o) => Object.assign({ name, partNo: '', hsn: '', qty: null, unit: '', rate: null, amount: null, gstPct: null }, o);
const BILL = (o) => Object.assign({ supplier: 'Test Traders', gstin: '08AAACS1234K1Z5', billNo: 'T-77', date: '2026-12-05', lines: [
  LINE('Clutch plate assy', { partNo: 'clu-1005', qty: 2, unit: 'NOS', rate: 4350, amount: 8700 }),
  LINE('coolant 5 l', { qty: 3, unit: 'LTR', rate: 200, amount: 600 }),
  LINE('Relay 24V', { partNo: 'RLY-24', qty: 4, unit: 'PCS', rate: 250, amount: 1000 }),
  LINE('Freight', { qty: 1, rate: 600, amount: 600 })
], subtotal: 10900, gst: 1962, roundOff: 0, total: 12862, handwritten: false, legible: 'good', notes: '' }, o);
const ANSWER = (bill, checks) => B.answer({ ok: true, bill: bill || BILL(), checks: checks || [], model: 'm-1' });
let n = 0;
const uid = () => 'u' + (++n);
function draft(o) { return Object.assign(C.newDraft(NOW), { photo: 'data:image/jpeg;base64,xx' }, o); }
function filled(o, bill, checks) { const st = draft(o); st.changed = B.fill(st, ANSWER(bill, checks), PARTS, VENDORS, uid); return st; }
const CACHE = { parts: PARTS, vendors: VENDORS, ledger: [], purchases: [], components: [], jobcards: [] };
function ctxFor(role, over, cache) {
  const c = cache || CACHE;
  return Object.assign({ user: { id: 'u-store', role }, can: (cap) => Caps.can(role, cap), now: () => NOW, rows: (s) => c[s] || [], load: () => Promise.resolve(), redraw() {},
    write: () => Promise.resolve(), open() {} }, over);
}
const stock = (st, o, cache) => C.stockBody(st, cache || CACHE, NOW, o || {});
const clean = (html, why) => assert.ok(!/NaN|undefined|\[object|Invalid|null/.test(first.words(html)), why + ': ' + first.words(html));
async function hindi(fn) { W.setLang('hi'); try { return await fn(); } finally { W.setLang('en'); } }

/* ------------------------------------------------------------------ 1. the answer */

test('an answer: a bill, the day\'s limit, and everything else could not be read', () => {
  same(B.answer({ error: 'x', status: 429 }), { limit: true });
  [{ error: 'x', status: 503 }, { error: 'x', status: 422 }, { error: 'No connection to the server' }, null, undefined, 'a page', {}, { ok: true }, { ok: true, bill: null },
    { ok: true, bill: 'text' }, { ok: true, bill: {} }, { ok: true, bill: { lines: [], total: null } }, { ok: true, bill: { lines: 'none', supplier: {} } }]
    .forEach((x) => same(B.answer(x), { failed: true }, JSON.stringify(x)));
  const r = ANSWER();
  same([r.ok, r.bill.supplier, r.bill.lines.length, r.bill.total, r.model], [true, 'Test Traders', 4, 12862, 'm-1']);
});
test('read(): what the network throws, and an answer that never comes, are "could not be read"; it never throws', async () => {
  const was = global.Sync, realSet = global.setTimeout;
  try {
    global.Sync = { aiBill: () => { throw new Error('x'); } };
    same(await B.read('p'), { failed: true });
    global.Sync = { aiBill: () => Promise.reject(new Error('x')) };
    same(await B.read('p'), { failed: true });
    let waited = 0;
    global.setTimeout = (fn, ms) => { waited = ms; return realSet(fn, 5); };
    global.Sync = { aiBill: () => new Promise(() => {}) };
    same(await B.read('p'), { failed: true });
    assert.strictEqual(waited, B.WAIT_MS);
    assert.ok(waited > 50000 && waited <= 180000, 'longer than the server gives its reader, and an end to it');
  } finally { global.Sync = was; global.setTimeout = realSet; }
});
test('odd things in an answer are neither thrown on nor drawn', async () => {
  const odd = BILL({ supplier: { a: 1 }, gstin: 7, billNo: 0, date: '2026-13-45', total: 'lots', subtotal: {}, lines: [null, 'x', 5, {}, LINE('', { qty: 1 }), LINE({ x: 1 }),
    LINE('Odd <b>one</b>', { qty: 'two', rate: {}, amount: [], unit: 5, partNo: {} }), LINE('Clutch Plate', { qty: 2.4, rate: '4,350.50' }), LINE('Half', { qty: -3, rate: -1, amount: NaN })] });
  const checks = [null, 4, {}, { what: 'qty x rate' }, { what: 'qty x rate', line: 99, expected: 1, written: 2 }, { what: 'qty x rate', line: 0, expected: 1, written: 2 },
    { what: 'lines vs subtotal', expected: null, written: 5 }, { what: 'something new', expected: 1, written: 2 }];
  for (const lang of ['en', 'hi']) {
    W.setLang(lang);
    const st = filled({}, odd, checks), body = stock(st);
    clean(body, lang);
    assert.ok(body.indexOf('<b>one') < 0, 'the bill\'s words are text');
    same(st.items.map((i) => [i.partId, i.qty, i.rate]), [['p1', 2, 4350.5]]);
    same(st.date, '2026-12-07', 'a day there is not leaves the date');
    same(B.checkLines(st.read), []);
    const w = C.receiveWrites(Object.assign({}, st, { total: '100' }), PARTS, VENDORS, null, NOW);
    assert.ok(!/NaN|undefined|\[object/.test(JSON.stringify(w)), JSON.stringify(w));
  }
  W.setLang('en');
  clean(stock(draft({ items: [{ key: 'k', partId: 'no-such', qty: 1, rate: 5 }], lines: [{ key: 'l', at: 0, text: 'x', qty: null, rate: null, amount: null }] }), {},
    { parts: [null, { id: 'z' }], vendors: [null, {}], purchases: [null, {}] }), 'odd records');
});

/* ------------------------------------------------------------------ 2. what a reading fills in */

test('C6 what he typed himself is never replaced, field by field; what he did not is filled in', () => {
  const st = filled({});
  same([st.supplier, st.newSupplier, st.gstin, st.billNo, st.date, st.total, st.totalBy], ['', 'Test Traders', '08AAACS1234K1Z5', 'T-77', '2026-12-05', '12862', 'read']);
  const typed = { supplier: ['newSupplier', 'My Own'], billNo: ['billNo', 'mine-1'], date: ['date', '2026-12-01'] };
  Object.keys(typed).forEach((k) => {
    const [field, v] = typed[k], one = filled({ typed: { [k]: true }, [field]: v });
    assert.strictEqual(one[field], v, k + ' was replaced');
    if (k !== 'supplier') assert.strictEqual(one.newSupplier, 'Test Traders', 'the others are filled');
    if (k !== 'billNo') assert.strictEqual(one.billNo, 'T-77', 'the others are filled');
  });
  const picked = filled({ typed: { supplier: true }, supplier: 'Test Spares' });
  same([picked.supplier, picked.newSupplier], ['Test Spares', ''], 'a supplier he chose from the list');
  assert.strictEqual(filled({ totalBy: 'own', total: '999' }).total, '999', 'the total');
  const emptied = filled({ typed: { billNo: true }, billNo: ' ', totalBy: 'own', total: '' });
  same([emptied.billNo, emptied.total], ['T-77', '12862'], 'a field he emptied again is empty');
  same([st.changed.supplier, st.changed.bill, st.changed.items, st.changed.lines, st.changed.total], [true, true, true, true, true]);
  const kept = filled({ typed: { supplier: true, billNo: true, date: true }, supplier: 'Test Spares', billNo: '1', date: '2026-12-01', totalBy: 'own', total: '5' }, BILL({ gstin: '', lines: [] }));
  same(kept.changed, {}, 'a group nothing was put in does not fade in');
});
test('the supplier: by name whatever its case, else by its GSTIN; no total read leaves the field empty, not the sum', () => {
  same([filled({}, BILL({ supplier: ' test spares ' })).supplier, filled({}, BILL({ supplier: 'Tst Elctricls', gstin: '08aaact1234k1z5' })).supplier], ['Test Spares', 'Test Electricals']);
  same(filled({}, BILL({ supplier: 'Test Spares', gstin: '08AAACT1234K1Z5' })).supplier, 'Test Spares', 'the name before the number');
  /* Two shops of one name: the one with the bill's number, the one that was picked, and without either the first. */
  const TWO = VENDORS.concat([{ id: 'v3', name: 'Test Spares', gstin: '08AAACU1234K1Z5' }]), shop = (st, vendors) => C.receiveWrites(st, PARTS, vendors || TWO, { id: 'u-store' }, NOW);
  const read2 = C.newDraft(NOW);
  B.fill(read2, ANSWER(BILL({ supplier: 'Test Spares', gstin: '08AAACU1234K1Z5' })), PARTS, TWO, uid);
  same([read2.supplier, read2.supplierId, shop(read2).purchase.vendorId], ['Test Spares', 'v3', 'v3'], 'the number says which');
  B.fill(read2, ANSWER(BILL({ supplier: 'Test Spares', gstin: '' })), PARTS, TWO, uid);
  same([read2.supplierId, shop(read2).purchase.vendorId], ['v2', 'v2'], 'no number: the first of them');
  const by = (more) => { const w = shop(Object.assign(C.newDraft(NOW), { supplier: 'Test Spares' }, more)); return [w.purchase.vendorId, w.vendor]; };
  same([by({ supplierId: 'v3' }), by({ gstin: '08aaacu1234k1z5' }), by({})], [['v3', null], ['v3', null], ['v2', null]], 'picked, by its number, and neither');
  same(shop(Object.assign(C.newDraft(NOW), { supplier: 'Test Spares', supplierId: 'v3' }), TWO.map((v) => (v.id === 'v3' ? Object.assign({}, v, { name: 'Test Spares 2' }) : v))).purchase.vendorId, 'v3', 'renamed since it was picked');
  const st = filled({}, BILL({ total: null }), [{ what: 'no total read' }]);
  same([st.total, C.totalOf(st), C.receiveReady(st).hint], ['', '', 'Type the bill total.']);
  assert.ok(first.words(stock(st)).indexOf('No total could be read. Type the bill\'s total.') > 0);
  assert.strictEqual(filled({}, BILL({ total: 14868.5 })).total, '14868.50');
});
test('C7 a line is matched by its number, then by its exact name, as v2 does; nearly is not matched', () => {
  const ix = B.index(PARTS);
  const want = [[LINE('Fan Belt'), null], [LINE('x', { partNo: 'GONE-1' }), null], [LINE('Brake Pad Set', { partNo: 'CLU-1005' }), 'p1'], [LINE('x', { partNo: ' bra-1001 ' }), 'p3'],
    [LINE('BRA-1001'), 'p4'], [LINE(' clutch PLATE '), 'p1'], [LINE('Clutch Plate', { partNo: 'NOT-HERE' }), 'p1'], [LINE('Clutch Plates'), null], [LINE('Clutch'), null], [LINE('Freight'), null]];
  want.forEach(([ln, id]) => {
    const got = B.matchPart(ln, ix), v2 = V2Store.matchPart(ln, PARTS);
    assert.strictEqual(got ? got.id : null, id, JSON.stringify([ln.name, ln.partNo]));
    assert.strictEqual(v2 ? v2.id : null, id, 'v2: ' + ln.name);
  });
  const st = filled({});
  same(st.items.map((i) => [i.partId, i.qty, i.rate]), [['p1', 2, 4350], ['p2', 3, 200]]);
  same(st.lines.map((l) => [l.text, l.partNo, l.qty, l.rate]), [['Relay 24V', 'RLY-24', 4, 250], ['Freight', '', 1, 600]]);
});
test('C7 a line of a part he has added by hand is left out, and his own stands as he typed it', () => {
  const mine = { key: 'k1', partId: 'p1', qty: 5, rate: 10, line: null };
  const st = filled({ items: [mine] });
  same(st.items.map((i) => [i.partId, i.qty, i.rate]), [['p1', 5, 10], ['p2', 3, 200]]);
  /* a line he said himself what it is: neither unmatched again, nor on the bill twice */
  const said = filled({ newParts: [{ key: 'n1', name: 'Relay 24V', unit: 'pc', level: '2', partNo: 'RLY-24' }], items: [{ key: 'k1', newKey: 'n1', qty: 4, rate: 250, line: { key: 'l', at: 2, text: 'Relay 24V' } }] });
  same(said.lines.map((l) => l.text), ['Freight']);
  same(said.items.length, 3);
  const off = filled({ newParts: [{ key: 'n1', name: 'Relay 24V', unit: 'pc', level: '2', partNo: '' }] });
  same(off.lines.map((l) => l.text), ['Relay 24V', 'Freight'], 'a new part whose item was removed again takes no line off the bill');
});
test('an item finished after a reading landed under it counts once: what the reading put there for the same part goes', () => {
  const st = filled({}), done = (o) => Object.assign({ key: 'mine', partId: null, newKey: null, qty: 1, rate: 90, line: null }, o);
  B.settle(st, done({ partId: 'p1' }), null);                                                  // "Add an item", and the part is on the bill by now
  same([st.items.map((i) => i.partId), st.lines.length], [['p2'], 2]);
  B.settle(st, done({ key: st.items[0].key, partId: 'p2' }), null);
  same(st.items.map((i) => i.partId), ['p2'], 'the reading\'s own item, opened and finished, is that item');
  st.items.push({ key: 'his', partId: 'p3', qty: 1, rate: 1, line: null });
  B.settle(st, done({ partId: 'p3' }), null);
  same(st.items.map((i) => i.partId), ['p2', 'p3'], 'two items he typed himself are two');
  B.settle(st, done({ newKey: 'n1' }), { key: 'n1', name: 'relay 24v ' });
  same([st.items.map((i) => i.partId), st.lines.map((l) => l.text)], [['p2', 'p3'], ['Freight']], 'a part he made is not listed as matched to none');
});
test('a second photo of another bill: nothing the first reading filled in stays, unless he typed it', () => {
  const other = BILL({ supplier: 'Test Spares', gstin: '', billNo: '', date: '', total: 400, lines: [LINE('Clutch Plate', { qty: 1, rate: 400 })] });
  const form = (st) => [st.supplier, st.newSupplier, st.gstin, st.billNo, st.date, st.total];
  const st = filled({});
  same(form(st), ['', 'Test Traders', '08AAACS1234K1Z5', 'T-77', '2026-12-05', '12862']);
  same(B.fill(st, ANSWER(other), PARTS, VENDORS, uid), { supplier: true, bill: true, total: true, items: true, lines: true });
  same(form(st), ['Test Spares', '', '', '', '2026-12-07', '400'], 'the number, the day and the GSTIN of the first bill were saved with the second');
  B.fill(st, ANSWER(BILL({ supplier: '', gstin: '' })), PARTS, VENDORS, uid);
  same(form(st), ['', '', '', 'T-77', '2026-12-05', '12862'], 'nor its supplier');
  const his = filled({ typed: { supplier: true, billNo: true, date: true }, newSupplier: 'My Own', billNo: 'mine-1', date: '2026-12-01' });
  B.fill(his, ANSWER(other), PARTS, VENDORS, uid);
  same(form(his), ['', 'My Own', '', 'mine-1', '2026-12-01', '400']);
});
test('a day that has not come yet was misread: the bill has today\'s; one he typed is said to be ahead', () => {
  ['2026-12-08', '2027-12-05', '2062-12-05'].forEach((d) => same(filled({}, BILL({ date: d })).date, '2026-12-07', d));
  same(filled({}, BILL({ date: '2026-12-07' })).date, '2026-12-07');
  const st = draft({ date: '2026-12-08' });
  assert.strictEqual(said(st), 'This date has not come yet.');
  st.date = '2026-12-07';
  assert.strictEqual(said(st), '');
  assert.ok(/id="ct-bill-date" type="date" max="2026-12-07"/.test(stock(st)));
});
test('a second reading takes the place of the first, and leaves what he has touched since and what is open', () => {
  const st = filled({});
  st.items[0] = { key: st.items[0].key, partId: 'p1', qty: 7, rate: 1, line: null };        // opened, changed and Done
  B.fill(st, ANSWER(), PARTS, VENDORS, uid);
  same(st.items.map((i) => [i.partId, i.qty]), [['p1', 7], ['p2', 3]]);
  same(st.lines.map((l) => l.text), ['Relay 24V', 'Freight']);
  B.fill(st, ANSWER(BILL({ lines: [LINE('Coolant 5 L', { qty: 9, rate: 210 }), LINE('Freight', { qty: 1, rate: 600 })] })), PARTS, VENDORS, uid);
  same([st.items.map((i) => [i.partId, i.qty]), st.lines.map((l) => l.text)], [[['p1', 7], ['p2', 9]], ['Freight']], 'what the first one read and nobody touched is gone');
  B.fill(st, ANSWER(), PARTS, VENDORS, uid);
  st.openKey = st.items[1].key;
  const l = st.lines[0].key;
  B.fill(st, ANSWER(), PARTS, VENDORS, uid);
  same(st.items[1].key, st.openKey, 'the open item is the same one');
  st.openKey = l; st.lines[0].key = l;
  B.fill(st, ANSWER(), PARTS, VENDORS, uid);
  same(st.lines.filter((x) => x.text === 'Relay 24V').map((x) => x.key), [l], 'the open line is there once');
});

/* ------------------------------------------------------------------ 3. what is saved */

const strip = (w) => JSON.parse(JSON.stringify(w, (k, v) => (k === 'id' && /^(pur|l|p|vend)-/.test(String(v)) ? 'X' : v)));
test('C9 the amount is the bill\'s total, its words hold every line, and gstin and readByAi are kept as v2 keeps them', () => {
  const st = filled({});
  const w = C.receiveWrites(Object.assign({}, st, { total: C.totalOf(st) }), PARTS, VENDORS, { id: 'u-store' }, NOW);
  assert.strictEqual(w.purchase.amount, 12862, 'not the sum of the lines (' + C.sumOf(st) + ')');
  assert.strictEqual(w.purchase.items, 'Clutch Plate ×2, Coolant 5 L ×3, Relay 24V ×4, Freight ×1');
  same(w.purchase.lines, [{ partId: 'p1', qty: 2, cost: 4350 }, { partId: 'p2', qty: 3, cost: 200 }], 'only what is stock');
  const read = { lines: BILL().lines, subtotal: 10900, total: 12862, model: 'm-1' };
  same([w.purchase.gstin, w.purchase.readByAi], ['08AAACS1234K1Z5', read]);
  same([w.vendor.name, w.vendor.gstin], ['Test Traders', '08AAACS1234K1Z5']);
  const v2 = V2Store.receiveWrites({ supplier: 'Test Traders', billNo: 'T-77', gstin: '08AAACS1234K1Z5', total: 12862, model: 'm-1', read, paid: 'pending',
    lines: [{ partId: 'p1', qty: '2', rate: '4350' }, { partId: 'p2', qty: '3', rate: '200' }] }, PARTS, VENDORS, { id: 'u-store' }, NOW);
  same(Object.keys(w.purchase).sort(), Object.keys(v2.purchase).sort(), 'the bill\'s fields');
  same(strip(w.vendor), strip(v2.vendor)); same(strip(w.parts), strip(v2.parts)); same(strip(w.ledger), strip(v2.ledger));
  same([v2.purchase.gstin, v2.purchase.readByAi], [w.purchase.gstin, w.purchase.readByAi]);
  const byHand = C.receiveWrites({ supplier: 'Test Spares', total: '500.50', items: [{ partId: 'p1', qty: 1, rate: 10 }] }, PARTS, VENDORS, { id: 'u' }, NOW).purchase;
  assert.ok(!('readByAi' in byHand) && !('gstin' in byHand) && byHand.amount === 500.5, 'a bill typed by hand has nothing of a reading');
});
test('C9 a new part has its unit, its level and its number, and is one record with its first stock and price on it', () => {
  const d = { supplier: 'Test Spares', total: 1250, newParts: [{ key: 'n1', name: ' Relay 24V ', unit: 'set', level: '3', partNo: 'RLY-24' }, { key: 'n2', name: 'Never Used', unit: 'pc', level: '2' }],
    items: [{ newKey: 'n1', qty: 4, rate: 250 }, { newKey: 'n1', qty: 1, rate: 250 }] };
  const w = C.receiveWrites(d, PARTS, VENDORS, { id: 'u' }, NOW);
  same(w.parts.length, 1); same(w.made, [w.parts[0].id], 'made once, and only what is on the bill');
  same(strip(w.parts[0]), { id: 'X', name: 'Relay 24V', partNo: 'RLY-24', category: '', unit: 'set', unitCost: 250, reorderLevel: 3, qty: 5, updatedAt: NOW });
  same(w.ledger.map((l) => [l.partId, l.type, l.qty]), [[w.parts[0].id, 'in', 4], [w.parts[0].id, 'in', 1]]);
  const there = C.receiveWrites(Object.assign({}, d, { newParts: [{ key: 'n1', name: 'clutch  plate', unit: 'pc', level: '2' }] }), PARTS, VENDORS, { id: 'u' }, NOW);
  same([there.made, there.parts[0].id, there.parts[0].qty, there.parts[0].reorderLevel], [[], 'p1', 11, 4], 'a colleague has made that part meanwhile: it is that one');
  const gone = C.receiveWrites({ supplier: 'S', total: 10, items: [{ partId: 'p0', name: 'Fan Belt', qty: 2, rate: 5 }] }, PARTS, VENDORS, { id: 'u' }, NOW);
  same([gone.parts, gone.ledger, gone.purchase.items], [[], [], 'Fan Belt ×2'], 'a part deleted since: its words stay on the bill');
});
test('the save: the counts of this moment, one transaction in order, and the toast; a failed one writes nothing', async () => {
  const st = filled({}), old = { DB: global.DB, Sync: global.Sync, nav: global.navigator };
  st.newParts = [{ key: 'n1', name: 'Relay 24V', unit: 'pc', level: '2', partNo: 'RLY-24' }];
  const relay = st.lines.shift();
  st.items.push({ key: 'k9', newKey: 'n1', qty: 4, rate: 250, line: relay });
  const puts = [], queued = [];
  const now = PARTS.map((p) => (p.id === 'p1' ? Object.assign({}, p, { qty: 5 }) : p));         // one went out since the screen was drawn
  global.Sync = { queuePhoto: (...a) => queued.push(a.slice(0, 3)) };
  try {
    global.DB = { all: (s) => Promise.resolve(s === 'parts' ? now : VENDORS), putMany: (e) => { puts.push(e); return Promise.resolve(); } };
    toasts.length = 0;
    const r = await C.saveReceive(st, ctxFor('store'));
    assert.ok(r.ok); assert.strictEqual(puts.length, 1, 'one transaction');
    /* CHANGED ON PURPOSE (small rules R4): the lines first and the parts last, so that a part is never stamped before the
       lines its number is made of */
    const ORDER = ['ledger', 'ledger', 'ledger', 'vendors', 'purchases', 'parts', 'parts', 'parts'];
    same(puts[0].map((e) => e.store), ORDER);
    same(puts[0].filter((e) => e.store === 'parts').map((e) => [e.obj.name, e.obj.qty]), [['Clutch Plate', 7], ['Coolant 5 L', 3], ['Relay 24V', 4]]);
    const bill = puts[0][4].obj;
    same([bill.billPhoto, bill.by], [st.photo, 'u-store']);
    same(queued, [['purchases', bill.id, 'billPhoto']]);
    same(toasts, ['Bill saved. 3 parts added to the book.']);

    global.DB.putMany = () => Promise.reject(new Error('full'));
    toasts.length = 0; queued.length = 0;
    const before = JSON.stringify(st);
    same(await C.saveReceive(st, ctxFor('store')), { ok: false });
    same([toasts, queued, JSON.stringify(st) === before], [['Not saved. Nothing was added to the book. Try again.'], [], true]);

    global.Sync.info = () => ({ status: 'offline' });
    global.DB.putMany = () => Promise.resolve();
    toasts.length = 0;
    await C.saveReceive(st, ctxFor('store'));
    same(toasts, ['Saved on this phone']);

    /* a build whose database has no such call: one after another, in the same order */
    delete global.DB;
    const one = [];
    await C.saveReceive(st, ctxFor('store', { write: (s) => { one.push(s); return Promise.resolve(); } }));
    same(one, ORDER);
  } finally { global.DB = old.DB; global.Sync = old.Sync; if (!global.DB) delete global.DB; }
});

/* ------------------------------------------------------------------ 4. what the form says */

const said = (st, cache) => first.words(C.warnings(st, cache || CACHE, NOW));
test('the total follows the items until it is his; the sum is held against it, or against the subtotal that was read', () => {
  const st = draft({ items: [{ key: 'a', partId: 'p1', qty: 2, rate: 4350 }], lines: [{ key: 'l', at: 1, text: 'Freight', qty: 1, rate: 600 }] });
  same([C.totalOf(st), said(st)], ['9300', '']);
  st.totalBy = 'own';
  [['9300', ''], ['8860', ''], ['8850', 'The items add up to ₹9,300. The bill total is ₹8,850.'], ['9790', 'The items add up to ₹9,300. The bill total is ₹9,790.'], ['9780', ''], ['', ''], ['x', '']]
    .forEach(([v, w]) => { st.total = v; assert.strictEqual(said(st), w, 'total ' + v); });
  const small = draft({ items: [{ key: 'a', partId: 'p1', qty: 1, rate: 100 }], totalBy: 'own', total: '150' });
  assert.strictEqual(said(small), '', 'fifty rupees is not said');
  small.total = '151';
  assert.strictEqual(said(small), 'The items add up to ₹100. The bill total is ₹151.');
  assert.strictEqual(said(filled({})), '', 'before tax against the subtotal, not against the total');
  assert.strictEqual(said(filled({}, BILL({ subtotal: 9000 }))), 'The items add up to ₹10,900. The bill\'s subtotal is ₹9,000.');
});
test('a bill of this supplier with this number, entered already, is said with its day; it refuses nothing', () => {
  const bills = (o) => ({ vendors: VENDORS, purchases: [Object.assign({ id: 'b1', supplier: 'Test Spares', vendorId: 'v2', billNo: ' ab-12', at: NOW - 3 * DAY }, o)] });
  const st = draft({ supplier: 'Test Spares', billNo: 'AB-12 ' }), line = 'This supplier\'s bill AB-12 was already entered on ';
  assert.strictEqual(said(st, bills()), line + '4 Dec.');
  assert.strictEqual(said(st, bills({ vendorId: null, supplier: ' TEST  spares' })), line + '4 Dec.', 'by the name on it');
  assert.strictEqual(said(st, bills({ supplier: 'Renamed Since' })), line + '4 Dec.', 'by the supplier\'s record');
  assert.ok(/2025/.test(said(st, bills({ at: NOW - 365 * DAY }))), 'another year is said');
  assert.strictEqual(said(st, bills({ at: 'x' })), line + '–.');
  [{ _deleted: true }, { billNo: 'AB-1' }, { vendorId: 'v1', supplier: 'Test Electricals' }].forEach((o) => assert.strictEqual(said(st, bills(o)), '', JSON.stringify(o)));
  st.billNo = '';
  assert.strictEqual(said(st, bills({ billNo: '' })), '', 'two bills with no number are not the same bill');
  st.billNo = 'AB-12'; Object.assign(st, { items: [{ key: 'a', partId: 'p1', qty: 1, rate: 10 }] });
  assert.ok(C.receiveReady(st).ok);
});
test('what the reader found does not add up is a sentence each, in both languages', async () => {
  const checks = [{ what: 'qty x rate', line: 1, expected: 600, written: 660 }, { what: 'lines vs subtotal', expected: 10900, written: 10000 }, { what: 'subtotal + GST vs total', expected: 12862, written: 12000 }, { what: 'no total read' }];
  const rd = filled({}, null, checks).read;
  same(B.checkLines(rd), ['Line 2: 3 × ₹200 is ₹600, but the bill says ₹660.', 'The lines add up to ₹10,900. The bill\'s subtotal says ₹10,000.',
    'Subtotal and GST make ₹12,862. The bill\'s total says ₹12,000.', 'No total could be read. Type the bill\'s total.']);
  await hindi(() => { const l = B.checkLines(rd); assert.ok(l.length === 4 && l.every((x) => /[\u0900-\u097f]/.test(x) && !/\{\d\}/.test(x)), l.join(' ')); });
});
test('C10 an exact name stands first in the finder; the parts made on this bill are found in it too', () => {
  const many = []; for (let i = 0; i < 60; i++) many.push({ id: 'm' + i, name: 'Relay 24V kind ' + i, qty: 1, unit: 'pc' });
  const cache = { parts: many.concat([{ id: 'exact', name: 'Relay 24V', qty: 1, unit: 'pc' }]), ledger: [] };
  ['relay 24v', ' Relay  24V '].forEach((q) => assert.strictEqual(C.partFinder(cache, []).find(q).rows[0].id, 'exact', q));
  const rows = C.partFinder(cache, [{ key: 'n1', name: 'Relay holder' }]).find('relay h').rows;
  assert.strictEqual(rows[0].id, 'n1');
  assert.ok(/New part/.test(rows[0].title.html));
});

/* ------------------------------------------------------------------ 5. the level of a part */

test('C14 a level save sends the part as it stands now with the level, says that this is what it is about, and nothing else', async () => {
  const wrote = [], was = global.DB, live = Object.assign({}, PARTS[1], { qty: 5, note: 'x' });
  global.DB = { get: (s, id) => Promise.resolve(s === 'parts' && id === 'p1' ? Object.assign({}, live) : undefined) };
  try {
    await C.saveLevel('p1', 9, ctxFor('store', { write: (...a) => { wrote.push(a); return Promise.resolve(); } }));
    same(wrote, [['parts', Object.assign({}, live, { reorderLevel: 9 }), 'levelAt']]);
    await assert.rejects(C.saveLevel('gone', 9, ctxFor('store')), 'a part deleted since is not made again');
  } finally { if (was) global.DB = was; else delete global.DB; }
});
test('the level\'s tile is a button for the roles the server takes a part from, and only to be read for the others', () => {
  const server = require('./next_server_roles.js')(['parts']);
  server.roles.filter((r) => Caps.can(r, 'viewStore') || Caps.can(r, 'receiveStock')).forEach((role) => {
    const body = reg.sheets.part({ id: 'p1' }, ctxFor(role)).body, may = body.indexOf('data-act="ctLevel"') > 0;
    assert.strictEqual(may, Caps.can(role, 'receiveStock'), role);
    if (may) assert.ok(server.takes(role, ['parts']), role + ' is offered a save the server refuses');
    assert.ok(first.words(body).indexOf(may ? 'Reorder at 4 Change' : 'Reorder at 4') >= 0, role + ': ' + first.words(body));
  });
  assert.ok(first.words(reg.sheets.part({ id: 'p2' }, ctxFor('store')).body).indexOf('Reorder at Not set Set') >= 0);
  assert.ok(reg.controls.part.receiveStock.id === 'part-level' && reg.sheets.part({ id: 'p1' }, ctxFor('store')).body.indexOf('data-control="part-level"') > 0);
});

/* ------------------------------------------------------------------ 6. the states of a reading */

test('the reading\'s block: its words and its button in every state, in both languages', async () => {
  const was = global.Sync, T0 = NOW - 12400;
  let status = 'idle';
  global.Sync = { aiBill() {}, info: () => ({ status }) };
  const at = (rd, coming) => { const st = draft({ rd: { state: rd, since: T0 } }), h = B.blockHtml(st, NOW, coming || ''); return [first.words(h), /data-control="stockin-read"/.test(h)]; };
  try {
    same(B.blockHtml(draft({ photo: '' }), NOW, ''), '');
    const en = { idle: ['Read the bill', true], reading: ['Reading the bill · 12 s You can keep typing.', false], read: ['Read by Claude. Check every line.', false],
      failed: ['The bill could not be read. Enter it by hand. Read it again', true], limit: ['Today\'s bill readings are used up. Enter the bill by hand.', false] };
    Object.keys(en).forEach((k) => same(at(k), en[k], k));
    same(at('idle', 'Loading'), ['Loading', false], 'a line whose part has not come yet would be called unmatched');
    await hindi(() => Object.keys(en).forEach((k) => { const [w, b] = at(k); assert.ok(/[\u0900-\u097f]/.test(w) && b === en[k][1], k + ': ' + w); }));
    status = 'offline';
    same([at('idle'), at('failed'), at('read')], [['Reading the bill needs a connection. Enter it by hand.', false], ['Reading the bill needs a connection. Enter it by hand.', false], en.read]);
    global.Sync = { info: () => ({ status: 'idle' }) };
    same(at('idle'), ['', false], 'an older engine has no reader');
  } finally { global.Sync = was; }
});
test('the form in both languages: what has come is drawn while the first copy is arriving, and nobody is called new', () => {
  const was = global.Sync;
  global.Sync = { aiBill() {}, info: () => ({ status: 'idle' }) };
  try {
    first.bothWays((over) => stock(draft({ newSupplier: 'Test Traders', items: [{ key: 'a', partId: 'p1', qty: 2, rate: 4350 }], lines: [{ key: 'l', at: 1, text: 'Freight', qty: 1, rate: 600 }] }), { coming: over.arriving() }),
      { whole: () => [W.t('brNewSupplier'), W.t('brRead')], drawn: () => ['Clutch Plate', 'Freight', '₹8,700', W.t('brUnmatchedFoot')] });
  } finally { global.Sync = was; }
  const failed = first.words(stock(draft({}), { failed: true }));
  assert.ok(failed.indexOf('Could not load the parts and suppliers Tap to try again') >= 0, failed);
  const st = filled({}); st.newParts = [{ key: 'n1', name: 'Relay 24V' }]; st.items.push({ key: 'k', newKey: 'n1', qty: 4, rate: 0 });
  const w = first.words(stock(st));
  ['Clutch Plate × 2 · ₹4,350 each ₹8,700', 'New part Relay 24V × 4 · – each –', 'Not matched to a part Relay 24V × 4 · ₹1,000 Choose', 'GSTIN 08AAACS1234K1Z5'].forEach((s) => assert.ok(w.indexOf(s) >= 0, s + ' in: ' + w));
});
test('every br and ct word has English and Hindi, the figures in both, and no emoji', () => {
  const mine = Object.keys(WORDS).filter((k) => /^(br|ct)[A-Z]/.test(k));
  assert.ok(mine.filter((k) => /^br/.test(k)).length === 17, 'the br words');
  mine.forEach((k) => {
    const { en, hi } = WORDS[k], holes = (s) => (s.match(/\{\d\}/g) || []).sort().join('');
    assert.ok(en && hi && holes(en) === holes(hi), k);
    assert.ok(k === 'brGstin' || k === 'ctShelfName' || /[\u0900-\u097f]/.test(hi), k + ' is not Hindi: ' + hi);
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(en + hi), k);
  });
});

runAll();
