/* On time (next/screens/ontime.js) in a real Chrome against the real server: the timetable imported by bustime_import's
 * own road, buses that report positions, the server's own recompute, and the figures as the owner and the supervisor see
 * them, on a phone (360 x 640) and on the desk (1366 x 768). The rows one by one are test_next_ontime.js and the figures
 * test_bustime_jobs.py; this file is what neither can say alone: that the two agree.
 *
 * Run: node test_next_ontime_browser.js        (exits non-zero on any failure)
 * Env: NEXTBUS_PORT  port for the server (default 8798; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTBUS_ROOT  the tree under test, by default this one
 *
 * THE TIMETABLE is laid round the moment the check runs, one service for each thing a trip can be: late, on time, gone
 * silent, a bus that never reported, no bus, standing at its origin after its time, not left yet, arrived; and the same
 * services on the days before. So the checks name a service, never a count or a clock time.
 *
 * THE PAGE'S CLOCK. A time limit of 25 seconds and a re-read every 2 minutes are not waited for: window.__hurry divides
 * the long delays the page asks setTimeout for (9 seconds and over) while a check needs them short. Nothing else of the
 * page is changed.
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const crypto = require('crypto');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTBUS_ROOT || __dirname);
const PORT = Number(process.env.NEXTBUS_PORT || 8798);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, text, row, toasts, until } = K;

/* ------------------------------------------------------------------------------------------------ what is seeded */

