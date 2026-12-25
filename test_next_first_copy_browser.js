/* The first minutes of a person on a device, in a real Chrome against the real server: while the first copy of the records
 * is on its way no screen and no sheet says of it what is only true of the whole.
 *
 * Until 22 Dec 2026 a mechanic with seven jobs who signed in on a new phone read "No job for you right now" until the last
 * page was in, and a supervisor "0 buses in the workshop. No buses standing" (next/app.js, "The first copy").
 *   F1  a garage with nothing in it, every role at every place, on the phone in English and at a desk in Hindi: with nothing
 *       come yet a place says that it is loading, calls nothing empty and says no 0; with the copy whole it says what it
 *       said before
 *   F2  a garage with buses and jobs in it: the rows of the first pages are drawn while the rest is on its way, and what
 *       can only be told from the whole waits: "nothing else", the count, a bus that breaks down more than the others
 *   F3  every sheet that can say there is nothing: opened while the copy is coming it does not, and it is drawn again by
 *       itself when the copy is here; on the desk the sheet underneath another too
 *   F4  a device whose job cards cannot be read does not say "Loading" once the copy is here
 *   F5  the GPS events come last: nothing waits for them but the line that is made of them
 *   F6  no connection in the middle of it: that is said, and the copy goes on when there is one
 *   F7  what is typed in a search box while the copy comes stays there, with the cursor: what is not found is not said to
 *       be missing, what has come is found, and the screen around it says no more that it is loading once the copy is here
 * F1, F2, F4 to F6 and Buses in F7 hold the app's own pulls back in the page. F3 and the other boxes of F7 say "not here
 * yet" and "here" in Sync.info's place, one at a time: a device has one first copy, and there are over twenty sheets.
 * What each screen and sheet says is asked in both languages, and of more records, in its own suite (next_first_copy.js).
 *
 * Run: node test_next_first_copy_browser.js        (exits non-zero on any failure)
 * Env: NEXTFIRST_PORT  port for the server (default 8789; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTFIRST_ROOT  the tree under test, by default this one
 *
 * No PIN is written here or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTFIRST_ROOT || __dirname);
const PORT = Number(process.env.NEXTFIRST_PORT || 8789);
const ORIGIN = 'http://127.0.0.1:' + PORT;

/* The pulls of the page, let go by name: 'none', 'first' (the first pages, whose stores the first screen draws), 'most'
   (all but the GPS events, which are asked for last) or 'all'. */
const HOLD = (start) => {
  const real = window.fetch.bind(window), passes = { none: [], first: ['first'], most: ['first', 'most'] };
  let open = start, held = [];
  const free = (kind) => open === 'all' || passes[open].indexOf(kind) >= 0;
  window.fetch = (u, o) => {
    const url = String((u && u.url) || u);
    if (!/\/pull\?/.test(url)) return real(u, o);
    const kind = /[?&]store=gpsevents/.test(url) ? 'gps' : /[?&]store=/.test(url) ? 'first' : 'most';
    return new Promise((go) => { if (free(kind)) go(); else held.push([kind, go]); }).then(() => real(u, o));
  };
  window.__letGo = (which) => { open = which; held = held.filter(([kind, go]) => { if (free(kind)) go(); return !free(kind); }); return true; };
};

/* What a place says of a garage with nothing in it, by word: only the whole copy can say it. Reviews and On time are not
   asked: the server answers those itself, and "0" is its answer. Nor is Tonight, whose lines do not wait yet. */
const SAYS = {
  mywork: [['flMNoneTitle'], ['flMNoneSub'], ['flMNothingElse'], ['flMNothingDone']],
  yard: [['flYSub', 0], ['flYEmptyYard'], ['flYOpenN', 0]],
  today: [['n4NothingWaiting'], ['n4NoSummary']],
  inbox: [['n4IWaitingN', 0], ['n4IEmpty']],
  money: [['n4MCannotAdd']],
  buses: [['n4FlBuses', 0], ['n4FlNoBuses']],
  people: [['n4FlCrewCount', 0], ['n4FlNoCrewList']],
  fuel: [['n4FlFuelNone']],
  stock: [['skNoneLow']],
  counter: [['ctNobody'], ['ctNoCountYet']],
  insurance: [['poEmpty']],
  me: [['meNoBus'], ['meDaysOf', 0]]
};
const SAME = { diesel: 'fuel', fmoney: 'money' }, NOT_ASKED = ['reviews', 'ontime', 'tonight'];

