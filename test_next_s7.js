/* Tests for slice S7 of saathi-next-owner-yes: next/sheets/routes.js (stops and go-times of one bus).
 * Run: node test_next_s7.js   (plain node, no browser; exits non-zero on any failure)
 *
 * The sheets are glue; what they decide and write is a set of plain functions that take a ctx and return a promise, so the
 * claims below are made on those, against a fake IndexedDB that keeps a log of every write in order:
 *   - a stop is saved by re-reading the route from IndexedDB (not the cache), editing only that stop by id, so a stop added
 *     on another phone is not erased; a stop that has gone writes nothing
 *   - invalid input (no name, radius under 10, a go-time that is not HH:MM) writes nothing
 *   - moving a stop swaps two stops in the stored route; removing one names it in stopsRemoved, and removing the last deletes
 *     the route in the same save (what the server makes of it: test_route_stops.py, and with real phones test_next_route.js)
 *   - the "Route" row and both sheets are drawn only to a role that holds manageRoutes
 *   - on-time % uses v1's threshold, 30 days, and is absent (never "0%") without rows
 *   - every rt word has English and Hindi; the files carry no emoji, hex colour or inset
 *   - while the first copy of the records is arriving a bus is not said to have no route or no stops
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

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
global.NextBusAdmin = require(path.join(NEXT, 'sheets', 'busadmin.js'));
const RT = require(path.join(NEXT, 'sheets', 'routes.js'));
const first = require('./next_first_copy.js');

const DAY = 86400000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

function env(role, seed) {
  const db = {};
  const log = [];
  Object.keys(seed || {}).forEach((s) => { db[s] = new Map(); seed[s].forEach((r) => db[s].set(r.id, clone(r))); });
  const store = (s) => db[s] || (db[s] = new Map());
  global.DB = {
    get: async (s, id) => clone(store(s).get(id)),
    put: async (s, o) => { log.push(['put', s, o.id]); store(s).set(o.id, clone(o)); return o; },
    softDel: async (s, id) => { log.push(['softDel', s, id]); const o = Object.assign({}, store(s).get(id), { _deleted: true }); store(s).set(id, o); return o; },
    _rawAll: async (s) => [...store(s).values()].map(clone)
  };
  global.Sync = { pendingIds: () => [] };
  const live = (s) => [...store(s).values()].filter((r) => !r._deleted).map(clone);
  global.S.cache = {};
  ['buses', 'routes', 'triplog'].forEach((s) => { global.S.cache[s] = live(s); });
  const ctx = {
    user: { id: 'u-' + role, role }, role, desk: false,
    can: (c) => Caps.can(role, c),
    rows: (s) => global.S.cache[s] || [],
    now: () => NOW,
    load: async (names) => { (names || []).forEach((n) => { global.S.cache[n] = live(n); }); },
    write: async (s, o) => { await global.DB.put(s, o); global.S.cache[s] = live(s); return o; },
    open: () => null, redraw: () => {}, go: () => {}
  };
  return { ctx, db, log, store };
}

const bus = (o) => Object.assign({ id: 'b1', regNo: 'RJ14 PA 1023' }, o || {});
const stop = (id, o) => Object.assign({ id, name: 'Stop ' + id, lat: 26.9, lng: 75.8, radiusM: 150, schedTime: '' }, o || {});
const route = (stops, o) => Object.assign({ id: 'rt-1', busId: 'b1', name: 'RJ14 PA 1023', stops }, o || {});
const form = (o) => Object.assign({ busId: 'b1', stopId: null, name: 'Sindhi Camp gate', radius: '150', time: '', place: { lat: 26.9124, lng: 75.7873 } }, o || {});

/* ------------------------------------------------------------------ words, files */