const BUSES = `
c = S.db(); rev = S._base_rev(c)
for i in range(12):
    rev = S._upsert_record(c, "buses", "b%d" % i, {"id": "b%d" % i, "regNo": "RJ14 PA 10%02d" % i, "model": "Volvo 9600", "status": "active"}, S.now_ms(), rev)
c.commit(); c.close()
`;
const TIMETABLE = `
import datetime as dt
B, J = S.bustime_store, S.bustime_jobs
now, MIN, DAY = S.now_ms(), 60000, 86400000
c = S.db()
SVC, rows, meta, when = {}, [], {}, {}
ist = lambda ms: dt.datetime.fromtimestamp(ms / 1000, B.IST)
def service(sid, route, leaves, n, step, lat):
    dep = (now + leaves * MIN) // MIN * MIN
    o, t = route.split(" → ")
    SVC[sid] = (dep, n, step, lat)
    when[sid] = ist(dep).date().isoformat()
    for k in range(n):
        at = ist(dep + k * step * MIN)
        rows.append({"service_id": sid, "route": route, "seq": k, "stop": (o if k < n - 1 else t) + ": " + ["Sindhi Camp", "Gandhi Nagar", "Tonk Road", "Bypass", "Bus stand", "Roadways"][k % 6],
                     "lat": lat + k * 0.2, "lng": 75.0, "time": at.strftime("%H:%M"), "day": (at.date() - ist(dep).date()).days, "kind": "dropping" if k == n - 1 else "boarding"})
    meta[sid] = {"origin": o, "dest": t, "start": ist(dep).strftime("%H:%M")}
service("late", "Jaipur → Varanasi", -95, 8, 30, 20.0)
service("ok", "Jaipur → Udaipur", -65, 6, 30, 22.0)
service("silent", "Kota → Jaipur", -125, 8, 30, 24.0)
service("nogps", "Jaipur → Kanpur", -50, 6, 30, 26.0)
service("nobus", "Ajmer → Jaipur", -40, 6, 30, 28.0)
service("before", "Jaipur → Agra", 35, 6, 30, 30.0)
service("origin", "Jaipur → Bikaner", -20, 6, 30, 32.0)
service("done", "Jaipur → Dausa", -150, 3, 25, 18.0)
B.import_schedule(c, rows, meta=meta)
def day(sid, back): return (dt.date.fromisoformat(when[sid]) - dt.timedelta(days=back)).isoformat()
def drive(sid, bus, src, late, back=0, till=0, stands=False):
    """The bus is given to the trip of so many days back and reports every 2 minutes: at the origin, off 'late' minutes
    after its time, then evenly to the last stop; heard until 'till' minutes from now (of its own day)."""
    reg = "RJ14PA10%02d" % bus
    dep, n, step, lat = SVC[sid]
    if src: B.set_assignment(c, day(sid, back), sid, reg, src)
    dep, end = dep - back * DAY, now + till * MIN - back * DAY
    if back and not till and not stands: end = dep + (n + 2) * step * MIN
    pings, t = [], min(dep - 12 * MIN, end - 10 * MIN)
    while t <= end:
        x = 0.0 if stands else max(0.0, (t - dep - late * MIN) / (step * MIN))
        pings.append((t, lat + min(x, n - 1 + 0.02) * 0.2, 75.0, 0 if x == 0 else 40)); t += 2 * MIN
    B.add_pings(c, reg, pings)
"""Today's buses come by every road there is: the office, a gate check, redBus's list, and the one bus standing there."""
drive("late", 0, "office", 22); drive("ok", 1, None, 1); drive("silent", 2, None, 2, till=-45); drive("before", 4, None, 0)
drive("done", 5, "office", 3); drive("origin", 6, "office", 0, stands=True)
rev = S._base_rev(c)
for store, rec in (("gatechecks", {"id": "g1", "serviceId": "rb-2", "regNo": "RJ14 PA 1001", "startedAt": SVC["ok"][0] - 40 * MIN, "status": "released"}),
                   ("rbassign", {"id": "as-rb-3-" + when["silent"], "obs": [{"vehicleNo": "RJ14 PA 1002"}]})):
    rev = S._upsert_record(c, store, rec["id"], rec, now, rev)
c.commit()
B.set_service_map(c, "rb-1", "late", confirmed=False); B.set_service_map(c, "rb-2", "ok", confirmed=True); B.set_service_map(c, "rb-3", "silent", confirmed=True)
B.set_assignment(c, when["nogps"], "nogps", "RJ14PA1003", "office")
for back in (1, 2, 3):
    drive("late", 7, "office", 18, back); drive("ok", 8, "office", 1, back); drive("silent", 2, "office", 2, back, till=-45)
    B.set_assignment(c, day("nogps", back), "nogps", "RJ14PA1003", "office")
SR = {n: S._store_rows(c, n) for n in ("gatechecks", "rbassign", "rbservices")}
J.tick(c, now, SR, mailer=None, env={"BUS_PING_DAYS": "9"}, defer_mail=True)
for d in sorted({day(sid, 3) for sid in when}): J.recompute(c, d, now)
c.close()
out["when"], out["today"] = when, B.ist_date(now)
out["back"] = {sid: [day(sid, b) for b in range(4)] for sid in when}
`;

/* ------------------------------------------------------------------------------------------------ the page's hands */

