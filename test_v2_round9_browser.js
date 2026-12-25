/* Garage Saathi v2 -- round 9 (evidence/round9-check/ORDER.md): records that can be changed again, lists that go on,
 * what is accepted and should not be, the gate decision and the driver's page -- in a REAL Chrome against the REAL
 * server, on the records shaped like the garage's own (v2_real_records.js) plus what each check needs (below). Each
 * check is one item's "Proves it"; where the new app writes a record the old app has a screen for, the check signs
 * in to THE OLD APP at /index.html on the same server and reads that screen.
 * Run: node test_v2_round9_browser.js     Exits non-zero on any failure.
 *
 *   1. Item 1, as the owner: an insurance that ran out three days ago is renewed from the bus's page; the bus's page and
 *      the old app's bus page show the new date, the bus is off Attention, and Attention's count falls by one.
 *      CHANGED ON PURPOSE, insurance-tracker (15 Dec 2026): the bus page's Insurance row opens the policy sheet, where
 *      round 9 opened the paper's, and a lapse of 60 days or less is on Attention under Safety, where every paper was
 *      under Papers. What is proved is what round 9 proved, the old app's page with it.
 *   2. Item 3, as the owner: a person on a seat is archived and brought back (his seat and his login as before); a
 *      licence is given a number and an expiry ten days off: his page says it expires in ten days, and the old app's
 *      document sheet shows the same number and day.
 *   3. Item 10, as the supervisor and then the owner: a check the supervisor ran and sent offers him no decision;
 *      the owner holds it with a reason from Attention's row; the server holds the decision (who, when, why); the old
 *      app shows the bus held, with the reason.
 *   4. Item 9, as the supervisor (the storekeeper marks no bill since the small rules, R1): "Mark paid" asks first, naming the supplier and the amount; Cancel writes nothing; Mark
 *      paid writes it; the old app's bills list shows it paid.
 *   5. Item 8, as the supervisor: at the fuel form and at Jobs -> New job card, a reading 2,00,000 km above the last
 *      is asked about with both readings and the day of the last; "Change it" writes nothing; "Save it" writes it; a
 *      lower one at the new-job sheet is refused; the old app's copy holds the reading saved.
 *   6. Item 11 and item 6, as a driver on a login made for this check: Me names his bus and seat; his documents row
 *      and its sheet both say his licence expires in ten days; a report he sends is listed "Sent to the office", and
 *      "Taken up" once the supervisor makes a job from it; with the microphone refused, Speak says so; a check-in is
 *      held until his photo is taken, and with no position it is asked about before it is saved.
 *   7. Item 5, as the owner (the store for the store's two): each capped list's last record is reached by pressing
 *      and found by typing -- Store's Pieces and Bills, Fuel's fills, People, a bus's history, Money's trips.
 *   8. Item 2 (the order gives no "Proves it"; this is the UI spec's): the crew manager has no Garage setup; the
 *      supervisor has, a labour rate of 0 is refused in words, ₹350 is saved; a card's labour is priced at ₹350 an hour
 *      on the new app's card and on the old app's, and the old app's Garage setup shows 350.
 *   9. Item 4 (the UI spec's): the supervisor edits a done card's problem, priority and notes and raises its hours
 *      from 2 to 3; the minus stops at 2 with its reason; the server, the new app's card, the mechanic's card (the
 *      notes) and the old app's card say so; a signed-off card offers no edit.
 *  10. Item 7 (the order's ask: the second box), on a throw-away login made for it: two PINs that differ are refused
 *      under the second box and nothing reaches the server; the same PIN twice is saved, and the old app signs the
 *      login in with it. Both PINs are made at random in this run, typed, and never printed.
 *  11. Found doing item 5: Fuel's Pieces, whose "Show more" the order's lists copy, says how many it brings. On the
 *      start commit (as in the live version) it read "Show  more": a count given to a word in its values was drawn as
 *      nothing once the word list was loaded.
 *
 * EVERY TOUCH IS REAL INPUT (presses and keys, the old app's PIN pad included); the page is only READ from script.
 * The two things a headless browser has no hardware for are given by the browser's own controls, not by the page:
 * the microphone is refused through the browser's permission (Browser.setPermission), and the position is refused
 * the same way, as a phone that says no. ITS and Claude are faked at the server's edge as round 6b's checks fake
 * them; nothing here asks either.
 *
 * RED ON THE COMMIT ROUND 9 STARTED FROM: git -C <worktree> archive 452a921 | tar -x -C <dir>, then from the worktree
 * V2R9_ROOT=<dir> V2R9_KEEPGOING=1 node test_v2_round9_browser.js. Knobs: V2R9_PORT (8973 unless said; never 8766,
 * 8794, 8797, 8798 or 8800-8919), V2R9_ROOT, V2R9_ONLY, V2R9_KEEPGOING, CHROME_BIN, PYTHON. No PIN is printed or kept:
 * the accounts get random PINs when the server starts (v2_browser_kit.js), read only as they are pressed. Every heavy
 * run goes through ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.V2R9_PORT = process.env.V2R9_PORT || '8973';
const RR = require('./v2_real_records.js');
const { R, DAY } = RR;

/* ---------- the records each check needs, beside round 6's ---------- */
const P9 = {
  paperBus: 'b-r9-01', paperReg: 'XX00 RR 0901', paperNo: 'TEST-INS-0901', paperNext: 'TEST-INS-0902',
  seatCrew: 'c-r9-seat', seatName: 'Test Crew Seated', seatBus: R.buses.b2,
  docCrew: 'c-r9-doc', docName: 'Test Crew No Licence', licNo: 'TEST-DL-0909',
  gateCheck: 'gc-r9-01', gateBus: 'b-r9-01',
  drvCrew: 'c-r9-drv', drvName: 'Test Driver Nine', drvBus: R.buses.b2, drvLicNo: 'TEST-DL-0919',
  odoBus: R.buses.b3, odoLast: 400750,
  editCard: 'j-r9-edit', editBus: R.buses.b1, signedCard: 'j-r9-signed',
};
const MORE = `
# ======== test_v2_round9_browser.js ========
# item 1: a bus whose insurance ran out three days ago, as the old app keeps a paper (saveDoc: type, number, expiry, photo).
# It took diesel two days ago: only a bus seen in the last 30 days is warned about (insurance-tracker-owner-answers.md 1).
rec("fuel", "fu-r9-paper", {"busId": "${P9.paperBus}", "litres": 80, "cost": 7360, "odometer": 120000, "full": True,
    "pump": "Test Highway", "at": now - 2 * DAY, "by": "u-sup"}, at=now - 2 * DAY)
rec("buses", "${P9.paperBus}", {"regNo": "${P9.paperReg}", "routeLabel": "Test Route Nine", "status": "active",
    "odometer": 120000, "serviceIntervalKm": 10000,
    "docs": [{"type": "Insurance", "number": "${P9.paperNo}", "expiry": now - 3 * DAY, "photo": PHOTO("${R.photos[2]}")}]})
# item 3: a person on Driver 1 of ${P9.seatBus}, and one with no documents at all
crew("${P9.seatCrew}", "${P9.seatName}", busId="${P9.seatBus}", driverSlot=1)
crew("${P9.docCrew}", "${P9.docName}")
# item 6 and 11: a driver's login of his own, on Driver 2 of ${P9.drvBus}, his licence ten days from running out
make_user("drv9", "${P9.drvName}", "driver")
crew("${P9.drvCrew}", "${P9.drvName}", userId=IDS["drv9"], busId="${P9.drvBus}", driverSlot=2,
     docs={"license": {"number": "${P9.drvLicNo}", "expiry": now + 10 * DAY - HOUR, "photo": "", "at": now - 30 * DAY, "by": "u-owner"}})
# item 5: lists longer than their caps -- 210 pieces and 210 bills (Store's 200), 210 fills (Fuel's 200), 60 cards on one
# bus (its history's 50), 9 trips this month (Money's card shows 6); the last of each named so it can be looked for
for i in range(1, 211):
    rec("components", "cmp-r9-%03d" % i, {"kind": "tyre", "label": "Tyre RL", "serial": "TEST-R9-%03d" % i,
        "busId": "${R.buses.b4}", "position": "RL", "state": "in-service", "history": []})
for i in range(1, 211):
    rec("purchases", "pur-r9-%03d" % i, {"supplier": "Test Supplier %03d" % i, "amount": 1000 + i, "items": "Test item %03d" % i,
        "billNo": "TB-%03d" % i, "lines": [], "paymentStatus": "pending", "paidAt": None, "billPhoto": "",
        "at": now - (i + 5) * HOUR})
for i in range(1, 211):
    rec("fuel", "fu-r9-%03d" % i, {"busId": "${R.buses.b4}", "litres": 50, "cost": 4600, "odometer": None, "full": False,
        "pump": "Test Pump %03d" % i, "at": now - i * 2 * HOUR, "by": "u-sup"}, at=now - i * 2 * HOUR)
for i in range(1, 61):
    rec("jobcards", "j-r9-h%02d" % i, {"busId": "${P9.paperBus}", "problem": "Test history %02d" % i, "priority": "low",
        "status": "done", "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}],
        "enterAt": now - (i + 2) * DAY, "startAt": now - (i + 2) * DAY + HOUR, "completeAt": now - (i + 2) * DAY + 2 * HOUR,
        "closedAt": now - (i + 2) * DAY + 3 * HOUR, "closedBy": "u-sup",
        "beforePhotos": [PHOTO("${R.photos[0]}")], "afterPhotos": [PHOTO("${R.photos[1]}")],
        "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - (i + 2) * DAY})
import datetime as _dt
_m0 = _dt.datetime.fromtimestamp(now / 1000.0)
_month_start = int(_dt.datetime(_m0.year, _m0.month, 1).timestamp() * 1000)
# item 10: tonight's list has the check's bus, so the Gate board lists it
_today = time.strftime("%Y-%m-%d", time.localtime(now / 1000))
rec("nightlist", "nl-" + _today, {"date": _today, "buses": {"${P9.gateBus}": {"running": True}}, "createdAt": now})
for i in range(1, 10):
    t0 = max(_month_start + HOUR, now - i * 3 * HOUR)
    rec("trips", "tr-r9-%d" % i, {"busId": "${R.buses.b1}" if i < 9 else "${P9.paperBus}", "driverId": "${R.crew.lic}",
        "startedAt": t0, "closedAt": t0 + HOUR, "status": "closed", "allowance": 1000, "fromTo": "",
        "expenses": [{"id": "e-r9-%d" % i, "amount": 100 * i, "cat": "food", "mode": "cash"}]})
# item 2: a crew manager's login, who is shown no Garage setup
make_user("cm9", "Test Crew Manager Nine", "crewmanager")
# item 4: a card done an hour ago with two hours on it, waiting for its second signature (the history cards' shape)
rec("jobcards", "${P9.editCard}", {"busId": "${P9.editBus}", "problem": "Test fault: door rattles", "priority": "low",
    "status": "done", "reportedBy": "u-sup", "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": "Body"}],
    "enterAt": now - DAY, "startAt": now - DAY + HOUR, "completeAt": now - HOUR, "closedAt": now - HOUR, "closedBy": "u-m1",
    "labourHours": 2, "notes": "", "beforePhotos": [PHOTO("${R.photos[0]}")], "afterPhotos": [PHOTO("${R.photos[1]}")],
    "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - DAY}, at=now - HOUR)
# item 7: a throw-away login whose PIN the check changes
make_user("pin9", "Test Pin Nine", "mechanic")
# item 4: a card signed off -- written closed here and signed off by the supervisor after the push (AFTER9): the server refuses a
# card that arrives signed off without having been closed (v2_real_records' two signed-off cards are refused so)
SIGNED = {"busId": "${P9.editBus}", "problem": "Test fault: signed off already", "priority": "low", "status": "done",
          "reportedBy": "u-sup", "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": "Body"}],
          "enterAt": now - 3 * DAY, "startAt": now - 3 * DAY + HOUR, "completeAt": now - 2 * DAY, "closedAt": now - 2 * DAY,
          "closedBy": "u-m1", "labourHours": 1, "notes": "", "beforePhotos": [PHOTO("${R.photos[0]}")],
          "afterPhotos": [PHOTO("${R.photos[1]}")], "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - 3 * DAY}
rec("jobcards", "${P9.signedCard}", SIGNED, at=now - 2 * DAY)
`;
/* Item 10: a check the SUPERVISOR ran and sent, written as the server keeps it (a decision is the server's, so is who
 * ran a check: it comes from the token, which is why this is written here and not pushed as the owner). */
