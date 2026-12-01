/* Garage Saathi v2 -- round 5, the owner's second sentence in a REAL Chrome against the REAL server:
 *   "I save and I can see that it saved."            (audit D5, D12, D20; evidence/round5-check/ORDER.md items 3 and 6)
 * Run: node test_v2_save_browser.js     Exits non-zero on any failure.
 *
 * Each save the audit measured as looking failed, by the person whose job it is, with real presses and keys: a bus
 * added; a card marked away for repair, then back in the yard; a staff login made; a check-in; a crew member added; a
 * note in the conversation log; tonight's list ticked on the Duty board. For each: the screen shows the saved state
 * AT ONCE, without a reload, and again after one; its note is said once; nothing asks "Somebody changed this card".
 * And where a note goes: never on the button the person needs next, and a press there reaches the button.
 * And the Duty board fills the seat that was pressed: as crew manager, on a bus with Driver 1 seated, "Driver 2 --
 * empty" opens Driver 2's picker, and the name chosen is Driver 2 -- Driver 1 unchanged -- on the board and on that
 * person's page in People, at once and after a reload; then that seat is emptied, in both places; and nothing is left
 * on the device as a record the server would not take.
 *
 * EVERY TOUCH IS REAL INPUT. The page is only READ from script. Geolocation for the check-in is the browser's own,
 * set by the DevTools protocol to a point in Jaipur (Emulation.setGeolocationOverride), as a phone's GPS would give it.
 * RED ON THE COMMIT ROUND 5 STARTED FROM: V2SAVE_ROOT=<a git archive of 098fe5b> V2SAVE_KEEPGOING=1 node ...
 * Knobs: V2SAVE_PORT, V2SAVE_ROOT, V2SAVE_ONLY, V2SAVE_KEEPGOING. No PIN is printed or kept (v2_browser_kit.js); the
 * one PIN this check types for a new staff login is made up here, at random, and never written down either.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
make_user('crew', 'Kishan (Crew)', 'crewmanager')
make_user('office', 'Pooja (Office)', 'office')
for i in range(1, 13):
    rec("buses", "b-s-%02d" % i, {"regNo": "RJ14 SV %04d" % (2000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 60000 + i * 10, "serviceIntervalKm": 10000})
for i in range(1, 21):
    rec("drivers", "c-s-d%02d" % i, {"name": "Mohan Lal %02d" % i, "crewRole": "driver", "phone": "98292%05d" % i,
                                     "status": "active", "busId": None, "driverSlot": None, "docs": {}})
for i in range(1, 9):
    rec("drivers", "c-s-c%02d" % i, {"name": "Hari Ram %02d" % i, "crewRole": "conductor", "phone": "98293%05d" % i,
                                     "status": "active", "busId": None, "driverSlot": None, "docs": {}})
rec("drivers", "c-s-ravi", {"name": "Ravi Kumar", "crewRole": "driver", "phone": "9829400001", "status": "active",
                            "busId": "b-s-01", "driverSlot": 1, "docs": {}})
rec("dutylog", "dl-s-ravi", {"at": now - 86400000, "crewId": "c-s-ravi", "crewName": "Ravi Kumar", "role": "driver",
                             "busId": "b-s-01", "regNo": "RJ14 SV 2001", "reason": "assign"})
rec("jobcards", "j-s-away", {"busId": "b-s-03", "problem": "Gearbox noise", "priority": "high", "status": "in-progress",
    "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 7200000, "startAt": now - 5400000,
    "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [],
    "createdAt": now - 7200000})
rec("jobcards", "j-s-close", {"busId": "b-s-04", "problem": "Door seal leaking", "priority": "medium", "status": "in-progress",
    "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 3600000, "startAt": now - 3000000,
    "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [],
    "createdAt": now - 3600000})
`;

const K = kit({ prefix: 'V2SAVE', tag: 'save', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: FIXTURE });
const { check, device, signIn, go, sleep, assert, fail, sees, onScreen, noteSaid } = K;
const D = {};
const SHEET_BTN = (act) => 'document.querySelector(\'dialog.ov-sheet[open] [data-act="' + act + '"]\')';

/* "At once" measured as the audit saw it: the screen is read AT THE MOMENT the save's note first appears (within 60 ms),
 * not a second later, when the next sync may have brought the same record back and drawn it. `okExpr` is what the
 * screen must already show. */
async function shownWhenSaid(t, re, n0, okExpr, what) {
  const end = Date.now() + 8000;
  for (;;) {
    const r = await t.eval('(function(){ var n = ((window.__dw || {}).toasts || []).slice(' + n0 + '); var hit = n.some(function(x){ return ' + re + '.test(x); });'
      + ' return hit ? { said: true, ok: !!(' + okExpr + ') } : { said: false }; })()');
    if (r.said) { assert(r.ok, '[' + t.tag + '] ' + what + ': when its note appeared the screen did not show it yet'); return; }
    if (Date.now() > end) fail('[' + t.tag + '] ' + what + ' was never said');
    await sleep(60);
  }
}
const pageHas = (txt) => '(document.getElementById("app") || document.body).innerText.indexOf(' + JSON.stringify(txt) + ') >= 0';

