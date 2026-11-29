/* Garage Saathi v2 -- round 8 (evidence/round8-check/ORDER.md): what the old app could do and the new one could not,
 * in a REAL Chrome against the REAL server, on the records shaped like the garage's own (v2_real_records.js), plus two
 * tyres and an alternator in service (below). Each check is one item's "Proves it", and where the new app writes a
 * record the old app has a screen for, the check signs in to THE OLD APP at /index.html on the same server and reads
 * that screen (the order: "drive the old app ... and read its screen, in the check").
 * Run: node test_v2_round8_browser.js     Exits non-zero on any failure.
 *
 *   1. Item 1, as the supervisor: a card not signed off, on the wrong bus, is moved to the right one ("Change the
 *      bus"); the server holds the new bus and the move; the card says "Bus corrected from ..."; the old app's card
 *      shows the right bus and the same line.
 *   2. Item 2, as the supervisor: "Odometer not working" ticked on a new card marks the bus (with the time); Fuel &
 *      tyres' form for that bus asks no reading and says since when; unticked there on a fill, the mark goes and the
 *      reading is asked again; the old app's fuel form shows the same state each time.
 *   3. Item 3, as the store: one new and one reused of the same part issued to one card: two lines, one marked
 *      "reused", each with its own money; the old app's card shows the same two lines, one marked.
 *   4. Item 6, as the store: two new tyres fitted in one save, each replacing one on the bus: two new pieces in
 *      service, the two old ones removed and pointing at them; the old app's Tyres & components shows the four.
 *   5. Item 9, as the store: a pass made from Pieces is found again (its row, and the Gate passes list), printed --
 *      the print holds the owner's ten things and no button (read under print media, and saved as a PDF) -- and
 *      recorded back from its paper; the old app's list of passes has it back.
 *   6. Item 11, as the owner: a card closed with 4 hours shows "Labour (4 hr)" at the garage's rate and the job's
 *      repair cost, as the old app's card does on the same card.
 *   7. Item 4, as the supervisor: each mechanic's row on the real-shaped records opens exactly his open cards, and
 *      Days is a figure for a mechanic whose cards the old app closed.
 *   8. Item 5, as the supervisor: a second fill offers the first one's pump; "Use my location" with a position given
 *      writes it; refused, the words, and the fill saved without one.
 *   9. Item 8, as the owner, on a throw-away login made for this check: New PIN asked first, made, shown once; the new
 *      PIN signs that login in on another device and the old one does not; the PIN is in no storage of the owner's
 *      device; Rename gives the login its new name on the server. The PIN is read from the sheet as it is shown and
 *      typed as a person would; it is never printed, and no assertion message carries it.
 *  10. Item 7, as the store: an alternator added and kept in the store, and a tyre scrapped; the old app's Tyres &
 *      components shows the one "In store" and the other "Scrapped".
 *
 * EVERY TOUCH IS REAL INPUT (presses and keys, the old app's PIN pad included); the page is only READ from script,
 * except that the print is not handed to a printer: window.print is replaced in the tab by one that records the call
 * (Chrome's print dialog cannot be pressed from a check), and the page is then read under print media, the way a
 * print lays it out. ITS and Claude are faked at the server's edge as round 6b's checks fake them; nothing here asks
 * either.
 *
 * RED ON THE COMMIT ROUND 8 STARTED FROM: git -C <worktree> archive b708b48 | tar -x -C <dir>, then from the worktree
 * V2R8_ROOT=<dir> V2R8_KEEPGOING=1 node test_v2_round8_browser.js (this file, the kit and v2_real_records.js come from
 * the worktree; the server and both apps from <dir>). Knobs: V2R8_PORT (8972 unless said; never 8766, 8794, 8797,
 * 8798 or 8800-8919), V2R8_ROOT, V2R8_ONLY, V2R8_KEEPGOING, V2R8_OUT (where the print's PDF and page text are
 * written), CHROME_BIN, PYTHON. No PIN is printed or kept: the accounts get random PINs when the server starts
 * (v2_browser_kit.js), read only as they are pressed. Every heavy run goes through
 * ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.V2R8_PORT = process.env.V2R8_PORT || '8972';
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const { R, DAY } = RR;

/* ---------- the records: round 6's, the crew manager, two tyres and an alternator ---------- */
const P8 = {
  tyreBus: R.buses.b2, tyreFL: 'cmp-r8-fl', tyreFR: 'cmp-r8-fr', serialFL: 'TEST-TY-0101', serialFR: 'TEST-TY-0102',
  newFL: 'TEST-TY-0201', newFR: 'TEST-TY-0202',
  alt: 'cmp-r8-alt', altSerial: 'TEST-ALT-0301', altBus: R.buses.b1,
  vendor: 'Test Vendor Rewinding', remark: 'Test: rewind and test',
};
const MORE = `
# ======== test_v2_round8_browser.js: the crew manager (the old app's Tyres & components is on its home) ========
make_user("crew", "Test Crew Manager", "crewmanager")
# item 8: a throw-away staff login whose PIN and name the owner changes (so no other check's login is signed out)
make_user("pinme", "Test Pin Person", "mechanic")
# Two tyres in service on ${P8.tyreBus} and an alternator on ${P8.altBus}, in the old app's shape (app.js:5416-5427).
def r8piece(pid, kind, label, serial, bus, pos, life_km, max_refurb, life_months):
    t0 = now - 200 * DAY
    rec("components", pid, {"kind": kind, "label": label, "serial": serial, "partId": None, "partExtId": "", "busId": bus,
        "position": pos, "state": "in-service", "installedAt": t0, "installedOdo": 200000, "lifeKm": life_km,
        "maxRefurb": max_refurb, "lifeMonths": life_months, "refurbCount": 0, "cost": 0, "boughtAt": t0, "warrantyMonths": 0,
        "history": [{"type": "install", "at": t0, "odo": 200000, "busId": bus, "position": pos, "note": "Fitted"}],
        "createdAt": t0}, at=t0)
r8piece("${P8.tyreFL}", "tyre", "Tyre FL", "${P8.serialFL}", "${P8.tyreBus}", "FL", 60000, 2, 0)
r8piece("${P8.tyreFR}", "tyre", "Tyre FR", "${P8.serialFR}", "${P8.tyreBus}", "FR", 60000, 2, 0)
r8piece("${P8.alt}", "alternator", "Alternator", "${P8.altSerial}", "${P8.altBus}", "Engine", 0, 5, 0)
`;
const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2R8', tag: 'r8', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store'],
                fixture: RR.FIXTURE + MORE, after: RR.AFTER });
const { check, device, signIn, go, sleep, assert, fail, inSheet, sees } = K;
const J = JSON.stringify;
const OUT = process.env.V2R8_OUT || path.join(K.DATA, 'out');
fs.mkdirSync(OUT, { recursive: true });

const live = (r) => r && !r._deleted;
const squash = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const rupees = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

/* ---------- the new app: one device per login ---------- */
const D = {};
const LOGINS = { own: ['owner', () => 'u-owner'], sup: ['supervisor', () => 'u-sup'], st: ['store', () => 'u-store'] };
async function dev(key) {
  if (D[key]) { await closeAll(D[key]); return D[key]; }
  const t = await device(key);
  await signIn(t, LOGINS[key][0], LOGINS[key][1]());
  D[key] = t;
  return t;
}
/* A check that failed half way leaves a sheet open, and the next check's first press lands on its scrim: every sheet
 * and confirmation is closed first, the way a person would (Escape, and "close it" when asked). */
