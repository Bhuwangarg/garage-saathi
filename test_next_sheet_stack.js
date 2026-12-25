/* Saathi Next: the kit's two sheets, in a real Chrome against the real server (next/kit.js openSheet, closeEntry).
 *
 * The client sweep of 17 Dec found two ways the stack let people down, both reproduced in a browser:
 *   F2, F3  The kit holds two sheets, and a third takes the second's place (saathi-next-ui.md section 4, "replaces the
 *           second sheet's content"). It swapped only the body and the title: the footer, the sub-line, the sheet's
 *           name, its "ask before closing" and its onClose stayed the old sheet's. A job card opened from a bus kept
 *           "Close the job" under "Away for repair" and under the labour hours, so neither could be finished; a person
 *           opened from a bus gave a note, a document or an edit no Save at all; a picker opened third never resolved
 *           when closed.
 *   F5      Every sheet pushes one history entry and a close goes Back once. A picker's close queues that Back, and a
 *           sheet opened in the same tick (the next picker, the note for the person picked) pushed its entry before the
 *           Back ran, which then took the new entry away. Closing or saving that sheet went Back past the app's first
 *           page: the person was thrown out of the app (crew manager, "Write what was said" on a review with two crew;
 *           owner, Add a person with a bus and a seat, whose save was then never sent).
 * The review of 19 Dec found more:
 *           A search typed in a second sheet counted as typing, so a third sheet over it, its X or a picker's asked
 *           "Discard this?" with nothing typed (the owner's "Fit, remove or send out" on a part, a tyre searched for).
 *           The phone's Back while "Discard this?" was up went past it to the sheet, which asked again: two questions,
 *           one over the other. It now answers the question as Escape does, Keep editing, and every entry stays.
 *           A sheet dragged by its grab or its head never moved, so it never closed by a drag; and the pointer the drag
 *           took at the press took a mouse's click with it, so the job card's Edit, in its head, did nothing.
 *
 * The kit's own rules are checked first, in the live app with sheets the check opens itself; then each path the sweep
 * reported, pressed as a person presses it: the away form and the labour hours on a job card opened from a bus, a note
 * on a person opened from a bus, the crew manager's review note, the owner's Add a person, and the New job card's
 * "Open it" (L3: a close and an open one timer apart). Each check signs in on a fresh tab at 390x844, the phone layout.
 *
 * Run: node test_next_sheet_stack.js
 * Env: NEXTSTACK_PORT  the server's port (8974 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                      8800-8919). The fixture's old-style photo addresses carry it, so it is fixed before the server starts.
 *      CHROME_BIN      the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTSTACK_ONLY  a pattern: only the checks whose name it matches run (as OVERLAY_ONLY in test_ui_overlay.js)
 * The records are v2_real_records.js's (everything invented), plus a crew manager login. The server is sync_server.py
 * from this tree on a throwaway database (v2_browser_kit.js); every login gets a random PIN there, read when it is
 * typed and never printed.
 *
 * Each claim was broken once, alone, and watched go red. On the code before these changes every F2, F3 and F5 check
 * fails: the crew manager's note and the owner's Add a person leave the app for about:blank. Three pass there too and
 * stay as guards: a medium sheet's reach, Back one sheet at a time, and L3, whose close and open are a timer apart (in
 * this Chromium the Back lands first; nothing makes it, and with this change nothing needs it to). Two Backs taken as
 * one is simulated (history.back wrapped), not seen in a browser: see that check. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTSTACK_PORT = process.env.NEXTSTACK_PORT || '8974';
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const { R } = RR;
/* Two tyres fitted from one part in the store, for the pieces of a part searched as the second sheet. Invented. */
const PIECES = `
rec("parts", "p-r-tyre", {"name": "Test Tyre 295/80", "partNo": "TEST-TY-1", "qty": 4, "unit": "pc", "unitCost": 18000, "reorderLevel": 2, "category": "Test"})
for cid, serial, pos in [("cp-r-1", "TEST-JK-2041", "Front left"), ("cp-r-2", "TEST-MR-3307", "Front right")]:
    rec("components", cid, {"kind": "tyre", "label": "Tyre " + pos, "serial": serial, "partId": "p-r-tyre", "state": "in-service",
        "busId": "${R.buses.b1}", "position": pos, "installedAt": now - 30 * DAY})
`;
const K = kit({ prefix: 'NEXTSTACK', tag: 'stack', root: __dirname, pinUsers: ['u-owner', 'u-sup'],
  fixture: RR.FIXTURE + '\nmake_user("cm", "Test Crew Manager", "crewmanager")\n' + PIECES, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTSTACK_PORT;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, fn) { CHECKS.push({ name, fn }); }

/* ---------- a signed-in tab ---------- */
async function fresh(uid) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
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
  /* gone if the page is left: a Back past the app's first entry lands on about:blank, a new document */
  await p.evaluate(() => { window.__stay = 1; window.__base = JSON.stringify(history.state); return true; });
  return { ctx, p, errors };
}
async function stayed(p) {
  try { return await p.evaluate(() => window.__stay === 1 && typeof Kit !== 'undefined'); } catch (e) { return false; }
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 5000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}