// Nothing on this device asked "Somebody changed this card", ever.
async function neverAsked(t, what) {
  const asks = await t.asks();
  assert(!asks.some((a) => /changed this card/i.test(a)), '[' + t.tag + '] ' + what + ': asked "' + asks.join(' | ') + '"');
}
/* Where a note sits: never over a button the person can press, and a press where one lies reaches what is under it.
 * `need` is the button the person needs next (a selector), checked by name; every other pressable thing too. */
async function noteClear(t, need, what) {
  const r = await t.eval('(function(){ var n = document.querySelector("dialog.ov-toast[open]"); if (!n) return { none: true }; var a = n.getBoundingClientRect();'
    + ' var hit = function(e){ var b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && !(b.right <= a.left || b.left >= a.right || b.bottom <= a.top || b.top >= a.bottom); };'
    + ' var over = Array.prototype.filter.call(document.querySelectorAll("button, a[href], input, select, textarea, [data-act]"), function(e){ return !n.contains(e) && e.getClientRects().length && hit(e); })'
    + '.map(function(e){ return (e.getAttribute("data-act") || e.tagName) + ":" + (e.innerText || e.value || "").replace(/\\s+/g, " ").trim().slice(0, 30); });'
    + ' var nb = ' + (need ? 'document.querySelector(' + JSON.stringify(need) + ')' : 'null') + '; var needCovered = !!(nb && hit(nb));'
    + ' var through = true; if (nb) { var c = nb.getBoundingClientRect(); var at = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2); through = !!at && (at === nb || nb.contains(at)); }'
    + ' return { top: a.top, bottom: a.bottom, over: over, needCovered: needCovered, through: through }; })()');
  if (r.none) return;
  assert(!r.needCovered, '[' + t.tag + '] ' + what + ': the note lies over the button needed next');
  assert(r.through, '[' + t.tag + '] ' + what + ': a press on the button needed next lands on something else');
  assert(!r.over.length, '[' + t.tag + '] ' + what + ': the note (at ' + Math.round(r.top) + '-' + Math.round(r.bottom) + ' px) lies over ' + JSON.stringify(r.over));
}

/* ROUND 5 RETURNED (the audit's item 6): Add a bus saved with no registration did nothing and said nothing, where a new
 * job card says what is missing. */
check('Add a bus, Save with no registration: "Type the registration first." is said once, the cursor goes to the registration box, the sheet stays, and nothing is saved', async () => {
  const t = await device('owner0');
  await signIn(t, 'owner', 'u-owner');
  await go(t, 'buses');
  const before = K.srvRows('buses').length;
  await t.pressFor('[data-act="busAdd"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-field="regNo"]\')', 'Add a bus');
  await t.fill('document.querySelector(\'dialog.ov-sheet[open] [data-field="company"]\')', 'Volvo', 'the maker');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="busAddSave"]', 'Save');
  await noteSaid(t, /Type the registration first/, n0, 'what is missing');
  const at = await t.eval('(function(){ var d = document.querySelector("dialog.ov-sheet[open]"); var f = d && d.querySelector(\'[data-field="regNo"]\'); return { open: !!d, inBox: !!f && document.activeElement === f }; })()');
  assert(at.open, 'the sheet closed on a Save that saved nothing');
  assert(at.inBox, 'the cursor is not in the registration box');
  await sleep(3000);
  assert(K.srvRows('buses').length === before, 'a bus reached the server with no registration');
  await t.esc(); await sleep(400);
  if (await t.eval('!!document.querySelector("dialog.ov-confirm[open]")')) await t.press('dialog.ov-confirm .ov-yes', 'Close it');
  await t.close();
});

