/* Tests for next/sheets/suppliers.js: the sheets `suppliers` and `supplier`, with the bill and "Correct the details" as steps.
 * Run: node test_next_suppliers.js   (needs no browser; exits non-zero on any failure). NEXTSP_ROOT=<a copy of the tree>
 * runs it against that copy. The same paths walked by a person, on a real server: test_next_supply_browser.js.
 *
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 12. What this file holds:
 *   1. a bill is the supplier's whose id it carries, else the one whose name it has, else counted as naming nobody; the
 *      most owed first, red past 30 days, and a dash where an amount cannot be read
 *   2. no sum over the suppliers is drawn, for anybody
 *   3. the search: words in the name and city, a phone however it is written, a GSTIN; and it works nothing out again
 *   4. correcting the details writes the phone, GSTIN, city and notes that changed, onto the record as it stands, and
 *      never the name (C21); what cannot be saved says why and what was typed stays
 *   5. Mark paid is the counter's, on the bill read again, and a second tap asks nothing twice
 *   6. nothing is called none while the first copy is arriving, or when a list could not be read
 *   7. only a login that holds bills sees any of it, and only one that adds bills corrects (C22); odd records draw no NaN;
 *      every sp word has Hindi (C17); and with 60 suppliers and 2,000 bills the dues are one pass (B3 is measured in
 *      Chrome, test_next_supply_browser.js) */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = process.env.NEXTSP_ROOT || __dirname, NEXT = path.join(ROOT, 'next'), V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

/* ------------------------------------------------------------------ the page's globals, as index.html loads them */
global.W = require(path.join(NEXT, 'words.js'));
const REGISTERED = {}, realRegister = global.W.register;
global.W.register = function (o) { Object.keys(o).forEach((k) => { REGISTERED[k] = o[k]; }); return realRegister.call(global.W, o); };
/* the sh words are app.js's; the frame is not loaded here, so its own text is read for them */
(fs.readFileSync(path.join(NEXT, 'app.js'), 'utf8').match(/^\s*sh\w+: \{ en: .*\}/gm) || []).forEach((l) => realRegister.call(global.W, new Function('return {' + l + '}')()));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
['fmt', 'Night', 'Odo', 'Cost', 'Outside', 'Seats', 'Caps'].forEach((n) => { global[n] = require(path.join(V2, n.toLowerCase() + '.js')); });
global.S = { user: null, cache: {} };
const reg = { sheets: {}, controls: {}, slots: [] }, counted = [];
global.App = { screen() {}, defineSheet(n, fn, c) { reg.sheets[n] = fn; reg.controls[n] = c; }, slot(n, e) { reg.slots.push([n, e]); }, count(a) { counted.push(a); }, registry: () => reg };
[['NextToday', 'screens/today'], ['NextInbox', 'screens/inbox'], ['NextMoney', 'screens/money'], ['NextFleet', 'screens/fleet'], ['NextYard', 'screens/yard'], ['NextJob', 'screens/jobcard'], ['NextBillRead', 'sheets/billread'], ['NextCounter', 'screens/counter'], ['NextSuppliers', 'sheets/suppliers']]
  .forEach(([g, f]) => { global[g] = require(path.join(NEXT, f + '.js')); });
const P = global.NextSuppliers, W = global.W;
const first = require('./next_first_copy.js');

const DAY = 86400000, NOW = new Date(2026, 11, 7, 14, 20).getTime();
const vendor = (id, name, o) => Object.assign({ id, name, phone: '', gstin: '', city: '', notes: '' }, o);
const bill = (id, o) => Object.assign({ id, supplier: '', billNo: id, amount: 1000, paymentStatus: 'pending', at: NOW - 3 * DAY }, o);

const toasts = [], asked = [];
let answer = true, online = true, fine = false;
Kit.toast = (s) => { toasts.push(s); };
Kit.dialog = (o) => { asked.push(o); return Promise.resolve(answer); };
Object.defineProperty(global, 'navigator', { configurable: true, value: { get onLine() { return online; } } });
global.document = { documentElement: {} };
global.matchMedia = () => ({ matches: fine });
const text = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tick = (ms) => new Promise((go) => setTimeout(go, ms || 0));

