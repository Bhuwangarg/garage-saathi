/* Tests for slice S8 of saathi-next-owner-yes: next/sheets/busmap.js, "Where the buses are".
 * Run: node test_next_s8.js   (plain node, no browser; exits non-zero on any failure)
 *
 * What is claimed, and how:
 *   - NEVER GET /gps: the file names no /gps URL, Sync.latest or Sync.gps, and a run of every path (online, [], failed,
 *     offline, refresh, Link GPS) makes no call to them and no fetch ending /gps. Sync.fleet is the only read.
 *   - THE TIMER: fake timers. After a read settles exactly one timeout is pending; after close NONE is pending and
 *     advancing 600,000 ms makes no further read. The pending count is what goes red when the clearTimeout in onClose is
 *     deleted (the open flag alone would still stop the read, so calls alone would not show it).
 *   - A late read after close draws nothing and arms nothing. Hidden clears the timer; visible after a minute reads at once;
 *     offline clears it. No setInterval anywhere.
 *   - the ranking, the states, the distances and bearings, the Maps link format, the picture's geometry and what it leaves
 *     out, the offline copy, the crew manager's one row, and Link GPS from a plate (picker, then busGps with the plate).
 *   - the two shared edits (fleet.js busesTop, busadmin.js args.regNo) and who sees which slot row.
 *   - drawing the picture and the list for 90 buses is timed and printed (node, not a browser; see the report).
 *   - while the first copy of the records is arriving nothing is made of the positions: no plate is without its bus and the
 *     garage's place is not "not set" only because the register has not come.
 *
 * Each claim was broken once, alone, and watched go red; the build report names which. */