check('Add a bus: its page shows the bus at once, never "Could not read this bus", it is said once, and it is on the register after a reload', async () => {
  const t = D.own = await device('owner');
  await signIn(t, 'owner', 'u-owner');
  await go(t, 'buses');
  await t.pressFor('[data-act="busAdd"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-field="regNo"]\')', 'Add a bus');
  await t.fill('document.querySelector(\'dialog.ov-sheet[open] [data-field="regNo"]\')', 'RJ14 SV 5555', 'the registration');
  await t.fill('document.querySelector(\'dialog.ov-sheet[open] [data-field="company"]\')', 'Volvo', 'the maker');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="busAddSave"]', 'Save');
  await shownWhenSaid(t, '/RJ14 SV 5555/', n0, pageHas('RJ14 SV 5555') + ' && !(' + pageHas('Could not read this bus') + ')', 'the bus added');
  await sleep(600);
  const txt = await t.text();
  assert(txt.indexOf('Could not read this bus') < 0, 'the screen says "Could not read this bus" after the save');
  assert(txt.indexOf('RJ14 SV 5555') >= 0, 'the new bus\'s page does not show RJ14 SV 5555: ' + txt.replace(/\s+/g, ' ').slice(0, 160));
  await noteSaid(t, /RJ14 SV 5555/, n0, 'the bus added');
  await noteClear(t, null, 'the bus added');
  await t.reload();
  await t.waitFor(K.SIGNED_IN('u-owner'), 20000, 'signed in after the reload');
  // Item 3 asks the bus to be there after a reload; where the reload lands is item 5's (test_v2_back_browser.js).
  await go(t, 'buses');
  await sees(t, 'RJ14 SV 5555', 15000, 'the new bus after a reload');
  await K.srvWait('the new bus', () => K.srvRows('buses').filter((b) => b.regNo === 'RJ14 SV 5555')[0]);
});

/* ROUND 5 RETURNED (the audit's break 32, which no check saw): a new login's role starts on nothing. It started on the
 * first role there was -- Owner, for an owner -- so an owner who did not touch the box made another owner. The sheet
 * opens on its prompt with no role chosen, and Save with no role says what is missing and makes no login. */
check('a new login\'s role starts on nothing: the sheet opens with no role chosen, and Save with no role says "Choose the role" and makes no login', async () => {
  const t = D.own;
  await go(t, 'people');
  await t.pressFor('[data-tab="staff"]', '!!document.querySelector(\'[data-act="peStaffNew"]\')', 'the Staff tab');
  await t.pressFor('[data-act="peStaffNew"]', '!!document.querySelector("dialog.ov-sheet[open] #pe-staff-name")', 'Add a login');
  const opened = await t.eval('(function(){ var s = document.querySelector("dialog.ov-sheet[open] #pe-staff-role"); if (!s) return null; var o = s.options[s.selectedIndex];'
    + ' return { value: s.value, text: o ? o.text : null }; })()');
  assert(opened && opened.value === '' && /Choose the role/.test(opened.text || ''), 'the role box opened on ' + JSON.stringify(opened) + ', not on "Choose the role"');
  const logins = () => K.sql('SELECT COUNT(*) FROM users', [])[0][0];
  const before = logins();
  await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-staff-name")', 'Test No Role', 'the name');
  let pin = '';
  while (pin.length !== 4 || new Set(pin).size < 3) pin = String(Math.floor(1000 + Math.random() * 9000));
  await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-staff-pin")', pin, 'the PIN');
  pin = '';
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="peStaffSave"]', 'Save');
  await noteSaid(t, /Choose the role/, n0, 'what is missing');
  await sleep(2000);
  assert(logins() === before, 'a login was made with no role chosen');
  assert(await t.eval('!!document.querySelector("dialog.ov-sheet[open] #pe-staff-name")'), 'the sheet closed on a Save that made nothing');
  await t.esc(); await sleep(400);
  if (await t.eval('!!document.querySelector("dialog.ov-confirm[open]")')) await t.press('dialog.ov-confirm .ov-yes', 'Close it');
  await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 5000, 'the sheet closed after Close it');
});

check('a staff login made: it is in the list at once and said once, and still there after a reload', async () => {
  const t = D.own;
  await go(t, 'people');
  await t.pressFor('[data-tab="staff"]', '!!document.querySelector(\'[data-act="peStaffNew"]\')', 'the Staff tab');
  let made = false, n0Made = 0;
  for (let attempt = 0; attempt < 3 && !made; attempt++) {
    await t.pressFor('[data-act="peStaffNew"]', '!!document.querySelector("dialog.ov-sheet[open] #pe-staff-name")', 'Add a login');
    await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-staff-name")', 'Neha Office', 'the name');
    await t.choose('document.querySelector("dialog.ov-sheet[open] #pe-staff-role")', 'Offi', 'the role');
    let pin = '';
    while (pin.length !== 4 || new Set(pin).size < 3) pin = String(Math.floor(1000 + Math.random() * 9000));
    await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-staff-pin")', pin, 'the PIN');
    pin = '';
    const n0 = (await t.notes()).length;
    await t.press('dialog.ov-sheet[open] [data-act="peStaffSave"]', 'Save');
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      const said = (await t.notes()).slice(n0);
      if (said.some((x) => /Neha Office can sign in/.test(x))) { made = true; break; }
      if (said.some((x) => /Not saved/.test(x))) break;                 // a PIN the server would not take: another
      await sleep(150);
    }
    if (made) { await noteSaid(t, /Neha Office can sign in/, n0, 'the login made'); n0Made = n0; break; }
    if (await t.eval('!!document.querySelector("dialog.ov-sheet[open]")')) { await t.esc(); await sleep(300); if (await t.eval('!!document.querySelector("dialog.ov-confirm")')) await t.press('dialog.ov-confirm .ov-yes', 'Close it'); }
  }
  if (!made) {
    const onServer = K.sql('SELECT COUNT(*) FROM users WHERE name=?', ['Neha Office'])[0][0];
    fail('no "Neha Office can sign in" came within 8 s of Save, in 3 tries; on the server: ' + onServer + ' login(s) of that name'
      + (onServer ? ' -- made, and never said' : ' -- never made'));
  }
  await shownWhenSaid(t, '/Neha Office can sign in/', n0Made, pageHas('Neha Office'), 'the login made');
  await t.reload();
  await t.waitFor(K.SIGNED_IN('u-owner'), 20000, 'signed in after the reload');
  await go(t, 'people');
  await t.pressFor('[data-tab="staff"]', '!!document.querySelector(\'[data-act="peStaffNew"]\')', 'the Staff tab');
  await sees(t, 'Neha Office', 10000, 'the new login after a reload');
});

