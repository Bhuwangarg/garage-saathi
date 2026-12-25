/* A page and the copy in memory (S.cache): a real Chrome, the real server, every place each role has.
 *
 *   M1  somebody signs in again on the page that was left open: the same person after signing out, the same person after the
 *       session ended (12 hours), another person of the same role. Every place says what it says after the app was opened
 *       afresh. What had been asked for was remembered for as long as the page was open, and the copy in memory was a new,
 *       empty one: Today and Money said "Loading", the Inbox had no number and the Counter no history until the app was
 *       closed and opened (in the live app until 25 Dec 2026).
 *   M2  a page opened while only one of its stores is in memory: nothing on it moves when the others have been read. The
 *       list of buses was drawn by number and then by who is in the workshop; a press on its way opened the bus above
 *       (GitHub, 25 Dec 2026: test_next_supply_browser.js P5, a breakdown written against the wrong bus).
 *   M3  the same for the first page of a role, straight after the app is opened.
 *   M4  Insurance on a phone's first open: while the server is being asked which buses run, the page does not say that it
 *       could not be checked, and nothing moves when the answer is here; when no answer comes it says so.
 *   M5  People: the reviews and the GPS events put the list in another order, and not under a hand.
 *
 * Run: node test_next_memory_browser.js        (exits non-zero on any failure)
 * Env: NEXTMEM_PORT  port for the server (default 8799; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTMEM_ROOT  the tree under test, by default this one
 *      NEXTMEM_ONLY  a pattern: only the parts whose name it matches run
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0.
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTMEM_ROOT || __dirname);
const PORT = Number(process.env.NEXTMEM_PORT || 8799);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const ONLY = process.env.NEXTMEM_ONLY ? new RegExp(process.env.NEXTMEM_ONLY) : null;
const { sleep, until } = K;

/* Twelve buses whose order by number is not their order by state, and something of every kind a page counts. */
const SEED = `c = S.db(); rev = S._base_rev(c); now = S.now_ms(); DAY = 86400000
import datetime
def put(store, id, r, at=None):
    global rev
    rev = S._upsert_record(c, store, id, dict(r, id=id), at or now - DAY, rev)
def iso(d): return datetime.datetime.utcfromtimestamp((now + d * DAY) / 1000).strftime("%Y-%m-%d")
for i in range(1, 13):
    put("buses", "b-%02d" % i, {"regNo": "XX00 MV %04d" % i, "model": "Test", "status": "active", "odometer": 100000 + i, "insuranceExpiry": iso(400 if i not in (9, 10) else 6), "pucExpiry": iso(300 if i != 11 else 3)})
    put("drivers", "d-%02d" % i, {"name": "Test Crew %02d" % i, "crewRole": "driver" if i % 3 else "conductor", "status": "active", "busId": "b-%02d" % i, "driverSlot": 1 if i % 3 else None, "phone": "90000000%02d" % i, "docs": {}})
for i in range(1, 31):
    put("fuel", "f-%02d" % i, {"busId": "b-%02d" % (i % 12 + 1), "litres": 100 + i, "cost": 9000 + i, "odometer": 100000 + i * 300, "at": now - i * DAY // 2, "full": True, "by": "u-sup", "pump": "Test pump"})
st = ["open", "open", "in-progress", "done", "done", "verified", "open", "done"]
for i in range(1, 9):
    r = {"busId": "b-%02d" % (13 - i), "problem": "Card %d" % i, "priority": "high" if i == 3 else "medium", "type": "general", "status": st[i-1], "assignedTo": "u-m1" if i in (1, 3, 4) else "", "assignees": ["u-m1"] if i in (1, 3, 4) else [],
         "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [{"id": "rq-%d" % i, "partId": "p-01", "qty": 1, "status": "requested", "by": "u-m1", "at": now - 3600000}] if i in (1, 3) else [], "createdBy": "u-sup", "createdAt": now - i * DAY}
    if st[i-1] in ("done", "verified"): r.update(closedAt=now - DAY // 2, closedBy="u-m1", labourHours=2)
    if st[i-1] == "verified": r.update(verifiedAt=now - DAY // 3, verifiedBy="u-sup")
    put("jobcards", "j-%d" % i, r)
put("jobcards", "j-away", {"busId": "b-05", "problem": "Gearbox", "priority": "medium", "type": "general", "status": "open", "assignedTo": "", "assignees": [], "outside": True, "outsideCity": "Testpur", "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "createdBy": "u-sup", "createdAt": now - 2 * DAY})
for i in range(1, 11):
    put("parts", "p-%02d" % i, {"name": "Part %02d" % i, "partNo": "T-%d" % i, "category": "Test", "qty": 5 if i % 3 else 0, "reorderLevel": 2, "unitCost": 100 * i, "unit": "pc", "location": "A%d" % i})
    put("ledger", "l-%02d" % i, {"partId": "p-%02d" % i, "qty": -1, "type": "issue", "busId": "b-01", "at": now - i * 3600000, "by": "u-store", "cost": 100})
put("audits", "au-1", {"at": now - 2 * DAY, "by": "u-store", "lines": [{"partId": "p-01", "counted": 5, "expected": 5}], "status": "done"})
for i in range(1, 7):
    put("vendors", "v-%d" % i, {"name": "Test Shop %d" % i, "phone": "", "gstin": "", "city": "Testpur"})
    put("purchases", "pu-%d" % i, {"vendorId": "v-%d" % i, "supplier": "Test Shop %d" % i, "billNo": "T%d" % i, "amount": 1000 * i, "paymentStatus": "pending" if i % 2 else "paid", "at": now - i * DAY})
    put("challans", "ch-%d" % i, {"busId": "b-%02d" % i, "regNo": "XX00 MV %04d" % i, "challanNo": "C%d" % i, "amount": 500 * i, "status": "pending", "at": now - i * DAY, "offence": "Test"})
for i in range(1, 4):
    put("breakdowns", "bd-%d" % i, {"busId": "b-04", "system": "brakes", "description": "test %d" % i, "at": now - i * DAY, "place": "Testpur", "odometer": 0, "downtimeHours": 3, "towed": False, "jobId": None, "reportedBy": "u-sup"})
    put("driverreports", "dr-%d" % i, {"busId": "b-%02d" % i, "driverId": "d-%02d" % i, "text": "Report %d" % i, "type": "defect", "safe": i != 2, "status": "open", "at": now - i * 3600000, "by": "u-d1"})
    put("incidents", "in-%d" % i, {"driverId": "d-%02d" % (13 - i), "busId": "b-%02d" % i, "type": "accident", "note": "Test", "at": now - i * DAY, "by": "u-sup"})
    put("policies", "po-%d" % i, {"busId": "b-%02d" % (i + 5), "insurer": "Test", "policyNo": "P%d" % i, "from": iso(-360), "to": iso(4 * i), "premium": 40000})
for i in range(1, 6):
    put("trips", "t-%d" % i, {"busId": "b-%02d" % i, "date": iso(0), "from": "A", "to": "B", "driverId": "d-%02d" % i, "status": "planned", "at": now})
put("digest", "dg-1", {"week": iso(-7), "text": "A quiet week.", "at": now - DAY})
c.commit(); c.close()`;