const T0 = Date.now(), DAY = 86400000;
const RECORDS = [
  ['buses', { id: 'fc-b', regNo: 'XX00 FC 0001', model: 'Test', status: 'active', company: 'Test Travels' }],
  ['buses', { id: 'fc-c', regNo: 'XX00 FC 0002', model: 'Test', status: 'active' }],
  ['drivers', { id: 'fc-d', name: 'Crew One', crewRole: 'driver', status: 'active', busId: 'fc-c' }],
  ['parts', { id: 'fc-p', name: 'Oil filter', category: 'Filters', qty: 4, unit: 'pc' }],
  ['jobcards', { id: 'fc-j', busId: 'fc-b', problem: 'Brake noise', priority: 'medium', type: 'general', status: 'in-progress', assignees: [{ userId: 'u-m1', task: '' }], createdAt: T0 - DAY, enterAt: T0 - DAY, startAt: T0 - DAY + 60000 }],
  /* for the Inbox: a job that waits to be signed off, and a bus that broke down three times where the three of the fleet have 1.3 each */
  ['buses', { id: 'fc-e', regNo: 'XX00 FC 0003', model: 'Test', status: 'active', company: 'Test Travels' }],
  ['jobcards', { id: 'fc-k', busId: 'fc-e', problem: 'Horn weak', priority: 'medium', type: 'general', status: 'done', assignees: [], createdAt: T0 - 4 * DAY, enterAt: T0 - 4 * DAY, closedAt: T0 - 2 * DAY, closedBy: 'u-m1' }]
].concat([['fc-e', 3], ['fc-e', 5], ['fc-e', 7], ['fc-b', 9]].map(([busId, d], i) => ['breakdowns', { id: 'fc-x' + i, busId, system: 'engine', at: T0 - d * DAY }]));
/* for the search boxes: a list has one when it has a row; and a late day, for a score with a figure in it */
const MORE = [
  ['gatepasses', { id: 'fc-g', no: 'FC-1', status: 'out', vendorName: 'Test Electricals', busId: 'fc-b', unitName: 'Alternator', regNo: 'XX00 FC 0001', issuedAt: T0 - DAY, issuedBy: 'u-sup' }],
  ['components', { id: 'fc-t', kind: 'tyre', label: 'Tyre FL', serial: 'T-1', busId: 'fc-b', position: 'FL', state: 'in-service', warrantyMonths: 12, boughtAt: T0 - 30 * DAY, history: [] }],
  ['purchases', { id: 'fc-u', supplier: 'Test Spares', billNo: '7', amount: 500, items: 'Filter', paymentStatus: 'pending', at: T0 - DAY, lines: [] }],
  ['attendance', { id: 'fc-a', userId: 'fc-d', type: 'in', at: T0 - 2 * DAY, late: true }]
];

/* The sheets, who opens each, and what it says when the copy is whole (that runs in the page); last, a store that has not
   been read when the sheet is opened: one that reads its own is not made again by App, and has to ask for itself. */
