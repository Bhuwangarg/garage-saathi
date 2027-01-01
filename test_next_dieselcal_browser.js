/* The diesel calendar (next/sheets/dieselcal.js) pressed as a person presses it, in a real Chrome against the real
 * server: the crew manager on a phone at 360x740 and at the office PC (the phone layout in a 600px sheet), the owner and
 * the supervisor on the desk. Spec: saathi-next-diesel-calendar-ui.md, checks C2 to C6, C12, C14 to C18, Add on a day
 * from the tap to the stored record, and the whole clean-up of one bus's month by two people, read back by the owner.
 *
 * What each kind of correction writes is test_next_fueledit_browser.js's; here it is the way from the month to the form
 * and back, and what the server holds at the end of a job. Keys are given to the page as events (next_cdp.js types no arrows), and Enter as the click the
 * browser makes of it.
 *
 * Run: node test_next_dieselcal_browser.js
 * Env: NEXTDC_PORT     the server's port (8977 unless said; scripts/run-tests.py hands it one of its own)
 *      NEXTDC_ONLY     a pattern: only the checks whose name it matches run
 *      NEXTDC_SHOTS    a folder: the pages are photographed into it
 *      CHROME_BIN      the Chrome to drive
 * Every record is invented ("XX00": no state has that code); every login gets a random PIN, never printed. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTDC_PORT = process.env.NEXTDC_PORT || '8977';
const path = require('path');
const fs = require('fs');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

/* Fills are on fixed days of the month before this one, so that every one of them is past on any day this runs. */
const FIXTURE = `
import datetime
pm = (datetime.date.today().replace(day=1) - datetime.timedelta(days=1)).replace(day=1)
def on(d, h=12):
    return int(time.mktime((pm.year, pm.month, d, h, 0, 0, 0, 0, -1)) * 1000)
DAY = 86400000
rec("meta", "garage", {"key": "garage", "name": "Test Garage"})
for bid, reg in (("b-cal-1", "XX00 CC 0401"), ("b-cal-2", "XX00 CC 0402"), ("b-cal-3", "XX00 CC 0403")):
    rec("buses", bid, {"regNo": reg, "model": "Test Coach", "status": "active", "odometer": 102000, "company": "Test Company"})
def fill(rid, bus, d, litres, odo, **more):
    data = {"busId": bus, "litres": litres, "cost": litres * 90, "odometer": odo, "full": True, "at": on(d), "loggedAt": on(d), "by": "u-sup"}
    data.update(more)
    rec("fuel", rid, data, at=on(d))
fill("f-d2", "b-cal-1", 2, 200, 100000)
fill("f-d6", "b-cal-1", 6, 200, 100600, pump="Test Pump Highway", place="Test Depot")
fill("f-d10", "b-cal-1", 10, 100, 100300)
fill("f-d14", "b-cal-1", 14, 200, 100900)
fill("f-d18a", "b-cal-1", 18, 100, 101500)
fill("f-d18b", "b-cal-1", 18, 100, 101500, at=on(18, 13))
fill("f-d22", "b-cal-1", 22, 40, 0, noKm=True)
fill("f-gone", "b-cal-1", 6, 55, 0, noKm=True, _deleted=True)
# the walk: one bus's month with a wrong reading, a wrong day, a fill of another bus and one typed twice; day 27 was never typed
for bid, reg in (("b-cal-4", "XX00 CC 0404"), ("b-cal-5", "XX00 CC 0405")):
    rec("buses", bid, {"regNo": reg, "model": "Test Coach", "status": "active", "odometer": 100, "company": "Test Company"})
fill("f-wa", "b-cal-4", 3, 200, 200000)
fill("f-wb", "b-cal-4", 7, 200, 206000)
fill("f-wc", "b-cal-4", 11, 200, 201200)
fill("f-wd", "b-cal-4", 15, 180, 201800)
fill("f-wx", "b-cal-4", 17, 90, 500300)
fill("f-we", "b-cal-4", 20, 200, 202400)
fill("f-wf", "b-cal-4", 24, 190, 203000)
fill("f-wg", "b-cal-4", 24, 190, 203000, at=on(24, 13), loggedAt=on(24, 13))
fill("f-va", "b-cal-5", 5, 100, 500000)
fill("f-vb", "b-cal-5", 25, 100, 500900)
# a bus for the two quick taps
rec("buses", "b-cal-6", {"regNo": "XX00 CC 0406", "model": "Test Coach", "status": "active", "odometer": 100, "company": "Test Company"})
fill("f-t1", "b-cal-6", 3, 200, 300000)
fill("f-t2", "b-cal-6", 9, 200, 300600)
# a bus whose last two readings run backwards: it is listed under Readings to check
rec("fuel", "f-c1", {"busId": "b-cal-3", "litres": 100, "cost": 9000, "odometer": 50000, "full": True, "at": now - 2 * DAY, "by": "u-sup"}, at=now - 2 * DAY)
rec("fuel", "f-c2", {"busId": "b-cal-3", "litres": 100, "cost": 9000, "odometer": 49000, "full": True, "at": now - DAY, "by": "u-sup"}, at=now - DAY)
make_user("cm", "Test Crew Manager", "crewmanager")
`;
const K = kit({ prefix: 'NEXTDC', tag: 'dcal', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: FIXTURE });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTDC_PORT;
const PHONE = { width: 360, height: 740 }, DESK = { width: 1366, height: 768 };
const SHOTS = process.env.NEXTDC_SHOTS || '';
const now0 = new Date();
const PM = new Date(now0.getFullYear(), now0.getMonth() - 1, 1);
const day = (d) => PM.getFullYear() + '-' + String(PM.getMonth() + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (cond, why) => { if (!cond) throw new Error(why); };
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
const check = (name, who, vp, fn) => CHECKS.push({ name, who, vp, fn });

async function fresh(uid, vp, lang) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript((a) => { try { localStorage.setItem('v2SyncUrl', a.u); if (a.l) localStorage.setItem('gsLang', a.l); } catch (e) { /* none */ } }, { u: ORIGIN, l: lang || '' });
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
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling && !!Sync.info().lastSyncAt; } catch (e) { return false; } }, null, { timeout: 90000 });
  if (lang) await p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
  await sleep(700);
  return { ctx, p, errors };
}
/* every toast, as it is put up */
const toasts = async (p) => p.evaluate(() => window.__toasts || null);
const listen = (p) => p.evaluate(() => { window.__toasts = []; const was = Kit.toast; Kit.toast = function (m) { window.__toasts.push(String(m)); return was.apply(this, arguments); }; return true; });
/* the device has another person's change before this one acts on it */
const pull = (p, id, done, arg) => until(p, (a) => { Sync.tick(); return DB._rawGet('fuel', a.id).then((r) => !!r && new Function('r', 'a', 'return ' + a.done)(r, a.arg) && Cache.load(['fuel']).then(() => true)); },
  { id, done, arg: arg === undefined ? null : arg }, 'the device never got the change to ' + id, 30000);