test('every rt word has English and Hindi, and no rendered string carries an emoji or symbol', () => {
  const all = W.all();
  const ids = Object.keys(all).filter((k) => /^rt[A-Z]/.test(k));
  assert(ids.length >= 55, 'only ' + ids.length + ' rt words are registered');
  ids.concat(['adPl_route', 'adPl_routeStop']).forEach((id) => {
    assert(all[id] && all[id].en && all[id].hi, id + ' lacks English or Hindi');
    assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(all[id].en + all[id].hi), id + ' has a symbol character');
  });
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'routes.js'), 'utf8');
  assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(src), 'routes.js carries an emoji or symbol character');
  const css = fs.readFileSync(path.join(NEXT, 'sheets', 'routes.css'), 'utf8');
  assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch|color-mix|\binset\s*:/.test(css.replace(/#rt-[a-z]+/g, '')), 'routes.css has a hex colour, rgba(), oklch, color-mix or inset');
});

test('v2/ is not loaded, and the go-time field is text, not type="time" (D13)', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'routes.js'), 'utf8');
  assert(!/v2\/screens|v2\/ui|require\(/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'routes.js requires or names a v2 screen');
  assert(!/type:\s*'time'/.test(src), 'a type=time field');
});

/* ------------------------------------------------------------------ registration and roles */

test('both sheets are defined and declare manageRoutes', () => {
  const reg = App.registry(), ctl = App.controls();
  ['route', 'routeStop'].forEach((n) => assert.strictEqual(typeof reg.sheets[n], 'function', n));
  assert(ctl.route.manageRoutes && ctl.routeStop.manageRoutes, 'manageRoutes');
});

test('the Route row on the bus sheet is drawn to owner and supervisor and to nobody else', () => {
  const b = bus();
  const rows = (role) => App.slotRows('busTop', env(role, { buses: [b] }).ctx, b).join('');
  ['owner', 'supervisor'].forEach((r) => {
    const t = rows(r);
    assert(/Route/.test(t) && /No route/.test(t) && /data-act="slot"/.test(t), r + ': ' + t);
    assert(/"sheet":"route"/.test(t.replace(/&quot;/g, '"')) && /"busId":"b1"/.test(t.replace(/&quot;/g, '"')), 'args');
  });
  ['crewmanager', 'store', 'office', 'mechanic', 'driver', 'conductor'].forEach((r) => assert(!/>Route</.test(rows(r)), r + ' sees the Route row'));
});

test('both sheets say "You cannot open this" to a role without the cap', () => {
  ['store', 'mechanic', 'crewmanager'].forEach((r) => {
    const e = env(r, { buses: [bus()] });
    ['route', 'routeStop'].forEach((n) => { const s = RT.sheets[n]({ busId: 'b1' }, e.ctx); assert(/cannot open this/.test(s.body), r + ' ' + n); assert(!s.actions, r + ' ' + n + ' has a button'); });
  });
  const e = env('owner', { buses: [bus()] });
  assert(RT.sheets.route({ busId: 'b1' }, e.ctx).actions.length === 1, 'owner has Add a stop');
});

/* ------------------------------------------------------------------ the row's sub, time, punctuality */

test('the Route row says how many stops and the first go-time', () => {
  const sub = (stops) => { const e = env('owner', { buses: [bus()], routes: stops ? [route(stops)] : [] }); return App.slotRows('busTop', e.ctx, bus()).join('').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); };
  assert(/3 stops, first at 06:30/.test(sub([stop('a'), stop('b', { schedTime: '06:30' }), stop('c', { schedTime: '07:00' })])), 'first with a time, not first stop');
  assert(/2 stops/.test(sub([stop('a'), stop('b')])) && !/first at/.test(sub([stop('a'), stop('b')])), 'no times');
  assert(/1 stop,? first at 05:45/.test(sub([stop('a', { schedTime: '05:45' })])) && !/1 stops/.test(sub([stop('a', { schedTime: '05:45' })])), 'singular with time');
  assert(/1 stop(?! ?,)/.test(sub([stop('a')])) && !/1 stops/.test(sub([stop('a')])), 'singular');
  assert(/No route/.test(sub(null)), 'none');
  const e = env('owner', { buses: [bus()], routes: [route([stop('a')], { _deleted: true })] });
  assert(/No route/.test(App.slotRows('busTop', e.ctx, bus()).join('')), 'a deleted route is no route');
});

