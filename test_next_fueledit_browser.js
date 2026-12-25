/* Saathi Next: the correction form of a diesel fill (next/sheets/busadmin.js fuelEdit; the diesel calendar, UI 7, 8.1,
 * 10), in a real Chrome against the real server.
 *
 * A fill's litres, rupees and date end on a company's bill. Staff are about to put months of them right, so what is
 * checked is what a correction leaves on the server: the fields the person changed and no other, a second Save for a
 * reading out of order, nothing written over what somebody else corrected or removed meanwhile, and a removal.
 *
 * Run: node test_next_fueledit_browser.js
 * Env: NEXTFUELEDIT_PORT  the server's port (24070 unless said; scripts/run-tests.py hands it one of its own)
 *      CHROME_BIN         the Chrome to drive
 *      NEXTFUELEDIT_ONLY  a pattern: only the checks whose name it matches run
 *      NEXTFUELEDIT_SHOTS a folder: screenshots of the form are written there
 * The records are invented: a bus of its own for every check, with a full tank 40 days ago, the fill the check corrects
 * 5 days ago and one 2 days ago. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTFUELEDIT_PORT = process.env.NEXTFUELEDIT_PORT || '24070';
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const NAMES = ['one', 'each', 'date', 'move', 'target', 'order', 'two', 'gone', 'remove', 'page', 'offline', 'refused', 'desk', 'look'];
const BUS = {}, REG = {};
NAMES.forEach((n, i) => { BUS[n] = 'b-fe-' + n; REG[n] = 'XX00 FE ' + (1001 + i); });
const COMPANY = 'Test Alpha Tours', OTHER = 'Test Beta Lines';
const FIXTURE = '\n# ---- test_next_fueledit_browser.js ----\n' +
  'for name, bid, reg in ' + JSON.stringify(NAMES.map((n) => [n, BUS[n], REG[n]])) + ':\n' +
  '    rec("buses", bid, {"regNo": reg, "company": "' + OTHER + '" if name == "target" else "' + COMPANY + '", "status": "active", "odometer": 101200})\n' +
  '    for key, days, litres, odo in (("old", 40, 200, 100000), ("mid", 5, 200, 100600), ("new", 2, 210, 101200)):\n' +
  /* the bus a fill is moved to has a full tank either side and none between */
  '        if name == "target" and key == "mid":\n' +
  '            continue\n' +
  '        fid = "f-fe-" + name + "-" + key\n' +
  '        d = {"busId": bid, "litres": litres, "cost": litres * 92, "odometer": odo, "full": True, "pump": "Test Pump One",\n' +
  '             "place": "26.91240, 75.78730", "lat": 26.9124, "lng": 75.7873, "at": now - days * DAY, "by": "u-sup"}\n' +
  '        if not (name == "date" and key == "mid"):\n' +
  '            d["loggedAt"] = now - days * DAY\n' +
  '        rec("fuel", fid, d, at=now - days * DAY)\n' +
  'rec("def", "d-fe-1", {"busId": "' + BUS.order + '", "litres": 10, "cost": 700, "odometer": 100000, "at": now - 9 * DAY, "loggedAt": now - 9 * DAY, "by": "u-sup"}, at=now - 9 * DAY)\n' +
  'rec("def", "d-fe-2", {"busId": "' + BUS.order + '", "litres": 12, "cost": 800, "odometer": 100700, "at": now - 4 * DAY, "loggedAt": now - 4 * DAY, "by": "u-sup"}, at=now - 4 * DAY)\n' +
  'make_user("cm", "Test Crew Manager", "crewmanager")\n';