const FORM = '[data-sheet="fuelEdit"]';
/* a value set as a person leaves it: typed, then the box left (a date box takes no typed text from a script) */
const put = (p, box, value) => p.evaluate((a) => { const e = document.querySelector(a.s); e.value = a.v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }, { s: box, v: String(value) });
async function openFill(p, id) {
  await p.click(CAL + ' [data-act="dcFill"][data-args="' + id + '"]');
  await top(p, 'fuelEdit');
}
/* Save, and the month is back */
async function saveForm(p) {
  await p.click(FORM + ' [data-act="baSave"]');
  await until(p, (f) => !document.querySelector(f), FORM, async () => 'the form stays after Save: ' + await text(p, FORM + ' .k-sheet-act'));
  await top(p, 'dieselCal');
}
async function removeFill(p) {
  await p.click(FORM + ' [data-act="dcRemove"]');
  await p.waitForSelector('.k-dlg-ok');
  await sleep(350);
  const q = await p.evaluate(() => document.querySelector('.k-dlg-ok').closest('.k-dialog-act').parentNode.textContent);
  await p.click('.k-dlg-ok');
  await until(p, (f) => !document.querySelector(f), FORM, 'the form stays after Remove');
  await top(p, 'dieselCal');
  return q;
}
async function until(p, fn, arg, why, ms) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 6000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
/* the top sheet by name (on the desk, the pane's entry) */
const top = (p, name) => until(p, (n) => {
  const d = document.querySelector('.dk-detail .dk-d');
  if (d && d.getAttribute('data-sheet') === n) return true;
  const s = document.querySelectorAll('.k-sheet');
  return s.length > 0 && s[s.length - 1].getAttribute('data-sheet') === n;
}, name, 'waited for "' + name + '" on top', 8000);
/* two quick taps on one place: the second lands on whatever is there by then (`same`: on the button again, wherever the
   first has moved it) */