async function closeAll(t) {
  for (let i = 0; i < 6; i++) {
    const open = await t.eval('!!document.querySelector("dialog[open]")').catch(() => false);
    if (!open) return;
    if (await t.eval(present('dialog.ov-confirm[open] .ov-yes')).catch(() => false)) await t.press('dialog.ov-confirm[open] .ov-yes', 'close it');
    else await t.esc();
    await sleep(400);
  }
}
const present = (sel) => '!!document.querySelector(' + J(sel) + ')';
const sheetOpen = (sel) => '!!document.querySelector("dialog.ov-sheet[open] ' + sel.replace(/"/g, '\\"') + '")';
async function sheetText(t) { return squash(await t.sheet()); }
async function yes(t, what) {
  await t.waitFor(present('dialog.ov-confirm[open] .ov-yes'), 8000, what);
  await t.press('dialog.ov-confirm[open] .ov-yes', what);
}
// A card through Jobs: its tab, then its row (every press real).
async function openCard(t, id, filter) {
  await go(t, 'jobs');
  await t.pressFor('[data-filter="' + (filter || 'open') + '"]', present('.jb-list [data-card="' + id + '"]'), 'the ' + (filter || 'open') + ' tab with ' + id);
  await t.press('.jb-list [data-card="' + id + '"]', 'the card ' + id);
  await t.waitFor('window.Router && Router.current() && Router.current().id === "jobcard" && !!document.querySelector(".jc")', 10000, 'the card ' + id + ' open');
  await sleep(500);
}
// A bus chosen in a type-to-search picker: its box pressed, letters typed, its row pressed.
async function pick(t, scope, name, letters, id) {
  const box = scope + ' [data-picker="' + name + '"] [data-pk-q]';
  await t.pressEl('document.querySelector(' + J(box) + ')', 'the ' + name + ' box');
  await t.type(letters, 40);
  const row = scope + ' [data-picker="' + name + '"] .pk-row[data-pk-id="' + id + '"]';
  await t.waitFor(present(row), 6000, id + ' found in the ' + name + ' picker');
  await t.press(row, id + ' in the ' + name + ' picker');
  await t.waitFor('(document.querySelector(' + J(scope + ' [data-picker="' + name + '"]') + ') || {}).getAttribute && document.querySelector(' + J(scope + ' [data-picker="' + name + '"]') + ').getAttribute("data-value") === ' + J(id), 4000, id + ' chosen');
}
// A picker whose choice replaces it: its box, letters, its row, then what the sheet draws once the choice is made.
async function pickInto(t, name, letters, id, chosen) {
  const box = 'dialog.ov-sheet[open] [data-picker="' + name + '"] [data-pk-q]';
  await t.waitFor(present(box), 6000, 'the ' + name + ' box');
  await t.pressEl('document.querySelector(' + J(box) + ')', 'the ' + name + ' box');
  await t.type(letters, 40);
  const row = 'dialog.ov-sheet[open] [data-picker="' + name + '"] .pk-row[data-pk-id="' + id + '"]';
  await t.waitFor(present(row), 6000, id + ' found in the ' + name + ' picker');
  await t.press(row, id + ' in the ' + name + ' picker');
  await t.waitFor(chosen, 6000, id + ' chosen in ' + name);
  await sleep(300);
}
// Fuel & tyres' bus radio list: search, then the bus's radio.
async function fuelBus(t, id) {
  await t.pressEl('document.querySelector("dialog.ov-sheet[open] .ft-find input")', 'Find the bus');
  await t.type(R.regs[Object.keys(R.buses).filter((k) => R.buses[k] === id)[0]].slice(-4), 40);
  await t.press('dialog.ov-sheet[open] .ft-bus-r[value="' + id + '"]', 'the bus ' + id);
  await sleep(300);
}

/* ---------- the old app, signed in through its own screens ---------- */
const OLD = {};
async function oldApp(key, role, uid) {
  if (OLD[key]) return OLD[key];
  const t = await device('v1' + key);
  // The kit's sign-in to the old app: it waits for the old app's own reload, then looks and presses again (round 6b).
  await K.oldSignIn(t, role, uid);
  OLD[key] = t;
  return t;
}
// The old app's copy holds what the server holds (it pulls on its own clock), then its screen is read.
async function oldHas(t, expr, what) { await t.waitFor('(function(){ try { return !!(' + expr + '); } catch (e) { return false; } })()', 180000, what); }
async function oldNav(t, nav, ready, what) {
  await t.pressFor('.bottomnav [data-nav="' + nav + '"]', ready, what);
  await sleep(600);
}
// The old app's own fuel form for a bus (its bus page, "Log fuel"): is "Odometer not working on this bus" ticked?
async function oldOdoTick(t, busId) {
  // The old app's Fleet draws a card per bus (busCard, app.js: .vcard[data-bus]).
  await oldNav(t, 'fleet', present('#fleet-list .vcard[data-bus="' + busId + '"]'), 'the old app\'s Fleet with ' + busId);
  await t.press('#fleet-list .vcard[data-bus="' + busId + '"]', 'the bus on the old app');
  await t.waitFor(present('[data-act="addFuel"][data-bus="' + busId + '"]'), 10000, 'the old app\'s bus page with Log fuel');
  await t.press('[data-act="addFuel"][data-bus="' + busId + '"]', 'Log fuel on the old app');
  await t.waitFor(present('.sheetwrap #f-fodobroken'), 8000, 'the old app\'s fuel form');
  const on = await t.eval('document.querySelector(".sheetwrap #f-fodobroken").checked');
  await t.press('.sheetwrap [data-act="closeSheet"]', 'close the old app\'s fuel form');
  await t.waitFor('!document.querySelector(".sheetwrap")', 5000, 'the old app\'s fuel form closed');
  return on;
}
async function oldJob(t, id) {
  await oldNav(t, 'jobs', present('.jobcard[data-job="' + id + '"]'), 'the old app\'s Jobs with ' + id);
  await t.press('.jobcard[data-job="' + id + '"]', 'the card ' + id + ' on the old app');
  await t.waitFor('document.body.innerText.indexOf("Cost & impact") >= 0', 10000, 'the old app\'s card ' + id);
  await sleep(500);
  return squash(await t.eval('document.body.innerText'));
}

/* =====================================================================================================
 * 1. ITEM 1: the bus on a job card
 * ===================================================================================================== */
check('1. item 1, as the supervisor: a card on the wrong bus is moved to the right one, the server holds the bus and the move, and the old app shows it', async () => {
  const id = R.cards.open, from = R.buses.b1, to = R.buses.b4;
  const before = K.srvRec('jobcards', id);
  assert(before && before.busId === from && before.status === 'open', 'the records do not have ' + id + ' open on ' + from + ', so this proves nothing: ' + J(before && { busId: before.busId, status: before.status }));
  const t = await dev('sup');
  await openCard(t, id);
  await t.waitFor(present('.jc-actions [data-act="jobMove"]'), 8000, '"Change the bus" in the card\'s actions for the supervisor, on a card not signed off');
  await t.press('.jc-actions [data-act="jobMove"]', 'Change the bus');
  await t.waitFor(sheetOpen('[data-sheet="move"]'), 8000, 'the move sheet');
  await pick(t, 'dialog.ov-sheet[open]', 'jcMoveTo', R.regs.b4.slice(-4), to);
  await t.press('dialog.ov-sheet[open] [data-act="jobMoveSave"]', 'Save');
  await yes(t, 'the confirmation naming both buses');
  await K.srvWait('the move on the server', () => { const c = K.srvRec('jobcards', id); return c && c.busId === to && (c.busMoves || []).length === 1; }, 30000);
  const c = K.srvRec('jobcards', id), mv = c.busMoves[0];
  assert(mv.from === from && mv.to === to && mv.by === 'u-sup' && typeof mv.at === 'number', 'the move the server holds is not from ' + from + ' to ' + to + ' by u-sup: ' + J(mv));
  await t.waitFor('document.querySelector(".jc") && document.querySelector(".jc").innerText.indexOf(' + J('Bus corrected from ' + R.regs.b1) + ') >= 0', 10000, '"Bus corrected from ' + R.regs.b1 + '" on the card');
  const head = squash(await t.eval('(document.querySelector(".jc") || document.body).innerText'));
  assert(head.indexOf(R.regs.b4) >= 0, 'the card does not name its new bus ' + R.regs.b4 + ': ' + head.slice(0, 200));
  // The old app, as the supervisor, on its own Jobs: the card on the new bus, and the same line.
  const o = await oldApp('sup', 'supervisor', 'u-sup');
  await oldHas(o, '(S.cache.jobs || []).some(function(j){ return j.id === ' + J(id) + ' && j.busId === ' + J(to) + ' && (j.busMoves || []).length === 1; })', 'the move on the old app\'s device');
  const txt = await oldJob(o, id);
  assert(txt.indexOf(R.regs.b4) >= 0, 'the old app\'s card does not show the new bus ' + R.regs.b4 + ': ' + txt.slice(0, 300));
  assert(txt.indexOf('Bus corrected from ' + R.regs.b1) >= 0, 'the old app\'s card does not say "Bus corrected from ' + R.regs.b1 + '": ' + txt.slice(0, 400));
});

/* =====================================================================================================
 * 2. ITEM 2: "Odometer not working"
 * ===================================================================================================== */
const BUS2 = R.buses.b4;
check('2. item 2, as the supervisor: ticked on a new card it marks the bus; the fuel form asks no reading and says since when; unticked on a fill it asks again; the old app shows each state', async () => {
  const b0 = K.srvRec('buses', BUS2);
  assert(b0 && !b0.odoBroken, 'the records already mark ' + BUS2 + ' broken, so this proves nothing');
  const t = await dev('sup');
  await go(t, 'jobs');
  await t.pressFor('[data-act="jobNew"]', sheetOpen('[data-field="problem"]'), 'New job card');
  await pick(t, 'dialog.ov-sheet[open]', 'jbBus', R.regs.b4.slice(-4), BUS2);
  await t.waitFor(sheetOpen('[data-jb-odotick]'), 4000, 'the "Odometer not working" tick on the new card, for the supervisor');
  await t.press('dialog.ov-sheet[open] [data-jb-odotick]', 'Odometer not working on this bus');
  await t.waitFor('(function(){ var r = document.querySelector("dialog.ov-sheet[open] [data-jb-odo]"); return !!r && (r.hidden || r.offsetHeight === 0); })()', 4000, 'the reading not asked once the tick is on');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"problem\\"]")', 'Test fault: odometer cable snapped', 'the fault');
  await t.press('dialog.ov-sheet[open] [data-act="jobNewSave"]', 'Save the card');
  await K.srvWait('the mark on the bus', () => { const b = K.srvRec('buses', BUS2); return b && b.odoBroken === true && typeof b.odoBrokenAt === 'number'; }, 30000);
  // The fuel form for that bus asks no reading and says since when.
  await go(t, 'fuel');
  await t.pressFor('[data-act="ftLog"][data-kind="fuel"]', sheetOpen('.ft-bus-r'), 'Log diesel');
  await fuelBus(t, BUS2);
  await t.waitFor('(function(){ var b = document.querySelector("dialog.ov-sheet[open] [data-odo]"); var n = document.querySelector("dialog.ov-sheet[open] [data-broken-note]"); return !!b && b.hidden && !!n && !n.hidden && /since/i.test(n.textContent); })()', 6000, 'the fuel form asking no reading and saying since when');
  const tick = 'dialog.ov-sheet[open] [data-odo-tick]';
  assert(await t.eval('(document.querySelector(' + J(tick) + ') || {}).checked === true'), 'the fuel form\'s tick does not come up ticked for a marked bus');
  // The old app's fuel form, same state.
  const o = await oldApp('sup', 'supervisor', 'u-sup');
  await oldHas(o, '(S.cache.buses || []).some(function(b){ return b.id === ' + J(BUS2) + ' && b.odoBroken === true; })', 'the mark on the old app\'s device');
  assert(await oldOdoTick(o, BUS2) === true, 'the old app\'s fuel form for the bus does not come up ticked "Odometer not working"');
  // Untick on a fill: the mark goes, the reading is asked again.
  await t.press(tick, 'untick "Odometer not working"');
  await t.waitFor('(function(){ var b = document.querySelector("dialog.ov-sheet[open] [data-odo]"); return !!b && !b.hidden; })()', 4000, 'the reading asked again once unticked');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"litres\\"]")', '40', 'litres');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"cost\\"]")', '3680', 'rupees');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"odometer\\"]")', '90400', 'the reading');
  await t.choose('document.querySelector("dialog.ov-sheet[open] [data-field=\\"full\\"]")', 'Full', 'Full tank');
  await t.press('dialog.ov-sheet[open] [data-act="ftSaveFill"]', 'Save the fill');
  await K.srvWait('the mark gone from the bus', () => { const b = K.srvRec('buses', BUS2); return b && b.odoBroken === false && b.odoBrokenAt == null; }, 30000);
  await oldHas(o, '(S.cache.buses || []).some(function(b){ return b.id === ' + J(BUS2) + ' && !b.odoBroken; })', 'the mark gone on the old app\'s device');
  assert(await oldOdoTick(o, BUS2) === false, 'the old app\'s fuel form for the bus is still ticked "Odometer not working"');
});

