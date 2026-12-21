/* Saathi Next: a bus's job history (next/sheets/jobhistory.js), in a real Chrome against the real server.
 *
 * The gaps sweep (A3): the bus sheet's History stopped at the bus's five newest job cards and nothing led to the rest,
 * though saathi-next-ui.md 7.4.2 promises "See all {n}" to a sheet. Now it does, and this suite presses it as a person
 * would, on the two ways the app is held:
 *   phone   the bus is the first sheet and Job history the second; a card tapped there takes Job history's place (the
 *           kit's two sheets, saathi-next-ui.md section 4), and closing the card is back on the bus, in the app. A search
 *           typed into Job history is not typing in a form: its X closes it without "Discard this?", and the search is
 *           there again when the sheet is opened again. In Hindi at 360px every row keeps its badge in the row.
 *   desk    the bus, Job history and the card are entries in the pane, each with "Back to" the one under it; Back from
 *           the card draws Job history again with its search, and Back from Job history does not ask either.
 * Each check signs in on a fresh tab.
 *
 * Run: node test_next_jobhistory_browser.js
 * Env: NEXTJH_PORT     the server's port (8979 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                      8800-8919). The fixture's old-style photo addresses carry it, so it is fixed before the server starts.
 *      CHROME_BIN      the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTJH_ONLY     a pattern: only the checks whose name it matches run
 * The records are v2_real_records.js's (everything invented), plus one bus of this suite's own with seven job cards, so
 * no other suite's counts move. The server is sync_server.py from this tree on a throwaway database (v2_browser_kit.js);
 * every login gets a random PIN there, read when it is typed and never printed.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTJH_PORT = process.env.NEXTJH_PORT || '8979';
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

/* the suite's own bus: seven cards, the newest first, one with a fault nobody else has ("drum") */
const BUS = 'b-r-jh', REG = 'XX00 JH 0207';
const CARDS = ['j-jh-1', 'j-jh-2', 'j-jh-3', 'j-jh-4', 'j-jh-5', 'j-jh-6', 'j-jh-7'];
const FIXTURE = RR.FIXTURE + `
# ---- job history (gaps sweep A3): a bus with more job cards than the bus sheet's five ----
rec("buses", "${BUS}", {"regNo": "${REG}", "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 300000,
    "lastServiceOdo": 295000, "lastServiceDate": now - 40 * DAY, "serviceIntervalKm": 10000})
for i, cid in enumerate(${JSON.stringify(CARDS)}):
    fault = "Test history: brake drum scored" if cid == "j-jh-4" else "Test history fault %d" % (i + 1)
    # a card is closed with its four photos, or the server will not take it (the photo gate)
    done = {"completeAt": now - (i + 1) * DAY + HOUR, "closedAt": now - (i + 1) * DAY + HOUR, "closedBy": "u-m1", "labourHours": 1,
            "beforePhotos": [PHOTO("${RR.R.photos[0]}"), PHOTO("${RR.R.photos[1]}")],
            "afterPhotos": [PHOTO("${RR.R.photos[2]}"), PHOTO("${RR.R.photos[3]}")]} if i >= 4 else {}
    card(cid, "${BUS}", fault, "done" if i >= 4 else "open", i + 1, assignees=[{"userId": "u-m1", "task": "Engine"}], assignedTo="u-m1", **done)
`;
const K = kit({ prefix: 'NEXTJH', tag: 'jh', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTJH_PORT;
const PHONE = { width: 390, height: 844 }, NARROW = { width: 360, height: 740 }, DESK = { width: 1366, height: 768 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, fn) { CHECKS.push({ name, fn }); }

/* ---------- a signed-in tab ---------- */
async function fresh(uid, viewport, lang) {
  const ctx = await browser.newContext({ viewport });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise (test_next_browser.js does the same) */
  await ctx.addInitScript((o) => {
    try { localStorage.setItem('v2SyncUrl', o.u); if (o.lang) localStorage.setItem('nextLang', o.lang); } catch (e) { /* none */ }
  }, { u: ORIGIN, lang: lang || null });
  const p = await ctx.newPage();
  const errors = [], dialogs = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('dialog', (d) => { dialogs.push(d.type()); d.dismiss().catch(() => {}); });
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
  /* gone if the page is left: a Back past the app's first entry lands on about:blank, a new document */
  await p.evaluate(() => { window.__stay = 1; return true; });
  return { ctx, p, errors, dialogs };
}
async function stayed(p) {
  try { return await p.evaluate(() => window.__stay === 1 && typeof Kit !== 'undefined'); } catch (e) { return false; }
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 5000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }

/* what the phone shows: the sheets, innermost last, and Job history's search, count and rows if it is open */
function phone(p) {
  return p.evaluate(() => {
    const jh = document.querySelector('.k-sheet[data-sheet="jobHistory"]');
    const q = jh && jh.querySelector('#jh-q'), n = jh && jh.querySelector('.n4-count');
    return {
      sheets: Array.from(document.querySelectorAll('.k-sheet')).map((e) => e.getAttribute('data-sheet')),
      titles: Array.from(document.querySelectorAll('.k-sheet .k-sheet-title')).map((e) => e.textContent.trim()),
      dialog: !!document.querySelector('.k-dialog'),
      q: q ? q.value : null, count: n ? n.textContent : null, focus: document.activeElement ? document.activeElement.id : null,
      rows: jh ? Array.from(jh.querySelectorAll('#jh-list [data-act="jhOpen"]')).map((r) => r.getAttribute('data-args')) : []
    };
  });
}
async function waitTop(p, name, ms) {
  await waitFor(p, (n) => { const s = document.querySelectorAll('.k-sheet'); return s.length > 0 && s[s.length - 1].getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for the sheet "' + name + '" on top; the phone shows ' + json(await phone(p).catch(() => 'nothing (the page was left)')));
}
async function openBusPhone(p) {
  await p.evaluate((b) => { App.sheet('bus', { id: b }); return true; }, BUS);
  await waitTop(p, 'bus');
  await p.waitForSelector('.k-sheet[data-sheet="bus"] [data-control="bus-jobs-all"]', { timeout: 8000 })
    .catch(async () => { throw new Error('the bus sheet has no "See all" row; its History says ' + json(await p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet[data-sheet="bus"] .k-row-title')).map((e) => e.textContent)))); });
}
async function typeSearch(p, scope, text) {
  await p.click(scope + ' #jh-q');
  await p.type(scope + ' #jh-q', text);
}

/* ================================================================= phone */

check('phone: See all on a bus opens its job history as the second sheet, every card in it, newest first', async (t) => {
  const p = t.p;
  await openBusPhone(p);
  const row = await p.evaluate(() => {
    const r = document.querySelector('.k-sheet[data-sheet="bus"] [data-control="bus-jobs-all"]');
    return { title: r.querySelector('.k-row-title').textContent, five: document.querySelectorAll('.k-sheet[data-sheet="bus"] [data-act="n4Job"]').length };
  });
  must(row.title === 'See all 7' && row.five === 5, 'the bus sheet\'s History: ' + json(row));
  await p.click('.k-sheet[data-sheet="bus"] [data-control="bus-jobs-all"]');
  await waitTop(p, 'jobHistory');
  await p.waitForSelector('.k-sheet[data-sheet="jobHistory"] #jh-list');
  const s = await phone(p);
  must(json(s.sheets) === json(['bus', 'jobHistory']), 'Job history is not the second sheet over the bus: ' + json(s.sheets));
  must(s.titles[1] === 'Job cards of ' + REG, 'its title is ' + json(s.titles[1]));
  must(s.count === '7 job cards' && json(s.rows) === json(CARDS), 'the count and the rows: ' + json(s));
  noErrors(t);
});

check('phone: a search keeps its focus and narrows the list; the X then closes Job history without asking, and it comes back searched', async (t) => {
  const p = t.p;
  await openBusPhone(p);
  await p.click('.k-sheet[data-sheet="bus"] [data-control="bus-jobs-all"]');
  await waitTop(p, 'jobHistory');
  await p.waitForSelector('.k-sheet[data-sheet="jobHistory"] #jh-list');
  await typeSearch(p, '.k-sheet[data-sheet="jobHistory"]', 'drum');
  await waitFor(p, () => { const n = document.querySelector('.k-sheet[data-sheet="jobHistory"] .n4-count'); return !!n && n.textContent === '1 of 7 match'; }, null, 4000,
    async () => 'typing "drum" did not narrow the list: ' + json(await phone(p)));
  let s = await phone(p);
  must(json(s.rows) === json(['j-jh-4']) && s.focus === 'jh-q', 'after typing, the rows and the focus: ' + json(s));
  await p.click('.k-sheet[data-sheet="jobHistory"] .k-close');
  await sleep(400);
  s = await phone(p);
  must(!s.dialog, 'closing Job history after a search asked "Discard this?": a search is not something typed into a form');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="jobHistory"]'), null, 4000, 'Job history did not close');
  await waitTop(p, 'bus');
  await p.click('.k-sheet[data-sheet="bus"] [data-control="bus-jobs-all"]');
  await waitTop(p, 'jobHistory');
  await p.waitForSelector('.k-sheet[data-sheet="jobHistory"] .n4-count');
  s = await phone(p);
  must(s.q === 'drum' && s.count === '1 of 7 match' && json(s.rows) === json(['j-jh-4']), 'opened again, Job history forgot its search: ' + json(s));
  must(await stayed(p), 'the page was left');
  noErrors(t);
});

check('phone: a card tapped in Job history takes its place (two sheets), and closing the card is back on the bus, in the app', async (t) => {
  const p = t.p;
  await openBusPhone(p);
  await p.click('.k-sheet[data-sheet="bus"] [data-control="bus-jobs-all"]');
  await waitTop(p, 'jobHistory');
  await p.waitForSelector('.k-sheet[data-sheet="jobHistory"] [data-act="jhOpen"][data-args="j-jh-2"]');
  await p.click('.k-sheet[data-sheet="jobHistory"] [data-act="jhOpen"][data-args="j-jh-2"]');
  await waitTop(p, 'job');
  let s = await phone(p);
  must(json(s.sheets) === json(['bus', 'job']), 'the card did not take Job history\'s place: ' + json(s.sheets));
  must(/Test history fault 2/.test(await p.evaluate(() => document.querySelector('.k-sheet[data-sheet="job"]').textContent)), 'the sheet on top is not the card tapped');
  await p.click('.k-sheet[data-sheet="job"] .k-close');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="job"]'), null, 5000, 'the card did not close');
  await sleep(700);           // the close's Back, and a Back too many, have landed by now
  s = await phone(p);
  must(json(s.sheets) === json(['bus']), 'closing the card should leave the bus: ' + json(s.sheets));
  must(await stayed(p), 'closing the card left the app');
  noErrors(t);
});

check('phone, Hindi at 360px: Job history is in Hindi and every row keeps its fault, its badge and its chevron inside it', async (t) => {
  const p = t.p;
  await openBusPhone(p);
  await p.click('.k-sheet[data-sheet="bus"] [data-control="bus-jobs-all"]');
  await waitTop(p, 'jobHistory');
  await p.waitForSelector('.k-sheet[data-sheet="jobHistory"] #jh-list');
  const m = await p.evaluate(() => {
    const sh = document.querySelector('.k-sheet[data-sheet="jobHistory"]');
    return {
      title: sh.querySelector('.k-sheet-title').textContent.trim(), count: sh.querySelector('.n4-count').textContent,
      rows: Array.from(sh.querySelectorAll('#jh-list .k-row')).map((r) => {
        const box = r.getBoundingClientRect(), b = r.querySelector('.k-badge').getBoundingClientRect(), c = r.querySelector('.k-chev').getBoundingClientRect();
        return { badge: r.querySelector('.k-badge').textContent, over: r.scrollWidth - r.clientWidth, titleW: Math.round(r.querySelector('.k-row-title').getBoundingClientRect().width),
          badgeIn: b.left >= box.left && b.right <= box.right, chevIn: c.right <= box.right };
      })
    };
  });
  must(m.title === REG + ' के जॉब कार्ड' && m.count === '7 जॉब कार्ड', 'the title and the count are not Hindi: ' + json([m.title, m.count]));
  must(m.rows.length === 7 && m.rows.every((r) => /^(यार्ड में|जाँच बाकी)$/.test(r.badge)), 'the badges: ' + json(m.rows.map((r) => r.badge)));
  const bad = m.rows.filter((r) => r.over > 0 || !r.badgeIn || !r.chevIn || r.titleW < 120);
  must(!bad.length, 'at 360px a row overflows, or cuts its badge or chevron, or leaves the fault under 120px: ' + json(bad));
  console.log('        (measured at 360px, Hindi: the fault gets ' + Math.min.apply(null, m.rows.map((r) => r.titleW)) + ' to ' + Math.max.apply(null, m.rows.map((r) => r.titleW)) + 'px)');
  noErrors(t);
});

/* ================================================================= desk */

async function desk(p) {
  return p.evaluate(() => {
    const d = document.querySelector('.dk-detail .dk-d'), q = d && d.querySelector('#jh-q'), n = d && d.querySelector('.n4-count');
    const back = document.querySelector('.dk-detail .dk-back');
    return { pane: d ? d.getAttribute('data-sheet') : null, back: back ? back.textContent.trim() : null, dialog: !!document.querySelector('.k-dialog'),
      q: q ? q.value : null, count: n ? n.textContent : null, focus: document.activeElement ? document.activeElement.id : null,
      rows: d ? Array.from(d.querySelectorAll('#jh-list [data-act="jhOpen"]')).map((r) => r.getAttribute('data-args')) : [] };
  });
}
async function paneIs(p, name, ms) {
  await waitFor(p, (n) => { const d = document.querySelector('.dk-detail .dk-d'); return !!d && d.getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for "' + name + '" in the pane; the desk shows ' + json(await desk(p)));
}

check('desk 1366x768: bus, Job history, a card, each with "Back to" the one under it; Back draws Job history again with its search, and neither Back asks', async (t) => {
  const p = t.p;
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the supervisor at 1366x768 is not on the desk');
  await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  await p.waitForSelector('.dk-list [data-act="n4Bus"][data-args="' + BUS + '"]');
  await p.click('.dk-list [data-act="n4Bus"][data-args="' + BUS + '"]');
  await paneIs(p, 'bus');
  await p.click('.dk-detail [data-control="bus-jobs-all"]');
  await paneIs(p, 'jobHistory');
  await p.waitForSelector('.dk-detail #jh-list');
  let s = await desk(p);
  must(s.back === 'Back to ' + REG && s.count === '7 job cards' && json(s.rows) === json(CARDS), 'Job history in the pane: ' + json(s));
  await typeSearch(p, '.dk-detail', 'drum');
  await waitFor(p, () => { const n = document.querySelector('.dk-detail .n4-count'); return !!n && n.textContent === '1 of 7 match'; }, null, 4000,
    async () => 'typing "drum" in the pane did not narrow the list: ' + json(await desk(p)));
  s = await desk(p);
  must(s.focus === 'jh-q' && json(s.rows) === json(['j-jh-4']), 'after typing, the focus and the rows: ' + json(s));
  await p.click('.dk-detail [data-act="jhOpen"][data-args="j-jh-4"]');
  await paneIs(p, 'job');
  s = await desk(p);
  must(s.back === 'Back to Job cards of ' + REG, 'the card\'s Back says ' + json(s.back));
  await p.click('.dk-detail .dk-back');
  await paneIs(p, 'jobHistory');
  await p.waitForSelector('.dk-detail .n4-count');
  s = await desk(p);
  must(!s.dialog && s.q === 'drum' && s.count === '1 of 7 match' && json(s.rows) === json(['j-jh-4']), 'Back to Job history: ' + json(s));
  await p.click('.dk-detail .dk-back');
  await sleep(400);
  s = await desk(p);
  must(!s.dialog, 'Back from Job history asked "Discard this?" about a search');
  await paneIs(p, 'bus');
  must(!t.dialogs.length, 'the browser asked before leaving: ' + json(t.dialogs));
  must(await stayed(p), 'the page was left');
  noErrors(t);
});

const SETUP = {
  'phone, Hindi at 360px': ['u-sup', NARROW, 'hi'],
  'desk 1366x768': ['u-sup', DESK, null]
};
async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTJH_ONLY || new RegExp(process.env.NEXTJH_ONLY).test(x.name))) {
      const key = Object.keys(SETUP).filter((k) => c.name.indexOf(k) === 0)[0];
      const how = key ? SETUP[key] : ['u-owner', PHONE, null];
      let t = null;
      try {
        t = await fresh(how[0], how[1], how[2]);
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