const assert = require('assert');
const fs = require('fs');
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
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.stack || e && e.message).split('\n').slice(0, 6).join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* ------------------------------------------------------------------ the page's globals, as index.html loads them */

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
['fmt', 'night', 'odo', 'cost', 'outside', 'seats', 'caps'].forEach((n) => { global[{ fmt: 'fmt', night: 'Night', odo: 'Odo', cost: 'Cost', outside: 'Outside', seats: 'Seats', caps: 'Caps' }[n]] = require(path.join(V2, n + '.js')); });
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
require(path.join(NEXT, 'screens', 'counter.js'));
const BA = require(path.join(NEXT, 'sheets', 'busadmin.js'));
const BM = require(path.join(NEXT, 'sheets', 'busmap.js'));
const read = (p) => fs.readFileSync(p, 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();          /* noon, local */
const NIGHT = new Date(2026, 11, 7, 2, 0).getTime();         /* 02:00, local */
const GARAGE = { key: 'garage', lat: 26.9124, lng: 75.7873, radiusM: 200, locSet: true };

/* a point `km` from the garage on bearing `deg` (flat-earth is fine at fixture distances; the tests re-measure with haversine) */
function at(km, deg) {
  const rad = Math.PI / 180;
  const lat = GARAGE.lat + km * Math.cos(deg * rad) / 111.19;
  const lng = GARAGE.lng + km * Math.sin(deg * rad) / (111.19 * Math.cos(lat * rad));
  return { lat, lng };
}
const fix = (reg, km, deg, o) => Object.assign({ reg, speedKph: 0, ignition: false, lastPing: NOW - 2 * MIN }, at(km, deg), o || {});
const bus = (id, regNo, o) => Object.assign({ id, regNo, company: 'Mahalaxmi' }, o || {});

/* ------------------------------------------------------------------ fake timers, a fake handle, a ctx */

function fakeTimers() {
  const q = []; let t = 0, id = 0;
  const real = { setTimeout: global.setTimeout, clearTimeout: global.clearTimeout, setInterval: global.setInterval };
  const f = {
    cleared: 0, intervals: 0,
    pending: () => q.length,
    advance(ms) { const end = t + ms; for (;;) { q.sort((a, b) => a.at - b.at || a.id - b.id); if (!q.length || q[0].at > end) break; const x = q.shift(); t = x.at; x.fn(); } t = end; },
    restore() { global.setTimeout = real.setTimeout; global.clearTimeout = real.clearTimeout; global.setInterval = real.setInterval; }
  };
  global.setTimeout = (fn, ms) => { const x = { fn, at: t + (ms || 0), id: ++id }; q.push(x); return x.id; };
  global.clearTimeout = (h) => { f.cleared++; const i = q.findIndex((x) => x.id === h); if (i >= 0) q.splice(i, 1); };
  global.setInterval = () => { f.intervals++; return 0; };
  return f;
}

/* just enough DOM for the sheet's in-place painting. h.update(html) is the sheet's whole-body draw; it fills the nodes the
   in-place path later writes to, from the html it was given, so a test reads the screen the same way after either path. */
function fakeEl(width) {
  const nodes = {}, listeners = {};
  const node = (o) => { const a = {}; return Object.assign({ innerHTML: '', textContent: '', _attrs: a, classList: { add() {}, remove() {}, contains: () => false }, setAttribute: (k, v) => { a[k] = v; }, removeAttribute: (k) => { delete a[k]; }, querySelector: () => null }, o || {}); };
  const el = {
    clientWidth: width || 360,
    addEventListener: (n, fn) => { (listeners[n] = listeners[n] || []).push(fn); },
    querySelector: (sel) => nodes[sel] || null,
    nodes, listeners,
    fill(html) {
      for (const k in nodes) delete nodes[k];
      const w = /<p class="sh-fact bm-when[^"]*"[^>]*>([^<]*)<\/p>/.exec(html);
      if (w) nodes['.bm-when'] = node({ textContent: w[1].replace(/&#39;/g, "'").replace(/&amp;/g, '&') });
      const l = html.indexOf('<div class="bm-list">');
      if (l >= 0) nodes['.bm-list'] = node({ innerHTML: html.slice(l + 21, html.lastIndexOf('</div></div>')) });
      if (/class="bm-side"/.test(html)) nodes['.bm-side'] = node({ innerHTML: '' });
      if (/class="bm-street"/.test(html)) nodes['.bm-street'] = node({ hiddenAtStart: true });
      if (/class="bm-split/.test(html)) { const set = new Set(); nodes['.bm-split'] = node({ classes: set, classList: { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c) } }); }
      if (/data-act="bmRefresh"/.test(html)) { const sp = node(); const b = node({ querySelector: () => sp }); nodes['[data-act="bmRefresh"].k-btn'] = b; }
    }
  };
  return el;
}
function handle(el) {
  const h = { el, body: '', updates: 0, closed: false, update: (html) => { h.body = html; h.updates++; el.fill(html); }, close: () => { h.closed = true; } };
  return h;
}

function env(role, o) {
  o = o || {};
  const cache = { buses: o.buses || [], meta: o.meta === undefined ? [GARAGE] : o.meta };
  if (o.gpsevents) cache.gpsevents = o.gpsevents;
  global.S.cache = cache;
  const opened = [];
  const ctx = {
    user: { id: 'u-' + role, role }, role, desk: !!o.desk,
    can: (c) => Caps.can(role, c),
    rows: (s) => global.S.cache[s] || [],
    now: () => (o.now ? o.now() : NOW),
    load: async () => {}, write: async () => {}, redraw: () => {}, go: () => {},
    open: (n, a) => { opened.push([n, a]); return null; }
  };
  return { ctx, opened };
}

let fleetCalls = 0, bad = [];
function stubSync(impl) {
  fleetCalls = 0; bad = [];
  global.Sync = {
    fleet: () => { fleetCalls++; return Promise.resolve(impl()); },
    latest: () => { bad.push('latest'); return Promise.resolve(null); },
    gps: () => { bad.push('gps'); return Promise.resolve(null); }
  };
  global.fetch = (u) => { bad.push('fetch ' + u); return Promise.reject(new Error('no network in this test')); };
}
const screen = (o) => o.h.body.replace(/<div class="bm-list">[\s\S]*$/, '') + (o.h.el.nodes['.bm-list'] ? '<div class="bm-list">' + o.h.el.nodes['.bm-list'].innerHTML : '');
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
function setNavigator(online) { Object.defineProperty(global, 'navigator', { value: { onLine: online }, configurable: true, writable: true }); }
function setVisible(v) { global.document = global.document || {}; global.document.visibilityState = v; }

/* open the sheet the way App.sheet does: the function, then onOpen with a handle */
function openMap(e, args, width) {
  const spec = BM.sheets.busMap(args || {}, e.ctx);
  const el = fakeEl(width), h = handle(el);
  h.body = spec.body; el.fill(spec.body);
  if (spec.onOpen) spec.onOpen(h);
  return { spec, el, h };
}

const fixtureBuses = [
  bus('b1', 'RJ14 PB 0811'), bus('b2', 'RJ14PB0812'), bus('b3', 'RJ14PB0813'), bus('b4', 'RJ14PB0814'), bus('b5', 'RJ14PB0815'), bus('b6', 'RJ14PB0816'), bus('bx', 'RJ14PB0899', { _deleted: true })
];
const fixtureFleet = () => [
  fix('RJ14PB811', 38, 45, { speedKph: 62 }),                         /* b1, moving, 38 km north-east (the plate is spelled differently) */
  fix('RJ14PB0812', 0.05, 90, { ignition: true }),                    /* b2, at the garage, engine on */
  fix('RJ14PB0813', 120, 180, { lastPing: NOW - 2 * DAY }),           /* b3, parked, a stale fix */
  { reg: 'RJ14PB0815', lastPing: NOW - 5 * HOUR },                    /* b5, a row without a position, silent 5 h */
  fix('RJ14ZZ9999', 12, 270, { speedKph: 40 }),                       /* a plate with no bus */
  fix('RJ14PB0816', 3, 0, { ignition: true, speedKph: 2 })            /* b6, engine on, standing */
];

/* ------------------------------------------------------------------ arithmetic */

test('normReg here is the register\'s normReg', () => {
  ['RJ14 PB 0811', 'rj14pb811', 'RJ14PB0811', 'DL1PC1234', 'MH 12 AB 5', '', 'raj-1', 'RJ14PB12345'].forEach((s) => assert.strictEqual(BM.normReg(s), BA.normReg(s), s));
  assert.strictEqual(BM.normReg('RJ14PB811'), BM.normReg('RJ14 PB 0811'));
});

test('state: moving needs a fresh fix and 5 km/h; night is local 23-04; engine on is standing; older than 30 min is parked', () => {
  const f = (o) => Object.assign({ speedKph: 0, ignition: false, lastPing: NOW - MIN }, o);
  assert.strictEqual(BM.stateOf(f({ speedKph: 5 }), NOW), 'moving');
  assert.strictEqual(BM.stateOf(f({ speedKph: 4.9, ignition: true }), NOW), 'standing');
  assert.strictEqual(BM.stateOf(f({ speedKph: 4.9 }), NOW), 'parked');
  assert.strictEqual(BM.stateOf(f({ speedKph: 60, lastPing: NOW - 31 * MIN }), NOW), 'parked', 'a stale fix is parked whatever it said');
  assert.strictEqual(BM.stateOf(f({ speedKph: 60, ignition: true, lastPing: NOW - 30 * MIN }), NOW), 'moving', '30 min exactly is still fresh');
  assert.strictEqual(BM.stateOf(f({ speedKph: 60, lastPing: NIGHT - MIN }), NIGHT), 'night');
  [23, 0, 4].forEach((h) => { const t = new Date(2026, 11, 7, h, 30).getTime(); assert.strictEqual(BM.stateOf(f({ speedKph: 60, lastPing: t - MIN }), t), 'night', 'hour ' + h); });
  [5, 12, 22].forEach((h) => { const t = new Date(2026, 11, 7, h, 30).getTime(); assert.strictEqual(BM.stateOf(f({ speedKph: 60, lastPing: t - MIN }), t), 'moving', 'hour ' + h); });
  assert.strictEqual(BM.stateOf({ speedKph: 60, ignition: true }, NOW), 'parked', 'no ping time is not fresh');
});

test('distance and bearing: haversine, eight compass words, "at the garage" inside the radius', () => {
  const g = GARAGE;
  const p = at(111.19, 0);
  assert(Math.abs(BM.haversineKm(g.lat, g.lng, p.lat, p.lng) - 111.19) < 0.5, 'one degree of latitude is 111 km');
  const dirs = { 0: 0, 45: 1, 90: 2, 135: 3, 180: 4, 225: 5, 270: 6, 315: 7 };
  Object.keys(dirs).forEach((deg) => { const q = at(30, Number(deg)); assert.strictEqual(BM.dirIndex(BM.bearingDeg(g.lat, g.lng, q.lat, q.lng)), dirs[deg], 'bearing ' + deg); });
  assert.strictEqual(BM.dirIndex(359), 0, 'north wraps');
  const m = BM.buildModel({ buses: fixtureBuses.slice(0, 2), rows: fixtureFleet(), garage: BM.garageOf([GARAGE]), now: NOW });
  const b2 = m.groups.reduce((a, g2) => a.concat(g2.rows), []).filter((e) => e.key === BM.normReg('RJ14PB0812'))[0];
  assert.strictEqual(b2.atGarage, true);
  assert.strictEqual(m.atGarageN, 1);
});

test('garage: used only when locSet is true and lat/lng are numbers; radius defaults to 200', () => {
  assert.strictEqual(BM.garageOf([{ key: 'garage', lat: 26.9, lng: 75.7, locSet: false }]), null, 'the placeholder is not a location');
  assert.strictEqual(BM.garageOf([]), null);
  assert.strictEqual(BM.garageOf([{ key: 'garage', lat: 26.9, lng: 75.7, locSet: true }]).radiusM, 200);
});

/* ------------------------------------------------------------------ the model */

test('ranking: groups in UI order, newest first, This bus not repeated, no position longest-silent first, plates with no bus last', () => {
  const garage = BM.garageOf([GARAGE]);
  const rows = fixtureFleet().concat([fix('RJ14PB0817', 20, 10, { speedKph: 30, lastPing: NOW - 10 * MIN }), fix('RJ14PB0818', 25, 20, { speedKph: 30, lastPing: NOW - 1 * MIN })]);
  const buses = fixtureBuses.concat([bus('b7', 'RJ14PB0817'), bus('b8', 'RJ14PB0818')]);
  const m = BM.buildModel({ buses: buses.filter((b) => !b._deleted), rows, garage, now: NOW, selReg: 'RJ14 PB 0813' });
  const ids = m.groups.map((g) => g.id);
  assert.deepStrictEqual(ids, ['this', 'moving', 'standing', 'nopos', 'nobus']);
  const keys = (id) => m.groups.filter((g) => g.id === id)[0].rows.map((e) => e.title);
  assert.deepStrictEqual(keys('this'), ['RJ14PB0813']);
  assert.deepStrictEqual(keys('moving'), ['RJ14PB0818', 'RJ14 PB 0811', 'RJ14PB0817'], 'newest fix first');
  assert.deepStrictEqual(keys('standing'), ['RJ14PB0812', 'RJ14PB0816'], 'a bus at the garage with its engine on is still standing');
  assert(!ids.includes('parked'), 'the one parked bus is the selected one, so it is not repeated in a Parked group');
  assert.deepStrictEqual(keys('nopos'), ['RJ14PB0815', 'RJ14PB0814'], 'silent 5 h first, then the bus never matched');
  assert.deepStrictEqual(keys('nobus'), ['RJ14ZZ9999']);
  assert.deepStrictEqual(m.unmatched.map((b) => b.id), ['b4'], 'only the bus no tracker plate matches can be linked');
  assert.strictEqual(m.withPos, 7, 'six buses and one stray plate have a position');
});

test('at night, moving at night comes first and is red', () => {
  const rows = [fix('RJ14PB0811', 10, 90, { speedKph: 50, lastPing: NIGHT - MIN }), fix('RJ14PB0812', 5, 90, { ignition: true, lastPing: NIGHT - MIN })];
  const m = BM.buildModel({ buses: fixtureBuses.slice(0, 2), rows, garage: BM.garageOf([GARAGE]), now: NIGHT });
  assert.deepStrictEqual(m.groups.map((g) => g.id), ['night', 'standing']);
  assert(/k-bg-red/.test(BM.rowHtml(m.groups[0].rows[0], NIGHT, false)));
});

test('no garage location: no distances, no picture; with one: "38 km north-east of the garage"', () => {
  const rows = [fix('RJ14PB0811', 38, 45, { speedKph: 60 })];
  const no = BM.buildModel({ buses: [fixtureBuses[0]], rows, garage: null, now: NOW });
  assert.strictEqual(no.hasGarage, false);
  assert(!/of the garage|At the garage/.test(BM.rowHtml(no.groups[0].rows[0], NOW, false)));
  const yes = BM.buildModel({ buses: [fixtureBuses[0]], rows, garage: BM.garageOf([GARAGE]), now: NOW });
  assert(/38 km north-east of the garage/.test(BM.rowHtml(yes.groups[0].rows[0], NOW, false)), BM.rowHtml(yes.groups[0].rows[0], NOW, false));
  const near = BM.buildModel({ buses: [fixtureBuses[0]], rows: [fix('RJ14PB0811', 3.04, 0, { speedKph: 60 })], garage: BM.garageOf([GARAGE]), now: NOW });
  assert(/3\.0 km north of the garage/.test(BM.rowHtml(near.groups[0].rows[0], NOW, false)), 'one decimal under 10 km');
});

/* ------------------------------------------------------------------ the row */

test('the row: Maps link is the one https URL with 6 decimals, rel noopener, no geo: scheme; age tones; speed only when moving', () => {
  const rows = [fix('RJ14PB0811', 38, 45, { speedKph: 62.4 }), fix('RJ14PB0813', 120, 180, { lastPing: NOW - 2 * DAY }), fix('RJ14PB0812', 1, 0, { lastPing: NOW - 2 * HOUR, ignition: true })];
  const m = BM.buildModel({ buses: fixtureBuses.slice(0, 3), rows, garage: BM.garageOf([GARAGE]), now: NOW });
  const all = m.groups.reduce((a, g) => a.concat(g.rows), []);
  const html = (reg) => BM.rowHtml(all.filter((e) => e.title === reg)[0], NOW, false);
  const mv = html('RJ14 PB 0811');
  const url = /href="([^"]+)"/.exec(mv)[1];
  assert(/^https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=\d+\.\d{6},\d+\.\d{6}$/.test(url), url);
  assert(/target="_blank" rel="noopener noreferrer" data-control="busmap-maps"/.test(mv));
  assert(!/geo:/.test(mv));
  assert(/62 km\/h/.test(mv) && /Moving/.test(mv));
  assert(/data-reg="RJ14PB0811"/.test(mv), 'rows carry the normalised plate');
  assert(/^<div class="k-row"/.test(mv.trim()), 'a div, not a button');
  const old = html('RJ14PB0813');
  assert(/k-tone-red/.test(old) && !/km\/h/.test(old), 'older than 24 h is red, and a parked bus has no speed');
  assert(/k-tone-amber/.test(html('RJ14PB0812')), 'older than 30 min is amber');
});

test('a bus with no position: "Silent for 5 h", "Never heard from", "Not matched to a tracker"; no Maps link', () => {
  const buses = [bus('b5', 'RJ14PB0815'), bus('b4', 'RJ14PB0814'), bus('b9', 'RJ14PB0819')];
  const rows = [{ reg: 'RJ14PB0815', lastPing: NOW - 5 * HOUR }, { reg: 'RJ14PB0819' }];
  const m = BM.buildModel({ buses, rows, garage: null, now: NOW });
  const html = (reg) => BM.rowHtml(m.groups[0].rows.filter((e) => e.title === reg)[0], NOW, false);
  assert(/Silent for 5 h/.test(html('RJ14PB0815')));
  assert(/Never heard from/.test(html('RJ14PB0819')));
  assert(/Not matched to a tracker/.test(html('RJ14PB0814')));
  assert(!/bm-go/.test(html('RJ14PB0815')));
});

test('a plate with no bus: Link GPS for a holder of addBus, Maps for everyone; the crew manager gets no button', () => {
  const m = BM.buildModel({ buses: [], rows: [fix('RJ14ZZ9999', 12, 270)], garage: null, now: NOW });
  const e = m.groups[0].rows[0];
  const owner = BM.rowHtml(e, NOW, true), cm = BM.rowHtml(e, NOW, false);
  assert(/data-act="bmLink" data-args="RJ14ZZ9999"/.test(owner) && /Link GPS/.test(owner));
  assert(!/bmLink/.test(cm) && /busmap-maps/.test(cm));
});

/* ------------------------------------------------------------------ the picture */

test('the picture: fixed log scale, rings, dots by bearing, at-garage buses are a count, urgent states on top, selected last', () => {
  assert(Math.abs(BM.radius(1) - 15.2) < 0.3 && Math.abs(BM.radius(10) - 52.5) < 0.5 && Math.abs(BM.radius(50) - 86.2) < 0.5 && Math.abs(BM.radius(200) - 116.4) < 0.5, 'ring radii');
  assert(Math.abs(BM.radius(600) - 140) < 1e-9 && BM.radius(5000) === BM.radius(600), 'clamped at 600 km');
  const n = BM.project(50, 0), e = BM.project(50, 90), s = BM.project(50, 180);
  assert(n.x === 0 && n.y < 0 && e.y === 0 && e.x > 0 && s.y > 0, 'north is up, east is right');
  const buses = fixtureBuses.filter((b) => !b._deleted);
  const m = BM.buildModel({ buses, rows: fixtureFleet(), garage: BM.garageOf([GARAGE]), now: NOW, selReg: 'RJ14PB0813' });
  const svg = BM.pictureSvg(m);
  assert.strictEqual((svg.match(/class="bm-ring"/g) || []).length, 5);
  assert.strictEqual((svg.match(/class="bm-axis"/g) || []).length, 2);
  ['10 km', '50 km', '200 km', '600 km+', '>N<', '>E<', '>S<', '>W<'].forEach((t) => assert(svg.indexOf(t) >= 0, t));
  assert(/<rect class="bm-home" x="-5" y="-5" width="10" height="10" rx="2"\/>/.test(svg));
  assert(/1 at the garage/.test(svg), 'the at-garage bus is a label');
  const dots = svg.match(/<circle class="bm-p [^>]*>/g);
  assert(!dots.some((d) => /data-reg="RJ14PB0812"/.test(d)), 'a bus at the garage is not a dot');
  assert(/aria-hidden="true"/.test(dots[0]) && /role="img"/.test(svg) && /aria-label="Picture of 5 buses around the garage\. Every bus is in the list\."/.test(svg));
  const order = dots.map((d) => /bm-p-(\w+)/.exec(d)[1]);
  assert.deepStrictEqual(order, ['standing', 'moving', 'moving', 'sel'], 'standing before moving, selected last: ' + order.join());
  assert(/r="6\.5"/.test(dots[dots.length - 1]) && /RJ14PB0813/.test(svg.slice(svg.lastIndexOf('<text class="bm-sl"'))), 'selected dot is last and larger');
  assert(!/<animate|<style|transition/.test(svg));
});

test('the selected bus label turns inward past x = 60 so it stays inside the picture', () => {
  const m = BM.buildModel({ buses: [fixtureBuses[0]], rows: [fix('RJ14PB0811', 300, 90, { speedKph: 50 })], garage: BM.garageOf([GARAGE]), now: NOW, selReg: 'RJ14PB0811' });
  const svg = BM.pictureSvg(m);
  assert(/class="bm-sl" text-anchor="end"/.test(svg), svg.slice(-300));
  const m2 = BM.buildModel({ buses: [fixtureBuses[0]], rows: [fix('RJ14PB0811', 5, 270, { speedKph: 50 })], garage: BM.garageOf([GARAGE]), now: NOW, selReg: 'RJ14PB0811' });
  assert(!/text-anchor="end"/.test(BM.pictureSvg(m2)));
});

test('the legend lists the four states, leaves out zeros, and wraps', () => {
  const m = BM.buildModel({ buses: fixtureBuses.filter((b) => !b._deleted), rows: fixtureFleet(), garage: BM.garageOf([GARAGE]), now: NOW });
  const side = BM.sideHtml(m);
  assert(/Moving 2/.test(side) && /Engine on, standing 2/.test(side) && /Parked 1/.test(side) && !/Moving at night/.test(side), side.slice(-400));
  assert(/class="bm-leg"/.test(side));
});

test('drawing 90 buses: model, list and picture measured in node (printed, generous bound)', () => {
  const buses = [], rows = [];
  for (let i = 0; i < 90; i++) {
    const reg = 'RJ14PB' + String(1000 + i);
    buses.push(bus('b' + i, reg));
    if (i % 9 !== 8) rows.push(fix(reg, (i * 13) % 400 + (i % 3), (i * 47) % 360, { speedKph: i % 4 === 0 ? 55 : 0, ignition: i % 4 === 1, lastPing: NOW - (i % 7) * 20 * MIN }));
  }
  const garage = BM.garageOf([GARAGE]);
  const once = () => {
    const m = BM.buildModel({ buses, rows, garage, now: NOW, selReg: 'RJ14PB1003' });
    return BM.groupsHtml(m, 200, true).length + BM.sideHtml(m).length;
  };
  once();
  const t = [];
  for (let i = 0; i < 30; i++) { const a = process.hrtime.bigint(); once(); t.push(Number(process.hrtime.bigint() - a) / 1e6); }
  t.sort((a, b) => a - b);
  console.log('        90 buses, model + list + picture in node: median ' + t[15].toFixed(2) + ' ms, worst of 30 ' + t[29].toFixed(2) + ' ms');
  assert(t[15] < 100, 'median ' + t[15] + ' ms');
});

/* ------------------------------------------------------------------ the sheet: reading, the timer, closing */

test('open: ONE Sync.fleet read, never Sync.latest / Sync.gps / fetch; one timeout armed after it settles', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    const e = env('owner', { buses: fixtureBuses });
    const o = openMap(e);
    await Promise.resolve();
    assert.strictEqual(f.pending(), 0, 'no timer while the read is out');
    await settle();
    assert.strictEqual(fleetCalls, 1);
    assert.strictEqual(f.pending(), 1, 'exactly one timer once it settled');
    assert(/Read at 12:00 · 5 with a position/.test(o.h.el.nodes['.bm-when'].textContent), o.h.el.nodes['.bm-when'] && o.h.el.nodes['.bm-when'].textContent);
    assert.deepStrictEqual(bad, [], 'only Sync.fleet reads positions');
    o.spec.onClose();
  } finally { f.restore(); }
});

test('THE TIMER: after close nothing is pending, and 600,000 ms later there has been no further read', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    const e = env('owner', { buses: fixtureBuses });
    const o = openMap(e);
    await settle();
    assert.strictEqual(f.pending(), 1);
    o.spec.onClose();
    assert.strictEqual(f.pending(), 0, 'a timer is still pending after close (clearTimeout missing?)');
    f.advance(600000);
    await settle();
    assert.strictEqual(fleetCalls, 1, 'a read happened after close');
    assert.strictEqual(f.intervals, 0, 'setInterval is never used');
  } finally { f.restore(); }
});