const SHEETS = {
  'u-owner': [
    ['staffLogins', undefined, () => [W.t('lgCount', [S.cache.users.filter((u) => !u._deleted && ['owner', 'supervisor', 'crewmanager', 'store', 'mechanic', 'office'].indexOf(u.role) >= 0).length])]],
    ['adoption', undefined, () => [W.t('adLogins', [S.cache.users.filter((u) => !u._deleted).length])]],
    ['byCompany', undefined, () => [W.t('coNone1') + ' \u20b90']],
    ['n4Challans', undefined, () => [W.t('n4MNoChallans')]],
    ['n4Trips', undefined, () => [W.t('n4MNoTrips')]],
    ['garageSetup', undefined, () => [W.t('gsNotSet')]],
    ['busMap', undefined, () => [W.t('bmNoneBack'), W.t('bmNoGarage'), W.t('bmNoMatch')]],
    ['warranty', undefined, () => [W.t('skInN', [0]), W.t('skNone')]],
    ['bills', undefined, () => [W.t('ctNoBills')]],
    ['route', { busId: 'fc-c' }, () => [W.t('rtEmpty')]],
    ['route', { busId: 'fc-c' }, () => [W.t('rtEmpty')], 'routes'],
    ['jobHistory', { busId: 'fc-c' }, () => [W.t('n4FlNoHistory')]],
    ['bus', { id: 'fc-c' }, () => [W.t('rtNone'), W.t('n4FlNoHistory'), W.t('baNoTracker'), W.t('lgBusRow', [1])]],
    ['bus', { id: 'gone' }, () => [W.t('n4FlNoBuses')]],
    ['person', { id: 'fc-d' }, () => [W.t('lgNone'), W.t('lgMakeOne', ['Crew One']), W.t('n4FlNoNotes'), W.t('n4FlNoReviewsOf')]],
    ['part', { id: 'fc-p' }, () => [W.t('ctNoHistory')]],
    ['job', { id: 'gone' }, () => [W.t('flJNotFound')]],
    ['insuranceList', undefined, () => [InsureWords.say('poCountBuses', { n: 3 }, 3)]],
    ['insuranceList', undefined, () => [InsureWords.say('poCountBuses', { n: 3 }, 3)], 'policies'],
    ['policy', { busId: 'fc-c' }, () => [W.t('poBNone'), W.t('poSubNone')]],
    ['claims', undefined, () => [W.t('csNoOpen'), W.t('csEmpty')]],
    ['claim', { incidentId: 'gone' }, () => [W.t('pcGone')]],
    ['insurers', undefined, () => [W.t('meInsNone')]],
    ['insurer', { id: null }, () => [W.t('meInsName')]]
  ],
  'u-sup': [
    ['passes', undefined, () => [W.t('gpAtVendorN', [0]), W.t('gpNone')]],
    ['pieces', undefined, () => [W.t('gpPiecesN', [0]), W.t('gpNoPieces')]],
    ['workshop', undefined, () => [W.t('wsOpenN', [1])]],
    ['mechBoard', undefined, () => [W.t('wsSub', [1, 0, 0]), W.t('wsSub', [0, 0, 0])]],
    ['yardMech', { id: 'u-nobody' }, () => [W.t('flYMechNone')]],
    ['rvNames', undefined, () => [W.t('crLeftN', [0]), W.t('crAllDone')]],
    ['gate', { busId: 'fc-b' }, () => [W.t('flGNoCrew'), W.t('flGNoCrewHint')]],
    ['fuelEntry', { busId: 'fc-b' }, () => [W.t('n4FlPnFirst')]],
    ['fuelEntry', { busId: 'fc-b', kind: 'def' }, () => [W.t('n4FlLastKmNone')]]
  ],
  'u-m1': [
    ['myScore', undefined, () => [W.t('wsOpenNow') + ' 1', W.t('wsBack') + ' 0']],
    ['part', { id: 'fc-p' }, () => [W.t('ctNoHistory')]]
  ]
};
/* The boxes to type in, each asked of one person; and the places whose rows say more than a name once the copy is whole. */
const BOXES = {
  'u-owner': { role: 'owner', sheets: [['bills'], ['warranty'], ['jobHistory', { busId: 'fc-b' }]], places: ['inbox', 'buses', 'people', 'stock'] },
  'u-sup': { role: 'supervisor', sheets: [['passes'], ['pieces'], ['workshop'], ['fuelEntry', { busId: 'fc-b' }]], places: ['yard'] },
  'u-m1': { role: 'mechanic', sheets: [], places: ['mywork'] },
  'u-store': { role: 'store', sheets: [], places: ['counter'] }
};
const FOUND = { buses: ['0002', 'XX00 FC 0002', [['n4FlRoad'], ['n4FlShop']]], people: ['crew one', 'Crew One', []] };
/* Sync says that nothing has come; or itself again */
const COMING = (on) => {
  const s = window.Sync;
  if (!window.__info) window.__info = s.info;
  s.info = on ? () => Object.assign({}, window.__info.call(s), { lastSyncAt: null, lastRev: 0, lastRevDeferred: 0, tableMax: 9, status: 'syncing' }) : window.__info;
  return true;
};