const K = kit({ prefix: 'NEXTFUELEDIT', tag: 'fueledit', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: RR.FIXTURE + FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTFUELEDIT_PORT;
const PHONE = { width: 360, height: 740 }, DESK = { width: 1366, height: 768 };
const SHOTS = process.env.NEXTFUELEDIT_SHOTS || '';
const DAY = 86400000;
const fid = (name, key) => 'f-fe-' + name + '-' + (key || 'mid');

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, who, vp, fn) { CHECKS.push({ name, who, vp, fn }); }

/* ---------- a signed-in tab ---------- */
async function fresh(uid, vp, lang) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript((a) => { try { localStorage.setItem('v2SyncUrl', a.url); localStorage.setItem('nextLang', a.lang); } catch (e) { /* none */ } }, { url: ORIGIN, lang: lang || 'en' });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(ORIGIN + '/next/');
  await p.waitForSelector('.si [data-act="start"], .si [data-act="face"]');
  if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
  const id = uid === 'cm' ? K.idOf('cm') : uid;
  const face = '.si [data-act="face"][data-args="' + id + '"]';
  await p.waitForSelector(face + ', .si [data-act="all"]');
  if (!(await p.$(face))) await p.click('.si [data-act="all"]');
  await p.click(face);
  await p.waitForSelector('.si-pad');
  for (const d of K.pinOf(id)) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling && !!Sync.info().lastSyncAt; } catch (e) { return false; } }, null, { timeout: 90000 });
  await p.waitForTimeout(700);
  await p.evaluate(() => Cache.load(['fuel', 'def', 'buses', 'users']).then(() => true));
  /* every toast, as it is put up */
  await p.evaluate(() => { window.__toasts = []; const was = Kit.toast; Kit.toast = function (m) { window.__toasts.push(String(m)); return was.apply(this, arguments); }; window.__done = []; return true; });
  return { ctx, p, errors };
}
async function waitFor(p, fn, arg, why, ms) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 8000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}

/* the form: a page over nothing is an ordinary sheet, on the desk it is the pane */
const FORM = '[data-sheet="fuelEdit"]';
async function openForm(p, id, kind) {
  await p.evaluate((a) => { window.__done = []; App.context(!!document.querySelector('.dk')).open('fuelEdit', { kind: a.kind, id: a.id, page: true, onDone: (x) => window.__done.push({ kind: x.kind, rec: x.rec || null, formUp: !!document.querySelector('[data-sheet="fuelEdit"]') }) }); return true; }, { id, kind: kind || 'fuel' });
  await p.waitForSelector(FORM + ' [data-act="baSave"]');
}
/* the fill sheet, and the form from its "Edit this fill", as Fill history does it */
async function openFromFill(p, id) {
  await p.evaluate((i) => { App.context(!!document.querySelector('.dk')).open('fuelFill', { key: 'fuel:' + i }); return true; }, id);
  await p.click('[data-control="fuel-edit"]');
  await p.waitForSelector(FORM + ' [data-act="baSave"]');
}
/* a value set as a person leaves it: typed, then the box left (a date box takes no typed text from a script) */
function put(p, box, value) {
  return p.evaluate((a) => { const e = document.querySelector(a.s); e.value = a.v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; },
    { s: FORM + ' ' + box, v: String(value) });
}
const say = (p) => p.evaluate((s) => {
  const x = document.querySelector(s);
  if (!x) return null;
  const t = (q) => { const e = x.querySelector(q); return e ? e.textContent.trim() : ''; };
  const b = x.querySelector('[data-act="baSave"]');
  return { hint: t('.k-sheet-act .k-hint'), label: b ? b.textContent.trim() : '', off: !b || b.getAttribute('aria-disabled') === 'true', bill: t('#ba-bill'), trips: t('#dc-trips'), nb: t('#dc-nb'), text: x.textContent };
}, FORM);
async function tapSave(p) {
  await p.click(FORM + ' [data-act="baSave"]');
  await p.waitForTimeout(250);
}
/* a tap after a question: one within 600 ms of it is the second of two quick taps, and is not taken for the answer */
async function tapAgain(p) {
  await p.waitForTimeout(500);
  await tapSave(p);
}
async function formGone(p, why) {
  await waitFor(p, (s) => !document.querySelector(s), FORM, async () => (why || 'the form did not close') + ': ' + json(await say(p)));
}
const srv = (id, store) => K.srvRec(store || 'fuel', id);
async function onServer(id, what, done, store) {
  return K.srvWait(what, () => { const x = K.srvRec(store || 'fuel', id); return x && done(x) ? x : null; }, 30000);
}
/* what a write changed, but for the server's own stamps */
function diff(a, b) {
  const skip = ['updatedAt', '_by', '_byRole', '_org'];
  return Array.from(new Set(Object.keys(a).concat(Object.keys(b)))).filter((k) => skip.indexOf(k) < 0 && json(a[k]) !== json(b[k])).sort();
}
const toasts = (p) => p.evaluate(() => window.__toasts.slice());
const unsent = (p) => p.evaluate(() => Sync.pendingIds('fuel'));
const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const monthName = (ms) => new Date(ms).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const pull = (p, id, done, arg) => waitFor(p, (a) => { Sync.tick(); return DB.get('fuel', a.id).then((r) => !!r && new Function('r', 'a', 'return ' + a.done)(r, a.arg)); },
  { id, done, arg: arg === undefined ? null : arg }, 'the device never got the change to ' + id, 30000);
