# Garage Saathi v2 -- round 7, item 0: the fleet the layout sweep runs on. Not a check (no `test_` prefix).
#
# WHAT. The volumes and string lengths of the garage: 100 buses, 2,400 parts (a tenth with Hindi names, many with a
# position and a model, up to about 60 letters), 16 suppliers (the longest 63 letters), 110 crew (three in ten with
# Hindi names), 300 job cards in every state, 120 purchase bills, 300 AdBlue fills, 370 tyres and other units, 150
# incidents, 50 driver reports, two weeks of mechanics' attendance, 1,500 diesel fills, 600 reviews, and 4,000 GPS
# events. It is the audit's own fleet (~/Downloads/garage-saathi-audit-2026-11-22/repro/build_fixture.py, the
# fleet its three findings files were measured on), made the same way with the same random seed, and changed only
# where the test server differs:
#   - the audit grew the app's demo data; the test server has no demo buses or parts, so b1-b3 and p1-p7 are made here;
#   - the audit wrote rows straight into the database; here every record goes through the server's own push() as the
#     owner (the kit's `rec`), so the server's rules see them, as they see a device's;
#   - its extra logins are made with the kit's make_user (random PINs, never printed), not over HTTP;
#   - reviews and GPS events are the server's to write, so they are written as round 6 writes its reviews, through
#     the server's _upsert_record, not pushed (the owner's push is refused for them: "role may not write this store");
#   - 4,000 GPS events instead of 40,000. Every login copies what it may see when it signs in, and the sweep signs in
#     48 times; the events change no row's layout, only figures in it. Written as the server writes them.
# Everything is invented: no real person, phone, registration or document number.
#
# USE. Run inside the test server by v2_browser_kit.js's TEMPLATE, after round 6's records (the fixture string of
# test_v2_real_records_browser.js), as  exec(compile(open(path).read(), path, "exec"))  so that rec, make_user, now,
# recs, IDS and S are this file's globals. It adds logins to IDS under keys starting "f-", and the conductor login
# the sweep signs in as, IDS["cond"], seated on round 6's conductor (c-rv-c1).
import random as _random
import uuid as _uuid

rng = _random.Random(22)
NOW = now
DAY, HOUR = 86400000, 3600000

# ------------------------------------------------------------------- logins
for key, name, role in (("f-sup2", "Mohan Ji (Supervisor)", "supervisor"), ("f-store2", "Latif (Store)", "store"),
                        ("f-mech-hi", "रमेश कुमार", "mechanic"), ("f-mech-salim", "Salim Khan", "mechanic"),
                        ("f-mech-long", "Rajendra Prasad Shekhawat", "mechanic"),
                        ("f-drv1", "Brijesh Kumar (Driver)", "driver"), ("f-drv-hi", "केसर सिंह", "driver"),
                        ("cond", "Pappu (Conductor)", "conductor"), ("f-cond-hi", "सुरेश यादव", "conductor")):
    make_user(key, name, role)
mechs = ["u-m1", "u-m2", "u-m3", IDS["f-mech-hi"], IDS["f-mech-salim"], IDS["f-mech-long"]]
sups = ["u-sup", IDS["f-sup2"]]
stores = ["u-store", IDS["f-store2"]]
driver_users = [IDS["f-drv1"], IDS["f-drv-hi"]]
conductor_users = [IDS["f-cond-hi"]]
for x in recs:                      # the sweep's conductor is round 6's, whose reviews and duty rows exist
    if x["store"] == "drivers" and x["id"] == "c-rv-c1":
        x["data"]["userId"] = IDS["cond"]


def put(store, d, at=None):
    at = int(at or d.get("updatedAt") or d.get("at") or NOW)
    rec(store, d["id"], d, at=at)


# ---------------------------------------------------------------- buses (100)
COMPANIES = ["Mahalaxmi Travels", "Mahalaxmi Travels", "Mahalaxmi Travels", "Pink City Travels",
             "Rajasthan Roadlinks", "Shri Mahalaxmi Tours & Travels Pvt. Ltd."]
