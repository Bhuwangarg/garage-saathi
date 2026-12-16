/* Garage Saathi v2 -- round 5, the owner's third sentence in a REAL Chrome against the REAL server:
 *   "I press Back and it goes back."                 (audit D6, D7; evidence/round5-check/ORDER.md items 4 and 5)
 * Run: node test_v2_back_browser.js     Exits non-zero on any failure.
 *
 * BACK IS THE BROWSER'S OWN: chrome.tabs.goBack(), the Back button's call, pressed from the kit's test extension
 * (round 5 returned). It skips the entries a page added with no touch; DevTools' history jump, which these checks used
 * before, skips nothing, and so they could not see the audit's items 1 to 3 (evidence/round5-check/RETURN-ORDER.md).
 * Today, Jobs, a job card, a sheet on it; Back four times: the sheet closes, then Jobs, then Today, then the app is
 * left. A reload on a job card: the same card. A long screen scrolled down, then another opened: its top is on screen.
 * The job card's own arrow goes where the person came from (a bus, Jobs), not always to Jobs. A sign-out and another
 * person's sign-in: Back reaches nothing of the first person's. Three sheets with something typed in each -- Esc, a
 * press outside, Back -- each time the app asks, and "Keep entering" keeps every letter; a sheet with nothing typed
 * closes at once. The Duty board's unsaved ticks: Back does to them exactly what a press on another nav entry does.
 * ROUND 5 RETURNED, R1 to R4: Back pressed again and again on a sheet with something typed (R1, R1b), two Backs close
 * together and a screen chosen under More (R2, R2b), a reload with a sheet open (R3), and Esc as the browser's own
 * close request, which is what a phone's Back is to a sheet (R4). Each failed on 93a75ff (evidence/round5/returned).
 *
 * EVERY TOUCH IS REAL INPUT; the page is only READ from script. Knobs: V2BACK_PORT, V2BACK_ROOT, V2BACK_ONLY,
 * V2BACK_KEEPGOING. RED ON THE COMMIT ROUND 5 STARTED FROM: V2BACK_ROOT=<a git archive of 098fe5b> V2BACK_KEEPGOING=1;
 * R1 to R4 on the one the audit sent back: V2BACK_ROOT=<a git archive of 93a75ff>.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
make_user('crew', 'Kishan (Crew)', 'crewmanager')
for i in range(1, 13):
    rec("buses", "b-b-%02d" % i, {"regNo": "RJ14 BK %04d" % (3000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 80000 + i * 10, "serviceIntervalKm": 10000})
for k in range(1, 61):
    rec("jobcards", "j-b-%02d" % k, {"busId": "b-b-%02d" % ((k % 12) + 1), "problem": "Fault number %02d" % k,
        "priority": "medium", "status": "open", "assignedTo": None, "assignees": [], "enterAt": now - k * 600000,
        "startAt": None, "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [],
        "coreReturns": [], "createdAt": now - k * 600000})
for i in range(1, 9):
    rec("drivers", "c-b-%02d" % i, {"name": "Prem Chand %02d" % i, "crewRole": "driver", "phone": "98295%05d" % i,
                                    "status": "active", "busId": None, "driverSlot": None, "docs": {}})
`;

const K = kit({ prefix: 'V2BACK', tag: 'back', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store'], fixture: FIXTURE });
const { check, device, signIn, go, sleep, assert, fail, sees } = K;
const D = {};
const route = (t) => t.eval('(function(){ var c = window.Router && Router.current(); return c ? { id: c.id, params: c.params } : null; })()');
const url = async (t) => { const h = await t.history(); return h.entries[h.currentIndex].url; };
const sheetOpen = (t) => t.eval('!!document.querySelector("dialog.ov-sheet[open]")');
const askOpen = (t) => t.eval('!!document.querySelector("dialog.ov-confirm[open]")');

check('Today, Jobs, a job card, a sheet on it: Back four times -- the sheet closes, then Jobs, then Today, then the app is left', async () => {
  const t = D.sup = await device('sup');
  await signIn(t, 'supervisor', 'u-sup');
  await t.waitFor('Router.current() && Router.current().id === "today"', 15000, 'Today, the first screen');
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-b-05"]', 'the card j-b-05');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await t.pressFor('[data-act="jobOdo"]', '!!document.querySelector("dialog.ov-sheet[open]")', 'the odometer sheet');
  let r;
  await t.back();
  assert(!(await sheetOpen(t)), 'Back 1 did not close the sheet');
  r = await route(t);
  assert(r && r.id === 'jobcard' && r.params && r.params.id === 'j-b-05', 'Back 1 left the card: ' + JSON.stringify(r));
  await t.back();
  r = await route(t);
  assert(r && r.id === 'jobs', 'Back 2 went to ' + JSON.stringify(r) + ', not Jobs');
  await t.back();
  r = await route(t);
  assert(r && r.id === 'today', 'Back 3 went to ' + JSON.stringify(r) + ', not Today');
  await t.back();
  const where = await url(t);
  assert(where === 'about:blank', 'Back 4 did not leave the app: the tab is at ' + where);
});

check('a reload on a job card comes back to the same card', async () => {
  const t = D.sup;
  await t.goto('/');
  await t.waitFor(K.SIGNED_IN('u-sup'), 20000, 'signed in');
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-b-07"]', 'the card j-b-07');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await t.reload();
  await t.waitFor(K.SIGNED_IN('u-sup'), 20000, 'signed in after the reload');
  await t.waitFor('Router.current() && Router.current().id === "jobcard"', 15000, 'the card after the reload');
  const r = await route(t);
  assert(r.params && r.params.id === 'j-b-07', 'the reload came back to ' + JSON.stringify(r));
  await sees(t, 'Fault number 07', 10000, 'the card j-b-07 on screen');
});

check('a long screen scrolled down, then another opened: its top is on screen', async () => {
  const t = D.sup;
  await go(t, 'jobs');
  await sleep(500);
  for (let i = 0; i < 6; i++) await t.wheel(600);
  /* A card already on screen, pressed where it is: aiming at one off screen would scroll it into view first, and the
   * list would then be left at that scroll, not this one (found by this check's own trace, 27 Nov). */
  const at = await t.eval('(function(){ var rs = document.querySelectorAll(".jb-list [data-card]"); for (var i = 0; i < rs.length; i++) { var r = rs[i].getBoundingClientRect(); if (r.top > 160 && r.bottom < innerHeight - 160) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; } return null; })()');
  const y = await t.eval('window.pageYOffset');
  assert(y > 1000 && at, 'the list did not scroll, or no card is on screen: ' + y);
  await t.pressAt(at);
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await sleep(400);
  const top = await t.eval('({ y: window.pageYOffset, head: (function(){ var h = document.querySelector(".apphead"); var r = h && h.getBoundingClientRect(); return r ? r.top : null; })() })');
  assert(top.y === 0 && top.head !== null && top.head >= 0, 'the card opened scrolled to ' + top.y + ' (its header at ' + top.head + ')');
  // And Back to the list comes back where it was left.
  await t.eval('(function(){ window.__sc = []; var t0 = Date.now(); var tick = function(){ window.__sc.push([Date.now() - t0, document.documentElement.scrollHeight, Math.round(window.pageYOffset), (window.Router && Router.current().id) || ""]); if (Date.now() - t0 < 2500) setTimeout(tick, 100); }; tick(); return true; })()');
  await t.back();
  await t.waitFor('Router.current().id === "jobs"', 6000, 'Jobs');
  await sleep(2600);
  const back = await t.eval('window.pageYOffset');
  const most = await t.eval('document.documentElement.scrollHeight - window.innerHeight');
  const trace = await t.eval('JSON.stringify((window.__sc || []).filter(function(r, i, a){ return i === 0 || r[1] !== a[i - 1][1] || r[2] !== a[i - 1][2] || r[3] !== a[i - 1][3]; }))');
  // Where it was left, or as far down as the list now goes when it is shorter (round5-back-and-sheets-ux.md, 11).
  const want = Math.min(y, most);
  assert(Math.abs(back - want) <= 4, 'Back to the list came back at ' + back + ', not where it was left (' + y + ', or the furthest it goes now, ' + most + '); [ms, page height, scroll, screen]: ' + trace);
});