const AFTER9 = `
c = S.db()
gc = {"id": "${P9.gateCheck}", "busId": "${P9.gateBus}", "regNo": "${P9.paperReg}", "driverId": "${P9.seatCrew}",
      "driverName": "${P9.seatName}", "userId": "u-sup", "startedAt": now - 2 * HOUR, "sentAt": now - HOUR,
      "date": time.strftime("%Y-%m-%d", time.localtime(now / 1000)), "selfie": PHOTO("${R.photos[3]}"),
      "status": "awaiting", "items": {k: {"ok": True, "photo": PHOTO("${R.photos[0]}") if k in ("ac", "blankets", "cabin") else "", "note": ""}
                                     for k in ("ac", "blankets", "cabin", "charging", "water", "tyres", "fuel", "papers", "safety", "uniform")},
      "updatedAt": now - HOUR}
gc["items"]["tyres"] = {"ok": False, "photo": "", "note": "Test: front left bald"}
rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
S._upsert_record(c, "gatechecks", gc["id"], gc, now, rev)
c.commit()
c.close()
# item 4: the closed card signed off by the supervisor: the fixture's push, made as the owner, is the close as the server
# counts it, and the server takes a second signature only from somebody else ("you closed this job")
_sup = row("u-sup")
signed = dict(SIGNED, id="${P9.signedCard}", status="verified", verifiedBy="u-sup", verifiedAt=now - DAY, updatedAt=now)
sres = S.push([{"store": "jobcards", "id": "${P9.signedCard}", "data": signed, "updatedAt": now}],
              {"id": _sup[0], "name": _sup[1], "role": _sup[2]})
assert not sres.get("refused"), "the signed-off card was refused: %r" % (sres.get("refused"),)
`;
const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2R9', tag: 'r9', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store', 'u-m1'],
                fixture: RR.FIXTURE + MORE, after: RR.AFTER + AFTER9 });
const { check, device, signIn, go, sleep, assert } = K;
const J = JSON.stringify;
// The kit's assert is a plain assert(cond, msg); an equality says both values when it fails.
const eq = (a, b, msg) => assert(a === b, msg + ' (' + J(a) + ', not ' + J(b) + ')');

