/* Saathi Next: the job card (next/screens/jobcard.js), in a real Chrome against the real server.
 *
 * The client sweep of 17 Dec found the job card letting people down in ways only a browser shows:
 *   F7  On the desk (the supervisor at 1366x768), New job card > "Who is on it?" > Done left Save grey, saying "Choose
 *       the bus and write what is wrong" over a form that had both. The desk draws a sheet again, onto a new element,
 *       when the one above it closes (desk.js showTop), and the form's footer writer still held the first element.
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
  deskNew: 'b-u2-1', phoneNew: 'b-u2-2'
};
const REG = {
  deskNew: 'XX00 RR 0201', phoneNew: 'XX00 RR 0202'
};
const FIXTURE = '\n# ---- test_next_jobcard.js: a bus for each check ----\n' +
  'for bid, reg in ' + JSON.stringify(Object.keys(BUS).map((k) => [BUS[k], REG[k]])) + ':\n' +
  '    rec("buses", bid, {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 100000})\n';

const K = kit({ prefix: 'NEXTJOB', tag: 'job', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: RR.FIXTURE + FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTJOB_PORT;
const PHONE = { width: 360, height: 640 }, DESK = { width: 1366, height: 768 };
const MECH = { m1: 'u-m1', m2: 'u-m2' };       // the demo mechanics (sync_server.py seed_users)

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
