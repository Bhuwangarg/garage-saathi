/* The small rules (docs/v2/plan/saathi-next-small-rules-ui.md) walked as the people who use them walk them: a real
 * Chrome on the real server, each person on a phone of 360 by 740 of their own, the last one at the office desk with
 * the keyboard alone. test_small_rules.py, test_stock_lines.py and the small suites hold each rule by itself; this one
 * is the whole road from the press to what the server and the other phone then say.
 *
 *   a  a bill the storekeeper enters is marked paid by the supervisor, from Money's list, and the storekeeper reads Paid
 *   b  two storekeepers with no signal each take 2 of the same 10: the book and both phones say 6
 *   c  a mechanic changes their PIN and stays signed in; their other phone takes the new one only
 *   d  a driver takes a report back; one that has its job card is too late, and they are told
 *   e  the owner corrects an odometer with a digit too many, with the last service; a supervisor has no such row
 *   f  one new supplier typed on two phones with no signal is one supplier, with both bills
 *   g  a stop taken off a route stays off, also for a phone that had the older route and added another stop
 *   h  at the desk: a shelf count, the PIN and the odometer with the keyboard alone, and nothing is cut
 *
 * Run: node test_next_small_rules_browser.js       (exits non-zero on any failure)
 * Env: NEXTSMALL_PORT  the server's port (24040 unless said; scripts/run-tests.py hands it one of its own)
 *      NEXTSMALL_ROOT  another copy of the tree to run against
 *      NEXTSMALL_ONLY  letters of the checks to run, "af"
 * The PINs are the demo seed's and, where one is changed or made, drawn at random; none is printed (next_seam_kit.js).
 * Each check was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const PORT = Number(process.env.NEXTSMALL_PORT || 24040), ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const PHONE = { viewport: { width: 360, height: 740 } };
const ONLY = process.env.NEXTSMALL_ONLY || 'abcdefgh';
const own = fs.mkdtempSync(path.join(os.tmpdir(), 'next-small-'));
process.on('exit', () => { try { fs.rmSync(own, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold a lock file */ } });

const SEED = `c = S.db(); rev = S._base_rev(c); now = S.now_ms(); DAY = 86400000
def put(store, r):
    global rev
    rev = S._upsert_record(c, store, r["id"], r, now, rev)
def bus(i, odo, **more):
    put("buses", dict({"id": "b-sw-%s" % i, "regNo": "XX00 SW 000%s" % i, "model": "Test Coach", "status": "active", "odometer": odo, "odometerAt": now - DAY}, **more))
bus(1, 100000)
bus(2, 1234567, lastServiceOdo=1200000)
bus(3, 999999)
put("fuel", {"id": "f-sw-1", "busId": "b-sw-2", "at": now - 2 * DAY, "litres": 100, "cost": 9000, "odometer": 1234000, "full": True, "by": "u-sup"})
for i, name, qty in [(1, "Test Fan Belt", 10), (2, "Test Hose Clip", 30), (3, "Test Wiper Blade", 5)]:
    put("parts", {"id": "p-sw-%d" % i, "name": name, "partNo": "SW-%d" % i, "unit": "pc", "qty": qty, "minQty": 2, "unitCost": 500, "category": "Test"})
put("jobcards", {"id": "jc-sw-1", "busId": "b-sw-1", "problem": "Test belt squeals", "priority": "medium", "status": "open", "assignees": [], "partRequests": [], "partsUsed": [], "createdBy": "u-sup", "createdAt": now - DAY})
put("drivers", {"id": "dr-sw-1", "name": "Test Driver", "userId": "u-d1", "busId": "b-sw-1", "status": "active", "role": "driver"})
put("routes", {"id": "rt-sw-1", "busId": "b-sw-1", "name": "XX00 SW 0001", "stops": [{"id": "st-sw-a", "name": "Test Depot Gate", "radiusM": 150, "schedTime": "06:00"}, {"id": "st-sw-b", "name": "Test Old Market", "radiusM": 150, "schedTime": "06:30"}]})
c.commit(); c.close()`;

/* a PIN the server takes for this login, never one that is printed anywhere */
const drawPin = (not) => { for (;;) { const p = String(crypto.randomInt(10000)).padStart(4, '0'); if (new Set(p).size > 1 && not.indexOf(p) < 0) return p; } };

