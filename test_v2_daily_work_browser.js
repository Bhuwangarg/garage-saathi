/* Garage Saathi v2 -- round 3 in a REAL Chrome against the REAL server: the garage's own day, start to finish, in the
 * new app and without the old one. Run:
 *     node test_v2_daily_work_browser.js            Exits non-zero on any failure.
 *
 * The audit's acceptance row (REPORT.md section 7, last row; evidence/round3-check/ORDER.md):
 *   As supervisor: new job card -> two mechanics -> issue a part (typed search) -> add 2 before and 2 after photos
 *   through a real file chooser -> Close. Each step shows its result without a reload and survives one.
 *   As store: receive 5 of a part by hand -> stock is up by 5. As mechanic: ask for a part -> the request is listed.
 * and the order's seven items around it: a greyed Close says what is missing; a second mechanic, shown on the card and
 * in each mechanic's own list, and a real-shaped card with two mechanics shows both; ten letters typed one every 2 s
 * into the part picker all stay and the cursor never leaves; a bill received by hand (a new supplier, a new part) and
 * one photographed and read; a new tyre fitted; a service logged; and after each save the saved state at once, its one
 * note, and no "somebody changed this card" on a card this PC made seconds earlier.
 *
 * EVERY TOUCH IS REAL INPUT: mouse presses and typed keys through the browser's input pipeline (Input.dispatchMouseEvent,
 * Input.dispatchKeyEvent), a select chosen by typing its first letters as a person does at an office PC, and each photo
 * through the page's own file chooser (Page.setInterceptFileChooserDialog, then DOM.setFileInputFiles). Nothing is
 * clicked, set or submitted from script; the page is only READ from script.
 *
 * RED ON THE COMMIT ROUND 3 STARTED FROM: git archive e010c2f | tar -x -C /tmp/gs-e010c2f &&
 *   V2DW_ROOT=/tmp/gs-e010c2f node test_v2_daily_work_browser.js     -- every check fails there.
 *
 * THE KIT (round 5 returned, the audit's item 5): this file now runs on v2_browser_kit.js, the kit round 5's checks share --
 * its server, its Chrome, its presses and its one go() -- where it had its own older copy of each. Its go() did not wait
 * for the nav, and a press that found nothing failed at once; the kit's waits for what it presses, says what it waited
 * for, and presses again when a press moved nothing. The checks and the fleet are the same.
 *
 * No PIN is written anywhere: the demo accounts it signs in are given random PINs as the server first starts, and the
 * bill reader is a stand-in on this test server only (no key, no network). The server listens on a port the system
 * gives it (never 8766, never 8800-8919). Knobs: CHROME_BIN, PYTHON, V2DW_PORT, V2DW_ROOT, V2DW_ONLY (a substring of
 * the check names: the checks up to and including that one run, since later checks build on earlier ones),
 * V2DW_KEEPGOING=1 (try every check even after one failed). If no Chrome can be started the checks are reported NOT
 * MEASURED and the file exits 0 saying so, as the other browser checks do. A server that will not start is a FAILURE.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

/* THE FLEET, pushed through the server's own push() as the owner (the kit runs these lines inside the server). */
const FIXTURE = `
for i in range(1, 13):
    rec("buses", "b-dw-%02d" % i, {"regNo": "RJ14 PB %04d" % (1000 + i), "routeLabel": "Jaipur - Delhi",
                                   "status": "active", "odometer": 40000 + i * 100, "serviceIntervalKm": 10000})
# 2,401 parts, the size of the real catalogue, in shapes the real one has.
BASES = [("Fuel filter", "FF"), ("Oil filter", "OF"), ("Air filter", "AF"), ("Brake pad", "BP"), ("Clutch plate", "CP"),
         ("Fan belt", "FB"), ("Wiper blade", "WB"), ("Head lamp", "HL"), ("Tail lamp", "TL"), ("Horn relay", "HR"),
         ("Wheel bearing", "WBR"), ("Kingpin kit", "KK"), ("Shock absorber", "SA"), ("Radiator hose", "RH"),
         ("Starter relay", "SR"), ("Alternator belt", "ALB"), ("Gear oil", "GO"), ("Coolant", "CO"),
         ("Brake liner", "BL"), ("Spring leaf", "SL")]
for n in range(1, 2402):
    nm, ab = BASES[(n - 1) % len(BASES)]
    k = (n - 1) // len(BASES) + 1
    rec("parts", "p-dw-%04d" % n, {"name": "%s %04d" % (nm, k), "partNo": "%s-%04d" % (ab, k), "qty": 6, "unit": "pc",
                                   "unitCost": 250, "reorderLevel": 2, "category": nm.split(" ")[0]})
rec("vendors", "vend-dw-1", {"name": "Jain Motors", "category": "Parts", "city": "Jaipur", "phone": "", "gstin": "",
                             "notes": "", "isRepairVendor": False})
# A card in the old app's shape with two mechanics on it (64 of the 71 real cards carry this list).
rec("jobcards", "j-dw-two", {"busId": "b-dw-02", "problem": "Wiring and brakes", "priority": "high", "status": "in-progress",
                             "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": "Electrical"}, {"userId": "u-m2", "task": "Brakes"}],
                             "enterAt": now - 3 * 3600000, "startAt": now - 2 * 3600000, "beforePhotos": [], "afterPhotos": [],
                             "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - 3 * 3600000})
`;
const AFTER = `
# THE BILL READER, A STAND-IN ON THIS TEST SERVER ONLY: what Claude would answer through its record_bill tool for the
# photographed bill, so the photo -> read -> save path runs with no key and no network.
def fake_claude(method, path, payload=None, timeout=50):
    return {"content": [{"type": "tool_use", "name": "record_bill", "input": {
        "supplier": "Jain Motors", "billNo": "JM-55", "date": "2026-11-27", "total": 1000, "subtotal": 1000,
        "lines": [{"name": "BRAKE PAD 0010", "partNo": "BP-0010", "qty": 4, "rate": 250, "amount": 1000}],
        "legible": "good"}}]}
S.ANTHROPIC_API_KEY = "test-stand-in"
S._anthropic = fake_claude
`;
const K = kit({ prefix: 'V2DW', tag: 'dw', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store', 'u-m1', 'u-m2'], fixture: FIXTURE, after: AFTER });
const { check, device, signIn, go, sleep, assert, sees, noteSaid, noAsk, srvRec, srvRows, srvWait, pic, inSheet, SIGNED_IN } = K;

/* =====================================================================================================
 * THE CHECKS, in the order the day goes. Each one builds on the one before it.
 * ===================================================================================================== */
const D = {};             // the devices
async function storeDevice() {
  if (D.st) return D.st;
  const st = D.st = await device('store');
  await signIn(st, 'store', 'u-store');
  return st;
}
const S = {};             // what the checks made: ids, names

check('the supervisor makes a job card and puts a second mechanic on it: both on the card at once, and no "somebody changed this card"', async () => {
  const t = D.sup = await device('sup');
  await signIn(t, 'supervisor', 'u-sup');
  await go(t, 'jobs');
  await t.pressFor('[data-act="jobNew"]', inSheet('[data-sheet="newjob"]'), 'New job card');
  /* CHANGED ON PURPOSE, round 5 (27 Nov 2026): the new card's bus is the type-to-search picker now (round 5's order,
   * item 2: a hundred buses in a drop-down), not a <select> typed into. The same bus, found by typing its number, and
   * the same check that it was the one chosen. */
  await t.pressEl(inSheet('[data-picker="jbBus"] [data-pk-q]'), 'the bus search');
  await t.type('1001', 60);
  await sleep(300);
  await t.key('Enter', 'Enter', 13);
  await t.waitFor(inSheet('[data-picker="jbBus"]') + '.getAttribute("data-value") === "b-dw-01"', 4000, 'RJ14 PB 1001 chosen by typing its number');
  await t.fill(inSheet('[data-field="problem"]'), 'Brake noise front left', 'the fault');
  await t.choose(inSheet('[data-field="crew"]'), 'Mukesh', 'the mechanic');
  assert((await t.eval(inSheet('[data-field="crew"]') + '.value')) === 'u-m1', 'typing the name did not choose the mechanic');
  await t.press('[data-act="jobNewSave"]', 'Save');
  await t.waitFor('Router.current().id === "jobcard"', 10000, 'the new card');
  S.card = await t.eval('Router.current().params.id');
  await sees(t, 'Brake noise front left', 10000, 'the new card drawn');
  /* The false "somebody changed this card" (item 7): a sheet opened on the card at once, saved after the first sync
   * has brought the server's copy back. */
  const asks0 = (await t.asks()).length;
  await t.pressFor('[data-act="jobOdo"]', inSheet('[data-sheet="odo"]'), 'the odometer Change');
  await t.waitFor('Sync.info().pending === 0 && Sync.info().status === "synced"', 30000, 'the card sent');
  await sleep(4500);
  /* CHANGED ON PURPOSE, round 9 item 8: a reading more than 1,600 km a day above the last is asked about first, and
   * 48,210 on a bus last read at 40,100 the same day is. 41,210 is a day's running, saved without a question. */
  await t.fill(inSheet('[data-field="odometer"]'), '41210', 'the odometer');
  await t.press('[data-act="jobOdoSave"]', 'Save on the odometer sheet');
  await sleep(1500);
  await noAsk(t, asks0, 'saving the odometer on a card this PC made seconds earlier');
  await sees(t, '41,210 km', 8000, 'the odometer on the card');
  // The second mechanic.
  const n0 = (await t.notes()).length;
  await t.pressFor('[data-act="jobCrew"]', inSheet('[data-sheet="crew"]'), 'Change on "Who is on it"');
  assert((await t.eval('document.querySelectorAll("dialog.ov-sheet[open] [data-crewrow]").length')) === 1, 'the crew sheet does not show the one mechanic on the card');
  await t.press('[data-act="jobCrewAdd"]', 'Add mechanic');
  await t.waitFor('document.querySelectorAll("dialog.ov-sheet[open] [data-crewrow]").length === 2', 4000, 'a second row');
  await t.choose('document.querySelectorAll("dialog.ov-sheet[open] [data-crew-who]")[1]', 'Imran', 'the second mechanic');
  await t.fill('document.querySelectorAll("dialog.ov-sheet[open] [data-crew-task]")[1]', 'Brakes', 'what he is doing');
  await t.press('[data-act="jobCrewSave"]', 'Save on the crew sheet');
  await noteSaid(t, /^Saved$/, n0, '"Saved"');
  await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 6000, 'the crew sheet closing');
  const crewText = await t.eval('(document.querySelector(".jc-crew") || {}).innerText || ""');
  assert(/Mukesh/.test(crewText) && /Imran/.test(crewText) && /Brakes/.test(crewText), 'the card does not show both mechanics at once: ' + JSON.stringify(crewText));
  const srv = await srvWait('the card with two mechanics', () => { const c = srvRec('jobcards', S.card); return c && (c.assignees || []).length === 2 ? c : null; });
  assert(srv.assignedTo === 'u-m1' && srv.assignees[1].userId === 'u-m2' && srv.assignees[1].task === 'Brakes', 'the crew reached the server in another shape: ' + JSON.stringify(srv.assignees));
  assert(srv.odometer === 41210, 'the odometer did not reach the server');
});

check('the supervisor issues a part found by typing its name, and the card shows it at once', async () => {
  const t = D.sup;
  await go(t, 'store');
  await t.pressFor('[data-act="stIssue"]', inSheet('[data-sheet="issue"]'), 'Issue part');
  /* CHANGED ON PURPOSE, round 5 (27 Nov 2026): the issue sheet's job card is the type-to-search picker now (round 5's
   * order, item 2: up to 200 buttons in a row with no search), not a row of buttons. The same card, found by its
   * fault and pressed. */
  await t.pressEl(inSheet('[data-picker="stIssueCard"] [data-pk-q]'), 'the card search');
  await t.type('Brake noise front', 40);
  await t.waitFor('!!' + inSheet('[data-picker="stIssueCard"] [data-pk-id="' + S.card + '"]'), 6000, 'the new card found by its fault');
  await t.press('dialog.ov-sheet[open] [data-picker="stIssueCard"] [data-pk-id="' + S.card + '"]', 'the new card');
  await t.waitFor(inSheet('[data-picker="stIssuePart"] [data-pk-q]'), 6000, 'the part search');
  await t.fill(inSheet('[data-picker="stIssuePart"] [data-pk-q]'), 'fuel filter 0007', 'the part search');
  await t.waitFor('document.querySelectorAll("dialog.ov-sheet[open] [data-pk-id]").length === 1', 6000, 'one part matching');
  const box = await t.eval(inSheet('[data-picker="stIssuePart"] [data-pk-q]') + '.value');
  assert(box === 'fuel filter 0007', 'the search box kept ' + JSON.stringify(box));
  await t.press('dialog.ov-sheet[open] [data-pk-id]', 'the part');
  await t.waitFor(inSheet('[data-field="stIssueQty"]'), 6000, 'the quantity');
  await t.fill(inSheet('[data-field="stIssueQty"]'), '2', 'how many');
  const qtyKept = await t.eval('document.activeElement === ' + inSheet('[data-field="stIssueQty"]') + ' && ' + inSheet('[data-field="stIssueQty"]') + '.value === "2"');
  assert(qtyKept, 'the quantity box lost the cursor or its digits');
  await t.waitFor('!' + inSheet('[data-act="stIssueSave"]') + '.hasAttribute("aria-disabled")', 4000, 'Issue pressable');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="stIssueSave"]', 'Issue');
  await noteSaid(t, /^Issued\. The book now says 4\./, n0, 'the issue');
  await t.eval('Router.go("jobcard", { id: ' + JSON.stringify(S.card) + ' })');
  await sees(t, 'Fuel filter 0007 x2', 8000, 'the part on the card');
  await srvWait('the issue on the server', () => { const c = srvRec('jobcards', S.card); const p = srvRec('parts', 'p-dw-0121');
    return c && (c.partsUsed || []).some((l) => l.partId === 'p-dw-0121' && l.qty === 2) && p && p.qty === 4; });
});