/* =====================================================================================================
 * 3. ITEM 3: "Reused / second-hand"
 * ===================================================================================================== */
check('3. item 3, as the store: one new and one reused of the same part to one card: two lines, one marked, each with its own money; the old app\'s card the same', async () => {
  const id = R.cards.prog, part = R.parts.oil, worth = 400;
  const was = (K.srvRec('jobcards', id).partsUsed || []).length;
  const t = await dev('st');
  for (const reused of [false, true]) {
    await go(t, 'store');
    await t.pressFor('[data-act="stIssue"]', sheetOpen('[data-picker="stIssueCard"]'), 'Issue part');
    // A card or a part chosen in Store's issue sheet replaces its picker with what was chosen ("Change card").
    await pickInto(t, 'stIssueCard', 'wiring', id, present('dialog.ov-sheet[open] [data-act="stClearCard"]'));
    await pickInto(t, 'stIssuePart', 'engine oil', part, present('dialog.ov-sheet[open] [data-act="stClearPart"]'));
    await t.waitFor(sheetOpen('[data-field="stIssueQty"]'), 4000, 'the quantity');
    await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"stIssueQty\\"]")', '1', 'quantity 1');
    if (reused) {
      await t.press('dialog.ov-sheet[open] [data-field="stIssueReused"]', 'Reused / second-hand part');
      await t.waitFor('(function(){ var w = document.querySelector("dialog.ov-sheet[open] [data-st-worth]"); return !!w && !w.hidden; })()', 4000, 'What it is worth');
      const box = 'document.querySelector("dialog.ov-sheet[open] [data-field=\\"stIssueWorth\\"]")';
      await t.pressEl(box, 'the worth');
      await t.key('End', 'End', 35);
      for (let i = 0; i < 6; i++) await t.key('Backspace', 'Backspace', 8);
      await t.type(String(worth), 40);
      await t.waitFor('(' + box + ').value === ' + J(String(worth)), 3000, 'the worth typed');
    }
    await t.press('dialog.ov-sheet[open] [data-act="stIssueSave"]', 'Issue');
    if (await t.eval(present('dialog.ov-confirm[open] .ov-yes'))) await yes(t, 'the issue confirmed');
    await K.srvWait('the issue on the server', () => (K.srvRec('jobcards', id).partsUsed || []).length === was + (reused ? 2 : 1), 30000);
  }
  const lines = K.srvRec('jobcards', id).partsUsed.slice(was);
  assert(lines.length === 2 && lines[0].partId === part && lines[1].partId === part, 'the card does not hold two lines of ' + part + ': ' + J(lines));
  assert(!lines[0].reused && lines[1].reused === true, 'the first line is not new and the second reused: ' + J(lines));
  assert(lines[0].cost === 1800 && lines[1].cost === worth, 'each line does not carry its own money (1800 new, ' + worth + ' reused): ' + J(lines));
  const rows = K.srvRows('ledger').filter((l) => live(l) && l.jobId === id && l.partId === part && l.type === 'out');
  assert(rows.some((l) => l.reused === true && l.unitCost === worth) && rows.some((l) => !l.reused && l.unitCost === 1800), 'the ledger does not hold a new and a reused row at their own prices: ' + J(rows));
  // The new app's card: two lines, one marked.
  await openCard(t, id);
  const card = squash(await t.eval('(document.querySelector(".jc") || document.body).innerText'));
  const oilLines = card.split('Test Engine Oil 5L').length - 1;
  assert(oilLines >= 2 && /reused/.test(card), 'the card does not draw two oil lines, one marked reused: ' + card.slice(0, 500));
  // The old app's card, the same two lines, one marked.
  const o = await oldApp('sup', 'supervisor', 'u-sup');
  await oldHas(o, '((S.cache.jobs || []).filter(function(j){ return j.id === ' + J(id) + '; })[0].partsUsed || []).length === ' + (was + 2), 'the two lines on the old app\'s device');
  const txt = await oldJob(o, id);
  assert((txt.match(/Test Engine Oil 5L × 1/g) || []).length >= 2, 'the old app\'s card does not show two "Test Engine Oil 5L × 1" lines: ' + txt.slice(0, 500));
  assert(/Test Engine Oil 5L × 1 reused/.test(txt), 'the old app\'s card does not mark the reused line "reused": ' + txt.slice(0, 500));
});