check('a card marked away for repair: the card and the Away list show it at once, nothing is asked, and both after a reload; then back in the yard, at once', async () => {
  const t = D.sup = await device('sup');
  await signIn(t, 'supervisor', 'u-sup');
  // To the card by presses, and on it before anything is pressed: "Gearbox noise" alone was once read off the screen
  // being left (Today lists the card), and Away was pressed before the card was drawn (round 5's break run).
  await go(t, 'jobs');
  await t.press('.jb-list [data-card="j-s-away"]', 'the card');
  await t.waitFor('Router.current().id === "jobcard" && !!document.querySelector(\'[data-act="jobAway"]\')', 10000, 'the card, drawn');
  await sees(t, 'Gearbox noise', 10000, 'the card');
  await t.pressFor('[data-act="jobAway"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-field="where"]\')', 'Away for repair');
  await t.fill('document.querySelector(\'dialog.ov-sheet[open] [data-field="where"]\')', 'Ajmer', 'where');
  await t.fill('document.querySelector(\'dialog.ov-sheet[open] [data-field="vendor"]\')', 'Shree Motors', 'the vendor');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="jobAwaySave"]', 'Save');
  await shownWhenSaid(t, '/Marked away/i', n0, pageHas('Ajmer'), 'marked away');
  await noteSaid(t, /Marked away/i, n0, 'marked away');
  await neverAsked(t, 'marked away');
  await go(t, 'jobs');
  await t.pressFor('[data-filter="away"]', '!!document.querySelector(\'[data-filter="away"][aria-selected="true"]\')', 'the Away tab');
  await t.waitFor('!!document.querySelector(\'.jb-list [data-card="j-s-away"]\')', 4000, 'the card on the Away list at once');
  await t.reload();
  await t.waitFor(K.SIGNED_IN('u-sup'), 20000, 'signed in after the reload');
  if (!(await t.eval('Router.current().id === "jobs"'))) await go(t, 'jobs');
  await t.pressFor('[data-filter="away"]', '!!document.querySelector(\'.jb-list [data-card="j-s-away"]\')', 'the Away tab after a reload');
  await t.press('.jb-list [data-card="j-s-away"]', 'the card');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card');
  const n1 = (await t.notes()).length;
  await t.pressFor('[data-act="jobBack"]', '!!document.querySelector("dialog.ov-confirm")', 'Back in our yard');
  await t.press('dialog.ov-confirm .ov-yes', 'yes');
  await noteSaid(t, /Back in our yard/i, n1, 'back in the yard');
  await t.waitFor('!!document.querySelector(\'[data-act="jobAway"]\')', 4000, 'the card back in the yard, at once');
  await neverAsked(t, 'back in the yard');
});

/* The order, item 3: "A note that is no longer true goes when its opposite is said" -- its own case, measured by the
 * audit on round 3: "Not closed yet. Still needed: 2 before, 2 after." still on screen beside "Card closed. Waiting for
 * sign-off.". The greyed Close is pressed, the photos go in through a real file chooser, the greyed Close is pressed
 * once more before the last one (so that its note is a moment old, well inside its 7 s), and then Close: at the moment
 * "Card closed" is said, no "Not closed yet" is still up. */
