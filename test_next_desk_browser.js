/* Saathi Next: the desk (next/desk.js) in a real Chrome against the real server: what a person typed in its pane is not
 * thrown away without a word.
 *
 * The client sweep of 17 Dec, F6. On the office PC (owner, supervisor and office, from 1280px wide) a sheet is the
 * detail pane, and the list and the sidebar stay live beside it. A fill half typed there went, with no question, when
 * the supervisor clicked a fill row in the list or another place in the sidebar; and the browser's Back (Alt+Left, a
 * mouse's back button) left the app with it, because the desk keeps no history of its own. The phone's sheet asks first
 * ("Discard this?", kit.js requestClose). Now the pane asks the same, and the browser asks before the page is left.
 *
 * Pressed as the sweep pressed it: the supervisor at 1366x768, Fuel, "Log a fill", the litres typed; and the pane's own
 * "Back to ..." over a New job card opened from a bus, found beside it. A search is not typing (review, 19 Dec): with
 * one typed in "Which buses run tonight?" the list, the sidebar and Back go without a question. Each check signs in on a
 * fresh tab.
 *
 * And the desk with the keyboard alone (25 Dec 2026): what Tab has reached is pressed by Enter, also when a colleague's
 * change has been drawn in between, and whatever row is chosen.
 *
 * Run: node test_next_desk_browser.js
 * Env: NEXTDESK_PORT  the server's port (8977 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                     8800-8919). The fixture's old-style photo addresses carry it, so it is fixed before the server starts.
 *      CHROME_BIN     the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTDESK_ONLY  a pattern: only the checks whose name it matches run
 * The records are v2_real_records.js's (everything invented). The server is sync_server.py from this tree on a throwaway
 * database (v2_browser_kit.js); every login gets a random PIN there, read when it is typed and never printed.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. Two checks pass on the code
 * before it too and stay as guards: a form nothing was typed in goes without a question, and a tab whose person left the
 * device (another tab) reloads to the sign-in without one. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTDESK_PORT = process.env.NEXTDESK_PORT || '8977';
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const K = kit({ prefix: 'NEXTDESK', tag: 'desk', root: __dirname, pinUsers: ['u-sup'], fixture: RR.FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTDESK_PORT;
const DESK = { width: 1366, height: 768 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, fn, size) { CHECKS.push({ name, fn, size }); }

/* ---------- a signed-in tab ---------- */
async function fresh(uid, size) {
  const ctx = await browser.newContext({ viewport: size || DESK });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise (test_next_browser.js does the same) */
  await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ } }, ORIGIN);
  const p = await ctx.newPage();
  const errors = [], dialogs = [];
  p.on('pageerror', (e) => errors.push(e.message));
  /* The browser's own question before a page is left (beforeunload). The page is stopped until it is answered, so every
     one is written down and answered "stay": a check that expects none reads this list. */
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
  must(await p.evaluate(() => !!document.querySelector('.dk')) === !size, 'the supervisor at ' + (size ? size.width + ' wide is' : '1366x768 is not') + ' on the desk');
  /* gone if the page is left: Back past the app's first entry lands on about:blank, a new document */
  await p.evaluate(() => { window.__stay = 1; return true; });
  return { ctx, p, errors, dialogs };
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 5000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }

/* What the desk shows: the place lit in the sidebar, the sheet in the pane, what its form holds (the litres of a fill,
   the fault of a job card), the rows marked in the list, and the kit's question if one is up. */
