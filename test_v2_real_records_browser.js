/* Garage Saathi v2 -- round 6, "three months of real records, shown right", in a REAL Chrome against the REAL server
 * (evidence/round6-check/ORDER.md, "The goal" and items 0 to 11), on records shaped like the garage's own:
 * v2_real_records.js (R, FIXTURE, AFTER), plus the few this file adds below so that every count can be pressed.
 * Run: node test_v2_real_records_browser.js     Exits non-zero on any failure.
 *
 *    1. Section 7's row: archived crew are not in People's current list; R.cards.ver (verified, no startAt) reads as
 *       signed off with no running clock; its old photos load; the owner's "Repair cost, 30 days" shows a figure and,
 *       under it, "Not complete" and what it left out.
 *    2. Item 1: Jobs, Completed: no row reads "Not started"; R.cards.ver opens signed off, with its dates, no clock; as
 *       a mechanic (u-m2) a closed card has no start control.
 *    3. Items 2 and 3: R.cards.hours (two old-style before photos, two after) shows them, Close does not ask for photos
 *       it has, Close opens the labour hours sheet, and its Close closes the card with the hours on the server.
 *    4. Item 3, the costs: the owner's tile is the sum of what could be read, "Not complete", what it left out; R.buses.b3
 *       (one unpriced part issue) still shows its other costs; Money's total for the same days is the same figure.
 *    5. Item 4: archived people are under their own filter only; R.lateName (past row 200) is found by typing it.
 *    6. Item 5: R.crew.lic's millisecond expiry reads "expires in 10 days" on its row and in its sheet; R.aadhaar shows its
 *       last four digits until pressed.
 *    7. Item 6: Fuel, R.buses.b3 chosen and a reading typed: the last reading, the run since, this tank's km/l and the
 *       bus's usual km/l, agreeing with the Mileage tab.
 *    8. Item 7: R.bill shows its supplier, amount and what was bought; "No bill number" only as a detail.
 *    9. Item 8: a bus page's "Next service" is the reading at which service falls due, overdue or not.
 *   10. Item 9: the driver u-d1 reads his coaching note as its three parts, never "[object Object]".
 *   11. Item 10: the owner deletes R.cards.del (2 of R.parts.pad issued, ledger row l-r-5): the stock is back up by 2 on
 *       the server, with a ledger row saying why.
 *   12. Item 11: every count on Today ("See all (n)") and on Attention (its tabs), in the six logins with a menu, pressed:
 *       the rows that open are as many as the count.
 *
 * EVERY TOUCH IS REAL INPUT (mouse presses, keys); the page is only READ from script. The server's database is read
 * read-only to see what reached it.
 *
 * RED ON THE COMMIT ROUND 6 STARTED FROM: git -C <worktree> archive e736253 | tar -x -C <dir>, then from the worktree
 * V2REAL_ROOT=<dir> V2REAL_KEEPGOING=1 node test_v2_real_records_browser.js (this file, the kit and v2_real_records.js
 * come from the worktree; the server and the app from <dir>). Knobs: V2REAL_PORT (8966 unless said: the old app's photo
 * addresses carry the port, so it must be known before the server starts; never 8766, never 8800-8919), V2REAL_ROOT,
 * V2REAL_ONLY, V2REAL_KEEPGOING, CHROME_BIN, PYTHON. No PIN is printed or kept: the accounts get random PINs when the
 * server starts (v2_browser_kit.js). Every heavy run goes through ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.V2REAL_PORT = process.env.V2REAL_PORT || '8966';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const { R, DAY, HOUR } = RR;

/* ---------- the records ----------
 * TWO THINGS IN v2_real_records.js THE SERVER DOES NOT TAKE AS WRITTEN, made right here and said at the start of a run
 * (so the records reach the server the way the old app's would; nothing in the checks is loosened by it):
 *  (a) GET /uploads/ serves only the names the server gives an upload, 32 hex characters (_UPLOAD_NAME,
 *      sync_server.py:5246), and an old photo's address is one of those. A fixture photo name that is not one is given
 *      one here, the same every run; the address stays a plain string. Without it every old photo is a 404.
 *  (b) The kit sends every record in ONE write, as the owner. The old app made a signed-off card in two -- the close
 *      (confirmCloseJob, app.js:9231-9256: done, closedAt; the server stamps closedBy from the closer's token) and the
 *      sign-off by somebody else (app.js:9298-9299; the server stamps verifiedBy and verifiedAt) -- and the server
 *      refuses the one-write shortcut ("a job must be closed before it can be signed off"). A verified card refused for
 *      that alone is sent again after the push as those two writes: the close by the supervisor at its closedAt, the
 *      sign-off by the owner at its verifiedAt (the server's clock set to each moment), through the server's own push. */
const UPLOAD_NAME = /^[0-9a-f]{32}\.(jpg|png|pdf)$/;
const SERVED = {};
const RENAMED = [];
let BASE_FIXTURE = RR.FIXTURE, BASE_AFTER = RR.AFTER;
for (const n of R.photos) {
  if (UPLOAD_NAME.test(n)) { SERVED[n] = n; continue; }
  const hex = crypto.createHash('md5').update('round6 ' + n).digest('hex') + '.png';
  SERVED[n] = hex;
  RENAMED.push(n + ' -> ' + hex);
  BASE_FIXTURE = BASE_FIXTURE.split(n).join(hex);
  BASE_AFTER = BASE_AFTER.split(n).join(hex);
}
const PH = R.photos.map((n) => SERVED[n]);          // before 1, before 2, after 1, after 2
/* An upload on this server's disk opens only for somebody signed in (22 Dec 2026), shown by a cookie of the host the app
 * is on. Each device here is on a host of its own (<tag>.localhost) and v2_real_records.js names 127.0.0.1, which the
 * cookie never reaches: the old app, which asks at the address the record holds, is given the address on its own host. */
const HOSTED = 'PHOTO = lambda name: "http://127.0.0.1:%d/uploads/%s" % (port, name)';
if (BASE_FIXTURE.indexOf(HOSTED) < 0) throw new Error('v2_real_records.js no longer writes its photo addresses as this file expects');
BASE_FIXTURE = BASE_FIXTURE.replace(HOSTED, 'PHOTO = lambda name: "/uploads/%s" % name');

/* THIS FILE'S OWN RECORDS (round 6, item 11): what makes each count on Today and Attention more than one, so a press can
 * show whether the rows it opens are the rows it counted. Everything invented, as in v2_real_records.js; beside each
 * record, the line that writes that shape. Python, run in the test server after v2_real_records.js's FIXTURE. */
const MORE = `
# ======== test_v2_real_records_browser.js: its own records (round 6, item 11) ========
B1, B2, B3, B4 = "${R.buses.b1}", "${R.buses.b2}", "${R.buses.b3}", "${R.buses.b4}"
TODAY = time.strftime("%Y-%m-%d", time.gmtime(time.time() + 19800))   # the garage's day, as v2/night.js dayKey (IST)
make_user("crew", "Test Crew Manager", "crewmanager")      # the two logins with a menu the demo set has nobody for
make_user("office", "Test Office", "office")

# Tonight's buses. Only the new app keeps a night list: v2/night.js setRunning (:112-118) writes id nl-<IST day>, date
# (the server's guard checks it against the id), buses {busId: {running}}, createdAt.
rec("nightlist", "nl-" + TODAY, {"date": TODAY, "createdAt": now,
    "buses": {B1: {"running": True}, B2: {"running": True}, B3: {"running": True}}})

# Crew in their seats as the old app seats them: _takeSeat (app.js:11610-11628, from saveAssignDriver :12108-12114) sets
# busId and, for a driver, driverSlot; crewRole is the crew bank's (:1738). B1 has Driver 1 and a conductor. B2 has a
# driver with no seat number (a record from before _takeSeat wrote driverSlot: the old app's driverSeats seats him
# first, duty.js:104-127) and a second driver in seat 2, and no conductor. B3 nobody: two of tonight's buses still need
# somebody. B4 does not run tonight and has its Driver 1, who is free tonight.
crew("c-x-seat-d1", "Test Seat Driver One", busId=B1, driverSlot=1)
crew("c-x-seat-con", "Test Seat Conductor One", crewRole="conductor", busId=B1)
crew("c-x-seat-d2", "Test Seat Driver Two", busId=B2)
crew("c-x-seat-d2b", "Test Seat Driver Two B", busId=B2, driverSlot=2)
crew("c-x-seat-d4", "Test Seat Driver Four", busId=B4, driverSlot=1)
# Each seating as the old app logs it: putCrew (app.js:1808-1816) writes Duty.dutyRow (duty.js:20-36) -- id dl-<at in
# base 36>-<crew>-<4 random>, at, crewId, crewName, role, busId, regNo, reason assign, by, updatedAt.
def r6_b36(n):
    s = ""
    while n:
        n, r = divmod(n, 36)
        s = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + s
    return s or "0"
for cid, nm, role, bus, reg, ago in (("c-x-seat-d1", "Test Seat Driver One", "driver", B1, "${R.regs.b1}", 9),
                                     ("c-x-seat-con", "Test Seat Conductor One", "conductor", B1, "${R.regs.b1}", 9),
                                     ("c-x-seat-d2", "Test Seat Driver Two", "driver", B2, "${R.regs.b2}", 8),
                                     ("c-x-seat-d2b", "Test Seat Driver Two B", "driver", B2, "${R.regs.b2}", 4),
                                     ("c-x-seat-d4", "Test Seat Driver Four", "driver", B4, "${R.regs.b4}", 7)):
    at = now - ago * DAY
    rec("dutylog", "dl-%s-%s-r6xx" % (r6_b36(at), cid), {"at": at, "crewId": cid, "crewName": nm, "role": role,
        "busId": bus, "regNo": reg, "reason": "assign", "by": "u-owner"}, at=at)

# A fill earlier in the year than the last six months (Money's year, check 13 (d)): the old app's fill (app.js:8407-8412),
# on 15 January, when this year has six months before the trend's own (a run from July on).
r6_lt = time.localtime(now / 1000)
if r6_lt.tm_mon >= 7:
    r6_jan = int(time.mktime((r6_lt.tm_year, 1, 15, 12, 0, 0, 0, 0, -1)) * 1000)
    rec("fuel", "fu-x-jan", {"busId": B4, "litres": 180, "cost": 180 * 92, "odometer": 61500, "full": True,
        "pump": "Test Pump Highway", "at": r6_jan, "by": "u-sup"}, at=r6_jan)

# A second crew paper running out (Attention, Papers): the old app's document entry, saveDriverDoc (app.js:11349-11356:
# number, expiry in milliseconds, photo, at, by), a police verification twenty days from now.
crew("c-x-police", "Test Crew Police Paper", crewRole="conductor",
     docs={"police": {"number": "TEST-PV-0001", "expiry": now + 20 * DAY, "photo": "", "at": now - 30 * DAY, "by": "u-owner"}})
# A second licence saved the same way, ten days away, on a name that sorts first: R.crew.lic sorts past row 200, where
# only the round-6 search reaches it, so this one shows the expiry reading on its own in every version (item 5).
crew("c-x-lic-early", "Test Aa Licence Ten",
     docs={"license": {"number": "TEST-DL-0002", "expiry": now + 10 * DAY - HOUR, "photo": "", "at": now - 30 * DAY, "by": "u-owner"}})

# Two cards the supervisor closes after the push (AFTER below), waiting for somebody else's sign-off: made as the old
# app makes a card (app.js:6232-6245, the card() helper above), photos as plain addresses (app.js:8956-8958).
card("j-x-wait-1", B4, "Test fault: mirror loose", "in-progress", 3, assignees=[{"userId": "u-m1", "task": "Body"}],
     assignedTo="u-m1", beforePhotos=[PHOTO("${PH[0]}")], afterPhotos=[PHOTO("${PH[2]}")])
card("j-x-wait-2", B2, "Test fault: door seal torn", "in-progress", 4, assignees=[{"userId": "u-m2", "task": "Body"}],
     assignedTo="u-m2", beforePhotos=[PHOTO("${PH[1]}")], afterPhotos=[PHOTO("${PH[3]}")])
WAIT_CLOSE = [("j-x-wait-1", 2, 1.5), ("j-x-wait-2", 3, 2)]          # (card, days ago it was closed, labour hours)

# Two cards waiting for a part: the old app's request, saveRequestPart (app.js:9172-9175: id, partId, partName, qty,
# status requested, by, at).
card("j-x-ask-1", B2, "Test fault: clutch slipping", "in-progress", 2,
     assignees=[{"userId": "u-m1", "task": "Gearbox"}, {"userId": "u-m2", "task": "Gearbox"}], assignedTo="u-m1",
     beforePhotos=[PHOTO("${PH[0]}")],
     partRequests=[{"id": "pr-x-1", "partId": "${R.parts.belt}", "partName": "Test Fan Belt", "qty": 1,
                    "status": "requested", "by": "u-m1", "at": now - DAY}])
card("j-x-ask-2", B4, "Test fault: radiator leak", "in-progress", 1, assignees=[{"userId": "u-m2", "task": "Engine"}],
     assignedTo="u-m2",
     partRequests=[{"id": "pr-x-2", "partId": "p-x-low-2", "partName": "Test Air Filter", "qty": 1,
                    "status": "requested", "by": "u-m2", "at": now - 5 * HOUR}])

# Two parts at or under their reorder level: the old app's new part (app.js:6474-6479: name, partNo, category, unit,
# unitCost, reorderLevel, qty, supplier, warrantyMonths, lifeMonths).
for pid, nm, pn, qty, lvl, cost in (("p-x-low-1", "Test Wiper Blade", "TWB-04", 1, 4, 150),
                                    ("p-x-low-2", "Test Air Filter", "TAF-05", 2, 3, 700)):
    rec("parts", pid, {"name": nm, "partNo": pn, "category": "Test", "unit": "pc", "unitCost": cost, "reorderLevel": lvl,
                       "qty": qty, "supplier": "", "warrantyMonths": 0, "lifeMonths": 0})

# Two drivers' reports nobody has answered (Attention, Safety): the old app's report (app.js:12206).
rec("driverreports", "dr-x-1", {"driverId": "c-x-seat-d1", "busId": B1, "category": "Brakes",
    "problem": "Test report: brakes pull to the left", "photo": "", "at": now - 5 * HOUR, "status": "open",
    "jobId": None, "resolvedAt": None})
rec("driverreports", "dr-x-2", {"driverId": "c-x-seat-d2", "busId": B2, "category": "AC",
    "problem": "Test report: AC not cooling", "photo": "", "at": now - 30 * HOUR, "status": "open",
    "jobId": None, "resolvedAt": None})

# Two supplier bills unpaid for more than 30 days (Attention, Money): the old app's bill (app.js:6624-6628).
rec("purchases", "pur-x-old-1", {"supplier": "Test Tyres", "vendorId": None, "amount": 18400,
    "items": "Test Tyre 10.00-20 x2", "lines": [], "paymentStatus": "pending", "paidAt": None, "billPhoto": "",
    "at": now - 41 * DAY})
rec("purchases", "pur-x-old-2", {"supplier": "Test Batteries", "vendorId": None, "amount": 9600,
    "items": "Test Battery 12V x1", "lines": [], "paymentStatus": "pending", "paidAt": None, "billPhoto": "",
    "at": now - 56 * DAY})
`;