test('the chain: a minute after a read, one more; it keeps going while open and never overlaps', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    const e = env('owner', { buses: fixtureBuses });
    let clock = NOW; e.ctx.now = () => clock;
    const o = openMap(e);
    await settle();
    clock += 59000; f.advance(59000); await settle();
    assert.strictEqual(fleetCalls, 1, 'not before 60 s');
    clock += 1000; f.advance(1000); await settle();
    assert.strictEqual(fleetCalls, 2);
    clock += 60000; f.advance(60000); await settle();
    assert.strictEqual(fleetCalls, 3);
    assert.strictEqual(f.pending(), 1);
    o.spec.onClose();
  } finally { f.restore(); }
});

test('a read that settles after close draws nothing and arms nothing', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    let release;
    stubSync(() => new Promise((res) => { release = () => res(fixtureFleet()); }));
    global.Sync.fleet = () => { fleetCalls++; return new Promise((res) => { release = () => res(fixtureFleet()); }); };
    const e = env('owner', { buses: fixtureBuses });
    const o = openMap(e);
    await settle();
    assert.strictEqual(fleetCalls, 1);
    const before = o.h.updates, listBefore = o.h.el.nodes['.bm-list'] && o.h.el.nodes['.bm-list'].innerHTML;
    o.spec.onClose();
    release(); await settle();
    assert.strictEqual(f.pending(), 0, 'a late read armed a timer');
    assert.strictEqual(o.h.updates, before, 'a late read redrew the sheet');
    assert.strictEqual(o.h.el.nodes['.bm-list'] && o.h.el.nodes['.bm-list'].innerHTML, listBefore, 'a late read painted the list');
    f.advance(600000); await settle();
    assert.strictEqual(fleetCalls, 1);
  } finally { f.restore(); }
});