/* the sheets on the page, innermost last: what a person sees of each */
function sheets(p) {
  return p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet')).map((e) => ({
    name: e.getAttribute('data-sheet'), id: e.getAttribute('aria-labelledby'),
    title: ((e.querySelector('.k-sheet-title') || {}).textContent || '').trim(),
    sub: e.querySelector('.k-sheet-sub') ? e.querySelector('.k-sheet-sub').textContent.trim() : null,
    acts: Array.from(e.querySelectorAll('.k-sheet-act [data-act]')).map((b) => b.getAttribute('data-act')),
    head: Array.from(e.querySelectorAll('.k-sheet-head [data-act]')).map((b) => b.getAttribute('data-act'))
  })));
}
async function topSheet(p) { const s = await sheets(p); return s[s.length - 1] || null; }
async function waitTop(p, name, ms) {
  await waitFor(p, (n) => { const s = document.querySelectorAll('.k-sheet'); return s.length > 0 && s[s.length - 1].getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for the sheet "' + name + '" on top; the sheets are ' + json(await sheets(p).catch(() => 'unreadable (the page was left)')));
}
/* the top sheet's history entry is the current one: what the phone's Back takes away next */
async function ownsEntry(p, name, ms) {
  await waitFor(p, (n) => { const s = document.querySelectorAll('.k-sheet'), t = s[s.length - 1];
    return !!t && t.getAttribute('data-sheet') === n && !!history.state && history.state.kitSheet === t.getAttribute('aria-labelledby'); }, name, ms || 3000,
  async () => 'the sheet "' + name + '" is open but the current history entry is not its own (history.state ' +
    (await p.evaluate(() => JSON.stringify(history.state)).catch(() => '?')) + '): closing it goes Back past it');
}
/* close the top sheet with its X; Discard if it asks. Then the page must still be the app, at its first entry. */
async function closeTopAndStay(p, name, discard) {
  await p.click('.k-sheet[data-sheet="' + name + '"] .k-close');
  if (discard) { await p.waitForSelector('.k-dialog [data-v="1"]'); await p.click('.k-dialog [data-v="1"]'); }
  await waitFor(p, (n) => !document.querySelector('.k-sheet[data-sheet="' + n + '"]'), name, 5000, 'the sheet "' + name + '" did not close');
  await sleep(700);           // the close's Back, and a Back too many, have landed by now
  must(await stayed(p), 'closing "' + name + '" left the app: the page is ' + (await p.evaluate(() => location.href).catch(() => '?')));
}
async function atFirstEntry(p) {
  const st = await p.evaluate(() => ({ now: JSON.stringify(history.state), base: window.__base, n: document.querySelectorAll('.k-sheet').length }));
  must(st.n === 0 && st.now === st.base, 'with every sheet closed the app should be on its first entry (' + st.base + '), and is on ' + st.now + ' with ' + st.n + ' sheet(s)');
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }
/* the innermost sheet, whatever it calls itself: a check about close rules must not stop at a wrong name */
async function topSel(p) {
  await p.evaluate(() => { const s = document.querySelectorAll('.k-sheet');
    s.forEach((x, i) => { if (i === s.length - 1) x.setAttribute('data-test-top', '1'); else x.removeAttribute('data-test-top'); }); return s.length; });
  return '.k-sheet[data-test-top="1"]';
}

/* ================================================================= the kit's rules, with sheets the check opens */

check('a third sheet takes the second\'s place whole: title, sub, name and buttons are its own, nothing of the one it replaced', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__log = [];
    const btn = (act, label) => Kit.button({ label: label, act: act, kind: 'primary' });
    window.__a = Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>', actions: [btn('aGo', 'A go')], onClose: () => window.__log.push('A closed') });
    window.__b = Kit.sheet.open({ name: 'tB', title: 'Sheet B', sub: 'B sub', body: '<input id="b-in" aria-label="b">', actions: [btn('bGo', 'B go')],
      confirmClose: { title: 'B asks', body: 'b', ok: 'B ok', cancel: 'B keep' }, onClose: () => window.__log.push('B closed') });
    window.__b.el.addEventListener('input', () => window.__log.push('B heard input'));
    return true;
  });
  await p.type('.k-sheet[data-sheet="tB"] #b-in', 'typed in B');
  must((await p.evaluate(() => window.__log)).indexOf('B heard input') >= 0, 'B\'s own listener did not hear typing in B');
  await p.evaluate(() => { window.__log = []; window.__c = Kit.sheet.open({ name: 'tC', title: 'Sheet C', sub: 'C sub', body: '<input id="c-in" aria-label="c"><p>c</p>',
    actions: [Kit.button({ label: 'C go', act: 'cGo', kind: 'primary' })], onClose: () => window.__log.push('C closed') }); return true; });
  /* B holds typing, so taking its place asks first, in B's own words as closing B does (checked on its own below) */
  await waitFor(p, () => !!document.querySelector('.k-dialog-t'), null, 3000, 'replacing B, which holds typing, did not ask');
  must((await p.evaluate(() => document.querySelector('.k-dialog-t').textContent)) === 'B asks', 'replacing B asked in other words than closing B');
  await answer(p, 1);
  await waitTop(p, 'tC', 3000);
  const s = await sheets(p);
  must(s.length === 2, 'two sheets at most: ' + s.length);
  const top = s[1];
  must(top.name === 'tC', 'the sheet\'s name is still the replaced one\'s: ' + json(top.name));
  must(top.title === 'Sheet C' && top.sub === 'C sub', 'title and sub-line: ' + json([top.title, top.sub]));
  must(json(top.acts) === json(['cGo']), 'the buttons under it are not its own: ' + json(top.acts));
  must(!(await p.$('[data-act="bGo"]')) && !(await p.$('#b-in')), 'something of the replaced sheet is still on the page');
  must(json(await p.evaluate(() => window.__log)) === json(['B closed']), 'the replaced sheet\'s onClose runs once, when it is replaced: ' + json(await p.evaluate(() => window.__log)));
  /* what the replaced sheet left behind cannot reach what took its place: a listener on its element, a late redraw */
  await p.type('.k-sheet[data-sheet="tC"] #c-in', 'typed in C');
  await p.evaluate(() => { window.__b.update('<p id="stale">a late redraw of B</p>'); return true; });
  must(!(await p.$('.k-sheet #stale')), 'a late redraw through the replaced sheet\'s handle drew over the new sheet');
  must((await p.evaluate(() => window.__log)).indexOf('B heard input') < 0, 'typing in the new sheet reached a listener of the replaced one');
  /* and a late close through it (a save of B's that lands now) closes nothing it did not open */
  await p.evaluate(() => { window.__b.close(); return true; });
  await sleep(400);
  must((await topSheet(p) || {}).name === 'tC', 'a late close through the replaced sheet\'s handle closed the sheet that took its place');
  noErrors(t);
});

check('a third sheet brings its own close rules: the replaced sheet\'s question and onClose stay behind', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__log = [];
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<p>b</p>', confirmClose: { title: 'B asks', body: 'b', ok: 'B ok', cancel: 'B keep' }, onClose: () => window.__log.push('B closed') });
    Kit.sheet.open({ name: 'tC', title: 'Sheet C', body: '<p>c</p>', onClose: () => window.__log.push('C closed') });
    return true;
  });
  /* B opened with confirmClose, which counts as typed from the start: taking its place asks B's question first */
  await waitFor(p, () => !!document.querySelector('.k-dialog-t'), null, 3000, 'replacing B, which opened with confirmClose, did not ask');
  must((await p.evaluate(() => document.querySelector('.k-dialog-t').textContent)) === 'B asks', 'replacing B asked in other words than closing B');
  await answer(p, 1);
  await waitTop(p, 'tC', 3000);
  /* C typed nothing and asked for nothing: it closes at once, and only its own onClose runs then */
  await p.click((await topSel(p)) + ' .k-close');
  await sleep(250);
  must(!(await p.$('.k-dialog')), 'closing C asked the replaced sheet\'s question: ' + json(await p.evaluate(() => (document.querySelector('.k-dialog-t') || {}).textContent)));
  await waitFor(p, () => (window.__log || []).indexOf('C closed') >= 0, null, 3000, 'C\'s onClose never ran');
  must(json(await p.evaluate(() => window.__log)) === json(['B closed', 'C closed']), 'onClose calls: ' + json(await p.evaluate(() => window.__log)));
  /* the other way round: a third that asks before closing asks in its own words, typed into or not */
  await p.evaluate(() => {
    Kit.sheet.open({ name: 'tB2', title: 'Sheet B2', body: '<p>b2</p>' });
    Kit.sheet.open({ name: 'tD', title: 'Sheet D', body: '<p>d</p>', confirmClose: { title: 'D asks', body: 'd', ok: 'D ok', cancel: 'D keep' } });
    return true;
  });
  await p.click((await topSel(p)) + ' .k-close');
  await waitFor(p, () => !!document.querySelector('.k-dialog-t'), null, 3000, 'closing D did not ask, and D opened with confirmClose');
  must((await p.evaluate(() => document.querySelector('.k-dialog-t').textContent)) === 'D asks', 'D asks in its own words');
  await p.click('.k-dialog [data-v="1"]');
  await waitFor(p, () => document.querySelectorAll('.k-sheet').length === 1, null, 3000, 'D did not close');
  noErrors(t);
});

/* A PICKER IS THE ONE SHEET THAT STANDS ON TWO OTHERS (Kit.openSheet): it is a question about the second sheet, and taking its
   place threw away what was typed there or asked to. Until the insurance pages came it did take it; the three checks that
   said so (this one, and the two about typing below) say the new rule. Any other third sheet still takes the second's place. */
check('a picker over two sheets stands on both and resolves when it is closed, and a picker replaced by another sheet resolves at once', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__got = 'pending';
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<p>b</p>' });
    Kit.picker({ title: 'Pick one', items: [{ id: 'x', title: 'Thing X' }] }).then((it) => { window.__got = it; });
    return true;
  });
  await waitTop(p, 'picker', 4000);
  must(json(await names(p)) === json(['tA', 'tB', 'picker']), 'the picker does not stand on both: ' + json(await names(p)));
  await waitFor(p, () => { const r = document.querySelector('.k-sheet[data-sheet="picker"] .k-sheet-title').getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && !!e.closest('.k-sheet[data-sheet="picker"]'); }, null, 3000, 'the picker is not the sheet on top on the page');
  await p.click((await topSel(p)) + ' .k-close');
  await waitFor(p, () => window.__got !== 'pending', null, 3000, 'the picker\'s promise was left hanging after its sheet closed');
  must((await p.evaluate(() => window.__got)) === null, 'a closed picker resolves null');
  await waitTop(p, 'tB', 3000);
  await p.evaluate(() => { Kit.sheet.close(); return true; });
  await waitTop(p, 'tA', 3000);
  await p.evaluate(() => { Kit.sheet.close(); return true; });
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 3000, 'sheet A did not close');
  /* a picker as the second sheet, and a third opened over it (not by the person: a picker is a question) */
  await p.evaluate(() => {
    window.__got = 'pending';
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.picker({ title: 'Pick one', items: [{ id: 'x', title: 'Thing X' }] }).then((it) => { window.__got = it; });
    Kit.sheet.open({ name: 'tE', title: 'Sheet E', body: '<p>e</p>' });
    return true;
  });
  await waitFor(p, () => window.__got !== 'pending', null, 1000, 'a picker whose sheet was taken by another one never resolved');
  must((await p.evaluate(() => window.__got)) === null, 'the replaced picker resolves null');
  noErrors(t);
});

