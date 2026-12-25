/* The five follow-up features walked through as the people who use them would (saathi-next-follow-up-ux.md), in a real
 * Chrome against the real server, on two phones at a time: each with its own storage, signed in as somebody else.
 *
 *   1  a supervisor sends a finished job back; the mechanic sees who and why, needs two new after photos, closes it
 *      again, and it counts
 *   2  an Inbox row put away is gone for the owner and the supervisor, and comes back when its day is there or when it
 *      gets worse; a waiting gate check and an unsafe bus cannot be put away
 *   3  a driver sees their own papers, reviews and notes, no passenger's name and nobody's phone number
 *   4  the owner checks one bus's challans; a supervisor has no such button and is refused
 *   5  alerts switched on and off, and what the server would have sent
 *
 * NOTHING IS SENT AND NOTHING IS PAID FOR: the challan service is a stand-in beside the server, the server's sender of
 * alerts writes to a file, and the browser's push service is a stand-in (headless Chrome has none).
 *
 * Run: node test_next_follow_up_browser.js
 * Env: NEXTFU_PORT the server's port (8987 unless said), CHROME_BIN, NEXTFU_SHOTS a folder for pictures of each step.
 * Every login gets a random PIN, never printed. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTFU_PORT = process.env.NEXTFU_PORT || '8987';
const fs = require('fs');
const os = require('os');
const path = require('path');
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-fu-walk-'));
const SENT = path.join(TMP, 'sent.jsonl');        // what the server's sender was given
const ASKED = path.join(TMP, 'asked.log');        // each call the stand-in challan service got

const day = (n) => new Date(Date.now() + n * 86400000 + 19800000).toISOString().slice(0, 10);
const REG = 'XX00 FU 12', PLATE = 'XX00FU0012';   // a short number, as some bus records have it
const PASSENGER = 'Test Passenger Qadir', THEIR_PHONE = '9876501234';

/* one more bus, driven by the driver who has a login, with a paper that ends in twenty days (past the seven a row is put away for) */
const MINE = `
rec("buses", "b-fu", {"regNo": ${JSON.stringify(REG)}, "routeLabel": "Test City A - Test City D", "status": "active", "odometer": 100000,
    "docs": [{"type": "puc", "expiry": ${JSON.stringify(day(20))}}]})
# the mechanic's other open cards are somebody else's here, so the one sent back is the one "Up next" offers
for r in recs:
    if r["id"] in (${JSON.stringify(RR.R.cards.prog)}, ${JSON.stringify(RR.R.cards.hours)}):
        r["data"].update(assignees=[{"userId": "u-m2", "task": "Check"}], assignedTo="u-m2")
    if r["id"] == ${JSON.stringify(RR.R.crew.coached)}:
        r["data"].update(busId="b-fu", driverSlot=1, docs={"license": {"expiry": ${JSON.stringify(day(200))}}, "police": {"expiry": ${JSON.stringify(day(1))}}})
`;