const UP_NOT_CLOSED = '(function(){ return Array.prototype.filter.call(document.querySelectorAll("dialog.ov-toast[data-mounted]"), function(e){ return /Not closed yet/.test(e.textContent); }).length; })()';
check('a note that is no longer true goes when its opposite is said: "Card closed" takes the card\'s "Not closed yet" away, at once', async () => {
  const t = D.sup;
  if (!(await t.eval('Router.current().id === "jobs"'))) await go(t, 'jobs');
  await t.pressFor('[data-filter="open"]', '!!document.querySelector(\'.jb-list [data-card="j-s-close"]\')', 'the Open tab');
  await t.press('.jb-list [data-card="j-s-close"]', 'the card');
  await t.waitFor('Router.current().id === "jobcard" && !!document.querySelector(\'.jc-actions [data-act="jobClose"]\')', 10000, 'the card, drawn');
  let n0 = (await t.notes()).length;
  await t.press('.jc-actions [data-act="jobClose"]', 'the greyed Close');
  await noteSaid(t, /Still needed: 2 before, 2 after\./, n0, 'what the greyed Close is missing');
  const photo = async (field, n) => {
    await t.photo('document.querySelector(\'.jc-photos input[name="' + field + '"]\').closest("label")', K.pic(), 'Take photo (' + field + ' ' + n + ')');
    await t.waitFor('document.querySelectorAll(".jc-photos .photos")[' + (field === 'before' ? 0 : 1) + '].querySelectorAll("button.photo").length === ' + n, 10000, field + ' photo ' + n + ' on the card');
  };
  await photo('before', 1); await photo('before', 2); await photo('after', 1);
  n0 = (await t.notes()).length;
  await t.press('.jc-actions [data-act="jobClose"]', 'the greyed Close, once more');
  await noteSaid(t, /Still needed: 0 before, 1 after\./, n0, 'what is missing now');
  await photo('after', 2);
  await t.waitFor('!document.querySelector(".jc-actions [data-act=\\"jobClose\\"]").hasAttribute("aria-disabled")', 6000, 'Close pressable');
  if (!(await t.eval(UP_NOT_CLOSED))) throw K.unmeasurable('"Not closed yet" had gone by itself (its 7 s) before Close could be pressed: nothing left to measure');
  n0 = (await t.notes()).length;
  await t.press('.jc-actions [data-act="jobClose"]', 'Close this card');
  /* CHANGED ON PURPOSE, round 6 item 3: Close on a card done in the garage asks for the labour hours first, and the
   * card closes when the hours sheet's own Close is pressed. "Not closed yet" must still be up when that press closes
   * the card, or there is nothing to measure. */
  await t.waitFor('!!document.querySelector(\'dialog.ov-sheet[open] [data-act="jobCloseHours"]\')', 6000, 'the labour hours sheet');
  if (!(await t.eval(UP_NOT_CLOSED))) throw K.unmeasurable('"Not closed yet" had gone by itself (its 7 s) before the hours sheet\'s Close could be pressed: nothing left to measure');
  await t.press('dialog.ov-sheet[open] [data-act="jobCloseHours"]', 'Close this card, with its hours');
  const end = Date.now() + 8000;
  let up = null;
  while (up === null) {
    up = await t.eval('(function(){ var n = ((window.__dw || {}).toasts || []).slice(' + n0 + '); if (!n.some(function(x){ return /^Card closed\\. Waiting for sign-off\\.$/.test(x); })) return null; return ' + UP_NOT_CLOSED + '; })()');
    if (up === null) { if (Date.now() > end) fail('[sup] "Card closed. Waiting for sign-off." was never said'); await sleep(40); }
  }
  assert(up === 0, '[sup] when "Card closed. Waiting for sign-off." was said, "Not closed yet" was still on screen beside it');
});

check('a check-in: the page says checked in at once -- never "No attendance yet" under its note -- the button is no longer Check in, and so after a reload', async () => {
  const t = D.sup;
  await t.send('Browser.grantPermissions', { origin: t.origin, permissions: ['geolocation'] }).catch(() => {});
  await t.send('Emulation.setGeolocationOverride', { latitude: 26.9124, longitude: 75.7873, accuracy: 20 });
  await go(t, 'me');
  await t.pressFor('[data-act="meCheck"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-act="meCheckSave"]\')', 'Check in');
  /* CHANGED ON PURPOSE, round 9 item 6: Check in is held until the face photo is on the sheet (the front camera), so
   * the photo is taken first, through the page's own file chooser, as a person does. */
  await t.photo('document.querySelector(\'dialog.ov-sheet[open] input[name="meSelfie"]\').closest("label")', K.pic(), 'the face photo');
  await t.waitFor('!document.querySelector(\'dialog.ov-sheet[open] [data-act="meCheckSave"]\').hasAttribute("aria-disabled")', 8000, 'Check in pressable once the photo is on the sheet');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="meCheckSave"]', 'Check in, in the sheet');
  await shownWhenSaid(t, '/Checked in/i', n0, '!(' + pageHas('No attendance yet') + ') && !/^Check in$/.test(((document.querySelector(\'[data-act="meCheck"]\') || {}).innerText || "").trim())', 'the check-in');
  await noteSaid(t, /Checked in/i, n0, 'the check-in');
  await sleep(800);
  assert(!(await onScreen(t, 'No attendance yet')), 'the page still says "No attendance yet" under the note');
  const btn = await t.eval('(function(){ var b = document.querySelector(\'[data-act="meCheck"]\'); return b ? b.innerText.trim() : ""; })()');
  assert(!/^Check in$/.test(btn), 'the button still says "Check in"');
  await t.reload();
  await t.waitFor(K.SIGNED_IN('u-sup'), 20000, 'signed in after the reload');
  if (!(await t.eval('Router.current().id === "me"'))) await go(t, 'me');
  await sleep(800);
  assert(!(await onScreen(t, 'No attendance yet')), 'after a reload the page says "No attendance yet"');
});