/* The reads held back, and let go. */
const HOLD = `(() => { const real = Cache.load; let kept = [];
  window.__held = () => kept.length;
  Cache.load = function (names) { const a = arguments, me = this; return new Promise((go) => kept.push(() => go(real.apply(me, a)))); };
  window.__go = () => { Cache.load = real; const all = kept; kept = []; all.forEach((g) => g()); return true; }; return true; })()`;
/* The same from the first line of the page on: what a page names is held, what sync reads again is not. */
const HOLD_EARLY = () => {
  if (localStorage.getItem('__hold') !== '1') return;
  let C, kept = [];
  Object.defineProperty(window, 'Cache', { configurable: true, get: () => C, set(v) {
    C = v; const real = v.load;
    window.__held = () => kept.length;
    window.__go = () => { v.load = real; const all = kept; kept = []; all.forEach((g) => g()); return true; };
    v.load = function (names) { if (!names || !names.length) return real.apply(v, arguments); const a = arguments; return new Promise((go) => kept.push(() => go(real.apply(v, a)))); };
  } });
};
/* Everything on the page that can be pressed, and how high it stands. */
const STANDS = `(() => { const out = {}, seen = {}; document.querySelectorAll('#screen [data-act]').forEach((e) => { const r = e.getBoundingClientRect(); if (!r.width || !r.height || e.closest('.dk-side')) return;
    let k = e.getAttribute('data-act') + ' ' + (e.getAttribute('data-args') || ''); seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) k += ' #' + seen[k]; out[k] = Math.round(r.top); }); return out; })()`;
