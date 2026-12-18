/* Saathi Next: the kit's two sheets, in a real Chrome against the real server (next/kit.js openSheet).
 *
 * The client sweep of 17 Dec found that the kit holds two sheets and a third takes the second's place
 * (saathi-next-ui.md section 4, "replaces the second sheet's content"), but it swapped only the body and the title: the
 * footer, the sub-line, the sheet's name, its "ask before closing" and its onClose stayed the old sheet's (F2, F3). A
 * job card opened from a bus kept "Close the job" under "Away for repair" and under the labour hours, so neither could
 * be finished; a person opened from a bus gave a note, a document or an edit no Save at all; a picker opened third
 * never resolved when closed.
 *
 * The kit's own rules are checked first, in the live app with sheets the check opens itself; then each path the sweep
 * reported, pressed as a person presses it: the away form and the labour hours on a job card opened from a bus, and a
 * note on a person opened from a bus. Each check signs in on a fresh tab at 390x844, the phone layout.
 *
 * Run: node test_next_sheet_stack.js
 * Env: NEXTSTACK_PORT  the server's port (8974 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                      8800-8919). The fixture's old-style photo addresses carry it, so it is fixed before the server starts.
 *      CHROME_BIN      the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTSTACK_ONLY  a pattern: only the checks whose name it matches run (as OVERLAY_ONLY in test_ui_overlay.js)
 * The records are v2_real_records.js's (everything invented). The server is sync_server.py
 * from this tree on a throwaway database (v2_browser_kit.js); every login gets a random PIN there, read when it is
 * typed and never printed.
 *
 * Each claim was broken once, alone, and watched go red: on the code before this change every F2 and F3 check fails
 * (the medium sheet's reach passed before too: the old update() measured it, and the new element must as well). */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTSTACK_PORT = process.env.NEXTSTACK_PORT || '8974';
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const { R } = RR;
const K = kit({ prefix: 'NEXTSTACK', tag: 'stack', root: __dirname, pinUsers: ['u-owner', 'u-sup'],
  fixture: RR.FIXTURE, after: RR.AFTER });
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
  await p.evaluate(() => { window.__stay = 1; return true; });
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

check('a picker opened as the third resolves when it is closed, and a picker replaced by another sheet resolves at once', async (t) => {
  const p = t.p;
  await p.evaluate(() => {
    window.__got = 'pending';
    Kit.sheet.open({ name: 'tA', title: 'Sheet A', body: '<p>a</p>' });
    Kit.sheet.open({ name: 'tB', title: 'Sheet B', body: '<p>b</p>' });
    Kit.picker({ title: 'Pick one', items: [{ id: 'x', title: 'Thing X' }] }).then((it) => { window.__got = it; });
    return true;
  });
  await waitFor(p, () => { const s = document.querySelectorAll('.k-sheet'); return s.length === 2 && /Pick one/.test(s[1].textContent); }, null, 4000, 'the picker did not take the second sheet\'s place');
  await p.click((await topSel(p)) + ' .k-close');
  await waitFor(p, () => window.__got !== 'pending', null, 3000, 'the picker\'s promise was left hanging after its sheet closed');
  must((await p.evaluate(() => window.__got)) === null, 'a closed picker resolves null');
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

check('F3: a person opened from a bus: a note brings its own Save and saves; a document and an edit have theirs', async (t) => {
  const p = t.p;
  const person = async () => {
    await p.evaluate((b) => { App.sheet('bus', { id: b }); return true; }, R.rvBuses.b5);
    await p.click('.k-sheet[data-sheet="bus"] [data-act="n4Person"][data-args="' + R.rvCrew.driver + '"]');
    await waitTop(p, 'person');
  };
  const slot = (sheet) => p.evaluate((s) => {
    const b = Array.from(document.querySelectorAll('.k-sheet[data-sheet="person"] [data-act="slot"]')).filter((x) => (JSON.parse(x.getAttribute('data-args') || '{}').sheet) === s)[0];
    if (!b) return false;
    b.setAttribute('data-test-slot', s);
    return true;
  }, sheet);
  for (const [sheet, save] of [['crewDoc', 'crSave'], ['crewEdit', 'crSave']]) {
    await person();
    must(await slot(sheet), 'no ' + sheet + ' row on the person sheet');
    await p.click('[data-test-slot="' + sheet + '"]');
    await waitTop(p, sheet, 4000);
    const top = await topSheet(p);
    must(top.acts.indexOf(save) >= 0, sheet + ' over a person opened from a bus has no Save: its buttons are ' + json(top.acts));
    await p.evaluate(() => { let g = 4; while (g-- > 0 && Kit.sheet.top()) Kit.sheet.close(); return true; });
    await waitFor(p, () => !document.querySelector('.k-sheet'), null, 4000, 'the sheets did not close');
    await sleep(400);
  }
  await person();
  must(await slot('crewNote'), 'no "Write what was said" row on the person sheet');
  await p.click('[data-test-slot="crewNote"]');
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

/* ================================================================= the run */

const WHO = { 'F2': 'u-sup', 'F3': 'u-owner' };
async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTSTACK_ONLY || new RegExp(process.env.NEXTSTACK_ONLY).test(x.name))) {
      const who = WHO[c.name.slice(0, 2)] || 'u-owner';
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