/* After the push (and after v2_real_records.js's AFTER): what the old app wrote through the server in more than one
 * write, and what only the server writes. */
const MORE_AFTER = `
# ======== test_v2_real_records_browser.js, after the push ========
import coach_ai
R6 = {"resent": [], "refused": [], "renamed": ${JSON.stringify(RENAMED)}}
def r6_who(uid):
    r = row(uid)
    return {"id": r[0], "name": r[1], "role": r[2]}
def r6_push(clock, store, rid, data, actor):
    # One record sent by actor's device at clock: the server's own push and rules, its clock set to that moment.
    real = S.now_ms
    S.now_ms = lambda: int(clock)
    try:
        d = dict(data)
        d["id"] = rid
        d["updatedAt"] = int(clock)
        out = S.push([{"store": store, "id": rid, "data": d, "updatedAt": int(clock)}], actor)
    finally:
        S.now_ms = real
    R6["refused"].extend(out.get("refused") or [])
def r6_sent(store, rid):
    got = [x["data"] for x in recs if x["store"] == store and x["id"] == rid]
    return dict(got[-1]) if got else None
R6_SUP, R6_OWN = r6_who("u-sup"), r6_who("u-owner")
# (b) of the header: a signed-off card the one-write push was refused, as its two writes.
r6_left = []
for x in (res.get("refused") or []):
    src = r6_sent("jobcards", x.get("id")) if x.get("store") == "jobcards" else None
    if not src or src.get("status") != "verified" or "closed before it can be signed off" not in str(x.get("reason")):
        r6_left.append(x)
        continue
    t_close = int(src.get("closedAt") or src.get("completeAt") or (now - DAY))
    t_sign = int(src.get("verifiedAt") or (t_close + HOUR))
    shut = dict(src)
    shut["status"] = "done"
    shut.pop("verifiedBy", None)
    shut.pop("verifiedAt", None)
    r6_push(t_close, "jobcards", x["id"], shut, R6_SUP)            # the close: app.js:9248-9249
    r6_push(t_sign, "jobcards", x["id"], src, R6_OWN)              # the sign-off: app.js:9298-9299
    R6["resent"].append(x["id"])
# The supervisor closes this file's two waiting cards: confirmCloseJob (app.js:9237 labourHours, :9242 completeAt,
# :9248 status done and closedAt; :9249 closedBy, which the server stamps from the token).
for wid, ago, hrs in WAIT_CLOSE:
    d = r6_sent("jobcards", wid)
    at = now - int(ago * DAY)
    d.update({"status": "done", "labourHours": hrs, "completeAt": at, "closedAt": at})
    r6_push(at, "jobcards", wid, d, R6_SUP)
res["refused"] = r6_left + R6["refused"]
# Two coaching drafts waiting for the crew manager (Today's "Coaching notes to approve"), as the server's weekly tick
# writes them (sync_server.py coach_ai_tick :3271 id co-<week>-<crew>, :3301-3307 the record), each language an object
# of good, fix and tip (coach_ai.py:44-47).
r6_week = coach_ai.week_of(now)[0]
c = S.db()
try:
    for cid, role in (("${R.crew.lic}", "driver"), ("${R.crew.aadhaar}", "conductor")):
        nid = "co-%s-%s" % (r6_week, cid)
        rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
        S._upsert_record(c, "coachai", nid, {"id": nid, "week": r6_week, "crewId": cid, "role": role, "facts": {},
            "status": "draft", "model": "test", "at": now - HOUR,
            "en": {"good": "Test: on time all week", "fix": "Test: slow down at the toll", "tip": "Test: check the mirrors"},
            "hi": {"good": "टेस्ट: पूरे हफ़्ते समय पर", "fix": "टेस्ट: टोल पर धीरे चलिए", "tip": "टेस्ट: शीशे देखिए"}}, now, rev)
    c.commit()
finally:
    c.close()
json.dump(R6, open(os.path.join(os.path.dirname(pinfile), "r6-fixture.json"), "w"))
`;

const FIXTURE = BASE_FIXTURE + MORE;
const AFTER = BASE_AFTER + MORE_AFTER;
module.exports = { FIXTURE, AFTER, PH };
if (require.main !== module) return;            // a probe that only wants the records

const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2REAL', tag: 'real', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store', 'u-m2', 'u-d1'],
  fixture: FIXTURE, after: AFTER });
const { check, device, signIn, go, sleep, assert, fail, sees, noteSaid, inSheet } = K;

/* ---------- the logins, one device each, signed in on first use ---------- */
const D = {};
const LOGINS = {
  own: ['owner', () => 'u-owner'], sup: ['supervisor', () => 'u-sup'], mech: ['mechanic', () => 'u-m2'],
  st: ['store', () => 'u-store'], drv: ['driver', () => 'u-d1'],
  crew: ['crewmanager', () => K.idOf('crew')], off: ['office', () => K.idOf('office')],
};
async function dev(key) {
  if (D[key]) return D[key];
  const t = await device(key);
  await signIn(t, LOGINS[key][0], LOGINS[key][1]());
  D[key] = t;
  return t;
}

