/* Garage Saathi v2 -- round 6b's three shared pieces (evidence/round6b-check/ORDER.md, items 1 and 4):
 *   v2/crewrv.js        the server's crew answer, held for the page: asked at most once at a time and once a minute,
 *                       again when a connection is back, never by itself after a real failure, forgotten when
 *                       somebody else signs in, and never kept on the device;
 *   v2/sync.js          crewReviews(): GET /v2/data/crew/reviews, no-store, and the three answers a screen draws;
 *   v2/ui/photos.js     crewFace() and faceHtml(): a crew member's face, the old app's rule (crewFace, app.js:1850).
 * Run: node test_v2_crewrv.js     Exits non-zero on any failure. Every rule is broken once at the end (MUTANT).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const V2 = (...p) => path.join(__dirname, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
const CREWRV_JS = read(V2('crewrv.js'));
const SYNC_JS = read(V2('sync.js'));
const PHOTOS_JS = read(V2('ui', 'photos.js'));
const SCREENS_CSS = read(V2('ui', 'screens.css'));

let fails = 0;
const waiting = [];
function test(name, fn) {
  let r;
  try { r = fn(); } catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; return; }
  if (r && typeof r.then === 'function') {
    waiting.push(r.then(() => console.log('  ok  ' + name), (e) => { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }));
    return;
  }
  console.log('  ok  ' + name);
}
const tick = async (n) => { for (let i = 0; i < (n || 5); i++) await new Promise((r) => setTimeout(r, 0)); };

/* ---------- the holder, in a page of its own ----------
 * `o.answer(n)` is what the server says to the n-th question: { ok, body } | { offline: true } | { failed: status },
 * or a promise of one. The clock is the page's Date.now, moved by the case. Nothing on the device may be touched:
 * DB, localStorage, sessionStorage and indexedDB are there only to say if they are. */