const live = (r) => r && !r._deleted;
const squash = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
const present = (sel) => '!!document.querySelector(' + J(sel) + ')';
// The bus's own page is on screen (its route and its id), whatever the page draws on it.
const onBus = (busId) => '(function(){ var c = window.Router && Router.current(); return !!(c && c.id === "buses" && c.params && c.params.busId === ' + J(busId) + '); })()';
const sheetOpen = (sel) => '!!document.querySelector("dialog.ov-sheet[open] ' + sel.replace(/"/g, '\\"') + '")';
const askOpen = '!!document.querySelector("dialog.ov-confirm[open]")';
async function askText(t) { return squash(await t.eval('(document.querySelector("dialog.ov-confirm[open] .ov-body") || document.querySelector("dialog.ov-confirm[open]") || {}).innerText || ""')); }
async function answer(t, yes, what) {
  await t.waitFor(askOpen, 8000, 'the question: ' + what);
  await t.press('dialog.ov-confirm[open] ' + (yes ? '.ov-yes' : '.ov-no'), (yes ? 'yes: ' : 'no: ') + what);
  await t.waitFor('!' + askOpen, 6000, 'the question closed');
}
// The day `days` from now as a date box takes it from the keyboard here (en-IN: day, month, year), and the same day
// as the server will keep it from that box (its UTC midnight) and as words.
function dayAhead(days) {
  const d = new Date(Date.now() + days * DAY);
  const dd = String(d.getDate()).padStart(2, '0'), mm = String(d.getMonth() + 1).padStart(2, '0'), yy = String(d.getFullYear());
  return { keys: dd + mm + yy, iso: yy + '-' + mm + '-' + dd, utc: Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()), d: d };
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ---------- the new app: one device per login ---------- */
const D = {};
const LOGINS = { own: ['owner', () => 'u-owner'], sup: ['supervisor', () => 'u-sup'], st: ['store', () => 'u-store'],
                 drv: ['driver', () => K.idOf('drv9')], mech: ['mechanic', () => 'u-m1'], cm: ['crewmanager', () => K.idOf('cm9')],
                 pin: ['mechanic', () => K.idOf('pin9')] };
async function dev(key) {
  if (D[key]) { await closeAll(D[key]); return D[key]; }
  const t = await device(key);
  await signIn(t, LOGINS[key][0], LOGINS[key][1]());
  D[key] = t;
  return t;
}
async function closeAll(t) {
  for (let i = 0; i < 6; i++) {
    const open = await t.eval('!!document.querySelector("dialog[open]")').catch(() => false);
    if (!open) return;
    // A question open: the sheet's own "Close without saving?" is answered Close (its yes); any other (a far reading's
    // "Save it anyway?", no position's "Save this without it?") is answered no, so that tidying up writes nothing.
    const q = await t.eval('(function(){ var d = document.querySelector("dialog.ov-confirm[open]"); return d ? d.innerText : null; })()').catch(() => null);
    if (q !== null) await t.press('dialog.ov-confirm[open] ' + (/Close without saving\?/.test(q) ? '.ov-yes' : '.ov-no'), /Close without saving\?/.test(q) ? 'Close, without saving' : 'no');
    else await t.esc();
    await sleep(400);
  }
}
// A device's copy read again from the server (its sync), and the screen drawn from it.
// A driver's app is Me alone, with no nav bar to press (the kit's go() looks for one): he is on Me once signed in.
// The bus list's search box emptied by real keys, then the letters typed: the box keeps what an earlier check typed.
async function searchBus(t, letters) {
  await t.pressEl('document.querySelector("[data-bs-find]")', 'the bus search');
  await t.key('End', 'End', 35);
  const had = await t.eval('String(document.querySelector("[data-bs-find]").value || "").length');
  for (let i = 0; i < had; i++) await t.key('Backspace', 'Backspace', 8);
  await t.type(letters, 40);
}
async function toMe(t) {
  if (await t.eval('!!(window.Router && Router.current() && Router.current().id === "me")')) return;
  await go(t, 'me');
}
async function fresh(t) {
  await t.eval('(window.Sync && Sync.kick && Sync.kick(), true)');
  await t.waitFor(K.SYNCED, 60000, 'the copy synced');
  await sleep(600);
}

/* ---------- the old app, signed in through its own screens ---------- */
const OLD = {};
async function oldApp(key, role, uid) {
  if (OLD[key]) return OLD[key];
  const t = await device('v1' + key);
  await K.oldSignIn(t, role, uid);
  OLD[key] = t;
  return t;
}
async function oldHas(t, expr, what) { await t.waitFor('(function(){ try { return !!(' + expr + '); } catch (e) { return false; } })()', 180000, what); }
async function oldNav(t, nav, ready, what) {
  await t.pressFor('.bottomnav [data-nav="' + nav + '"]', ready, what);
  await sleep(600);
}
async function oldText(t) { return squash(await t.eval('document.body.innerText')); }

/* =====================================================================================================
 * 1. ITEM 1: a paper renewed
 * ===================================================================================================== */
async function safetyCount(t) {
  await go(t, 'attention');
  await t.waitFor(present('[data-act="filter"][data-f="safety"]'), 15000, 'Attention');
  await t.waitFor('/\\d/.test(document.querySelector(\'[data-act="filter"][data-f="safety"]\').innerText)', 20000, 'the Safety count');
  await t.press('[data-act="filter"][data-f="safety"]', 'Safety');
  await sleep(800);
  const tab = squash(await t.eval('document.querySelector(\'[data-act="filter"][data-f="safety"]\').innerText'));
  const rows = squash(await t.eval('Array.prototype.map.call(document.querySelectorAll(\'[data-act="go"]\'), function(r){ return r.innerText; }).join(" | ")'));
  return { n: Number((tab.match(/\d+/) || ['NaN'])[0]), rows: rows };
}
check('1. item 1: an insurance that ran out is renewed from the bus\'s page; the bus and the old app show the new date, it is off Attention, and the count falls by one', async () => {
  const own = await dev('own');
  const before = await safetyCount(own);
  assert(before.rows.indexOf(P9.paperReg + ' — Insurance') >= 0 && /Insurance expired 3 days ago/.test(before.rows), 'Attention\'s Safety does not list the insurance that ran out: ' + before.rows.slice(0, 300));
  // A year on from the day it ran out, which is what Renew works out: the day after it, to a year less a day later.
  const ran = new Date((K.srvRec('buses', P9.paperBus).docs[0] || {}).expiry), d = new Date(ran.getFullYear() + 1, ran.getMonth(), ran.getDate());
  const two = (n) => String(n).padStart(2, '0');
  const next = { d: d, iso: d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()), utc: Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) };
  await go(own, 'buses');
  await searchBus(own, P9.paperReg.slice(-4));
  await own.pressFor('a.bs-row[data-bs-open="' + P9.paperBus + '"]', onBus(P9.paperBus), 'the bus');
  // The heading is set in capitals by the Saathi design (innerText follows text-transform), so the word is matched either way.
  await own.waitFor(onBus(P9.paperBus) + ' && /papers/i.test(document.getElementById("app").innerText)', 10000, 'the bus\'s page');
  assert(await own.eval(present('[data-act="busPaper"][data-bs-type="bsPaperIns"]')), 'the bus\'s page offers no way to change its Insurance');
  await own.press('[data-act="busPaper"][data-bs-type="bsPaperIns"]', 'Insurance');
  await own.waitFor(sheetOpen('[data-sheet="policy"][data-bus="' + P9.paperBus + '"] [data-po="poRenew"]'), 6000, 'the policy sheet, with Renew');
  await own.press('dialog.ov-sheet[open] [data-po="poRenew"]', 'Renew');
  await own.waitFor(sheetOpen('form[data-po-form="renew"] [data-po-f="number"]'), 6000, 'the Renew sheet');
  await own.pressEl('document.querySelector("dialog.ov-sheet[open] form[data-po-form=\\"renew\\"] [data-po-f=\\"number\\"]")', 'the new policy number');
  await own.type(P9.paperNext, 40);
  eq(await own.eval('document.querySelector("dialog.ov-sheet[open] [data-po-f=\\"expiry\\"]").value'), next.iso, 'Renew did not work out the day it runs to');
  await own.press('dialog.ov-sheet[open] [data-po="poRenewSave"]', 'Save the new policy');
  await K.srvWait('the paper renewed on the server', () => {
    const b = K.srvRec('buses', P9.paperBus);
    return b && (b.docs || []).some((p) => p.type === 'Insurance' && p.number === P9.paperNext && !p.removedAt && Math.abs(Number(p.expiry) - next.utc) < DAY);
  }, 30000);
  const pol = await K.srvWait('the policy on the server', () => K.srvRec('policies', 'po-' + P9.paperBus + '-' + next.iso), 30000);
  eq(pol.number, P9.paperNext, 'the policy record has another number');
  await closeAll(own);
  const words = next.d.getDate() + ' ' + next.d.toLocaleDateString('en-IN', { month: 'long' }) + ' ' + next.d.getFullYear();
  await own.waitFor('document.getElementById("app").innerText.indexOf(' + J(words) + ') >= 0', 10000, 'the bus\'s page with ' + words);
  const after = await safetyCount(own);
  eq(after.n, before.n - 1, 'Attention\'s Safety count did not fall by one: ' + before.n + ' then ' + after.n);
  assert(after.rows.indexOf(P9.paperReg + ' — Insurance') < 0, 'the renewed insurance is still on Attention: ' + after.rows.slice(0, 300));
  // The old app's bus page: its Fleet, the bus, the paper with its new date (fmtDate: two-digit day, short month, two-digit year).
  const o = await oldApp('own', 'owner', 'u-owner');
  await oldHas(o, '(S.cache.buses || []).some(function(b){ return b.id === ' + J(P9.paperBus) + ' && (b.docs || []).some(function(p){ return p.type === "Insurance" && Math.abs(Number(p.expiry) - ' + next.utc + ') < 86400000; }); })', 'the old app holds the new date');
  await oldNav(o, 'fleet', present('#fleet-list .vcard[data-bus="' + P9.paperBus + '"]'), 'the old app\'s Fleet');
  await o.press('#fleet-list .vcard[data-bus="' + P9.paperBus + '"]', 'the bus on the old app');
  const v1 = String(next.d.getDate()).padStart(2, '0') + ' ' + MON[next.d.getMonth()] + ' ' + String(next.d.getFullYear()).slice(2);
  await o.waitFor('document.body.innerText.indexOf(' + J(v1) + ') >= 0', 10000, 'the old app\'s bus page with ' + v1);
});

/* =====================================================================================================
 * 2. ITEM 3: a crew member's record
 * ===================================================================================================== */