test('a read that FAILS after close also arms nothing', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    let fail;
    stubSync(fixtureFleet);
    global.Sync.fleet = () => { fleetCalls++; return new Promise((res, rej) => { fail = () => rej(new Error('down')); }); };
    const e = env('owner', { buses: fixtureBuses });
    const o = openMap(e);
    await settle();
    o.spec.onClose();
    fail(); await settle();
    assert.strictEqual(f.pending(), 0);
  } finally { f.restore(); }
});

test('hidden clears the timer; visible after over a minute reads at once; visible sooner re-arms for the rest; offline clears; listeners come off on close', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  const added = {}, removed = {};
  global.document = { visibilityState: 'visible', addEventListener: (n, fn) => { added[n] = fn; }, removeEventListener: (n, fn) => { removed[n] = fn; } };
  global.addEventListener = (n, fn) => { added[n] = fn; };
  global.removeEventListener = (n, fn) => { removed[n] = fn; };
  try {
    stubSync(fixtureFleet);
    const e = env('owner', { buses: fixtureBuses });
    let clock = NOW; e.ctx.now = () => clock;
    const o = openMap(e);
    await settle();
    assert(added.visibilitychange && added.online && added.offline, 'listeners added in onOpen');
    global.document.visibilityState = 'hidden'; added.visibilitychange();
    assert.strictEqual(f.pending(), 0, 'hidden left a timer');
    clock += 30000; global.document.visibilityState = 'visible'; added.visibilitychange();
    assert.strictEqual(f.pending(), 1, 'visible within a minute re-arms');
    assert.strictEqual(fleetCalls, 1);
    f.advance(29999); await settle(); assert.strictEqual(fleetCalls, 1, 'for the REST of the minute');
    clock += 29999; f.advance(1); await settle(); assert.strictEqual(fleetCalls, 2);
    global.document.visibilityState = 'hidden'; added.visibilitychange();
    clock += 120000; global.document.visibilityState = 'visible'; added.visibilitychange();
    await settle();
    assert.strictEqual(fleetCalls, 3, 'over a minute stale: read at once');
    assert.strictEqual(f.pending(), 1);
    added.offline();
    assert.strictEqual(f.pending(), 0, 'offline left a timer');
    o.spec.onClose();
    assert(removed.visibilitychange === added.visibilitychange && removed.online === added.online && removed.offline === added.offline, 'listeners removed in onClose');
  } finally { f.restore(); delete global.addEventListener; delete global.removeEventListener; delete global.document; }
});

test('an online read that returns [] is "No positions came back", never an empty fleet; nothing falls back', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(() => []);
    const e = env('owner', { buses: fixtureBuses });
    const o = openMap(e);
    await settle();
    const list = o.h.el.nodes['.bm-list'] ? o.h.el.nodes['.bm-list'].innerHTML : o.h.body;
    const all = list + o.h.body;
    assert(/No positions came back\. Try again\./.test(all), all.slice(0, 300));
    assert(/data-act="bmRefresh"/.test(all));
    assert(/Never heard from|Not matched to a tracker/.test(all), 'every bus is still listed');
    assert.strictEqual(fleetCalls, 1);
    assert.deepStrictEqual(bad, []);
    o.spec.onClose();
  } finally { f.restore(); }
});

test('a read that throws before any good read: a retry row, not a skeleton for ever; after a good read the rows stay and the line goes red', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    let n = 0;
    stubSync(fixtureFleet);
    global.Sync.fleet = () => { fleetCalls++; n++; return n === 2 ? Promise.reject(new Error('x')) : Promise.resolve(fixtureFleet()); };
    const e = env('owner', { buses: fixtureBuses });
    let clock = NOW; e.ctx.now = () => clock;
    const o = openMap(e);
    await settle();
    const when = () => o.h.el.nodes['.bm-when'].textContent;
    const listBefore = o.h.el.nodes['.bm-list'].innerHTML;
    clock += 60000; f.advance(60000); await settle();
    assert(/Could not refresh · 12:00/.test(when()), when());
    assert.strictEqual(o.h.el.nodes['.bm-list'].innerHTML, listBefore, 'the previous rows stay');
    assert.strictEqual(f.pending(), 1, 'it tries again in a minute');
    o.spec.onClose();
    // first read fails
    stubSync(fixtureFleet);
    global.Sync.fleet = () => { fleetCalls++; return Promise.reject(new Error('x')); };
    const o2 = openMap(env('owner', { buses: fixtureBuses }));
    await settle();
    assert(/data-act="bmRefresh"/.test(o2.h.el.nodes['.bm-list'] ? o2.h.el.nodes['.bm-list'].innerHTML : o2.h.body) && !/k-sk/.test(o2.h.body + (o2.h.el.nodes['.bm-list'] ? o2.h.el.nodes['.bm-list'].innerHTML : '')));
    o2.spec.onClose();
  } finally { f.restore(); }
});