check('a crew member added: their page shows them at once, never "That person is not on this device", it is said once, and they are there after a reload', async () => {
  const t = D.crew = await device('crew');
  await signIn(t, 'crewmanager', K.idOf('crew'));
  await go(t, 'people');
  await t.pressFor('[data-act="peAdd"]', '!!document.querySelector("dialog.ov-sheet[open] #pe-name")', 'Add a person');
  // Save pressed before anything is typed: the sheet says what it needs (order item 3: that note goes when the sheet
  // is saved, since it is no longer true).
  const nw = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="peJoinSave"]', 'Save, with nothing typed');
  /* CHANGED ON PURPOSE, round 9 item 3: the sheet says each thing it needs under its own box, all at once, as the
   * old app's joining form does (a name, a 10-digit phone, and a licence for a driver), not in one note. */
  const ERR = (id) => '((document.querySelector(\'dialog.ov-sheet[open] [data-err="' + id + '"]\') || {}).textContent || "")';
  await t.waitFor(ERR('pe-name') + ' === "Enter his name" && ' + ERR('pe-phone') + ' === "Enter a 10-digit phone number" && '
    + ERR('pe-j-lic') + ' === "A driver needs a licence number"', 4000, 'what the sheet needs, under each box');
  assert((await t.notes()).length === nw, 'Save with nothing typed also put up a note');
  await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-name")', 'Gopal Singh', 'the name');
  await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-phone")', '9829455555', 'the phone');
  await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-j-lic")', 'RJ14 20110012345', 'the licence');
  const NEEDS_UP = '!Array.prototype.some.call(document.querySelectorAll("dialog.ov-toast[data-mounted]"), function(e){ return /A name and a phone number are needed/.test(e.textContent); })';
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="peJoinSave"]', 'Save');
  await shownWhenSaid(t, '/Gopal Singh/', n0, pageHas('Gopal Singh') + ' && !(' + pageHas('not on this device') + ') && ' + NEEDS_UP, 'the crew member added (and "A name and a phone number are needed." gone)');
  await noteSaid(t, /Gopal Singh/, n0, 'the crew member added');
  const txt = await t.text();
  assert(txt.indexOf('not on this device') < 0, 'the screen says "That person is not on this device"');
  assert(txt.indexOf('Gopal Singh') >= 0, 'their page does not show Gopal Singh');
  await t.reload();
  await t.waitFor(K.SIGNED_IN(K.idOf('crew')), 20000, 'signed in after the reload');
  await go(t, 'people');
  await sees(t, 'Gopal Singh', 15000, 'the new crew member after a reload');
});

check('a note in the conversation log: on the person\'s page at once, and after a reload', async () => {
  const t = D.off = await device('office');
  await signIn(t, 'office', K.idOf('office'));
  await go(t, 'people');
  await t.press('a.pe-person[data-person="c-s-d07"]', 'Mohan Lal 07');
  await t.waitFor('!!document.querySelector(\'[data-act="peLogNew"]\')', 10000, 'his page');
  await t.pressFor('[data-act="peLogNew"]', '!!document.querySelector("dialog.ov-sheet[open] #pe-note")', 'Write a note');
  await t.fill('document.querySelector("dialog.ov-sheet[open] #pe-note")', 'Spoke about the late arrival', 'the note');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="peLogSave"]', 'Save');
  await shownWhenSaid(t, '/Note saved/', n0, pageHas('Spoke about the late arrival'), 'the note');
  await noteSaid(t, /Note saved/, n0, 'the note');
  await t.reload();
  await t.waitFor(K.SIGNED_IN(K.idOf('office')), 20000, 'signed in after the reload');
  if (!(await t.eval('!!document.querySelector(\'[data-act="peLogNew"]\')'))) {
    await go(t, 'people');
    await t.press('a.pe-person[data-person="c-s-d07"]', 'Mohan Lal 07');
  }
  await sees(t, 'Spoke about the late arrival', 15000, 'the note after a reload');
});