check('the job card\'s own arrow goes where the person came from: a bus page, then Jobs', async () => {
  const t = D.sup;
  await go(t, 'buses');
  await t.press('a.bs-row[data-bs-open="b-b-04"]', 'the bus RJ14 BK 3004');
  await t.waitFor('(function(){ var c = Router.current(); return c.id === "buses" && c.params && (c.params.busId || c.params.id) === "b-b-04"; })()', 8000, 'the bus page');
  await t.press('a.bs-job[data-bs-job]', 'a card on the bus page');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await t.press('[data-back]', 'the card\'s back arrow');
  await t.waitFor('(function(){ var c = Router.current(); return c.id === "buses" && c.params && (c.params.busId || c.params.id) === "b-b-04"; })()', 6000, 'the bus page again (the arrow went to ' + JSON.stringify(await route(t)) + ')');
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-b-02"]', 'a card on Jobs');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await t.press('[data-back]', 'the card\'s back arrow');
  await t.waitFor('Router.current().id === "jobs"', 6000, 'Jobs again');
});

check('a sign-out, then another person signs in: Back reaches nothing of the first person, and leaves the app', async () => {
  const t = D.sup;
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-b-03"]', 'a card');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await go(t, 'me');
  await t.press('[data-act="meSignOut"]', 'Sign out');
  await t.waitFor('!!document.querySelector("dialog.ov-confirm[open]")', 6000, 'the sign-out question');
  await t.press('dialog.ov-confirm .ov-yes', 'Sign out, yes');
  await t.waitFor('!!document.querySelector(\'[data-act="role"]\')', 15000, 'the sign-in screen');
  await signIn(t, 'store', 'u-store', { goto: false });
  const first = await route(t);
  const seen = [];
  for (let i = 0; i < 12; i++) {
    const before = await url(t);
    if (before === 'about:blank') break;
    await t.back();
    const r = await route(t).catch(() => null);
    if (r && r.id) seen.push(r.id + (r.params && r.params.id ? ':' + r.params.id : ''));
  }
  assert(!seen.some((s) => /^jobcard|^jobs|^me$/.test(s)) || seen.every((s) => s === first.id), 'Back stepped into the first person\'s screens: ' + JSON.stringify(seen));
  assert((await url(t)) === 'about:blank', 'Back never left the app; it went through ' + JSON.stringify(seen));
});