MODELS = [("Volvo 9600 Sleeper", True), ("BharatBenz 1624 AC Sleeper", True), ("Tata Starbus", False),
          ("Ashok Leyland Viking", False), ("Eicher Skyline Pro 6016", False),
          ("Volvo B8R 13.5m Multi-Axle", True)]
buses = [("b1", "RJ14 PA 1023", True), ("b2", "RJ14 PB 4567", False), ("b3", "RJ45 CC 8890", False)]
for bid, reg, defs in buses:        # the demo buses the audit's fleet grew from
    put("buses", {"id": bid, "regNo": reg, "company": "Mahalaxmi Travels", "model": "Volvo 9600 Sleeper" if defs else "Tata Starbus",
                  "odometer": 412000, "serviceIntervalKm": 10000, "lastServiceOdo": 405000, "usesDef": defs, "docs": [], "photos": []},
        at=NOW - 300 * DAY)
used = set(b[1] for b in buses)
while len(buses) < 100:
    pat = rng.choice(["RJ14 P%s %04d", "RJ14 P%s %04d", "RJ09 P%s %04d", "NL01 B %04d", "AR06 A %04d", "UP78 %sT %04d"])
    reg = pat % ((rng.choice("ABCDEF"), rng.randrange(1000, 9999)) if "%s" in pat else (rng.randrange(1000, 9999),))
    if reg in used:
        continue
    used.add(reg)
    i = len(buses) + 1
    model, defs = rng.choice(MODELS)
    odo = rng.randrange(80000, 900000)
    docs = []
    for t in ("Insurance", "Fitness", "Permit", "PUC", "Road tax"):
        if rng.random() < 0.85:
            roll = rng.random()
            days = rng.randrange(-25, 0) if roll < 0.05 else rng.randrange(0, 12) if roll < 0.12 else rng.randrange(12, 330)
            docs.append({"type": t, "number": "%s-%04d" % (t[:3].upper(), rng.randrange(1000, 9999)), "expiry": NOW + days * DAY})
    put("buses", {"id": "b%d" % i, "regNo": reg, "company": rng.choice(COMPANIES), "model": model,
                  "chassis": "CH%07d" % rng.randrange(10 ** 6, 10 ** 7), "engine": "ENG%05d" % rng.randrange(10 ** 4, 10 ** 5),
                  "odometer": odo, "serviceIntervalKm": rng.choice([10000, 20000]),
                  "lastServiceOdo": odo - rng.randrange(0, 14000), "usesDef": defs, "docs": docs, "photos": []},
        at=NOW - rng.randrange(1, 200) * DAY)
    buses.append(("b%d" % i, reg, defs))

# --------------------------------------------------------------- parts (2,400)
BASES = [("Brake Pad Set", "Brakes", "set", 1800), ("Brake Lining Set", "Brakes", "set", 2400), ("Brake Drum", "Brakes", "pc", 6200),
         ("Clutch Plate", "Transmission", "pc", 5200), ("Pressure Plate", "Transmission", "pc", 7400),
         ("Release Bearing", "Transmission", "pc", 1900), ("Oil Filter", "Filters", "pc", 410), ("Air Filter", "Filters", "pc", 650),
         ("Diesel Filter", "Filters", "pc", 520), ("Fan Belt", "Engine", "pc", 780), ("Alternator Belt", "Engine", "pc", 640),
         ("Wheel Bearing", "Suspension", "pc", 2100), ("Hub Seal", "Suspension", "pc", 260), ("Leaf Spring", "Suspension", "pc", 4800),
         ("Shock Absorber", "Suspension", "pc", 3300), ("Tie Rod End", "Suspension", "pc", 1250), ("King Pin Kit", "Suspension", "set", 2900),
         ("Radiator Hose", "Cooling", "pc", 540), ("Water Pump", "Cooling", "pc", 6100), ("Injector Nozzle", "Engine", "pc", 3800),
         ("Headlight Bulb 24V", "Electricals", "pc", 180), ("Tail Lamp Assembly", "Electricals", "pc", 1450),
         ("Wiper Blade", "Body", "pc", 240), ("Mirror Glass", "Body", "pc", 520), ("Seat Cover", "Body", "pc", 900),
         ("AC Compressor Belt", "AC", "pc", 880), ("AC Gas R134a", "AC", "kg", 620), ("Coolant", "Lubricants", "L", 210),
         ("Engine Oil 15W-40", "Lubricants", "L", 320), ("Gear Oil 80W-90", "Lubricants", "L", 290), ("Grease", "Lubricants", "kg", 260),
         ("Battery Terminal", "Electricals", "pc", 120), ("Starter Motor Brush Set", "Electricals", "set", 480),
         ("Air Suspension Bellow", "Suspension", "pc", 9800), ("Turbo Hose", "Engine", "pc", 1350)]