async function openPerson(t, name, id) {
  await go(t, 'people');
  await t.pressEl('document.querySelector(".pe-find input")', 'Find a person');
  await t.type(name, 30);
  await t.pressFor('.pe-person[data-person="' + id + '"]', 'window.Router && Router.current() && Router.current().params && Router.current().params.id === ' + J(id), name);
  await sleep(500);
}
check('2. item 3: a person on a seat is archived and brought back to it; a licence takes a number and an expiry: his page and the old app\'s sheet say so', async () => {
  const own = await dev('own');
  const id = P9.seatCrew;
  await openPerson(own, P9.seatName, id);
  await own.press('[data-act="peArchive"][data-person="' + id + '"]', 'Archive this record');
  await K.srvWait('archived on the server', () => (K.srvRec('drivers', id) || {}).status === 'archived', 30000);
  const a = K.srvRec('drivers', id);
  eq(a.busId, P9.seatBus, 'archiving took his bus off the record');
  assert(K.srvRows('dutylog').some((r) => live(r) && r.crewId === id && r.reason === 'archived'), 'no duty row for the seat he left');
  await own.waitFor(present('[data-act="peRestore"][data-person="' + id + '"]'), 10000, 'Bring back');
  await own.press('[data-act="peRestore"][data-person="' + id + '"]', 'Bring back');
  await K.srvWait('back on the server', () => { const d = K.srvRec('drivers', id) || {}; return d.status === 'active' && d.busId === P9.seatBus && d.driverSlot === 1; }, 30000);
  assert(K.srvRows('dutylog').some((r) => live(r) && r.crewId === id && r.reason === 'assign' && r.busId === P9.seatBus), 'not put back in his seat through the Duty board\'s writer');
  // A licence for somebody with none: its number, its expiry ten days off, and its photo (a new document needs one).
  const doc = P9.docCrew, exp = dayAhead(10);
  await openPerson(own, P9.docName, doc);
  await own.press('[data-act="peDocAdd"][data-person="' + doc + '"]', 'Add a document');
  await own.waitFor(sheetOpen('#pe-doc-num'), 6000, 'the document sheet with its number');
  await own.photo('document.querySelector("dialog.ov-sheet[open] .photo-add")', K.pic(), 'the licence\'s photo');
  await own.pressEl('document.querySelector("dialog.ov-sheet[open] #pe-doc-num")', 'the number');
  await own.type(P9.licNo, 30);
  await own.pressEl('document.querySelector("dialog.ov-sheet[open] #pe-doc-exp")', 'the expiry');
  await own.type(exp.keys, 80);
  await sleep(2500);                                  // the photo is made small and sent first
  await own.press('dialog.ov-sheet[open] [data-act="peDocSave"]', 'Save document');
  await K.srvWait('the licence on the server', () => { const l = ((K.srvRec('drivers', doc) || {}).docs || {}).license; return l && l.number === P9.licNo && l.expiry === exp.utc; }, 30000);
  const left = Math.ceil((exp.utc - Date.now()) / DAY);
  await own.waitFor('document.getElementById("app").innerText.indexOf("Expires in ' + left + ' days") >= 0', 10000, 'his page saying it expires in ' + left + ' days');
  // The old app's document sheet: the same number and day.
  const o = await oldApp('own', 'owner', 'u-owner');
  await oldHas(o, '(S.cache.drivers || []).some(function(d){ return d.id === ' + J(doc) + ' && d.docs && d.docs.license && d.docs.license.number === ' + J(P9.licNo) + '; })', 'the old app holds the licence');
  await o.eval('(window.push ? push({ name: "driverdocs", id: ' + J(doc) + ' }) : null, true)');
  await o.pressFor('[data-act="driverDoc"][data-driver="' + doc + '"][data-key="license"]', present('#doc-num'), 'the old app\'s licence sheet');
  eq(await o.eval('document.getElementById("doc-num").value'), P9.licNo, 'the old app\'s sheet has another number');
  eq(await o.eval('document.getElementById("doc-exp").value'), exp.iso, 'the old app\'s sheet has another day');
});

/* =====================================================================================================
 * 3. ITEM 10: the gate decision
 * ===================================================================================================== */
check('3. item 10: a check the supervisor ran and sent offers him no decision; the owner holds it with a reason from Attention; the server and the old app say held', async () => {
  const id = P9.gateCheck;
  // The supervisor: no row of his own on Attention (the server's rule), and on the Gate round's panel no Go, no Hold.
  const sup = await dev('sup');
  await go(sup, 'attention');
  await sup.waitFor(present('.att-tabs'), 15000, 'Attention');
  // Attention keeps the filter last chosen (check 1 leaves the owner's on Papers): every row is under All.
  await sup.press('[data-act="filter"][data-f="all"]', '[sup] All');
  await sleep(800);
  // An Attention row's id is "<kind>:<its record's id>" (attention.js row()): asked by its record's id, whatever the kind.
  const rowOf = '[data-act="go"][data-i$=":' + id + '"]';
  assert(!(await sup.eval(present(rowOf))), '[sup] his own check is on his Attention');
  await go(sup, 'gate');
  await sup.pressFor('[data-act="open"][data-bus="' + P9.gateBus + '"]', present('[data-act="close"]'), 'the bus on the Gate board');
  await sup.waitFor('document.getElementById("app").innerText.indexOf("You ran this check") >= 0', 10000, '[sup] the panel says who decides');
  assert(!(await sup.eval(present('[data-act="go"]') + ' || ' + present('[data-act="hold"]'))), '[sup] the runner is offered the decision');
  // The owner, from Attention's row: the panel on that check, Hold, a reason, Hold.
  const own = await dev('own');
  await go(own, 'attention');
  await own.waitFor(present('.att-tabs'), 15000, '[own] Attention');
  await own.press('[data-act="filter"][data-f="all"]', '[own] All');
  await own.waitFor(present(rowOf), 20000, '[own] the row for the check');
  const rowText = squash(await own.eval('document.querySelector(' + J(rowOf) + ').innerText'));
  await own.press(rowOf, 'the row');
  await own.waitFor(present('[data-act="close"]'), 15000, '[own] the check\'s panel');
  await sleep(600);
  assert(await own.eval(present('[data-act="hold"]')), '[own] the check\'s panel offers no Go or Hold: ' + squash(await own.eval('document.getElementById("app").innerText')).slice(0, 300));
  assert(/waits for go or hold/.test(rowText), '[own] the row does not say the check waits: ' + rowText);
  await own.press('[data-act="hold"]', 'Hold');
  await own.waitFor(sheetOpen('[data-gc-reason]'), 6000, 'the reason');
  await own.pressEl('document.querySelector("dialog.ov-sheet[open] [data-gc-reason]")', 'the reason box');
  await own.type('Test: tyre to be changed first', 30);
  await own.press('dialog.ov-sheet[open] [data-act="decideSave"]', 'Hold, in the sheet');
  await K.srvWait('the decision on the server', () => { const g = K.srvRec('gatechecks', id); return g && g.status === 'held'; }, 30000);
  const g = K.srvRec('gatechecks', id);
  assert(g.decision && g.decision.reason === 'Test: tyre to be changed first' && g.decision.by === 'u-owner' && g.decision.verdict === 'hold'
         && typeof g.decision.at === 'number', 'the server does not hold who, when and why: ' + J(g.decision));
  assert(g.items.tyres && g.items.tyres.note === 'Test: front left bald', 'the decision changed the check');
  // The old app's check: held, with the reason.
  const o = await oldApp('own', 'owner', 'u-owner');
  await oldHas(o, '(S.cache.gatechecks || []).some(function(c){ return c.id === ' + J(id) + ' && c.status === "held"; })', 'the old app holds the decision');
  await o.eval('(window.push ? push({ name: "gate", id: ' + J(id) + ' }) : null, true)');
  await o.waitFor('document.body.innerText.indexOf("Test: tyre to be changed first") >= 0', 10000, 'the old app\'s check page with the reason');
  const txt = await oldText(o);
  assert(/Office says hold/.test(txt), 'the old app\'s check does not say held: ' + txt.slice(0, 400));
});

/* =====================================================================================================
 * 4. ITEM 9: Mark paid
 * ===================================================================================================== */
check('4. item 9: "Mark paid" asks first, naming the supplier and the amount; Cancel writes nothing; Mark paid writes it; the old app shows it paid', async () => {
  const id = R.bill;
  const st = await dev('sup');
  await go(st, 'store');
  await st.pressFor('[data-tab="bills"]', present('[data-act="stOpenBill"][data-bill="' + id + '"]'), 'Bills, with the bill');
  await st.press('[data-act="stOpenBill"][data-bill="' + id + '"]', 'the bill');
  await st.waitFor(sheetOpen('[data-act="stMarkPaid"]'), 6000, 'the bill sheet');
  await st.press('dialog.ov-sheet[open] [data-act="stMarkPaid"]', 'Mark paid');
  await st.waitFor(askOpen, 6000, 'the question');
  const q = await askText(st);
  assert(/Mark the bill from Test Motors, ₹2,450, paid\?/.test(q), 'the question does not name the supplier and the amount: ' + q);
  await answer(st, false, 'Cancel');
  await sleep(1500);
  eq((K.srvRec('purchases', id) || {}).paymentStatus, 'pending', 'Cancel wrote the payment');
  await st.press('dialog.ov-sheet[open] [data-act="stMarkPaid"]', 'Mark paid again');
  await answer(st, true, 'Mark paid');
  await K.srvWait('the payment on the server', () => (K.srvRec('purchases', id) || {}).paymentStatus === 'paid', 30000);
  const o = await oldApp('own', 'owner', 'u-owner');
  await oldHas(o, '(S.cache.purchases || []).some(function(p){ return p.id === ' + J(id) + ' && p.paymentStatus === "paid"; })', 'the old app holds the payment');
  await o.eval('(window.push ? push({ name: "purchases" }) : null, true)');
  await o.waitFor('document.body.innerText.indexOf("Test Motors") >= 0', 10000, 'the old app\'s bills');
  const row = squash(await o.eval('(function(){ var all = document.querySelectorAll(".li, .row, .card"); for (var i = 0; i < all.length; i++) { if (all[i].innerText.indexOf("Test Motors") >= 0 && all[i].innerText.length < 300) return all[i].innerText; } return ""; })()'));
  assert(/\bpaid\b/.test(row) && !/Mark paid/.test(row), 'the old app\'s bill does not say paid: ' + row);
});