function desk(p) {
  return p.evaluate(() => {
    const d = document.querySelector('.dk-detail .dk-d'), val = (id) => { const e = document.querySelector('.dk-detail #' + id); return e ? e.value : null; };
    const q = document.querySelector('.k-dialog'), txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : null);
    return { place: (document.querySelector('.dk-item.on') || { getAttribute: () => null }).getAttribute('data-args'),
      pane: d ? d.getAttribute('data-sheet') : txt(document.querySelector('.dk-detail')), lit: val('n4-lit'), fault: val('fl-nj-problem'),
      marked: Array.from(document.querySelectorAll('.dk-list .dk-sel')).map((r) => r.getAttribute('data-args')),
      asked: q ? { title: txt(q.querySelector('.k-dialog-t')), body: txt(q.querySelector('.k-dialog-m')), keep: txt(q.querySelector('[data-v="0"]')),
        go: txt(q.querySelector('[data-v="1"]')), danger: !!q.querySelector('[data-v="1"].k-dlg-danger') } : null };
  });
}
async function paneIs(p, name, ms) {
  await waitFor(p, (n) => { const d = document.querySelector('.dk-detail .dk-d'); return !!d && d.getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for "' + name + '" in the pane; the desk shows ' + json(await desk(p)));
}
const FILL = '.dk-list .k-row[data-act="n4Fill"]';
async function goFuel(p) {
  await p.click('.dk-side [data-act="dkGo"][data-args="fuel"]');
  await p.waitForSelector('.dk-list [data-act="n4FuelNew"]');
  await p.waitForSelector(FILL);
}
/* "Log a fill", and the litres typed as a person types them */
async function logFill(p, litres) {
  await p.click('.dk-list [data-act="n4FuelNew"]');
  await paneIs(p, 'fuelEntry');
  if (litres) await p.type('.dk-detail #n4-lit', litres);
}
/* the kit's question, asked in the phone's words, over the form it is about: a fill and the litres typed in it, unless
   `form` says which sheet, which of desk()'s fields and what to call it */
async function asked(p, what, typed, form) {
  const f = form || { sheet: 'fuelEntry', field: 'lit', said: typed + ' litres' };
  try { await p.waitForSelector('.k-dialog [data-v="0"]', { timeout: 4000 }); }
  catch (e) { throw new Error(what + ' with ' + f.said + ' typed did not ask first; the desk shows ' + json(await desk(p))); }
  await sleep(200);           // the question has drawn in
  const s = await desk(p);
  must(s.asked.title === 'Discard this?' && s.asked.body === 'What you typed will be lost.' && s.asked.keep === 'Keep editing' &&
    s.asked.go === 'Discard' && s.asked.danger, 'the question is not the phone\'s "Discard this?": ' + json(s.asked));
  must(s.pane === f.sheet && s[f.field] === typed, 'while it asks, the form and its ' + f.said + ' must stay in the pane: ' + json(s));
  return s;
}
async function answer(p, keep) {
  await p.click('.k-dialog [data-v="' + (keep ? 0 : 1) + '"]');
  await waitFor(p, () => !document.querySelector('.k-dialog'), null, 3000, 'the question did not go away when answered');
}
const fillArgs = (p) => p.evaluate((s) => document.querySelector(s).getAttribute('data-args'), FILL);

/* ================================================================= F6: another row, another place */

check('F6, desk 1366x768: a fill half typed, then a fill row in the list: the pane asks; Keep editing keeps the 55, Discard opens the row', async (t) => {
  const p = t.p;
  await goFuel(p);
  const row = await fillArgs(p);
  /* nothing typed: the row opens at once, nothing asked (guard) */
  await logFill(p, '');
  await p.click(FILL);
  await paneIs(p, 'fuelFill');
  must(!(await desk(p)).asked, 'a form nothing was typed in asked before another row took its place');

  await logFill(p, '55');
  await p.click(FILL);
  let s = await asked(p, 'a click on a fill row', '55');
  must(!s.marked.length, 'the row is marked while the form is still in the pane: ' + json(s));
  await answer(p, true);
  s = await desk(p);
  must(s.pane === 'fuelEntry' && s.lit === '55' && !s.marked.length && s.place === 'fuel', '"Keep editing" did not leave the form as it was: ' + json(s));

  await p.click(FILL);
  await asked(p, 'the fill row clicked again', '55');
  await answer(p, false);
  await paneIs(p, 'fuelFill');
  s = await desk(p);
  must(s.marked.length && s.marked.every((a) => a === row), '"Discard" opened the fill but did not mark its row ' + row + ': ' + json(s));
  noErrors(t);
});

check('F6, desk 1366x768: a fill half typed, then Buses in the sidebar: the pane asks; Keep editing stays on Fuel with the 66, Discard goes', async (t) => {
  const p = t.p;
  await goFuel(p);
  await logFill(p, '66');
  await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  await asked(p, 'a click on Buses in the sidebar', '66');
  await answer(p, true);
  let s = await desk(p);
  must(s.place === 'fuel' && s.pane === 'fuelEntry' && s.lit === '66', '"Keep editing" did not stay on Fuel with the form: ' + json(s));
  must(await p.$('.dk-list [data-act="n4FuelNew"]'), 'the list beside the form is no longer Fuel\'s');

  await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  await asked(p, 'Buses clicked again', '66');
  await answer(p, false);
  await waitFor(p, () => { const o = document.querySelector('.dk-item.on'); return !!o && o.getAttribute('data-args') === 'buses'; }, null, 5000,
    async () => '"Discard" did not go to Buses: ' + json(await desk(p)));
  s = await desk(p);
  must(s.pane === 'Nothing selected' && !s.asked, 'Buses opened with something in the pane: ' + json(s));
  noErrors(t);
});

/* The pane's own "Back to ..." above a sheet opened from inside it is that sheet's X on the phone, which asks when the
   sheet was typed in. Found beside F6: a New job card from a bus, its fault typed, went back to the bus with no question. */
check('F6, desk 1366x768: a New job card from a bus, its fault typed, then "Back to" the bus: the pane asks; Keep editing keeps the fault', async (t) => {
  const p = t.p, fault = 'Test fault: typed, then Back', form = { sheet: 'newJob', field: 'fault', said: 'a fault' };
  await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  await p.click('.dk-list [data-act="n4Bus"]');
  await paneIs(p, 'bus');
  await p.click('.dk-detail [data-act="n4NewJob"]');
  await paneIs(p, 'newJob');
  await p.type('.dk-detail #fl-nj-problem', fault);
  await p.click('.dk-detail .dk-back');
  await asked(p, 'the pane\'s "Back to" the bus', fault, form);
  await answer(p, true);
  let s = await desk(p);
  must(s.pane === 'newJob' && s.fault === fault, '"Keep editing" did not leave the New job card as it was: ' + json(s));
  await p.click('.dk-detail .dk-back');
  await asked(p, '"Back to" the bus clicked again', fault, form);
  await answer(p, false);
  await paneIs(p, 'bus');
  noErrors(t);
});

/* Review of F6, 19 Dec: a search box counted as typing, so after a search in "Which buses run tonight?" (it only narrows
   the list) every row, every place and a reload asked "Discard this?" with nothing typed to lose. */
check('F6, desk 1366x768: a search typed in "Which buses run tonight?" is not typing: the list, the sidebar and Back go without a question', async (t) => {
  const p = t.p;
  const nightList = async () => {
    await p.click('.dk-list [data-act="flList"]');
    await paneIs(p, 'nightList');
    const all = await p.evaluate(() => document.querySelectorAll('.dk-detail #fl-nl-rows [data-act="flTick"]').length);
    await p.type('.dk-detail #fl-nl-q', '0102');
    await waitFor(p, () => document.querySelectorAll('.dk-detail #fl-nl-rows [data-act="flTick"]').length === 1, null, 4000,
      async () => 'the search did not narrow tonight\'s buses (' + all + ') to XX00 RR 0102: ' + json(await desk(p)));
  };
  const noQuestion = async (what) => {
    await sleep(600);
    const s = await desk(p);
    must(!s.asked, what + ' asked ' + json(s.asked) + ' after a search, and nothing was typed');
    return s;
  };
  await p.click('.dk-side [data-act="dkGo"][data-args="tonight"]');
  await p.waitForSelector('.dk-list [data-act="flList"]');
  await nightList();
  /* the list's own button, pressed again: the sheet opens again, its search empty */
  await p.click('.dk-list [data-act="flList"]');
  let s = await noQuestion('"Which buses run tonight?" pressed again in the list');
  must(s.pane === 'nightList' && (await p.evaluate(() => document.querySelector('.dk-detail #fl-nl-q').value)) === '', 'the sheet did not open again: ' + json(s));
  /* another place in the sidebar */
  await nightList();
  await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
  s = await noQuestion('Buses in the sidebar');
  must(s.place === 'buses', 'Buses was not opened: ' + json(s));
  /* Back leaves the page without the browser asking */
  await p.click('.dk-side [data-act="dkGo"][data-args="tonight"]');
  await p.waitForSelector('.dk-list [data-act="flList"]');
  await nightList();
  await p.goBack();
  let at = '';
  for (let i = 0; i < 100; i++) {
    at = await p.evaluate(() => location.href).catch(() => '');
    if (at === 'about:blank') break;
    await sleep(100);
  }
  must(!t.dialogs.length, 'Back with only a search typed asked before leaving (the browser asked: ' + json(t.dialogs) + ')');
  must(at === 'about:blank', 'Back did not leave the page: it is at ' + at);
  noErrors(t);
});

/* ================================================================= F6: Back */

check('F6, desk 1366x768: with a fill half typed the browser asks before Back leaves the page; with nothing typed Back does not ask', async (t) => {
  const p = t.p;
  await goFuel(p);
  await logFill(p, '77');
  await p.goBack();
  for (let i = 0; i < 40 && !t.dialogs.length; i++) await sleep(100);
  must(t.dialogs.length === 1 && t.dialogs[0] === 'beforeunload', 'Back with 77 litres typed did not ask before leaving (the browser asked: ' + json(t.dialogs) + ')');
  await sleep(500);           // answered "stay" (fresh); the page goes on
  must(await p.evaluate(() => window.__stay === 1).catch(() => false), 'the page was left although the person chose to stay');
  const s = await desk(p);
  must(s.pane === 'fuelEntry' && s.lit === '77', 'after staying, the form and its 77 litres are not in the pane: ' + json(s));

  /* the form let go (Discard): nothing typed is left, and Back leaves without a question */
  await p.click(FILL);
  await asked(p, 'a click on a fill row', '77');
  await answer(p, false);
  await paneIs(p, 'fuelFill');
  await p.goBack();
  let at = '';
  for (let i = 0; i < 100; i++) {
    at = await p.evaluate(() => location.href).catch(() => '');
    if (at === 'about:blank') break;
    await sleep(100);
  }
  must(t.dialogs.length === 1, 'Back with nothing typed asked before leaving (the browser asked: ' + json(t.dialogs) + ')');
  must(at === 'about:blank', 'Back with nothing typed did not leave the page: it is at ' + at);
  noErrors(t);
});

/* A tab whose person is no longer the device's (signed out, or somebody else signed in, in another tab) reloads at once
   (next/session.js leaveDevice). That reload is the app's own, not the person leaving a form: it must not stop to ask. */
check('F6, desk 1366x768: a tab whose person left the device in another tab reloads to the sign-in without asking, a fill half typed', async (t) => {
  const p = t.p;
  await goFuel(p);
  await logFill(p, '88');
  const names = await p.evaluate(() => Sync.personNames);
  const other = await t.ctx.newPage();
  await other.goto(ORIGIN + '/health');
  await other.evaluate((n) => { n.forEach((k) => localStorage.removeItem(k)); return true; }, names);
  let back = false;
  for (let i = 0; i < 200 && !back; i++) {
    back = await p.evaluate(() => window.__stay === undefined && !!document.querySelector('.si')).catch(() => false);
    if (!back) await sleep(100);
  }
  must(!t.dialogs.length, 'the app\'s own reload asked before leaving (the browser asked: ' + json(t.dialogs) + ')');
  must(back, 'the tab did not reload to the sign-in: ' + json(await desk(p).catch(() => 'unreadable')));
});

/* ================================================================= the keyboard alone, while others work */

/* What a sync brings is drawn with new elements, and what Tab had reached went with the old ones: the focus fell to the
   page, and Enter did nothing. (The small rules' walk h, which leaves the mouse alone, stopped there 3 times in 60 on a busy
   machine, 25 Dec 2026.) So: Tab to a place, to a bus in the list and to a button of its page, each time a colleague's
   change is drawn before Enter comes, and each time Enter does what it says. */
async function reach(p, sel) {
  for (let i = 0; i < 150; i++) {
    await p.press('Tab');
    if (await p.evaluate((s) => !!document.activeElement && document.activeElement.matches(s), sel)) return;
  }
  throw new Error('150 times Tab did not reach ' + sel);
}
const BUS = RR.R.buses.b2;
let changes = 0;
/* a colleague's phone: a new bus in the fleet, and another name for the model of the one that is looked at */
async function colleague(p) {
  const post = (where, body, token) => fetch(ORIGIN + where, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: json(body) }).then((r) => r.json());
  const n = ++changes, at = Date.now() + 1, was = K.srvRec('buses', BUS);
  const put = (id, data) => ({ store: 'buses', id, updatedAt: at, data: Object.assign({}, data, { id, updatedAt: at }) });
  const said = await post('/push', { deviceId: 'desk-colleague', records: [put('b-kb-' + n, { regNo: 'XX00 KB 000' + n, model: 'Test Coach', status: 'active' }), put(BUS, Object.assign({}, was, { model: 'Test Model ' + n }))] },
    (await post('/auth/login', { userId: 'u-sup', pin: K.pinOf('u-sup') })).token);
  must(said.ok !== false && !(said.refused || []).length && K.srvRec('buses', 'b-kb-' + n), 'the server did not take the colleague\'s change: ' + json(said));
  await p.evaluate(() => { Sync.tick(); return true; });
}
/* Tab, and Tab again, until `sel` is reached; then the change comes and is drawn, and only then Enter. `done` tells that
   Enter did what it says. -> '' or what went wrong; the mouse then does it, for what comes after. */
async function enterAfter(p, what, sel, done, arg) {
  await reach(p, sel);
  await p.evaluate((s) => { document.querySelector(s).__old = 1; return true; }, sel);
  await colleague(p);
  await waitFor(p, (s) => { const e = document.querySelector(s); return !!e && !e.__old; }, sel, 15000, what + ': the colleague\'s change was never drawn');
  await p.press('Enter');
  try { await waitFor(p, done, arg, 4000, ''); return ''; }
  catch (e) {
    const on = await p.evaluate(() => { const a = document.activeElement; return a ? a.tagName + '.' + a.className : 'nothing'; });
    await p.click(sel);
    await waitFor(p, done, arg, 8000, what + ' does not open with the mouse either');
    return what + ': Enter did nothing; the focus is on ' + on;
  }
}
const inPane = (n) => { const d = document.querySelector('.dk-detail .dk-d'); return !!d && d.getAttribute('data-sheet') === n; };
const onTop = (n) => { const all = document.querySelectorAll('.k-sheet'), d = all[all.length - 1]; return !!d && d.getAttribute('data-sheet') === n; };

check('Keyboard, desk 1366x768: what Tab has reached is still reached when a colleague\'s change has been drawn: a place, a bus in the list and a button of its page open on Enter; after a click on a place the arrows move in its list', async (t) => {
  const p = t.p, wrong = [];
  wrong.push(await enterAfter(p, 'Buses in the sidebar', '.dk-side [data-act="dkGo"][data-args="buses"]', () => { const o = document.querySelector('.dk-item.on'); return !!o && o.getAttribute('data-args') === 'buses' && !!document.querySelector('.dk-list [data-act="n4Bus"]'); }));
  wrong.push(await enterAfter(p, 'a bus in the list', '.dk-list [data-act="n4Bus"][data-args="' + BUS + '"]', inPane, 'bus'));
  wrong.push(await enterAfter(p, 'New job card on its page', '.dk-detail [data-act="n4NewJob"]', inPane, 'newJob'));
  must(!wrong.join(''), wrong.filter(Boolean).join('\n'));

  /* A click leaves a focus that nobody sees. It is not kept: with it on the place that was clicked, the arrows, which are
     for the list, would do nothing. */
  const people = '.dk-side [data-act="dkGo"][data-args="people"]', buses = '.dk-side [data-act="dkGo"][data-args="buses"]';
  await p.click(people);
  await p.waitForSelector('.dk-list [data-act="n4Person"]');
  await p.evaluate((s) => { document.querySelector(s).__old = 1; return true; }, buses);
  await colleague(p);
  await waitFor(p, (s) => !document.querySelector(s).__old, buses, 15000, 'the colleague\'s change was never drawn');
  await p.press('ArrowDown');
  await waitFor(p, () => !!document.querySelector('.dk-list .dk-sel'), null, 4000, 'People was clicked, and Down chooses nothing in its list');
  noErrors(t);
});

/* With a row chosen every Enter in the list led into the pane, also on another row and on the buttons over the list. */
check('Keyboard, desk 1366x768: a place chosen with Enter leads into its list; the arrows choose a bus and Enter goes into its page; with a bus open Enter on another bus opens that one, and on Add bus the new bus', async (t) => {
  const p = t.p;
  const at = () => p.evaluate(() => { const a = document.activeElement; return { act: a.getAttribute('data-act'), args: a.getAttribute('data-args'), list: a.classList.contains('dk-list-body'), pane: !!a.closest('.dk-detail'), row: !!a.closest('.dk-list') && a.classList.contains('dk-sel') }; });
  const chosen = async (n, why) => {
    await waitFor(p, (i) => { const r = document.querySelectorAll('.dk-list [data-act="n4Bus"]'), d = document.querySelector('.dk-detail .dk-d'); return !!r[i] && r[i].classList.contains('dk-sel') && !!d && d.getAttribute('data-sheet') === 'bus'; }, n, 5000,
      async () => why + ': ' + json(await desk(p)) + ', the focus ' + json(await at()));
    return p.evaluate((i) => document.querySelectorAll('.dk-list [data-act="n4Bus"]')[i].getAttribute('data-args'), n);
  };
  await reach(p, '.dk-side [data-act="dkGo"][data-args="buses"]');
  await p.press('Enter');
  await waitFor(p, () => document.querySelectorAll('.dk-list [data-act="n4Bus"]').length > 3, null, 8000, 'Enter on Buses did not open them');
  must((await at()).list, 'Buses was chosen with Enter, and the focus is not on its list: ' + json(await at()));
  /* past what stands over the buses: On time, the map */
  for (let i = 0; i < 6 && !(await p.evaluate(() => document.querySelector('.dk-list [data-act="n4Bus"]').classList.contains('dk-sel'))); i++) { await p.press('ArrowDown'); await sleep(250); }
  await chosen(0, 'Down does not come to the first bus');
  await p.press('ArrowDown');
  await chosen(1, 'Down again does not choose the second');
  await p.press('Enter');
  must((await at()).pane, 'Enter on a chosen bus did not go into its page: ' + json(await at()));

  await p.click('.dk-list [data-act="n4Bus"]');          // the first one open again, by the mouse
  await chosen(0, 'a click does not open the first bus');
  await p.press('Tab');
  must((await at()).act === 'n4Bus' && !(await at()).row, 'Tab after a click on a bus is not on the next one: ' + json(await at()));
  await p.press('Enter');
  const second = await chosen(1, 'with a bus open, Enter on the next one does not open it');
  must((await at()).args === second && (await at()).row, 'the focus left the bus that was opened: ' + json(await at()));
  await p.press('ArrowDown');
  const third = await chosen(2, 'Down from the bus that has the focus does not choose the next');
  must((await at()).args === third, 'the arrows chose the next bus and left the focus behind: ' + json(await at()));
  await p.press('Enter');
  must((await at()).pane, 'Enter on the bus that is chosen and has the focus did not go into its page: ' + json(await at()));

  await reach(p, '.dk-list [data-args*="busAdd"]');
  await p.press('Enter');
  await waitFor(p, () => { const d = document.querySelector('.dk-detail .dk-d'); return !!d && d.getAttribute('data-sheet') === 'busAdd'; }, null, 5000, async () => 'with a bus open, Enter on Add bus does not open it: ' + json(await desk(p)) + ', the focus ' + json(await at()));
  noErrors(t);
});

/* The same in a window too narrow for the desk, where the app is drawn as on a phone: its tabs, its screen, its sheets. */
check('Keyboard, a window of 1000x700: a tab, a bus on the screen and a button of its sheet open on Enter when a colleague\'s change has been drawn', async (t) => {
  const p = t.p, wrong = [];
  wrong.push(await enterAfter(p, 'the Fleet tab', '[data-act="tab"][data-args="fleet"]', () => !!document.querySelector('#screen [data-act="n4Bus"]')));
  wrong.push(await enterAfter(p, 'a bus on the screen', '#screen [data-act="n4Bus"][data-args="' + BUS + '"]', onTop, 'bus'));
  wrong.push(await enterAfter(p, 'New job card on its sheet', '.k-sheet [data-act="n4NewJob"]', onTop, 'newJob'));
  must(!wrong.join(''), wrong.filter(Boolean).join('\n'));
  noErrors(t);
}, { width: 1000, height: 700 });

/* The sign-in fades for 280 ms, longer on a busy computer, with the app under it already there to be used; and then the
   focus went to the screen whatever had it by then, so that what Tab had reached was lost (the check above, red now and
   then on a busy machine). Here the Fleet tab has it at the moment the fading begins. */
check('Keyboard, a window of 1000x700, just signed in: what has the focus while the sign-in still fades keeps it', async (t) => {
  const p = t.p, tab = '[data-act="tab"][data-args="fleet"]';
  await p.evaluate(() => { Session.signOut(); return true; });
  await p.waitForSelector('.si-pad');
  await p.evaluate((s) => {
    const gate = document.getElementById('gate');
    new MutationObserver((l, me) => {
      if (!gate.classList.contains('fr-unlock-out')) return;
      me.disconnect();
      document.querySelector(s).focus();
      window.__had = !gate.hidden && document.activeElement === document.querySelector(s);
    }).observe(gate, { attributes: true });
    return true;
  }, tab);
  for (const d of K.pinOf('u-sup')) await p.press(d);        // on the keyboard, so what has the focus then is what Tab would have reached
  await waitFor(p, () => window.__had !== undefined && document.getElementById('gate').hidden, null, 60000, 'the sign-in did not go away');
  const on = await p.evaluate((s) => { const a = document.activeElement; return { had: window.__had, still: !!a && a.matches(s), on: a ? a.tagName + '.' + a.className : 'nothing' }; }, tab);
  must(on.had && on.still, 'the focus went to ' + on.on + ': ' + json(on));
  noErrors(t);
}, { width: 1000, height: 700 });

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTDESK_ONLY || new RegExp(process.env.NEXTDESK_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh('u-sup', c.size);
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