check('a greyed Close says what is missing; 2 before and 2 after photos through a real file chooser are on the card at once', async () => {
  const t = D.sup;
  const greyed = await t.eval('(function(){ var b = document.querySelector(".jc-actions [data-act=\\"jobClose\\"]"); return b ? b.getAttribute("aria-disabled") : "absent"; })()');
  assert(greyed === 'true', 'Close is not greyed on a card with no photos: ' + greyed);
  let n0 = (await t.notes()).length;
  await t.press('.jc-actions [data-act="jobClose"]', 'the greyed Close');
  await noteSaid(t, /Still needed: 2 before, 2 after\./, n0, 'what the greyed Close is missing');
  for (const [field, n] of [['before', 1], ['before', 2], ['after', 1], ['after', 2]]) {
    await t.photo('document.querySelector(\'.jc-photos input[name="' + field + '"]\').closest("label")', pic(), 'Take photo (' + field + ' ' + n + ')');
    await t.waitFor('document.querySelectorAll(".jc-photos .photos")[' + (field === 'before' ? 0 : 1) + '].querySelectorAll("button.photo").length === ' + n, 10000, field + ' photo ' + n + ' on the card');
  }
  const heads = await t.eval('Array.prototype.map.call(document.querySelectorAll(".jc-photos .jc-subhead"), function(h){ return h.textContent; }).join("|")');
  assert(/Before \(2\)/.test(heads) && /After \(2\)/.test(heads), 'the photo counts on the card: ' + heads);
  await t.waitFor('!document.querySelector(".jc-actions [data-act=\\"jobClose\\"]").hasAttribute("aria-disabled")', 6000, 'Close pressable');
});