const HURRY = () => {
  const real = window.setTimeout;
  window.__hurry = 1;
  window.setTimeout = function (fn, ms) { const a = Array.prototype.slice.call(arguments); if (ms >= 9000) a[1] = ms / window.__hurry; return real.apply(window, a); };
};
const hurry = (p, by) => p.evaluate((n) => { window.__hurry = n; return true; }, by);
const tab = async (p, id) => { await p.click('.k-tab[data-args="' + id + '"]'); };
const seg = async (p, scope, id) => { await p.click(scope + ' .k-seg-b[data-args="' + id + '"]'); };
const SHEET = '.k-sheet[data-sheet="ontime"]', TRIP = '.k-sheet[data-sheet="btTrip"]';
/* the entry row of Fleet > Buses, on one line: "On time / Running now · Trips: 7 / 2 late" */
const entry = (p) => p.evaluate(() => { const e = document.querySelector('[data-control="bt-open"]'); return e ? e.innerText.replace(/\s*\n\s*/g, ' / ').trim() : null; });
/* the row of a service, on one line; the scroll of a long list is not a reason for it to be missing */
const said = (p, scope, route) => p.evaluate((a) => {
  const e = Array.from(document.querySelectorAll(a.scope + ' .bt-c [data-act="btTrip"]')).filter((x) => x.innerText.indexOf(a.route) >= 0)[0];
  return e ? e.innerText.replace(/\s*\n\s*/g, ' / ').trim() : null;
}, { scope, route });
/* the head of the group a service's row stands in */
const groupOf = (p, scope, route) => p.evaluate((a) => {
  const e = Array.from(document.querySelectorAll(a.scope + ' .bt-c [data-act="btTrip"]')).filter((x) => x.innerText.indexOf(a.route) >= 0)[0];
  let g = e && e.closest('.k-group'); g = g && (g.previousElementSibling || g);
  return g ? g.innerText.split('\n')[0].trim() : null;
}, { scope, route });
/* Day, stepped to one date */
async function dayTo(p, scope, date) {
  await seg(p, scope, 'day');
  const want = await p.evaluate((d) => NextOnTime.dateLine(d), date);
  for (let i = 0; i < 6; i++) {
    const at = await until(() => text(p, scope + ' .bt-date-d'), 5000);
    if (at === want) break;
    const shown = await p.evaluate(() => NextOnTime._view().date);
    await p.click(scope + ' [data-act="' + (shown > date ? 'btPrev' : 'btNext') + '"]');
  }
  await p.waitForSelector(scope + ' .bt-figs', { timeout: 8000 });
}
const openOnTime = async (p) => { await p.click('[data-control="bt-open"]'); await p.waitForSelector(SHEET + ' .bt-c', { timeout: 8000 }); };
const back = async (p, sel) => { await p.goBack(); await until(async () => !(await p.$(sel)), 5000); await sleep(350); };