/* The order's "a tab follows the device leaves no entries Back could use": the person works in one tab, signs out in
 * another tab of the same device, the first tab follows (it reloads to the sign-in screen, boot.js followDevice), the
 * next person signs in THERE, and from their first screen ONE Back leaves the app -- the first person's Today, Jobs and
 * Buses entries are still in that tab's history and are walked past, none of them stopped at. (While nobody is signed
 * in, the router refuses every screen anyway; it is the next person's role that could open them.) */
check('a tab follows the device: signed out in another tab, this tab follows, the next person signs in here, and one Back leaves the app past every entry of the first person', async () => {
  const t = D.follow = await device('follow');
  await signIn(t, 'supervisor', 'u-sup');
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-b-05"]', 'a card');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await go(t, 'buses');
  const kept = (await t.history()).entries.length;
  const u = await K.sameDevice(t, 'follow+');
  await u.goto('/');
  await u.waitFor(K.SIGNED_IN('u-sup'), 30000, 'the same person in the second tab');
  await go(u, 'me');
  await u.press('[data-act="meSignOut"]', 'Sign out, in the second tab');
  await u.waitFor('!!document.querySelector("dialog.ov-confirm[open]")', 6000, 'the sign-out question');
  await u.press('dialog.ov-confirm .ov-yes', 'Sign out, yes');
  await u.waitFor('!!document.querySelector(\'[data-act="role"]\')', 15000, 'the sign-in screen in the second tab');
  await t.send('Page.bringToFront');
  await t.waitFor('!!document.querySelector(\'[data-act="role"]\')', 20000, 'the first tab following the device to the sign-in screen');
  await signIn(t, 'store', 'u-store', { goto: false });
  const first = await route(t);
  await sleep(500);
  await t.back();
  let left = false;
  const end = Date.now() + 5000;
  while (Date.now() < end && !left) { left = (await url(t)) === 'about:blank'; if (!left) await sleep(200); }
  const where = left ? 'about:blank' : JSON.stringify({ url: await url(t), route: await route(t).catch(() => null) });
  assert(left, 'one Back from the storekeeper\'s first screen (' + JSON.stringify(first) + '), in the tab that followed the device, did not leave the app (the tab held '
    + kept + ' entries when the supervisor signed out elsewhere): it stopped at ' + where);
});

