/* Garage Saathi v2 -- round 6, item 0: records shaped like the garage's own (the audit's REPORT.md section 8), for the
 * real-browser checks that prove the new app shows them right. Not a check itself (no `test_` prefix).
 *
 * WHY. Every check before round 6 ran on a fleet invented for volume, written in the new app's own shape: no archived
 * crew, no document numbers, no old-style photos, no coaching notes, and job cards the old app never wrote. The new
 * screens looked right on that and wrong on the garage's three months of real records. These are written the way the
 * OLD app writes them -- it is still live and still writing -- and beside each field is the line of `app.js` (at
 * e010c2f) that writes it, or the reason it is there when no line writes it today (an older version's row, say).
 *
 * EVERYTHING HERE IS INVENTED. No real name, phone number, registration, Aadhaar or licence number: the registrations
 * start "XX00" (no state has that code), the phones are 00000 00xxx, the licences "TEST-DL-", the Aadhaar numbers
 * start 0000 0000. The logins the checks sign in with are the test server's demo accounts, given random PINs by
 * v2_browser_kit.js at start and never printed.
 *
 * Use: `const R = require('./v2_real_records.js'); kit({ ..., fixture: R.FIXTURE, after: R.AFTER })`. The python runs
 * inside the test server (the kit's TEMPLATE): `rec(store, id, data, at=None)` pushes a record through the server's
 * own push() as the owner, `now` is ms, `port` the server's port; AFTER writes what only the server writes (the
 * coaching notes) and the photo files the old-style addresses point at. */
'use strict';

const DAY = 86400000;
const HOUR = 3600000;

/* Names the checks look for. Invented. */
const R = {
  buses: { b1: 'b-r-01', b2: 'b-r-02', b3: 'b-r-03', b4: 'b-r-04' },
  regs: { b1: 'XX00 RR 0101', b2: 'XX00 RR 0102', b3: 'XX00 RR 0103', b4: 'XX00 RR 0104' },
  cards: { open: 'j-r-open', prog: 'j-r-prog', done: 'j-r-done', ver: 'j-r-ver', ver2: 'j-r-ver2', del: 'j-r-del', hours: 'j-r-hours' },
  parts: { pad: 'p-r-pad', oil: 'p-r-oil', belt: 'p-r-belt', bulb: 'p-r-bulb' },
  crew: { lic: 'c-r-lic', aadhaar: 'c-r-aad', norole: 'c-r-norole', left: 'c-r-left', late: 'c-r-late', coached: 'c-r-coached' },
  lateName: 'Zz Test Lastrow',            // sorts after every generated name: past the list's first 200 rows
  archivedNames: ['Test Archived One', 'Test Archived Two', 'Test Archived Three'],
  aadhaar: '0000 0000 4321',
  report: 'dr-r-del',
  bill: 'pur-r-1',
  /* Before 1, before 2, after 1, after 2. Named as the server names an upload, 32 hex characters (sync_server.py:5246,
   * _UPLOAD_NAME): GET /uploads/ serves no other name, so an old photo under any other name is a 404. Invented. */
  photos: ['a609e3fd5f58c22bed18f6c0c8973351.png', '38c293b82e9b544900749b3d4120f605.png',
           'f01a953feb8539d4927707accd4bec95.png', '2273caa7f2082bbaede4cbdf98a42803.png'],
};