/* =====================================================================================================
 * 4. ITEM 6: two tyres at once, each with the one coming off
 * ===================================================================================================== */
check('4. item 6, as the store: two new tyres in one save, each replacing one on the bus; the old app\'s Tyres & components shows the four', async () => {
  const t = await dev('st');
  await go(t, 'fuel');
  await t.pressFor('[data-act="ftTab"][data-tab="pieces"]', present('[data-act="ftFitMany"][data-kind="tyre"]'), 'the Pieces tab');
  await t.press('[data-act="ftFitMany"][data-kind="tyre"]', 'Fit tyres to a bus');
  await t.waitFor(sheetOpen('[data-sheet="fitmany"] [data-fit-row]'), 6000, 'the several-at-once sheet, with its rows');
  const rows = await t.eval('document.querySelectorAll("dialog.ov-sheet[open] [data-fit-row]").length');
  assert(rows === 4, 'the tyre sheet does not open with four rows, as the old app\'s: ' + rows);
  await fuelBus(t, P8.tyreBus);
  const rowSel = (n, f) => 'document.querySelectorAll("dialog.ov-sheet[open] [data-fit-row]")[' + n + '].querySelector("[data-row-field=\\"' + f + '\\"]")';
  for (const [n, serial, old] of [[0, P8.newFL, P8.tyreFL], [1, P8.newFR, P8.tyreFR]]) {
    await t.fill(rowSel(n, 'serial'), serial, 'row ' + (n + 1) + ': the new number');
    await t.waitFor('(function(){ var s = ' + rowSel(n, 'old') + '; return !!s && !!s.querySelector(\'option[value="' + old + '"]\'); })()', 4000, 'row ' + (n + 1) + ': ' + old + ' offered as coming off');
    await t.choose(rowSel(n, 'old'), old === P8.tyreFL ? P8.serialFL : P8.serialFR, 'row ' + (n + 1) + ': the tyre coming off');
    await t.waitFor('(' + rowSel(n, 'old') + ').value === ' + J(old), 3000, 'row ' + (n + 1) + ': ' + old + ' chosen');
    await t.waitFor('(' + rowSel(n, 'position') + ').value === ' + J(old === P8.tyreFL ? 'FL' : 'FR'), 3000, 'row ' + (n + 1) + ': its position filled from the tyre coming off');
  }
  await t.press('dialog.ov-sheet[open] [data-act="ftSaveFitMany"]', 'Fit');
  await K.srvWait('the four records on the server', () => {
    const a = K.srvRec('components', P8.tyreFL), b = K.srvRec('components', P8.tyreFR);
    return a && b && a.state === 'removed' && b.state === 'removed' && a.replacedById && b.replacedById;
  }, 30000);
  const offFL = K.srvRec('components', P8.tyreFL), offFR = K.srvRec('components', P8.tyreFR);
  const onFL = K.srvRec('components', offFL.replacedById), onFR = K.srvRec('components', offFR.replacedById);
  assert(onFL && onFR, 'the new tyres the old ones point at are not on the server: ' + J([offFL.replacedById, offFR.replacedById]));
  for (const [on, off, serial, pos] of [[onFL, offFL, P8.newFL, 'FL'], [onFR, offFR, P8.newFR, 'FR']]) {
    assert(on.state === 'in-service' && on.busId === P8.tyreBus && on.position === pos && on.serial === serial, 'the new tyre is not in service at ' + pos + ': ' + J({ state: on.state, busId: on.busId, position: on.position, serial: on.serial }));
    assert(on.replacedId === off.id && on.replacedSerial === off.serial, 'the new tyre does not point at the one it replaced: ' + J({ replacedId: on.replacedId, replacedSerial: on.replacedSerial }));
    assert(off.busId == null, 'the old tyre is still on a bus: ' + J(off.busId));
    const last = (off.history || [])[off.history.length - 1] || {};
    assert(last.type === 'remove' && /Replaced by/.test(last.note || ''), 'the old tyre\'s history does not end "Replaced by ...": ' + J(last));
  }
  // The old app's Tyres & components (the crew manager's home row), the four pieces.
  const o = await oldApp('crew', 'crewmanager', K.idOf('crew'));
  await oldHas(o, '(S.cache.components || []).filter(function(c){ return [' + [P8.serialFL, P8.serialFR, P8.newFL, P8.newFR].map((s) => J(s)).join(',') + '].indexOf(c.serial) >= 0; }).length === 4', 'the four tyres on the old app\'s device');
  await o.pressFor('[data-nav="components"]', 'document.body.innerText.indexOf(' + J(P8.newFL) + ') >= 0', 'the old app\'s Tyres & components');
  await sleep(600);
  const txt = squash(await o.eval('document.body.innerText'));
  for (const s of [P8.serialFL, P8.serialFR, P8.newFL, P8.newFR]) assert(txt.indexOf(s) >= 0, 'the old app\'s Tyres & components does not list ' + s + ': ' + txt.slice(0, 500));
  const st = await o.eval('(function(){ var out = {}; (S.cache.components || []).forEach(function(c){ out[c.serial] = c.state; }); return JSON.stringify(out); })()').then(JSON.parse);
  assert(st[P8.serialFL] === 'removed' && st[P8.serialFR] === 'removed' && st[P8.newFL] === 'in-service' && st[P8.newFR] === 'in-service',
    'the old app\'s device does not hold the two removed and the two in service: ' + J(st));
});