test('Refresh reads at once, one at a time', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    const e = env('owner', { buses: fixtureBuses });
    const o = openMap(e);
    await settle();
    o.el.__kitActs.bmRefresh({});
    o.el.__kitActs.bmRefresh({});
    await settle();
    assert.strictEqual(fleetCalls, 2, 'a second tap while one is out does nothing');
    await settle();
    assert.strictEqual(f.pending(), 1, 'the old timer was replaced, not doubled');
    o.spec.onClose();
  } finally { f.restore(); }
});

test('offline, owner or supervisor: this phone\'s copy from gpsevents, state Last event, no timer, no fleet call', async () => {
  const f = fakeTimers(); setNavigator(false); setVisible('visible');
  try {
    stubSync(() => { throw new Error('offline must not read'); });
    const p = at(38, 45), q = at(10, 90);
    const events = [
      { id: 1, reg: 'RJ14PB811', at: NOW - 3 * HOUR, lat: p.lat, lng: p.lng },
      { id: 2, reg: 'RJ14 PB 0811', at: NOW - 9 * HOUR, lat: q.lat, lng: q.lng },
      { id: 3, reg: 'RJ14PB0812', at: NOW - HOUR }
    ];
    ['owner', 'supervisor'].forEach(() => {});
    const e = env('supervisor', { buses: fixtureBuses.slice(0, 2), gpsevents: events });
    const o = openMap(e);
    await settle();
    assert.strictEqual(fleetCalls, 0);
    assert.strictEqual(f.pending(), 0, 'no timer offline');
    assert(/This phone's copy · 1 with a position/.test(o.h.el.nodes['.bm-when'].textContent));
    const html = o.h.el.nodes['.bm-list'].innerHTML;
    assert(/Last event/.test(html) && /38 km north-east/.test(html), html.slice(0, 400));
    assert(/Silent for 1 h/.test(html), 'a bus whose newest event has no position is silent since that event');
    o.spec.onClose();
  } finally { f.restore(); setNavigator(true); }
});

test('offline: GPS events taken out of memory after this map read them (People counts them and lets them go) are asked for again', async () => {
  const f = fakeTimers(); setNavigator(false); setVisible('visible');
  try {
    stubSync(() => { throw new Error('offline must not read'); });
    const p = at(38, 45);
    const events = [{ id: 1, reg: 'RJ14PB811', at: NOW - 3 * HOUR, lat: p.lat, lng: p.lng }];
    const e = env('owner', { buses: fixtureBuses.slice(0, 2), gpsevents: events });
    const asked = [];
    e.ctx.load = async (names) => { asked.push(names.join()); if (names.indexOf('gpsevents') >= 0) global.S.cache.gpsevents = events; };
    const o = openMap(e);
    await settle();
    assert(/This phone's copy · 1 with a position/.test(o.h.el.nodes['.bm-when'].textContent), o.h.el.nodes['.bm-when'].textContent);
    delete global.S.cache.gpsevents;                     // fleet.js gpsRead, done with them
    o.el.__kitActs.bmRefresh({});
    await settle();
    const html = o.h.el.nodes['.bm-list'].innerHTML;
    assert(/Last event/.test(html) && !/not kept on this phone/.test(html), 'the copy this phone keeps is called not kept: ' + html.slice(0, 300));
    assert.strictEqual(asked.filter((a) => /gpsevents/.test(a)).length, 2, 'asked for the GPS events ' + JSON.stringify(asked));
    o.spec.onClose();
  } finally { f.restore(); setNavigator(true); }
});

test('offline, crew manager: one "Needs a connection" row, no groups, no picture, Refresh stays; online again reads', async () => {
  const f = fakeTimers(); setNavigator(false); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    const e = env('crewmanager', { buses: fixtureBuses, gpsevents: [{ id: 1, reg: 'RJ14PB0811', at: NOW, lat: 26.9, lng: 75.7 }] });
    const o = openMap(e);
    await settle();
    const all = o.h.body + (o.h.el.nodes['.bm-list'] ? o.h.el.nodes['.bm-list'].innerHTML : '');
    assert(/Needs a connection/.test(all) && /Positions are not kept on this phone\./.test(all), all.slice(0, 300));
    assert(!/k-section-t|bm-svg|k-bg-/.test(all), 'no groups, no picture');
    assert(/data-act="bmRefresh"/.test(all));
    assert.strictEqual(fleetCalls, 0);
    setNavigator(true);
    o.el.__kitActs.bmRefresh({});
    await settle();
    assert.strictEqual(fleetCalls, 1, 'one tap asks again');
    o.spec.onClose();
  } finally { f.restore(); setNavigator(true); }
});

/* The positions come straight from the server; the register and the garage's place come with the first copy. Of half a
   copy every bus stood under "Plates with no bus", each with a Link GPS button. */
test('while the first copy is arriving nothing is made of the positions; the sheet goes on reading, and is drawn when the copy is here', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    BM._setView('list');
    let coming = true;
    const asked = [], untrue = /Plates with no bus|Link GPS|Garage location not set|with a position|No position/;
    const e = env('owner', { buses: [], meta: [] });
    e.ctx.arriving = (redraw) => { if (coming && asked.indexOf(redraw) < 0) asked.push(redraw); return coming ? 'Loading' : ''; };
    const o = openMap(e), seen = () => o.h.el.nodes['.bm-when'].textContent + ' ' + screen(o);
    await settle();
    assert(!untrue.test(seen()) && /aria-busy="true"/.test(seen()) && /^Reading /.test(seen()), seen());
    f.advance(60000);
    await settle();
    assert.strictEqual(fleetCalls, 2, 'it goes on reading every minute');
    assert(!untrue.test(seen()), seen());
    assert(asked.length === 1 && typeof asked[0] === 'function', 'one redraw of its own, the same at every read: ' + asked.length);
    coming = false;
    global.S.cache = { buses: fixtureBuses, meta: [GARAGE] };
    asked[0]();
    await settle();
    assert(/^Read at 12:00 · 5 with a position/.test(seen()) && /RJ14 PB 0811/.test(seen()) && !/Garage location not set/.test(seen()), seen().slice(0, 400));
    o.spec.onClose();
    asked[0]();
    await settle();
    assert.strictEqual(fleetCalls, 3, 'read again after it was closed');
  } finally { f.restore(); }
});

/* Without a connection the map is made of the GPS events, and those are the last of the first copy to come. */
test('offline while the first copy, or the GPS events that end it, are arriving: the positions could not be read, never "0 with a position"', async () => {
  const f = fakeTimers(); setNavigator(false); setVisible('visible');
  try {
    stubSync(() => { throw new Error('offline must not read'); });
    const at1 = at(38, 45), half = [{ id: 1, reg: 'RJ14PB811', at: NOW - 3 * HOUR, lat: at1.lat, lng: at1.lng }];
    for (const what of ['the records', 'the GPS events']) {
      const e = env('owner', { buses: what === 'the records' ? [] : fixtureBuses, meta: what === 'the records' ? [] : [GARAGE], gpsevents: what === 'the records' ? half : [] });
      let coming = true, told = null;
      e.ctx.arriving = (redraw, store) => { if (!coming || (what === 'the GPS events' && store !== 'gpsevents')) return ''; told = redraw; return 'Needs a connection'; };
      const o = openMap(e), seen = () => o.h.el.nodes['.bm-when'].textContent + ' ' + screen(o);
      await settle();
      assert(/^Could not load/.test(seen()) && !/Plates with no bus|Garage location not set|with a position|No position|Never heard from/.test(seen()), what + ': ' + seen().slice(0, 400));
      coming = false;
      global.S.cache = { buses: fixtureBuses, meta: [GARAGE], gpsevents: half };
      told();
      await settle();
      assert(/ · 1 with a position/.test(seen()), what + ', once they are here: ' + seen().slice(0, 400));
      o.spec.onClose();
    }
  } finally { f.restore(); setNavigator(true); }
});

