/* Saathi Next: "Edit this fill" (next/sheets/busadmin.js fuelEdit), in a real Chrome against the real server.
 *
 * The owner is about to have staff put old diesel fills right. A correction saved what was taken away (a tick taken
 * off, a box emptied) by leaving that field out of the record, and the server puts back every field an edit leaves out
 * (sync_server.py _merge_stale_fields: a phone that loaded the record before the field was written must not drop it).
 * So the correction came back, on the server at once and on the phone that saved it one sync later:
 *   E1  "Filled to full" ticked on a part fill, "Odometer not working" unticked, Pump and Where emptied: all four
 *       came back as they were, and the fill sheet went on saying "Part fill" and the old pump.
 *   E2  The fill then came back with "Odometer not working" ticked over the reading just typed, so its next correction
 *       (the litres, say) opened with no km box and saved the reading as 0.
 *   E3  A reading saved below the last one and then corrected to fit kept its mark that it was below the last.
 *   E4  A fill already left that way (a reading, and "Odometer not working" put back over it, as E2's fill was; v2 does the
 *       same when it saves a reading into such a fill, keeping the tick it does not know: v2/screens/fuel.js writeFill,
 *       read from the code) opened ticked with no km box, and any correction of it saved the reading as 0.
 *
 * Each path is pressed as a person presses it, by each login that may correct a fill: the crew manager and the owner
 * on the phone at 360x640, the supervisor and the owner on the office PC at 1366x768. What a save leaves is read back
 * from the server's database and from the device's own copy, once the device has pulled the server's.
 *
 * Run: node test_next_fuel.js
 * Env: NEXTFUEL_PORT  the server's port (8976 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                     8800-8919)
 *      CHROME_BIN     the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTFUEL_ONLY  a pattern: only the checks whose name it matches run
 * The records are v2_real_records.js's (everything invented), plus a bus of this suite's own per check, each with an
 * earlier full tank at 1,18,000 km and the fill the check corrects. The server is sync_server.py from this tree on a
 * throwaway database (v2_browser_kit.js); every login gets a random PIN there, read when it is typed and never printed.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTFUEL_PORT = process.env.NEXTFUEL_PORT || '8976';
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

/* This suite's own buses and fills, invented like the rest ("XX00": no state has that code). */
const BUS = { clear: 'b-u2c-1', km0: 'b-u2c-2', below: 'b-u2c-3', held: 'b-u2c-4' };
const REG = { clear: 'XX00 RR 0301', km0: 'XX00 RR 0302', below: 'XX00 RR 0303', held: 'XX00 RR 0304' };
const FILL = { clear: 'f-u2c-clear', km0: 'f-u2c-km0', below: 'f-u2c-below', held: 'f-u2c-held' };
const LAST = 118000;               // the earlier full tank's reading on every bus of this suite
const FIXTURE = '\n# ---- test_next_fuel.js: a bus per check, an earlier full tank on each, and the fill each check corrects ----\n' +
  'for bid, reg in ' + JSON.stringify(Object.keys(BUS).map((k) => [BUS[k], REG[k]])) + ':\n' +
  '    rec("buses", bid, {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": ' + LAST + '})\n' +
  '    rec("fuel", bid + "-earlier", {"busId": bid, "litres": 200, "cost": 200 * 92, "odometer": ' + LAST + ', "full": True,\n' +
  '        "pump": "Test Pump Highway", "at": now - 3 * DAY, "by": "u-sup"}, at=now - 3 * DAY)\n' +
  /* E1: a part fill saved with no reading, at a pump, with a place that is a position */
  'rec("fuel", "' + FILL.clear + '", {"busId": "' + BUS.clear + '", "litres": 120, "cost": 120 * 92, "odometer": 0, "full": False,\n' +
  '    "noKm": True, "pump": "Test Pump Old", "place": "26.91240, 75.78730", "lat": 26.9124, "lng": 75.7873,\n' +
  '    "at": now - 2 * HOUR, "loggedAt": now - 2 * HOUR, "by": "u-sup"}, at=now - 2 * HOUR)\n' +
  /* E2: a full tank saved with no reading */
  'rec("fuel", "' + FILL.km0 + '", {"busId": "' + BUS.km0 + '", "litres": 150, "cost": 150 * 92, "odometer": 0, "full": True,\n' +
  '    "noKm": True, "pump": "Test Pump Two", "at": now - 3 * HOUR, "loggedAt": now - 3 * HOUR, "by": "u-sup"}, at=now - 3 * HOUR)\n' +
  /* E3: a reading saved below the last one, as the form saves it once the person says the last reading is the wrong one */
  'rec("fuel", "' + FILL.below + '", {"busId": "' + BUS.below + '", "litres": 140, "cost": 140 * 92, "odometer": 117500,\n' +
  '    "odoBelowLast": ' + LAST + ', "full": True, "at": now - 4 * HOUR, "loggedAt": now - 4 * HOUR, "by": "u-sup"}, at=now - 4 * HOUR)\n' +
  /* E4: a reading with "Odometer not working" over it, as the server's carry-back left E2's fill */
  'rec("fuel", "' + FILL.held + '", {"busId": "' + BUS.held + '", "litres": 160, "cost": 160 * 92, "odometer": 119000, "noKm": True,\n' +
  '    "full": True, "at": now - 5 * HOUR, "loggedAt": now - 5 * HOUR, "by": "u-sup"}, at=now - 5 * HOUR)\n' +
  'make_user("cm", "Test Crew Manager", "crewmanager")\n';