HINDI = [("ब्रेक लाइनिंग सेट (पीछे)", "Brakes", "set", 2400),
         ("क्लच प्लेट", "Transmission", "pc", 5200),
         ("डीज़ल फ़िल्टर", "Filters", "pc", 520),
         ("पंखे की बेल्ट", "Engine", "pc", 780),
         ("हेडलाइट बल्ब 24V", "Electricals", "pc", 180),
         ("इंजन ऑयल 15W-40 (1 लीटर)", "Lubricants", "L", 320)]
POS = ["front", "rear", "LH", "RH", "front LH", "rear RH", "rear axle, LH"]
part_cost = {"p1": 1800, "p2": 320, "p3": 410, "p4": 650, "p5": 5200, "p6": 240, "p7": 21500}
for pid, name, cat, unit in (("p1", "Brake Pad Set", "Brakes", "set"), ("p2", "Engine Oil 15W-40", "Lubricants", "L"),
                             ("p3", "Oil Filter", "Filters", "pc"), ("p4", "Air Filter", "Filters", "pc"),
                             ("p5", "Clutch Plate", "Transmission", "pc"), ("p6", "Wiper Blade", "Body", "pc"),
                             ("p7", "Battery 150Ah", "Electricals", "pc")):
    put("parts", {"id": pid, "name": name, "partNo": "%s-%04d" % (cat[:3].upper(), 1000 + int(pid[1:])), "category": cat,
                  "qty": 12, "unit": unit, "reorderLevel": 4, "unitCost": part_cost[pid]}, at=NOW - 200 * DAY)
parts = ["p%d" % i for i in range(1, 8)]
seen = set()
i = 8
while i <= 2400:
    if rng.random() < 0.1:
        name, cat, unit, cost = rng.choice(HINDI)
        name = "%s — %s" % (name, rng.choice(MODELS)[0]) if rng.random() < 0.6 else "%s %d" % (name, rng.randrange(2, 99))
    else:
        name, cat, unit, cost = rng.choice(BASES)
        r = rng.random()
        if r < 0.45:
            name = "%s (%s) — %s" % (name, rng.choice(POS), rng.choice(MODELS)[0])
        elif r < 0.8:
            name = "%s — %s" % (name, rng.choice(MODELS)[0])
        else:
            name = "%s %s-%d" % (name, rng.choice(["8PK", "HD", "OE", "STD"]), rng.randrange(100, 2400))
    if name in seen:
        continue
    seen.add(name)
    reorder = rng.choice([0, 2, 4, 6, 10, 20])
    qty = rng.randrange(0, max(reorder, 1) + 1) if rng.random() < 0.12 else rng.randrange(reorder, reorder + 90)
    cost = int(cost * rng.uniform(0.7, 1.6))
    pid = "p%d" % i
    put("parts", {"id": pid, "name": name, "partNo": "%s-%04d" % (cat[:3].upper(), rng.randrange(1000, 9999)), "category": cat,
                  "qty": qty, "unit": unit, "reorderLevel": reorder, "unitCost": cost}, at=NOW - rng.randrange(1, 150) * DAY)
    parts.append(pid)
    part_cost[pid] = cost
    i += 1