test('layout: phone has the List/Picture segment and hides the picture on List; desk (>= 660px) has both side by side and no segment; no garage: a row, no picture', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    BM._setView('list');
    let o = openMap(env('owner', { buses: fixtureBuses }));
    await settle();
    let b = o.h.body;
    assert(/data-act="bmView"/.test(b) && /class="bm-side" hidden/.test(b) && !/bm-wide/.test(b), b.slice(0, 500));
    o.spec.onClose();
    o = openMap(env('owner', { buses: fixtureBuses, desk: true }), {}, 700);
    await settle();
    b = o.h.body;
    assert(/bm-split bm-wide/.test(b) && !/data-act="bmView"/.test(b) && !/class="bm-side" hidden/.test(b), b.slice(0, 500));
    o.spec.onClose();
    o = openMap(env('owner', { buses: fixtureBuses, desk: true }), {}, 500);
    await settle();
    assert(!/bm-wide/.test(o.h.body) && /data-act="bmView"/.test(o.h.body), 'a narrow desk pane keeps the phone layout');
    o.spec.onClose();
    o = openMap(env('owner', { buses: fixtureBuses, meta: [] }));
    await settle();
    b = o.h.body;
    assert(/Garage location not set/.test(b + o.h.el.nodes['.bm-list'].innerHTML) && !/bm-svg/.test(b) && !/data-act="bmView"/.test(b));
    assert(/data-act="bmGarage"/.test(b + o.h.el.nodes['.bm-list'].innerHTML), 'the owner can open Garage setup');
    o.spec.onClose();
    o = openMap(env('crewmanager', { buses: fixtureBuses, meta: [] }));
    await settle();
    const l = o.h.body + o.h.el.nodes['.bm-list'].innerHTML;
    assert(/Distances need it\. Ask the owner\./.test(l) && !/bmGarage/.test(l), 'the crew manager is told to ask');
    o.spec.onClose();
  } finally { f.restore(); }
});

test('Picture view keeps only This bus and the "no position" count under the picture', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    stubSync(fixtureFleet);
    BM._setView('picture');
    const o = openMap(env('owner', { buses: fixtureBuses }), { reg: 'RJ14PB0811', busId: 'b1' });
    await settle();
    const l = o.h.el.nodes['.bm-list'].innerHTML;
    assert(/This bus/.test(l) && /\d+ buses have no position/.test(l) && !/Parked ·/.test(l), l.slice(0, 400));
    assert(!/class="bm-side" hidden/.test(o.h.body) && !/hidden/.test(o.h.el.nodes['.bm-side'] ? Object.keys(o.h.el.nodes['.bm-side']._attrs).join() : ''), 'the picture is shown');
    o.spec.onClose();
  } finally { f.restore(); BM._setView('list'); }
});

test('Link GPS from a plate: picker of unmatched buses only, then busGps with the plate; none left says so', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  const realPicker = Kit.picker, realOpen = Kit.sheet.open;
  try {
    stubSync(fixtureFleet);
    const e = env('owner', { buses: fixtureBuses });
    const o = openMap(e);
    await settle();
    let asked = null;
    Kit.picker = (spec) => { asked = spec; return Promise.resolve(spec.items[0]); };
    o.el.__kitActs.bmLink({ args: 'RJ14ZZ9999' });
    await settle();
    assert.strictEqual(asked.title, 'Which bus is RJ14ZZ9999?');
    assert.strictEqual(asked.search, true);
    assert.deepStrictEqual(asked.items.map((i) => i.title), ['RJ14PB0814'], 'only buses that match no tracker plate');
    assert.deepStrictEqual(e.opened, [['busGps', { busId: 'b4', regNo: 'RJ14ZZ9999' }]]);
    // a cancelled picker opens nothing
    e.opened.length = 0;
    Kit.picker = () => Promise.resolve(null);
    o.el.__kitActs.bmLink({ args: 'RJ14ZZ9999' }); await settle();
    assert.strictEqual(e.opened.length, 0);
    o.spec.onClose();
    // every bus matched
    stubSync(() => [fix('RJ14PB0811', 5, 5), fix('RJ14ZZ9999', 6, 6)]);
    const e2 = env('owner', { buses: [bus('b1', 'RJ14PB0811')] });
    const o2 = openMap(e2);
    await settle();
    let sheet = null;
    Kit.sheet.open = (s) => { sheet = s; return null; };
    o2.el.__kitActs.bmLink({ args: 'RJ14ZZ9999' }); await settle();
    assert(sheet && /Every bus is matched to a tracker/.test(sheet.body));
    o2.spec.onClose();
  } finally { Kit.picker = realPicker; Kit.sheet.open = realOpen; f.restore(); }
});

test('rows over 200 are cut with "Show more"; the head still counts them all', () => {
  const buses = [], rows = [];
  for (let i = 0; i < 230; i++) { const reg = 'RJ14PB' + String(2000 + i); buses.push(bus('c' + i, reg)); rows.push(fix(reg, 5 + i % 50, i, { speedKph: 40 })); }
  const m = BM.buildModel({ buses, rows, garage: null, now: NOW });
  const html = BM.groupsHtml(m, 200, false);
  assert.strictEqual((html.match(/data-reg=/g) || []).length, 200);
  assert(/Moving · 230/.test(html) && /Show 30 more/.test(html) && /data-act="bmMore"/.test(html));
});

/* ------------------------------------------------------------------ registration, shared edits, words, files */

test('the sheet and its three slot rows: only liveMap holders see them; Where is it now opens the map for that bus', () => {
  const reg = App.registry(), ctl = App.controls();
  assert.strictEqual(typeof reg.sheets.busMap, 'function');
  assert.deepStrictEqual(ctl.busMap, { liveMap: { id: 'busmap-open', where: 'sheet:busMap' } });
  const rows = (role, slot, rec) => App.slotRows(slot, env(role, {}).ctx, rec).join('');
  ['owner', 'supervisor', 'crewmanager'].forEach((r) => {
    assert(/Where the buses are/.test(rows(r, 'busesTop')), r + ' busesTop');
    assert(/Where the buses are/.test(rows(r, 'tonightFoot')), r + ' tonightFoot');
    const bt = rows(r, 'busTop', { id: 'b1', regNo: 'RJ14PB0811' });
    assert(/Where is it now/.test(bt) && /busmap-open/.test(bt), r + ' busTop');
  });
  ['store', 'office', 'mechanic', 'driver', 'conductor'].forEach((r) => ['busesTop', 'tonightFoot', 'busTop'].forEach((s) => assert(!/Where the buses are|Where is it now/.test(rows(r, s, { id: 'b1', regNo: 'X' })), r + ' sees ' + s)));
  assert(/&quot;reg&quot;:&quot;RJ14PB0811&quot;,&quot;busId&quot;:&quot;b1&quot;/.test(rows('owner', 'busTop', { id: 'b1', regNo: 'RJ14PB0811' })), 'args are {reg, busId}');
  // Where is it now sits directly under Last seen (order 15, Last seen is 10)
  const bt = rows('owner', 'busTop', { id: 'b1', regNo: 'RJ14PB0811' });
  assert(bt.indexOf('Where is it now') > bt.indexOf('busmap-open') - 1 && bt.search(/Not matched|Looking for|Last seen|No position/) < bt.indexOf('Where is it now'));
  // a role without liveMap gets a lock, not a map
  const spec = BM.sheets.busMap({}, env('store', {}).ctx);
  assert(/You cannot open this/.test(spec.body) && !spec.onOpen);
});

test('shared edit D1: fleet.js draws busesTop between the toolbar and the count', () => {
  const src = read(path.join(NEXT, 'screens', 'fleet.js'));
  const i = src.indexOf("ctx, 'busesTool')"), j = src.indexOf("slotGroup('busesTop', ctx)"), k = src.indexOf('<p class="n4-count">', j);
  assert(i > 0 && j > i && k > j && k - j < 80, 'busesTop is not between the toolbar and n4-count');
});

test('shared edit D2: busGps prefills from args.regNo, else the bus\'s own registration', () => {
  const b = bus('b4', 'RJ14PB0814');
  const e = env('owner', { buses: [b] });
  const html = (args) => BA.sheets.busGps(args, e.ctx).body;
  assert(/id="ba-gps"[^>]*value="RJ14ZZ9999"/.test(html({ busId: 'b4', regNo: 'RJ14ZZ9999' })) || /value="RJ14ZZ9999"/.test(html({ busId: 'b4', regNo: 'RJ14ZZ9999' })));
  assert(/value="RJ14PB0814"/.test(html({ busId: 'b4' })));
});