const K = kit({ prefix: 'NEXTFUEL', tag: 'fuel', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: RR.FIXTURE + FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTFUEL_PORT;
const PHONE = { width: 360, height: 640 }, DESK = { width: 1366, height: 768 };

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, who, vp, fn) { CHECKS.push({ name, who, vp, fn }); }

/* ---------- a signed-in tab ---------- */
async function fresh(uid, vp) {
  const ctx = await browser.newContext({ viewport: vp });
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
  /* The first copy whole, and the screens drawn from it. For up to half a second after its last page the Fuel list still
     says "Loading" and leaves its groups of buses out (app.js, "The first copy"); they come in above the fills, and a press
     aimed at a fill met a bus (E4, once in seven, on a machine with other work). */
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling && !!Sync.info().lastSyncAt; } catch (e) { return false; } }, null, { timeout: 90000 });
  await p.waitForTimeout(700);
  return { ctx, p, errors };
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 5000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }

/* the sheets on the page, innermost last */
function sheets(p) {
  return p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet')).map((e) => e.getAttribute('data-sheet')));
}
async function waitTop(p, name, ms) {
  await waitFor(p, (n) => { const s = document.querySelectorAll('.k-sheet'); return s.length > 0 && s[s.length - 1].getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for the sheet "' + name + '" on top; the sheets are ' + json(await sheets(p).catch(() => 'unreadable')));
}
/* on the desk a sheet is the detail pane's top entry */
async function waitPane(p, name, ms) {
  await waitFor(p, (n) => { const d = document.querySelector('.dk-detail .dk-d'); return !!d && d.getAttribute('data-sheet') === n; }, name, ms || 8000,
    async () => 'waited for "' + name + '" in the desk\'s detail pane; it holds ' + json(await p.evaluate(() => { const d = document.querySelector('.dk-detail .dk-d'); return d ? d.getAttribute('data-sheet') : null; })));
}

/* What a person sees on "Edit this fill": the two ticks, the km box (null when it is not offered), litres, Pump, Where. */
function formOf(p, scope) {
  return p.evaluate((s) => {
    const x = document.querySelector(s);
    if (!x) return null;
    const val = (q) => { const e = x.querySelector(q); return e ? e.value : null; };
    const on = (q) => { const e = x.querySelector(q); return e ? e.checked : null; };
    return { full: on('#n4-full'), noKm: on('#n4-nokm'), odo: val('#n4-odo'), litres: val('#n4-lit'), pump: val('#ba-pump'), place: val('#ba-place') };
  }, scope);
}
/* the fields a correction may change, as a record holds them (a field it does not hold is left out) */
function fields(r) {
  const out = {};
  if (r) ['litres', 'odometer', 'full', 'noKm', 'pump', 'place', 'lat', 'lng', 'odoBelowLast', 'updatedAt'].forEach((k) => { if (k in r) out[k] = r[k]; });
  return out;
}
const devRec = (p, store, id) => p.evaluate((a) => DB.get(a[0], a[1]), [store, id]);

/* The fill once the server holds this correction (`done` says when), and the phone's copy once the phone has caught up
   with it. A write the server changes on the way in goes back to the phone that sent it under a later stamp (sync_server.py,
   "A changed payload gets a later timestamp so its author sees it too"), so the phone is read only when its database and
   its screens' cache both hold that stamp: before that, the phone shows what it sent, not what was kept. */
async function settled(p, id, what, done) {
  const srv = await K.srvWait(what, () => { const x = K.srvRec('fuel', id); return x && done(x) ? x : null; }, 30000);
  await waitFor(p, (a) => Promise.resolve(DB.get('fuel', a.id)).then((d) => {
    const c = ((S.cache && S.cache.fuel) || []).filter((x) => x && x.id === a.id)[0];
    return !!d && (d.updatedAt || 0) >= a.at && !!c && (c.updatedAt || 0) >= a.at;
  }), { id, at: srv.updatedAt }, 30000,
  async () => 'the phone never caught up with the server\'s copy of ' + id + ' ' + json(fields(srv)) + '; it holds ' + json(fields(await devRec(p, 'fuel', id))));
  return { srv: K.srvRec('fuel', id), dev: await devRec(p, 'fuel', id) };
}
async function saveFrom(p, scope) {
  await waitFor(p, (s) => { const b = document.querySelector(s + ' [data-act="baSave"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, scope, 4000,
    async () => '"Save the change" is grey: ' + await p.evaluate((s) => { const a = document.querySelector(s + ' .k-sheet-act'); return a ? a.textContent : 'no action bar'; }, scope));
  await p.click(scope + ' [data-act="baSave"]');
}

/* ================================================================= E1: what was taken off stays off */

check('E1, crew manager, phone 360x640: Filled to full ticked, Odometer not working unticked, Pump and Where emptied: all four stay so on the server and the phone', 'cm', PHONE, async (t) => {
  const p = t.p, id = FILL.clear, typed = '119500';
  await p.click('.k-tab[data-args="diesel"]');
  const row = '#screen [data-act="n4Fill"][data-args="fuel:' + id + '"]';
  await p.click(row);
  await waitTop(p, 'fuelFill');
  await p.click('.k-sheet[data-sheet="fuelFill"] [data-control="fuel-edit"]');
  await waitTop(p, 'fuelEdit');
  const sheet = '.k-sheet[data-sheet="fuelEdit"]';
  const before = await formOf(p, sheet);
  must(before && before.full === false && before.noKm === true && before.odo === null && before.pump === 'Test Pump Old' && before.place === '26.91240, 75.78730',
    'the fill does not open as the fixture wrote it: ' + json(before));
  await p.click(sheet + ' #n4-nokm');
  await p.waitForSelector(sheet + ' #n4-odo', { timeout: 4000 });
  await p.type(sheet + ' #n4-odo', typed);
  await p.click(sheet + ' #n4-full');
  await p.clear(sheet + ' #ba-pump');
  await p.clear(sheet + ' #ba-place');
  const typedForm = await formOf(p, sheet);
  must(json(typedForm) === json({ full: true, noKm: false, odo: typed, litres: '120', pump: '', place: '' }), 'the form before Save: ' + json(typedForm));
  await saveFrom(p, sheet);
  await waitTop(p, 'fuelFill');
  const s = await settled(p, id, 'the corrected reading of ' + id, (x) => x.odometer === Number(typed));
  for (const [where, r] of [['the server', s.srv], ['the phone', s.dev]]) {
    must(r.full === true && r.noKm !== true && !r.pump && !r.place && r.lat == null && r.lng == null && r.odometer === Number(typed),
      'what was taken off came back on ' + where + ': ' + json(fields(r)));
  }
  /* opened again from the same fill sheet: the form is drawn from the phone's copy */
  await p.click('.k-sheet[data-sheet="fuelFill"] [data-control="fuel-edit"]');
  await waitTop(p, 'fuelEdit');
  const again = await formOf(p, sheet);
  must(json(again) === json({ full: true, noKm: false, odo: typed, litres: '120', pump: '', place: '' }), '"Edit this fill" opened again: ' + json(again));
  /* and the fill sheet, opened again from the list, says neither "Part fill" nor the old pump */
  await p.evaluate(() => { history.back(); return true; });
  await waitTop(p, 'fuelFill');
  await p.evaluate(() => { history.back(); return true; });
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 5000, async () => 'the sheets did not close: ' + json(await sheets(p)));
  await p.click(row);
  await waitTop(p, 'fuelFill');
  const titles = await p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet[data-sheet="fuelFill"] .k-row-title')).map((e) => e.textContent));
  const said = await p.evaluate(() => [W.t('n4FlPartFill'), W.t('n4FlFillPump')]);
  must(said.every((w) => titles.indexOf(w) < 0), 'the fill sheet still says ' + json(said.filter((w) => titles.indexOf(w) >= 0)) + ': ' + json(titles));
  noErrors(t);
});

/* ================================================================= E2: a reading typed in is not lost to the next correction */

check('E2, supervisor, desk 1366x768: a reading typed where there was none survives the next correction of the same fill', 'u-sup', DESK, async (t) => {
  const p = t.p, id = FILL.km0, typed = '119500';
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the supervisor at 1366x768 is not on the desk');
  await p.click('.dk-side [data-act="dkGo"][data-args="fuel"]');
  await p.click('.dk-list [data-act="n4Fill"][data-args="fuel:' + id + '"]');
  await waitPane(p, 'fuelFill');
  await p.click('.dk-detail [data-control="fuel-edit"]');
  await waitPane(p, 'fuelEdit');
  const pane = '.dk-detail .dk-d[data-sheet="fuelEdit"]';
  const before = await formOf(p, pane);
  must(before && before.noKm === true && before.odo === null, 'the fill does not open as the fixture wrote it: ' + json(before));
  await p.click(pane + ' #n4-nokm');
  await p.waitForSelector(pane + ' #n4-odo', { timeout: 4000 });
  await p.type(pane + ' #n4-odo', typed);
  await saveFrom(p, pane);
  await waitPane(p, 'fuelFill');
  await settled(p, id, 'the reading typed into ' + id, (x) => x.odometer === Number(typed));
  /* the next correction: the litres only */
  await p.click('.dk-detail [data-control="fuel-edit"]');
  await waitPane(p, 'fuelEdit');
  const second = await formOf(p, pane);
  await p.clear(pane + ' #n4-lit');
  await p.type(pane + ' #n4-lit', '155');
  await saveFrom(p, pane);
  await waitPane(p, 'fuelFill');
  const s = await settled(p, id, 'the corrected litres of ' + id, (x) => x.litres === 155);
  for (const [where, r] of [['the server', s.srv], ['the office PC', s.dev]]) {
    must(r.odometer === Number(typed) && r.noKm !== true, 'correcting the litres lost the reading on ' + where + ': ' + json(fields(r)) +
      '; the form for that correction showed ' + json(second));
  }
  noErrors(t);
});

/* ================================================================= E3: a reading corrected to fit loses its "below the last" mark */

check('E3, owner, phone 360x640: a reading below the last one, corrected to fit, loses its mark on the server and the phone', 'u-owner', PHONE, async (t) => {
  const p = t.p, id = FILL.below, typed = '119000';
  await p.click('.k-tab[data-args="fleet"]');
  await p.click('#screen [data-act="n4Seg"][data-args="fuel"]');
  await p.click('#screen [data-act="n4Fill"][data-args="fuel:' + id + '"]');
  await waitTop(p, 'fuelFill');
  await p.click('.k-sheet[data-sheet="fuelFill"] [data-control="fuel-edit"]');
  await waitTop(p, 'fuelEdit');
  const sheet = '.k-sheet[data-sheet="fuelEdit"]';
  const before = await formOf(p, sheet);
  must(before && before.odo === '117500', 'the fill does not open as the fixture wrote it: ' + json(before));
  await p.clear(sheet + ' #n4-odo');
  await p.type(sheet + ' #n4-odo', typed);
  await saveFrom(p, sheet);
  await waitTop(p, 'fuelFill');
  const s = await settled(p, id, 'the corrected reading of ' + id, (x) => x.odometer === Number(typed));
  for (const [where, r] of [['the server', s.srv], ['the phone', s.dev]]) {
    must(r.odometer === Number(typed) && r.odoBelowLast == null, 'the reading fits now and is still marked below the last on ' + where + ': ' + json(fields(r)));
  }
  noErrors(t);
});

/* ================================================================= E4: a fill that holds a reading opens with it */

check('E4, owner, desk 1366x768: a fill holding a reading under "Odometer not working" opens with its reading, and a correction keeps it', 'u-owner', DESK, async (t) => {
  const p = t.p, id = FILL.held;
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the owner at 1366x768 is not on the desk');
  await p.click('.dk-side [data-act="dkGo"][data-args="fuel"]');
  await p.click('.dk-list [data-act="n4Fill"][data-args="fuel:' + id + '"]');
  await waitPane(p, 'fuelFill');
  await p.click('.dk-detail [data-control="fuel-edit"]');
  await waitPane(p, 'fuelEdit');
  const pane = '.dk-detail .dk-d[data-sheet="fuelEdit"]';
  const shown = await formOf(p, pane);
  await p.clear(pane + ' #n4-lit');
  await p.type(pane + ' #n4-lit', '165');
  await saveFrom(p, pane);
  await waitPane(p, 'fuelFill');
  const s = await settled(p, id, 'the corrected litres of ' + id, (x) => x.litres === 165);
  for (const [where, r] of [['the server', s.srv], ['the office PC', s.dev]]) {
    must(r.odometer === 119000 && r.noKm === false, 'correcting the litres lost the reading on ' + where + ': ' + json(fields(r)) + '; the form showed ' + json(shown));
  }
  must(shown.odo === '119000' && shown.noKm === false, 'the form hid the reading the fill holds: ' + json(shown));
  noErrors(t);
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTFUEL_ONLY || new RegExp(process.env.NEXTFUEL_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'cm' ? K.idOf('cm') : c.who, c.vp);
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