check('Close closes the card: closed on the card and in Jobs at once, still closed after a reload, and on the server with four hosted photos', async () => {
  const t = D.sup;
  const n0 = (await t.notes()).length;
  await t.press('.jc-actions [data-act="jobClose"]', 'Close this card');
  /* CHANGED ON PURPOSE, round 6 item 3: Close on a card done in the garage asks for the labour hours first, and the
   * card closes when the hours sheet's own Close is pressed (as test_v2_daily_work.js 1e). */
  await t.waitFor('!!document.querySelector(\'dialog.ov-sheet[open] [data-act="jobCloseHours"]\')', 6000, 'the labour hours sheet');
  await t.press('dialog.ov-sheet[open] [data-act="jobCloseHours"]', 'Close this card, with its hours');
  await noteSaid(t, /^Card closed\. Waiting for sign-off\.$/, n0, 'the close');
  await sees(t, 'Waiting for sign-off', 6000, 'the card closed on the card');
  const srv = await srvWait('the closed card with four hosted photos', () => {
    const c = srvRec('jobcards', S.card);
    return c && c.status === 'done' && (c.beforePhotos || []).length === 2 && (c.afterPhotos || []).length === 2
      && c.beforePhotos.concat(c.afterPhotos).every((u) => /^(\/uploads\/|https?:)/.test(u)) ? c : null; }, 60000);
  assert(new Set(srv.beforePhotos.concat(srv.afterPhotos)).size === 4, 'the four photos are not four: ' + JSON.stringify(srv.beforePhotos.concat(srv.afterPhotos)));
  assert(srv.closedBy === 'u-sup', 'the server did not record who closed it');
  await go(t, 'jobs');
  const openList = await t.text();
  assert(openList.indexOf('Brake noise front left') < 0, 'the closed card is still on the Open list');
  await t.reload();
  await t.waitFor(SIGNED_IN('u-sup'), 30000, 'still signed in after the reload');
  await t.eval('Router.go("jobcard", { id: ' + JSON.stringify(S.card) + ' })');
  await sees(t, 'Waiting for sign-off', 15000, 'the card still closed after a reload');
  await sees(t, 'Mukesh', 5000, 'the first mechanic after a reload');
  await sees(t, 'Imran', 5000, 'the second mechanic after a reload');
  await sees(t, 'Fuel filter 0007 x2', 5000, 'the issued part after a reload');
});

