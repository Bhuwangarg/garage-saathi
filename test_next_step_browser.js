/* A step inside a sheet (next/sheets/step.js), a sheet that says whether it holds unsaved work (Kit's h.dirty, K6), the
 * new job card told what to start with and telling who asked which card it came to (N1), and the rows the counter, the
 * Yard and Money take from other files: in a real Chrome on the real server, on the phone and at the desk.
 * docs/v2/plan/saathi-next-parity-ui.md 2.1 to 2.4 (its checks C1, C2, C3 and C5).
 *   K1  h.dirty(false) after a save: the X closes without a question; h.dirty(true) with nothing typed: it asks
 *   S1  a step takes the view's place under a Back row, from its top, with a foot of its own or none, and Back brings the
 *       view, the foot, the place it was scrolled to and the focus back
 *   S2  a step with typing in it asks before it goes; Keep editing keeps it; after Discard the sheet is as clean as it was
 *   S3  end() asks nothing; a step that is no longer on show does nothing
 *   N1  newJob opens with the bus, the words and the priority it was given; saving tells the new card's number, "Open it"
 *       the open card's, closing neither
 *   H1  the counter's own two rows stand among the others by their orders; the Yard's Done and Money's Owed draw theirs
 *
 * Run: node test_next_step_browser.js        (exits non-zero on any failure)
 * Env: NEXTSTEP_PORT  port for the server (default 8798; scripts/run-tests.py hands each browser suite one of its own)
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const PORT = Number(process.env.NEXTSTEP_PORT || 8798), ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;

/* a sheet of the test's own: a long view, a field, a foot of two buttons, and a step opened from its last row */
const SHEET = () => {
  window.T = { n: 0, step: null };
  App.defineSheet('stepTest', () => {
    const rows = () => Array.from({ length: 40 }, (_, i) => Kit.row({ act: i === 39 ? 'go' : 'none', args: String(i), title: 'Row ' + i + ' v' + T.n })).join('');
    const view = () => '<label class="k-field"><input class="k-field-in" id="t-in"></label><div class="k-group">' + rows() + '</div>';
    return { name: 'stepTest', title: 'Step test', detent: 'large', body: view(), actions: [Kit.button({ label: 'One', act: 'one' }), Kit.button({ label: 'Two', kind: 'primary', act: 'two' })],
      onOpen: (h) => { T.h = h;
        Kit.on(h.el, 'go', () => { T.step = NextStep.open(h, { body: '<label class="k-field"><input class="k-field-in" id="s-in"></label>', footer: T.foot || '', n: 1,
          guard: () => { const x = h.el.querySelector('#s-in'); return !!x && x.value !== ''; }, onBack: () => { T.n++; h.update(view()); } }); }); } };
  });
  return true;
};

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: process.env.NEXTSTEP_ROOT || __dirname, port: PORT, dir }).start();
  await s.py(`c = S.db(); rev = S._base_rev(c); now = S.now_ms()
for i in (1, 2): rev = S._upsert_record(c, "buses", "b-st-%d" % i, {"id": "b-st-%d" % i, "regNo": "XX00 ST 000%d" % i, "model": "Test", "status": "active", "odometer": 100000}, now, rev)
rev = S._upsert_record(c, "jobcards", "j-st-1", {"id": "j-st-1", "busId": "b-st-1", "problem": "Brake noise", "priority": "medium", "type": "general", "status": "open", "assignedTo": "", "assignees": [],
  "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now, "createdBy": "u-sup"}, now, rev)
c.commit(); c.close()`);
  const phone = await K.pageOn(await K.device(browser, ORIGIN, K.PHONE)), desk = await K.pageOn(await K.device(browser, ORIGIN, K.DESK));
  const store = await K.pageOn(await K.device(browser, ORIGIN, K.PHONE));
  await Promise.all([[phone, 'u-sup'], [desk, 'u-sup'], [store, 'u-store']].map(async ([p, u]) => { await p.goto(ORIGIN + '/next/'); await K.signIn(p, u); await K.synced(p); }));
  const asked = (p) => p.evaluate(() => !!document.querySelector('.k-dialog'));
  const answer = async (p, v) => { await p.click('.k-dialog [data-v="' + v + '"]'); await until(async () => !(await asked(p)), 3000); await sleep(100); };

  for (const [where, p] of [['phone', phone], ['desk', desk]]) {
    const shut = where === 'phone' ? '[data-sheet="stepTest"] .k-close' : null;
    const open = async () => { await p.evaluate(() => { App.sheet('stepTest', {}); return true; }); await p.waitForSelector('#t-in', { timeout: 5000 }); await sleep(350); };
    const gone = () => until(() => p.evaluate(() => !document.querySelector('[data-sheet="stepTest"]')), 3000);
    await p.evaluate(SHEET);
    if (shut) {
      await open();
      await p.type('#t-in', 'saved already');
      await p.evaluate(() => { T.h.dirty(false); return true; });
      await p.click(shut);
      check('K1 ' + where + ': typed, then h.dirty(false): the X closes and asks nothing', await gone() && !(await asked(p)));
      await open();
      await p.evaluate(() => { T.h.dirty(true); return true; });
      await p.click(shut);
      const q = await until(() => asked(p), 2000);
      check('K1 ' + where + ': nothing typed, h.dirty(true): the X asks "Discard this?"', q);
      if (q) await answer(p, 1);
      await gone();
    }
    await open();
    await p.evaluate(() => { const b = T.h.el.querySelector('.k-sheet-body'); b.scrollTop = b.scrollHeight; T.top = b.scrollTop; return true; });
    await p.click('[data-act="go"]');
    let v = await p.evaluate(() => { const e = T.h.el, b = e.querySelector('.k-sheet-body'); return { back: document.activeElement && document.activeElement.getAttribute('data-act'), top: b.scrollTop, foot: !!e.querySelector('.k-sheet-act'), rows: e.querySelectorAll('.k-row').length, was: T.top }; });
    check('S1 ' + where + ': the step is drawn in place of the view, from its top, the focus on Back, and the foot gone', v.back === 'stepBack' && v.top === 0 && !v.foot && v.rows === 0 && v.was > 0, v);
    await p.click('[data-act="stepBack"]');
    v = await p.evaluate(() => { const e = T.h.el, b = e.querySelector('.k-sheet-body'), a = document.activeElement; return { on: a.getAttribute('data-act'), top: b.scrollTop, was: T.top, foot: Array.from(e.querySelectorAll('.k-sheet-act button')).map((x) => x.innerText), cls: (e.querySelector('.k-sheet-act') || {}).className, drawn: /v1$/.test(e.querySelector('.k-row').innerText.trim()) }; });
    check('S1 ' + where + ': Back draws the view again from its state, with its foot, where it was scrolled to, the focus on the row that opened it',
      v.on === 'go' && v.top === v.was && v.foot.join() === 'One,Two' && /k-n2/.test(v.cls) && (where === 'phone' || /dk-d-acts/.test(v.cls)) && v.drawn, v);
    await p.evaluate(() => { T.foot = Kit.button({ label: 'Save it', kind: 'primary', act: 'saveIt' }); return true; });
    await p.click('[data-act="go"]');
    await p.type('#s-in', '12');
    await p.click('[data-act="stepBack"]');
    let ask = await until(() => asked(p), 2000);
    if (ask) await answer(p, 0);
    v = await p.evaluate(() => ({ v: (document.querySelector('#s-in') || {}).value, foot: (T.h.el.querySelector('.k-sheet-act') || {}).innerText, dirty: T.h.dirty() }));
    check('S2 ' + where + ': typing in a step: Back asks, and Keep editing keeps it, with its own foot', ask && v.v === '12' && /Save it/.test(v.foot || '') && v.dirty === true, { ask, v });
    await p.click('[data-act="stepBack"]');
    ask = await until(() => asked(p), 2000);
    if (ask) await answer(p, 1);
    v = await p.evaluate(() => ({ step: !!document.querySelector('#s-in'), dirty: T.h.dirty(), foot: Array.from(T.h.el.querySelectorAll('.k-sheet-act button')).length }));
    check('S2 ' + where + ': Discard brings the view back, and the sheet is as clean as before the step', ask && !v.step && v.dirty === false && v.foot === 2, { ask, v });
    await p.click('[data-act="go"]');
    await p.type('#s-in', '7');
    v = await p.evaluate(() => { const old = T.step, n = T.n; T.h.dirty(false); T.step.end(); const once = T.n; old.end(); return { on: old.on(), n, once, twice: T.n, step: !!document.querySelector('#s-in') }; });
    check('S3 ' + where + ': end() asks nothing and draws the view once; a step no longer on show does nothing', !(await asked(p)) && !v.on && v.once === v.n + 1 && v.twice === v.once && !v.step, v);
    await p.evaluate(() => { T.h.close(); return true; });
    await gone();

    /* ---- N1: the new job card */
    const card = '[data-sheet="newJob"]';
    const start = async (bus) => { await p.evaluate((b) => { T.done = []; App.sheet('newJob', { busId: b, problem: 'Brakes: pedal went soft', priority: 'high', onDone: (id) => T.done.push(id) }); return true; }, bus); await p.waitForSelector(card + ' textarea, ' + card + ' input', { timeout: 5000 }); await sleep(350); };
    await start('b-st-2');
    v = await p.evaluate((c) => { const e = document.querySelector(c); return { text: e.innerText.replace(/\s+/g, ' '), said: Array.from(e.querySelectorAll('textarea, input')).map((x) => x.value).join('|'), on: Array.from(e.querySelectorAll('.k-seg-b[aria-pressed="true"], .k-seg-b[aria-selected="true"], .k-seg-b.is-on, .k-seg-b.on')).map((x) => x.innerText.trim()).join() }; }, card);
    check('N1 ' + where + ': the bus, the words and the priority it was given are on it', /XX00 ST 0002/.test(v.text) && /pedal went soft/.test(v.said) && v.on === 'High', v);
    await p.click('[data-act="njSave"]');
    await until(() => p.evaluate(() => T.done.length > 0), 6000);
    v = await p.evaluate(() => { const j = S.cache.jobcards.filter((x) => x.busId === 'b-st-2').sort((a, b) => b.createdAt - a.createdAt)[0]; return { done: T.done, id: j && j.id, pr: j && j.priority }; });
    check('N1 ' + where + ': saved, it tells the new card\'s number, once', v.done.length === 1 && v.done[0] === v.id && v.pr === 'high', v);
    await start('b-st-1');
    await p.click('[data-act="njOpen"]');
    await sleep(500);
    v = await p.evaluate(() => T.done);
    check('N1 ' + where + ': "Open it" tells the open card\'s number', v.length === 1 && v[0] === 'j-st-1', v);
    await p.goto(ORIGIN + '/next/'); await K.inside(p); await K.synced(p); await p.evaluate(SHEET);
  }
  await phone.evaluate(() => { T.done = []; App.sheet('newJob', { busId: 'b-st-2', onDone: (id) => T.done.push(id) }); return true; });
  await phone.waitForSelector('[data-sheet="newJob"]'); await sleep(400);
  await phone.evaluate(() => { history.back(); return true; }); await sleep(600);
  check('N1 phone: closed without either, nobody is told', (await phone.evaluate(() => T.done)).length === 0);

  /* ---- H1: rows from other files */
  const rows = await store.evaluate(() => {
    App.slot('counterMore', [{ cap: 'bills', sheet: 'bills', title: 'After the bills', order: 95 }, { cap: 'viewStore', sheet: 'bills', title: 'Between', order: 85 }]);
    const d = document.createElement('div'); d.innerHTML = NextCounter.html(App.context());
    return Array.from(d.querySelectorAll('.k-row')).map((x) => x.textContent.trim()).filter((x) => /Count a shelf|Bills|bills|Between/.test(x));
  });
  check('H1 counter: Count a shelf, what is ordered between, Bills, and what comes after Bills', rows.map((x) => /Count/.test(x) ? 'count' : /Between/.test(x) ? 'between' : /After/.test(x) ? 'after' : 'bills').join() === 'count,between,bills,after', rows);
  const hosts = await phone.evaluate(async () => {
    App.slot('yardDone', { cap: 'viewJobs', sheet: 'jobHistory', title: 'From the Yard test', order: 1 });
    App.slot('moneyOwed', { cap: 'bills', sheet: 'bills', title: 'From the Money test', order: 1 });
    const ctx = App.context(), out = {};
    for (const seg of ['yard', 'done']) { const d = document.createElement('div'); await ctx.load(NextYard.STORES); NextYard.body(d, ctx, { view: { seg, filter: null, q: '' }, redraw() {} }); out[seg] = /From the Yard test/.test(d.textContent); }
    await ctx.load(NextMoney.STORES.concat('claims')); out.money = /From the Money test/.test(NextMoney.body(ctx)); return out;
  });
  check('H1 the Yard draws its row under Done today only, and Money under what is owed', hosts.done && !hosts.yard && hosts.money, hosts);

  const wrong = [phone, desk, store].reduce((a, p) => a.concat(K.threw(p)), []);
  check('nothing went wrong on the three pages', !wrong.length, wrong);
});
