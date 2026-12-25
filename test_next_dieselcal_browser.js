/* The diesel calendar (next/sheets/dieselcal.js) pressed as a person presses it, in a real Chrome against the real
 * server: the crew manager on a phone at 360x740 and at the office PC (the phone layout in a 600px sheet), the owner and
 * the supervisor on the desk. Spec: saathi-next-diesel-calendar-ui.md, checks C1, C2 without the correction form's own
 * save, C5, C6, C12, C16 up to the form, C17, C18, and Add on a day from the tap to the stored record.
 *
 * The form that corrects a fill has its own suite; here it is only opened and left, so this holds whether it opens as
 * a page or as a sheet. Keys are given to the page as events (next_cdp.js types no arrows), and Enter as the click the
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
const usage = (p, name) => p.evaluate((n) => Object.values(App._usage.queue()).reduce((s, q) => s + (q.screens[n] || 0), 0), name);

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
  await p.click(CAL + ' [data-act="dcFill"]');
  await top(p, 'fuelEdit');
  must(await p.evaluate(() => document.querySelectorAll('.k-sheet:not(.k-page)').length) <= 2, 'three sheets on screen');
  await p.evaluate(() => { history.back(); return true; });
  await top(p, 'dieselCal');
  await until(p, () => !document.querySelector('[data-sheet="fuelEdit"]'), null, 'the form did not leave');
  m = await month(p);
  must(m.chosen === 6 && m.rows.length === 1, 'back on the day it was: ' + json(m));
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
  await p.click('#screen [data-act="n4Cal"]');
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