test('go-time is normalised to HH:MM and an invalid one is left as typed', () => {
  assert.strictEqual(RT.normTime('630'), '06:30');
  assert.strictEqual(RT.normTime('0630'), '06:30');
  assert.strictEqual(RT.normTime('6:30'), '06:30');
  assert.strictEqual(RT.normTime(' 18:05 '), '18:05');
  assert.strictEqual(RT.normTime('6.30'), '6.30');
  assert.strictEqual(RT.normTime('abc'), 'abc');
  assert(RT.timeOk('630') && RT.timeOk('23:59') && !RT.timeOk('24:00') && !RT.timeOk('6:75') && !RT.timeOk('abc'));
});

test('punctuality: v1 threshold (late is over 3 min), last 30 days only, null without rows', () => {
  const s = stop('a');
  const log = (d, at) => ({ id: 'l' + Math.random(), stopId: 'a', deltaMin: d, at: at === undefined ? NOW - DAY : at });
  assert.strictEqual(RT.punctuality(s, [], NOW).onTime, null);
  assert.strictEqual(RT.punctuality(s, [{ stopId: 'a', deltaMin: null, at: NOW }], NOW).onTime, null, 'a row with no delta is no data');
  assert.strictEqual(RT.punctuality(s, [log(2), log(3), log(4), log(10)], NOW).onTime, 50, '3 is on time, 4 is late');
  assert.strictEqual(RT.punctuality(s, [log(2), log(3), log(4), log(10)], NOW).avgLate, 5, 'avg of max(0,d): (2+3+4+10)/4');
  assert.strictEqual(RT.punctuality(s, [log(20, NOW - 31 * DAY)], NOW).onTime, null, '31 days old is out');
  assert.strictEqual(RT.punctuality(s, [log(20, NOW - 29 * DAY), { stopId: 'zz', deltaMin: 0, at: NOW }], NOW).n, 1, 'other stops do not count');
  assert.strictEqual(RT.punctuality(s, [log(-8)], NOW).avgLate, 0, 'early is not late');
});

test('the route sheet draws stops in order with times, "No place set" in amber, and on-time only where there are rows', () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a', { schedTime: '06:30', name: 'Sindhi Camp' }), stop('b', { lat: null, lng: null, name: 'Gate 2' })])],
    triplog: [{ id: 'l1', stopId: 'a', deltaMin: 1, at: NOW - DAY }] });
  const b = RT.routeBody(e.ctx, bus());
  assert(b.indexOf('Sindhi Camp') < b.indexOf('Gate 2'), 'order');
  assert(/Stop 1 · 06:30/.test(b) && /Stop 2 · No time/.test(b), 'sub');
  assert(/k-tone-amber">No place set</.test(b) && (b.match(/No place set/g) || []).length === 1, 'amber only on the stop with no place');
  assert(/100% on time/.test(b) && (b.match(/% on time/g) || []).length === 1 && /On time over the last 30 days/.test(b), 'on-time on one stop + the foot');
  const e2 = env('owner', { buses: [bus()], routes: [route([stop('a')])] });
  const b2 = RT.routeBody(e2.ctx, bus());
  assert(!/%/.test(b2) && !/last 30 days/.test(b2), 'no rows: nothing drawn, never 0%');
  const e3 = env('owner', { buses: [bus()] });
  assert(/No stops yet/.test(RT.routeBody(e3.ctx, bus())), 'empty');
  const e4 = env('owner', { buses: [bus()], routes: [route([stop('a')])] });
  assert(!/Not sent yet/.test(RT.routeBody(e4.ctx, bus())), 'no badge when nothing waits');
  global.Sync = { pendingIds: () => ['rt-1'] };
  assert(/Not sent yet/.test(RT.routeBody(e4.ctx, bus())), 'pending badge');
});