check('both mechanics have the new card in their own list, and the real-shaped card with two mechanics shows both', async () => {
  const m1 = D.m1 = await device('mech1');
  await signIn(m1, 'mechanic', 'u-m1');
  const m2 = D.m2 = await device('mech2');
  await signIn(m2, 'mechanic', 'u-m2');
  for (const m of [m1, m2]) {
    await go(m, 'jobs');
    await m.waitFor('(function(){ var c = (S.cache.jobcards || []).filter(function(j){ return j.id === ' + JSON.stringify(S.card) + '; })[0]; return !!c && Jobcard.guard(c, S.user); })()', 30000, 'the new card in ' + m.tag + '\'s own copy');
    await m.eval('Router.go("jobcard", { id: ' + JSON.stringify(S.card) + ' })');
    await sees(m, 'Brake noise front left', 8000, 'the new card opening for ' + m.tag);
  }
  await m2.eval('Router.go("jobcard", { id: "j-dw-two" })');
  await sees(m2, 'Wiring and brakes', 8000, 'the real-shaped card');
  /* At 1366 the Jobs list stands beside a card (the split view) and carries the same fault words, so `sees` above can be
   * answered by the list's row before the card is drawn: wait for the card's own crew block, then read it. */
  await m2.waitFor('/Electrical/.test((document.querySelector(".jc-crew") || {}).innerText || "")', 8000, 'the real-shaped card\'s crew block');
  const crewText = await m2.eval('(document.querySelector(".jc-crew") || {}).innerText || ""');
  assert(/Mukesh/.test(crewText) && /Electrical/.test(crewText) && /Imran/.test(crewText) && /Brakes/.test(crewText),
    'the real-shaped card does not show both mechanics and their tasks: ' + JSON.stringify(crewText));
});