/* =====================================================================================================
 * 5. ITEM 8: a reading far above the last
 * ===================================================================================================== */
check('5. item 8: a reading 2,00,000 km above the last is asked about, with both readings and the day, at the fuel form and the new job card; a lower one is refused', async () => {
  const bus = P9.odoBus, reg = R.regs.b3, far = P9.odoLast + 200000;
  const sup = await dev('sup');
  const fills0 = K.srvRows('fuel').filter((f) => live(f) && f.busId === bus).length;
  // The fuel form: the bus, its litres and rupees, a full tank, the far reading.
  await go(sup, 'fuel');
  await sup.pressFor('[data-act="ftLog"][data-kind="fuel"]', sheetOpen('.ft-find input'), 'Log diesel');
  await sup.pressEl('document.querySelector("dialog.ov-sheet[open] .ft-find input")', 'Find the bus');
  await sup.type(reg.slice(-4), 40);
  await sup.press('dialog.ov-sheet[open] .ft-bus-r[value="' + bus + '"]', 'the bus');
  await sleep(300);
  await sup.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"litres\\"]")', '200', 'the litres');
  await sup.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"cost\\"]")', '18400', 'the rupees');
  await sup.choose('document.querySelector("dialog.ov-sheet[open] [data-field=\\"full\\"]")', 'Full', 'Full tank');
  await sup.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"odometer\\"]")', String(far), 'the reading');
  await sup.press('dialog.ov-sheet[open] [data-act="ftSaveFill"]', 'Save');
  await sup.waitFor(askOpen, 6000, 'the question');
  const q = await askText(sup);
  assert(/This reading, 6,00,750 km, is 2,00,000 km more than the last one, 4,00,750 km on \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\. Save it anyway\?/.test(q),
         'the fuel form\'s question: ' + q);
  await answer(sup, false, 'Change it');
  await sleep(1500);
  eq(K.srvRows('fuel').filter((f) => live(f) && f.busId === bus).length, fills0, '"Change it" wrote the fill');
  assert(await sup.eval('document.activeElement === document.querySelector("dialog.ov-sheet[open] [data-field=\\"odometer\\"]")'), '"Change it" did not put the cursor in the reading');
  await sup.press('dialog.ov-sheet[open] [data-act="ftSaveFill"]', 'Save again');
  await answer(sup, true, 'Save it');
  await K.srvWait('the fill on the server', () => K.srvRows('fuel').some((f) => live(f) && f.busId === bus && f.odometer === far), 30000);
  await closeAll(sup);
  // Jobs -> New job card: the bus, a fault, a reading below the bus's last: refused, nothing written.
  const cards0 = K.srvRows('jobcards').filter(live).length;
  await go(sup, 'jobs');
  await sup.pressFor('[data-act="jobNew"]', sheetOpen('[data-sheet="newjob"]'), 'New job card');
  await sleep(800);                                  // the bus's fills are read as the sheet opens
  await sup.pressEl('document.querySelector(\'dialog.ov-sheet[open] [data-picker="jbBus"] [data-pk-q]\')', 'the bus box');
  await sup.type(reg.slice(-4), 40);
  await sup.press('dialog.ov-sheet[open] [data-picker="jbBus"] .pk-row[data-pk-id="' + bus + '"]', 'the bus');
  await sup.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"problem\\"]")', 'Test: brake noise', 'the fault');
  await sup.fill('document.querySelector("dialog.ov-sheet[open] [data-field=\\"odometer\\"]")', '390000', 'a lower reading');
  await sup.press('dialog.ov-sheet[open] [data-act="jobNewSave"]', 'Save');
  await sleep(1500);
  const said = (await sup.notes()).join(' | ');
  assert(/Lower than the last reading, 6,00,750 km/.test(said), 'a lower reading was not refused in words: ' + said);
  eq(K.srvRows('jobcards').filter(live).length, cards0, 'a card with a lower reading was written');
  // ...and far above it: asked.
  await sup.eval('(function(){ var f = document.querySelector("dialog.ov-sheet[open] [data-field=\\"odometer\\"]"); f.focus(); f.select(); return true; })()');
  await sup.type(String(far + 300000), 30);
  await sup.press('dialog.ov-sheet[open] [data-act="jobNewSave"]', 'Save');
  await sup.waitFor(askOpen, 6000, 'the question at the new card');
  assert(/than the last one, 6,00,750 km on/.test(await askText(sup)), 'the new card\'s question: ' + (await askText(sup)));
  await answer(sup, false, 'Change it');
  await closeAll(sup);
  // The old app's copy holds the reading the fuel form saved.
  const o = await oldApp('sup', 'supervisor', 'u-sup');
  await oldHas(o, '(S.cache.fuel || []).some(function(f){ return f.busId === ' + J(bus) + ' && f.odometer === ' + far + '; })', 'the old app holds the fill');
});

/* =====================================================================================================
 * 6. ITEMS 11 and 6: the driver's page, and his check-in
 * ===================================================================================================== */