/* the route of a bus may only not have come yet; one that has come is drawn at once */
test('while the first copy is arriving a bus is not said to have no route or no stops', () => {
  const draw = (routes, what) => (over) => {
    const ctx = Object.assign(env('owner', { buses: [bus()], routes }).ctx, over);
    return what === 'row' ? App.slotRows('busTop', ctx, bus()).join('') : RT.sheets.route({ busId: 'b1' }, ctx).body;
  };
  const one = [route([stop('a', { schedTime: '06:30', name: 'Sindhi Camp' })])];
  first.bothWays(draw([], 'row'), { whole: () => [W.t('rtNone')] });
  first.bothWays(draw([], 'sheet'), { whole: () => [W.t('rtEmpty')], silent: true });
  first.bothWays(draw(one, 'row'), { drawn: () => ['06:30'], quiet: true });
  first.bothWays(draw(one, 'sheet'), { drawn: () => ['Sindhi Camp'], quiet: true });
});

/* ------------------------------------------------------------------ writes */

test('a new stop makes a v1-shaped route: rt- id, bus id, registration, st- stop with the form values', async () => {
  const e = env('owner', { buses: [bus()] });
  const r = await RT.doSaveStop(e.ctx, form({ time: '630', radius: '200' }));
  assert(r.ok);
  const rows = [...e.store('routes').values()];
  assert.strictEqual(rows.length, 1);
  const rt = rows[0];
  assert(/^rt-/.test(rt.id) && rt.busId === 'b1' && rt.name === 'RJ14 PA 1023' && rt.stops.length === 1);
  const s = rt.stops[0];
  assert(/^st-/.test(s.id));
  assert.deepStrictEqual({ name: s.name, lat: s.lat, lng: s.lng, radiusM: s.radiusM, schedTime: s.schedTime },
    { name: 'Sindhi Camp gate', lat: 26.9124, lng: 75.7873, radiusM: 200, schedTime: '06:30' });
  assert.deepStrictEqual(Object.keys(s).sort(), ['id', 'lat', 'lng', 'name', 'radiusM', 'schedTime']);
});

test('a stop with no place is saved with null lat and lng (the place is optional)', async () => {
  const e = env('owner', { buses: [bus()] });
  assert((await RT.doSaveStop(e.ctx, form({ place: null }))).ok);
  const s = [...e.store('routes').values()][0].stops[0];
  assert(s.lat === null && s.lng === null);
});

test('a stop name cut at 60 characters keeps its last character whole (C1)', async () => {
  const e = env('owner', { buses: [bus()] });
  assert((await RT.doSaveStop(e.ctx, form({ name: 'y'.repeat(59) + '\u{1F68C} depot' }))).ok);
  const name = [...e.store('routes').values()][0].stops[0].name;
  assert(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(name), 'the cut left half of the 60th character: ' + JSON.stringify(name.slice(-3)));
  assert.strictEqual(name, 'y'.repeat(59) + '\u{1F68C}', 'cut at 60 characters, the last one whole');
});

test('invalid input writes nothing, and says the first thing missing', async () => {
  const e = env('owner', { buses: [bus()] });
  const cases = [[{ name: '  ' }, /Type the stop name/], [{ radius: '9' }, /at least 10 m/], [{ radius: '' }, /at least 10 m/], [{ time: '6:75' }, /HH:MM/], [{ time: 'noon' }, /HH:MM/]];
  for (const [o, re] of cases) { const r = await RT.doSaveStop(e.ctx, form(o)); assert(!r.ok && re.test(r.reason), JSON.stringify(o) + ' ' + r.reason); }
  assert.strictEqual(e.log.length, 0, 'something was written');
});

test('save re-reads IndexedDB: a stop added on another phone since the cache was drawn is kept, and only this stop changes', async () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a', { name: 'Old' }), stop('b')])] });
  /* another phone adds stop c; this phone's cache still holds the route with two stops */
  const stored = e.store('routes').get('rt-1'); stored.stops.push(stop('c', { name: 'From other phone' }));
  assert.strictEqual(global.S.cache.routes[0].stops.length, 2, 'cache is stale');
  const r = await RT.doSaveStop(e.ctx, form({ stopId: 'a', name: 'New name', radius: '300', time: '7:05', place: null }));
  assert(r.ok);
  const rt = e.store('routes').get('rt-1');
  assert.deepStrictEqual(rt.stops.map((s) => s.id), ['a', 'b', 'c'], 'c was erased or reordered');
  assert.strictEqual(rt.stops[0].name, 'New name');
  assert.strictEqual(rt.stops[0].radiusM, 300);
  assert.strictEqual(rt.stops[0].schedTime, '07:05');
  assert(rt.stops[0].lat === 26.9 && rt.stops[0].lng === 75.8, 'an edit without a new place keeps the old place');
  assert.strictEqual(rt.stops[1].name, 'Stop b');
  assert.strictEqual(rt.stops[2].name, 'From other phone');
  assert.strictEqual(e.log.length, 1);
});