/* =====================================================================================================
 * 5. ITEM 9: the gate pass paper, found again, printed, recorded back
 * ===================================================================================================== */
const TEN = ['Outside job', 'Test Garage', 'Vendor name', 'Date', 'Registration no.', 'Engine no.', 'Chassis no.', 'Unit serial no.', 'Unit name', 'Remark', 'Auth. Sig'];
check('5. item 9, as the store: a pass made from Pieces is found again, printed with the ten things and no button, and recorded back; the old app has it back', async () => {
  const t = await dev('st');
  await go(t, 'fuel');
  await t.pressFor('[data-act="ftTab"][data-tab="pieces"]', present('[data-act="ftSend"][data-id="' + P8.alt + '"]'), 'Pieces, with the alternator\'s Send out');
  await t.press('[data-act="ftSend"][data-id="' + P8.alt + '"]', 'Send out for repair');
  await t.waitFor(sheetOpen('[data-field="vendor"]'), 6000, 'the gate pass sheet');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"vendor\\"]")', P8.vendor, 'the vendor');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"remark\\"]")', P8.remark, 'the remark');
  await t.press('dialog.ov-sheet[open] [data-act="ojSavePass"]', 'Make the gate pass');
  await K.srvWait('the pass on the server', () => K.srvRows('gatepasses').some((p) => live(p) && p.componentId === P8.alt && p.status === 'out'), 30000);
  const pass = K.srvRows('gatepasses').filter((p) => live(p) && p.componentId === P8.alt)[0];
  await t.waitFor(sheetOpen('[data-gp-paper]'), 8000, 'the paper drawn once the pass is made');
  await t.esc(); await sleep(500);
  if (await t.eval(present('dialog.ov-confirm[open]'))) await yes(t, 'close');
  // Found again: from its row in Pieces ...
  await t.waitFor(present('[data-act="ftPass"][data-pass="' + pass.id + '"]'), 15000, '"See the gate pass" on the alternator\'s row');
  await t.press('[data-act="ftPass"][data-pass="' + pass.id + '"]', 'See the gate pass');
  await t.waitFor(sheetOpen('[data-gp-paper]'), 6000, 'the paper, opened again from Pieces');
  await t.esc(); await sleep(500);
  // ... and from the list of every pass.
  await t.pressFor('[data-act="ftTab"][data-tab="passes"]', present('.ft-passrow[data-pass="' + pass.id + '"]'), 'the Gate passes tab, with the pass');
  await t.press('.ft-passrow[data-pass="' + pass.id + '"]', 'the pass in the list');
  await t.waitFor(sheetOpen('[data-gp-paper]'), 6000, 'the paper, opened from the list');
  const paper = squash(await t.eval('document.querySelector("dialog.ov-sheet[open] [data-gp-paper]").innerText'));
  for (const w of TEN) assert(paper.indexOf(w) >= 0, 'the paper does not hold "' + w + '": ' + paper);
  for (const v of [pass.no, P8.vendor, P8.altSerial, R.regs.b1, P8.remark]) assert(paper.indexOf(v) >= 0, 'the paper does not hold ' + J(v) + ': ' + paper);
  // The vendor's name on a line of its own, as wide as the paper: its three words on ONE line (the audit's look of 29
  // Nov: beside the date its field was narrow and they went onto three lines).
  const vend = JSON.parse(await t.eval('(function(){ var p = document.querySelector("dialog.ov-sheet[open] [data-gp-paper]"); var vs = p ? p.querySelectorAll(".gp-val") : [];'
    + ' for (var i = 0; i < vs.length; i++) { if (vs[i].textContent !== ' + J(P8.vendor) + ') continue; var r = document.createRange(); r.selectNodeContents(vs[i]); var tops = {};'
    + ' Array.prototype.forEach.call(r.getClientRects(), function (q) { if (q.width > 0) tops[Math.round(q.top)] = true; });'
    + ' return JSON.stringify({ lines: Object.keys(tops).length, field: Math.round(vs[i].getBoundingClientRect().width), paper: Math.round(p.getBoundingClientRect().width) }); }'
    + ' return "null"; })()'));
  assert(vend, 'no line of the paper holds the vendor\'s name ' + J(P8.vendor));
  assert(vend.lines === 1, 'the vendor\'s name ' + J(P8.vendor) + ' goes onto ' + vend.lines + ' lines on the paper (its field ' + vend.field + ' px wide, the paper ' + vend.paper + ' px)');
  // Printed: the call recorded, the page read under print media and kept as a PDF.
  await t.eval('window.__r8prints = 0; window.print = function () { window.__r8prints++; };');
  await t.press('dialog.ov-sheet[open] [data-act="ojPrint"]', 'Print');
  assert(await t.eval('window.__r8prints') === 1, 'Print did not print');
  assert(await t.eval('document.documentElement.getAttribute("data-print")') === 'gp', 'Print did not mark the page for the paper');
  await t.send('Emulation.setEmulatedMedia', { media: 'print' });
  await sleep(400);
  const printed = squash(await t.eval('document.body.innerText'));
  fs.writeFileSync(path.join(OUT, 'print-text.txt'), printed + '\n');
  for (const w of TEN) assert(printed.indexOf(w) >= 0, 'the print does not hold "' + w + '": ' + printed);
  for (const w of ['Print', 'Record it back', 'At vendor', 'Issued by', 'Close']) assert(printed.indexOf(w) < 0, 'the print holds "' + w + '", which is not the paper: ' + printed);
  assert(printed.split(pass.no).length - 1 === 1, 'the print holds the pass number ' + (printed.split(pass.no).length - 1) + ' times (the sheet\'s title is not the paper): ' + printed);
  const pdf = await t.send('Page.printToPDF', { printBackground: false, preferCSSPageSize: true });
  fs.writeFileSync(path.join(OUT, 'gate-pass.pdf'), Buffer.from(pdf.data, 'base64'));
  await t.send('Emulation.setEmulatedMedia', { media: '' });
  // Recorded back from the paper.
  await t.press('dialog.ov-sheet[open] [data-act="ojReceiveOpen"]', 'Record it back');
  await t.waitFor(sheetOpen('[data-sheet="return"]'), 6000, 'the return sheet');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-sheet=\\"return\\"] [data-field=\\"serial\\"]")', P8.altSerial, 'the serial on the unit');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-sheet=\\"return\\"] [data-field=\\"cost\\"]")', '2500', 'the bill');
  await t.press('dialog.ov-sheet[open] [data-act="ojSaveReturn"]', 'Received back');
  await K.srvWait('the pass back on the server', () => { const p = K.srvRec('gatepasses', pass.id); return p && p.status === 'returned' && p.serialMismatch === false; }, 30000);
  // The old app's list of passes, as the supervisor: it is back.
  const o = await oldApp('sup', 'supervisor', 'u-sup');
  await oldHas(o, '(S.cache.gatepasses || []).some(function(g){ return g.id === ' + J(pass.id) + ' && g.status === "returned"; })', 'the pass back on the old app\'s device');
  await oldNav(o, 'jobs', present('[data-act="openOutsideJobs"]'), 'the old app\'s Jobs, with "Outside job"');
  await o.pressFor('[data-act="openOutsideJobs"]', 'document.body.innerText.indexOf(' + J(pass.no) + ') >= 0', 'the old app\'s list of passes');
  const list = squash(await o.eval('document.body.innerText'));
  const at = list.indexOf(pass.no);
  assert(at >= 0 && /Back/.test(list.slice(at, at + 200)), 'the old app\'s list does not show ' + pass.no + ' back: ' + list.slice(Math.max(0, at - 100), at + 200));
});