/* ROUND 5 RETURNED (the audit's break 02, which no check saw): what dropMark() in v2/history.js signedOut() protects.
 * The sign-out's mark is kept on the DEVICE, so another tab of it sees it gone too. Without dropMark the tab that
 * follows the device (it reloads) still finds the old mark on its entry: the trail hands back the screen it was on
 * (start(), boot's resumeAt), and when the SAME person signs in again there they come back to that screen with the
 * trail from before the sign-out behind it. A sign-out is a new start, for the same person as for the next. */
check('a tab follows the device after a sign-out in another tab, and the SAME person signs in again here: they start on their first screen, and one Back leaves the app past everything from before the sign-out', async () => {
  const t = D.follow2 = await device('follow2');
  await signIn(t, 'supervisor', 'u-sup');
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-b-04"]', 'a card');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await go(t, 'buses');
  const u = await K.sameDevice(t, 'follow2+');
  await u.goto('/');
  await u.waitFor(K.SIGNED_IN('u-sup'), 30000, 'the same person in the second tab');
  await go(u, 'me');
  await u.press('[data-act="meSignOut"]', 'Sign out, in the second tab');
  await u.waitFor('!!document.querySelector("dialog.ov-confirm[open]")', 6000, 'the sign-out question');
  await u.press('dialog.ov-confirm .ov-yes', 'Sign out, yes');
  await u.waitFor('!!document.querySelector(\'[data-act="role"]\')', 15000, 'the sign-in screen in the second tab');
  await t.send('Page.bringToFront');
  await t.waitFor('!!document.querySelector(\'[data-act="role"]\')', 20000, 'the first tab following the device to the sign-in screen');
  await signIn(t, 'supervisor', 'u-sup', { goto: false });
  await sleep(800);
  const first = await route(t);
  assert(first && first.id === 'today', 'signed in again after a sign-out, the supervisor came back to ' + JSON.stringify(first) + ' (the screen before the sign-out), not their first screen');
  await t.back();
  let left = false;
  const end = Date.now() + 5000;
  while (Date.now() < end && !left) { left = (await url(t)) === 'about:blank'; if (!left) await sleep(200); }
  assert(left, 'one Back from the first screen after signing in again reached ' + JSON.stringify(await route(t).catch(() => null)) + ': something from before the sign-out');
});