test('NEVER GET /gps: busmap.js names no /gps URL, Sync.latest, Sync.gps or setInterval, and never fetches', () => {
  const code = stripComments(read(path.join(NEXT, 'sheets', 'busmap.js')));
  assert(!/Sync\s*\.\s*(latest|gps)\b/.test(code), 'calls Sync.latest or Sync.gps');
  assert(!/['"`][^'"`]*\/gps(['"`?#]|\/(?!fleet))/.test(code), 'names a URL ending /gps');
  assert(!/\bfetch\s*\(|XMLHttpRequest|setInterval/.test(code), 'fetch, XHR or setInterval');
  assert(/Sync\.fleet\(\)/.test(code), 'the one read is Sync.fleet()');
  /* the owner allowed OpenStreetMap's public tiles and Leaflet, 7 Dec: the one tile host named is that, and still no fetch */
  const hosts = (code.match(/https?:\/\/[^\/'"`\s]+/g) || []).filter((h) => !/google\.com$|openstreetmap\.org$/.test(h));
  assert.deepStrictEqual(hosts, [], 'a host other than OpenStreetMap (tiles, copyright) or the Maps link: ' + hosts.join());
});

test('the timer rule is in the source: onClose clears the handle and the open flag is cleared first', () => {
  const code = stripComments(read(path.join(NEXT, 'sheets', 'busmap.js')));
  const close = code.slice(code.indexOf('onClose: function'));
  assert(close.indexOf('st.open = false') >= 0 && close.indexOf('st.open = false') < close.indexOf('clearTimeout(st.timer)'), 'open is cleared before the timer');
  assert(/clearTimeout\(st\.timer\)/.test(close));
});

test('every bm word has English and Hindi; adPl_busMap is registered; no emoji, hex, rgba, inset, nesting in js or css', () => {
  const all = W.all();
  const ids = Object.keys(all).filter((k) => /^bm[A-Z]/.test(k));
  assert(ids.length >= 38, 'only ' + ids.length + ' bm words');
  ids.concat(['adPl_busMap']).forEach((id) => {
    assert(all[id] && all[id].en && all[id].hi, id + ' lacks English or Hindi');
    assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(all[id].en + all[id].hi), id + ' has a symbol');
  });
  assert.strictEqual(all.adPl_busMap.en, 'Where the buses are');
  assert.strictEqual(all.bmDirs.en.split(' / ').length, 8);
  assert.strictEqual(all.bmDirs.hi.split(' / ').length, 8);
  const js = read(path.join(NEXT, 'sheets', 'busmap.js'));
  assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(js), 'busmap.js has an emoji or symbol');
  const css = read(path.join(NEXT, 'sheets', 'busmap.css'));
  assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch|color-mix|\binset\b|@starting-style|view-transition/.test(css), 'css floor');
  assert(!/&\s*[.:#\w]/.test(css.replace(/&amp;/g, '')), 'css nesting');
  assert(!/transition:[^;]*\b(width|height|top|left)\b/.test(css));
  assert(/\.bm-go \{[^}]*min-height: var\(--hit\)/.test(css));
});

test('Hindi at 360px: group heads may wrap (k-section-t has no nowrap) and the bar, links and legend are built to wrap or hold', () => {
  const kit = read(path.join(NEXT, 'kit.css')), css = read(path.join(NEXT, 'sheets', 'busmap.css'));
  const t = /\.k-section-t\s*\{[^}]*\}/.exec(kit);
  assert(t && !/nowrap/.test(t[0]), 'k-section-t must be allowed to wrap');
  assert(/\.bm-go \{[^}]*white-space: nowrap/.test(css) && /\.bm-leg \{[^}]*flex-wrap: wrap/.test(css));
  const row = BM.rowHtml(BM.buildModel({ buses: [bus('b1', 'RJ14PB0811')], rows: [fix('RJ14PB0811', 38, 45, { speedKph: 60 })], garage: BM.garageOf([GARAGE]), now: NOW }).groups[0].rows[0], NOW, false);
  assert(/class="sh-wrap"/.test(row), 'the sub wraps');
  // the real width assertion needs a browser: see the report
});

/* ------------------------------------------------------------------ the street map: Leaflet + OpenStreetMap tiles */

/* a page that can inject script and link tags, and a stand-in for Leaflet that records what the sheet asks of it */
function fakePage() {
  const tags = [], log = { maps: [], markers: [], layers: [], tiles: [], removed: 0, fit: 0, invalidate: 0 };
  const mkTag = (name) => ({ tag: name, parentNode: null, setAttribute() {}, removeAttribute() {} });
  global.document = Object.assign(global.document || {}, {
    createElement: mkTag,
    head: { appendChild: (t) => { t.parentNode = global.document.head; tags.push(t); return t; }, removeChild: (t) => { t.parentNode = null; const i = tags.indexOf(t); if (i >= 0) tags.splice(i, 1); } }
  });
  const L = {
    map: (box, o) => {
      const m = { box, o, remove() { log.removed++; }, setView() {}, fitBounds() { log.fit++; }, invalidateSize() { log.invalidate++; }, removeLayer(mk) { mk.gone = true; }, attributionControl: { setPrefix() {} } };
      log.maps.push(m); return m;
    },
    tileLayer: (url, o) => { const t = { url, o, h: {}, on(n, f) { t.h[n] = f; }, addTo() { return t; } }; log.tiles.push(t); return t; },
    divIcon: (o) => o,
    latLngBounds: (pts) => pts,
    marker: (ll, o) => {
      const mk = { ll, o, popup: null, moves: 0, gone: false, setLatLng(x) { mk.ll = x; mk.moves++; }, setIcon(i) { mk.o.icon = i; }, bindPopup(c) { mk.popup = c; }, setPopupContent(c) { mk.popup = c; }, addTo() { return mk; } };
      log.markers.push(mk); return mk;
    }
  };
  return { tags, log, L };
}
function resetPage() { BM._forgetLoader(); delete global.L; try { delete global.document.createElement; delete global.document.head; } catch (e) { /* none */ } }
const scripts = (pg) => pg.tags.filter((t) => t.tag === 'script');
const links = (pg) => pg.tags.filter((t) => t.tag === 'link');
const liveSplit = (o) => o.h.el.nodes['.bm-split'].classes.has('bm-live');

test('street map: Leaflet is injected once, only when the Map side is showing, never for the List view or offline', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  const pg = fakePage();
  try {
    stubSync(fixtureFleet);
    BM._setView('list');
    let o = openMap(env('owner', { buses: fixtureBuses }));
    await settle();
    assert.strictEqual(pg.tags.length, 0, 'the phone is on List: no script, no stylesheet');
    BM._setView('picture');
    o.spec.onClose();
    o = openMap(env('owner', { buses: fixtureBuses }));
    await settle();
    assert.strictEqual(scripts(pg).length, 1, 'one script');
    assert.strictEqual(links(pg).length, 1, 'one stylesheet');
    assert(/vendor\/leaflet\/leaflet\.js$/.test(scripts(pg)[0].src) && /vendor\/leaflet\/leaflet\.css$/.test(links(pg)[0].href), scripts(pg)[0].src);
    assert(!/^https?:/.test(scripts(pg)[0].src), 'our own copy, not a CDN');
    o.spec.onClose();
    o = openMap(env('owner', { buses: fixtureBuses }));
    await settle();
    assert.strictEqual(scripts(pg).length, 1, 'opening again while the first is still loading adds nothing');
    o.spec.onClose();
    // offline: the ring is the picture, Leaflet is not asked for
    resetPage(); const pg2 = fakePage(); setNavigator(false);
    const e = env('owner', { buses: fixtureBuses, gpsevents: [{ reg: 'RJ14PB0811', at: NOW - MIN, lat: GARAGE.lat + 0.1, lng: GARAGE.lng }] });
    o = openMap(e); await settle();
    assert.strictEqual(pg2.tags.length, 0, 'offline: nothing injected');
    o.spec.onClose();
  } finally { f.restore(); setNavigator(true); BM._setView('list'); resetPage(); }
});