check('6. items 11 and 6: his bus and seat, his licence alike in the row and the sheet, his report taken up, Speak refused, a check-in that needs its photo', async () => {
  const drv = await dev('drv');
  await toMe(drv);
  await drv.waitFor('document.getElementById("app").innerText.indexOf("My bus: ' + R.regs.b2 + '") >= 0', 15000, 'his bus');
  const page = squash(await drv.text());
  assert(/My bus: XX00 RR 0102 Driver 2/.test(page), 'his seat is not named under his bus: ' + page.slice(0, 300));
  assert(/Driving licence expires in 10 days/.test(page), 'the row does not say his licence expires: ' + page.slice(0, 500));
  await drv.pressFor('[data-act="meDocs"]', sheetOpen('.v2row'), 'Your documents');
  const docs = squash(await drv.sheet());
  assert(/Driving licence On your record · Expires in 10 days/.test(docs) && !/No documents on your record/.test(docs), 'the sheet and the row disagree: ' + docs);
  await closeAll(drv);
  // His report: sent, listed, and taken up once the supervisor makes a job from it.
  await drv.press('[data-act="meReport"]', 'Something is wrong with my bus');
  await drv.waitFor(sheetOpen('#me-what'), 6000, 'the report sheet');
  await drv.choose('document.querySelector("dialog.ov-sheet[open] #me-area")', 'Body', 'the area');
  await drv.pressEl('document.querySelector("dialog.ov-sheet[open] #me-what")', 'what is wrong');
  await drv.type('Test: wiper does not move', 30);
  // Speak with the microphone refused (the browser's own permission, as a phone that says no).
  if (await drv.eval(present('dialog.ov-sheet[open] [data-act="meSpeak"]'))) {
    await drv.send('Browser.setPermission', { permission: { name: 'audioCapture' }, setting: 'denied', origin: drv.origin }).catch(() => null);
    await drv.press('dialog.ov-sheet[open] [data-act="meSpeak"]', 'Speak');
    await drv.waitFor('!!(document.querySelector("dialog.ov-sheet[open] [data-me-speak]") || {}).textContent', 10000, 'what Speak says');
    const said = squash(await drv.eval('document.querySelector("dialog.ov-sheet[open] [data-me-speak]").textContent'));
    assert(/did not allow the microphone|Speaking did not work/.test(said), 'Speak said: ' + said);
  } else {
    console.log('    (this browser has no speech recogniser: Speak is absent, as the screen draws it then; its words are checked in test_v2_me.js)');
  }
  await drv.press('dialog.ov-sheet[open] [data-act="meSend"]', 'Send');
  await K.srvWait('his report on the server', () => K.srvRows('driverreports').some((r) => live(r) && r.problem === 'Test: wiper does not move'), 30000);
  const rep = K.srvRows('driverreports').filter((r) => live(r) && r.problem === 'Test: wiper does not move')[0];
  await drv.waitFor('document.getElementById("app").innerText.indexOf("Sent to the office") >= 0', 15000, 'his report listed as sent');
  const sup = await dev('sup');
  await go(sup, 'buses');
  await searchBus(sup, R.regs.b2.slice(-4));
  await sup.pressFor('a.bs-row[data-bs-open="' + P9.drvBus + '"]', present('[data-act="busMakeJob"][data-bs-report="' + rep.id + '"]'), 'the bus with his report');
  await sup.press('[data-act="busMakeJob"][data-bs-report="' + rep.id + '"]', 'Make a job');
  await sup.waitFor(sheetOpen('[data-act="busJobSave"]'), 6000, 'the job sheet');
  await sup.press('dialog.ov-sheet[open] [data-act="busJobSave"]', 'Make the job');
  await K.srvWait('the report taken up on the server', () => { const r = K.srvRec('driverreports', rep.id); return r && r.jobId; }, 30000);
  await fresh(drv);
  await toMe(drv);
  await drv.waitFor('document.getElementById("app").innerText.indexOf("Taken up: a job is made") >= 0', 30000, 'his report taken up');
  // Check in: held until his photo; with the position refused, asked before it is saved.
  const att0 = K.srvRows('attendance').filter((a) => live(a) && a.userId === K.idOf('drv9')).length;
  await drv.press('[data-act="meCheck"]', 'Check in');
  await drv.waitFor(sheetOpen('[data-act="meCheckSave"]'), 6000, 'the check-in sheet');
  assert(await drv.eval('!!document.querySelector(\'dialog.ov-sheet[open] input[type="file"][capture="user"]\')'), 'the photo does not ask for the front camera');
  eq(await drv.eval('document.querySelector(\'dialog.ov-sheet[open] [data-act="meCheckSave"]\').getAttribute("aria-disabled")'), 'true', 'Check in is pressable before the photo');
  await drv.press('dialog.ov-sheet[open] [data-act="meCheckSave"]', 'Check in, with no photo', { wait: false });
  await sleep(1200);
  await drv.photo('document.querySelector("dialog.ov-sheet[open] .photo-add")', K.pic(), 'his photo');
  await drv.waitFor('document.querySelector(\'dialog.ov-sheet[open] [data-act="meCheckSave"]\').getAttribute("aria-disabled") !== "true"', 10000, 'Check in once the photo is in');
  await drv.send('Emulation.setGeolocationOverride', {});                // no position: what a phone that says no gives
  await drv.press('dialog.ov-sheet[open] [data-act="meCheckSave"]', 'Check in');
  await drv.waitFor(askOpen, 15000, 'the question with no position');
  assert(/Your location could not be found\. Save this without it\?/.test(await askText(drv)), 'the question: ' + (await askText(drv)));
  await answer(drv, false, 'Cancel');
  await sleep(1500);
  eq(K.srvRows('attendance').filter((a) => live(a) && a.userId === K.idOf('drv9')).length, att0, 'a check-in was saved without a photo or after Cancel');
  await drv.press('dialog.ov-sheet[open] [data-act="meCheckSave"]', 'Check in again');
  await answer(drv, true, 'Save without it');
  await K.srvWait('the check-in on the server', () => K.srvRows('attendance').some((a) => live(a) && a.userId === K.idOf('drv9') && a.flagged === true && a.lat === null && a.selfie), 30000);
});

/* =====================================================================================================
 * 7. ITEM 5: every capped list has a way to the rest
 * ===================================================================================================== */
// Press a list's "Show more" until it is gone; then every row's text. Each time, the button says how many it brings
// ("Show 200 more"): a count given to a word in its values read "Show  more" once the word list was loaded (round 9).
async function toTheEnd(t, more, rows, what) {
  for (let i = 0; i < 20; i++) {
    if (!(await t.eval(present(more)))) break;
    const label = squash(await t.eval('document.querySelector(' + J(more) + ').textContent'));
    assert(/^Show [0-9,]+ more$/.test(label), what + ': the button reads "' + label + '"');
    const n = await t.eval('document.querySelectorAll(' + J(rows) + ').length');
    await t.press(more, 'Show more, ' + what);
    await t.waitFor('document.querySelectorAll(' + J(rows) + ').length > ' + n, 8000, 'more rows, ' + what);
  }
  assert(!(await t.eval(present(more))), what + ': still a "Show more" after twenty presses');
  return t.eval('Array.prototype.map.call(document.querySelectorAll(' + J(rows) + '), function(r){ return r.innerText.replace(/\\s+/g, " ").trim(); })');
}
// The box's words replaced with `words` by real keys; then the texts of the rows the list holds.
async function findBy(t, box, words, rows, what) {
  await t.pressEl('document.querySelector(' + J(box) + ')', 'the search, ' + what);
  await t.key('End', 'End', 35);
  const had = await t.eval('String(document.querySelector(' + J(box) + ').value || "").length');
  for (let i = 0; i < had; i++) await t.key('Backspace', 'Backspace', 8);
  if (words) await t.type(words, 30);
  await sleep(1200);
  return t.eval('Array.prototype.map.call(document.querySelectorAll(' + J(rows) + '), function(r){ return r.innerText.replace(/\\s+/g, " ").trim(); })');
}
// Exactly one row found, and it is the one asked for.
function one(found, re, what) {
  assert(found.length === 1 && re.test(found[0]), what + ' finds ' + found.length + ' row(s): ' + found.slice(0, 3).join(' | ').slice(0, 300));
}
check('7. item 5: each capped list\'s last record is reached by pressing and found by typing: Store\'s Pieces and Bills, Fuel\'s fills, People, a bus\'s history, Money\'s trips', async () => {
  // Store, Pieces: all 210 test pieces reached by pressing; the oldest found alone by its number.
  const st = await dev('st');
  await go(st, 'store');
  await st.pressFor('[data-tab="pieces"]', present('a[data-open-piece]'), 'Pieces');
  let rows = await toTheEnd(st, '[data-act="stListMore"][data-list="pieces"]', 'a[data-open-piece]', 'Pieces');
  const tp = rows.filter((x) => /TEST-R9-\d{3}/.test(x)).length;
  assert(tp === 210, 'Store\'s Pieces: ' + tp + ' of the 210 test pieces reached by pressing (' + rows.length + ' rows drawn)');
  one(await findBy(st, '[data-field="stSearch"]', 'TEST-R9-210', 'a[data-open-piece]', 'Pieces'), /TEST-R9-210/, 'Store\'s Pieces: "TEST-R9-210"');
  await findBy(st, '[data-field="stSearch"]', '', 'a[data-open-piece]', 'Pieces, the box emptied');
  // Store, Bills: all 210 test bills reached; found alone by bill number, by supplier and by what was bought.
  await st.pressFor('[data-tab="bills"]', present('[data-act="stOpenBill"]'), 'Bills');
  rows = await toTheEnd(st, '[data-act="stListMore"][data-list="bills"]', '[data-act="stOpenBill"]', 'Bills');
  const tb = rows.filter((x) => /Test Supplier \d{3}/.test(x)).length;
  assert(tb === 210, 'Store\'s Bills: ' + tb + ' of the 210 test bills reached by pressing (' + rows.length + ' rows drawn)');
  one(await findBy(st, '[data-field="stSearch"]', 'TB-210', '[data-act="stOpenBill"]', 'Bills'), /Test Supplier 210/, 'Store\'s Bills: the bill number "TB-210"');
  one(await findBy(st, '[data-field="stSearch"]', 'Test Supplier 209', '[data-act="stOpenBill"]', 'Bills'), /Test Supplier 209/, 'Store\'s Bills: the supplier "Test Supplier 209"');
  one(await findBy(st, '[data-field="stSearch"]', 'Test item 208', '[data-act="stOpenBill"]', 'Bills'), /Test Supplier 208/, 'Store\'s Bills: what was bought, "Test item 208"');
  await findBy(st, '[data-field="stSearch"]', '', '[data-act="stOpenBill"]', 'Bills, the box emptied');
  // Fuel's fills: all 210 test fills reached; the oldest found alone by its pump.
  const sup = await dev('sup');
  await go(sup, 'fuel');
  await sup.waitFor(present('.ft-fill'), 15000, 'the fills');
  rows = await toTheEnd(sup, '[data-act="ftFillsMore"]', '.ft-fill', 'fills');
  const tf = rows.filter((x) => /Test Pump \d{3}/.test(x)).length;
  assert(tf === 210, 'Fuel\'s fills: ' + tf + ' of the 210 test fills reached by pressing (' + rows.length + ' rows drawn)');
  one(await findBy(sup, '[data-ft-fillfind]', 'Test Pump 210', '.ft-fill', 'fills'), /Test Pump 210/, 'Fuel\'s fills: "Test Pump 210"');
  // People: past the first 200, the person whose name sorts last is reached, and found alone by name.
  const own = await dev('own');
  await go(own, 'people');
  await own.waitFor(present('.pe-person'), 15000, 'People');
  rows = await toTheEnd(own, '[data-act="peMore"]', '.pe-person', 'People');
  assert(rows.length > 200 && rows.some((x) => x.indexOf(R.lateName) >= 0), 'People: ' + rows.length + ' rows drawn, ' + R.lateName + (rows.some((x) => x.indexOf(R.lateName) >= 0) ? ' among them' : ' not among them'));
  one(await findBy(own, '.pe-find input', R.lateName, '.pe-person', 'People'), new RegExp(R.lateName), 'People: "' + R.lateName + '"');
  // A bus's history: all 60 of its cards reached by pressing; the oldest found alone by its words.
  await go(own, 'buses');
  await searchBus(own, P9.paperReg.slice(-4));
  await own.pressFor('a.bs-row[data-bs-open="' + P9.paperBus + '"]', onBus(P9.paperBus), 'the bus');
  await own.waitFor(onBus(P9.paperBus) + ' && /Test history/.test(document.getElementById("app").innerText)', 10000, 'the bus\'s history');
  assert(await own.eval(present('[data-bs-history]')), 'the bus\'s page has no history list to go on with');
  rows = await toTheEnd(own, '[data-act="busHistoryMore"]', '[data-bs-history] .v2row', 'the bus\'s history');
  const th = rows.filter((x) => /Test history \d{2}/.test(x)).length;
  assert(th === 60, 'the bus\'s history: ' + th + ' of its 60 cards reached by pressing');
  one(await findBy(own, '[data-bs-histfind]', 'history 60', '[data-bs-history] .v2row', 'the history'), /Test history 60/, 'the bus\'s history: "history 60"');
  // Money's trips: "All trips" opens every trip of the period; "Find a bus" finds that bus's trip alone.
  await go(own, 'money');
  await own.pressFor('[data-act="moAllTrips"]', present('[data-mo-trips]'), 'All trips');
  const trips = squash(await own.eval('document.querySelector("[data-mo-trips]").innerText'));
  assert(trips.indexOf(P9.paperReg) >= 0, 'All trips does not reach the period\'s last trip: ' + trips.slice(0, 300));
  one(await findBy(own, '[data-mo-tripfind]', P9.paperReg.slice(-4), '[data-mo-trips] .v2row', 'trips'), new RegExp(P9.paperReg), 'Money\'s trips: "' + P9.paperReg.slice(-4) + '"');
});