const AFTER = `
import http.server, threading
S._WEBPUSH = True
S._vapid_pem_path = lambda: "stand-in"
def _send_stand_in(**k):
    with open(${JSON.stringify(SENT)}, "a", encoding="utf-8") as f:
        f.write(json.dumps({"to": k["subscription_info"]["endpoint"], "m": json.loads(k["data"])}) + "\\n")
S.webpush = _send_stand_in

class Challans(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass
    def do_GET(self):
        with open(${JSON.stringify(ASKED)}, "a") as f:
            f.write(self.path + "\\n")
        rows = [{"challan_no": "TEST-CH-%d" % i, "challan_status": "Pending", "fine_amount": 500} for i in range(2)]
        body = json.dumps({"challans": rows, "pending_count": 2, "_billing": {"cost": 1, "remaining_credits": 41}}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
service = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Challans)
service.daemon_threads = True
threading.Thread(target=service.serve_forever, daemon=True).start()
S.ECHALLAN_BASE = "http://127.0.0.1:%d" % service.server_address[1]
S.ECHALLAN_API_KEY = "stand-in"

# the driver's own bus: two reviews traced to him through his gate checks, with a passenger's name, booking and phone on them
c = S.db()
try:
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    own = [("rbservices", "svc-fu", {"id": "svc-fu", "routeIds": ["rt-fu"], "startTime": "20:00", "name": "Test City A - Test City D 20:00"})]
    for i, (ago, stars, words) in enumerate([(2, 2, "Test: braked very hard, call me on ${THEIR_PHONE}"), (6, 5, "Test: kind to my mother")]):
        dep = ist_day_at(ago, (20, 0))
        own.append(("gatechecks", "gc-fu-%d" % i, {"id": "gc-fu-%d" % i, "serviceId": "svc-fu", "busId": "b-fu", "regNo": ${JSON.stringify(REG)},
            "driverId": ${JSON.stringify(RR.R.crew.coached)}, "startedAt": dep - HOUR, "releasedAt": dep - HOUR + 600000, "status": "released", "items": []}))
        own.append(("rbreviews", "rv-fu-%d" % i, {"id": "rv-fu-%d" % i, "reviewId": "fu-%d" % i, "pnr": "PNRFU%d" % i, "routeId": "rt-fu",
            "boardAt": ist(dep + 2 * HOUR), "doj": ist(dep)[:10], "stars": stars, "comment": words, "tags": [], "source": "Test City A",
            "dest": "Test City D", "seats": ["L4"], "passengerName": ${JSON.stringify(PASSENGER)}, "name": ${JSON.stringify(PASSENGER)}, "capturedAt": now - DAY}))
    note = S._store_rows(c, "coachai")["coach-r-1"]
    own.append(("coachai", "coach-r-1", dict(note, week=${JSON.stringify(day(-7))})))
    for st, rid, d in own:
        rev = S._upsert_record(c, st, rid, d, now, rev)
    c.commit()
finally:
    c.close()
`;

const K = kit({ prefix: 'NEXTFU', tag: 'fu', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-m1', 'u-d1'],
  fixture: RR.FIXTURE + MINE, after: RR.AFTER + AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTFU_PORT;
const PHONE = { width: 360, height: 740 };

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser = null;

async function api(where, body, token) {
  const r = await fetch(ORIGIN + where, { method: body ? 'POST' : 'GET', body: body ? json(body) : undefined,
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}) });
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch (e) { /* not JSON */ }
  return { status: r.status, json: j, text };
}
const tokens = {};
const token = async (uid) => tokens[uid] || (tokens[uid] = (await api('/auth/login', { userId: uid, pin: K.pinOf(uid) })).json.token);
/* a save as that person's phone would push it: answers the refusals */
async function push(uid, store, id, over) {
  const cur = K.srvRec(store, id) || {}, at = Math.max(Date.now(), (cur.updatedAt || 0) + 1);
  const r = await api('/push', { deviceId: 'fu-' + uid, records: [{ store, id, updatedAt: at, data: Object.assign({}, cur, over, { id, updatedAt: at }) }] }, await token(uid));
  must(r.status === 200 || (r.status === 403 && r.json && r.json.refused), 'push ' + store + ' answered ' + r.status + ' ' + r.text);
  return r.json.refused || [];
}
async function write(uid, store, id, over) {
  const no = await push(uid, store, id, over);
  must(!no.length, 'the server did not take ' + uid + '\'s ' + store + ': ' + json(no));
}

/* the browser's push service, standing in (as in test_next_alerts.js) */
const STANDIN = (a) => {
  try {
    localStorage.setItem('v2SyncUrl', a.u);
    if (!localStorage.getItem('nextLang')) localStorage.setItem('nextLang', a.l);
  } catch (e) { return; }
  const perm = () => localStorage.getItem('tPerm') || 'default';
  window.Notification = { get permission() { return perm(); }, requestPermission: () => { localStorage.setItem('tPerm', 'granted'); return Promise.resolve('granted'); } };
  const sub = () => {
    const end = localStorage.getItem('tSub');
    return end && { endpoint: end, toJSON: () => ({ endpoint: end, keys: { p256dh: 'test-p256dh', auth: 'test-auth' } }),
      unsubscribe: () => { localStorage.removeItem('tSub'); return Promise.resolve(true); } };
  };
  PushManager.prototype.getSubscription = () => Promise.resolve(sub() || null);
  PushManager.prototype.subscribe = () => { localStorage.setItem('tSub', 'https://fcm.googleapis.com/fcm/send/test-' + Math.random().toString(36).slice(2)); return Promise.resolve(sub()); };
};

