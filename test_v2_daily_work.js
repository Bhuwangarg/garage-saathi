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

/* ROUND 3, RETURNED (27 Nov 2026): a photo goes through v2/ui/photos.js's shrinkPhoto, which draws the picture on a
 * canvas 900 px on its longest side and keeps the JPEG it gives (the old app's fileToThumb). These fakes let the real
 * function run in this page: every picture is 4000 x 3000, and the canvas hands back a small JPEG that names its own
 * size and the picture it was drawn from -- so a check sees the photo kept is the one made small. */
function FakeImage() {
  const img = this; let src = '';
  Object.defineProperty(img, 'src', { get: () => src, set: (v) => { src = String(v); img.naturalWidth = 4000; img.naturalHeight = 3000; setTimeout(() => { if (img.onload) img.onload(); }, 0); } });
}
function fakeCanvas() {
  const cv = { width: 0, height: 0, drawn: '', getContext: () => ({ drawImage: (img) => { cv.drawn = img.src; } }),
    toDataURL: () => 'data:image/jpeg;base64,small' + cv.width + 'x' + cv.height + '-' + cv.drawn.slice(-8) };
  return cv;
}
const smallOf = (src) => 'data:image/jpeg;base64,small900x675-' + String(src).slice(-8);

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
    // Round 3, returned: a photo is added in one step with the read (DB.patch), as v2/db.js does it.
    async patch(store, id, fn) {
      const row = (data[store] || {})[id] ? clone(data[store][id]) : null;
      if (!row || row._deleted || fn(row) === false) return null;
      row.updatedAt = Date.now();
      data[store][id] = clone(row); this.puts.push({ store, obj: clone(row) });
      return row;
    },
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
      querySelectorAll: () => [], getElementById: () => null, createElement: (t) => (t === 'canvas' ? fakeCanvas() : el(t)),
      head: { appendChild() {} }, body: null, activeElement: null,
    },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; },
    FileReader: function () { const r = this; r.readAsDataURL = (f) => setTimeout(() => { r.result = f && f.data; if (r.onload) r.onload(); }, 0); },
    Image: FakeImage,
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
    await new Promise((r) => setTimeout(r, 25));        // round 3 returned: the picture is made small first (two more turns)
    const row = l.db.row('jobcards', 'j1');
    const field = name === 'before' ? 'beforePhotos' : 'afterPhotos';
    // CHANGED ON PURPOSE, round 3 returned: what reaches the card is the picture made small, 900 px on its longest side.
    assert.deepStrictEqual(row[field], [smallOf('data:image/png;base64,QQ' + name)], 'a ' + name + ' photo did not reach the card made small: ' + JSON.stringify(row[field]));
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
  /* CHANGED ON PURPOSE, round 6 item 3 (27 Nov 2026): Close on a card done in the garage asks for the labour hours
   * first, as the old app does (docs/v2/plan/round6-close-labour-hours.md), so the card closes, and the close is said,
   * when the sheet's own Close is pressed. */
  hoursNode(l, '2');
  await l.fire('click', { target: pressAct('jobCloseHours'), preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  assert.strictEqual(l.db.row('jobcards', 'j1').status, 'done', 'the card did not close');
  assert.deepStrictEqual(l.toasts.map((t) => t.text), ['Card closed. Waiting for sign-off.'], 'the close said: ' + JSON.stringify(l.toasts));
});

/* ROUND 3, RETURNED A THIRD TIME: the photo that comes back to a Take photo the card has drawn over (the audit's ph4
 * "lost": a second camera opened 0.63 s after the first photo was handed over, the button it came from was gone, and the
 * second photo never reached the card). The input here has its own listeners, as a browser's has: the press is a click
 * on it, and the photo is its own 'change', which reaches the document only while the input is on the page. */
function captureInput(name, data) {
  const own = [];
  const t = { tagName: 'INPUT', type: 'file', isConnected: true, files: [{ data: data }], value: 'x',
    getAttribute: (a) => (a === 'name' ? name : a === 'type' ? 'file' : null), closest: () => null,
    addEventListener: (type, fn) => { if (type === 'change') own.push(fn); },
    removeEventListener: (type, fn) => { const i = own.indexOf(fn); if (i >= 0) own.splice(i, 1); } };
  t.photo = async (l) => {
    const ev = { type: 'change', target: t };
    for (const fn of own.slice()) await fn(ev);
    if (t.isConnected) await l.fire('change', ev);
    await new Promise((r) => setTimeout(r, 25));
  };
  return t;
}

test('G1 a Take photo pressed, and the card drawn again while the camera is open: the photo that comes back is put on the card, once', async () => {
  const c = card();
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  const t = captureInput('before', 'data:image/png;base64,QQlost');
  await l.fire('click', { target: t, preventDefault() {} });        // the press: the camera opens
  t.isConnected = false;                                             // the card drawn again meanwhile
  await t.photo(l);
  const row = l.db.row('jobcards', 'j1');
  assert.deepStrictEqual(row.beforePhotos, [smallOf('data:image/png;base64,QQlost')], 'the photo that came back to a button no longer on the page: ' + JSON.stringify(row.beforePhotos));
  assert.strictEqual(l.queued.filter((q) => q[2] === 'beforePhotos').length, 1, 'the photo was not queued for upload once');
});

test('G2 a photo that comes back to a Take photo still on the page is put on the card once, by the card as before', async () => {
  const c = card();
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  const t = captureInput('after', 'data:image/png;base64,QQhere');
  await l.fire('click', { target: t, preventDefault() {} });
  await t.photo(l);
  assert.deepStrictEqual(l.db.row('jobcards', 'j1').afterPhotos, [smallOf('data:image/png;base64,QQhere')], 'the photo is on the card ' + l.db.row('jobcards', 'j1').afterPhotos.length + ' times');
  assert.strictEqual(l.queued.filter((q) => q[2] === 'afterPhotos').length, 1, 'the photo was queued ' + l.queued.length + ' times');
});

test('G3 the photo goes on the card its Take photo was pressed on, even when another card is open by the time it comes back', async () => {
  const c = card(), c2 = card({ id: 'j2' });
  const route = { id: 'jobcard', params: { id: 'j1' } };
  const l = load({ db: { jobcards: [c, c2] }, me: me('u-sup'), route });
  l.win.S.cache = cacheOf([c, c2]);
  l.win.Jobcard.mount();
  const t = captureInput('after', 'data:image/png;base64,QQj1');
  await l.fire('click', { target: t, preventDefault() {} });
  t.isConnected = false;
  route.params = { id: 'j2' };                                       // another card on the screen meanwhile
  await t.photo(l);
  assert.deepStrictEqual(l.db.row('jobcards', 'j1').afterPhotos, [smallOf('data:image/png;base64,QQj1')], 'the card the photo was taken for holds ' + JSON.stringify(l.db.row('jobcards', 'j1').afterPhotos));
  assert.deepStrictEqual(l.db.row('jobcards', 'j2').afterPhotos, [], 'the photo went on another card');
});

test('G4 on the service sheet, an after photo taken while the sheet draws its photos again comes back to the sheet, once', async () => {
  const l = load({ me: me('u-sup'), db: { buses: [{ id: 'b1', regNo: 'RJ14 PB 1001' }] } });
  const B = l.win.Buses;
  B._service({ bus: 'b1', before: '', after: '', bill: '' });
  const save = el('button', { 'data-act': 'busServiceSave', 'aria-disabled': 'true' });
  const why = el('p'), box = el('div');
  const form = el('form', { 'data-sheet': 'service', 'data-bs-bus': 'b1' });
  form.find = (q) => (q === '[data-field="externalVendor"]' ? { value: '' } : q === '[data-bs-photos]' ? box : q === '[data-bs-need]' ? why : q === '[data-act="busServiceSave"]' ? save : null);
  l.sel['[data-sheet="service"]'] = form;
  B.mount();
  const t = captureInput('serviceAfter', 'data:image/png;base64,afterLost');
  await l.fire('click', { target: t, preventDefault() {} });        // the press: the camera opens
  t.isConnected = false;                                             // the sheet's photo box drawn again meanwhile
  await t.photo(l);
  assert.strictEqual(B._service().after, smallOf('data:image/png;base64,afterLost'), 'the after photo that came back to a button no longer on the page: ' + JSON.stringify(B._service().after));
});

/* ======================================================================== ROUND 6, ITEM 3: THE LABOUR HOURS AT CLOSE
 * docs/v2/plan/round6-close-labour-hours.md: Close on a card done in the garage asks for the labour hours, as the old
 * app's sheetCloseJob does: a stepper in half hours from the card's own hours, or 2, never below half an hour, and the
 * hours written in the same save as the close. */