function world(role, stores, o) {
  const db = JSON.parse(JSON.stringify(stores)), w = { db, writes: [], opened: [], fail: false };
  global.S.user = { id: 'u-x', role }; global.S.cache = Object.assign({}, stores);
  global.DB = { get: (s, id) => Promise.resolve(JSON.parse(JSON.stringify((db[s] || []).filter((r) => r.id === id)[0] || null))) };
  toasts.length = asked.length = counted.length = 0; answer = true; online = true; fine = false;
  w.ctx = Object.assign({
    user: global.S.user, role, can: (c) => global.Caps.can(role, c), now: () => NOW, rows: (n) => global.S.cache[n] || [], desk: false, redraw() {},
    load: () => Promise.resolve(), arriving: () => '',
    open(name, args) { w.opened.push({ name, args }); },
    write(s, r) {
      if (w.fail) return Promise.reject(new Error('full'));
      w.writes.push([s, JSON.parse(JSON.stringify(r))]);
      db[s] = (db[s] || []).map((x) => (x.id === r.id ? JSON.parse(JSON.stringify(r)) : x));
      global.S.cache[s] = db[s];
      return Promise.resolve(r);
    }
  }, o);
  return w;
}
/* A sheet opened as the host opens one; a step stands in the sheet's place, as step.js draws it (its own test is in Chrome). */
function open(w, name, args) {
  const spec = reg.sheets[name](args, w.ctx), s = { spec, html: spec.body, title: { textContent: spec.title, focus() {} }, boxes: {}, input: [], isDirty: false, foot: { className: '', innerHTML: '' }, list: { innerHTML: null }, step: null };
  const decode = (t) => t.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  function box(id) {
    if (s.boxes[id]) return s.boxes[id];
    const src = s.step ? s.step.o.body : s.html, tag = new RegExp('<(\\w+)[^>]*\\bid="' + id + '"[^>]*>').exec(src);
    if (!tag) return null;
    const v = /\bvalue="([^"]*)"/.exec(tag[0]), ta = tag[1] === 'textarea' ? new RegExp('id="' + id + '"[^>]*>([^<]*)<').exec(src) : null, on = [];
    s.boxes[id] = { id, on, value: decode(ta ? ta[1] : v ? v[1] : ''), hidden: / hidden/.test(tag[0]), textContent: '', setAttribute() {}, removeAttribute() {}, focus() { s.focused = id; }, addEventListener(t, f) { on.push(f); } };
    return s.boxes[id];
  }
  const el = { addEventListener(t, f) { if (t === 'input') s.input.push(f); }, contains: () => true, appendChild() {},
    querySelector(q) { return q === '[data-sp-list]' ? (name === 'suppliers' ? s.list : null) : q[0] === '#' ? box(q.slice(1)) : q === '.k-sheet-act' ? s.foot : q === '.k-sheet-title' ? s.title : { focus() {} }; } };
  s.h = { el, update(h) { s.html = h; s.boxes = {}; }, renew(h) { if (h !== s.html) this.update(h); }, dirty(on) { if (on !== undefined) s.isDirty = !!on; return s.isDirty; }, close() { s.closed = true; } };
  global.NextStep = { open(h, o) { s.boxes = {}; const st = { o, on: () => s.step === st, end() { s.step = null; s.boxes = {}; o.onBack(); } }; s.step = st; s.foot.innerHTML = o.footer || ''; return st; } };
  if (spec.onOpen) spec.onOpen(s.h);
  s.see = () => text(name === 'suppliers' && s.list.innerHTML !== null ? s.list.innerHTML : s.step ? s.step.o.body : s.html);
  s.box = box;
  s.type = (id, v) => { const b = box(id); b.value = v; s.isDirty = true; b.on.concat(s.input).forEach((f) => f({ target: b })); };
  s.tap = (act, a) => { el.__kitActs[act]({ args: a, getAttribute: () => null }, {}); return tick(5); };
  s.err = (id) => { const b = box(id); return b.hidden ? '' : b.textContent; };
  return s;
}