const SAYS = `(() => { const e = document.querySelector('#screen'); return { grey: e.querySelectorAll('.k-sk').length, text: e.innerText.replace(/\\s+/g, ' ') }; })()`;
const PLACES = '.dk-side [data-act="dkGo"], [data-act="tab"]';
/* moved or gone since: '' when all of it stands where it stood */
const moved = (a, b) => Object.keys(a).filter((k) => b[k] === undefined || Math.abs(b[k] - a[k]) > 2).map((k) => k.slice(0, 40) + ' ' + a[k] + '->' + (b[k] === undefined ? 'gone' : b[k])).slice(0, 4).join('; ');
/* what goes by the clock, and whose name stands on the page */
const plain = (t, who) => t.replace(/\d+ ?(seconds?|minutes?|hours?|sec|min|h|s) ago|just now|\d+[smh]\b/gi, '').replace(/\b\d{1,2}:\d{2}\b/g, '').split(who).join('');

K.run(() => launch({}), async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir }).start();
  await s.py(SEED);
  const more = await s.addLogins(['office', 'crewmanager', 'supervisor', 'owner']);
  const run = (name) => !ONLY || ONLY.test(name), wrong = [];
  const page = async (size) => { const d = await K.device(browser, ORIGIN, size), p = await K.pageOn(d); p.dev = d; await p.goto(ORIGIN + '/next/'); return p; };
  const done = async (p) => { wrong.push(...K.threw(p)); await p.goto('about:blank'); };
  const tap = (p, place) => p.click('[data-act="' + place[0] + '"][data-args="' + place[1] + '"]').catch(() => {});
  const placesOf = (p) => p.evaluate((q) => Array.from(document.querySelectorAll(q)).filter((e) => e.getBoundingClientRect().width).map((e) => [e.getAttribute('data-act'), e.getAttribute('data-args')]), PLACES);
  const grown = async (p) => { await K.synced(p); await until(() => p.evaluate(() => !!Sync.info().lastSyncAt), 20000); };
  const sit = async (part, jobs) => { if (run(part)) await Promise.all(jobs.map((job) => job().catch((e) => check(part + ' the run', false, String((e && e.stack) || e))))); };

  /* ---- M1 */
  /* every place, and what it says once nothing on it is grey; a role with one place has no tabs: the page it is on */
  const settled = async (p) => { await until(() => p.evaluate(() => !document.querySelector('#screen .k-sk')), 3000); await sleep(300); return p.evaluate(SAYS); };
  const walk = async (p) => { const out = {}, all = await placesOf(p); for (const pl of all) { await tap(p, pl); await sleep(150); out[pl[1]] = await settled(p); } if (!all.length) out.home = await settled(p); return out; };
  const pin = async (p, uid, code) => { for (const d of (code || K.PINS[uid])) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]'); await p.waitForSelector('#frame:not([hidden])', { timeout: 30000 }); };
  const again = (who, size, a, b, how) => async () => {
    const p = await page(size), w = b || a;
    await K.signIn(p, a[0], a[1]); await grown(p);
    for (const pl of await placesOf(p)) { await tap(p, pl); await sleep(200); }
    await p.evaluate(how === 'ended' ? () => { Session.expire(); return true; } : () => { Session.signOut(); return true; });
    await p.waitForSelector('.si-pad', { timeout: 10000 }).catch(() => {});
    if (b) { if (await p.$('.si [data-act="notme"]')) await p.click('.si [data-act="notme"]'); await K.signIn(p, w[0], w[1]); }
    else if (await p.$('.si-pad')) await pin(p, a[0], a[1]); else await K.signIn(p, a[0], a[1]);
    await grown(p); await sleep(400);
    const second = await walk(p);
    await p.goto('about:blank'); await p.goto(ORIGIN + '/next/'); await grown(p); await sleep(400);
    const fresh = await walk(p), name = await p.evaluate(() => S.user.name);
    const bad = Object.keys(fresh).filter((k) => !second[k] || second[k].grey !== fresh[k].grey || plain(second[k].text, name) !== plain(fresh[k].text, name));
    check('M1 ' + who + ': ' + Object.keys(fresh).length + ' places say what they say after a fresh open', Object.keys(fresh).length > 0 && !bad.length,
      bad.map((k) => k + ': ' + (second[k] ? second[k].grey + ' grey, "' + plain(second[k].text, name).slice(-220) + '" and fresh "' + plain(fresh[k].text, name).slice(-220) + '"' : 'not there')).join('\n        '));
    await done(p);
  };
  await sit('M1', [again('the owner at a desk, signed out and in again', K.DESK, ['u-owner'], null, 'out'),
    again('the supervisor\'s phone, the session ended', K.PHONE, ['u-sup'], null, 'ended'),
    again('the office\'s desk, another supervisor', K.DESK, ['u-sup'], more.supervisor, 'out'),
    again('the storekeeper\'s phone, the session ended', K.PHONE, ['u-store'], null, 'ended')]);
  await sit('M1', [again('a mechanic\'s phone, the session ended', K.PHONE, ['u-m1'], null, 'ended'),
    again('a driver\'s phone, the session ended', K.PHONE, ['u-d1'], null, 'ended'),
    again('the crew manager\'s phone, signed out and in again', K.PHONE, more.crewmanager, null, 'out')]);

  /* ---- M2 */
  const alone = (who, size, a, list) => async () => {
    const p = await page(size);
    await K.signIn(p, a[0], a[1]); await grown(p);
    for (const [place, seg, store] of list) {
      await p.goto(ORIGIN + '/next/'); await grown(p); await sleep(500);
      await p.evaluate(HOLD);
      await p.evaluate((x) => { Object.keys(S.cache).forEach((k) => { if (k !== x && k !== 'users') delete S.cache[k]; }); return true; }, store);
      await tap(p, place);
      if (seg) { await p.waitForSelector('[data-act="n4Seg"][data-args="' + seg + '"]', { timeout: 5000 }); await p.click('[data-act="n4Seg"][data-args="' + seg + '"]'); }
      await sleep(350);
      const before = await p.evaluate(STANDS), held = await p.evaluate(() => window.__held());
      await p.evaluate(() => window.__go());
      const full = await until(() => p.evaluate(() => !document.querySelector('#screen .k-sk')), 8000);
      await sleep(400);
      const after = await p.evaluate(STANDS), way = moved(before, after);
      check('M2 ' + who + ': ' + (seg || place[1]) + ', with only ' + store + ' in memory, does not move when the rest is read', held > 0 && full && !way && Object.keys(after).length > 0,
        way || 'reads held: ' + held + ', things to press: ' + Object.keys(before).length + ' and then ' + Object.keys(after).length + ', grey still: ' + !full);
    }
    await done(p);
  };
  const tab = (id) => ['tab', id], side = (id) => ['dkGo', id];
  await sit('M2', [alone('the owner\'s desk', K.DESK, ['u-owner'], [[side('buses'), '', 'buses'], [side('money'), '', 'buses'], [side('money'), '', 'fuel'], [side('people'), '', 'drivers'], [side('fuel'), '', 'fuel']]),
    alone('the supervisor\'s phone', K.PHONE, ['u-sup'], [[tab('fleet'), '', 'buses'], [tab('tonight'), '', 'buses'], [tab('tonight'), '', 'drivers'], [tab('fleet'), 'money', 'jobcards']]),
    alone('the owner\'s phone', K.PHONE, ['u-owner'], [[tab('money'), '', 'trips'], [tab('fleet'), 'people', 'drivers']])]);

  /* ---- M3 */
  const first = (who, size, a) => async () => {
    const p = await page(size);
    await K.signIn(p, a[0], a[1]); await grown(p); await sleep(300);
    await p.evaluate(() => { localStorage.setItem('__hold', '1'); return true; });
    await p.dev.addInitScript(HOLD_EARLY);
    const q = await K.pageOn(p.dev);
    await q.goto(ORIGIN + '/next/'); await q.waitForSelector('#frame:not([hidden])', { timeout: 30000 }); await sleep(1500);
    const before = await q.evaluate(STANDS), held = await q.evaluate(() => window.__held());
    await q.evaluate(() => { localStorage.removeItem('__hold'); return window.__go(); });
    const full = await until(() => q.evaluate(() => !document.querySelector('#screen .k-sk')), 8000);
    await sleep(500);
    const after = await q.evaluate(STANDS), way = moved(before, after);
    check('M3 ' + who + ': the first page after opening does not move when its data is read', held > 0 && full && !way && Object.keys(after).length > 0, way || 'reads held: ' + held + ', things to press: ' + Object.keys(after).length + ', grey still: ' + !full);
    await done(q); await done(p);
  };
  await sit('M3', [first('the storekeeper\'s phone', K.PHONE, ['u-store']), first('the crew manager\'s phone', K.PHONE, more.crewmanager), first('the supervisor\'s phone', K.PHONE, ['u-sup']),
    first('the owner\'s phone', K.PHONE, ['u-owner']), first('a mechanic\'s phone', K.PHONE, ['u-m1'])]);

  /* ---- M4 */
  await sit('M4', [async () => {
    const p = await page(K.PHONE), said = () => p.evaluate(() => document.querySelector('#screen').innerText.indexOf(W.t('poNotChecked')) >= 0);
    await K.signIn(p, more.office[0], more.office[1]); await grown(p);
    const open = async (answer) => {
      await p.goto(ORIGIN + '/next/'); await grown(p); await sleep(300);
      await p.evaluate((ok) => { Sync.insuranceActive = () => new Promise((go) => { window.__answer = () => { go(ok ? { ok: true, body: { asOf: Date.now(), buses: S.cache.buses.map((b) => ({ busId: b.id, reg: b.regNo })) } } : { offline: true }); return true; }; }); return true; }, answer);
      await tap(p, tab('insurance'));
      await until(() => p.evaluate(() => !!window.__answer && !!document.querySelector('#screen [data-act="inBus"]')), 8000);
      return p.evaluate(STANDS);
    };
    let before = await open(false), early = await said();
    await p.evaluate(() => window.__answer());
    check('M4 when no answer comes, Insurance says that it could not be checked, and not before', !early && await until(said, 6000), { early, now: await said() });
    before = await open(true); early = await said();
    await p.evaluate(() => window.__answer());
    await until(() => p.evaluate(() => !!Insure.active()), 6000); await sleep(1000);
    const way = moved(before, await p.evaluate(STANDS));
    check('M4 the first answer about which buses run moves nothing on Insurance', Object.keys(before).length > 12 && !early && !way && !(await said()), { way, early, now: await said() });
    await done(p);
  }]);

  /* ---- M5 */
  await sit('M5', [async () => {
    const p = await page(K.DESK), order = () => p.evaluate(() => Array.from(document.querySelectorAll('#screen [data-act="n4Person"]')).slice(0, 3).map((e) => e.getAttribute('data-args')).join());
    await K.signIn(p, 'u-owner'); await grown(p);
    await p.evaluate(() => { const S1 = Sync; S1.crewReviews = () => new Promise((go) => { window.__reviews = () => { go({ ok: true, body: { asOf: Date.now(), reviews: [], crew: { 'd-07': { n7: 9, n30: 9, n90: 9, low30: 9, counted: 9, avg: 1, score: 1, needsTalk: true, ids: [] } } } }); return true; }; }); return true; });
    await tap(p, side('people'));
    await until(() => p.evaluate(() => !!window.__reviews && !!document.querySelector('#screen [data-act="n4Person"]')), 8000);
    await sleep(1500);
    const was = await order();
    let on = true; const hand = (async () => { let i = 0; while (on) { await p.mouse.move(500 + (i++ % 2) * 6, 400).catch(() => {}); await sleep(60); } })();
    await sleep(200);
    await p.evaluate(() => window.__reviews());
    await sleep(900);
    const under = await order();
    on = false; await hand;
    const then = await until(async () => { const o = await order(); return o !== was && o; }, 6000);
    check('M5 the reviews put People in another order, and not while the mouse is on its way', was && under === was && then && then.split(',')[0] === 'd-07', { was, under, then });
    await done(p);
  }]);

  check('no page threw', !wrong.length, wrong);
});