/* the question on the page now, and the button that destroys */
function asked(p) {
  return p.evaluate(() => {
    const d = document.querySelector('.k-dialog');
    if (!d) return null;
    const tx = (s) => ((d.querySelector(s) || {}).textContent || '').trim();
    return { title: tx('.k-dialog-t'), body: tx('.k-dialog-m'), keep: tx('[data-v="0"]'), ok: tx('[data-v="1"]'),
      danger: !!d.querySelector('[data-v="1"].k-dlg-danger') };
  });
}
async function askedKitWords(p, what) {
  await waitFor(p, () => !!document.querySelector('.k-dialog-t'), null, 3000,
    async () => what + ' without asking: the sheets are ' + json(await sheets(p)));
  const a = await asked(p);
  const w = await p.evaluate(() => ({ title: W.t('kitDiscardTitle'), body: W.t('kitDiscardMsg'), keep: W.t('kitKeepEditing'), ok: W.t('kitDiscard'), danger: true }));
  must(json(a) === json(w), 'the question is not the one closing asks: ' + json(a) + ', not ' + json(w));
}
async function answer(p, v) {
  await p.click('.k-dialog [data-v="' + v + '"]');
  await waitFor(p, () => !document.querySelector('.k-dialog'), null, 3000,
    async () => 'the question did not go when answered, or another came straight after it: ' + json(await asked(p)));
}
const names = async (p) => (await sheets(p)).map((s) => s.name);
const valueOf = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.value : null; }, sel);

check('a third sheet over a second with typing asks first, as closing it does: Keep editing keeps the second and opens nothing, Discard replaces it', async (t) => {
  /* 18 Dec: the replacement took what was typed in the second sheet without a word, where closing it asks */
  const p = t.p;
  await p.evaluate(() => {
    window.__log = [];
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<input id="b-in" aria-label="b">', onClose: () => window.__log.push('B closed') });
    return true;
  });
  await p.type('.k-sheet[data-sheet="tB"] #b-in', 'typed in B');
  const third = () => p.evaluate(() => {
    window.__log = [];
    window.__got = Kit.sheet.open({ name: 'tC', title: 'Sheet C', body: '<p id="c-body">c</p>', actions: [Kit.button({ label: 'C go', act: 'cGo', kind: 'primary' })],
      onOpen: (h) => window.__log.push('C opened as ' + h.el.getAttribute('data-sheet')), onClose: () => window.__log.push('C closed') });
    return true;
  });
  await third();
  await askedKitWords(p, 'a third sheet took the place of a second with typing');
  must(json(await names(p)) === json(['tA', 'tB']), 'while it asks, something has already replaced the second sheet: ' + json(await names(p)));
  must((await p.evaluate(() => window.__got)) === null, 'the open handed back a handle while nothing was open yet');
  await answer(p, 0);                                            // Keep editing
  await sleep(350);
  must(json(await names(p)) === json(['tA', 'tB']), 'Keep editing did not keep the second sheet: ' + json(await names(p)));
  must((await valueOf(p, '.k-sheet[data-sheet="tB"] #b-in')) === 'typed in B', 'Keep editing: what was typed in the second sheet is gone');
  must(!(await p.$('#c-body')), 'Keep editing opened the third sheet');
  must(json(await p.evaluate(() => window.__log)) === json(['C closed']), 'Keep editing: the sheet that never opened is told through its onClose, and the kept one is not closed: ' + json(await p.evaluate(() => window.__log)));
  await ownsEntry(p, 'tB');
  must(!(await p.$('.k-dialog')), 'a question is still up');
  /* asked again, Discard: the third takes the second's place, and the kit hands it its handle (onOpen) */
  await third();
  await askedKitWords(p, 'asked a second time, the third sheet came');
  await answer(p, 1);
  await waitTop(p, 'tC', 3000);
  const s = await sheets(p);
  must(json(s.map((x) => x.name)) === json(['tA', 'tC']) && json(s[1].acts) === json(['cGo']), 'Discard: the sheets are ' + json(s));
  must(!(await p.$('#b-in')), 'Discard: the second sheet\'s field is still on the page');
  must(json(await p.evaluate(() => window.__log)) === json(['B closed', 'C opened as tC']), 'Discard: ' + json(await p.evaluate(() => window.__log)));
  await ownsEntry(p, 'tC');
  /* what was typed went with B: C typed nothing and closes at once */
  await closeTopAndStay(p, 'tC');
  noErrors(t);
});

check('a second sheet with a field but nothing typed in it is replaced at once, with no question', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__log = [];
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<input id="b-in" aria-label="b">', onClose: () => window.__log.push('B closed') });
    window.__got = !!Kit.sheet.open({ name: 'tC', title: 'Sheet C', body: '<p>c</p>' });
    return true;
  });
  must(await p.evaluate(() => window.__got), 'the open of a third over an untyped second handed back no handle');
  await waitTop(p, 'tC', 1000);
  await sleep(300);
  must(!(await p.$('.k-dialog')), 'replacing a second sheet with nothing typed asked: ' + json(await asked(p)));
  must(json(await p.evaluate(() => window.__log)) === json(['B closed']), 'onClose calls: ' + json(await p.evaluate(() => window.__log)));
  noErrors(t);
});

/* Review of the question above, 19 Dec: every `input` in a sheet counted as typing, so a second sheet whose only typing
   was in its own search box asked "Discard this?" before every row tapped in it, and its X and a picker's X asked after
   any search. A search box (Kit.search) only narrows a list: it is not typing. */
check('a search typed in a second sheet is not typing: a third takes its place, and a sheet or a picker searched in closes, without a question', async (t) => {
  const p = t.p;
  const noQuestion = async (what) => {
    await sleep(400);
    must(!(await p.$('.k-dialog')), what + ' asked ' + json(await asked(p)) + ' after a search, and nothing was typed');
  };
  const searched = '<p>a list</p>';
  await p.evaluate((h) => {
    window.__log = [];
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: Kit.search({ id: 'b-q', placeholder: 'Find' }) + h, onClose: () => window.__log.push('B closed') });
    return true;
  }, searched);
  await p.type('.k-sheet[data-sheet="tB"] #b-q', 'brake');
  must((await valueOf(p, '.k-sheet[data-sheet="tB"] #b-q')) === 'brake', 'the search box did not take the typing');
  await p.evaluate((h) => { window.__got = !!Kit.sheet.open({ name: 'tC', title: 'Sheet C', body: Kit.search({ id: 'c-q', placeholder: 'Find' }) + h }); return true; }, searched);
  await noQuestion('a third sheet over a second searched in');
  await waitTop(p, 'tC', 2000);
  must(json(await names(p)) === json(['tA', 'tC']) && (await p.evaluate(() => window.__got)), 'the third did not take the second\'s place at once: ' + json(await names(p)));
  must(json(await p.evaluate(() => window.__log)) === json(['B closed']), 'onClose calls: ' + json(await p.evaluate(() => window.__log)));
  await p.type('.k-sheet[data-sheet="tC"] #c-q', 'pad');
  await p.click('.k-sheet[data-sheet="tC"] .k-close');
  await noQuestion('the X of a sheet searched in');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="tC"]'), null, 3000, 'the sheet searched in did not close');
  /* the kit's own picker: its search, then its X; it resolves null as a closed picker does */
  await p.evaluate(() => { window.__got = 'pending'; Kit.picker({ title: 'Pick one', search: true, items: [{ id: 'x', title: 'Thing X' }, { id: 'y', title: 'Thing Y' }] }).then((it) => { window.__got = it; }); return true; });
  await waitTop(p, 'picker', 3000);
  await p.type('.k-sheet[data-sheet="picker"] #k-picker-q', 'thing y');
  await p.click('.k-sheet[data-sheet="picker"] .k-close');
  await noQuestion('the X of a picker searched in');
  await waitFor(p, () => window.__got !== 'pending', null, 3000, 'the picker searched in did not close');
  must((await p.evaluate(() => window.__got)) === null, 'a closed picker resolves null');
  noErrors(t);
});