async function shot(p, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(SHOTS, name + '.png') });
}

/* ================================================================= the fields */

check('litres alone: only litres is written, who logged it and when stay, the fill sheet under the form shows the new figure', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('one'), before = srv(id);
  await openFromFill(p, id);
  await put(p, '#n4-lit', '205');
  await tapSave(p);
  await formGone(p);
  const after = await onServer(id, 'the litres', (x) => x.litres === 205);
  must(json(diff(before, after)) === json(['litres']), 'more than the litres was written: ' + json(diff(before, after)));
  must(after.by === before.by && after.loggedAt === before.loggedAt, 'by or loggedAt changed');
  await waitFor(p, () => { const s = document.querySelector('.k-sheet[data-sheet="fuelFill"]'); return !!s && /205/.test(s.textContent); }, null, 'the fill sheet still shows the old litres');
  must((await toasts(p)).indexOf('Fill corrected') >= 0, 'no "Fill corrected": ' + json(await toasts(p)));
});

check('each field alone, and each box emptied: only that field is written, and an emptied one is written empty', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('each');
  const steps = [
    ['amount', '#n4-amt', '19000', ['cost'], (x) => x.cost === 19000],
    ['amount emptied', '#n4-amt', '', ['cost'], (x) => x.cost === 0],
    ['pump', '#ba-pump', 'Test Pump Two', ['pump'], (x) => x.pump === 'Test Pump Two'],
    ['pump emptied', '#ba-pump', '', ['pump'], (x) => x.pump === ''],
    ['where emptied', '#ba-place', '', ['lat', 'lng', 'place'], (x) => x.place === '' && x.lat === null && x.lng === null],
    ['reading', '#n4-odo', '100650', ['odoAboveNext', 'odoBelowLast', 'odometer'], (x) => x.odometer === 100650 && x.odoBelowLast === null && x.odoAboveNext === null],
    ['full', '#n4-full', null, ['full'], (x) => x.full === false],
    ['odometer not working', '#n4-nokm', null, ['noKm', 'odoAboveNext', 'odoBelowLast', 'odometer'], (x) => x.noKm === true && x.odometer === 0]
  ];
  for (const [name, box, value, keys, done] of steps) {
    const before = srv(id);
    await openForm(p, id);
    if (value === null) await p.click(FORM + ' ' + box); else await put(p, box, value);
    await tapSave(p);
    await formGone(p, name);
    const after = await onServer(id, name, done);
    const got = diff(before, after);
    must(got.every((k) => keys.indexOf(k) >= 0), name + ' wrote ' + json(got));
    must(after.by === before.by && after.loggedAt === before.loggedAt, name + ': by or loggedAt changed');
    await pull(p, id, 'r.updatedAt >= a', after.updatedAt);
    await p.evaluate(() => Cache.load(['fuel']).then(() => true));
  }
});

/* ================================================================= date and bus */