test('a new place replaces the old one; an appended stop goes last', async () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a')])] });
  assert((await RT.doSaveStop(e.ctx, form({ stopId: 'a', place: { lat: 1.5, lng: 2.5 } }))).ok);
  assert.deepStrictEqual([e.store('routes').get('rt-1').stops[0].lat, e.store('routes').get('rt-1').stops[0].lng], [1.5, 2.5]);
  assert((await RT.doSaveStop(e.ctx, form({ name: 'Second' }))).ok);
  const ids = e.store('routes').get('rt-1').stops;
  assert.strictEqual(ids.length, 2); assert.strictEqual(ids[1].name, 'Second');
  assert.strictEqual(e.store('routes').size, 1, 'a second route was made');
});

test('a stop removed on another phone writes nothing', async () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a'), stop('b')])] });
  e.store('routes').get('rt-1').stops = [stop('b')];
  const r = await RT.doSaveStop(e.ctx, form({ stopId: 'a' }));
  assert(!r.ok && r.gone && /removed on another phone/.test(r.reason));
  assert.strictEqual(e.log.length, 0);
});

test('a route made on another phone is found, not doubled, when the cache has none', async () => {
  const e = env('owner', { buses: [bus()] });
  e.store('routes').set('rt-9', route([stop('x')], { id: 'rt-9' }));
  assert((await RT.doSaveStop(e.ctx, form())).ok);
  assert.strictEqual(e.store('routes').size, 1);
  assert.strictEqual(e.store('routes').get('rt-9').stops.length, 2);
});

test('move up / move down swap two stops in the stored route at once, and the ends do not move', async () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a'), stop('b'), stop('c')])] });
  assert((await RT.doMoveStop(e.ctx, { busId: 'b1', stopId: 'c', dir: -1 })).moved);
  assert.deepStrictEqual(e.store('routes').get('rt-1').stops.map((s) => s.id), ['a', 'c', 'b']);
  assert((await RT.doMoveStop(e.ctx, { busId: 'b1', stopId: 'a', dir: 1 })).moved);
  assert.deepStrictEqual(e.store('routes').get('rt-1').stops.map((s) => s.id), ['c', 'a', 'b']);
  const n = e.log.length;
  assert(!(await RT.doMoveStop(e.ctx, { busId: 'b1', stopId: 'c', dir: -1 })).moved);
  assert.strictEqual(e.log.length, n, 'moving the first stop up wrote');
  const r = await RT.doMoveStop(e.ctx, { busId: 'b1', stopId: 'zz', dir: 1 });
  assert(!r.ok && r.gone);
});

test('removing a stop keeps the others in order and names the one that went; removing the last deletes the route', async () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a'), stop('b')])] });
  const r1 = await RT.doRemoveStop(e.ctx, { busId: 'b1', stopId: 'a' });
  assert(r1.ok && !r1.routeRemoved);
  assert.deepStrictEqual(e.store('routes').get('rt-1').stops.map((s) => s.id), ['b']);
  assert.deepStrictEqual(e.log.map((l) => l[0]), ['put']);
  const r2 = await RT.doRemoveStop(e.ctx, { busId: 'b1', stopId: 'b' });
  assert(r2.ok && r2.routeRemoved);
  assert.deepStrictEqual(e.log[1], ['put', 'routes', 'rt-1']);         // was softDel, which does not say which stop went
  const gone = e.store('routes').get('rt-1');
  assert(gone._deleted, 'route not deleted');
  assert.deepStrictEqual(gone.stops, []);
  assert.deepStrictEqual(gone.stopsRemoved, ['a', 'b'].map((id) => ({ id, removedAt: NOW, removedBy: 'u-owner' })), 'which stops went, the earlier one kept');
  assert.strictEqual(global.S.cache.routes.length, 0, 'cache still has the route');
  const r3 = await RT.doRemoveStop(e.ctx, { busId: 'b1', stopId: 'b' });
  assert(!r3.ok && r3.gone, 'removing from a deleted route');
});