# ------------------------------------------------------------------- vendors
VENDORS = ["Jaipur Auto Spares", "Jaipur Tyre Remould", "Sharma Auto Electricals", "BluDEF Distributors", "CoolAir Jaipur"]
for n, (name, cat) in enumerate([
        ("Shree Balaji Auto Electricals & Battery House (Transport Nagar)", "Electricals"), ("Khandelwal Diesels", "Engine"),
        ("New Rajasthan Body Builders", "Body"), ("Volvo Trucks & Buses — Authorised Workshop, Sitapura", "Workshop"),
        ("Gupta Lubricants", "Lubricants"), ("Royal Radiator Works", "Cooling"), ("CoolAir Jaipur", "AC"),
        ("Agarwal Spring House", "Suspension"), ("श्री श्याम टायर्स", "Tyres"),
        ("Varanasi Highway Motor Works", "Workshop"), ("Bharat Petroleum — Ajmer Road pump", "Fuel")]):
    put("vendors", {"id": "v-x%d" % n, "name": name, "category": cat, "phone": "98290 5%04d" % rng.randrange(0, 9999),
                    "email": "", "gstin": "", "notes": "", "createdAt": NOW - rng.randrange(30, 400) * DAY})
    VENDORS.append(name)

# ------------------------------------------------------------ crew bank (110)
FIRST = ["Ramesh", "Suresh", "Mahesh", "Brijesh", "Kesar", "Mohammad Irfan", "Salim", "Rajendra Prasad", "Om Prakash",
         "Babulal", "Shankar Lal", "Ghanshyam", "Narendra", "Vikram Singh", "Hanuman Sahay", "Abdul Rashid", "Pappu",
         "Lokesh", "Dharmendra", "Jitendra Kumar", "Kailash Chand", "Mukesh", "Sanjay", "Ashok", "Devi Lal"]
LAST = ["Kumar", "Yadav", "Sharma", "Qureshi", "Shekhawat", "Meena", "Gurjar", "Saini", "Khan", "Rathore", "Jangid", "Verma"]
HNAMES = ["राजेन्द्र प्रसाद शेखावत", "केसर सिंह",
          "रमेश कुमार यादव", "मोहम्मद इरफ़ान", "सुरेश",
          "बाबूलाल मीणा", "ओम प्रकाश सैनी", "घनश्याम गुर्जर"]