const readyCard = (over) => card(Object.assign({ beforePhotos: ['a', 'b'], afterPhotos: ['c', 'd'] }, over || {}));
function pressAct(act, attrs) {
  const b = el('button', Object.assign({ 'data-act': act }, attrs || {}));
  b.closest = (s) => (s === '[data-act]' ? b : null);
  return b;
}
// The hours sheet as the page holds it once drawn: its box, its words and its minus button, found by the selectors
// jobcard.js asks for.
function hoursNode(l, value, cardId) {
  const box = el('input', { 'data-field': 'labourHours' }); box.value = String(value);
  const out = el('output'), less = el('button', { 'data-act': 'jobHoursLess' });
  const node = el('div', { 'data-sheet': 'closehours', 'data-card': cardId || 'j1' });
  node.find = (q) => (q === '[data-field="labourHours"]' ? box : q === '.jc-hours' ? out : q === '[data-act="jobHoursLess"]' ? less : null);
  l.sel['[data-sheet="closehours"]'] = node;
  return { node, box, out, less };
}
async function closeOn(c, who) {
  const l = load({ db: { jobcards: [c] }, me: me(who || 'u-sup'), route: { id: 'jobcard', params: { id: c.id } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  await l.fire('click', { target: pressAct('jobClose'), preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  return l;
}
const hoursSheets = (l) => l.sheets.filter((x) => x.body && /data-sheet="closehours"/.test(x.body));

test('H1 Close on a card done in the garage asks for the labour hours first: the card\'s own hours, or 2, and nothing is written yet', async () => {
  for (const [hrs, want] of [[undefined, '2'], [0, '2'], [3, '3']]) {
    const l = await closeOn(readyCard(hrs === undefined ? {} : { labourHours: hrs }));
    const sh = hoursSheets(l);
    assert.strictEqual(sh.length, 1, 'labourHours ' + hrs + ': Close did not ask for the hours: ' + JSON.stringify(l.sheets.map((x) => x.title)));
    assert.strictEqual(sh[0].title, 'Close this card', 'the sheet is titled ' + JSON.stringify(sh[0].title));
    assert(/Labour hours worked/.test(sh[0].body) && /Confirm the hours you worked, then close\./.test(sh[0].body), 'the old app\'s words are not on the sheet');
    assert(new RegExp('data-field="labourHours" value="' + want + '"').test(sh[0].body) && new RegExp('>' + want + ' hours<').test(sh[0].body),
      'labourHours ' + hrs + ': the stepper does not start at ' + want);
    assert(/data-act="jobHoursLess"[^>]*aria-label="Half an hour less"|aria-label="Half an hour less"/.test(sh[0].body) && /aria-label="Half an hour more"/.test(sh[0].body),
      'the stepper\'s buttons have no names');
    assert.notStrictEqual(l.db.row('jobcards', 'j1').status, 'done', 'the card closed before the hours were asked');
    assert.strictEqual(l.db.puts.length, 0, 'something was written before the hours were confirmed');
  }
});

test('H2 the stepper moves half an hour a press and never goes below half an hour', async () => {
  const l = await closeOn(readyCard({ labourHours: 3 }));
  const h = hoursNode(l, '3');
  await l.fire('click', { target: pressAct('jobHoursMore'), preventDefault() {} });
  assert.strictEqual(h.box.value, '3.5', 'one press of plus from 3 gave ' + h.box.value);
  assert.strictEqual(h.out.textContent, '3.5 hours', 'the figure reads ' + JSON.stringify(h.out.textContent));
  h.box.value = '2';
  for (let i = 0; i < 4; i++) await l.fire('click', { target: pressAct('jobHoursLess'), preventDefault() {} });
  assert.strictEqual(h.box.value, '0.5', 'four presses of minus from 2 gave ' + h.box.value);
  assert.strictEqual(h.less.getAttribute('aria-disabled'), 'true', 'minus is still offered at half an hour');
  await l.fire('click', { target: pressAct('jobHoursMore'), preventDefault() {} });
  assert.strictEqual(h.less.getAttribute('aria-disabled'), null, 'minus stays greyed above half an hour');
});

test('H3 the sheet\'s Close closes the card with the hours, in one save, and says so once', async () => {
  const l = await closeOn(readyCard({ labourHours: 3 }));
  hoursNode(l, '3.5');
  await l.fire('click', { target: pressAct('jobCloseHours'), preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  const row = l.db.row('jobcards', 'j1');
  assert.strictEqual(row.status, 'done', 'the card did not close');
  assert.strictEqual(row.labourHours, 3.5, 'the card closed with labourHours ' + row.labourHours);
  const writes = l.db.puts.filter((x) => x.store === 'jobcards');
  assert.strictEqual(writes.length, 1, 'the close took ' + writes.length + ' writes');
  assert(writes[0].obj.status === 'done' && writes[0].obj.labourHours === 3.5, 'the hours were not in the save that closed the card');
  assert.deepStrictEqual(l.toasts.map((x) => x.text), ['Card closed. Waiting for sign-off.'], 'the close said: ' + JSON.stringify(l.toasts));
  assert(l.sheets.some((x) => x.closed), 'the sheet stayed open');
});

test('H4 an outside card is not asked: its labour is in its bill', async () => {
  const l = await closeOn(readyCard({ externalVendor: 'Jain Motors', outsideJob: true, billPhotos: ['bill'] }));
  assert.strictEqual(hoursSheets(l).length, 0, 'an outside card was asked for the labour hours');
});

test('H5 a press that would not close asks nothing: photos still needed, a card already closed, a mechanic', async () => {
  const short = await (async () => {
    const c = card({ beforePhotos: ['a'] });
    const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
    l.win.S.cache = cacheOf([c]); l.win.Jobcard.mount();
    await l.fire('click', { target: pressAct('jobClose'), preventDefault() {} });
    await new Promise((r) => setTimeout(r, 5));
    return l;
  })();
  assert.strictEqual(hoursSheets(short).length, 0, 'a card still needing photos asked for the hours');
  for (const [c, who, what] of [[readyCard({ status: 'done' }), 'u-sup', 'a closed card'], [readyCard(), 'u-m1', 'a mechanic']]) {
    const l = await closeOn(c, who);
    assert.strictEqual(hoursSheets(l).length, 0, what + ' was asked for the hours');
  }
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
  await new Promise((r) => setTimeout(r, 25));          // round 3 returned: the picture is made small first
  // CHANGED ON PURPOSE, round 3 returned: what goes on the sheet is the bill's picture made small.
  assert.deepStrictEqual(clone(S._receive().photos), [smallOf('data:image/png;base64,PH')], 'the chosen photo did not go on the sheet made small');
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
    await new Promise((r) => setTimeout(r, 25));        // round 3 returned: the picture is made small first
  }
  const s = B._service();
  // CHANGED ON PURPOSE, round 3 returned: the service sheet holds the pictures made small.
  assert(s.before === smallOf('data:image/png;base64,serviceBefore') && s.after === smallOf('data:image/png;base64,serviceAfter'),
    'the photos were not received made small: ' + JSON.stringify(s));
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
  // o.lsFull(name): the browser refuses that write, as a full localStorage does (round 3, returned).
  const ls = { getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { if (o.lsFull && o.lsFull(k)) { const e = new Error('Setting the value of \'' + k + '\' exceeded the quota.'); e.name = 'QuotaExceededError'; throw e; } store[k] = String(v); },
    removeItem: (k) => { delete store[k]; } };
  const timers = new Set();
  // server.answer(dataUrl, n): the upload's own answer, { status, body }, or null for the usual one (round 3, returned).
  const server = { pushes: [], uploads: 0, uploadOk: o.uploadOk !== false, gate: null, pushGate: null, answer: o.answer || null, sent: [] };
  const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, clone: () => ({ json: async () => body }), headers: { get: () => null } });
  const idb = o.idb || newIDB();            // o.idb: the same database again, as a reload finds it (round 3, returned 3)
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} }, JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error, URL,
    indexedDB: idb,
    setTimeout: (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; }, clearTimeout: (id) => { timers.delete(id); clearTimeout(id); },
    setInterval: (fn, ms) => { const id = setInterval(fn, ms); timers.add(id); return id; }, clearInterval: (id) => { timers.delete(id); clearInterval(id); },
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' }, AbortController: undefined,
    PullApply: PATCH['pullapply.js'] ? pullApplyOf(PATCH['pullapply.js']) : require('./v2/pullapply.js'),
    V2: o.v2 || undefined,
    async fetch(url, opts) {
      const u = String(url);
      if (u.indexOf('/upload') >= 0) {
        const n = ++server.uploads;
        if (server.gate) { const g = server.gate; server.gate = null; await g(); }
        if (server.uploadDrops > 0) { server.uploadDrops--; throw new TypeError('Failed to fetch'); }   // dropped on the way
        const data = (() => { try { return JSON.parse(opts.body).data; } catch (e) { return ''; } })();
        server.sent.push(data);
        const a = server.answer ? server.answer(data, n) : null;
        if (a) return res(a.status, a.body || {});
        return server.uploadOk ? res(200, { url: '/uploads/p' + n + '.jpg' }) : res(503, { error: 'storage' });
      }
      if (u.indexOf('/push') >= 0) {
        const b = JSON.parse(opts.body);
        if (server.pushGate) await server.pushGate(b.records);       // the gate takes itself off when it has fired
        server.pushes.push(clone(b.records));
        // server.pushAnswer(records): the push's own answer, { status, body }, or null for the usual one (round 3, returned 3).
        const pa = server.pushAnswer ? server.pushAnswer(b.records) : null;
        if (pa) return res(pa.status, pa.body || {});
        /* server.keep: the server's own copy of each record, its photo lists joined BY VALUE as sync_server.py
         * _union_by joins them -- the incoming list as it came, then every entry it held that the incoming lacks.
         * Nothing is ever let go (round 3, returned twice: the audit's point 1). */
        if (server.keep) {
          for (const r of b.records) {
            const k = r.store + '|' + r.id, old = server.keep.get(k), d = clone(r.data);
            for (const f of ['beforePhotos', 'afterPhotos', 'billPhotos', 'photos']) {
              if (old && (Array.isArray(old[f]) || Array.isArray(d[f]))) { const inc = d[f] || []; d[f] = inc.concat((old[f] || []).filter((x) => inc.indexOf(x) < 0)); }
            }
            server.keep.set(k, d);
          }
        }
        return res(200, { ok: true, applied: b.records.length, rejected: 0, refused: [], maxRev: 0 });
      }
      if (u.indexOf('/pull') >= 0) return res(200, server.pull ? server.pull() : { records: [], maxRev: 1, more: false, tableMax: 1 });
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
// A changed copy of v2/pullapply.js, for its breaks (round 3, returned a fourth time).
function pullApplyOf(src) { const box = { module: { exports: {} } }; vm.runInNewContext(src, box, { filename: 'v2/pullapply.js' }); return box.module.exports; }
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
// A photo marked as this phone's in the write that puts it on the card, as addPhoto writes it (Sync.markTaken; round 3,
// returned a third time). A build without the mark (090dcf9, run to see these checks red there) writes no mark.
const taken = (h, c, field, data) => { if (typeof h.Sync.markTaken === 'function') h.Sync.markTaken(c, field, data); };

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
    assert(r.data.beforePhotos.length, 'the card went ahead of its photos, with none, while they were going');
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

/* ======================================================================== ROUND 3, RETURNED TWICE: A PHOTO TWICE
 * The audit's hand check of fa8606d (evidence/round3-check/RETURN-ORDER-2.md, point 1): a photo could end up on a card
 * as its link AND its bytes, on the device and on the server, by two roads; the server joins photo lists by value and
 * never lets an entry go, so bytes that reached it once stayed for good. T1-T5 hold "the photo once, wherever it is
 * looked at", against a server here that joins lists as the real one does; the real-browser proof is in
 * test_v2_phone_photos_browser.js. */
const photosIn = (list) => (list || []).filter((p) => typeof p === 'string' && p !== '');
const bytesIn = (list) => photosIn(list).filter((p) => p.indexOf('data:') === 0);
function oncePlaces(h, here, field, want) {
  const srv = h.server.keep.get('jobcards|j1');
  const pushed = [].concat.apply([], h.server.pushes).filter((r) => r.id === 'j1');
  const carried = pushed.filter((r) => bytesIn(r.data[field]).length);
  assert.deepStrictEqual(carried.length, 0, 'the card went to the server with a photo\'s bytes ' + carried.length + ' times: ' + shown(carried[0] && carried[0].data[field]));
  assert(srv, 'the card never reached the server');
  assert.deepStrictEqual(clone(srv[field]), want, 'the server holds ' + shown(srv[field]));
  assert.deepStrictEqual(clone(here[field]), want, 'the device holds ' + shown(here[field]));
}

test('T1 road 1: a send that comes due after the bytes are on the card and before the photo is on the waiting list takes no bytes; the photo is on the card once, on the device and on the server', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);                                         // the new card, sent
  // addPhoto's order (jobcard.js): the bytes go on the card, then the photo is listed. A tick falls between the two.
  /* CHANGED ON PURPOSE, round 3 returned a third time (RETURN-ORDER-3 point 5): the bytes go on the card WITH this
   * phone's mark in the same write, as addPhoto writes them now (Sync.markTaken). Bytes with no mark are the server's
   * (the old app's offline photos) and go as they came, so the write this check stood for is now the marked one. */
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = c.beforePhotos.concat([PHOTO_A]); taken(h, c, 'beforePhotos', PHOTO_A); });
  if (h.Sync.tick) await h.Sync.tick();
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 30);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  oncePlaces(h, here, 'beforePhotos', ['/uploads/p1.jpg']);
});

test('T2 road 2: uploads dropped while every other request gets through, then working, then the card saved again: the server never holds the bytes, and every list holds each photo once', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 2;                                  // two uploads reset on the way, then they go
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = c.beforePhotos.concat([PHOTO_A]); });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 30);
  await h.DB.patch('jobcards', 'j1', (c) => { c.problem = 'Brake noise, front left'; });          // a later save
  await ticks(h, 10);
  await h.DB.patch('jobcards', 'j1', (c) => { c.afterPhotos = (c.afterPhotos || []).concat([PHOTO_B]); });
  h.Sync.queuePhoto('jobcards', 'j1', 'afterPhotos', PHOTO_B);
  await ticks(h, 30);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  assert(h.server.uploads >= 3, 'the drops were never reached: ' + h.server.uploads + ' uploads');
  oncePlaces(h, here, 'beforePhotos', ['/uploads/p3.jpg']);
  oncePlaces(h, here, 'afterPhotos', ['/uploads/p4.jpg']);
});

test('T3 a card pulled from another device while its photo waits keeps the photo on this device, and once it is sent the card holds it once', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 1000;                               // the signal will not carry an upload
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = c.beforePhotos.concat([PHOTO_A]); });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 6);
  // Another device changes the card meanwhile: the server's copy, newer, comes down on the next pull.
  const theirs = Object.assign(clone(h.server.keep.get('jobcards|j1')), { remark: 'From the other phone', updatedAt: Date.now() + 1000 });
  h.server.keep.set('jobcards|j1', theirs);
  let given = false;
  h.server.pull = () => { if (given) return { records: [], maxRev: 9, more: false, tableMax: 9 }; given = true; return { records: [{ store: 'jobcards', id: 'j1', rev: 9, data: clone(theirs) }], maxRev: 9, more: false, tableMax: 9 }; };
  let here;
  try {                                                      // the sync's timers stop whatever this check finds
    await ticks(h, 6);
    const mid = await h.DB.get('jobcards', 'j1');
    assert.strictEqual(mid.remark, 'From the other phone', 'the other device\'s change never came down (the check did not run what it names)');
    assert.deepStrictEqual(bytesIn(mid.beforePhotos).length, 1, 'the photo waiting to be sent is gone from the card on this device: ' + shown(mid.beforePhotos));
    h.server.uploadDrops = 0;
    await ticks(h, 30);
    here = await h.DB.get('jobcards', 'j1');
  } finally { h.stop(); }
  const n = h.server.uploads;
  oncePlaces(h, here, 'beforePhotos', ['/uploads/p' + n + '.jpg']);
});

test('T4 a photo whose link is already on the card is not written there a second time when its bytes come back', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_A]; });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 20);
  // A save that read the card with its bytes and the link already beside them (a list joined elsewhere) writes it back.
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = ['/uploads/p1.jpg', PHOTO_A]; });
  await ticks(h, 20);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  oncePlaces(h, here, 'beforePhotos', ['/uploads/p1.jpg']);
});