const VENDORS = [
  vendor('v1', 'Test Auto Electricals', { city: 'Sanganer', phone: '98290 51234', gstin: '08AABCS1429B1Z5', notes: 'Closed on Tuesday' }),
  vendor('v2', 'Balaji Test Tyres', { city: 'Jaipur', isRepairVendor: true }),
  vendor('v3', 'Agrawal Test Spares', { city: 'Kota' }),
  vendor('v4', 'Gone Test', { _deleted: true }), vendor('v5', 'balaji test tyres')
];
const BILLS = [
  bill('b1', { vendorId: 'v1', supplier: 'Balaji Test Tyres', amount: 12450, at: NOW - 40 * DAY }),      // the id wins over the name
  bill('b2', { vendorId: 'v1', supplier: 'Test Auto Electricals', amount: 550, at: NOW - 2 * DAY }),
  bill('b3', { supplier: '  BALAJI TEST TYRES ', amount: 90000, at: NOW - 30 * DAY }),                    // by name, the first of the two; 30 days is not over 30
  bill('b4', { vendorId: 'v1', supplier: 'Test Auto Electricals', paymentStatus: 'paid', at: NOW - DAY }),
  bill('b5', { supplier: 'Nobody Test', amount: 700 }), bill('b6', { vendorId: 'v4', supplier: 'Gone Test', amount: 1 }),
  bill('b7', { vendorId: 'v3', _deleted: true }), bill('b8', { supplier: 'Nobody Test', paymentStatus: 'paid', amount: 5 })
];
const stores = (o) => Object.assign({ vendors: VENDORS, purchases: BILLS }, o);