check('a picker asked for over a second sheet with typing opens at once and asks nothing: it picks, and what was typed stands under it', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__log = [];
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<input id="b-in" aria-label="b">', onClose: () => window.__log.push('B closed') });
    return true;
  });
  await p.type('.k-sheet[data-sheet="tB"] #b-in', 'typed in B');
  const pick = () => p.evaluate(() => { window.__got = 'pending'; Kit.picker({ title: 'Pick one', search: true, items: [{ id: 'x', title: 'Thing X' }, { id: 'y', title: 'Thing Y' }] }).then((it) => { window.__got = it; }); return true; });
  const stands = async (what) => {
    must(!(await p.$('.k-dialog')), what + ' asked ' + json(await asked(p)));
    must((await valueOf(p, '.k-sheet[data-sheet="tB"] #b-in')) === 'typed in B' && !(await p.evaluate(() => window.__log.length)), what + ': the second sheet is not as it was');
  };
  await pick();
  await waitTop(p, 'picker', 3000);
  await stands('a picker over a second sheet with typing');
  await p.click('.k-sheet[data-sheet="picker"] .k-close');
  await waitFor(p, () => window.__got !== 'pending', null, 3000, 'the picker\'s X left its promise hanging');
  must((await p.evaluate(() => window.__got)) === null, 'a closed picker resolves null');
  await waitTop(p, 'tB', 3000);
  await stands('closing the picker');
  await pick();
  await waitTop(p, 'picker', 3000);
  await p.type('.k-sheet[data-sheet="picker"] #k-picker-q', 'thing y');
  await waitFor(p, () => document.querySelectorAll('.k-sheet[data-sheet="picker"] [data-act="pick"]').length === 1, null, 3000, 'the picker\'s search did not narrow the list');
  await p.click('.k-sheet[data-sheet="picker"] [data-act="pick"][data-args="y"]');
  await waitFor(p, () => window.__got !== 'pending', null, 3000, 'picking in a picker over two sheets resolved nothing');
  must(json(await p.evaluate(() => window.__got)) === json({ id: 'y', title: 'Thing Y' }), 'the pick: ' + json(await p.evaluate(() => window.__got)));
  await waitTop(p, 'tB', 3000);
  await stands('the pick');
  /* and the typing is still typing: closing the second sheet asks */
  await p.click('.k-sheet[data-sheet="tB"] .k-close');
  await askedKitWords(p, 'closing the second sheet after a pick');
  await answer(p, 1);
  await waitTop(p, 'tA', 3000);
  noErrors(t);
});

check('Discard is asked once: the replaced sheet\'s onClose may open a sheet itself (routes.js routeStop), and the sheet asked for still ends on top', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__log = [];
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<input id="b-in" aria-label="b">', onClose: () => {
      window.__log.push('B closed');
      Kit.sheet.open({ name: 'tR', title: 'Sheet R', body: '<p>r</p>', onClose: () => window.__log.push('R closed') });
    } });
    return true;
  });
  await p.type('.k-sheet[data-sheet="tB"] #b-in', 'typed in B');
  await p.evaluate(() => { Kit.sheet.open({ name: 'tC', title: 'Sheet C', body: '<p>c</p>' }); return true; });
  await askedKitWords(p, 'a third sheet took the place of a second with typing');
  await answer(p, 1);
  await waitTop(p, 'tC', 3000);
  await sleep(400);
  must(!(await p.$('.k-dialog')), 'after Discard another question came: ' + json(await asked(p)));
  must(json(await names(p)) === json(['tA', 'tC']), 'the sheets: ' + json(await names(p)));
  must(json(await p.evaluate(() => window.__log)) === json(['B closed', 'R closed']), 'onClose calls: ' + json(await p.evaluate(() => window.__log)));
  noErrors(t);
});

check('a medium second sheet grows to keep all of what replaced it in reach', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', detent: 'medium', body: Kit.group({ rows: [Kit.row({ title: 'one row' })] }) });
    return true;
  });
  await sleep(400);
  const rows = [];
  for (let i = 0; i < 9; i++) rows.push('<div class="k-group"><div class="k-row"><span class="k-row-main"><span class="k-row-title">Row ' + i + '</span></span></div></div>');
  await p.evaluate((h) => { Kit.sheet.open({ name: 'tF', title: 'Sheet F', detent: 'medium', body: h + '<p id="last-row">the last row</p>' }); return true; }, rows.join(''));
  await sleep(400);
  const r = await p.evaluate(() => {
    const all = document.querySelectorAll('.k-sheet'), s = all[all.length - 1], b = s.querySelector('.k-sheet-body');
    b.scrollTop = 1e6;
    return { bottom: Math.round(document.getElementById('last-row').getBoundingClientRect().bottom), vh: innerHeight, transform: s.style.transform };
  });
  must(r.bottom <= r.vh, 'the replaced medium sheet\'s last row ends at ' + r.bottom + 'px, below the ' + r.vh + 'px window (' + r.transform + ')');
  noErrors(t);
});

check('a sheet opened in the tick a picker resolves keeps its own history entry, and closing it stays in the app', async (t) => {
  /* busmap.js linkGps and crew.js crPickBus are this shape: picker, then the next sheet in its .then */
  const p = t.p;
  await p.evaluate(() => { Kit.picker({ title: 'Pick one', items: [{ id: 'x', title: 'Thing X' }] }).then((it) => { if (it) Kit.sheet.open({ name: 'tAfter', title: 'After the pick', body: '<p>after</p>' }); }); return true; });
  await p.click('.k-sheet[data-sheet="picker"] [data-act="pick"]');
  await waitTop(p, 'tAfter');
  await ownsEntry(p, 'tAfter');
  await closeTopAndStay(p, 'tAfter');
  await atFirstEntry(p);
  noErrors(t);
});

check('two sheets closed and one opened in the same tick: the new one keeps its entry, and Back still closes it', async (t) => {
  /* app.js closeSheets and crew.js closeAll close both sheets at once; a sheet can open before either Back has landed */
  const p = t.p;
  await p.evaluate(() => { Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' }); Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<p>b</p>' }); return true; });
  await sleep(300);
  await p.evaluate(() => { Kit.sheet.close(); Kit.sheet.close(); Kit.sheet.open({ name: 'tG', title: 'Sheet G', body: '<p>g</p>' }); return true; });
  await waitTop(p, 'tG');
  await ownsEntry(p, 'tG');
  await waitFor(p, () => document.querySelectorAll('.k-sheet').length === 1, null, 3000, 'sheets A and B did not close');
  /* the phone's Back now closes G, and only G */
  await p.evaluate(() => { history.back(); return true; });
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 3000, 'Back did not close the sheet opened after the two closed');
  await sleep(500);
  must(await stayed(p), 'Back left the app');
  await atFirstEntry(p);
  noErrors(t);
});

check('if the browser takes two Backs as one, the kit stops waiting for the second and the next sheet gets its entry', async (t) => {
  /* Simulated, not measured: the tests' Chromium lands each Back on its own (checked above), and the office's Chrome
     109 is not here to ask. history.back is wrapped so that the Backs of one tick go as one history.go(-n), one popstate. */
  const p = t.p;
  await p.evaluate(() => { Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' }); Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<p>b</p>' }); return true; });
  await ownsEntry(p, 'tB');
  await p.evaluate(() => {
    let owed = 0;
    history.back = function () { if (!owed++) Promise.resolve().then(() => { const n = owed; owed = 0; history.go(-n); }); };
    Kit.sheet.close(); Kit.sheet.close();
    return true;
  });
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 3000, 'the two sheets did not close');
  await sleep(500);
  must(await stayed(p), 'the two closes left the app');
  await atFirstEntry(p);
  await p.evaluate(() => { delete history.back; Kit.sheet.open({ name: 'tH', title: 'Sheet H', body: '<p>h</p>' }); return true; });
  await ownsEntry(p, 'tH');
  /* and the phone's Back closes it: a kit still counting a Back that never came would take this one for it */
  await p.evaluate(() => { history.back(); return true; });
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 3000, 'Back did not close the sheet: the kit took it for the Back it was still waiting for');
  await sleep(500);
  must(await stayed(p), 'Back left the app');
  await atFirstEntry(p);
  noErrors(t);
});

