/* Tests for an Inbox row put away for 7 days (next/screens/inbox.js; saathi-next-follow-up-ui.md section 2).
 * Run: node test_next_away.js   (needs no browser; exits non-zero on any failure)
 *
 * What it holds:
 *   1. each kind of row that can be put away stays away while its matter is the same, and comes back when it gets worse
 *   2. it comes back after 7 days, and when somebody brings it back
 *   3. a waiting gate check and an unsafe bus are never hidden, whatever record says so, and have no row to do it with
 *   4. what is put away is out of every count; the list's last row and the sheet of them
 *   5. nothing is hidden while the store of the records has not been read
 *   6. what the taps write, and what they say
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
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

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(V2, 'fmt.js'));
global.Night = require(path.join(V2, 'night.js'));
global.Outside = require(path.join(V2, 'outside.js'));
global.Seats = require(path.join(V2, 'seats.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: null, cache: {} };
const reg = { screens: {}, sheets: {} };
global.App = { screen(id, def) { reg.screens[id] = def; }, defineSheet(n, fn) { reg.sheets[n] = fn; } };
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
const I = require(path.join(NEXT, 'screens', 'inbox.js'));
global.NextInbox = I;
global.NextBreakdown = require(path.join(NEXT, 'sheets', 'breakdown.js'));

/* the device's database: what a tap reads before it writes */
const DBX = {};
global.DB = { async get(store, id) { const r = (DBX[store] || {})[id]; return r ? JSON.parse(JSON.stringify(r)) : undefined; } };

const DAY = 86400000, HOUR = 3600000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const clone = (v) => JSON.parse(JSON.stringify(v));

const owner = { id: 'u-own', name: 'Asha', role: 'owner' };
const users = [owner, { id: 'u-sup', name: 'Vajid', role: 'supervisor' }, { id: 'u-st', name: 'Store Man', role: 'storekeeper' }, { id: 'u-st2', name: 'Other Man', role: 'storekeeper' }];
const buses = [
  { id: 'b1', regNo: 'XX00 AW 0001', docs: [{ type: 'PUC', expiry: NOW + 5 * DAY }] },
  { id: 'b2', regNo: 'XX00 AW 0002', docs: [{ type: 'Fitness', expiry: NOW - 5 * DAY }] },
  { id: 'b3', regNo: 'XX00 AW 0003', docs: [] }, { id: 'b4', regNo: 'XX00 AW 0004', docs: [] }
];
const offBook = (n, who) => Array.from({ length: n }, (x, i) => ({ id: who + '-' + i, partId: 'p1', type: 'out', qty: 1, jobId: null, by: who, at: NOW - DAY, unitCost: 100 }));
const broke = (n) => Array.from({ length: n }, (x, i) => ({ id: 'br' + i, busId: 'b3', at: NOW - (i + 1) * DAY, system: 'engine' }));
const tonight = global.Night.dayKey(NOW);
function world() {
  return clone({
    users, buses,
    parts: [{ id: 'p1', name: 'Clutch Plate', unitCost: 2600 }],
    audits: [{ id: 'au1', at: NOW - 2 * DAY, lines: [{ partId: 'p1', variance: -2 }] }], stockmoves: [],
    ledger: offBook(6, 'u-st').concat(offBook(1, 'u-st2')),
    challans: [{ rc: 'XX00AW0004', pendingCount: 2, pendingFine: 1000, fetchedAt: NOW - DAY, challans: [] }],
    purchases: [{ id: 'pur1', supplier: 'Test Supplier', amount: 5000, paymentStatus: 'pending', at: NOW - 50 * DAY }],
    drivers: [{ id: 'd1', name: 'Test Driver', crewRole: 'driver', status: 'active', busId: 'b1', driverSlot: 1, docs: { license: { expiry: NOW + 9 * DAY } } }],
    jobcards: [{ id: 'j1', busId: 'b1', problem: 'brakes', status: 'done', closedBy: 'u-sup', closedAt: NOW - DAY }],
    breakdowns: broke(3), dutylog: [],
    nightlist: [{ id: 'nl1', date: tonight, updatedAt: NOW - HOUR, buses: { b1: { running: true } } }],
    gatepasses: [{ id: 'gp1', status: 'out', unitName: 'Alternator', vendorName: 'Test Works', issuedAt: NOW - 30 * DAY }],
    gatechecks: [{ id: 'gc1', busId: 'b2', status: 'awaiting', userId: 'u-sup', sentAt: NOW - HOUR, items: {} }],
    driverreports: [{ id: 'dr1', busId: 'b2', status: 'open', category: 'Brakes', problem: 'Brakes weak', at: NOW - DAY }],
    meta: [], incidents: [], claims: []
  });
}
const index = (cache, now, unread) => I.index(cache, 'owner', now || NOW, owner.id, unread || []);
const ids = (ix) => ix.rows.concat(ix.unranked).map((r) => r.id);
const the = (cache, id, now) => index(cache, now).rows.concat(index(cache, now).unranked).filter((r) => r.id === id)[0];
/* the record a tap leaves, from the row as it stands */
const putRec = (r, over) => Object.assign({ key: I.awayKey(r.id), kind: r.kind, row: r.id, state: 'away', was: r.was.slice(), until: NOW + 7 * DAY, by: owner.id, at: NOW }, over || {});
const without = (cache, id) => !ids(index(cache)).includes(id);

