/* Tests for the driver's and conductor's own page, next/screens/me.js, as the small rules of 22 Dec 2026 change it
 * (docs/v2/plan/saathi-next-small-rules-ui.md): taking a report back, the word for going off duty, a picture that
 * cannot be opened. The rest of the page is test_next_counter.js.
 * Run: node test_next_me.js   (needs no browser; exits non-zero on any failure)
 *
 * The press is made the way a finger makes it: the click the kit delegates from the screen. The dialog, the toast and
 * the database are stand-ins that keep what they were given. */
'use strict';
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
global.Seats = require(path.join(ROOT, 'v2', 'seats.js'));
global.Caps = require(path.join(ROOT, 'v2', 'caps.js'));
W.register({ shNotSaved: { en: 'Not saved. Try again.', hi: 'सहेजा नहीं गया। फिर कोशिश करें।' } });    // app.js registers it
const sheets = {}, screens = {};
global.App = { screen(id, def) { screens[id] = def; }, defineSheet(n, fn) { sheets[n] = fn; } };
global.Profile = require(path.join(NEXT, 'screens', 'profile.js'));
const M = require(path.join(NEXT, 'screens', 'me.js'));

const NOW = new Date(2026, 11, 22, 12, 0).getTime();
const tick = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

/* what was asked and said; `answer` is what the person presses in the dialog, `meanwhile` happens while it is up */
let asked = [], said = [], answer = true, meanwhile = null;
Kit.dialog = (o) => { asked.push(o); if (meanwhile) meanwhile(); return Promise.resolve(answer); };
Kit.toast = (s) => { said.push(s); };

/* the database: one row per id, apart from what the screen was drawn from, as on a phone a pull has just written to.
   patch() is v2/db.js patch(): read and write in one, fn may refuse, a row missing or deleted is left alone. */
let disk = {}, writes = [];
global.DB = {
  patch(store, id, fn) {
    const row = disk[id];
    if (!row || row._deleted) return Promise.resolve(null);
    const copy = JSON.parse(JSON.stringify(row));
    if (fn(copy) === false) return Promise.resolve(null);
    disk[id] = copy;
    writes.push({ store, row: copy });
    return Promise.resolve(copy);
  }
};

const REPORTS = [
  { id: 'r-open', by: 'u-d1', category: 'Brakes', problem: 'Brakes pull left.', at: NOW - 1000, status: 'open', jobId: null },
  { id: 'r-card', by: 'u-d1', category: 'Engine', problem: 'Overheats', at: NOW - 2000, status: 'open', jobId: 'j1' },
  { id: 'r-done', by: 'u-d1', category: 'Tyres', problem: 'Worn', at: NOW - 3000, status: 'addressed', jobId: null },
  { id: 'r-gone', by: 'u-d1', category: 'AC', problem: 'No cooling', at: NOW - 4000, status: 'cancelled', jobId: null },
  { id: 'r-mine', driverId: 'd1', category: 'Body', problem: '', at: NOW - 5000, status: 'open', jobId: null }
];
const CACHE = { drivers: [{ id: 'd1', userId: 'u-d1', name: 'Ram', status: 'active', crewRole: 'driver', busId: 'b1' }], buses: [{ id: 'b1', regNo: 'XX00 ME 0001' }], driverreports: REPORTS, attendance: [], meta: [] };

/* The screen drawn for a role into a stand-in element that keeps its listeners, and a press on it. */
function screen(role) {
  const heard = {};
  const el = { innerHTML: '', addEventListener(t, f) { heard[t] = f; }, contains: () => true };
  const loads = [];
  const ctx = {
    user: { id: 'u-d1', name: 'Ram', role: role || 'driver' }, role: role || 'driver', can: (c) => Caps.can(role || 'driver', c),
    now: () => NOW, rows: (s) => CACHE[s] || [], load: (n) => { loads.push(n); return Promise.resolve(); }, redraw() { ctx.redrawn++; }, redrawn: 0,
    open() {}, desk: false, loads
  };
  M._reset();
  W.setLang('en');
  return { el, ctx, heard };
}
/* drawn and wired as the app draws it */
const draw = (s) => { screens.me.render(s.el, s.ctx); return s.el.innerHTML; };
function press(el, heard, act, args) {
  const button = {
    getAttribute: (a) => ({ 'data-act': act, 'data-args': args, 'aria-disabled': null, 'data-json': null }[a]),
    closest: () => button, parentElement: null
  };
  heard.click({ target: button });
}
const rowsOf = (html) => (html.match(/<(button|div)[^>]*class="k-row[ "][\s\S]*?<\/(button|div)>/g) || []);
const rowWith = (html, words) => rowsOf(html).filter((r) => r.indexOf(words) >= 0)[0] || '';
const fresh = () => {
  asked = []; said = []; writes = []; answer = true; meanwhile = null; disk = {};
  REPORTS.forEach((r) => { disk[r.id] = JSON.parse(JSON.stringify(r)); });
};