const phones = [];
async function phone(uid) {
  const ctx = await browser.newContext({ viewport: PHONE });
  await ctx.addInitScript(STANDIN, { u: ORIGIN, l: 'en' });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(uid + ': ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(uid + ': ' + m.text()); });
  phones.push({ ctx, p, uid, errors });
  await p.goto(ORIGIN + '/next/');
  await p.waitForSelector('.si [data-act="start"], .si [data-act="face"], .si [data-act="all"], .si-pad');
  if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  if (!(await p.$('.si-pad'))) {
    await p.waitForSelector(face + ', .si [data-act="all"]');
    if (!(await p.$(face))) await p.click('.si [data-act="all"]');
    await p.click(face);
  }
  await p.waitForSelector('.si-pad');
  for (const d of K.pinOf(uid)) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling; } catch (e) { return false; } }, null, { timeout: 90000 });
  return p;
}
async function waitFor(p, fn, arg, why, ms) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 12000 }); } catch (e) {
    throw new Error(why + ' -- the page reads: ' + json(await p.evaluate(() => document.body.innerText.slice(0, 600))));
  }
}
const textOf = (p, sel) => p.evaluate((s) => Array.from(document.querySelectorAll(s)).map((e) => e.innerText).join('\n'), sel);
const reads = (p, sel, word, why) => waitFor(p, (a) => Array.from(document.querySelectorAll(a[0])).some((e) => e.innerText.indexOf(a[1]) >= 0), [sel, word], why || 'never read "' + word + '"');
const has = async (p, sel) => !!(await p.$(sel));
const SHEET = (n) => '.k-sheet[data-sheet="' + n + '"]';
const shut = (p) => p.evaluate(async () => { for (let i = 0; i < 6 && Kit.sheet.depth(); i++) { Kit.sheet.top().close(); await new Promise((r) => setTimeout(r, 350)); } });
const tab = async (p, id) => { await shut(p); await p.click('.k-tab[data-args="' + id + '"]'); await sleep(350); };
const pull = (p) => p.evaluate(() => { Sync.kick(); return true; });
async function shot(p, name) {
  if (!process.env.NEXTFU_SHOTS) return;
  fs.mkdirSync(process.env.NEXTFU_SHOTS, { recursive: true });
  await sleep(400);
  await p.screenshot({ path: path.join(process.env.NEXTFU_SHOTS, name + '.png') });
}

/* ================================================================= the walk */

const STEPS = [];
const step = (name, fn) => STEPS.push({ name, fn });
const P = {};          // the phones, by who holds them

step('1 a supervisor sends a finished job back from the Inbox row', async () => {
  P.sup = await phone('u-sup');
  P.mech = await phone('u-m1');
  const p = P.sup, id = RR.R.cards.done;
  await tab(p, 'inbox');
  await p.click('[data-act="n4Item"][data-args="verifyJob:' + id + '"]');
  await p.click(SHEET('inboxItem') + ' [data-act="n4Link"][data-args="0"]');
  await p.click('[data-control="job-rework"]');
  await p.click('[data-control="job-rework-save"]');
  await p.waitForSelector('#fl-rw-err', { timeout: 5000 });      // drawn: a hidden line has its words too
  await reads(p, '#fl-rw-err', 'Write what is not right first.', 'sent back with nothing written');
  must(K.srvRec('jobcards', id).status === 'done', 'sent back with no reason');
  await p.type('#fl-rw', 'Test: brakes still grind');
  await shot(p, '1-send-back');
  await p.click('[data-control="job-rework-save"]');
  await K.srvWait('the job to be open again', () => K.srvRec('jobcards', id).status === 'open', 20000);
  const c = K.srvRec('jobcards', id);
  must(c.reworkCount === 1 && c.reworks.length === 1 && c.reworks[0].by === 'u-sup' && c.closedAt === null && c.completeAt === null, 'the card: ' + json(c.reworks));
});