/* every kind of the table: its row, what leaves the matter as it is, and what makes it worse */
const TABLE = [
  ['stock', 'stock:au1/p1', { same: (c) => { c.parts[0].unitCost = 9000; } }],
  ['outsideUnit', 'outsideUnit:gp1', { same: (c) => { c.gatepasses[0].issuedAt -= 20 * DAY; } }],
  ['pilferage', 'pilferage:u-st', { worse: [(c) => { c.ledger = c.ledger.concat(offBook(7, 'u-st').slice(6)); }] }],
  ['breakdown', 'breakdown:b3', { worse: [(c) => { c.breakdowns = broke(4); }] }],
  ['challan', 'challan:XX00AW0004', { same: (c) => { c.challans[0].pendingFine = 900; }, worse: [(c) => { c.challans[0].pendingCount = 3; }, (c) => { c.challans[0].pendingFine = 1500; }] }],
  ['oldBill', 'oldBill:pur1', { worse: [(c) => { c.purchases[0].amount = 5001; }] }],
  ['busPaper', 'busPaper:b1/PUC', { worse: [(c) => { c.buses[0].docs[0].expiry = NOW - DAY; }] }],
  ['busPaper', 'busPaper:b2/Fitness', { same: (c) => { c.buses[1].docs[0].expiry = NOW - 40 * DAY; } }],
  ['crewPaper', 'crewPaper:d1/license', { worse: [(c) => { c.drivers[0].docs.license.expiry = NOW - DAY; }] }],
  ['verifyJob', 'verifyJob:j1', { worse: [(c) => { c.jobcards[0].closedAt = NOW - HOUR; }] }],
  ['seat', 'seat:b1', { worse: [(c) => { c.drivers[0].driverSlot = null; c.drivers[0].busId = null; }] }]
];

