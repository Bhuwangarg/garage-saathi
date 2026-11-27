/* Garage Saathi v2 -- round 3, the rules behind the garage's own day, one check each. Run: node test_v2_daily_work.js
 *
 * The order (evidence/round3-check/ORDER.md) in seven items, and the rule each check holds:
 *   1. a card can be closed: before and after photos are taken in like the bill; a greyed Close says what is missing;
 *      the old app's photo lists (URL strings) draw as pictures; the close is said once;
 *   2. more than one mechanic: the crew sheet shows the card's crew row by row, pre-chooses nobody, refuses the same
 *      mechanic twice and nobody at all, and writes the old app's shape;
 *   3. "I need a part" saves: the one picker, Save waiting for a part and a quantity, the old app's request shape
 *      (an id the server merges by); Store -> Issue's quantity box is not redrawn under the cursor;
 *   4. stock received by hand and from a read bill: the old app's purchase, part, vendor and ledger shapes, a part and a
 *      supplier not on the list, `Sync.aiBill` (the function that exists), the photo taken onto the sheet;
 *   5. a tyre or a battery not on the register can be fitted, in the old app's shape;
 *   6. "Log service" saves with what the server takes for a closed card, and its photos are received;
 *   7. saved state at once: a store's signature moves on any edit, and "somebody changed this card" is asked only when
 *      the sheet's own fields changed under it. Plus the photo queue (one entry per photo, and a record waits for its
 *      upload while uploads are going), which is what makes "the photos reach the server" hold; and the three races the
 *      hand run led to, all measured before they were fixed: a photo already sent put back as bytes by a save holding
 *      an older copy (Q3), the photo swap writing over a Close made at that moment (Q4, on DB.patch, Q6), and a save
 *      made while its record's push is out, dropped from the list with it (Q5).
 * Each rule is broken once below (MUTANTS) and a check must go red. The day itself, with real input in a real browser,
 * is test_v2_daily_work_browser.js.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

/* =====================================================================================================
 * THE SCREENS in one stub window, loaded in the page's order. `patch` replaces a file's source for a mutant.
 * ===================================================================================================== */
const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'ui/picker.js', 'ui/passes.js',
             'fmt.js', 'odo.js', 'cost.js', 'outside.js', 'caps.js', 'router.js',
             'screens/jobcard.js', 'screens/jobs.js', 'screens/store.js', 'screens/fuel.js', 'screens/buses.js'];
let PATCH = {};

function el(tag, attrs) {
  const e = {
    tagName: String(tag || 'div').toUpperCase(), attrs: Object.assign({}, attrs || {}), html: '', writes: 0, children: [], value: '',
    setAttribute(k, v) { e.attrs[k] = String(v); }, getAttribute(k) { return Object.prototype.hasOwnProperty.call(e.attrs, k) ? e.attrs[k] : null; },
    removeAttribute(k) { delete e.attrs[k]; }, hasAttribute(k) { return Object.prototype.hasOwnProperty.call(e.attrs, k); },
    insertAdjacentHTML(pos, h) { e.writes++; e.html += String(h); }, addEventListener() {}, focus() { e.focused = true; },
    querySelector(sel) { return e.find ? e.find(sel) : null; }, querySelectorAll(sel) { return e.findAll ? e.findAll(sel) : []; },
    closest(sel) { return e.up ? e.up(sel) : null; },
  };
  Object.defineProperty(e, 'innerHTML', { get: () => e.html, set: (v) => { e.html = String(v); e.writes++; } });
  Object.defineProperty(e, 'textContent', { get: () => e.text || '', set: (v) => { e.text = String(v); } });
  return e;
}

function fakeDB(seed) {
  const data = {};
  Object.keys(seed || {}).forEach((s) => { data[s] = {}; (seed[s] || []).forEach((r) => { data[s][r.id] = clone(r); }); });
  return {
    puts: [],
    async get(store, id) { const v = (data[store] || {})[id]; return v ? clone(v) : null; },
    async all(store) { return Object.keys(data[store] || {}).map((k) => clone(data[store][k])); },
    async put(store, obj) {
      obj.updatedAt = obj.updatedAt || Date.now();
      (data[store] || (data[store] = {}))[obj.id] = clone(obj);
      this.puts.push({ store, obj: clone(obj) });
      return obj;
    },
    row(store, id) { const v = (data[store] || {})[id]; return v ? clone(v) : null; },
    setRow(store, obj) { (data[store] || (data[store] = {}))[obj.id] = clone(obj); },
    markDirty() {}, dirtySnapshot() { return new Set(); }, clearDirty() {},
  };
}