test('T4b a save written over the card from a copy read before the photo was on it, while the photo waits: once the photo is sent its link is on the card, once', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  const older = await h.DB.get('jobcards', 'j1');            // a screen holds the card as it was
  h.server.uploadDrops = 3;
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = c.beforePhotos.concat([PHOTO_A]); });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 2);
  older.problem = 'Brake noise, written from the older copy';
  await h.DB.put('jobcards', older);                         // ...and writes it back: the bytes are off the card
  await ticks(h, 30);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  oncePlaces(h, here, 'beforePhotos', ['/uploads/p4.jpg']);
});

test('T5 a photo that has been sent says so on its tile without a press: the screen is told (onPhotos, which boot draws through redraw)', async () => {
  const told = [];
  const h = syncPage({ store: SIGNED_IN() });
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  h.Sync.start({ onPhotos: (what) => told.push(what) });
  await sleep(60);
  await h.DB.put('jobcards', card({ beforePhotos: [PHOTO_A] }));
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 20);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  assert.deepStrictEqual(clone(here.beforePhotos), ['/uploads/p1.jpg'], 'the photo was not sent: ' + shown(here.beforePhotos));
  assert(told.indexOf('sent') >= 0, 'nothing told the screen the photo was sent, so its tile kept saying "Sending": ' + JSON.stringify(told));
});

test('T6 the Close rule counts different photos: a link held twice, or a link and its own bytes, is one photo', async () => {
  const l = load({ role: 'supervisor', user: 'u-sup' });
  const J = l.win.Jobcard;
  const two = card({ beforePhotos: ['/uploads/a.jpg', '/uploads/a.jpg'], afterPhotos: ['/uploads/b.jpg', '/uploads/c.jpg'] });
  assert.strictEqual(J.gateReady(two, []), false, 'a card with ONE before photo held twice passed the photo rule');
  const four = card({ beforePhotos: ['/uploads/a.jpg', '/uploads/d.jpg', '/uploads/a.jpg'], afterPhotos: ['/uploads/b.jpg', '/uploads/c.jpg'] });
  assert.strictEqual(J.gateReady(four, []), true, 'a card with two different before photos, one held twice, did not pass');
});

test('T8 every photo list the server joins goes as links only, each once: a card\'s bill photos and a bus\'s photos too, with uploads dropped and then going', async () => {
  // The audit: "the same for every photo list the server joins" (sync_server.py _MERGE_UNION_BY: a card's before,
  // after and bill photos; a bus's photos). T1 to T4b hold before and after; this holds the other two.
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ billPhotos: [] }));
  await h.DB.put('buses', { id: 'b9', regNo: 'RJ14 PB 9999', photos: [], updatedAt: Date.now() });
  await ticks(h, 3);
  h.server.uploadDrops = 2;                                  // two uploads reset on the way, then they go
  await h.DB.patch('jobcards', 'j1', (c) => { c.billPhotos = (c.billPhotos || []).concat([PHOTO_A]); });
  h.Sync.queuePhoto('jobcards', 'j1', 'billPhotos', PHOTO_A);
  await h.DB.patch('buses', 'b9', (b) => { b.photos = (b.photos || []).concat([PHOTO_B]); });
  h.Sync.queuePhoto('buses', 'b9', 'photos', PHOTO_B);
  await ticks(h, 40);
  const here = await h.DB.get('jobcards', 'j1'), bus = await h.DB.get('buses', 'b9');
  h.stop();
  assert(h.server.uploads >= 3, 'the drops were never reached: ' + h.server.uploads + ' uploads');
  const pushed = [].concat.apply([], h.server.pushes);
  const carried = pushed.filter((r) => bytesIn(r.store === 'buses' ? r.data.photos : r.data.billPhotos).length);
  assert.strictEqual(carried.length, 0, 'a bill or bus photo went to the server as bytes ' + carried.length + ' times: ' + (carried[0] ? carried[0].store + ' ' + shown(carried[0].store === 'buses' ? carried[0].data.photos : carried[0].data.billPhotos) : ''));
  const one = (l) => Array.isArray(l) && l.length === 1 && String(l[0]).indexOf('/uploads/') === 0;
  const sc = h.server.keep.get('jobcards|j1'), sb = h.server.keep.get('buses|b9');
  assert(sc && sb, 'the card or the bus never reached the server');
  assert(one(sc.billPhotos) && one(here.billPhotos), 'the bill photo: server ' + shown(sc.billPhotos) + ', device ' + shown(here.billPhotos));
  assert(one(sb.photos) && one(bus.photos), 'the bus photo: server ' + shown(sb.photos) + ', device ' + shown(bus.photos));
});

/* ROUND 3, RETURNED A THIRD TIME (evidence/round3-check/RETURN-ORDER-3.md). Point 1: a card closed while its photos
 * wait. Point 2: the closer offered Sign off. Point 4: a full phone, then a reload. */
const pushedDone = (h, id) => sentOf(h, id).filter((r) => r.data.status === 'done' || r.data.status === 'verified');
const marked = (h, id) => sentOf(h, id).filter((r) => r.data._unsent !== undefined || r.data._closedHere !== undefined);
async function reloaded(h, o) {                // the same database and small storage; the page's memory gone
  h.stop();
  const h2 = syncPage(Object.assign({ store: h.store, idb: h.idb }, o || {}));
  if (o && o.slowCards) { const all = h2.DB.all.bind(h2.DB); h2.DB.all = async (s) => { if (s === 'jobcards') await sleep(o.slowCards); return all(s); }; }   // a big copy on an old PC
  if (typeof h2.Sync.settleOwn === 'function') await h2.Sync.settleOwn();
  h2.server.keep = h.server.keep;
  h2.Sync.start({});
  await sleep(60);
  return h2;
}

test('K1 a card closed while its photo waits is not sent as closed; once the photo has gone it goes closed, with the photo as one link', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 1000;                               // weak signal: every upload dropped, the rest goes
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_A]; });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 3);
  await h.DB.patch('jobcards', 'j1', (c) => { c.status = 'done'; c.closedAt = Date.now(); });
  await ticks(h, 8);
  const early = pushedDone(h, 'j1').length;
  h.server.uploadDrops = 0;
  await ticks(h, 10);
  const srv = h.server.keep.get('jobcards|j1');
  h.stop();
  assert.strictEqual(early, 0, 'the close went to the server while its photo was still waiting, ' + early + ' time(s)');
  assert(srv && srv.status === 'done', 'the card is not closed on the server once its photo had gone: ' + (srv && srv.status));
  assert(srv.beforePhotos.length === 1 && /^\/uploads\//.test(srv.beforePhotos[0]), 'the server holds ' + shown(srv.beforePhotos));
});

test('K2 while a photo of an OPEN card waits, the card\'s other changes still reach the server (a part asked for), without the bytes', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 1000;
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_A]; });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 3);
  await h.DB.patch('jobcards', 'j1', (c) => { c.partRequests = [{ id: 'pr-1', partId: 'p1', qty: 2, by: 'u-m1', at: Date.now() }]; });
  await ticks(h, 6);
  const srv = h.server.keep.get('jobcards|j1');
  h.stop();
  assert(srv && (srv.partRequests || []).some((x) => x.id === 'pr-1'), 'the part asked for did not reach the server while the photo waited');
  assert(!bytesIn(srv.beforePhotos).length, 'the server took the bytes: ' + shown(srv.beforePhotos));
});

test('K3 whoever closed a card on this device is not offered Sign off, nor is anybody else here, until the server\'s own copy comes back', async () => {
  const c = card({ beforePhotos: ['a', 'b'], afterPhotos: ['c', 'd'] });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  const btn = el('button', { 'data-act': 'jobClose' });
  btn.closest = (q) => (q === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  /* CHANGED ON PURPOSE, round 6 item 3: Close on a card done in the garage asks for the labour hours first, so the
   * card closes when the hours sheet's own Close is pressed (as 1e). */
  hoursNode(l, '2');
  await l.fire('click', { target: pressAct('jobCloseHours'), preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  const J = l.win.Jobcard, row = l.db.row('jobcards', 'j1');
  assert(row.status === 'done' && row._closedHere === 'u-sup', 'the close is not marked as made here: ' + JSON.stringify([row.status, row._closedHere]));
  assert.strictEqual(J.mayVerify(row, me('u-sup')), false, 'the closer is offered Sign off on their own close');
  assert.strictEqual(J.mayVerify(row, me('u-own')), false, 'somebody else on this device is offered Sign off before the server has the close');
  assert(!/data-act="jobVerify"/.test(J.render(jobcardModel(l, row, 'u-sup'))), 'the card draws Sign off for the closer');
  /* Changed on purpose in round 7 (one action, one place): the next-step slot no longer draws a Sign off button, so
   * the step it shows on a close made here is checked by its words -- the closer reads that somebody else checks it. */
  assert(/You closed it\./.test(J.render(jobcardModel(l, row, 'u-sup'))), 'the next step for the closer is not "You closed it."');
  const theirs = Object.assign({}, row, { closedBy: 'u-sup' });
  delete theirs._closedHere;                                 // the server's own copy: its closedBy, no mark
  assert.strictEqual(J.mayVerify(theirs, me('u-sup')), false, 'the closer is offered Sign off on the server\'s copy');
  assert.strictEqual(J.mayVerify(theirs, me('u-own')), true, 'somebody else is not offered Sign off once the server has the close');
});

test('K13 an outside card closed on its bill while the bill photo waits is not sent as closed; once the bill has gone it goes closed, with the bill as one link (the audit\'s bill on a weak signal)', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ outside: true, externalVendor: 'Sharma Motors', billPhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 1000;                               // weak signal: every upload dropped, the rest goes
  await h.DB.patch('jobcards', 'j1', (c) => { c.billPhotos = [PHOTO_A]; });
  h.Sync.queuePhoto('jobcards', 'j1', 'billPhotos', PHOTO_A);
  await ticks(h, 3);
  await h.DB.patch('jobcards', 'j1', (c) => { c.status = 'done'; c.closedAt = Date.now(); });
  await ticks(h, 8);
  const early = pushedDone(h, 'j1').length;
  h.server.uploadDrops = 0;
  await ticks(h, 10);
  const srv = h.server.keep.get('jobcards|j1');
  h.stop();
  assert.strictEqual(early, 0, 'the close went to the server while its bill photo was still waiting, ' + early + ' time(s)');
  assert(srv && srv.status === 'done', 'the card is not closed on the server once its bill had gone: ' + (srv && srv.status));
  assert(srv.billPhotos.length === 1 && /^\/uploads\//.test(srv.billPhotos[0]), 'the server holds ' + shown(srv.billPhotos));
});

test('K14 an outside card closed on its bill on this device: nobody here is offered Sign off until the server\'s own copy comes back (the audit\'s outside card on the live version)', async () => {
  const c = card({ outside: true, externalVendor: 'Sharma Motors', billPhotos: ['/uploads/bill-1.jpg'] });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  const btn = el('button', { 'data-act': 'jobClose' });
  btn.closest = (q) => (q === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 5));
  const J = l.win.Jobcard, row = l.db.row('jobcards', 'j1');
  assert(row.status === 'done', 'the outside card did not close on its bill: ' + row.status);
  assert.strictEqual(J.mayVerify(row, me('u-sup')), false, 'the closer is offered Sign off on their own close');
  assert.strictEqual(J.mayVerify(row, me('u-own')), false, 'somebody else on this device is offered Sign off before the server has the close');
  assert(!/data-act="jobVerify"/.test(J.render(jobcardModel(l, row, 'u-sup'))), 'the card draws Sign off for the closer');
  assert.strictEqual(row._closedHere, 'u-sup', 'the close on the bill is not marked as made here');
});

test('K15 a close the server truly refuses is still set aside, with the server\'s reason: the hold is only while a photo of the card waits', async () => {
  const h = await syncing();
  await h.DB.put('jobcards', card({ beforePhotos: ['/uploads/a1.jpg', '/uploads/a2.jpg'], afterPhotos: ['/uploads/b1.jpg', '/uploads/b2.jpg'] }));
  await ticks(h, 3);
  const WHY = 'job needs before and after photos (or a vendor bill) to close';
  h.server.pushAnswer = (recs) => (recs.some((r) => r.id === 'j1' && r.data.status === 'done')
    ? { status: 200, body: { ok: true, applied: recs.length - 1, rejected: 1, refused: [{ store: 'jobcards', id: 'j1', reason: WHY }], maxRev: 0 } }
    : null);
  await h.DB.patch('jobcards', 'j1', (c) => { c.status = 'done'; c.closedAt = Date.now(); });
  await ticks(h, 6);
  const sent = pushedDone(h, 'j1').length, set = h.Sync.refused().filter((r) => r.id === 'j1');
  h.stop();
  assert(sent >= 1, 'the close never went to the server: a card with no photo waiting was held back');
  assert(set.length === 1 && set[0].reason === WHY, 'the refused close was not set aside with the server\'s reason: ' + JSON.stringify(set));
});

test('K4 a pull keeps this device\'s close mark while the server\'s copy has no closedBy, drops it when it has, and no send carries a mark', async () => {
  const h = await syncing();
  const t0 = Date.now();
  await h.DB.put('jobcards', card({ status: 'done', closedAt: t0, _closedHere: 'u-sup', updatedAt: t0 }));
  await ticks(h, 3);
  const copy = (over) => Object.assign(card({ status: 'done', closedAt: t0 }), over);
  let next = [{ store: 'jobcards', id: 'j1', rev: 9, data: copy({ remark: 'Another phone', updatedAt: t0 + 5000 }) }];
  h.server.pull = () => { const r = next; next = []; return { records: r, maxRev: 9, more: false, tableMax: 9 }; };
  await ticks(h, 3);
  const kept = (await h.DB.get('jobcards', 'j1'))._closedHere;
  next = [{ store: 'jobcards', id: 'j1', rev: 10, data: copy({ closedBy: 'u-sup', updatedAt: t0 + 9000 }) }];
  h.server.pull = () => { const r = next; next = []; return { records: r, maxRev: 10, more: false, tableMax: 10 }; };
  await ticks(h, 3);
  const after = await h.DB.get('jobcards', 'j1');
  h.stop();
  assert.strictEqual(kept, 'u-sup', 'a pull of the server\'s copy without closedBy took the device\'s close mark off');
  assert(after.closedBy === 'u-sup' && after._closedHere === undefined, 'the mark stayed once the server\'s closedBy came: ' + JSON.stringify([after.closedBy, after._closedHere]));
  assert.strictEqual(marked(h, 'j1').length, 0, 'a send carried this device\'s own marks');
});

test('K5 a full phone, a card closed while its photo waits, then a reload: the photo still goes, then the close, with the photo once as a link', async () => {
  const h0 = syncPage({ store: SIGNED_IN(), lsFull: (k) => /photoqueue/i.test(k) });  // the small storage refuses the list
  if (typeof h0.Sync.settleOwn === 'function') await h0.Sync.settleOwn();
  h0.Sync.start({});
  await sleep(60);
  h0.server.keep = new Map();
  await h0.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h0, 3);
  h0.server.uploadDrops = 1000;                              // no signal for uploads
  await h0.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_A]; });
  const listed = h0.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h0, 2);
  await h0.DB.patch('jobcards', 'j1', (c) => { c.status = 'done'; c.closedAt = Date.now(); });
  await ticks(h0, 4);
  const h = await reloaded(h0, { slowCards: 150 });          // signal again; the first tick is due before the list is rebuilt
  await ticks(h, 18);
  const srv = h.server.keep.get('jobcards|j1'), here = await h.DB.get('jobcards', 'j1');
  const pushes = [].concat.apply([], h.server.pushes).filter((r) => r.id === 'j1');
  h.stop();
  assert.strictEqual(listed, false, 'the waiting list was written: the check did not run what it names');
  assert(h.server.uploads >= 1, 'after the reload the photo was never sent');
  assert(srv && srv.status === 'done' && srv.beforePhotos.length === 1 && /^\/uploads\//.test(srv.beforePhotos[0]),
    'the server holds ' + (srv && srv.status) + ' ' + shown(srv && srv.beforePhotos));
  assert(here.beforePhotos.length === 1 && !bytesIn(here.beforePhotos).length && here._unsent === undefined, 'the device holds ' + shown(here.beforePhotos) + ', mark ' + JSON.stringify(here._unsent));
  assert(!pushes.some((r) => (r.data.status === 'done') && !(r.data.beforePhotos || []).length), 'the close went with no photo');
  assert(!pushedDone(h0, 'j1').length && !marked(h0, 'j1').length && !marked(h, 'j1').length, 'a send before the reload carried the close or a mark');
});