/* Three sheets, something typed in each: Esc, a press outside and Back each ask, and Keep entering keeps every letter. */
const SHEETS = [
  { name: 'a card\'s away-for-repair sheet', open: async (t) => {
      await go(t, 'jobs'); await t.press('.jb-list [data-card="j-b-06"]', 'a card'); await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
      await t.pressFor('[data-act="jobAway"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-field="where"]\')', 'Away for repair'); },
    field: 'document.querySelector(\'dialog.ov-sheet[open] [data-field="where"]\')', text: 'Ajmer Road', after: 'jobs' },
  { name: 'Add a bus', open: async (t) => {
      await go(t, 'buses'); await t.pressFor('[data-act="busAdd"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-field="regNo"]\')', 'Add a bus'); },
    field: 'document.querySelector(\'dialog.ov-sheet[open] [data-field="regNo"]\')', text: 'RJ14 ZZ 9', after: 'jobs' },
  { name: 'a new job card', open: async (t) => {
      await go(t, 'jobs'); await t.pressFor('[data-act="jobNew"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-field="problem"]\')', 'New job card'); },
    field: 'document.querySelector(\'dialog.ov-sheet[open] [data-field="problem"]\')', text: 'Mirror loose', after: 'today' },
];

check('three sheets with something typed: Esc, a press outside and Back each ask before closing, Keep entering keeps every letter, and Close it closes', async () => {
  const t = D.sup2 = await device('sup2');
  await signIn(t, 'supervisor', 'u-sup');
  const bad = [];
  for (const s of SHEETS) {
    await s.open(t);
    await t.pressEl(s.field, s.name + ': the field');
    await t.type(s.text, 40);
    for (const how of ['Esc', 'a press outside', 'Back']) {
      if (how === 'Esc') await t.esc(); else if (how === 'Back') await t.back(); else await t.pressOutside();
      await sleep(500);
      if (!(await askOpen(t))) { bad.push(s.name + ': ' + how + ' closed it without asking (sheet open: ' + (await sheetOpen(t)) + ')'); break; }
      await t.press('dialog.ov-confirm .ov-no', 'Keep entering');
      await sleep(400);
      const kept = await t.eval('(function(){ var f = ' + s.field + '; return f ? f.value : null; })()');
      if (kept !== s.text) { bad.push(s.name + ': after ' + how + ' and Keep entering the field holds ' + JSON.stringify(kept)); break; }
    }
    // Now the person says so: Close it.
    if (await sheetOpen(t)) {
      await t.esc(); await sleep(400);
      if (await askOpen(t)) await t.press('dialog.ov-confirm .ov-yes', 'Close it');
      await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 5000, s.name + ' closed after Close it');
    }
  }
  assert(!bad.length, bad.join('\n'));
  // A sheet with nothing typed closes at once, asking nothing.
  await SHEETS[1].open(t);
  await t.esc();
  await sleep(500);
  assert(!(await askOpen(t)) && !(await sheetOpen(t)), 'an empty sheet did not close at once on Esc');
});

/* ===================================================================================================== ROUND 5 RETURNED
 * The audit's hand check of 93a75ff (evidence/round5-check/RETURN-ORDER.md). Every Back here is the browser's own. */
const ASK = '!!document.querySelector("dialog.ov-confirm[open]")';
const typed = async (t, s) => { await s.open(t); await t.pressEl(s.field, s.name + ': the field'); await t.type(s.text, 40); };
const holding = (t, s) => t.eval('(function(){ var f = ' + s.field + '; return { open: !!document.querySelector("dialog.ov-sheet[open]"), value: f ? f.value : null,'
  + ' ask: !!document.querySelector("dialog.ov-confirm[open]") }; })()').catch(() => ({ open: false, value: null, ask: false, gone: true }));
const entry = async (t) => { const v = await t.eval('JSON.stringify(history.state)').catch(() => 'null'); return JSON.parse(v || 'null'); };
const inApp = async (t) => String(await url(t)).indexOf(t.origin) === 0;
// The person says so: "Close it" (through the sheet's own Close when no question is up).
async function closeIt(t, what) {
  if (!(await askOpen(t))) { await t.press('dialog.ov-sheet[open] .ov-close', what + ': the sheet\'s own Close'); await t.waitFor(ASK, 5000, what + ': the question after Close'); }
  await t.press('dialog.ov-confirm .ov-yes', 'Close it');
  await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 5000, what + ' closed after Close it');
  await sleep(400);
}