check('a date moved to another month: the office is told whose bill, the fill moves, and a fill with no loggedAt gets the old moment once', 'u-owner', PHONE, async (t) => {
  const p = t.p, id = fid('date'), before = srv(id), day = before.at - 30 * DAY;
  must(before.loggedAt === undefined, 'the fixture gave the fill a loggedAt');
  await openForm(p, id);
  const bounds = await p.evaluate((s) => { const e = document.querySelector(s + ' #n4-day'); return { min: e.min, max: e.max, value: e.value }; }, FORM);
  must(bounds.value === ymd(before.at) && bounds.max === ymd(Date.now()) && /-01$/.test(bounds.min), 'the date box: ' + json(bounds));
  await put(p, '#n4-day', ymd(day));
  const s = await say(p);
  must(s.bill.indexOf('This changes ' + COMPANY + '\'s bill for ' + monthName(day) + '. The office tells them.') >= 0, 'no line about the bill: ' + json(s.bill));
  await shot(p, 'form-en-date');
  /* saved with no signal: the server would fill loggedAt in itself, so it is the phone's own write that is read */
  await p.setOffline(true);
  await tapSave(p);
  await formGone(p);
  const kept = await p.evaluate((i) => DB.get('fuel', i), id);
  must(kept.loggedAt === before.at, 'the phone did not keep the old moment as loggedAt: ' + kept.loggedAt + ' for ' + before.at);
  await p.setOffline(false);
  await p.evaluate(() => { Sync.tick(); return true; });
  const after = await onServer(id, 'the new date', (x) => ymd(x.at) === ymd(day));
  must(after.loggedAt === before.at, 'loggedAt is not the old moment: ' + after.loggedAt + ' for ' + before.at);
  must(after.by === before.by && json(diff(before, after).filter((k) => ['at', 'loggedAt', 'odoBelowLast', 'odoAboveNext'].indexOf(k) < 0)) === '[]', 'written: ' + json(diff(before, after)));
  /* moved again: the moment it was logged stays */
  await pull(p, id, 'r.at === a', after.at);
  await p.evaluate(() => Cache.load(['fuel']).then(() => true));
  await openForm(p, id);
  await put(p, '#n4-day', ymd(day - DAY));
  await tapSave(p);
  await formGone(p);
  const again = await onServer(id, 'the second date', (x) => ymd(x.at) === ymd(day - DAY));
  must(again.loggedAt === before.at, 'loggedAt was written a second time');
  /* a date before the log, or after today, is refused */
  await pull(p, id, 'r.at === a', again.at);
  await openForm(p, id);
  await put(p, '#n4-day', ymd(Date.now() + 3 * DAY));
  must((await say(p)).off && /cannot be after today/.test((await say(p)).hint), 'a day to come is taken: ' + json((await say(p)).hint));
  await put(p, '#n4-day', '2001-01-01');
  must((await say(p)).off && /Pick a date from/.test((await say(p)).hint), 'a day before the log is taken: ' + json((await say(p)).hint));
});

check('the bus changed in place: the list, "Was", both companies on a past month, the fill on the other bus and "Fill moved to"', 'u-owner', PHONE, async (t) => {
  const p = t.p, id = fid('move'), before = srv(id);
  await openForm(p, id);
  await put(p, '#n4-lit', '201');
  await p.click(FORM + ' [data-act="dcPickBus"]');
  await p.waitForSelector(FORM + ' #fl-ip-q');
  must(await p.evaluate((s) => document.querySelector(s + ' .k-sheet-act').offsetHeight === 0, FORM), 'the footer stays over the bus list');
  must(await p.evaluate(() => document.querySelectorAll('.k-sheet').length === 1), 'the bus list is a sheet of its own');
  await p.type(FORM + ' #fl-ip-q', REG.target);
  await shot(p, 'form-en-buslist');
  await p.click(FORM + ' [data-act="ipPick"][data-args="' + BUS.target + '"]');
  await p.waitForSelector(FORM + ' #n4-day');
  const s = await say(p);
  must(s.text.indexOf('Was ' + REG.move) >= 0 && s.text.indexOf(REG.target) >= 0, 'no "Was": ' + s.text.slice(0, 300));
  must(await p.evaluate((x) => document.querySelector(x + ' #n4-lit').value === '201', FORM), 'what was typed went with the bus list');
  must(/1,00,000/.test(s.nb) && /1,01,200/.test(s.nb), 'the neighbours are not the other bus\'s: ' + s.nb);
  must(/trip on /.test(s.trips), 'no trip of the other bus: ' + s.trips);
  await tapSave(p);
  await formGone(p);
  const after = await onServer(id, 'the bus', (x) => x.busId === BUS.target);
  must(after.litres === 201 && after.by === before.by && after.loggedAt === before.loggedAt, 'written: ' + json(after));
  must((await toasts(p)).indexOf('Fill moved to ' + REG.target) >= 0, 'no "Fill moved to": ' + json(await toasts(p)));
  const lines = await p.evaluate((a) => NextBusAdmin.billLine(App.context(false), [{ busId: a.a, at: a.past }, { busId: a.b, at: a.past }, { busId: a.a, at: a.past }, { busId: a.a, at: Date.now() }]),
    { a: BUS.move, b: BUS.target, past: Date.now() - 45 * DAY });
  must((lines.match(/class="k-foot"/g) || []).length === 2 && lines.indexOf(COMPANY) >= 0 && lines.indexOf(OTHER) >= 0, 'billLine: ' + lines);
});