test('my reports: one still open with no job card can be pressed; one with a card, answered or cancelled cannot', async () => {
  fresh();
  const s = screen('driver');
  const html = draw(s);
  for (const [words, can] of [['Brakes pull left.', true], ['Overheats', false], ['Worn', false], ['No cooling', false], ['Body', true]]) {
    const row = rowWith(html, words);
    assert.ok(row, 'no row for ' + words);
    assert.strictEqual(/data-act="meTakeBack"/.test(row), can, words + ': ' + row);
    assert.strictEqual(row.indexOf('Take back') >= 0, can, words);
  }
  const open = rowWith(html, 'Brakes pull left.');
  assert.ok(/class="ct-tint">Take back<[\s\S]*Sent/.test(open), 'Take back stands before the badge: ' + open);
  assert.ok(/data-args="r-open"/.test(open));
  assert.ok(/data-act="meTakeBack"/.test(M.html(screen('conductor').ctx, { ready: true })), 'the conductor too');
});

test('take back: it asks with what was reported, and only then writes status, resolvedAt', async () => {
  fresh();
  const s = screen('driver');
  draw(s);
  answer = false;
  press(s.el, s.heard, 'meTakeBack', 'r-open'); await settle();
  assert.strictEqual(asked.length, 1);
  assert.deepStrictEqual([asked[0].title, asked[0].body, asked[0].ok], ['Take back this report?', 'Brakes pull left. The supervisor will no longer see it.', 'Take back']);
  assert.strictEqual(writes.length + said.length, 0, 'said no: nothing written, nothing said');
  answer = true;
  press(s.el, s.heard, 'meTakeBack', 'r-open'); await settle();
  assert.strictEqual(writes.length, 1);
  assert.deepStrictEqual([writes[0].store, writes[0].row.status, writes[0].row.resolvedAt, writes[0].row.problem, writes[0].row.jobId], ['driverreports', 'cancelled', NOW, 'Brakes pull left.', null]);
  assert.deepStrictEqual(said, ['Report taken back']);
  assert.ok(s.ctx.loads.some((n) => n.join() === 'driverreports') && s.ctx.redrawn > 0, 'the page is drawn again');
  /* a report with no words is asked about by its part */
  asked = []; answer = false;
  press(s.el, s.heard, 'meTakeBack', 'r-mine'); await settle();
  assert.strictEqual(asked[0].body, 'Body. The supervisor will no longer see it.');
});

test('take back: the report is read again before it is written; one that got its card meanwhile is left alone', async () => {
  for (const [what, change] of [['a job card', (r) => { r.jobId = 'j9'; }], ['answered', (r) => { r.status = 'addressed'; }]]) {
    fresh();
    const s = screen('driver');
    draw(s);
    meanwhile = () => change(disk['r-open']);                // a pull brings it while the question is up
    press(s.el, s.heard, 'meTakeBack', 'r-open'); await settle();
    assert.strictEqual(writes.length, 0, what + ': written over');
    assert.deepStrictEqual(said, ['This report is already being dealt with. It cannot be taken back now.'], what);
    assert.notStrictEqual(disk['r-open'].status, 'cancelled', what);
  }
  /* taken back on another phone meanwhile: nothing to write, and it is taken back */
  fresh();
  const s = screen('driver');
  draw(s);
  meanwhile = () => { disk['r-open'].status = 'cancelled'; };
  press(s.el, s.heard, 'meTakeBack', 'r-open'); await settle();
  assert.strictEqual(writes.length, 0);
  assert.deepStrictEqual(said, ['Report taken back']);
});

test('take back: a phone that cannot write says so', async () => {
  fresh();
  const s = screen('driver');
  draw(s);
  const real = DB.patch;
  DB.patch = () => Promise.reject(new Error('quota'));
  try { press(s.el, s.heard, 'meTakeBack', 'r-open'); await settle(); } finally { DB.patch = real; }
  assert.deepStrictEqual(said, ['Not saved. Try again.']);
});

/* छुट्टी is what a person calls a day off, and a driver going off duty at night took it for asking for one (owner,
 * 22 Dec 2026). The button, and what is said after it, say ड्यूटी खत्म, in both apps, the oldest one and the manual. */