step('2 the mechanic sees who and why, needs two new after photos, closes it, and it counts', async () => {
  const p = P.mech, id = RR.R.cards.done, sup = K.srvRec('users', 'u-sup').name;
  await pull(p);
  const row = '[data-act="flOpen"][data-args="' + id + '"], [data-act="flHeroOpen"][data-args="' + id + '"]';
  await waitFor(p, (s) => Array.from(document.querySelectorAll(s)).some((e) => (e.parentNode.innerText || '').indexOf('Sent back') >= 0), row, 'My work does not say "Sent back"', 25000);
  await reads(p, '#frame', 'Test: brakes still grind', 'My work does not say why');
  await reads(p, '#frame', sup, 'My work does not say who');
  await shot(p, '2-mechanic-my-work');
  await p.click('[data-act="flStart"][data-args="' + id + '"]');
  await K.srvWait('the start', () => K.srvRec('jobcards', id).startAt, 20000);

  /* the supervisor's card: who and why, and Close grey on the photos of the repair that was not right */
  const s = P.sup, close = SHEET('job') + ' [data-control="job-close"]';
  const greyed = () => s.evaluate((q) => document.querySelector(q).getAttribute('aria-disabled') === 'true', close);
  await shut(s);
  await pull(s);
  await s.evaluate((j) => { App.sheet('job', { id: j }); return true; }, id);
  await reads(s, SHEET('job') + ' .fl-callout-warn', 'Test: brakes still grind');
  await reads(s, SHEET('job') + ' .fl-callout-warn', sup);
  await s.waitForSelector(close);
  must(await greyed(), 'it can be closed on the old photos');
  await reads(s, SHEET('job') + ' .k-sheet-act', '2 more after', 'Close does not ask for two after photos');

  /* two pictures of the screen stand for two photos of the repair: not the same one twice */
  const picture = async (n) => {
    const file = path.join(TMP, 'after' + n + '.png');
    await p.screenshot({ path: file, clip: { x: 0, y: n * 300, width: 300, height: 300 } });
    return file;
  };
  await p.click('[data-act="flDone"][data-args="' + id + '"]');
  await (await p.camera(SHEET('done') + ' label.fl-add:has(input[data-photo="after"])')).take(await picture(0));
  await p.waitForSelector(SHEET('done') + ' .fl-thumbs img');
  await shot(p, '2-mechanic-finish');
  await p.click('[data-control="done-save"]');
  await K.srvWait('the first new photo', () => K.srvRec('jobcards', id).afterPhotos.length === 3 && K.srvRec('jobcards', id).completeAt, 25000);
  must(K.srvRec('jobcards', id).status !== 'done', 'the mechanic closed it');
  await pull(s);
  await reads(s, SHEET('job'), 'After (3)', 'the supervisor does not get the photo');
  must(await greyed(), 'one new photo was enough');
  await (await s.camera(SHEET('job') + ' label.fl-add:has(input[data-photo="afterPhotos"])')).take(await picture(1));
  await K.srvWait('the second new photo', () => K.srvRec('jobcards', id).afterPhotos.length === 4, 25000);
  await waitFor(s, (q) => document.querySelector(q).getAttribute('aria-disabled') !== 'true', close, 'two new photos and Close is still grey');
  await shot(s, '2-supervisor-card');
  await s.click(close);
  await reads(s, SHEET('jobHours'), 'hours are from before');
  await s.click('[data-control="job-hours-close"]');
  await K.srvWait('the job to be closed again', () => K.srvRec('jobcards', id).status === 'done', 20000);
  must(K.srvRec('jobcards', id).reworkCount === 1, 'the count moved');
  await reads(s, SHEET('job'), 'Sent back once');
  await shot(s, '2-closed-again');
  await shut(s);
  await pull(p);
  await shut(p);
  await p.evaluate(() => { App.sheet('myScore'); return true; });
  await waitFor(p, () => Array.from(document.querySelectorAll('.k-sheet[data-sheet="myScore"] .k-row')).some((r) => /^Sent back\s+1$/.test(r.innerText.trim())), null, 'it does not count against the mechanic');
  await shot(p, '2-counted');
});

const ROW = 'busPaper:b-fu/puc';
const item = (id) => '[data-act="n4Item"][data-args="' + id + '"]';
const inboxCount = (p) => p.evaluate(() => { const n = document.querySelector('.k-tab[data-args="inbox"] .k-tab-n'); return n ? Number(n.textContent) : 0; });
const listed = (p, id, yes, why) => waitFor(p, (a) => !!document.querySelector('[data-n4-list]') && !!document.querySelector(a[0]) === a[1], [item(id), yes], why, 25000);
async function putAway(p) {
  await p.click(item(ROW));
  await p.click('[data-control="inbox-away"] [data-act="awPut"], [data-act="awPut"]');
  await listed(p, ROW, false, 'the row stays after it was put away');
}