/* =====================================================================================================
 * 6. ITEM 11: the card's hours and what the job cost
 * ===================================================================================================== */
check('6. item 11, as the owner: a card closed with 4 hours shows its labour at the garage\'s rate and its repair cost, as the old app\'s card does', async () => {
  const id = R.cards.done;
  const c = K.srvRec('jobcards', id), g = K.srvRec('meta', 'garage');
  assert(c.labourHours === 4 && g && g.labourRate === 300, 'the records do not give ' + id + ' 4 hours at 300 an hour: ' + J({ hours: c.labourHours, rate: g && g.labourRate }));
  const parts = (c.partsUsed || []).reduce((s, l) => s + l.cost, 0), labour = 4 * 300, total = parts + labour + (c.externalCost || 0);
  const t = await dev('own');
  await openCard(t, id, 'done');
  await t.waitFor(present('.jc-cost'), 8000, 'the cost block on the card');
  const block = squash(await t.eval('document.querySelector(".jc-cost").innerText'));
  assert(block.indexOf('Labour (4 hr)') >= 0 && block.indexOf(rupees(labour)) >= 0, 'the card does not say "Labour (4 hr) ' + rupees(labour) + '": ' + block);
  assert(block.indexOf('Repair cost') >= 0 && block.indexOf(rupees(total)) >= 0, 'the card does not give the repair cost ' + rupees(total) + ': ' + block);
  assert(!/Not complete/.test(block), 'the card says "Not complete" with every part counted: ' + block);
  /* The old app's card, the same lines: the same hours, at the rate its own copy of the garage's settings holds
   * (labourRate(), app.js), which is what it multiplies by. Both rates are printed: on a fresh device the old app seeds a
   * garage record of its own (db.js seedIfEmpty, labourRate 250), so it may not be the server's. */
  const o = await oldApp('sup', 'supervisor', 'u-sup');
  const txt = await oldJob(o, id);
  const oldRate = await o.eval('labourRate()');
  const oldGarage = await o.eval('JSON.stringify(S.cache.garage ? { labourRate: S.cache.garage.labourRate, name: S.cache.garage.name, updatedAt: S.cache.garage.updatedAt } : null)');
  console.log('        the garage\'s record on the server: labourRate ' + g.labourRate + '; the old app on its device: labourRate() ' + oldRate + ', S.cache.garage ' + oldGarage);
  const box = txt.slice(txt.indexOf('Cost & impact'), txt.indexOf('Cost & impact') + 300);
  assert(txt.indexOf('Labour (4 hr) ' + rupees(4 * oldRate)) >= 0 && txt.indexOf('Repair cost ' + rupees(parts + 4 * oldRate + (c.externalCost || 0))) >= 0,
    'the old app\'s card does not give the same lines at its own rate ' + oldRate + ': ' + box);
  if (oldRate !== g.labourRate) console.log('        NOTE: the two apps give different money for the same 4 hours, because the old app\'s copy of the garage\'s rate is ' + oldRate + ' and the server\'s is ' + g.labourRate + ': ' + box);
});

/* =====================================================================================================
 * 7. ITEM 4: the mechanics' page opens, and says something
 * ===================================================================================================== */
check('7. item 4, as the supervisor: each mechanic\'s row opens exactly his open cards, and Days is a figure for one whose cards the old app closed', async () => {
  const cards = K.srvRows('jobcards').filter((j) => live(j));
  const crewOf = (j) => { const ids = (j.assignees || []).map((a) => a.userId); if (!ids.length && j.assignedTo) ids.push(j.assignedTo); return ids; };
  const closed = (j) => j.status === 'done' || j.status === 'verified';
  const t = await dev('sup');
  await go(t, 'jobs');
  for (const m of ['u-m1', 'u-m2']) {
    // Out of a mechanic's own list, the way the screen offers: "Show every job" (its tabs come back).
    if (await t.eval(present('[data-act="jobListAll"]'))) await t.pressFor('[data-act="jobListAll"]', present('[data-filter="workload"]'), 'Show every job');
    /* His row opens the cards standing in the yard: not closed, and not away for repair (round 8's branch, the audit's
     * early look at 02c4504). This wanted his cards away too, which his list never draws (the Open list's own rule),
     * so on records where a mechanic has one away it would have failed the screen for being right. */
    const want = cards.filter((j) => !closed(j) && !j.outside && crewOf(j).indexOf(m) >= 0).map((j) => j.id).sort();
    const hasClosed = cards.some((j) => closed(j) && crewOf(j).indexOf(m) >= 0);
    assert(want.length && hasClosed, 'the records do not give ' + m + ' an open card and a closed one, so this proves nothing');
    await t.pressFor('[data-filter="workload"]', present('[data-act="jobsMechanic"][data-who="' + m + '"]'), 'the mechanics\' page with ' + m);
    const row = squash(await t.eval('(document.querySelector(\'[data-act="jobsMechanic"][data-who="' + m + '"]\') || {}).innerText'));
    assert(/\d+(\.\d)? days?/.test(row) || /\b\d+\.\d\b/.test(row), m + '\'s row gives Days no figure: ' + row);
    // ...and the figure his row shows is the count of the list it opens (the audit's early look: "Vijay 11" opened 9).
    const shown = squash(await t.eval('(function(){ var r = document.querySelector(\'[data-act="jobsMechanic"][data-who="' + m + '"]\');'
      + ' var f = r && (r.querySelector(".act") || r.querySelector("td.fig")); return f ? f.innerText : ""; })()'));
    assert(shown === String(want.length), m + '\'s row says ' + shown + ', and the list it opens holds ' + want.length);
    await t.press('[data-act="jobsMechanic"][data-who="' + m + '"]', m + '\'s row');
    await t.waitFor(present('[data-jb-listname="mech"]'), 8000, m + '\'s own list');
    await sleep(600);
    const got = await t.eval('Array.prototype.map.call(document.querySelectorAll(".jb-list [data-card]"), function(e){ return e.getAttribute("data-card"); }).sort()');
    assert(J(got) === J(want), m + '\'s row opens ' + J(got) + ', not his open cards ' + J(want));
    assert(/Open cards of /.test(await t.text()), 'the list is not named for him');
  }
});

