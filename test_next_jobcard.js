/* Saathi Next: the job card (next/screens/jobcard.js), in a real Chrome against the real server.
 *
 * The client sweep of 17 Dec found the job card letting people down in ways only a browser shows:
 *   F7  On the desk (the supervisor at 1366x768), New job card > "Who is on it?" > Done left Save grey, saying "Choose
 *       the bus and write what is wrong" over a form that had both. The desk draws a sheet again, onto a new element,
 *       when the one above it closes (desk.js showTop), and the form's footer writer still held the first element.
 *   F1  "Who is on it?" opened a sheet of its own. From a New job card or a job card that was already the second sheet
 *       (from a bus, from the Inbox, from a mechanic's cards in the Yard) it was the third, and the kit holds two: the
 *       list took the card's place, and Done had no card to go back to.
 *   F4  "Make a job card" from a driver's unsafe report opened a blank form, and the card made never answered the
 *       report, so it stayed in the Inbox for the next person to make a second card; a bus's "New job card" made the
 *       person choose the bus they had just opened. Once that was fixed, the report's own sheet, which the person comes
 *       back to after Save, still offered "Make a job card" (found while F4 was fixed, 18 Dec).
 *   C1  A reason cut to its length with slice() could end in half an emoji, a record Postgres's jsonb cannot read
 *       (server sweep of 17 Dec: one such card stopped every mechanic's sync).
 *
 * Each path is pressed as a person presses it, at the sizes the sweep used: the phone at 360x640 and the office PC at
 * 1366x768. What a save must leave behind is read back from the phone's copy and from the server's database.
 *
 * Run: node test_next_jobcard.js
 * Env: NEXTJOB_PORT  the server's port (8975 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                    8800-8919). The fixture's old-style photo addresses carry it, so it is fixed before the server starts.
 *      CHROME_BIN    the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTJOB_ONLY  a pattern: only the checks whose name it matches run
 * The records are v2_real_records.js's (everything invented), plus buses of this suite's own (one per check, so no
 * check meets another's card). The server is sync_server.py from this tree on a throwaway database
 * (v2_browser_kit.js); every login gets a random PIN there, read when it is typed and never printed.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTJOB_PORT = process.env.NEXTJOB_PORT || '8975';
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

/* This suite's own buses, invented like the rest ("XX00": no state has that code). */
const BUS = {
  deskNew: 'b-u2-1', phoneNew: 'b-u2-2', fleetCrew: 'b-u2-3', inboxCrew: 'b-u2-4', busCrew: 'b-u2-5', yardCrew: 'b-u2-6',
  deskCrew: 'b-u2-7', report: 'b-u2-8', fleetNew: 'b-u2-9', deskBusNew: 'b-u2-10', deleted: 'b-u2-11', noBill: 'b-u2-12',
  moved: 'b-u2-13', moveTo: 'b-u2-14', answerPhone: 'b-u2-15', answerDesk: 'b-u2-16', rework: 'b-u2-17'
};
const REG = {
  deskNew: 'XX00 RR 0201', phoneNew: 'XX00 RR 0202', fleetCrew: 'XX00 RR 0203', inboxCrew: 'XX00 RR 0204', busCrew: 'XX00 RR 0205',
  yardCrew: 'XX00 RR 0206', deskCrew: 'XX00 RR 0207', report: 'XX00 RR 0208', fleetNew: 'XX00 RR 0209', deskBusNew: 'XX00 RR 0210',
  deleted: 'XX00 RR 0211', noBill: 'XX00 RR 0212', moved: 'XX00 RR 0213', moveTo: 'XX00 RR 0214', answerPhone: 'XX00 RR 0215',
  answerDesk: 'XX00 RR 0216', rework: 'XX00 RR 0217'
};
/* the bus whose odometer is marked not working: the New job card's tick is the bus's own mark */
const ODO_BROKEN = [BUS.report];
/* this suite's own cards and reports, each on its own check's bus */
const CARD = { busCrew: 'j-u2-bus', yardCrew: 'j-u2-yard', deskCrew: 'j-u2-desk', deleted: 'j-u2-del', noBill: 'j-u2-nobill', moved: 'j-u2-move', rework: 'j-u2-rework' };
const REPORT = { inboxCrew: 'dr-u2-crew', report: 'dr-u2-f4', deleted: 'dr-u2-del', answerPhone: 'dr-u4-phone', answerDesk: 'dr-u4-desk' };
const SAID = { report: 'Test report: brake judder at speed', deleted: 'Test report: door will not shut',
  answerPhone: 'Test report: horn does not sound', answerDesk: 'Test report: wiper stops mid-sweep' };
const FIXTURE = '\n# ---- test_next_jobcard.js: a bus for each check, and the cards and reports some of them start from ----\n' +
  'for bid, reg in ' + JSON.stringify(Object.keys(BUS).map((k) => [BUS[k], REG[k]])) + ':\n' +
  '    u2bus = {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 100000}\n' +
  '    if bid in ' + JSON.stringify(ODO_BROKEN) + ':\n' +
  '        u2bus.update({"odoBroken": True, "odoBrokenAt": now - DAY})\n' +
  '    rec("buses", bid, u2bus)\n' +
  'card("' + CARD.busCrew + '", "' + BUS.busCrew + '", "Test fault: crew from the bus sheet", "open", 0.2)\n' +
  'card("' + CARD.yardCrew + '", "' + BUS.yardCrew + '", "Test fault: crew from the yard", "in-progress", 0.3, assignedTo="u-m1",\n' +
  '     assignees=[{"userId": "u-m1", "task": "Electrical"}, {"userId": "u-m2", "task": "Brakes"}])\n' +
  'card("' + CARD.deskCrew + '", "' + BUS.deskCrew + '", "Test fault: crew on the desk", "open", 0.2)\n' +
  'rec("driverreports", "' + REPORT.inboxCrew + '", {"driverId": "' + RR.R.crew.lic + '", "busId": "' + BUS.inboxCrew + '", "category": "Tyres",\n' +
  '    "problem": "Test report: tyre wearing unevenly", "photo": "", "at": now - 2 * HOUR, "status": "open", "jobId": None, "resolvedAt": None})\n' +
  /* F4: a report waiting for a card; and a card made from a report, with the report as v2 and Next leave it, answered */
  'rec("driverreports", "' + REPORT.report + '", {"driverId": "' + RR.R.crew.lic + '", "busId": "' + BUS.report + '", "category": "Brakes",\n' +
  '    "problem": "' + SAID.report + '", "photo": "", "at": now - 3 * HOUR, "status": "open", "jobId": None, "resolvedAt": None})\n' +
  'card("' + CARD.deleted + '", "' + BUS.deleted + '", "' + SAID.deleted + '", "open", 0.2, reportIds=["' + REPORT.deleted + '"])\n' +
  'rec("driverreports", "' + REPORT.deleted + '", {"driverId": "' + RR.R.crew.lic + '", "busId": "' + BUS.deleted + '", "category": "Body",\n' +
  '    "problem": "' + SAID.deleted + '", "photo": "", "at": now - 5 * HOUR, "status": "addressed", "jobId": "' + CARD.deleted + '",\n' +
  '    "resolvedAt": now - 4 * HOUR})\n' +
  /* the report's own sheet after the card is made: one report for the phone, one for the desk */
  'for rid, bid, said in ' + JSON.stringify([[REPORT.answerPhone, BUS.answerPhone, SAID.answerPhone], [REPORT.answerDesk, BUS.answerDesk, SAID.answerDesk]]) + ':\n' +
  '    rec("driverreports", rid, {"driverId": "' + RR.R.crew.lic + '", "busId": bid, "category": "Electrical", "problem": said, "photo": "",\n' +
  '        "at": now - 4 * HOUR, "status": "open", "jobId": None, "resolvedAt": None})\n' +
  /* C1: a card away for repair with no bill yet (closed with a reason); the signed-off card is AFTER's */
  'card("' + CARD.noBill + '", "' + BUS.noBill + '", "Test fault: gearbox, at the dealer", "in-progress", 1.0, outside=True, outsideCity="Test City C")\n' +
  /* a closed repair that was not right: two photos of each kind and three hours, closed by the mechanic's login */
  'card("' + CARD.rework + '", "' + BUS.rework + '", "Test fault: clutch slips", "done", 2, assignedTo="u-m1", assignees=[{"userId": "u-m1", "task": "Engine"}],\n' +
  '     beforePhotos=[PHOTO("' + RR.R.photos[0] + '"), PHOTO("' + RR.R.photos[1] + '")], afterPhotos=[PHOTO("' + RR.R.photos[2] + '"), PHOTO("' + RR.R.photos[3] + '")],\n' +
  '     labourHours=3, closedAt=now - DAY, closedBy="u-m1", completeAt=now - DAY, startAt=now - DAY - HOUR)\n' +
  /* more mechanics than the phone's sheet shows at once, as a garage has: the list of "Who is on it?" scrolls */
  'for i in range(6):\n' +
  '    make_user("mech%d" % i, "Test Mechanic %s" % "ABCDEF"[i], "mechanic")\n';