async function twice(p, sel, finger, same) {
  await p.evaluate((s) => { document.querySelector(s).scrollIntoView({ block: 'nearest' }); return true; }, sel);
  await sleep(200);
  const q = await p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; }, sel);
  if (same) await p.evaluate((s) => { const b = document.querySelector(s); b.click(); setTimeout(() => b.click(), 180); return true; }, sel);
  else for (let i = 0; i < 2; i++) {
    if (i) await sleep(180);
    if (finger) { await p.touch.start(q.x, q.y); await p.touch.end(); } else { await p.mouse.move(q.x, q.y); await p.mouse.down(); await p.mouse.up(); }
  }
  await sleep(1000);
}
const open = (p) => p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet, .dk-detail .dk-d')).map((e) => e.getAttribute('data-sheet')));
const CAL = '[data-sheet="dieselCal"]';
const cell = (d) => CAL + ' [data-act="dcDay"][data-args="' + day(d) + '"]';
const text = (p, sel) => p.evaluate((s) => Array.from(document.querySelectorAll(s)).map((e) => e.innerText).join(' | ').replace(/\s+/g, ' '), sel);
/* what the month says: the month, the chosen day, the marked days of it, the days with fills */
const month = (p) => p.evaluate((c) => {
  const q = (s) => Array.from(document.querySelectorAll(c + ' ' + s));
  const nums = (s) => q(s).map((e) => Number(e.getAttribute('data-args').slice(8)));
  return { name: (q('.dc-mn')[0] || {}).textContent, figures: (q('.dc-fig')[0] || {}).textContent, chosen: nums('.dc-sel')[0], marked: nums('.dc-mark'), filled: nums('.dc-has'), head: (q('.dc-dh')[0] || {}).textContent,
    rows: q('[data-act="dcFill"]').map((e) => e.innerText.replace(/\s+/g, ' ')), check: (q('.dc-chk-t')[0] || {}).textContent };
}, CAL);
const focused = (p) => p.evaluate(() => { const a = document.activeElement; return a && a.getAttribute ? [a.getAttribute('data-act'), a.getAttribute('data-args'), a.id] : null; });
const key = (p, sel, k) => p.evaluate((a) => { document.querySelector(a.sel).dispatchEvent(new KeyboardEvent('keydown', { key: a.k, bubbles: true, cancelable: true })); return true; }, { sel, k });
const shot = async (p, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(450); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
/* nothing on it cut or spilling sideways */
const cut = (p, sel) => p.evaluate((s) => {
  const out = [];
  document.querySelectorAll(s).forEach((root) => [root].concat(Array.from(root.querySelectorAll('*'))).forEach((e) => {
    if (!e.offsetParent || e.closest('.k-vh, svg') || !e.clientWidth) return;
    /* Put back is widened to 44px to a finger by a ::before of its own, which counts as overflow and cuts nothing */
    if (e.matches('.dc-put') || e.querySelector(':scope > .dc-put')) { if (e.getBoundingClientRect().right > root.getBoundingClientRect().right) out.push('Put back past the edge'); return; }
    if (e.scrollWidth > e.clientWidth + 1) out.push((e.className || e.tagName) + ': ' + e.textContent.slice(0, 40));
  }));
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('the page scrolls sideways');
  return out;
}, sel);
async function openFromFuel(p) {
  if (await p.$('.dk')) await p.click('.dk-side [data-act="dkGo"][data-args="fuel"]');
  else await p.click('.k-tab[data-args="diesel"]');
  await p.click('[data-control="cal-bus"]');
  await top(p, 'dieselBus');
}
async function openBus(p, bus) {
  await p.click('[data-sheet="dieselBus"] [data-act="dcBus"][data-args="' + bus + '"]');
  await top(p, 'dieselCal');
}
async function lastMonth(p, d) {
  await p.click(CAL + ' [data-act="dcMonth"][data-args="-1"]');
  if (d) await p.click(cell(d));
}
const usage = (p, name, bucket) => p.evaluate((a) => Object.values(App._usage.queue()).reduce((s, q) => s + (q[a.b][a.n] || 0), 0), { n: name, b: bucket || 'screens' });

/* ================================================================= the phone */

check('the Fuel page leads to the bus list and a bus to its month: figures, marks, the day\'s fills, and a fill\'s form and back', 'cm', PHONE, async (t) => {
  const p = t.p;
  await openFromFuel(p);
  await p.type('#dc-q', '0401');
  must((await p.$$('[data-sheet="dieselBus"] [data-act="dcBus"]')).length === 1, 'the number typed leaves one bus');
  await shot(p, 'phone-buses');
  await key(p, '#dc-q', 'Enter');
  await top(p, 'dieselCal');
  must(await usage(p, 'n:dieselCal') === 1, 'C12: opening the calendar is not counted');
  await lastMonth(p);
  let m = await month(p);
  must(json(m.filled) === json([2, 6, 10, 14, 18, 22]), 'the days with fills: ' + json(m));
  must(json(m.marked) === json([10, 18]) && /^\s*2 /.test(m.check), 'the reading run backwards and the copy: ' + json(m));
  must(m.chosen === 2 && m.rows.length === 1 && /200 L · ₹18,000 · 1,00,000 km/.test(m.rows[0]) && /First reading for this bus/.test(m.rows[0]), 'the month opens on its first day with a fill: ' + json(m));
  must(/^7 fills · 940 L · [\d.]+ km\/l$/.test(m.figures), 'the figures line, without rupees for who holds no money: ' + m.figures);
  await p.click(CAL + ' [data-act="dcJump"][data-args="1"]');
  m = await month(p);
  must(m.chosen === 10 && /Reading lower than on 6 /.test(m.rows[0]), 'Later goes to the next marked day: ' + json(m));
  await shot(p, 'phone-month');
  await p.click(cell(18));
  m = await month(p);
  must(m.rows.length === 2 && m.rows.every((r) => /Looks like a copy/.test(r)), 'both fills of the copy say so: ' + json(m.rows));
  await shot(p, 'phone-copy');
  /* C2: the form over the month, then Back: the same day and the same scroll, and never three sheets */
  await p.click(cell(6));
  const scroll = () => p.evaluate((c) => document.querySelector(c + ' .k-sheet-body').scrollTop, '.k-sheet' + CAL);
  await p.evaluate((c) => { document.querySelector(c + ' .k-sheet-body').scrollTop = 60; return true; }, '.k-sheet' + CAL);
  await p.click(CAL + ' [data-act="dcFill"]');
  await top(p, 'fuelEdit');
  await sleep(400);
  const was = await scroll();      // read under the form: the press itself may have scrolled the row into reach
  const two = await p.evaluate(() => ({ full: document.querySelectorAll('.k-sheet:not(.k-page)').length, page: document.querySelectorAll('.k-sheet.k-page[data-sheet="fuelEdit"]').length,
    covered: document.querySelector('.k-sheet[data-sheet="dieselCal"]').hasAttribute('inert'),
    /* what a finger lands on, down the middle of the screen */
    hit: [200, 400, 600].every((y) => !!document.elementFromPoint(180, y).closest('.k-sheet.k-page')) }));
  must(two.full <= 2 && two.page === 1 && two.covered && two.hit, 'C2: the form is not the one page on top: ' + json(two));
  await p.evaluate(() => { history.back(); return true; });
  await top(p, 'dieselCal');
  await until(p, () => !document.querySelector('[data-sheet="fuelEdit"]'), null, 'the form did not leave');
  m = await month(p);
  must(was > 0 && m.chosen === 6 && m.rows.length === 1 && await scroll() === was, 'back on the day and the scroll it was: ' + json([m, was, await scroll()]));
  must(!(await cut(p, CAL)).length, 'cut: ' + json(await cut(p, CAL)));
});

check('Add a fill on this day, from the tap to the stored record: its day, the reading weighed against the fills beside it, and back on the month', 'cm', PHONE, async (t) => {
  const p = t.p;
  await openFromFuel(p);
  await openBus(p, 'b-cal-1');
  await lastMonth(p, 4);
  must((await month(p)).rows.length === 0, 'the day is empty');
  await p.click(CAL + ' [data-act="dcAdd"]');
  await top(p, 'fuelEntry');
  const F = '[data-sheet="fuelEntry"]';
  const form = await p.evaluate((f) => { const q = (s) => document.querySelector(f + ' ' + s); return { seg: !!q('[data-act="n4Kind"]'), pick: !!q('[data-act="n4PickBus"]'),
    day: q('#n4-day').value, min: q('#n4-day').min, odo: q('#n4-odo').value, label: q('#n4-odo').closest('label').textContent }; }, F);
  must(!form.seg && !form.pick && form.day === day(4) && form.min === day(1) && form.odo === '100000' && /Km reading/.test(form.label), 'the form as it opens: ' + json(form));
  await p.type(F + ' #n4-lit', '150');
  await p.type(F + ' #n4-amt', '13500');
  const typeOdo = async (v) => { await p.clear(F + ' #n4-odo'); await p.type(F + ' #n4-odo', v); };
  const stored = () => K.srvRows('fuel').filter((r) => r.litres === 150);
  /* 1,00,700 is above the 6th's reading: the first tap asks and writes nothing, and so does the first tap on another */
  await typeOdo('100700');
  const hint = () => text(p, F + ' .n4-fuelsave .k-hint');
  await sleep(300);
  must(/1,00,600/.test(await hint()) && /tap Save again/.test(await hint()), 'the hint does not name the fill after: ' + await hint());
  /* typed over in one go, so the box never passes through a reading that is in order; and then the day changed */
  await p.evaluate((f) => { const e = document.querySelector(f + ' #n4-odo'); e.focus(); e.select(); return true; }, F);
  await p.keys('100800');
  await p.click(F + ' [data-act="n4Save"]');
  await sleep(900);
  must(!stored().length && !!(await p.$(F)), 'a reading changed after the first tap was saved on one tap');
  await p.evaluate((a) => { const e = document.querySelector(a.f + ' #n4-day'); e.value = a.d; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }, { f: F, d: day(5) });
  await p.click(F + ' [data-act="n4Save"]');
  await sleep(900);
  must(!stored().length && !!(await p.$(F)), 'a day changed after the first tap was saved on one tap');
  await p.evaluate((a) => { const e = document.querySelector(a.f + ' #n4-day'); e.value = a.d; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }, { f: F, d: day(4) });
  await typeOdo('100300');
  await shot(p, 'phone-add');
  await p.click(F + ' [data-act="n4Save"]');
  const rec = await K.srvWait('the added fill', () => stored()[0]);
  const at = new Date(rec.at);
  must(rec.busId === 'b-cal-1' && at.getDate() === 4 && at.getMonth() === PM.getMonth() && rec.odometer === 100300 && rec.cost === 13500 && rec.full === true &&
    rec.by === K.idOf('cm') && rec.loggedAt > rec.at && !rec.odoAboveNext && !rec.odoBelowLast, 'the stored fill: ' + json(rec));
  await until(p, (f) => !document.querySelector(f), F, 'the form stays after Save');
  const m = await month(p);
  must(m.chosen === 4 && m.rows.length === 1 && /150 L · ₹13,500 · 1,00,300 km/.test(m.rows[0]), 'the month on the fill\'s day: ' + json(m));
  must(json((await focused(p)).slice(0, 2)) === json(['dcFill', rec.id]), 'the cursor is on the new fill: ' + json(await focused(p)));
  await shot(p, 'phone-added');
  must(stored().length === 1, 'stored once');
});

check('two quick taps on Save, as thumbs do: a correction is saved once and the month is back with nothing opened over it; a reading out of order is asked about, not saved', 'cm', PHONE, async (t) => {
  const p = t.p, F = '[data-sheet="fuelEntry"]', here = () => p.evaluate((i) => DB.all('fuel').then((l) => l.filter((r) => r.busId === i).map((r) => [r.litres, r.odometer]).sort((a, b) => a[1] - b[1])), 'b-cal-6');
  await listen(p);
  await openFromFuel(p);
  await openBus(p, 'b-cal-6');
  await lastMonth(p, 9);
  await openFill(p, 'f-t2');
  await sleep(300);
  await put(p, FORM + ' #n4-lit', '207');
  await twice(p, FORM + ' [data-act="baSave"]', true);
  must(json(await open(p)) === json(['dieselBus', 'dieselCal']), 'open after two taps on Save: ' + json(await open(p)));
  must(json(await here()) === json([[200, 300000], [207, 300600]]), 'the fills: ' + json(await here()));
  must((await toasts(p)).length === 1, 'said: ' + json(await toasts(p)));
  /* the month listens again at once: a tap of its own opens the fill */
  await openFill(p, 'f-t2');
  await put(p, FORM + ' #n4-odo', '1500');
  await sleep(200);
  await twice(p, FORM + ' [data-act="baSave"]', true);
  must(json(await here()) === json([[200, 300000], [207, 300600]]) && /tap Save again to record it/.test(await text(p, FORM + ' .k-sheet-act')), 'a reading of 1,500 km under 3,00,000: ' + json([await here(), await text(p, FORM + ' .k-sheet-act')]));
  await p.click(FORM + ' [data-act="baSave"]');
  await until(p, (f) => !document.querySelector(f), FORM, 'a tap after that does not save it');
  must(json(await here()) === json([[207, 1500], [200, 300000]]), 'the fills: ' + json(await here()));
  await sleep(600);
  /* a fill added on a later day, the same */
  await p.click(cell(12));
  await p.click(CAL + ' [data-act="dcAdd"]');
  await top(p, 'fuelEntry');
  await put(p, F + ' #n4-lit', '100');
  await put(p, F + ' #n4-amt', '9000');
  await put(p, F + ' #n4-odo', '1400');
  await sleep(200);
  await twice(p, F + ' [data-act="n4Save"]', true, true);
  must((await here()).length === 2 && /tap Save again to record it/.test((await toasts(p)).pop()) && (await open(p)).pop() === 'fuelEntry', 'an added fill of 1,400 km under 1,500: ' + json([await here(), await toasts(p), await open(p)]));
  await put(p, F + ' #n4-odo', '1800');
  await sleep(200);
  await twice(p, F + ' [data-act="n4Save"]', true);
  must(json(await open(p)) === json(['dieselBus', 'dieselCal']) && (await here()).length === 3, 'open after two taps on the added fill\'s Save: ' + json([await open(p), await here()]));
});

check('a removed fill is listed on its day, and Put back brings it to the server and the day', 'cm', PHONE, async (t) => {
  const p = t.p;
  await openFromFuel(p);
  await openBus(p, 'b-cal-1');
  await lastMonth(p, 6);
  await until(p, () => !!document.querySelector('[data-act="dcPutBack"]'), null, 'the removed fill is not listed');
  must(/Removed/.test(await text(p, CAL + ' .dc-gone')) && (await month(p)).rows.length >= 1, 'under its own head');
  await shot(p, 'phone-removed');
  await p.click(CAL + ' [data-act="dcPutBack"]');
  await until(p, () => !document.querySelector('[data-act="dcPutBack"]') && !!document.querySelector('[data-act="dcFill"][data-args="f-gone"]'), null, 'the row did not move up');
  await K.srvWait('the fill put back', () => { const r = K.srvRec('fuel', 'f-gone'); return r && r._deleted === false ? r : null; });
  must(json((await focused(p)).slice(0, 2)) === json(['dcFill', 'f-gone']), 'the cursor follows it');
});

check('a row under Readings to check opens that bus\'s month at the day, and the bus sheet opens it as its second sheet', 'cm', PHONE, async (t) => {
  const p = t.p;
  await p.click('.k-tab[data-args="diesel"]');
  await p.click('#screen [data-act="n4Cal"][data-args^="b-cal-3|"]');
  await top(p, 'dieselCal');
  const y = new Date(Date.now() - 86400000);
  let m = await month(p);
  must(m.chosen === y.getDate() && m.marked.indexOf(y.getDate()) >= 0 && /XX00 CC 0403/.test(await text(p, CAL + ' .k-sheet-title')), 'the day of the reading: ' + json(m));
  await p.click(CAL + ' .k-close');
  await until(p, () => !document.querySelector('.k-sheet'), null, 'the sheet did not close');
  await p.evaluate(() => { App.sheet('bus', { id: 'b-cal-2' }); return true; });
  await top(p, 'bus');
  await p.click('[data-sheet="bus"] [data-control="cal-month"]');
  await top(p, 'dieselCal');
  m = await month(p);
  must(m.chosen === new Date().getDate() && /No fills in/.test(m.figures), 'today, this month: ' + json(m));
  must(await p.evaluate(() => document.querySelectorAll('.k-sheet').length) === 2, 'the second sheet');
});

check('C5: in Hindi at 360px nothing on the bus list or the month is cut or scrolls sideways', 'cm', PHONE, async (t) => {
  const p = t.p;
  await p.evaluate(() => { W.setLang('hi'); Session.redraw(); return true; });
  await openFromFuel(p);
  must(!(await cut(p, '[data-sheet="dieselBus"]')).length, 'bus list: ' + json(await cut(p, '[data-sheet="dieselBus"]')));
  await openBus(p, 'b-cal-1');
  await lastMonth(p, 10);
  await shot(p, 'phone-hindi');
  for (const d of [6, 10, 18]) {
    await p.click(cell(d));
    await sleep(150);
    must(!(await cut(p, CAL)).length, 'day ' + d + ': ' + json(await cut(p, CAL)));
  }
  await p.click(CAL + ' [data-act="dcAdd"]');
  await top(p, 'fuelEntry');
  await shot(p, 'phone-hindi-add');
  must(!(await cut(p, '[data-sheet="fuelEntry"]')).length, 'add: ' + json(await cut(p, '[data-sheet="fuelEntry"]')));
});

/* ================================================================= the office PC, phone layout */

check('C18 and C6: at 1366x560 the month scrolls with the day; at 1366x620 it stays put, whole, beside it (Hindi too)', 'cm', { width: 1366, height: 560 }, async (t) => {
  const p = t.p;
  await openFromFuel(p);
  must((await focused(p))[2] === 'dc-q', 'with a mouse the cursor is in the search box');
  await openBus(p, 'b-cal-1');
  must(json((await focused(p)).slice(0, 1)) === json(['dcDay']), 'and on the chosen day of the month: ' + json(await focused(p)));
  await lastMonth(p, 18);
  const style = () => p.evaluate((c) => getComputedStyle(document.querySelector(c + ' .dc-cal')).position, CAL);
  must(await style() === 'static', 'stuck in a short window: ' + await style());
  await p.evaluate((c) => { document.querySelector(c + ' [data-act="dcJump"][data-args="1"]').scrollIntoView({ block: 'nearest' }); return true; }, CAL);
  must(await p.evaluate((c) => { const r = document.querySelector(c + ' [data-act="dcJump"][data-args="1"]').getBoundingClientRect(); return r.bottom <= innerHeight && r.top >= 0; }, CAL), 'Later cannot be scrolled into view');
  await shot(p, 'office-560');
});

for (const lang of ['', 'hi']) {
  check('C6 and C5: at 1366x620, ' + (lang || 'en') + ', the whole month is in view beside the day', 'cm', { width: 1366, height: 620 }, async (t) => {
    const p = t.p;
    if (lang) await p.evaluate(() => { W.setLang('hi'); Session.redraw(); return true; });
    await openFromFuel(p);
    await openBus(p, 'b-cal-2');        // a month with no km/l draws the reason line, the tallest the block gets
    await p.click(CAL + ' [data-act="dcDay"][tabindex="0"]');
    const g = await p.evaluate((c) => { const cal = document.querySelector(c + ' .dc-cal'), body = document.querySelector(c + ' .k-sheet-body').getBoundingClientRect(), r = cal.getBoundingClientRect(), d = document.querySelector(c + ' .dc-day').getBoundingClientRect();
      return { pos: getComputedStyle(cal).position, bottom: r.bottom, body: body.bottom, w: r.width, beside: d.left >= r.right }; }, CAL);
    must(g.pos === 'sticky' && g.bottom <= g.body + 1 && g.beside && Math.round(g.w) === 280, json(g));
    must(!(await cut(p, CAL)).length, 'cut: ' + json(await cut(p, CAL)));
    await shot(p, 'office-620' + (lang ? '-hi' : ''));
  });
}
for (const lang of ['', 'hi']) {
  check('C6 and C5: at 1366x620, ' + (lang || 'en') + ', the form\'s Save is in the window and the form and its Remove question are not cut', 'cm', { width: 1366, height: 620 }, async (t) => {
    const p = t.p;
    if (lang) await p.evaluate(() => { W.setLang('hi'); Session.redraw(); return true; });
    await openFromFuel(p);
    await openBus(p, 'b-cal-1');
    await lastMonth(p, 6);
    await openFill(p, 'f-d6');
    await sleep(400);
    const save = await p.evaluate((f) => { const r = document.querySelector(f + ' [data-act="baSave"]').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: innerHeight }; }, FORM);
    must(save.top >= 0 && save.bottom <= save.h && save.bottom > save.top, 'Save is outside the window: ' + json(save));
    must(!(await cut(p, FORM)).length, 'form: ' + json(await cut(p, FORM)));
    must(!!(await p.$('.k-pageback')), 'no way back row');
    await shot(p, 'office-form' + (lang ? '-hi' : ''));
    await p.click(FORM + ' [data-act="dcRemove"]');
    await p.waitForSelector('.k-dlg-ok');
    await sleep(350);
    must(!(await cut(p, '.k-dialog')).length, 'question: ' + json(await cut(p, '.k-dialog')));
    await shot(p, 'office-remove' + (lang ? '-hi' : ''));
  });
}