function holder(o) {
  o = o || {};
  const asked = [], mounts = [], redraws = [], touched = [], online = [];
  const clock = { now: o.now || 1800000000000 };
  const deny = (what) => new Proxy({}, { get: (t, k) => { touched.push(what + '.' + String(k)); return () => null; } });
  const sb = {
    Date: { now: () => clock.now },
    Promise: Promise, JSON: JSON, Math: Math, console: console, setTimeout: setTimeout,
    navigator: { onLine: o.offline ? false : true },
    S: { user: { id: o.user || 'u-office', role: 'office' } },
    Sync: { crewReviews: function () { asked.push(clock.now); return Promise.resolve(o.answer ? o.answer(asked.length) : { ok: true, body: { crew: {}, reviews: [] } }); } },
    Router: { current: function () { return { id: 'today', params: { a: 1 } }; } },
    Shell: { mount: function (id, p) { mounts.push([id, p]); } },
    Boot: { redraw: function () { redraws.push(clock.now); } },
    addEventListener: function (type, fn) { if (type === 'online') online.push(fn); },
    DB: deny('DB'), localStorage: deny('localStorage'), sessionStorage: deny('sessionStorage'), indexedDB: deny('indexedDB')
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(o.src || CREWRV_JS, sb, { filename: 'crewrv.js' });
  return { C: sb.CrewRv, sb, asked, mounts, redraws, touched, online, clock };
}
// CHANGED ON PURPOSE, round 6b returned (point 1): the server's shape, which has no `dates` flag now.
const BODY = (tag) => ({ asOf: 1, fleet: {}, tag: tag,
  reviews: [{ id: 'rv-a', stars: 1 }, { id: 'rv-b', stars: 2 }, { id: 'rv-c', stars: 5 }],
  crew: { 'c-1': { n7: 1, n30: 2, n90: 2, low30: 2, counted: 2, avg: 1.5, score: null, needsTalk: false, ids: ['rv-b', 'rv-a'] } } });

const CHECKS = [];
function rule(name, fn) { CHECKS.push({ name, fn }); test(name, () => fn(null)); }

rule('one question at a time: a second ask while the first is out is the same question, and the answer redraws the screen', async (src) => {
  let release;
  const h = holder({ src, answer: () => new Promise((r) => { release = () => r({ ok: true, body: BODY('x') }); }) });
  const p1 = h.C.get(true), p2 = h.C.get(true);
  assert.strictEqual(p1, p2, 'two questions were sent at once');
  assert.equal(h.asked.length, 1);
  assert.equal(h.C.state().state, 'loading');
  release();
  const body = await p1;
  assert.equal(body.tag, 'x');
  assert.equal(h.C.state().state, 'ready');
  /* CHANGED ON PURPOSE (round 6b returned, point 2: the audit measured the answer arriving while somebody typed: People's
   * "Find a person" emptied, the cursor out of Reviews' search). This held that the answer mounts the screen itself,
   * at once, with its params. It asks THE FRAME to draw it again instead (Boot.redraw: the background redraw every
   * sync tick goes through, which keeps the params and waits while a field has the cursor), and mounts nothing. */
  assert.equal(h.redraws.length, 1, 'the answer did not ask the frame to draw the screen again: ' + h.redraws.length);
  assert.deepEqual(h.mounts, [], 'the answer mounted the screen itself, under whoever is typing');
});

rule('at most once a minute: a fresh answer is not asked again; a minute old, it is', async (src) => {
  const h = holder({ src, answer: (n) => ({ ok: true, body: BODY('n' + n) }) });
  h.C.ensure();
  await tick();
  assert.equal(h.asked.length, 1, 'nothing held and nothing asked');
  h.clock.now += 30000;
  h.C.ensure();
  await tick();
  assert.equal(h.asked.length, 1, 'a 30-second-old answer was asked again');
  await h.C.get(false);
  assert.equal(h.asked.length, 1, 'get(false) asked again with a 30-second-old answer held');
  h.clock.now += 31000;
  h.C.ensure();
  await tick();
  assert.equal(h.asked.length, 2, 'a minute-old answer was not asked again');
  assert.equal(h.C.state().body.tag, 'n2');
});

rule('no connection: "offline" with nothing held, the held answer kept when there is one, asked again only after 15 s', async (src) => {
  let mode = 'offline';
  const h = holder({ src, answer: (n) => (mode === 'offline' ? { offline: true } : { ok: true, body: BODY('n' + n) }) });
  h.C.ensure();
  await tick();
  assert.equal(h.C.state().state, 'offline');
  assert.equal(h.C.state().body, null);
  h.clock.now += 5000;
  h.C.ensure();
  await tick();
  assert.equal(h.asked.length, 1, 'asked again within 15 s of a question that found no connection');
  h.clock.now += 11000;
  mode = 'online';
  h.C.ensure();
  await tick();
  assert.equal(h.asked.length, 2, 'not asked again 16 s later with a connection');
  assert.equal(h.C.state().state, 'ready');
  // With an answer held, a question that finds no connection keeps it.
  mode = 'offline';
  await h.C.get(true);
  assert.equal(h.C.state().state, 'ready', 'the held answer was dropped for no connection');
  assert.equal(h.C.state().body.tag, 'n2');
});

rule('a real failure: "failed", and never asked again by itself, only by the Retry', async (src) => {
  const h = holder({ src, answer: () => ({ failed: 500 }) });
  h.C.ensure();
  await tick();
  assert.equal(h.C.state().state, 'failed');
  for (let i = 0; i < 4; i++) { h.clock.now += 120000; h.C.ensure(); await tick(); }
  assert.equal(h.asked.length, 1, 'a failing server was asked again by itself');
  await h.C.get(true);
  assert.equal(h.asked.length, 2, 'the Retry did not ask');
  const r = holder({ src, answer: () => Promise.reject(new Error('boom')) });
  await r.C.get(true);
  assert.equal(r.C.state().state, 'failed', 'a question that threw is not a failure');
});

rule('the connection back: asked at once, not at the next draw', async (src) => {
  let mode = 'offline';
  const h = holder({ src, answer: () => (mode === 'offline' ? { offline: true } : { ok: true, body: BODY('back') }) });
  await h.C.get(true);
  assert.equal(h.C.state().state, 'offline');
  assert(h.online.length >= 1, 'nothing listens for the connection');
  mode = 'online';
  h.online.forEach((fn) => fn());
  await tick();
  assert.equal(h.asked.length, 2, 'the connection came back and nothing was asked');
  assert.equal(h.C.state().body.tag, 'back');
});

rule('somebody else signs in: what was held is forgotten, and an answer for the one before is dropped', async (src) => {
  let release;
  const h = holder({ src, answer: (n) => (n === 1 ? { ok: true, body: BODY('office') } : new Promise((r) => { release = () => r({ ok: true, body: BODY('late') }); })) });
  await h.C.get(true);
  assert.equal(h.C.state().body.tag, 'office');
  h.sb.S.user = { id: 'u-owner', role: 'owner' };
  assert.equal(h.C.state().body, null, 'the office\'s answer is still held for the owner');
  assert.equal(h.C.person('c-1'), null);
  const p = h.C.get(true);
  h.sb.S.user = { id: 'u-crew', role: 'crewmanager' };
  release();
  await p;
  assert.equal(h.C.state().body, null, 'the owner\'s answer arrived after the crew manager signed in, and was kept');
});

rule('not kept on the device: no DB, no Local or Session Storage, no IndexedDB, in what it does or in its source', async (src) => {
  const h = holder({ src, answer: (n) => ({ ok: true, body: BODY('n' + n) }) });
  await h.C.get(true);
  h.C.person('c-1');
  h.C.review('rv-a');
  h.C.reset();
  assert.deepEqual(h.touched, [], 'the holder touched ' + JSON.stringify(h.touched));
  const code = (src || CREWRV_JS).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert(!/localStorage|sessionStorage|indexedDB|\bDB\b|caches/.test(code), 'the holder names a store on the device');
});

rule('a person: their figures and their reviews in the answer\'s order; nobody in the answer is zero reviews; no answer is null', async (src) => {
  const h = holder({ src, answer: () => ({ ok: true, body: BODY('p') }) });
  assert.equal(h.C.person('c-1'), null, 'a person before any answer is not null');
  await h.C.get(true);
  const p = h.C.person('c-1');
  assert.deepEqual(p.reviews.map((r) => r.id), ['rv-b', 'rv-a']);
  assert.equal(p.n90, 2);
  const z = h.C.person('c-9');
  assert.deepEqual([z.n90, z.counted, z.score, z.needsTalk, z.reviews.length], [0, 0, null, false, 0]);
  assert.equal(h.C.review('rv-c').stars, 5);
  assert.equal(h.C.review('rv-zz'), null);
  // The same two over an answer a screen was handed.
  const other = BODY('handed');
  other.crew['c-1'].ids = ['rv-c'];
  assert.deepEqual(h.C.personOf(other, 'c-1').reviews.map((r) => r.id), ['rv-c'], 'personOf read the page\'s answer, not the one handed in');
  assert.equal(h.C.reviewOf(other, 'rv-a').stars, 1);
});

/* ---------- Sync.crewReviews, the real v2/sync.js on a page with a fake fetch ---------- */
function syncPage(o) {
  const calls = [];
  const sb = {
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {}, Promise, JSON, Math, Date,
    navigator: { onLine: !o.offline },
    location: { href: 'https://device.example/v2/', origin: 'https://device.example', pathname: '/v2/' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    addEventListener: () => {}, removeEventListener: () => {},
    document: { addEventListener: () => {}, visibilityState: 'visible' },
    fetch: async (url, opts) => { calls.push({ url, opts }); return o.fetch(url, opts); }
  };
  sb.window = sb; sb.self = sb;
  vm.createContext(sb);
  vm.runInContext(o.src || SYNC_JS, sb, { filename: 'sync.js' });
  return { Sync: sb.Sync, calls };
}
const SYNC_CHECKS = [];
function syncRule(name, fn) { SYNC_CHECKS.push({ name, fn }); test(name, () => fn(null)); }

syncRule('Sync.crewReviews asks GET /v2/data/crew/reviews, no-store, and hands back the answer', async (src) => {
  const p = syncPage({ src, fetch: async () => ({ ok: true, status: 200, json: async () => ({ crew: { a: 1 } }) }) });
  const r = await p.Sync.crewReviews();
  assert.deepEqual(r, { ok: true, body: { crew: { a: 1 } } });
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].url, 'https://device.example/v2/data/crew/reviews', 'asked at ' + p.calls[0].url);
  assert.equal(p.calls[0].opts.cache, 'no-store', 'the answer may be kept by the browser\'s cache');
  assert(!p.calls[0].opts.method || p.calls[0].opts.method === 'GET', 'not a GET');
});