crew_rows = []
du, cu = list(driver_users), list(conductor_users)
for n in range(110):
    role = "driver" if n < 62 else "conductor"
    name = rng.choice(HNAMES) if rng.random() < 0.3 else "%s %s" % (rng.choice(FIRST), rng.choice(LAST))
    bus = None
    slot = None
    k = n if role == "driver" else n - 62
    if role == "driver" and k < 60:
        bus, slot = buses[k // 2][0], 1 + k % 2
    elif role == "conductor" and k < 30:
        bus = buses[k][0]
    left = rng.random() < 0.11
    uid = None
    if not left and role == "driver" and du and n in (0, 1, 2, 3):
        uid = du.pop(0)
    if not left and role == "conductor" and cu and k in (0, 1, 2):
        uid = cu.pop(0)
    lic_days = rng.randrange(-40, 0) if rng.random() < 0.06 else rng.randrange(0, 25) if rng.random() < 0.08 else rng.randrange(25, 1500)
    exp = time.strftime("%Y-%m-%d", time.gmtime((NOW + lic_days * DAY) / 1000))
    d = {"id": "d-x%d" % n, "name": name, "crewRole": role, "busId": None if left else bus, "driverSlot": None if left else slot,
         "userId": uid, "status": "left" if left else "active", "joinedAt": NOW - rng.randrange(20, 1500) * DAY,
         "phone": "98%08d" % rng.randrange(0, 10 ** 8), "altPhone": "", "salaryMonthly": rng.choice([12000, 14000, 16000, 18000, 22000]),
         "emgName": "", "emgPhone": "", "photo": "", "address": rng.choice(["Jaipur", "Dausa", "Sikar", "Tonk", "Ajmer"]),
         "tripsLogged": rng.randrange(0, 400), "license": "RJ14-%010d" % rng.randrange(10 ** 9),
         "docs": ({"license": {"number": "RJ14-%010d" % rng.randrange(10 ** 9), "expiry": exp, "photo": ""}} if role == "driver" else {}),
         "createdAt": NOW - rng.randrange(20, 300) * DAY}
    if left:
        d.update({"leftAt": NOW - rng.randrange(3, 200) * DAY, "leftReasonKey": rng.choice(["resigned", "dismissed", "absconded"]),
                  "leftReason": "Left", "leftNote": "", "rehire": rng.choice(["yes", "no", "ask"])})
    put("drivers", d, at=NOW - rng.randrange(0, 60) * DAY)
    crew_rows.append((d["id"], role, bus, name))
drv = [x for x in crew_rows if x[1] == "driver"]

# ---------------------------------------------------------- job cards (300)
PROBLEMS = ["Front brakes weak, noise while stopping", "Engine service due (10000 km)", "AC not cooling", "Clutch slipping on incline",
            "Air leak from rear suspension, bus sitting low on LH side", "Alternator not charging, battery light on",
            "Diesel leak near injector pump", "Wiper motor not working", "Tyre wearing unevenly, front RH", "Headlight low beam fused",
            "Gear shifting hard, 2nd to 3rd", "Radiator overheating on highway after 200 km",
            "AC not cooling, compressor making noise — passenger complaint from last night's Varanasi trip, check gas and belt",
            "ब्रेक कमज़ोर, रुकते समय आवाज़ आ रही है",
            "इंजन से तेल टपक रहा है, पिकअप कम",
            "Sleeper berth 14 lock broken, curtain rail loose", "Body panel dent, rear LH after reversing in yard"]
IMG = ["/icons/icon-192.png"]
jobs = []
for n in range(300):
    jid = "j%d" % (100 + n)
    bus = rng.choice(buses)[0]
    status = "open" if n < 22 else "in-progress" if n < 36 else "done" if n < 46 else "verified"
    age = rng.randrange(0, 9) if n < 30 else rng.randrange(14, 40) if n < 36 else rng.randrange(1, 180)
    created = NOW - age * DAY - rng.randrange(0, 20) * HOUR
    used_parts = []
    for _ in range(rng.choice([0, 1, 1, 2, 3, 4])):
        pid = rng.choice(parts)
        q = rng.randrange(1, 5)
        used_parts.append({"partId": pid, "qty": q, "cost": part_cost[pid] * q})
    mech = rng.choice(mechs)
    d = {"id": jid, "busId": bus, "problem": rng.choice(PROBLEMS), "priority": rng.choice(["high", "medium", "medium", "low"]),
         "status": status, "reportedBy": rng.choice(sups), "assignedTo": mech, "beforePhotos": [], "afterPhotos": [],
         "partsUsed": used_parts, "labourHours": rng.choice([0, 0.5, 1, 1.5, 2.5, 4, 6]),
         "notes": rng.choice(["", "", "Checked and road tested.", "Customer complaint closed."]),
         "externalVendor": "", "externalCost": 0, "billPhotos": [], "createdAt": created, "closedAt": None, "verifiedBy": None}
    if rng.random() < 0.2:
        others = [m for m in mechs if m != mech]
        d["assignees"] = [{"userId": mech, "work": "Mechanical"}, {"userId": rng.choice(others), "work": "Electrical"}]
    if rng.random() < 0.1:
        d["externalVendor"] = rng.choice(VENDORS)
        d["externalCost"] = rng.randrange(8, 400) * 100
        if status in ("done", "verified"):
            d["billPhotos"] = IMG      # an outside card closes on the vendor's bill (v2_outside.has_proof)
    if status in ("open", "in-progress") and rng.random() < 0.2:
        d.update({"outside": True, "outsideCity": rng.choice(["Varanasi", "Lucknow", "Indore", "Ahmedabad"]), "enterAt": created, "outAt": None})
    if status == "in-progress":
        d["startedAt"] = created + 2 * HOUR
    if status in ("done", "verified"):
        closed = created + rng.randrange(2, 72) * HOUR
        d.update({"beforePhotos": IMG, "afterPhotos": IMG, "closedAt": closed, "closedBy": mech, "startedAt": created + HOUR})
        if status == "verified":
            d.update({"verifiedBy": rng.choice(sups), "verifiedAt": closed + rng.randrange(1, 20) * HOUR})
    put("jobcards", d, at=max(created, d.get("closedAt") or 0, d.get("verifiedAt") or 0))
    jobs.append(d)
    for p in used_parts:
        put("ledger", {"id": "l-" + _uuid.UUID(int=rng.getrandbits(128)).hex[:10], "partId": p["partId"], "type": "out", "qty": p["qty"],
                       "jobId": jid, "reason": "Issued to job", "by": rng.choice(stores), "at": created + HOUR}, at=created + HOUR)

# ------------------------------------------------- purchases, AdBlue, pieces
for n in range(120):
    at = NOW - rng.randrange(0, 150) * DAY
    put("purchases", {"id": "pur-x%d" % n, "supplier": rng.choice(VENDORS), "billPhoto": "", "amount": rng.randrange(8, 900) * 100,
                      "items": rng.choice(["Brake pads x10, Oil filters x6", "Engine oil 2 drums", "Tyres 10.00-20 x4", "AC gas, compressor belt x2",
                                           "Assorted electricals — bulbs, fuses, relays, wiring harness for sleeper lights"]),
                      "paymentStatus": "pending" if rng.random() < 0.35 else "paid", "at": at}, at=at)
defbuses = [b for b in buses if b[2]]
for n in range(300):
    at = NOW - rng.randrange(0, 120) * DAY
    put("def", {"id": "def-x%d" % n, "busId": rng.choice(defbuses)[0], "litres": rng.randrange(8, 25), "cost": rng.randrange(450, 1500),
                "odometer": rng.randrange(80000, 900000), "at": at, "by": rng.choice(stores)}, at=at)
n = 0
for b in buses[:40]:
    for pos in ("FL", "FR", "RLO", "RLI", "RRI", "RRO"):
        inst = NOW - rng.randrange(10, 400) * DAY
        put("components", {"id": "c-x%d" % n, "kind": "tyre", "label": "Tyre " + pos,
                           "serial": "%s-%05d" % (rng.choice(["MRF", "CEAT", "APL", "JK"]), rng.randrange(10 ** 4, 10 ** 5)),
                           "busId": b[0], "position": pos, "state": "in-service", "installedAt": inst, "installedOdo": rng.randrange(80000, 800000),
                           "lifeKm": rng.choice([45000, 60000]), "maxRefurb": 2, "refurbCount": rng.choice([0, 0, 1]), "cost": rng.choice([20000, 21500, 23800]),
                           "history": [{"type": "install", "at": inst, "odo": 0, "busId": b[0], "position": pos, "note": "New tyre fitted"}]}, at=inst)
        n += 1
for kind, count, label in (("battery", 80, "Battery 150Ah"), ("alternator", 30, "Alternator 24V"), ("starter", 10, "Starter motor"), ("injector", 10, "Injector")):
    for _ in range(count):
        inst = NOW - rng.randrange(10, 500) * DAY
        on = rng.random() < 0.8
        put("components", {"id": "c-x%d" % n, "kind": kind, "label": label, "serial": "%s-%05d" % (kind[:3].upper(), rng.randrange(10 ** 4, 10 ** 5)),
                           "busId": rng.choice(buses)[0] if on else None, "position": "", "state": "in-service" if on else rng.choice(["in-stock", "sent-out"]),
                           "installedAt": inst if on else None, "installedOdo": rng.randrange(80000, 800000) if on else 0, "lifeKm": 0,
                           "maxRefurb": 5, "refurbCount": rng.choice([0, 1, 2]), "cost": rng.choice([6500, 8500, 14500]),
                           "history": [{"type": "install", "at": inst, "odo": 0, "note": "Fitted"}]}, at=inst)
        n += 1

# --------------------------------------- incidents, driver reports, attendance
for n in range(150):
    d = rng.choice(drv)
    at = NOW - rng.randrange(0, 120) * DAY
    put("incidents", {"id": "inc-x%d" % n, "driverId": d[0], "busId": d[2] or rng.choice(buses)[0],
                      "type": rng.choice(["scratch", "dent", "harsh-brake", "accident", "late"]),
                      "note": rng.choice(["Left rear panel scratch, parking", "Front bumper dent", "Repeated harsh braking flagged", "Minor side collision, gate pillar"]),
                      "photo": "", "cost": rng.choice([0, 0, 2500, 9000]), "at": at, "by": rng.choice(sups)}, at=at)
for n in range(50):
    d = rng.choice(drv)
    at = NOW - rng.randrange(0, 40) * DAY
    opened = n < 15
    put("driverreports", {"id": "dr-x%d" % n, "driverId": d[0], "busId": d[2] or rng.choice(buses)[0],
                          "category": rng.choice(["Brakes", "AC", "Engine", "Tyres", "Body", "Electrical"]),
                          "problem": rng.choice(PROBLEMS), "at": at, "status": "open" if opened else "addressed",
                          "jobId": None if opened else rng.choice(jobs)["id"], "resolvedAt": None if opened else at + DAY}, at=at)
for day in range(14):
    for m in mechs:
        if rng.random() < 0.85:
            t = NOW - day * DAY - rng.randrange(4, 9) * HOUR
            put("attendance", {"id": "a-" + _uuid.UUID(int=rng.getrandbits(128)).hex[:10], "userId": m, "type": "in", "at": t,
                               "lat": 26.9124, "lng": 75.7873, "selfie": "", "late": rng.random() < 0.2}, at=t)

# ------------------------------------------------------------- fuel (1,500)
odo = dict((b[0], rng.randrange(80000, 800000)) for b in buses)
fills = []
for n in range(1500):
    b = rng.choice(buses)[0]
    fills.append((NOW - rng.randrange(0, 90 * 24) * HOUR, b))
fills.sort()
for n, (at, b) in enumerate(fills):
    odo[b] += rng.randrange(280, 620)
    litres = round(rng.uniform(90, 260), 1)
    put("fuel", {"id": "f-x%d" % n, "busId": b, "litres": litres, "cost": int(litres * rng.uniform(88, 94)), "odometer": odo[b], "at": at,
                 "by": rng.choice(stores), "pump": rng.choice(["Jio-bp Ajmer Road", "HP Sitapura", "IOCL Varanasi bypass", ""])}, at=at)

# ------------------------------------------- GPS events (4,000), reviews (600)
regs = [b[1] for b in buses[:45]]
_c = S.db()
try:
    _rev = _c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    for n in range(4000):
        at = NOW - rng.randrange(0, 29 * 24 * 60) * 60000
        t = rng.choice(["overspeed", "overspeed", "harshbrake", "night", "idle"])
        ev = {"id": "ev-%010x" % rng.getrandbits(40), "reg": rng.choice(regs), "type": t,
              "value": round(rng.uniform(82, 104), 1) if t == "overspeed" else round(rng.uniform(30, 55), 1) if t == "harshbrake" else round(rng.uniform(15, 70), 1),
              "lat": round(26.9 + rng.uniform(-2, 2), 5), "lng": round(75.8 + rng.uniform(-1, 7), 5), "at": at, "updatedAt": at}
        _rev = S._upsert_record(_c, "gpsevents", ev["id"], ev, at, _rev)
    _c.commit()
finally:
    _c.close()
# Reviews are the server's to write (redBus, fetched): written as round 6's are, through _upsert_record.
ROUTES = [("Jaipur", "Varanasi"), ("Varanasi", "Jaipur"), ("Jaipur", "Dehradun"), ("Jaipur", "Lucknow"), ("Jaipur", "Indore"), ("Dehradun", "Jaipur")]
COMMENTS = ["Driver drove rashly and we left late", "Clean bus, on time, helpful staff", "AC was not working for half the journey",
            "Conductor was rude when asked about the blanket", "Very good service, bus reached 20 minutes early",
            "बस साफ़ थी, स्टाफ़ अच्छा था", ""]
_c = S.db()
try:
    _rev = _c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    for n in range(600):
        at = NOW - rng.randrange(0, 60) * DAY
        board = time.strftime("%Y-%m-%d 21:30:00", time.gmtime(at / 1000))
        src, dst = rng.choice(ROUTES)
        rv = {"id": "rv-x%d" % n, "reviewId": "x%d" % n, "tin": "TIN%07d" % n, "pnr": "PNR%07d" % n, "routeId": "r-%d" % rng.randrange(1, 9),
              "source": src, "dest": dst, "boardAt": board, "fare": str(rng.randrange(9, 45) * 100), "seats": ["L%d" % rng.randrange(1, 30)],
              "stars": rng.choice([1, 2, 3, 4, 4, 5, 5, 5]), "submittedOn": time.strftime("%Y-%m-%d", time.gmtime((at + DAY) / 1000)),
              "comment": rng.choice(COMMENTS), "tags": rng.sample(["staff", "punctuality", "cleanliness", "ac", "driving"], rng.randrange(0, 3)),
              "reviewStatus": "open", "replied": rng.random() < 0.3, "updatedAt": at + DAY}
        _rev = S._upsert_record(_c, "rbreviews", rv["id"], rv, at + DAY, _rev)
    _c.commit()
finally:
    _c.close()

# ------------------------------------- round 7's branch, the audit's look at 5b65063 (29 Nov, SEEN-ON-THE-RETURN.md)
# Written last and with no draw of `rng`, so every record above is as it was.
#  A: the register's first bus (the sweep's "a bus's page" opens it: the register is by registration) has an open
#     driver's report as long as the one the audit saw broken, "overheati / ng", beside "Make a job";
#  B: one row each for a page's search to narrow to: a job card with a fault no other card has ("Speedometer"), a person
#     nobody else is named as ("Bhanwar Lal"), and a diesel fill at a place no other fill has ("Kishangarh"); Buses and
#     the Duty board are typed the first bus's own registration (v2_layout_screens.js, ONE_*).
FIRST_BUS = min(buses, key=lambda b: b[1])
put("driverreports", {"id": "dr-long", "driverId": drv[0][0], "busId": FIRST_BUS[0], "category": "Engine",
                      "problem": "Radiator overheating on highway after 200 km", "at": NOW - HOUR, "status": "open",
                      "jobId": None, "resolvedAt": None}, at=NOW - HOUR)
put("jobcards", {"id": "j-one", "busId": FIRST_BUS[0], "problem": "Speedometer cable snapped at the gearbox end",
                 "priority": "medium", "status": "open", "reportedBy": sups[0], "assignedTo": mechs[0], "beforePhotos": [],
                 "afterPhotos": [], "partsUsed": [], "labourHours": 0, "notes": "", "externalVendor": "", "externalCost": 0,
                 "billPhotos": [], "createdAt": NOW - 2 * HOUR, "closedAt": None, "verifiedBy": None}, at=NOW - 2 * HOUR)
put("drivers", {"id": "d-one", "name": "Bhanwar Lal Jangid", "crewRole": "driver", "busId": None, "driverSlot": None,
                "userId": None, "status": "active", "joinedAt": NOW - 90 * DAY, "phone": "9800000001", "altPhone": "",
                "salaryMonthly": 14000, "emgName": "", "emgPhone": "", "photo": "", "address": "Jaipur", "tripsLogged": 0,
                "license": "", "docs": {}, "createdAt": NOW - 90 * DAY}, at=NOW - 90 * DAY)
put("fuel", {"id": "f-one", "busId": FIRST_BUS[0], "litres": 150.0, "cost": 13800, "odometer": odo[FIRST_BUS[0]] + 300,
             "at": NOW - 60000, "by": stores[0], "pump": "", "place": "Kishangarh toll plaza"}, at=NOW - 60000)   # its newest
#  D: the part the audit saw cut in Store's catalogue on a phone, "Coolant (LH) — Volvo 9600 Sleeper", never counted, so
#     its badge is "Not counted yet", the longest of a catalogue row's badges (no other part of the fleet has this name: the
#     others are "(front LH)", "(rear axle, LH)" and the like). Store's search is typed its first words.
put("parts", {"id": "p-cool", "name": "Coolant (LH) — Volvo 9600 Sleeper", "partNo": "LUB-0001", "category": "Lubricants",
              "qty": 0, "unit": "L", "reorderLevel": 0, "unitCost": 210}, at=NOW - 30 * DAY)