const FIXTURE = `
DAY = ${DAY}
HOUR = ${HOUR}
PHOTO = lambda name: "http://127.0.0.1:%d/uploads/%s" % (port, name)   # the address /upload answers (sync_server.py:5324); app.js:8956-8958 keeps it as a plain string

# ---- the garage's settings: meta, key "garage" (app.js:7066-7076). labourRate is the old app's setup field (:7074).
rec("meta", "garage", {"key": "garage", "name": "Test Garage", "biz": "Test Garage", "radiusM": 200, "lateCutoff": "09:30",
                       "labourRate": 300})

# ---- buses ----
BUSES = [("${R.buses.b1}", "${R.regs.b1}", 412000, 395000), ("${R.buses.b2}", "${R.regs.b2}", 251000, 248000),
         ("${R.buses.b3}", "${R.regs.b3}", 400750, 392000), ("${R.buses.b4}", "${R.regs.b4}", 90000, 85000)]   # b3 at its last fill's reading
for bid, reg, odo, last in BUSES:
    rec("buses", bid, {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active",
        "odometer": odo,                 # app.js:8415-8420 moves it on a fill
        "lastServiceOdo": last,          # app.js:9408-9448, Log service
        "lastServiceDate": now - 40 * DAY, "serviceIntervalKm": 10000})

# ---- parts and their prices (app.js:1599-1611 averages unitCost on a receipt) ----
PARTS = [("${R.parts.pad}", "Test Brake Pad", "TBP-01", 20, 450), ("${R.parts.oil}", "Test Engine Oil 5L", "TEO-05", 12, 1800),
         ("${R.parts.belt}", "Test Fan Belt", "TFB-02", 9, 600), ("${R.parts.bulb}", "Test Head Lamp Bulb", "THL-03", 30, 120)]
for pid, nm, pn, qty, cost in PARTS:
    rec("parts", pid, {"name": nm, "partNo": pn, "qty": qty, "unit": "pc", "unitCost": cost, "reorderLevel": 2, "category": "Test"})

# ---- job cards, in the old app's four states. The new-card shape is app.js:6232-6245; no card below has startAt (3 of
# the garage's 71 do). Photos are plain address strings (app.js:8956-8958). ----
def card(cid, bus, problem, status, entered_days_ago, **extra):
    enter = now - int(entered_days_ago * DAY)
    d = {"busId": bus, "problem": problem, "priority": "medium",
         "status": status,                                    # app.js:6235, :8959, :9248, :9251
         "reportedBy": "u-sup", "assignedTo": None, "assignees": [],   # app.js:6235, the old app's list of mechanics (:5862-5872)
         "beforePhotos": [], "afterPhotos": [], "partsUsed": [],      # app.js:6236; partsUsed lines :1354
         "labourHours": 0,                                    # app.js:6237 at creation, :9237 at close
         "jobDate": None, "enterAt": enter, "startAt": None, "completeAt": None, "outAt": None, "odometer": None, "remark": "",
         "externalVendor": "", "externalCost": 0, "outside": False, "outsideCity": "", "reportIds": [], "breakdownId": None,
         "notes": "", "createdAt": enter, "closedAt": None, "verifiedBy": None}
    d.update(extra)
    rec("jobcards", cid, d, at=enter + HOUR)

TWO = [{"userId": "u-m1", "task": "Electrical"}, {"userId": "u-m2", "task": "Brakes"}]
card("${R.cards.open}", "${R.buses.b1}", "Test fault: horn weak", "open", 0.1)
# in-progress because a photo was added (app.js:8959), never a start time
card("${R.cards.prog}", "${R.buses.b2}", "Test fault: wiring and brakes", "in-progress", 1.5, assignees=TWO, assignedTo="u-m1",
     beforePhotos=[PHOTO("${R.photos[0]}"), PHOTO("${R.photos[1]}")], labourHours=3)
# done, waiting for the second signature (app.js:9248, closedBy :9249)
card("${R.cards.done}", "${R.buses.b3}", "Test fault: brake pads worn", "done", 6, assignees=TWO, assignedTo="u-m1",
     beforePhotos=[PHOTO("${R.photos[0]}"), PHOTO("${R.photos[1]}")], afterPhotos=[PHOTO("${R.photos[2]}"), PHOTO("${R.photos[3]}")],
     labourHours=4, completeAt=now - 5 * DAY, closedAt=now - 5 * DAY, closedBy="u-m1", jobDate=None,
     partsUsed=[{"partId": "${R.parts.pad}", "qty": 2, "cost": 900, "reused": False}])
# verified: signed off by the owner (app.js:9298-9299)
card("${R.cards.ver}", "${R.buses.b3}", "Test fault: oil change due", "verified", 12, assignees=[{"userId": "u-m2", "task": "Service"}],
     assignedTo="u-m2", beforePhotos=[PHOTO("${R.photos[0]}"), PHOTO("${R.photos[1]}")], afterPhotos=[PHOTO("${R.photos[2]}"), PHOTO("${R.photos[3]}")],
     labourHours=2.5, completeAt=now - 11 * DAY, closedAt=now - 11 * DAY, closedBy="u-m2", verifiedBy="u-owner", verifiedAt=now - 10 * DAY,
     partsUsed=[{"partId": "${R.parts.oil}", "qty": 1, "cost": 1800, "reused": False}])
# verified, with a part issued from an OLDER version of the old app: its ledger row has no unitCost (67 of the
# garage's 106 part issues are like it, REPORT.md section 8), and a reused part
card("${R.cards.ver2}", "${R.buses.b4}", "Test fault: fan belt squeal", "verified", 20, assignees=[{"userId": "u-m1", "task": "Engine"}],
     assignedTo="u-m1", beforePhotos=[PHOTO("${R.photos[0]}")], afterPhotos=[PHOTO("${R.photos[2]}")],
     labourHours=1.5, completeAt=now - 19 * DAY, closedAt=now - 19 * DAY, closedBy="u-m1", verifiedBy="u-owner", verifiedAt=now - 18 * DAY,
     partsUsed=[{"partId": "${R.parts.belt}", "qty": 1, "cost": 600, "reused": False}, {"partId": "${R.parts.bulb}", "qty": 1, "cost": 0, "reused": True}])
# an in-progress card a driver's report was answered by, with parts issued to it: the one the owner deletes (item 10)
card("${R.cards.del}", "${R.buses.b1}", "Test fault: made while testing", "in-progress", 0.5, assignees=[{"userId": "u-m2", "task": "Check"}],
     assignedTo="u-m2", reportIds=["${R.report}"], partsUsed=[{"partId": "${R.parts.pad}", "qty": 2, "cost": 900, "reused": False}])
# an in-house card ready to close, with its photos, for the labour hours asked at close (item 3)
card("${R.cards.hours}", "${R.buses.b2}", "Test fault: wiper motor", "in-progress", 0.8, assignees=[{"userId": "u-m1", "task": "Electrical"}],
     assignedTo="u-m1", beforePhotos=[PHOTO("${R.photos[0]}"), PHOTO("${R.photos[1]}")], afterPhotos=[PHOTO("${R.photos[2]}"), PHOTO("${R.photos[3]}")],
     labourHours=3)

# ---- the ledger: part issues (app.js:1344-1349 writes type out, reason, reused, unitCost, by, at) ----
def issue(lid, part, qty, job, days_ago, unit=None, reused=False):
    d = {"partId": part, "type": "out", "qty": qty, "jobId": job,
         "reason": "Issued to job (reused)" if reused else "Issued to job", "reused": reused, "by": "u-store", "at": now - int(days_ago * DAY)}
    if unit is not None:
        d["unitCost"] = unit             # absent on rows written before app.js:1347 carried it
    rec("ledger", lid, d, at=d["at"])
issue("l-r-1", "${R.parts.pad}", 2, "${R.cards.done}", 6, unit=450)
issue("l-r-2", "${R.parts.oil}", 1, "${R.cards.ver}", 12, unit=1800)
issue("l-r-3", "${R.parts.belt}", 1, "${R.cards.ver2}", 20)                 # no unitCost: an older row
issue("l-r-4", "${R.parts.bulb}", 1, "${R.cards.ver2}", 20, unit=0, reused=True)
issue("l-r-5", "${R.parts.pad}", 2, "${R.cards.del}", 0.5, unit=450)
# Two bulbs that left the store for the oil-change card, on the ledger only: the old app writes the ledger row FIRST and
# the card's line after it (app.js:1340-1345, "an interruption leaves an issue nobody acted on yet, which
# reconcileJobParts() can finish", :1580-1597), and this row is from before the price column (no unitCost). The new
# app cannot price it, so the cost figures leave it out and say so (round 6, item 3).
issue("l-r-6", "${R.parts.bulb}", 2, "${R.cards.ver}", 12)

# ---- the driver's report the card was opened for (app.js:12206) ----
rec("driverreports", "${R.report}", {"driverId": "${R.crew.lic}", "busId": "${R.buses.b1}", "category": "Other",
    "problem": "Test report: noise from the front", "photo": "", "at": now - 1 * DAY, "status": "open",
    "jobId": "${R.cards.del}", "resolvedAt": None})

# ---- crew (the drivers store). Shape: app.js:11583-11600 (the bank's add), status :1746, role :1738 ----
def crew(cid, name, **extra):
    d = {"name": name, "phone": "00000 00%03d" % (sum(ord(ch) for ch in cid) % 1000), "crewRole": "driver", "status": "active",
         "busId": None, "driverSlot": None, "docs": {}, "userId": None}
    d.update(extra)
    rec("drivers", cid, d)
# a licence whose expiry the old app stored as milliseconds (app.js:11356), an hour short of ten days from now
crew("${R.crew.lic}", "Test Driver Licence", docs={"license": {"number": "TEST-DL-0001", "expiry": now + 10 * DAY - HOUR,
     "photo": "", "at": now - 30 * DAY, "by": "u-owner"}})
# an Aadhaar number (plainly fake), shown masked by the old app (maskAadhaar, app.js:1862)
crew("${R.crew.aadhaar}", "Test Conductor Aadhaar", crewRole="conductor", docs={"aadhaar": {"number": "${R.aadhaar}",
     "photo": "", "at": now - 30 * DAY, "by": "u-owner"}})
# no crewRole at all: a driver, as in the old app (app.js:1738)
crew("${R.crew.norole}", "Test Crew No Role", crewRole=None)
# left: a reason and a date (app.js:11777-11803)
crew("${R.crew.left}", "Test Crew Left", status="left", leftAt=now - 50 * DAY, leftReasonKey="leftResigned")
# archived: old paperwork, not a departure; keeps its bus (app.js:1739-1745, :11840)
for i, nm in enumerate(${JSON.stringify(R.archivedNames)}):
    crew("c-r-arch-%d" % (i + 1), nm, status="archived", archivedAt=now - 60 * DAY, busId="${R.buses.b4}")
# enough current crew that one of them is past the list's first 200 rows (people.js CREW_CAP)
for i in range(1, 241):
    crew("c-r-gen-%03d" % i, "Test Crew %03d" % i, crewRole="driver" if i % 2 else "conductor")
crew("${R.crew.late}", "${R.lateName}")
# the driver whose login is u-d1, with an approved coaching note (AFTER)
crew("${R.crew.coached}", "Test Driver Coached", userId="u-d1")

# ---- a purchase bill as the old app saves it (app.js:6624-6628): items text, no bill number ----
rec("vendors", "vend-r-1", {"name": "Test Motors", "category": "Parts", "city": "Test City A", "phone": "", "gstin": "",
    "notes": "", "isRepairVendor": False})
rec("purchases", "${R.bill}", {"supplier": "Test Motors", "vendorId": "vend-r-1", "amount": 2450,
    "items": "Test Brake Pad x2 \\u00b7 Test Engine Oil 5L x1", "lines": [], "paymentStatus": "pending", "paidAt": None,   # app.js:6583: pending or paid, nothing else
    "billPhoto": "", "at": now - 3 * DAY})

# ---- fuel fills (app.js:8407-8412: full, pump, odometer) for one bus, four full tanks ----
FILLS = [(30, 395000, 210), (22, 396900, 205), (14, 398800, 212), (6, 400750, 208)]
for i, (days_ago, odo, litres) in enumerate(FILLS):
    rec("fuel", "fu-r-%d" % i, {"busId": "${R.buses.b3}", "litres": litres, "cost": litres * 92, "odometer": odo,
        "full": True, "pump": "Test Pump Highway", "at": now - days_ago * DAY, "by": "u-sup"}, at=now - days_ago * DAY)
`;