/* CHANGED ON PURPOSE, round 5 returned (the audit's item 6): this check's name said "Save says so once", and it never
 * looked for a note (`void n0`) -- none is said. What says so is the board itself, "Saved by Kishan (Crew) at 12:20",
 * which the audit found enough. The name now says what is checked, and the board's line is checked. */
check('tonight\'s list: "Tick at least one bus" goes with the first tick; Save shows the board with the buses and says on it who saved the list and when; a note, if any, sits on nothing the person needs', async () => {
  const t = D.crew;
  await go(t, 'duty');
  await t.waitFor('!!document.querySelector(".dt-picklist")', 15000, 'tonight\'s first list');
  assert(await t.eval('(function(){ var w = document.querySelector(".dt-why"); return !!w && w.getClientRects().length > 0; })()'), '"Tick at least one bus" is not said before a tick');
  for (const b of ['b-s-01', 'b-s-02', 'b-s-03']) {
    await t.pressEl('(function(){ var i = document.querySelector(\'.dt-tick[data-bus="' + b + '"]\') || document.querySelector(\'.dt-pick [data-bus="' + b + '"]\'); return i ? (i.closest("label") || i) : null; })()', 'the tick of ' + b);
    await sleep(250);
  }
  const why = await t.eval('(function(){ var w = document.querySelector(".dt-why"); return w && w.getClientRects().length > 0 ? w.innerText : ""; })()');
  assert(!why, 'with three buses ticked the Save bar still says ' + JSON.stringify(why));
  await t.press('.dt-save-b', 'Save tonight\'s list');
  await t.waitFor('!!document.querySelector(\'[data-act="seat"][data-bus="b-s-01"]\')', 10000, 'the board with the buses');
  await sleep(300);
  await sees(t, 'Saved by Kishan (Crew) at ', 6000, 'the board saying who saved tonight\'s list and when');
  await noteClear(t, '[data-act="seat"][data-bus="b-s-01"][data-seat="d2"]', 'tonight\'s list saved');
});