check('Back still closes one sheet at a time, and a sheet with typing asks first and keeps its entry when kept', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<input id="a-in" aria-label="a">' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<p>b</p>' });
    return true;
  });
  await ownsEntry(p, 'tB');
  await p.evaluate(() => { history.back(); return true; });
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="tB"]'), null, 3000, 'Back did not close the top sheet');
  await ownsEntry(p, 'tA');
  await p.type('.k-sheet[data-sheet="tA"] #a-in', 'typed');
  await p.evaluate(() => { history.back(); return true; });
  await waitFor(p, () => !!document.querySelector('.k-dialog-t'), null, 3000, 'Back on a sheet with typing did not ask');
  await p.click('.k-dialog [data-v="0"]');                       // Keep editing
  await ownsEntry(p, 'tA');
  await closeTopAndStay(p, 'tA', true);
  await atFirstEntry(p);
  noErrors(t);
});

/* Review, 19 Dec: Escape while "Discard this?" is up answers it Keep editing (the question hears the key first), but the
   phone's Back went past the question to the sheet under it, which asked again: a second question over the first.
   Counts every question put on the page, so one that came and went between two looks is still seen. */
async function countQuestions(p) {
  await p.evaluate(() => {
    window.__most = document.querySelectorAll('.k-dialog').length;
    new MutationObserver(() => { window.__most = Math.max(window.__most, document.querySelectorAll('.k-dialog').length); })
      .observe(document.body, { childList: true });
    return true;
  });
}
async function backAnswersKeep(p, what) {
  await p.evaluate(() => { history.back(); return true; });
  await waitFor(p, () => !document.querySelector('.k-dialog'), null, 3000, async () => 'Back while ' + what + ' was up did not answer it: ' +
    (await p.evaluate(() => document.querySelectorAll('.k-dialog').length)) + ' question(s) are up, the newest ' + json(await asked(p)));
  must((await p.evaluate(() => window.__most)) === 1, 'Back while ' + what + ' was up put a second question over it');
}

check('Back while "Discard this?" is up answers it as Escape does, Keep editing: never a second question, and the sheets keep their typing and their entries', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__log = [];
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<input id="b-in" aria-label="b">', onClose: () => window.__log.push('B closed') });
    return true;
  });
  await p.type('.k-sheet[data-sheet="tB"] #b-in', 'typed in B');
  await countQuestions(p);
  const kept = async (what) => {
    await sleep(300);
    must(json(await names(p)) === json(['tA', 'tB']) && (await valueOf(p, '.k-sheet[data-sheet="tB"] #b-in')) === 'typed in B',
      what + ': the second sheet and what was typed in it are not as they were: ' + json(await names(p)));
    await ownsEntry(p, 'tB');
  };
  /* the question a third sheet asks: Back keeps the second, and the third never opens and is told so */
  await p.evaluate(() => { Kit.sheet.open({ name: 'tC', title: 'Sheet C', body: '<p id="c-body">c</p>', onClose: () => window.__log.push('C closed') }); return true; });
  await askedKitWords(p, 'a third sheet took the place of a second with typing');
  await backAnswersKeep(p, 'the third sheet\'s question');
  await kept('Back on the third sheet\'s question');
  must(!(await p.$('#c-body')) && json(await p.evaluate(() => window.__log)) === json(['C closed']), 'Back on the third sheet\'s question: ' + json(await p.evaluate(() => window.__log)));
  /* the question the X asks */
  await p.click('.k-sheet[data-sheet="tB"] .k-close');
  await askedKitWords(p, 'the X of a sheet with typing');
  await backAnswersKeep(p, 'the X\'s question');
  await kept('Back on the X\'s question');
  /* the question Back asks, and a second Back: the entry under the sheet's own goes back too, so there are still two */
  await p.evaluate(() => { history.back(); return true; });
  await askedKitWords(p, 'Back on a sheet with typing');
  await backAnswersKeep(p, 'the question Back asked');
  await kept('a second Back on the question Back asked');
  must(json(await p.evaluate(() => window.__log)) === json(['C closed']), 'a sheet was closed: ' + json(await p.evaluate(() => window.__log)));
  /* each sheet still has its own entry: Back, Discard, closes B; Back closes A; and the app is on its first entry */
  await p.evaluate(() => { history.back(); return true; });
  await askedKitWords(p, 'Back on a sheet with typing, after the questions');
  await answer(p, 1);
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="tB"]'), null, 3000, 'Discard did not close the second sheet');
  await ownsEntry(p, 'tA');
  await p.evaluate(() => { history.back(); return true; });
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 3000, 'Back did not close the first sheet');
  await sleep(500);
  must(await stayed(p), 'Back left the app');
  await atFirstEntry(p);
  noErrors(t);
});

/* Review, 19 Dec: a sheet dragged by its grab or its head never moved, so dragging down never closed it. The kit took
   the pointer onto the sheet's element at the press, and only the grab and the head hear its moves. saathi-next-ui.md
   section 4: the sheet follows the finger down and the scrim fades with it; let go past a quarter of its height, or
   fast, it closes; otherwise it snaps back. Pressed with the mouse (next_cdp.js mouse) and with a finger (touch). */
async function dragDown(p, sel, how, dy, steps, ms) {
  const at = await p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect();
    return { x: Math.round(r.left + Math.min(60, r.width / 3)), y: Math.round(r.top + r.height / 2) }; }, sel);
  const hand = how === 'touch'
    ? { down: () => p.touch.start(at.x, at.y), move: (y) => p.touch.move(at.x, y), up: () => p.touch.end() }
    : { down: async () => { await p.mouse.move(at.x, at.y); await p.mouse.down(); }, move: (y) => p.mouse.move(at.x, y), up: () => p.mouse.up() };
  await hand.down();
  let mid = null;
  for (let i = 1; i <= steps; i++) {
    await hand.move(at.y + Math.round(dy * i / steps));
    await sleep(ms);
    /* halfway: where the sheet is drawn, and how much of the scrim is left */
    if (i === Math.ceil(steps / 2)) mid = await p.evaluate(() => {
      const s = document.querySelectorAll('.k-sheet'), sc = document.querySelectorAll('.k-scrim:not(.k-scrim-d)');
      const m = /translateY\((-?[\d.]+)px\)/.exec(s[s.length - 1].style.transform || '');
      return { y: m ? Number(m[1]) : 0, scrim: Number(getComputedStyle(sc[sc.length - 1]).opacity) };
    });
  }
  await hand.up();
  return mid;
}
/* the top sheet as it rests: where it is drawn, and its scrim (a scrim gone with the sheet still open hides nothing) */
const atRest = (p) => p.evaluate(() => {
  const s = document.querySelectorAll('.k-sheet'), sc = document.querySelectorAll('.k-scrim:not(.k-scrim-d)');
  return { open: s.length, transform: s.length ? getComputedStyle(s[s.length - 1]).transform : null, scrim: sc.length ? Number(getComputedStyle(sc[sc.length - 1]).opacity) : null };
});