test('K6 bytes on a card that this phone did not take (the old app keeps an offline photo as bytes, and the server holds them) are not sent again after a reload', async () => {
  const h0 = await syncing();
  h0.server.keep = new Map();
  await h0.DB.put('jobcards', card({ beforePhotos: [PHOTO_B] }));          // as pulled: bytes, no mark of this phone
  await ticks(h0, 2);
  const h = await reloaded(h0);
  await ticks(h, 6);
  h.stop();
  assert.strictEqual(h.server.uploads, 0, 'bytes this phone did not take were sent again: ' + h.server.uploads + ' upload(s)');
});

/* The audit's breaks of the second return that no quick check of mine saw (RETURN-ORDER-3.md, "My breaks so far"):
 * c05, c09, c15, c12, c06 and c01, each a check here now. (c14, swapOne's early return, changes nothing but one more
 * write of the same record; see ROUND-3-FIXES.md.) */
test('L1 a send carries each photo once even when the card holds the same link twice (the audit\'s c05)', async () => {
  const h = await syncing();
  await h.DB.put('jobcards', card({ beforePhotos: ['/uploads/x.jpg', '/uploads/x.jpg'] }));
  await ticks(h, 4);
  h.stop();
  const sent = sentOf(h, 'j1');
  assert(sent.length && sent.every((r) => JSON.stringify(r.data.beforePhotos) === '["/uploads/x.jpg"]'), 'a send carried ' + shown(sent[0] && sent[0].data.beforePhotos));
});

test('L2 a card holding the same photo twice draws it once (the audit\'s c09)', () => {
  const c = card({ beforePhotos: ['/uploads/x.jpg', '/uploads/x.jpg'] });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  const html = l.win.Jobcard.render(jobcardModel(l, c));
  const n = (html.match(/class="photo"/g) || []).length;
  assert.strictEqual(n, 1, 'the card drew ' + n + ' tiles for one photo held twice');
});

test('L3 what a greyed Close still needs counts different photos (the audit\'s c15)', async () => {
  const c = card({ beforePhotos: ['/uploads/x.jpg', '/uploads/x.jpg'] });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.Jobcard.mount();
  l.win.S.cache = cacheOf([c]);
  const btn = el('button', { 'data-act': 'jobClose', 'aria-disabled': 'true', 'data-why': 'photos' });
  btn.closest = (q) => (q === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  const said = l.toasts.map((x) => x.text).join(' | ');
  assert(/Still needed: 1 before, 2 after\./.test(said), 'the greyed Close said: ' + JSON.stringify(said));
});

test('L4 a refused photo\'s whole sentence is said under the photos (the audit\'s c12)', () => {
  const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  const c = card({ beforePhotos: [GIF] });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } },
    sync: { photoRefused: (u) => (u === GIF ? 'not a picture' : '') } });
  const html = l.win.Jobcard.render(jobcardModel(l, c));
  assert(/photos-refused/.test(html) && /The server did not take this photo/.test(html), 'the sentence is not under the photos');
  assert(/Not taken/.test(html), 'the tile does not say "Not taken"');
});

test('L5 a pull that reads one record at a time keeps a photo still waiting on this device\'s card (the audit\'s c06)', async () => {
  const h = await syncing();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 1000;
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_A]; });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 3);
  h.DB.bulkRawGet = async () => { throw new Error('this store would not read'); };   // the pull reads one at a time
  const theirs = Object.assign(card({ beforePhotos: [] }), { remark: 'From the other phone', updatedAt: Date.now() + 5000 });
  let given = false;
  h.server.pull = () => {
    if (given) return { records: [], maxRev: 9, more: false, tableMax: 9 };
    given = true;
    return { records: [{ store: 'jobcards', id: 'j1', rev: 9, data: clone(theirs) }], maxRev: 9, more: false, tableMax: 9 };
  };
  await ticks(h, 4);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  assert(given && here.remark === 'From the other phone', 'the other phone\'s copy never landed: the check did not run what it names');
  assert(here.beforePhotos.indexOf(PHOTO_A) >= 0, 'a pull read one at a time took the waiting photo off the card: ' + shown(here.beforePhotos));
});

test('L6 a record sent on its own (the server answered the batch with no list of refusals) goes with links only, each once (the audit\'s c01)', async () => {
  const h = await syncing();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 1000;
  let batch = 0;
  h.server.pushAnswer = () => (batch++ === 0 ? { status: 409, body: {} } : null);   // the first send: a 4xx and no list
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_A, '/uploads/x.jpg', '/uploads/x.jpg']; });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 6);
  h.stop();
  const sent = sentOf(h, 'j1').slice(1);                     // after the card's first send, before the photo
  assert(batch >= 2 && sent.length >= 2, 'the record was never sent on its own: the check did not run what it names');
  assert(!sent.some((r) => bytesIn(r.data.beforePhotos).length), 'a send carried the bytes');
  assert(sent.every((r) => (r.data.beforePhotos || []).filter((p) => p === '/uploads/x.jpg').length === 1), 'a send carried a link twice: ' + shown(sent[sent.length - 1].data.beforePhotos));
});

test('S1 Log service lists its photos for sending before the closed card is written, so no send can take the close without them, and marks them on the card in that write', async () => {
  const l = load({ me: me('u-sup'), db: { buses: [{ id: 'b1', regNo: 'RJ14 PB 1001', odometer: 90000 }] },
    sync: { markTaken: (rec, f, d) => { const m = rec._unsent || {}; m[f] = (m[f] || []).concat(['fp' + d.length]); rec._unsent = m; return true; } } });
  const B = l.win.Buses;
  B._service({ bus: 'b1', before: 'data:image/png;base64,U1ZDYmVmb3Jl', after: 'data:image/png;base64,U1ZDYWZ0ZXI=', bill: '' });
  const fields = [['externalVendor', ''], ['odometer', '98750'], ['jobDate', ''], ['problem', ''], ['labourHours', '']].map((kv) => {
    const e = el('input', { 'data-field': kv[0] }); e.value = kv[1]; return e;
  });
  const form = el('form', { 'data-sheet': 'service', 'data-bs-bus': 'b1' });
  form.findAll = (q) => (q === '[data-field]' ? fields : []);
  l.sel['[data-sheet="service"]'] = form;
  let listedAtWrite = -1;
  const put0 = l.db.put.bind(l.db);
  l.db.put = async (store, obj) => { if (store === 'jobcards') listedAtWrite = l.queued.length; return put0(store, obj); };
  B.mount();
  const save = el('button', { 'data-act': 'busServiceSave' });
  save.closest = (q) => (q === '[data-act]' ? save : null);
  await l.fire('click', { target: save, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert(l.db.puts.some((x) => x.store === 'jobcards' && x.obj.status === 'done'), 'the closed service card was not written: the check did not run what it names');
  assert.strictEqual(listedAtWrite, 2, 'when the closed service card was written, ' + listedAtWrite + ' of its 2 photos were listed for sending');
  const w = l.db.puts.filter((x) => x.store === 'jobcards')[0].obj;
  assert(w._unsent && (w._unsent.beforePhotos || []).length === 1 && (w._unsent.afterPhotos || []).length === 1, 'the service card was written without its photos marked: ' + JSON.stringify(w._unsent));
});

/* RETURN-ORDER-3 point 5 and the small things: which bytes are this phone's own, answered once, by the mark written with
 * them; a refused photo that stays and counts for nothing; a picture sent once. */
const OLD1 = 'data:image/jpeg;base64,T0xEMQ==', OLD2 = 'data:image/jpeg;base64,T0xEMg==', OLD3 = 'data:image/jpeg;base64,T0xEMw==';

test('K7 a card holding the old app\'s offline photos as bytes, which the server has, is sent with them as they came: closed from here, the server takes it, they are not uploaded again, each once', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [OLD1, OLD2], afterPhotos: [OLD3] }));      // as pulled: no mark of this phone
  await ticks(h, 3);
  await h.DB.patch('jobcards', 'j1', (c) => { c.afterPhotos = c.afterPhotos.concat([PHOTO_A]); taken(h, c, 'afterPhotos', PHOTO_A); });
  h.Sync.queuePhoto('jobcards', 'j1', 'afterPhotos', PHOTO_A);
  await ticks(h, 6);
  await h.DB.patch('jobcards', 'j1', (c) => { c.status = 'done'; c.closedAt = Date.now(); });
  await ticks(h, 6);
  const srv = h.server.keep.get('jobcards|j1');
  h.stop();
  const closes = pushedDone(h, 'j1');
  assert(closes.length >= 1, 'the close was never sent');
  const last = closes[closes.length - 1].data;
  assert(JSON.stringify(last.beforePhotos) === JSON.stringify([OLD1, OLD2]), 'the close went with before ' + shown(last.beforePhotos));
  assert(last.afterPhotos.length === 2 && last.afterPhotos[0] === OLD3 && /^\/uploads\//.test(last.afterPhotos[1]), 'the close went with after ' + shown(last.afterPhotos));
  assert.strictEqual(h.server.uploads, 1, 'the old app\'s photos were uploaded again: ' + h.server.uploads + ' uploads for one new photo');
  assert(srv.status === 'done' && srv.beforePhotos.length === 2 && srv.afterPhotos.length === 2, 'the server holds ' + srv.status + ' ' + shown(srv.beforePhotos) + ' ' + shown(srv.afterPhotos));
});