/* C1's signed-off card (moved with a reason). A push cannot make a card signed off ("a job must be closed before it can
   be signed off"), so it is written into the database the way AFTER writes what only the server writes. */
const AFTER = '\n# ---- test_next_jobcard.js: a signed-off card ----\n' +
  'c = S.db()\n' +
  'try:\n' +
  '    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]\n' +
  '    u2at = now - 3 * DAY\n' +
  '    S._upsert_record(c, "jobcards", "' + CARD.moved + '", {"id": "' + CARD.moved + '", "busId": "' + BUS.moved + '", "problem": "Test fault: alternator",\n' +
  '        "priority": "medium", "status": "verified", "reportedBy": "u-sup", "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": "Electrical"}],\n' +
  '        "beforePhotos": [PHOTO("' + RR.R.photos[0] + '")], "afterPhotos": [PHOTO("' + RR.R.photos[2] + '")], "partsUsed": [], "partRequests": [],\n' +
  '        "labourHours": 2, "enterAt": u2at, "startAt": None, "completeAt": now - 2 * DAY, "outAt": None, "odometer": None, "externalVendor": "",\n' +
  '        "externalCost": 0, "outside": False, "createdAt": u2at, "closedAt": now - 2 * DAY, "closedBy": "u-m1", "verifiedBy": "u-owner",\n' +
  '        "verifiedAt": now - DAY, "updatedAt": now - DAY}, now - DAY, rev)\n' +
  '    c.commit()\n' +
  'finally:\n' +
  '    c.close()\n';
const K = kit({ prefix: 'NEXTJOB', tag: 'job', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: RR.FIXTURE + FIXTURE, after: RR.AFTER + AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTJOB_PORT;
const PHONE = { width: 360, height: 640 }, DESK = { width: 1366, height: 768 };
const MECH = { m1: 'u-m1', m2: 'u-m2', m3: 'u-m3' };       // the demo mechanics Mukesh, Imran, Vijay (sync_server.py seed_users)

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, who, vp, fn) { CHECKS.push({ name, who, vp, fn }); }

/* ---------- a signed-in tab ---------- */
async function fresh(uid, vp) {
  const ctx = await browser.newContext({ viewport: vp });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise (test_next_browser.js does the same) */
  await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ } }, ORIGIN);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(ORIGIN + '/next/');
  await p.waitForSelector('.si [data-act="start"], .si [data-act="face"]');
  if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  await p.waitForSelector(face + ', .si [data-act="all"]');
  if (!(await p.$(face))) await p.click('.si [data-act="all"]');
  await p.click(face);
  await p.waitForSelector('.si-pad');
  for (const d of K.pinOf(uid)) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling; } catch (e) { return false; } }, null, { timeout: 90000 });
  return { ctx, p, errors };
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 5000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }

/* the sheets on the page, innermost last */
function sheets(p) {
  return p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet')).map((e) => e.getAttribute('data-sheet')));
}
async function waitTop(p, name, ms) {
  await waitFor(p, (n) => { const s = document.querySelectorAll('.k-sheet'); return s.length > 0 && s[s.length - 1].getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for the sheet "' + name + '" on top; the sheets are ' + json(await sheets(p).catch(() => 'unreadable')));
}
/* the innermost sheet, whatever it calls itself */
async function topSel(p) {
  await p.evaluate(() => { const s = document.querySelectorAll('.k-sheet');
    s.forEach((x, i) => { if (i === s.length - 1) x.setAttribute('data-test-top', '1'); else x.removeAttribute('data-test-top'); }); return s.length; });
  return '.k-sheet[data-test-top="1"]';
}
/* on the desk a sheet is the detail pane's top entry */
async function waitPane(p, name, ms) {
  await waitFor(p, (n) => { const d = document.querySelector('.dk-detail .dk-d'); return !!d && d.getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for "' + name + '" in the desk\'s detail pane; it holds ' + json(await p.evaluate(() => { const d = document.querySelector('.dk-detail .dk-d'); return d ? d.getAttribute('data-sheet') : null; })));
}

/* What a person reads on the New job card: the bus row, the mechanic row, the fault, and whether Save is ready. */
function form(p, scope) {
  return p.evaluate((s) => {
    const x = document.querySelector(s);
    if (!x) return null;
    const save = x.querySelector('[data-act="njSave"]'), hint = x.querySelector('.k-sheet-act .k-hint');
    const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : null);
    return { bus: txt(x.querySelector('[data-control="newjob-bus"]')), crew: txt(x.querySelector('[data-control="newjob-crew"]')),
      problem: (x.querySelector('#fl-nj-problem') || {}).value, save: save ? save.getAttribute('aria-disabled') !== 'true' : null, hint: txt(hint) };
  }, scope);
}
/* the bus, chosen as a person chooses it: the row, the search, the bus */
async function pickBus(p, scope, busId, reg) {
  await p.click(scope + ' [data-act="njBus"]');
  await p.type(scope + ' #fl-ip-q', reg);
  await p.click(scope + ' [data-act="ipPick"][data-args="' + busId + '"]');
  await waitFor(p, (a) => { const r = document.querySelector(a.s + ' [data-control="newjob-bus"]'); return !!r && r.textContent.indexOf(a.reg) >= 0; }, { s: scope, reg }, 4000,
    'after choosing ' + reg + ' the bus row does not say so');
}
/* the card the server holds for a fault typed in this run */
const srvCard = (problem) => K.srvRows('jobcards').filter((c) => c && c.problem === problem && !c._deleted)[0] || null;
const crewIds = (c) => (c && Array.isArray(c.assignees) ? c.assignees.map((a) => a && a.userId) : null);

/* ================================================================= F7: the desk draws a form again */

/* Since F1 the list is drawn inside the form and nothing draws the form again here; this holds the desk's New job card
   through "Who is on it?" to the mechanic on the server. */
check('F7, desk 1366x768: New job card from a bus, "Who is on it?", Done: Save is ready and saves the mechanic', 'u-sup', DESK, async (t) => {
  const p = t.p, problem = 'Test fault: desk crew check';
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the supervisor at 1366x768 is not on the desk');
  await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  await p.click('.dk-list [data-act="n4Bus"][data-args="' + BUS.deskNew + '"]');
  await waitPane(p, 'bus');
  await p.click('.dk-detail [data-act="n4NewJob"]');
  await waitPane(p, 'newJob');
  const pane = '.dk-detail .dk-d[data-sheet="newJob"]';
  await pickBus(p, pane, BUS.deskNew, REG.deskNew);
  await p.type(pane + ' #fl-nj-problem', problem);
  await waitFor(p, (s) => { const b = document.querySelector(s + ' [data-act="njSave"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, pane, 3000,
    'Save is not ready with the bus chosen and the fault written, before "Who is on it?" was touched');
  await p.click(pane + ' [data-act="njCrew"]');
  await p.click('.dk-detail [data-act="mpToggle"][data-args="' + MECH.m1 + '"]');
  await p.click('.dk-detail [data-act="mpDone"]');
  await waitFor(p, (s) => !!document.querySelector(s + ' [data-act="njSave"]') && !document.querySelector('.dk-detail [data-act="mpDone"]'), pane, 5000,
    'Done did not bring the New job card back');
  const f = await form(p, pane);
  must(f.bus && f.bus.indexOf(REG.deskNew) >= 0 && f.problem === problem && /Mukesh/.test(f.crew || ''), 'the form after Done: ' + json(f));
  must(f.save === true, 'Save stayed grey after Done, over a form with the bus and the fault: ' + json(f));
  await p.click(pane + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.dk-detail .dk-d[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const c = await K.srvWait('the card with its mechanic, on the server', () => { const x = srvCard(problem); return x && json(crewIds(x)) === json([MECH.m1]) ? x : null; }, 30000);
  must(c.busId === BUS.deskNew && c.assignedTo === MECH.m1, 'the card on the server: ' + json({ busId: c.busId, assignedTo: c.assignedTo }));
  noErrors(t);
});

check('F7, phone 360x640: New job card from the Yard, "Who is on it?", Done: Save is ready and saves the mechanic', 'u-sup', PHONE, async (t) => {
  const p = t.p, problem = 'Test fault: phone crew check';
  await p.click('#screen [data-act="flNew"]');
  await waitTop(p, 'newJob');
  const sheet = '.k-sheet[data-sheet="newJob"]';
  await pickBus(p, sheet, BUS.phoneNew, REG.phoneNew);
  await p.type(sheet + ' #fl-nj-problem', problem);
  await p.click(sheet + ' [data-act="njCrew"]');
  await p.click((await topSel(p)) + ' [data-act="mpToggle"][data-args="' + MECH.m1 + '"]');
  await p.click((await topSel(p)) + ' [data-act="mpDone"]');
  await waitTop(p, 'newJob');
  await waitFor(p, () => !document.querySelector('.k-sheet [data-act="mpDone"]'), null, 4000, 'the mechanic list is still showing after Done');
  const f = await form(p, sheet);
  must(f.bus && f.bus.indexOf(REG.phoneNew) >= 0 && f.problem === problem && /Mukesh/.test(f.crew || ''), 'the form after Done: ' + json(f));
  must(f.save === true, 'Save stayed grey after Done: ' + json(f));
  await p.click(sheet + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const c = await K.srvWait('the card with its mechanic, on the server', () => { const x = srvCard(problem); return x && json(crewIds(x)) === json([MECH.m1]) ? x : null; }, 30000);
  must(c.busId === BUS.phoneNew, 'the card is on ' + c.busId);
  noErrors(t);
});

/* Need a part writes its footer the same way and was given the same lookup. Nothing draws it again on the desk today
   (it opens nothing above itself), so this passed before too: it holds the form's footer through a part chosen and a
   note typed, on the desk, to the request on the server. */
check('F7, desk 1366x768: Ask the store for a part from a job card: Ask the store is ready, and the request reaches the card', 'u-sup', DESK, async (t) => {
  const p = t.p, note = 'Test: the 12 mm one';
  await p.click('.dk-side [data-act="dkGo"][data-args="yard"]');
  await p.click('.dk-list [data-act="flOpen"][data-args="' + RR.R.cards.open + '"]');
  await waitPane(p, 'job');
  await p.click('.dk-detail [data-act="jPart"]');
  await waitPane(p, 'needPart');
  const pane = '.dk-detail .dk-d[data-sheet="needPart"]';
  await p.click(pane + ' [data-act="npPart"]');
  await p.click(pane + ' [data-act="ipPick"][data-args="' + RR.R.parts.pad + '"]');
  await p.type(pane + ' #fl-np-note', note);
  await waitFor(p, (s) => { const b = document.querySelector(s + ' [data-act="npSend"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, pane, 3000,
    async () => 'Ask the store is grey with the part chosen: ' + await p.evaluate((s) => (document.querySelector(s + ' .k-sheet-act') || {}).textContent, pane));
  await p.click(pane + ' [data-act="npSend"]');
  await waitPane(p, 'job');
  await K.srvWait('the part request on the card, on the server', () => {
    const c = K.srvRec('jobcards', RR.R.cards.open);
    return c && (c.partRequests || []).some((r) => r && r.partId === RR.R.parts.pad && r.note === note && r.status === 'requested');
  }, 30000);
  noErrors(t);
});

/* ================================================================= F1: "Who is on it?" stays inside its card */

/* the cards of a bus of this suite's own (one check each), on the server and in the phone's own copy */
const srvCardOn = (busId) => K.srvRows('jobcards').filter((c) => c && c.busId === busId && !c._deleted)[0] || null;
const devCardOn = (p, busId) => p.evaluate((b) => Promise.resolve(DB.all('jobcards')).then((rows) => rows.filter((c) => c && c.busId === b && !c._deleted)[0] || null), busId);
const devRec = (p, store, id) => p.evaluate((a) => DB.get(a[0], a[1]), [store, id]);
const crewOf = (c) => (c && Array.isArray(c.assignees) ? c.assignees.map((a) => ({ userId: a && a.userId, task: (a && a.task) || '' })) : null);
const crewShort = (c) => c && { busId: c.busId, assignees: c.assignees, assignedTo: c.assignedTo };

/* a bus, found as a person finds it on the phone: the Fleet tab, its search, the row */
async function busFromFleet(p, busId, reg) {
  await p.click('.k-tab[data-args="fleet"]');
  await p.waitForSelector('#screen #n4-fq');
  await p.type('#screen #n4-fq', reg);
  await p.click('#screen [data-act="n4Bus"][data-args="' + busId + '"]');
  await waitTop(p, 'bus');
}
/* "Who is on it?" asked from the sheet `name`, with `under` beneath it: the list is drawn inside that sheet and the
   sheets stay as they were. A list that took the sheet's place is said as the person meets it. */
async function crewList(p, name, under) {
  await waitFor(p, () => !!document.querySelector('.k-sheet [data-act="mpToggle"]'), null, 4000,
    async () => '"Who is on it?" showed no list; the sheets are ' + json(await sheets(p)));
  const now = await sheets(p);
  const where = await p.evaluate(() => { const s = document.querySelector('.k-sheet [data-act="mpToggle"]').closest('.k-sheet'); return s ? s.getAttribute('data-sheet') : null; });
  must(where === name && json(now) === json(under.concat([name])),
    'the list took the place of ' + name + ': the sheets are ' + json(now) + ' with the list in "' + where + '", not ' + json(under.concat([name])));
}
/* the people the job card's ON IT block shows, by id */
function onIt(p, scope) {
  return p.evaluate((s) => {
    const t = document.querySelector(s + ' [data-act="jCrew"]'), b = t && t.closest('.fl-block');
    return b ? Array.from(b.querySelectorAll('.fl-who .k-av[data-id]')).map((e) => e.getAttribute('data-id')) : null;
  }, scope);
}
/* whether an element of the sheet `scope` is wholly inside the sheet's scrolling body, and where it is (px from the body's top) */
function inView(p, scope, sel) {
  return p.evaluate((a) => { const b = document.querySelector(a.s + ' .k-sheet-body'), e = document.querySelector(a.s + ' ' + a.sel);
    if (!b || !e) return false; const br = b.getBoundingClientRect(), r = e.getBoundingClientRect(); return r.top >= br.top - 1 && r.bottom <= br.bottom + 1; }, { s: scope, sel });
}
function where(p, scope, sels) {
  return p.evaluate((a) => { const b = document.querySelector(a.s + ' .k-sheet-body'); if (!b) return null; const br = b.getBoundingClientRect();
    const out = { scrollTop: b.scrollTop, height: b.clientHeight };
    a.sels.forEach((x) => { const e = document.querySelector(a.s + ' ' + x); out[x] = e ? Math.round(e.getBoundingClientRect().top - br.top) : null; });
    return out; }, { s: scope, sels });
}
const formBack = (p, scope, why) => waitFor(p, (s) => !!document.querySelector(s + ' [data-act="njSave"]') && !document.querySelector(s + ' [data-act="mpToggle"]'), scope, 4000, why);
const cardBack = (p, scope, why) => waitFor(p, (s) => !!document.querySelector(s + ' [data-act="jCrew"]') && !document.querySelector(s + ' [data-act="mpToggle"]'), scope, 8000, why);

check('F1, phone 360x640: Fleet > a bus > New job card > "Who is on it?": the list stays in the form, Back keeps the crew, Done saves it', 'u-sup', PHONE, async (t) => {
  const p = t.p, problem = 'Test fault: crew from the Fleet', sheet = '.k-sheet[data-sheet="newJob"]';
  await busFromFleet(p, BUS.fleetCrew, REG.fleetCrew);
  await p.click('.k-sheet[data-sheet="bus"] [data-act="n4NewJob"]');
  await waitTop(p, 'newJob');
  if (((await form(p, sheet)).bus || '').indexOf(REG.fleetCrew) < 0) await pickBus(p, sheet, BUS.fleetCrew, REG.fleetCrew);
  await p.type(sheet + ' #fl-nj-problem', problem);
  /* Back is "Cancel": the tick is dropped and the form is as it was */
  await p.click(sheet + ' [data-act="njCrew"]');
  await crewList(p, 'newJob', ['bus']);
  /* "Who opened what" still counts the place, as it did the sheet (App.opened, next/app.js usage counter) */
  must(await p.evaluate(() => Promise.resolve(DB.all('usage')).then((rows) => {
    const q = App._usage.queue();
    return rows.concat(Object.keys(q).map((k) => q[k])).some((r) => !!r && !!r.screens && r.screens['n:mechPicker'] > 0);
  })), '"Who is on it?" was not counted as opened');
  await p.click(sheet + ' [data-act="mpToggle"][data-args="' + MECH.m3 + '"]');
  await p.click(sheet + ' [data-act="mpBack"]');
  await formBack(p, sheet, 'Back did not bring the New job card back');
  let f = await form(p, sheet);
  must(!/Vijay/.test(f.crew || '') && f.problem === problem && f.bus.indexOf(REG.fleetCrew) >= 0, 'after Back: ' + json(f));
  /* Done takes the two ticked, in the order they were ticked */
  await p.click(sheet + ' [data-act="njCrew"]');
  await crewList(p, 'newJob', ['bus']);
  await p.click(sheet + ' [data-act="mpToggle"][data-args="' + MECH.m1 + '"]');
  await p.click(sheet + ' [data-act="mpToggle"][data-args="' + MECH.m2 + '"]');
  await p.click(sheet + ' [data-act="mpDone"]');
  await formBack(p, sheet, 'Done did not bring the New job card back');
  f = await form(p, sheet);
  must(json(await sheets(p)) === json(['bus', 'newJob']), 'after Done the sheets are ' + json(await sheets(p)));
  must(f.bus.indexOf(REG.fleetCrew) >= 0 && f.problem === problem && /Mukesh/.test(f.crew) && /Imran/.test(f.crew) && f.save === true, 'the form after Done: ' + json(f));
  await p.click(sheet + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const want = json([{ userId: MECH.m1, task: '' }, { userId: MECH.m2, task: '' }]);
  const d = await devCardOn(p, BUS.fleetCrew);
  must(d && json(crewOf(d)) === want && d.assignedTo === MECH.m1, 'the card on the phone: ' + json(crewShort(d)));
  const c = await K.srvWait('the card with both mechanics, on the server', () => { const x = srvCardOn(BUS.fleetCrew); return x && json(crewOf(x)) === want ? x : null; }, 30000);
  must(c.assignedTo === MECH.m1 && c.problem === problem, 'the card on the server: ' + json(crewShort(c)));
  noErrors(t);
});

check('F1, phone 360x640: Inbox > an unsafe report > Make a job card > "Who is on it?": the list stays in the form, Done saves it', 'u-sup', PHONE, async (t) => {
  const p = t.p, sheet = '.k-sheet[data-sheet="newJob"]';
  await p.click('.k-tab[data-args="inbox"]');
  await p.click('#screen [data-act="n4Item"][data-args="unsafe:' + REPORT.inboxCrew + '"]');
  await waitTop(p, 'inboxItem');
  await p.click('.k-sheet[data-sheet="inboxItem"] [data-act="n4MakeJob"]');
  await waitTop(p, 'newJob');
  if (((await form(p, sheet)).bus || '').indexOf(REG.inboxCrew) < 0) await pickBus(p, sheet, BUS.inboxCrew, REG.inboxCrew);
  if (!(await form(p, sheet)).problem) await p.type(sheet + ' #fl-nj-problem', 'Test fault: crew from the Inbox');
  await p.click(sheet + ' [data-act="njCrew"]');
  await crewList(p, 'newJob', ['inboxItem']);
  await p.click(sheet + ' [data-act="mpToggle"][data-args="' + MECH.m2 + '"]');
  await p.click(sheet + ' [data-act="mpDone"]');
  await formBack(p, sheet, 'Done did not bring the New job card back');
  const f = await form(p, sheet);
  must(json(await sheets(p)) === json(['inboxItem', 'newJob']), 'after Done the sheets are ' + json(await sheets(p)));
  must(/Imran/.test(f.crew) && f.save === true, 'the form after Done: ' + json(f));
  await p.click(sheet + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const want = json([{ userId: MECH.m2, task: '' }]);
  const d = await devCardOn(p, BUS.inboxCrew);
  must(d && json(crewOf(d)) === want && d.assignedTo === MECH.m2, 'the card on the phone: ' + json(crewShort(d)));
  await K.srvWait('the card with its mechanic, on the server', () => { const x = srvCardOn(BUS.inboxCrew); return x && json(crewOf(x)) === want && x.assignedTo === MECH.m2; }, 30000);
  noErrors(t);
});

check('F1, phone 360x640: a job card opened from a bus > "Change who is on it": the list stays in the card, Done saves the crew', 'u-owner', PHONE, async (t) => {
  const p = t.p, sheet = '.k-sheet[data-sheet="job"]';
  await busFromFleet(p, BUS.busCrew, REG.busCrew);
  await p.click('.k-sheet[data-sheet="bus"] [data-act="n4Job"][data-args="' + CARD.busCrew + '"]');
  await waitTop(p, 'job');
  await p.click(sheet + ' [data-act="jCrew"]');
  await crewList(p, 'job', ['bus']);
  await p.type(sheet + ' #fl-mp-q', 'Imr');
  await waitFor(p, (s) => Array.from(document.querySelectorAll(s + ' [data-act="mpToggle"]')).map((e) => e.getAttribute('data-args')).join() === 'u-m2', sheet, 3000,
    'the search for "Imr" does not list Imran alone');
  await p.click(sheet + ' [data-act="mpToggle"][data-args="' + MECH.m2 + '"]');
  await p.click(sheet + ' [data-act="mpDone"]');
  await cardBack(p, sheet, 'Done did not bring the job card back');
  must(json(await sheets(p)) === json(['bus', 'job']), 'after Done the sheets are ' + json(await sheets(p)));
  await waitFor(p, (s) => { const t2 = document.querySelector(s + ' [data-act="jCrew"]'), b = t2 && t2.closest('.fl-block');
    return !!b && Array.from(b.querySelectorAll('.fl-who .k-av[data-id]')).map((e) => e.getAttribute('data-id')).join() === 'u-m2'; }, sheet, 8000,
    async () => 'ON IT after Done shows ' + json(await onIt(p, sheet)));
  const want = json([{ userId: MECH.m2, task: '' }]);
  const d = await devRec(p, 'jobcards', CARD.busCrew);
  must(json(crewOf(d)) === want && d.assignedTo === MECH.m2, 'the card on the phone: ' + json(crewShort(d)));
  await K.srvWait('the crew on the server', () => { const x = K.srvRec('jobcards', CARD.busCrew); return x && json(crewOf(x)) === want && x.assignedTo === MECH.m2; }, 30000);
  /* the name looked for was not typing to lose: the card closes without asking "Discard this?" */
  await p.click(sheet + ' .k-close');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="job"]') || !!document.querySelector('.k-dialog'), null, 4000, 'the job card neither closed nor asked');
  must(!(await p.evaluate(() => !!document.querySelector('.k-dialog'))), 'closing the card after its crew was saved asked "Discard this?" for the name searched for');
  await waitTop(p, 'bus');
  noErrors(t);
});

check('F1, phone 360x640: Yard > a mechanic\'s open cards > a job card > "Change who is on it": the list stays in the card, Done keeps the others\' tasks', 'u-sup', PHONE, async (t) => {
  const p = t.p, sheet = '.k-sheet[data-sheet="job"]';
  await p.click('#screen [data-act="flMech"][data-args="' + MECH.m2 + '"]');
  await waitTop(p, 'yardMech');
  await p.click('.k-sheet[data-sheet="yardMech"] [data-act="flOpen"][data-args="' + CARD.yardCrew + '"]');
  await waitTop(p, 'job');
  /* ON IT is below the fold: the card is scrolled to it as the tap scrolls (next_cdp.js centres what it presses), and
     where it was is what Done must come back to */
  const at = await p.evaluate((s) => { document.querySelector(s + ' [data-act="jCrew"]').scrollIntoView({ block: 'center', inline: 'center' });
    return document.querySelector(s + ' .k-sheet-body').scrollTop; }, sheet);
  must(at > 0, 'the card shows ON IT without scrolling (' + at + '), so this check would say nothing about where the list opens');
  await p.click(sheet + ' [data-act="jCrew"]');
  await crewList(p, 'job', ['yardMech']);
  must(await inView(p, sheet, '[data-act="mpBack"]') && await inView(p, sheet, '#fl-mp-q'),
    'the list opened where the card was scrolled to: ' + json(await where(p, sheet, ['[data-act="mpBack"]', '#fl-mp-q'])));
  await p.click(sheet + ' [data-act="mpToggle"][data-args="' + MECH.m2 + '"]');     // Imran comes off; Mukesh stays on his task
  await p.click(sheet + ' [data-act="mpDone"]');
  await cardBack(p, sheet, 'Done did not bring the job card back');
  must(json(await sheets(p)) === json(['yardMech', 'job']), 'after Done the sheets are ' + json(await sheets(p)));
  await waitFor(p, (a) => { const b = document.querySelector(a.s + ' .k-sheet-body'); return !!b && Math.abs(b.scrollTop - a.at) <= 1; }, { s: sheet, at }, 3000,
    async () => 'after Done the card is not back where it was, ' + at + ' px down at its ON IT: ' + json(await where(p, sheet, ['[data-act="jCrew"]'])));
  await waitFor(p, (s) => { const t2 = document.querySelector(s + ' [data-act="jCrew"]'), b = t2 && t2.closest('.fl-block');
    return !!b && Array.from(b.querySelectorAll('.fl-who .k-av[data-id]')).map((e) => e.getAttribute('data-id')).join() === 'u-m1'; }, sheet, 8000,
    async () => 'ON IT after Done shows ' + json(await onIt(p, sheet)));
  const want = json([{ userId: MECH.m1, task: 'Electrical' }]);
  const d = await devRec(p, 'jobcards', CARD.yardCrew);
  must(json(crewOf(d)) === want && d.assignedTo === MECH.m1, 'the card on the phone: ' + json(crewShort(d)));
  await K.srvWait('the crew on the server', () => { const x = K.srvRec('jobcards', CARD.yardCrew); return x && json(crewOf(x)) === want && x.assignedTo === MECH.m1; }, 30000);
  noErrors(t);
});

/* The desk has no limit of two (its pane keeps a stack), so this passed before too: it holds the card's list in the
   pane through a tick and Done, to the crew on the server. */
check('F1, desk 1366x768: a job card from the Yard > "Change who is on it": Done saves the crew and the card comes back', 'u-sup', DESK, async (t) => {
  const p = t.p, pane = '.dk-detail .dk-d[data-sheet="job"]';
  await p.click('.dk-side [data-act="dkGo"][data-args="yard"]');
  await p.click('.dk-list [data-act="flOpen"][data-args="' + CARD.deskCrew + '"]');
  await waitPane(p, 'job');
  await p.click(pane + ' [data-act="jCrew"]');
  await p.click('.dk-detail [data-act="mpToggle"][data-args="' + MECH.m3 + '"]');
  await p.click('.dk-detail [data-act="mpDone"]');
  await waitPane(p, 'job');
  await waitFor(p, (s) => { const t2 = document.querySelector(s + ' [data-act="jCrew"]'), b = t2 && t2.closest('.fl-block');
    return !!b && Array.from(b.querySelectorAll('.fl-who .k-av[data-id]')).map((e) => e.getAttribute('data-id')).join() === 'u-m3'; }, pane, 8000,
    async () => 'ON IT after Done shows ' + json(await onIt(p, pane)));
  const want = json([{ userId: MECH.m3, task: '' }]);
  await K.srvWait('the crew on the server', () => { const x = K.srvRec('jobcards', CARD.deskCrew); return x && json(crewOf(x)) === want && x.assignedTo === MECH.m3; }, 30000);
  noErrors(t);
});

/* ================================================================= F4: a card made from a report, or from its bus */

/* a bus on the desk, as the office opens it: the Buses place, its row */
/* The bus asked for, and no other. The list is put in another order once it is known where the buses stand (fleet.js busRows),
   a moment after it is first drawn, so a row whose place was read before that and pressed after it is its neighbour (GitHub,
   25 Dec 2026: the card's form came from XX00 RR 0104). A person reads the wrong number at the top of the page and presses the
   right row; this does the same, three times at most. */
async function deskBus(p, busId) {
  const reg = REG[Object.keys(BUS).find((k) => BUS[k] === busId)];
  const title = () => p.evaluate(() => { const t = document.querySelector('.dk-detail .dk-d[data-sheet="bus"] .k-sheet-title'); return t ? t.textContent : ''; });
  await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  for (let i = 0; i < 3; i++) {
    await p.click('.dk-list [data-act="n4Bus"][data-args="' + busId + '"]');
    await waitPane(p, 'bus');
    if ((await title()).indexOf(reg) >= 0) return;
  }
  must(false, 'the row of ' + reg + ' was pressed three times, and the page is of ' + await title());
}
/* the broken-odometer tick and the odometer field of the New job card */
const odoRow = (p, scope) => p.evaluate((s) => { const b = document.querySelector(s + ' #fl-nj-broken');
  return { tick: b ? b.checked : null, field: !!document.querySelector(s + ' #fl-nj-odo') }; }, scope);
const reportShort = (r) => r && { status: r.status, jobId: r.jobId, resolvedAt: r.resolvedAt, updatedAt: r.updatedAt };

check('F4, phone 360x640: Inbox > an unsafe report > Make a job card: the bus and the fault are filled in, and the card answers the report, which leaves the Inbox', 'u-sup', PHONE, async (t) => {
  const p = t.p, sheet = '.k-sheet[data-sheet="newJob"]', rid = REPORT.report;
  const item = '#screen [data-act="n4Item"][data-args="unsafe:' + rid + '"]';
  await p.click('.k-tab[data-args="inbox"]');
  await p.click(item);
  await waitTop(p, 'inboxItem');
  await p.click('.k-sheet[data-sheet="inboxItem"] [data-act="n4MakeJob"]');
  await waitTop(p, 'newJob');
  const f = await form(p, sheet);
  must(f.bus && f.bus.indexOf(REG.report) >= 0 && f.problem === SAID.report && f.save === true,
    'the form from the report, before anything is typed or chosen: ' + json(f));
  /* the bus's own mark is the tick, as when the bus is chosen by hand: left off, Save would take the mark off the bus */
  const odo = await odoRow(p, sheet);
  must(odo.tick === true && odo.field === false, 'the bus\'s odometer is marked not working, and the form says ' + json(odo));
  await p.click(sheet + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const d = await devCardOn(p, BUS.report);
  must(d && d.problem === SAID.report && json(d.reportIds) === json([rid]), 'the card on the phone: ' + json(d && { problem: d.problem, reportIds: d.reportIds }));
  const r = await devRec(p, 'driverreports', rid);
  must(r && r.status === 'addressed' && r.jobId === d.id && typeof r.resolvedAt === 'number' && typeof r.updatedAt === 'number' && r.updatedAt >= d.createdAt,
    'the report on the phone, after the card ' + d.id + ' was made from it: ' + json(reportShort(r)));
  const bus = await devRec(p, 'buses', BUS.report);
  must(bus && bus.odoBroken === true, 'the bus lost its broken-odometer mark on the phone: ' + json(bus && { odoBroken: bus.odoBroken }));
  await waitFor(p, (s) => !document.querySelector(s), item, 8000, 'the report is still in the Inbox after the card was made from it');
  /* the server took both writes from the supervisor */
  const c = await K.srvWait('the card from the report, on the server', () => { const x = srvCardOn(BUS.report); return x && json(x.reportIds) === json([rid]) ? x : null; }, 30000);
  must(c.id === d.id && c.problem === SAID.report, 'the card on the server: ' + json({ id: c.id, problem: c.problem }));
  await K.srvWait('the report answered by ' + c.id + ' on the server', () => { const x = K.srvRec('driverreports', rid); return x && x.status === 'addressed' && x.jobId === c.id && typeof x.resolvedAt === 'number'; }, 30000);
  const sb = K.srvRec('buses', BUS.report);
  must(sb && sb.odoBroken === true, 'the bus lost its broken-odometer mark on the server: ' + json(sb && { odoBroken: sb.odoBroken }));
  /* A second card from the same report (from another phone that still showed it) does not take the report from the
     first card. */
  await p.evaluate((a) => App.sheet('newJob', { busId: a.bus, problem: a.problem, reportId: a.rid }), { bus: BUS.report, problem: SAID.report, rid });
  await waitTop(p, 'newJob');
  await p.click(sheet + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="newJob"]'), null, 8000, 'the second New job card did not close after Save');
  const again = await devRec(p, 'driverreports', rid);
  must(again && again.status === 'addressed' && again.jobId === d.id, 'a second card from the report took it from the first (' + d.id + '): ' + json(reportShort(again)));
  noErrors(t);
});

check('F4, phone 360x640: Fleet > a bus > New job card: the bus is chosen already, and the card is saved on it', 'u-sup', PHONE, async (t) => {
  const p = t.p, sheet = '.k-sheet[data-sheet="newJob"]', problem = 'Test fault: from the bus sheet';
  await busFromFleet(p, BUS.fleetNew, REG.fleetNew);
  await p.click('.k-sheet[data-sheet="bus"] [data-act="n4NewJob"]');
  await waitTop(p, 'newJob');
  const f = await form(p, sheet);
  must(f.bus && f.bus.indexOf(REG.fleetNew) >= 0 && f.problem === '' && f.save === false, 'the form from the bus ' + REG.fleetNew + ': ' + json(f));
  await p.type(sheet + ' #fl-nj-problem', problem);
  await waitFor(p, (s) => { const b = document.querySelector(s + ' [data-act="njSave"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, sheet, 3000,
    'Save is not ready with the bus chosen and the fault written');
  await p.click(sheet + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const c = await K.srvWait('the card, on the server', () => srvCard(problem), 30000);
  must(c.busId === BUS.fleetNew && !(c.reportIds && c.reportIds.length), 'the card on the server: ' + json({ busId: c.busId, reportIds: c.reportIds }));
  noErrors(t);
});

check('F4, desk 1366x768: Buses > a bus > New job card: the bus is chosen already, and the card is saved on it', 'u-owner', DESK, async (t) => {
  const p = t.p, pane = '.dk-detail .dk-d[data-sheet="newJob"]', problem = 'Test fault: from the bus, on the desk';
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the owner at 1366x768 is not on the desk');
  await deskBus(p, BUS.deskBusNew);
  await p.click('.dk-detail [data-act="n4NewJob"]');
  await waitPane(p, 'newJob');
  const f = await form(p, pane);
  must(f.bus && f.bus.indexOf(REG.deskBusNew) >= 0 && f.problem === '' && f.save === false, 'the form from the bus ' + REG.deskBusNew + ': ' + json(f));
  await p.type(pane + ' #fl-nj-problem', problem);
  await waitFor(p, (s) => { const b = document.querySelector(s + ' [data-act="njSave"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, pane, 3000,
    'Save is not ready with the bus chosen and the fault written');
  await p.click(pane + ' [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.dk-detail .dk-d[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const c = await K.srvWait('the card, on the server', () => srvCard(problem), 30000);
  must(c.busId === BUS.deskBusNew, 'the card is on ' + c.busId);
  noErrors(t);
});

/* The delete sheet says "Drivers' reports for it go back to waiting". A report a card answered is `addressed` with the
   card's id (v2's addressReport, and Next's since F4); taking the id off alone left it answered, out of the Inbox for
   good. The owner deletes, on the desk. */
check('F4, desk 1366x768: a card made from a report is deleted: the report waits again in the Inbox', 'u-owner', DESK, async (t) => {
  const p = t.p, rid = REPORT.deleted;
  await deskBus(p, BUS.deleted);
  await p.click('.dk-detail [data-act="n4Job"][data-args="' + CARD.deleted + '"]');
  await waitPane(p, 'job');
  await p.click('.dk-detail .dk-d[data-sheet="job"] [data-act="jDelete"]');
  await p.waitForSelector('.k-dialog [data-v="1"]');
  await p.click('.k-dialog [data-v="1"]');
  await waitFor(p, () => !document.querySelector('.dk-detail .dk-d[data-sheet="job"]'), null, 8000, 'the job card did not close after Delete');
  const r = await devRec(p, 'driverreports', rid);
  must(r && r.status === 'open' && r.jobId == null && r.resolvedAt == null, 'the report on the desk\'s copy after its card was deleted: ' + json(reportShort(r)));
  await K.srvWait('the card deleted on the server', () => { const x = K.srvRec('jobcards', CARD.deleted); return x && x._deleted === true; }, 30000);
  await K.srvWait('the report waiting again, on the server', () => { const x = K.srvRec('driverreports', rid); return x && x.status === 'open' && x.jobId == null && x.resolvedAt == null; }, 30000);
  await p.click('.dk-side [data-act="dkGo"][data-args="inbox"]');
  await waitFor(p, (s) => !!document.querySelector(s), '.dk-list [data-act="n4Item"][data-args="unsafe:' + rid + '"]', 8000,
    'the report is not back in the Inbox after its card was deleted');
  noErrors(t);
});

/* ================================================================= the report's own sheet, once its card is made */

/* After Save the person is back on the report they made the card from: on the phone its sheet stayed open under the
   form, and the desk drew it again from the spec it first opened with. Both still showed "Make a job card", and a
   second press offered a second card for the one report. The report is shown as a report already answered is shown
   when it is opened: no Make a job card, and the card it went to. */
function itemView(p, scope) {
  return p.evaluate((s) => {
    const x = document.querySelector(s);
    if (!x) return null;
    const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : '');
    return { title: txt(x.querySelector('.k-sheet-title')), body: txt(x.querySelector('.k-sheet-body')),
      links: Array.from(x.querySelectorAll('.k-sheet-body [data-act]')).map((e) => e.getAttribute('data-act') + ': ' + txt(e)),
      buttons: Array.from(x.querySelectorAll('.k-sheet-act [data-act]')).map((e) => e.getAttribute('data-act')) };
  }, scope);
}
const words = (p, ids) => p.evaluate((a) => a.map((id) => W.t(id)), ids);
/* the row that says "Open the job card", marked so it can be pressed */
async function cardLink(p, scope) {
  const sel = await p.evaluate((s) => {
    const e = Array.from(document.querySelectorAll(s + ' .k-sheet-body [data-act]')).filter((x) => x.textContent.indexOf(W.t('n4LJob')) >= 0)[0];
    if (!e) return null;
    e.setAttribute('data-test-card', '1');
    return s + ' [data-test-card="1"]';
  }, scope);
  must(sel, 'no "Open the job card" in ' + scope);
  return sel;
}
/* answered: decided, no button, and a link to the job card */
async function mustBeAnswered(p, v, why) {
  const [gone, open] = await words(p, ['n4Gone', 'n4LJob']);
  must(v && !v.buttons.length && v.body.indexOf(gone) >= 0 && v.links.some((l) => l.indexOf(open) >= 0), why + ': ' + json(v));
}

check('F4 answered, phone 360x640: Inbox > an unsafe report > Make a job card > Save: the report\'s sheet, open under the form, shows the report answered, as a report answered before it is opened shows', 'u-sup', PHONE, async (t) => {
  const p = t.p, rid = REPORT.answerPhone, item = '.k-sheet[data-sheet="inboxItem"]';
  await p.click('.k-tab[data-args="inbox"]');
  await p.click('#screen [data-act="n4Item"][data-args="unsafe:' + rid + '"]');
  await waitTop(p, 'inboxItem');
  await p.click(item + ' [data-act="n4MakeJob"]');
  await waitTop(p, 'newJob');
  await p.click('.k-sheet[data-sheet="newJob"] [data-act="njSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="newJob"]'), null, 8000, 'the New job card did not close after Save');
  const d = await devCardOn(p, BUS.answerPhone);
  must(d && json(d.reportIds) === json([rid]), 'the card on the phone: ' + json(d && { id: d.id, reportIds: d.reportIds }));
  /* where the person lands is not changed: on the report's sheet */
  must(json(await sheets(p)) === json(['inboxItem']), 'after Save the sheets are ' + json(await sheets(p)));
  const after = await itemView(p, item);
  await mustBeAnswered(p, after, 'after Save the report\'s sheet does not show the report answered');
  /* the same sheet the report has when it is opened answered (a row drawn before the answer came, tapped) */
  await p.click(item + ' .k-close');
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 4000, 'the report\'s sheet did not close');
  await p.evaluate((id) => App.sheet('inboxItem', { id }), 'unsafe:' + rid);
  await waitTop(p, 'inboxItem');
  const opened = await itemView(p, item);
  must(json(opened) === json(after), 'the report answered, opened: ' + json(opened) + '; after Save under the form: ' + json(after));
  /* the card it went to */
  await p.click(await cardLink(p, item));
  await waitTop(p, 'job');
  const job = await itemView(p, '.k-sheet[data-sheet="job"]');
  must(job.title.indexOf(REG.answerPhone) >= 0 && json(await sheets(p)) === json(['inboxItem', 'job']) &&
    (await p.evaluate(() => (document.querySelector('.k-sheet[data-sheet="job"] .k-sheet-sub') || {}).textContent)) === SAID.answerPhone,
  'the link opened ' + json({ title: job.title, sheets: await sheets(p) }) + ', not the card made from the report');
  noErrors(t);
});

check('F4 answered, desk 1366x768: Inbox > an unsafe report > Make a job card > Save: the pane shows the report answered, and still does when it comes back from the card', 'u-owner', DESK, async (t) => {
  const p = t.p, rid = REPORT.answerDesk, pane = '.dk-detail .dk-d[data-sheet="inboxItem"]';
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the owner at 1366x768 is not on the desk');
  await p.click('.dk-side [data-act="dkGo"][data-args="inbox"]');
  await p.click('.dk-list [data-act="n4Item"][data-args="unsafe:' + rid + '"]');
  await waitPane(p, 'inboxItem');
  await p.click(pane + ' [data-act="n4MakeJob"]');
  await waitPane(p, 'newJob');
  await p.click('.dk-detail .dk-d[data-sheet="newJob"] [data-act="njSave"]');
  await waitPane(p, 'inboxItem');
  const d = await devCardOn(p, BUS.answerDesk);
  must(d && json(d.reportIds) === json([rid]), 'the card on the desk: ' + json(d && { id: d.id, reportIds: d.reportIds }));
  const after = await itemView(p, pane);
  await mustBeAnswered(p, after, 'after Save the pane does not show the report answered');
  /* the card it went to, and back: the desk draws the report again from the spec it first opened with */
  await p.click(await cardLink(p, pane));
  await waitPane(p, 'job');
  const job = await itemView(p, '.dk-detail .dk-d[data-sheet="job"]');
  must(job.title.indexOf(REG.answerDesk) >= 0, 'the link opened ' + json(job.title) + ', not the card made from the report');
  await p.click('.dk-detail [data-act="dkBack"]');
  await waitPane(p, 'inboxItem');
  const back = await itemView(p, pane);
  must(json(back) === json(after), 'back from the card, the pane shows ' + json(back) + '; after Save it showed ' + json(after));
  noErrors(t);
});

/* ================================================================= C1: a reason cut to its length keeps its last character whole */

/* The reasons end in an emoji at the last place their length allows, with more after it: cut by UTF-16 unit, the
   emoji's first half is kept and the second dropped. What the save left is read where it was written (a half does not
   cross the DevTools wire intact) and on the server; `tail` is the last three units in hex. */
const HALF = /[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/;
function said(s) {
  if (typeof s !== 'string') return { notText: s === undefined ? 'undefined' : json(s) };
  return { chars: Array.from(s).length, units: s.length, half: HALF.test(s), tail: s.slice(-3).split('').map((c) => c.charCodeAt(0).toString(16)).join(' ') };
}
/* the same, in the page, of one field of a record on the device (`path` is the field, or "busMoves.last.reason") */
function devSaid(p, store, id, path, want) {
  return p.evaluate((a) => Promise.resolve(DB.get(a.store, a.id)).then((r) => {
    let s = r;
    a.path.split('.').forEach((k) => { s = s == null ? s : (k === 'last' && Array.isArray(s) ? s[s.length - 1] : s[k]); });
    if (typeof s !== 'string') return { notText: s === undefined ? 'undefined' : JSON.stringify(s) };
    return { same: s === a.want, chars: Array.from(s).length, units: s.length,
      half: /[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/.test(s),
      tail: s.slice(-3).split('').map((c) => c.charCodeAt(0).toString(16)).join(' ') };
  }), { store, id, path, want });
}

check('C1, phone 360x640: Yard > Away > a card > Close without the bill: a reason cut at 500 keeps its last emoji whole', 'u-sup', PHONE, async (t) => {
  const p = t.p, sheet = '.k-sheet[data-sheet="jobNoBill"]';
  const kept = 'a'.repeat(499) + '\u{1F527}', typed = kept + ' and more after it';
  await p.click('#screen [data-act="flSeg"][data-args="away"]');
  await p.click('#screen [data-act="flOpen"][data-args="' + CARD.noBill + '"]');
  await waitTop(p, 'job');
  await p.click('.k-sheet[data-sheet="job"] [data-act="jClose"]');
  await waitTop(p, 'jobNoBill');
  await p.type(sheet + ' #fl-nb', typed);
  await p.click(sheet + ' [data-act="nbSave"]');
  await waitTop(p, 'job');
  const dev = await devSaid(p, 'jobcards', CARD.noBill, 'closeNoBillReason', kept);
  must(dev.same === true, 'the reason saved on the phone is not the first 500 characters whole: ' + json(dev));
  const c = await K.srvWait('the card closed with its reason, on the server', () => { const x = K.srvRec('jobcards', CARD.noBill); return x && x.status === 'done' ? x : null; }, 30000);
  must(c.closeNoBillReason === kept, 'the reason on the server: ' + json(said(c.closeNoBillReason)));
  noErrors(t);
});

check('C1, desk 1366x768: a signed-off card > Move to another bus: a reason cut at 200 keeps its last emoji whole', 'u-owner', DESK, async (t) => {
  const p = t.p, pane = '.dk-detail .dk-d[data-sheet="jobMove"]';
  const kept = 'b'.repeat(199) + '\u{1F68C}', typed = kept + ' and more after it';
  await deskBus(p, BUS.moved);
  await p.click('.dk-detail [data-act="n4Job"][data-args="' + CARD.moved + '"]');
  await waitPane(p, 'job');
  await p.click('.dk-detail .dk-d[data-sheet="job"] [data-act="jMove"]');
  await waitPane(p, 'jobMove');
  await p.click(pane + ' [data-act="mvChoose"]');
  await p.type(pane + ' #fl-ip-q', REG.moveTo);
  await p.click(pane + ' [data-act="ipPick"][data-args="' + BUS.moveTo + '"]');
  await p.type(pane + ' #fl-mv-why', typed);
  await p.click(pane + ' [data-act="mvSave"]');
  await waitPane(p, 'job');
  const dev = await devSaid(p, 'jobcards', CARD.moved, 'busMoves.last.reason', kept);
  must(dev.same === true, 'the move\'s reason saved on the desk is not the first 200 characters whole: ' + json(dev));
  const c = await K.srvWait('the card on its new bus, on the server', () => { const x = K.srvRec('jobcards', CARD.moved); return x && x.busId === BUS.moveTo ? x : null; }, 30000);
  const moves = c.busMoves || [], mv = moves[moves.length - 1] || {};
  must(mv.from === BUS.moved && mv.reason === kept, 'the move on the server: ' + json({ from: mv.from, to: mv.to, reason: said(mv.reason) }));
  noErrors(t);
});

/* ================================================================= a poor repair goes back (follow-up UI section 1) */

check('Send back, phone 360x640: a closed card opens again with the reason, asks for two new after photos, and closes on them', 'u-sup', PHONE, async (t) => {
  const p = t.p, id = CARD.rework, top = '.k-sheet[data-sheet="job"]', form = '.k-sheet[data-sheet="jobRework"]', why = 'Test reason: still slips';
  await p.evaluate((x) => { App.sheet('job', { id: x }); return true; }, id);
  await p.click(top + ' [data-control="job-rework"]');
  await waitTop(p, 'jobRework');
  await p.click(form + ' [data-act="rwSave"]');
  must(await p.evaluate(() => !document.querySelector('#fl-rw-err').hidden), 'nothing typed, and nothing is asked for');
  must((await devRec(p, 'jobcards', id)).status === 'done', 'the card was opened without a reason');
  await p.type(form + ' #fl-rw', why);
  await p.click(form + ' [data-act="rwSave"]');
  await waitTop(p, 'job');
  await waitFor(p, (a) => { const s = document.querySelector('.k-sheet[data-sheet="job"]'); return !!s && s.textContent.indexOf(a) >= 0 && !!s.querySelector('.fl-callout-warn'); }, why, 8000, 'the card does not say why it was sent back');
  const d = await devRec(p, 'jobcards', id);
  must(d.status === 'open' && d.closedAt === null && d.completeAt === null && d.reworkCount === 1 && d.reworks.length === 1 && d.reworks[0].reason === why,
    'the card on the phone: ' + json({ status: d.status, closedAt: d.closedAt, n: d.reworkCount, reworks: d.reworks }));
  await K.srvWait('the card open again on the server', () => { const x = K.srvRec('jobcards', id); return x && x.status === 'open' && x.reworkCount === 1; }, 30000);
  must(await p.evaluate(() => document.querySelector('.k-sheet[data-sheet="job"] [data-control="job-close"]').getAttribute('aria-disabled') === 'true'), 'the old after photos close the card');

  const pics = [];
  for (const colour of ['#c33', '#33c']) {
    const b64 = await p.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 400, 300); return cv.toDataURL('image/png').split(',')[1]; }, colour);
    const file = require('path').join(require('os').tmpdir(), 'rw-' + process.pid + '-' + pics.length + '.png');
    require('fs').writeFileSync(file, Buffer.from(b64, 'base64'));
    pics.push(file);
  }
  const box = top + ' label:has(> [data-photo="afterPhotos"])';
  for (let i = 0; i < 2; i++) {
    await (await p.camera(box)).take(pics[i]);
    await waitFor(p, (a) => DB.get('jobcards', a.id).then((c) => c.afterPhotos.length === a.n), { id, n: 3 + i }, 9000, 'new after photo ' + (i + 1) + ' is not on the card');
  }
  pics.forEach((f) => require('fs').unlinkSync(f));
  await waitFor(p, () => document.querySelector('.k-sheet[data-sheet="job"] [data-control="job-close"]').getAttribute('aria-disabled') !== 'true', null, 8000, 'two new after photos, and Close is still grey');
  await p.click(top + ' [data-control="job-close"]');
  await waitTop(p, 'jobHours');
  must(await p.evaluate(() => document.querySelector('.k-sheet[data-sheet="jobHours"]').textContent.indexOf('3 hours are from before') >= 0), 'the hours sheet does not say the hours are from before');
  await p.click('.k-sheet[data-sheet="jobHours"] [data-act="hrClose"]');
  await waitTop(p, 'job');
  const c = await K.srvWait('the card closed again on the server', () => { const x = K.srvRec('jobcards', id); return x && x.status === 'done' && x.afterPhotos.length === 4 ? x : null; }, 45000);
  must(c.reworkCount === 1 && c.reworks.length === 1, 'the count on the server: ' + json({ n: c.reworkCount, reworks: c.reworks }));
  await waitFor(p, () => document.querySelector('.k-sheet[data-sheet="job"]').textContent.indexOf('Sent back once') >= 0, null, 8000, 'closed again, the card does not say it was sent back once');
  noErrors(t);
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTJOB_ONLY || new RegExp(process.env.NEXTJOB_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who, c.vp);
        await c.fn(t);
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message || e).split('\n').join('\n        '));
      } finally {
        if (t) await t.ctx.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await K.stopServer().catch(() => {});
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
  process.exit(fails ? 1 : 0);
}
main().catch(async (e) => { console.log(' FAIL harness\n        ' + (e && e.stack || e)); await K.stopServer().catch(() => {}); process.exit(1); });