test('street map: live map = one marker per bus with a fix (labelled, state-coloured) + the garage; OSM tiles, attribution, maxZoom 19; a refresh moves markers; close removes the map', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  const pg = fakePage();
  try {
    let rows = fixtureFleet();
    stubSync(() => rows);
    BM._setView('picture');
    const o = openMap(env('owner', { buses: fixtureBuses }));
    await settle();
    global.L = pg.L; scripts(pg)[0].onload(); await settle();
    assert.strictEqual(pg.log.maps.length, 1, 'one map');
    assert.strictEqual(pg.log.maps[0].box, o.h.el.nodes['.bm-street']);
    const t = pg.log.tiles[0];
    assert.strictEqual(t.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    assert.strictEqual(t.o.maxZoom, 19);
    assert(/&copy;[^"]*<a href="https:\/\/www\.openstreetmap\.org\/copyright"[^>]*>OpenStreetMap<\/a> contributors/.test(t.o.attribution), t.o.attribution);
    const buses = pg.log.markers.filter((m) => !/Garage/.test(m.o.title));
    assert.deepStrictEqual(buses.map((m) => m.o.title).sort(), ['RJ14 PB 0811', 'RJ14PB0812', 'RJ14PB0813', 'RJ14PB0816'].sort(), 'b5 has no fix and the unknown plate has no bus: no marker');
    assert.strictEqual(pg.log.markers.filter((m) => /Garage/.test(m.o.title)).length, 1, 'the garage once');
    const m1 = buses.filter((m) => m.o.title === 'RJ14 PB 0811')[0];
    assert(/bm-mk-moving/.test(m1.o.icon.html) && />RJ14 PB 0811</.test(m1.o.icon.html), m1.o.icon.html);
    assert(/bm-mk-parked/.test(buses.filter((m) => m.o.title === 'RJ14PB0813')[0].o.icon.html), 'a stale fix is parked');
    assert(/RJ14 PB 0811/.test(m1.popup) && /google\.com\/maps/.test(m1.popup), 'a marker tap shows the row\'s words and its Maps link');
    assert.strictEqual(pg.log.fit, 1, 'bounds fitted on the first draw');
    assert(liveSplit(o), 'the map replaces the ring while live');
    // a refresh: the bus moved and stopped
    rows = fixtureFleet(); rows[0] = fix('RJ14PB811', 40, 45, { speedKph: 0 });
    f.advance(60000); await settle();
    assert.strictEqual(pg.log.maps.length, 1, 'a refresh never builds a second map');
    assert.strictEqual(pg.log.markers.filter((m) => !/Garage/.test(m.o.title)).length, 4, 'no marker added');
    assert.strictEqual(m1.moves, 1, 'the marker moved');
    assert(/bm-mk-parked/.test(m1.o.icon.html), 'and its state followed');
    assert.strictEqual(pg.log.fit, 1, 'a refresh does not refit the view under the person\'s fingers');
    assert.strictEqual(pg.log.removed, 0);
    o.spec.onClose();
    assert.strictEqual(pg.log.removed, 1, 'map.remove() on close');
    assert.strictEqual(f.pending(), 0, 'and no timer is left');
  } finally { f.restore(); BM._setView('list'); resetPage(); }
});

test('street map fallback: no Leaflet (script error, or loaded without L, or tiles all failing) leaves the ring picture and the list, and the tags are tidied', async () => {
  const f = fakeTimers(); setNavigator(true); setVisible('visible');
  try {
    BM._setView('picture');
    // 1. the script errors
    let pg = fakePage(); stubSync(fixtureFleet);
    let o = openMap(env('owner', { buses: fixtureBuses })); await settle();
    scripts(pg)[0].onerror(); await settle();
    assert.strictEqual(pg.tags.length, 0, 'the failed tags are removed');
    assert(!liveSplit(o) && /bm-svg/.test(o.h.body + (o.h.el.nodes['.bm-side'].innerHTML || '')) || /bm-svg/.test(o.h.body), 'the ring picture is still there');
    assert(!o.h.el.nodes['.bm-split'].classes.has('bm-live'));
    assert(o.h.el.nodes['.bm-list'].innerHTML.length > 0, 'the list is drawn');
    o.spec.onClose(); resetPage();
    // 2. the script loads but L is undefined
    pg = fakePage(); stubSync(fixtureFleet);
    o = openMap(env('owner', { buses: fixtureBuses })); await settle();
    delete global.L; scripts(pg)[0].onload(); await settle();
    assert(!liveSplit(o), 'no L: no map');
    assert.strictEqual(pg.log.maps.length, 0);
    o.spec.onClose(); resetPage();
    // 3. three tiles fail and none loaded: the map goes, the ring stays
    pg = fakePage(); stubSync(fixtureFleet);
    o = openMap(env('owner', { buses: fixtureBuses })); await settle();
    global.L = pg.L; scripts(pg)[0].onload(); await settle();
    assert(liveSplit(o));
    const t = pg.log.tiles[0];
    t.h.tileerror(); t.h.tileerror();
    assert(liveSplit(o), 'two failures are not enough');
    t.h.tileerror();
    assert(!liveSplit(o), 'three failures with no tile loaded: back to the ring');
    assert.strictEqual(pg.log.removed, 1);
    o.spec.onClose();
    assert.strictEqual(pg.log.removed, 1, 'not removed twice');
    resetPage();
    // 4. tiles that loaded once are not abandoned for later errors
    pg = fakePage(); stubSync(fixtureFleet);
    o = openMap(env('owner', { buses: fixtureBuses })); await settle();
    global.L = pg.L; scripts(pg)[0].onload(); await settle();
    pg.log.tiles[0].h.tileload();
    for (let i = 0; i < 5; i++) pg.log.tiles[0].h.tileerror();
    assert(liveSplit(o), 'one good tile keeps the map');
    o.spec.onClose();
  } finally { f.restore(); BM._setView('list'); resetPage(); }
});

test('street map and the service worker: no tile or Leaflet path is in SHELL, KEPT or ALSO, and the worker answers none of them', () => {
  const vm = require('vm');
  const src = read(path.join(NEXT, 'sw.js'));
  assert(!/tile\.openstreetmap|vendor\/leaflet|leaflet/i.test(stripComments(src)), 'sw.js names a tile or Leaflet path');
  assert(!/vendor\/|leaflet/.test(read(path.join(NEXT, 'index.html'))), 'index.html (hence SHELL) holds no Leaflet');
  const handlers = {};
  const sandbox = { self: { location: { href: 'https://garage.test/next/sw.js', origin: 'https://garage.test' }, addEventListener: (n, fn) => { handlers[n] = fn; } }, URL, Request: function () {}, caches: {}, fetch: () => Promise.reject(new Error('net')) };
  sandbox.self.self = sandbox.self;
  vm.runInNewContext(src, sandbox);
  const answered = (url, o) => { let r = false; handlers.fetch({ request: Object.assign({ method: 'GET', url, mode: 'no-cors' }, o || {}), respondWith: () => { r = true; } }); return r; };
  assert.strictEqual(answered('https://tile.openstreetmap.org/12/2923/1710.png'), false, 'a tile (another origin) is the network\'s');
  assert.strictEqual(answered('https://garage.test/next/vendor/leaflet/leaflet.js'), false, 'Leaflet is not kept');
  assert.strictEqual(answered('https://garage.test/next/vendor/leaflet/leaflet.css'), false);
  assert.strictEqual(answered('https://garage.test/next/vendor/leaflet/images/layers.png'), false);
  assert.strictEqual(answered('https://garage.test/next/kit.js'), true, 'a shell file still is answered (the test is a test)');
});

test('vendored Leaflet 1.9.4: leaflet.js is the tarball\'s file (sha256 recorded), with its licence and images, and index.html does not name it', () => {
  const crypto = require('crypto');
  const dir = path.join(NEXT, 'vendor', 'leaflet');
  const sum = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'leaflet.js'))).digest('hex');
  assert.strictEqual(sum, 'db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a');
  assert(read(path.join(dir, 'README.md')).indexOf(sum) >= 0, 'the README records the hash');
  assert(/^BSD 2-Clause License/.test(read(path.join(dir, 'LICENSE'))));
  assert(/Leaflet 1\.9\.4/.test(read(path.join(dir, 'leaflet.js')).slice(0, 200)));
  ['layers.png', 'layers-2x.png', 'marker-icon.png', 'marker-icon-2x.png', 'marker-shadow.png'].forEach((n) => assert(fs.existsSync(path.join(dir, 'images', n)), n));
  const code = stripComments(read(path.join(NEXT, 'sheets', 'busmap.js')));
  assert(/L\.map\(/.test(code) && /map\.remove\(\)/.test(code), 'the sheet makes and removes the map');
  assert(/maxZoom: 19/.test(code) && /https:\/\/www\.openstreetmap\.org\/copyright/.test(code));
});

runAll();