/* =====================================================================================================
 * 8. ITEM 5: the fuel form's pump and place
 * ===================================================================================================== */
const PUMP = 'Test Pump Ajmer Road';
async function fillOnce(t, bus, km, pump, here) {
  await go(t, 'fuel');
  await t.pressFor('[data-act="ftLog"][data-kind="fuel"]', sheetOpen('.ft-bus-r'), 'Log diesel');
  await fuelBus(t, bus);
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"litres\\"]")', '50', 'litres');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"cost\\"]")', '4600', 'rupees');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"odometer\\"]")', String(km), 'the reading');
  await t.choose('document.querySelector("dialog.ov-sheet[open] [data-field=\\"full\\"]")', 'Full', 'Full tank');
  const offered = await t.eval('Array.prototype.map.call(document.querySelectorAll("dialog.ov-sheet[open] #ft-pumps option"), function(o){ return o.value; })');
  if (pump) await t.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"pump\\"]")', pump, 'the pump');
  let notes = (await t.notes()).length;
  if (here) {
    await t.press('dialog.ov-sheet[open] [data-act="ftHere"]', 'Use my location');
    await sleep(1500);
  }
  const place = await t.eval('(document.querySelector("dialog.ov-sheet[open] [data-field=\\"place\\"]") || {}).value || ""');
  const said = (await t.notes()).slice(notes);
  const before = K.srvRows('fuel').length;
  await t.press('dialog.ov-sheet[open] [data-act="ftSaveFill"]', 'Save the fill');
  await K.srvWait('the fill on the server', () => K.srvRows('fuel').length === before + 1, 30000);
  const rec = K.srvRows('fuel').filter((f) => f.busId === bus && f.odometer === km)[0];
  return { offered, place, said, rec };
}
check('8. item 5, as the supervisor: a second fill offers the first one\'s pump; "here" writes the position; refused, the words and a saved fill', async () => {
  const t = await dev('sup');
  const bus = R.buses.b3;
  const one = await fillOnce(t, bus, 400900, PUMP, false);
  assert(one.rec && one.rec.pump === PUMP, 'the first fill did not keep its pump: ' + J(one.rec && one.rec.pump));
  // The phone's position, as the browser gives it.
  await t.grant(['geolocation']);
  await t.send('Emulation.setGeolocationOverride', { latitude: 26.9124, longitude: 75.7873, accuracy: 10 });
  const two = await fillOnce(t, bus, 401100, PUMP, true);
  assert(two.offered.indexOf(PUMP) >= 0, 'the second fill does not offer the first one\'s pump: ' + J(two.offered));
  assert(two.place === '26.91240, 75.78730', 'Use my location did not write the position into Where: ' + J(two.place));
  assert(two.rec && two.rec.lat === 26.9124 && two.rec.lng === 75.7873, 'the fill does not carry the position: ' + J(two.rec && { lat: two.rec.lat, lng: two.rec.lng }));
  // Refused: no position to give.
  await t.send('Emulation.setGeolocationOverride', {});
  const three = await fillOnce(t, bus, 401300, '', true);
  assert(three.said.some((x) => /Could not get the location — check GPS permission/.test(x)), 'refused, the words were not said: ' + J(three.said));
  assert(three.rec && !('lat' in three.rec) && !('lng' in three.rec), 'a refused position was written: ' + J(three.rec));
  await t.send('Emulation.clearGeolocationOverride', {});
});

/* =====================================================================================================
 * 9. ITEM 8: a new PIN for somebody else, and a new name
 * ===================================================================================================== */
async function pinPad(t, role, uid, pin) {
  await t.goto('/');
  await t.waitFor(present('[data-act="role"][data-role="' + role + '"]'), 60000, 'the ' + role + ' row on the sign-in screen');
  await t.press('[data-act="role"][data-role="' + role + '"]', 'the ' + role + ' row');
  await t.waitFor(present('[data-act="who"][data-who="' + uid + '"]'), 10000, 'the login on the name list');
  await t.press('[data-act="who"][data-who="' + uid + '"]', 'the login on the name list');
  await t.waitFor(present('[data-k="1"]'), 8000, 'the PIN pad');
  await t.send('Page.bringToFront');
  await t.type(pin, 80);
}
/* Everything this device keeps (localStorage, sessionStorage, every IndexedDB store) as one text, held in the page.
 * A four-digit PIN searched for as a substring of thousands of stored records turns up inside some timestamp or id by
 * chance (the first version of this check failed that way), so the PIN is counted only in the shapes a stored PIN
 * would take -- a JSON string ("4821"), a stored value (=4821 at a line's end), a sheet's text (>4821<) -- and only
 * the growth from a snapshot taken before the PIN existed counts. */
const STORED = '(async function () { var parts = [];'
  + ' for (var i = 0; i < localStorage.length; i++) parts.push(localStorage.key(i) + "=" + localStorage.getItem(localStorage.key(i)));'
  + ' for (var j = 0; j < sessionStorage.length; j++) parts.push(sessionStorage.key(j) + "=" + sessionStorage.getItem(sessionStorage.key(j)));'
  + ' var dbs = indexedDB.databases ? await indexedDB.databases() : [];'
  + ' for (var d = 0; d < dbs.length; d++) { var db = await new Promise(function (ok, no) { var r = indexedDB.open(dbs[d].name); r.onsuccess = function () { ok(r.result); }; r.onerror = no; });'
  + '   var names = Array.prototype.slice.call(db.objectStoreNames);'
  + '   for (var n = 0; n < names.length; n++) { var rows = await new Promise(function (ok) { var q = db.transaction(names[n]).objectStore(names[n]).getAll(); q.onsuccess = function () { ok(q.result); }; q.onerror = function () { ok([]); }; }); parts.push(JSON.stringify(rows)); }'
  + '   db.close(); }'
  + ' return parts.join("\\n") + "\\n"; })()';