/* ================================================================== 1, 2. the list */
test('whose bill is whose, the most owed first, red past 30 days, the rest A to Z, and the bills that name nobody are counted', () => {
  const w = world('store', stores()), s = open(w, 'suppliers', {}), t = text(s.spec.body);
  assert.ok(t.indexOf('Owed Balaji Test Tyres Jaipur · 1 bill unpaid ₹90,000 Test Auto Electricals Sanganer · 2 bills unpaid ₹13,000 Nothing owed Agrawal Test Spares Kota balaji test tyres 2 unpaid bills name a supplier who is not on this list.') >= 0, t);
  const red = s.spec.body.match(/k-tone-red">[^<]*/g);
  assert.deepStrictEqual(red, ['k-tone-red">₹13,000'], 'only the one with a bill 40 days old: ' + red);
});
test('no sum over the suppliers is drawn, for the storekeeper or for the owner', () => {
  ['store', 'supervisor', 'owner'].forEach((role) => {
    const t = open(world(role, stores()), 'suppliers', {}).spec.body;
    ['1,03,000', '1,03,701', '1,03,700', '103000'].forEach((sum) => assert.ok(t.indexOf(sum) < 0, role + ' ' + sum));
  });
});
test('an amount that cannot be read makes the figure a dash and never a smaller sum; one kept as text is read', () => {
  const v = [vendor('a', 'A'), vendor('b', 'B')], ix = P.indexOf(v, [bill('1', { vendorId: 'a', amount: 500 }), bill('2', { vendorId: 'a', amount: null }), bill('3', { vendorId: 'b', amount: '250' })]);
  assert.deepStrictEqual(ix.owed.map((r) => [r.id, r.due.owed, r.due.n]), [['b', 250, 1], ['a', null, 2]]);
  assert.ok(/A 2 bills unpaid —/.test(text(open(world('owner', { vendors: v, purchases: [bill('1', { vendorId: 'a', amount: 500 }), bill('2', { vendorId: 'a', amount: 'x' })] }), 'suppliers', {}).spec.body)));
});
test('one bill, one sum: Money, its list of bills, the Inbox, the supplier and the bill itself read an amount alike', () => {
  const v = [vendor('a', 'A')], T = global.NextToday.util;
  [[1200, '₹1,200'], ['1200', '₹1,200'], ['1,200', '₹1,200'], [0, '₹0'], ['', null], [null, null], ['x', null], [{ a: 1 }, null], [NaN, null]].forEach(([amount, want]) => {
    const p = [bill('1', { vendorId: 'a', amount })], w = world('owner', { vendors: v, purchases: p }), said = (t) => { const m = text(t).match(/₹[\d,]+|—|–/g) || []; return m.length && m.every((x) => (want ? x === want : !/₹/.test(x))); };
    const d = T.dues({ purchases: p }, NOW), what = JSON.stringify(amount === amount ? amount : 'NaN');
    assert.strictEqual(d.amount === null ? null : T.rupees(d.amount), want, 'Money, ' + what);
    assert.strictEqual(P.indexOf(v, p).owed[0].due.owed, d.amount, 'the suppliers, ' + what);
    global.S.cache.purchases = p.map((b) => Object.assign({}, b, { at: NOW - 40 * DAY }));
    const old = global.NextInbox.rows(global.S.cache, 'owner', NOW, 'u-x', '').filter((r) => r.kind === 'oldBill');
    assert.ok(old.length === 1 && old[0].basis === d.amount, 'the Inbox, ' + what + ': ' + JSON.stringify(old));
    global.S.cache.purchases = p;
    assert.ok(said(reg.sheets.n4Bills({}, w.ctx).body), 'the bills in Money, ' + what + ': ' + text(reg.sheets.n4Bills({}, w.ctx).body));
    assert.ok(said(global.NextCounter.billBody(p[0], w.db, w.ctx).replace(/<[^>]*>\s*Bill (no|number)[\s\S]*?<\/div>/i, '')), 'the bill, ' + what + ': ' + text(global.NextCounter.billBody(p[0], w.db, w.ctx)));
  });
});
test('more than 200: 200 over both groups, then the rest', async () => {
  const v = Array.from({ length: 260 }, (_, i) => vendor('v' + i, 'Many ' + String(i).padStart(3, '0')));
  const w = world('store', { vendors: v, purchases: v.slice(0, 150).map((x) => bill('b' + x.id, { vendorId: x.id })) }), s = open(w, 'suppliers', {});
  assert.strictEqual((s.spec.body.match(/data-act="spOpen"/g) || []).length, 200);
  assert.ok(/Show 60 more/.test(text(s.spec.body)));
  await s.tap('spMore');
  assert.strictEqual((s.list.innerHTML.match(/data-act="spOpen"/g) || []).length, 260);
});

/* ================================================================== 3. the search */
test('the search finds a name, a city, a phone however it is written and a GSTIN, and works nothing out again', () => {
  const row = P.indexOf(VENDORS, []).none.filter((r) => r.id === 'v1')[0], hit = (q) => P.matcher(q)(row);
  ['auto', 'sanganer ELECTR', '98290 51234', '+91 9829051234', '09829051234', '9829051234', '51234', '९८२९०', '08aabcs1429b1z5', '08 AABCS 1429', '1429b'].forEach((q) => assert.ok(hit(q), q));
  ['jaipur', 'auto jaipur', '98291', 'aab', '12', 'zz'].forEach((q) => assert.ok(!hit(q), q));
  const w = world('store', stores()), s = open(w, 'suppliers', {});
  let read = 0;
  global.S.cache.purchases = new Proxy(BILLS, { get(t, k) { if (k === 'forEach') read++; return Reflect.get(t, k); } });
  s.type('sp-q', 'tyres'); s.type('sp-q', 'tyres j'); s.type('sp-q', 'zzz');
  assert.strictEqual(read, 1, 'once for the new list, and not again for a letter');
  assert.strictEqual(s.list.innerHTML && text(s.list.innerHTML).indexOf('Nothing matches zzz'), 0);
  s.type('sp-q', '');
  assert.ok(s.see().indexOf('Agrawal Test Spares') >= 0);
});

/* ================================================================== one supplier */
test('one supplier: the details, what is unpaid, and the bills, unpaid and oldest first', () => {
  const w = world('store', stores()), s = open(w, 'supplier', { id: 'v1' }), t = text(s.spec.body);
  assert.strictEqual(s.spec.title, 'Test Auto Electricals');
  assert.ok(t.indexOf('Call Test Auto Electricals 98290 51234 City Sanganer GSTIN 08AABCS1429B1Z5 Notes Closed on Tuesday Supplies Parts Correct the details Unpaid Total ₹13,000 Bills 2 Oldest 40 days') === 0, t);
  assert.ok(/Bills Bill b1 .*₹12,450 Unpaid Bill b2 .*₹550 Unpaid Bill b4 .*₹1,000 Paid$/.test(t), t);
  assert.ok(/data-act="spCall" data-args="9829051234"/.test(s.spec.body), 'a phone dials');
  assert.ok(text(open(w, 'supplier', { id: 'v2' }).spec.body).indexOf('Phone Not recorded City Jaipur GSTIN Not recorded Notes Not recorded Supplies Repair work') === 0);
  const none = text(open(w, 'supplier', { id: 'v3' }).spec.body);
  assert.ok(none.indexOf('Unpaid Nothing owed') > 0 && /Bills No bills yet$/.test(none), none);
});
test('on the desk, or with a mouse, the number is there to read and dials nothing', () => {
  const w = world('owner', stores(), { desk: true });
  assert.ok(open(w, 'supplier', { id: 'v1' }).spec.body.indexOf('spCall') < 0);
  w.ctx.desk = false; fine = true;
  const b = open(w, 'supplier', { id: 'v1' }).spec.body;
  assert.ok(b.indexOf('spCall') < 0 && b.indexOf('98290 51234') > 0);
  assert.deepStrictEqual(['+91 98290-51234', '98290 51234 / 0141 2345678', 'n/a', '', null].map(P.dialOf), ['+919829051234', '9829051234', '', '', '']);
});
test('a name from an old bill: its supplier when the list has it, else said to be not on the list, with its bills', () => {
  const w = world('owner', stores());
  assert.strictEqual(open(w, 'supplier', { name: 'test auto electricals ' }).spec.title, 'Test Auto Electricals');
  const s = open(w, 'supplier', { name: 'Nobody Test' }), t = text(s.spec.body);
  assert.ok(t.indexOf('This name is not on the supplier list. Unpaid Total ₹700') === 0 && t.indexOf('Correct the details') < 0 && /Bill b8/.test(t), t);
  assert.ok(text(open(w, 'supplier', { id: 'v4' }).spec.body).indexOf('This supplier is no longer on the list.') >= 0);
});
test('a bill hands on the supplier it was entered against and the name on it: one who is off the list leads to the one of that name, who has the bill', () => {
  const w = world('owner', stores({ purchases: BILLS.concat(bill('b9', { vendorId: 'v4', supplier: 'Agrawal Test Spares', amount: 6000 })) }));
  const s = open(w, 'supplier', { id: 'v4', name: 'Agrawal Test Spares' }), t = text(s.spec.body);
  assert.strictEqual(s.spec.title, 'Agrawal Test Spares');
  assert.ok(/City Kota .*Unpaid Total ₹6,000 .*Bill b9/.test(t), t);
  assert.strictEqual(open(w, 'supplier', { id: 'v1', name: 'Agrawal Test Spares' }).spec.title, 'Test Auto Electricals', 'the one it was entered against, while they are on the list');
  const gone = text(open(w, 'supplier', { id: 'v4', name: 'Gone Test' }).spec.body);
  assert.ok(gone.indexOf('This name is not on the supplier list. Unpaid Total ₹1') === 0 && /Bill b6/.test(gone), gone);
});
test('the spaces inside a name say nothing: a bill with two of them is that supplier\'s, on the list and at the counter', () => {
  const ix = P.indexOf(VENDORS, [bill('d1', { supplier: 'Test  Auto   Electricals', amount: 300 })]);
  assert.deepStrictEqual([ix.loose, ix.owed.map((r) => [r.id, r.due.owed])], [0, [['v1', 300]]]);
  assert.strictEqual(global.NextCounter.vendorOf(VENDORS, ' test auto  electricals').id, 'v1');
  assert.strictEqual(global.NextCounter.vendorOf([vendor('w', 'Shree  Ganesh Auto')], 'Shree Ganesh Auto').id, 'w');
  /* two shops of one name: a bill that names no record goes by its GST number, and to the first without one */
  const two = [vendor('a', 'Test One'), Object.assign(vendor('b', 'Test One'), { gstin: '08AAACU1234K1Z5' })], of = P.finder(two), same = assert.deepStrictEqual;
  same([of({ supplier: 'test one', gstin: '08aaacu 1234k1z5' }).id, of({ supplier: 'Test One', gstin: '' }).id, of({ supplier: 'Test One', vendorId: 'b' }).id], ['b', 'a', 'b']);
});

/* Small rules R6b: two phones offline each add the same new supplier; the server keeps the first and stores the second as a
 * deleted record. A bill entered against the second keeps that id. */
test('a bill with a folded supplier\'s id counts for the first one of that name: on the list, on its page, in the count of bills', () => {
  const vendors = VENDORS.concat(vendor('f1', 'test  AUTO electricals', { _deleted: true, sameAs: 'v1' }));
  const purchases = [bill('g1', { vendorId: 'f1', supplier: 'test  AUTO electricals', amount: 300 }), bill('g2', { vendorId: 'v1', supplier: 'Test Auto Electricals', amount: 200 })];
  const ix = P.indexOf(vendors, purchases);
  assert.deepStrictEqual([ix.loose, ix.owed.map((r) => [r.id, r.due.n, r.due.owed])], [0, [['v1', 2, 500]]]);
  const t = text(open(world('owner', { vendors, purchases }), 'supplier', { id: 'v1' }).spec.body);
  assert.ok(/Unpaid Total ₹500/.test(t) && /Bill g1/.test(t) && /Bill g2/.test(t), t);
});

/* ================================================================== 4. Correct the details */
test('correcting the details writes what changed, onto the record as it stands, and never the name (C21)', async () => {
  const w = world('store', stores()), s = open(w, 'supplier', { id: 'v1' });
  await s.tap('spFix');
  assert.ok(s.step && s.box('sp-name') === null, 'there is no box for the name');
  assert.ok(/aria-disabled="true"/.test(s.foot.innerHTML) && text(s.foot.innerHTML).indexOf('Nothing has changed.') > 0);
  /* the name and the notes were changed in the old app while this was open */
  Object.assign(w.db.vendors[0], { name: 'Test Auto Electricals and Sons', notes: 'Closed on Monday', other: 1 });
  s.type('sp-city', ' Jaipur '); s.type('sp-gstin', '08 aabcs 1429 b1z6');
  await s.tap('spFixSave');
  assert.deepStrictEqual(w.writes, [['vendors', Object.assign({}, VENDORS[0], { name: 'Test Auto Electricals and Sons', notes: 'Closed on Monday', other: 1, city: 'Jaipur', gstin: '08AABCS1429B1Z6', updatedAt: NOW })]]);
  assert.deepStrictEqual([toasts, counted, s.step, s.isDirty], [['Details saved'], ['supplier:details'], null, false]);
  assert.ok(s.see().indexOf('City Jaipur') > 0 && s.title.textContent === 'Test Auto Electricals and Sons');
});
test('what cannot be saved says why, an emptied box clears it, an old value nobody touched is not judged', async () => {
  const w = world('store', stores({ vendors: [vendor('v1', 'Test', { phone: '123', gstin: 'OLD' })] })), s = open(w, 'supplier', { id: 'v1' });
  await s.tap('spFix');
  s.type('sp-phone', '98290'); s.type('sp-gstin', '08AABCS1429B1Z'); await s.tap('spFixSave');
  assert.deepStrictEqual([s.err('sp-e-phone'), s.err('sp-e-gstin'), s.focused, w.writes.length], ['A phone number has at least 10 digits.', 'A GSTIN has 15 letters and numbers.', 'sp-phone', 0]);
  s.type('sp-phone', '123'); s.type('sp-gstin', '');
  assert.ok(s.step.o.guard(), 'Back would lose it, so it asks');
  await s.tap('spFixSave');
  assert.deepStrictEqual([w.writes[0][1].phone, w.writes[0][1].gstin], ['123', '']);
});
test('a write that fails says so and keeps what was typed; with no signal it says it is on the phone; a second tap does nothing', async () => {
  const w = world('store', stores()), s = open(w, 'supplier', { id: 'v1' });
  await s.tap('spFix'); s.type('sp-notes', 'Ring first'); w.fail = true;
  await s.tap('spFixSave');
  assert.deepStrictEqual([toasts[0], s.box('sp-notes').value, s.isDirty, !!s.step], [W.t('shNotSaved'), 'Ring first', true, true]);
  w.fail = false; online = false;
  s.tap('spFixSave'); s.tap('spFixSave'); await tick(5);
  assert.deepStrictEqual([w.writes.length, toasts[1]], [1, W.t('shSavedPhone')]);
});

/* ================================================================== 5. a bill */
/* CHANGED ON PURPOSE (small rules R1): the storekeeper marks no bill paid; these two are the supervisor's. */
test('a bill opens as a step; Mark paid is asked once, on the bill read again, and the supplier says what is owed now', async () => {
  const w = world('supervisor', stores()), s = open(w, 'supplier', { id: 'v1' });
  await s.tap('spBill', 'b1');
  assert.ok(s.step && /Mark paid/.test(s.see()) && s.step.o.body.indexOf('ctSupplier') < 0, 'its supplier is this one: no way to it');
  w.db.purchases[0].billPhoto = 'https://x/p.jpg';
  s.tap('ctMarkPaid'); s.tap('ctMarkPaid'); await tick(10);
  assert.strictEqual(asked.length, 1);
  assert.deepStrictEqual(w.writes, [['purchases', Object.assign({}, BILLS[0], { billPhoto: 'https://x/p.jpg', paymentStatus: 'paid', paidAt: NOW, paidBy: 'u-x', updatedAt: NOW })]]);
  assert.strictEqual(s.step, null);
  assert.ok(s.see().indexOf('Total ₹550 Bills 1 Oldest 2 days') > 0, s.see());
});
test('Not yet, or a bill somebody else paid meanwhile: nothing is written', async () => {
  const w = world('supervisor', stores()), s = open(w, 'supplier', { id: 'v1' });
  await s.tap('spBill', 'b1'); answer = false; await s.tap('ctMarkPaid');
  assert.deepStrictEqual([w.writes.length, !!s.step], [0, true]);
  answer = true; w.db.purchases[0].paymentStatus = 'paid'; await s.tap('ctMarkPaid');
  assert.deepStrictEqual([w.writes.length, asked.length, s.step], [0, 1, null]);
});

test('Mark paid is the owner\'s and the supervisor\'s: of the eight roles two have the button, the rest read the badge and the total', () => {
  const button = [];
  ['owner', 'supervisor', 'store', 'mechanic', 'crewmanager', 'office', 'driver', 'conductor'].forEach((role) => {
    const w = world(role, stores()), html = global.NextCounter.billBody(BILLS[0], w.db, w.ctx), t = text(html);
    assert.ok(t.indexOf('Total ₹12,450') >= 0 && t.indexOf('Unpaid') >= 0, role + ': ' + t);
    if (html.indexOf('data-act="ctMarkPaid"') >= 0) { button.push(role); assert.ok(html.indexOf('data-control="bill-markpaid"') >= 0, role); }
  });
  assert.deepStrictEqual(button, ['owner', 'supervisor']);
  /* and inside the supplier, which draws the same body */
  const w = world('store', stores()), s = open(w, 'supplier', { id: 'v1' });
  return s.tap('spBill', 'b1').then(() => assert.ok(s.step && !/Mark paid/.test(s.see()) && /Unpaid/.test(s.see()), s.see()));
});

/* ================================================================== 6. arriving, unread */
test('while the first copy is arriving nobody is said to be owed, or not, and nothing is called none', () => {
  const some = world('owner', stores());
  first.bothWays((over) => reg.sheets.suppliers({}, Object.assign({}, some.ctx, over)).body, { whole: () => [W.t('spNothingHead'), W.t('n4MOwed'), '₹90,000'], drawn: () => ['Agrawal Test Spares'] });
  first.bothWays((over) => reg.sheets.supplier({ id: 'v3' }, Object.assign({}, some.ctx, over)).body, { whole: () => [W.t('spNoBills'), W.t('spNothingHead')], drawn: () => ['Kota'] });
  first.bothWays((over) => reg.sheets.supplier({ name: 'Zed' }, Object.assign({}, some.ctx, over)).body, { whole: () => [W.t('spNotOnList')] });
  first.bothWays((over) => reg.sheets.supplier({ id: 'zz' }, Object.assign({}, some.ctx, over)).body, { whole: () => [W.t('spGone')], silent: true });
  const none = world('owner', { vendors: [], purchases: [] });
  first.bothWays((over) => reg.sheets.suppliers({}, Object.assign({}, none.ctx, over)).body, { whole: () => [W.t('spNone'), W.t('spNoneSub')], silent: true });
});
test('a list that could not be read says so and can be tried again; before it is read, the skeleton', async () => {
  const w = world('owner', stores());
  global.Cache = { unread: () => ['purchases'] };
  const a = text(open(w, 'suppliers', {}).spec.body), b = text(open(w, 'supplier', { id: 'v1' }).spec.body);
  delete global.Cache;
  assert.ok(a.indexOf('Could not load the suppliers') >= 0 && b.indexOf('Could not load the supplier') >= 0, a + ' / ' + b);
  const e = world('owner', {}, { load: () => Promise.reject(new Error('no')) }), s = open(e, 'suppliers', {});
  assert.ok(s.spec.body.indexOf('aria-busy="true"') > 0);
  await tick(5);
  assert.ok(s.see().indexOf('Could not load the suppliers') >= 0);
  e.ctx.load = () => { Object.assign(global.S.cache, stores()); return Promise.resolve(); };
  await s.tap('spRetry');
  assert.ok(s.see().indexOf('Balaji Test Tyres') >= 0, s.see());
});

/* ================================================================== 7. who, odd records, words, size */
test('the lock sheet without bills; no Correct the details without addPurchase; the entries ask for bills (C22)', () => {
  ['mechanic', 'crewmanager', 'office', 'driver'].forEach((role) => ['suppliers', 'supplier'].forEach((n) => {
    const w = world(role, stores()), s = reg.sheets[n]({ id: 'v1' }, w.ctx);
    assert.ok(text(s.body).indexOf(W.t('shNoOpen')) >= 0 && !s.onOpen && !/98290|Balaji/.test(s.body), role + ' ' + n);
  }));
  const w = world('store', stores());
  w.ctx.can = (c) => c === 'bills';
  assert.ok(reg.sheets.supplier({ id: 'v1' }, w.ctx).body.indexOf('spFix') < 0);
  assert.deepStrictEqual(reg.slots.map(([n, e]) => [n, e.cap, e.sheet, e.order, e.control, e.title()]), [['counterMore', 'bills', 'suppliers', 95, 'counter-suppliers', 'Suppliers'], ['moneyOwed', 'bills', 'suppliers', 10, 'money-suppliers', 'By supplier']]);
});
test('odd records draw and throw nothing odd', () => {
  const w = world('owner', { vendors: [null, {}, vendor('o1', null, { phone: 9829051234, city: { a: 1 }, notes: ['x'] }), vendor('o2', '<b>x</b>', { gstin: undefined }), vendor('o3', '', { isRepairVendor: 'yes' })],
    purchases: [null, {}, { id: 'p1', vendorId: 'o1', amount: { a: 1 }, at: 'x', billNo: {} }, { id: 'p2', vendorId: 'o1', amount: NaN, at: null }, { id: 'p3', vendorId: 'o2', amount: '', at: NOW + 5 * DAY, billNo: 7 }] });
  const html = [reg.sheets.suppliers({}, w.ctx).body, reg.sheets.supplier(null, w.ctx).body].concat(['o1', 'o2', 'o3'].map((id) => reg.sheets.supplier({ id }, w.ctx).body));
  /* and each of those bills on its own sheet, and the storekeeper's list of them */
  const odd = w.db.purchases.filter((b) => b && b.id).concat([{ id: 'p9', supplier: { a: 1 }, vendorId: 'o1', items: [{ partId: 'x' }], amount: 5, at: NOW }]);
  global.S.cache.purchases = odd;
  odd.forEach((b) => html.push(global.NextCounter.billBody(b, { vendors: w.db.vendors }, w.ctx)));
  html.push(reg.sheets.bills({}, w.ctx).body, reg.sheets.n4Bills({}, w.ctx).body);
  html.forEach((h, i) => assert.ok(!/NaN|undefined|\[object|Invalid|<b>x/.test(h), i + ': ' + text(h)));
  assert.ok(html.slice(5, 8).every((h) => !/₹/.test(h)), 'a sum nobody can read is no sum: ' + html.slice(5, 8).map(text).join(' / '));
  assert.ok(/98290|9829051234/.test(html[2]), 'a phone kept as a number is still a phone');
});
test('every sp word has English and Hindi, and the page and the worker name the file (C17)', () => {
  const ids = Object.keys(REGISTERED).filter((k) => /^sp[A-Z]/.test(k));
  assert.ok(ids.length > 30, String(ids.length));
  ids.forEach((k) => { assert.ok(REGISTERED[k].en && (k === 'spGstin' || /[\u0900-\u097f]/.test(REGISTERED[k].hi)), k); });
  ['index.html', 'sw.js'].forEach((f) => assert.ok(fs.readFileSync(path.join(NEXT, f), 'utf8').indexOf('sheets/suppliers.js') > 0, f));
});
test('60 suppliers and 2,000 bills: each bill is looked at once', () => {
  const v = Array.from({ length: 60 }, (_, i) => vendor('v' + i, 'Many ' + i)); let looks = 0;
  const b = Array.from({ length: 2000 }, (_, i) => { const r = bill('b' + i, { vendorId: i % 3 ? 'v' + (i % 60) : '', supplier: 'Many ' + (i % 60) }), p = r.paymentStatus; Object.defineProperty(r, 'paymentStatus', { get() { looks++; return p; } }); return r; });
  const ix = P.indexOf(v, b);
  assert.strictEqual(ix.owed.length, 60);
  assert.strictEqual(looks, 2000);
});

(async () => {
  for (const t of QUEUE) {
    W.setLang('en');
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String((e && e.stack) || e).split('\n').slice(0, 14).join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
