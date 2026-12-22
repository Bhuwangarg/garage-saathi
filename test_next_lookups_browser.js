/* Three lookups as the person who needs them makes them, in a real Chrome on the real server: every job card there is, the
 * reviews by their words and a person's own, and who was on a bus on a day; on the phone and at the desk, and again with no
 * signal. docs/v2/plan/saathi-next-parity-ui.md sections 8, 9 and 10 (its checks C4, C12, C13, C17 and C22 for these).
 *   J  the Yard's Done today leads to every job card, with how many; newest first by when each was opened; a search by bus and
 *      words finds the card, the box keeps the cursor and is the same box after every letter; a card opens and Back returns
 *   R  Reviews: a search by crew, bus, words and day; the chips count it; the box stays; thirty, then thirty more; a person's
 *      See all lists as many as it says, with no button on a card, and is searched too
 *   W  Tonight's foot: choose a bus, choose a day, and it says who; a person opens from it; the bus's own row has the bus
 *      already; at the desk Back to brings the answer back
 *   N  no signal: the job cards and the duty log answer from the device, opened again with no signal at all; the reviews
 *      say that they need a connection, and come by themselves when there is one
 *   L  in Hindi at 360 px nothing on these sheets is cut
 *   P  a login without the capability has none of the rows, and the lock sheet if it gets there anyway
 *
 * Run: node test_next_lookups_browser.js        (exits non-zero on any failure)
 * Env: NEXTLOOKUPS_PORT   port for the server (default 8797; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTLOOKUPS_ROOT   another copy of the app to serve
 *      NEXTLOOKUPS_SHOTS  a folder for a picture of each state, to look at
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const path = require('path');
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const PORT = Number(process.env.NEXTLOOKUPS_PORT || 8797), ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const SMALL = { viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 };

/* Two buses and their crew; the log begins sixty days ago at 09:30; three days ago at 14:10 one driver took over from the
   other. 230 job cards, the oldest touched last. 35 nights of reviews of the first bus, and one of nobody's. */