check('a sheet dragged down by its head or its grab follows the finger and closes, mouse or finger; a short slow drag and a click on the head leave it as it was', async (t) => {
  const p = t.p;
  const open = async (name) => {
    await p.evaluate((n) => { window.__closed = window.__closed || {}; Kit.sheet.open({ name: n, title: 'Sheet ' + n, body: '<p>x</p>', onClose: () => { window.__closed[n] = (window.__closed[n] || 0) + 1; } }); return true; }, name);
    await waitTop(p, name);
    await ownsEntry(p, name);
    await sleep(500);                                             // at rest
  };
  const shut = async (name, what) => {
    await waitFor(p, (n) => !document.querySelector('.k-sheet[data-sheet="' + n + '"]'), name, 3000, async () => what + ' did not close the sheet: ' + json(await atRest(p)));
    await waitFor(p, (n) => (window.__closed || {})[n] === 1, name, 3000, what + ': the sheet\'s onClose did not run once');
    await sleep(400);
    must(await stayed(p), what + ' left the app');
    await atFirstEntry(p);
  };
  /* slowly (0.25px a millisecond) and far: 400px, past a quarter of the sheet */
  for (const [how, handle] of [['mouse', '.k-sheet-head'], ['touch', '.k-grab'], ['touch', '.k-sheet-head'], ['mouse', '.k-grab']]) {
    const name = 'd-' + how + handle.replace(/\W/g, '');
    await open(name);
    const mid = await dragDown(p, '.k-sheet[data-sheet="' + name + '"] ' + handle, how, 400, 20, 80);
    must(mid && mid.y >= 150 && mid.y <= 250 && mid.scrim < 0.9,
      'dragged 200px down by its ' + handle + ' with the ' + how + ', the sheet is drawn ' + json(mid) + ': it does not follow, or its scrim does not fade');
    await shut(name, 'a slow drag of 400px by its ' + handle + ' with the ' + how);
  }
  /* fast and short: a flick of 150px, under a quarter of the sheet, closes it by its speed */
  await open('d-flick');
  await dragDown(p, '.k-sheet[data-sheet="d-flick"] .k-sheet-head', 'touch', 150, 2, 16);
  await shut('d-flick', 'a flick of 150px');
  /* short and slow: it goes back where it rests, its scrim as it was, its entry its own. 3px a step, so two steps that
     land one frame apart on a busy machine are still slow (0.2px a millisecond) */
  await open('d-short');
  const before = await atRest(p);
  const mid = await dragDown(p, '.k-sheet[data-sheet="d-short"] .k-sheet-head', 'mouse', 60, 20, 60);
  must(mid && mid.y > 20, 'dragged 30px, the sheet did not follow: ' + json(mid));
  await sleep(700);
  must(json(await atRest(p)) === json(before), 'a short slow drag did not leave the sheet as it rested: ' + json(await atRest(p)) + ', not ' + json(before));
  await ownsEntry(p, 'd-short');
  /* a click on its head is not a drag */
  await p.click('.k-sheet[data-sheet="d-short"] .k-sheet-title');
  await sleep(600);
  must(json(await atRest(p)) === json(before), 'a click on the head moved the sheet or its scrim: ' + json(await atRest(p)));
  await closeTopAndStay(p, 'd-short');
  must((await p.evaluate(() => window.__closed['d-short'])) === 1, 'the X did not close it once');
  noErrors(t);
});

check('a sheet with typing dragged down asks first: Keep editing puts it back as it rested, its scrim and its entry too; Discard closes it', async (t) => {
  const p = t.p;
  await p.evaluate(() => { window.__closed = 0; Kit.sheet.open({ name: 'd-typed', title: 'Typed', body: '<input id="d-in" aria-label="d">', onClose: () => { window.__closed++; } }); return true; });
  await waitTop(p, 'd-typed');
  await sleep(500);
  const before = await atRest(p);
  await p.type('.k-sheet[data-sheet="d-typed"] #d-in', 'typed');
  await dragDown(p, '.k-sheet[data-sheet="d-typed"] .k-sheet-head', 'mouse', 400, 20, 80);
  await askedKitWords(p, 'a sheet with typing dragged down');
  await answer(p, 0);                                            // Keep editing
  await sleep(700);
  must(json(await atRest(p)) === json(before), 'Keep editing did not put the sheet back as it rested: ' + json(await atRest(p)) + ', not ' + json(before));
  must((await valueOf(p, '.k-sheet[data-sheet="d-typed"] #d-in')) === 'typed', 'Keep editing: what was typed is gone');
  await ownsEntry(p, 'd-typed');
  await dragDown(p, '.k-sheet[data-sheet="d-typed"] .k-grab', 'touch', 400, 20, 80);
  await askedKitWords(p, 'dragged down again');
  await answer(p, 1);                                            // Discard
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 3000, 'Discard did not close the dragged sheet');
  await waitFor(p, () => window.__closed === 1, null, 3000, 'the onClose of the sheet discarded did not run once');
  await sleep(400);
  must(await stayed(p), 'the drag left the app');
  await atFirstEntry(p);
  noErrors(t);
});

/* ================================================================= the paths the sweep reported */

check('F2: a job card opened from a bus: "Away for repair" brings its own Save, and saves', async (t) => {
  const p = t.p;
  await p.evaluate((b) => { App.sheet('bus', { id: b }); return true; }, R.buses.b1);
  await p.click('.k-sheet[data-sheet="bus"] [data-act="n4Job"][data-args="' + R.cards.open + '"]');
  await waitTop(p, 'job');
  await p.click('.k-sheet[data-sheet="job"] [data-act="jAway"]');
  await waitTop(p, 'jobAway', 4000);
  const top = await topSheet(p);
  must(json(top.acts) === json(['awSave']), 'the away form\'s buttons are ' + json(top.acts) + ', not its Save');
  must(top.sub === R.regs.b1, 'its sub-line is ' + json(top.sub));
  must(top.head.indexOf('jEdit') < 0, 'the job card\'s Edit is still in the head');
  await p.type('.k-sheet[data-sheet="jobAway"] #fl-aw-where', 'Test Workshop City');
  await p.click('.k-sheet[data-sheet="jobAway"] [data-act="awSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="jobAway"]'), null, 8000, 'the away form did not close after Save');
  const card = await p.evaluate((id) => DB.get('jobcards', id), R.cards.open);
  must(card && card.outside === true && card.outsideCity === 'Test Workshop City', 'the card on the phone: ' + json(card && { outside: card.outside, outsideCity: card.outsideCity }));
  await K.srvWait('the card away, on the server', () => { const c = K.srvRec('jobcards', R.cards.open); return c && c.outside === true && c.outsideCity === 'Test Workshop City'; }, 30000);
  must(await stayed(p), 'saving left the app');
  noErrors(t);
});

check('F2: a job card opened from a bus: "Close the job" asks the labour hours, and its Close closes the card', async (t) => {
  const p = t.p;
  await p.evaluate((b) => { App.sheet('bus', { id: b }); return true; }, R.buses.b2);
  await p.click('.k-sheet[data-sheet="bus"] [data-act="n4Job"][data-args="' + R.cards.hours + '"]');
  await waitTop(p, 'job');
  await p.click('.k-sheet[data-sheet="job"] [data-act="jClose"]');
  await waitTop(p, 'jobHours', 4000);
  const top = await topSheet(p);
  must(json(top.acts) === json(['hrClose']), 'the labour hours\' buttons are ' + json(top.acts) + ', not its Close');
  await p.click('.k-sheet[data-sheet="jobHours"] [data-act="hrClose"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="jobHours"]'), null, 8000, 'the labour hours did not close after Close');
  await K.srvWait('the card closed, with its hours, on the server', () => { const c = K.srvRec('jobcards', R.cards.hours); return c && c.status === 'done' && Number(c.labourHours) > 0; }, 30000);
  must(await stayed(p), 'closing the card left the app');
  noErrors(t);
});