syncRule('Sync.crewReviews: no connection is "offline" without asking; a refusal is "failed" with its status; a throw is "offline"', async (src) => {
  const off = syncPage({ src, offline: true, fetch: async () => { throw new Error('should not be asked'); } });
  assert.deepEqual(await off.Sync.crewReviews(), { offline: true });
  assert.equal(off.calls.length, 0, 'asked the server with no connection');
  for (const status of [403, 500]) {
    const p = syncPage({ src, fetch: async () => ({ ok: false, status, json: async () => ({ error: 'x' }) }) });
    assert.deepEqual(await p.Sync.crewReviews(), { failed: status });
  }
  const t = syncPage({ src, fetch: async () => { throw new TypeError('Failed to fetch'); } });
  assert.deepEqual(await t.Sync.crewReviews(), { offline: true });
});

/* ---------- a crew member's face ---------- */
function photosPage(src) {
  const sb = { window: null, document: { addEventListener: () => {} }, console };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(src || PHOTOS_JS, sb, { filename: 'photos.js' });
  return sb;
}
const FACE_CHECKS = [];
function faceRule(name, fn) { FACE_CHECKS.push({ name, fn }); test(name, () => fn(null)); }

faceRule('the face is the joining photo, else the Photograph document, never a PDF; a data: picture is a face', (src) => {
  const w = photosPage(src);
  const f = w.crewFace;
  assert.equal(f({ photo: '/uploads/a.jpg', docs: { photo: { photo: '/uploads/b.jpg' } } }), '/uploads/a.jpg', 'the joining photo is not first');
  assert.equal(f({ photo: '', docs: { photo: { photo: '/uploads/b.jpg' } } }), '/uploads/b.jpg', 'the Photograph document is not taken');
  assert.equal(f({ photo: 'data:image/png;base64,AAAA' }), 'data:image/png;base64,AAAA', 'a data: picture is not a face');
  assert.equal(f({ photo: '/uploads/x.pdf' }), '', 'a PDF is a face');
  assert.equal(f({ docs: { photo: { photo: 'data:application/pdf;base64,JVBERi0=' } } }), '', 'a data: PDF is a face');
  assert.equal(f({ photo: '/uploads/x.pdf?v=2' }), '', 'a PDF address with a query is a face');
  assert.equal(f({}), '');
  assert.equal(f(null), '');
  assert.equal(f({ photo: 12 }), '', 'a number is a face');
});