check('9. item 8, as the owner on a throw-away login: New PIN shown once signs it in and the old one does not, kept nowhere; Rename on the server', async () => {
  const uid = K.idOf('pinme');
  const t = await dev('own');
  await t.eval('(async function () { window.__r8stored = await ' + STORED + '; return true; })()');
  await go(t, 'people');
  await t.pressFor('[data-tab="staff"]', present('[data-act="peNewPin"][data-who="' + uid + '"]'), 'Staff logins, with New PIN on the throw-away login');
  await t.press('[data-act="peNewPin"][data-who="' + uid + '"]', 'New PIN');
  await t.waitFor(present('dialog.ov-confirm[open]'), 6000, 'asked first');
  const ask = squash(await t.eval('document.querySelector("dialog.ov-confirm[open]").innerText'));
  assert(/Give Test Pin Person \(Mechanic\) a new PIN\? Their current PIN stops working at once/.test(ask), 'the question does not name the person and the post: ' + ask);
  await yes(t, 'New PIN');
  await t.waitFor(sheetOpen('.pe-pin'), 15000, 'the new PIN\'s sheet');
  const pin = await t.eval('(document.querySelector("dialog.ov-sheet[open] .pe-pin") || {}).textContent || ""');
  assert(/^\d{4}$/.test(pin), 'the sheet does not show a four-digit PIN');
  const grew = await t.eval('(async function (p) { var after = await ' + STORED + ';'
    + ' var count = function (s) { return [JSON.stringify(p), "=" + p + "\\n", ">" + p + "<"].reduce(function (n, k) { return n + String(s).split(k).length - 1; }, 0); };'
    + ' return count(after) > count(window.__r8stored || ""); })(' + J(pin) + ')');
  assert(grew === false, 'the new PIN was written to the owner\'s device storage');
  await t.press('dialog.ov-sheet[open] [data-act="pePinDone"]', 'Done');
  await t.waitFor('!document.querySelector("dialog.ov-sheet[open] .pe-pin")', 6000, 'the PIN gone once Done');
  // Another device: the new PIN signs the login in.
  const n = await device('pinnew');
  await pinPad(n, 'mechanic', uid, pin);
  await n.waitFor(K.SIGNED_IN(uid), 20000, 'the login signed in with its new PIN');
  // And another: the old PIN does not.
  const o = await device('pinold');
  await pinPad(o, 'mechanic', uid, K.pinOf(uid));
  await sleep(5000);
  assert(!(await o.eval(K.SIGNED_IN(uid))), 'the old PIN still signs the login in');
  // Rename: the server holds the new name.
  await t.pressFor('[data-act="peRename"][data-who="' + uid + '"]', sheetOpen('#pe-rename-name'), 'Rename');
  await t.pressEl('document.querySelector("dialog.ov-sheet[open] #pe-rename-name")', 'the name');
  await t.key('End', 'End', 35);
  for (let i = 0; i < 30; i++) await t.key('Backspace', 'Backspace', 8);
  await t.type('Test Pin Person Renamed', 30);
  await t.press('dialog.ov-sheet[open] [data-act="peRenameSave"]', 'Save the name');
  await K.srvWait('the new name on the server', () => { const r = K.sql('SELECT name FROM users WHERE id=?', [uid])[0]; return r && r[0] === 'Test Pin Person Renamed'; }, 30000);
  // The old app's own sign-in list, on a device that has never synced (it falls back to the server's roster).
  const v1 = await device('v1pin');
  await K.oldSignIn(v1, 'mechanic', uid, { upTo: 'name' });    // as far as the name list, looking and pressing again
  const shown = squash(await v1.eval('document.querySelector(\'[data-login="' + uid + '"]\').innerText'));
  assert(/Test Pin Person Renamed/.test(shown), 'the old app\'s sign-in list does not show the new name: ' + shown);
});

/* =====================================================================================================
 * 10. ITEM 7: a piece of another kind kept in the store, and scrap
 * ===================================================================================================== */
check('10. item 7, as the store: an alternator added to the store and a tyre scrapped; the old app\'s Tyres & components shows both', async () => {
  const t = await dev('st');
  await go(t, 'fuel');
  await t.pressFor('[data-act="ftTab"][data-tab="pieces"]', present('[data-act="ftAddPiece"]'), 'Pieces, with Add a piece');
  await t.press('[data-act="ftAddPiece"]', 'Add a piece');
  await t.waitFor(sheetOpen('[data-sheet="addpiece"]'), 6000, 'the Add a piece sheet');
  await t.choose('document.querySelector("dialog.ov-sheet[open] [data-field=\\"kind\\"]")', 'Alt', 'Alternator');
  await t.fill('document.querySelector("dialog.ov-sheet[open] [data-sheet=\\"addpiece\\"] [data-field=\\"serial\\"]")', 'TEST-ALT-0901', 'the number on it');
  await t.press('dialog.ov-sheet[open] [data-act="ftSaveAdd"]', 'Add a piece');
  await K.srvWait('the alternator on the server', () => K.srvRows('components').some((c) => live(c) && c.serial === 'TEST-ALT-0901'), 30000);
  const alt = K.srvRows('components').filter((c) => live(c) && c.serial === 'TEST-ALT-0901')[0];
  assert(alt.kind === 'alternator' && alt.state === 'removed' && alt.busId == null && alt.maxRefurb === 5 && (alt.history || [])[0].note === 'Added to store', 'the alternator kept in the store: ' + J({ kind: alt.kind, state: alt.state, busId: alt.busId, maxRefurb: alt.maxRefurb, history: alt.history }));
  // Scrap: one of the tyres check 4 took off, now in the store.
  const tyre = K.srvRec('components', P8.tyreFL);
  assert(tyre && tyre.state === 'removed', 'the tyre to scrap is not in the store (check 4 did not run first?): ' + J(tyre && tyre.state));
  await t.pressFor('[data-act="ftScrap"][data-id="' + P8.tyreFL + '"]', present('dialog.ov-confirm[open]'), 'Scrap');
  await yes(t, 'scrap it');
  await K.srvWait('the tyre scrapped on the server', () => { const c = K.srvRec('components', P8.tyreFL); return c && c.state === 'scrapped'; }, 30000);
  const o = await oldApp('crew', 'crewmanager', K.idOf('crew'));
  await oldHas(o, '(S.cache.components || []).some(function(c){ return c.serial === "TEST-ALT-0901"; }) && (S.cache.components || []).some(function(c){ return c.id === ' + J(P8.tyreFL) + ' && c.state === "scrapped"; })', 'both on the old app\'s device');
  await oldNav(o, 'home', present('[data-nav="components"]'), 'the old app\'s home');
  await o.pressFor('[data-nav="components"]', 'document.body.innerText.indexOf("TEST-ALT-0901") >= 0', 'the old app\'s Tyres & components');
  await sleep(600);
  const rows = await o.eval('(function(){ var out = {}; Array.prototype.forEach.call(document.querySelectorAll(".li"), function(li){ var t = li.innerText; if (/TEST-ALT-0901/.test(t)) out.alt = t; if (/' + P8.serialFL + '/.test(t)) out.tyre = t; }); return JSON.stringify(out); })()').then(JSON.parse);
  assert(rows.alt && /In store/.test(rows.alt), 'the old app\'s list does not show the alternator "In store": ' + J(rows.alt));
  assert(rows.tyre && /Scrapped/.test(rows.tyre), 'the old app\'s list does not show the tyre "Scrapped": ' + J(rows.tyre));
});

K.run();