/* ------------------------------------------------------------------ the stop sheet */

test('the stop sheet: new has no Move or Remove; an existing stop has Move only where it applies, and Remove', () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a'), stop('b'), stop('c')])] });
  const body = (id) => RT.sheets.routeStop({ busId: 'b1', stopId: id }, e.ctx).body;
  const nw = RT.sheets.routeStop({ busId: 'b1' }, e.ctx);
  assert(nw.title === 'New stop' && !/Move up|Move down|Remove this stop/.test(nw.body), 'new');
  assert(/value="150"/.test(nw.body) && /placeholder="06:30"/.test(nw.body) && /inputmode="numeric"/.test(nw.body) && /No place yet/.test(nw.body));
  assert(!/Move up/.test(body('a')) && /Move down/.test(body('a')), 'first');
  assert(/Move up/.test(body('b')) && /Move down/.test(body('b')), 'middle');
  assert(/Move up/.test(body('c')) && !/Move down/.test(body('c')), 'last');
  assert(/Remove this stop/.test(body('b')) && /Place set/.test(body('b')) && /26\.9000, 75\.8000/.test(body('b')));
  assert(RT.sheets.routeStop({ busId: 'b1', stopId: 'a' }, e.ctx).title === 'Stop a');
  assert(/Save the stop/.test(nw.actions.join('')) && /data-control="route-stop-save"/.test(nw.actions.join('')));
});

test('the stop sheet shows average minutes late only with data', () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a'), stop('b')])],
    triplog: [{ id: 'l1', stopId: 'a', deltaMin: 8, at: NOW - DAY }, { id: 'l2', stopId: 'a', deltaMin: 4, at: NOW - DAY }] });
  const sp = (id) => RT.sheets.routeStop({ busId: 'b1', stopId: id }, e.ctx).body;
  assert(/Average 6 min late/.test(sp('a')), sp('a'));
  assert(!/Average|on average/i.test(sp('b')), 'b has no rows');
});

test('a place left unsaved is kept, and the sheet reopens with it and asks before closing again', () => {
  const e = env('owner', { buses: [bus()], routes: [route([stop('a', { lat: null, lng: null })])] });
  delete RT.kept['b1|a'];
  const before = RT.sheets.routeStop({ busId: 'b1', stopId: 'a' }, e.ctx);
  assert(!before.confirmClose && /No place yet/.test(before.body));
  RT.kept['b1|a'] = { lat: 26.5, lng: 75.5 };
  const after = RT.sheets.routeStop({ busId: 'b1', stopId: 'a' }, e.ctx);
  assert(/26\.5000, 75\.5000/.test(after.body) && /Place taken earlier/.test(after.body), 'place or note missing');
  assert(after.confirmClose && after.confirmClose.title === 'Close without saving?' && after.confirmClose.ok === 'Close' && after.confirmClose.cancel === 'Keep editing');
  assert(!RT.sheets.routeStop({ busId: 'b1' }, e.ctx).confirmClose, 'a new stop is keyed apart');
  delete RT.kept['b1|a'];
});

test('Hindi renders for the same sheets (no missing word)', () => {
  W.setLang('hi');
  try {
    const e = env('owner', { buses: [bus()], routes: [route([stop('a', { schedTime: '06:30' }), stop('b')])] });
    assert(/रूट|स्टॉप/.test(RT.routeBody(e.ctx, bus())));
    assert(/स्टॉप/.test(RT.sheets.routeStop({ busId: 'b1', stopId: 'a' }, e.ctx).body));
  } finally { W.setLang('en'); }
});

runAll();