test('each kind of row is put away while its matter is the same, and comes back when it gets worse', () => {
  TABLE.forEach(([kind, id, how]) => {
    const c = world(), r = the(c, id);
    assert.ok(r && r.kind === kind && r.was, kind + ': no row ' + id + ' that can be put away, the rows are ' + ids(index(c)).join(', '));
    c.meta = [putRec(r)];
    assert.ok(without(c, id), kind + ': put away, and still in the list');
    assert.deepStrictEqual(index(c).away.map((x) => x.id), [id]);
    if (how.same) { how.same(c); assert.ok(without(c, id), kind + ': no worse, and back'); }
    (how.worse || []).forEach((worsen, i) => {
      const w = world(); w.meta = [putRec(the(w, id))]; worsen(w);
      assert.ok(!without(w, id), kind + ' ' + i + ': worse, and still away');
      assert.strictEqual(index(w).away.length, 0);
    });
  });
});
test('a seat put away is back the next night', () => {
  const c = world(); c.meta = [putRec(the(c, 'seat:b1'))];
  const later = NOW + DAY;
  c.nightlist.push({ id: 'nl2', date: global.Night.dayKey(later), updatedAt: later, buses: { b1: { running: true } } });
  assert.ok(ids(index(c, later)).includes('seat:b1'), 'another night, and still away');
});
test('a number that was not known is 0: a fine first known later brings the row back', () => {
  const c = world(); delete c.challans[0].pendingFine;
  const r = I.index(c, 'owner', NOW, owner.id, []).unranked.filter((x) => x.kind === 'challan')[0];
  assert.deepStrictEqual(r.was, [2, 0]);
  c.meta = [putRec(r)];
  assert.ok(without(c, r.id));
  c.challans[0].pendingFine = 1;
  assert.ok(!without(c, r.id));
});
test('back after the 7 days, and when somebody brings it back', () => {
  const c = world(), id = 'oldBill:pur1';
  c.meta = [putRec(the(c, id))];
  assert.ok(!ids(index(c, NOW + 7 * DAY - 1)).includes(id));
  assert.ok(ids(index(c, NOW + 7 * DAY)).includes(id), 'the 7 days are over');
  c.meta[0].state = 'back';
  assert.ok(!without(c, id), 'brought back');
});
test('a waiting gate check and an unsafe bus are never hidden, whatever a record says, and have no row to put them away', () => {
  const c = world();
  ['gateDecide:gc1', 'unsafe:dr1'].forEach((id) => {
    assert.ok(ids(index(c)).includes(id), id + ' is not there to be hidden');
    c.meta.push({ key: I.awayKey(id), state: 'away', was: [9e15, 9e15, 9e15], until: NOW + 7 * DAY });
    assert.ok(!without(c, id), id + ' was hidden');
    assert.strictEqual(the(c, id).was, null);
  });
  global.S.cache = c; global.S.user = owner;
  ['gateDecide:gc1', 'unsafe:dr1'].forEach((id) => {
    const spec = reg.sheets.inboxItem({ id }, ctxFor(c));
    assert.ok(spec.body.indexOf('awPut') < 0 && spec.body.indexOf('inbox-away') < 0, id + ' offers Put away');
  });
  assert.ok(reg.sheets.inboxItem({ id: 'oldBill:pur1' }, ctxFor(c)).body.indexOf('data-control="inbox-away"') >= 0);
});
test('the row about the parts somebody took themselves is not theirs to put away; the owner may, and then nobody has it', () => {
  const c = world(), offers = (id, who, role) => {
    global.S.cache = c; global.S.user = { id: who, name: who, role };
    return reg.sheets.inboxItem({ id }, ctxFor(c, { user: { id: who, name: who, role }, role, can: (cap) => global.Caps.can(role, cap) })).body.indexOf('data-control="inbox-away"') >= 0;
  };
  c.ledger = offBook(6, 'u-sup').concat(offBook(1, 'u-st2'));
  assert.deepStrictEqual([offers('pilferage:u-sup', 'u-sup', 'supervisor'), offers('pilferage:u-sup', 'u-sup2', 'supervisor'), offers('pilferage:u-sup', 'u-own', 'owner')], [false, true, true]);
  c.ledger = offBook(6, 'u-own').concat(offBook(1, 'u-st2'));
  assert.ok(offers('pilferage:u-own', 'u-own', 'owner'), 'the owner and a row of their own');
  c.ledger = offBook(6, 'u-sup').concat(offBook(1, 'u-st2'));
  c.meta = [putRec(the(c, 'pilferage:u-sup'))];
  assert.ok(!I.index(c, 'supervisor', NOW, 'u-sup', []).rows.concat(I.index(c, 'supervisor', NOW, 'u-sup', []).unranked).some((r) => r.id === 'pilferage:u-sup'), 'put away by the owner, and still on theirs');
});
test('the row\'s date says whether it can get worse', () => {
  const c = world(); global.S.cache = c; global.S.user = owner;
  const says = (id) => reg.sheets.inboxItem({ id }, ctxFor(c)).body;
  ['oldBill:pur1', 'busPaper:b1/PUC', 'seat:b1'].forEach((id) => assert.ok(says(id).indexOf('or earlier if it gets worse') > 0, id));
  ['stock:au1/p1', 'outsideUnit:gp1', 'busPaper:b2/Fitness'].forEach((id) => assert.ok(says(id).indexOf('Back on 14 December<') > 0 && says(id).indexOf('worse') < 0, id + ': ' + says(id).slice(-400)));
});
test('put away is out of the list\'s counts, the chips and the tab\'s number', () => {
  const c = world(); global.S.cache = c; global.S.user = owner;
  const before = index(c), tab = reg.screens.inbox.count(ctxFor(c));
  c.meta = [putRec(the(c, 'oldBill:pur1')), putRec(the(c, 'seat:b1'))];
  const after = index(c);
  assert.strictEqual(after.counts.all, before.counts.all - 2);
  assert.strictEqual(after.counts.money, before.counts.money - 1);
  assert.strictEqual(after.counts.waiting, before.counts.waiting - 1);
  assert.strictEqual(reg.screens.inbox.count(ctxFor(c)), tab - 2);
});
test('nothing is hidden while the records of what was put away are not read', () => {
  const c = world(); c.meta = [putRec(the(c, 'oldBill:pur1'))];
  assert.ok(!ids(I.index(c, 'owner', NOW, owner.id, ['meta'])).every((x) => x !== 'oldBill:pur1'), 'unread');
  delete c.meta;
  assert.ok(ids(index(c)).includes('oldBill:pur1'), 'not loaded');
  assert.ok(I.stores('owner').includes('meta') && I.stores('supervisor').includes('meta'));
  assert.deepStrictEqual(I.stores('driver'), []);
  ['owner', 'supervisor', 'storekeeper', 'mechanic', 'crewmanager', 'driver', 'conductor'].forEach((role) => {
    const st = I.stores(role);
    assert.ok(!st.length || st.includes('meta'), role + ' reads rows without reading what was put away: ' + st.join(', '));
  });
});
test('the key: the Inbox row\'s id, the characters the server refuses as "_", at most 190 long', () => {
  assert.strictEqual(I.awayKey('oldBill:a<b>"c\'d`e&f\u0001g'), 'away:oldBill:a_b__c_d_e_f_g');
  assert.strictEqual(I.awayKey('stock:au1/p1'), 'away:stock:au1/p1');
  assert.strictEqual(Array.from(I.awayKey('x:' + 'y'.repeat(400))).length, 190);
});
test('a report ticked not safe says so first', () => {
  const c = world();
  assert.ok(the(c, 'unsafe:dr1').why.indexOf('Not safe') < 0);
  c.driverreports[0].unsafe = true;
  assert.ok(the(c, 'unsafe:dr1').why.indexOf('Not safe to drive. Brakes.') === 0, the(c, 'unsafe:dr1').why);
});