/* =====================================================================================================
 * 8. ITEM 2: the garage's settings
 * ===================================================================================================== */
// Every letter in a box taken out with real keys (End, then Backspace as many times as it holds letters).
async function emptyBox(t, expr, what) {
  await t.pressEl(expr, what);
  await t.key('End', 'End', 35);
  const had = await t.eval('String((' + expr + ').value || "").length');
  for (let i = 0; i < had; i++) await t.key('Backspace', 'Backspace', 8);
}
const RATE_BOX = 'document.querySelector(\'dialog.ov-sheet[open] [data-sheet="mesetup"] [data-g="labourRate"]\')';
check('8. item 2: no Garage setup for the crew manager; the supervisor\'s refuses a rate of 0 and saves ₹350; the new app\'s card, the old app\'s card and its Garage setup price labour at 350', async () => {
  // The old app first, signed in before the rate changes: a device opened after it keeps its own first-run ₹250 (round
  // 8's finding, the old app's: its pull takes the server's copy only when that is newer than its own seed).
  const o = await oldApp('own', 'owner', 'u-owner');
  const g0 = K.srvRec('meta', 'garage') || {};
  console.log('    (the server\'s labour rate as this check starts: ' + J(g0.labourRate) + ', the location ' + (g0.locSet ? 'set' : 'not set') + ')');
  // The crew manager: no row.
  const cm = await dev('cm');
  await go(cm, 'me');
  await cm.waitFor(present('[data-act="mePin"]'), 15000, '[cm] Me');
  assert(!(await cm.eval(present('[data-act="meSetup"]'))), '[cm] the crew manager is offered Garage setup');
  // The supervisor: the sheet; 0 refused in words; 350 saved.
  const sup = await dev('sup');
  await go(sup, 'me');
  await sup.pressFor('[data-act="meSetup"]', sheetOpen('[data-sheet="mesetup"]'), '[sup] Garage setup');
  await emptyBox(sup, RATE_BOX, 'the labour rate');
  await sup.type('0', 40);
  await sleep(500);
  const why = squash(await sup.eval('document.querySelector(\'dialog.ov-sheet[open] [data-g-why]\').textContent'));
  assert(/The labour rate must be more than 0\./.test(why), 'a rate of 0 is not refused in words: ' + why);
  eq(await sup.eval('document.querySelector(\'dialog.ov-sheet[open] [data-act="meSetupSave"]\').getAttribute("aria-disabled")'), 'true', 'Save can be pressed with a rate of 0');
  await emptyBox(sup, RATE_BOX, 'the labour rate');
  await sup.type('350', 40);
  await sleep(400);
  await sup.press('dialog.ov-sheet[open] [data-act="meSetupSave"]', 'Save');
  await K.srvWait('the rate on the server', () => (K.srvRec('meta', 'garage') || {}).labourRate === 350, 30000);
  const g1 = K.srvRec('meta', 'garage');
  ['name', 'biz', 'radiusM', 'lateCutoff', 'lat', 'lng', 'locSet'].forEach((k) => {
    eq(J(g1[k]), J(g0[k]), 'saving the rate changed the garage\'s ' + k);
  });
  await closeAll(sup);
  // The new app's card: four hours at ₹350.
  await fresh(sup);
  await go(sup, 'jobs');
  await sup.pressFor('[data-filter="done"]', present('.jb-list [data-card="' + R.cards.done + '"]'), 'Completed, with the done card');
  await sup.press('.jb-list [data-card="' + R.cards.done + '"]', 'the done card');
  await sup.waitFor(present('[data-cost="labour"]'), 10000, 'the card\'s cost');
  const lab = squash(await sup.eval('document.querySelector(\'[data-cost="labour"]\').innerText'));
  assert(/Labour \(4 hr\)/.test(lab) && /₹1,400/.test(lab), 'the new app\'s card does not price 4 hours at ₹350: ' + lab);
  // The old app: its copy, its card, its Garage setup.
  await oldHas(o, 'S.cache.garage && S.cache.garage.labourRate === 350', 'the old app holds the new rate');
  await o.eval('(window.push ? push({ name: "jobs", id: ' + J(R.cards.done) + ' }) : null, true)');
  await o.waitFor('document.body.innerText.indexOf("Labour (4 hr)") >= 0', 10000, 'the old app\'s card with its labour');
  const v1 = squash(await o.eval('(function(){ var r = Array.prototype.filter.call(document.querySelectorAll(".row"), function(x){ return x.innerText.indexOf("Labour (4 hr)") >= 0; })[0]; return r ? r.innerText : ""; })()'));
  assert(/₹\s?1,400/.test(v1), 'the old app\'s card does not price 4 hours at ₹350: ' + v1);
  await o.eval('(window.push ? push({ name: "me" }) : null, true)');
  await o.pressFor('[data-act="openSetup"]', present('#f-grate'), 'the old app\'s Garage setup');
  eq(await o.eval('document.getElementById("f-grate").value'), '350', 'the old app\'s Garage setup shows another rate');
  await o.press('.sheetwrap [data-act="closeSheet"]', 'close the old app\'s Garage setup').catch(() => null);
});

/* =====================================================================================================
 * 9. ITEM 4: a job card after it is made
 * ===================================================================================================== */