/* ================================================================= a reading out of order */

check('a reading out of order: the first Save asks and writes nothing, another reading takes the question back, the second Save records it', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('order'), before = srv(id);
  await openForm(p, id);
  await put(p, '#n4-lit', '199');
  await put(p, '#n4-lit', '200');
  await put(p, '#n4-odo', '99000');
  let s = await say(p);
  must(!s.off && /This is lower than the .* fill's reading, 1,00,000 km/.test(s.hint), 'the hint: ' + json(s));
  await shot(p, 'form-en-lower');
  await tapSave(p);
  s = await say(p);
  must(s && /tap Save again to record it/.test(s.hint), 'the first Save did not ask: ' + json(s && s.hint));
  must((await unsent(p)).length === 0 && diff(before, srv(id)).length === 0, 'the first Save wrote');
  await put(p, '#n4-odo', '98000');
  await tapAgain(p);
  s = await say(p);
  must(!!s && /tap Save again/.test(s.hint) && diff(before, srv(id)).length === 0 && (await unsent(p)).length === 0, 'another reading was saved on one tap');
  await tapAgain(p);
  await formGone(p);
  let after = await onServer(id, 'the lower reading', (x) => x.odometer === 98000);
  must(after.odoBelowLast === 100000 && after.odoAboveNext === null, 'the marks: ' + json(after));
  /* above the fill after it */
  await pull(p, id, 'r.odometer === 98000');
  await openForm(p, id);
  await put(p, '#n4-odo', '102000');
  await tapSave(p);
  s = await say(p);
  must(s && /higher than the .* fill's \(1,01,200 km\)/.test(s.hint), 'higher: ' + json(s && s.hint));
  await tapAgain(p);
  await formGone(p);
  after = await onServer(id, 'the higher reading', (x) => x.odometer === 102000);
  must(after.odoAboveNext === 101200 && after.odoBelowLast === null, 'the marks: ' + json(after));
  /* a litres fix on a fill that stands out of order meets no old warning */
  await pull(p, id, 'r.odometer === 102000');
  await openForm(p, id);
  await put(p, '#n4-lit', '202');
  await tapSave(p);
  await formGone(p, 'a litres fix was asked about the reading');
  /* AdBlue: the same second Save, and no tick */
  await openForm(p, 'd-fe-2', 'def');
  await put(p, '#n4-odo', '99000');
  must(!(await p.$(FORM + ' #n4-lowerok')), 'AdBlue still has the tick');
  await tapSave(p);
  s = await say(p);
  must(s && /tap Save again/.test(s.hint) && srv('d-fe-2', 'def').odometer === 100700, 'AdBlue did not ask: ' + json(s && s.hint));
  await tapAgain(p);
  await formGone(p);
  await onServer('d-fe-2', 'the AdBlue reading', (x) => x.odometer === 99000, 'def');
});

/* ================================================================= two people, stale, removed */

check('two people, different fields: a change the device has seen is said before it is saved over, one it has not seen is kept too', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('two');
  const u = await fresh('u-sup', PHONE);
  try {
    const other = async (field, value) => {
      await u.p.evaluate((a) => DB.get('fuel', a.id).then((r) => { r[a.f] = a.v; return App.context(false).write('fuel', r); }).then(() => true), { id, f: field, v: value });
      await onServer(id, 'the other person\'s ' + field, (x) => x[field] === value);
    };
    await openForm(p, id);
    await put(p, '#n4-lit', '207');
    await other('pump', 'Test Pump Other');
    await pull(p, id, 'r.pump === a', 'Test Pump Other');
    await tapSave(p);
    let s = await say(p);
    must(s && /changed this fill/.test(s.hint) && /It now says 200 L/.test(s.hint) && s.label === 'Save over it', 'not said: ' + json(s && [s.hint, s.label]));
    must(srv(id).litres === 200, 'saved over without being told');
    await shot(p, 'form-en-stale');
    await tapAgain(p);
    await formGone(p);
    let after = await onServer(id, 'the litres', (x) => x.litres === 207);
    must(after.pump === 'Test Pump Other', 'the other person\'s pump was written over: ' + json(after));
    /* not seen: this device is offline while the other corrects */
    await pull(p, id, 'r.litres === 207');
    await p.evaluate(() => Cache.load(['fuel']).then(() => true));
    await openForm(p, id);
    await p.setOffline(true);
    await other('cost', 17000);
    await put(p, '#n4-lit', '208');
    await tapSave(p);
    await formGone(p);
    await p.setOffline(false);
    await p.evaluate(() => { Sync.tick(); return true; });
    after = await onServer(id, 'both corrections', (x) => x.litres === 208);
    must(after.cost === 17000, 'the other person\'s amount was written over: ' + json(after));
  } finally { await u.ctx.close().catch(() => {}); }
});