/* ------------------------------------------------------------------ the taps */

function ctxFor(cache, over) {
  const writes = [];
  const ctx = Object.assign({
    user: { id: owner.id, name: owner.name, role: 'owner' }, role: 'owner', can: (cap) => global.Caps.can('owner', cap), now: () => NOW,
    rows: (s) => cache[s] || [], load: () => Promise.resolve(), redraw() {}, open() {}, go() {},
    write: (store, obj) => {
      writes.push({ store, obj: clone(obj) });
      (DBX[store] = DBX[store] || {})[obj.key] = clone(obj);
      cache[store] = (cache[store] || []).filter((x) => x.key !== obj.key).concat([clone(obj)]);
      return Promise.resolve(obj);
    }
  }, over || {});
  ctx.writes = writes;
  return ctx;
}
/* a sheet as the host opens it: spec, onOpen with a handle, and a press on a button that its body holds */
function open(name, args, ctx) {
  let click = null;
  const r = { closed: 0, spec: reg.sheets[name](args, ctx) };
  r.html = r.spec.body;
  const el = { isConnected: true, addEventListener: (t, fn) => { if (t === 'click') click = fn; }, contains: () => true, querySelector: () => null };
  r.handle = { el, close: () => { r.closed++; }, update: (h) => { r.html = h; } };
  if (r.spec.onOpen) r.spec.onOpen(r.handle);
  r.button = (act) => {
    const m = new RegExp('<button[^>]*data-act="' + act + '"[^>]*>').exec(r.html);
    assert.ok(m, 'no ' + act + ' in ' + r.html.replace(/<[^>]*>/g, '|'));
    const a = {}; m[0].replace(/([a-z-]+)="([^"]*)"/g, (x, k, v) => { a[k] = v; return x; });
    const b = { getAttribute: (k) => (k in a ? a[k] : null), setAttribute: (k, v) => { a[k] = String(v); }, removeAttribute: (k) => { delete a[k]; },
      closest: (sel) => (sel === '[data-act]' ? b : null), parentElement: null, nextElementSibling: null, classList: { add() {}, remove() {}, contains: () => false }, addEventListener() {}, removeEventListener() {} };
    return b;
  };
  r.press = (b) => click({ target: b });
  r.tap = async (act) => { r.press(r.button(act)); await settled(); };
  return r;
}
const settled = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
async function withToasts(fn) {
  const was = global.Kit.toast, said = [];
  global.Kit.toast = (x) => { said.push(x); };
  try { await fn(said); } finally { global.Kit.toast = was; }
}
function start() { const c = world(); global.S.cache = c; global.S.user = owner; Object.keys(DBX).forEach((k) => delete DBX[k]); return c; }