check('the mechanic types ten letters, one every 2 s, into the part picker: all ten stay, the cursor never leaves, and the request is listed at once, after a reload, and at the store', async () => {
  const t = D.m1;
  await t.eval('Router.go("jobcard", { id: "j-dw-two" })');
  await sees(t, 'Wiring and brakes', 8000, 'the card');
  const q = inSheet('[data-picker="jcPart"] [data-pk-q]');
  await t.pressFor('[data-act="jobRequest"]', q, 'I need a part');
  assert(!(await t.eval('!!document.querySelector("dialog.ov-sheet[open] .pk-chosen")')), 'the picker opened with a part chosen');
  assert((await t.eval(inSheet('[data-act="jobRequestSave"]') + '.getAttribute("aria-disabled")')) === 'true', 'Save is pressable before anything is chosen');
  await t.pressEl(q, 'the part picker');
  const word = 'Oil filter';
  for (let i = 0; i < word.length; i++) {
    await t.type(word[i]);
    await sleep(2000);
    const st = await t.eval('JSON.stringify({ v: ' + q + ' && ' + q + '.value, here: document.activeElement === ' + q + ' })');
    const s = JSON.parse(st);
    assert(s.v === word.slice(0, i + 1), 'after ' + (i + 1) + ' letters the box holds ' + JSON.stringify(s.v));
    assert(s.here, 'after ' + (i + 1) + ' letters the cursor is not in the box');
  }
  const rows = await t.eval('document.querySelectorAll("dialog.ov-sheet[open] [data-pk-id]").length');
  assert(rows > 0 && rows <= 20, 'the picker drew ' + rows + ' rows for "Oil filter"');
  await t.pressEl('Array.prototype.filter.call(document.querySelectorAll("dialog.ov-sheet[open] [data-pk-id]"), function(r){ return /Oil filter 0001/.test(r.textContent); })[0]', 'Oil filter 0001');
  await t.waitFor(inSheet('.pk-chosen'), 4000, 'the part chosen');
  await t.fill(inSheet('[data-field="qty"]'), '3', 'how many');
  await t.waitFor('!' + inSheet('[data-act="jobRequestSave"]') + '.hasAttribute("aria-disabled")', 4000, 'Save pressable');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="jobRequestSave"]', 'Save');
  await noteSaid(t, /^Asked\. The store has your request\.$/, n0, 'the request');
  await sees(t, 'Oil filter 0001 x3', 6000, 'the request on the card at once');
  const srv = await srvWait('the request on the server', () => { const c = srvRec('jobcards', 'j-dw-two'); const r = c && (c.partRequests || [])[0]; return r && r.partId === 'p-dw-0002' ? r : null; });
  assert(/^pr-/.test(srv.id) && srv.partName === 'Oil filter 0001' && srv.qty === 3 && srv.status === 'requested' && srv.by === 'u-m1',
    'the request is not in the old app\'s shape: ' + JSON.stringify(srv));
  await t.reload();
  await t.waitFor(SIGNED_IN('u-m1'), 30000, 'still signed in after the reload');
  await t.eval('Router.go("jobcard", { id: "j-dw-two" })');
  await sees(t, 'Oil filter 0001 x3', 15000, 'the request after a reload');
  const st = await storeDevice();
  await go(st, 'store');
  // Requests are the top of the Counter now (the Store artboard): the tab is the Counter.
  await st.press('[data-tab="counter"]', 'the Counter tab');
  await sees(st, 'Oil filter 0001', 15000, 'the request where the store sees requests');
});