step('3 a row the owner puts away is gone for the owner and the supervisor, and either can see it', async () => {
  P.owner = await phone('u-owner');
  const o = P.owner, s = P.sup;
  await tab(o, 'inbox');
  await tab(s, 'inbox');
  await listed(s, ROW, true, 'the supervisor has no row for the paper');
  const before = await inboxCount(s);
  await putAway(o);
  await reads(o, '[data-control="inbox-away-list"]', 'Put away (1)');
  await pull(s);
  await listed(s, ROW, false, 'the supervisor still has the row');
  must((await inboxCount(s)) === before - 1, 'the number on the tab: ' + before + ' then ' + (await inboxCount(s)));
  await s.click('[data-act="awList"]');
  await reads(s, SHEET('inboxAway'), 'Put away by ' + K.srvRec('users', 'u-owner').name);
  await shot(s, '3-put-away');
  await shut(s);
});

step('4 it comes back when its day is there', async () => {
  const s = P.sup;
  /* the app's own clock, which follows the server's: a phone's clock put forward is corrected at the next pull */
  const later = (ms) => s.evaluate((d) => { window.__now = window.__now || Sync.now; Sync.now = () => window.__now() + d; Session.redraw(); return true; }, ms);
  await later(6 * 86400000);
  await sleep(1200);
  must(!(await has(s, item(ROW))), 'back after six days');
  await later(7 * 86400000 + 3600000);
  await listed(s, ROW, true, 'not back after seven days');
  await s.evaluate(() => { Sync.now = window.__now; Session.redraw(); return true; });
  await listed(s, ROW, false, 'gone again once the clock is right');
});

step('5 it comes back when it gets worse', async () => {
  const s = P.sup, o = P.owner;
  await write('u-owner', 'buses', 'b-fu', { docs: [{ type: 'puc', expiry: day(-1) }] });
  await pull(s);
  await pull(o);
  await listed(s, ROW, true, 'the paper ran out and the supervisor has no row');
  await listed(o, ROW, true, 'the paper ran out and the owner has no row');
});

step('6 a gate check that waits and an unsafe bus cannot be put away, by a button or without one', async () => {
  const o = P.owner, at = Date.now() - 60000, photo = ['ac', 'blankets', 'cabin'];
  const items = ['ac', 'blankets', 'cabin', 'charging', 'water', 'tyres', 'fuel', 'papers', 'safety', 'uniform'].reduce((all, k) => {
    all[k] = k === 'ac' ? { ok: false, note: 'Not cold', photo: '' } : { ok: true, note: '', photo: photo.indexOf(k) >= 0 ? '/uploads/gate.jpg' : '' }; return all; }, {});
  await write('u-sup', 'gatechecks', 'gc-fu-now', { busId: 'b-fu', driverId: RR.R.crew.coached, startedAt: at, date: day(0),
    selfie: '/uploads/selfie.jpg', faceVerified: false, lat: null, lng: null, onDutyBoard: true, status: 'open', items });
  await write('u-sup', 'gatechecks', 'gc-fu-now', { status: 'awaiting' });
  await write('u-owner', 'driverreports', 'dr-fu-1', { busId: RR.R.buses.b2, category: 'Brakes', problem: 'Test: brakes weak', status: 'open', at, unsafe: true });
  await pull(o);
  for (const id of ['gateDecide:gc-fu-now', 'unsafe:dr-fu-1']) {
    await listed(o, id, true, 'no row ' + id);
    await o.click(item(id));
    await o.waitForSelector(SHEET('inboxItem'));
    await sleep(500);
    must(!(await has(o, '[data-act="awPut"]')), id + ' has a button to put it away');
    await shut(o);
    const key = ('away:' + id).replace(/[^A-Za-z0-9_.:\-]/g, '_');
    const no = await push('u-owner', 'meta', key, { key, row: id, state: 'away', tap: 'forged-' + id.length, was: [] });
    must(no.length === 1 && no[0].reason === 'a gate check or a driver\'s report cannot be put away', 'the server answered ' + json(no));
  }
});