/* Item 1. The sheets are taken in SHEETS' order: the card's Away sheet (Today, Jobs, the card: one Back after it goes
 * to Jobs), Add a bus (Jobs, Buses: to Jobs), a new job card (on Jobs already, whose place before is Today). */
check('R1 on three sheets with something typed, the browser\'s own Back five times in a row: each time the sheet is open with every letter and the app is not left; then Close it closes it, and one more Back goes where Back goes', async () => {
  const t = D.r1 = await device('r1');
  await signIn(t, 'supervisor', 'u-sup');
  await t.waitFor('Router.current() && Router.current().id === "today"', 15000, 'Today, the first screen');
  const bad = [];
  for (const s of SHEETS) {
    await typed(t, s);
    for (let i = 1; i <= 5; i++) {
      const said = await t.back();
      await sleep(500);
      const h = await holding(t, s);
      if (!h.open || h.value !== s.text || !(await inApp(t))) {
        bad.push(s.name + ': after Back ' + i + ' (' + said.join(', ') + ') the sheet is ' + (h.open ? 'open' : 'gone') + ' holding ' + JSON.stringify(h.value) + ', the tab at ' + (await url(t)));
        break;
      }
    }
    if (bad.length) break;
    await closeIt(t, s.name);
    const was = await route(t);
    const said = await t.back();
    const end = Date.now() + 6000;
    let r = null;
    while (Date.now() < end) { r = await route(t).catch(() => null); if (r && r.id === s.after) break; await sleep(200); }
    if (!(r && r.id === s.after)) bad.push(s.name + ': one more Back after Close it (' + said.join(', ') + ') went from ' + JSON.stringify(was) + ' to ' + JSON.stringify(r) + ', not ' + s.after + ' (the tab at ' + (await url(t)) + ')');
  }
  assert(!bad.length, bad.join('\n'));
});

check('R1b a sheet with something typed, the browser\'s own Back twice at once: the sheet stays with every letter, and the tab is on the sheet\'s own entry', async () => {
  const t = D.r1;
  const s = SHEETS[2];
  await typed(t, s);
  const said = await t.back([0]);
  await sleep(1500);
  const h = await holding(t, s), st = await entry(t);
  assert(h.open && h.value === s.text && (await inApp(t)), 'two Backs at once (' + said.join(', ') + '): the sheet is ' + (h.open ? 'open' : 'gone') + ' holding ' + JSON.stringify(h.value) + ', the tab at ' + (await url(t)));
  assert(st && st.sheet === true, 'two Backs at once left the tab on ' + JSON.stringify(st) + ', not the sheet\'s own entry');
  await closeIt(t, s.name);
});

/* Item 2. A sheet with nothing typed in it, on a card opened from Jobs. */
check('R2 a sheet with nothing typed, the browser\'s own Back twice 0, 100, 200 and 400 ms apart: Jobs each time, the tab\'s entry with it, and one more Back goes to Today', async () => {
  const t = D.r2 = await device('r2');
  await signIn(t, 'supervisor', 'u-sup');
  await t.waitFor('Router.current() && Router.current().id === "today"', 15000, 'Today, the first screen');
  const bad = [];
  for (const gap of [0, 100, 200, 400]) {
    await go(t, 'jobs');
    await t.press('.jb-list [data-card="j-b-05"]', 'the card j-b-05');
    await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
    await t.pressFor('[data-act="jobOdo"]', '!!document.querySelector("dialog.ov-sheet[open]")', 'the odometer sheet');
    const said = await t.back([gap]);
    await sleep(900);
    const r = await route(t), st = await entry(t), open = await sheetOpen(t);
    if (!(r && r.id === 'jobs' && st && st.id === 'jobs' && !st.sheet && !open)) {
      bad.push(gap + ' ms apart (' + said.join(', ') + '): the screen ' + JSON.stringify(r) + ', the tab\'s entry ' + JSON.stringify(st && { id: st.id, sheet: !!st.sheet }) + ', the sheet ' + (open ? 'open' : 'closed'));
    }
    await t.back();
    await sleep(400);
    const r2 = await route(t);
    if (!(r2 && r2.id === 'today')) bad.push(gap + ' ms apart: one more Back went to ' + JSON.stringify(r2) + ', not Today');
    if (!(r2 && r2.id === 'today')) await go(t, 'today');
  }
  assert(!bad.length, bad.join('\n'));
});