const ZERO = /(?:^|[\s(\u00b7\u20b9])0(?=$|[\s)\u00b7])/;
/* What is drawn at the last match of `sel`, on one line. The kit's skeleton says "Loading" to a screen reader. */
const words = async (p, sel) => (await K.text(p, sel)).replace(/\s+/g, ' ');

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir, build: K.sha('aa') }).start();
  const own = await s.addLogins(['crewmanager', 'office', 'conductor']);
  const demo = { owner: 'u-owner', supervisor: 'u-sup', store: 'u-store', mechanic: 'u-m1', driver: 'u-d1' };
  const wrong = [];
  /* somebody signs in on a device that has nothing of theirs */
  const arrive = async (role, o) => {
    const d = await K.device(browser, ORIGIN, o.desk ? K.DESK : K.PHONE);
    await d.addInitScript(HOLD, o.open || 'none');
    const p = await K.pageOn(d), who = own[role] || [demo[role]];
    p.at = o.desk ? '.dk' : '#screen'; p.shut = async () => { K.threw(p).forEach((t) => wrong.push(role + ': ' + t)); await d.close(); };
    await p.goto(ORIGIN + '/next/');
    if (o.before) await p.evaluate(o.before);
    await K.signIn(p, who[0], who[1]);
    if (o.lang) await p.evaluate((l) => { W.setLang(l); Session.redraw({ route: true }); return true; }, o.lang);
    p.loading = await p.evaluate(() => W.t('kitLoading'));
    return p;
  };
  const letGo = (p, which) => p.evaluate((w) => window.__letGo(w), which);
  const said = (p, list) => p.evaluate((l) => l.map((w) => W.t(w[0], w.slice(1))), list);
  /* what a place must not say while the copy is coming: '' when it says none of it, and that it is loading */
  const early = (t, never, loading) => {
    const lies = never.filter((w) => t.indexOf(w) >= 0);
    return lies.length ? 'says "' + lies.join('", "') + '"' : ZERO.test(t) ? 'says 0: ' + t : t.indexOf(loading) < 0 ? 'does not say that it is loading: ' + t : '';
  };
  const whole = async (p, sel, all) => { let t = ''; const ok = await K.until(async () => { t = await words(p, sel); return t && t.indexOf(p.loading) < 0 && all.every((w) => t.indexOf(w) >= 0); }, 10000); return ok ? '' : 'says ' + t; };

  /* ---- F1 every role, every place, a garage with nothing in it */
  /* the places of a role, as the app has them: the name, what to press for it, and what is there once it is drawn */
  const placesOf = async (p, role, desk) => {
    if (desk) return (await p.evaluate((r) => Desk.places(r).map((x) => x.id), role)).map((id) => ({ id, press: ['.dk-item[data-args="' + id + '"]'], shown: '.dk-item.on[data-args="' + id + '"]' }));
    const h = await p.evaluate((r) => App.homes(r), role), out = [];
    for (const tab of h.tabs || [h.home]) {
      const one = { id: tab, press: h.tabs ? ['.k-tab[data-args="' + tab + '"]'] : [], shown: '#screen[data-screen="' + tab + '"]' };
      await enter(p, one);
      const segs = await p.evaluate(() => Array.from(document.querySelectorAll('#screen [data-act="n4Seg"]')).map((e) => e.getAttribute('data-args')));
      if (segs.length) segs.forEach((g) => { const b = '#screen .k-seg-b[data-args="' + g + '"]'; out.push({ id: g, press: one.press.concat(b), shown: b + '.on' }); }); else out.push(one);
    }
    return out;
  };
  const enter = async (p, x) => { for (const b of x.press) await p.click(b); await p.waitForSelector(x.shown, { timeout: 8000 }); };
  const garage = async (role, desk) => {
    const name = 'F1 ' + role + (desk ? ' at a desk, in Hindi' : ' on a phone') + ': ', p = await arrive(role, { desk, lang: desk ? 'hi' : 'en' });
    const all = (await placesOf(p, role, desk)).filter((x) => NOT_ASKED.indexOf(x.id) < 0);
    all.forEach((x) => { x.says = SAYS[SAME[x.id] || x.id]; });
    const unknown = all.filter((x) => !x.says).map((x) => x.id), asked = all.filter((x) => x.says), bad = [];
    for (const x of asked) x.words = await said(p, x.says);
    /* as a place is entered its stores have not been read; a moment later they have */
    for (const x of asked) {
      await enter(p, x);
      for (const ms of [0, 250]) { await K.sleep(ms); const w = early(await words(p, p.at), x.words, p.loading); if (w) { bad.push(x.id + ' ' + w); break; } }
    }
    check(name + 'with nothing come yet, ' + asked.map((x) => x.id).join(', ') + ': loading, nothing empty, no 0', asked.length && !unknown.length && !bad.length, unknown.length ? 'a place this check does not know: ' + unknown : bad.slice(0, 4));
    await letGo(p, 'all'); await K.synced(p);
    const lost = [];
    for (const x of asked) { await enter(p, x); const w = await whole(p, p.at, x.words); if (w) lost.push(x.id + ' ' + w); }
    check(name + 'with the copy whole, what each said before', !lost.length, lost.slice(0, 4));
    await p.shut();
  };
  /* three people at a time: most of it is waiting */
  const everybody = ['owner', 'supervisor', 'crewmanager', 'office', 'store', 'mechanic', 'driver', 'conductor'].map((r) => [r, false]).concat(['owner', 'supervisor', 'office'].map((r) => [r, true]));
  await Promise.all([0, 1, 2].map(async () => { while (everybody.length) await garage(...everybody.shift()); }));

  const put = (records) => s.py('c = S.db(); rev = S._base_rev(c)\nfor store, rec in json.loads(' + JSON.stringify(JSON.stringify(records)) + '): rev = S._upsert_record(c, store, rec["id"], rec, S.now_ms(), rev)\nc.commit(); c.close()');

  /* ---- F2 the rows of the first pages */
  await put(RECORDS);
  const mech = await arrive('mechanic', {}), rest = await said(mech, [['flMNoneTitle'], ['flMNothingElse'], ['flMNothingDone']]);
  await letGo(mech, 'first');
  await K.until(async () => (await words(mech, '#screen')).indexOf('XX00 FC 0001') >= 0, 15000);
  await K.sleep(700);
  let t = await words(mech, '#screen'), w = early(t, rest, mech.loading);
  check('F2 a mechanic: the job is drawn with the first pages, and nothing is said of what may still come', !w && t.indexOf('XX00 FC 0001') >= 0 && t.indexOf('Brake noise') >= 0, w || t);
  await letGo(mech, 'all'); await K.synced(mech);
  w = await whole(mech, '#screen', ['XX00 FC 0001'].concat(rest.slice(1)));
  check('F2 a mechanic: with the copy whole, nothing else and nothing done yet', !w && (await words(mech, '#screen')).indexOf(rest[0]) < 0, w);

  const sup = await arrive('supervisor', {}), badge = () => words(sup, '.k-tab[data-args="inbox"] .k-tab-n'), inYard = await said(sup, [['flYSubOne']]);
  const often = await said(sup, [['n4IBreakWhy', '3', 'engine', '1.3'], ['n4IWaitingN', 3], ['n4IWaitingN', 1]]);   /* the third: no bus has a policy */
  await letGo(sup, 'first');
  await K.until(async () => (await words(sup, '#screen')).indexOf('XX00 FC 0001') >= 0, 15000);
  await K.sleep(700);
  t = await words(sup, '#screen'); w = early(t, inYard, sup.loading);
  check('F2 a supervisor: the bus is drawn with the first pages, and not yet counted', !w && t.indexOf('XX00 FC 0001') >= 0, w || t);
  await sup.click('.k-tab[data-args="inbox"]');
  await K.until(async () => (await words(sup, '#screen')).indexOf('Horn weak') >= 0, 8000);
  t = await words(sup, '#screen'); w = early(t, often, sup.loading);
  const half = await badge();
  check('F2 a supervisor\'s Inbox: the job to sign off is drawn and is on the tab; which bus breaks down more than the others is not said of half of them', !w && t.indexOf('XX00 FC 0003') >= 0 && half === '1', w || { t, half });
  /* F5 all of it is here but the GPS events */
  await letGo(sup, 'most');
  w = await whole(sup, '#screen', often.slice(0, 2));
  check('F2 a supervisor\'s Inbox: with the copy whole it is, and there are three on the tab', !w && await K.until(async () => (await badge()) === '3', 5000), w || await badge());
  await sup.click('.k-tab[data-args="yard"]');
  w = await whole(sup, '#screen', inYard);
  const behind = await sup.evaluate(() => { const i = Sync.info(); return [i.lastRevDeferred, i.tableMax]; });
  check('F2 a supervisor: with the copy whole one bus is in the workshop', !w, w);
  check('F5 and none of that waited for the GPS events, which are still to come', behind[0] < behind[1], behind);
  await sup.evaluate(() => { App.sheet('bus', { id: 'fc-b' }); return true; });
  const [looking, none] = await said(sup, [['baSeenWait'], ['baNoTracker']]), at = '[data-sheet="bus"]';
  await K.until(async () => (await words(sup, at)).indexOf(looking) >= 0, 5000); await K.sleep(700);
  t = await words(sup, at);
  check('F5 a bus: where it was last seen is looked for while they come', t.indexOf(looking) >= 0 && t.indexOf(none) < 0, t);
  await letGo(sup, 'all');
  check('F5 a bus: and is said, on the open sheet, when they are here', await K.until(async () => { t = await words(sup, at); return t.indexOf(none) >= 0 && t.indexOf(looking) < 0; }, 15000), t);
  await sup.shut();

  /* ---- F3 the sheets */
  const people = { 'u-owner': await arrive('owner', { open: 'all' }), 'u-sup': await arrive('supervisor', { open: 'all' }), 'u-m1': mech };
  const show = (p, sheet, args) => p.evaluate((a) => { App.sheet(a.sheet, a.args); return true; }, { sheet, args });
  const clear = async (p) => { await p.evaluate(() => { while (Kit.sheet.top()) Kit.sheet.close(); return true; }); await K.until(() => p.evaluate(() => !document.querySelector('[data-sheet]')), 3000); };
  await Promise.all(Object.keys(SHEETS).map(async (uid) => {
    const p = people[uid];
    await K.synced(p);
    for (const [sheet, args, say, unread] of SHEETS[uid]) {
      const sel = '[data-sheet="' + sheet + '"]', all = await p.evaluate(say);
      await p.evaluate(COMING, true);
      if (unread) await p.evaluate((n) => { delete S.cache[n]; return true; }, unread);
      await show(p, sheet, args);
      await p.waitForSelector(sel, { timeout: 8000 });
      await K.sleep(450);                                        /* its stores have been read, and are said not to be whole */
      const w1 = early(await words(p, sel), all, p.loading);
      await p.evaluate(COMING, false);
      const w2 = await whole(p, sel, all);
      check('F3 ' + sheet + (args && args.id === 'gone' ? ' of one that is not here' : args && args.kind ? ', AdBlue' : unread ? ', opened before its ' + unread + ' were read' : '') + ': waits, and says "' + all[0] + '" by itself', !w1 && !w2, { coming: w1, here: w2 });
      await clear(p);
    }
  }));
  /* a list opened in a form to pick from: before any of it has come, and with something typed */
  const picks = async (p, what, sheet, act, from, none3) => {
    const box = '[data-sheet] .k-search-in', top = '[data-sheet]';
    await p.evaluate(COMING, true);
    await p.evaluate((n) => { S.cache[n] = []; return true; }, from);
    await show(p, sheet); await p.click('[data-sheet="' + sheet + '"] [data-act="' + act + '"]');
    await p.waitForSelector(box, { timeout: 8000 });
    const w0 = early(await words(p, top), await said(p, [[none3, '']]), p.loading);
    await p.evaluate((n) => { DB.markDirty(n); return true; }, from);
    await p.type(box, 'zzz'); await K.sleep(450);
    const nothing = await said(p, [[none3, 'zzz']]), w3 = early(await words(p, top), nothing, p.loading);
    await p.evaluate(COMING, false);
    const w4 = await whole(p, top, nothing), kept = await p.evaluate((b) => { const e = document.querySelector(b); return e && [e.value, e === document.activeElement]; }, box);
    check('F3 ' + what + ' to pick, "zzz" typed: waits, then says there is none; the box keeps it, and the cursor', !w0 && !w3 && !w4 && kept && kept[0] === 'zzz' && kept[1], { opened: w0, coming: w3, here: w4, kept });
    await clear(p);
  };
  const store = await arrive('store', { open: 'all' });
  await K.synced(store);
  await picks(store, 'a part', 'issue', 'ctPickPart', 'parts', 'kitNoResults');
  await picks(people['u-sup'], 'a bus for a tyre', 'gpFit', 'gpPickBus', 'buses', 'shNothing');
  /* the desk keeps a sheet under the one over it, and draws it from what it was opened with when that one closes */
  const desk = await arrive('owner', { desk: true, open: 'all' });
  await K.synced(desk); await desk.evaluate(COMING, true);
  await show(desk, 'n4Trips'); await show(desk, 'n4Challans'); await K.sleep(450);
  const [trips, challans] = await said(desk, [['n4MNoTrips'], ['n4MNoChallans']]), w5 = early(await words(desk, '.dk-detail'), [trips, challans], desk.loading);
  await desk.evaluate(COMING, false);
  const w6 = await whole(desk, '.dk-detail', [challans]);
  await desk.click('.dk-back');
  const w7 = await whole(desk, '.dk-detail', [trips]);
  check('F3 at the desk the sheet under another is drawn again as well', !w5 && !w6 && !w7, [w5, w6, w7]);
  await desk.shut();

  /* ---- F4 a store that cannot be read */
  const broken = await arrive('mechanic', { before: () => { const real = DB.all; DB.all = function (n) { return n === 'jobcards' ? Promise.reject(new Error('this store cannot be read')) : real.apply(DB, arguments); }; return true; } });
  await K.sleep(400);
  const none4 = await said(broken, SAYS.mywork), w8 = early(await words(broken, '#screen'), none4, broken.loading);
  await letGo(broken, 'all');                                    /* K.synced() asks for a copy of which all can be read */
  await K.until(() => broken.evaluate(() => { const i = Sync.info(); return i.tableMax > 0 && i.lastRev >= i.tableMax; }), 15000);
  const w9 = await whole(broken, '#screen', none4);
  check('F4 job cards that cannot be read: loading while the copy comes, and not after it', !w8 && !w9, { coming: w8, here: w9 });
  await broken.shut();

  /* ---- F6 no connection */
  const off = await arrive('driver', {}), needs = await off.evaluate(() => W.t('shOffline')), bus = await said(off, SAYS.me);
  await off.setOffline(true); await letGo(off, 'all');
  await K.until(async () => (await words(off, '#screen')).indexOf(needs) >= 0, 15000);
  t = await words(off, '#screen'); w = early(t, bus, needs);
  check('F6 the connection goes before anything has come: "' + needs + '", and not that there is no bus', !w, w);
  await off.setOffline(false);
  w = await whole(off, '#screen', bus);
  check('F6 and with a connection the copy comes by itself', !w && (await words(off, '#screen')).indexOf(needs) < 0, w);
  await off.shut();

  /* ---- F7 typing while it comes */
  await Promise.all(['phone', 'desk'].map(async (at7) => {
    const p = await arrive('supervisor', { desk: at7 === 'desk' }), find = '#screen .k-search-in', no = await said(p, SAYS.buses.concat([['n4FlNoMatch', '0002']])), count = await said(p, [['n4FlBusesRoad', '3', '2']]);
    if (at7 === 'desk') await p.click('.dk-item[data-args="buses"]'); else { await p.click('.k-tab[data-args="fleet"]'); await p.click('#screen [data-act="n4Seg"][data-args="buses"]'); }
    await p.type(find, '0002'); await K.sleep(400);
    await p.evaluate((b) => { document.querySelector(b).setSelectionRange(1, 1); return true; }, find);
    const w10 = early(await words(p, p.at), no, p.loading);
    await letGo(p, 'all');
    const w11 = await whole(p, p.at, count.concat('XX00 FC 0002')), others = (await words(p, p.at)).indexOf('XX00 FC 0001') >= 0;
    const still = await p.evaluate((b) => { const e = document.querySelector(b); return [e.value, e === document.activeElement, e.selectionStart, e.selectionEnd]; }, find);
    check('F7 "0002" typed in Buses before they came, on the ' + at7 + ': it is there, with the cursor where it was, over that bus and the count of all', !w10 && !w11 && !others && JSON.stringify(still) === '["0002",true,1,1]', { coming: w10, here: w11, others, still });
    await p.shut();
  }));
  /* every other box, of the sheets and of the places, on the pages of F3 */
  await put(MORE);
  people['u-store'] = store;
  const known = [].concat(...Object.keys(BOXES).map((uid) => BOXES[uid].places)), asked7 = [], unknown7 = [];
  await Promise.all(Object.keys(BOXES).map(async (uid) => {
    const p = people[uid], mine = BOXES[uid], none7 = await said(p, [['kitNoResults', 'zzz'], ['n4FlNoMatch', 'zzz'], ['ctNoResults', 'zzz'], ['skNoMatch', 'zzz'], ['shNothing', 'zzz'], ['flMNoMatch'], ['flYEmptyFound'], ['n4FlPnFirst']]);
    if (mine.sheets.length) {
      await p.evaluate(() => { Sync.kick(); return true; });
      await K.until(() => p.evaluate(() => DB.get('attendance', 'fc-a').then((r) => !!r)), 20000);
    }
    const type = async (b, text) => { await p.evaluate((q) => { const e = document.querySelector(q); e.value = ''; e.dispatchEvent(new Event('input', { bubbles: true })); return true; }, b); await p.type(b, text); await K.sleep(450); };
    const typed = async (what, where, b, open, found) => {
      await p.evaluate(COMING, true);
      await open(); await p.waitForSelector(b, { timeout: 8000 });
      let rows = '';
      const list = async () => [await words(p, where), await p.evaluate(() => Array.from(document.querySelectorAll('#screen .n4-pill')).filter((e) => /\d/.test(e.textContent)).length)];
      if (found) {
        await type(b, found[0]);
        const never = await said(p, found[2]), [t7, figures] = await list();
        if (t7.indexOf(found[1]) < 0 || never.some((w) => t7.indexOf(w) >= 0) || figures) rows = 'of the row that has come: ' + t7 + (figures ? ', with a figure' : '');
      }
      const text = /n4-lit$/.test(b) ? '55' : 'zzz';
      await type(b, text);
      await p.evaluate((q) => { document.querySelector(q).setSelectionRange(1, 1); return true; }, b);
      const w10 = early(await words(p, where), none7, p.loading);
      await p.evaluate(COMING, false);
      let t = '';
      const w11 = await K.until(async () => { t = await words(p, where); return t.indexOf(p.loading) < 0 && none7.some((w) => t.indexOf(w) >= 0); }, 10000) ? '' : 'says ' + t;
      const still = await p.evaluate((q) => { const e = document.querySelector(q); return e && [e.value, e === document.activeElement, e.selectionStart, e.selectionEnd]; }, b);
      check('F7 ' + what + ', "' + text + '" typed: waits, then says there is none; the box keeps it, with the cursor where it was', !rows && !w10 && !w11 && JSON.stringify(still) === JSON.stringify([text, true, 1, 1]), { rows, coming: w10, here: w11, still });
      if (found) { await type(b, found[0]); const [t7, figures] = await list(); return t7.indexOf(found[1]) >= 0 && (found[2].length ? (await said(p, found[2])).some((w) => t7.indexOf(w) >= 0) : figures > 0) ? '' : 'the row says no more once the copy is here: ' + t7; }
      return '';
    };
    for (const [sheet, args] of mine.sheets) {
      const at7 = '[data-sheet="' + sheet + '"]';
      await typed(sheet, at7, at7 + (sheet === 'fuelEntry' ? ' #n4-lit' : ' .k-search-in'), () => show(p, sheet, args));
      await clear(p);
    }
    for (const x of await placesOf(p, mine.role, false)) {
      if (NOT_ASKED.indexOf(x.id) >= 0) continue;
      await enter(p, x);
      if (!await p.evaluate(() => !!document.querySelector('#screen .k-search-in'))) continue;
      if (known.indexOf(x.id) < 0) unknown7.push(x.id);
      if (mine.places.indexOf(x.id) < 0) continue;
      asked7.push(x.id);
      const again = async () => { await enter(p, x); await p.evaluate(() => { Session.redraw(); return true; }); await K.sleep(250); };     // a copy does not begin under a screen
      const w12 = await typed(x.id, '#screen', '#screen .k-search-in', again, FOUND[x.id]);
      if (FOUND[x.id]) check('F7 ' + x.id + ': the row that was found says the rest of itself once the copy is here', !w12, w12);
    }
    await p.shut();
  }));
  check('F7 the places with a search box, all asked', asked7.length === known.length && !unknown7.length, { asked7, unknown7 });

  check('nothing went wrong on any page', !wrong.length, wrong.slice(0, 4));
});