check('9. item 4: the supervisor edits a done card (problem, priority, notes, hours 2 to 3; the minus stops at 2); the server, both apps\' cards and the mechanic\'s say so; a signed-off card has no edit', async () => {
  const id = P9.editCard;
  const sup = await dev('sup');
  await go(sup, 'jobs');
  await sup.pressFor('[data-filter="done"]', present('.jb-list [data-card="' + id + '"]'), 'Completed, with the card');
  await sup.press('.jb-list [data-card="' + id + '"]', 'the card');
  await sup.pressFor('[data-act="jobEdit"]', sheetOpen('[data-sheet="editcard"]'), 'Edit the card');
  const S9 = 'dialog.ov-sheet[open] [data-sheet="editcard"] ';
  // The minus stops at the card's two hours, and says why.
  eq(await sup.eval('document.querySelector(' + J(S9 + '[data-act="jobHoursLess"]') + ').getAttribute("aria-disabled")'), 'true', 'the minus goes below the card\'s hours');
  const floor = squash(await sup.eval('(document.querySelector(' + J(S9 + '[data-hours-floor]') + ') || {}).textContent || ""'));
  assert(/Hours can only be raised: the card holds 2\./.test(floor), 'the minus does not say why it stops: ' + floor);
  await sup.press(S9 + '[data-act="jobHoursLess"]', 'the minus, at the floor', { wait: false });
  await sleep(300);
  assert(/\b2\b/.test(squash(await sup.eval('document.querySelector(' + J(S9 + '.jc-hours') + ').textContent'))), 'the minus went below 2');
  // The problem, the priority, the notes, and two halves of an hour more.
  await emptyBox(sup, 'document.querySelector(' + J(S9 + '[data-field="problem"]') + ')', 'the problem');
  await sup.type('Test fault: door rattles at speed', 25);
  await sup.choose('document.querySelector(' + J(S9 + '[data-field="priority"]') + ')', 'H', 'High priority');
  await sup.pressEl('document.querySelector(' + J(S9 + '[data-field="notes"]') + ')', 'the notes');
  await sup.type('Test note: check the hinge first', 25);
  await sup.press(S9 + '[data-act="jobHoursMore"]', 'half an hour more');
  await sup.press(S9 + '[data-act="jobHoursMore"]', 'half an hour more');
  await sup.press(S9 + '[data-act="jobEditSave"]', 'Save');
  await K.srvWait('the edit on the server', () => { const c = K.srvRec('jobcards', id) || {}; return c.problem === 'Test fault: door rattles at speed' && c.notes === 'Test note: check the hinge first'; }, 30000);
  const c = K.srvRec('jobcards', id);
  eq(c.priority, 'high', 'the priority on the server');
  eq(c.labourHours, 3, 'the hours on the server');
  eq(c.status, 'done', 'the edit changed the card\'s state');
  // The new app's card.
  await sup.waitFor('document.querySelector(".jc") && document.querySelector(".jc").innerText.indexOf("Test fault: door rattles at speed") >= 0', 10000, 'the card with its new problem');
  const card = squash(await sup.eval('document.querySelector(".jc").innerText'));
  assert(/Notes Test note: check the hinge first/.test(card), 'the new app\'s card does not draw the notes: ' + card.slice(0, 400));
  assert(/Labour \(3 hr\)/.test(card), 'the new app\'s card does not say 3 hours: ' + card.slice(0, 600));
  // The mechanic's card: the notes are drawn for him too.
  const mech = await dev('mech');
  await go(mech, 'jobs');
  await mech.pressFor('[data-filter="done"]', present('.jb-list [data-card="' + id + '"]'), '[mech] Completed, with the card');
  await mech.press('.jb-list [data-card="' + id + '"]', '[mech] the card');
  await mech.waitFor('document.querySelector(".jc") && document.querySelector(".jc").innerText.indexOf("Test note: check the hinge first") >= 0', 15000, '[mech] the notes on his card');
  // A signed-off card offers no edit.
  await go(sup, 'jobs');
  await sup.pressFor('[data-filter="done"]', present('.jb-list [data-card="' + P9.signedCard + '"]'), 'Completed, with a signed-off card');
  await sup.press('.jb-list [data-card="' + P9.signedCard + '"]', 'the signed-off card');
  await sup.waitFor('window.Router && Router.current() && Router.current().id === "jobcard" && !!document.querySelector(".jc")', 10000, 'the signed-off card open');
  await sleep(500);
  assert(!(await sup.eval(present('[data-act="jobEdit"]'))), 'a signed-off card offers Edit');
  // The old app's card.
  const o = await oldApp('own', 'owner', 'u-owner');
  await oldHas(o, '(S.cache.jobs || []).some(function(j){ return j.id === ' + J(id) + ' && j.notes === "Test note: check the hinge first" && j.labourHours === 3; })', 'the old app holds the edit');
  await o.eval('(window.push ? push({ name: "jobs", id: ' + J(id) + ' }) : null, true)');
  await o.waitFor('document.body.innerText.indexOf("Test fault: door rattles at speed") >= 0', 10000, 'the old app\'s card with the new problem');
  const v1 = await oldText(o);
  assert(/Test note: check the hinge first/.test(v1), 'the old app\'s card does not show the notes');
  assert(/Labour \(3 hr\)/.test(v1), 'the old app\'s card does not say 3 hours');
  assert(/\bHigh\b/i.test(v1), 'the old app\'s card does not say high priority: ' + v1.slice(0, 400));
});

/* =====================================================================================================
 * 10. ITEM 7: "Change my PIN", two boxes
 * ===================================================================================================== */
// A PIN for a throw-away login, made here at random: four digits, not all one digit (the kit's own rule), and not the
// one the login has. Never printed: an assertion that fails names the boxes, not what is in them.
function randomPin(not) {
  const crypto = require('crypto');
  for (;;) {
    const p = String(crypto.randomInt(0, 10000)).padStart(4, '0');
    if (new Set(p).size > 1 && not.indexOf(p) < 0) return p;
  }
}
const pinHash = (uid) => { const r = K.sql('SELECT pin_hash FROM users WHERE id=?', [uid])[0]; return r ? r[0] : null; };
check('10. item 7: two PINs that differ are refused under the second box and nothing is sent; the same PIN twice is saved and signs the login in to the old app', async () => {
  const uid = K.idOf('pin9');
  const t = await dev('pin');
  await go(t, 'me');
  await t.pressFor('[data-act="mePin"]', sheetOpen('#me-pin'), 'Change my PIN');
  assert(await t.eval(present('dialog.ov-sheet[open] #me-pin2')), 'there is no second box, Confirm PIN');
  const a = randomPin([K.pinOf(uid)]), b = randomPin([K.pinOf(uid), a]);
  const h0 = pinHash(uid);
  // The first box asks for the PIN they use now (saathi-next-small-rules-ui.md 3): a phone left lying open is no way to a new one.
  await t.pressEl('document.querySelector("dialog.ov-sheet[open] #me-pin-now")', 'The PIN you use now');
  await t.type(K.pinOf(uid), 60);
  await t.pressEl('document.querySelector("dialog.ov-sheet[open] #me-pin")', 'New PIN');
  await t.type(a, 60);
  await t.pressEl('document.querySelector("dialog.ov-sheet[open] #me-pin2")', 'Confirm PIN');
  await t.type(b, 60);
  await t.press('dialog.ov-sheet[open] [data-act="mePinSave"]', 'Change my PIN, the two different');
  await t.waitFor('(function(){ var e = document.querySelector(\'dialog.ov-sheet[open] [data-err="me-pin2"]\'); return !!e && !e.hidden && e.textContent.length > 0; })()', 6000, 'the words under the second box');
  const said = squash(await t.eval('document.querySelector(\'dialog.ov-sheet[open] [data-err="me-pin2"]\').textContent'));
  assert(/The two PINs are not the same\./.test(said), 'the second box does not say the two differ');
  eq(await t.eval('document.getElementById("me-pin2").getAttribute("aria-invalid")'), 'true', 'the second box is not marked wrong');
  await sleep(2000);
  assert(pinHash(uid) === h0, 'two PINs that differ changed the login\'s PIN on the server');
  // The same PIN in the second box: saved.
  await emptyBox(t, 'document.querySelector("dialog.ov-sheet[open] #me-pin2")', 'Confirm PIN');
  await t.type(a, 60);
  await t.press('dialog.ov-sheet[open] [data-act="mePinSave"]', 'Change my PIN, the two the same');
  await K.srvWait('the new PIN on the server', () => pinHash(uid) !== h0, 30000);
  // The old app, on a device that has never been signed in, signs the login in with it.
  const v1 = await device('v1pin9');
  await K.oldSignIn(v1, 'mechanic', uid, { pin: () => a });
});

/* =====================================================================================================
 * 11. FOUND DOING ITEM 5: a "Show more" says how many (Fuel's Pieces, there before this round)
 * ===================================================================================================== */
check('11. found doing item 5: Fuel\'s Pieces says "Show {n} more" with its number, and reaches the last piece', async () => {
  const sup = await dev('sup');
  await go(sup, 'fuel');
  await sup.pressFor('[data-act="ftTab"][data-tab="pieces"]', present('.ft-piece'), 'Pieces');
  await sup.waitFor(present('[data-act="ftPiecesMore"]'), 15000, 'Pieces past its 200');
  await toTheEnd(sup, '[data-act="ftPiecesMore"]', '.ft-piece', 'Fuel\'s Pieces');
});

K.run();
