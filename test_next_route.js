/* A stop taken off a bus's route stays off, on every phone, and one somebody else added meanwhile stays on.
 * Run: node test_next_route.js     (no browser; exits non-zero on any failure)
 *
 * The real pages of Saathi Next, each person on a device of their own, against the real server (v2_seam_kit.js). A stop is
 * added, changed and taken off by the functions the route sheet calls (next/sheets/routes.js doSaveStop, doRemoveStop).
 * Before 22 Dec 2026 each stop taken off came back with the answer to the push: the server keeps the stops a sent route
 * has not, and nothing said that one had been taken off. The table of the server's cases, with every order and stamp, is
 * test_route_stops.py; the sheets are test_next_s7.js. The older phone here is this app with what it says of a stop taken
 * off left out on the wire, on the way out and on the way in: that is all it does not know.
 *
 * Env: NEXTROUTE_PORT (scripts/run-tests.py gives it one), NEXTROUTE_SERVER and NEXTROUTE_CLIENT (another tree's server or
 * pages), NEXTROUTE_ONLY (a pattern of case names). */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_seam_kit.js');

const K = kit({ prefix: 'NEXTROUTE', people: ['u-owner', 'u-sup'], env: { RL_SYNC_PER_MIN: '100000' }, before });
const { check, everywhere, quietly } = K;

const T = Date.now() - 6 * 3600000;
const stop = (id) => ({ id, name: 'Stop ' + id, lat: 26.9, lng: 75.8, radiusM: 150, schedTime: '' });
const route = (n, ids) => ({ store: 'routes', id: 'rt-' + n, at: T, data: { busId: 'b-rt-' + n, name: 'XX00 RT 000' + n, stops: ids.map(stop) } });
const FIXTURE = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ store: 'buses', id: 'b-rt-' + n, at: T, data: { regNo: 'XX00 RT 000' + n, model: 'Test Coach', company: 'Test Travels', docs: [], photos: [] } }))
  .concat([route(1, ['a', 'b', 'c']), route(2, ['a', 'b']), route(3, ['a', 'b']), route(4, ['a']), route(5, ['a']), route(6, ['a', 'b', 'c']), route(7, ['a', 'b'])]);

let owner, sup, old, all;
async function before() {
  await K.seed(FIXTURE);
  const s2 = await K.makeUser('Test Supervisor Two', 'supervisor');
  [owner, sup, old] = all = ['owner', 'supervisor', 'older phone'].map((n) => K.device(n));
  older(old);
  for (const [d, who] of [[owner, 'u-owner'], [sup, 'u-sup'], [old, s2]]) { await d.open(); await d.signIn(who); }
}
function older(d) {
  const fetch = d.fetch;
  d.fetch = (page, url, req) => {
    if (req.body == null || !/\/push$/.test(new URL(url, 'http://x/').pathname)) return fetch(page, url, req);
    const b = JSON.parse(req.body);
    b.records.forEach((r) => { if (r.store === 'routes') delete r.data.stopsRemoved; });
    return fetch(page, url, Object.assign({}, req, { body: JSON.stringify(b) }));
  };
}

const sync = async (...list) => { for (const d of list) if (!await d.sync()) throw new Error(d.name + ' did not finish syncing: ' + JSON.stringify(d.owes())); };
const does = async (d, fn, o) => {
  await d.read(['buses', 'routes']);
  const r = await d.NextRoutes[fn](d.ctx(), o);
  if (!r.ok) throw new Error(d.name + ' ' + fn + ': ' + r.reason);
  await kit.sleep(3);                         // the next save, on whichever phone, is a later one
  return r;
};
const remove = (d, n, id) => does(d, 'doRemoveStop', { busId: 'b-rt-' + n, stopId: id });
const add = (d, n, name) => does(d, 'doSaveStop', { busId: 'b-rt-' + n, stopId: null, name, radius: '100', time: '06:30', place: null });
const time = (d, n, id, at) => does(d, 'doSaveStop', { busId: 'b-rt-' + n, stopId: id, name: 'Stop ' + id, radius: '150', time: at, place: null });
const names = (r) => (!r || r._deleted ? 'gone' : r.stops.map((s) => s.name.replace('Stop ', '')).sort().join(' '));
/* What the server has and what each phone's sheet would draw. */
async function shows(label, n, want, devs) {
  const got = [names((await K.row('routes', 'rt-' + n) || {}).data)];
  for (const d of devs) got.push(names((await d.read(['routes'])).routes.filter((r) => r.id === 'rt-' + n)[0]));
  check(label + ': ' + want, got.every((g) => g === want), got);
}
const offline = (...list) => list.forEach((d) => d.offline());
const online = async (...list) => { for (const d of list) { d.online(); await sync(d); } await sync(...all); };