check('removed by somebody else while the form was open: nothing is written, it is said, and the screen under the form is told', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('gone');
  await openForm(p, id);
  await put(p, '#n4-lit', '150');
  await p.evaluate((i) => DB.softDel('fuel', i).then(() => true), id);
  await tapSave(p);
  const s = await say(p);
  must(s && /removed this fill .*Your change was not saved\./.test(s.hint) && s.off, 'not said: ' + json(s && s.hint));
  await onServer(id, 'the removal', (x) => x._deleted === true);
  must(srv(id).litres === 200, 'a removed fill was written');
  await p.evaluate(() => { history.back(); return true; });
  await p.waitForTimeout(400);
  if (await p.$('.k-dlg-ok')) await p.click('.k-dlg-ok');
  await formGone(p);
  const done = await p.evaluate(() => window.__done.map((x) => x.kind));
  must(json(done) === '["removed"]', 'onDone: ' + json(done));
});

/* ================================================================= removal */

check('Remove: the question says what goes and what changes, Keep it keeps; Remove removes, says so and closes the fill sheet', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('remove'), before = srv(id);
  await openFromFill(p, id);
  await p.click(FORM + ' [data-act="dcRemove"]');
  await p.waitForSelector('.k-dlg-ok');
  const q = await p.evaluate(() => document.querySelector('.k-dlg-ok').closest('.k-dialog-act').parentNode.textContent);
  for (const part of ['Remove this fill?', REG.remove, '200 L at 1,00,600 km', 'Logged ', 'company bill', 'trip becomes 1,200 km on 210 L', 'You can put it back.', 'Keep it']) {
    must(q.indexOf(part) >= 0, 'the question lacks "' + part + '": ' + q);
  }
  await shot(p, 'form-en-remove');
  await p.click('.k-dlg-b[data-v="0"]');
  await p.waitForTimeout(400);
  must(!!(await p.$(FORM)) && diff(before, srv(id)).length === 0, 'Keep it did not keep');
  await p.click(FORM + ' [data-act="dcRemove"]');
  await p.waitForTimeout(400);
  await p.click('.k-dlg-ok');
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 'the form and the fill sheet did not close');
  const after = await onServer(id, 'the removal', (x) => x._deleted === true);
  must(after.litres === 200 && after.by === before.by, 'the removed record lost its figures: ' + json(after));
  must((await toasts(p)).indexOf('Fill removed') >= 0, 'no "Fill removed": ' + json(await toasts(p)));
});

/* ================================================================= as a page */

check('as a page: it stands on the sheet under it, onDone has the record as soon as it is saved, and Show changes keeps what was typed', 'u-owner', PHONE, async (t) => {
  const p = t.p, id = fid('page');
  await p.evaluate((i) => { App.context(false).open('fuelFill', { key: 'fuel:' + i }); return true; }, id);
  await openForm(p, id);
  must(await p.evaluate((s) => document.querySelector(s).classList.contains('k-page'), '.k-sheet' + FORM), 'not a page');
  await put(p, '#n4-lit', '203');
  await p.click(FORM + ' [data-control="fuel-changes"]');
  await p.waitForSelector('.k-sheet[data-sheet="changes"]');
  must(await p.evaluate(() => document.querySelector('.k-sheet[data-sheet="changes"]').classList.contains('k-page')), 'Show changes is not a page');
  must(!(await p.$('.k-dialog')), 'Show changes asked to discard');
  await p.click('.k-sheet[data-sheet="changes"] .k-pageback');
  await p.waitForSelector('.k-sheet[data-sheet="changes"]', { timeout: 100 }).then(() => p.waitForTimeout(400), () => {});
  must(await p.evaluate((s) => { const e = document.querySelector(s + ' #n4-lit'); return !!e && e.value === '203'; }, FORM), 'what was typed is gone after Show changes');
  await tapSave(p);
  await formGone(p);
  const done = await p.evaluate(() => window.__done.map((x) => [x.kind, x.rec && x.rec.litres, x.formUp]));
  must(json(done) === json([['saved', 203, false]]), 'onDone: ' + json(done));
  must(await p.evaluate(() => !!document.querySelector('.k-sheet[data-sheet="fuelFill"]:not([inert])')), 'the sheet under the page is not back');
});