faceRule('the face is an <img> with no referrer, no words of its own, its size, and its address escaped; nothing when none', (src) => {
  const w = photosPage(src);
  const h = w.faceHtml({ photo: '/uploads/a"b<c.jpg' }, 24);
  assert.equal(h, '<img class="face" src="/uploads/a&quot;b&lt;c.jpg" alt="" width="24" height="24" loading="lazy" referrerpolicy="no-referrer">');
  assert.equal(w.faceHtml({ photo: '' }, 24), '');
  assert(!/<a\b|href=/.test(w.faceHtml({ photo: '/uploads/a.jpg' })), 'the face is a link');
});

test('the face is round, cropped to fill, and sized where it stands (screens.css)', () => {
  assert(/\[data-v2\] img\.face \{[^}]*border-radius: 50%;[^}]*object-fit: cover;/.test(SCREENS_CSS), 'img.face is not round and cropped');
  assert(/\[data-v2\] \.greet-av img\.face \{ width: 40px; height: 40px; \}/.test(SCREENS_CSS), 'the header face is not 40px');
  assert(/\[data-v2\] \.v2row > \.lead img\.face \{ width: 24px; height: 24px; \}/.test(SCREENS_CSS), 'the row face is not 24px');
});

/* ---------- the frame's redraw the answer goes through (round 6b returned, point 2) ----------
 * Boot.redraw (v2/boot.js) is the frame's BACKGROUND redraw, the one every sync tick goes through: it never lands under
 * a field of the screen that has the cursor -- it waits for the field to let go, then draws the screen the person is
 * on, with its params -- and two asked together are one. Loaded for real into a page of its own: a document whose
 * focused element and focusout the case moves, a Router on People with params, a Shell that records each mount. */