K.run(() => launch({ dir: own }), async ({ browser, dir, check, server }) => {
  const s = await server({ tree: process.env.NEXTSMALL_ROOT || __dirname, port: PORT, dir }).start();
  await s.py(SEED);
  const [secondId, secondPin] = (await s.addLogins(['store'])).store;

  /* ---------- a person's phone, and what is done on it ---------- */
  const walksOpen = [];                // closed after each walk: a dozen tabs ticking would slow the next
  const open = async (uid, pin, size) => {
    const ctx = await K.device(browser, ORIGIN, size || PHONE);
    walksOpen.push(ctx);
    const page = await K.pageOn(ctx);
    await page.goto(ORIGIN + '/next/');
    await K.signIn(page, uid, pin);
    await K.synced(page);
    return page;
  };
  const T = (n) => '[data-sheet="' + n + '"]';
  const says = (p, sel) => K.text(p, sel).then((t) => t.replace(/\s+/g, ' '));
  const shows = (p, sel, re, ms) => until(async () => re.test(await says(p, sel)), ms || 8000);
  const toast = (p, re) => until(async () => re.test(await K.toasts(p)), 8000);
  const rec = (p, st, id) => p.evaluate((a) => (S.cache[a.st] || []).filter((x) => x.id === a.id)[0] || null, { st, id });
  /* the phone asks the server until it has what the check is about */
  const heard = (p, fn, arg, ms) => until(async () => { await p.evaluate(() => { Sync.tick(); return true; }); await sleep(250); return p.evaluate(fn, arg); }, ms || 20000);
  const load = (p, stores) => p.evaluate((a) => Cache.load(a).then(() => true), stores);
  const press = async (p, scope, has) => { for (let i = 0; ; i++) { try { await p.click(await K.row(p, scope, has), { timeout: 3000 }); return; } catch (e) { if (i > 2) throw e; } } };
  const gone = (p, sel) => until(async () => !(await p.$(sel)), 5000);
  const yes = async (p) => { await p.waitForSelector('.k-dialog [data-v="1"]', { timeout: 8000 }); await p.click('.k-dialog [data-v="1"]'); await gone(p, '.k-dialog'); };
  const tab = (p, id) => p.click('[data-act="tab"][data-args="' + id + '"]');
  const shut = async (p) => { while (await p.$('[data-sheet] .k-close')) { const n = (await p.$$('[data-sheet]')).length; await p.click('[data-sheet]:last-of-type .k-close').catch(() => {}); await until(async () => (await p.$$('[data-sheet]')).length < n, 3000); } };
  const openSheet = async (p, name, args) => { await p.evaluate((a) => { App.sheet(a.name, a.args); return true; }, { name, args: args || {} }); await p.waitForSelector(T(name), { timeout: 8000 }); };
  const on = (p, sel) => p.waitForFunction((x) => { const b = document.querySelector(x); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, sel, { timeout: 8000 });

  /* "Stock arrived" from the Counter: a picture drawn here for the bill's photo, a new supplier, one part, Save */
  const enterBill = async (p, supplier, billNo, qty, rate) => {
    await p.click('#screen [data-act="ctStockIn"]');
    const V = T('stockIn');
    await p.waitForSelector(V + ' [data-act="ctAddItem"]');
    await p.click(V + ' [data-act="ctAddItem"]');
    const I = T('ctItem');
    await p.click(I + ' [data-act="ctPickPart"]');
    await p.type(I + ' #ct-pick-q', 'wiper');
    await p.click(I + ' [data-act="ctPickIt"][data-args="p-sw-3"]');
    await p.type(I + ' #ct-item-qty', String(qty));
    await p.type(I + ' #ct-item-rate', String(rate));
    await p.click(I + ' [data-act="ctItemAdd"]');
    await gone(p, I);
    await p.evaluate((sel) => new Promise((res) => {
      const c = document.createElement('canvas'); c.width = 40; c.height = 30;
      c.getContext('2d').fillRect(0, 0, 20, 30);
      c.toBlob((b) => { const dt = new DataTransfer(); dt.items.add(new File([b], 'bill.png', { type: 'image/png' })); const box = document.querySelector(sel); box.files = dt.files; box.dispatchEvent(new Event('change', { bubbles: true })); res(true); }, 'image/png');
    }), V + ' #ct-bill-photo');
    await p.waitForSelector(V + ' .ct-slot-img', { timeout: 8000 });
    await p.type(V + ' #ct-new-supplier', supplier);
    await p.type(V + ' #ct-bill-no', billNo);
    await on(p, V + ' [data-act="ctSaveBill"]');
    await p.click(V + ' [data-act="ctSaveBill"]');
    await gone(p, V);
  };
  const billsOnServer = (no) => s.py('c = S.db(); out["rows"] = [json.loads(r[0]) for r in c.execute("SELECT data FROM records WHERE store=\'purchases\'") if json.loads(r[0]).get("billNo") == ' + JSON.stringify(no) + ']; c.close()').then((r) => r.rows);

  const walks = {
    /* ============================================================================================== a */
    async a() {
      const store = await open('u-store'), sup = await open('u-sup');
      await enterBill(store, 'Test Paper Mills', 'SW-A1', 2, 700);
      await K.sent(store);
      const bill = await until(async () => (await billsOnServer('SW-A1'))[0]);
      const openBill = async (p) => {
        await p.click('#screen [data-act="ctBills"]');
        await press(p, T('bills'), 'SW-A1');
        await p.waitForSelector(T('ctBill') + ' .k-row', { timeout: 8000 });
      };
      await openBill(store);
      const before = await says(store, T('ctBill'));
      const noButton = !(await store.$('[data-act="ctMarkPaid"]'));
      await shut(store);

      await heard(sup, (id) => Cache.load(['purchases']).then(() => S.cache.purchases.some((x) => x.id === id)), bill.id);
      await tab(sup, 'fleet');
      await sup.click('[data-act="n4Seg"][data-args="money"]');
      await press(sup, '#frame', 'Open the bills');
      await sup.click(T('n4Bills') + ' [data-act="n4Bill"][data-args="' + bill.id + '"]');
      await sup.click(T('ctBill') + ' [data-act="ctMarkPaid"]');
      await yes(sup);
      const left = await until(async () => !(await sup.$(T('ctBill'))) && !(await sup.$(T('n4Bills') + ' [data-args="' + bill.id + '"]')), 8000);
      await K.sent(sup);
      const saved = await s.rec('purchases', bill.id);

      await heard(store, (id) => Cache.load(['purchases']).then(() => S.cache.purchases.some((x) => x.id === id && x.paymentStatus === 'paid')), bill.id);
      await openBill(store);
      const after = await says(store, T('ctBill'));
      check('a  the storekeeper enters a bill and has no "Mark paid"; the supervisor marks it paid from Money\'s list, it leaves the list, and the storekeeper reads Paid',
        noButton && /Unpaid/.test(before) && left && saved.paymentStatus === 'paid' && saved.paidBy === 'u-sup' && /Paid/.test(after) && !/Unpaid/.test(after),
        { noButton, before, left, paymentStatus: saved.paymentStatus, paidBy: saved.paidBy, after });
    },

    /* ============================================================================================== b */
    async b() {
      const one = await open('u-store'), two = await open(secondId, secondPin);
      const take = async (p) => {
        await p.click('#screen [data-act="ctIssue"]');
        const V = T('issue');
        await p.click(V + ' [data-act="ctPickCard"]');
        await p.click('[data-act="ctPickIt"][data-args="jc-sw-1"]');
        await gone(p, '#ct-pick-q');
        await p.click(V + ' [data-act="ctPickPart"]');
        await p.type('#ct-pick-q', 'fan belt');
        await p.click('[data-act="ctPickIt"][data-args="p-sw-1"]');
        await gone(p, '#ct-pick-q');
        await p.type(V + ' #ct-qty', '2');
        await on(p, V + ' [data-act="ctIssueSave"]');
        await p.click(V + ' [data-act="ctIssueSave"]');
        await gone(p, V);
      };
      await one.setOffline(true); await two.setOffline(true);
      await take(one); await take(two);
      const offline = [(await rec(one, 'parts', 'p-sw-1')).qty, (await rec(two, 'parts', 'p-sw-1')).qty];
      await one.setOffline(false); await K.sent(one);
      await two.setOffline(false); await K.sent(two);
      const book = (await s.rec('parts', 'p-sw-1')).qty;
      const said = [];
      for (const p of [one, two]) {
        await heard(p, () => Cache.load(['parts']).then(() => S.cache.parts.some((x) => x.id === 'p-sw-1' && x.qty === 6)), null);
        await openSheet(p, 'part', { id: 'p-sw-1' });
        said.push((await says(p, T('part'))).slice(0, 40));
      }
      check('b  two storekeepers with no signal each take 2 of the same 10: the book and both phones say 6',
        offline[0] === 8 && offline[1] === 8 && book === 6 && said.every((t) => /On the shelf 6\b/i.test(t)), { offline, book, said });
    },

    /* ============================================================================================== c */
    async c() {
      const first = await open('u-m1'), other = await open('u-m1');
      const now = K.PINS['u-m1'], next = drawPin([now]), wrongPin = drawPin([now, next]);
      const V = T('pfPin');
      await first.click('[data-act="profile"]');
      await first.click(T('profile') + ' [data-control="profile-pin"]');
      await first.type(V + ' #pf-pin-now', wrongPin);
      await first.type(V + ' #pf-pin-new', next);
      await first.type(V + ' #pf-pin-again', next);
      await first.click(V + ' [data-act="pfPinGo"]');
      const refused = await shows(first, V + ' #pf-pin-err', /^The PIN you use now is not right\.$/);
      /* nothing else is lost: still signed in, the new PIN still typed, only the wrong one emptied */
      const kept = await first.evaluate((n) => document.querySelector('#pf-pin-now').value === '' && document.querySelector('#pf-pin-new').value === n &&
        document.querySelector('#pf-pin-again').value === n && !document.querySelector('#frame').hidden, next);
      await first.type(V + ' #pf-pin-now', now);
      await first.click(V + ' [data-act="pfPinGo"]');
      const done = await toast(first, /PIN changed\. Your other phones will ask for the new one\./) && await gone(first, V);
      /* this phone's session is the new one: what somebody else writes still reaches it */
      await s.py('c = S.db(); r = json.loads(c.execute("SELECT data FROM records WHERE store=\'parts\' AND id=\'p-sw-2\'").fetchone()[0]); r["name"] = "Test Hose Clip large"; r["updatedAt"] = S.now_ms(); S._upsert_record(c, "parts", r["id"], r, S.now_ms(), S._base_rev(c)); c.commit(); c.close()');
      const still = await heard(first, () => Cache.load(['parts']).then(() => S.cache.parts.some((x) => x.name === 'Test Hose Clip large') && !document.querySelector('#frame').hidden), null);
      /* the other phone */
      const out = await heard(other, () => !!document.querySelector('.si') && !!document.querySelector('.si [data-act="face"], .si [data-act="start"], .si-pad'), null);
      const keypad = async (pin) => {
        await other.waitForSelector('.si [data-act="face"], .si [data-act="start"], .si-pad', { timeout: 20000 });
        if (await other.$('.si [data-act="start"]')) await other.click('.si [data-act="start"]');
        if (!(await other.$('.si-pad'))) await other.click('.si [data-act="face"][data-args="u-m1"]');
        await other.waitForSelector('.si-pad', { timeout: 8000 });
        for (const d of pin) await other.click('.si-pad [data-act="key"][data-args="' + d + '"]');
      };
      let oldRefused = false, newIn = false;
      if (out) {
        await keypad(now);
        oldRefused = await shows(other, '.si', /Wrong passcode/) && await other.evaluate(() => document.querySelector('#frame').hidden);
        await until(() => other.evaluate(() => !document.querySelector('.si-dots .on')), 4000);
        await sleep(600);      // the keypad ignores keys while its dots shake
        await keypad(next);
        newIn = await K.inside(other).then(() => true, () => false);
      }
      check('c  a mechanic changes their PIN and stays signed in; a wrong present PIN is said and costs nothing else; their other phone is asked to sign in, refused with the old PIN and let in with the new one',
        refused && kept && done && still && out && oldRefused && newIn, { refused, kept, done, still, out, oldRefused, newIn });
    },

    /* ============================================================================================== d */
    async d() {
      const driver = await open('u-d1'), owner = await open('u-owner'), sup = await open('u-sup');
      const report = async (text) => {
        await driver.click('[data-act="meReport"]');
        await driver.type(T('reportProblem') + ' #me-what', text);
        await driver.click(T('reportProblem') + ' [data-act="meSend"]');
        await gone(driver, T('reportProblem'));
        await K.sent(driver);
        await load(driver, ['driverreports']);
        return driver.evaluate((t) => S.cache.driverreports.filter((r) => r.problem === t)[0].id, text);
      };
      const inboxRow = (id) => '[data-act="n4Item"][data-args="unsafe:' + id + '"]';
      const mine = (id) => '[data-act="meTakeBack"][data-args="' + id + '"]';
      const inInbox = async (p, id) => { await heard(p, (x) => Cache.load(['driverreports']).then(() => S.cache.driverreports.some((r) => r.id === x)), id); return until(() => p.$(inboxRow(id))); };
      const takeBack = async (id) => { await driver.click(mine(id)); await yes(driver); };
      const makeCard = async (id) => {
        await sup.click(inboxRow(id));
        await sup.click(T('inboxItem') + ' [data-act="n4MakeJob"]');
        await sup.click(T('newJob') + ' [data-act="njSave"]');
        await gone(sup, T('newJob'));
        await K.sent(sup);
        await shut(sup);
      };
      await tab(owner, 'inbox'); await tab(sup, 'inbox');

      const one = await report('Test horn is dead');
      const was = await inInbox(owner, one);
      await takeBack(one);
      const said = await toast(driver, /Report taken back/);
      await K.sent(driver);
      await heard(owner, (x) => Cache.load(['driverreports']).then(() => S.cache.driverreports.some((r) => r.id === x && r.status === 'cancelled')), one);
      const left = await gone(owner, inboxRow(one));
      const cancelled = (await s.rec('driverreports', one)).status === 'cancelled' && await shows(driver, '#screen', /Test horn is dead .*?Cancelled/);

      /* the card first, and the driver's phone has not heard: the server refuses the take-back, and says why */
      const two = await report('Test door does not shut');
      await driver.setOffline(true);
      await inInbox(sup, two);
      await makeCard(two);
      await takeBack(two);
      await driver.setOffline(false);
      const told = await shows(driver, '.k-note', /This report is already being dealt with, so it was not taken back\./, 30000);
      const stands = await s.rec('driverreports', two);

      /* and the card that arrives while the question is up */
      const three = await report('Test step light broken');
      await inInbox(sup, three);
      await driver.click(mine(three));
      await driver.waitForSelector('.k-dialog [data-v="1"]');
      await makeCard(three);
      await heard(driver, (x) => Cache.load(['driverreports']).then(() => S.cache.driverreports.some((r) => r.id === x && !!r.jobId)), three);
      await yes(driver);
      const late = await toast(driver, /already being dealt with\. It cannot be taken back now\./);
      check('d  a driver takes a report back and the owner\'s Inbox no longer has it; one a supervisor made a job card of first is too late, and the driver is told',
        was && said && left && cancelled && told && stands.status === 'addressed' && !!stands.jobId && late,
        { was: !!was, said, left, cancelled, told, status: stands.status, jobId: !!stands.jobId, late });
    },

    /* ============================================================================================== e */
    async e() {
      const owner = await open('u-owner'), sup = await open('u-sup');
      const openBus = async (p) => {
        await tab(p, 'fleet');
        await press(p, '#frame', 'XX00 SW 0002');
        await p.waitForSelector(T('bus') + ' .k-row');
      };
      await openBus(sup);
      await openBus(owner);
      await shows(owner, T('bus'), /Correct the odometer/);
      const supHasNot = /XX00 SW 0002/.test(await says(sup, T('bus'))) && !/Correct the odometer/.test(await says(sup, T('bus'))) && !(await sup.$('[data-control="bus-odofix"]'));
      await press(owner, T('bus'), 'Correct the odometer');
      const V = T('odoFix');
      await owner.type(V + ' #ba-odo-right', '123456');
      const higher = await shows(owner, V, /Also higher; each is corrected on its own page Diesel .*?12,34,000 km/i);
      const asked = await until(() => owner.evaluate(() => !document.querySelector('#ba-odo-svc').hidden));
      await owner.clear(V + ' #ba-odo-service');
      await owner.type(V + ' #ba-odo-service', '120000');
      await on(owner, V + ' [data-act="baSave"]');
      await owner.click(V + ' [data-act="baSave"]');
      await yes(owner);
      const saved = await toast(owner, /Reading corrected/);
      await K.sent(owner);
      const bus = await s.rec('buses', 'b-sw-2');
      const page = await shows(owner, T('bus'), /1,23,456/);
      const text = await says(owner, T('bus'));
      check('e  the owner corrects an odometer with a digit too many, and the last service: the bus page and the server have the right numbers; a supervisor has no such row',
        supHasNot && higher && asked && saved && bus.odometer === 123456 && bus.lastServiceOdo === 120000 && page && !/12,34,567/.test(text),
        { supHasNot, higher, asked, saved, odometer: bus.odometer, lastServiceOdo: bus.lastServiceOdo, text: text.slice(0, 300) });
    },

    /* ============================================================================================== f */
    async f() {
      const one = await open('u-store'), two = await open(secondId, secondPin);
      await one.setOffline(true); await two.setOffline(true);
      await enterBill(one, 'Zz Walk Traders', 'SW-F1', 1, 400);
      await enterBill(two, 'zz  walk traders ', 'SW-F2', 1, 600);
      await one.setOffline(false); await K.sent(one);
      await two.setOffline(false); await K.sent(two);
      const live = (await s.py('c = S.db(); out["n"] = sum(1 for r in c.execute("SELECT data FROM records WHERE store=\'vendors\'") if "walk" in json.loads(r[0]).get("name", "").lower() and not json.loads(r[0]).get("_deleted")); c.close()')).n;
      const seen = [];
      for (const p of [one, two]) {
        await heard(p, () => Cache.load(['vendors', 'purchases']).then(() => S.cache.purchases.filter((x) => /^SW-F/.test(x.billNo)).length === 2 && S.cache.vendors.filter((v) => !v._deleted && /walk/i.test(v.name)).length === 1), null);
        await openSheet(p, 'suppliers');
        await shows(p, T('suppliers'), /walk/i);
        seen.push(await says(p, T('suppliers')));
      }
      check('f  the same new supplier typed on two phones with no signal is one supplier on both, with both bills under it',
        live === 1 && seen.every((t) => (t.match(/walk +traders/gi) || []).length === 1 && /Walk Traders 2 bills unpaid ₹1,000/i.test(t)), { live, seen });
    },

    /* ============================================================================================== g */
    async g() {
      const sup = await open('u-sup'), owner = await open('u-owner');
      const openRoute = async (p) => {
        await tab(p, 'fleet');
        await press(p, '#frame', 'XX00 SW 0001');
        await press(p, T('bus'), 'Route');
        await shows(p, T('route'), /Test Old Market/);
      };
      await openRoute(sup); await openRoute(owner);
      await owner.setOffline(true);
      await press(sup, T('route'), 'Test Old Market');
      await press(sup, T('routeStop'), 'Remove this stop');
      await yes(sup);
      await K.sent(sup);
      /* the owner's phone still has the old route, and saves another stop on it */
      await owner.click(T('route') + ' [data-act="rtAdd"]');
      await owner.type(T('routeStop') + ' #rt-name', 'Test New Bridge');
      await on(owner, T('routeStop') + ' [data-act="rtSave"]');
      await owner.click(T('routeStop') + ' [data-act="rtSave"]');
      await gone(owner, T('routeStop') + ' #rt-name');
      const hadOld = await owner.evaluate(() => S.cache.routes.filter((r) => r.id === 'rt-sw-1')[0].stops.some((x) => x.name === 'Test Old Market'));
      await owner.setOffline(false);
      await K.sent(owner);
      const names = (await s.rec('routes', 'rt-sw-1')).stops.map((x) => x.name);
      const seen = [];
      for (const p of [sup, owner]) {
        await heard(p, () => Cache.load(['routes']).then(() => { const n = S.cache.routes.filter((r) => r.id === 'rt-sw-1')[0].stops.map((x) => x.name); return n.indexOf('Test New Bridge') >= 0 && n.indexOf('Test Old Market') < 0; }), null);
        await shut(p);
        await openSheet(p, 'route', { busId: 'b-sw-1' });
        await shows(p, T('route'), /Test New Bridge/);
        seen.push(await says(p, T('route')));
      }
      check('g  a stop taken off a route stays off, also for a phone that had the older route and added another stop meanwhile',
        hadOld && JSON.stringify(names) === JSON.stringify(['Test Depot Gate', 'Test New Bridge']) && seen.every((t) => /Test New Bridge/.test(t) && !/Old Market/.test(t)),
        { hadOld, names, seen });
    },

    /* ============================================================================================== h */
    async h() {
      const sup = await open('u-sup', null, K.DESK), owner = await open('u-owner', null, K.DESK);
      /* Tab until the control has the focus, as a person with no mouse reaches it; then what is typed or Enter */
      const reach = async (p, sel) => {
        await p.waitForSelector(sel, { timeout: 8000 });
        for (let i = 0; i < 200; i++) {
          if (await p.evaluate((x) => !!document.activeElement && document.activeElement.matches(x), sel)) return;
          await p.press('Tab');
        }
        throw new Error('the keyboard does not reach ' + sel);
      };
      const enter = async (p, sel) => { await reach(p, sel); await p.press('Enter'); };
      const type = async (p, sel, v) => {
        await reach(p, sel);
        await p.evaluate(() => { document.activeElement.select(); return true; });
        await p.keys(v);
      };
      /* what runs past the window's edge, or past its own box where nothing scrolls to it */
      const cut = (p) => p.evaluate(() => Array.from(document.querySelectorAll('.dk-d *, .k-dialog *, .k-toast')).filter((e) => {
        const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
        if (!r.width || !r.height || cs.visibility === 'hidden') return false;
        const clipped = /hidden|clip/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1 && !!e.innerText;
        const button = e.tagName === 'BUTTON' && e.scrollHeight > e.clientHeight + 1;
        return r.right > innerWidth + 1 || r.left < -1 || clipped || button;
      }).map((e) => e.className + ': ' + String(e.innerText).slice(0, 40)));
      const wrong = [];
      const look = async (p, what) => { (await cut(p)).forEach((x) => wrong.push(what + ', ' + x)); };
      const D = (n) => '.dk-d[data-sheet="' + n + '"]';
      const yesKey = async (p) => { await enter(p, '.k-dialog [data-v="1"]'); await gone(p, '.k-dialog'); };

      /* the shelf count: Stock, Count the shelf, the shelf */
      await enter(sup, '.dk-side [data-act="dkGo"][data-args="stock"]');
      await enter(sup, '[data-act="skCount"]');
      await enter(sup, D('countShelf') + ' [data-act="ctPickShelf"]');
      await enter(sup, '[data-act="ctPickIt"]');
      await gone(sup, '#ct-pick-q');
      await type(sup, D('countShelf') + ' [data-ct-count="p-sw-2"]', '27');
      await look(sup, 'the count');
      await enter(sup, D('countShelf') + ' [data-act="ctSaveCount"]');
      await K.sent(sup);
      const counted = await until(async () => { const x = await s.rec('parts', 'p-sw-2'); return x.qty === 27; });

      /* the PIN form */
      const V = D('pfPin'), pin = drawPin([K.PINS['u-sup']]);
      await enter(sup, '[data-act="profile"]');
      await enter(sup, '[data-control="profile-pin"]');
      await type(sup, V + ' #pf-pin-now', K.PINS['u-sup']);
      await type(sup, V + ' #pf-pin-new', pin);
      await type(sup, V + ' #pf-pin-again', pin);
      await look(sup, 'the PIN');
      await enter(sup, V + ' [data-act="pfPinGo"]');
      const changed = await toast(sup, /PIN changed/);

      /* the odometer */
      const O = D('odoFix');
      await enter(owner, '.dk-side [data-act="dkGo"][data-args="buses"]');
      await enter(owner, '.dk-list [data-act="n4Bus"][data-args="b-sw-3"]');
      await enter(owner, '[data-control="bus-odofix"]');
      await type(owner, O + ' #ba-odo-right', '99999');
      await look(owner, 'the odometer');
      await enter(owner, O + ' [data-act="baSave"]');
      await owner.waitForSelector('.k-dialog');
      await look(owner, 'its question');
      await yesKey(owner);
      await K.sent(owner);
      const fixed = await until(async () => (await s.rec('buses', 'b-sw-3')).odometer === 99999);
      check('h  at the desk, with the keyboard alone: a shelf count, the PIN form and the odometer are done, and nothing is cut',
        counted && changed && fixed && !wrong.length, { counted, changed, fixed, cut: wrong.slice(0, 8) });
    }
  };

  /* one at a time: they share the server, and a failure says which walk it was */
  for (const letter of Object.keys(walks)) {
    if (ONLY.indexOf(letter) < 0) continue;
    try { await walks[letter](); } catch (e) { check(letter + '  the walk could not be finished', false, (e && e.stack) || String(e)); }
    for (const ctx of walksOpen.splice(0)) await ctx.close();
  }
});