test('K8 a photo goes on the card with this phone\'s mark in the same write (addPhoto)', async () => {
  const c = card();
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } },
    sync: { markTaken: (rec, f, d) => { const m = rec._unsent || {}; m[f] = (m[f] || []).concat(['fp' + d.length]); rec._unsent = m; return true; } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  await l.fire('change', { target: { getAttribute: (a) => (a === 'name' ? 'before' : null), files: [{ data: 'data:image/png;base64,QQmark' }], value: 'x' } });
  await new Promise((r) => setTimeout(r, 25));
  const w = l.db.puts.filter((x) => x.store === 'jobcards' && (x.obj.beforePhotos || []).length);
  assert(w.length >= 1, 'the photo never reached the card');
  assert(w[0].obj._unsent && (w[0].obj._unsent.beforePhotos || []).length === 1, 'the write that put the photo on the card did not mark it: ' + JSON.stringify(w[0].obj._unsent));
});

test('K9 a photo the server refuses stays on this phone\'s card, marked as refused, through a pull of another phone\'s change, and is never sent', async () => {
  const h = await syncing();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await ticks(h, 3);
  h.server.answer = (data) => (data === PHOTO_B ? { status: 400, body: { error: 'not a picture' } } : null);
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_B]; taken(h, c, 'beforePhotos', PHOTO_B); });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_B);
  await ticks(h, 6);
  const refusedHere = await h.DB.get('jobcards', 'j1');
  const theirs = Object.assign(card({ beforePhotos: [] }), { remark: 'From the other phone', updatedAt: Date.now() + 5000 });
  let given = false;
  h.server.pull = () => {
    if (given) return { records: [], maxRev: 9, more: false, tableMax: 9 };
    given = true;
    return { records: [{ store: 'jobcards', id: 'j1', rev: 9, data: clone(theirs) }], maxRev: 9, more: false, tableMax: 9 };
  };
  await ticks(h, 4);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  assert(refusedHere._refusedHere && refusedHere._unsent === undefined, 'the refusal was not marked on the card: ' + JSON.stringify([refusedHere._refusedHere, refusedHere._unsent]));
  assert(given && here.remark === 'From the other phone', 'the other phone\'s change never landed: the check did not run what it names');
  assert(here.beforePhotos.indexOf(PHOTO_B) >= 0 && here._refusedHere, 'the refused photo went from the card with the pull: ' + shown(here.beforePhotos));
  assert(!sentOf(h, 'j1').some((r) => (r.data.beforePhotos || []).indexOf(PHOTO_B) >= 0), 'the refused photo was sent');
  assert(h.Sync.photoRefused(PHOTO_B), 'the phone does not know the photo as refused');
});

test('K10 a picture this page has already sent for another card is not uploaded again: the new card holds its link once (small thing 4)', async () => {
  const h = await syncing();
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [] }));
  await h.DB.put('jobcards', card({ id: 'j2', beforePhotos: [] }));
  await ticks(h, 3);
  await h.DB.patch('jobcards', 'j1', (c) => { c.beforePhotos = [PHOTO_A]; taken(h, c, 'beforePhotos', PHOTO_A); });
  h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
  await ticks(h, 6);
  const up1 = h.server.uploads;
  // The same picture, from the gallery, on the second card, chosen straight after its Save: a tick falls between.
  await h.DB.patch('jobcards', 'j2', (c) => { c.beforePhotos = [PHOTO_A]; taken(h, c, 'beforePhotos', PHOTO_A); });
  if (h.Sync.tick) await h.Sync.tick();
  h.Sync.queuePhoto('jobcards', 'j2', 'beforePhotos', PHOTO_A);
  await ticks(h, 8);
  const here = await h.DB.get('jobcards', 'j2'), srv = h.server.keep.get('jobcards|j2');
  h.stop();
  assert(up1 >= 1, 'the first card\'s photo was never uploaded: the check did not run what it names');
  assert.strictEqual(h.server.uploads, up1, 'the picture was uploaded again for the second card');
  assert(here.beforePhotos.length === 1 && srv.beforePhotos.length === 1, 'the second card holds ' + shown(here.beforePhotos) + ', the server ' + shown(srv.beforePhotos));
});

test('K11 only this phone\'s own photos on their way say "Sending"; the old app\'s bytes, which the server has, are a photo like any other', () => {
  const mine = 'data:image/png;base64,TUlORQ==';
  const c = card({ beforePhotos: [OLD1, mine], _unsent: { beforePhotos: [mine] } });
  const l = load({ db: { jobcards: [c] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } },
    sync: { ownPhoto: (st, rec, f, u) => !!(rec && rec._unsent && (rec._unsent[f] || []).indexOf(u) >= 0) } });
  const html = l.win.Jobcard.render(jobcardModel(l, c));
  const n = (html.match(/Sending/g) || []).length;
  assert.strictEqual(n, 1, n + ' tile(s) say "Sending" for one photo of this phone\'s on its way and one of the old app\'s');
});

test('K12 a photo the server will never take counts for nothing at Close (small thing 3)', () => {
  const REF = 'data:image/gif;base64,UkVGVVNFRA==';
  const l = load({ sync: { photoRefused: (u) => (u === REF ? 'not a picture' : '') } });
  const J = l.win.Jobcard;
  const c = card({ beforePhotos: ['/uploads/a.jpg', REF], afterPhotos: ['/uploads/b.jpg', '/uploads/c.jpg'] });
  assert.strictEqual(J.gateReady(c, []), false, 'a card whose second before photo was refused is ready to close');
});

/* ROUND 3, RETURNED A FOURTH TIME (evidence/round3-check/RETURN-ORDER-4.md, point 1). A close waits for its photos and
 * is not pushed; meanwhile another device changes the card. The pull meets a card this phone still owes, and its
 * `status` was called collided because the server's copy was not this phone's value -- though the other device only
 * carried the old value forward. The closer was told "The server did not take a change: stale-conflict (status)" about
 * a change nobody had refused. These start the sync with the page's own listener for what it says. */
async function syncingSaid() {
  const h = syncPage({ store: SIGNED_IN() });
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  h.said = [];
  h.Sync.start({ onRefused: (n, list) => { (list || []).forEach((x) => h.said.push(String(x))); } });
  await sleep(60);
  return h;
}
const PHOTO_C = 'data:image/png;base64,Q0NDQ0NDQ0ND', PHOTO_D = 'data:image/png;base64,RERERERERERE';
// A card sent open, then two before and two after photos taken on a weak signal (every upload dropped), then Close.
async function heldClose(h) {
  h.server.keep = new Map();
  await h.DB.put('jobcards', card({ beforePhotos: [], afterPhotos: [] }));
  await ticks(h, 3);
  h.server.uploadDrops = 1000;
  const PH = [['beforePhotos', PHOTO_A], ['beforePhotos', PHOTO_B], ['afterPhotos', PHOTO_C], ['afterPhotos', PHOTO_D]];
  await h.DB.patch('jobcards', 'j1', (c) => {
    c.beforePhotos = [PHOTO_A, PHOTO_B]; c.afterPhotos = [PHOTO_C, PHOTO_D];
    PH.forEach(([f, p]) => taken(h, c, f, p));
  });
  PH.forEach(([f, p]) => h.Sync.queuePhoto('jobcards', 'j1', f, p));
  await ticks(h, 3);
  await h.DB.patch('jobcards', 'j1', (c) => { c.status = 'done'; c.closedAt = Date.now(); c._closedHere = 'u-sup'; });
  await ticks(h, 6);
}
// Another device's change to the card, as the server then holds it, given once by the next pull.
function otherDevice(h, change) {
  const theirs = Object.assign(clone(h.server.keep.get('jobcards|j1')), change, { updatedAt: Date.now() + 5000 });
  h.server.keep.set('jobcards|j1', clone(theirs));
  let given = false;
  h.server.pull = () => {
    if (given) return { records: [], maxRev: 9, more: false, tableMax: 9 };
    given = true;
    return { records: [{ store: 'jobcards', id: 'j1', rev: 9, data: clone(theirs) }], maxRev: 9, more: false, tableMax: 9 };
  };
  return () => given;
}
const OWNER_ASKS = { partRequests: [{ id: 'pr-o1', partId: 'p3', partName: 'Brake pad 0010', qty: 1, status: 'requested', by: 'u-owner', at: NOW }] };
const notTaken = (h) => h.said.filter((x) => /stale-conflict|status/.test(x));