const BOOT_JS = read(V2('boot.js'));
function frame(src) {
  const listeners = {}, mounts = [];
  const field = { tagName: 'INPUT', closest: (sel) => (sel === '#screen' ? {} : null) };       // the screen's search box
  const inSheet = { tagName: 'TEXTAREA', closest: () => null };                              // a sheet's field
  const body = { tagName: 'BODY', closest: () => null };
  const doc = {
    activeElement: body,
    documentElement: { getAttribute() { return null; }, setAttribute() {}, removeAttribute() {}, dataset: {}, style: {} },
    querySelector() { return null; }, querySelectorAll() { return []; }, getElementById() { return null; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    createElement() { return { style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {} } }; },
    head: { appendChild() {} }, body: null,
  };
  const store = () => ({ getItem() { return null; }, setItem() {}, removeItem() {} });
  const w = {
    Math, JSON, Promise, Object, Array, String, Number, Boolean, Error, RegExp, Date, console,
    document: doc, navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', origin: 'http://localhost', pathname: '/v2/', reload() {} },
    sessionStorage: store(), localStorage: store(),
    addEventListener(type, fn) { doc.addEventListener(type, fn); }, removeEventListener() {}, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    Router: { current: () => ({ id: 'people', params: { list: 'talk' } }), onChange() {} },
    Shell: { mount(id, p) { mounts.push([id, p]); } },
  };
  w.window = w; w.self = w;
  vm.createContext(w);
  vm.runInContext(src || BOOT_JS, w, { filename: 'boot.js' });
  w.Boot.S.user = { id: 'u-office', role: 'office' };
  return { w, doc, field, inSheet, body, mounts,
           fire(type, ev) { (listeners[type] || []).slice().forEach((f) => f(Object.assign({ pointerId: 1, isPrimary: true, button: 0 }, ev))); },
           leave() { doc.activeElement = body; (listeners.focusout || []).slice().forEach((f) => f({})); } };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FRAME_CHECKS = [];
function frameRule(name, fn) { FRAME_CHECKS.push({ name, fn }); test(name, () => fn(null)); }

frameRule('the frame\'s redraw the answer goes through waits while a field of the screen has the cursor, then draws the screen once, with its params', async (src) => {
  const f = frame(src);
  assert.equal(typeof f.w.Boot.redraw, 'function', 'the frame offers no background redraw');
  f.doc.activeElement = f.field;                     // somebody typing in the screen's search box
  f.w.Boot.redraw();
  await sleep(400);
  assert.deepEqual(f.mounts, [], 'the screen was drawn under the field with the cursor');
  f.leave();                                         // the box lets go
  await sleep(400);
  assert.deepEqual(f.mounts, [['people', { list: 'talk' }]], 'the screen was not drawn once, with its params, when the field let go: ' + JSON.stringify(f.mounts));
  f.mounts.length = 0;
  f.w.Boot.redraw(); f.w.Boot.redraw();               // nobody typing: drawn, and two asked together are one
  await sleep(400);
  assert.deepEqual(f.mounts, [['people', { list: 'talk' }]], 'two redraws asked together were not one draw of the screen: ' + JSON.stringify(f.mounts));
});
frameRule('a field in a sheet is not the screen\'s: the screen under it is drawn, and the sheet is not the frame\'s to draw', async (src) => {
  const f = frame(src);
  f.doc.activeElement = f.inSheet;
  f.w.Boot.redraw();
  await sleep(400);
  assert.deepEqual(f.mounts, [['people', { list: 'talk' }]], 'the screen under an open sheet was not drawn: ' + JSON.stringify(f.mounts));
});

/* A press is on from pointerdown until its click: a button drawn again in between gets no click (25 Dec 2026, "Take photo"). */
frameRule('the frame\'s redraw waits for a press: drawn after its click, after a lift that brings none, and after 2 s of holding on', async (src) => {
  const f = frame(src), drawn = [['people', { list: 'talk' }]];
  f.w.Boot._watchPress();
  f.fire('pointerdown');
  f.w.Boot.redraw();
  await sleep(300);
  f.fire('pointerup');
  await sleep(100);
  assert.deepEqual(f.mounts, [], 'the screen was drawn between the press and its click');
  f.fire('click');
  await sleep(250);
  assert.deepEqual(f.mounts, drawn, 'the screen was not drawn once after the click: ' + JSON.stringify(f.mounts));
  f.mounts.length = 0;
  f.fire('pointerdown'); f.fire('pointercancel');      // a scroll begun on a button
  f.w.Boot.redraw();
  await sleep(250);
  assert.deepEqual(f.mounts, drawn, 'a press that became a scroll held the screen: ' + JSON.stringify(f.mounts));
  f.mounts.length = 0;
  f.fire('pointerdown'); f.fire('pointerup');          // let go beside the button: no click
  f.w.Boot.redraw();
  await sleep(800);
  assert.deepEqual(f.mounts, drawn, 'a press that brought no click held the screen: ' + JSON.stringify(f.mounts));
  f.mounts.length = 0;
  f.fire('pointerdown');                               // held on
  f.w.Boot.redraw();
  await sleep(1500);
  assert.deepEqual(f.mounts, [], 'the screen was drawn under a press of a second and a half');
  await sleep(900);
  assert.deepEqual(f.mounts, drawn, 'a press held on kept the screen from being drawn for more than 2 s: ' + JSON.stringify(f.mounts));
});

/* What a screen has read of itself is drawn by itself (Cache.landed): on a slow PC that came after the press on the search
 * box of a screen just opened, and took the box with the cursor (25 Dec 2026). */
frameRule('a screen draws what it has read at once, and under a press or a field with the cursor only when the frame does', async (src) => {
  const f = frame(src);
  let own = 0;
  const read = () => f.w.Boot.drawRead(() => { own++; });
  f.w.Boot._watchPress();
  read();
  assert.deepEqual([own, f.mounts.length], [1, 0], 'nobody was pressing or typing, and the screen did not draw what it had read');
  f.fire('pointerdown');
  read();
  await sleep(200);
  assert.deepEqual([own, f.mounts.length], [1, 0], 'what was read was drawn under a press');
  f.fire('pointerup'); f.fire('click');
  await sleep(250);
  assert.deepEqual([own, f.mounts.length], [1, 1], 'what was read was not drawn once after the press');
  f.mounts.length = 0;
  f.doc.activeElement = f.field;
  read();
  await sleep(300);
  assert.deepEqual([own, f.mounts.length], [1, 0], 'what was read was drawn under a field that has the cursor');
});
/* And every screen asks: one that draws straight from its read is that fault again. */
test('no screen draws what it has read without asking the frame', () => {
  const dir = path.join(__dirname, 'v2', 'screens');
  let reads = 0;
  for (const f of fs.readdirSync(dir).filter((x) => /\.js$/.test(x))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of src.matchAll(/return c\.load\([^;]*?\)\.then\(function \(\) \{([^}]*)\}/g)) {
      reads++;
      assert(/\bc\.landed\((reread|redraw)\)/.test(m[1]), f + ' draws straight from its read: ' + m[1].trim());
    }
  }
  assert(reads >= 14, 'only ' + reads + ' screens that read their own stores were found: this check looks at nothing');
});