step('7 a driver sees their own papers, reviews and notes, and nobody else\'s name or number', async () => {
  P.driver = await phone('u-d1');
  const p = P.driver;
  await reads(p, '#frame', 'Your papers');
  await reads(p, '#frame', '1 day left');
  await shot(p, '7-me');
  await p.evaluate(() => { document.querySelector('[data-args="myReviews"]').scrollIntoView({ block: 'center' }); return true; });
  await p.click('[data-act="miOpen"][data-args="myReviews"]');
  await reads(p, SHEET('myReviews'), 'Test: braked very hard');
  await reads(p, SHEET('myReviews'), 'Test: kind to my mother');
  await shot(p, '7-reviews');
  const seen = await textOf(p, SHEET('myReviews'));
  must(seen.indexOf(RR.R.rvNames.driver) < 0 && seen.indexOf('rash overtaking') < 0, 'another driver\'s review is shown: ' + seen);
  /* what was sent, not only what is drawn */
  const sent = await api('/my/reviews', null, await token('u-d1'));
  must(sent.status === 200 && sent.json.reviews.length === 2, 'the server answers ' + sent.status + ' ' + sent.text.slice(0, 300));
  [PASSENGER, THEIR_PHONE, 'PNRFU', '"seats"'].forEach((w) => must(sent.text.indexOf(w) < 0 && seen.indexOf(w) < 0, 'sent or shown: ' + w));
  must(!/\d{10}/.test(seen), 'a phone number on the page: ' + seen);
  await shut(p);
  await p.click('[data-act="miOpen"][data-args="myNotes"]');
  await reads(p, SHEET('myNotes'), 'Test: brake less hard in town');
  await shot(p, '7-notes');
  await shut(p);
});

const asked = () => (fs.existsSync(ASKED) ? fs.readFileSync(ASKED, 'utf8').trim().split('\n').filter(Boolean) : []);
async function openBus(p) {
  await tab(p, 'fleet');
  await p.evaluate(() => { NextFleet.show({ seg: 'buses' }); Session.redraw(); return true; });
  await p.waitForSelector('[data-act="n4Bus"][data-args="b-fu"]');
  await p.click('[data-act="n4Bus"][data-args="b-fu"]');
  await reads(p, SHEET('bus'), 'Challans');
}

step('8 the owner checks one bus\'s challans; the supervisor reads them, has no button, and is refused', async () => {
  const o = P.owner, s = P.sup;
  await openBus(o);
  await reads(o, SHEET('bus'), 'Never checked');
  await o.click('[data-control="bus-challan-check"]');
  await reads(o, '.k-dialog', 'This costs 1 paid credit');
  await shot(o, '8-ask');
  must(asked().length === 0, 'asked before the person said yes');
  await o.click('.k-dialog [data-v="1"]');
  await reads(o, SHEET('bus'), '2 pending', 'the answer never showed');
  await shot(o, '8-checked');
  must(asked().length === 1 && asked()[0].indexOf(PLATE) >= 0, 'the service was asked ' + json(asked()));
  await openBus(s);
  await pull(s);
  await reads(s, SHEET('bus'), '2 pending', 'the supervisor does not see the result');
  must(!(await has(s, '[data-control="bus-challan-check"]')), 'the supervisor has the button');
  await shot(s, '8-supervisor');
  const no = await api('/challans?rc_no=' + PLATE, null, await token('u-sup'));
  must(no.status === 403 && no.json.error === 'only the owner can check challans', 'the supervisor got ' + no.status + ' ' + no.text);
  must(asked().length === 1, 'the refusal cost a credit');
  await shut(s);
  /* and from Money, where the result carries the long number and the bus the short one */
  await shut(o);
  await o.evaluate(() => { App.sheet('n4Challans'); return true; });
  await reads(o, SHEET('n4Challans') + ' [data-act="n4Bus"][data-args="b-fu"]', REG, 'Money\'s row does not open the bus');
  await shut(o);
});