K.run(launch, async ({ browser, dir, check, server }) => {
  const token = { gps: crypto.randomBytes(18).toString('hex'), cron: crypto.randomBytes(18).toString('hex') };
  const s = await server({ tree: ROOT, port: PORT, dir, build: K.sha('aa'), env: { GPS_INGEST_TOKEN: token.gps, AI_CRON_TOKEN: token.cron } }).start();
  const logins = await s.addLogins(['crewmanager', 'office', 'conductor']);
  await s.py(BUSES);

  /* ------------------------------------------------------------- the supervisor at the desk, before any timetable */
  const deskDev = await K.device(browser, ORIGIN, K.DESK);
  await deskDev.addInitScript(HURRY);
  const d = await K.pageOn(deskDev);
  await d.goto(ORIGIN + '/next/'); await K.signIn(d, 'u-sup'); await K.synced(d);
  await d.click('.dk-side [data-act="dkGo"][data-args="ontime"]');
  const LIST = '.dk-list';
  check('desk, no timetable: it says so, and spins no longer', await until(async () => /No timetable loaded yet/.test(await text(d, LIST + ' .bt-c')), 8000), await text(d, LIST));
  const seeded = await s.py(TIMETABLE);
  await hurry(d, 100); await d.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); return true; });
  /* the wait now running was asked for at full length: Now shown again is what starts the next one */
  await seg(d, LIST, 'fix'); await seg(d, LIST, 'now');
  check('desk: a timetable loaded meanwhile is drawn by the next read, nothing pressed', await until(() => said(d, LIST, 'Varanasi'), 8000), await text(d, LIST));
  await hurry(d, 1);

  /* ------------------------------------------------------------------------------------------ the owner's phone */
  const phone = await K.device(browser, ORIGIN, K.PHONE);
  await phone.addInitScript(HURRY);
  const p = await K.pageOn(phone);
  await p.goto(ORIGIN + '/next/'); await K.signIn(p, 'u-owner'); await K.synced(p);
  /* no signal, then a server that fails, then the figures: the entry row says each while it is so, and no longer */
  await p.setOffline(true);
  await tab(p, 'fleet');
  const noSignal = await until(async () => /Needs a connection/.test(await entry(p) || ''), 6000);
  await s.rule('fail 500', '/bus/now');
  await p.setOffline(false);
  check('phone, Fleet: "Needs a connection" while there is none, and not once there is', noSignal && await until(async () => /Figures did not load/.test(await entry(p) || ''), 6000), await entry(p));
  await s.clear();
  await openOnTime(p);
  await until(() => said(p, SHEET, 'Varanasi'), 8000);
  await back(p, SHEET);
  check('...and what On time then read, the row on Fleet says too', await until(async () => /Running now/.test(await entry(p) || ''), 3000), await entry(p));
  check('phone: Fleet says what is running and how many are late', /^On time \/ Running now · Trips: 6 \/ 2 late$/.test(await entry(p) || ''), await entry(p));
  await openOnTime(p);
  await until(() => said(p, SHEET, 'Varanasi'), 8000);
  const NOW = [
    ['Varanasi', /RJ14 PA 1000 · Office \/ Next .* · GPS .* \/ 2[0-9] min late$/, /^Running late · 2$/, 'late by what its last stop says'],
    ['Bikaner', /RJ14 PA 1006 · Office \/ Next .* \/ (19|2[0-9]) min late$/, /^Running late · 2$/, 'standing at its origin after its time: late by the time gone'],
    ['Udaipur', /RJ14 PA 1001 · Gate check \/ .* \/ On time$/, /^On time · 1$/, 'on time'],
    ['Kota', /RJ14 PA 1002 · redBus \/ .*GPS 4[0-9] min ago \/ GPS silent$/, /^No bus or no GPS · 3$/, 'silent, and since when'],
    ['Kanpur', /RJ14 PA 1003 · Office \/ No GPS from this bus yet \/ No GPS$/, /^No bus or no GPS · 3$/, 'a bus never heard from, so with no time to expect it anywhere'],
    ['Ajmer', /No bus known \/ No bus$/, /^No bus or no GPS · 3$/, 'no bus'],
    ['Agra', /RJ14 PA 1004 · GPS guess \/ GPS .* \/ Leaves \d\d:\d\d$/, /^Not left yet · 1$/, 'not left yet, its bus a guess and said to be one']
  ];
  const wrongNow = [];
  for (const [route, want, group, what] of NOW) {
    const r = await said(p, SHEET, route), g = await groupOf(p, SHEET, route);
    if (!want.test(r || '') || !group.test(g || '')) wrongNow.push(what + ': ' + JSON.stringify(r) + ' under ' + JSON.stringify(g));
  }
  check('phone, Now: each trip says what the server found, under its own head', wrongNow.length === 0, wrongNow.join('\n        '));
  check('...a trip that has arrived is not on it', (await said(p, SHEET, 'Dausa')) === null, await said(p, SHEET, 'Dausa'));

  /* a trip, its stops; every control inside the phone's width */
  const wide = () => p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet:last-of-type [data-act]')).filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < -0.5 || r.right > innerWidth + 0.5); }).map((e) => e.getAttribute('data-act')));
  await p.click(await row(p, SHEET, 'Varanasi'));
  await p.waitForSelector(TRIP, { timeout: 8000 });
  const stops = await text(p, TRIP);
  check('phone: a trip lists its stops, those passed with their times and those to come with a time to expect',
    /Stops · 8/.test(stops) && /Due \d\d:\d\d · left \d\d:\d\d/.test(stops) && /2[0-9] min late/.test(stops) && /Expected 2[0-9] min late/.test(stops), stops.replace(/\n/g, ' / ').slice(0, 500));
  check('...and no control is outside a 360 px screen', (await wide()).length === 0, await wide());

  /* the kit's Back on its sheets: words typed in the search are not typed work, and Now lives on below */
  await p.click(TRIP + ' [data-act="btChange"]');
  await p.type(TRIP + ' #bt-q', 'rj14pa1009');
  await until(async () => (await p.$$(TRIP + ' [data-act="btPick"]')).length === 2, 4000);
  check('phone: the bus list is found by a number typed without its spaces', /No bus.*RJ14 PA 1009/.test((await text(p, TRIP + ' .bt-pick')).replace(/\n/g, ' ')), await text(p, TRIP + ' .bt-pick'));
  await back(p, TRIP);
  check('phone: Back over a search leaves the trip without a question, for On time as it was',
    !(await p.$('.k-dialog')) && !(await p.$(TRIP)) && !!(await said(p, SHEET, 'Varanasi')), await text(p, 'body'));

  /* ----------------------------------------------------- a position comes in, the scheduler runs, the next read shows it */
  const dep = await p.evaluate(() => NextOnTime._view().now.trips.filter((t) => t.serviceId === 'nogps')[0].depSched);
  const events = [];
  for (let m = -12; m <= 50; m += 2) events.push({ vehicleReg: 'RJ14 PA 1003', lat: 26.0 + Math.max(0, m) / 30 * 0.2, lng: 75.0, speedKph: m > 0 ? 40 : 0, ignition: true, timestamp: new Date(dep + m * 60000).toISOString() });
  const post = (route, tok, body) => fetch(ORIGIN + route, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify(body) }).then((r) => r.status);
  const took = [await post('/gps/ingest', token.gps, { events }), await post('/bus/tick', token.cron, {})];
  await p.click(SHEET + ' [data-act="btRefresh"]');
  check('phone: a bus heard for the first time is on the road at the next read, on time', await until(async () => /RJ14 PA 1003 · Office \/ Next .* \/ On time$/.test(await said(p, SHEET, 'Kanpur') || ''), 8000),
    'ingest and tick answered ' + took + '; the row: ' + await said(p, SHEET, 'Kanpur'));

  /* ---------------------------------------------------------------------------------------- an ill server, and none */
  await s.rule('fail 500', '/bus/fix');
  await seg(p, SHEET, 'fix');
  check('phone: the server fails: it says the figures could not be loaded', await until(async () => /Could not load the figures/.test(await text(p, SHEET + ' .bt-c')), 8000), await text(p, SHEET + ' .bt-c'));
  await s.clear();
  await p.click(SHEET + ' [data-act="btRetry"]');
  check('...and Try again loads them: a stop late on most days, and the pair to confirm', await until(async () => { const t = await text(p, SHEET + ' .bt-c'); return /Late 3 of 3 days|Late 4 of 4 days/.test(t) && /Service matches to confirm · 1/.test(t); }, 8000),
    (await text(p, SHEET + ' .bt-c')).slice(0, 400));
  await seg(p, SHEET, 'now');
  await until(() => said(p, SHEET, 'Varanasi'), 5000);

  /* a server that never answers is not waited for: 25 seconds for a read and 15 for a save (a tenth of that here) */
  await hurry(p, 10);
  await s.rule('hang', '/bus/day');
  await seg(p, SHEET, 'day');
  check('phone: the server never answers a read: the wait ends, and it says so', await until(async () => /Could not load the figures/.test(await text(p, SHEET + ' .bt-c')), 7000), 'after 7 s of a 2.5 s limit: ' + JSON.stringify(await text(p, SHEET + ' .bt-c')));
  await s.clear();
  if (await p.$(SHEET + ' [data-act="btRetry"]')) await p.click(SHEET + ' [data-act="btRetry"]');
  await p.waitForSelector(SHEET + ' .bt-figs', { timeout: 8000 });
  /* Day: a trip of the day before whose bus was last heard on its way, and today's trips that have measured nothing yet */
  await dayTo(p, SHEET, seeded.back.silent[1]);
  const over = await until(() => said(p, SHEET, 'Kota'), 5000);
  check('phone, Day: a trip long over that was never heard at its last stop is not still on its way', /Arrival not measured/.test(over || '') && !/Not arrived yet|Running/.test(over || ''), over);
  await dayTo(p, SHEET, seeded.when.origin);
  const figures = await text(p, SHEET + ' .bt-c'), listed = await p.evaluate(() => Array.from(document.querySelectorAll('.bt-c [data-act="btTrip"]')).filter((e) => /No GPS$/.test(e.innerText.trim())).length);
  const counted = /(\d+) with no GPS/.exec(figures);
  check('...and the trips counted "with no GPS" are the ones listed so: not a bus standing at its origin with its GPS on', counted ? Number(counted[1]) === listed : listed === 0 && /None left out/.test(figures),
    'counted ' + (counted && counted[1]) + ', listed ' + listed + ': ' + (/\d+ trips ran[^\n]*/.exec(figures) || [''])[0]);

  await seg(p, SHEET, 'now');
  await p.click(await row(p, SHEET, 'Udaipur'));
  await p.click(TRIP + ' [data-act="btChange"]');
  await s.rule('hang', '/bus/assign');
  await p.click(await row(p, TRIP + ' .bt-pick', 'RJ14 PA 1009'));
  const gaveUp = await until(async () => /RJ14 PA 1009\nNot saved/.test(await text(p, TRIP + ' .bt-pick')) && !(await p.$(TRIP + ' .bt-pick [aria-disabled="true"]')), 7000);
  check('...nor a save: it says Not saved, and the list can be pressed again', gaveUp, 'after 7 s of a 1.5 s limit: ' + JSON.stringify((await text(p, TRIP + ' .bt-pick')).slice(0, 160)));
  await s.clear();
  if (gaveUp) { await p.click(await row(p, TRIP + ' .bt-pick', 'RJ14 PA 1009')); await until(async () => /RJ14 PA 1009\nSet by the office/.test(await text(p, TRIP)), 8000); }
  check('...and the same press then saves it', /RJ14 PA 1009\nSet by the office/.test(await text(p, TRIP)), (await text(p, TRIP)).slice(0, 160));
  await back(p, TRIP);
  await hurry(p, 1);

  /* the correction this screen is for: a trip with no bus is given one. Its figures are the server's to make, within 10
     minutes; till then neither the trip nor its row says it has no bus, or that the bus sends nothing */
  await p.click(await row(p, SHEET, 'Ajmer'));
  const noBus = await text(p, TRIP);
  await p.click(TRIP + ' [data-act="btChange"]');
  await p.click(await row(p, TRIP + ' .bt-pick', 'RJ14 PA 1008'));
  await until(async () => /Set by the office/.test(await text(p, TRIP)), 8000);
  const given = await text(p, TRIP), rowNow = await said(p, SHEET, 'Ajmer');
  check('phone: a bus set on a trip that had none: the trip says so, and that it will be measured', /No bus is known for this trip/.test(noBus) && /RJ14 PA 1008\nSet by the office/.test(given) &&
    !/No bus|No GPS|GPS/.test(given) && /measured again within 10 minutes/.test(given.split('Stops · 6')[1] || ''), given.replace(/\n/g, ' / '));
  check('...and its row on Now', /RJ14 PA 1008 · Office \/ .*measured again within 10 minutes\. \/ \u2014$/.test(rowNow || ''), rowNow);
  await back(p, TRIP);

  /* read again every 2 minutes while it is looked at, and only then */
  const asks = async (ms) => { await s.asked(); await sleep(ms); return (await s.asked()).filter((a) => a[1] === '/bus/now').length; };
  await hurry(p, 200);
  await p.click(SHEET + ' [data-act="btRefresh"]');
  const shown = await asks(2500);
  const see = (v) => p.evaluate((vis) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis }); document.dispatchEvent(new Event('visibilitychange')); return true; }, v);
  await see('hidden'); await sleep(30);                    /* a read already on its way lands */
  const hiddenAsks = await asks(2000);
  await see('visible');
  const again = await asks(1500);
  await back(p, SHEET);
  const closed = await asks(2000);
  await hurry(p, 1);
  check('phone: Now is read again every 2 minutes while it is shown (a 200th here), one at a time', shown >= 2 && shown <= 5, shown + ' reads in 2.5 s');
  check('...not while the page is hidden, and again when it is seen', hiddenAsks === 0 && again >= 1 && again <= 3, 'hidden ' + hiddenAsks + ', seen again ' + again);
  check('...and not once it is closed', closed === 0, closed + ' reads after it was closed');

  /* ------------------------------------------------------------------------- the desk: the place, a trip beside it */
  await d.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  await d.click('.dk-side [data-act="dkGo"][data-args="ontime"]');
  await until(() => said(d, LIST, 'Udaipur'), 8000);
  await d.click(await row(d, LIST, 'Udaipur'));
  const PANE = '.dk-detail .dk-d[data-sheet="btTrip"]';
  await d.waitForSelector(PANE, { timeout: 8000 });
  await d.click(PANE + ' [data-act="btChange"]');
  await d.type(PANE + ' #bt-q', '1010');
  await d.click(await row(d, PANE + ' .bt-pick', 'RJ14 PA 1010'));
  await until(async () => /Set by the office/.test(await text(d, PANE)), 8000);
  const kept = await s.py('c = S.db(); a = S.bustime_store.assignments(c, ' + JSON.stringify(seeded.when.ok) + ').get("ok"); c.close(); out["a"] = a');
  check('desk: a trip opens beside the list, and another bus set on it is the server\'s and the list\'s at once',
    /RJ14 PA 1010\nSet by the office/.test(await text(d, PANE)) && JSON.stringify(kept.a) === '["RJ14PA1010","office"]' && /RJ14 PA 1010 · Office/.test(await said(d, LIST, 'Udaipur') || ''),
    { pane: (await text(d, PANE)).slice(0, 120), server: kept.a, list: await said(d, LIST, 'Udaipur') });

  /* --------------------------------------------------------------------------------- nobody else, by either half */
  const roles = Object.assign({ store: ['u-store', K.PINS['u-store']], mechanic: ['u-m1', K.PINS['u-m1']], driver: ['u-d1', K.PINS['u-d1']] }, logins);
  const tokens = (await s.py('out["t"] = {r: S.do_login(*a)["token"] for r, a in json.loads(' + JSON.stringify(JSON.stringify(roles)) + ').items()}')).t;
  const let_in = [];
  for (const role of Object.keys(tokens)) {
    for (const [route, body] of [['/bus/now'], ['/bus/day?date=' + seeded.today], ['/bus/fix'], ['/bus/assign', { date: seeded.today, serviceId: 'late', reg: null }], ['/bus/map', { rbId: 'rb-1', itsId: 'late', confirm: true }]]) {
      const r = await fetch(ORIGIN + (body ? '' : '/v2/data') + route, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + tokens[role], 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      if (r.status !== 403) let_in.push(role + ' ' + route + ': ' + r.status);
    }
  }
  check('the server refuses every read and both corrections to the six other roles', Object.keys(tokens).length === 6 && let_in.length === 0, let_in);
  const other = await K.device(browser, ORIGIN, K.PHONE);
  const o = await K.pageOn(other);
  await o.goto(ORIGIN + '/next/'); await K.signIn(o, logins.crewmanager[0], logins.crewmanager[1]); await K.synced(o);
  await s.asked();
  await o.evaluate(() => { App.context(false).open('ontime', { seg: 'now' }); return true; });
  await o.waitForSelector(SHEET, { timeout: 8000 });
  const locked = await text(o, SHEET);
  check('the crew manager has no way in, and the sheet, opened all the same, is locked and asks the server nothing',
    !(await o.$('[data-control="bt-open"]')) && /You cannot open this/.test(locked) && !(await s.asked()).some((a) => /^\/bus\//.test(a[1])), locked);

  [['desk', d], ['phone', p], ['crew manager', o]].forEach(([who, pg]) => check('no script error on the ' + who + '\'s page', K.threw(pg).length === 0 && pg.dialogs.length === 0, K.threw(pg).concat(pg.dialogs).join('\n        ')));
});