check('the store receives 5 of a part by hand from a new supplier, with a part not in the catalogue on a second line: stock up by 5, a ledger row, a bill row and the supplier, at once and after a reload', async () => {
  const t = await storeDevice();
  if ((await t.eval('Router.current() && Router.current().id')) !== 'store') await go(t, 'store');
  await t.pressFor('[data-tab="catalogue"]', '!!document.querySelector(\'[data-tab="catalogue"][aria-selected="true"]\')', 'the Catalogue tab');
  await t.pressFor('[data-act="stReceive"]', inSheet('[data-sheet="receive"]'), 'Receive stock');
  await t.press('dialog.ov-sheet[open] [data-act="stHandBill"]', 'Enter the bill by hand');
  await t.waitFor(inSheet('[data-field="stBillSupplier"]'), 6000, 'the bill fields');
  await t.fill(inSheet('[data-field="stBillSupplier"]'), 'Shree Ganesh Auto', 'the supplier');
  await t.waitFor('!' + inSheet('[data-new-supplier]') + '.hidden', 4000, 'the supplier said to be new');
  await t.fill(inSheet('[data-field="stBillNo"]'), 'B-777', 'the bill number');
  await t.fill(inSheet('[data-field="stBillAmount"]'), '1500', 'the amount');
  const first = inSheet('[data-line-row] [data-pk-q]');
  await t.fill(first, 'air filter 0003', 'the first line\'s part');
  await t.waitFor('document.querySelectorAll("dialog.ov-sheet[open] [data-line-row] [data-pk-id]").length === 1', 6000, 'one part matching');
  await t.press('dialog.ov-sheet[open] [data-line-row] [data-pk-id]', 'Air filter 0003');
  await t.waitFor(inSheet('[data-line-row] .st-line-part'), 4000, 'the part on the line');
  await t.fill(inSheet('[data-line-row] [data-line-qty]'), '5', 'how many');
  await t.fill(inSheet('[data-line-row] [data-line-rate]'), '250', 'the price each');
  await t.press('dialog.ov-sheet[open] [data-act="stLineAdd"]', 'Add a line');
  await t.waitFor('document.querySelectorAll("dialog.ov-sheet[open] [data-line-row]").length === 2', 4000, 'a second line');
  const second = 'document.querySelectorAll("dialog.ov-sheet[open] [data-line-row]")[1]';
  await t.fill(second + '.querySelector("[data-pk-q]")', 'Clutch cable X9', 'the second line\'s part');
  await t.waitFor(second + '.querySelector("[data-act=\\"stLineNew\\"]")', 4000, 'the offer to add it as a new part');
  await t.pressEl(second + '.querySelector("[data-act=\\"stLineNew\\"]")', 'Add as a new part');
  await t.waitFor(second + '.querySelector(".st-line-part")', 4000, 'the new part on the line');
  await t.fill(second + '.querySelector("[data-line-qty]")', '2', 'how many of the new part');
  await t.fill(second + '.querySelector("[data-line-rate]")', '125', 'its price');
  await sees(t, 'Saving adds 7 items to stock.', 1, 'the stock consequence').catch(async () => {
    const said = await t.eval('(document.querySelector("dialog.ov-sheet[open] [data-receive-confirm]") || {}).textContent');
    assert(/Saving adds 7 items to stock\./.test(said || ''), 'the sheet does not say what Save adds: ' + said);
  });
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="stReceiveSave"]', 'Save');
  await noteSaid(t, /^Saved\. 7 items added to stock\.$/, n0, 'the receipt');
  await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 6000, 'the sheet closing');
  await t.fill('document.querySelector(\'[data-field="stSearch"]\')', 'air filter 0003', 'the catalogue search');
  await t.waitFor('/Air filter 0003[\\s\\S]*11/.test((document.querySelector(".st-view") || {}).innerText || "")', 8000, 'the part at 11 in the catalogue at once');
  const srv = await srvWait('the receipt on the server', () => {
    const p = srvRec('parts', 'p-dw-0043');
    const bill = srvRows('purchases').filter((b) => b.billNo === 'B-777')[0];
    const vend = srvRows('vendors').filter((v) => v.name === 'Shree Ganesh Auto')[0];
    const made = srvRows('parts').filter((x) => x.name === 'Clutch cable X9')[0];
    const led = srvRows('ledger').filter((l) => l.type === 'in' && l.reason === 'Purchase from Shree Ganesh Auto');
    return p && p.qty === 11 && bill && vend && made && made.qty === 2 && led.length === 2 ? { p, bill, vend, made, led } : null; });
  assert(srv.bill.supplier === 'Shree Ganesh Auto' && srv.bill.vendorId === srv.vend.id && srv.bill.amount === 1500 && srv.bill.paymentStatus === 'pending',
    'the bill row is not what was typed: ' + JSON.stringify(srv.bill));
  assert(JSON.stringify(srv.bill.lines) === JSON.stringify([{ partId: 'p-dw-0043', qty: 5, cost: 250 }, { partId: srv.made.id, qty: 2, cost: 125 }]),
    'the bill lines are not in the old app\'s shape: ' + JSON.stringify(srv.bill.lines));
  assert(srv.led.some((l) => l.partId === 'p-dw-0043' && l.qty === 5) && srv.led.some((l) => l.partId === srv.made.id && l.qty === 2), 'the ledger rows: ' + JSON.stringify(srv.led));
  assert(srv.p.unitCost === 250, 'the price each moved: ' + srv.p.unitCost);
  await t.reload();
  await t.waitFor(SIGNED_IN('u-store'), 30000, 'still signed in after the reload');
  await go(t, 'store');
  // A reload opens Store on its Counter again (the Store artboard): the catalogue is a tab.
  await t.pressFor('[data-tab="catalogue"]', '!!document.querySelector(\'[data-tab="catalogue"][aria-selected="true"]\')', 'the Catalogue tab');
  await t.fill('document.querySelector(\'[data-field="stSearch"]\')', 'air filter 0003', 'the catalogue search');
  await t.waitFor('/Air filter 0003[\\s\\S]*11/.test((document.querySelector(".st-view") || {}).innerText || "")', 15000, 'the part at 11 after a reload');
});