const SEED = `
H = 3600000; D = 24 * H; now = S.now_ms(); mid = (now + 19800000) // D * D - 19800000
c = S.db(); rev = [S._base_rev(c)]
def put(st, i, d): rev[0] = S._upsert_record(c, st, i, dict(d, id=i), now, rev[0])
ymd = lambda t: time.strftime("%Y-%m-%d", time.gmtime((t + 19800000) / 1000.0))
put("buses", "b-lk-1", {"regNo": "XX00 LK 0001", "model": "Test Coach", "company": "Company A", "status": "active", "odometer": 100000})
put("buses", "b-lk-2", {"regNo": "XX00 LK 0002", "model": "Test Coach", "status": "active", "odometer": 100000})
put("drivers", "d-lk-a", {"name": "Test Arun", "crewRole": "driver", "active": True})
put("drivers", "d-lk-b", {"name": "Test Bhanu", "crewRole": "driver", "active": True, "busId": "b-lk-1"})
put("drivers", "d-lk-c", {"name": "Test Chetan", "crewRole": "conductor", "active": True, "busId": "b-lk-1"})
duty = lambda i, who, name, bus, role, at: put("dutylog", i, {"at": at, "crewId": who, "crewName": name, "role": role, "busId": bus, "reason": "assign"})
duty("dl-lk-1", "d-lk-a", "Test Arun", "b-lk-1", "driver", mid - 60 * D + 9 * H + H // 2)
duty("dl-lk-2", "d-lk-c", "Test Chetan", "b-lk-1", "conductor", mid - 60 * D + 9 * H + H // 2)
duty("dl-lk-3", "d-lk-a", "Test Arun", None, "driver", mid - 3 * D + 14 * H + H // 6)
duty("dl-lk-4", "d-lk-b", "Test Bhanu", "b-lk-1", "driver", mid - 3 * D + 14 * H + H // 6)
for i, (hh, st, who) in enumerate([(19, "held", "Test Arun"), (20, "released", "Test Bhanu")]):
    put("gatechecks", "gc-lk-%d" % i, {"busId": "b-lk-1", "regNo": "XX00 LK 0001", "date": ymd(mid - 3 * D), "startedAt": mid - 3 * D + hh * H, "status": st, "driverName": who, "userId": "u-sup", "items": []})
for i in range(230):
    put("jobcards", "j-lk-%03d" % i, {"busId": "b-lk-%d" % (1 + i % 2), "problem": "Alternator belt" if i == 201 else "Test fault %d" % i, "priority": "medium", "type": "general", "status": "open",
        "assignedTo": "", "assignees": [], "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - i * H, "updatedAt": now - (230 - i) * H, "createdBy": "u-sup", "externalVendor": "Test Vendor with a long name, Test City" if i == 0 else ""})
put("rbservices", "sv-lk", {"routeIds": ["rt-lk"], "startTime": "21:00"})
for i in range(35):
    t = mid - (4 + i) * D + 21 * H
    put("rbassign", "as-lk-%d" % i, {"serviceId": "sv-lk", "date": ymd(t), "obs": [{"at": t - H // 2, "vehicleNo": "XX00LK0001", "driver1": "", "driver2": "", "cro": ""}]})
    put("rbreviews", "rv-lk-%d" % i, {"pnr": "7770%03d" % i, "routeId": "rt-lk", "boardAt": ymd(t) + " 22:00:00", "stars": 1 if i == 2 else 5, "comment": "Late and rude" if i == 2 else "Test words %d" % i, "tags": [], "source": "Test City A", "dest": "Test City B"})
put("rbreviews", "rv-lk-none", {"pnr": "7779999", "routeId": "nowhere", "boardAt": ymd(now - D) + " 22:00:00", "stars": 2, "comment": "Nobody knows which bus", "tags": []})
c.commit(); c.close(); out["mid"] = mid`;

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: process.env.NEXTLOOKUPS_ROOT || __dirname, port: PORT, dir }).start();
  const r = await s.py(SEED);
  if (r.err) throw new Error('the records: ' + r.err);
  const DAY = 86400000, MID = r.mid, ymd = (n) => { const d = new Date(MID - n * DAY); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const office = (await s.addLogins(['office'])).office;
  const sup = await K.pageOn(await K.device(browser, ORIGIN, SMALL)), own = await K.pageOn(await K.device(browser, ORIGIN, SMALL));
  const desk = await K.pageOn(await K.device(browser, ORIGIN, K.DESK)), off = await K.pageOn(await K.device(browser, ORIGIN, SMALL));
  await Promise.all([[sup, 'u-sup'], [own, 'u-owner'], [desk, 'u-owner'], [off, office[0], office[1]]].map(async ([p, u, pin]) => { await p.goto(ORIGIN + '/next/'); await K.signIn(p, u, pin); await K.synced(p); }));

  const shot = async (p, name) => { if (process.env.NEXTLOOKUPS_SHOTS) { await sleep(350); await p.screenshot({ path: path.join(process.env.NEXTLOOKUPS_SHOTS, name + '.png') }); } };
  const say = (p, sel) => p.evaluate((q) => { const a = document.querySelectorAll(q), e = a[a.length - 1]; if (!e) return null;
    const faces = Array.from(e.querySelectorAll('.k-av')); faces.forEach((x) => { x.style.display = 'none'; });      // a face's initials are not what it says
    const t = e.innerText.replace(/\s+/g, ' ').trim(); faces.forEach((x) => { x.style.display = ''; }); return t; }, sel);
  const says = (p, sel, re, ms) => until(async () => re.test((await say(p, sel)) || ''), ms || 5000);
  const drawn = (p, sel) => p.evaluate((q) => document.querySelectorAll(q).length, sel);
  /* each letter on its own, as somebody types; then whether the box still is the one first drawn, with the cursor at its end */
  const typeIn = async (p, sel, words) => {
    await p.click(sel);
    await p.evaluate((q) => { document.querySelector(q).__same = 1; return true; }, sel);
    for (const ch of words) await p.type(sel, ch);
    return p.evaluate((q) => { const b = document.querySelector(q), a = document.activeElement; return { same: !!b && b.__same === 1, on: a === b, value: b && b.value, at: b && b.selectionStart }; }, sel);
  };
  const kept = (v, words) => v.same && v.on && v.value === words && v.at === words.length;
  const setDay = (p, day) => p.evaluate((d) => { const b = document.querySelector('#ww-day'); b.value = d; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new Event('change', { bubbles: true })); return b.value; }, day);
  const shut = async (p) => { for (let i = 0; i < 4 && await p.$('.k-sheet .k-close'); i++) { await p.evaluate(() => { const a = document.querySelectorAll('.k-sheet .k-close'); a[a.length - 1].click(); return true; }); await sleep(420); if (await p.$('.k-dialog')) return false; } return !(await p.$('.k-sheet')); };
  const sheet = (n) => '.k-sheet[data-sheet="' + n + '"]';
  let v;

  /* ---- J: every job card, the supervisor's phone */
  await sup.click('.k-tab[data-args="yard"]');
  await sup.click('#screen [data-act="flSeg"][data-args="done"]');
  const every = '#screen [data-control="yard-everyjob"]';
  check('J the Yard\'s Done today ends in "Every job card" with how many there are', await says(sup, every, /^Every job card 230$/), await say(sup, every));
  await shot(sup, 'yard-done-en');
  await sup.click(every);
  await sup.waitForSelector(sheet('jobHistory') + ' [data-act="jhOpen"]', { timeout: 8000 });
  await sleep(350);
  v = await sup.evaluate(() => ({ title: document.querySelector('.k-sheet-title').innerText, ids: Array.from(document.querySelectorAll('[data-act="jhOpen"]')).map((e) => e.getAttribute('data-args')), n: document.querySelector('.n4-count').innerText, more: document.querySelector('[data-act="jhMore"]').innerText.trim() }));
  check('J C12 every bus\'s cards, newest opened first though the oldest were touched last: 200, and 30 more to show',
    v.title === 'Every job card' && v.n === '230 job cards' && v.ids.length === 200 && v.ids.every((x, i) => x === 'j-lk-' + String(i).padStart(3, '0')) && v.more === 'Show 30 more', { title: v.title, n: v.n, first: v.ids.slice(0, 5), len: v.ids.length, more: v.more });
  await shot(sup, 'jobs-en');
  await sup.click('[data-act="jhMore"]');
  check('J Show more adds the rest', await until(async () => (await drawn(sup, '[data-act="jhOpen"]')) === 230, 3000));
  v = await typeIn(sup, '#jh-q', 'lk0002 alternator');
  const one = await until(async () => (await drawn(sup, '[data-act="jhOpen"]')) === 1, 3000);
  check('J a bus and a word find one card, and the box is the same box with the cursor in it', one && kept(v, 'lk0002 alternator') && /^1 of 230 match$/.test(await say(sup, '.n4-count')), { v, n: await say(sup, '.n4-count') });
  check('J the row says which bus it is about', /XX00 LK 0002 ·/.test(await say(sup, '[data-act="jhOpen"]') || ''), await say(sup, '[data-act="jhOpen"]'));
  await shot(sup, 'jobs-found-en');
  await sup.click('[data-act="jhOpen"]');
  check('J a tap opens the card', await says(sup, sheet('job'), /Alternator belt/), await say(sup, '.k-sheet'));
  await sup.evaluate(() => { history.back(); return true; });
  check('J Back returns to the list as it was searched', await until(async () => !(await sup.$(sheet('job'))) && (await sup.evaluate(() => (document.querySelector('#jh-q') || {}).value)) === 'lk0002 alternator' && (await drawn(sup, '[data-act="jhOpen"]')) === 1, 5000));
  await sleep(400);
  await typeIn(sup, '#jh-q', 'zz');
  check('J nothing found is said', await says(sup, sheet('jobHistory'), /0 of 230 match Nothing matches lk0002 alternatorzz/), await say(sup, sheet('jobHistory')));
  await shot(sup, 'jobs-none-en');
  check('J a search asks nothing when the sheet closes', await shut(sup));

  /* ---- W: who was on it, from Tonight */
  await sup.click('.k-tab[data-args="tonight"]');
  const was = '#screen [data-control="tonight-whowas"]';
  check('W Tonight\'s foot asks who was on a bus', await says(sup, was, /^Who was on a bus that day$/), await say(sup, was));
  await shot(sup, 'tonight-foot-en');
  await sup.click(was);
  await sup.waitForSelector('[data-control="whowas-bus"]', { timeout: 5000 });
  await sleep(350);
  check('W with no bus chosen it says Choose, and answers nothing', /Bus Choose/.test(await say(sup, '[data-control="whowas-bus"]')) && (await say(sup, '#ww-answer')) === '', await say(sup, sheet('whoWas')));
  await shot(sup, 'who-empty-en');
  await sup.click('[data-control="whowas-bus"]');
  await sup.waitForSelector('#ww-bq', { timeout: 5000 });
  await shot(sup, 'who-find-en');
  v = await typeIn(sup, '#ww-bq', 'lk00 01');
  check('W the finder: spaces or none, one bus, the same box', kept(v, 'lk00 01') && await until(async () => (await drawn(sup, '[data-act="wwPickBus"]')) === 1, 2000), v);
  await sup.click('[data-act="wwPickBus"]');
  check('W chosen: today\'s two groups, at once', await says(sup, '#ww-answer', /^DRIVERS Test Bhanu all day CONDUCTOR Test Chetan all day/i), await say(sup, '#ww-answer'));
  v = await sup.evaluate(() => { const e = document.activeElement; return e && e.getAttribute('data-act'); });
  check('W and the focus is on the row that asked', v === 'wwBus', v);
  await setDay(sup, ymd(3));
  check('W the day the drivers changed: both, with the time, and the two gate checks in order',
    await says(sup, '#ww-answer', /^DRIVERS Test Arun until 14:10 Test Bhanu from 14:10 CONDUCTOR Test Chetan all day GATE CHECK Test Arun 19:00 · Held Test Bhanu 20:00 · Released/i), await say(sup, '#ww-answer'));
  await shot(sup, 'who-change-en');
  await setDay(sup, ymd(60));
  check('W the day the log begins says from when it knows', await says(sup, '#ww-answer', /^Recorded from 09:30\. Before that, not known\. DRIVERS Test Arun from 09:30/i), await say(sup, '#ww-answer'));
  await shot(sup, 'who-partial-en');
  await setDay(sup, ymd(61));
  const began = new Date(MID - 60 * DAY);
  check('W before it, it is not recorded, with the day it starts', await says(sup, '#ww-answer', new RegExp('^Not recorded\\. The duty log starts on ' + began.getDate() + ' ' + MON[began.getMonth()].slice(0, 3))), await say(sup, '#ww-answer'));
  await shot(sup, 'who-before-en');
  await setDay(sup, ymd(3));
  await sup.click('[data-act="wwPerson"][data-args="d-lk-a"]');
  check('W a person opens from the answer', await says(sup, sheet('person'), /Test Arun/), await say(sup, '.k-sheet'));

  /* ---- R: that person's reviews, from there */
  const all = sheet('person') + ' [data-control="person-reviews-all"]';
  await says(sup, sheet('person'), /See all 35/, 15000);
  check('R the person sheet: See all 35', (await say(sup, all)) === 'See all 35', await say(sup, sheet('person')));
  await shot(sup, 'person-en');
  await sup.click(all);
  await sup.waitForSelector('#rf-q', { timeout: 8000 });
  await sleep(350);
  v = await sup.evaluate(() => { const e = document.querySelector('[data-control="personreviews-list"]'); return { n: e.querySelector('.n4-count').innerText, cards: e.querySelectorAll('.n4-rv').length, buttons: Array.from(e.querySelectorAll('button')).map((b) => b.innerText.trim()) }; });
  check('R it lists thirty of the 35, Show 5 more, and no other button', v.n === '35 reviews' && v.cards === 30 && v.buttons.join() === 'Show 5 more', v);
  await shot(sup, 'person-reviews-en');
  await sup.click('[data-act="rfMore"]');
  check('R and then all of them', await until(async () => (await drawn(sup, sheet('personReviews') + ' .n4-rv')) === 35, 2000));
  v = await typeIn(sup, '#rf-q', 'rude');
  check('R a word finds one of them, in the same box', kept(v, 'rude') && await says(sup, sheet('personReviews') + ' .n4-count', /^1 review$/), { v, n: await say(sup, sheet('personReviews') + ' .n4-count') });
  await shot(sup, 'person-reviews-found-en');
  check('R none of it asks before it closes', await shut(sup));

  /* ---- R: Reviews, the owner's phone */
  await own.click('.k-tab[data-args="fleet"]');
  await own.click('#screen [data-act="n4Seg"][data-args="reviews"]');
  await own.waitForSelector('#n4-rvq', { timeout: 15000 });
  const chips = () => own.evaluate(() => Array.from(document.querySelectorAll('#n4-rv-list [data-act="n4Rv"]')).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).join(', '));
  check('R Reviews: how many of each, before any search', (await chips()) === 'All 36, Low ratings 2, Not traced 1' && (await drawn(own, '#n4-rv-list .n4-rv')) === 30, await chips());
  await shot(own, 'reviews-en');
  const eighth = new Date(MID - 8 * DAY), word = eighth.getDate() + ' ' + MON[eighth.getMonth()].toLowerCase();
  for (const [q, want, n] of [['chetan rude', 'All 1, Low ratings 1, Not traced 0', 1], ['lk0001 words 33', 'All 1, Low ratings 0, Not traced 0', 1], ['nobody knows', 'All 1, Low ratings 1, Not traced 1', 1]]) {
    v = await typeIn(own, '#n4-rvq', q);
    check('R C13 "' + q + '": ' + want + ', in the same box', kept(v, q) && await until(async () => (await chips()) === want && (await drawn(own, '#n4-rv-list .n4-rv')) === n, 3000), { v, chips: await chips() });
    if (q === 'chetan rude') await shot(own, 'reviews-found-en');
    await own.clear('#n4-rvq');
  }
  await typeIn(own, '#n4-rvq', word);
  /* each word is found on its own, so "4 december" is on the night of the 14th too: every night that says both, and no other */
  const nights = Array.from({ length: 35 }, (_, i) => { const d = new Date(MID - (4 + i) * DAY); return (d.getDate() + ' ' + MON[d.getMonth()] + ' XX00LK0001 Test words ' + (i === 2 ? '' : i)).toLowerCase(); }).filter((t) => word.split(' ').every((w) => t.indexOf(w) >= 0)).length;
  check('R a day with its month in full finds that night', await until(async () => (await drawn(own, '#n4-rv-list .n4-rv')) === nights, 3000) && new RegExp('(^| )' + eighth.getDate() + ' ' + MON[eighth.getMonth()].slice(0, 3)).test(await say(own, '#n4-rv-list .n4-rvs')), { nights, said: await say(own, '#n4-rv-list') });
  await own.click('[data-act="n4Rv"][data-args="low"]');
  check('R a chip narrows what the search found, and says so when nothing is left', await says(own, '#n4-rv-list', /No reviews under Low ratings/), await say(own, '#n4-rv-list'));
  await own.clear('#n4-rvq'); await typeIn(own, '#n4-rvq', 'xyzzy');
  check('R nothing found is said, with every chip at 0', await says(own, '#n4-rv-list', /^All 0 Low ratings 0 Not traced 0 Nothing matches xyzzy$/), await say(own, '#n4-rv-list'));
  await shot(own, 'reviews-none-en');
  await own.clear('#n4-rvq');
  await own.click('[data-act="n4Rv"][data-args="all"]');

  /* ---- W and J at the owner's desk */
  await desk.click('.dk-item[data-args="buses"]');
  await desk.evaluate(() => { App.sheet('bus', { id: 'b-lk-1' }); return true; });
  const day2 = '[data-control="bus-onanotherday"]';
  await desk.waitForSelector(day2, { timeout: 8000 });
  await shot(desk, 'desk-bus-en');
  await desk.click(day2);
  await desk.waitForSelector('#ww-day', { timeout: 5000 });
  check('W desk: from a bus the bus is there already, and today is answered', await says(desk, '#ww-answer', /Test Bhanu all day/) && /XX00 LK 0001/.test(await say(desk, '[data-control="whowas-bus"]')), await say(desk, '#ww-answer'));
  await setDay(desk, ymd(3));
  await says(desk, '#ww-answer', /until 14:10/);
  await shot(desk, 'desk-who-en');
  await desk.click('[data-act="wwPerson"][data-args="d-lk-a"]');
  await until(() => desk.evaluate(() => !document.querySelector('#ww-day') || !document.querySelector('#ww-day').offsetParent), 3000);
  await desk.evaluate(() => { const b = document.querySelector('[data-act="dkBack"], .dk-d-back button, .dk-d-back'); if (b) b.click(); else history.back(); return true; });
  check('W desk: Back to brings the bus, the day and the answer back', await says(desk, '#ww-answer', /Test Arun until 14:10/) && (await desk.evaluate(() => document.querySelector('#ww-day').value)) === ymd(3), await say(desk, '#ww-answer'));
  await desk.evaluate(() => { App.sheet('jobHistory', {}); return true; });
  await desk.waitForSelector('[data-act="jhOpen"]', { timeout: 5000 });
  v = await typeIn(desk, '#jh-q', 'alternator');
  check('J desk: the same list and search in the pane', kept(v, 'alternator') && await until(async () => (await drawn(desk, '[data-act="jhOpen"]')) === 1, 3000), v);
  await shot(desk, 'desk-jobs-en');
  await desk.evaluate(() => { App.sheet('personReviews', { id: 'd-lk-a' }); return true; });
  check('R desk: the same reviews in the pane', await says(desk, '[data-control="personreviews-list"]', /35 reviews/, 15000));
  await shot(desk, 'desk-person-reviews-en');

  /* ---- P: the office holds reviews and neither of the others */
  v = await off.evaluate(() => {
    const ctx = App.context(), rows = (h, rec) => App.slotRows(h, ctx, rec).join('');
    return { yard: /yard-everyjob/.test(rows('yardDone')), foot: /tonight-whowas/.test(rows('tonightFoot')), bus: /bus-onanotherday/.test(rows('busCrew', { id: 'b-lk-1' })) };
  });
  const lock = [];
  for (const [n, a] of [['jobHistory', {}], ['whoWas', { busId: 'b-lk-1' }]]) {
    await off.evaluate((x) => { App.sheet(x.n, x.a); return true; }, { n, a });
    await says(off, sheet(n), /You cannot open this/, 3000);
    lock.push(await say(off, sheet(n)));
    await shut(off);
  }
  check('P C4 C22 the office has none of the three rows, and the lock sheet if it gets there anyway', !v.yard && !v.foot && !v.bus && lock.every((x) => /You cannot open this Ask the owner if you need it\./.test(x || '') && !/LK 000/.test(x)), { v, lock });
  await off.evaluate(() => { App.sheet('personReviews', { id: 'd-lk-a' }); return true; });
  check('P and the reviews it holds', await says(off, sheet('personReviews'), /35 reviews/, 15000), await say(off, sheet('personReviews')));

  /* ---- N: no signal, and the app opened again without any */
  await sleep(500);
  for (const p of [sup, own]) await p.setOffline(true);
  await sup.goto(ORIGIN + '/next/'); await K.inside(sup);
  await own.goto(ORIGIN + '/next/'); await K.inside(own);
  await sup.evaluate(() => { App.sheet('jobHistory', {}); return true; });
  check('N no signal: every job card from the device, and when it was last updated', await says(sup, sheet('jobHistory'), /230 job cards.*Updated /, 10000), (await say(sup, sheet('jobHistory')) || '').slice(0, 200));
  await typeIn(sup, '#jh-q', 'alternator');
  check('N no signal: and its search', await until(async () => (await drawn(sup, '[data-act="jhOpen"]')) === 1, 3000));
  await shut(sup);
  await sup.evaluate(() => { App.sheet('whoWas', { busId: 'b-lk-1' }); return true; });
  await sup.waitForSelector('#ww-day', { timeout: 5000 });
  await setDay(sup, ymd(3));
  check('N no signal: who was on the bus, from the device', await says(sup, '#ww-answer', /Test Arun until 14:10.*Updated /, 5000), await say(sup, '#ww-answer'));
  await shut(sup);
  await own.evaluate(() => { App.sheet('personReviews', { id: 'd-lk-a' }); return true; });
  check('N no signal: the reviews need a connection, and say so', await says(own, sheet('personReviews'), /Needs a connection to read the reviews\./, 10000), await say(own, sheet('personReviews')));
  await shot(own, 'person-reviews-offline-en');
  await own.setOffline(false);
  check('N the signal back: they come by themselves, with the search', await says(own, sheet('personReviews'), /35 reviews/, 15000) && !!(await own.$('#rf-q')), await say(own, sheet('personReviews')));
  await sup.setOffline(false);

  /* ---- L: Hindi at 360 px. What is cut is what is wider than its box */
  const cut = (p) => p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet .k-btn span, .k-sheet .k-seg-b, .k-sheet .k-chip, .k-sheet .k-field-l, .k-sheet .k-row-sub, .k-sheet .k-row-r, .k-sheet .k-row-sub .sh-wrap, #n4-rv-list .k-chip')).filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.innerText));
  for (const p of [sup, own]) { await p.evaluate(() => { localStorage.setItem('nextLang', 'hi'); return true; }); await p.goto(ORIGIN + '/next/'); await K.inside(p); }
  const seen = {};
  await sup.evaluate(() => { App.sheet('jobHistory', {}); return true; });
  await says(sup, sheet('jobHistory'), /230 जॉब कार्ड/, 8000); seen.jobs = await cut(sup); await shot(sup, 'jobs-hi'); await shut(sup);
  await sup.evaluate(() => { App.sheet('whoWas', { busId: 'b-lk-1' }); return true; });
  await sup.waitForSelector('#ww-day', { timeout: 5000 });
  await setDay(sup, ymd(3)); await says(sup, '#ww-answer', /14:10 तक/); seen.who = await cut(sup); await shot(sup, 'who-change-hi');
  await setDay(sup, ymd(60)); await says(sup, '#ww-answer', /दर्ज है/); seen.partial = await cut(sup); await shot(sup, 'who-partial-hi');
  await setDay(sup, ymd(61)); await says(sup, '#ww-answer', /दर्ज नहीं/); await shot(sup, 'who-before-hi');
  await sup.click('[data-control="whowas-bus"]'); await sup.waitForSelector('#ww-bq'); seen.find = await cut(sup); await shot(sup, 'who-find-hi'); await shut(sup);
  await own.evaluate(() => { App.sheet('personReviews', { id: 'd-lk-a' }); return true; });
  await says(own, sheet('personReviews'), /35 रिव्यू/, 15000); seen.person = await cut(own); await shot(own, 'person-reviews-hi'); await shut(own);
  await own.click('.k-tab[data-args="fleet"]'); await own.click('#screen [data-act="n4Seg"][data-args="reviews"]');
  await own.waitForSelector('#n4-rvq', { timeout: 15000 }); await typeIn(own, '#n4-rvq', 'chetan'); await sleep(200); seen.reviews = await cut(own); await shot(own, 'reviews-hi');
  check('L C17 in Hindi at 360 px nothing on them is cut', Object.keys(seen).length === 6 && Object.keys(seen).every((k) => !seen[k].length), seen);
  if (process.env.NEXTLOOKUPS_SHOTS) {
    await sup.click('.k-tab[data-args="tonight"]'); await sup.waitForSelector(was); await sup.evaluate((q) => { document.querySelector(q).scrollIntoView(); return true; }, was); await shot(sup, 'tonight-foot-hi');
    await sup.click('.k-tab[data-args="yard"]'); await sup.click('#screen [data-act="flSeg"][data-args="done"]'); await sup.waitForSelector(every); await shot(sup, 'yard-done-hi');
    await desk.evaluate(() => { localStorage.setItem('nextLang', 'hi'); return true; }); await desk.goto(ORIGIN + '/next/'); await K.inside(desk);
    await desk.evaluate(() => { App.sheet('whoWas', { busId: 'b-lk-1' }); return true; }); await desk.waitForSelector('#ww-day'); await setDay(desk, ymd(3)); await shot(desk, 'desk-who-hi');
    await desk.evaluate(() => { App.sheet('jobHistory', {}); return true; }); await desk.waitForSelector('#jh-q'); await shot(desk, 'desk-jobs-hi');
    await desk.evaluate(() => { App.sheet('personReviews', { id: 'd-lk-a' }); return true; }); await says(desk, '[data-control="personreviews-list"]', /35/, 9000); await shot(desk, 'desk-person-reviews-hi');
  }

  const wrong = [sup, own, desk, off].reduce((a, p) => a.concat(K.threw(p)), []);
  check('nothing went wrong on the four pages', !wrong.length, wrong);
});