test('Put away writes one record, once however often it is tapped, says until when, and closes the sheet', async () => {
  const c = start(), ctx = ctxFor(c);
  await withToasts(async (said) => {
    const s = open('inboxItem', { id: 'challan:XX00AW0004' }, ctx);
    const b = s.button('awPut');
    s.press(b); s.press(b); await settled();
    assert.strictEqual(ctx.writes.length, 1);
    const w = ctx.writes[0];
    assert.strictEqual(w.store, 'meta');
    assert.deepStrictEqual([w.obj.key, w.obj.kind, w.obj.row, w.obj.state, w.obj.was, w.obj.at, w.obj.by, w.obj.until],
      ['away:challan:XX00AW0004', 'challan', 'challan:XX00AW0004', 'away', [2, 1000], NOW, 'u-own', NOW + 7 * DAY]);
    assert.ok(/^t-/.test(w.obj.tap), w.obj.tap);
    assert.deepStrictEqual([s.closed, said], [1, ['Put away until 14 December']]);
    assert.ok(without(c, 'challan:XX00AW0004'));
  });
});
test('with no signal it says the save is on this phone; a save that fails says so and the sheet stays', async () => {
  const c = start(), was = Object.getOwnPropertyDescriptor(global, 'navigator');
  Object.defineProperty(global, 'navigator', { configurable: true, value: { onLine: false } });
  try {
    await withToasts(async (said) => {
      await open('inboxItem', { id: 'oldBill:pur1' }, ctxFor(c)).tap('awPut');
      assert.deepStrictEqual(said, [W.t('n4SavedPhone')]);
    });
  } finally { if (was) Object.defineProperty(global, 'navigator', was); else delete global.navigator; }
  await withToasts(async (said) => {
    const s = open('inboxItem', { id: 'seat:b1' }, ctxFor(c, { write: () => Promise.reject(new Error('full')) }));
    const b = s.button('awPut');
    s.press(b); await settled();
    assert.deepStrictEqual([s.closed, said, b.getAttribute('aria-disabled')], [0, [W.t('n4NotSaved')], null]);
  });
});
test('put away while its sheet was open: the sheet says who and until when, and brings it back', async () => {
  const c = start(), ctx = ctxFor(c);
  c.meta = [putRec(the(c, 'oldBill:pur1'), { by: 'u-sup', tap: 't-old' })];
  DBX.meta = { [c.meta[0].key]: clone(c.meta[0]) };
  await withToasts(async (said) => {
    const s = open('inboxItem', { id: 'oldBill:pur1' }, ctx);
    assert.ok(s.html.indexOf('Test Supplier') > 0 && s.html.indexOf('Put away by Vajid until 14 December') > 0, s.html);
    await s.tap('awBack');
    const w = ctx.writes[0].obj;
    assert.deepStrictEqual([w.key, w.state, w.by, w.kind, w.row], [c.meta[0].key, 'back', 'u-own', 'oldBill', 'oldBill:pur1']);
    assert.ok(w.tap && w.tap !== 't-old', 'a new tap');
    assert.deepStrictEqual([s.closed, said], [1, [W.t('awIsBack')]]);
    assert.ok(!without(c, 'oldBill:pur1'));
  });
});
test('the sheet of what is put away: a row each with the way back, none whose matter is settled, and "Nothing is put away"', async () => {
  const c = start(), ctx = ctxFor(c);
  const about = ['oldBill:pur1', 'breakdown:b3'].map((id) => the(c, id).why);
  c.meta = [putRec(the(c, 'oldBill:pur1')), putRec(the(c, 'breakdown:b3'), { by: 'u-sup' })];
  DBX.meta = {}; c.meta.forEach((m) => { DBX.meta[m.key] = clone(m); });
  await withToasts(async () => {
    const s = open('inboxAway', {}, ctx);
    assert.ok(about.every((why) => why && s.html.indexOf(Kit.esc(why)) > 0), 'the list does not say what each is about, and one bus can have two: ' + s.html);
    assert.ok(s.html.indexOf('Test Supplier') > 0 && s.html.indexOf('XX00 AW 0003') > 0 && s.html.indexOf('Put away by Asha until') > 0 && s.html.indexOf('Put away by Vajid until') > 0, s.html);
    c.purchases[0].paymentStatus = 'paid';
    s.spec.fresh(s.handle);
    assert.ok(s.html.indexOf('Test Supplier') < 0, 'a paid bill is still listed');
    await s.tap('awBack');
    assert.deepStrictEqual(ctx.writes.map((w) => [w.obj.row, w.obj.state]), [['breakdown:b3', 'back']]);
    assert.ok(s.html.indexOf('Nothing is put away') > 0 && s.closed === 0, s.html);
  });
});