check('the Duty board fills the seat that was pressed: Driver 2 is Driver 2, Driver 1 unchanged, on the board and in People, at once and after a reload; then it is emptied', async () => {
  const t = D.crew;
  // The board needs tonight's list; when the check before this one did not leave it saved, it is saved here.
  await go(t, 'duty');
  if (await t.eval('!!document.querySelector(".dt-picklist") && !document.querySelector(\'[data-act="seat"]\')')) {
    for (const b of ['b-s-01', 'b-s-02', 'b-s-03']) {
      await t.pressEl('(function(){ var i = document.querySelector(\'.dt-tick[data-bus="' + b + '"]\'); return i ? (i.closest("label") || i) : null; })()', 'the tick of ' + b);
      await sleep(200);
    }
    await t.press('.dt-save-b', 'Save tonight\'s list');
  }
  await t.waitFor('!!document.querySelector(\'[data-act="seat"][data-bus="b-s-01"]\')', 10000, 'the board');
  const seatRow = (bus, s) => 'document.querySelector(\'[data-act="seat"][data-bus="' + bus + '"][data-seat="' + s + '"]\')';
  const seatText = (bus, s) => t.eval('(function(){ var e = ' + seatRow(bus, s) + '; return e ? e.innerText.replace(/\\s+/g, " ").trim() : null; })()');
  assert(/Ravi Kumar/.test(await seatText('b-s-01', 'd1')), 'Driver 1 is not Ravi Kumar before: ' + await seatText('b-s-01', 'd1'));
  await t.pressFor('[data-act="seat"][data-bus="b-s-01"][data-seat="d2"]', '!!document.querySelector("dialog.ov-sheet[open] .dt-sheet-search")', 'Driver 2 -- empty');
  const title = await t.eval('document.querySelector("dialog.ov-sheet[open] .ov-title").innerText');
  assert(/Driver 2/.test(title), 'the seat sheet is titled ' + JSON.stringify(title));
  await t.pressEl('document.querySelector(\'dialog.ov-sheet[open] .dt-sheet-search\')', 'the name search');
  await t.type('Mohan Lal 05', 60);
  await sleep(400);
  const n0 = (await t.notes()).length;
  const pickRow = await t.eval('(function(){ var e = document.querySelector(\'dialog.ov-sheet[open] .dt-person[data-crew="c-s-d05"]\'); return e ? e.outerHTML.slice(0, 240) : null; })()');
  assert(pickRow, 'Mohan Lal 05 is not offered in the Driver 2 sheet after the search');
  await t.press('dialog.ov-sheet[open] .dt-person[data-crew="c-s-d05"]', 'Mohan Lal 05');
  try { await noteSaid(t, /Driver 2/, n0, 'the seat filled'); } catch (e) {
    const st = await t.eval('JSON.stringify({ sheet: !!document.querySelector("dialog.ov-sheet[open]"), d2: ((' + seatRow('b-s-01', 'd2') + ') || {}).innerText, notes: (window.__dw || {}).toasts,'
      + ' row: (function(){ var e = document.querySelector(\'dialog.ov-sheet[open] .dt-person[data-crew="c-s-d05"]\'); return e ? { dis: e.getAttribute("aria-disabled"), sub: (e.querySelector(".sub") || {}).textContent } : null; })(),'
      + ' at: (function(){ var e = document.querySelector(\'dialog.ov-sheet[open] .dt-person[data-crew="c-s-d05"]\'); if (!e) return null; var r = e.getBoundingClientRect(); var h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h ? h.tagName + "." + h.className : null; })() })');
    fail(e.message + ' | the row pressed: ' + pickRow.slice(0, 120) + ' | after: ' + st + ' | page errors: ' + JSON.stringify(t.errors.slice(-3)));
  }
  await t.waitFor('/Mohan Lal 05/.test((' + seatRow('b-s-01', 'd2') + ' || {}).innerText || "")', 4000, 'Driver 2 showing Mohan Lal 05 at once');
  assert(/Ravi Kumar/.test(await seatText('b-s-01', 'd1')), 'Driver 1 changed: ' + await seatText('b-s-01', 'd1'));
  /* The next thing the person does, while that note is still up: the next seat. Its sheet's buttons are what the note
   * must not lie on (round 3's hand run pressed a note instead of the Issue button under it). */
  await t.pressFor('[data-act="seat"][data-bus="b-s-02"][data-seat="con"]', '!!document.querySelector("dialog.ov-sheet[open] .dt-sheet-search")', 'the conductor seat of RJ14 SV 2002', { wait: false });
  await noteClear(t, 'dialog.ov-sheet[open] .dt-person', 'the next seat sheet, opened under the "seated" note');
  await t.esc(); await sleep(400);
  const person = async (id, re, what) => {
    await go(t, 'people');
    await t.press('a.pe-person[data-person="' + id + '"]', id);
    await t.waitFor('/' + re + '/.test((document.getElementById("app") || document.body).innerText)', 6000, what);
  };
  await person('c-s-d05', 'Seat: RJ14 SV 2001, [Dd]river 2', 'Mohan Lal 05 on RJ14 SV 2001 as Driver 2 in People');
  await person('c-s-ravi', 'Seat: RJ14 SV 2001, [Dd]river 1', 'Ravi Kumar still Driver 1 in People');
  await t.reload();
  await t.waitFor(K.SIGNED_IN(K.idOf('crew')), 20000, 'signed in after the reload');
  await go(t, 'duty');
  await t.waitFor('/Mohan Lal 05/.test((' + seatRow('b-s-01', 'd2') + ' || {}).innerText || "") && /Ravi Kumar/.test((' + seatRow('b-s-01', 'd1') + ' || {}).innerText || "")', 15000, 'both drivers after a reload');
  // Empty Driver 2.
  await t.pressFor('[data-act="seat"][data-bus="b-s-01"][data-seat="d2"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-act="unseat"]\')', 'Driver 2, now filled');
  const n1 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="unseat"]', 'Take Mohan Lal 05 off this seat');
  await noteSaid(t, /empty/i, n1, 'the seat emptied');
  await t.waitFor('!/Mohan Lal 05/.test((' + seatRow('b-s-01', 'd2') + ' || {}).innerText || "")', 4000, 'Driver 2 empty at once');
  assert(/Ravi Kumar/.test(await seatText('b-s-01', 'd1')), 'emptying Driver 2 changed Driver 1: ' + await seatText('b-s-01', 'd1'));
  await person('c-s-d05', 'No bus', 'Mohan Lal 05 on no bus in People');
  await t.reload();
  await t.waitFor(K.SIGNED_IN(K.idOf('crew')), 20000, 'signed in after the reload');
  await person('c-s-d05', 'No bus', 'Mohan Lal 05 on no bus after a reload');
  const srv = await K.srvWait('Mohan Lal 05 off every bus', () => { const r = K.srvRec('drivers', 'c-s-d05'); return r && r.busId == null && r.driverSlot == null ? r : null; });
  void srv;
  const left = await t.eval('(function(){ var i = Sync.info(); return { pending: i.pending, quarantined: i.quarantined }; })()');
  assert(!left.quarantined, 'records the server would not take are left on the device: ' + JSON.stringify(left));
  const log = K.srvRows('dutylog').filter((r) => r.crewId === 'c-s-d05').sort((a, b) => a.at - b.at);
  assert(log.length >= 2 && log[log.length - 1].busId == null && log[log.length - 1].reason === 'seat-taken', 'the duty log for Mohan Lal 05: ' + JSON.stringify(log.map((r) => [r.busId, r.reason])));
});

K.run({ independent: false });