/* What only the server writes, and the files the old-style photo addresses point at. Runs after the push. */
const AFTER = `
import os, zlib, struct
def png(path, seed):
    w, h = 48, 36
    rows = []
    for y in range(h):
        row = bytearray([0])
        for x in range(w):
            row += bytes([(x * 5 + seed * 40) & 255, (y * 7 + seed * 60) & 255, (seed * 90) & 255])
        rows.append(bytes(row))
    data = zlib.compress(b"".join(rows))
    def chunk(t, b):
        c = struct.pack(">I", zlib.crc32(t + b) & 0xffffffff)
        return struct.pack(">I", len(b)) + t + b + c
    open(path, "wb").write(b"\\x89PNG\\r\\n\\x1a\\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", data) + chunk(b"IEND", b""))
up = os.environ.get("UPLOADS_DIR")
os.makedirs(up, exist_ok=True)
for i, nm in enumerate(${JSON.stringify(R.photos)}):
    png(os.path.join(up, nm), i + 1)
# The approved weekly note for the crew record with login u-d1, as /ai/coaching writes it (sync_server.py:3301-3302)
# and /ai/coaching/decide approves it: each language an object of good, fix and tip (coach_ai.py:44-47).
c = S.db()
try:
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    note = {"id": "coach-r-1", "week": "2026-W47", "crewId": "${R.crew.coached}", "role": "driver", "facts": {},
            "status": "approved", "decidedAt": now - DAY, "model": "test", "at": now - 2 * DAY,
            "hi": {"good": "टेस्ट: हर दिन समय पर पहुँचे", "fix": "टेस्ट: शहर में ब्रेक कम ज़ोर से लगाइए", "tip": "टेस्ट: हर सुबह टायर देखिए"},
            "en": {"good": "Test: you were on time every day", "fix": "Test: brake less hard in town", "tip": "Test: look at the tyres each morning"}}
    S._upsert_record(c, "coachai", note["id"], note, now, rev)
    c.commit()
finally:
    c.close()
`;

module.exports = { R, FIXTURE, AFTER, DAY, HOUR };