check('F2: a photo added to a job card is saved at once, so neither "Need a part" over the card nor closing the card asks first', async (t) => {
  /* The kit asks before a sheet with typing closes, and before a third sheet takes its place. A photo is not typing:
     the card saves it the moment it is chosen (jobcard.js wireJob), and Discard would have discarded nothing. */
  const p = t.p;
  const card = async () => {
    await p.click('.k-sheet[data-sheet="bus"] [data-act="n4Job"][data-args="' + R.cards.open + '"]');
    await waitTop(p, 'job');
  };
  /* a choice in the file box, as Chrome hands it over: the files, then `input` and `change`, both bubbling (what a real
     choice fires, read with a real one on the tests' Chromium; the office's Chrome 109 is not measured) */
  const photo = async () => {
    const was = await p.evaluate((id) => DB.get('jobcards', id).then((c) => (c.beforePhotos || []).length), R.cards.open);
    await p.evaluate(() => new Promise((res) => {
      const c = document.createElement('canvas'); c.width = 40; c.height = 30;
      c.getContext('2d').fillRect(0, 0, 40, 30);
      c.toBlob((b) => {
        const dt = new DataTransfer(); dt.items.add(new File([b], 'before.png', { type: 'image/png' }));
        const box = document.querySelector('.k-sheet[data-sheet="job"] input[type="file"][data-photo="beforePhotos"]');
        box.files = dt.files;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new Event('change', { bubbles: true }));
        res(true);
      }, 'image/png');
    }));
    await waitFor(p, (a) => DB.get('jobcards', a.id).then((c) => (c.beforePhotos || []).length > a.was), { id: R.cards.open, was }, 8000, 'the photo was not saved on the card');
  };
  await p.evaluate((b) => { App.sheet('bus', { id: b }); return true; }, R.buses.b1);
  await card();
  await photo();
  await p.click('.k-sheet[data-sheet="job"] [data-act="jPart"]');
  await sleep(600);
  must(!(await p.$('.k-dialog')), 'after a photo, "Need a part" asked first: ' + json(await asked(p)) + ', and the photo is already saved');
  await waitTop(p, 'needPart', 3000);
  await p.click('.k-sheet[data-sheet="needPart"] .k-close');
  await waitTop(p, 'bus', 3000);
  await card();
  await photo();
  await p.click('.k-sheet[data-sheet="job"] .k-close');
  await sleep(600);
  must(!(await p.$('.k-dialog')), 'after a photo, closing the card asked first: ' + json(await asked(p)) + ', and the photo is already saved');
  await waitTop(p, 'bus', 3000);
  noErrors(t);
});