check('R2b Money chosen under More while on Jobs: the More sheet closes, and one Back goes to Jobs', async () => {
  const t = D.r2;
  await go(t, 'jobs');
  // Money is under More for a supervisor at a desk (v2/caps.js RAIL_OFF), and not on the bar.
  assert(!(await t.eval('(function(){ var e = document.querySelector(\'[data-nav="money"]\'); return !!(e && !e.closest("dialog") && e.getBoundingClientRect().width > 0); })()')), 'Money is on the bar here: this check would not go through More');
  await t.pressFor('[data-nav="more"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-nav="money"]\')', 'More on the nav');
  await t.press('dialog.ov-sheet[open] [data-nav="money"]', 'Money under More');
  await t.waitFor('Router.current() && Router.current().id === "money"', 6000, 'Money');
  await sleep(700);
  const open = await sheetOpen(t);
  if (open) { await t.esc(); await sleep(500); }
  await t.back();
  await sleep(500);
  const r = await route(t), st = await entry(t);
  assert(!open, 'the More sheet stayed open over Money');
  assert(r && r.id === 'jobs' && st && st.id === 'jobs', 'one Back from Money (chosen under More on Jobs) went to the screen ' + JSON.stringify(r) + ', the tab\'s entry ' + JSON.stringify(st && st.id));
});

/* Item 3. */
check('R3 a reload with a sheet open: the card, the sheet closed, and the first Back leaves the card for Jobs', async () => {
  const t = D.r2;
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-b-08"]', 'the card j-b-08');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  await t.pressFor('[data-act="jobOdo"]', '!!document.querySelector("dialog.ov-sheet[open]")', 'the odometer sheet');
  await t.reload();
  await t.waitFor(K.SIGNED_IN('u-sup'), 20000, 'signed in after the reload');
  await t.waitFor('Router.current() && Router.current().id === "jobcard"', 15000, 'the card after the reload');
  await sleep(900);
  assert(!(await sheetOpen(t)), 'a sheet came back after the reload');
  const said = await t.back();
  await sleep(600);
  const r = await route(t), st = await entry(t);
  assert(r && r.id === 'jobs' && st && st.id === 'jobs', 'the first Back after a reload with a sheet open (' + said.join(', ') + ') went to the screen ' + JSON.stringify(r) + ', the tab\'s entry ' + JSON.stringify(st && st.id) + ': not Jobs');
});

/* Item 4. A phone's Back reaches an open sheet as the browser's close request, not through history (Chrome 120 and
 * later); Esc is the same request on a computer once the overlay's own Esc handling does not take it first. THE SEAM
 * IS THE CHECK'S: a listener that stops Esc reaching the page's own handlers and leaves the browser's default, the
 * close request. Chrome lets a page refuse one only once per touch (the audit's closewatch-probe.js). Run on this
 * Chrome, where the sheet takes no close requests at all (closedby="none", Chrome 134 and later), and as Chrome 120 to
 * 133 sees it (the attribute taken off): there the browser closes a refused sheet itself, and the sheet must come back
 * as it was. Not run on a phone. */