K.run([
  ['1. A stop is taken off, and the route is changed afterwards on another phone', async () => {
    await remove(sup, 1, 'b');
    await sync(sup, owner);
    await shows('on the server, the phone it was taken off on and another', 1, 'a c', [sup, owner]);
    await time(owner, 1, 'a', '05:45');
    await sync(owner, sup);
    await shows('and after the change', 1, 'a c', [sup, owner]);
    await everywhere('the route', [owner, sup], 'routes', 'rt-1');
    quietly('both', [owner, sup]);
  }],
  ['2. One takes a stop off and another adds one, both without signal: the removal is sent last', async () => {
    await sync(...all); offline(owner, sup);
    await remove(sup, 2, 'b');
    await add(owner, 2, 'x');
    await online(owner, sup);
    await shows('both are kept', 2, 'a x', [sup, owner]);
    await everywhere('the route', [owner, sup], 'routes', 'rt-2');
    quietly('both', [owner, sup]);
  }],
  ['3. ...and the new stop is sent last, though it was saved first', async () => {
    await sync(...all); offline(owner, sup);
    await add(owner, 3, 'x');
    await remove(sup, 3, 'b');
    await online(sup, owner);
    await shows('both are kept', 3, 'a x', [sup, owner]);
    await everywhere('the route', [owner, sup], 'routes', 'rt-3');
    quietly('both', [owner, sup]);
  }],
  ['4. The last stop is taken off, and another phone has added one', async () => {
    await sync(...all); offline(owner, sup);
    await add(owner, 4, 'x');
    await remove(sup, 4, 'a');
    await online(owner, sup);
    await shows('the route goes on with the new one', 4, 'x', [sup, owner]);
    await everywhere('the route', [owner, sup], 'routes', 'rt-4');
    quietly('both', [owner, sup]);
  }],
  ['5. The last stop is taken off, and nobody added one', async () => {
    await sync(...all);
    const r = await remove(sup, 5, 'a');
    check('the sheet is told that the route went with it', r.routeRemoved === true, r);
    await sync(sup, ...all);
    await shows('the route is gone', 5, 'gone', all);
    await add(owner, 5, 'x');
    await sync(...all);
    const c = await sup.read(['routes']);
    check('a stop added afterwards starts a new route', c.routes.filter((x) => x.busId === 'b-rt-5').map(names).join() === 'x', c.routes.filter((x) => x.busId === 'b-rt-5'));
  }],
  ['6. The answer to a removal is lost, and a stop is added elsewhere before it is sent again', async () => {
    await sync(...all);
    await remove(sup, 6, 'b');
    sup.net.cut = 1; sup.net.dead = true;
    await sup.Sync.tick(); await sup.quiet();
    check('the server has it and the phone still owes it', sup.owes().waiting === 1 && names((await K.row('routes', 'rt-6')).data) === 'a c', sup.owes());
    await sync(owner);
    await add(owner, 6, 'x');
    await sync(owner);
    await online(sup);
    await shows('both are kept', 6, 'a c x', [sup, owner]);
    await everywhere('the route', [owner, sup], 'routes', 'rt-6');
    quietly('both', [owner, sup]);
  }],
  ['7. An older phone, which has not heard of the removal, changes a stop and sends the whole route', async () => {
    await sync(...all); offline(old);
    await remove(sup, 7, 'b');
    await sync(sup);
    await time(old, 7, 'a', '04:15');
    await time(old, 7, 'b', '04:30');
    await online(old);
    await shows('the stop stays off, on the older phone too', 7, 'a', all);
    check('and its change of the other stop is kept', (await K.row('routes', 'rt-7')).data.stops[0].schedTime === '04:15');
    quietly('all three', all);
  }],
]);