const sentAlerts = () => (fs.existsSync(SENT) ? fs.readFileSync(SENT, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []);
const alertsRows = () => K.sql('SELECT uid,lang FROM alertsubs ORDER BY uid', []);
async function profile(p) {
  await tab(p, 'inbox');
  await p.click('[data-act="profile"]');
  await p.waitForSelector('[data-control="profile-alerts"]');
}

step('9 the owner switches alerts on; a bus at the gate and an unsafe bus are sent, and a tap opens them', async () => {
  const o = P.owner, d = P.driver;
  must(!sentAlerts().length, 'sent before anybody switched alerts on: ' + json(sentAlerts()));
  await profile(o);
  await o.click('[data-control="profile-alerts"] [data-act="alOn"]');
  await reads(o, '[data-control="profile-alerts"]', 'On, also when the app is closed');
  await shot(o, '9-on');
  await K.srvWait('the server to hold the phone', () => alertsRows().length === 1, 20000);
  await shut(o);

  /* sent to the office again after a hold: a new event */
  await write('u-owner', 'gatechecks', 'gc-fu-now', { status: 'held', decision: { reason: 'Test: fix the AC' } });
  await K.srvWait('no alert to the owner of their own hold', () => true, 1000);
  must(!sentAlerts().length, 'the owner was told of their own hold');
  await write('u-sup', 'gatechecks', 'gc-fu-now', { status: 'open', items: Object.assign({}, K.srvRec('gatechecks', 'gc-fu-now').items, { ac: { ok: false, note: 'Still not cold', photo: '' } }) });
  await write('u-sup', 'gatechecks', 'gc-fu-now', { status: 'awaiting' });
  await K.srvWait('the alert of the check', () => sentAlerts().length === 1, 20000);
  let got = sentAlerts()[0].m;
  must(got.title === REG + ' is waiting at the gate' && got.body === '1 thing failed. Let it go or hold it.' && got.event === 'waiting', 'sent ' + json(got));

  /* the driver's own report, from the form, with the tick */
  await d.click('[data-control="me-report"]');
  await d.click(SHEET('reportProblem') + ' [data-act="meArea"], ' + SHEET('reportProblem') + ' .k-chip');
  await d.type('#me-what', 'Test: steering loose');
  await d.click('[data-act="meUnsafe"]');
  await d.waitForSelector('[data-act="meUnsafe"][aria-pressed="true"]');
  await shot(d, '9-report');
  await d.click('[data-control="report-send"]');
  await K.srvWait('the alert of the report', () => sentAlerts().length === 2, 25000);
  got = sentAlerts()[1].m;
  must(got.title === REG + ' is not safe to drive' && got.body === 'Reported by the crew.' && got.event === 'unsafe', 'sent ' + json(got));
  must(!/steering|Coached/.test(json(got)), 'the alert carries words or a name: ' + json(got));

  await o.evaluate((m) => { navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'gs-alert', event: m.event, id: m.id } })); return true; }, got);
  await reads(o, SHEET('inboxItem'), 'steering loose', 'the tap did not open the report');
  await reads(o, SHEET('inboxItem'), 'Not safe to drive');
  await shot(o, '9-tapped');
  await shut(o);
});

step('10 switched off, the server has no phone and sends nothing', async () => {
  const o = P.owner;
  await profile(o);
  await o.click('[data-control="profile-alerts"] [data-act="alOff"]');
  await reads(o, '[data-control="profile-alerts"]', 'Turn on');
  await K.srvWait('the phone to be forgotten', () => alertsRows().length === 0, 20000);
  const before = sentAlerts().length;
  await write('u-owner', 'driverreports', 'dr-fu-2', { busId: RR.R.buses.b3, category: 'Brakes', problem: 'Test: again', status: 'open', at: Date.now(), unsafe: true });
  await sleep(2000);
  must(sentAlerts().length === before, 'sent after it was switched off');
});

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const s of STEPS) {
      try {
        await s.fn();
        const bad = phones.reduce((all, t) => all.concat(t.errors.splice(0)), []);
        must(!bad.length, 'errors in the console: ' + bad.join(' | '));
        console.log('  ok  ' + s.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + s.name + '\n        ' + String((e && e.message) || e).split('\n').join('\n        '));
        break;              // a walk: each step stands on the one before
      }
    }
  } finally {
    for (const t of phones) await t.ctx.close().catch(() => {});
    await browser.close().catch(() => {});
    await K.stopServer().catch(() => {});
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
  process.exit(fails ? 1 : 0);
}
main().catch(async (e) => { console.log(' FAIL harness\n        ' + ((e && e.stack) || e)); await K.stopServer().catch(() => {}); process.exit(1); });