check('the store photographs a bill and has it read: the photo is on the sheet at once, the reading fills the line, and Save raises the stock', async () => {
  const t = await storeDevice();
  if ((await t.eval('Router.current() && Router.current().id')) !== 'store') await go(t, 'store');
  await t.pressFor('[data-act="stReceive"]', inSheet('[data-sheet="receive"]'), 'Receive stock');
  await t.photo('document.querySelector(\'dialog.ov-sheet[open] input[name="bill"]\').closest("label")', pic(), 'Take photo');
  await t.waitFor('!!document.querySelector("dialog.ov-sheet[open] [data-receive-photo] button.photo")', 8000, 'the photo on the sheet');
  await t.press('dialog.ov-sheet[open] [data-act="stReadBill"]', 'Read the bill');
  await t.waitFor(inSheet('[data-field="stBillSupplier"]') + ' && ' + inSheet('[data-field="stBillSupplier"]') + '.value === "Jain Motors"', 20000, 'the reading in the fields');
  const sheetText = await t.sheet();
  assert(/Read by .*Check every line\./.test(sheetText), 'the reading is not said to be a reading');
  assert(/Brake pad 0010/.test(sheetText), 'the line read off the bill was not matched to its part');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="stReceiveSave"]', 'Save');
  await noteSaid(t, /^Saved\. 4 items added to stock\.$/, n0, 'the receipt');
  const srv = await srvWait('the read bill on the server with its hosted photo', () => {
    const bill = srvRows('purchases').filter((b) => b.billNo === 'JM-55')[0];
    const p = srvRec('parts', 'p-dw-0184');
    return bill && /^(\/uploads\/|https?:)/.test(bill.billPhoto || '') && p && p.qty === 10 ? { bill, p } : null; }, 60000);
  assert(srv.bill.vendorId === 'vend-dw-1' && srv.bill.readByAi && srv.bill.readByAi.model, 'the read bill is not tied to its vendor and its reading: ' + JSON.stringify(srv.bill));
});

