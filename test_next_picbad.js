/* A chosen file that is no picture is said under its box, in every form that took one and said nothing: the job card, New
 * job card, the mechanic's finish, a bus's paper and its service, a gate pass coming back, a new person, an accident and
 * the gate check. (Claims is in test_next_claims_guards.js; Check in, Report a problem and the duty photo are in
 * test_next_me.js.) Run: node test_next_picbad.js   (needs no browser; exits non-zero on any failure)
 *
 * The sheet is opened on a stand-in that keeps its listeners and its parts, and a file is "chosen" the way the browser
 * says it: a change event on the box. Image decides whether that file is a picture. */
'use strict';
const assert = require('assert');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.Seats = require(path.join(ROOT, 'v2', 'seats.js'));
global.Caps = require(path.join(ROOT, 'v2', 'caps.js'));
const sheets = {};
global.App = { screen() {}, defineSheet(n, fn) { sheets[n] = fn; }, slot() {}, opened() {}, registry: () => ({ sheets }), context: () => ({ can: () => true }) };

const BAD = 'This picture could not be opened. Take it again.';
const SEEN = 'data:image/jpeg;base64,SEEN';
URL.createObjectURL = (f) => f.kind;
URL.revokeObjectURL = () => {};
global.Image = function () {
  const img = this;
  Object.defineProperty(img, 'src', { set(url) { setImmediate(() => { if (url === 'good') { img.width = 10; img.height = 10; img.onload(); } else img.onerror(); }); } });
};
global.document = { createElement: () => node({ getContext: () => ({ drawImage() {} }), toDataURL: () => SEEN }) };

const NOW = new Date(2026, 11, 22, 21, 0).getTime();
const CACHE = {
  buses: [{ id: 'b1', regNo: 'XX00 ME 0001', odometer: 100 }],
  drivers: [{ id: 'd1', name: 'Ram', status: 'active', crewRole: 'driver', busId: 'b1' }],
  jobcards: [{ id: 'j1', busId: 'b1', problem: 'Brakes', status: 'open', assignedTo: ['u1'], mechanics: ['u1'] }],
  gatepasses: [{ id: 'g1', no: 'GP-1', status: 'out', unitName: 'Alternator' }]
};
global.DB = { get: () => Promise.resolve(null), patch: () => Promise.resolve(null) };
global.S = { cache: CACHE };
const CTX = {
  user: { id: 'u1', name: 'Test Owner', role: 'owner' }, role: 'owner', can: () => true, now: () => NOW, desk: false,
  rows: (s) => CACHE[s] || [], load: () => Promise.resolve(), redraw() {}, write: (s, o) => Promise.resolve(o), open() {}
};

global.NextJob = require(path.join(NEXT, 'screens', 'jobcard.js'));
require(path.join(NEXT, 'screens', 'tonight.js'));
require(path.join(NEXT, 'sheets', 'busadmin.js'));
require(path.join(NEXT, 'sheets', 'passes.js'));
require(path.join(NEXT, 'sheets', 'crew.js'));

const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };

function node(more) {
  const n = Object.assign({
    hidden: false, textContent: '', innerHTML: '', value: '', style: {}, attrs: {}, heard: {}, parts: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute(a, v) { this.attrs[a] = String(v); }, removeAttribute(a) { delete this.attrs[a]; },
    getAttribute(a) { return this.attrs[a] === undefined ? null : this.attrs[a]; }, hasAttribute(a) { return this.attrs[a] !== undefined; },
    addEventListener(t, f) { (this.heard[t] = this.heard[t] || []).push(f); }, removeEventListener() {}, dispatchEvent() {},
    /* what a sheet asks for and must not find: no picker is open, nothing is held or half typed */
    querySelector(q) { return /fl-backrow|data-hold|data-gnote|fl-g-reason|fl-editbtn/.test(q) ? null : this.parts[q] || (this.parts[q] = node()); },
    querySelectorAll: () => [], contains: () => true, appendChild() {}, insertBefore() {}
  }, more);
  return n;
}

/* The sheet opened. `attr` is what the box is known by; choose(kind) picks a picture ('good') or a file that is none. */
async function opened(name, args, attr, listener) {
  const el = node();
  const spec = sheets[name](args, CTX);
  const h = { el, html: spec.body || '', update(x) { this.html = x; }, close() {}, dirty() { return false; }, clean() {} };
  const input = node({ attrs: Object.assign({}, attr) });
  if (attr.id) { input.id = attr.id; input.parentNode = node(); el.parts['#' + attr.id] = input; el.parts['#' + attr.id + '-bad'] = node({ hidden: true }); }
  spec.onOpen(h);
  await settle();
  const choose = async (kind) => {
    input.files = [{ kind }];
    input.value = 'C:\\fakepath\\' + kind;
    const on = (listener ? input.parentNode : el).heard.change || [];
    on.forEach((f) => f({ target: input, stopPropagation() {} }));
    await settle();
  };
  return { spec, h, el, input, choose };
}