/* ---------- each rule, broken once ---------- */
const MUTANTS = [
  [CHECKS, CREWRV_JS, 'two questions at once', '    if (st.busy) return st.busy;\n    if (!force', '    if (!force', 'one question at a time'],
  [CHECKS, CREWRV_JS, 'the minute ignored', '    if (!force && st.body && Date.now() - st.at < TTL) return Promise.resolve(st.body);', '', 'at most once a minute'],
  [CHECKS, CREWRV_JS, 'asked again as soon as there is a connection', "      else if (st.state === 'offline' && online() && now - st.tried >= AGAIN) get(false);", "      else if (st.state === 'offline' && online()) get(false);", 'no connection'],
  [CHECKS, CREWRV_JS, 'the held answer dropped for no connection', "        st.state = st.body ? 'ready' : 'offline';", "        st.state = 'offline'; st.body = null;", 'no connection'],
  [CHECKS, CREWRV_JS, 'a failing server asked again by itself', "      if (st.state === 'idle') get(false);", "      if (st.state === 'idle' || st.state === 'failed') get(false);", 'a real failure'],
  [CHECKS, CREWRV_JS, 'no listening for the connection', "    root.addEventListener('online', function () {", "    root.addEventListener('online-never', function () {", 'the connection back'],
  [CHECKS, CREWRV_JS, 'kept for the next person', '    if (st.uid !== null && st.uid !== u) st = fresh();', '', 'somebody else signs in'],
  /* Not broken here: `if (me() !== u) return null;` in get(). Without it the late answer is stored under the old
   * person's id, and the next read forgets it (mine(), which the check above breaks); the two are one rule, kept
   * twice, and no read can tell them apart. */
  [CHECKS, CREWRV_JS, 'kept in Local Storage', "        st.body = r.body; st.at = Date.now(); st.uid = u; st.state = 'ready';", "        st.body = r.body; st.at = Date.now(); st.uid = u; st.state = 'ready'; root.localStorage.setItem('crewrv', '1');", 'not kept on the device'],
  /* Round 6b returned (point 2): the answer drawing the screen itself, at once, as 465a085 did. */
  [CHECKS, CREWRV_JS, 'the answer mounts the screen itself again',
   "    var b = root.Boot;\n    if (b && typeof b.redraw === 'function') {\n      try { b.redraw(); } catch (e) { /* the screen draws again on the next tick */ }\n    }",
   "    var r = root.Router, s = root.Shell;\n    var c = r && typeof r.current === 'function' ? r.current() : null;\n    if (c && c.id && s && typeof s.mount === 'function') {\n      try { s.mount(c.id, c.params || null); } catch (e) { /* the screen draws again on the next tick */ }\n    }",
   'one question at a time'],
  [CHECKS, CREWRV_JS, 'a person in the wrong order', '    for (i = 0; i < (e.ids || []).length; i++) if (ix[String(e.ids[i])]) out.push(ix[String(e.ids[i])]);', '    for (i = (e.ids || []).length - 1; i >= 0; i--) if (ix[String(e.ids[i])]) out.push(ix[String(e.ids[i])]);', 'a person'],
  [SYNC_CHECKS, SYNC_JS, 'the answer kept by the browser', "      const res = await fetch(ownAnswer('/crew/reviews'), { headers: authHeaders(), cache: 'no-store' });", "      const res = await fetch(ownAnswer('/crew/reviews'), { headers: authHeaders() });", 'Sync.crewReviews asks'],
  [SYNC_CHECKS, SYNC_JS, 'a refusal read as no connection', '      if (!res.ok) return { failed: res.status };', '      if (!res.ok) return { offline: true };', 'Sync.crewReviews: no connection'],
  [FACE_CHECKS, PHOTOS_JS, 'the document before the joining photo', '    var pick = d.photo || doc;', '    var pick = doc || d.photo;', 'the face is the joining photo'],
  [FACE_CHECKS, PHOTOS_JS, 'a PDF is a face', "    return (typeof pick === 'string' && pick !== '' && !isPdfSrc(pick)) ? pick : '';", "    return (typeof pick === 'string' && pick !== '') ? pick : '';", 'the face is the joining photo'],
  [FACE_CHECKS, PHOTOS_JS, 'the face sends its referrer', "      + '\" loading=\"lazy\" referrerpolicy=\"no-referrer\">';", "      + '\" loading=\"lazy\">';", 'the face is an <img>'],
  /* Round 6b returned (point 2): the frame's redraw the answer goes through, broken in boot.js. */
  [FRAME_CHECKS, BOOT_JS, 'the answer\'s redraw is a route redraw, which never waits', '    redraw: function () { redraw(); },', '    redraw: function () { redraw({ route: true }); },',
   'the frame\'s redraw the answer goes through'],
  [FRAME_CHECKS, BOOT_JS, 'the frame offers the answer no redraw', '    redraw: function () { redraw(); },', '', 'the frame\'s redraw the answer goes through'],
  [FRAME_CHECKS, BOOT_JS, 'what was read is drawn whoever is typing', 'if (pressing() || (S.user && editing())) redraw(); else draw(); }', 'if (pressing()) redraw(); else draw(); }',
   'a screen draws what it has read at once'],
  [FRAME_CHECKS, BOOT_JS, 'what was read is drawn under a press', 'if (pressing() || (S.user && editing())) redraw(); else draw(); }', 'if (S.user && editing()) redraw(); else draw(); }',
   'a screen draws what it has read at once'],
  [FRAME_CHECKS, BOOT_JS, 'a redraw under a press', '      if (!moved && pressing()) { redraw(); return; }\n', '', 'the frame\'s redraw waits for a press'],
  [FRAME_CHECKS, BOOT_JS, 'a lift that brings no click is not the end of a press', '      if (press && ev.pointerId === press.id) press.until = Math.min(press.until, Date.now() + CLICK_MS);', '',
   'the frame\'s redraw waits for a press'],
  [FRAME_CHECKS, BOOT_JS, 'a press held on holds the screen for ever', 'until: Date.now() + PRESS_MS };', 'until: Infinity };', 'the frame\'s redraw waits for a press'],
  [FRAME_CHECKS, BOOT_JS, 'the waiting redraw never comes when the field lets go', '        waitingForBlur = false;\n        redraw();', '        waitingForBlur = false;',
   'the frame\'s redraw the answer goes through'],
];
for (const [set, base, what, from, to, which] of MUTANTS) {
  test('MUTANT must fail: ' + what, async () => {
    assert.equal(base.split(from).length - 1, 1, 'the mutation target is not in its file exactly once: ' + from);
    const src = base.replace(from, to);
    const checks = set.filter((c) => c.name.indexOf(which) === 0);
    assert(checks.length >= 1, 'no check named "' + which + '..."');
    let red = 0;
    for (const c of checks) { try { await c.fn(src); } catch (e) { red++; } }
    assert(red > 0, 'the mutant passed "' + which + '": the check cannot fail');
  });
}

Promise.all(waiting).then(() => {
  console.log(fails ? '\n' + fails + ' failed' : '\nall crew-answer checks passed');
  process.exit(fails ? 1 : 0);
});