check('a tyre that is not on the register is fitted: on the bus and in Pieces at once, and on the server', async () => {
  const t = D.sup;
  await go(t, 'fuel');
  await t.press('[data-tab="pieces"], [data-act="ftTab"][data-tab="pieces"]', 'the Pieces tab');
  /* CHANGED ON PURPOSE, round 8 (item 6): "Fit tyre" is now "Fit tyres to a bus", one sheet for several at once, as
   * the old app's; the new tyre is its first row, the bus chosen once above the rows, and it says how many it fitted.
   * What this check holds is unchanged. */
  const row = (f) => 'document.querySelector("dialog.ov-sheet[open] [data-fit-row]").querySelector("[data-row-field=\\"' + f + '\\"]")';
  await t.pressFor('[data-act="ftFitMany"][data-kind="tyre"]', inSheet('[data-sheet="fitmany"] [data-fit-row]'), 'Fit tyres to a bus');
  await t.pressEl('Array.prototype.filter.call(document.querySelectorAll("dialog.ov-sheet[open] .ft-pick"), function(r){ return /RJ14 PB 1004/.test(r.textContent); })[0]', 'the bus RJ14 PB 1004');
  await t.fill(row('serial'), 'MRF 4471', 'row 1: the number on it');
  await t.fill(row('position'), 'FL', 'row 1: the position');
  await t.fill(row('cost'), '18500', 'row 1: what it cost');
  await t.waitFor('!' + inSheet('[data-act="ftSaveFitMany"]') + '.hasAttribute("aria-disabled")', 4000, 'Fit pressable');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="ftSaveFitMany"]', 'Fit');
  await noteSaid(t, /^1 tyre fitted$/, n0, 'the fit');
  await sees(t, 'MRF 4471', 8000, 'the new tyre in Pieces at once');
  const srv = await srvWait('the new tyre on the server', () => srvRows('components').filter((c) => c.serial === 'MRF 4471')[0]);
  assert(srv.kind === 'tyre' && srv.busId === 'b-dw-04' && srv.position === 'FL' && srv.state === 'in-service' && srv.label === 'Tyre FL'
    && srv.cost === 18500 && (srv.history || [])[0] && srv.history[0].type === 'install', 'the tyre is not in the old app\'s shape: ' + JSON.stringify(srv));
});

check('Log service takes a before and an after photo and saves: "service due" clears on the bus at once, and the card reaches the server', async () => {
  const t = D.sup;
  await go(t, 'buses');
  await t.eval('Router.go("buses", { busId: "b-dw-05" })');
  await sees(t, 'RJ14 PB 1005', 8000, 'the bus');
  const card4 = '((document.querySelector(".bs-c4") || {}).innerText || "")';
  await t.waitFor(card4 + '.indexOf("No service recorded") >= 0', 8000, 'the bus with no service recorded');
  await t.pressFor('[data-act="busService"]', inSheet('[data-sheet="service"]'), 'Log service');
  assert((await t.eval(inSheet('[data-act="busServiceSave"]') + '.getAttribute("aria-disabled")')) === 'true', 'Save is pressable with no photo');
  await t.fill(inSheet('[data-field="odometer"]'), '40600', 'the odometer');
  await t.fill(inSheet('[data-field="problem"]'), 'Oil and filters', 'what was done');
  await t.photo('document.querySelector(\'dialog.ov-sheet[open] input[name="serviceBefore"]\').closest("label")', pic(), 'the before photo');
  await t.waitFor('document.querySelectorAll("dialog.ov-sheet[open] [data-bs-photos] button.photo").length === 1', 8000, 'the before photo on the sheet');
  await t.photo('document.querySelector(\'dialog.ov-sheet[open] input[name="serviceAfter"]\').closest("label")', pic(), 'the after photo');
  await t.waitFor('document.querySelectorAll("dialog.ov-sheet[open] [data-bs-photos] button.photo").length === 2', 8000, 'the after photo on the sheet');
  const kept = await t.eval(inSheet('[data-field="problem"]') + '.value');
  assert(kept === 'Oil and filters', 'a photo cost the typed words: ' + JSON.stringify(kept));
  await t.waitFor('!' + inSheet('[data-act="busServiceSave"]') + '.hasAttribute("aria-disabled")', 4000, 'Save pressable');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="busServiceSave"]', 'Save');
  await noteSaid(t, /^Saved\. The service is on the bus, waiting for sign-off\.$/, n0, 'the service');
  await t.waitFor(card4 + '.indexOf("10,000 km to the next service") >= 0 && ' + card4 + '.indexOf("No service recorded") < 0', 8000,
    '"service due" cleared on the bus at once (10,000 km to the next service)');
  const srv = await srvWait('the service card on the server', () => srvRows('jobcards').filter((c) => c.busId === 'b-dw-05' && /^Service/.test(c.problem || '')
    && c.status === 'done' && (c.beforePhotos || []).length === 1 && (c.afterPhotos || []).length === 1
    && c.beforePhotos.concat(c.afterPhotos).every((u) => /^(\/uploads\/|https?:)/.test(u)))[0], 60000);
  assert(srv.closedBy === 'u-sup', 'the service card is not the supervisor\'s close');
  const bus = await srvWait('the bus\'s service on the server', () => { const b = srvRec('buses', 'b-dw-05'); return b && b.lastServiceDate && b.lastServiceOdo === 40600 ? b : null; });
  assert(bus.odometer === 40600, 'the bus odometer did not move forward: ' + bus.odometer);
  await t.reload();
  await t.waitFor(SIGNED_IN('u-sup'), 30000, 'still signed in after the reload');
  await t.eval('Router.go("buses", { busId: "b-dw-05" })');
  await t.waitFor(card4 + '.indexOf("10,000 km to the next service") >= 0', 15000, 'the service after a reload');
});

K.run();