/* ================================================================= offline, refused */

check('offline: the save is kept on the phone, shown as not sent, and goes when the signal is back', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('offline');
  await p.setOffline(true);
  await openForm(p, id);
  await put(p, '#n4-lit', '211');
  await tapSave(p);
  await formGone(p);
  must((await toasts(p)).some((x) => /Saved on this phone/.test(x)), 'no offline toast: ' + json(await toasts(p)));
  must(srv(id).litres === 200, 'it went while offline');
  await openForm(p, id);
  must(/Not sent yet/.test((await say(p)).text), 'no "Not sent yet"');
  await p.setOffline(false);
  await p.evaluate(() => { Sync.tick(); return true; });
  await onServer(id, 'the correction after the signal', (x) => x.litres === 211);
});

check('a correction the server refused is said on the form, and can be thrown away', 'cm', PHONE, async (t) => {
  const p = t.p, id = fid('refused');
  const u = await fresh('u-sup', PHONE);
  try {
    await p.setOffline(true);
    await openForm(p, id);
    await put(p, '#n4-lit', '123');
    await tapSave(p);
    await formGone(p);
    await u.p.evaluate((i) => DB.softDel('fuel', i).then(() => true), id);
    await onServer(id, 'the removal', (x) => x._deleted === true);
    await p.setOffline(false);
    await waitFor(p, () => { Sync.tick(); return Sync.refused().length > 0; }, null, 'the server did not refuse', 30000);
    await u.p.evaluate((i) => DB._rawGet('fuel', i).then((r) => { r._deleted = false; return App.context(false).write('fuel', r); }).then(() => true), id);
    await onServer(id, 'the fill put back', (x) => x._deleted === false);
    await pull(p, id, '!r._deleted');
    await p.evaluate(() => Cache.load(['fuel']).then(() => true));
    await openForm(p, id);
    const s = await say(p);
    must(/Not accepted by the server:/.test(s.text) && /Send again/.test(s.text), 'the refusal is not said: ' + s.text.slice(0, 300));
    await shot(p, 'form-en-refused');
    await p.click(FORM + ' [data-act="dcDrop"]');
    await p.waitForTimeout(400);
    await p.click('.k-dlg-ok');
    await formGone(p);
    must((await p.evaluate(() => Sync.refused().length)) === 0, 'still on the refused list');
    must(json(await p.evaluate(() => window.__done.map((x) => x.kind))) === '["discarded"]', 'onDone was not told');
  } finally { await u.ctx.close().catch(() => {}); }
});

/* ================================================================= the office PC */

check('desk 1366x768: a save shows on the fill in the pane, Show changes keeps the typing, a removal closes the fill', 'u-owner', DESK, async (t) => {
  const p = t.p, id = fid('desk');
  await p.click('.dk-side [data-act="dkGo"][data-args="fuel"]');
  await p.evaluate((i) => { App.context(true).open('fuelFill', { key: 'fuel:' + i }); return true; }, id);
  await p.click('.dk-detail [data-control="fuel-edit"]');
  await p.waitForSelector(FORM + ' [data-act="baSave"]');
  await put(p, '#n4-lit', '204');
  await shot(p, 'form-desk');
  await p.click(FORM + ' [data-control="fuel-changes"]');
  await p.waitForSelector('.dk-d[data-sheet="changes"]');
  await p.click('.dk-detail .dk-back');
  await p.waitForSelector(FORM + ' #n4-lit');
  must(await p.evaluate((s) => document.querySelector(s + ' #n4-lit').value === '204', FORM), 'what was typed is gone');
  await tapSave(p);
  await formGone(p);
  await waitFor(p, () => { const d = document.querySelector('.dk-d[data-sheet="fuelFill"]'); return !!d && /204/.test(d.textContent); }, null, 'the fill in the pane shows the old litres');
  await p.click('.dk-detail [data-control="fuel-edit"]');
  await p.waitForSelector(FORM + ' [data-act="dcRemove"]');
  await p.click(FORM + ' [data-act="dcRemove"]');
  await p.waitForTimeout(400);
  await p.click('.k-dlg-ok');
  await waitFor(p, () => !document.querySelector('.dk-d'), null, 'the pane still holds the removed fill');
  await onServer(id, 'the removal', (x) => x._deleted === true);
});