/* ------------------------------------------------------------------ the list */

/* the screen draws by regions; the first draw is the whole page */
function drawn(ctx, chip, q) {
  const el = { innerHTML: '', addEventListener() {}, contains: () => true, querySelector: () => null };
  I._state.chip = chip || 'all'; I._state.q = q || '';
  reg.screens.inbox.render(el, ctx);
  return el.innerHTML;
}
test('the list\'s last row: "Put away (2)", also when nothing else waits, only under All; none when nothing is put away', () => {
  const c = start();
  assert.ok(drawn(ctxFor(c)).indexOf('inbox-away-list') < 0);
  c.meta = [putRec(the(c, 'oldBill:pur1')), putRec(the(c, 'breakdown:b3'))];
  const html = drawn(ctxFor(c));
  assert.ok(html.indexOf('Put away (2)') > 0 && html.indexOf('data-control="inbox-away-list"') > 0 && html.indexOf('data-args="oldBill:pur1"') < 0, 'the row, and not the bill');
  assert.ok(drawn(ctxFor(c), 'money').indexOf('inbox-away-list') < 0, 'under Money');
  assert.ok(drawn(ctxFor(c), 'all', 'XX00').indexOf('inbox-away-list') < 0, 'in a search');
  I._state.chip = 'all'; I._state.q = '';
  /* only the two put away, nothing else */
  const only = Object.assign(world(), { audits: [], ledger: [], challans: [], buses: buses.map((b) => Object.assign({}, b, { docs: [] })), drivers: [], jobcards: [], nightlist: [], gatepasses: [], gatechecks: [], driverreports: [] });
  only.meta = [putRec(the(only, 'oldBill:pur1')), putRec(the(only, 'breakdown:b3'))];
  global.S.cache = only;
  const none = drawn(ctxFor(only));
  assert.ok(none.indexOf('Nothing needs you') > 0 && none.indexOf('Put away (2)') > 0, 'nothing waits');
});

runAll();