check('F3: a person opened from a bus: a note brings its own Save and saves; a document and an edit have theirs', async (t) => {
  const p = t.p;
  const person = async () => {
    await p.evaluate((b) => { App.sheet('bus', { id: b }); return true; }, R.rvBuses.b5);
    await p.click('.k-sheet[data-sheet="bus"] [data-act="n4Person"][data-args="' + R.rvCrew.driver + '"]');
    await waitTop(p, 'person');
  };
  /* a row by what it opens, not by a mark put on it: the person is drawn again when a change arrives, and the mark is gone */
  const slot = (sheet) => '.k-sheet[data-sheet="person"] [data-act="slot"][data-args*=\'"sheet":"' + sheet + '"\']';
  for (const [sheet, save] of [['crewDoc', 'crSave'], ['crewEdit', 'crSave']]) {
    await person();
    must(await p.$(slot(sheet)), 'no ' + sheet + ' row on the person sheet');
    await p.click(slot(sheet));
    await waitTop(p, sheet, 4000);
    const top = await topSheet(p);
    must(top.acts.indexOf(save) >= 0, sheet + ' over a person opened from a bus has no Save: its buttons are ' + json(top.acts));
    await p.evaluate(() => { let g = 4; while (g-- > 0 && Kit.sheet.top()) Kit.sheet.close(); return true; });
    await waitFor(p, () => !document.querySelector('.k-sheet'), null, 4000, 'the sheets did not close');
    await sleep(400);
  }
  await person();
  must(await p.$(slot('crewNote')), 'no "Write what was said" row on the person sheet');
  await p.click(slot('crewNote'));
  await waitTop(p, 'crewNote', 4000);
  must((await topSheet(p)).acts.indexOf('crSave') >= 0, 'the note over a person opened from a bus has no Save');
  await p.type('.k-sheet[data-sheet="crewNote"] #cr-text', 'Test: stack check note');
  await waitFor(p, () => { const b = document.querySelector('.k-sheet[data-sheet="crewNote"] [data-act="crSave"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, null, 3000, 'the note\'s Save stayed grey after typing');
  await p.click('.k-sheet[data-sheet="crewNote"] [data-act="crSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="crewNote"]'), null, 8000, 'the note did not close after Save');
  await K.srvWait('the note, on the server', () => K.srvRows('crewnotes').some((n) => n.crewId === R.rvCrew.driver && n.text === 'Test: stack check note'), 30000);
  must(await stayed(p), 'saving the note left the app');
  noErrors(t);
});

check('F5: crew manager, "Write what was said" on a review with two crew, pick one, close: still in the app', async (t) => {
  const p = t.p;
  await p.click('.k-tab[data-args="reviews"]');
  await waitFor(p, (ids) => Array.from(document.querySelectorAll('#screen [data-act="slot"]')).some((x) => {
    const a = JSON.parse(x.getAttribute('data-args') || '{}');
    if (a.sheet !== 'crewNote' || !a.args || json2(a.args.crewIds) !== json2(ids)) return false;
    x.setAttribute('data-test-two', '1');
    return true;
    function json2(v) { return JSON.stringify(v); }
  }), [R.rvCrew.driver, R.rvCrew.conductor], 15000, 'no review on the crew manager\'s Reviews names both the driver and the conductor');
  await p.click('#screen [data-test-two="1"]');
  await waitTop(p, 'picker');
  await p.click('.k-sheet[data-sheet="picker"] [data-act="pick"][data-args="' + R.rvCrew.driver + '"]');
  await waitTop(p, 'crewNote');
  /* what the person meets is the page leaving when the note closes: that is checked first, then the entry it came from */
  const owned = await ownsEntry(p, 'crewNote').then(() => null, (e) => e.message);
  await closeTopAndStay(p, 'crewNote');
  must(!owned, owned);
  await atFirstEntry(p);
  noErrors(t);
});

check('F5: owner, Add a person with a bus and a seat: "Add the person" saves and stays in the app', async (t) => {
  const p = t.p;
  await p.click('.k-tab[data-args="fleet"]');
  await p.waitForSelector('#app .k-seg-b[data-args="people"]');
  await p.click('#app .k-seg-b[data-args="people"]');
  await p.waitForSelector('#screen .sh-plus[data-act="slot"]', { timeout: 15000 });
  await p.click('#screen .sh-plus[data-act="slot"]');
  await waitTop(p, 'crewAdd');
  await p.click('.k-sheet[data-sheet="crewAdd"] [data-act="crPickBus"]');
  await waitTop(p, 'picker');
  await p.click('.k-sheet[data-sheet="picker"] [data-act="pick"][data-args="' + R.buses.b3 + '"]');
  await waitFor(p, () => !!document.querySelector('.k-sheet[data-sheet="picker"] [data-act="pick"][data-args="d1"]'), null, 4000, 'the seat picker did not open after the bus');
  const owned = await ownsEntry(p, 'picker').then(() => null, (e) => e.message);   // checked after the save, as in the note's check
  await p.click('.k-sheet[data-sheet="picker"] [data-act="pick"][data-args="d1"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="picker"]'), null, 4000, 'the seat picker did not close');
  await waitTop(p, 'crewAdd');
  await p.type('.k-sheet[data-sheet="crewAdd"] #cr-name', 'Test Stack Person');
  await p.type('.k-sheet[data-sheet="crewAdd"] #cr-phone', '0000000777');
  await p.type('.k-sheet[data-sheet="crewAdd"] #cr-lic', 'TEST-DL-STACK');
  await waitFor(p, () => { const b = document.querySelector('.k-sheet[data-sheet="crewAdd"] [data-act="crSave"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, null, 3000,
    async () => 'Add the person stayed grey: ' + (await p.evaluate(() => (document.querySelector('.k-sheet[data-sheet="crewAdd"] .k-sheet-act .k-hint') || {}).textContent)));
  await p.click('.k-sheet[data-sheet="crewAdd"] [data-act="crSave"]');
  await waitFor(p, () => !document.querySelector('.k-sheet[data-sheet="crewAdd"]'), null, 8000, 'the form did not close after Add the person');
  await sleep(700);
  must(await stayed(p), 'Add the person left the app: the page is ' + (await p.evaluate(() => location.href).catch(() => '?')));
  must(!owned, owned);
  await atFirstEntry(p);
  await K.srvWait('the new person in seat 1 of ' + R.regs.b3 + ', on the server', () => K.srvRows('drivers').some((d) => d.name === 'Test Stack Person' && d.busId === R.buses.b3 && Number(d.driverSlot) === 1), 30000);
  noErrors(t);
});

check('L3: New job card, a bus with an open card, "Open it": the card keeps its entry, and closing it stays in the app', async (t) => {
  const p = t.p;
  await p.evaluate(() => { App.sheet('newJob', {}); return true; });
  await waitTop(p, 'newJob');
  await p.click('.k-sheet[data-sheet="newJob"] [data-act="njBus"]');
  await p.click('.k-sheet[data-sheet="newJob"] [data-act="ipPick"][data-args="' + R.buses.b1 + '"]');
  await p.click('.k-sheet[data-sheet="newJob"] [data-act="njOpen"]');
  await waitTop(p, 'job');
  await ownsEntry(p, 'job');
  await closeTopAndStay(p, 'job');
  await atFirstEntry(p);
  noErrors(t);
});

check('a job card on the phone: its Edit, a button in its head, opens the form when the mouse clicks it', async (t) => {
  /* the drag's other side (review, 19 Dec): taken at the press, the pointer took the click with it. This Chrome sends
     the click of a captured pointer to the element holding it, so a mouse's click on Edit reached the sheet, not the
     button, and nothing opened. A finger's tap was not taken. */
  const p = t.p;
  await p.evaluate((b) => { App.sheet('bus', { id: b }); return true; }, R.buses.b1);
  await p.click('.k-sheet[data-sheet="bus"] [data-act="n4Job"][data-args="' + R.cards.open + '"]');
  await waitTop(p, 'job');
  await p.click('.k-sheet[data-sheet="job"] .k-sheet-head [data-act="jEdit"]');
  await waitTop(p, 'newJob', 4000);
  await ownsEntry(p, 'newJob');
  noErrors(t);
});

check('owner: a part, "Fit, remove or send out" as the second sheet, a tyre searched for and tapped: it opens in that sheet\'s place without a question', async (t) => {
  /* the review's path (store at 360x640 and 1024x600; the owner, the supervisor and the crew manager reach it too) */
  const p = t.p;
  await p.evaluate(() => { App.sheet('part', { id: 'p-r-tyre' }); return true; });
  await waitTop(p, 'part');
  /* by what the row opens, as above: the part is drawn again too */
  const FIT = '.k-sheet[data-sheet="part"] [data-act="slot"][data-args*=\'"sheet":"pieces"\']';
  await waitFor(p, (row) => !!document.querySelector(row), FIT, 8000, 'no "Fit, remove or send out" row on the part');
  await p.click(FIT);
  await waitTop(p, 'pieces', 4000);
  await waitFor(p, () => document.querySelectorAll('.k-sheet[data-sheet="pieces"] [data-act="gpOpenPiece"]').length === 2, null, 8000,
    async () => 'the part\'s two tyres are not listed: ' + json(await sheets(p)));
  await p.type('.k-sheet[data-sheet="pieces"] #gp-q', 'JK-20');
  await waitFor(p, () => document.querySelectorAll('.k-sheet[data-sheet="pieces"] [data-act="gpOpenPiece"]').length === 1, null, 4000, 'the search did not narrow the tyres to TEST-JK-2041');
  await p.click('.k-sheet[data-sheet="pieces"] [data-act="gpOpenPiece"][data-args="cp-r-1"]');
  await sleep(400);
  must(!(await p.$('.k-dialog')), 'the tyre tapped asked ' + json(await asked(p)) + ' after a search, and nothing was typed');
  await waitTop(p, 'gpPiece', 4000);
  must(json(await names(p)) === json(['part', 'gpPiece']), 'the sheets: ' + json(await names(p)));
  await ownsEntry(p, 'gpPiece');
  noErrors(t);
});

check('the issue form as the second sheet with a quantity typed: "Job card" asks first, and the finder opened after Discard works', async (t) => {
  /* counter.js partSpec's "Issue this" leaves the form where the part was: the second sheet when the part came from a
     list sheet (Running low, an Inbox item). Its finders are sheets of their own, and the third takes its place. */
  const p = t.p;
  await p.evaluate((a) => { App.sheet('bus', { id: a.bus }); App.sheet('issue', { partId: a.part }); return true; }, { bus: R.buses.b1, part: R.parts.pad });
  await waitTop(p, 'issue');
  await p.type('.k-sheet[data-sheet="issue"] #ct-qty', '2');
  await p.click('.k-sheet[data-sheet="issue"] [data-act="ctPickCard"]');
  await askedKitWords(p, '"Job card" took the place of the issue form with a quantity typed in it');
  await answer(p, 0);
  await sleep(350);
  must(json(await names(p)) === json(['bus', 'issue']) && (await valueOf(p, '.k-sheet[data-sheet="issue"] #ct-qty')) === '2',
    'Keep editing did not keep the issue form as it was: ' + json(await names(p)));
  await p.click('.k-sheet[data-sheet="issue"] [data-act="ctPickCard"]');
  await askedKitWords(p, 'asked a second time, the job card finder came');
  await answer(p, 1);
  await waitTop(p, 'ctPick', 3000);
  /* drawn after the question, the finder is wired as one drawn at once: it lists the open cards, and its search narrows them */
  await waitFor(p, () => document.querySelectorAll('.k-sheet[data-sheet="ctPick"] [data-act="ctPickIt"]').length > 1, null, 4000,
    async () => 'the finder opened after Discard lists no cards: ' + json(await sheets(p)));
  await p.type('.k-sheet[data-sheet="ctPick"] #ct-pick-q', 'horn weak');
  await waitFor(p, () => document.querySelectorAll('.k-sheet[data-sheet="ctPick"] [data-act="ctPickIt"]').length === 1, null, 4000,
    async () => 'the finder\'s search did not narrow the cards to the fixture\'s "horn weak": ' +
      (await p.evaluate(() => document.querySelectorAll('.k-sheet[data-sheet="ctPick"] [data-act="ctPickIt"]').length)));
  noErrors(t);
});

check('the issue form as the second sheet with a quantity typed: Back while "Job card" asks keeps the form as it was, with one question', async (t) => {
  /* the review's Back on a real third sheet's question (its own path, the pieces of a part searched in, no longer asks) */
  const p = t.p;
  await p.evaluate((a) => { App.sheet('bus', { id: a.bus }); App.sheet('issue', { partId: a.part }); return true; }, { bus: R.buses.b1, part: R.parts.pad });
  await waitTop(p, 'issue');
  await p.type('.k-sheet[data-sheet="issue"] #ct-qty', '2');
  await countQuestions(p);
  await p.click('.k-sheet[data-sheet="issue"] [data-act="ctPickCard"]');
  await askedKitWords(p, '"Job card" took the place of the issue form with a quantity typed in it');
  await backAnswersKeep(p, '"Job card"\'s question');
  await sleep(350);
  must(json(await names(p)) === json(['bus', 'issue']) && (await valueOf(p, '.k-sheet[data-sheet="issue"] #ct-qty')) === '2',
    'Back did not keep the issue form as it was: ' + json(await names(p)));
  await ownsEntry(p, 'issue');
  /* Back now asks about the form itself, once; Discard closes it, and the bus under it still has its own entry */
  await p.evaluate(() => { history.back(); return true; });
  await askedKitWords(p, 'Back on the issue form with a quantity typed');
  await answer(p, 1);
  await waitTop(p, 'bus', 3000);
  await ownsEntry(p, 'bus');
  must(await stayed(p), 'the app was left');
  noErrors(t);
});

/* ================================================================= the run */

const WHO = {
  'F2': 'u-sup', 'F3': 'u-owner', 'L3': 'u-sup'
};
async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTSTACK_ONLY || new RegExp(process.env.NEXTSTACK_ONLY).test(x.name))) {
      const who = /crew manager/.test(c.name) ? K.idOf('cm') : /owner/.test(c.name) ? 'u-owner' : WHO[c.name.slice(0, 2)] || 'u-owner';
      let t = null;
      try {
        t = await fresh(who);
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