/* ================================================================= Hindi at 360 */

/* every box that holds words of its own, wider than it shows */
const cut = (p, root) => p.evaluate((r) => {
  const out = [];
  document.querySelectorAll(r).forEach((x) => [x].concat(Array.from(x.querySelectorAll('*'))).forEach((e) => {
    if (!e.offsetWidth || /^(INPUT|OPTION|DATALIST|svg|path)$/i.test(e.tagName)) return;
    const own = Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own && e.clientWidth && e.scrollWidth > e.clientWidth + 1) out.push(e.textContent.trim().slice(0, 60) + ' (' + e.scrollWidth + ' in ' + e.clientWidth + ')');
  }));
  const b = document.querySelector(r + ' .k-sheet-body');
  if (b && b.scrollWidth > b.clientWidth + 1) out.push('the body scrolls sideways');
  return out;
}, root);

check('Hindi at 360x740: the form, the bill line, the trips, the bus list and the Remove question have no cut word', 'u-owner', PHONE, async (t) => {
  const p = t.p, id = fid('look'), at = srv(id).at;
  const u = await fresh('u-owner', PHONE, 'hi');
  try {
    const q = u.p;
    await q.evaluate((i) => { App.context(false).open('fuelFill', { key: 'fuel:' + i }); return true; }, id);
    await openForm(q, id);
    await shot(q, 'form-hi-open');
    await put(q, '#n4-day', ymd(at - 30 * DAY));
    await put(q, '#n4-odo', '99000');
    const s = await say(q);
    must(s.bill && s.trips && /[\u0900-\u097F]/.test(s.hint), 'not all of it is drawn: ' + json([s.bill, s.trips, s.hint]));
    let bad = await cut(q, '.k-sheet' + FORM);
    must(!bad.length, 'cut: ' + json(bad));
    await shot(q, 'form-hi-top');
    await q.evaluate((x) => { const b = document.querySelector(x + ' .k-sheet-body'); b.scrollTop = b.scrollHeight; return true; }, FORM);
    await shot(q, 'form-hi-end');
    await q.click(FORM + ' [data-act="dcRemove"]');
    await q.waitForTimeout(400);
    bad = await cut(q, '.k-dialog-act, .k-dialog-b');
    must(!bad.length, 'cut in the question: ' + json(bad));
    await shot(q, 'form-hi-remove');
    await q.click('.k-dlg-b[data-v="0"]');
    await q.waitForTimeout(400);
    await q.click(FORM + ' [data-act="dcPickBus"]');
    await q.waitForSelector(FORM + ' #fl-ip-q');
    bad = await cut(q, '.k-sheet' + FORM);
    must(!bad.length, 'cut in the bus list: ' + json(bad));
    await shot(q, 'form-hi-buses');
  } finally { await u.ctx.close().catch(() => {}); }
  /* English at 360, for the pictures */
  await openForm(p, id);
  await shot(p, 'form-en-open');
  must(!(await cut(p, '.k-sheet' + FORM)).length, 'cut in English');
  await put(p, '#n4-odo', '100650');
  await p.evaluate((x) => { const b = document.querySelector(x + ' .k-sheet-body'); b.scrollTop = 260; return true; }, FORM);
  await shot(p, 'form-en-mid');
  await p.evaluate((x) => { const b = document.querySelector(x + ' .k-sheet-body'); b.scrollTop = b.scrollHeight; return true; }, FORM);
  await shot(p, 'form-en-end');
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTFUELEDIT_ONLY || new RegExp(process.env.NEXTFUELEDIT_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who, c.vp);
        await c.fn(t);
        must(!t.errors.length, 'page errors: ' + t.errors.join(' | '));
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