function load(o) {
  o = o || {};
  const listeners = {};
  const sel = {};                      // selector -> element, for document.querySelector
  const toasts = [], sheets = [], confirms = [], queued = [], mounts = [];
  const db = fakeDB(o.db);
  const sandbox = {
    console: { warn() {}, error() {}, info() {}, log() {} },
    navigator: { onLine: o.offline ? false : true, language: 'en', userAgent: 'node' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      documentElement: { lang: 'en', getAttribute: () => null, setAttribute() {} },
      addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
      querySelector: (s) => (Object.prototype.hasOwnProperty.call(sel, s) ? sel[s] : null),
      querySelectorAll: () => [], getElementById: () => null, createElement: (t) => el(t),
      head: { appendChild() {} }, body: null, activeElement: null,
    },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    FileReader: function () { const r = this; r.readAsDataURL = (f) => setTimeout(() => { r.result = f && f.data; if (r.onload) r.onload(); }, 0); },
    setTimeout, clearTimeout, setInterval, clearInterval, Promise, Object, Array, JSON, Math, Date, Number, String,
    S: { user: o.me || null, route: null, cache: o.cache || {} },
    DB: db,
    Sync: Object.assign({
      info: () => ({ pending: 0, lastSyncAt: Date.now() - 60000, status: o.offline ? 'offline' : 'synced', lastError: '' }),
      queuePhoto: (s, i, f, d) => queued.push([s, i, f, d]),
      refused: () => [],
    }, o.sync || {}),
    Cache: { load: async () => ({}), sig: () => '0', sigOf: () => '0', reads: () => 0, unread: () => [] },
    Boot: { density: () => 'yard', replica: () => ({ behind: 0, complete: true }) },
    Shell: { mount: (id, p) => { mounts.push([id, p]); return true; }, body: () => true },
    V2: {
      openSheet: (title, body) => { sheets.push({ title, body: String(body) }); return el('dialog'); },
      closeSheet: () => { sheets.push({ closed: true }); },
      confirmDialog: (text, opts) => { confirms.push({ text, opts }); return Promise.resolve(o.confirm === true); },
      toast: (text, opts) => { toasts.push({ text, kind: opts && opts.kind }); return el('div'); },
    },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  // A file the tree does not have (an older commit, run to see these checks red there) is skipped, not fatal.
  for (const f of SRC) { if (PATCH[f] || fs.existsSync(V2(f))) vm.runInContext(PATCH[f] || read(V2(f)), ctx, { filename: f }); }
  if (o.route) sandbox.Router.current = () => o.route;
  return { win: sandbox, db, toasts, sheets, confirms, queued, mounts, listeners, sel,
    fire: async (type, ev) => { for (const fn of (listeners[type] || []).slice()) await fn(ev); } };
}

const NOW = Date.now();
const USERS = [{ id: 'u-sup', role: 'supervisor', name: 'Vajid' }, { id: 'u-own', role: 'owner', name: 'Bhuwan' },
  { id: 'u-m1', role: 'mechanic', name: 'Mukesh' }, { id: 'u-m2', role: 'mechanic', name: 'Imran' },
  { id: 'u-m3', role: 'mechanic', name: 'Vijay' }, { id: 'u-store', role: 'store', name: 'Suresh' }];
const me = (id) => USERS.filter((u) => u.id === id)[0];
const card = (over) => Object.assign({ id: 'j1', busId: 'b1', problem: 'Brake noise', status: 'open', priority: 'medium',
  assignees: [{ userId: 'u-m1', task: '' }], assignedTo: 'u-m1', enterAt: NOW - 3600000, startAt: null, completeAt: null, outAt: null,
  beforePhotos: [], afterPhotos: [], partsUsed: [], partRequests: [], coreReturns: [], externalVendor: '', updatedAt: NOW - 60000 }, over || {});
const PARTS = [{ id: 'p1', name: 'Oil filter 0001', partNo: 'OF-0001', qty: 6, unit: 'pc', unitCost: 250 },
  { id: 'p2', name: 'Air filter 0003', partNo: 'AF-0003', qty: 6, unit: 'pc', unitCost: 250 },
  { id: 'p3', name: 'Brake pad 0010', partNo: 'BP-0010', qty: 2, unit: 'set', unitCost: 900 }];
const cacheOf = (cards) => ({ jobcards: cards, buses: [{ id: 'b1', regNo: 'RJ14 PB 1001' }], users: USERS, parts: PARTS, ledger: [],
  gatepasses: [], vendors: [{ id: 'vend-1', name: 'Jain Motors' }], components: [], purchases: [], audits: [] });
function jobcardModel(l, c, who) {
  l.win.S.user = me(who || 'u-sup');
  l.win.S.cache = cacheOf([c]);
  return { route: 'jobcard', params: { id: c.id }, user: l.win.S.user, role: l.win.S.user.role, cache: l.win.S.cache, density: 'yard' };
}

/* ======================================================================== 1. A CARD CAN BE CLOSED */

test('1a a photo chosen for before or after goes onto the card, is queued for upload, and the card is drawn again', async () => {
  for (const name of ['before', 'after']) {
    const c = card();
    const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
    l.win.S.cache = cacheOf([c]);
    l.win.Jobcard.mount();
    await l.fire('change', { target: { getAttribute: (a) => (a === 'name' ? name : null), files: [{ data: 'data:image/png;base64,QQ' + name }], value: 'x' } });
    await new Promise((r) => setTimeout(r, 5));
    const row = l.db.row('jobcards', 'j1');
    const field = name === 'before' ? 'beforePhotos' : 'afterPhotos';
    assert.deepStrictEqual(row[field], ['data:image/png;base64,QQ' + name], 'a ' + name + ' photo did not reach the card: ' + JSON.stringify(row[field]));
    assert(l.queued.some((q) => q[0] === 'jobcards' && q[1] === 'j1' && q[2] === field), 'the ' + name + ' photo was not queued for upload');
  }
});

test('1b nothing is added for a mechanic or the store, or to a closed card; the bill stays outsideJob\'s', async () => {
  const l = load({ db: { jobcards: [card(), card({ id: 'j2', status: 'done' })] } });
  const J = l.win.Jobcard;
  assert.strictEqual(J.mayAddPhoto(card(), me('u-m1'), 'beforePhotos'), false, 'a mechanic may add a before photo');
  assert.strictEqual(J.mayAddPhoto(card(), me('u-store'), 'afterPhotos'), false, 'the store may add an after photo');
  assert.strictEqual(J.mayAddPhoto(card({ status: 'done' }), me('u-sup'), 'afterPhotos'), false, 'a photo was added to a closed card');
  assert.strictEqual(J.mayAddPhoto(card(), me('u-sup'), 'beforePhotos'), true, 'the supervisor may not add a before photo');
  assert.strictEqual(J.mayAddPhoto(card({ externalVendor: 'Sharma' }), me('u-m1'), 'billPhotos'), false, 'a mechanic may add the bill');
});

test('1c the old app\'s photo lists, URL strings, draw as pictures; a photo still on its way says "Sending"', () => {
  const l = load();
  const c = card({ beforePhotos: ['https://x/u1.jpg', '/uploads/u2.jpg'], afterPhotos: ['data:image/png;base64,AA'] });
  const html = l.win.Jobcard.render(jobcardModel(l, c));
  assert(/<img class="photo-img" src="https:\/\/x\/u1\.jpg"/.test(html) && /src="\/uploads\/u2\.jpg"/.test(html), 'the stored photos drew as blank tiles');
  assert(/Sending/.test(html), 'a photo on its way to the server does not say so');
  const off = l.win.Jobcard.photoTiles(['data:image/png;base64,AA'], true)[0];
  assert(off.local && !off.pending, 'offline, a photo only on this phone is not said to be');
});

test('1d a greyed Close says what is missing, and only the greyed one does', async () => {
  const c = card({ beforePhotos: ['u1'] });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  const html = l.win.Jobcard.render(jobcardModel(l, c));
  const b = /<button[^>]*data-act="jobClose"[^>]*>/.exec(html.split('jc-actions')[1] || '');
  assert(b && /aria-disabled="true"/.test(b[0]) && /data-why="photos"/.test(b[0]), 'the short Close is not greyed with its reason: ' + (b && b[0]));
  l.win.Jobcard.mount();
  const btn = el('button', { 'data-act': 'jobClose', 'aria-disabled': 'true', 'data-why': 'photos' });
  btn.closest = (s) => (s === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  const said = l.toasts.map((t) => t.text).join(' | ');
  assert(/Not closed yet\. Still needed: 1 before, 2 after\./.test(said), 'the greyed Close said: ' + JSON.stringify(said));
  const busy = el('button', { 'data-act': 'jobClose', 'aria-disabled': 'true' });
  busy.closest = (s) => (s === '[data-act]' ? busy : null);
  l.toasts.length = 0;
  await l.fire('click', { target: busy, preventDefault() {} });
  assert.strictEqual(l.toasts.length, 0, 'a Close that is "Closing..." spoke');
  const ready = card({ beforePhotos: ['a', 'b'], afterPhotos: ['c', 'd'] });
  const h2 = l.win.Jobcard.render(jobcardModel(l, ready));
  assert(!/data-why="photos"/.test(h2), 'a Close that is ready still carries the reason');
});

test('1e the close is said once, with what is still true', async () => {
  const c = card({ beforePhotos: ['a', 'b'], afterPhotos: ['c', 'd'] });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  const btn = el('button', { 'data-act': 'jobClose' });
  btn.closest = (s) => (s === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(l.db.row('jobcards', 'j1').status, 'done', 'the card did not close');
  assert.deepStrictEqual(l.toasts.map((t) => t.text), ['Card closed. Waiting for sign-off.'], 'the close said: ' + JSON.stringify(l.toasts));
});

/* ======================================================================== 2. MORE THAN ONE MECHANIC */

test('2a the crew sheet shows the card\'s crew row by row, offers every mechanic and anybody on the card, and pre-chooses nobody new', () => {
  const l = load();
  const J = l.win.Jobcard;
  const two = J.crewSheet(card({ assignees: [{ userId: 'u-m1', task: 'Electrical' }, { userId: 'u-x', task: 'Brakes' }] }), USERS);
  assert.strictEqual((two.match(/class="jc-crewrow"/g) || []).length, 2, 'the crew sheet does not show the two on the card');
  assert.strictEqual((two.match(/ selected/g) || []).length, 2, 'the crew\'s own names are not the ones chosen');
  assert(/value="u-x"/.test(two), 'somebody on the card who is not a mechanic any more was dropped from the sheet');
  assert(/value="Electrical"/.test(two) && /value="Brakes"/.test(two), 'the tasks are not on the sheet');
  const none = J.crewSheet(card({ assignees: [], assignedTo: null }), USERS);
  assert.strictEqual((none.match(/class="jc-crewrow"/g) || []).length, 1, 'an empty card has no row to fill');
  assert(!/ selected/.test(none), 'a mechanic was pre-chosen');
  assert(/u-m1/.test(none) && /u-m3/.test(none) && !/value="u-sup"/.test(none), 'the mechanics are not the ones offered');
  assert(/data-act="jobCrewAdd"/.test(two) && /data-act="jobCrewRemove"/.test(two), 'there is no way to add or remove a mechanic');
  assert(!/<form/.test(two), 'the crew sheet is a form, which Enter in the task box submits');
});

test('2b the old app\'s two refusals: the same mechanic twice, and nobody on a card that is not away', () => {
  const J = load().win.Jobcard;
  assert.strictEqual(J.crewProblem([{ userId: 'u-m1' }, { userId: 'u-m1' }], card()), 'jcCrewTwice');
  assert.strictEqual(J.crewProblem([], card()), 'jcCrewNeedOne');
  assert.strictEqual(J.crewProblem([], card({ outside: true })), null, 'a bus away at another town\'s workshop must be allowed nobody of ours');
  assert.strictEqual(J.crewProblem([{ userId: 'u-m1' }, { userId: 'u-m2' }], card()), null);
});

test('2c saving the crew writes the list and the first one, the old app\'s shape, and says "Saved" once', async () => {
  const c = card();
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.S.cache = cacheOf([c]);
  const rows = [['u-m1', 'Electrical'], ['u-m2', ' Brakes ']].map(([who, task]) => {
    const r = el('div');
    r.find = (s) => (s === '[data-crew-who]' ? { value: who } : s === '[data-crew-task]' ? { value: task } : null);
    return r;
  });
  const node = el('div', { 'data-sheet': 'crew', 'data-card': 'j1', 'data-opened': String(c.updatedAt),
    'data-was': JSON.stringify({ assignees: [{ userId: 'u-m1', task: '' }], assignedTo: 'u-m1' }) });
  node.findAll = (s) => (s === '[data-crewrow]' ? rows : s === '[data-field]' ? [] : []);
  node.find = () => null;
  l.sel['[data-sheet="crew"]'] = node;
  l.win.Jobcard.mount();
  const btn = el('button', { 'data-act': 'jobCrewSave' });
  btn.closest = (s) => (s === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  const row = l.db.row('jobcards', 'j1');
  assert.deepStrictEqual(row.assignees, [{ userId: 'u-m1', task: 'Electrical' }, { userId: 'u-m2', task: 'Brakes' }], 'the crew saved: ' + JSON.stringify(row.assignees));
  assert.strictEqual(row.assignedTo, 'u-m1', 'the first one is not the card\'s assignedTo');
  assert.deepStrictEqual(l.toasts.map((t) => t.text), ['Saved']);
});

/* ======================================================================== 3. "I NEED A PART" */

test('3a the request sheet is the picker and a blank quantity, with nothing chosen and Save waiting, and no form', () => {
  const l = load();
  const h = l.win.Jobcard.requestSheet(card(), PARTS);
  assert(/data-picker="jcPart"/.test(h) && /data-value=""/.test(h), 'the part is not the picker, opening empty');
  assert(!/<select/.test(h), 'the part is still a drop-down');
  assert(/data-act="jobRequestSave"[^>]*aria-disabled="true"/.test(h), 'Save is pressable before anything is chosen');
  assert(/Choose the part and type how many\./.test(h), 'the reason Save waits is not in words');
  assert(!/<form/.test(h), 'the request sheet is a form');
});

test('3b a request is written in the old app\'s shape: an id the server merges by, and the part\'s name', () => {
  const J = load().win.Jobcard;
  const r = J.requestRecord('p1', 3, PARTS, me('u-m1'), NOW);
  assert(/^pr-/.test(r.id), 'a request has no id: the server unions partRequests by id and would keep one of several');
  assert.strictEqual(r.partName, 'Oil filter 0001');
  assert.strictEqual(r.qty, 3); assert.strictEqual(r.status, 'requested'); assert.strictEqual(r.by, 'u-m1');
  assert.notStrictEqual(J.requestRecord('p1', 3, PARTS, me('u-m1'), NOW).id, r.id, 'two requests share an id');
});

test('3c the request card is not offered on a closed card, as in the old app', () => {
  const l = load();
  const h = l.win.Jobcard.render(jobcardModel(l, card({ status: 'done', closedBy: 'u-own' }), 'u-m1'));
  assert(!/data-act="jobRequest"/.test(h), 'a part can be asked for on a closed card');
});

test('3d Store -> Issue: typing the quantity redraws the foot and never the sheet, and a change that changes nothing redraws nothing', () => {
  const l = load({ me: me('u-store') });
  l.win.S.cache = cacheOf([card()]);
  const S = l.win.Store;
  S._issue({ cardId: 'j1', partId: 'p1', search: '', qty: '', reused: false, working: false });
  const foot = el('div'), body = el('div');
  l.sel['[data-sheet="issue"] [data-issue-foot]'] = foot;
  l.sel['dialog.ov-sheet .ov-body'] = body;
  const box = { getAttribute: (a) => (a === 'data-field' ? 'stIssueQty' : null), value: '2', hasAttribute: () => false };
  S.onField({ type: 'input', target: box });
  assert.strictEqual(body.writes, 0, 'typing the quantity redrew the whole sheet, the box with the cursor in it');
  assert(foot.writes === 1 && /Issue 2 pc Oil filter 0001/.test(foot.html), 'the confirmation did not follow the quantity');
  S.onField({ type: 'change', target: box });
  assert.strictEqual(foot.writes, 1, 'the box losing the cursor redrew the foot, and the Issue button under the mouse with it');
  const h = S.issueSheet(Object.assign({}, { cache: l.win.S.cache, role: 'store', user: me('u-store') }));
  void h;
  S._issue({ cardId: 'j1', partId: null, search: '', qty: '', reused: false, working: false });
  const sheet = S.issueSheet({ cache: l.win.S.cache, role: 'store', user: me('u-store') });
  assert(/data-picker="stIssuePart"/.test(sheet) && !/data-field="stIssueSearch"/.test(sheet), 'the part step is not the picker');
});

/* ======================================================================== 4. STOCK RECEIVED */

const VEND = [{ id: 'vend-1', name: 'Jain Motors' }];
const line = (o) => Object.assign({ key: 'k' + Math.random(), partId: null, newName: null, unit: 'pc', qty: '', rate: '', text: '', partNo: '' }, o);

test('4a five of a part received by hand: stock up by five, a ledger row, a bill row and its lines in the old app\'s shape', () => {
  const S = load().win.Store;
  const w = S.receiveWrites({ supplier: 'Jain Motors', billNo: 'B-1', total: '1250', paid: 'pending',
    lines: [line({ partId: 'p2', qty: '5', rate: '250' })] }, PARTS, VEND, me('u-store'), NOW);
  assert.strictEqual(w.vendor, null, 'a supplier on the list was made again');
  assert.strictEqual(w.purchase.vendorId, 'vend-1');
  assert.strictEqual(w.purchase.billNo, 'B-1'); assert.strictEqual(w.purchase.amount, 1250);
  assert.deepStrictEqual(clone(w.purchase.lines), [{ partId: 'p2', qty: 5, cost: 250 }], 'the bill lines are not the old app\'s {partId, qty, cost}');
  assert.strictEqual(w.purchase.paymentStatus, 'pending');
  assert.strictEqual(w.parts.length, 1); assert.strictEqual(w.parts[0].qty, 11, 'the stock did not go up by five');
  assert.deepStrictEqual([w.ledger[0].type, w.ledger[0].qty, w.ledger[0].reason], ['in', 5, 'Purchase from Jain Motors']);
  assert(/Air filter 0003 \u00d75/.test(w.purchase.items), 'the bill does not say what came: ' + w.purchase.items);
  assert(!('readByAi' in w.purchase), 'a bill typed by hand claims a reading');
});

test('4b a supplier not on the list and a part not in the catalogue are made with the bill; two lines of one part add up; paid is paid', () => {
  const S = load().win.Store;
  const w = S.receiveWrites({ supplier: 'Shree Ganesh Auto', billNo: '', total: '900', paid: 'paid',
    lines: [line({ newName: 'Clutch cable X9', unit: 'pc', qty: '2', rate: '125' }), line({ partId: 'p1', qty: '1', rate: '250' }), line({ partId: 'p1', qty: '2', rate: '250' })] },
    PARTS, VEND, me('u-store'), NOW);
  assert(w.vendor && w.vendor.name === 'Shree Ganesh Auto' && w.purchase.vendorId === w.vendor.id, 'the new supplier was not made');
  assert.strictEqual(w.made.length, 1, 'the new part was not made');
  const made = w.parts.filter((p) => p.id === w.made[0].id)[0];
  assert(made && made.qty === 2 && made.name === 'Clutch cable X9' && made.unit === 'pc' && made.category === 'General', 'the new part: ' + JSON.stringify(made));
  const oil = w.parts.filter((p) => p.id === 'p1')[0];
  assert.strictEqual(oil.qty, 9, 'two lines of one part did not add up (6 + 1 + 2): ' + oil.qty);
  assert.strictEqual(w.purchase.paymentStatus, 'paid'); assert(w.purchase.paidAt > 0 && w.purchase.paidBy === 'u-store', 'paid is not recorded as paid');
});

test('4c the reading comes from Sync.aiBill, the function that exists, and its answer fills the sheet', async () => {
  let asked = null;
  const l = load({ me: me('u-store'), sync: { aiBill: async (photo) => { asked = photo; return { ok: true, model: 'claude-x',
    bill: { supplier: 'Jain Motors', billNo: 'JM-55', total: 1000, lines: [{ name: 'BRAKE PAD 0010', partNo: 'BP-0010', qty: 4, rate: 250 }, { name: 'SOMETHING ELSE', qty: 1, rate: 9 }] } }; } } });
  l.win.S.cache = cacheOf([card()]);
  const S = l.win.Store;
  S._receive({ photos: ['data:image/png;base64,BILL'], draft: null, reading: false, working: false });
  const before = S.receiveSheet({ cache: l.win.S.cache, role: 'store' });
  assert(/data-act="stReadBill"/.test(before), 'the reading is not offered although Sync can read');
  await S.onClick({ target: (() => { const b = el('button', { 'data-act': 'stReadBill' }); b.closest = (s) => (s === '[data-act]' ? b : null); return b; })(), preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(asked, 'data:image/png;base64,BILL', 'the photo was not sent to the reader');
  const d = S._receive().draft;
  assert(d && d.supplier === 'Jain Motors' && d.billNo === 'JM-55' && d.model === 'claude-x', 'the reading did not fill the sheet: ' + JSON.stringify(d));
  assert.strictEqual(d.lines[0].partId, 'p3', 'a line was not matched by its part number');
  assert.strictEqual(d.lines[1].partId, null, 'a line nobody can match was matched');
  const after = S.receiveSheet({ cache: l.win.S.cache, role: 'store' });
  assert(/Not matched to a part — these do not change stock/.test(after) && /SOMETHING ELSE/.test(after), 'the unmatched line was dropped');
  assert(!/\bSync\.bill\b/.test(read(V2('screens', 'store.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'the screen still asks for Sync.bill, which does not exist');
});

test('4d a bill can be entered by hand with no photo at all, and the photo, when one is taken, goes on the sheet', async () => {
  const l = load({ me: me('u-store') });
  l.win.S.cache = cacheOf([card()]);
  const S = l.win.Store;
  S._receive({ photos: [], draft: null, reading: false, working: false });
  assert(/data-act="stHandBill"/.test(S.receiveSheet({ cache: l.win.S.cache, role: 'store' })), 'with no photo there is no way to record the bill');
  l.sel['dialog.ov-sheet .ov-body'] = el('div');
  const input = { files: [{ data: 'data:image/png;base64,PH' }], value: 'c:/x.png',
    getAttribute: (a) => (a === 'name' ? 'bill' : null), hasAttribute: () => false, closest: (s) => (s === '[data-sheet="receive"]' ? {} : null) };
  await S.onField({ type: 'change', target: input });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepStrictEqual(clone(S._receive().photos), ['data:image/png;base64,PH'], 'the chosen photo did not go on the sheet');
});

test('4e what Save refuses, in the old app\'s words: no supplier, no amount, a line with a part and no quantity', () => {
  const S = load().win.Store;
  const d = (o) => Object.assign({ supplier: 'Jain Motors', total: '500', lines: [] }, o);
  assert.strictEqual(S.receiveProblem(d({ supplier: ' ' }), PARTS).why, 'stNeedSupplier');
  assert.strictEqual(S.receiveProblem(d({ total: '0' }), PARTS).why, 'stNeedAmount');
  assert.strictEqual(S.receiveProblem(d({ lines: [line({ partId: 'p1', qty: '' })] }), PARTS).why, 'stNeedLineQty');
  assert.strictEqual(S.receiveProblem(d({ lines: [line({ qty: '3' })] }), PARTS).why, 'stNeedLinePart');
  assert.strictEqual(S.receiveProblem(d({ lines: [line({ text: 'READ OFF THE BILL', qty: '3' })] }), PARTS), null, 'an unmatched line read off the bill blocks the save');
  assert.strictEqual(S.receiveProblem(d({ lines: [line({ partId: 'p1', qty: '5' })] }), PARTS), null);
});

/* ======================================================================== 5. A NEW TYRE OR BATTERY */

test('5a "Fit tyre" offers a tyre that is not on the list, first; with nothing waiting it is the one chosen; a named piece offers none', () => {
  const F = load().win.Fuel;
  const waiting = [{ id: 'c1', kind: 'tyre', state: 'removed', label: 'Tyre RL', serial: 'JK 77' }];
  const some = F.fitSheet({ kind: 'tyre', components: waiting, buses: [{ id: 'b1', regNo: 'RJ14 PB 1001' }], fills: [], meId: 'u-sup' });
  const opts = (some.match(/<option[^>]*>[^<]*/g) || []);
  assert(/value="__new"/.test(opts[1] || '') && /A new tyre, not on the list/.test(opts[1] || ''), 'the new tyre is not offered second, after Choose: ' + opts.join(' | '));
  assert(!/value="__new" selected/.test(some), 'the new tyre was chosen while a tyre was waiting');
  assert(/data-newpiece hidden/.test(some), 'the new tyre\'s fields show before it is chosen');
  const none = F.fitSheet({ kind: 'tyre', components: [], buses: [{ id: 'b1', regNo: 'RJ14 PB 1001' }], fills: [], meId: 'u-sup' });
  assert(/value="__new" selected/.test(none) && /data-field="serial"/.test(none) && !/data-newpiece hidden/.test(none), 'with nothing waiting the new tyre is not the one to fit');
  const bat = F.fitSheet({ kind: 'battery', components: [], buses: [], fills: [], meId: 'u-sup' });
  assert(/A new battery, not on the list/.test(bat) && /data-field="warranty"/.test(bat), 'a battery is not offered new with its warranty');
  const named = F.fitSheet({ kind: 'tyre', pieceId: 'c1', components: waiting, buses: [], fills: [], meId: 'u-sup' });
  assert(!/__new/.test(named), 'a sheet opened for one named piece offers a new one');
});

test('5b a new tyre is written in the old app\'s shape, on the bus, in service, with one Fitted entry; a battery carries its warranty', async () => {
  const l = load({ me: me('u-sup') });
  const F = l.win.Fuel;
  const v = F.validateFit({ pieceId: '__new', busId: 'b1', position: 'FL', odometer: '', serial: '' }, { lastKm: null, broken: false });
  assert(!v.ok && /Type the number on it\./.test(v.reason), 'a new tyre with no number was let through');
  const ok = F.validateFit({ pieceId: '__new', busId: 'b1', position: ' FL ', odometer: '', serial: ' MRF 4471 ' }, { lastKm: null, broken: false });
  assert(ok.ok && ok.serial === 'MRF 4471', 'a new tyre with its number was refused: ' + ok.reason);
  const res = await F.writeFit({ pieceId: '__new', busId: 'b1', vals: ok, kind: 'tyre', cost: '18500', warranty: '12' });
  const c = res.rec;
  assert(res.ok && /^cmp-/.test(c.id), 'no new piece was made');
  assert.deepStrictEqual([c.kind, c.label, c.serial, c.busId, c.position, c.state, c.cost, c.lifeKm, c.maxRefurb, c.warrantyMonths],
    ['tyre', 'Tyre FL', 'MRF 4471', 'b1', 'FL', 'in-service', 18500, 60000, 2, 0], 'the new tyre: ' + JSON.stringify(c));
  assert(c.history.length === 1 && c.history[0].type === 'install' && c.history[0].note === 'Fitted', 'the history: ' + JSON.stringify(c.history));
  assert(l.db.row('components', c.id), 'the piece was not written');
  const bat = (await F.writeFit({ pieceId: '__new', busId: 'b1', vals: ok, kind: 'battery', cost: '', warranty: '24' })).rec;
  assert.deepStrictEqual([bat.kind, bat.label, bat.lifeMonths, bat.warrantyMonths], ['battery', 'Battery FL', 36, 24], 'the battery: ' + JSON.stringify(bat));
});

/* ======================================================================== 6. LOG SERVICE */

test('6a Log service asks what the server takes: a before and an after photo here, the bill when an outside garage did it', () => {
  const B = load().win.Buses;
  assert.strictEqual(B.needOf({ before: 'a', after: '' }, ''), 'bsNeedBoth', 'one photo was enough for a service done here');
  assert.strictEqual(B.needOf({ before: 'a', after: 'b' }, ''), null);
  assert.strictEqual(B.needOf({ before: 'a', after: 'b' }, 'Sharma Motors'), 'bsNeedBill', 'an outside garage\'s service needs its bill');
  assert.strictEqual(B.needOf({ bill: 'c' }, 'Sharma Motors'), null);
  const here = B.servicePhotos({}, ''), out = B.servicePhotos({}, 'Sharma');
  assert(/name="serviceBefore"/.test(here) && /name="serviceAfter"/.test(here) && !/name="serviceBill"/.test(here), 'the photos asked for a service here');
  assert(/name="serviceBill"/.test(out) && !/name="serviceBefore"/.test(out), 'the photo asked for a service outside');
});

test('6b the service card carries its photos where the server looks for them', () => {
  const B = load().win.Buses;
  const here = B.serviceCard('b1', { problem: 'Oil', before: 'u1', after: 'u2' }, me('u-sup'));
  assert.deepStrictEqual(clone([here.beforePhotos, here.afterPhotos, here.billPhotos]), [['u1'], ['u2'], []], 'a service here: ' + JSON.stringify([here.beforePhotos, here.afterPhotos]));
  const out = B.serviceCard('b1', { problem: 'Oil', externalVendor: 'Sharma', bill: 'u3' }, me('u-sup'));
  assert.deepStrictEqual(clone([out.beforePhotos, out.afterPhotos, out.billPhotos]), [[], [], ['u3']], 'a service outside: ' + JSON.stringify(out.billPhotos));
  assert.strictEqual(out.status, 'done');
});

test('6c a photo chosen on the service sheet is received and wakes Save', async () => {
  const l = load({ me: me('u-sup'), db: { buses: [{ id: 'b1', regNo: 'RJ14 PB 1001' }] } });
  const B = l.win.Buses;
  B._service({ bus: 'b1', before: '', after: '', bill: '' });
  const save = el('button', { 'data-act': 'busServiceSave', 'aria-disabled': 'true' });
  const why = el('p'), box = el('div');
  const form = el('form', { 'data-sheet': 'service', 'data-bs-bus': 'b1' });
  form.find = (s) => (s === '[data-field="externalVendor"]' ? { value: '' } : s === '[data-bs-photos]' ? box : s === '[data-bs-need]' ? why : s === '[data-act="busServiceSave"]' ? save : null);
  l.sel['[data-sheet="service"]'] = form;
  B.mount();
  for (const name of ['serviceBefore', 'serviceAfter']) {
    await l.fire('change', { target: { getAttribute: (a) => (a === 'name' ? name : null), files: [{ data: 'data:image/png;base64,' + name }] } });
    await new Promise((r) => setTimeout(r, 5));
  }
  const s = B._service();
  assert(s.before && s.after, 'the photos were not received: ' + JSON.stringify(s));
  assert(!save.hasAttribute('aria-disabled'), 'Save did not wake with both photos');
});

/* ======================================================================== 7. THE SAVED STATE, AT ONCE */

test('7a "somebody changed this card" is asked only when a field the sheet writes changed under it, never for a re-stamp', async () => {
  const c = card({ updatedAt: NOW - 5000, odometer: null });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup') });
  const J = l.win.Jobcard;
  // The server's copy of the card this PC made: re-stamped, its empty sign-off fields taken off.
  const restamped = Object.assign({}, c, { updatedAt: NOW - 3000 }); delete restamped.verifiedBy;
  l.db.setRow('jobcards', restamped);
  const out = await J.saveField('j1', 'odometer', 48210, c.updatedAt, J.wasOf(c, ['odometer']));
  assert(out && out.odometer === 48210, 'the save did not go through');
  assert.strictEqual(l.confirms.length, 0, 'a re-stamp alone asked "somebody changed this card"');
  // Somebody else really did change the odometer meanwhile: that is asked.
  l.db.setRow('jobcards', Object.assign({}, l.db.row('jobcards', 'j1'), { odometer: 50000, updatedAt: NOW }));
  const r = await J.saveField('j1', 'odometer', 48300, NOW - 3000, { odometer: 48210 });
  assert.strictEqual(r, null, 'a real change under the sheet was saved over without asking');
  assert.strictEqual(l.confirms.length, 1);
  // Another person's change to ANOTHER field is kept, not asked about.
  assert.strictEqual(J.changedUnder({ odometer: 1, startAt: 99 }, { odometer: 2 }, { odometer: 1 }), false);
  assert.strictEqual(J.changedUnder({ odometer: 1 }, { odometer: 2 }, null), true, 'with no record of what the sheet opened on it must ask');
});

test('7b every sheet that saves through the guard carries what it opened on', () => {
  const J = load().win.Jobcard;
  const c = card({ odometer: 100 });
  for (const [name, html] of [['time', J.timeSheet('enterAt', c)], ['odo', J.odoSheet(c, 50)], ['away', J.awaySheet(c, {})], ['crew', J.crewSheet(c, USERS)]]) {
    assert(/data-was="/.test(html), 'the ' + name + ' sheet carries no record of what it opened on');
  }
});

test('7c a store\'s signature moves when a record is edited under a newer one, so a save shows without a reload', () => {
  const Cache = require('./v2/cache.js');
  const rows = [{ id: 'a', updatedAt: NOW + 86400000 }, { id: 'b', updatedAt: NOW - 60000 }];
  const edited = [{ id: 'a', updatedAt: NOW + 86400000 }, { id: 'b', updatedAt: NOW }];
  assert.notStrictEqual(Cache.storeSig(rows), Cache.storeSig(edited), 'an edit under a record stamped in the future left the signature alone');
  assert.strictEqual(Cache.storeSig(rows), Cache.storeSig(clone(rows)), 'the same rows read twice signed differently');
});

/* ======================================================================== THE PHOTO QUEUE (v2/sync.js) */
/* The real v2/db.js and v2/sync.js against an in-memory IndexedDB and a fake server, as test_v2_own_state.js runs them.
 *
 * TRANSACTIONS RUN ONE AFTER ANOTHER, in the order they were opened: a transaction's requests wait until the one
 * before it has completed, as a browser runs readwrite transactions over one store (stricter than a browser for
 * read-only ones, which only orders what a browser could order the same way). Q4 and Q6 depend on it: a stand-in
 * that let a write land inside another transaction could not tell a read-and-write done in one transaction from one
 * done in two. `opened` counts the transactions, for Q6. */
function newIDB() {
  const stores = {};
  let version = 0;
  const line = [];                     // transactions waiting their turn; line[0] is the one running
  const idb = { opened: 0 };
  function tx() {
    const t = { oncomplete: null, onerror: null, onabort: null, error: null };
    let pending = 0, settled = false, started = false;
    const held = [];
    const finish = () => { settled = true; if (t.oncomplete) t.oncomplete(); line.shift(); if (line.length) line[0].begin(); };
    const sched = () => setTimeout(() => { if (!started || pending || settled) return; finish(); }, 0);
    const run = (r, fn) => { pending++;
      setTimeout(() => { pending--; try { r.result = fn(); } catch (e) { r.error = e; if (r.onerror) r.onerror(); sched(); return; } if (r.onsuccess) r.onsuccess(); sched(); }, 0); };
    const request = (fn) => { const r = { onsuccess: null, onerror: null, result: undefined }; if (started) run(r, fn); else held.push([r, fn]); return r; };
    t.begin = () => { started = true; held.splice(0).forEach((x) => run(x[0], x[1])); sched(); };
    t.objectStore = (n) => { const s = stores[n]; if (!s) throw new Error('NotFoundError: ' + n);
      return { transaction: t, get: (k) => request(() => clone(s.rows.get(String(k)))), getAll: () => request(() => [...s.rows.values()].map(clone)),
        put: (o) => request(() => { s.rows.set(String(o[s.keyPath]), clone(o)); return o[s.keyPath]; }),
        delete: (k) => request(() => { s.rows.delete(String(k)); }), clear: () => request(() => { s.rows.clear(); }) }; };
    idb.opened++;
    line.push(t);
    if (line.length === 1) t.begin();
    return t;
  }
  const db = { objectStoreNames: { contains: (n) => !!stores[n] }, createObjectStore: (n, o) => { stores[n] = { keyPath: o.keyPath, rows: new Map() }; return {}; },
    transaction: () => tx(), close() {}, onversionchange: null };
  idb.open = function (name, v) { const req = { result: null }; setTimeout(() => { req.result = db; if (v > version) { version = v; if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } }); } if (req.onsuccess) req.onsuccess(); }, 0); return req; };
  idb.databases = async () => [];
  return idb;
}
function syncPage(o) {
  o = o || {};
  const store = Object.assign({}, o.store || {});
  const ls = { getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const timers = new Set();
  const server = { pushes: [], uploads: 0, uploadOk: o.uploadOk !== false, gate: null, pushGate: null };
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, clone: () => ({ json: async () => body }), headers: { get: () => null } });
  const idb = newIDB();
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} }, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error, URL,
    indexedDB: idb,
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; }, clearTimeout: (id) => { timers.delete(id); clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; }, clearInterval: (id) => { timers.delete(id); clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' }, AbortController: undefined,
    PullApply: require('./v2/pullapply.js'),
    async fetch(url, opts) {
      const u = String(url);
      if (u.indexOf('/upload') >= 0) {
        const n = ++server.uploads;
        if (server.gate) { const g = server.gate; server.gate = null; await g(); }
        return server.uploadOk ? res(200, { url: '/uploads/p' + n + '.jpg' }) : res(503, { error: 'storage' });
      }
      if (u.indexOf('/push') >= 0) {
        const b = JSON.parse(opts.body);
        if (server.pushGate) await server.pushGate(b.records);       // the gate takes itself off when it has fired
        server.pushes.push(clone(b.records));
        return res(200, { ok: true, applied: b.records.length, rejected: 0, refused: [], maxRev: 0 });
      }
      if (u.indexOf('/pull') >= 0) return res(200, { records: [], maxRev: 1, more: false, tableMax: 1 });
      return res(200, { ok: true });
    },
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.window.localStorage = ls; sandbox.window.addEventListener = () => {};
  const ctx = vm.createContext(sandbox);
  vm.runInContext(PATCH['db.js'] || read(V2('db.js')), ctx, { filename: 'v2/db.js' });
  vm.runInContext(PATCH['sync.js'] || read(V2('sync.js')), ctx, { filename: 'v2/sync.js' });
  return { server, store, idb, DB: vm.runInContext('DB', ctx), Sync: vm.runInContext('Sync', ctx), stop: () => timers.forEach((id) => { clearTimeout(id); clearInterval(id); }) };
}
const SIGNED_IN = () => ({ v2Token: 'u-sup.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig', v2SyncActor: 'u-sup' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function syncing() {
  const h = syncPage({ store: SIGNED_IN() });
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  h.Sync.start({});
  await sleep(60);
  return h;
}
async function ticks(h, n) { for (let i = 0; i < n; i++) { if (h.Sync.tick) await h.Sync.tick(); await sleep(20); } }
const sentOf = (h, id) => [].concat.apply([], h.server.pushes).filter((r) => r.id === id);
const shown = (list) => JSON.stringify((list || []).map((p) => (String(p).indexOf('data:') === 0 ? 'bytes ' + String(p).slice(22, 30) : p)));
const hops = (k, fn) => { if (k <= 0) { fn(); return; } setTimeout(() => hops(k - 1, fn), 0); };
const PHOTO_A = 'data:image/png;base64,QUFBQUFBQUFB', PHOTO_B = 'data:image/png;base64,QkJCQkJCQkJC';

test('Q1 two photos queued for one list field are two entries, and the same photo twice is one', () => {
  const h = syncPage();
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', 'data:image/png;base64,ONE');
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', 'data:image/png;base64,TWO');
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', 'data:image/png;base64,TWO');
  const q = JSON.parse(h.store['v2PhotoQueue'] || h.store['photoQueue'] || '{}');
  const vals = Object.keys(q).map((k) => q[k]).sort();
  h.stop();
  assert.deepStrictEqual(clone(vals), ['data:image/png;base64,ONE', 'data:image/png;base64,TWO'], 'the queue holds ' + JSON.stringify(q));
  assert(Object.keys(q).every((k) => k.split('|')[2] === 'beforePhotos'), 'a queue key does not name its field third: ' + Object.keys(q).join(', '));
});

test('Q2 a card is sent with its photos\' hosted URLs and never with their bytes while uploads are going', async () => {
  const h = syncPage({ store: { v2Token: 'u-sup.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig', v2SyncActor: 'u-sup' } });
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  h.Sync.start({});
  await new Promise((r) => setTimeout(r, 60));
  /* THE RACE: the second photo is put on the card while the first one's upload is on its way, so it is queued after
   * this tick's flush has taken its list. Without the wait it would go out as bytes in the same tick. */
  const c = card({ beforePhotos: ['data:image/png;base64,ONE'] });
  await h.DB.put('jobcards', c);
  h.server.gate = async () => {
    const cur = await h.DB.get('jobcards', 'j1');
    cur.beforePhotos = cur.beforePhotos.concat(['data:image/png;base64,TWO']);
    await h.DB.put('jobcards', cur);
    h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', 'data:image/png;base64,TWO');
  };
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', 'data:image/png;base64,ONE');
  for (let i = 0; i < 60 && !h.server.pushes.some((p) => p.some((r) => r.id === 'j1')); i++) { if (h.Sync.tick) await h.Sync.tick(); await new Promise((r) => setTimeout(r, 20)); }
  h.stop();
  const sent = [].concat.apply([], h.server.pushes).filter((r) => r.id === 'j1');
  assert(sent.length, 'the card was never sent');
  for (const r of sent) {
    assert(!JSON.stringify(r.data.beforePhotos).includes('data:'), 'the card went with a photo\'s bytes: ' + JSON.stringify(r.data.beforePhotos).slice(0, 120));
  }
  assert.deepStrictEqual(clone(sent[sent.length - 1].data.beforePhotos), ['/uploads/p1.jpg', '/uploads/p2.jpg'], 'the card did not carry both hosted URLs');
});

/* The hand run's own failure (the audit folder's evidence/round3/drivers/out/r3/day-try5): the closed card reached
 * the server holding one after photo as its bytes and the other as a link. A save had read the card while the first
 * photo was uploading and wrote it back, with the second photo, after the first one's link was written: the bytes
 * were back, and the first photo's queue entry was gone, so nothing held the card. Measured on the start commit and
 * on this branch before the fix (evidence/round3/races/race.js, E1), with exactly the server's state from that run. */
test('Q3 a photo already sent, put back on the card as bytes by a save that read the card before its link was written, goes to the server as its link', async () => {
  const h = await syncing();
  await h.DB.put('jobcards', card({ afterPhotos: [PHOTO_A] }));
  let held = null;
  h.server.gate = async () => { held = await h.DB.get('jobcards', 'j1'); };       // the screen reads while A uploads
  h.Sync.queuePhoto('jobcards', 'j1', 'afterPhotos', PHOTO_A);
  for (let i = 0; i < 300; i++) {                                                   // ...and writes once A's link is on
    const cur = await h.DB.get('jobcards', 'j1');
    if (held && cur && cur.afterPhotos.indexOf('/uploads/p1.jpg') >= 0) break;
    if (i % 5 === 0 && h.Sync.tick) h.Sync.tick();
    await sleep(5);
  }
  assert(held, 'the first photo\'s upload never started');
  held.afterPhotos = held.afterPhotos.concat([PHOTO_B]);
  await h.DB.put('jobcards', held);
  h.Sync.queuePhoto('jobcards', 'j1', 'afterPhotos', PHOTO_B);
  await ticks(h, 40);
  h.stop();
  const sent = sentOf(h, 'j1');
  assert(sent.length, 'the card was never sent');
  for (const r of sent) assert(!JSON.stringify(r.data.afterPhotos).includes('data:'), 'the card went with a photo\'s bytes: ' + shown(r.data.afterPhotos));
  assert.deepStrictEqual(clone(sent[sent.length - 1].data.afterPhotos), ['/uploads/p1.jpg', '/uploads/p2.jpg'], 'the card last went with ' + shown(sent[sent.length - 1].data.afterPhotos));
  const here = await h.DB.get('jobcards', 'j1');
  assert.deepStrictEqual(clone(here.afterPhotos), ['/uploads/p1.jpg', '/uploads/p2.jpg'], 'the card on the device holds ' + shown(here.afterPhotos));
});

/* The other direction of the same read-then-write: the photo swap read the card, a Close landed, and the swap wrote
 * the card as it had read it -- the close gone, on the device and so on the server. Measured before the fix (evidence/
 * round3/races/e3b.js: the save started 0 event-loop turns after the upload answered). Swept over the turns either side, so it
 * does not depend on one exact interleaving. */
test('Q4 the photo\'s link is written in one step with the read, so a Close saved at that very moment is kept, on the device and on the server', async () => {
  const lost = [];
  for (let k = 0; k <= 8; k++) {
    const h = await syncing();
    await h.DB.put('jobcards', card({ afterPhotos: [PHOTO_A] }));
    h.server.gate = async () => {
      hops(k, async () => { const cur = await h.DB.get('jobcards', 'j1'); cur.status = 'done'; await h.DB.put('jobcards', cur); });
    };
    h.Sync.queuePhoto('jobcards', 'j1', 'afterPhotos', PHOTO_A);
    await ticks(h, 25);
    h.stop();
    const here = await h.DB.get('jobcards', 'j1');
    const sent = sentOf(h, 'j1');
    const last = sent[sent.length - 1];
    if (here.status !== 'done' || !last || last.data.status !== 'done' || JSON.stringify(last.data.afterPhotos).includes('data:')) {
      lost.push(k + ' turns: device ' + here.status + ' ' + shown(here.afterPhotos) + ', server ' + (last ? last.data.status + ' ' + shown(last.data.afterPhotos) : 'nothing'));
    }
  }
  assert(!lost.length, 'a Close saved as the photo link was written did not survive: ' + lost.join('; '));
});

/* A save made while its record's push is on its way. The key was already on the list, so listing it again did
 * nothing, and the push's answer took it off: the save stayed on the device and never went. Measured on the start
 * commit (evidence/round3/races/race.js, E2). In the garage's day this is a Close pressed while the card's photos are going. */
test('Q5 a save made while its card\'s push is on its way goes to the server after it, and the card leaves the list only then', async () => {
  const h = await syncing();
  await h.DB.put('jobcards', card());
  h.server.pushGate = async (records) => {
    if (!records.some((r) => r.id === 'j1')) return;
    h.server.pushGate = null;
    const cur = await h.DB.get('jobcards', 'j1');
    cur.status = 'done';
    await h.DB.put('jobcards', cur);
  };
  await ticks(h, 40);
  h.stop();
  const sent = sentOf(h, 'j1');
  assert(sent.length >= 1 && sent[0].data.status === 'open', 'the push the Close was made during never went: ' + sent.map((r) => r.data.status).join(', '));
  assert(sent.some((r) => r.data.status === 'done'), 'the Close saved during the push never reached the server; it sent: ' + sent.map((r) => r.data.status).join(', '));
  assert.deepStrictEqual(JSON.parse(h.store.v2Outbox || '[]'), [], 'left to send: ' + h.store.v2Outbox);
});

/* DB.patch, the one-step read and write both fixes above stand on. */
test('Q6 DB.patch reads and writes a record in ONE transaction, takes the base as the record stood before, and writes nothing when told nothing changed', async () => {
  const h = syncPage();
  const told = [];
  await h.DB.putRaw('jobcards', card({ status: 'open' }));               // as the server has it: its own base
  if (h.DB.untouch) await h.DB.untouch('jobcards', 'j1');                // ...and the base gone, as after a push
  h.DB.onChange = (st, id) => told.push(st + '|' + id);
  const was = (await h.DB.get('jobcards', 'j1')).updatedAt;
  let opened = h.idb.opened;
  const none = await h.DB.patch('jobcards', 'j1', () => false);
  assert.strictEqual(none, null, 'a patch told nothing changed returned ' + JSON.stringify(none));
  assert.strictEqual((await h.DB.get('jobcards', 'j1')).updatedAt, was, 'a patch told nothing changed re-stamped the card');
  assert.deepStrictEqual(told, [], 'a patch told nothing changed listed the card to send');
  opened = h.idb.opened;
  const row = await h.DB.patch('jobcards', 'j1', (c) => { c.status = 'done'; });
  assert.strictEqual(h.idb.opened - opened, 1, 'the read and the write took ' + (h.idb.opened - opened) + ' transactions, not one');
  assert(row && row.status === 'done', 'the patch returned ' + JSON.stringify(row && row.status));
  const now = await h.DB.get('jobcards', 'j1');
  assert.strictEqual(now.status, 'done', 'the change did not land');
  assert(now.updatedAt > 0 && now.updatedAt !== was, 'the change was not stamped');
  assert.deepStrictEqual(told, ['jobcards|j1'], 'the change was listed to send ' + told.length + ' times');
  assert.deepStrictEqual(clone(await h.DB.touched('jobcards', 'j1')), ['status'], 'measured against its base, the card changed in: ' + JSON.stringify(await h.DB.touched('jobcards', 'j1')));
  assert.strictEqual(await h.DB.patch('jobcards', 'nope', () => true), null, 'a patch of a record that is not there wrote something');
  h.stop();
});

/* ===================================================================================================== MUTANTS */
const MUTANTS = [
  ['jobcard.js', 'only the bill photo is listened for (audit D1)', 'var field = PHOTO_FIELD[t.getAttribute(\'name\')];', 'var field = t.getAttribute(\'name\') === \'bill\' ? \'billPhotos\' : null;', /^1a/],
  ['jobcard.js', 'a mechanic may add photos', "return role !== 'mechanic' && role !== 'store';", 'return true;', /^1b/],
  ['jobcard.js', 'the photo lists go to the grid as strings again', 'var items = photoTiles(list, v.offline);', 'var items = list || [];', /^1c/],
  ['jobcard.js', 'a greyed Close says nothing', "if (el.getAttribute('data-why') === 'photos') explainClose();", '', /^1d/],
  ['jobcard.js', 'the close is not said', "    toast(say('jcClosedDone'), 'ok');\n", '', /^1e/],
  ['jobcard.js', 'the crew sheet is one select that overwrites the list', 'for (i = 0; i < on.length; i++) rows += crewRowHtml(people, on[i]);', 'rows += crewRowHtml(people, on[0]);', /^2a/],
  ['jobcard.js', 'the same mechanic twice is let through', "      if (seen[list[i].userId]) return 'jcCrewTwice';\n", '', /^2b/],
  ['jobcard.js', 'the crew save keeps only the first mechanic', "{ assignees: list, assignedTo: list.length ? list[0].userId : null }", "{ assignees: list.slice(0, 1), assignedTo: list.length ? list[0].userId : null }", /^2c/],
  ['jobcard.js', 'the request part is a drop-down again', "      ? P.html({ name: PART_PICK, label: say('jcPartSearch') })", "      ? '<select class=\"select\" data-field=\"partId\"></select>'", /^3a/],
  ['jobcard.js', 'a request is written with no id', "return { id: 'pr-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),", 'return {', /^3b/],
  ['jobcard.js', 'a part can be asked for on a closed card', 'if (v.mayRequest && !isClosed(v.card)) {', 'if (v.mayRequest) {', /^3c/],
  ['store.js', 'typing the quantity redraws the whole sheet', "issue.qty = String(t.value || ''); return repaintIssueFoot();", "issue.qty = String(t.value || ''); return repaintIssue();", /^3d/],
  ['store.js', 'the box losing the cursor redraws the foot', "if (!issue || issue.qty === String(t.value || '')) return;", 'if (!issue) return;', /^3d/],
  ['store.js', 'bill lines carry rate, not the old app\'s cost', 'lines.push({ partId: p.id, qty: qty, cost: rate });', 'lines.push({ partId: p.id, qty: qty, rate: rate });', /^4a/],
  ['store.js', 'two lines of one part do not add up', 'var cur = next[p.id];', 'var cur = null;', /^4b/],
  ['store.js', 'the reading asks for Sync.bill again', "return !offlineNow() && !!(s && typeof s.aiBill === 'function');", "return !offlineNow() && !!(s && typeof s.bill === 'function');", /^4c/],
  ['store.js', 'with no photo there is no hand entry', "+ '<button type=\"button\" class=\"btn\" data-act=\"stHandBill\">' + esc(say('stHandBill')) + '</button>';", "+ (arr(r.photos).length ? '<button type=\"button\" class=\"btn\" data-act=\"stHandBill\">' + esc(say('stHandBill')) + '</button>' : '');", /^4d/],
  ['store.js', 'a line with a part and no quantity is let through', "if (part && !(q > 0)) return { why: 'stNeedLineQty', field: '[data-line-row=\"' + l.key + '\"] [data-line-qty]' };", '', /^4e/],
  ['fuel.js', 'a new tyre needs no number', "if (v.pieceId === NEW_PIECE && !out.serial) { out.reason = say('ftNeedSerial'); return out; }", '', /^5b/],
  ['fuel.js', 'a new tyre is not made', "    if (o.pieceId === NEW_PIECE) {\n", '    if (false) {\n', /^5b/],
  ['buses.js', 'one photo is enough for a service done here', "return s && s.before && s.after ? null : 'bsNeedBoth';", "return s && (s.before || s.after) ? null : 'bsNeedBoth';", /^6a/],
  ['buses.js', 'the service photo goes in afterPhotos whoever did it', "billPhotos: vendor && bill ? [bill] : [],", 'billPhotos: [],', /^6b/],
  ['buses.js', 'nothing listens for the service photos', "      d.addEventListener('change', onChange);\n", '', /^6c/],
  ['jobcard.js', 'the stamp alone is "somebody changed this card" again', '&& c.updatedAt !== openedAt && changedUnder(c, patch, was)) {', '&& c.updatedAt !== openedAt) {', /^7a/],
  ['jobcard.js', 'the odometer sheet carries no record of what it opened on', "+ '\"' + wasAttr(card, ['odometer']) + '>'", "+ '\">'", /^7b/],
  ['cache.js', 'the signature is count and newest only again', "return arr.length + ':' + max + ':' + sum;", "return arr.length + ':' + max;", /^7c/],
  ['sync.js', 'one queue entry per field again', "while (photoQ[qk] !== undefined && photoQ[qk] !== dataUrl) qk = base + '|' + (++n);", '', /^Q1/],
  ['sync.js', 'a card goes before its photos have URLs', 'if (photosGo && photoWaits(key)) continue;', '', /^Q2/],
  ['sync.js', 'a photo already sent goes out as bytes again', 'if (rec && carriesHosted(rec.data)) {', 'if (false) {', /^Q3/],
  ['sync.js', 'the photo link is written as a get and a put again', "if (typeof DB.patch === 'function') {\n        /* In one step", "if (false) {\n        /* In one step", /^Q4/],
  ['sync.js', 'a save made during its push leaves the list with it', 'if (res.ok) for (const key of byKey.values()) { if (settled(key)) dropKey(key); }', 'if (res.ok) for (const key of byKey.values()) { dropKey(key); }', /^Q5/],
  ['db.js', 'DB.patch writes when told nothing changed', 'if (fn(row) === false) return;', 'fn(row);', /^Q6/],
  ['db.js', 'DB.patch takes the base after the change', "const base = withBase && !b.result ? _baseRow(store, id, row) : null;\n          const before = base ? JSON.parse(JSON.stringify(base)) : null;\n          if (fn(row) === false) return;",
    "if (fn(row) === false) return;\n          const before = withBase && !b.result ? _baseRow(store, id, row) : null;", /^Q6/],
  ['db.js', 'DB.patch reads in one transaction and writes in another',
    ["          if (before) t.objectStore(BASE_STORE).put(before);\n          t.objectStore(store).put(row);\n          wrote = row;", "      if (wrote) {\n        _markDirty(store);"],
    ["          wrote = row;", "      if (wrote) {\n        await this._write(store, wrote, false, undefined, gen);\n        _markDirty(store);"], /^Q[46]/],
];

async function runQueue(filter) {
  let red = 0;
  for (const t of QUEUE) {
    if (filter && !filter.test(t.name)) continue;
    try { await t.fn(); if (!filter) console.log('  ok  ' + t.name); } catch (e) {
      red++;
      if (!filter) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message || e).split('\n').join('\n        ')); }
      else if (process.env.V2DW_WHY) console.log('        (red: ' + t.name.slice(0, 3) + String(e && e.message || e).split('\n')[0].slice(0, 220) + ')');
    }
  }
  return red;
}

async function main() {
  await runQueue(null);
  for (const [file, what, from, to, which] of MUTANTS) {
    const key = file === 'cache.js' || file === 'sync.js' || file === 'db.js' ? file : 'screens/' + file;
    const real = read(V2(...key.split('/')));
    // A mutant is one replacement, or several made together (two lists of the same length).
    const froms = Array.isArray(from) ? from : [from], tos = Array.isArray(to) ? to : [to];
    const gone = froms.filter((f) => real.indexOf(f) < 0);
    if (gone.length) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in ' + key + ', so it proves nothing'); continue; }
    PATCH = { [key]: froms.reduce((src, f, i) => src.replace(f, tos[i]), real) };
    let red;
    if (key === 'cache.js') {
      // cache.js is read through require() in 7c: hand the check the patched module instead.
      const Module = require('module');
      const m = new Module(V2('cache.js')); m._compile(PATCH[key], V2('cache.js'));
      const saved = require.cache[require.resolve('./v2/cache.js')];
      require.cache[require.resolve('./v2/cache.js')] = { exports: m.exports, loaded: true, id: 'x' };
      red = await runQueue(which);
      if (saved) require.cache[require.resolve('./v2/cache.js')] = saved; else delete require.cache[require.resolve('./v2/cache.js')];
    } else red = await runQueue(which);
    PATCH = {};
    if (red) console.log('  ok  MUTANT must fail: ' + what);
    else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exitCode = fails ? 1 : 0;
}
main().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exitCode = 1; });