check('R4 Esc as the browser\'s own close request, five times on a sheet with something typed: open with every letter each time, on this Chrome and as Chrome 120 to 133 sees the sheet; then the sheet\'s own Close asks', async () => {
  const t = D.r2;
  await t.eval('window.addEventListener("keydown", function (e) { if (e.key === "Escape" || e.key === "Esc") e.stopImmediatePropagation(); }, true); true');
  const s = SHEETS[2];
  const bad = [];
  for (const older of [false, true]) {
    const as = older ? 'as Chrome 120 to 133 sees the sheet' : 'on this Chrome';
    await typed(t, s);
    if (older) await t.eval('(function(){ var d = document.querySelector("dialog.ov-sheet[open]"); if (d) d.removeAttribute("closedby"); return true; })()');
    for (let i = 1; i <= 5; i++) {
      await t.esc();
      // Where the browser closes a refused sheet itself (Chrome 120 to 133), the app puts it back; give that up to
      // 3 s on a loaded runner instead of one look after a fixed 500 ms, which lost now and then on GitHub (the
      // sheet was read while still gone). A sheet that never comes back still fails here, with the same words.
      let h = null;
      for (let w = 0; w < 6; w++) { await sleep(500); h = await holding(t, s); if (h.open && h.value === s.text) break; }
      if (!h.open || h.value !== s.text) { bad.push(as + ': after close request ' + i + ' the sheet is ' + (h.open ? 'open' : 'gone') + ' holding ' + JSON.stringify(h.value) + (h.ask ? ', a question on screen' : '')); break; }
      // On Chrome 134 and later the sheet takes no close requests at all (closedby="none"): a phone's Back goes to the
      // history, which the trail answers (R1). A question here means the request reached the sheet.
      if (!older && h.ask) { bad.push(as + ': close request ' + i + ' reached the sheet, which asked: it should take none (closedby="none")'); break; }
    }
    if (await askOpen(t)) { await t.press('dialog.ov-confirm .ov-no', 'Keep entering'); await sleep(300); }
    if (await sheetOpen(t)) {
      await t.press('dialog.ov-sheet[open] .ov-close', 'the sheet\'s own Close');
      await sleep(500);
      if (!(await askOpen(t))) bad.push(as + ': the sheet\'s own Close did not ask');
      else { await t.press('dialog.ov-confirm .ov-yes', 'Close it'); await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 5000, 'the sheet closed after Close it'); }
    }
    if (await askOpen(t)) bad.push(as + ': a question is left on screen with no sheet under it');
    await sleep(300);
  }
  assert(!bad.length, bad.join('\n'));
});

check('the Duty board\'s unsaved ticks: Back does to them what a press on another nav entry does', async () => {
  const t = D.crew = await device('crew');
  await signIn(t, 'crewmanager', K.idOf('crew'));
  const tick = async (b) => { await t.pressEl('(function(){ var i = document.querySelector(\'.dt-tick[data-bus="' + b + '"]\'); return i ? (i.closest("label") || i) : null; })()', 'the tick of ' + b); await sleep(200); };
  const ticked = () => t.eval('Array.prototype.filter.call(document.querySelectorAll(".dt-tick"), function(i){ return i.checked; }).map(function(i){ return i.getAttribute("data-bus"); }).sort()');
  await go(t, 'duty');
  await t.waitFor('!!document.querySelector(".dt-picklist")', 15000, 'tonight\'s list');
  await tick('b-b-01'); await tick('b-b-02');
  await go(t, 'people');                                  // a press on another nav entry
  await go(t, 'duty');
  await t.waitFor('!!document.querySelector(".dt-picklist")', 8000, 'tonight\'s list again');
  const viaNav = await ticked();
  await tick('b-b-03');
  await t.back();                                         // Back: to People, where the person was before
  await t.waitFor('Router.current().id === "people"', 6000, 'People, by Back');
  await go(t, 'duty');
  await t.waitFor('!!document.querySelector(".dt-picklist")', 8000, 'tonight\'s list again');
  const viaBack = await ticked();
  assert(JSON.stringify(viaNav) === JSON.stringify(['b-b-01', 'b-b-02']), 'after a nav press the ticks were ' + JSON.stringify(viaNav));
  assert(JSON.stringify(viaBack) === JSON.stringify(['b-b-01', 'b-b-02', 'b-b-03']), 'after Back the ticks were ' + JSON.stringify(viaBack) + ' (a nav press kept them all)');
});

K.run({ independent: true });