/* The line is drawn with the form (`where` says what the form reads now). */
async function drawnForm(name, args, attr, where) {
  const s = await opened(name, args, attr);
  const read = () => where(s);
  const said = () => new RegExp('<p[^>]*role="alert">' + BAD.replace(/\./g, '\\.') + '</p>').test(read());
  await s.choose('bad');
  assert.ok(said(), name + ': nothing said: ' + read().slice(-300));
  assert.strictEqual(s.input.value, '', name + ': the box is emptied, so the same file can be chosen again');
  await s.choose('good');
  assert.ok(!said(), name + ': a good picture takes the line away');
  assert.ok(read().indexOf(SEEN) >= 0, name + ': the good picture is shown');
  await s.choose('bad');
  assert.ok(said() && read().indexOf(SEEN) >= 0, name + ': the earlier picture stays');
}

const body = (s) => s.h.html;

test('New job card', () => drawnForm('newJob', {}, { 'data-photo': 'before' }, body));
test('the mechanic\'s finish', () => drawnForm('done', { id: 'j1' }, { 'data-photo': 'after' }, body));
test('a gate pass coming back', () => drawnForm('passBack', { passId: 'g1' }, { id: 'gp-bill-photo' }, body));
test('a bus\'s service', () => drawnForm('busService', { busId: 'b1' }, { 'data-ba-photo': 'before' }, (s) => s.el.querySelector('#ba-sv-ph').innerHTML));
test('an accident', () => drawnForm('incident', { crewId: 'd1' }, { 'data-cr-photo': '' }, (s) => s.el.querySelector('[data-crphotos]').innerHTML));

test('the job card: the line stands under the list whose box was used', async () => {
  const s = await opened('job', { id: 'j1' }, { 'data-photo': 'afterPhotos' });
  await s.choose('bad');
  assert.ok(s.h.html.indexOf('id="fl-bad-afterPhotos" role="alert">' + BAD) >= 0, 'nothing said');
  assert.ok(s.h.html.indexOf('fl-bad-beforePhotos') < 0, 'only under the one used');
  assert.strictEqual(s.input.value, '');
  await s.choose('good');
  assert.ok(s.h.html.indexOf(BAD) < 0, 'a good picture takes the line away');
});

test('a bus\'s paper', async () => {
  const s = await opened('busPaper', { busId: 'b1', kind: 'puc' }, { 'data-ba-photo': 'paper' });
  const line = s.el.querySelector('#ba-pp-err');
  await s.choose('bad');
  assert.deepStrictEqual([line.hidden, line.textContent, s.input.value], [false, BAD, '']);
  global.Sync = { uploadPhoto: () => Promise.resolve('/uploads/p.jpg') };
  await s.choose('good');
  delete global.Sync;
  assert.strictEqual(line.hidden, true, 'a good picture takes the line away');
});

test('a new person', async () => {
  const s = await opened('crewAdd', {}, { id: 'cr-photo' }, true);
  const line = s.el.querySelector('#cr-photo-bad');
  assert.ok(s.spec.body.indexOf('id="cr-photo-bad" role="alert" hidden>' + BAD) >= 0, 'the line is in the form, hidden');
  await s.choose('bad');
  assert.deepStrictEqual([line.hidden, s.input.value], [false, '']);
  await s.choose('good');
  assert.strictEqual(line.hidden, true, 'a good picture takes the line away');
});

test('the gate check: the driver\'s photo and an item\'s, and it is not called a signal that failed', async () => {
  global.Sync = { uploadPhoto: () => Promise.resolve('/uploads/s.jpg') };
  CACHE.gatechecks = [];
  const s = await opened('gate', { busId: 'b1' }, { 'data-gphoto': 'selfie' });
  const foot = () => s.el.querySelector('.k-sheet-act').innerHTML;
  await s.choose('good');
  await s.choose('bad');
  assert.ok(foot().indexOf('>' + BAD + '<') >= 0, 'by the Start button: ' + foot());
  assert.ok(s.h.html.indexOf('/uploads/s.jpg') >= 0 && !/aria-disabled/.test(foot()), 'the earlier photo stays and Start still goes');
  assert.strictEqual(s.input.value, '');
  await s.choose('good');
  assert.ok(foot().indexOf(BAD) < 0, 'a good picture takes the line away');
  /* the items are drawn once the check is started */
  CACHE.gatechecks = [{ id: 'c1', busId: 'b1', userId: 'u1', status: 'open', startedAt: NOW, at: NOW, items: {} }];
  const t = await opened('gate', { busId: 'b1' }, { 'data-gphoto': 'selfie' });
  t.input.attrs['data-gphoto'] = /data-gphoto="(?!selfie)([^"]+)"/.exec(t.h.html)[1];
  await t.choose('bad');
  assert.ok(t.h.html.indexOf('<p class="fl-err" role="alert">' + BAD) >= 0, 'under the item');
  assert.ok(t.h.html.indexOf('could not be sent') < 0, 'not said as a failed send');
  delete global.Sync;
});

(async () => {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