/* ================================================================= the desk */

check('the desk: bus list, then the month in the pane with its way back; C17 the tile; C16 keys to a marked day, its fill and its form', 'u-owner', DESK, async (t) => {
  const p = t.p;
  await openFromFuel(p);
  await openBus(p, 'b-cal-1');
  must(/Back to the bus list/.test(await text(p, '.dk-detail .dk-back')), 'the way back: ' + await text(p, '.dk-detail .dk-back'));
  await lastMonth(p, 14);
  const tile = await p.evaluate((c) => { const has = document.querySelector(c + ' .dc-has:not(.dc-mark):not(.dc-sel)'); const probe = document.createElement('i'); probe.style.backgroundColor = 'var(--bg)'; document.body.appendChild(probe);
    const bg = getComputedStyle(probe).backgroundColor; probe.remove(); return { tile: getComputedStyle(has, '::before').backgroundColor, bg }; }, '.dk-detail');
  must(tile.tile === tile.bg, 'C17: ' + json(tile));
  must(/fills · [\d,]+ L · [\d.]+ km\/l · ₹[\d,]+$/.test((await month(p)).figures), 'the owner sees rupees: ' + (await month(p)).figures);
  must(await p.evaluate(() => { const c = document.querySelector('.dk-detail .dc-cal').getBoundingClientRect(); return c.bottom <= innerHeight; }), 'the month is not in view');
  await shot(p, 'desk-month');
  const sel = () => '.dk-detail [data-act="dcDay"][tabindex="0"]';
  for (const k of ['ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) await key(p, sel(), k);
  let m = await month(p);
  must(m.chosen === 10 && json((await focused(p)).slice(0, 2)) === json(['dcDay', day(10)]), 'four days back, the cursor with it: ' + json([m.chosen, await focused(p)]));
  await p.evaluate((s) => { document.querySelector(s).click(); return true; }, sel());       // Enter
  must((await focused(p))[0] === 'dcFill', 'Enter goes to the fill: ' + json(await focused(p)));
  await p.evaluate(() => { document.activeElement.click(); return true; });                  // Enter
  await top(p, 'fuelEdit');
  must(/Back to the calendar/.test(await text(p, '.dk-detail .dk-back')), 'the form\'s way back: ' + await text(p, '.dk-detail .dk-back'));
  await p.click('.dk-detail [data-act="dkBack"]');
  await top(p, 'dieselCal');
  m = await month(p);
  must(m.chosen === 10 && m.rows.length === 1, 'the month as it was left: ' + json(m));
  /* C14: typing in the form, then Back to the calendar, asks first */
  await openFill(p, 'f-d10');
  must(await p.evaluate((f) => { const r = document.querySelector(f + ' [data-act="baSave"]').getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; }, FORM), 'C6: Save the change is outside the window on the desk');
  await p.type(FORM + ' #n4-lit', '1');
  await p.click('.dk-detail [data-act="dkBack"]');
  await p.waitForSelector('.k-dlg-ok', { timeout: 3000 }).catch(() => { throw new Error('C14: Back threw the typing away without asking'); });
  await sleep(350);
  await p.click('.k-dlg-b[data-v="0"]');
  await sleep(350);
  must(!!(await p.$(FORM + ' #n4-lit')), 'Keep editing did not keep the form');
  await p.click('.dk-detail [data-act="dkBack"]');
  await p.waitForSelector('.k-dlg-ok');
  await sleep(350);
  await p.click('.k-dlg-ok');
  await top(p, 'dieselCal');
  /* C16: from the keyboard alone, a new reading that is out of order, Save twice, and the cursor on the fill's row */
  await p.evaluate((s) => { document.querySelector(s).focus(); return true; }, sel());
  await p.evaluate(() => { document.activeElement.click(); return true; });
  await p.evaluate(() => { document.activeElement.click(); return true; });
  await top(p, 'fuelEdit');
  await p.evaluate((f) => { const e = document.querySelector(f + ' #n4-odo'); e.focus(); e.select(); return true; }, FORM);
  await p.keys('100200');
  const enter = () => p.evaluate((f) => { const b = document.querySelector(f + ' [data-act="baSave"]'); b.focus(); b.click(); return true; }, FORM);
  await enter();
  await sleep(600);
  must(!!(await p.$(FORM)) && K.srvRec('fuel', 'f-d10').odometer === 100300, 'saved on one tap');
  await enter();
  await top(p, 'dieselCal');
  await K.srvWait('the reading', () => K.srvRec('fuel', 'f-d10').odometer === 100200 || null);
  must(json((await focused(p)).slice(0, 2)) === json(['dcFill', 'f-d10']), 'C16: the cursor is not on the fill\'s row: ' + json(await focused(p)));
  await key(p, sel(), 'PageDown');
  must((await month(p)).chosen === new Date().getDate(), 'PageDown to this month, today');
});

check('the desk: a fill added from the pane lands on its day, and the pane is never empty', 'u-sup', DESK, async (t) => {
  const p = t.p;
  await openFromFuel(p);
  await openBus(p, 'b-cal-1');
  await lastMonth(p, 26);
  await p.click('.dk-detail [data-act="dcAdd"]');
  await top(p, 'fuelEntry');
  const F = '.dk-detail .dk-d[data-sheet="fuelEntry"]';
  await p.type(F + ' #n4-lit', '60');
  await p.clear(F + ' #n4-odo');
  await p.type(F + ' #n4-odo', '101800');
  await shot(p, 'desk-add');
  await p.click(F + ' [data-act="n4Save"]');
  await top(p, 'dieselCal');
  const m = await month(p);
  must(m.chosen === 26 && m.rows.length === 1 && /60 L · ₹0 · 1,01,800 km/.test(m.rows[0]), 'the fill\'s day: ' + json(m));
  await K.srvWait('the fill', () => K.srvRows('fuel').filter((r) => r.litres === 60)[0]);
  await shot(p, 'desk-added');
});

/* ================================================================= the other ways in, and the whole job */

check('C15: typing a bus number in the list, then closing it, asks nothing', 'cm', PHONE, async (t) => {
  const p = t.p;
  await openFromFuel(p);
  await p.type('#dc-q', '04');
  await p.click('[data-sheet="dieselBus"] .k-close');
  await sleep(500);
  must(!(await p.$('.k-dialog')), 'it asked before closing a search');
  must(!(await p.$('.k-sheet')), 'the list did not close');
});

check('C3 and C4: a save from Readings to check and from the bus sheet lands on the fill with its new figures, before the store is read again, and is counted (C12)', 'cm', PHONE, async (t) => {
  const p = t.p;
  const lands = async (litres, what) => {
    await openFill(p, 'f-c2');
    await put(p, FORM + ' #n4-lit', litres);
    /* from here on the store takes 6 seconds to read: the month must not wait for it */
    await p.evaluate(() => {
      window.__wrote = false;
      if (window.__slow) return true;
      window.__slow = true;
      const put = DB.put, load = Cache.load;
      DB.put = function (s) { if (s === 'fuel') window.__wrote = true; return put.apply(this, arguments); };
      Cache.load = function (n) { const self = this; return new Promise((go) => setTimeout(go, window.__wrote ? 6000 : 0)).then(() => load.call(self, n)); };
      return true;
    });
    const from = Date.now();
    await p.click(FORM + ' [data-act="baSave"]');
    /* a reading below the one before it was left alone, so there is no second tap */
    await until(p, (a) => !document.querySelector(a.f) && Array.from(document.querySelectorAll(a.c + ' [data-act="dcFill"]')).some((e) => e.innerText.indexOf(a.l + ' L') === 0),
      { f: FORM, c: CAL, l: String(litres) }, what + ': the month did not show the new litres in time', 4000);
    must(Date.now() - from < 4000, 'C4: the month waited for the store: ' + (Date.now() - from));
    must(json((await focused(p)).slice(0, 2)) === json(['dcFill', 'f-c2']), what + ': the cursor is not on the fill: ' + json(await focused(p)));
    await K.srvWait('the litres', () => K.srvRec('fuel', 'f-c2').litres === litres || null);
  };
  await p.click('.k-tab[data-args="diesel"]');
  await p.click('#screen [data-act="n4Cal"][data-args^="b-cal-3|"]');
  await top(p, 'dieselCal');
  await lands(111, 'from Readings to check');
  await until(p, () => (NextToday.util.cacheNow().fuel || []).some((f) => f.id === 'f-c2' && f.litres === 111), null, 'the slow read never came', 12000);
  must(await usage(p, 'n:fuelEdit:save', 'acts') === 1, 'C12: a correction is not counted');
  await p.click(CAL + ' .k-close');
  await until(p, () => !document.querySelector('.k-sheet'), null, 'the sheet did not close', 12000);
  await p.evaluate(() => { App.sheet('bus', { id: 'b-cal-3' }); return true; });
  await top(p, 'bus');
  await p.click('[data-sheet="bus"] [data-control="cal-month"]');
  await top(p, 'dieselCal');
  /* yesterday's fill: on the first of a month that is a day of the month before, and the calendar opens at this one */
  const y = new Date(Date.now() - 86400000);
  if (y.getMonth() !== new Date().getMonth()) await lastMonth(p, y.getDate());
  else await p.click(CAL + ' [data-act="dcDay"][data-args="' + await p.evaluate(() => NextDieselCal.dayKey(Date.now() - 86400000)) + '"]');
  await lands(112, 'from the bus sheet');
  must(await p.evaluate(() => document.querySelectorAll('.k-sheet').length) === 2, 'the calendar is not the second sheet');
});

check('the whole job: the crew manager and a supervisor put one bus\'s month right, part of it with no signal, and the owner reads every change', 'cm', PHONE, async (t) => {
  const p = t.p;
  const sup = await fresh('u-sup', DESK);
  const bill = 'This changes Test Company\'s bill for ' + PM.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) + '. The office tells them.';
  const srv = (id) => K.srvRec('fuel', id);
  const onServer = (what, id, done) => K.srvWait(what, () => { const r = srv(id); return r && done(r) ? r : null; }, 30000);
  const rowsOn = async (q, d) => { await q.click(cell(d)); return (await month(q)).rows; };
  try {
    const d = sup.p;
    await listen(p);
    await openFromFuel(p);
    await openBus(p, 'b-cal-4');
    await lastMonth(p, 7);

    /* 1. a wrong reading (the crew manager) */
    await openFill(p, 'f-wb');
    must((await text(p, FORM + ' #ba-bill')).indexOf(bill) >= 0, 'no line about the bill on the form: ' + await text(p, FORM + ' #ba-bill'));
    await put(p, FORM + ' #n4-odo', '200600');
    await saveForm(p);
    let m = await month(p);
    must(m.chosen === 7 && /2,00,600 km/.test(m.rows[0]), 'back on the fill with its new reading: ' + json(m));
    await onServer('the reading', 'f-wb', (r) => r.odometer === 200600);

    /* 2. a fill of another bus (the crew manager): it leaves this month, and the day stays */
    await p.click(cell(17));
    await openFill(p, 'f-wx');
    await p.click(FORM + ' [data-act="dcPickBus"]');
    await p.waitForSelector(FORM + ' #fl-ip-q');
    await p.click(FORM + ' [data-act="ipPick"][data-args="b-cal-5"]');
    await p.waitForSelector(FORM + ' #n4-day');
    await saveForm(p);
    m = await month(p);
    must(m.chosen === 17 && !m.rows.length, 'the moved fill is still on this bus: ' + json(m));
    must((await toasts(p)).indexOf('Fill moved to XX00 CC 0405') >= 0, 'no "Fill moved to": ' + json(await toasts(p)));
    await onServer('the bus', 'f-wx', (r) => r.busId === 'b-cal-5');

    /* 3. a wrong day (the supervisor, on the desk); the pane is never empty on the way back */
    await pull(d, 'f-wx', 'r.busId === a', 'b-cal-5');
    await openFromFuel(d);
    await openBus(d, 'b-cal-4');
    await lastMonth(d, 15);
    await openFill(d, 'f-wd');
    await put(d, FORM + ' #n4-day', day(16));
    await d.evaluate(() => { window.__empty = 0; const see = () => { if (!document.querySelector('.dk-detail .dk-d')) window.__empty++; }; new MutationObserver(see).observe(document.querySelector('.dk-detail'), { childList: true }); return true; });
    await saveForm(d);
    m = await month(d);
    must(m.chosen === 16 && m.rows.length === 1 && /180 L/.test(m.rows[0]), 'the month on the new day: ' + json(m));
    must(await d.evaluate(() => window.__empty) === 0, 'C3: the pane was empty');
    await onServer('the day', 'f-wd', (r) => new Date(r.at).getDate() === 16);

    /* 4. no signal for the crew manager: the fill nobody typed is added, and one of the two typed twice is removed */
    await p.setOffline(true);
    await p.click(cell(27));
    await p.click(CAL + ' [data-act="dcAdd"]');
    await top(p, 'fuelEntry');
    const F = '[data-sheet="fuelEntry"]';
    await p.type(F + ' #n4-lit', '170');
    await p.clear(F + ' #n4-odo');
    await p.type(F + ' #n4-odo', '203600');
    must((await text(p, F + ' #dc-bill')).indexOf(bill) >= 0, 'no line about the bill on Add: ' + await text(p, F + ' #dc-bill'));
    await p.click(F + ' [data-act="n4Save"]');
    await until(p, (f) => !document.querySelector(f), F, 'the form stays after Save with no signal');
    m = await month(p);
    must(m.chosen === 27 && m.rows.length === 1 && /170 L/.test(m.rows[0]) && /Not sent yet/.test(m.rows[0]), 'the added fill, waiting: ' + json(m));
    must((await toasts(p)).some((x) => /Saved on this phone/.test(x)), 'no offline toast: ' + json(await toasts(p)));
    must((await rowsOn(p, 24)).length === 2, 'the two typed twice');
    await openFill(p, 'f-wg');
    const q = await removeFill(p);
    must(q.indexOf(bill) >= 0, 'no line about the bill in the Remove question: ' + q);
    m = await month(p);
    must(m.chosen === 24 && m.rows.length === 1 && /Removed/.test(await text(p, CAL + ' .dc-gone')), 'removed, and listed: ' + json(m));
    must(!srv('f-wg')._deleted && !K.srvRows('fuel').some((r) => r.litres === 170), 'something went with no signal');
    await p.setOffline(false);
    await p.evaluate(() => { Sync.tick(); return true; });
    await onServer('the removal', 'f-wg', (r) => r._deleted === true);
    const added = await K.srvWait('the added fill', () => K.srvRows('fuel').filter((r) => r.litres === 170)[0], 30000);

    /* 5. the supervisor puts it back, looks, and removes it after all */
    await pull(d, 'f-wg', 'r._deleted === true');
    await pull(d, added.id, '!r._deleted');
    await openFromFuel(d);
    await openBus(d, 'b-cal-4');
    await lastMonth(d, 24);
    await until(d, () => !!document.querySelector('[data-act="dcPutBack"]'), null, 'the removed fill is not listed to the supervisor');
    await d.click(CAL + ' [data-act="dcPutBack"]');
    await onServer('the fill put back', 'f-wg', (r) => r._deleted === false);
    await until(d, () => document.querySelectorAll('[data-act="dcFill"]').length === 2, null, 'the fill put back is not on its day');
    await openFill(d, 'f-wg');
    await removeFill(d);
    await onServer('the second removal', 'f-wg', (r) => r._deleted === true);
    m = await month(d);
    must(m.chosen === 24 && m.rows.length === 1 && !m.marked.length, 'nothing left to check: ' + json(m));

    /* what the server holds: the fills and the litres, exactly */
    const held = (bus) => K.srvRows('fuel').filter((r) => r.busId === bus && !r._deleted);
    const sum = (rows) => rows.reduce((a, r) => a + r.litres, 0);
    const four = held('b-cal-4').sort((a, b) => a.at - b.at), five = held('b-cal-5');
    must(json(four.map((r) => [new Date(r.at).getDate(), r.litres, r.odometer])) === json([[3, 200, 200000], [7, 200, 200600], [11, 200, 201200], [16, 180, 201800], [20, 200, 202400], [24, 190, 203000], [27, 170, 203600]]), 'the bus: ' + json(four));
    must(four.length === 7 && sum(four) === 1340 && five.length === 3 && sum(five) === 290, json([four.length, sum(four), five.length, sum(five)]));

    /* the owner reads every change in the change log */
    const own = await fresh('u-owner', PHONE);
    try {
      const o = own.p;
      await o.click('[data-act="profile"]');
      await top(o, 'profile');
      await sleep(400);
      await o.click('[data-control="profile-changelog"]');
      await top(o, 'changes');
      await until(o, () => document.querySelectorAll('[data-act="clRow"]').length > 5, null, 'the change log did not come', 20000);
      const ids = await o.evaluate(() => Array.from(document.querySelectorAll('[data-act="clRow"]')).map((e) => e.getAttribute('data-args')));
      const lines = [];
      for (const id of ids) {
        const sel = '[data-act="clRow"][data-args="' + id + '"]';
        const line = await o.evaluate((s) => document.querySelector(s).innerText.replace(/\s+/g, ' '), sel);
        if (!/diesel fill XX00 CC 040[45]/.test(line) || /^Owner|\(Owner\)/.test(line)) continue;
        await o.evaluate((s) => { document.querySelector(s).click(); return true; }, sel);
        await sleep(100);
        lines.push(await o.evaluate((s) => { const e = document.querySelector(s), n = e.nextElementSibling; let out = e.innerText; for (let x = n; x && !x.getAttribute('data-act'); x = x.nextElementSibling) out += ' | ' + x.innerText; return out.replace(/\s+/g, ' '); }, sel));
      }
      await shot(o, 'owner-log');
      const CM = /^Test Crew Manager/, SUP = /^Vajid \(Supervisor\)/;
      const one = (who, re, what) => must(lines.filter((l) => who.test(l) && re.test(l)).length === 1, 'the log: ' + what + ' is not there once: ' + json(lines));
      one(CM, /2,06,000 → 2,00,600/, 'the reading');
      one(CM, /0404 → XX00 CC 0405/, 'the bus');
      one(SUP, new RegExp('\\b15 ' + PM.toLocaleDateString('en-GB', { month: 'short' }).slice(0, 3) + '.*→ 16 '), 'the day');
      one(CM, /added a diesel fill/, 'the added fill');
      one(CM, /removed a diesel fill/, 'the first removal');
      one(SUP, /put back a diesel fill/, 'the putting back');
      one(SUP, /removed a diesel fill/, 'the second removal');
      must(lines.length === 7, 'the log has ' + lines.length + ' lines for seven changes: ' + json(lines));
      must(!own.errors.length, 'page errors: ' + own.errors.join(' | '));
    } finally { await own.ctx.close().catch(() => {}); }
    must(!sup.errors.length, 'page errors: ' + sup.errors.join(' | '));
  } finally { await sup.ctx.close().catch(() => {}); }
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTDC_ONLY || new RegExp(process.env.NEXTDC_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'cm' ? K.idOf('cm') : c.who, c.vp);
        await c.fn(t);
        must(!t.errors.length, 'page errors: ' + t.errors.join(' | '));
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message || e).split('\n').join('\n        '));
        if (t) await shot(t.p, 'fail-' + fails).catch(() => {});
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