/* ---------- reading the page (read only) ---------- */
// A page expression from a function and its arguments.
const pf = (fn, ...args) => '(' + fn.toString() + ')(' + args.map((a) => JSON.stringify(a)).join(', ') + ')';
const digits = (s) => { const m = /[\d,]+/.exec(String(s == null ? '' : s)); return m ? Number(m[0].replace(/,/g, '')) : null; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2 = (n) => String(n).padStart(2, '0');
function ymd(ms) { const d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
// The day of `ms` written any way a reader would know it ("17 Nov", "17 November", "Nov 17", "17/11", "2026-11-17").
function dayRe(ms) {
  const d = new Date(ms), dd = d.getDate(), m = d.getMonth();
  const alts = [dd + ' ' + MON[m], MON[m] + ' ' + dd, MONTH[m] + ' ' + dd, pad2(dd) + '/' + pad2(m + 1), dd + '/' + (m + 1),
    pad2(dd) + '-' + pad2(m + 1), ymd(ms)];
  return new RegExp('(^|[^0-9])(' + alts.map((a) => a.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|') + ')([^0-9]|$)');
}
const dayWords = (ms) => { const d = new Date(ms); return d.getDate() + ' ' + MON[d.getMonth()]; };

/* Read `expr` until it gives the same answer five times running, 250 ms apart (null is "not drawn yet"). */
async function settle(t, expr, what, ms) {
  const end = Date.now() + (ms || 20000);
  let last = null, same = 0;
  for (;;) {
    let v;
    try { v = await t.eval(expr); } catch (e) { v = null; }
    const k = v == null ? null : JSON.stringify(v);
    if (k !== null && k === last) { if (++same >= 4) return v; } else { same = 0; last = k; }
    if (Date.now() > end) fail('[' + t.tag + '] ' + what + ' never settled; the last read was ' + (last || '(nothing drawn)'));
    await sleep(250);
  }
}

/* Whether the words are on screen inside the element, readable: present, and not cut off by the box that holds them (a
 * row's second line is one line with an ellipsis, components.css `.v2row .sub`, so words can be in the page and not
 * seen). Each character run of the phrase must lie inside every clipping box between it and the element. */
function phraseSeen(sel, phrase) {
  var el = document.querySelector(sel);
  if (!el) return { found: false, seen: false, why: 'no element' };
  var want = phrase.toLowerCase(), tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n;
  while ((n = tw.nextNode())) {
    var at = n.nodeValue.toLowerCase().indexOf(want);
    if (at < 0) continue;
    var rg = document.createRange();
    rg.setStart(n, at); rg.setEnd(n, at + phrase.length);
    var rs = Array.prototype.filter.call(rg.getClientRects(), function (r) { return r.width > 0; });
    if (!rs.length) return { found: true, seen: false, why: 'not drawn' };
    for (var p = n.parentElement; p; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || p === el) {
        var b = p.getBoundingClientRect();
        for (var i = 0; i < rs.length; i++) {
          if (rs[i].left < b.left - 0.5 || rs[i].right > b.right + 0.5 || rs[i].top < b.top - 0.5 || rs[i].bottom > b.bottom + 0.5) {
            return { found: true, seen: false, why: 'cut off by its ' + p.tagName.toLowerCase() + '.' + String(p.className || '').split(' ')[0] };
          }
        }
      }
      if (p === el) break;
    }
    return { found: true, seen: true, why: '' };
  }
  return { found: false, seen: false, why: 'not in it' };
}

// The owner's "Repair cost, 30 days" tile: its figure, and the lines under it.
function repairTile() {
  var k = Array.prototype.filter.call(document.querySelectorAll('#app .kpi'), function (e) {
    var l = e.querySelector('.kpi-l'); return l && l.textContent.trim() === 'Repair cost, 30 days';
  })[0];
  if (!k || k.querySelector('.kpi-skel')) return null;
  var f = k.querySelector('.kpi-v .figure');
  var n = k.querySelector('.kpi-n');
  return { state: f ? f.getAttribute('data-state') : null, value: f && f.firstElementChild ? f.firstElementChild.textContent : null,
           note: n ? Array.prototype.map.call(n.children, function (c) { return c.textContent.replace(/\s+/g, ' ').trim(); }) : [] };
}

// Every "See all (n)" on Today, with the card it is on; null while any part of Today is still loading.
function todaySeeAll() {
  var app = document.getElementById('app') || document.body;
  if (!(window.Router && Router.current() && Router.current().id === 'today')) return null;
  var shown = function (e) { return e.getClientRects().length > 0; };
  if (Array.prototype.some.call(app.querySelectorAll('.skeleton'), shown)) return null;
  if (!app.querySelector('section.card, .kpirow')) return null;
  return Array.prototype.filter.call(app.querySelectorAll('a.today-all'), shown).map(function (a) {
    var s = a.closest('section.card'), h = s && s.querySelector('h3'), m = /\(([\d,]+)\)/.exec(a.textContent || '');
    return { title: h ? h.textContent.trim() : '', n: m ? Number(m[1].replace(/,/g, '')) : null,
             to: (a.getAttribute('data-screen') || a.getAttribute('data-nav') || '') + (a.getAttribute('data-params') ? '?' + a.getAttribute('data-params') : '') };
  });
}
function seeAllOf(title) {
  var cards = document.querySelectorAll('#app section.card');
  for (var i = 0; i < cards.length; i++) {
    var h = cards[i].querySelector('h3');
    if (h && h.textContent.trim() === title) return cards[i].querySelector('a.today-all');
  }
  return null;
}
function cardWords(title) {
  var cards = document.querySelectorAll('#app section.card');
  for (var i = 0; i < cards.length; i++) {
    var h = cards[i].querySelector('h3');
    if (h && h.textContent.trim() === title) return cards[i].innerText.replace(/\s+/g, ' ').trim().slice(0, 200);
  }
  return '(no such card on Today)';
}

/* The rows the screen in front of the person draws for the list it shows: what the eye can see, counted. null while it
 * is still loading. Each screen's row is its own render code's (v2/screens/*.js). */
function listNow() {
  var cur = window.Router && Router.current();
  if (!cur) return null;
  var app = document.getElementById('app') || document.body;
  var shown = function (e) { return e.getClientRects().length > 0; };
  if (Array.prototype.some.call(app.querySelectorAll('.skeleton'), shown)) return null;
  var vis = function (sel) { return Array.prototype.filter.call(app.querySelectorAll(sel), shown).length; };
  var text = function (sel) { var e = app.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  var id = cur.id, n = -1, what = 'no list this check knows on this screen';
  if (id === 'jobs') {
    n = vis('.jb-list [data-card]');
    var q = app.querySelector('[data-jb-find]');
    what = text('h3.jb-listh') || ('the ' + text('.jb-tabs [aria-selected="true"]') + ' tab' + (q && q.value ? ', search "' + q.value + '"' : ''));
  } else if (id === 'store') {
    var tb = app.querySelector('.st-tabs [aria-selected="true"]'), k = tb ? tb.getAttribute('data-tab') : '';
    n = k === 'requests' || k === 'counter' ? vis('[data-act="stFulfil"]')  /* the counter lists the requests waiting (Store's front view) */ : k === 'catalogue' ? vis('a.st-row')
      : k === 'bills' ? vis('[data-act="stOpenBill"]') : k === 'pieces' ? vis('[data-open-piece]') : -1;
    what = 'the ' + k + ' tab' + (text('.st-filter') ? ' (' + text('.st-filter') + ')' : '');
  } else if (id === 'gate') {
    n = vis('.gate-rows .v2row'); what = text('h3.gate-listh') || 'every bus';
  } else if (id === 'duty') {
    n = vis('.dt-board article.dt-bus'); what = text('h3.dt-listh') || 'every bus tonight';
  } else if (id === 'people') {
    n = vis('.pe-list .pe-person'); what = text('h3.pe-listh') || 'the whole crew list';
  } else if (id === 'attention') {
    n = vis('.att-list a.v2row'); what = 'the ' + text('.att-tabs [aria-selected="true"]') + ' tab';
  } else if (id === 'reviews') {
    n = vis('.rv-row'); what = 'the ' + text('[role="tablist"] [aria-selected="true"]') + ' tab';
  }
  return { id: id, params: cur.params || null, n: n, what: what };
}

// Attention's filter tabs and their counts; null while the counts are dashes.
function attTabs() {
  var app = document.getElementById('app') || document.body;
  if (!(window.Router && Router.current() && Router.current().id === 'attention')) return null;
  var tabs = app.querySelectorAll('.att-tabs [data-act="filter"]');
  if (!tabs.length) return null;
  var out = [];
  for (var i = 0; i < tabs.length; i++) {
    var f = tabs[i].querySelector('.figure');
    if (!f || f.getAttribute('data-state') === 'unknown') return null;
    out.push({ f: tabs[i].getAttribute('data-f'), label: tabs[i].textContent.replace(/\s+/g, ' ').trim(),
               n: Number(String(f.firstElementChild ? f.firstElementChild.textContent : f.textContent).replace(/[^\d]/g, '')) });
  }
  return out;
}

// A Jobs row: its whole text and its figure column.
function jobRow(id) {
  var e = document.querySelector('#app .jb-list [data-card="' + id + '"]');
  if (!e) return null;
  var a = e.querySelector('.act');
  return { all: e.innerText.replace(/\s+/g, ' ').trim(), act: a ? a.innerText.replace(/\s+/g, ' ').trim() : '' };
}

// The photos on the job card in front of the person: per group, each picture's address and whether it loaded.
function cardPhotos() {
  var g = document.querySelectorAll('#app .jc-photos .photos');
  return Array.prototype.map.call(g, function (x) {
    return Array.prototype.map.call(x.querySelectorAll('button.photo'), function (b) {
      var i = b.querySelector('img.photo-img');
      return { src: i ? i.getAttribute('src') : null, done: !!(i && i.complete), w: i ? i.naturalWidth : 0 };
    });
  });
}

/* ---------- moving about, as a person does ---------- */
async function openCard(t, id, tab) {
  await go(t, 'jobs');
  await t.pressFor('[data-filter="' + tab + '"]', '!!document.querySelector(\'[data-filter="' + tab + '"][aria-selected="true"]\')', 'the ' + tab + ' tab');
  await t.waitFor('!!document.querySelector(\'#app .jb-list [data-card="' + id + '"]\')', 15000, 'the card ' + id + ' on the ' + tab + ' tab');
  await t.press('#app .jb-list [data-card="' + id + '"]', 'the card ' + id);
  await t.waitFor('Router.current().id === "jobcard" && Router.current().params && Router.current().params.id === ' + JSON.stringify(id)
    + ' && !!document.querySelector("#app .jc .jc-id")', 15000, 'the card ' + id + ', drawn');
  await sleep(400);
}
async function clearBox(t, boxExpr, what, n) {
  await t.pressEl(boxExpr, what);
  await t.key('End', 'End', 35);
  for (let i = 0; i < (n || 24); i++) await t.key('Backspace', 'Backspace', 8);
  await sleep(500);
}
const PE_FIND = 'document.querySelector("#app .pe-find input")';
const peRows = (t) => t.eval('Array.prototype.filter.call(document.querySelectorAll("#app .pe-list .pe-person"), function (e) { return e.getClientRects().length > 0; })'
  + '.map(function (e) { var x = e.querySelector(".t"); return { id: e.getAttribute("data-person"), t: x ? x.textContent.trim() : "", sub: (e.querySelector(".sub") || {}).textContent || "" }; })');
/* People's crew list as a person first sees it: whole width, nobody open beside it (at desk an open person narrows the
 * list to a master pane, and a row's second line is one line with an ellipsis). Somebody open is left by the person
 * page's own back control: a press on People in the nav while on People does nothing, on purpose (v2/shell.js go). */
async function peopleList(t, view) {
  await go(t, 'people');
  if (await t.eval('!!document.querySelector("#app .pe-detail") && !!document.querySelector("#app .pe-back")')) {
    await t.pressFor('#app .pe-back', '!document.querySelector("#app .pe-detail")', 'back from the person to the list');
    if (!(await t.eval('Router.current().id === "people"'))) await go(t, 'people');
  }
  await t.pressFor('[data-view="' + view + '"]', '!!document.querySelector(\'[data-view="' + view + '"][aria-selected="true"]\')', 'the ' + view + ' filter');
  await t.waitFor('!!document.querySelector("#app .pe-list .pe-person") || !!document.querySelector("#app .pe-list .state")', 15000, 'the ' + view + ' list');
  if (await t.eval('!!(' + PE_FIND + ') && !!(' + PE_FIND + ').value')) await clearBox(t, PE_FIND, 'Find a person', 30);
  await sleep(400);
}
async function findPerson(t, words) {
  await t.pressEl(PE_FIND, 'Find a person');
  await t.type(words, 40);
  await sleep(900);
  return peRows(t);
}
/* A person's row pressed, and their sheet (at desk beside the list) waited for until it is theirs. `once`: the first
 * press must open them (check 5: the person a search found opens on one press, as round 5 holds for the Store
 * catalogue). Otherwise a press that opened nothing is written down (the kit's RETRIES, said at the end of the run)
 * and pressed again, so a check about something else can go on to what it is about. THE ONE THING WRITTEN INTO THE
 * PAGE: a marker (an expando property) on the row about to be pressed, to tell afterwards whether the row under the
 * press was drawn again. Returns { text: the sheet's words or null, lost: what a lost press found or null }. */
async function openPerson(t, id, name, once) {
  const row = 'document.querySelector(\'#app .pe-list [data-person="' + id + '"]\')';
  const ok = 'Router.current().id === "people" && Router.current().params && Router.current().params.id === ' + JSON.stringify(id)
    + ' && ((document.querySelector("#app .pe-detail .greet-hi") || {}).textContent || "").trim() === ' + JSON.stringify(name);
  let lost = null;
  for (let i = 1; i <= (once ? 1 : 2); i++) {
    await t.eval('(function(){ var e = ' + row + '; if (e) e.__r6press = true; return !!e; })()');
    const focus = await t.eval('document.activeElement ? (document.activeElement.tagName + "." + String(document.activeElement.className || "").split(" ")[0]) : ""');
    await t.press('#app .pe-list [data-person="' + id + '"]', name);
    const end = Date.now() + 5000;
    let opened = false;
    while (!opened && Date.now() < end) { opened = !!(await t.eval(ok).catch(() => false)); if (!opened) await sleep(150); }
    if (opened) { await sleep(400); return { text: await t.eval('document.querySelector("#app .pe-detail").innerText'), lost: lost }; }
    const now = await t.eval('(function(){ var e = ' + row + '; return { row: !!e, same: !!(e && e.__r6press) }; })()');
    lost = 'press ' + i + ' on ' + name + '\'s row opened nothing; before it the cursor was in ' + (focus || 'nothing')
      + '; after it ' + (now.row ? (now.same ? 'the same row is still on the list' : 'the row pressed had been drawn again (a new element in its place)') : 'the row is gone');
    K.RETRIES.push('[' + t.tag + '] ' + lost);
  }
  return { text: null, lost: lost };
}

/* ---------- what the records say a cost should be (read from the server, so a later fixture change moves it too) ----
 * Cost.forBus's one basis (DECISIONS.md section 19), as a person adds it up from the records: every fill and AdBlue in
 * the window; on every card entered in the window, its priced part lines, any priced ledger issue past what the card
 * shows, its labour hours at the garage's rate. A ledger issue past the card with no price is what is left out. The
 * fixture holds no trip cash, incident or outside cost: asserted, so this sum stays the whole of it. */
function costExpect(days, busIds) {
  const now = Date.now(), lo = now - days * DAY, loY = ymd(lo), hiY = ymd(now);
  const live = (r) => r && !r._deleted;
  const mine = (b) => !busIds || busIds.indexOf(String(b)) >= 0;
  const garage = K.srvRec('meta', 'garage');
  const rate = garage && typeof garage.labourRate === 'number' ? garage.labourRate : null;
  const odd = [];
  if (K.srvRows('trips').filter(live).length) odd.push('trip cash');
  if (K.srvRows('incidents').filter(live).length) odd.push('incidents');
  if (K.srvRows('components').filter(live).length) odd.push('tyres and batteries');
  const fleet = new Set(K.srvRows('buses').filter(live).map((b) => String(b.id)));
  const cards = K.srvRows('jobcards').filter((j) => live(j) && fleet.has(String(j.busId)) && mine(j.busId)).filter((j) => {
    const d = typeof j.jobDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j.jobDate) ? j.jobDate.slice(0, 10) : ymd(j.enterAt != null ? j.enterAt : j.createdAt);
    return d >= loY && d <= hiY;
  });
  cards.forEach((j) => { if (Number(j.externalCost) > 0) odd.push('outside cost on ' + j.id); });
  if (odd.length) fail('the records now hold money this check does not add up (' + odd.join(', ') + '): work out the expected figure again');
  let fuel = 0, parts = 0, hours = 0, unpriced = 0;
  K.srvRows('fuel').concat(K.srvRows('def')).forEach((r) => {
    if (live(r) && mine(r.busId) && typeof r.at === 'number' && r.at >= lo && r.at <= now && typeof r.cost === 'number') fuel += r.cost;
  });
  const ids = new Set(cards.map((j) => String(j.id)));
  const led = {};
  K.srvRows('ledger').forEach((l) => {
    if (!live(l) || l.type !== 'out' || l.jobId == null || !ids.has(String(l.jobId)) || !(Number(l.qty) > 0)) return;
    const k = l.jobId + '|' + l.partId + '|' + (l.reused ? 'r' : 'n');
    const e = led[k] || (led[k] = { qty: 0, cost: 0, unknown: false });
    e.qty += Number(l.qty);
    if (typeof l.unitCost === 'number') e.cost += Number(l.qty) * l.unitCost; else e.unknown = true;
  });
  cards.forEach((j) => {
    const got = {};
    (j.partsUsed || []).forEach((line) => {
      const k = j.id + '|' + line.partId + '|' + (line.reused ? 'r' : 'n');
      const g = got[k] || (got[k] = { qty: 0, cost: 0 });
      g.qty += Number(line.qty) || 0; g.cost += Number(line.cost) || 0;
      parts += Number(line.cost) || 0;
    });
    Object.keys(led).filter((k) => k.indexOf(j.id + '|') === 0).forEach((k) => {
      const g = got[k] || { qty: 0, cost: 0 };
      if (led[k].qty - g.qty > 1e-9) { if (led[k].unknown) unpriced++; else parts += Math.max(0, led[k].cost - g.cost); }
    });
    hours += Number(j.labourHours) || 0;
  });
  if (rate === null && hours > 0) fail('the garage has no labour rate on the server, so the expected figure cannot be worked out');
  return { total: Math.round(fuel) + Math.round(parts) + Math.round(hours * (rate || 0)), fuel, parts, hours, rate, unpriced, cards: cards.length,
           // Round 6 returned (point 3): the repair cost, the old app's costLast30 -- parts, labour and outside work
           // (the records hold no outside cost: asserted above).
           repair: Math.round(parts) + Math.round(hours * (rate || 0)) };
}
const leftLine = (n) => (n === 1 ? '1 part issue with no price not counted' : n + ' part issues with no price not counted');
const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');

/* ====================================================================== */

check('1. section 7\'s row: archived crew are not in People\'s current list; a verified card with no start reads as signed off with no running clock, and its old photos load; the owner\'s "Repair cost, 30 days" shows a figure, "Not complete" and what it left out', async () => {
  // What this run had to make right in v2_real_records.js before the server would take it (the header's (a) and (b)).
  try {
    const fx = JSON.parse(fs.readFileSync(path.join(K.DATA, 'r6-fixture.json'), 'utf8'));
    if (fx.renamed.length) console.log('        note: v2_real_records.js photo names the server cannot serve, renamed for this run: ' + fx.renamed.join(', '));
    if (fx.resent.length) console.log('        note: verified cards the server refused in one write, sent as a close and a sign-off: ' + fx.resent.join(', '));
    if (fx.refused.length) console.log('        note: the server refused ' + JSON.stringify(fx.refused));
  } catch (e) { console.log('        note: the run\'s fixture notes could not be read (' + e.message + ')'); }
  const bad = [];
  const ver = K.srvRec('jobcards', R.cards.ver);
  assert(ver && ver.status === 'verified' && ver.startAt == null, 'the server does not hold ' + R.cards.ver + ' as a verified card with no start: ' + JSON.stringify(ver && { status: ver.status, startAt: ver.startAt }));
  const t = await dev('own');

  // The owner's first tile.
  await go(t, 'today');
  const tile = await settle(t, pf(repairTile), 'the "Repair cost, 30 days" tile', 30000);
  console.log('        the tile: ' + JSON.stringify(tile));
  if (!(tile.state === 'value' || tile.state === 'stale') || digits(tile.value) == null) bad.push('"Repair cost, 30 days" shows no figure: ' + JSON.stringify(tile));
  if (tile.note.indexOf('Not complete') < 0) bad.push('under the tile there is no "Not complete": ' + JSON.stringify(tile.note));
  if (tile.note.indexOf(leftLine(1)) < 0) bad.push('under the tile it does not say "' + leftLine(1) + '": ' + JSON.stringify(tile.note));

  // People's current list: the rows drawn, and a search through all of it.
  await peopleList(t, 'worst');
  const drawn = await peRows(t);
  const arch = drawn.filter((r) => R.archivedNames.some((n) => r.t.indexOf(n) === 0));
  if (arch.length) bad.push('People\'s current list draws archived crew: ' + arch.map((r) => r.t).join(' | '));
  const found = (await findPerson(t, 'Test Archived')).filter((r) => r.t);
  if (found.length) bad.push('typing "Test Archived" in People\'s current list finds ' + found.map((r) => r.t).join(' | '));
  console.log('        People, current list: ' + drawn.length + ' rows drawn, archived among them ' + arch.length + '; "Test Archived" found ' + found.length);
  await clearBox(t, PE_FIND, 'Find a person', 20);

  // The verified card on Jobs, Completed: signed off, no "not started", its figure a day and not a running clock.
  await go(t, 'jobs');
  await t.pressFor('[data-filter="done"]', '!!document.querySelector(\'[data-filter="done"][aria-selected="true"]\')', 'the Completed tab');
  await t.waitFor('!!document.querySelector(\'#app .jb-list [data-card="' + R.cards.ver + '"]\')', 15000, R.cards.ver + ' on Completed');
  const row = await t.eval(pf(jobRow, R.cards.ver));
  console.log('        ' + R.cards.ver + ' on Completed: ' + JSON.stringify(row));
  if (!/signed off/i.test(row.all)) bad.push('its row does not read signed off: ' + JSON.stringify(row.all));
  if (/not started/i.test(row.all)) bad.push('its row reads "not started": ' + JSON.stringify(row.all));
  if (/(^|\s)\d+\s*[hd](\s|$)/.test(row.act)) bad.push('its row runs a clock: ' + JSON.stringify(row.act));

  // The card itself: its badge, and the old photos, loaded.
  await t.press('#app .jb-list [data-card="' + R.cards.ver + '"]', 'the card ' + R.cards.ver);
  await t.waitFor('Router.current().id === "jobcard" && !!document.querySelector("#app .jc .jc-id")', 15000, 'the card drawn');
  const badge = await t.eval('(document.querySelector("#app .jc-id .badge") || {}).textContent || ""');
  if (!/signed off/i.test(badge)) bad.push('the card\'s badge reads ' + JSON.stringify(badge.trim()));
  let ph = null;
  const end = Date.now() + 12000;
  while (Date.now() < end) { ph = await t.eval(pf(cardPhotos)); if (ph.length === 2 && [].concat(ph[0], ph[1]).every((p) => p.done)) break; await sleep(300); }
  console.log('        its photos: ' + JSON.stringify(ph));
  const want = [ver.beforePhotos || [], ver.afterPhotos || []];
  for (let g = 0; g < 2; g++) {
    const got = (ph && ph[g]) || [];
    const ok = got.length === want[g].length && got.every((p, i) => p.src === want[g][i] && p.w > 0);
    if (!ok) bad.push((g ? 'after' : 'before') + ' photos: the card has ' + want[g].length + ' old-style addresses, the page shows ' + JSON.stringify(got));
  }
  assert(!bad.length, bad.join('\n'));
});

check('2. item 1: Jobs, Completed shows no row reading "Not started"; the verified card opens signed off, with its dates and no clock; as a mechanic a closed card has no start control', async () => {
  const bad = [];
  const ver = K.srvRec('jobcards', R.cards.ver);
  const t = await dev('own');
  await go(t, 'jobs');
  await t.pressFor('[data-filter="done"]', '!!document.querySelector(\'[data-filter="done"][aria-selected="true"]\')', 'the Completed tab');
  await t.waitFor('!!document.querySelector(\'#app .jb-list [data-card="' + R.cards.ver + '"]\')', 15000, R.cards.ver + ' on Completed');
  const rows = await t.eval('Array.prototype.filter.call(document.querySelectorAll("#app .jb-list [data-card]"), function (e) { return e.getClientRects().length > 0; })'
    + '.map(function (e) { return { id: e.getAttribute("data-card"), all: e.innerText.replace(/\\s+/g, " ").trim() }; })');
  const notStarted = rows.filter((r) => /not started/i.test(r.all));
  console.log('        Completed: ' + rows.length + ' rows; reading "not started": ' + notStarted.length);
  if (!rows.length) bad.push('Completed drew no rows');
  if (notStarted.length) bad.push(notStarted.length + ' of ' + rows.length + ' rows on Completed read "Not started": ' + notStarted.map((r) => r.id + ' "' + r.all + '"').join(' | '));
  const row = await t.eval(pf(jobRow, R.cards.ver));
  if (/(^|\s)\d+\s*[hd](\s|$)/.test(row.act)) bad.push(R.cards.ver + '\'s row runs a clock: ' + JSON.stringify(row.act));
  if (!dayRe(ver.verifiedAt).test(row.act)) bad.push(R.cards.ver + '\'s row does not give the day it was signed off (' + dayWords(ver.verifiedAt) + '): ' + JSON.stringify(row.act));

  // The card: signed off, with its dates (the close and the sign-off), and nothing that reads not started.
  await t.press('#app .jb-list [data-card="' + R.cards.ver + '"]', 'the card ' + R.cards.ver);
  await t.waitFor('Router.current().id === "jobcard" && !!document.querySelector("#app .jc .jc-id")', 15000, 'the card drawn');
  await sleep(500);
  const words = await t.eval('document.querySelector("#app .jc").innerText');
  const next = await t.eval('((document.querySelector("#app .jc-next") || {}).innerText || "").replace(/\\s+/g, " ").trim()');
  console.log('        the card\'s next step: ' + JSON.stringify(next));
  if (!/signed off/i.test(next)) bad.push('the card does not say it is signed off where its next step goes: ' + JSON.stringify(next));
  if (/not started/i.test(words)) bad.push('the card reads "not started"');
  if (!dayRe(ver.verifiedAt).test(words)) bad.push('the card does not give the day it was signed off, ' + dayWords(ver.verifiedAt) + ' (verifiedAt)');
  if (!dayRe(ver.closedAt).test(words)) bad.push('the card does not give the day it was closed, ' + dayWords(ver.closedAt) + ' (closedAt)');

  // As the mechanic on two closed cards: no "I have started", no "I am done".
  const m = await dev('mech');
  for (const id of [R.cards.ver, R.cards.done]) {
    await openCard(m, id, 'done');
    const ctl = await m.eval('Array.prototype.map.call(document.querySelectorAll(\'#app [data-act="jobStart"], #app [data-act="jobDone"]\'), function (e) { return e.getAttribute("data-act") + " " + JSON.stringify(e.textContent.trim()); })');
    console.log('        as u-m2, ' + id + ' (' + (K.srvRec('jobcards', id) || {}).status + '): start/done controls ' + JSON.stringify(ctl));
    if (ctl.length) bad.push('as the mechanic, the closed card ' + id + ' offers ' + ctl.join(', '));
  }
  assert(!bad.length, bad.join('\n'));
});

check('3. items 2 and 3: a card holding two old-style before and two after photos shows them, its Close does not ask for photos, Close opens the labour hours sheet, and its Close closes the card with the hours on the server', async () => {
  const bad = [];
  const before = K.srvRec('jobcards', R.cards.hours);
  assert(before && (before.beforePhotos || []).length === 2 && (before.afterPhotos || []).length === 2 && typeof before.beforePhotos[0] === 'string',
    'the server does not hold ' + R.cards.hours + ' with two old-style before and two after photos');
  const t = await dev('sup');
  await openCard(t, R.cards.hours, 'open');
  let ph = null;
  const end = Date.now() + 12000;
  while (Date.now() < end) { ph = await t.eval(pf(cardPhotos)); if (ph.length === 2 && [].concat(ph[0], ph[1]).every((p) => p.done)) break; await sleep(300); }
  console.log('        the photos: ' + JSON.stringify(ph));
  const want = [before.beforePhotos, before.afterPhotos];
  for (let g = 0; g < 2; g++) {
    const got = (ph && ph[g]) || [];
    if (!(got.length === 2 && got.every((p, i) => p.src === want[g][i] && p.w > 0))) bad.push((g ? 'after' : 'before') + ' photos drawn: ' + JSON.stringify(got));
  }
  const close = await t.eval('(function(){ var b = document.querySelector(\'#app .jc-actions [data-act="jobClose"]\'); return b ? { off: b.getAttribute("aria-disabled"), why: b.getAttribute("data-why") } : null; })()');
  const gate = await t.eval('((document.querySelector("#app .jc-gate") || {}).innerText || "").replace(/\\s+/g, " ").trim()');
  console.log('        Close: ' + JSON.stringify(close) + '; the close gate says ' + JSON.stringify(gate));
  if (!close) bad.push('the card offers no Close');
  else if (close.off === 'true' || close.why) bad.push('Close is greyed for photos the card already has: ' + JSON.stringify(close) + ', the gate says ' + JSON.stringify(gate));
  assert(!bad.length, bad.join('\n'));

  const n0 = (await t.notes()).length;
  await t.press('#app .jc-actions [data-act="jobClose"]', 'Close this card');
  try {
    await t.waitFor('!!' + inSheet('[data-sheet="closehours"]'), 6000, 'the labour hours sheet');
  } catch (e) {
    fail('Close did not open the labour hours sheet; the notes said ' + JSON.stringify((await t.notes()).slice(n0)) + ', the server holds ' + JSON.stringify((({ status, labourHours }) => ({ status, labourHours }))(K.srvRec('jobcards', R.cards.hours))));
  }
  const asked = (await t.notes()).slice(n0).filter((x) => /Still needed|photo/i.test(x));
  if (asked.length) bad.push('Close asked for photos: ' + JSON.stringify(asked));
  const shown = await t.eval('(' + inSheet('.jc-hours') + ' || {}).textContent || ""');
  if (shown.trim() !== '3 hours') bad.push('the hours sheet opened at ' + JSON.stringify(shown) + ', not the card\'s own 3 hours');
  await t.press('dialog.ov-sheet[open] [data-act="jobHoursMore"]', 'Half an hour more');
  await t.waitFor('(' + inSheet('.jc-hours') + ' || {}).textContent === "3.5 hours"', 4000, '"3.5 hours" after one press of +');
  await t.press('dialog.ov-sheet[open] [data-act="jobCloseHours"]', 'Close this card, on the hours sheet');
  await noteSaid(t, /^Card closed\. Waiting for sign-off\.$/, n0, 'the close');
  const srv = await K.srvWait('the card closed on the server', () => { const c = K.srvRec('jobcards', R.cards.hours); return c && c.status === 'done' ? c : null; }, 40000);
  console.log('        on the server: status ' + srv.status + ', labourHours ' + srv.labourHours + ', closedBy ' + srv.closedBy);
  if (srv.labourHours !== 3.5) bad.push('the server holds labourHours ' + JSON.stringify(srv.labourHours) + ', not the 3.5 the sheet was closed at');
  if (srv.closedBy !== 'u-sup') bad.push('the server says it was closed by ' + srv.closedBy);
  assert(!bad.length, bad.join('\n'));
});

check('4. item 3, the costs: the owner\'s tile is the repair cost (parts, labour, outside work) of what could be read, "Not complete" and what it left out; a bus with one unpriced part issue still shows its other costs; Money\'s total for the same days is the running cost', async () => {
  const bad = [];
  const t = await dev('own');
  const fleet = costExpect(30);
  console.log('        the records, 30 days: fuel ' + rupees(fleet.fuel) + ', parts ' + rupees(fleet.parts) + ', labour ' + fleet.hours + ' h at '
    + rupees(fleet.rate) + ', ' + fleet.unpriced + ' unpriced part issue(s), ' + fleet.cards + ' cards: ' + rupees(fleet.total));
  await go(t, 'today');
  let tile = null;
  /* CHANGED ON PURPOSE, round 6 returned (point 3): the tile is the repair cost -- parts, labour and outside work, the
   * old app's costLast30 -- not the six-part running cost, which this check compared it with, as the order's proof
   * line asked. The running cost is still the bus page's and Money's, below. */
  try {
    await t.waitFor('(function(){ var x = ' + pf(repairTile) + '; return !!x && ' + JSON.stringify(rupees(fleet.repair)) + ' === x.value; })()', 40000, 'the tile');
  } catch (e) { /* said below, with what it shows */ }
  tile = await settle(t, pf(repairTile), 'the "Repair cost, 30 days" tile', 20000);
  console.log('        the tile: ' + JSON.stringify(tile));
  if (tile.value !== rupees(fleet.repair)) bad.push('"Repair cost, 30 days" shows ' + JSON.stringify(tile.value) + ', not the ' + rupees(fleet.repair) + ' of parts and labour the records add up to');
  if (tile.note.indexOf('Not complete') < 0 || tile.note.indexOf(leftLine(fleet.unpriced)) < 0) bad.push('under the tile: ' + JSON.stringify(tile.note) + ', not "Not complete" and "' + leftLine(fleet.unpriced) + '"');

  // The bus with the unpriced issue, on its own page.
  const b3 = costExpect(30, [R.buses.b3]);
  await go(t, 'buses');
  await t.waitFor('!!document.querySelector(\'#app a.bs-row[data-bs-open="' + R.buses.b3 + '"]\')', 15000, R.regs.b3 + ' on Buses');
  await t.press('#app a.bs-row[data-bs-open="' + R.buses.b3 + '"]', R.regs.b3);
  await t.waitFor('!!document.querySelector("#app .bs-c5 .bs-total")', 15000, 'the bus\'s cost card');
  const cost = await settle(t, '(function(){ var c = document.querySelector("#app .bs-c5"); if (!c || c.querySelector(".skeleton")) return null;'
    + ' var f = c.querySelector(".bs-total .figure"); var parts = Array.prototype.map.call(c.querySelectorAll(".bs-part"), function (p) {'
    + ' return { k: (p.querySelector(".bs-k") || {}).textContent, v: ((p.querySelector(".bs-v .figure") || {}).firstElementChild || {}).textContent || "-", why: (p.querySelector(".bs-why") || {}).textContent || "" }; });'
    + ' return { total: f && f.firstElementChild ? f.firstElementChild.textContent : null, note: ((c.querySelector(".bs-total .badge") || {}).textContent || "").trim(), parts: parts }; })()', 'the cost card', 20000);
  console.log('        ' + R.regs.b3 + '\'s cost card: ' + JSON.stringify(cost) + '; the records: ' + rupees(b3.total) + ', parts ' + rupees(b3.parts));
  if (cost.total !== rupees(b3.total)) bad.push(R.regs.b3 + '\'s running cost shows ' + JSON.stringify(cost.total) + ', not the ' + rupees(b3.total) + ' its records add up to');
  if (cost.note !== 'Not complete') bad.push(R.regs.b3 + '\'s total is not marked "Not complete": ' + JSON.stringify(cost.note));
  const pr = cost.parts.filter((p) => p.k === 'Parts')[0];
  if (!pr || pr.v !== rupees(b3.parts) || pr.why.indexOf(leftLine(b3.unpriced)) < 0) bad.push(R.regs.b3 + '\'s Parts row is ' + JSON.stringify(pr) + ', not ' + rupees(b3.parts) + ' with "' + leftLine(b3.unpriced) + '"');

  // Money, for the same days: the dates typed as a person types them, from 29 days ago to today (30 whole days).
  await go(t, 'money');
  await t.pressFor('[data-act="moDates"]', '!!' + inSheet('[data-sheet="dates"]'), 'Dates');
  const from = new Date(Date.now() - 29 * DAY), to = new Date();
  const typed = async (field, d) => {
    await t.pressEl('(' + inSheet('[data-field="' + field + '"]') + ').closest("label").querySelector(".num-l")', 'the "' + field + '" date');
    await t.type(pad2(d.getDate()) + pad2(d.getMonth() + 1) + d.getFullYear(), 90);
    await sleep(200);
    return t.eval('(' + inSheet('[data-field="' + field + '"]') + ').value');
  };
  const gotFrom = await typed('from', from), gotTo = await typed('to', to);
  if (gotFrom !== ymd(from.getTime()) || gotTo !== ymd(to.getTime())) {
    bad.push('the dates could not be typed into Money\'s Dates sheet: it holds ' + gotFrom + ' to ' + gotTo + ', not ' + ymd(from.getTime()) + ' to ' + ymd(to.getTime()) + ' (Money\'s figure for the same days was not read)');
  } else {
    await t.press('dialog.ov-sheet[open] [data-act="moUseDates"]', 'Use these dates');
    await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 6000, 'the Dates sheet to close');
    const money = await settle(t, '(function(){ var c = document.querySelector("#app .mo-total"); if (!c || c.querySelector(".skeleton")) return null;'
      + ' var f = c.querySelector(".stat .v .figure"); return { head: ((c.querySelector(".stat .k") || {}).textContent || ""), total: f && f.firstElementChild ? f.firstElementChild.textContent : null,'
      + ' left: Array.prototype.map.call(c.querySelectorAll(".mo-left .mo-note"), function (p) { return p.textContent.replace(/\\s+/g, " ").trim(); }) }; })()', 'Money\'s total', 25000);
    console.log('        Money, ' + ymd(from.getTime()) + ' to ' + ymd(to.getTime()) + ': ' + JSON.stringify(money));
    // CHANGED ON PURPOSE, round 6 returned (point 3): Money's total is the running cost (all six parts), not the tile.
    if (money.total !== rupees(fleet.total)) bad.push('Money\'s total for ' + ymd(from.getTime()) + ' to ' + ymd(to.getTime()) + ' is ' + JSON.stringify(money.total) + ', not the running cost ' + rupees(fleet.total) + ' the records add up to');
    if (!money.left.some((x) => x.indexOf('Not complete') >= 0) || money.left.indexOf(leftLine(fleet.unpriced)) < 0) bad.push('Money does not say "Not complete" and "' + leftLine(fleet.unpriced) + '": ' + JSON.stringify(money.left));
  }
  assert(!bad.length, bad.join('\n'));
});

check('5. item 4: archived people are not in the current list and are under their own filter; a person past the first 200 rows is found by typing their name', async () => {
  const bad = [];
  const t = await dev('own');
  await peopleList(t, 'worst');
  const drawn = await peRows(t);
  const count = await t.eval('((document.querySelector("#app .pe-count") || {}).textContent || "").trim()');
  console.log('        current list: ' + drawn.length + ' rows drawn; ' + JSON.stringify(count));
  if (drawn.some((r) => R.archivedNames.some((n) => r.t.indexOf(n) === 0))) bad.push('archived people are drawn in the current list');
  const late = drawn.filter((r) => r.t.indexOf(R.lateName) === 0);
  if (drawn.length < 200 || late.length) bad.push('the check cannot show "past the first 200": ' + drawn.length + ' rows drawn, ' + R.lateName + (late.length ? ' among them' : ' not among them'));
  const hits = await findPerson(t, R.lateName);
  console.log('        typing "' + R.lateName + '": ' + JSON.stringify(hits.map((r) => r.t)));
  if (!(hits.length === 1 && hits[0].t.indexOf(R.lateName) === 0)) bad.push('typing "' + R.lateName + '" in Find a person shows ' + JSON.stringify(hits.map((r) => r.t)));
  else {
    // Found is found when it opens: the row the search drew, pressed once, opens the person.
    const o = await openPerson(t, R.crew.late, R.lateName, true);
    console.log('        pressing the row found: ' + (o.text ? 'opened ' + R.lateName : o.lost));
    if (!o.text) bad.push('the person found by typing does not open on one press: ' + o.lost);
  }
  await peopleList(t, 'worst');
  let arch = [];
  try {
    await peopleList(t, 'archived');
    arch = (await peRows(t)).map((r) => r.t.split(' · ')[0]).sort();
  } catch (e) { bad.push('People has no Archived filter (' + String(e.message).slice(0, 120) + ')'); }
  console.log('        the Archived filter: ' + JSON.stringify(arch));
  if (JSON.stringify(arch) !== JSON.stringify(R.archivedNames.slice().sort())) bad.push('the Archived filter shows ' + JSON.stringify(arch) + ', not the three archived people');
  if (await t.eval('!!document.querySelector(\'[data-view="worst"]\')')) await peopleList(t, 'worst');
  assert(!bad.length, bad.join('\n'));
});

check('6. item 5: a licence whose expiry the old app stored in milliseconds, ten days away, reads "expires in 10 days" on its row and in its sheet; an Aadhaar number shows its last four digits until pressed', async () => {
  const bad = [];
  const t = await dev('own');
  /* Two licences the old app saved with the expiry in milliseconds, ten days away: R.crew.lic, past row 200 (found by
   * typing its name, item 4's search), and c-x-lic-early, on the list's first rows (reached in any version). */
  for (const [id, typed] of [[R.crew.lic, true], ['c-x-lic-early', false]]) {
    const rec = K.srvRec('drivers', id);
    assert(rec && typeof ((rec.docs || {}).license || {}).expiry === 'number', 'the server does not hold ' + id + ' with a licence expiry in milliseconds');
    const who = rec.name;
    await peopleList(t, 'worst');
    const rows = typed ? await findPerson(t, who) : await peRows(t);
    const row = rows.filter((r) => r.id === id)[0];
    console.log('        ' + who + (typed ? ' (typed)' : ' (on the list as drawn)') + ', its row: ' + JSON.stringify(row));
    if (!row) { bad.push(who + ' (' + id + ') is not on the list' + (typed ? ' when its name is typed' : '') + ': ' + rows.length + ' rows'); continue; }
    const seen = await t.eval(pf(phraseSeen, '#app .pe-list [data-person="' + id + '"]', 'expires in 10 days'));
    if (!seen.found) bad.push(who + '\'s row says ' + JSON.stringify(row.sub) + ', not that the licence expires in 10 days');
    else if (!seen.seen) bad.push(who + '\'s row has "expires in 10 days" but it cannot be read: ' + seen.why + ' (' + JSON.stringify(row.sub) + ')');
    const o = await openPerson(t, id, who, false);
    if (!o.text) { bad.push(who + '\'s sheet could not be opened: ' + o.lost); continue; }
    const sheet = o.text;
    const docLine = sheet.split('\n').filter((l) => /licen[cs]e|expire/i.test(l)).join(' | ');
    console.log('        ' + who + '\'s sheet, the licence: ' + JSON.stringify(docLine));
    const inSheetSeen = await t.eval(pf(phraseSeen, '#app .pe-detail', 'expires in 10 days'));
    if (!inSheetSeen.found) bad.push(who + '\'s sheet does not say the licence expires in 10 days: ' + JSON.stringify(docLine));
    else if (!inSheetSeen.seen) bad.push(who + '\'s sheet has "expires in 10 days" but it cannot be read: ' + inSheetSeen.why);
  }
  /* Said, not checked (the order asks for the row, and the row is checked above in the list as first seen): with a person
   * open beside it at desk, the list is a narrow master pane, and whether the warning on a row can still be read there. */
  const narrow = await t.eval(pf(phraseSeen, '#app .pe-split .pe-list [data-person="c-x-lic-early"]', 'expires in 10 days')).catch(() => null);
  if (narrow && narrow.found) console.log('        observation: with a person open beside the list, Test Aa Licence Ten\'s "expires in 10 days" ' + (narrow.seen ? 'can still be read' : 'cannot be read: ' + narrow.why));
  await peopleList(t, 'worst');
  await findPerson(t, 'Test Conductor Aadhaar');
  const last4 = R.aadhaar.replace(/\D/g, '').slice(-4), whole = R.aadhaar, flat = R.aadhaar.replace(/\D/g, '');
  const oa = await openPerson(t, R.crew.aadhaar, 'Test Conductor Aadhaar', false);
  assert(oa.text, bad.concat(['Test Conductor Aadhaar\'s sheet could not be opened: ' + oa.lost]).join('\n'));
  const shown = oa.text;
  const line = (shown.split('\n').filter((l) => /aadhaar/i.test(l)) || []).join(' | ');
  console.log('        the Aadhaar line before a press: ' + JSON.stringify(line));
  if (shown.indexOf(last4) < 0) bad.push('the sheet does not show the Aadhaar\'s last four digits: ' + JSON.stringify(line));
  if (shown.indexOf(whole) >= 0 || shown.indexOf(flat) >= 0) bad.push('the sheet shows the whole Aadhaar number before any press: ' + JSON.stringify(line));
  if (await t.eval('!!document.querySelector(\'#app .pe-detail [data-act="peShowNum"]\')')) {
    await t.press('#app .pe-detail [data-act="peShowNum"]', 'Show full number');
    await sleep(600);
    const after = await t.eval('document.querySelector("#app .pe-detail").innerText');
    console.log('        after the press: ' + JSON.stringify((after.split('\n').filter((l) => /aadhaar/i.test(l)) || []).join(' | ')));
    if (after.indexOf(whole) < 0) bad.push('pressing Show full number did not show it');
    await t.press('#app .pe-detail [data-act="peShowNum"]', 'Hide the number');
  } else bad.push('the owner is offered no press to show the full number');
  assert(!bad.length, bad.join('\n'));
});

check('7. item 6: on Fuel, a bus with full fills on record chosen and a reading typed: the last reading, the run since, this tank\'s km per litre and the bus\'s usual, agreeing with the Mileage tab', async () => {
  const bad = [];
  const t = await dev('sup');
  const fills = K.srvRows('fuel').filter((f) => !f._deleted && f.busId === R.buses.b3).sort((a, b) => a.at - b.at);
  assert(fills.length >= 2 && fills.every((f) => f.full === true), 'the server does not hold full fills for ' + R.buses.b3);
  const last = fills[fills.length - 1];
  const litres = 200, reading = last.odometer + 1100;
  await go(t, 'fuel');
  await t.pressFor('[data-act="ftLog"][data-kind="fuel"]', '!!' + inSheet('[data-sheet="fill"]'), 'Log diesel');
  await t.pressEl('(' + inSheet('input.ft-bus-r[value="' + R.buses.b3 + '"]') + ').closest("label")', R.regs.b3 + ' in the bus list');
  await t.waitFor('(' + inSheet('input.ft-bus-r[value="' + R.buses.b3 + '"]') + ').checked', 4000, R.regs.b3 + ' chosen');
  await t.fill(inSheet('[data-field="litres"]'), String(litres), 'the litres');
  await t.fill(inSheet('[data-field="odometer"]'), String(reading), 'the odometer');
  await sleep(600);
  const panel = await t.eval('(function(){ var p = document.querySelector("dialog.ov-sheet[open] [data-panel]"); if (!p) return null;'
    + ' return { lines: Array.prototype.map.call(p.querySelectorAll(".ft-panel-line"), function (l) { return { l: ((l.querySelector(".ft-panel-l") || {}).textContent || "").trim(), v: ((l.querySelector(".ft-panel-v") || {}).textContent || "").trim(), all: l.textContent.replace(/\\s+/g, " ").trim() }; }),'
    + ' usual: ((p.querySelector(".ft-panel-usual") || {}).textContent || "").trim() }; })()');
  console.log('        the form, ' + R.regs.b3 + ', ' + litres + ' L at ' + reading + ' km: ' + JSON.stringify(panel));
  await t.esc(); await sleep(400);
  if (await t.eval('!!document.querySelector("dialog.ov-confirm[open]")')) await t.press('dialog.ov-confirm[open] .ov-yes', 'Close it');
  await sleep(400);
  // The Mileage tab's row for the same bus.
  await t.pressFor('[data-act="ftTab"][data-tab="mileage"]', '!!document.querySelector(\'[data-act="ftTab"][data-tab="mileage"][aria-selected="true"]\')', 'Mileage');
  const mil = await settle(t, '(function(){ var rows = document.querySelectorAll("#app .ft-bus"); for (var i = 0; i < rows.length; i++) { var x = rows[i].querySelector(".t");'
    + ' if (x && x.textContent.trim() === ' + JSON.stringify(R.regs.b3) + ') return rows[i].innerText.replace(/\\s+/g, " ").trim(); } return null; })()', R.regs.b3 + ' on Mileage', 20000);
  console.log('        Mileage, ' + R.regs.b3 + ': ' + JSON.stringify(mil));
  if (!panel || !panel.lines.length) { bad.push('the form shows nothing once the bus is chosen and a reading typed'); assert(false, bad.join('\n')); }
  const L = (re) => panel.lines.filter((x) => re.test(x.l))[0] || null;
  const lastL = L(/^Last fill/), runL = L(/^Run since/), tankL = L(/^This tank/);
  const milKm = (/([\d,]+) km(?!\/)/.exec(mil) || [])[1], milUsual = (/usual ([\d.]+) km\/l/.exec(mil) || [])[1];
  const lastKm = lastL ? (/([\d,]+) km/.exec(lastL.v) || [])[1] : null, usual = (/usual ([\d.]+) km\/l/.exec(panel.usual) || [])[1];
  if (!lastL || digits(lastKm) !== last.odometer) bad.push('the last reading is ' + JSON.stringify(lastL) + ', not ' + last.odometer + ' km (the last fill on the server)');
  if (milKm == null || digits(lastKm) !== digits(milKm)) bad.push('the last reading on the form, ' + lastKm + ', is not the Mileage tab\'s, ' + milKm);
  if (!runL || digits(runL.v) !== reading - last.odometer) bad.push('the run since is ' + JSON.stringify(runL) + ', not ' + (reading - last.odometer) + ' km');
  const tank = ((reading - last.odometer) / litres).toFixed(1) + ' km/l';
  if (!tankL || tankL.v !== tank) bad.push('this tank reads ' + JSON.stringify(tankL) + ', not ' + tank);
  if (!usual) bad.push('the form shows no usual km per litre: ' + JSON.stringify(panel.usual));
  else if (usual !== milUsual) bad.push('the form\'s usual, ' + usual + ' km/l, is not the Mileage tab\'s, ' + milUsual);
  assert(!bad.length, bad.join('\n'));
});

check('8. item 7: a bill shows its supplier, amount and what was bought in Store\'s bill list; "No bill number" only as a detail', async () => {
  const bad = [];
  const bill = K.srvRec('purchases', R.bill);
  assert(bill && bill.items && !bill.billNo, 'the server does not hold ' + R.bill + ' with items and no bill number');
  const t = await dev('st');
  await go(t, 'store');
  await t.pressFor('.st-tabs [data-tab="bills"]', '!!document.querySelector(\'.st-tabs [data-tab="bills"][aria-selected="true"]\')', 'the Bills tab');
  await t.waitFor('!!document.querySelector(\'#app [data-bill="' + R.bill + '"]\')', 15000, 'the bill on the list');
  const row = await t.eval('(function(){ var e = document.querySelector(\'#app [data-bill="' + R.bill + '"]\'); return { t: ((e.querySelector(".t") || {}).textContent || "").trim(), all: e.innerText.replace(/\\s+/g, " ").trim() }; })()');
  console.log('        the row: ' + JSON.stringify(row));
  if (row.t.indexOf(bill.supplier) !== 0) bad.push('the row is not headed by its supplier: ' + JSON.stringify(row.t));
  for (const words of [bill.supplier, rupees(bill.amount)].concat(String(bill.items).split(' · '))) {
    const seen = await t.eval(pf(phraseSeen, '#app [data-bill="' + R.bill + '"]', words));
    if (!seen.found) bad.push('the row does not show "' + words + '"');
    else if (!seen.seen) bad.push('the row has "' + words + '" but it cannot be read: ' + seen.why);
  }
  if (/no bill number/i.test(row.all)) bad.push('the row reads "No bill number": ' + JSON.stringify(row.all));
  await t.press('#app [data-bill="' + R.bill + '"]', 'the bill');
  await t.waitFor('!!document.querySelector("dialog.ov-sheet[open] .st-bill")', 8000, 'the bill\'s sheet');
  const sheet = await t.sheet();
  console.log('        its sheet: ' + JSON.stringify(sheet.replace(/\s+/g, ' ').slice(0, 240)));
  if (!/no bill number/i.test(sheet)) bad.push('the bill itself does not say, as a detail, that it has no bill number');
  if (sheet.indexOf(String(bill.items).split(' · ')[0]) < 0) bad.push('the bill\'s sheet does not say what was bought');
  await t.esc(); await sleep(300);
  assert(!bad.length, bad.join('\n'));
});

check('9. item 8: a bus page\'s "Next service" is the reading at which service falls due, not the distance it is overdue by', async () => {
  const bad = [];
  const t = await dev('own');
  await go(t, 'buses');
  for (const key of ['b1', 'b2']) {
    const b = K.srvRec('buses', R.buses[key]);
    const due = b.lastServiceOdo + b.serviceIntervalKm, off = Math.abs(due - b.odometer);
    // Back to the list from a bus by the bus page's own back control: a press on the nav item of the screen one is
    // already on does nothing, on purpose (v2/shell.js go, "a tap on the screen you are already on is a no-op").
    if (await t.eval('!!document.querySelector(\'#app [data-act="busBack"]\')')) {
      await t.pressFor('#app [data-act="busBack"]', '!!document.querySelector(\'#app a.bs-row[data-bs-open="' + b.id + '"]\')', 'Buses, back to the list');
    }
    await t.waitFor('!!document.querySelector(\'#app a.bs-row[data-bs-open="' + b.id + '"]\')', 15000, R.regs[key] + ' on Buses');
    await t.press('#app a.bs-row[data-bs-open="' + b.id + '"]', R.regs[key]);
    await t.waitFor('!!document.querySelector("#app .bs-c4 .bs-kv")', 15000, 'the service card');
    const kv = await settle(t, '(function(){ var rows = document.querySelectorAll("#app .bs-c4 .bs-kv"); for (var i = 0; i < rows.length; i++) { var k = rows[i].querySelector(".bs-k");'
      + ' if (k && k.textContent.trim() === "Next service") { var f = rows[i].querySelector(".bs-v .figure"); return { fig: f && f.firstElementChild ? f.firstElementChild.textContent : null, all: rows[i].innerText.replace(/\\s+/g, " ").trim() }; } } return null; })()',
    'the "Next service" line', 15000);
    console.log('        ' + R.regs[key] + ' (odometer ' + b.odometer + ', last service at ' + b.lastServiceOdo + ', every ' + b.serviceIntervalKm + '): ' + JSON.stringify(kv));
    if (digits(kv.fig) !== due) bad.push(R.regs[key] + ': "Next service" shows ' + JSON.stringify(kv.fig) + ', not the reading at which it falls due, ' + due.toLocaleString('en-IN') + ' km');
    const words = due < b.odometer ? 'Overdue by ' + off.toLocaleString('en-IN') + ' km' : off.toLocaleString('en-IN') + ' km to the next service';
    if (kv.all.indexOf(words) < 0) bad.push(R.regs[key] + ': the line does not say "' + words + '": ' + JSON.stringify(kv.all));
  }
  assert(!bad.length, bad.join('\n'));
});

check('10. item 9: the driver u-d1 sees his own coaching note as its three parts, never "[object Object]"', async () => {
  const bad = [];
  const note = K.srvRows('coachai').filter((n) => n.crewId === R.crew.coached && n.status === 'approved')[0];
  assert(note && typeof note.en === 'object', 'the server does not hold the approved note for ' + R.crew.coached + ' as three parts');
  const t = await dev('drv');
  await t.waitFor('!!document.querySelector(\'#app [data-act="meCoaching"]\')', 20000, 'the coaching note\'s row on Me');
  // The row opens the sheet, which asks the server (/my/coaching) and is drawn again with the note when it answers.
  await t.pressFor('#app [data-act="meCoaching"]', '!!document.querySelector("dialog.ov-sheet[open]")', 'This week\'s coaching note');
  try {
    await t.waitFor('!!document.querySelector("dialog.ov-sheet[open] .me-note")', 15000, 'the note in its sheet');
  } catch (e) {
    // What the driver was shown instead, and what this phone holds of the notes (read only).
    const sheet = ((await t.sheet()) || '').replace(/\s+/g, ' ').trim();
    const held = await t.eval('(function(){ var c = window.S && S.cache && S.cache.coachai; return c === undefined ? "not read" : (Array.isArray(c) ? c.length + " rows" : typeof c); })()');
    fail('the driver\'s coaching sheet never showed the note: after 15 s it reads ' + JSON.stringify(sheet.slice(0, 200))
      + '; this phone\'s copy of the notes (coachai, a store the server never sends a driver) holds ' + held
      + '; the server\'s /my/coaching would answer with ' + JSON.stringify([note.en.good, note.en.fix, note.en.tip]));
  }
  await sleep(400);
  const lines = await t.eval('Array.prototype.map.call(document.querySelectorAll("dialog.ov-sheet[open] .me-note"), function (p) { return p.textContent.trim(); })');
  const page = (await t.text()) + '\n' + ((await t.sheet()) || '');
  console.log('        the note\'s lines: ' + JSON.stringify(lines));
  const en = ['good', 'fix', 'tip'].map((k) => note.en[k]), hi = ['good', 'fix', 'tip'].map((k) => note.hi[k]);
  if (JSON.stringify(lines) !== JSON.stringify(en) && JSON.stringify(lines) !== JSON.stringify(hi)) bad.push('the note is not drawn as its three parts (good, fix, tip): ' + JSON.stringify(lines));
  if (/\[object Object\]/.test(page)) bad.push('the page reads "[object Object]"');
  await t.esc(); await sleep(300);
  assert(!bad.length, bad.join('\n'));
});

check('11. item 10: the owner deletes a card that had 2 of a part issued to it: the part\'s stock on the server is back up by 2, with a ledger row saying why', async () => {
  const bad = [];
  const part0 = K.srvRec('parts', R.parts.pad), issued = K.srvRec('ledger', 'l-r-5');
  assert(part0 && issued && issued.jobId === R.cards.del && issued.qty === 2, 'the server does not hold ' + R.parts.pad + ' and its issue l-r-5 to ' + R.cards.del);
  const ledger0 = new Set(K.srvRows('ledger').map((l) => l.id));
  const t = await dev('own');
  await openCard(t, R.cards.del, 'open');
  const a0 = (await t.asks()).length, n0 = (await t.notes()).length;
  await t.press('#app .jc-actions [data-act="jobDelete"]', 'Delete this card');
  try {
    await t.waitFor('!!' + inSheet('[data-sheet="delete"]'), 6000, 'the delete sheet');
  } catch (e) {
    const asked = (await t.asks()).slice(a0);
    if (await t.eval('!!document.querySelector("dialog.ov-confirm[open]")')) await t.press('dialog.ov-confirm[open] .ov-no', 'Keep it');
    fail('Delete opened no sheet asking why and naming the parts going back; it asked ' + JSON.stringify(asked));
  }
  const sheet = (await t.sheet()).replace(/\s+/g, ' ');
  console.log('        the delete sheet: ' + JSON.stringify(sheet.slice(0, 300)));
  if (!/2 parts go back into the store/.test(sheet)) bad.push('the sheet does not say 2 parts go back into the store');
  await t.fill(inSheet('[data-sheet="delete"] [data-field="reason"]'), 'made while testing', 'why');
  await t.press('dialog.ov-sheet[open] [data-act="jobDeleteGo"]', 'Yes, delete it');
  await noteSaid(t, /^Job card deleted\. Parts back in the store\.$/, n0, 'the delete');
  const part = await K.srvWait('the part back on the shelf on the server', () => { const p = K.srvRec('parts', R.parts.pad); return p && p.qty === part0.qty + 2 ? p : null; }, 40000).catch(() => K.srvRec('parts', R.parts.pad));
  const back = K.srvRows('ledger').filter((l) => !ledger0.has(l.id) && l.partId === R.parts.pad);
  const card = K.srvRec('jobcards', R.cards.del), report = K.srvRec('driverreports', R.report);
  console.log('        on the server: ' + R.parts.pad + ' qty ' + part0.qty + ' -> ' + part.qty + '; new ledger rows ' + JSON.stringify(back.map((l) => ({ type: l.type, qty: l.qty, reason: l.reason })))
    + '; the card _deleted ' + !!(card && card._deleted) + (card && card.deleteReason ? ' ("' + card.deleteReason + '")' : '') + '; its report\'s jobId ' + JSON.stringify(report && report.jobId));
  if (part.qty !== part0.qty + 2) bad.push(R.parts.pad + '\'s stock on the server is ' + part.qty + ', not ' + part0.qty + ' + 2');
  if (!(back.length === 1 && back[0].type === 'in' && back[0].qty === 2 && /deleted job card/i.test(String(back[0].reason)))) bad.push('the ledger rows written for it: ' + JSON.stringify(back));
  if (!(card && card._deleted)) bad.push('the card is not deleted on the server');
  if (!(report && report.jobId == null)) bad.push('the driver\'s report the card was opened for is not waiting again: ' + JSON.stringify(report && { jobId: report.jobId, status: report.status }));
  assert(!bad.length, bad.join('\n'));
});

/* The cards each login's Today should carry a "See all" on, with this file's records: a count of 1 or less draws none,
 * so a missing one is said, not passed over. The office's Today has none: "Needs a talk" cannot be read on a device
 * (REPORT.md E4) and "Reviews to sort out" is not drawn for a login that may not answer a name. */
const SEE_ALL = {
  own: ['What needs you'],
  sup: ['Standing in the yard', 'Going out tonight', 'Waiting for someone else', 'What needs you'],
  mech: ['Your jobs'],
  st: ['Parts asked for', 'Order these soon', 'Jobs waiting for parts'],
  crew: ['Tonight\'s buses with an empty seat', 'Coaching notes to approve'],
  off: [],
};
const COUNT_LOGINS = [['own', 'the owner'], ['sup', 'the supervisor'], ['mech', 'the mechanic'], ['st', 'the storekeeper'],
  ['crew', 'the crew manager'], ['off', 'the office']];

async function pressSeeAll(t, title, who) {
  for (let i = 1; i <= 3; i++) {
    await t.pressEl(pf(seeAllOf, title), who + '\'s "See all" on "' + title + '"');
    const end = Date.now() + 5000;
    let moved = false;
    while (!moved && Date.now() < end) { moved = await t.eval('!!(window.Router && Router.current() && Router.current().id !== "today")').catch(() => false); if (!moved) await sleep(150); }
    if (moved) return settle(t, pf(listNow), who + ': the list "See all" on "' + title + '" opened', 25000);
    K.RETRIES.push('[' + t.tag + '] "See all" on "' + title + '": press ' + i + ' moved nothing');
  }
  return fail('[' + t.tag + '] three presses on "See all" on "' + title + '" moved nothing');
}

check('12. item 11: every count on Today and Attention, in each of the six logins with a menu, pressed: the rows that open are as many as the count', async () => {
  const bad = [], said = [];
  // Each press is tried on its own: one that cannot be made or read is said, and the rest are still pressed.
  const tryIt = async (what, fn) => { try { return await fn(); } catch (e) { const l = what + ': ' + String((e && e.message) || e).split('\n')[0]; said.push(l); bad.push(l); return null; } };
  for (const [key, who] of COUNT_LOGINS) {
    const t = await tryIt(who + ', signing in', () => dev(key));
    if (!t) continue;
    const list = await tryIt(who + '\'s Today', async () => { await go(t, 'today'); return settle(t, pf(todaySeeAll), who + '\'s Today', 40000); });
    if (!list) continue;
    for (const want of SEE_ALL[key]) {
      if (!list.some((b) => b.title === want)) bad.push(who + ': "' + want + '" drew no "See all", so its count could not be pressed; the card reads ' + JSON.stringify(await t.eval(pf(cardWords, want))));
    }
    if (!list.length) said.push(who + ': no "See all" on Today' + (SEE_ALL[key].length ? '' : ' (none expected)'));
    for (const b of list) {
      await tryIt(who + ': "' + b.title + '" See all (' + b.n + ')', async () => {
        if (!(await t.eval('!!(window.Router && Router.current() && Router.current().id === "today")'))) {
          await go(t, 'today');
          await settle(t, pf(todaySeeAll), who + '\'s Today', 40000);
        }
        const got = await pressSeeAll(t, b.title, who);
        const line = who + ': "' + b.title + '" See all (' + b.n + ') -> ' + got.id + (got.params ? ' ' + JSON.stringify(got.params) : '') + ', ' + got.what + ': ' + got.n + ' rows';
        said.push(line);
        if (got.n !== b.n) bad.push(line);
      });
    }
    if (key === 'own' || key === 'sup') {
      const tabs = await tryIt(who + '\'s Attention', async () => { await go(t, 'attention'); return settle(t, pf(attTabs), who + '\'s Attention tabs', 40000); });
      for (const tab of tabs || []) {
        await tryIt(who + ': Attention "' + tab.label + '"', async () => {
          await t.pressFor('.att-tabs [data-act="filter"][data-f="' + tab.f + '"]', '!!document.querySelector(\'.att-tabs [data-f="' + tab.f + '"][aria-selected="true"]\')', 'the ' + tab.f + ' tab');
          const got = await settle(t, pf(listNow), who + ': Attention, ' + tab.label, 25000);
          const line = who + ': Attention "' + tab.label + '" -> ' + got.n + ' rows';
          said.push(line);
          if (got.n !== tab.n) bad.push(line);
        });
      }
      if (tabs) await tryIt(who + ': back to All', () => t.pressFor('.att-tabs [data-act="filter"][data-f="all"]', '!!document.querySelector(\'.att-tabs [data-f="all"][aria-selected="true"]\')', 'the All tab'));
    }
  }
  for (const s of said) console.log('        ' + s);
  assert(!bad.length, bad.join('\n'));
});

/* ---------- check 13's readers (read only) ---------- */
// A tile on Today by its label: its figure's state and words.
function tileOf(label) {
  var k = Array.prototype.filter.call(document.querySelectorAll('#app .kpi'), function (e) {
    var l = e.querySelector('.kpi-l'); return l && l.textContent.trim() === label;
  })[0];
  if (!k || k.querySelector('.kpi-skel')) return null;
  var f = k.querySelector('.kpi-v .figure');
  return { state: f ? f.getAttribute('data-state') : null, value: f && f.firstElementChild ? f.firstElementChild.textContent : null };
}
// The Duty board's buses tonight and who it names in each seat (a filled seat carries "Change"); null while loading.
function boardSeats() {
  var app = document.getElementById('app') || document.body;
  if (!(window.Router && Router.current() && Router.current().id === 'duty')) return null;
  if (Array.prototype.some.call(app.querySelectorAll('.skeleton'), function (e) { return e.getClientRects().length > 0; })) return null;
  var cards = app.querySelectorAll('.dt-board article.dt-bus');
  if (!cards.length) return null;
  return Array.prototype.map.call(cards, function (c) {
    var seats = {}, bus = null;
    Array.prototype.forEach.call(c.querySelectorAll('[data-act="seat"]'), function (s) {
      bus = s.getAttribute('data-bus');
      var t = ((s.querySelector('.t') || {}).textContent || '').trim(), filled = !!s.querySelector('.dt-chg');
      seats[s.getAttribute('data-seat')] = { name: filled ? t.split(' — ').slice(1).join(' — ') : null, warn: s.classList.contains('dt-seat-warn'), text: t };
    });
    return { bus: bus, reg: ((c.querySelector('.dt-reg') || {}).textContent || '').trim(), seats: seats };
  });
}
// The Gate round's panel for one bus: the driver it puts first ("Who is taking it out"), or what it says instead.
function gatePanel() {
  var app = document.getElementById('app') || document.body;
  var p = app.querySelector('.gate-panel');
  if (!p) return null;
  var first = p.querySelector('.v2row .t'), none = p.querySelector('.state');
  return { reg: ((app.querySelector('.gate-head-t') || {}).textContent || '').trim(),
           driver: first ? first.textContent.replace(/ · Driver \d+$/, '').trim() : null,
           none: none ? none.innerText.replace(/\s+/g, ' ').trim() : '', other: !!p.querySelector('[data-act="pickDriver"]') };
}

check('13. item 11, what the testers saw, each now one figure: (a) "In shop" is Jobs\' "{n} standing"; (b) the Duty board\'s Driver 1 (and conductor) is who the Gate round puts first; (c) "Free drivers" and "Seats to fill tonight" are the board\'s; (d) This year\'s months add up to its total; (e) Money\'s bills over 30 days are Attention\'s rows of that kind', async () => {
  const bad = [], said = [];
  const part = async (name, fn) => { try { await fn(); } catch (e) { const l = name + ': could not be read: ' + String((e && e.message) || e).split('\n')[0]; said.push(l); bad.push(l); } };
  const own = await dev('own');

  await part('(a)', async () => {
    await go(own, 'today');
    const shop = await settle(own, pf(tileOf, 'In shop'), 'the "In shop" tile', 30000);
    await go(own, 'jobs');
    const standing = await settle(own, '(function(){ var f = document.querySelector("#app .jb-fresh .figure"); return f && f.firstElementChild ? f.firstElementChild.textContent : null; })()', 'Jobs\' standing line', 20000);
    const line = '(a) the owner\'s "In shop" ' + JSON.stringify(shop.value) + '; Jobs: ' + JSON.stringify(standing);
    said.push(line);
    if (digits(shop.value) == null || digits(shop.value) !== digits(standing)) bad.push(line);
  });

  await part('(b)', async () => {
    const sup = await dev('sup');
    await go(sup, 'duty');
    const board = await settle(sup, pf(boardSeats), 'the Duty board', 30000);
    await go(sup, 'gate');
    for (const b of board) {
      await sup.waitFor('!!document.querySelector(\'#app [data-act="open"][data-bus="' + b.bus + '"]\')', 15000, b.reg + ' on the Gate round');
      await sup.pressFor('#app [data-act="open"][data-bus="' + b.bus + '"]', '!!document.querySelector("#app .gate-panel")', b.reg + ' on the Gate round');
      const g = await settle(sup, pf(gatePanel), b.reg + '\'s Gate panel', 15000);
      let con = [];
      if (g.other) {
        await sup.pressFor('#app [data-act="pickDriver"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-act="setDriver"]\')', 'Somebody else');
        const crew = await sup.eval('Array.prototype.map.call(document.querySelectorAll(\'dialog.ov-sheet[open] [data-act="setDriver"]\'), function (e) { return { id: e.getAttribute("data-driver"), t: ((e.querySelector(".t") || {}).textContent || "").replace(/ · Driver \\d+$/, "").trim() }; })');
        con = crew.filter((x) => (K.srvRec('drivers', x.id) || {}).crewRole === 'conductor').map((x) => x.t);
        await sup.esc(); await sleep(300);
      }
      const d1 = b.seats.d1 ? b.seats.d1.name : null, bc = b.seats.con ? b.seats.con.name : null;
      const line = '(b) ' + b.reg + ': the board\'s Driver 1 ' + JSON.stringify(d1) + ', conductor ' + JSON.stringify(bc)
        + '; the Gate round puts first ' + JSON.stringify(g.driver) + (g.none ? ' (' + g.none + ')' : '') + (con.length ? ', and shows the conductor ' + JSON.stringify(con) : '');
      said.push(line);
      if (d1 !== g.driver) bad.push(line);
      else if (con.length && !(con.length === 1 && con[0] === bc)) bad.push(line);
      await sup.pressFor('#app [data-act="close"]', '!document.querySelector("#app .gate-panel")', 'back to the Gate round\'s board');
    }
    if (!board.some((b) => b.seats.d1 && b.seats.d1.name)) bad.push('(b) the board names no Driver 1 on any bus tonight: nothing was compared');
  });

  await part('(c)', async () => {
    const cm = await dev('crew');
    await go(cm, 'today');
    const fill = await settle(cm, pf(tileOf, 'Seats to fill tonight'), 'the "Seats to fill tonight" tile', 30000);
    const free = await settle(cm, pf(tileOf, 'Free drivers'), 'the "Free drivers" tile', 30000);
    await go(cm, 'duty');
    const board = await settle(cm, pf(boardSeats), 'the Duty board', 30000);
    const empty = board.reduce((n, b) => n + Object.keys(b.seats).filter((k) => b.seats[k].warn).length, 0);
    // The free drivers the board lists tonight: a Driver 1 seat's sheet lists every active driver, the free ones pressable.
    const seat = board.filter((b) => b.seats.d1 && !b.seats.d1.name)[0] || board[0];
    await cm.pressFor('#app [data-act="seat"][data-bus="' + seat.bus + '"][data-seat="d1"]', '!!document.querySelector("dialog.ov-sheet[open] .dt-person")', seat.reg + '\'s Driver 1 seat');
    const listed = await cm.eval('(function(){ var r = document.querySelectorAll("dialog.ov-sheet[open] .dt-person"); var y = 0; for (var i = 0; i < r.length; i++) if (r[i].getAttribute("data-free") === "yes") y++;'
      + ' var more = document.querySelector("dialog.ov-sheet[open] .dt-more"); return { free: y, rows: r.length, more: more ? more.textContent.trim() : "" }; })()');
    await cm.esc(); await sleep(400);
    if (await cm.eval('!!document.querySelector("dialog.ov-confirm[open]")')) await cm.press('dialog.ov-confirm[open] .ov-yes', 'Close it');
    const l1 = '(c) "Seats to fill tonight" ' + JSON.stringify(fill.value) + '; the board\'s empty Driver 1 and conductor seats: ' + empty;
    const l2 = '(c) "Free drivers" ' + JSON.stringify(free.value) + '; free drivers the board lists for ' + seat.reg + '\'s Driver 1: ' + listed.free + ' (of ' + listed.rows + ' drivers drawn' + (listed.more ? '; ' + listed.more : '') + ')';
    said.push(l1, l2);
    if (digits(fill.value) !== empty) bad.push(l1);
    if (listed.more) bad.push(l2 + ': the sheet does not draw every driver, so its free ones cannot all be counted');
    else if (digits(free.value) !== listed.free) bad.push(l2);
  });

  await part('(d)', async () => {
    await go(own, 'money');
    await own.pressFor('[data-period="year"]', '!!document.querySelector(\'[data-period="year"][aria-selected="true"]\')', 'Year');
    const y = await settle(own, '(function(){ var c = document.querySelector("#app .mo-total"); if (!c || c.querySelector(".skeleton")) return null;'
      + ' var f = c.querySelector(".stat .v .figure"); var tr = Array.prototype.filter.call(document.querySelectorAll("#app .card"), function (k) { var h = k.querySelector("h3"); return h && h.textContent.trim() === "Month by month"; })[0];'
      + ' if (!tr || tr.querySelector(".skeleton")) return null;'
      + ' return { total: f && f.firstElementChild ? f.firstElementChild.textContent : null, months: Array.prototype.map.call(tr.querySelectorAll(".v2row"), function (r) {'
      + ' var g = r.querySelector(".act .figure"); return { m: ((r.querySelector(".t") || {}).textContent || "").trim(), v: g && g.firstElementChild ? g.firstElementChild.textContent : null }; }) }; })()', 'Money, This year', 40000);
    const known = y.months.filter((x) => digits(x.v) != null);
    const sum = known.reduce((n, x) => n + digits(x.v), 0);
    const line = '(d) This year: the total ' + JSON.stringify(y.total) + '; ' + y.months.length + ' month rows ' + JSON.stringify(y.months.map((x) => x.m + ' ' + (x.v || '-'))) + ' add up to ' + rupees(sum);
    said.push(line);
    if (digits(y.total) == null || known.length !== y.months.length || sum !== digits(y.total)) bad.push(line);
    const jan = K.srvRec('fuel', 'fu-x-jan');
    if (!jan) said.push('(d) note: this run is before July, so the year has no month before the last six and this part cannot tell the old trend from the new');
  });

  await part('(e)', async () => {
    await go(own, 'money');
    const old = await settle(own, '(function(){ var n = Array.prototype.filter.call(document.querySelectorAll("#app .mo-note"), function (p) { return /over 30 days/.test(p.textContent); })[0]; return n ? n.textContent.trim() : null; })()', 'Money\'s unpaid bills line', 30000);
    const m = /(\d+) of them over 30 days/.exec(old);
    await go(own, 'attention');
    await settle(own, pf(attTabs), 'the owner\'s Attention tabs', 40000);
    await own.pressFor('.att-tabs [data-act="filter"][data-f="money"]', '!!document.querySelector(\'.att-tabs [data-f="money"][aria-selected="true"]\')', 'the Money tab');
    const rows = await settle(own, '(function(){ if (document.querySelector("#app .skeleton")) return null; return Array.prototype.filter.call(document.querySelectorAll("#app .att-list a.v2row"), function (e) { return e.getClientRects().length > 0; })'
      + '.map(function (e) { return { i: e.getAttribute("data-i") || "", t: ((e.querySelector(".t") || {}).textContent || "").trim() }; }); })()', 'Attention\'s Money rows', 20000);
    const bills = rows.filter((r) => /^oldBill:/.test(r.i));
    const line = '(e) Money: ' + JSON.stringify(old) + '; Attention, Money: ' + rows.length + ' rows, ' + bills.length + ' of them bills over 30 days ' + JSON.stringify(bills.map((r) => r.t));
    said.push(line);
    if (!m || Number(m[1]) !== bills.length) bad.push(line);
    await own.pressFor('.att-tabs [data-act="filter"][data-f="all"]', '!!document.querySelector(\'.att-tabs [data-f="all"][aria-selected="true"]\')', 'the All tab');
  });

  for (const s of said) console.log('        ' + s);
  assert(!bad.length, bad.join('\n'));
});

K.run({ independent: true });