test('K16 a close held while its photos wait, and another phone asks for a part on the card: nothing is said about a change the server did not take, nothing is set aside, the marks stay, and the server ends with both changes', async () => {
  const h = await syncingSaid();
  await heldClose(h);
  const held = pushedDone(h, 'j1').length;
  const given = otherDevice(h, OWNER_ASKS);
  await ticks(h, 4);
  const here = await h.DB.get('jobcards', 'j1');
  const saidThen = notTaken(h), setAside = h.Sync.refused().filter((r) => r.id === 'j1');
  h.server.uploadDrops = 0;
  await ticks(h, 12);
  const srv = h.server.keep.get('jobcards|j1');
  h.stop();
  assert.strictEqual(held, 0, 'the close went to the server while its photos waited: this check did not make what it names');
  assert(given() && (here.partRequests || []).some((x) => x.id === 'pr-o1'), 'the other phone\'s request never landed here: the check did not run what it names');
  assert.deepStrictEqual(saidThen, [], 'the closer was told of a change the server did not take: ' + JSON.stringify(saidThen));
  assert.strictEqual(setAside.length, 0, 'the card was set aside: ' + JSON.stringify(setAside));
  assert(here.status === 'done' && here._closedHere === 'u-sup', 'the pull undid the close or its mark here: ' + JSON.stringify([here.status, here._closedHere]));
  assert(here._unsent && (here._unsent.beforePhotos || []).length === 2 && (here._unsent.afterPhotos || []).length === 2, 'the pull took this phone\'s photo marks off the card: ' + JSON.stringify(here._unsent));
  assert(srv && srv.status === 'done', 'the card is not closed on the server once its photos had gone: ' + (srv && srv.status));
  assert(srv.beforePhotos.length === 2 && srv.afterPhotos.length === 2 && srv.beforePhotos.concat(srv.afterPhotos).every((u) => /^\/uploads\//.test(u)), 'the server holds ' + shown(srv.beforePhotos) + ' ' + shown(srv.afterPhotos));
  assert((srv.partRequests || []).some((x) => x.id === 'pr-o1'), 'the other phone\'s request is not on the server at the end');
  assert.strictEqual(marked(h, 'j1').length, 0, 'a send carried this device\'s own marks');
});

test('K17 a true collision is still said: another phone started the card while this phone\'s close waits for its photos', async () => {
  const h = await syncingSaid();
  await heldClose(h);
  const given = otherDevice(h, { status: 'in-progress', startAt: Date.now() });
  await ticks(h, 4);
  const said = notTaken(h);
  h.stop();
  assert(given(), 'the other phone\'s change never came: the check did not run what it names');
  assert(said.some((x) => /stale-conflict/.test(x) && /status/.test(x)), 'two phones set the card\'s status to different things and nothing was said: ' + JSON.stringify(h.said));
});

test('K18 a pull whose batch write fails and is redone one record at a time keeps this phone\'s marks on a card it still owes, and says nothing false (the audit\'s d06)', async () => {
  const h = await syncingSaid();
  await heldClose(h);
  /* One row of the page could not be stored, so the batch aborts and the store is redone a record at a time
   * (applyEachInTurn): the path where this device's own change is put back on the server's copy one record at a time,
   * with the fields it changed and their base read as for the batch. */
  const bulk = h.DB.bulkPutRaw;
  let aborted = 0;
  h.DB.bulkPutRaw = async function () { if (!aborted++) throw new Error('one row in this batch could not be stored'); return bulk.apply(this, arguments); };
  const given = otherDevice(h, OWNER_ASKS);
  await ticks(h, 4);
  const here = await h.DB.get('jobcards', 'j1');
  h.stop();
  assert(aborted >= 1, 'no batch was aborted: the check did not run the path it names');
  assert(given() && (here.partRequests || []).some((x) => x.id === 'pr-o1'), 'the other phone\'s request never landed here: the check did not run what it names');
  assert(here.status === 'done' && here._closedHere === 'u-sup', 'a pull redone one record at a time took the close or its mark off: ' + JSON.stringify([here.status, here._closedHere]));
  assert(here._unsent && (here._unsent.beforePhotos || []).length === 2 && (here._unsent.afterPhotos || []).length === 2, 'a pull redone one record at a time took this phone\'s photo marks off: ' + JSON.stringify(here._unsent));
  assert.deepStrictEqual(notTaken(h), [], 'the closer was told of a change the server did not take: ' + JSON.stringify(notTaken(h)));
});

test('T7 a file that is not a picture, read through shrinkDataUrl, is answered with nothing in well under a second (not when the 20 s run out)', async () => {
  const P = photosOnly({ realTimers: true });
  const t0 = Date.now();
  const got = await Promise.race([P.V2.shrinkDataUrl('data:image/png;base64,bm90IGEgcGljdHVyZQ==#broken', 900), sleep(1500).then(() => 'still waiting')]);
  assert.strictEqual(got, '', 'an unreadable picture was answered with ' + JSON.stringify(got) + ' after ' + (Date.now() - t0) + ' ms');
  assert(Date.now() - t0 < 1000, 'an unreadable picture took ' + (Date.now() - t0) + ' ms to be answered');
});

/* ===================================================================================================== MUTANTS */
/* ======================================================================== ROUND 3, RETURNED: A PHONE'S PHOTO
 * The audit's hand check (evidence/round3-check/RETURN-ORDER.md, point 1): a phone camera's picture of 1 to 5 MB could
 * not be put on a card. P1-P7 hold the five things it asked for; the real-browser proof is
 * test_v2_phone_photos_browser.js. */

// photos.js alone, with a clock that lets 20 s pass at once, and pictures whose size or trouble the src names.
function photosOnly(opts) {
  const real = !!(opts && opts.realTimers);                  // T7: the browser's own clock, the 20 s fallback as it is
  const canvases = [];
  function Img() {
    const img = this; let src = '';
    Object.defineProperty(img, 'src', { get: () => src, set: (v) => {
      src = String(v);
      const m = /#(\d+)x(\d+)$/.exec(src);
      img.naturalWidth = m ? Number(m[1]) : 4000; img.naturalHeight = m ? Number(m[2]) : 3000;
      if (/#never$/.test(src)) return;                       // the browser never answers
      setTimeout(() => { if (/#broken$/.test(src)) { if (img.onerror) img.onerror(); } else if (img.onload) img.onload(); }, 0);
    } });
  }
  const sandbox = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    document: { addEventListener() {}, createElement: () => { const cv = { width: 0, height: 0, args: null,
      getContext: () => ({ drawImage() {} }),
      toDataURL: (type, q) => { cv.args = [type, q]; return 'data:image/jpeg;base64,small' + cv.width + 'x' + cv.height; } }; canvases.push(cv); return cv; } },
    Image: Img,
    FileReader: function () { const r = this; r.readAsDataURL = (f) => setTimeout(() => { if (f.fail) { if (r.onerror) r.onerror(); return; } r.result = f.data; if (r.onload) r.onload(); }, 0); },
    setTimeout: (fn, ms) => setTimeout(fn, !real && ms >= 20000 ? 5 : ms), clearTimeout,
  };
  sandbox.window = sandbox;
  vm.runInContext(PATCH['ui/photos.js'] || read(V2('ui/photos.js')), vm.createContext(sandbox), { filename: 'ui/photos.js' });
  return { V2: sandbox.V2, canvases };
}

test('P1 a chosen picture is made small the old app\'s way: 900 px on its longest side, JPEG at 0.72; a small one keeps its size; a document 1400 px', async () => {
  const h = photosOnly();
  assert.strictEqual(typeof (h.V2 && h.V2.shrinkPhoto), 'function', 'there is no V2.shrinkPhoto');
  assert.strictEqual(await h.V2.shrinkPhoto({ data: 'data:image/jpeg;base64,A#4000x3000' }, 900), 'data:image/jpeg;base64,small900x675');
  assert.deepStrictEqual(clone(h.canvases[0].args), ['image/jpeg', 0.72], 'not a JPEG at 0.72: ' + JSON.stringify(h.canvases[0].args));
  assert.strictEqual(await h.V2.shrinkPhoto({ data: 'data:image/jpeg;base64,B#3000x4000' }, 900), 'data:image/jpeg;base64,small675x900');
  assert.strictEqual(await h.V2.shrinkPhoto({ data: 'data:image/jpeg;base64,C#600x400' }, 900), 'data:image/jpeg;base64,small600x400');
  assert.strictEqual(await h.V2.shrinkPhoto({ data: 'data:image/jpeg;base64,D#4000x3000' }, 1400), 'data:image/jpeg;base64,small1400x1050', 'a document is not 1400 px');
});

test('P2 it settles exactly once, with nothing, for a file it cannot read, a picture that will not draw, and one that never answers in 20 s', async () => {
  const h = photosOnly();
  assert.strictEqual(await h.V2.shrinkPhoto({ fail: true }), '', 'an unreadable file gave something');
  assert.strictEqual(await h.V2.shrinkPhoto({ data: 'data:image/jpeg;base64,E#broken' }), '', 'a picture that will not draw gave something');
  const never = await Promise.race([h.V2.shrinkPhoto({ data: 'data:image/jpeg;base64,F#never' }), new Promise((r) => setTimeout(() => r('still waiting'), 500))]);
  assert.strictEqual(never, '', 'a picture that never answered left the caller waiting: ' + never);
});

test('P3 every photo input reads its picture through V2.shrinkPhoto, documents at 1400 px; no screen reads a picture whole', () => {
  const FILES = { 'screens/jobcard.js': 900, 'screens/buses.js': 900, 'screens/store.js': 900, 'screens/gate.js': 900, 'screens/me.js': 900, 'ui/passes.js': 900, 'screens/people.js': 1400 };
  for (const f of Object.keys(FILES)) {
    const src = (PATCH[f] || read(V2(...f.split('/')))).replace(/\/\*[\s\S]*?\*\//g, '');
    assert(new RegExp('shrinkPhoto\\([^)]*' + FILES[f] + '\\)').test(src), f + ' does not read its picture through shrinkPhoto at ' + FILES[f] + ' px');
    const whole = (src.match(/readAsDataURL/g) || []).length;
    assert(whole === (f === 'screens/people.js' ? 1 : 0), f + ' reads a file whole ' + whole + ' time(s)');
  }
  // people.js's one whole read is a PDF's, and only a PDF's.
  assert(/pdf[\s\S]{0,80}whole\(file\)/i.test(PATCH['screens/people.js'] || read(V2('screens', 'people.js'))), 'people.js reads a picture whole, not only a PDF');
});

test('P4 the waiting list can never break a save: the phone refuses to keep it, the photo is still sent, and the person is told once', async () => {
  const h = syncPage({ store: SIGNED_IN(), lsFull: (k) => k === 'v2PhotoQueue' });
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  let told = 0, kept = null, threw = '';
  try {
    h.Sync.start({ onPhotos: (what) => { if (what === 'full') told++; } });
    await sleep(60);
    await h.DB.put('jobcards', card({ beforePhotos: [PHOTO_A, PHOTO_B] }));
    try { kept = [h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A), h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_B)]; }
    catch (e) { threw = e.message; }
    if (!threw) await ticks(h, 30);
  } finally { h.stop(); }                                // the harness's timers never outlive the check
  assert(!threw, 'queuePhoto threw: ' + threw);
  assert.deepStrictEqual(kept, [false, false], 'queuePhoto said the phone kept the list: ' + JSON.stringify(kept));
  assert.strictEqual(told, 1, 'the person was told ' + told + ' times');
  const here = await h.DB.get('jobcards', 'j1');
  assert(!JSON.stringify(here.beforePhotos).includes('data:'), 'a photo was not sent from the list in memory: ' + shown(here.beforePhotos));
});

test('P5 a photo the server will never take does not hold up the next: skipped, remembered as refused, and not tried again', async () => {
  const h = syncPage({ store: SIGNED_IN(), answer: (data) => (data === PHOTO_A ? { status: 400, body: { error: 'only JPEG, PNG or PDF files can be uploaded' } } : null) });
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  let drawn = 0;
  try {
    h.Sync.start({ onPhotos: (what) => { if (what === 'refused') drawn++; } });
    await sleep(60);
    await h.DB.put('jobcards', card({ beforePhotos: [PHOTO_A, PHOTO_B] }));
    h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_A);
    h.Sync.queuePhoto('jobcards', 'j1', 'beforePhotos', PHOTO_B);
    await ticks(h, 30);
  } finally { h.stop(); }
  const here = await h.DB.get('jobcards', 'j1');
  assert(here.beforePhotos[1] && here.beforePhotos[1].indexOf('/uploads/') === 0, 'the photo behind the refused one was held up: ' + shown(here.beforePhotos));
  assert(typeof h.Sync.photoRefused === 'function' && h.Sync.photoRefused(PHOTO_A), 'the refused photo is not remembered as refused');
  const tries = h.server.sent.filter((d) => d === PHOTO_A).length;
  assert.strictEqual(tries, 1, 'the refused photo was tried ' + tries + ' times');
  assert(drawn >= 1, 'the screen was not told to draw the refused photo\'s tile again');
});

test('P6 a picture the server calls too big is made small once and sent; nothing is refused', async () => {
  const BIG = 'data:image/jpeg;base64,' + 'B'.repeat(400), SMALL = 'data:image/jpeg;base64,SMALL';
  const h = syncPage({ store: SIGNED_IN(), answer: (data) => (data.length > 200 ? { status: 413, body: { error: 'too big' } } : null),
    v2: { shrinkDataUrl: async (d, max) => (d === BIG && max === 900 ? SMALL : '') } });
  if (typeof h.Sync.settleOwn === 'function') await h.Sync.settleOwn();
  try {
    h.Sync.start({});
    await sleep(60);
    await h.DB.put('jobcards', card({ afterPhotos: [BIG] }));
    h.Sync.queuePhoto('jobcards', 'j1', 'afterPhotos', BIG);
    await ticks(h, 30);
  } finally { h.stop(); }
  const here = await h.DB.get('jobcards', 'j1');
  assert(here.afterPhotos.length === 1 && here.afterPhotos[0].indexOf('/uploads/') === 0, 'the too-big picture did not reach the server made small: ' + shown(here.afterPhotos));
  assert(!(h.Sync.photoRefused && (h.Sync.photoRefused(BIG) || h.Sync.photoRefused(SMALL))), 'a picture that could be made small was marked refused');
});

test('P7 a photo goes onto the card in one step with the read, and who may add it is decided there, on the card as it is then', async () => {
  const l = load({ db: { jobcards: [card()] }, me: me('u-sup'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.S.cache = cacheOf([card()]);
  let gets = 0;
  const get = l.db.get.bind(l.db);
  l.db.get = async (s, id) => { gets++; return get(s, id); };
  // The card as it is at the moment of the write is closed: nothing is added and nothing is queued.
  l.db.patch = async (s, id, fn) => { const row = card({ status: 'done' }); return fn(row) === false ? null : row; };
  const none = await l.win.Jobcard.addPhoto('j1', 'afterPhotos', PHOTO_A);
  assert.strictEqual(none, null, 'a photo was added to a card closed by the time it was written');
  assert.strictEqual(l.queued.length, 0, 'a photo for a closed card was queued');
  assert.strictEqual(gets, 0, 'addPhoto read the card apart from its write');
});

/* =====================================================================================================
 * Round 6, items 1, 2 and 10 (the audit's E1, E14, E13), on cards written as the old app writes them.
 * ===================================================================================================== */
test('R6a a card\'s stage is read from what the old app wrote, and a closed card offers the mechanic no start (round 6, item 1)', () => {
  const l = load({ db: { jobcards: [] }, me: me('u-sup') });
  const J = l.win.Jobcard;
  const st = (o) => J.stage(card(o)).key;
  assert.deepStrictEqual([st({ status: 'verified' }), st({ status: 'done' }), st({ status: 'in-progress' }), st({ status: 'open' })],
    ['verified', 'done', 'working', 'notStarted'], 'the stages, with no start time on any of them');
  assert.strictEqual(J.stage(card({ status: 'verified', closedAt: NOW - 1000 })).closed, true, 'a signed-off card has a running clock');
  assert.strictEqual(J.nextStep(card({ status: 'verified' }), me('u-m1')).kind, 'none', 'a signed-off card offered the mechanic "I have started"');
});

test('R6b old photos, plain addresses as the old app keeps them, are pictures and count at Close (round 6, item 2)', () => {
  const l = load({ db: { jobcards: [] }, me: me('u-sup') });
  const c = card({ beforePhotos: ['/uploads/a.png', '/uploads/b.png'], afterPhotos: ['/uploads/c.png', '/uploads/d.png'] });
  assert.strictEqual(l.win.Jobcard.gateReady(c, []), true, 'a card with two old before and two old after photos still asks for photos');
  const html = l.win.photoGrid(['/uploads/a.png'], {});
  assert(/<img[^>]*src="\/uploads\/a\.png"/.test(html), 'an old photo is not drawn as a picture: ' + html.slice(0, 200));
});

test('R6c deleting a card puts its issued parts back through the ledger, and the report it answered is waiting again (round 6, item 10)', async () => {
  const c = card({ status: 'in-progress', reportIds: ['dr1'] });
  const l = load({ db: { jobcards: [c], parts: [{ id: 'p1', name: 'Pad', qty: 4, unitCost: 450 }],
                         ledger: [{ id: 'l1', partId: 'p1', type: 'out', qty: 2, jobId: 'j1', unitCost: 450 }],
                         driverreports: [{ id: 'dr1', jobId: 'j1', status: 'open' }], breakdowns: [], buses: [] },
                   me: me('u-own'), route: { id: 'jobcard', params: { id: 'j1' } } });
  l.win.Jobcard.mount();
  const btn = el('button', { 'data-act': 'jobDeleteGo' });
  btn.closest = (q) => (q === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(l.db.row('parts', 'p1').qty, 6, 'the two parts issued did not go back on the shelf');
  const back = (await l.db.all('ledger')).filter((x) => x.type === 'in' && x.partId === 'p1');
  assert(back.length === 1 && back[0].qty === 2 && /deleted job card/.test(back[0].reason), 'no ledger row says why: ' + JSON.stringify(back));
  assert.strictEqual(l.db.row('driverreports', 'dr1').jobId, null, 'the report the card answered is not waiting again');
  assert.strictEqual(l.db.row('jobcards', 'j1')._deleted, true, 'the card was not deleted');
});

/* ROUND 6 RETURNED TWICE (evidence/round6-check/RETURN-ORDER-2.md, "My breaks"): two second locks behind controls that
 * are not drawn, which no check held. A press can still reach one: a screen drawn before the change arrived, a double
 * tap, a stale page. Each check presses the control as if it were drawn. */
async function pressOn(c, who, act) {
  const l = load({ db: { jobcards: [c] }, me: me(who), route: { id: 'jobcard', params: { id: c.id } } });
  l.win.S.cache = cacheOf([c]);
  l.win.Jobcard.mount();
  const btn = el('button', { 'data-act': act });
  btn.closest = (q) => (q === '[data-act]' ? btn : null);
  await l.fire('click', { target: btn, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 20));
  return l.db.row('jobcards', c.id);
}
test('H04 a press on "I have started" or "I am done" that reaches a closed card writes no time on it (the audit\'s break h04)', async () => {
  for (const [status, act] of [['done', 'jobStart'], ['verified', 'jobStart'], ['done', 'jobDone'], ['verified', 'jobDone']]) {
    const row = await pressOn(card({ status: status, closedAt: NOW - 3600000, closedBy: 'u-sup' }), 'u-m1', act);
    assert(row.startAt == null && row.completeAt == null, 'a press on ' + act + ' wrote a time on a ' + status + ' card: '
      + JSON.stringify({ startAt: row.startAt, completeAt: row.completeAt }));
  }
  // The same press on an open card does write: so this check can see a write.
  const open = await pressOn(card(), 'u-m1', 'jobStart');
  assert(typeof open.startAt === 'number', 'the press on an open card wrote nothing either: this check sees no write');
});
test('H23 a press on the delete sheet\'s Delete that reaches anyone but the owner deletes nothing (the audit\'s break h23)', async () => {
  for (const who of ['u-sup', 'u-m1', 'u-store']) {
    const row = await pressOn(card(), who, 'jobDeleteGo');
    assert(row && !row._deleted, 'a ' + me(who).role + '\'s press deleted the card');
  }
  // The owner's press does delete: so this check can see a delete.
  const own = await pressOn(card(), 'u-own', 'jobDeleteGo');
  assert(own && own._deleted === true, 'the owner\'s press deleted nothing either: this check sees no delete');
});

const MUTANTS = [
  // Round 3, returned twice (RETURN-ORDER-2.md point 1, small things 1 and 2, break 02).
  ['sync.js', 'a push carries a photo\'s bytes in a joined list again', '      rec = outgoing(rec);                       // its joined photo lists: links only, each once (see JOINED)', '', /^T[123]/],
  ['sync.js', 'a pull lets a waiting photo go from this device\'s card', 'await DB.bulkPutRaw(store, d.winners.map((r) => withWaiting(r.store, r.id, r.data)), dg, locals, waits);', 'await DB.bulkPutRaw(store, d.winners.map((r) => r.data), dg, locals, waits);', /^T3/],
  ['sync.js', 'a link already beside its bytes is written a second time', 'return n > was ? once(w) : v; }     // a link already beside its bytes: once', 'return n > was ? w : v; }', /^T4 /],
  ['sync.js', 'the link of a photo whose bytes a save took off is never put on the card', "      at[last] = once(has ? v.map((p) => (p === dataUrl ? url : p)) : v.concat([url]));", "      if (!has) return false;\n      at[last] = v.map((p) => (p === dataUrl ? url : p));", /^T4b/],
  ['sync.js', 'nothing tells the screen a photo was sent', "      if (sent.any && cbPhotos) { try { cbPhotos('sent'); } catch (e) { /* the next drawing says it */ } }", '', /^T5/],
  ['jobcard.js', 'the Close rule counts entries, not photos', 'var b = photoN(card.beforePhotos), a = photoN(card.afterPhotos);', 'var b = (card.beforePhotos || []).length, a = (card.afterPhotos || []).length;', /^T6/],
  ['ui/photos.js', 'an unreadable picture is answered only when the 20 s run out (the audit\'s break 02)', "        img.onerror = function () { finish(''); };", '', /^T7/],
  ['jobcard.js', 'only the bill photo is listened for (audit D1)', 'var field = PHOTO_FIELD[t.getAttribute(\'name\')];', 'var field = t.getAttribute(\'name\') === \'bill\' ? \'billPhotos\' : null;', /^1a/],
  ['jobcard.js', 'a mechanic may add photos', "return role !== 'mechanic' && role !== 'store';", 'return true;', /^1b/],
  // Round 6 returned twice: the audit's breaks h04 and h23, caught by nothing before.
  ['jobcard.js', 'a press on a closed card writes its time (the audit\'s h04)', "    if (isClosed(c)) return null;                          // a closed card's times are not written (round 6, item 1)\n", '', /^H04/],
  ['jobcard.js', 'the delete is not the owner\'s alone (the audit\'s h23)', "    if (String(me.role) !== 'owner') return;                       // the owner's alone; the server refuses anyone else\n", '', /^H23/],
  // CHANGED ON PURPOSE, round 3 returned a third time: photoTiles is told whose card and field the photos are (point 5).
  ['jobcard.js', 'the photo lists go to the grid as strings again', 'var items = photoTiles(list, v.offline, c, PHOTO_FIELD[name]);', 'var items = list || [];', /^1c/],
  ['jobcard.js', 'a greyed Close says nothing', "if (el.getAttribute('data-why') === 'photos') explainClose();", '', /^1d/],
  // CHANGED ON PURPOSE, round 5 (27 Nov 2026): the close's note says what it is about now ('jc-close:' + id), so that it
  // takes a "Not closed yet" still on screen away (round 5's order, item 3). The same break, at the line as it reads.
  ['jobcard.js', 'the close is not said', "    toast(say('jcClosedDone'), 'ok', 'jc-close:' + id);\n", '', /^1e/],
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
  /* CHANGED ON PURPOSE (22 Dec 2026): the photos are uploaded beside the sync and no longer inside its tick
   * (test_next_photo_line_browser.js), so the lines that eight of these breaks take away read differently now. Each still
   * breaks the rule it broke, and the checks are as they were; the ones that break something else now say so below. */
  ['sync.js', 'a card goes before its photos have URLs', 'if (photoHolds(key, rec, recs.length)) continue;', '', /^Q2/],
  ['sync.js', 'a photo already sent goes out as bytes again', 'if (rec && carriesHosted(rec.data)) {', 'if (false) {', /^Q3/],
  ['sync.js', 'the photo link is written as a get and a put again', "if (typeof DB.patch === 'function') {\n        /* In one step", "if (false) {\n        /* In one step", /^Q4/],
  ['sync.js', 'a save made during its push leaves the list with it', 'if (res.ok) for (const key of byKey.values()) { if (settled(key)) dropKey(key); }', 'if (res.ok) for (const key of byKey.values()) { dropKey(key); }', /^Q5/],
  ['db.js', 'DB.patch writes when told nothing changed', 'if (fn(row) === false) return;', 'fn(row);', /^Q6/],
  ['db.js', 'DB.patch takes the base after the change', "const base = withBase ? _snapFor(store, id, owed, b ? b.result : null, row) : null;\n          const before = base ? JSON.parse(JSON.stringify(base)) : null;\n          if (fn(row) === false) return;",
    "if (fn(row) === false) return;\n          const before = withBase ? _snapFor(store, id, owed, b ? b.result : null, row) : null;", /^Q6/],
  ['db.js', 'DB.patch reads in one transaction and writes in another',
    ["          if (before) t.objectStore(BASE_STORE).put(before);\n          t.objectStore(store).put(row);\n          wrote = row;", "      if (wrote) {\n        _markDirty(store);"],
    ["          wrote = row;", "      if (wrote) {\n        await this._write(store, wrote, false, undefined, gen);\n        _markDirty(store);"], /^Q[46]/],
  // Round 3, returned: a phone's photo (P1-P7).
  ['ui/photos.js', 'a picture is kept at the size the camera wrote', "if (w > h && w > side) { h = h * side / w; w = side; } else if (h > side) { w = w * side / h; h = side; }", '', /^P1/],
  ['ui/photos.js', 'a picture that never answers keeps the caller waiting', "timer = window.setTimeout(function () { finish(''); }, SHRINK_MS);", '', /^P2/],
  ['jobcard.js', 'the card reads its picture whole again', "return V2 && typeof V2.shrinkPhoto === 'function' ? V2.shrinkPhoto(file, 900) : Promise.resolve('');", "return new Promise(function (res) { var fr = new root.FileReader(); fr.onload = function () { res(String(fr.result || '')); }; fr.readAsDataURL(file); });", /^P3/],
  ['people.js', 'a document is made as small as a photo', 'V2.shrinkPhoto(file, 1400)', 'V2.shrinkPhoto(file, 900)', /^P3/],
  ['sync.js', 'a refused write of the waiting list throws again', "    try { ls.setItem('photoQueue', JSON.stringify(photoQ)); return true; } catch (e) {", "    ls.setItem('photoQueue', JSON.stringify(photoQ)); return true; {", /^P4/],
  ['sync.js', 'the person is not told the phone is full', "if (!photosFullSaid && cbPhotos) { photosFullSaid = true; try { cbPhotos('full'); } catch (er) { /* the next one says it */ } }", '', /^P4/],
  ['sync.js', 'a refused photo\'s tile is not drawn again', "    if (cbPhotos) { try { cbPhotos('refused'); } catch (e) { /* the next drawing says it */ } }\n", '', /^P5/],
  // A refused photo no longer holds up the ones behind it, whatever becomes of it (nextPhoto); taken for one that may go
  // later, it would be sent again and again, and never said to be refused.
  ['sync.js', 'a photo the server refuses is taken for one that may go later', '      if (end.url || neverTaken(end.status)) {', '      if (end.url) {', /^P5/],
  ['sync.js', 'a too-big picture is not made small', "        if (small) continue;                     // it goes next, small\n", '', /^P6/],
  ['jobcard.js', 'who may add a photo is decided apart from the write', "          if (!mayAddPhoto(row, me, field)) return false;\n", '', /^P7/],
  ['sync.js', 'the bill photos and a bus\'s photos are not among the lists the server joins', "const JOINED = { jobcards: ['beforePhotos', 'afterPhotos', 'billPhotos'], buses: ['photos'] };",
    "const JOINED = { jobcards: ['beforePhotos', 'afterPhotos'] };", /^T8/],
  // Round 3, returned a third time: the photo that comes back to a Take photo the card has drawn over.
  ['jobcard.js', 'a Take photo pressed is not held', '    if (isCapture(t)) holdPhoto(t);\n', '', /^G1/],
  ['ui/photos.js', 'a held photo is put on the card even when the card heard it too', "      if (input.isConnected !== false) return;           // still on the page: the screen's own listener has it\n", '', /^G2/],
  ['jobcard.js', 'the photo goes on whatever card is open when it comes back', 'v.holdCapture(t, function (ev) { return onChange(ev, id); });', 'v.holdCapture(t, function (ev) { return onChange(ev); });', /^G3/],
  ['buses.js', 'a Take photo pressed on the service sheet is not held', '      root.V2.holdCapture(t, onChange);\n', '', /^G4/],
  // Round 3, returned a third time: a close waits for its photos, the closer is not offered Sign off, a photo survives a reload.
  /* CHANGED ON PURPOSE (round 3, returned a third time): this break's filter was /^K1/, which also takes K10 to K13, so
   * it could be answered by a check that is not K1 (measured: K13 went red under it too). K1 alone now. */
  ['sync.js', 'a card goes as closed while its photo waits', '      if (closesHere(rec) && (photoWaits(key) || hasOwnBytes(rec))) continue;\n', '', /^K1 /],
  ['jobcard.js', 'the closer on this device is offered Sign off again', '    if (card._closedHere) return false;\n', '', /^K3/],
  ['jobcard.js', 'a close made here is not marked', "    c._closedHere = String(me.id);", "    c._nothing = String(me.id);", /^K3/],
  ['jobcard.js', 'the next step offers Sign off on a close made here', "      if (card._closedHere) return { kind: String(card._closedHere) === String(me.id) ? 'youClosed' : 'waitOther' };\n", '', /^K3/],
  ['sync.js', 'a pull takes the device\'s close mark off', "    if (local._closedHere && !r.data.closedBy && (r.data.status === 'done' || r.data.status === 'verified')) {", "    if (false) {", /^K4/],
  ['sync.js', 'a send carries this device\'s own marks', '      delete data[m];\n', '', /^K4/],
  ['sync.js', 'a photo taken is not marked on its record', '    markUnsent(store, id, field, dataUrl, true);', '', /^K5/],
  // Two guards since 22 Dec 2026: a close is held by the mark on its own photos too, whether the list is rebuilt or not.
  // With both gone the reload sends it without them, which is what this check is for.
  ['sync.js', 'the first tick goes before the waiting list is rebuilt, and a close is not held by its own photos\' marks',
    ['      await unsentReady;', '(photoWaits(key) || hasOwnBytes(rec))'], ['', 'photoWaits(key)'], /^K5/],
  ['sync.js', 'bytes with no mark of this phone are sent again',
    ["        const marks = r && r._unsent;\n        if (!marks || typeof marks !== 'object' || r._deleted) continue;", '            if (!isBytes(p) || fps.indexOf(printOf(p)) < 0) continue;'],
    ["        const marks = { beforePhotos: [], afterPhotos: [], billPhotos: [], photos: [], billPhoto: [] };\n        if (!r || r._deleted) continue;", '            if (!isBytes(p)) continue;'], /^K6/],
  // The audit's c05, c09, c15, c12, c06 and c01.
  ['sync.js', 'a send carries a link twice (c05)', '      const w = once(v.filter((p) => !own(p)));', '      const w = v.filter((p) => !own(p));', /^L1/],
  ['jobcard.js', 'the card draws the same photo twice (c09)', "      if (key === '' || seen.indexOf(key) >= 0) continue;", "      if (key === '') continue;", /^L2/],
  ['jobcard.js', 'what a greyed Close needs is counted in entries (c15)', '    var b = photoN(c && c.beforePhotos), a = photoN(c && c.afterPhotos);', '    var b = ((c && c.beforePhotos) || []).length, a = ((c && c.afterPhotos) || []).length;', /^L3/],
  ['ui/photos.js', 'the whole sentence is not said under the photos (c12)', "    if (anyRefused) hint += '<p class=\"photos-hint photos-refused\">' + draw('offline', MARK_SIZE) + ' ' + esc(say('phRefused')) + '</p>';\n", '', /^L4/],
  // The line also takes its base at the row's stamp now (asBase, server bug D2); the break is the same: no withWaiting.
  ['sync.js', 'a pull read one at a time lets a waiting photo go (c06)', '      try { await DB.putRaw(r.store, withWaiting(r.store, r.id, d.winners[0].data), asBase(r.data, r.updatedAt), dg, { heard: r.heard, left: d.left && d.left[key] }); onStored(r); }', '      try { await DB.putRaw(r.store, d.winners[0].data, asBase(r.data, r.updatedAt), dg); onStored(r); }', /^L5/],
  ['sync.js', 'a record sent on its own carries its bytes (c01)', '      const rec = outgoing(read1);', '      const rec = read1;', /^L6/],
  ['buses.js', 'Log service lists its photos only after the closed card is written',
    ["    eachPhoto(function (list, u) { if (S2 && typeof S2.queuePhoto === 'function') S2.queuePhoto('jobcards', card.id, list, u); });\n    try {", "      await stampService(busId, wholeNum(vals.odometer), vals.jobDate);\n"],
    ["    try {", "      await stampService(busId, wholeNum(vals.odometer), vals.jobDate);\n      eachPhoto(function (list, u) { if (S2 && typeof S2.queuePhoto === 'function') S2.queuePhoto('jobcards', card.id, list, u); });\n"], /^S1/],
  // Point 5 and the small things.
  ['sync.js', 'a send leaves out every photo held as bytes again, the server\'s too', '      const w = once(v.filter((p) => !own(p)));', '      const w = once(v.filter((p) => !isBytes(p)));', /^K7/],
  ['jobcard.js', 'a photo goes on the card without this phone\'s mark', '          if (SM && typeof SM.markTaken === \'function\') SM.markTaken(row, field, data);\n', '', /^K8/],
  ['sync.js', 'a pull takes a refused photo off this phone\'s card', '        if (add.length) data[f] = cur.concat(add);\n', '', /^K9/],
  ['sync.js', 'an outside card goes as closed while its bill photo waits', '      if (closesHere(rec) && (photoWaits(key) || hasOwnBytes(rec))) continue;\n', '', /^K13 /],
  ['jobcard.js', 'the closer of an outside card on this device is offered Sign off again', '    if (card._closedHere) return false;\n', '', /^K14 /],
  ['sync.js', 'the hold keeps back every closed card, a photo waiting or not', '      if (closesHere(rec) && (photoWaits(key) || hasOwnBytes(rec))) continue;\n', '      if (closesHere(rec)) continue;\n', /^K15 /],
  ['sync.js', 'a refusal that speaks of photos is let go unsaid', "        if (!settled(key)) continue;\n        quarantine[key] = Object.assign({ at: Date.now(), status: 403, reason: r.reason || '', of: refusedOf(key) }, namedIn(key));", "        if (!settled(key) || /photos/.test(r.reason || '')) continue;\n        quarantine[key] = Object.assign({ at: Date.now(), status: 403, reason: r.reason || '', of: refusedOf(key) }, namedIn(key));", /^K15 /],
  ['sync.js', 'an open card is held back too while its photo waits', '      if (closesHere(rec) && (photoWaits(key) || hasOwnBytes(rec))) continue;\n', '      if (photoWaits(key) || hasOwnBytes(rec)) continue;\n', /^K2 /],
  // Round 3, returned a fourth time: the held close and another phone's change.
  ['pullapply.js', 'a field the other phone carried forward untouched collides again', "      if (mayCollide && !sameVal(local[f], r.data[f]) && !(known && sameBase(base[f], r.data[f]))) collided.push(f);", "      if (mayCollide && !sameVal(local[f], r.data[f])) collided.push(f);", /^K1[68] /],
  ['pullapply.js', 'a field the other phone set to something else is let go unsaid', "      if (mayCollide && !sameVal(local[f], r.data[f]) && !(known && sameBase(base[f], r.data[f]))) collided.push(f);", "      if (false) collided.push(f);", /^K17 /],
  ['sync.js', 'the base is not handed to the pull\'s decision', 'touched: touched, bases: bases });', 'touched: touched });', /^K16 /],
  ['db.js', 'the base is not read with the fields', '      if (!bases) continue;\n', '      continue;\n', /^K16 /],
  ['sync.js', 'a pull that reads the page at once loses this phone\'s marks', "      d.winners = d.winners.map((r) => withMarks(r, locals[r.store + '|' + r.id]));", '      d.winners = d.winners.map((r) => r);', /^K16 /],
  ['sync.js', 'a pull redone one record at a time loses this phone\'s marks (the audit\'s d06)', '      d.winners[0] = withMarks(d.winners[0], local);', '      d.winners[0] = d.winners[0];', /^K18 /],
  ['jobcard.js', 'a signed-off card with no start reads as not started', "    if (c.status === 'verified') return { key: 'verified', closed: true, at: num(c.verifiedAt) || num(c.closedAt) || num(c.completeAt) };\n", '', /^R6a/],
  ['jobcard.js', 'a closed card offers the mechanic "I have started" again', "      if (isClosed(card)) return { kind: 'none' };\n", '', /^R6a/],
  ['ui/photos.js', 'an old photo, a plain address, is not a picture', "    if (typeof p === 'string') p = { url: p, local: /^data:/i.test(p) };\n", '', /^R6b/],
  ['jobcard.js', 'a delete leaves the parts on the ledger', "          np.qty = (Number(p.qty) || 0) + q;", "          np.qty = Number(p.qty) || 0;", /^R6c/],
  ['sync.js', 'a picture this page has sent is uploaded again', '    const known = hostedFor().get(dataUrl);', '    const known = null;', /^K10/],
  ['jobcard.js', 'every photo held as bytes says "Sending" again', "      var mine = /^data:/i.test(u) && own(u);", "      var mine = /^data:/i.test(u);", /^K11/],
  ['jobcard.js', 'a refused photo counts at Close', "      if (S && typeof S.photoRefused === 'function' && S.photoRefused(k)) continue;\n", '', /^K12/],
  ['buses.js', 'the service card\'s photos are not marked as this phone\'s', "    eachPhoto(function (list, u) { if (S2 && typeof S2.markTaken === 'function') S2.markTaken(card, list, u); });\n", '', /^S1/],
  // Round 6, item 3: the labour hours at close.
  ['jobcard.js', 'the close does not write the hours it asked for', '    if (isFinite(hrs) && hrs >= HOURS_MIN) c.labourHours = hrs;\n', '', /^H3/],
  // CHANGED ON PURPOSE, round 9 (item 4): the minus stops at the card's own hours, or half an hour for a card with none
  // (the server keeps the larger of two hours), so the line this broke reads `floor` now; H2 still holds half an hour.
  ['jobcard.js', 'the stepper goes below half an hour', '    n = Math.max(floor, Math.round((n + d) * 2) / 2);', '    n = Math.round((n + d) * 2) / 2;', /^H2/],
  ['jobcard.js', 'an outside card is asked for the hours', '    if (cur && !isOut(cur) && !isClosed(cur) && mayClose(me.role) && gateReady(cur, await storedPasses())) {',
    '    if (cur && !isClosed(cur) && mayClose(me.role) && gateReady(cur, await storedPasses())) {', /^H4/],
  ['jobcard.js', 'the hours are asked before the photos are there', '    if (cur && !isOut(cur) && !isClosed(cur) && mayClose(me.role) && gateReady(cur, await storedPasses())) {',
    '    if (cur && !isOut(cur) && !isClosed(cur) && mayClose(me.role)) {', /^H5/],
  ['jobcard.js', 'the stepper starts at 2 whatever the card holds', 'function hoursOf(c) { var h = Number(c && c.labourHours); return isFinite(h) && h > 0 ? h : HOURS_START; }',
    'function hoursOf(c) { return HOURS_START; }', /^H1/],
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
    const key = file === 'cache.js' || file === 'sync.js' || file === 'db.js' || file === 'pullapply.js' || file.indexOf('ui/') === 0 ? file : 'screens/' + file;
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