test('the word for going off duty is ड्यूटी खत्म everywhere, and छुट्टी is nowhere', () => {
  const files = ['i18n-hi.js', 'v2/screens/me.js', 'TRAINING_MANUAL.html'];
  (function walk(dir) {
    fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).forEach((f) => {
      if (f.isDirectory()) walk(dir + '/' + f.name); else if (/\.js$/.test(f.name)) files.push(dir + '/' + f.name);
    });
  })('next');
  assert.ok(files.indexOf('next/screens/me.js') > 0 && files.indexOf('next/screens/profile.js') > 0, 'the walk found the pages');
  assert.deepStrictEqual(files.filter((f) => fs.readFileSync(path.join(ROOT, f), 'utf8').indexOf('छुट्टी') >= 0), []);
  CACHE.attendance = [{ id: 'a1', userId: 'u-d1', type: 'in', at: NOW - 3600000 }];
  const s = screen('driver');
  W.setLang('hi');
  try {
    const on = M.html(s.ctx, { ready: true });
    assert.ok(/data-kind="out">[\s\S]*?<span>ड्यूटी खत्म<\/span>/.test(on), 'the button');
    CACHE.attendance = CACHE.attendance.concat([{ id: 'a2', userId: 'u-d1', type: 'out', at: NOW - 60000 }]);
    assert.ok(M.html(s.ctx, { ready: true }).indexOf('बजे ड्यूटी खत्म हुई') >= 0, 'the line under it');
  } finally { W.setLang('en'); CACHE.attendance = []; }
});

/* ------------------------------------------------------------------ a picture that cannot be opened */

/* A picture box as the browser gives it: the file chosen is a picture or it is not, and the sheet's parts are found by
   the same questions the sheet asks. */
function node(more) {
  return Object.assign({
    hidden: false, textContent: '', value: 'C:\\fakepath\\x', style: {}, attrs: {}, heard: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute(a, v) { this.attrs[a] = v; }, removeAttribute(a) { delete this.attrs[a]; }, getAttribute(a) { return this.attrs[a] === undefined ? null : this.attrs[a]; },
    addEventListener(t, f) { this.heard[t] = f; }, querySelector() { return node(); }, contains: () => true
  }, more);
}
/* the sheet opened in a stand-in; choose(kind) picks a file that is a picture ('good') or is not ('bad') */
function opened(name, photoId, badId, act) {
  URL.createObjectURL = (f) => f.kind;
  URL.revokeObjectURL = () => {};
  global.Image = function () {
    const img = this;
    Object.defineProperty(img, 'src', { set(url) { setImmediate(() => { if (url === 'good') { img.width = 10; img.height = 10; img.onload(); } else img.onerror(); }); } });
  };
  const writes = [];
  delete global.document;                    // W.setLang writes on a real page's root: the stand-in has none
  const ctx = screen('driver').ctx;
  global.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,SEEN' }) };
  ctx.write = (store, obj) => { writes.push({ store, obj }); return Promise.resolve(obj); };
  const spec = sheets[name]({ kind: 'in' }, ctx);
  const input = node({ id: photoId }), bad = node({ hidden: true }), button = node({ querySelector: () => node() }), slot = node(), words = node();
  button.attrs['data-act'] = act; button.attrs['aria-disabled'] = 'true'; button.closest = () => button;
  const parts = { ['#' + photoId]: input, ['#' + badId]: bad, ['[data-act="' + act + '"]']: button, '.k-photo-slot': slot, '#me-what': words, '.k-hint': node() };
  const el = node({ querySelector: (q) => parts[q] || null });
  spec.onOpen({ el, close() {}, update() {} });
  const choose = async (kind) => {
    input.files = [{ kind }];
    input.value = 'C:\\fakepath\\' + kind;
    if (input.heard.change) input.heard.change({ target: input });
    else el.heard.change({ target: input });
    await settle();
  };
  const send = async () => { el.heard.click({ target: button }); await settle(); await settle(); };
  return { spec, el, input, bad, slot, button, writes, choose, send };
}

test('a file that is no picture: it is said under the photo, the box is emptied, and an earlier picture stays', async () => {
  fresh();
  for (const [name, photoId, badId, act, field] of [['reportProblem', 'me-photo', 'me-bad', 'meSend', 'photo'], ['pfCheck', 'pf-face', 'pf-bad', 'pfSave', 'selfie']]) {
    const s = opened(name, photoId, badId, act);
    assert.ok(new RegExp('<p class="sh-err" id="' + badId + '" role="alert" hidden></p>').test(s.spec.body), name + ': no line under the photo');
    await s.choose('bad');
    assert.deepStrictEqual([s.bad.hidden, s.bad.textContent, s.input.value], [false, 'This picture could not be opened. Take it again.', ''], name);
    assert.strictEqual(s.button.getAttribute('aria-disabled'), 'true', name + ': a picture that did not open is no picture');
    assert.strictEqual(s.writes.length, 0, name);
    await s.choose('good');
    assert.strictEqual(s.bad.hidden, true, name + ': the next good picture takes the line away');
    await s.choose('bad');
    assert.deepStrictEqual([s.bad.hidden, s.input.value], [false, ''], name);
    assert.strictEqual(s.button.getAttribute('aria-disabled'), null, name + ': the button still goes with the earlier one');
    await s.send();
    assert.strictEqual(s.writes.length, 1, name);
    assert.strictEqual(s.writes[0].obj[field], 'data:image/jpeg;base64,SEEN', name + ': the earlier picture');
  }
  delete global.document;
});

runAll();
